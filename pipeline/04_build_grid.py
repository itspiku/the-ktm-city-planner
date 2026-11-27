"""Phase 3: build the 30 m analysis grid that drives the model and the app.

Inputs (whatever exists is used):
  data/raw/gee/{lst,albedo,ndvi,elevation,worldcover,population,obh}.tif   (from 03_gee_export.py)
  data/processed/{buildings,roads,green,water}.geojson                      (from 02_buildings_heights.py)
  data/processed/heritage.geojson                                           (hand-drawn, approximate)

Run:  .venv/Scripts/python pipeline/04_build_grid.py
Out:  data/processed/grid.json  (also copied to web/public/data/)

grid.json layout (column-oriented so the browser can use typed arrays):
  meta      rows, cols, cell_m, crs, transform, feature list, which inputs were found
  vertices  lon/lat of the (rows+1) x (cols+1) grid corners; cell (r, c) uses
            corners [r][c], [r][c+1], [r+1][c+1], [r+1][c]
  layers    {name: [value per cell, row-major]}
"""
from __future__ import annotations

import json
import math
import shutil

import geopandas as gpd
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import Affine, from_origin
from rasterio.warp import Resampling, reproject
from scipy import ndimage

from common import PROCESSED_DIR, RAW_DIR, WEB_DATA_DIR, ensure_dirs, load_config

GEE = RAW_DIR / "gee"
SUB = 10  # sub-pixels per cell side for vector -> fraction rasterisation (3 m at 30 m cells)

# Approximate road surface widths (m) by OSM highway class.
ROAD_WIDTH = {
    "trunk": 14, "primary": 12, "secondary": 10, "tertiary": 8, "residential": 6,
    "unclassified": 6, "living_street": 5, "service": 4, "pedestrian": 6, "footway": 2,
    "path": 1.5, "steps": 2, "track": 3, "cycleway": 2,
}
NEIGHBOURHOOD_RADII = (100, 300, 600)  # metres; the browser engine reads these from model.json
PEDESTRIAN = {"footway", "pedestrian", "living_street", "residential", "tertiary", "steps", "path"}

# ESA WorldCover classes -> our land-cover groups.
WC_GROUPS = {
    "tree_frac": [10],
    "green_low_frac": [20, 30, 40, 90, 95, 100],  # shrub, grass, crop, wetland, mangrove, moss
    "built_frac": [50],
    "bare_frac": [60],
    "water_frac": [80],
}


# --------------------------------------------------------------------------- grid
def make_grid(cfg):
    """Master grid: the LST raster if present, else the bbox snapped to the cell size in UTM."""
    lst_path = GEE / "lst.tif"
    if lst_path.exists():
        with rasterio.open(lst_path) as src:
            return src.transform, src.height, src.width, src.crs.to_string()
    b, cell, crs = cfg["bbox"], cfg["grid_size_m"], cfg["crs_metric"]
    tf = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    xs, ys = tf.transform([b["west"], b["east"], b["west"], b["east"]],
                          [b["south"], b["south"], b["north"], b["north"]])
    x0, x1 = math.floor(min(xs) / cell) * cell, math.ceil(max(xs) / cell) * cell
    y0, y1 = math.floor(min(ys) / cell) * cell, math.ceil(max(ys) / cell) * cell
    cols, rows = int((x1 - x0) / cell), int((y1 - y0) / cell)
    return from_origin(x0, y1, cell, cell), rows, cols, crs


def read_onto_grid(path, transform, rows, cols, crs, resampling=Resampling.bilinear, band=1):
    dst = np.full((rows, cols), np.nan, dtype="float32")
    with rasterio.open(path) as src:
        reproject(
            source=rasterio.band(src, band), destination=dst,
            src_transform=src.transform, src_crs=src.crs, src_nodata=src.nodata,
            dst_transform=transform, dst_crs=crs, dst_nodata=np.nan, resampling=resampling,
        )
    return dst


def fraction_from_classes(path, classes, transform, rows, cols, crs):
    """Share of each cell covered by the given raster classes (averaged from 10 m)."""
    with rasterio.open(path) as src:
        data = src.read(1)
        mask = np.isin(data, classes).astype("float32")
        dst = np.zeros((rows, cols), dtype="float32")
        reproject(source=mask, destination=dst, src_transform=src.transform, src_crs=src.crs,
                  dst_transform=transform, dst_crs=crs, resampling=Resampling.average)
    return dst


def fine_transform(transform: Affine) -> Affine:
    return Affine(transform.a / SUB, transform.b, transform.c, transform.d, transform.e / SUB, transform.f)


def coarsen(fine: np.ndarray, rows: int, cols: int, how="mean") -> np.ndarray:
    blocks = fine.reshape(rows, SUB, cols, SUB)
    return blocks.mean(axis=(1, 3)) if how == "mean" else blocks.sum(axis=(1, 3))


def vector_fraction(gdf, transform, rows, cols, values=None):
    """Fraction of each cell covered by polygons (rasterised at 3 m then averaged)."""
    if gdf is None or gdf.empty:
        return np.zeros((rows, cols), dtype="float32")
    shapes = [(g, 1) for g in gdf.geometry] if values is None else list(zip(gdf.geometry, values))
    fine = rasterize(shapes, out_shape=(rows * SUB, cols * SUB), transform=fine_transform(transform),
                     fill=0, dtype="float32")
    return coarsen(fine, rows, cols)


def load_vec(name, crs):
    p = PROCESSED_DIR / f"{name}.geojson"
    if not p.exists():
        return None
    g = gpd.read_file(p)
    return g.to_crs(crs) if not g.empty else g


# ------------------------------------------------------------------ neighbourhood
def disk(radius_cells: float) -> np.ndarray:
    r = int(math.ceil(radius_cells))
    y, x = np.mgrid[-r:r + 1, -r:r + 1]
    return (x * x + y * y <= radius_cells * radius_cells).astype("float32")


def focal_mean(a: np.ndarray, radius_m: float, cell: float) -> np.ndarray:
    """Mean over a disk, counting only in-bounds cells (same rule as the browser code)."""
    k = disk(radius_m / cell)
    vals = np.nan_to_num(a, nan=0.0)
    s = ndimage.convolve(vals, k, mode="constant", cval=0.0)
    n = ndimage.convolve(np.ones_like(vals), k, mode="constant", cval=0.0)
    return s / n


# ---------------------------------------------------------------------------- main
def main() -> None:
    cfg = load_config()
    ensure_dirs()
    transform, rows, cols, crs = make_grid(cfg)
    cell = abs(transform.a)
    print(f"[grid] {rows} x {cols} cells of {cell:.0f} m ({rows * cols:,} cells), {crs}")
    L: dict[str, np.ndarray] = {}
    found: dict[str, bool] = {}

    # --- satellite layers
    for name, path, band, rs in [
        ("lst", GEE / "lst.tif", 1, Resampling.bilinear),
        ("clear_obs", GEE / "lst.tif", 2, Resampling.nearest),
        ("albedo", GEE / "albedo.tif", 1, Resampling.bilinear),
        ("ndvi", GEE / "ndvi.tif", 1, Resampling.bilinear),
        ("elev", GEE / "elevation.tif", 1, Resampling.bilinear),
    ]:
        found[name] = path.exists()
        if path.exists():
            L[name] = read_onto_grid(path, transform, rows, cols, crs, rs, band)

    wc = GEE / "worldcover.tif"
    found["worldcover"] = wc.exists()
    if wc.exists():
        for name, classes in WC_GROUPS.items():
            L[name] = fraction_from_classes(wc, classes, transform, rows, cols, crs)

    # Meta 1 m canopy height (already averaged to 10 m shares in GEE) -> 30 m.
    can = GEE / "canopy.tif"
    found["canopy"] = can.exists()
    if can.exists():
        L["canopy_share"] = np.clip(read_onto_grid(can, transform, rows, cols, crs, Resampling.average, 1), 0, 1)
        L["canopy_h"] = read_onto_grid(can, transform, rows, cols, crs, Resampling.average, 2)

    # Dynamic World probabilities and summer LST, early (2014-18) vs late (2022-25): for validation.
    for period in ("early", "late"):
        dwp = GEE / f"dw_{period}.tif"
        if dwp.exists():
            for k, band in enumerate(["trees", "built", "grass", "bare", "water"], start=1):
                L[f"dw_{band}_{period}"] = read_onto_grid(dwp, transform, rows, cols, crs, Resampling.average, k)
        lp = GEE / f"lst_{period}.tif"
        if lp.exists():
            L[f"lst_{period}"] = read_onto_grid(lp, transform, rows, cols, crs, Resampling.bilinear, 1)

    pop = GEE / "population.tif"
    found["population"] = pop.exists()
    if pop.exists():
        # WorldPop is people per 100 m cell: average density, then scale to cell area.
        dens = read_onto_grid(pop, transform, rows, cols, crs, Resampling.average)
        L["pop"] = np.nan_to_num(dens) * (cell * cell) / (100 * 100)

    # --- OSM layers
    bld = load_vec("buildings", crs)
    roads = load_vec("roads", crs)
    green = load_vec("green", crs)
    water = load_vec("water", crs)
    heritage = load_vec("heritage", crs)

    L["bldg_cover"] = vector_fraction(bld, transform, rows, cols)
    if bld is not None and not bld.empty:
        h_sum = vector_fraction(bld, transform, rows, cols, values=bld["height_m"].astype(float))
        with np.errstate(invalid="ignore", divide="ignore"):
            L["bldg_height_mean"] = np.where(L["bldg_cover"] > 0, h_sum / L["bldg_cover"], 0)
    else:
        L["bldg_height_mean"] = np.zeros((rows, cols), "float32")

    if roads is not None and not roads.empty:
        widths = roads["highway"].map(ROAD_WIDTH).fillna(4).astype(float)
        road_polys = roads.geometry.buffer(widths / 2, cap_style="flat")
        L["road_frac"] = np.minimum(vector_fraction(gpd.GeoDataFrame(geometry=road_polys), transform, rows, cols), 1)
        ped = roads[roads["highway"].isin(PEDESTRIAN)]
        # Pedestrian street length per cell: rasterise buffered lines, count sub-pixels x 3 m.
        ped_polys = gpd.GeoDataFrame(geometry=ped.geometry.buffer(cell / SUB / 2))
        L["ped_len_m"] = vector_fraction(ped_polys, transform, rows, cols) * SUB * cell
    else:
        L["road_frac"] = np.zeros((rows, cols), "float32")
        L["ped_len_m"] = np.zeros((rows, cols), "float32")

    osm_green = vector_fraction(green, transform, rows, cols)
    water_polys = None
    if water is not None and not water.empty:
        polys = water[water.geom_type.isin(["Polygon", "MultiPolygon"])].geometry
        lines = water[~water.geom_type.isin(["Polygon", "MultiPolygon"])].geometry.buffer(6)
        water_polys = gpd.GeoDataFrame(geometry=list(polys) + list(lines), crs=crs)
    osm_water = vector_fraction(water_polys, transform, rows, cols)

    # Land cover: prefer WorldCover; fill from OSM where WorldCover is missing.
    if not found["worldcover"]:
        L["water_frac"] = osm_water
        L["tree_frac"] = osm_green * 0.5
        L["green_low_frac"] = osm_green * 0.5
        L["built_frac"] = np.clip(L["bldg_cover"] + L["road_frac"], 0, 1)
        L["bare_frac"] = np.zeros((rows, cols), "float32")
    else:
        L["water_frac"] = np.maximum(L["water_frac"], osm_water)

    # Trees: use the 1 m canopy map where available (sees street trees that 10 m land cover misses).
    if "canopy_share" in L and found["worldcover"]:
        L["tree_frac_wc"] = L["tree_frac"].copy()
        L["tree_frac"] = L["canopy_share"].copy()
        # Grass/shrub can't sit under the same canopy share; scale it into the remaining space.
        L["green_low_frac"] = np.minimum(L["green_low_frac"], np.clip(1 - L["tree_frac"], 0, 1))
    # Keep land-cover shares consistent (sum <= 1), as the browser engine does after edits.
    base = ["tree_frac", "green_low_frac", "built_frac", "bare_frac", "water_frac"]
    tot = sum(np.clip(L[k], 0, None) for k in base)
    over = tot > 1
    for k in base:
        L[k] = np.where(over, np.clip(L[k], 0, None) / np.where(over, tot, 1), L[k]).astype("float32")

    # Terrain: slope and "northness" (north-facing slopes get less sun).
    if "elev" in L:
        gy, gx_ = np.gradient(np.nan_to_num(L["elev"], nan=np.nanmean(L["elev"])), cell)
        # Rows run north -> south, so a positive gy means terrain rises toward the south (north-facing).
        L["slope_deg"] = np.degrees(np.arctan(np.hypot(gx_, gy))).astype("float32")
        aspect_north = gy / np.maximum(np.hypot(gx_, gy), 1e-6)
        L["northness"] = (aspect_north * np.sin(np.radians(L["slope_deg"]))).astype("float32")

    # Exposure & plantable space from OSM.
    ex = load_vec("exposure", crs)
    if ex is not None and not ex.empty:
        def count(kinds):
            pts = ex[ex["kind"].isin(kinds)]
            out = np.zeros((rows, cols), "float32")
            if pts.empty:
                return out
            inv = ~transform
            for g in pts.geometry:
                p = g.representative_point()
                c, r = inv * (p.x, p.y)
                r, c = int(r), int(c)
                if 0 <= r < rows and 0 <= c < cols:
                    out[r, c] += 1
            return out
        L["n_vulnerable"] = count(["school", "college", "university", "kindergarten", "hospital", "clinic", "doctors"])
        L["n_shops"] = count(["shop", "marketplace"])
        L["n_transit"] = count(["bus_stop", "bus_station"])
    parking = None
    exr = PROCESSED_DIR.parent / "raw" / "osm" / "exposure.geojson"
    if exr.exists():
        exp_poly = gpd.read_file(exr).to_crs(crs)
        exp_poly = exp_poly[exp_poly.geom_type.isin(["Polygon", "MultiPolygon"])]
        if "amenity" in exp_poly.columns:
            parking = exp_poly[exp_poly["amenity"] == "parking"]
        if "landuse" in exp_poly.columns:
            L["retail_share"] = vector_fraction(exp_poly[exp_poly["landuse"].isin(["retail", "commercial"])], transform, rows, cols)
    L["parking_share"] = vector_fraction(parking, transform, rows, cols)

    if roads is not None and not roads.empty:
        # Length (m) of roads wide enough for street trees on their verges.
        wide = roads[roads["highway"].isin(["trunk", "primary", "secondary", "tertiary"])]
        wide_polys = gpd.GeoDataFrame(geometry=wide.geometry.buffer(cell / SUB / 2))
        L["wide_road_len_m"] = vector_fraction(wide_polys, transform, rows, cols) * SUB * cell

    L["open_space"] = (osm_green > 0.3).astype("float32")
    L["heritage"] = (vector_fraction(heritage, transform, rows, cols) > 0.3).astype("float32")

    # Distance to water (m) from cells that are at least 30% water.
    is_water = L["water_frac"] >= 0.3
    L["dist_water_m"] = (ndimage.distance_transform_edt(~is_water) * cell).astype("float32") \
        if is_water.any() else np.full((rows, cols), 5000, "float32")

    # Neighbourhood context (lets the model learn how far parks and ponds cool).
    for base in ("tree_frac", "green_low_frac", "built_frac", "water_frac"):
        for radius in NEIGHBOURHOOD_RADII:
            L[f"{base}_r{radius}"] = focal_mean(L[base], radius, cell)

    # --- grid vertices in lon/lat
    to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
    cc, rr = np.meshgrid(np.arange(cols + 1), np.arange(rows + 1))
    xs = transform.c + cc * transform.a
    ys = transform.f + rr * transform.e
    lon, lat = to_ll.transform(xs, ys)

    def pack(a):
        a = np.asarray(a, dtype="float64").ravel()
        return [None if not np.isfinite(v) else round(float(v), 4) for v in a]

    out = {
        "meta": {
            "rows": rows, "cols": cols, "cell_m": cell, "crs": crs,
            "transform": list(transform)[:6],
            "inputs_found": found,
            "layers": sorted(L.keys()),
        },
        "vertices": {"lon": [round(float(v), 6) for v in lon.ravel()],
                     "lat": [round(float(v), 6) for v in lat.ravel()]},
        "layers": {k: pack(v) for k, v in sorted(L.items())},
    }
    path = PROCESSED_DIR / "grid.json"
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    # The web app doesn't need the validation-only layers.
    web_skip = lambda k: k.startswith("dw_") or k in ("lst_early", "lst_late", "tree_frac_wc")
    web = {**out, "layers": {k: v for k, v in out["layers"].items() if not web_skip(k)}}
    web["meta"] = {**out["meta"], "layers": [k for k in out["meta"]["layers"] if not web_skip(k)]}
    (WEB_DATA_DIR / "grid.json").write_text(json.dumps(web, separators=(",", ":")), encoding="utf-8")
    print(f"[grid] wrote {path.name}: {path.stat().st_size / 1e6:.1f} MB "
          f"(web copy {(WEB_DATA_DIR / 'grid.json').stat().st_size / 1e6:.1f} MB)")
    print(f"[grid] inputs found: {found}")
    if "lst" in L:
        v = L["lst"][np.isfinite(L["lst"])]
        print(f"[grid] LST range {v.min():.1f} - {v.max():.1f} C, mean {v.mean():.1f} C")


if __name__ == "__main__":
    main()
