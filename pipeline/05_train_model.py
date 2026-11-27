"""Phase 4: train the heat model that powers the live estimate.

Model: a linear model on standardised features with *physically signed* coefficients
(e.g. more trees or water can only cool, more built-up can only warm), fitted with a small
ridge penalty. It is simple enough to run in the browser in a few lines and easy to explain.

Validation: spatial block cross-validation (whole ~600 m blocks held out), which is far more
honest than a random split for map data.

Run:  .venv/Scripts/python pipeline/05_train_model.py
In:   data/processed/grid.json   (needs the 'lst' layer from Earth Engine)
Out:  data/processed/model.json  (also copied to web/public/data/)
"""
from __future__ import annotations

import json
import shutil
import sys

import numpy as np
from scipy.optimize import lsq_linear
from sklearn.ensemble import HistGradientBoostingRegressor

from common import PROCESSED_DIR, WEB_DATA_DIR

# feature -> allowed sign of its coefficient (-1: can only cool, +1: can only warm, 0: free)
FEATURES: dict[str, int] = {
    "tree_frac": -1,
    "green_low_frac": -1,
    "water_frac": -1,
    "built_frac": +1,
    "bare_frac": 0,
    "albedo": -1,
    "elev": -1,
    "bldg_cover": +1,
    "bldg_height_mean": 0,
    "road_frac": +1,
    "log_dist_water": +1,
    "tree_frac_r100": -1,
    "tree_frac_r300": -1,
    "green_low_frac_r100": -1,
    "green_low_frac_r300": -1,
    "water_frac_r100": -1,
    "water_frac_r300": -1,
    "built_frac_r100": +1,
    "built_frac_r300": +1,
}

LABELS = {
    "tree_frac": "tree cover", "green_low_frac": "grass & shrubs", "water_frac": "water",
    "built_frac": "built-up surface", "bare_frac": "bare ground", "albedo": "surface brightness",
    "elev": "elevation", "bldg_cover": "building footprint", "bldg_height_mean": "building height",
    "road_frac": "road surface", "log_dist_water": "distance from water",
    "tree_frac_r100": "trees within 100 m", "tree_frac_r300": "trees within 300 m",
    "green_low_frac_r100": "grass within 100 m", "green_low_frac_r300": "grass within 300 m",
    "water_frac_r100": "water within 100 m", "water_frac_r300": "water within 300 m",
    "built_frac_r100": "built-up within 100 m", "built_frac_r300": "built-up within 300 m",
}

BLOCK = 20     # cells per block side (20 x 30 m = 600 m)
FOLDS = 5
ALPHAS = [0.1, 1, 10, 50]


def arr(layers, name, n):
    v = layers.get(name)
    return np.full(n, np.nan) if v is None else np.array([np.nan if x is None else x for x in v], float)


def design(layers, n):
    cols = {}
    for f in FEATURES:
        if f == "log_dist_water":
            cols[f] = np.log1p(arr(layers, "dist_water_m", n))
        else:
            cols[f] = arr(layers, f, n)
    return np.column_stack([cols[f] for f in FEATURES])


def fit(X, y, alpha):
    mu, sd = X.mean(0), X.std(0)
    sd[sd == 0] = 1
    Z = (X - mu) / sd
    ym = y.mean()
    k = Z.shape[1]
    A = np.vstack([Z, np.sqrt(alpha) * np.eye(k)])
    b = np.concatenate([y - ym, np.zeros(k)])
    signs = np.array(list(FEATURES.values()))
    lo = np.where(signs > 0, 0, -np.inf)
    hi = np.where(signs < 0, 0, np.inf)
    res = lsq_linear(A, b, bounds=(lo, hi))
    return {"mean": mu, "std": sd, "coef": res.x, "intercept": ym}


def predict(m, X):
    return m["intercept"] + ((X - m["mean"]) / m["std"]) @ m["coef"]


def block_folds(rows, cols, idx):
    r, c = np.divmod(idx, cols)
    block = (r // BLOCK) * 1000 + (c // BLOCK)
    uniq = np.unique(block)
    rng = np.random.default_rng(42)
    fold_of = dict(zip(uniq, rng.integers(0, FOLDS, len(uniq))))
    return np.array([fold_of[b] for b in block])


def metrics(y, p):
    ss_res = ((y - p) ** 2).sum()
    ss_tot = ((y - y.mean()) ** 2).sum()
    return 1 - ss_res / ss_tot, np.abs(y - p).mean()


def main() -> None:
    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    meta, layers = grid["meta"], grid["layers"]
    n = meta["rows"] * meta["cols"]
    if "lst" not in layers:
        sys.exit("grid.json has no 'lst' layer yet. Run 03_gee_export.py and 04_build_grid.py first.")

    X = design(layers, n)
    y = arr(layers, "lst", n)
    clear = arr(layers, "clear_obs", n)
    ok = np.isfinite(y) & np.isfinite(X).all(1)
    if np.isfinite(clear).any():
        ok &= np.nan_to_num(clear) >= 3
    idx = np.flatnonzero(ok)
    X, y = X[ok], y[ok]
    print(f"[model] training cells: {len(y):,} of {n:,}; LST mean {y.mean():.2f} C, sd {y.std():.2f} C")

    folds = block_folds(meta["rows"], meta["cols"], idx)
    best = None
    for alpha in ALPHAS:
        oof = np.empty_like(y)
        for k in range(FOLDS):
            tr, te = folds != k, folds == k
            oof[te] = predict(fit(X[tr], y[tr], alpha), X[te])
        r2, mae = metrics(y, oof)
        print(f"[model] alpha={alpha:<5} spatial-CV R2={r2:.3f}  MAE={mae:.2f} C")
        if best is None or mae < best[2]:
            best = (alpha, r2, mae)
    alpha, cv_r2, cv_mae = best

    # Non-linear benchmark (for the write-up only; the app uses the linear model).
    oof = np.empty_like(y)
    for k in range(FOLDS):
        tr, te = folds != k, folds == k
        gbm = HistGradientBoostingRegressor(max_iter=200, max_depth=4, learning_rate=0.08, random_state=0)
        oof[te] = gbm.fit(X[tr], y[tr]).predict(X[te])
    gbm_r2, gbm_mae = metrics(y, oof)
    print(f"[model] benchmark gradient boosting: spatial-CV R2={gbm_r2:.3f}  MAE={gbm_mae:.2f} C")

    m = fit(X, y, alpha)
    in_r2, in_mae = metrics(y, predict(m, X))
    print(f"[model] final (alpha={alpha}) in-sample R2={in_r2:.3f} MAE={in_mae:.2f} C")
    print("[model] effect of +1 standard deviation of each feature (C):")
    for f, c, s in sorted(zip(FEATURES, m["coef"], m["std"]), key=lambda t: t[1]):
        if abs(c) > 1e-6:
            print(f"          {f:<22} {c:+.3f}   (1 sd = {s:.3g})")

    out = {
        "type": "signed_linear",
        "target": "summer daytime land surface temperature (C), Landsat 8/9, Mar-Jun",
        "features": list(FEATURES),
        "labels": LABELS,
        "transforms": {"log_dist_water": "log1p(dist_water_m)"},
        "mean": m["mean"].round(6).tolist(),
        "std": m["std"].round(6).tolist(),
        "coef": m["coef"].round(6).tolist(),
        "intercept": round(float(m["intercept"]), 6),
        "alpha": alpha,
        "cv": {"r2": round(float(cv_r2), 3), "mae_c": round(float(cv_mae), 2),
               "method": f"spatial block CV, {FOLDS} folds, {BLOCK * meta['cell_m']:.0f} m blocks"},
        "benchmark_gbm_cv": {"r2": round(float(gbm_r2), 3), "mae_c": round(float(gbm_mae), 2)},
        "n_train": int(len(y)),
    }
    path = PROCESSED_DIR / "model.json"
    path.write_text(json.dumps(out, indent=1), encoding="utf-8")
    shutil.copy(path, WEB_DATA_DIR / "model.json")
    print(f"[model] wrote {path}")


if __name__ == "__main__":
    main()
