# The Ktm City Planner: Execution Plan

A 3D map of central Kathmandu that shows how hot each place gets. You can add trees, parks, cool roofs and ponds, or plan a new building block, and watch the estimated temperature change live.

Background research: [reports/Kathmandu urban heat solutions.md](reports/Kathmandu%20urban%20heat%20solutions.md)

---

## 0. Decisions already made

| Item | Decision |
|---|---|
| **Area** | Central Kathmandu, Swoyambhu → Putalisadak, Thamel → Tripureshwor/Bagmati |
| **Bounding box** | lat **27.690 – 27.720**, lon **85.285 – 85.325** (about 4 km × 3.3 km; adjust on the map in Step 1.1) |
| **Temperature shown** | Satellite **land surface temperature (LST)**, from summer daytime Landsat images. Not the air temperature people feel. Label it clearly. |
| **"Live estimate" method** | A statistical model trained on this area's own satellite data. It runs in the browser, so updates are instant. No physics simulation. |
| **Backend** | None. All data is pre-processed into static files, and the app is a static website. |
| **Optional second area** | Tokha or Budhanilkantha for the "new construction" demo, **only if time allows**. |

### Assumptions (change if wrong)
- Team of **4** people. If you have 2–3, merge roles as noted in Section 2.
- Hackathon length is **24–36 hours**. Phase 0 is done **before** the event if the rules allow pre-prepared data. If they don't, Phase 0 becomes the first 4–6 hours.
- Laptops can run Python 3.10+ and Node.js 20+.

---

## 1. What the finished demo does (definition of done)

**Must have (MVP):**
1. 3D map of the area: buildings extruded by height, roads, parks/green, water, river.
2. Heat layer: 30 m grid coloured by summer surface temperature, toggled on and off, with a legend in °C.
3. Click any spot to see its temperature plus *why it's hot*: built-up %, greenery, distance to water, building density.
4. **Intervention tools:** add trees (click/brush), draw a park, mark a cool roof on a building, add a pond. The heat grid and a "°C change" readout update live.
5. **Suggestions panel:** the top 10 places to act, each with a reason and an estimated benefit, and a "fly to" button.
6. An honesty box: "Estimated surface-temperature change ± model error. Indicative, not a measurement."

**Should have:**
7. **New construction mode:** draw a plot, pick a layout template (dense concrete / mid-rise with courtyards / green Newari-style), and see the heat score and tips side by side.
8. Before/after slider or split view.
9. Constraint layers: heritage zone (Basantapur/Hanuman Dhoka area) where buildings can't be removed, and existing water bodies and stone spouts.

**Nice to have:**
10. 10–20 real temperature readings from a bike ride, shown on the map to validate the heat layer.
11. Export a "plan report" (PNG or PDF) of the user's changes.
12. Nepali/English toggle.

---

## 2. Team roles

| Role | Owns | Main tools |
|---|---|---|
| **A: Data & satellites** | Heat grid, greenery, albedo, elevation, model features | Google Earth Engine (GEE), Python |
| **B: Model & logic** | Training the model, browser prediction, suggestions, new-construction scoring | Python (scikit-learn), TypeScript |
| **C: Front-end / 3D** | Map, 3D buildings, layers, intervention tools, UI | React, MapLibre GL JS, deck.gl |
| **D: Product, pitch & field** | Map-data cleanup (heritage zone, ponds), UX copy, demo script, slides, optional sensor ride | QGIS/geojson.io, slides |

**2 people:** A + B, then C + D. **3 people:** A + B, C, D.

---

## 3. Tech stack

- **Data processing:** Python 3.10+, `geopandas`, `shapely`, `osmnx`, `rasterio`, `numpy`, `pandas`, `scikit-learn`, `earthengine-api`
- **Satellite data:** Google Earth Engine (free for non-commercial/research use; **register a Cloud project early**)
- **Front-end:** Vite + React + TypeScript, **MapLibre GL JS** (3D buildings via `fill-extrusion`), **deck.gl** (heat grid and tree icons), Turf.js (geometry in the browser)
- **Basemap:** OpenFreeMap (free, no key) or MapTiler free tier, or no basemap at all (your own OSM layers are enough)
- **Hosting:** Vercel, Netlify or GitHub Pages (static)

### Repo structure
```
catalyst_pikachu/
├── PLAN.md
├── README.md
├── reports/                 # research (already here)
├── research_notes/          # research (already here)
├── data/
│   ├── raw/                 # downloads (git-ignored if large)
│   └── processed/           # final files the app loads
├── pipeline/                # Python scripts, numbered in run order
│   ├── 01_osm_download.py
│   ├── 02_buildings_heights.py
│   ├── 03_gee_export.js     # or .py, Earth Engine script
│   ├── 04_build_grid.py
│   ├── 05_train_model.py
│   └── 06_suggestions.py
└── web/                     # Vite + React app
    ├── public/data/         # copied from data/processed/
    └── src/
        ├── map/             # MapLibre + deck.gl layers
        ├── model/           # predict.ts, features.ts
        ├── tools/           # tree, park, roof, pond, new-construction tools
        └── ui/              # panels, legend, suggestions
```

---

## 4. Phase-by-phase steps

### Phase 0: Setup (before the event, or the first 1–2 hours)

| # | Step | Who | Done when |
|---|---|---|---|
| 0.1 | Register for Google Earth Engine with a Google Cloud project (non-commercial). **Do this first, since approval can take time.** | A | You can run a script in code.earthengine.google.com |
| 0.2 | Create the Python environment: `pip install geopandas osmnx rasterio scikit-learn earthengine-api` | A, B | `import osmnx` works |
| 0.3 | Scaffold the web app: `npm create vite@latest web -- --template react-ts`, then `npm i maplibre-gl deck.gl @deck.gl/mapbox @turf/turf` | C | A blank map centred on Ratna Park loads |
| 0.4 | Set up the repo: add the folders above and a `.gitignore` for `data/raw/`, `node_modules/` and `.env` | C | Everyone can pull and run |
| 0.5 | Fix the bounding box in a shared `config.json` (`bbox`, `grid_size_m: 30`, `crs: EPSG:32645`, which is UTM zone 45N) | A | All scripts read the same config |

### Phase 1: Base map data (OpenStreetMap)

| # | Step | Who | Details |
|---|---|---|---|
| 1.1 | Check the bounding box visually | D | Open it in geojson.io. It should include Swoyambhu stupa, Rani Pokhari, Tundikhel, Thamel, Putalisadak and the Bishnumati/Bagmati confluence area. |
| 1.2 | Download OSM features | A | With `osmnx.features_from_bbox`, get `building=*`, `highway=*`, `leisure=park`, `landuse=grass/forest/recreation_ground`, `natural=water/wood/scrub`, `waterway=river`, `amenity=place_of_worship`, `man_made=water_tap` (some stone spouts) and `historic=*`. Alternative: the Geofabrik Nepal extract. |
| 1.3 | Estimate building heights | A | `height` tag if present → `building:levels × 3 m` → otherwise **Google Open Buildings 2.5D Temporal** heights (check Kathmandu coverage in GEE) → else a default of 3 floors (9 m). Store `height_m` and `height_source`. |
| 1.4 | Clean and simplify | A | Clip to the bounding box, fix invalid geometries, drop tiny slivers, and simplify roads. Export `buildings.geojson`, `roads.geojson`, `green.geojson`, `water.geojson`. Aim for under ~15 MB total, and convert to PMTiles if larger. |
| 1.5 | Hand-made layers | D | Draw the **heritage constraint zone** (Kathmandu Durbar Square monument zone, approximate) and mark **stone spouts/ponds** (Rani Pokhari, Kamal Pokhari if inside, known hitis) in geojson.io. Export `heritage.geojson` and `water_heritage.geojson`. |
| 1.6 | First 3D render | C | Load the buildings as `fill-extrusion` (height = `height_m`), plus roads, green and water styling. **Milestone: a 3D city on screen.** |

### Phase 2: Temperature and environment layers (Earth Engine)

All rasters are exported at **30 m, EPSG:32645, clipped to the bounding box**.

| # | Layer | Source (GEE dataset ID) | How |
|---|---|---|---|
| 2.1 | **Land surface temperature (target)** | `LANDSAT/LC08/C02/T1_L2` + `LANDSAT/LC09/C02/T1_L2` | Filter **March–June**, years **2019–2025** (pre-monsoon is the hot, clearer season; monsoon images are mostly cloudy). Mask clouds and shadows with `QA_PIXEL`. Convert `ST_B10` to °C with `ST_B10 × 0.00341802 + 149.0 − 273.15`. Take the **median** of clear images. Note that Landsat passes over at about 10:30 local time, so this is late-morning heat. |
| 2.2 | Greenery (NDVI) | `COPERNICUS/S2_SR_HARMONIZED` (10 m, aggregated to 30 m) | Same season and years, cloud-masked median, NDVI = (B8 − B4)/(B8 + B4) |
| 2.3 | Land cover fractions | `ESA/WorldCover/v200` (10 m) or `GOOGLE/DYNAMICWORLD/V1` | Per 30 m cell: % trees, % grass, % built, % water, % bare |
| 2.4 | Albedo (needed for the cool roofs tool) | Landsat surface reflectance bands | Liang (2001) formula: `0.356·B2 + 0.130·B4 + 0.373·B5 + 0.085·B6 + 0.072·B7 − 0.0018` (after the scale factor), with a median over the season |
| 2.5 | Elevation | `USGS/SRTMGL1_003` | Swoyambhu hill is higher, and the model must not credit its coolness only to trees |
| 2.6 | Population (for suggestions) | `WorldPop/GP/100m/pop` (latest year) | Resample to 30 m |
| 2.7 | Export | — | GeoTIFFs to Google Drive, then `data/raw/` |
| 2.8 | Sanity check | A + D | Open in QGIS. **Swoyambhu forest and Rani Pokhari should be cooler than New Road/Putalisadak**, matching the published Kathmandu studies. If they aren't, check the cloud masking. |

### Phase 3: Build the grid (one table that drives everything)

`pipeline/04_build_grid.py` creates a **30 m grid**. The area works out to about 147 × 110 cells, roughly 16,000, which is small enough for the browser.

For each cell, compute:

| Feature | From |
|---|---|
| `lst` (target, °C) | 2.1 |
| `ndvi`, `tree_frac`, `grass_frac`, `built_frac`, `water_frac`, `bare_frac` | 2.2, 2.3 |
| `albedo` | 2.4 |
| `elev` | 2.5 |
| `bldg_cover` (share of the cell covered by buildings), `bldg_height_mean` | OSM buildings (1.3) |
| `road_frac` | OSM roads, buffered by road width |
| `dist_water_m` | Distance to the nearest water/river |
| **Neighbourhood features:** `tree_frac_r100`, `tree_frac_r300`, `built_frac_r300`, `water_frac_r300` | Mean of the cells within 100 m and 300 m |
| `pop` | 2.6 |
| `heritage` (0/1), `open_space` (0/1) | 1.5, OSM |

**Why the neighbourhood features matter:** they let the model learn how far a park or pond cools its surroundings, using the 100–300 m range that the Kathmandu pond study found. You don't have to invent that distance by hand. When a user adds a park, the nearby cells cool automatically because their `_r100`/`_r300` values change.

Export `grid.json`: an array of cells with id, row, column, centre coordinates and all features. Also export a matching `grid_geom` the front-end can draw.

### Phase 4: Model (the "live estimate" engine)

`pipeline/05_train_model.py`

| # | Step | Details |
|---|---|---|
| 4.1 | Baseline model | **Ridge regression** on standardized features, predicting `lst`. It's simple, explainable, and its coefficients run in the browser in a few lines of TypeScript. |
| 4.2 | Optional better model | A small **gradient-boosted tree** (scikit-learn `HistGradientBoostingRegressor`, about 100 trees, depth 4). Export it to JSON and write a small TypeScript tree walker. **Only do this if the ridge model's R² is poor.** |
| 4.3 | Honest validation | **Spatial block cross-validation**: split the area into about 5 × 5 blocks and hold whole blocks out, because random splits overstate accuracy for map data. Report **R²** and **MAE (°C)**. |
| 4.4 | Sense checks | More trees, water or albedo → cooler; more built-up → hotter. If a coefficient has the "wrong" sign, drop or merge the correlated features (for example keep `tree_frac` *or* `ndvi`, not both). |
| 4.5 | Calibrate to residuals | The model won't match each cell exactly, so store `residual = lst − predicted` per cell. In the app, **show `observed + (new_prediction − old_prediction)`**. The map then starts from the real satellite temperature and only the *change* comes from the model. This is the key trick for credibility. |
| 4.6 | Export | `model.json` containing feature names, means and standard deviations, coefficients, intercept, CV MAE and R² |
| 4.7 | Write up | 5 bullet points on how the model works and its limits, for the pitch and the in-app "About" panel |

**Target:** R² ≥ 0.6 with spatial CV and MAE ≤ 1.5 °C is good for a hackathon. Show the MAE as the "±" in the UI.

### Phase 5: Front-end app

| # | Step | Who | Details |
|---|---|---|---|
| 5.1 | Map shell | C | MapLibre with a pitched 3D view, buildings, roads, green and water, plus a layer toggle panel |
| 5.2 | Heat grid layer | C | deck.gl `GridCellLayer` or `PolygonLayer` coloured by °C. Use a sequential palette (yellow → red), semi-transparent, with a legend. Optionally drape the colour onto building roofs. |
| 5.3 | Inspect tool | C | Click a cell to show its temperature, the top 3 reasons it is hot/cool (largest feature × coefficient terms) and its land-cover breakdown |
| 5.4 | Prediction module | B | `web/src/model/predict.ts` with `predict(cellFeatures) → °C` (ridge: dot product) and `recomputeNeighbourhood(changedCells)`, which updates `_r100`/`_r300` only within 300 m of a change. Target is under 16 ms per update. |
| 5.5 | Intervention tools | C + B | Each tool edits cell features, then the affected area is re-predicted and redrawn. See the table below. |
| 5.6 | Results readout | C | Show "Area avg change: −0.8 °C (±1.2)", "Hottest cell change", "Cells improved", and **"Trees added: 120 · Est. cost: NPR …"** (use rough unit costs and label them as rough). |
| 5.7 | Undo / reset / before-after | C | Keep a stack of changes, and add a split-view slider |
| 5.8 | Honesty and About panel | D | State that it shows surface temperature, explain the model, show the MAE, list sources, and mention the residual trick in plain words |

**Intervention → feature changes (starting values; tune them):**

| Tool | How the user applies it | Feature change per affected cell |
|---|---|---|
| **Tree** | Click or brush; one tree ≈ 30 m² canopy | `tree_frac += 0.033` per tree (900 m² cell), capped at 1. Reduce `built_frac`/`road_frac` proportionally only if planted on paved ground. **Not allowed on building footprints.** |
| **Park** | Draw a polygon | Inside: `tree_frac → 0.4`, `grass_frac → 0.4`, `built_frac → 0.1`, `bldg_cover → 0` (warn if it removes buildings, and **block this in the heritage zone**) |
| **Cool roof** | Click buildings | Raise the cell's `albedo` by `bldg_cover × (0.6 − current roof albedo≈0.15)`. Note: the model only knows albedo from satellite data, so treat the result as approximate. Cross-check with the research (about 1 °C *indoor*, Ahmedabad). |
| **Pond / spout restoration** | Draw a polygon or click a mapped pond | `water_frac → 0.8` inside. `dist_water_m` updates for neighbours. Add a tooltip: "only cools while it holds water; dry ponds get hot". |
| **Green street / depave** | Draw a line along a road | Buffer 5 m, then `road_frac −`, `grass_frac/tree_frac +` |

Use Turf.js to work out which grid cells a click or polygon covers.

### Phase 6: Suggestions engine

`pipeline/06_suggestions.py` precomputes the suggestions, and the front-end can re-rank them live.

1. **Priority score per cell** = `norm(lst) × norm(pop + pedestrian proxy) × (1 − norm(tree_frac)) × feasibility`
   - Pedestrian proxy: length of `footway`, `pedestrian`, `residential` and `tertiary` roads in the cell, plus shops/markets
   - `feasibility` = 1 if open space, a wide road verge or a parking lot is available; 0.5 if only rooftops; 0 if heritage-restricted for that action
2. For the top cells, **simulate the best action** with the model (trees vs cool roofs vs pocket park vs pond) and keep the one with the biggest °C drop per rough cost.
3. Output `suggestions.json`: `{cell, action, est_delta_c, reason, coords}`, e.g. "Plant ~40 street trees along this stretch: high heat (38.2 °C), busy footpaths, only 3% greenery → est. −0.6 °C (±1.2)".
4. Show these in the front-end as a ranked list with "Fly to" and "Apply this suggestion" buttons, so one click adds the trees and shows the change.

### Phase 7: New construction mode (Should have)

1. The user draws a plot polygon. If it's outside the box, warn that the model is only trained for this area.
2. They pick a template:

| Template | `bldg_cover` | `height` | `tree_frac` | `grass` | `albedo` | Notes |
|---|---|---|---|---|---|---|
| Dense RCC (typical today) | 0.75 | 15 m | 0.02 | 0.02 | 0.15 | Baseline |
| Mid-rise + courtyards | 0.50 | 15 m | 0.15 | 0.10 | 0.25 | Courtyard (chowk) idea |
| Green Newari-inspired | 0.45 | 12 m | 0.20 | 0.15 | 0.30 | Courtyards, brick, light roofs |
| Custom | sliders | sliders | sliders | sliders | sliders | — |

3. The app shows predicted surface temperature for each template side by side, a **heat score A–E** and a **checklist of tips**: ≥15% tree canopy, light/cool roofs, permeable parking, shade on south and west façades, keep or restore water, courtyards for airflow, avoid continuous walls of tall buildings.
4. Pitch it as "planning tool for new wards" and show it on Tokha/Budhanilkantha farmland **only if you built the second area**. Otherwise demo it on a parking lot or open plot inside the main box.

### Phase 8: Validation (Nice to have, but very convincing)

1. Build or borrow a temperature logger. An ESP32 with an SHT31/BME280 sensor in a shaded, ventilated housing and an SD card is enough. A phone and a handheld thermometer also work.
2. Ride a fixed loop (Swoyambhu → Thamel → Rani Pokhari → New Road → Putalisadak) at about 1–3 pm. Log GPS and temperature every 10 seconds.
3. Plot the readings on the map and compare the *pattern* (hot vs cool spots) with the heat layer. Expect lower contrast in November; say so.
4. Put one slide on this: "We ground-checked the satellite map."

### Phase 9: Polish, deploy, pitch

| # | Step | Who |
|---|---|---|
| 9.1 | Fix load times: compress JSON, lazy-load layers, check on a mid-range laptop | C |
| 9.2 | Deploy to Vercel/Netlify, and **record a backup video** of the demo in case the Wi-Fi fails | C |
| 9.3 | Write the README: what it is, how to run it, data sources, model limits | B |
| 9.4 | Slides (6–8): problem, Kathmandu evidence, gap, demo, how it works, validation, impact and next steps | D |
| 9.5 | Rehearse the demo at least 3 times | All |

---

## 5. Timeline

### Before the event (if allowed): about 1–2 evenings
- Phase 0 complete, GEE approved
- Phases 1.2–1.4 and 2.1–2.7 exported (data is the slowest part)
- Basic 3D map rendering (1.6)

### During the event (24 h version; stretch each block proportionally for 36–48 h)

| Hours | A: Data | B: Model | C: Front-end | D: Product |
|---|---|---|---|---|
| 0–2 | Finish exports, sanity check (2.8) | Set up the pipeline skeleton | 3D map + layers (5.1) | Heritage/water layers (1.5), UX sketch |
| 2–6 | Build the grid (Phase 3) | — | Heat grid layer (5.2) + inspect (5.3) | Copy, legend, About panel text |
| 6–10 | Help B, then the suggestions inputs | Train and validate the model (Phase 4) | Tools skeleton (5.5): tree first | Demo story, start slides |
| 10–14 | Suggestions (Phase 6) | `predict.ts` + neighbourhood update (5.4) | Wire tools to the model → **live change works** ✅ | Test as a user, log bugs |
| 14–18 | Help C | New construction scoring (Phase 7) | Park, roof and pond tools, results readout (5.6) | Optional sensor ride (Phase 8) |
| 18–21 | Bug fixes | Suggestions in the UI | Before/after, undo, polish | Slides done |
| 21–24 | Freeze features | README | Deploy + backup video | Rehearse ×3 |

**Hard checkpoints:**
- **H6:** heat grid visible on the 3D map. If not, cut the optional second area and all nice-to-haves.
- **H14:** adding a tree changes the map live. If not, fall back to precomputed scenarios (see risks).
- **H21:** feature freeze. Only bug fixes after this.

---

## 6. Risks and fallbacks

| Risk | Fallback |
|---|---|
| GEE account not approved in time | Download Landsat Collection 2 Level-2 scenes manually from USGS EarthExplorer (needs a free account) and process them with `rasterio`. Or use ESA WorldCover alone for land cover. |
| Too many clouds in the Landsat composite | Widen the years to 2016–2025, or allow October–November images too (cooler, but the *pattern* still shows) |
| OSM building heights mostly missing | Use the 3-floor default and state it. Heights matter less for the model than built cover. |
| Model R² is poor (< 0.4) | Drop to fewer features (tree, water, built, albedo, elevation), try 60 m cells, and keep the residual trick so the map still shows real temperatures |
| Live update is laggy | Re-predict only cells within 300 m, debounce brush strokes, and use typed arrays instead of objects |
| Front-end falls behind | Cut new construction mode to a static comparison table. Keep trees + park + suggestions. |
| Live demo breaks | Play the backup video, and have 3 precomputed scenarios ready ("plant New Road", "restore pond", "cool roofs in Asan") |
| Judges ask "is the number real?" | "It's surface temperature from Landsat. The *change* is a statistical model trained on this area, with ±X °C error from spatial cross-validation. It's a screening tool to prioritise where to act, not a final engineering answer." |

---

## 7. Demo script (3 minutes)

1. **(20 s) Hook:** "Central Kathmandu is 2–4 °C hotter than its outskirts, open space is down to 0.5% of the Valley, and there's no heat plan. Here's the city as the satellite sees it." Fly over the 3D map with the heat layer on.
2. **(30 s) Explain:** click New Road (hot) and Swoyambhu (cool), and show the "why" breakdown.
3. **(40 s) Suggest:** open the Suggestions panel, pick #1, click "Apply", and watch the trees appear and the colour shift: "−0.7 °C ±1.1".
4. **(40 s) Plan:** draw a plot, switch Dense RCC → Green Newari-inspired, and the score goes from D to B with tips.
5. **(20 s) Trust:** "Model trained on Kathmandu's own satellite data, spatial cross-validated, ground-checked with a bike ride."
6. **(30 s) Impact and next:** ward offices can plan where to plant first, the rest of the Valley comes next, and real sensors can be added later.

---

## 8. Key sources (from the research report)

- Thapa et al. 2023: Kathmandu urban core about 4 °C warmer (station + satellite)
- Bhattarai et al. 2025 (*Urban Climate*, via Kathmandu Post): Swoyambhu 31.9 vs 36.0 °C; Rani Pokhari 2.7 °C cooler; ponds cool about 150–300 m
- Gautam et al. 2026: built-up 9.3% → 19.8% (2008–2023); LST vs built-up r = 0.751
- Vellingiri et al. 2020: cool roof on tin about 1 °C indoor (Ahmedabad)
- Bajracharya: traditional Newari houses 1–2 °C cooler in summer than RCC
- Cooling Singapore digital twin and the Google Heat Resilience tool: precedents for this kind of tool

Full citations are in `reports/Kathmandu urban heat solutions.md`.
