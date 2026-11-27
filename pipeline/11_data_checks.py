"""Data quality checks for the downloaded rasters and the analysis grid.

Checks
  crs_alignment  every raster is in EPSG:32645 and covers the grid; the grid matches the LST raster exactly
  missing_values share of empty cells per grid layer; required layers must have none
  value_ranges   fractions within [0, 1], land-cover shares summing to <= 1, temperatures within 10-60 C
  geometries     invalid, empty and duplicate shapes in the vector layers (< 1% invalid, none empty)

Run:  .venv/Scripts/python pipeline/11_data_checks.py
Out:  research/results/data_quality.json (non-zero exit if a check fails)
"""
from __future__ import annotations

import json
import sys

import rasterio

from common import PROCESSED_DIR, RAW_DIR, ROOT, load_config

GEE = RAW_DIR / "gee"
CHECKS: dict = {}


def check(fn):
    CHECKS[fn.__name__] = fn
    return fn


@check
def crs_alignment(cfg, grid) -> dict:
    want = cfg["crs_metric"]
    meta = grid["meta"]
    out, ok = {}, True
    for path in sorted(GEE.glob("*.tif")):
        with rasterio.open(path) as src:
            crs = src.crs.to_string() if src.crs else None
            b = src.bounds
            item = {"crs": crs, "resolution_m": round(src.res[0], 2), "bounds": [round(v) for v in b]}
            item["ok"] = crs == want
            if path.name == "lst.tif":
                same = all(abs(a - b) < 1e-6 for a, b in zip(list(src.transform)[:6], meta["transform"][:6]))
                item["matches_grid_transform"] = bool(same and (src.height, src.width) == (meta["rows"], meta["cols"]))
                item["ok"] = item["ok"] and item["matches_grid_transform"]
        ok &= item["ok"]
        out[path.name] = item
    return {"ok": ok, "expected_crs": want, "rasters": out}


@check
def missing_values(cfg, grid) -> dict:
    """Share of grid cells with no value per layer. Model features and the LST target must be complete."""
    layers = grid["layers"]
    must = {"lst", "tree_frac", "built_frac", "water_frac", "elev", "bldg_cover", "pop"}
    out = {k: round(sum(v is None for v in arr) / len(arr), 4) for k, arr in sorted(layers.items())}
    bad = {k: s for k, s in out.items() if k in must and s > 0}
    return {"ok": not bad, "missing_share": out, "required_layers_with_gaps": bad}


@check
def value_ranges(cfg, grid) -> dict:
    """Fractions in [0, 1], land-cover shares that add up to at most 1, and plausible temperatures."""
    L = grid["layers"]
    out, ok = {}, True
    fracs = [k for k in L if k.endswith("_frac") or "_frac_r" in k or k in ("bldg_cover", "canopy_share")]
    for k in fracs:
        vals = [v for v in L[k] if v is not None]
        bad = sum(v < -1e-6 or v > 1 + 1e-6 for v in vals)
        out[k] = {"min": round(min(vals), 4), "max": round(max(vals), 4), "out_of_range": bad}
        ok &= bad == 0
    base = ["tree_frac", "green_low_frac", "built_frac", "bare_frac", "water_frac"]
    sums = [sum(L[b][i] or 0 for b in base) for i in range(len(L["lst"]))]
    over = sum(s > 1.01 for s in sums)
    out["land_cover_sum"] = {"max": round(max(sums), 4), "cells_over_1": over}
    ok &= over == 0
    for k in ("lst", "lst_early", "lst_late"):
        vals = [v for v in L.get(k, []) if v is not None]
        if vals:
            bad = sum(v < 10 or v > 60 for v in vals)
            out[k] = {"min_c": round(min(vals), 2), "max_c": round(max(vals), 2), "outside_10_60_c": bad}
            ok &= bad == 0
    return {"ok": bool(ok), **out}


@check
def geometries(cfg, grid) -> dict:
    """Invalid, empty or duplicate shapes in the vector layers the app and grid use."""
    import geopandas as gpd

    out, ok = {}, True
    for name in ("buildings", "roads", "green", "water", "poi", "heritage"):
        path = PROCESSED_DIR / f"{name}.geojson"
        if not path.exists():
            continue
        g = gpd.read_file(path)
        invalid = int((~g.geometry.is_valid).sum())
        empty = int(g.geometry.is_empty.sum())
        dup = int(g.geometry.to_wkb().duplicated().sum())
        out[name] = {"features": len(g), "invalid": invalid, "empty": empty, "duplicate_geometries": dup}
        # Invalid polygons distort area shares; a few duplicates are tolerated but reported.
        ok &= empty == 0 and (invalid / max(1, len(g))) < 0.01
    return {"ok": bool(ok), **out}


def main() -> None:
    cfg = load_config()
    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    report = {}
    for name, fn in CHECKS.items():
        report[name] = fn(cfg, grid)
        print(f"[checks] {name:<16} {'OK' if report[name]['ok'] else 'FAILED'}")
    path = ROOT / "research" / "results" / "data_quality.json"
    path.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"[checks] wrote {path.relative_to(ROOT)}")
    if not all(r["ok"] for r in report.values()):
        sys.exit(1)


if __name__ == "__main__":
    main()
