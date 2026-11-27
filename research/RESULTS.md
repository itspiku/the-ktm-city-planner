# Results summary

All numbers come from the files in `results/` and can be regenerated with the scripts listed in [`README.md`](README.md).
Cooling is **modelled summer surface temperature** (Landsat LST), not air temperature.
Unless stated otherwise, the setting is **consensus tree effect, balanced focus, ramp heat weight**.

---

## E1–E2: How good is the heat model?

### Spatial block cross-validation (5 folds)

| Model | 600 m blocks R² | RMSE | MAE | 1.2 km blocks R² | MAE | At ~90 m (near thermal pixel) R² | MAE |
|---|---|---|---|---|---|---|---|
| Constrained linear (used) | 0.30 | 1.15 °C | 0.92 °C | 0.30 | 0.92 °C | 0.32 | 0.87 °C |
| Unconstrained linear | 0.27 | 1.18 | 0.95 | 0.24 | 0.95 | 0.31 | 0.88 |
| Gradient boosting | 0.35 | 1.11 | 0.88 | 0.30 | 0.92 | 0.30 | 0.87 |

Bias is close to zero (≤ 0.04 °C) for every model.

### Repeated block hold-out (20 draws, 20% of 600 m blocks never seen)

| Model | R² (mean ± sd) | MAE | Bias |
|---|---|---|---|
| Constrained linear | 0.21 ± 0.26 | 0.91 ± 0.08 °C | +0.11 ± 0.25 |
| Unconstrained linear | 0.12 ± 0.38 | 0.95 ± 0.10 | +0.12 ± 0.29 |
| Gradient boosting | 0.26 ± 0.21 | 0.88 ± 0.07 | +0.04 ± 0.20 |

**R² swings a lot from draw to draw. MAE is stable at about 0.9 °C.** Report MAE as the headline accuracy.

### Transfer across time (fit on 2014–17, predict 2022–25)

Both periods are expressed as anomalies from their own mean. The 2022–25 period was 4.2 °C warmer on average.

| | R² | MAE |
|---|---|---|
| Old heat map used directly as the prediction (upper reference) | 0.56 | 0.71 °C |
| Constrained linear, all cells | 0.40 | 0.84 |
| Constrained linear, held-out blocks *and* held-out years | 0.35 | 0.88 |
| Gradient boosting, held-out blocks and years | 0.40 | 0.83 |

**The model learned from 2014–17 still explains about a third of where it is hot in 2022–25.**

### Leftover patterns in the errors (Moran's I of out-of-fold residuals)

| Distance | 30 m | 90 m | 300 m | 600 m |
|---|---|---|---|---|
| LST itself | 0.96 | 0.82 | 0.42 | 0.23 |
| Model residuals | 0.94 | 0.76 | 0.32 | 0.14 |

All are significant (p = 0.005).
- The very high values at 30–90 m are expected, because the thermal pixel is ~100 m.
- Some structure is left at 300–600 m, so the model misses a neighbourhood-scale factor. This is why the blocks must be ≥ 600 m.

### What the tree-effect setting costs in fit (600 m block CV, other coefficients refitted)

| Tree effect | °C per +10 pp canopy | CV R² | CV MAE |
|---|---|---|---|
| Model only | −0.10 | 0.30 | 0.92 °C |
| Consensus (default) | −0.20 | 0.21 | 0.98 |
| Observed 2016–25 trend | −0.60 | −2.36 | 1.84 |

**Important for the paper:**
- The **observed** tree effect cannot be squared with the city-wide pattern, even when every other factor is allowed to adjust. Treat it as an upper bound.
- The **consensus** value costs about 0.09 in R².

### Season check (E2b)

| Window | Scenes | Clear views per cell | Mean LST | Correlation with main map | Hottest-10% overlap with main |
|---|---|---|---|---|---|
| March | 17 | 15.4 | 28.8 °C | 0.77 | 0.36 |
| April | 18 | 13.6 | 34.4 | 0.85 | 0.44 |
| May | 17 | 12.3 | 37.0 | 0.85 | 0.40 |
| **June** | **11** | **5.4** | 37.3 | **0.58** | **0.15** |
| March–May | 52 | 41.4 | 32.8 | 0.85 | 0.45 |
| March–June, each scene minus its own mean | 47 | 44.3 | — | 0.86 | 0.43 |
| March–May, each scene minus its own mean | 41 | 39.5 | — | 0.85 | 0.42 |

| Target used to fit the model | CV R² | CV MAE | Tree effect (°C per +10 pp) |
|---|---|---|---|
| Main (March–June median) | 0.30 | 0.92 | −0.096 |
| March–May median | 0.27 | 0.84 | −0.074 |
| March–June scene anomalies | 0.31 | 0.78 | −0.092 |
| March–May scene anomalies | 0.29 | 0.78 | −0.085 |

- **The model's conclusions don't depend on the season choice.** Fit and tree effect barely move.
- **The exact "hottest 10%" cells do depend on it** (only ~43% overlap). June is the odd month out.
- Per-scene anomalies give a slightly cleaner target: MAE 0.78 instead of 0.92 °C.

### What drives surface heat? (RQ1, `m_ablation.json`, `m_importance.json`)

| Feature group | R² of the group alone | R² lost when dropped | Error added when scrambled (MAE) |
|---|---|---|---|
| Tree canopy (cell + 100/300/600 m) | **0.26** | −0.035 | **+0.10 °C** |
| Terrain (elevation, slope, aspect) | 0.19 | −0.023 | +0.06 |
| Water (cover + distance) | — | −0.024 | +0.05 |
| All neighbourhood means | 0.28 | −0.029 | +0.11 |
| Buildings, roads | — | ≈0 | ≈0 |
| Grass, built-up, bare ground, brightness | — | 0 | 0 |

Full model: R² 0.30. "—" means the group alone explains nothing (R² ≤ 0).

- **Trees nearby are the main driver the model can see.** Tree canopy alone gets close to the full model.
- **Terrain and water come next.** Higher and steeper ground is cooler, and so is ground near water.
- **Buildings, roads and paving add almost nothing once trees are known.** In this data, "built-up" is largely the absence of trees.

### Model robustness (`m_ridge.json`, `m_cv_design.json`, `m_reverse_time.json`)

| Check | Result |
|---|---|
| Ridge penalty from 0.01 to 100 | R² 0.30 and the same tree coefficients every time. The penalty choice doesn't matter |
| **Random folds vs 600 m blocks** | Linear: R² 0.37 vs 0.30. **Gradient boosting: 0.51 vs 0.35** |
| Spatial blocks 150 → 1,200 m (linear) | R² 0.36 → 0.30 (bigger blocks are stricter; 900–1,200 m are noisy, with only 12–20 blocks) |
| Reverse time: fit 2022–25, predict 2014–17 | R² 0.18 on held-out blocks, vs 0.35 going forwards |
| Cells with few clear satellite views | Not needed: every cell has 40–53 clear views |

- **Random cross-validation would have overstated accuracy**, most of all for gradient boosting, which "memorises" neighbouring cells. This supports using spatial blocks and the simpler model.
- **Today's features predict today better than the past.** The city changed between 2014–17 and now, so present-day buildings and land cover fit the recent period best.

---

## E3: What does one intervention do? (150 sampled eligible sites each)

Median values. Area = the ~210 m × 210 m square around the site.

| Intervention | Tree effect | Footprint | Cooling in its own cell | Cooling over 210 m area | Area-cooling per 100 m² of footprint (°C·ha) |
|---|---|---|---|---|---|
| ~12 street trees | model | 360 m² | 0.14 °C | 0.027 °C | 0.067 |
| ~12 street trees | **consensus** | 360 m² | **0.28 °C** | **0.057 °C** | **0.141** |
| ~12 street trees | observed | 360 m² | 0.81 °C | 0.167 °C | 0.415 |
| Pocket park (one 30 m cell) | model | 900 m² | 0.11 | 0.029 | 0.024 |
| Pocket park | **consensus** | 900 m² | **0.26** | **0.062** | **0.051** |
| Pocket park | observed | 900 m² | 0.83 | 0.183 | 0.152 |
| Cool roofs on a 3 × 3 block | fixed rule (exploratory) | 3,749 m² of roof | 2.27 | 0.69 | 0.080 |

- **Per square metre, trees cool about 2.8× more than a pocket park.** A park spreads its area over grass and paving, while street trees put the same area into canopy.
- **Cool roofs look big, but only because of an assumed rule** (8 °C per fully coated roof, not learned from Kathmandu data). Keep them as an exploratory scenario.

---

## E4: Which planting strategy works best? (same capacity limits, same scoring)

Score relative to *temperature-first*:

| Budget | Random | Temperature-first | Heat × exposure (no model) | Model, static (app) | Model, iterative |
|---|---|---|---|---|---|
| 100 trees | 0.68 | 1.00 | 1.81 | 1.89 | **1.91** |
| 500 | 0.60 | 1.00 | 1.56 | 1.65 | **1.71** |
| 1,000 | 0.60 | 1.00 | 1.48 | 1.56 | **1.64** |
| 2,500 | 0.57 | 1.00 | 1.28 | 1.38 | **1.50** |
| 5,000 | 0.57 | 1.00 | 1.17 | 1.24 | **1.39** |

At 1,000 trees, in more detail:

| Strategy | Score | Score with p75 heat weight (check) | Resident-°C (check) | Mean temp. of planted spots | Trees near schools/clinics | 300 m blocks with trees | Max cooling |
|---|---|---|---|---|---|---|---|
| Random (10 seeds) | 115 | 53 | 23,387 | 34.0 °C | 28% | 122 | 0.9 °C |
| Temperature-first | 193 | 200 | **20,369** | 37.0 | 12% | 30 | 2.4 |
| Heat × exposure | 284 | 240 | 28,668 | 36.0 | 82% | 36 | 1.0 |
| Model, static | 301 | 253 | 28,346 | 35.9 | 78% | 18 | 1.3 |
| Model, iterative | **316** | **294** | 28,608 | 36.2 | 77% | 17 | 1.3 |

What this shows:
1. **Counting people is what matters most.** Heat × exposure, with no model at all, gets most of the gain (1.48× at 1,000 trees).
2. **The model adds on top of that:** +6% static, +11% iterative at 1,000 trees, and the gap **grows with budget**.
3. **Re-ranking (iterative) helps more than expected**, especially for big budgets (1.39 vs 1.24 at 5,000). After the first trees fill a spot, what new trees replace changes and the room left shrinks, so a one-time ranking goes stale. The chunk size barely matters (10, 50 or 200 trees: 316.5 / 316.5 / 315.0).
4. **"Hottest spots first" helps residents less than random planting, at every budget** (at 1,000 trees, resident-°C 20,369 vs 23,387). The hottest places are open grounds where few people live.
5. **There is a trade-off.** The model-based plans **concentrate** trees (17–18 blocks of 300 m) and give larger local cooling. Random planting spreads trees thinly and so "touches" more people by a small amount. Discuss this in the paper as an equity and distribution choice.

---

## E5: How stable are the recommendations?

Overlap with the default setting (1 = identical):

| Change | Top-10% candidate spots | 1,000-tree plan: 30 m cells | same, 150 m blocks | same, 300 m blocks | Rank correlation of benefit (Spearman) |
|---|---|---|---|---|---|
| Tree effect: model only | 0.97 | 0.87 | 0.83 | 0.81 | 1.00 |
| Tree effect: observed | 0.98 | 0.99 | 1.00 | 1.00 | 1.00 |
| Focus: residents | 0.52 | 0.23 | 0.24 | 0.35 | 0.98 |
| Focus: pedestrians | 0.58 | 0.42 | 0.47 | 0.74 | 0.96 |
| Focus: schools & clinics | 0.50 | 0.37 | 0.52 | 0.50 | 0.92 |
| Heat weight: degrees above 75th percentile | 0.47 | 0.41 | 0.46 | 0.59 | 0.86 |
| Heat map: March–May | 0.27 | 0.15 | 0.21 | 0.29 | 0.83 |
| Heat map: March–June, per-scene anomalies | 0.36 | 0.24 | 0.35 | 0.44 | 0.87 |
| Heat map: March–May, per-scene anomalies | 0.33 | 0.21 | 0.27 | 0.39 | 0.85 |

Overlaps are Jaccard (1 = identical). Alternative heat maps are rescaled to the main map's mean and spread before use.

The strategy ranking holds under every tree effect (1,000 trees, score vs temperature-first):

| Tree effect | Heat × exposure | Model, static |
|---|---|---|
| Model only | 1.49 | 1.57 |
| Consensus | 1.48 | 1.56 |
| Observed | 1.47 | 1.55 |

A plan made for one focus, scored on every focus (1,000 trees, share of the best possible for that column):

| Plan made for ↓ / scored on → | Balanced | Residents | Pedestrians | Schools & clinics |
|---|---|---|---|---|
| Balanced | **100%** | 92% | 94% | 84% |
| Residents | 86% | **100%** | 70% | 47% |
| Pedestrians | 94% | 90% | **100%** | 61% |
| Schools & clinics | 93% | 81% | 73% | **100%** |

What this shows:
1. **The uncertain tree effect changes *how much* cooling, not *where* to plant.** The ranking of spots is unchanged (ρ = 1.00), because the tree effect scales every site by almost the same amount.
2. **Who you choose to help changes *where* a lot** (only 23–42% of plan spots shared). This is a value choice for planners, not a modelling detail.
3. **The balanced plan is a safe compromise.** It keeps at least 84% of the best achievable benefit for every group. Single-focus plans can drop to 47%.
4. **The heat weighting is a real design choice** (41% overlap), so report it.
5. **The biggest source of instability is the heat map itself.** Building the summer map a slightly different way (March–May, or per-scene anomalies) leaves only 15–24% of the exact plan cells in common, and still only 29–44% at the 300 m block level. The 30 m heat map is noisy because the satellite really sees ~100 m and cloud gaps differ from cell to cell. **For the paper:**
   - Present recommendations as **areas, not exact cells**.
   - Consider a **consensus plan**: weight by the average of several heat maps, or keep only the sites that appear in most variants.
   - The *strategy* conclusion does **not** depend on the heat map (see E6 below). Only the exact *locations* do.

---

## E6: Does the strategy ranking hold under other heat maps? (1,000 trees)

Score relative to temperature-first, for plans made **and** scored with the same heat map:

| Heat map | Random (3 seeds) | Heat × exposure | Model, static |
|---|---|---|---|
| Main (March–June median) | 0.64 | 1.48 | **1.56** |
| March–May median | 0.60 | 1.25 | **1.43** |
| March–June, per-scene anomalies | 0.60 | 1.25 | **1.35** |
| March–May, per-scene anomalies | 0.60 | 1.23 | **1.34** |

**Yes, it holds.** Under every heat map the order is the same:
- the model-based plan is best;
- heat × exposure comes next;
- temperature-first beats only random.

The model's edge over heat × exposure is **larger** with the alternative maps (+8–15%) than with the main one (+6%). Scored on the main map instead, plans made with the other maps keep almost all of their advantage (1.49–1.55×).

---

## Data quality (`data_quality.json`)
All checks pass:
- every raster is in UTM 45N, and the grid matches the LST raster exactly;
- no layer has missing values;
- all shares are in 0–1, and land-cover shares sum to ≤ 1.0001;
- LST ranges from 26.9 to 38.1 °C;
- all 45,285 buildings and the other map layers are valid shapes (3 duplicate buildings).

## Where the model is wrong (`m_residuals.json`, `maps/residuals.csv`)

| Observed temperature | Bias (prediction − observed) | MAE |
|---|---|---|
| Coolest 10% (26.9–32.2 °C) | +1.41 °C | 1.54 °C |
| Middle 50% (33.1–34.8 °C) | −0.30 to +0.40 | 0.42–0.56 |
| Hottest 10% (35.5–38.1 °C) | −1.88 °C | 1.88 °C |

- **The model squeezes extremes.** It is too warm where it's coolest and too cool where it's hottest.
- Errors are about the same across land-cover types (MAE 0.78–1.06 °C).
- The app avoids this bias, because it starts from the **observed** map and models only changes.

## Sensitivity to the planner's own assumptions (`s_planner_assumptions.json`, 1,000 trees)

| Assumption (default) | Values tested | Plan overlap with default |
|---|---|---|
| School/clinic radius (75 m) | 50, 100, 150 m | 0.87, 0.88, 0.80 |
| Heritage planting room (50%) | 0, 25, 100% | 1.00 (heritage cells are never in the top 1,000-tree plan) |
| Exposure floor (0.15) | 0, 0.5, 1.0 | 0.86, 0.73, **0.48** |

- **The exposure floor matters most.** It decides how much empty hot ground counts compared with places where people are. Report it as a design choice.
