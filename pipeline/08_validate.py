"""E2 for the research paper: stricter validation of the heat model (run after 07_train_models.py).

What this adds to the checks in 07
  1. Full error metrics (R2, RMSE, MAE, bias) for the three candidate models under spatial block CV
     (600 m and 1.2 km blocks), at the 30 m grid and at ~90 m (close to Landsat's ~100 m thermal pixel).
  2. Repeated block hold-out: 20% of 600 m blocks are never seen in training; repeated with 20 random draws.
  3. Temporal transfer: fit on 2014-17 summer LST, test on 2022-25 summer LST (spatial anomalies, since the
     two periods had different weather), both on all cells and on held-out blocks (space + time).
  4. Spatial autocorrelation of residuals (Moran's I at 30, 90, 300 and 600 m lags, permutation p-values).
  5. Cost of the tree-effect calibration: fit of the exported (calibrated) model vs the uncalibrated one.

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
MORAN_LAGS_CELLS = (1, 3, 10, 20)  # 30, 90, 300, 600 m
PERMUTATIONS = 199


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


class CalibratedLinear:
    """Signed linear model with the tree coefficients fixed at `factor` x their fitted value and every
    other coefficient refitted (same sign bounds). Shows whether a stronger tree effect is still consistent
    with the cross-section once the other factors are allowed to adjust."""

    def __init__(self, signs, tree_idx, factor):
        self.signs, self.tree_idx, self.factor = np.array(signs), list(tree_idx), factor

    def fit(self, X, y):
        from scipy.optimize import lsq_linear

        base = tm.SignedLinear(self.signs).fit(X, y)
        self.mu, self.sd, self.b0 = base.mu, base.sd, base.b0
        Z = (np.where(np.isnan(X), self.mu, X) - self.mu) / self.sd
        coef = base.coef.copy()
        coef[self.tree_idx] *= self.factor
        other = [k for k in range(Z.shape[1]) if k not in self.tree_idx]
        r = y - self.b0 - Z[:, self.tree_idx] @ coef[self.tree_idx]
        A = np.vstack([Z[:, other], np.eye(len(other))])
        s = self.signs[other]
        lo, hi = np.where(s > 0, 0, -np.inf), np.where(s < 0, 0, np.inf)
        coef[other] = lsq_linear(A, np.concatenate([r, np.zeros(len(other))]), bounds=(lo, hi)).x
        self.coef = coef
        return self

    def predict(self, X):
        return self.b0 + ((np.where(np.isnan(X), self.mu, X) - self.mu) / self.sd) @ self.coef


def oof_predictions(make, X, y, folds):
    oof = np.empty_like(y)
    for k in range(tm.FOLDS):
        tr, te = folds != k, folds == k
        oof[te] = make().fit(X[tr], y[tr]).predict(X[te])
    return oof


def block_ids(rows, cols, idx, block_cells):
    r, c = np.divmod(idx, cols)
    return (r // block_cells) * 10000 + (c // block_cells)


def morans_i(values: np.ndarray, rows: int, cols: int, lag: int, rng, perms: int = 0) -> dict:
    """Moran's I using the four cells exactly `lag` steps away (N, S, E, W) as neighbours."""
    a = values.reshape(rows, cols)
    pairs = []
    for dr, dc in ((lag, 0), (0, lag)):  # each unordered pair once; symmetric weights
        x0 = a[: rows - dr, : cols - dc]
        x1 = a[dr:, dc:]
        ok = np.isfinite(x0) & np.isfinite(x1)
        pairs.append((x0[ok], x1[ok]))
    v = a[np.isfinite(a)]
    mu = v.mean()
    denom = ((v - mu) ** 2).sum()

    def stat(m):
        num = sum(((p0 - m) * (p1 - m)).sum() for p0, p1 in pairs) * 2
        w = sum(len(p0) for p0, _ in pairs) * 2
        return (len(v) / w) * num / denom

    i_obs = float(stat(mu))
    out = {"lag_m": lag * 30, "moran_i": round(i_obs, 3)}
    if perms:
        flat = a.ravel()
        finite = np.flatnonzero(np.isfinite(flat))
        null = []
        for _ in range(perms):
            b = flat.copy()
            b[finite] = rng.permutation(flat[finite])
            null.append(morans_i(b, rows, cols, lag, rng)["moran_i"])
        out["p_value"] = round(float((1 + sum(x >= i_obs for x in null)) / (perms + 1)), 3)
    return out


def anomaly(a):
    return a - np.nanmean(a)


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
    oof_lin_600 = None
    for name, make in candidates(signs).items():
        cv[name] = {}
        for block_m in (600, 1200):
            folds = tm.block_folds(rows, cols, idx, block_m // 30)
            p = oof_predictions(make, Xo, yo, folds)
            cv[name][f"{block_m}m_blocks"] = metrics(yo, p)
            if name == "signed_linear" and block_m == 600:
                oof_lin_600 = p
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

    # 3. Temporal transfer 2014-17 -> 2022-25 (anomalies from each period's spatial mean).
    early, late = tm.arr(layers, "lst_early", n), tm.arr(layers, "lst_late", n)
    okt = np.isfinite(early) & np.isfinite(late)
    ye, yl = anomaly(np.where(okt, early, np.nan))[okt], anomaly(np.where(okt, late, np.nan))[okt]
    Xt = X[okt]
    idx_t = np.flatnonzero(okt)
    temporal = {"note": "features are present-day for both periods; LST as anomaly from each period's mean",
                "period_means_c": {"2014_17": round(float(np.nanmean(early[okt])), 2),
                                   "2022_25": round(float(np.nanmean(late[okt])), 2)},
                "persistence_early_map_as_prediction_of_late": metrics(yl, ye)}
    folds_t = tm.block_folds(rows, cols, idx_t, 20)
    for name, make in candidates(signs).items():
        p_all = make().fit(Xt, ye).predict(Xt)
        p_blk = np.empty_like(yl)
        for k in range(tm.FOLDS):
            tr, te = folds_t != k, folds_t == k
            p_blk[te] = make().fit(Xt[tr], ye[tr]).predict(Xt[te])
        temporal[name] = {"time_only_all_cells": metrics(yl, p_all),
                          "space_and_time_600m_blocks": metrics(yl, p_blk)}
    report["temporal_transfer"] = temporal
    print(f"[e2] temporal signed_linear: {temporal['signed_linear']}")

    # 4. Moran's I of residuals (signed linear): out-of-fold and in-sample, plus LST itself for context.
    lin = tm.SignedLinear(signs).fit(Xo, yo)
    def on_grid(v):
        a = np.full(n, np.nan)
        a[idx] = v
        return a

    res_oof = on_grid(oof_lin_600 - yo)
    res_in = on_grid(lin.predict(Xo) - yo)
    lst_full = np.where(ok, y, np.nan)
    report["residual_morans_i"] = {
        "neighbours": "the four cells exactly `lag` steps away (N, S, E, W); 199 permutations",
        "lst_itself": [morans_i(lst_full, rows, cols, L, rng, PERMUTATIONS if L == 1 else 0) for L in MORAN_LAGS_CELLS],
        "residuals_out_of_fold_600m": [morans_i(res_oof, rows, cols, L, rng, PERMUTATIONS) for L in MORAN_LAGS_CELLS],
        "residuals_in_sample": [morans_i(res_in, rows, cols, L, rng, 0) for L in MORAN_LAGS_CELLS],
    }
    print(f"[e2] Moran's I OOF residuals: {report['residual_morans_i']['residuals_out_of_fold_600m']}")

    # 5. Cost of the tree calibration on the fit (exported coefficients vs uncalibrated fit).
    model = json.loads((PROCESSED_DIR / "model.json").read_text(encoding="utf-8"))
    if model.get("features") == feats:
        mu, sd = np.array(model["mean"]), np.array(model["std"])
        tree_idx = [k for k, f in enumerate(feats) if f in set(model.get("tree_features", []))]
        coef0 = np.array(model["coef"])
        applied = model["tree_calibration"]["applied_factor"]
        Z = (np.where(np.isnan(Xo), mu, Xo) - mu) / sd
        calib = {}
        for opt in model["tree_calibration"]["options"]:
            c = coef0.copy()
            c[tree_idx] *= opt["factor"] / applied
            calib[opt["id"]] = {"factor": opt["factor"], **metrics(yo, model["intercept"] + Z @ c)}
        report["calibration_cost_in_sample"] = calib
        print(f"[e2] calibration cost (other coefficients kept): {calib}")

        # Same, but letting every other coefficient refit around the fixed tree effect (block CV, 600 m).
        folds = tm.block_folds(rows, cols, idx, 20)
        refit = {}
        for opt in model["tree_calibration"]["options"]:
            make = lambda f=opt["factor"]: CalibratedLinear(signs, tree_idx, f)
            refit[opt["id"]] = {"factor": opt["factor"],
                                "in_sample": metrics(yo, make().fit(Xo, yo).predict(Xo)),
                                "block_cv_600m": metrics(yo, oof_predictions(make, Xo, yo, folds))}
        report["calibration_with_refit"] = refit
        print(f"[e2] calibration with refit of other coefficients: {refit}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / "e2_validation.json"
    path.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"[e2] wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
