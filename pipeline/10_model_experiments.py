"""Model experiments for the paper: what drives surface heat (RQ1) and how robust the heat model is.

Each experiment is a subcommand and writes research/results/m_<name>.json:
  ablation    drop one group of features at a time (and fit each group alone); change in block-CV accuracy
  importance  permutation importance of each feature group on held-out blocks (how much worse when scrambled)
  ridge       strength of the ridge penalty in the constrained linear model; accuracy and the tree coefficients
  cv_design   random (non-spatial) folds vs spatial blocks of 150 m to 1.2 km: how optimistic each design is
  reverse_time  fit on 2022-25 summer LST, predict 2014-17 (the opposite direction to E2's temporal test)
  coefficients  readable coefficient table of the app model (effect per sd and per unit, sign rule, calibration)
  residuals   out-of-fold errors on a map (maps/residuals.csv) and broken down by land cover and temperature

All accuracy numbers use 5-fold spatial block cross-validation with 600 m blocks unless stated otherwise.

Run:  .venv/Scripts/python pipeline/10_model_experiments.py <name> [<name> ...]     ("all" runs every one)
"""
from __future__ import annotations

import importlib
import json
import sys
import time
from types import SimpleNamespace

import numpy as np

from common import PROCESSED_DIR, ROOT

tm = importlib.import_module("07_train_models")
e2 = importlib.import_module("08_validate")

OUT_DIR = ROOT / "research" / "results"
EXPERIMENTS: dict = {}


def experiment(fn):
    EXPERIMENTS[fn.__name__] = fn
    return fn


def load() -> SimpleNamespace:
    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    meta, layers = grid["meta"], grid["layers"]
    rows, cols = meta["rows"], meta["cols"]
    n = rows * cols
    feats = [f for f in tm.FEATURES if f == "log_dist_water" or f in layers]
    X = tm.design(layers, n, feats)
    y = tm.arr(layers, "lst", n)
    ok = np.isfinite(y)
    return SimpleNamespace(layers=layers, rows=rows, cols=cols, n=n, feats=feats,
                           signs=[tm.FEATURES[f] for f in feats], X=X, y=y, ok=ok, idx=np.flatnonzero(ok))


def groups(feats: list[str]) -> dict[str, list[str]]:
    """Feature groups that mean one thing to a planner (correlated features are dropped together)."""
    g = {
        "tree canopy": [f for f in feats if f.startswith("tree_frac")],
        "grass and shrubs": [f for f in feats if f.startswith("green_low_frac")],
        "built-up surface": [f for f in feats if f.startswith("built_frac")],
        "water": [f for f in feats if f.startswith("water_frac") or f == "log_dist_water"],
        "buildings (cover, height)": [f for f in feats if f in ("bldg_cover", "bldg_height_mean")],
        "roads": [f for f in feats if f == "road_frac"],
        "bare ground": [f for f in feats if f == "bare_frac"],
        "surface brightness": [f for f in feats if f == "albedo"],
        "terrain (elevation, slope, aspect)": [f for f in feats if f in ("elev", "slope_deg", "northness")],
        "all 100 m neighbourhood means": [f for f in feats if f.endswith("_r100")],
        "all 300 m neighbourhood means": [f for f in feats if f.endswith("_r300")],
        "all 600 m neighbourhood means": [f for f in feats if f.endswith("_r600")],
    }
    g["all neighbourhood means"] = [f for f in feats if "_r" in f and f.split("_r")[-1].isdigit()]
    return {k: v for k, v in g.items() if v}


def block_cv(D, cols: list[int], block_m: int = 600, make=None) -> dict:
    """Block-CV metrics of a signed linear model (or `make`) on the given feature columns."""
    signs = [D.signs[j] for j in cols]
    make = make or (lambda: tm.SignedLinear(signs))
    folds = tm.block_folds(D.rows, D.cols, D.idx, block_m // 30)
    Xo, yo = D.X[D.ok][:, cols], D.y[D.ok]
    return e2.metrics(yo, e2.oof_predictions(make, Xo, yo, folds))


# --------------------------------------------------------------------------------------- experiments
@experiment
def ablation(D) -> dict:
    allc = list(range(len(D.feats)))
    full = block_cv(D, allc)
    out = {"full_model": full, "drop_group": {}, "group_alone": {}}
    for name, fs in groups(D.feats).items():
        keep = [j for j, f in enumerate(D.feats) if f not in fs]
        only = [j for j, f in enumerate(D.feats) if f in fs]
        m_drop, m_only = block_cv(D, keep), block_cv(D, only)
        out["drop_group"][name] = {"features": fs, **m_drop,
                                   "delta_r2": round(m_drop["r2"] - full["r2"], 3),
                                   "delta_mae_c": round(m_drop["mae_c"] - full["mae_c"], 3)}
        out["group_alone"][name] = m_only
        print(f"  {name:<36} drop: dR2 {out['drop_group'][name]['delta_r2']:+.3f}   alone: R2 {m_only['r2']:.3f}")
    return out


@experiment
def importance(D, repeats: int = 5) -> dict:
    """Fit on 4/5 of the 600 m blocks, scramble one feature group (rows together) in the held-out fifth,
    and measure how much the error grows. Averaged over folds and `repeats` shuffles."""
    rng = np.random.default_rng(11)
    folds = tm.block_folds(D.rows, D.cols, D.idx, 20)
    Xo, yo = D.X[D.ok], D.y[D.ok]
    G = groups(D.feats)
    base_err, perm_err = [], {k: [] for k in G}
    for k in range(tm.FOLDS):
        tr, te = folds != k, folds == k
        model = tm.SignedLinear(D.signs).fit(Xo[tr], yo[tr])
        Xt, yt = Xo[te], yo[te]
        base_err.append(np.abs(model.predict(Xt) - yt).mean())
        for name, fs in G.items():
            cols = [j for j, f in enumerate(D.feats) if f in fs]
            errs = []
            for _ in range(repeats):
                Xp = Xt.copy()
                Xp[:, cols] = Xt[rng.permutation(len(Xt))][:, cols]
                errs.append(np.abs(model.predict(Xp) - yt).mean())
            perm_err[name].append(np.mean(errs))
    base = float(np.mean(base_err))
    out = {"mae_c_unscrambled": round(base, 3),
           "mae_increase_c": {k: round(float(np.mean(v)) - base, 3)
                              for k, v in sorted(perm_err.items(), key=lambda t: -np.mean(t[1]))}}
    for k, v in out["mae_increase_c"].items():
        print(f"  {k:<36} +{v:.3f} C")
    return out


@experiment
def ridge(D) -> dict:
    """The main model uses alpha = 1. Check that accuracy and the tree effect do not hinge on that choice."""
    allc = list(range(len(D.feats)))
    tree = [j for j, f in enumerate(D.feats) if f.startswith("tree_frac")]
    Xo, yo = D.X[D.ok], D.y[D.ok]
    out = {}
    for alpha in (0.01, 0.1, 1, 10, 100, 1000):
        m = block_cv(D, allc, make=lambda a=alpha: tm.SignedLinear(D.signs, alpha=a))
        fit = tm.SignedLinear(D.signs, alpha=alpha).fit(Xo, yo)
        # Sum of tree slopes in deg C per unit share: cooling of +10 pp canopy everywhere (cell and all radii).
        tree_c_per_10pp = float(sum(fit.coef[j] / fit.sd[j] for j in tree) * 0.1)
        out[str(alpha)] = {**m, "nonzero_coefficients": int((np.abs(fit.coef) > 1e-6).sum()),
                           "tree_c_per_10pp_everywhere": round(tree_c_per_10pp, 3)}
        print(f"  alpha {alpha:<6} R2 {m['r2']:.3f} MAE {m['mae_c']:.3f}  nonzero {out[str(alpha)]['nonzero_coefficients']}"
              f"  trees {tree_c_per_10pp:+.3f} C/10pp")
    return out


@experiment
def cv_design(D) -> dict:
    """Random K-fold lets neighbouring 30 m cells (which share one ~100 m thermal pixel) sit on both sides of
    the split, so it should look too good (Roberts et al. 2017). Bigger blocks remove that leak."""
    rng = np.random.default_rng(3)
    Xo, yo = D.X[D.ok], D.y[D.ok]
    models = {"signed_linear": lambda: tm.SignedLinear(D.signs), "gbm_depth3": lambda: tm.make_gbm(D.signs, depth=3)}
    designs = {"random_folds": rng.integers(0, tm.FOLDS, len(yo))}
    # Stops at 1.2 km: the area is ~3.4 x 4.0 km, so bigger blocks leave too few (or empty) folds.
    n_blocks = {}
    for m in (150, 300, 600, 900, 1200):
        designs[f"blocks_{m}m"] = tm.block_folds(D.rows, D.cols, D.idx, m // 30)
        r, c = np.divmod(D.idx, D.cols)
        n_blocks[f"blocks_{m}m"] = int(len(np.unique((r // (m // 30)) * 10000 + c // (m // 30))))
    out = {"number_of_blocks": n_blocks}
    for name, make in models.items():
        out[name] = {}
        for d, folds in designs.items():
            out[name][d] = e2.metrics(yo, e2.oof_predictions(make, Xo, yo, folds))
            print(f"  {name:<14} {d:<14} R2 {out[name][d]['r2']:.3f} MAE {out[name][d]['mae_c']:.3f}")
    return out


@experiment
def reverse_time(D) -> dict:
    """Same design as E2's temporal transfer, but from the late period back to the early one. Present-day
    features fit the late period better, so if the early period is still predicted well the pattern is stable."""
    early, late = tm.arr(D.layers, "lst_early", D.n), tm.arr(D.layers, "lst_late", D.n)
    ok = np.isfinite(early) & np.isfinite(late)
    ye, yl = (early - np.nanmean(early[ok]))[ok], (late - np.nanmean(late[ok]))[ok]
    X = D.X[ok]
    folds = tm.block_folds(D.rows, D.cols, np.flatnonzero(ok), 20)
    out = {"late_map_as_prediction_of_early": e2.metrics(ye, yl)}
    for name, make in {"signed_linear": lambda: tm.SignedLinear(D.signs),
                       "gbm_depth3": lambda: tm.make_gbm(D.signs, depth=3)}.items():
        p_blk = np.empty_like(ye)
        for k in range(tm.FOLDS):
            tr, te = folds != k, folds == k
            p_blk[te] = make().fit(X[tr], yl[tr]).predict(X[te])
        out[name] = {"time_only_all_cells": e2.metrics(ye, make().fit(X, yl).predict(X)),
                     "space_and_time_600m_blocks": e2.metrics(ye, p_blk)}
        print(f"  {name:<14} time only R2 {out[name]['time_only_all_cells']['r2']:.3f}  "
              f"space+time R2 {out[name]['space_and_time_600m_blocks']['r2']:.3f}")
    return out


@experiment
def coefficients(D) -> dict:
    """Readable coefficient table of the exported (app) model: effect per standard deviation, effect per unit,
    the sign rule each feature had to obey, and whether the tree calibration scaled it."""
    model = json.loads((PROCESSED_DIR / "model.json").read_text(encoding="utf-8"))
    trees = set(model.get("tree_features", []))
    rows = []
    for f, c, s in zip(model["features"], model["coef"], model["std"]):
        rule = {-1: "can only cool", 1: "can only warm", 0: "free"}[tm.FEATURES.get(f, 0)]
        rows.append({"feature": f, "label": model["labels"].get(f, f), "c_per_sd": round(c, 4),
                     "c_per_unit": round(c / s, 4) if s else None, "sign_rule": rule,
                     "tree_calibrated": f in trees, "used": abs(c) > 1e-6})
    rows.sort(key=lambda r: -abs(r["c_per_sd"]))
    for r in rows[:10]:
        print(f"  {r['label']:<28} {r['c_per_sd']:+.3f} C per sd   ({r['sign_rule']})")
    return {"intercept_c": model["intercept"], "tree_calibration_factor": model["tree_calibration"]["applied_factor"],
            "coefficients": rows}


@experiment
def residuals(D) -> dict:
    """Where the model is wrong: out-of-fold residuals (prediction - observed) from 600 m block CV."""
    folds = tm.block_folds(D.rows, D.cols, D.idx, 20)
    Xo, yo = D.X[D.ok], D.y[D.ok]
    res = e2.oof_predictions(lambda: tm.SignedLinear(D.signs), Xo, yo, folds) - yo
    lay = {k: tm.arr(D.layers, k, D.n)[D.ok] for k in ("tree_frac", "built_frac", "water_frac", "green_low_frac", "bare_frac")}
    dominant = np.array(["tree", "built", "water", "grass", "bare"])[np.argmax(np.column_stack(list(lay.values())), axis=1)]
    by_cover = {c: {"cells": int((dominant == c).sum()), "bias_c": round(float(res[dominant == c].mean()), 3),
                    "mae_c": round(float(np.abs(res[dominant == c]).mean()), 3)}
                for c in np.unique(dominant)}
    q = np.quantile(yo, [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1])
    by_temp = {}
    for a, b in zip(q[:-1], q[1:]):
        m = (yo >= a) & (yo <= b)
        by_temp[f"{a:.1f}-{b:.1f} C"] = {"cells": int(m.sum()), "bias_c": round(float(res[m].mean()), 3),
                                          "mae_c": round(float(np.abs(res[m]).mean()), 3)}
    r, c = np.divmod(D.idx, D.cols)
    lines = ["cell,row,col,observed_c,residual_c"] + [
        f"{i},{ri},{ci},{o:.2f},{e:.3f}" for i, ri, ci, o, e in zip(D.idx, r, c, yo, res)]
    (OUT_DIR / "maps" / "residuals.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    for k, v in {**by_cover, **by_temp}.items():
        print(f"  {k:<14} n {v['cells']:>5}  bias {v['bias_c']:+.2f}  MAE {v['mae_c']:.2f}")
    return {"by_dominant_cover": by_cover, "by_observed_temperature": by_temp, "map": "maps/residuals.csv"}


def main() -> None:
    names = sys.argv[1:] or ["all"]
    if names == ["all"]:
        names = list(EXPERIMENTS)
    unknown = [n for n in names if n not in EXPERIMENTS]
    if unknown:
        sys.exit(f"unknown experiment(s) {unknown}; choose from {list(EXPERIMENTS)} or 'all'")
    D = load()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name in names:
        t0 = time.time()
        print(f"[m] {name}")
        res = EXPERIMENTS[name](D)
        path = OUT_DIR / f"m_{name}.json"
        path.write_text(json.dumps(res, indent=1), encoding="utf-8")
        print(f"[m] {name} done in {time.time() - t0:.0f} s -> {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
