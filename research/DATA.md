# Data: sources, dates and resolution

**Study area:** a fixed box, 85.285–85.325 °E × 27.690–27.720 °N (Swoyambhu to Putalisadak), set in [`config.json`](../config.json).
**Grid:** 114 × 134 cells of 30 m (15,276 cells, ≈13.7 km²) in **WGS 84 / UTM zone 45N (EPSG:32645)**. The grid takes its exact transform from the Landsat LST raster.

The years of the layers do **not** all match. The table lists them so the mismatch can be reported in the paper.

| Layer (model feature) | Source | Period | Native resolution | How it reaches the 30 m grid |
|---|---|---|---|---|
| Summer surface temperature `lst` (**target**) | Landsat 8/9 Collection 2 Level-2, band ST_B10 | Mar–Jun, 2019–2025; clear-sky pixels only (QA bits 0–4), scenes < 70% cloud; per-pixel median | **~100 m** thermal (TIRS), delivered resampled to 30 m | Used as delivered (bilinear). Neighbouring 30 m cells are **not independent** |
| Early / late LST (validation only) | Landsat 8 / Landsat 8+9, same filters | 2014–17 and 2022–25, Mar–Jun | ~100 m | Bilinear |
| Surface brightness `albedo` | Landsat SR bands, Liang (2001) broadband formula | Mar–Jun 2019–2025, median | 30 m | Bilinear |
| Elevation, slope, north-facing `elev`, `slope_deg`, `northness` | SRTM GL1 | 2000 | 30 m | Bilinear |
| Tree canopy `tree_frac` (+ 100/300/600 m means) | Meta / WRI 1 m canopy height, share of area with trees ≥ 3 m | Imagery date varies by tile (check before publishing) | 1 m → 10 m | Area average |
| Grass, built-up, bare, water `*_frac` | ESA WorldCover v200 | 2021 | 10 m | Class fractions |
| Land-cover change (validation only) | Google Dynamic World V1, mean class probability | 2016–18 and 2023–25 | 10 m | Area average |
| Building footprint `bldg_cover` | OpenStreetMap (45,285 buildings) | Downloaded 2026-11-27 | Vector | Rasterised share |
| Building height `bldg_height_mean` | Google Open Buildings 2.5D Temporal, latest year available (OSM levels / defaults as fallback) | Latest year in the dataset | 4 m → 10 m | Average over footprint |
| Roads `road_frac`, wide-road length | OpenStreetMap | Downloaded 2026-11-27 | Vector | Rasterised share / length |
| Distance to water `log_dist_water` | OpenStreetMap water + WorldCover water | 2021 / 2026 | — | Distance to nearest cell ≥ 30% water |
| Residents `pop` (exposure only) | WorldPop, people per cell | **2020** | **100 m** | Spread evenly to 30 m: adds **no** new detail |
| Footpaths, shops, markets, bus stops (exposure only) | OpenStreetMap | Downloaded 2026-11-27 | Vector | Counts / lengths per cell. A **proxy** for pedestrians, not counts |
| Schools and clinics (exposure only) | OpenStreetMap | Downloaded 2026-11-27 | Points | Count within 75 m |
| Heritage zones (constraint only) | Hand-drawn outlines in `data/processed/heritage.geojson` | — | Vector | Cell flagged if > 30% covered. **Approximate, not the legal UNESCO boundary** |

## Known mismatches to state in the paper
- The **temperature** is a 2019–2025 composite, but **buildings and roads** are today's OpenStreetMap, **land cover** is 2021, **population** is 2020 and **elevation** is 2000.
- The **March–June** window includes the start of the monsoon. June has few clear scenes (11 of 63) and behaves differently. See `results/season_check.json`.
- The thermal pixel is ~100 m. The 30 m grid is used for *planning*. Accuracy is also reported at 90 m (`results/e2_validation.json`).
