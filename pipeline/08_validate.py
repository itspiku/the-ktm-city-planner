"""E2 for the research paper: stricter validation of the heat model (run after 07_train_models.py).

What this adds to the checks in 07
  1. Full error metrics (R2, RMSE, MAE, bias) for the three candidate models under spatial block CV
     (600 m and 1.2 km blocks), at the 30 m grid and at ~90 m (close to Landsat's ~100 m thermal pixel).
  2. Repeated block hold-out: 20% of 600 m blocks are never seen in training; repeated with 20 random draws.

Run:  .venv/Scripts/python pipeline/08_validate.py
Out:  research/results/e2_validation.json
"""
from __future__ import annotations

import importlib
import json

import numpy as np

from common import PROCESSED_DIR, ROOT

tm = importlib.import_module("07_train_models")

OUT_DIR = ROOT / "research" / "results"
HOLDOUT_SHARE = 0.2
HOLDOUT_REPEATS = 20


def metrics(y: np.ndarray, p: np.ndarray) -> dict:
    e = p - y
    return {
        "r2": round(float(1 - (e ** 2).sum() / ((y - y.mean()) ** 2).sum()), 3),
        "rmse_c": round(float(np.sqrt((e ** 2).mean())), 3),
        "mae_c": round(float(np.abs(e).mean()), 3),
        "bias_c": round(float(e.mean()), 3),
        "n": int(len(y)),
    }


def candidates(signs):
    return {
        "signed_linear": lambda: tm.SignedLinear(signs),
        "unconstrained_linear": lambda: tm.SignedLinear([0] * len(signs)),
        "gbm_depth3": lambda: tm.make_gbm(signs, depth=3),
    }


def oof_predictions(make, X, y, folds):
    oof = np.empty_like(y)
    for k in range(tm.FOLDS):
        tr, te = folds != k, folds == k
        oof[te] = make().fit(X[tr], y[tr]).predict(X[te])
    return oof


def block_ids(rows, cols, idx, block_cells):
    r, c = np.divmod(idx, cols)
    return (r // block_cells) * 10000 + (c // block_cells)


def main() -> None:
    grid = json.loads((PROCESSED_DIR / "grid.json").read_text(encoding="utf-8"))
    meta, layers = grid["meta"], grid["layers"]
    rows, cols = meta["rows"], meta["cols"]
    n = rows * cols
    feats = [f for f in tm.FEATURES if f == "log_dist_water" or f in layers]
    signs = [tm.FEATURES[f] for f in feats]
    X = tm.design(layers, n, feats)
    y = tm.arr(layers, "lst", n)
    ok = np.isfinite(y)
    idx = np.flatnonzero(ok)
    Xo, yo = X[ok], y[ok]
    rng = np.random.default_rng(7)
    report: dict = {"features": feats, "n_cells": int(ok.sum())}
    print(f"[e2] {ok.sum():,} cells with LST, {len(feats)} features")

    # 1. Block CV with full metrics, 30 m and ~90 m support.
    cv = {}
    for name, make in candidates(signs).items():
        cv[name] = {}
        for block_m in (600, 1200):
            folds = tm.block_folds(rows, cols, idx, block_m // 30)
            p = oof_predictions(make, Xo, yo, folds)
            cv[name][f"{block_m}m_blocks"] = metrics(yo, p)
        print(f"[e2] CV {name:<21} 600 m: {cv[name]['600m_blocks']}")
    X90 = np.column_stack([tm.aggregate(X[:, j], rows, cols)[0] for j in range(X.shape[1])])
    y90, R90, C90 = tm.aggregate(y, rows, cols)
    ok90 = np.isfinite(y90)
    folds90 = tm.block_folds(R90, C90, np.flatnonzero(ok90), 600 // 90)
    for name, make in candidates(signs).items():
        p = oof_predictions(make, X90[ok90], y90[ok90], folds90)
        cv[name]["90m_cells_600m_blocks"] = metrics(y90[ok90], p)
    report["block_cv"] = cv

    # 2. Repeated block hold-out (20% of 600 m blocks never seen in training).
    blocks = block_ids(rows, cols, idx, 20)
    uniq = np.unique(blocks)
    hold = {name: [] for name in candidates(signs)}
    for rep in range(HOLDOUT_REPEATS):
        test_blocks = rng.choice(uniq, max(1, round(HOLDOUT_SHARE * len(uniq))), replace=False)
        te = np.isin(blocks, test_blocks)
        for name, make in candidates(signs).items():
            p = make().fit(Xo[~te], yo[~te]).predict(Xo[te])
            hold[name].append(metrics(yo[te], p))
    report["block_holdout"] = {
        "design": f"{HOLDOUT_REPEATS} random draws, {HOLDOUT_SHARE:.0%} of {len(uniq)} blocks of 600 m held out each time",
        **{name: {k: {"mean": round(float(np.mean([m[k] for m in ms])), 3),
                      "sd": round(float(np.std([m[k] for m in ms])), 3)}
                  for k in ("r2", "rmse_c", "mae_c", "bias_c")}
           for name, ms in hold.items()},
    }
    print(f"[e2] hold-out signed_linear: {report['block_holdout']['signed_linear']}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / "e2_validation.json"
    path.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"[e2] wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
