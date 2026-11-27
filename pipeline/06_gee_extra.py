"""Extra Earth Engine layers for the improved tree model and its validation.

Run:  .venv/Scripts/python pipeline/06_gee_extra.py
Out:  data/raw/gee/
  canopy.tif       Meta 1 m canopy height -> share of each 10 m pixel with trees >= 3 m (band 1)
                   and mean canopy height in m (band 2)
  dw_early.tif     Dynamic World mean probabilities 2016-2018: trees, built, grass, bare, water   (10 m)
  dw_late.tif      Dynamic World mean probabilities 2023-2025, same bands                      (10 m)
  lst_early.tif    Landsat 8 median summer (Mar-Jun) LST, 2014-2017 (deg C)                     (30 m)
  lst_late.tif     Landsat 8/9 median summer LST, 2022-2025 (deg C)                             (30 m)

The early/late pairs let us check, with real data, how much places that gained (or lost) trees
cooled (or warmed) - an independent test of the model's tree effect.
"""
from __future__ import annotations

import ee

from common import ensure_dirs, load_config

# Re-use the helpers from the main export script.
import importlib

gx = importlib.import_module("03_gee_export")

DW_BANDS = ["trees", "built", "grass", "bare", "water"]


def lst_composite(region, years, collections):
    col = ee.ImageCollection(collections[0])
    for c in collections[1:]:
        col = col.merge(ee.ImageCollection(c))
    col = (col.filterBounds(region)
           .filter(ee.Filter.calendarRange(years[0], years[1], "year"))
           .filter(ee.Filter.calendarRange(3, 6, "month"))
           .filter(ee.Filter.lt("CLOUD_COVER", 70)))
    print(f"[gee] Landsat scenes {years}: {col.size().getInfo()}")

    def prep(img):
        clear = img.select("QA_PIXEL").bitwiseAnd(0b11111).eq(0)
        return img.select("ST_B10").multiply(0.00341802).add(149.0).subtract(273.15).rename("lst_c").updateMask(clear)

    m = col.map(prep)
    return m.median().addBands(m.count().rename("clear_obs")).toFloat()


def main() -> None:
    cfg = load_config()
    ensure_dirs()
    gx.init(cfg)
    b = cfg["bbox"]
    region = ee.Geometry.Rectangle([b["west"], b["south"], b["east"], b["north"]])
    crs = cfg["crs_metric"]

    # 1. Meta high-resolution canopy height (1 m) -> 10 m canopy share and mean height.
    tiles = ee.ImageCollection("projects/meta-forest-monitoring-okw37/assets/CanopyHeight").filterBounds(region)
    # mosaic() drops the native 1 m projection; restore it so reduceResolution averages 1 m pixels.
    ch = tiles.mosaic().setDefaultProjection(tiles.first().projection())
    ch = ch.select(0).rename("h")
    canopy = ch.gte(3).rename("canopy_share").addBands(ch.updateMask(ch.gte(3)).unmask(0).rename("canopy_h"))
    canopy10 = canopy.reduceResolution(ee.Reducer.mean(), maxPixels=1024).reproject(crs=crs, scale=10)
    gx.download(canopy10.toFloat(), "canopy", region, crs, 10)

    # 2. Dynamic World land-cover probabilities, early vs late.
    dw = ee.ImageCollection("GOOGLE/DYNAMICWORLD/V1").filterBounds(region).select(DW_BANDS)
    gx.download(dw.filterDate("2016-01-01", "2019-01-01").mean().toFloat(), "dw_early", region, crs, 10)
    gx.download(dw.filterDate("2023-01-01", "2026-01-01").mean().toFloat(), "dw_late", region, crs, 10)

    # 3. Summer LST, early vs late.
    gx.download(lst_composite(region, (2014, 2017), ["LANDSAT/LC08/C02/T1_L2"]), "lst_early", region, crs, 30)
    gx.download(lst_composite(region, (2022, 2025), ["LANDSAT/LC08/C02/T1_L2", "LANDSAT/LC09/C02/T1_L2"]),
                "lst_late", region, crs, 30)
    print("[gee] extra layers done")


if __name__ == "__main__":
    main()
