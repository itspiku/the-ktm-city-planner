# Known limitations

Each item says what it means for the results and where the evidence is.

| Limitation | What it means | Evidence |
|---|---|---|
| **Surface, not air, temperature** | Cooling figures are for roofs and ground at ~10:30 am, not what people feel | target definition |
| **~100 m thermal pixel on a 30 m grid** | Neighbouring cells aren't independent; exact 30 m spots are uncertain | Moran's I 0.94 at 30 m (`e2_validation.json`) |
| **Model explains ~30% of the variation** | Good for ranking and comparing, not for exact temperatures | block CV (`e2_validation.json`) |
| **Extremes are squeezed** | The hottest cells are predicted ~1.9 °C too cool; the app avoids this by starting from observed LST | `m_residuals.json` |
| **Tree effect is uncertain (0.1–0.6 °C per +10 pp)** | Changes *how much* cooling, but barely *where* to plant (ρ = 1.00) | `e5_stability.json`, `e2_validation.json` |
| **The real-change evidence rests on few places** | Only 3 cells clearly gained and 3 clearly lost trees in 2016–2025 | `model_report.json` |
| **Layers come from different years** | 2019–25 temperature vs 2020 population, 2021 land cover, today's OpenStreetMap | `DATA.md` |
| **The heat map depends on the compositing** | Exact planting sites overlap only 15–44% between map versions; the strategy ranking still holds | `e5_stability.json`, `e6_heatmap_strategies.json` |
| **Pedestrians are a proxy** | Footpaths, shops and bus stops from OpenStreetMap, not counts | — |
| **Population is 100 m WorldPop (2020)** | Spreading it onto 30 m adds no real detail | `DATA.md` |
| **Cool roofs come from an assumed rule** | 8 °C per fully coated roof, from US studies; not learned from Kathmandu data | `engine.ts` |
| **Heritage outlines are approximate** | Hand-drawn, not the legal UNESCO boundaries | `heritage.geojson` |
| **GIS room ≠ real planting room** | Pipes, ownership, soil and permission aren't in the data | — |
| **The exposure floor is a design choice** | Raising it from 0.15 to 1.0 changes half the plan | `s_planner_assumptions.json` |
