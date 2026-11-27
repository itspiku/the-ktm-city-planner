# Model card: Kathmandu summer surface-temperature model

**What it is:** a sign-constrained linear model ([`pipeline/07_train_models.py`](../pipeline/07_train_models.py)), exported to `web/public/data/model.json` and run in the browser.

**What it predicts:** summer daytime **land surface temperature** (°C), from Landsat 8/9, March–June 2019–2025, at 30 m. This is ground and roof temperature, **not air temperature**.

**Intended use:**
- comparing planting and greening options;
- ranking where to act first in central Kathmandu.

**Not for:**
- predicting exact temperatures at a site;
- air temperature or how hot it feels;
- areas outside the study box;
- engineering design.

## Training data
- **Cells:** 15,276 grid cells of 30 m, all with complete data.
- **Features:** 25, listed in [`METHODOLOGY.md`](METHODOLOGY.md). Sources and dates are in [`DATA.md`](DATA.md).

## Performance (unseen 600 m blocks)

| Measure | Value |
|---|---|
| MAE | 0.92 °C |
| RMSE | 1.15 °C |
| R² | 0.30 (0.21 ± 0.26 across random 20% hold-outs) |
| Bias | ≈ 0 overall |
| Coolest 10% of cells | over-predicted by ~1.4 °C |
| Hottest 10% of cells | under-predicted by ~1.9 °C |
| Transfer 2014–17 → 2022–25 | R² 0.35 |

## Main effects (per standard deviation)

| Feature | Effect |
|---|---|
| Tree canopy within 100 m | −0.66 °C |
| Tree canopy within 600 m | −0.46 °C |
| Elevation | −0.25 °C |
| Water within 100 m | −0.20 °C |

Buildings, roads and paving add little once trees are known.

## Tree effect setting
- **Default:** −0.20 °C per +10 percentage points of canopy on a 90 m block. That's 2.1× the fitted value, to match observed 2016–2025 change.
- **Range shown in the app:** −0.10 (model only) to −0.60 (observed trend).
- The observed value conflicts with the cross-section (refit R² −2.4), so treat it as an upper bound.

## Known limitations
See [`LIMITATIONS.md`](LIMITATIONS.md). In short:
- the thermal pixel is ~100 m;
- the layers come from different years;
- pedestrian exposure is a proxy;
- cool roofs come from an assumed rule;
- the exact hottest cells depend on how the heat map is built.
