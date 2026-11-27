"""Season check for the paper: does the March-June window mix pre-monsoon and monsoon-onset conditions?

The main LST target is the median of clear Landsat 8/9 pixels, March-June 2019-2025. The monsoon usually
reaches Kathmandu in mid-June, so this script compares that composite with March-May only, with each
month on its own and with per-scene anomaly composites (each scene minus its own area mean), then refits
the heat model on each to see whether the conclusions change. It also saves the alternative maps on the
grid for the planner stability test (E5 in web/experiments/run.ts).

Needs Earth Engine (same login as 03_gee_export.py). Does not touch the main data files.

Run:  .venv/Scripts/python pipeline/09_season_check.py
Out:  data/raw/gee/season/*.tif, research/results/season_check.json,
      research/results/maps/lst_alternatives.json
"""
from __future__ import annotations

import importlib
import json

import ee
import numpy as np

from common import PROCESSED_DIR, RAW_DIR, ROOT, ensure_dirs, load_config

gx = importlib.import_module("03_gee_export")
gb = importlib.import_module("04_build_grid")
tm = importlib.import_module("07_train_models")
e2 = importlib.import_module("08_validate")

SEASON_DIR = RAW_DIR / "gee" / "season"
WINDOWS = {"mar": (3, 3), "apr": (4, 4), "may": (5, 5), "jun": (6, 6), "mar_may": (3, 5),
           "mar_jun_scene_anomaly": (3, 6), "mar_may_scene_anomaly": (3, 5)}
# A scene enters the anomaly composites only if at least this share of the area is clear in it.
MIN_CLEAR_SHARE = 0.5


def scene_anomalies(col, region):
    """Each scene minus its own area-mean LST, so the composite is not biased by which dates were clear
    over which cells (March is ~8 C cooler than May; cloud gaps differ from cell to cell)."""
    total = ee.Number(ee.Image.constant(1).reduceRegion(ee.Reducer.count(), region, 90).get("constant"))

    def norm(img):
        s = img.select("lst_c").reduceRegion(ee.Reducer.mean().combine(ee.Reducer.count(), sharedInputs=True), region, 90)
        # Fully cloudy scenes give a null mean; give them 0 clear share so the filter drops them.
        m = ee.Number(ee.Algorithms.If(s.get("lst_c_mean"), s.get("lst_c_mean"), 0))
        c = ee.Number(ee.Algorithms.If(s.get("lst_c_count"), s.get("lst_c_count"), 0))
        # toFloat(): each scene's value range differs after subtracting, and median() needs one band type.
        return img.select("lst_c").subtract(m).toFloat().set("clear_share", c.divide(total))

    return col.map(norm).filter(ee.Filter.gte("clear_share", MIN_CLEAR_SHARE))


def corr(a, b):
    ok = np.isfinite(a) & np.isfinite(b)
    return round(float(np.corrcoef(a[ok], b[ok])[0, 1]), 3)


def hottest(a, share=0.1):
    ok = np.flatnonzero(np.isfinite(a))
    k = max(1, int(round(share * len(ok))))
    return set(ok[np.argsort(a[ok])[-k:]].tolist())


def main() -> None:
    cfg = load_config()
    ensure_dirs()
    SEASON_DIR.mkdir(parents=True, exist_ok=True)
    gx.init(cfg)
    b = cfg["bbox"]
    region = ee.Geometry.Rectangle([b["west"], b["south"], b["east"], b["north"]])
    crs, cell = cfg["crs_metric"], cfg["grid_size_m"]

    scenes = {}
    for name, months in WINDOWS.items():
        col = gx.landsat_collection(region, {**cfg, "season_months": list(months)})
        if name.endswith("scene_anomaly"):
            col = scene_anomalies(col, region)
        scenes[name] = int(col.size().getInfo())
        if (SEASON_DIR / f"lst_{name}.tif").exists():
            print(f"[season] {name}: using existing download")
            continue
        img = col.select("lst_c").median().addBands(col.select("lst_c").count().rename("clear_obs"))
        gx.download(img.toFloat(), f"season/lst_{name}", region, crs, cell)

    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    meta, layers = grid["meta"], grid["layers"]
    rows, cols = meta["rows"], meta["cols"]
    n = rows * cols
    transform, r2, c2, crs_g = gb.make_grid(cfg)
    assert (r2, c2) == (rows, cols), "season rasters must sit on the same grid as grid.json"
    main_lst = tm.arr(layers, "lst", n)
    maps, clear = {}, {}
    for name in WINDOWS:
        path = SEASON_DIR / f"lst_{name}.tif"
        maps[name] = gb.read_onto_grid(path, transform, rows, cols, crs_g).ravel().astype(float)
        clear[name] = gb.read_onto_grid(path, transform, rows, cols, crs_g, gb.Resampling.nearest, 2).ravel()

    per_window = {}
    for name, a in maps.items():
        per_window[name] = {
            "scenes": scenes[name],
            "mean_clear_obs_per_cell": round(float(np.nanmean(clear[name])), 1),
            "mean_lst_c": round(float(np.nanmean(a)), 2),
            "sd_lst_c": round(float(np.nanstd(a)), 2),
            "corr_with_main_mar_jun": corr(a, main_lst),
            "jaccard_hottest_10pct_vs_main": round(len(hottest(a) & hottest(main_lst)) / len(hottest(a) | hottest(main_lst)), 3),
        }
        print(f"[season] {name:<8} {per_window[name]}")

    # Refit on March-May and compare with the main target.
    feats = [f for f in tm.FEATURES if f == "log_dist_water" or f in layers]
    signs = [tm.FEATURES[f] for f in feats]
    X = tm.design(layers, n, feats)
    refits = {}
    targets = [("main_mar_jun", main_lst)] + [(k, maps[k]) for k in ("mar_may", "mar_jun_scene_anomaly", "mar_may_scene_anomaly")]
    for name, y in targets:
        ok = np.isfinite(y)
        idx = np.flatnonzero(ok)
        folds = tm.block_folds(rows, cols, idx, 20)
        make = lambda: tm.SignedLinear(signs)
        cv = e2.metrics(y[ok], e2.oof_predictions(make, X[ok], y[ok], folds))
        lin = make().fit(X[ok], y[ok])
        eff = tm.model_tree_effect(lin.predict, layers, rows, cols, feats)
        top = sorted(zip(feats, lin.coef), key=lambda t: -abs(t[1]))[:8]
        refits[name] = {
            "block_cv_600m": cv,
            "tree_effect_c_per_10pp_canopy_90m_block": round(eff, 3),
            "largest_coefficients_c_per_sd": {f: round(float(c), 3) for f, c in top},
        }
        print(f"[season] refit {name}: CV {cv}, tree effect {eff:+.3f} C per +10 pp")

    out = {
        "main_target": f"median clear-sky Landsat 8/9 LST, months {cfg['season_months']}, years {cfg['years']}",
        "windows": per_window,
        "refit": refits,
    }
    path = ROOT / "research" / "results" / "season_check.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    # Alternative heat maps on the grid, for the planner stability test (web/experiments/run.ts, E5).
    alt = {k: [None if not np.isfinite(v) else round(float(v), 3) for v in maps[k]]
           for k in ("mar_may", "mar_jun_scene_anomaly", "mar_may_scene_anomaly")}
    (path.parent / "maps").mkdir(exist_ok=True)
    (path.parent / "maps" / "lst_alternatives.json").write_text(json.dumps(alt), encoding="utf-8")
    path.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"[season] wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
