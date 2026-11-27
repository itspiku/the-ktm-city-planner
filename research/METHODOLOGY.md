# Methodology

How the framework turns satellite and map data into planting priorities. Numbers are in [`RESULTS.md`](RESULTS.md); data sources are in [`DATA.md`](DATA.md).

## 1. Grid
- **Cells:** 30 m × 30 m, 114 × 134 cells over central Kathmandu, in UTM zone 45N.
- **Target:** each cell's summer land surface temperature (LST), the median of clear Landsat 8/9 pixels, March–June 2019–2025.

## 2. Heat model
A linear model predicts LST from 25 features:
- **land-cover shares:** trees, grass, built-up, bare ground, water;
- **urban form:** building cover and height, roads, surface brightness;
- **terrain:** elevation, slope, north-facing;
- **water:** distance to water;
- **neighbourhood means** of trees, grass, built-up and water within 100, 300 and 600 m.

Features are standardised. The coefficients are fitted by least squares with a small ridge penalty, with **sign constraints**: trees, grass and water may only cool, and built-up, buildings and roads may only warm.

**Tree calibration.** The tree coefficients are then scaled by 2.1×. That brings the modelled effect of +10 percentage points of canopy on a 90 m block (−0.10 °C) up to the smallest value consistent with the observed 2016–2025 change (−0.20 °C).

## 3. Validation
- **Spatial block cross-validation:** 5 folds, with 600 m and 1.2 km blocks.
- **Repeated 20% block hold-out.**
- **Transfer across time:** 2014–17 ↔ 2022–25, as anomalies.
- **Moran's I of residuals.**
- **Season check:** monthly and per-scene anomaly composites.

Random folds are reported only to show how optimistic they are.

## 4. Simulating an intervention
New temperature = observed LST + (prediction after − prediction before).

- **Trees** add 30 m² of canopy each, replacing bare ground, then paving, then grass, and update the neighbourhood means.
- **Parks** blend a cell toward park land cover.
- **Cool roofs** use a fixed literature rule: 8 °C × coated roof share. This is exploratory.

## 5. Planting priority
For each cell *i*, the planner works out three things.

- **Capacity:** the trees that fit on open ground, grass, parking, paving and wide-road verges. Never on roofs or water, and half as many in heritage zones.
- **Weight of cooling in cell *j*:** w_j = H_j × (0.15 + E_j).
  - H_j, the heat weight: 0 at the 20th percentile of the map, 1 at the 95th, capped at 1.5.
  - E_j, the exposure: a weighted mix of residents, pedestrian proxies and schools/clinics within 75 m. Each part is scaled by its 95th percentile.
- **Benefit of one tree at *i*:** B_i = Σ_j w_j · ΔT_ij. ΔT_ij is the model's cooling in cell *j*, the cell itself plus its 100/300/600 m neighbourhoods.

**Static plan:** fill cells in decreasing B_i up to capacity until the budget is used.
**Iterative plan:** re-compute B_i after every 5% of the budget, using the cooled map and the updated land cover.

## 6. Evaluation
Strategies are compared with the same budget and the same capacity limits, and scored on the same modelled cooling field:
- random;
- temperature-first;
- heat × exposure;
- model static;
- model iterative.

Stability is measured with Jaccard overlap of planted cells (at 30, 150 and 300 m) and Spearman correlation of benefits. It is tested across tree effects, focus, heat weighting, alternative heat maps and planner assumptions.
