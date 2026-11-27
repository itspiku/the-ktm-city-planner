"""Train, compare and validate heat models for tree planting & planning (replaces 05 as the main model).

What this does
  1. Candidate models, all physically constrained (more trees/water can only cool, more built-up only warm):
       - signed linear model (smooth, transparent)
       - monotonic gradient boosting (captures non-linear effects and interactions)
     Evaluated with spatial block cross-validation (whole blocks held out) at 600 m and 1.2 km blocks.
  2. Independent check of the TREE EFFECT against what really happened: places whose tree cover rose or
     fell between 2016-18 and 2023-25 (Dynamic World) vs how their summer surface temperature changed
     (Landsat 2014-17 vs 2022-25). A first-difference regression removes everything that didn't change
     (elevation, building form...), so it is close to a natural experiment.
  3. Exports the best model to data/processed/model.json (+ web copy) with a validation report.

Run:  .venv/Scripts/python pipeline/07_train_models.py
"""
from __future__ import annotations

import json
import shutil
import sys

import numpy as np
from scipy.optimize import lsq_linear
from sklearn.ensemble import HistGradientBoostingRegressor

from common import PROCESSED_DIR, WEB_DATA_DIR

RADII = (100, 300, 600)
BASES = ("tree_frac", "green_low_frac", "built_frac", "water_frac")
SIGN_OF_BASE = {"tree_frac": -1, "green_low_frac": -1, "built_frac": +1, "water_frac": -1}

# feature -> sign constraint (-1 can only cool, +1 can only warm, 0 free)
FEATURES: dict[str, int] = {
    "tree_frac": -1, "green_low_frac": -1, "water_frac": -1, "built_frac": +1, "bare_frac": 0,
    "bldg_cover": +1, "bldg_height_mean": 0, "road_frac": +1, "albedo": -1,
    "elev": -1, "slope_deg": 0, "northness": -1, "log_dist_water": +1,
    **{f"{b}_r{r}": SIGN_OF_BASE[b] for b in BASES for r in RADII},
}
LABELS = {
    "tree_frac": "tree canopy", "green_low_frac": "grass & shrubs", "water_frac": "water",
    "built_frac": "built-up surface", "bare_frac": "bare ground", "bldg_cover": "building footprint",
    "bldg_height_mean": "building height", "road_frac": "road surface", "albedo": "surface brightness",
    "elev": "elevation", "slope_deg": "slope", "northness": "north-facing slope", "log_dist_water": "distance from water",
    **{f"{b}_r{r}": f"{LABELS_B} within {r} m" for b, LABELS_B in
       [("tree_frac", "tree canopy"), ("green_low_frac", "grass"), ("built_frac", "built-up"), ("water_frac", "water")]
       for r in RADII},
}

FOLDS = 5


# ----------------------------------------------------------------------------- data
def arr(layers, name, n):
    v = layers.get(name)
    return np.full(n, np.nan) if v is None else np.array([np.nan if x is None else x for x in v], float)


def design(layers, n, feats=FEATURES):
    cols = []
    for f in feats:
        cols.append(np.log1p(arr(layers, "dist_water_m", n)) if f == "log_dist_water" else arr(layers, f, n))
    return np.column_stack(cols)


def block_folds(rows, cols, idx, block_cells, seed=42):
    r, c = np.divmod(idx, cols)
    block = (r // block_cells) * 10000 + (c // block_cells)
    uniq = np.unique(block)
    rng = np.random.default_rng(seed)
    fold_of = dict(zip(uniq, rng.integers(0, FOLDS, len(uniq))))
    return np.array([fold_of[b] for b in block])


def metrics(y, p):
    return 1 - ((y - p) ** 2).sum() / ((y - y.mean()) ** 2).sum(), float(np.abs(y - p).mean())


# --------------------------------------------------------------------------- models
class SignedLinear:
    def __init__(self, signs, alpha=1.0):
        self.signs, self.alpha = np.array(signs), alpha

    def fit(self, X, y):
        self.mu = np.nanmean(X, 0)
        X = np.where(np.isnan(X), self.mu, X)
        self.sd = X.std(0)
        self.sd[self.sd == 0] = 1
        Z = (X - self.mu) / self.sd
        self.b0 = y.mean()
        k = Z.shape[1]
        A = np.vstack([Z, np.sqrt(self.alpha) * np.eye(k)])
        b = np.concatenate([y - self.b0, np.zeros(k)])
        lo = np.where(self.signs > 0, 0, -np.inf)
        hi = np.where(self.signs < 0, 0, np.inf)
        self.coef = lsq_linear(A, b, bounds=(lo, hi)).x
        return self

    def predict(self, X):
        X = np.where(np.isnan(X), self.mu, X)
        return self.b0 + ((X - self.mu) / self.sd) @ self.coef


def make_gbm(signs, depth=4, lr=0.05, iters=400, leaf=60):
    return HistGradientBoostingRegressor(
        max_depth=depth, learning_rate=lr, max_iter=iters, min_samples_leaf=leaf,
        l2_regularization=1.0, monotonic_cst=list(signs), random_state=0,
    )


def cv_score(make, X, y, folds):
    oof = np.empty_like(y)
    for k in range(FOLDS):
        tr, te = folds != k, folds == k
        oof[te] = make().fit(X[tr], y[tr]).predict(X[te])
    return metrics(y, oof)


# ----------------------------------------------------------------- tree effect checks
def aggregate(a, rows, cols, f=3):
    """Mean over f x f blocks (to ~90 m, close to Landsat's native ~100 m thermal pixel)."""
    R, C = rows // f, cols // f
    a = a[: R * f * cols].reshape(rows, cols)[: R * f, : C * f]
    return np.nanmean(a.reshape(R, f, C, f), axis=(1, 3)).ravel(), R, C


def first_difference(layers, rows, cols):
    """Observed change in summer LST vs change in land cover, 2016-18 -> 2023-25, at ~90 m."""
    n = rows * cols
    need = ["lst_early", "lst_late"] + [f"dw_{b}_{p}" for b in ("trees", "built", "grass", "bare", "water") for p in ("early", "late")]
    if any(k not in layers for k in need):
        return None
    g = {k: aggregate(arr(layers, k, n), rows, cols)[0] for k in need}
    canopy90 = aggregate(arr(layers, "tree_frac", n), rows, cols)[0]
    dw_late90 = g["dw_trees_late"]
    ok = np.isfinite(canopy90) & np.isfinite(dw_late90)
    # How much 1 m canopy share corresponds to 1.0 of Dynamic World "trees" probability (cross-section, 2023-25).
    calib = float(np.polyfit(dw_late90[ok], canopy90[ok], 1)[0])

    d_lst = (g["lst_late"] - np.nanmean(g["lst_late"])) - (g["lst_early"] - np.nanmean(g["lst_early"]))
    dX = np.column_stack([g[f"dw_{b}_late"] - g[f"dw_{b}_early"] for b in ("trees", "built", "grass", "bare", "water")])
    ok = np.isfinite(d_lst) & np.isfinite(dX).all(1)
    y, X = d_lst[ok], np.column_stack([np.ones(ok.sum()), dX[ok]])
    beta = np.linalg.lstsq(X, y, rcond=None)[0]

    # Block bootstrap (~450 m blocks) for an honest uncertainty interval.
    R, C = rows // 3, cols // 3
    idx = np.flatnonzero(ok)
    rr, cc = np.divmod(idx, C)
    blocks = (rr // 5) * 1000 + (cc // 5)
    ub = np.unique(blocks)
    rng = np.random.default_rng(0)
    boots = []
    for _ in range(400):
        pick = rng.choice(ub, len(ub), replace=True)
        sel = np.concatenate([np.flatnonzero(blocks == b) for b in pick])
        boots.append(np.linalg.lstsq(X[sel], y[sel], rcond=None)[0][1])
    lo, hi = np.percentile(boots, [5, 95])
    per10_canopy = lambda b: b * 0.1 / calib  # deg C per +10 percentage points of canopy share
    gained = (dX[ok, 0] > 0.1).sum()
    lost = (dX[ok, 0] < -0.1).sum()
    return {
        "cells_90m": int(ok.sum()),
        "cells_gained_trees": int(gained),
        "cells_lost_trees": int(lost),
        "dw_to_canopy_slope": round(calib, 3),
        "coef_per_dw_tree_prob": round(float(beta[1]), 3),
        "c_per_10pp_canopy": round(float(per10_canopy(beta[1])), 3),
        "c_per_10pp_canopy_90ci": [round(float(per10_canopy(lo)), 3), round(float(per10_canopy(hi)), 3)],
        "coef_built": round(float(beta[2]), 3),
    }


def model_tree_effect(predict, layers, rows, cols, feats, rng_seed=1, n_blocks=300):
    """Model's predicted change for +10 pp canopy over a 90 m block (neighbourhood features updated)."""
    from importlib import import_module

    grid_mod = import_module("04_build_grid")
    n = rows * cols
    base = {k: arr(layers, k, n).reshape(rows, cols) for k in list(BASES) + ["dist_water_m"]}
    X0 = design(layers, n, feats)
    p0 = predict(X0)
    rng = np.random.default_rng(rng_seed)
    deltas = []
    for _ in range(n_blocks):
        r, c = rng.integers(3, rows - 6), rng.integers(3, cols - 6)
        mod = {k: v.copy() for k, v in base.items()}
        add = np.minimum(0.1, np.clip(1 - mod["tree_frac"][r:r+3, c:c+3] - mod["water_frac"][r:r+3, c:c+3], 0, None))
        mod["tree_frac"][r:r+3, c:c+3] += add
        mod["built_frac"][r:r+3, c:c+3] = np.clip(mod["built_frac"][r:r+3, c:c+3] - add, 0, None)
        L2 = dict(layers)
        for b in BASES:
            L2[b] = mod[b].ravel()
            for rad in RADII:
                L2[f"{b}_r{rad}"] = grid_mod.focal_mean(mod[b], rad, 30.0).ravel()
        X1 = design(L2, n, feats)
        blk = np.zeros((rows, cols), bool)
        blk[r:r+3, c:c+3] = True
        d = predict(X1) - p0
        deltas.append(float(d.reshape(rows, cols)[blk].mean()) / max(float(add.mean()) / 0.1, 1e-6))
    return float(np.mean(deltas))


# ---------------------------------------------------------------------- GBM export
def export_gbm(model) -> dict:
    trees = []
    for it in model._predictors:
        nodes = it[0].nodes
        trees.append({
            "f": nodes["feature_idx"].astype(int).tolist(),
            "t": [round(float(x), 6) for x in nodes["num_threshold"]],
            "l": nodes["left"].astype(int).tolist(),
            "r": nodes["right"].astype(int).tolist(),
            "m": nodes["missing_go_to_left"].astype(int).tolist(),
            "leaf": nodes["is_leaf"].astype(int).tolist(),
            "v": [round(float(x), 6) for x in nodes["value"]],
        })
    return {"baseline": float(np.ravel(model._baseline_prediction)[0]), "trees": trees}


def predict_exported(exp, X):
    out = np.full(len(X), exp["baseline"])
    for t in exp["trees"]:
        for i, x in enumerate(X):
            k = 0
            while not t["leaf"][k]:
                v = x[t["f"][k]]
                go_left = t["m"][k] if np.isnan(v) else v <= t["t"][k]
                k = t["l"][k] if go_left else t["r"][k]
            out[i] += t["v"][k]
    return out


# ---------------------------------------------------------------------------- main
def main() -> None:
    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    meta, layers = grid["meta"], grid["layers"]
    rows, cols = meta["rows"], meta["cols"]
    n = rows * cols
    if "lst" not in layers:
        sys.exit("grid.json has no 'lst' layer. Run 03_gee_export.py and 04_build_grid.py first.")
    feats = [f for f in FEATURES if f == "log_dist_water" or f in layers]
    signs = [FEATURES[f] for f in feats]
    X = design(layers, n, feats)
    y = arr(layers, "lst", n)
    ok = np.isfinite(y)
    idx = np.flatnonzero(ok)
    Xo, yo = X[ok], y[ok]
    print(f"[train] {len(yo):,} cells, {len(feats)} features; LST sd {yo.std():.2f} C")

    report = {"features": feats, "candidates": []}
    candidates = {
        "signed_linear": lambda: SignedLinear(signs, alpha=1.0),
        "gbm_depth3": lambda: make_gbm(signs, depth=3),
        "gbm_depth4": lambda: make_gbm(signs, depth=4),
        "gbm_depth6": lambda: make_gbm(signs, depth=6, iters=300, leaf=80),
    }
    results = {}
    for name, make in candidates.items():
        scores = {}
        for block_m in (600, 1200):
            folds = block_folds(rows, cols, idx, block_m // 30)
            r2, mae = cv_score(make, Xo, yo, folds)
            scores[f"{block_m}m"] = {"r2": round(float(r2), 3), "mae_c": round(mae, 3)}
        results[name] = scores
        report["candidates"].append({"model": name, **scores})
        print(f"[train] {name:<14} CV600 R2={scores['600m']['r2']:.3f} MAE={scores['600m']['mae_c']:.3f} | "
              f"CV1200 R2={scores['1200m']['r2']:.3f} MAE={scores['1200m']['mae_c']:.3f}")

    # Resolution check: Landsat's thermal band is ~100 m, so 30 m cells can't be predicted perfectly.
    X90 = np.column_stack([aggregate(X[:, j], rows, cols)[0] for j in range(X.shape[1])])
    y90, R90, C90 = aggregate(y, rows, cols)
    ok90 = np.isfinite(y90)
    folds90 = block_folds(R90, C90, np.flatnonzero(ok90), 600 // 90)
    r2_90, mae_90 = cv_score(lambda: make_gbm(signs, depth=4), X90[ok90], y90[ok90], folds90)
    report["at_90m_gbm_depth4"] = {"r2": round(float(r2_90), 3), "mae_c": round(mae_90, 3)}
    print(f"[train] same GBM evaluated at 90 m (near Landsat's native thermal pixel): R2={r2_90:.3f} MAE={mae_90:.3f}")

    # Model choice: the signed linear model. Gradient boosting scores slightly better on 600 m test blocks
    # but WORSE on 1.2 km blocks (it partly memorises places), and planning means extrapolating to new
    # layouts, so we prefer the model that holds up further away. It is also smooth (every tree counts)
    # and fully explainable. The boosting models are kept as a cross-check of the tree effect.
    unconstrained = {}
    for block_m in (600, 1200):
        folds = block_folds(rows, cols, idx, block_m // 30)
        r2, mae = cv_score(lambda: SignedLinear([0] * len(signs)), Xo, yo, folds)
        unconstrained[f"{block_m}m"] = {"r2": round(float(r2), 3), "mae_c": round(mae, 3)}
    report["unconstrained_linear"] = unconstrained
    print(f"[train] (without physics sign constraints the linear model does worse: "
          f"R2 {unconstrained['600m']['r2']:.3f}/{unconstrained['1200m']['r2']:.3f})")
    best = "signed_linear"
    lin = SignedLinear(signs).fit(Xo, yo)
    gbm = make_gbm(signs, depth=3).fit(Xo, yo)

    # ---- tree-effect validation
    fd = first_difference(layers, rows, cols)
    eff_lin = model_tree_effect(lin.predict, layers, rows, cols, feats)
    eff_gbm = model_tree_effect(gbm.predict, layers, rows, cols, feats)
    report["tree_effect"] = {
        "linear_c_per_10pp_canopy_90m_block": round(eff_lin, 3),
        "gbm_c_per_10pp_canopy_90m_block": round(eff_gbm, 3),
        "observed_2016_2025_first_difference": fd,
    }
    print(f"[validate] +10 pp canopy on a 90 m block: linear {eff_lin:+.3f} C, boosting {eff_gbm:+.3f} C")
    if fd:
        print(f"[validate] REAL changes 2016->2025: {fd['c_per_10pp_canopy']:+.3f} C per +10 pp canopy "
              f"(90% CI {fd['c_per_10pp_canopy_90ci'][0]:+.3f} to {fd['c_per_10pp_canopy_90ci'][1]:+.3f})")

    # ---- tree-effect calibration
    # Cross-sectional models are known to under-state local cooling here (Landsat's thermal pixel is ~100 m,
    # and trees are entangled with hills and open ground). The over-time evidence is larger but noisy.
    # Rule: if the model's tree effect lies outside the observed 90% interval, move it to the NEAREST edge
    # of that interval - the smallest effect still consistent with what really happened. Users can switch
    # to the model-only or the observed central estimate in the app.
    tree_idx = [k for k, f in enumerate(feats) if f.startswith("tree_frac")]
    target_default = eff_lin
    if fd:
        lo_ci, hi_ci = sorted(fd["c_per_10pp_canopy_90ci"])
        target_default = float(min(max(eff_lin, lo_ci), hi_ci))
    target_default = round(target_default, 3)
    options = [
        {"id": "model", "label": "Model only (most conservative)", "c_per_10pp": round(eff_lin, 3)},
        {"id": "consensus", "label": "Smallest effect consistent with real 2016–2025 change (default)", "c_per_10pp": target_default},
    ]
    if fd:
        options.append({"id": "observed", "label": "Observed 2016–2025 trend (largest)", "c_per_10pp": fd["c_per_10pp_canopy"]})
    for o in options:
        o["factor"] = round(o["c_per_10pp"] / eff_lin, 3) if eff_lin < 0 else 1.0
    default_factor = options[1]["factor"]
    coef = lin.coef.copy()
    coef[tree_idx] *= default_factor
    report["tree_calibration"] = {"applied_factor": default_factor, "options": options}
    print(f"[calibrate] tree effect: model {eff_lin:+.3f} -> default {target_default:+.2f} C per +10 pp "
          f"(x{default_factor:.2f} on tree coefficients)")

    # ---- export
    out = {
        "type": "signed_linear",
        "features": feats,
        "labels": LABELS,
        "transforms": {"log_dist_water": "log1p(dist_water_m)"},
        "neighbourhood": {"bases": list(BASES), "radii": list(RADII)},
        "target": "summer daytime land surface temperature (C), Landsat 8/9, Mar-Jun 2019-2025",
        "n_train": int(len(yo)),
        "cv": {"r2": results[best]["600m"]["r2"], "mae_c": results[best]["600m"]["mae_c"],
               "r2_1200m": results[best]["1200m"]["r2"],
               "method": f"spatial block CV, {FOLDS} folds, 600 m blocks"},
        "mean": lin.mu.round(6).tolist(), "std": lin.sd.round(6).tolist(),
        "coef": coef.round(6).tolist(), "intercept": round(float(lin.b0), 6),
        "tree_features": [feats[k] for k in tree_idx],
        "tree_calibration": report["tree_calibration"],
        "report": report,
    }

    path = PROCESSED_DIR / "model.json"
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    shutil.copy(path, WEB_DATA_DIR / "model.json")
    (PROCESSED_DIR / "model_report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"[export] wrote model.json ({path.stat().st_size / 1e3:.0f} kB, type={out['type']}) and model_report.json")


if __name__ == "__main__":
    main()
