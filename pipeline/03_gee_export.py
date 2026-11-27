"""Phase 2: export satellite layers for the study area from Google Earth Engine.

Before running:
  1. .venv/Scripts/earthengine authenticate      (once per computer)
  2. Put your Cloud project ID in config.json -> "gee_project"
     (or set the GEE_PROJECT environment variable)

Run:  .venv/Scripts/python pipeline/03_gee_export.py
Out:  data/raw/gee/*.tif   (downloaded directly; the area is small, no Google Drive needed)

Layers
  lst.tif        Landsat 8/9 median summer surface temperature (deg C) + clear-obs count   30 m
  albedo.tif     Landsat broadband albedo (Liang 2001)                                     30 m
  ndvi.tif       Sentinel-2 median summer NDVI                                             30 m
  elevation.tif  SRTM elevation (m)                                                        30 m
  worldcover.tif ESA WorldCover 2021 class codes                                           10 m
  population.tif WorldPop 2020 people per 100 m cell                                       100 m
  obh.tif        Google Open Buildings 2.5D height (m), only if the area is covered         4 m -> 10 m
"""
from __future__ import annotations

import os
import sys

import ee
import requests

from common import RAW_DIR, ensure_dirs, load_config

OUT = RAW_DIR / "gee"


def init(cfg: dict) -> None:
    project = os.environ.get("GEE_PROJECT") or cfg.get("gee_project", "")
    if not project or project.startswith("REPLACE"):
        sys.exit("Set your Earth Engine Cloud project ID in config.json ('gee_project') "
                 "or the GEE_PROJECT environment variable.")
    ee.Initialize(project=project)
    print(f"[gee] initialised with project '{project}'")


def landsat_collection(region, cfg):
    y0, y1 = cfg["years"]
    m0, m1 = cfg["season_months"]

    def prep(img):
        qa = img.select("QA_PIXEL")
        # Bits 0-4: fill, dilated cloud, cirrus, cloud, cloud shadow -> all must be 0.
        clear = qa.bitwiseAnd(0b11111).eq(0)
        sr = img.select(["SR_B2", "SR_B4", "SR_B5", "SR_B6", "SR_B7"]).multiply(0.0000275).add(-0.2)
        lst = img.select("ST_B10").multiply(0.00341802).add(149.0).subtract(273.15).rename("lst_c")
        albedo = (sr.select("SR_B2").multiply(0.356)
                  .add(sr.select("SR_B4").multiply(0.130))
                  .add(sr.select("SR_B5").multiply(0.373))
                  .add(sr.select("SR_B6").multiply(0.085))
                  .add(sr.select("SR_B7").multiply(0.072))
                  .subtract(0.0018)).rename("albedo")
        return lst.addBands(albedo).updateMask(clear)

    col = (ee.ImageCollection("LANDSAT/LC08/C02/T1_L2")
           .merge(ee.ImageCollection("LANDSAT/LC09/C02/T1_L2"))
           .filterBounds(region)
           .filter(ee.Filter.calendarRange(y0, y1, "year"))
           .filter(ee.Filter.calendarRange(m0, m1, "month"))
           .filter(ee.Filter.lt("CLOUD_COVER", 70)))
    print(f"[gee] Landsat scenes matching filters: {col.size().getInfo()}")
    return col.map(prep)


def sentinel_ndvi(region, cfg):
    y0, y1 = cfg["years"]
    m0, m1 = cfg["season_months"]

    def prep(img):
        scl = img.select("SCL")
        # Drop cloud shadow (3), clouds (8, 9), cirrus (10), snow (11), no data (0).
        bad = scl.eq(0).Or(scl.eq(3)).Or(scl.eq(8)).Or(scl.eq(9)).Or(scl.eq(10)).Or(scl.eq(11))
        return img.normalizedDifference(["B8", "B4"]).rename("ndvi").updateMask(bad.Not())

    col = (ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
           .filterBounds(region)
           .filter(ee.Filter.calendarRange(y0, y1, "year"))
           .filter(ee.Filter.calendarRange(m0, m1, "month"))
           .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 60)))
    print(f"[gee] Sentinel-2 scenes matching filters: {col.size().getInfo()}")
    return col.map(prep).median()


def download(image: ee.Image, name: str, region, crs: str, scale: float) -> None:
    url = image.getDownloadURL({
        "region": region,
        "crs": crs,
        "scale": scale,
        "format": "GEO_TIFF",
    })
    r = requests.get(url, timeout=600)
    r.raise_for_status()
    path = OUT / f"{name}.tif"
    path.write_bytes(r.content)
    print(f"[gee]   {name}.tif  {len(r.content) / 1e6:.2f} MB")


def main() -> None:
    cfg = load_config()
    ensure_dirs()
    init(cfg)
    b = cfg["bbox"]
    region = ee.Geometry.Rectangle([b["west"], b["south"], b["east"], b["north"]])
    crs = cfg["crs_metric"]
    g = cfg["grid_size_m"]

    ls = landsat_collection(region, cfg)
    lst = ls.select("lst_c").median().addBands(ls.select("lst_c").count().rename("clear_obs"))
    download(lst.toFloat(), "lst", region, crs, g)
    download(ls.select("albedo").median().toFloat(), "albedo", region, crs, g)

    download(sentinel_ndvi(region, cfg).toFloat(), "ndvi", region, crs, g)
    download(ee.Image("USGS/SRTMGL1_003").select("elevation").toFloat(), "elevation", region, crs, g)

    wc = ee.ImageCollection("ESA/WorldCover/v200").first().select("Map").rename("worldcover")
    download(wc.toUint8(), "worldcover", region, crs, 10)

    pop = (ee.ImageCollection("WorldPop/GP/100m/pop")
           .filter(ee.Filter.eq("country", "NPL"))
           .filter(ee.Filter.eq("year", 2020))
           .first().rename("population"))
    download(pop.toFloat(), "population", region, crs, 100)

    obh = ee.ImageCollection("GOOGLE/Research/open-buildings-temporal/v1").filterBounds(region)
    n = obh.size().getInfo()
    if n:
        latest = obh.sort("system:time_start", False).first()
        download(latest.select("building_height").toFloat(), "obh", region, crs, 10)
    else:
        print("[gee]   Open Buildings 2.5D: no coverage here, keeping OSM/default heights")

    print("[gee] done. Next: open the .tif files in QGIS and check that Swoyambhu and "
          "Rani Pokhari are cooler than New Road / Putalisadak (PLAN.md step 2.8).")


if __name__ == "__main__":
    main()
