"""Model experiments for the paper: what drives surface heat (RQ1) and how robust the heat model is.

Each experiment is a subcommand and writes research/results/m_<name>.json:
  ablation    drop one group of features at a time (and fit each group alone); change in block-CV accuracy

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
