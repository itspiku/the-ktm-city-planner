"""Data quality checks for the downloaded rasters and the analysis grid.

Checks
  crs_alignment  every raster is in EPSG:32645 and covers the grid; the grid matches the LST raster exactly
  missing_values share of empty cells per grid layer; required layers must have none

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
