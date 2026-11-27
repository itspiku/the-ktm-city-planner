"""Step 1.2: download OpenStreetMap layers for the study area.

Run:  .venv/Scripts/python pipeline/01_osm_download.py
Out:  data/raw/osm/{buildings,roads,green,water,poi}.geojson
"""
from __future__ import annotations

import sys
import time
import warnings

import geopandas as gpd
import osmnx as ox
from shapely.geometry import box

from common import RAW_DIR, bbox_tuple, ensure_dirs, load_config

warnings.filterwarnings("ignore", category=UserWarning)

LAYERS: dict[str, dict] = {
    "buildings": {"building": True},
    "roads": {"highway": True},
    "green": {
        "leisure": ["park", "garden", "pitch", "playground", "golf_course", "nature_reserve"],
        "landuse": ["grass", "forest", "recreation_ground", "meadow", "village_green",
                    "cemetery", "orchard", "farmland", "allotments"],
        "natural": ["wood", "scrub", "grassland", "heath"],
    },
    "water": {
        "natural": ["water", "wetland"],
        "water": True,
        "waterway": ["river", "stream", "canal", "riverbank"],
        "landuse": ["reservoir", "basin"],
    },
    "poi": {
        "amenity": ["place_of_worship", "drinking_water", "fountain"],
        "man_made": ["water_tap", "water_well"],
        "historic": True,
    },
    # Who is exposed to heat (vulnerable sites, footfall) and where trees could go (parking, yards).
    "exposure": {
        "amenity": ["school", "college", "university", "kindergarten", "hospital", "clinic", "doctors",
                    "marketplace", "bus_station", "parking", "public_bath"],
        "highway": ["bus_stop"],
        "shop": True,
        "landuse": ["retail", "commercial", "education"],
    },
}

# Columns worth keeping per layer (anything missing is skipped).
KEEP = {
    "buildings": ["name", "building", "building:levels", "height", "roof:material", "amenity"],
    "roads": ["name", "highway", "lanes", "width", "surface"],
    "green": ["name", "leisure", "landuse", "natural"],
    "water": ["name", "natural", "water", "waterway", "landuse"],
    "poi": ["name", "amenity", "man_made", "historic", "religion"],
    "exposure": ["name", "amenity", "highway", "shop", "landuse"],
}


# Public Overpass servers; the main one is often at capacity, so fall back to mirrors.
OVERPASS_URLS = [
    "https://overpass-api.de/api",
    "https://overpass.private.coffee/api",
    "https://overpass.kumi.systems/api",
    "https://maps.mail.ru/osm/tools/overpass/api",
]


def fetch(bbox, tags, attempts_per_server: int = 2):
    last_err: Exception | None = None
    for url in OVERPASS_URLS:
        ox.settings.overpass_url = url
        for attempt in range(attempts_per_server):
            try:
                return ox.features.features_from_bbox(bbox=bbox, tags=tags)
            except Exception as e:  # server busy, timeout, etc.
                last_err = e
                wait = 10 * (2 ** attempt)
                print(f"[osm]   {url} failed ({type(e).__name__}); retry in {wait}s", flush=True)
                time.sleep(wait)
    raise RuntimeError(f"All Overpass servers failed: {last_err}")


def main() -> None:
    cfg = load_config()
    ensure_dirs()
    bbox = bbox_tuple(cfg)
    clip_poly = box(*bbox)
    ox.settings.use_cache = True
    ox.settings.cache_folder = str(RAW_DIR / "osm" / "cache")
    ox.settings.requests_timeout = 300

    only = set(sys.argv[1:])  # optional: download just some layers, e.g. `buildings roads`
    for name, tags in LAYERS.items():
        if only and name not in only:
            continue
        print(f"[osm] downloading {name} ...", flush=True)
        gdf = fetch(bbox, tags)
        gdf = gdf.reset_index()
        cols = ["element", "id"] + [c for c in KEEP[name] if c in gdf.columns] + ["geometry"]
        gdf = gdf[cols].copy()
        gdf["osm_id"] = gdf["element"].str[0] + gdf["id"].astype(str)
        gdf = gdf.drop(columns=["element", "id"])

        if name == "buildings":
            gdf = gdf[gdf.geom_type.isin(["Polygon", "MultiPolygon"])]
        elif name == "roads":
            gdf = gdf[gdf.geom_type.isin(["LineString", "MultiLineString"])]

        gdf = gpd.clip(gdf, clip_poly)
        gdf = gdf[~gdf.geometry.is_empty]
        out = RAW_DIR / "osm" / f"{name}.geojson"
        gdf.to_file(out, driver="GeoJSON")
        print(f"[osm]   {name}: {len(gdf):,} features -> {out.relative_to(RAW_DIR.parent.parent)}")


if __name__ == "__main__":
    main()
