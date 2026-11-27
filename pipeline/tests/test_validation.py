"""Tests for the validation helpers (stdlib unittest; run: .venv/Scripts/python -m unittest discover pipeline/tests)."""
import importlib
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
tm = importlib.import_module("07_train_models")
e2 = importlib.import_module("08_validate")


class Metrics(unittest.TestCase):
    def test_perfect_prediction(self):
        y = np.array([30.0, 32.0, 35.0])
        m = e2.metrics(y, y)
        self.assertEqual((m["r2"], m["rmse_c"], m["mae_c"], m["bias_c"]), (1.0, 0.0, 0.0, 0.0))

    def test_bias_sign_means_overprediction(self):
        y = np.array([30.0, 32.0, 35.0])
        self.assertAlmostEqual(e2.metrics(y, y + 0.5)["bias_c"], 0.5)


class MoransI(unittest.TestCase):
    def test_noise_is_near_zero_and_smooth_field_is_high(self):
        rng = np.random.default_rng(0)
        noise = rng.normal(size=60 * 60)
        smooth = np.add.outer(np.arange(60.0), np.arange(60.0)).ravel()
        self.assertLess(abs(e2.morans_i(noise, 60, 60, 1, rng)["moran_i"]), 0.05)
        self.assertGreater(e2.morans_i(smooth, 60, 60, 1, rng)["moran_i"], 0.9)


class SignedLinear(unittest.TestCase):
    def test_sign_constraints_hold(self):
        rng = np.random.default_rng(1)
        X = rng.normal(size=(500, 3))
        y = -2 * X[:, 0] + 1 * X[:, 1] + rng.normal(size=500)
        # Force the first coefficient to be >= 0 although the data say -2; the others are free / <= 0.
        coef = tm.SignedLinear([+1, -1, 0]).fit(X, y).coef
        self.assertGreaterEqual(coef[0], 0)
        self.assertLessEqual(coef[1], 0)

    def test_recovers_unconstrained_slopes(self):
        rng = np.random.default_rng(2)
        X = rng.normal(size=(2000, 2))
        y = 3 * X[:, 0] - 1 * X[:, 1]
        model = tm.SignedLinear([0, 0], alpha=1e-6).fit(X, y)
        np.testing.assert_allclose(model.predict(X), y, atol=1e-3)


if __name__ == "__main__":
    unittest.main()
