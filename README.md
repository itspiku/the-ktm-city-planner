# The Ktm City Planner

**A 3D map of Kathmandu that shows where the city is too hot, and lets you test ways to cool it down before building anything.**

---

## The problem

Kathmandu is getting hotter.

- The centre of the city is **2–4 °C hotter** than the edges. This is called the *urban heat island* effect.
- Concrete is replacing fields and trees fast. Built-up land in the valley **doubled between 2008 and 2023**.
- Open space has shrunk to just **0.5%** of the valley.
- Old ponds and stone water spouts that used to cool the city are drying up or disappearing.
- The people hit hardest are street vendors, construction workers and families in hot tin-roofed homes. In one 2026 survey, **almost half of migrant workers said heat had harmed them**.

Yet Kathmandu has **no heat plan, no street-level heat map, and no simple way to decide where trees or parks would help the most**. City planners have to guess.

## What we built

The Ktm City Planner is a website with a **3D map of central Kathmandu** (from Swoyambhu to Putalisadak, Thamel to Tripureshwor).

### 1. See the heat
- Every building is coloured by how hot that spot gets in summer: **red = hot, blue = cool**.
- The heat comes from **real satellite data** (NASA/USGS Landsat), not guesses.
- Click any spot to see its temperature and **why** it's hot: too much concrete, no trees, far from water, and so on.
- **Real 3D hills:** the valley's shape comes from elevation data, so Swoyambhu hill rises out of the city and the forested Nagarjun hills stand behind it.
- **Floating landmark labels** (Swoyambhu, Rani Pokhari, Thamel, Durbar Square, Tundikhel and more) show each place's temperature live. They show a cooling badge when your plans change it.
- **Dark "heat mode"** (the default) makes the hot and cool colours glow; switch to a light daytime map with ☀.

What the map shows on a summer day:

| Place | Ground temperature |
|---|---|
| Swoyambhu forest | 29.9 °C |
| Rani Pokhari (pond) | 31.7 °C |
| New Road | 34.1 °C |
| Putalisadak | 35.3 °C |
| Tundikhel (open ground) | 36.9 °C |

### 2. Try ideas and see the result instantly
Use the tools to change the city and watch the temperature change live:

| Tool | What it does |
|---|---|
| 🌳 Tree / 🌲 Tree row | Plant one tree, or a row of trees along a street |
| 🌿 Park | Turn an area into a park |
| 💧 Pond | Add or bring back a pond |
| ⬜ Cool roof | Paint roofs white so they absorb less heat |
| 🏗 New build | Draw a plot and compare 3 building designs, each graded A–E for heat |

Heritage areas such as Durbar Square are protected: the tools won't demolish anything there.

### 3. Get a tree planting plan
Tell it **how many trees** you have (100–5,000) and **who to help most**: residents, people walking, or schools and clinics. It then:
- finds spots where trees can actually fit (not on roofs or roads),
- picks the spots that are hottest and where the most people would feel the shade,
- shows the estimated cooling,
- plants them on the map in one click, or downloads the plan as a map file to share with ward offices.

Example: a 1,000-tree plan puts trees on spots averaging **35.8 °C**, hotter than the area average of 33.9 °C. That's where they help most.

### 4. "Where to act first"
A ready-made list of the hottest busy spots, each with the best fix (trees, cool roofs or a small park) and how much it would cool.

## How it works (simple version)

1. **Satellite data:** summer ground temperature, tree cover (a detailed 1 m map), land use, height of the land, and population.
2. **City map data:** 45,000+ buildings, roads, parks, rivers, schools, shops and bus stops from OpenStreetMap.
3. **The model:** we split the area into small 30 m squares. The computer learns how trees, water, concrete and buildings change the temperature of each square. It follows simple physics rules: trees and water can only cool, concrete can only heat.
4. **Fact check:** we compared the model with real life, using places that gained or lost trees between 2016 and 2025. Real trees cooled **more** than the model first predicted, so we adjusted it to match the real-world evidence.

## How accurate is it?

- On parts of the city it had never seen, the model is usually within **about ±0.9 °C**.
- The map always starts from the **real satellite temperature**. Only the *change* from your edits is estimated.
- It shows **ground temperature** (how hot roofs and roads get), not the air temperature you feel.
- Use it to **compare options and decide where to act first**. It isn't a final engineering answer, so check sites on the ground before planting.

## Run it on your computer

You need [Node.js](https://nodejs.org) installed.

```powershell
cd web
npm install
npm run dev
```

Then open **http://localhost:5173** in your browser. All the map data is already included.

## Rebuild the data (optional, for developers)

Needs Python 3.10+ and a free Google Earth Engine account. The project ID is set in `config.json`.

```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\earthengine authenticate
.\.venv\Scripts\python pipeline\01_osm_download.py
.\.venv\Scripts\python pipeline\03_gee_export.py
.\.venv\Scripts\python pipeline\02_buildings_heights.py
.\.venv\Scripts\python pipeline\06_gee_extra.py
.\.venv\Scripts\python pipeline\04_build_grid.py
.\.venv\Scripts\python pipeline\07_train_models.py
```

## What's in this folder

| Folder | What's inside |
|---|---|
| `web/` | The website (React + MapLibre 3D map) |
| `pipeline/` | Python scripts that download and prepare the data and train the model |
| `reports/`, `research_notes/` | Our research on Kathmandu's heat and cooling ideas from other cities |
| `PLAN.md` | Our step-by-step hackathon plan |

## Data sources

OpenStreetMap contributors · Landsat 8/9 (USGS/NASA) · Sentinel-2 (ESA) · ESA WorldCover · Meta 1 m Canopy Height · Google Dynamic World · Google Open Buildings 2.5D · WorldPop · SRTM elevation.
