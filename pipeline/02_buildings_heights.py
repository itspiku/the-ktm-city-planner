"""Steps 1.3-1.4: estimate building heights, clean layers, write app-ready GeoJSON.

Height rule: OSM `height` tag -> `building:levels` x floor height -> default floors.
(Google Open Buildings 2.5D heights can be merged in later; see PLAN.md 1.3.)

Run:  .venv/Scripts/python pipeline/02_buildings_heights.py
Out:  data/processed/*.geojson  (also copied to web/public/data/)
"""
from __future__ import annotations

import re
import shutil

import geopandas as gpd
import numpy as np
import pandas as pd

from common import PROCESSED_DIR, RAW_DIR, WEB_DATA_DIR, ensure_dirs, load_config

NUM = re.compile(r"[-+]?\d*\.?\d+")


def to_number(value) -> float | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    m = NUM.search(str(value))
    return float(m.group()) if m else None


def building_heights(gdf: gpd.GeoDataFrame, cfg: dict) -> gpd.GeoDataFrame:
    floor_h = cfg["default_floor_height_m"]
    default_h = cfg["default_floors"] * floor_h
    heights, sources = [], []
    for h, lv in zip(gdf.get("height", [None] * len(gdf)), gdf.get("building:levels", [None] * len(gdf))):
        h_num, lv_num = to_number(h), to_number(lv)
        if h_num and 2 <= h_num <= 150:
            heights.append(h_num); sources.append("osm_height")
        elif lv_num and 1 <= lv_num <= 40:
            heights.append(lv_num * floor_h); sources.append("osm_levels")
        else:
            heights.append(default_h); sources.append("default")
    gdf = gdf.copy()
    gdf["height_m"] = [round(x, 1) for x in heights]
    gdf["height_src"] = sources
    return gdf


def add_open_buildings_heights(gdf: gpd.GeoDataFrame, cfg: dict) -> gpd.GeoDataFrame:
    """Where OSM has no height, sample Google Open Buildings 2.5D (data/raw/gee/obh.tif) at the footprint."""
    obh = RAW_DIR / "gee" / "obh.tif"
    if not obh.exists():
        return gdf
    import rasterio

    gdf = gdf.copy()
    todo = gdf["height_src"] == "default"
    with rasterio.open(obh) as src:
        pts = gdf.loc[todo].to_crs(src.crs).geometry.representative_point()
        vals = np.array([v[0] for v in src.sample([(p.x, p.y) for p in pts])], dtype=float)
    ok = np.isfinite(vals) & (vals >= 2.5) & (vals <= 150)
    idx = gdf.index[todo][ok]
    gdf.loc[idx, "height_m"] = np.round(vals[ok], 1)
    gdf.loc[idx, "height_src"] = "google_2.5d"
    return gdf


def slim(gdf: gpd.GeoDataFrame, keep: list[str]) -> gpd.GeoDataFrame:
    cols = [c for c in keep if c in gdf.columns]
    out = gdf[cols + ["geometry"]].copy()
    # Make column names JS-friendly.
    out.columns = [c.replace(":", "_") for c in out.columns]
    return out


def write(gdf: gpd.GeoDataFrame, name: str) -> None:
    out = PROCESSED_DIR / f"{name}.geojson"
    gdf.to_crs("EPSG:4326").to_file(out, driver="GeoJSON", COORDINATE_PRECISION=6)
    shutil.copy(out, WEB_DATA_DIR / out.name)
    size_mb = out.stat().st_size / 1e6
    print(f"[clean] {name}: {len(gdf):,} features, {size_mb:.1f} MB")


def main() -> None:
    cfg = load_config()
    ensure_dirs()
    osm = RAW_DIR / "osm"

    b = gpd.read_file(osm / "buildings.geojson")
    b["geometry"] = b.geometry.make_valid()
    b = b[b.geom_type.isin(["Polygon", "MultiPolygon"])]
    # Drop slivers under 4 m2 (measured in metres).
    area = b.to_crs(cfg["crs_metric"]).area
    b = b[area >= 4]
    b = building_heights(b, cfg)
    b = add_open_buildings_heights(b, cfg)
    write(slim(b, ["osm_id", "name", "building", "height_m", "height_src", "roof:material"]), "buildings")
    print("[clean]   height sources:", b["height_src"].value_counts().to_dict())

    r = gpd.read_file(osm / "roads.geojson")
    write(slim(r, ["osm_id", "name", "highway", "lanes", "width"]), "roads")

    g = gpd.read_file(osm / "green.geojson")
    g = g[g.geom_type.isin(["Polygon", "MultiPolygon"])]
    g["kind"] = g.get("leisure").fillna(g.get("landuse")).fillna(g.get("natural"))
    write(slim(g, ["osm_id", "name", "kind"]), "green")

    w = gpd.read_file(osm / "water.geojson")
    kind = pd.Series([None] * len(w), index=w.index, dtype="object")
    for col in ("waterway", "water", "natural", "landuse"):
        if col in w.columns:
            kind = kind.fillna(w[col])
    w["kind"] = kind
    write(slim(w, ["osm_id", "name", "kind"]), "water")

    ex_path = osm / "exposure.geojson"
    if ex_path.exists():
        ex = gpd.read_file(ex_path)
        kind = pd.Series([None] * len(ex), index=ex.index, dtype="object")
        for col in ("amenity", "highway", "landuse"):
            if col in ex.columns:
                kind = kind.fillna(ex[col])
        if "shop" in ex.columns:
            kind = kind.fillna(ex["shop"].where(ex["shop"].isna(), "shop"))
        ex["kind"] = kind
        write(slim(ex, ["osm_id", "name", "kind"]), "exposure")

    p = gpd.read_file(osm / "poi.geojson")
    p["geometry"] = p.geometry.representative_point()
    kind = pd.Series([None] * len(p), index=p.index, dtype="object")
    for col in ("man_made", "amenity", "historic"):
        if col in p.columns:
            kind = kind.fillna(p[col])
    p["kind"] = kind
    write(slim(p, ["osm_id", "name", "kind", "religion"]), "poi")


if __name__ == "__main__":
    main()
