# Data dictionary: grid layers (`grid.json`)

One value per 30 m cell. Shares are in 0–1.

| Layer | Meaning | Unit |
|---|---|---|
| `lst` | Median summer land surface temperature, March–June 2019–25 | °C |
| `lst_early`, `lst_late` | Same, 2014–17 and 2022–25 (validation only) | °C |
| `clear_obs` | Clear Landsat views behind `lst` | count |
| `tree_frac` | Share under tree canopy ≥ 3 m (Meta 1 m canopy) | share |
| `tree_frac_wc` | Tree share from ESA WorldCover (kept for comparison) | share |
| `canopy_share`, `canopy_h` | Canopy share and mean canopy height | share, m |
| `green_low_frac` | Grass and shrubs | share |
| `built_frac` | Built-up surface (roofs and paving) | share |
| `bare_frac` | Bare ground | share |
| `water_frac` | Water | share |
| `*_r100`, `*_r300`, `*_r600` | Mean of that share within 100 / 300 / 600 m | share |
| `bldg_cover` | Building footprint share | share |
| `bldg_height_mean` | Mean building height over footprints | m |
| `road_frac` | Road surface share | share |
| `wide_road_len_m` | Length of wide roads (street-tree verges) | m |
| `parking_share` | Parking area share | share |
| `open_space` | Mapped open space (1 = yes) | flag |
| `albedo` | Broadband surface brightness (Landsat) | 0–1 |
| `ndvi` | Vegetation index (Sentinel-2), not a model feature | −1–1 |
| `elev`, `slope_deg`, `northness` | Elevation, slope, north-facing (cos of aspect) | m, °, −1–1 |
| `dist_water_m` | Distance to the nearest cell that is ≥ 30% water | m |
| `pop` | Residents per cell (WorldPop 2020, spread from 100 m) | people |
| `ped_len_m` | Footpath and pedestrian street length | m |
| `n_shops`, `retail_share` | Shops count; retail/market land share | count, share |
| `n_transit` | Bus stops | count |
| `n_vulnerable` | Schools and clinics | count |
| `heritage` | Inside a (hand-drawn) heritage zone (1 = yes) | flag |
| `dw_<class>_early/late` | Dynamic World class probability, 2016–18 and 2023–25 (validation only) | 0–1 |
