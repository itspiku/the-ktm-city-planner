# The Ktm City Planner

**A 3D map of Central Kathmandu that shows where the ground gets hot, lets you test ways to cool it, and helps identify where action could make the greatest difference.**

> **Urban planning shapes the city. Temperature is one of its consequences.**

## 📄 [Read the research paper (PDF)](https://drive.google.com/file/d/11J-fLmdTmbwa4xsskrinwr3a6bab6tuI/view?usp=sharing)

**[_Planning Decides the Heat: Land Use, Urban Form and Where to Act First in Central Kathmandu_](https://drive.google.com/file/d/11J-fLmdTmbwa4xsskrinwr3a6bab6tuI/view?usp=sharing)**  
Prakash Chaudhary and Purnima Acharya

🎥 **[Watch the demo video (Google Drive)](https://drive.google.com/drive/folders/1Q5vpqQBI5DG2qt2k0bdZYTWeAZM4xyTI?usp=sharing)**

![3D heat map of Central Kathmandu with landmark temperatures](docs/images/01-heat-map.jpg)

Ktm City Planner is an urban-heat simulation and decision-support platform developed for Central Kathmandu, Nepal. It combines city-map data, satellite observations and a temperature model so users can explore development scenarios, test cooling interventions and generate location-based recommendations.

---

## The problem

Kathmandu is experiencing rapid urban change. Fields, trees and open spaces are being replaced by buildings and paved surfaces, while some traditional ponds and water spouts are disappearing or becoming less reliable. These changes affect how the city absorbs, stores and releases heat.

The result is not the same everywhere. In our Central Kathmandu study, the summer land-surface temperature map showed a difference between places such as:

| Place | Observed summer land-surface temperature |
|---|---:|
| Swoyambhu forest | **29.9°C** |
| Rani Pokhari | **31.7°C** |
| New Road | **34.1°C** |
| Putalisadak | **35.3°C** |
| Tundikhel | **36.9°C** |

These are satellite-derived **land-surface temperatures**: the temperature of surfaces such as roofs, roads, soil and tree canopy. They are not air temperatures or direct measurements of how hot a person feels.

The challenge is bigger than identifying hot places. Planners also need to know what different development choices might do, where trees or parks could help, and how to use limited resources effectively.

## What we built

The Ktm City Planner is a website with an interactive 3D map of Central Kathmandu, covering the area from Swoyambhu to Putalisadak and from Thamel towards Tripureshwor.

### 1. Explore the city's heat

- Buildings and map locations are displayed with a heat layer: **red indicates hotter surfaces and blue indicates cooler surfaces**.
- The baseline heat layer is derived from **Landsat 8 and 9 satellite observations** from March to June, 2019–2025.
- Click a location to inspect its estimated surface temperature and the mapped features associated with it, such as tree cover, buildings, roads and nearby water.
- The 3D terrain uses elevation data, showing features such as Swoyambhu hill.
- Floating labels identify local landmarks, including Swoyambhu, Rani Pokhari, Thamel, Durbar Square, New Road and Tundikhel.
- The interface includes a dark heat-map view and a lighter daytime map view.

![Priority view: green shows where a tree would help most](docs/images/02-priority.jpg)
*Priority view: the greener a spot, the more a tree there would help hot, busy places.*

### 2. Simulate planning decisions

The simulation lets users change a location and see the model-estimated surface-temperature difference on the map.

| Tool | What it lets users explore |
|---|---|
| **Tree** | Add an individual tree to an eligible location |
| **Tree row** | Add a row of trees along a suitable street or open area |
| **Park** | Convert a selected open area into a pocket park |
| **Pond** | Explore adding or restoring a water feature where supported |
| **Cool roof** | Explore a reflective-roof scenario |
| **New build** | Draw a plot and compare alternative building layouts, including greener courtyard-based designs |

The map does not replace the observed satellite baseline with a completely model-generated map. It starts with the observed surface temperature and adds the **model-estimated change** between the existing and proposed scenario.

These simulations help compare alternatives. They are not guarantees of the temperature that would occur after construction or planting.

### 3. Generate a tree-planting plan

Users can select a tree budget, currently designed for **100–5,000 trees**, and choose who the plan should prioritize:

- Residents
- Pedestrians
- Schools and clinics
- A balanced combination

The recommendation engine considers:

1. **Available space:** mapped areas where trees may fit, subject to capacity and restrictions.
2. **People who may benefit:** residents, pedestrian-activity indicators and nearby schools or clinics.
3. **Potential cooling benefit:** the estimated effect of a tree on its own location and surrounding areas.

The planner ranks locations, groups nearby locations into understandable sites, and can apply the plan to the map or export it for further review.

![Tree planting plan for 1,000 trees](docs/images/03-tree-plan.jpg)
*A 1,000-tree plan: trees go to spots averaging 35.9 °C (area average 33.9 °C), 78% of them within 75 m of a school or clinic.*

![Change view after planting the plan](docs/images/04-cooling-change.jpg)
*After planting: the Change view shows the modelled surface cooling around the new trees (green dots), and landmark labels show the change.*

### 4. See where to act first

The platform also produces a shortlist of priority locations. For each location, it evaluates possible interventions such as street trees, cool roofs or a pocket park, where the mapped conditions allow them.

The aim is not simply to select the hottest place. It is to identify places where an intervention may produce a useful cooling benefit in areas where people are exposed.

![Where to act first panel](docs/images/05-where-to-act-first.jpg)
*Where to act first: hot, busy spots with each option's modelled cooling over the surrounding ~200 m.*

---

## How it works

The project combines several open geospatial datasets.

| Data | Source | How it is used |
|---|---|---|
| Land-surface temperature | Landsat 8/9, USGS/NASA | Baseline summer surface-temperature observations |
| Land cover and surface features | ESA WorldCover and Sentinel-2 | Vegetation, built surfaces and other environmental features |
| Tree canopy | Meta/WRI 1 m canopy-height data | Estimate tree-canopy coverage |
| Buildings and roads | OpenStreetMap | Urban form and street network |
| Building heights | Google Open Buildings 2.5D, with available fallbacks | Building-height features |
| Land-cover change | Google Dynamic World | Supporting change analysis |
| Population | WorldPop | Residential exposure estimate |
| Elevation and terrain | NASA SRTM | Elevation, slope and aspect |
| Schools, clinics and amenities | OpenStreetMap | Indicators of places where people gather or may be more vulnerable |

Google Earth Engine is used in the satellite-data workflow. Landsat provides the thermal observations; Sentinel-2 and other land-cover datasets provide supporting environmental information.

### The heat model

The study area is represented by **15,276 planning cells**, each 30 m × 30 m, across approximately **13.7 km²** of Central Kathmandu. The model examines how tree cover, land cover, buildings, roads, water and terrain are associated with surface temperature. It also considers nearby features at different neighbourhood distances.

The main model is an interpretable constrained regression model. Its constraints encode expected directions for selected features—for example, tree cover and water are not allowed to receive positive warming coefficients in the constrained model.

**Resolution note:** Landsat thermal observations have an original spatial resolution of approximately 100 m, although the delivered data are resampled to 30 m. The 30 m grid is useful for spatial planning; it does not mean that every cell contains an independent 30 m thermal measurement.

---

## The research behind the platform

We did not want to build a website that only displays heat maps and produces recommendations. We wanted to test whether the recommendations make sense and whether different planning choices lead to meaningfully different modelled outcomes.

The research paper is:

**[_Planning Decides the Heat: Land Use, Urban Form and Where to Act First in Central Kathmandu_](https://drive.google.com/file/d/11J-fLmdTmbwa4xsskrinwr3a6bab6tuI/view?usp=sharing)**  
**Authors:** Prakash Chaudhary and Purnima Acharya

> 📄 **[Open the full paper (PDF, Google Drive)](https://drive.google.com/file/d/11J-fLmdTmbwa4xsskrinwr3a6bab6tuI/view?usp=sharing)**

The study investigates four questions:

- Which land-use and urban-form features are associated with hotter or cooler surfaces?
- How do different development layouts and open-space scenarios compare?
- Where could a limited tree-planting budget provide greater potential benefit?
- How stable are the findings when assumptions and heat-map inputs change?

### Selected findings

- The heat model achieved a spatially withheld-test **MAE of about 0.92°C** and explained approximately **30%** of the fine-scale temperature variation.
- In the open-land development scenarios, dense development produced a median model-estimated change of **+0.53°C**, a green courtyard-based layout **+0.02°C**, and a shaded-park scenario **−0.55°C** on the plot, relative to its existing condition.
- For a 1,000-tree budget, the model-based allocation achieved **1.56 times** the study's heat-and-exposure-weighted benefit of the hottest-spots-first strategy. An experimental version that re-ranked sites during allocation achieved **1.64 times** that benchmark.

These are results from the study's modelled scenarios and evaluation framework. They are not measured post-intervention cooling outcomes.

---

## How accurate is it? What are the limitations?

- The platform shows **land-surface temperature**, not air temperature, indoor temperature or personal thermal comfort.
- Landsat thermal observations have an original resolution of about 100 m. Exact 30 m cell-level temperature detail should therefore be interpreted cautiously.
- The model explains about 30% of the fine-scale variation. It is intended for comparing scenarios and supporting spatial prioritization, not for providing exact temperature forecasts at individual addresses.
- The estimated cooling effect of tree cover is uncertain. The research tests conservative, central and higher-effect assumptions.
- The cool-roof scenario uses an external assumption and is exploratory until it can be checked with local measurements.
- WorldPop provides population estimates, and mapped footpaths, shops and bus stops are proxies for pedestrian activity—not live population or pedestrian counts.
- Mapped planting capacity does not confirm actual site availability. Utilities, ownership, soil, access, permissions and local preferences must be checked on the ground.

---

## Run the website locally

### Requirements

- [Node.js](https://nodejs.org/) and npm
- Git, if cloning the repository

### 1. Clone the repository

```bash
git clone https://github.com/sunwaycatalyst/catalyst_pikachu.git
cd catalyst_pikachu
```

### 2. Install and start the web app

```bash
cd web
npm install
npm run dev
```

Open the local URL printed by Vite in your terminal. In the default configuration, this is:

[http://localhost:5173](http://localhost:5173)

The browser application uses the processed data included with the project. You do not need Google Earth Engine access just to run the website if those data files are already present.

---

## Reproduce the research experiments

These commands regenerate the results in `research/results/`. Python 3.10+ with `requirements.txt` installed is needed; `09_season_check.py` also needs Google Earth Engine access.

### Python model validation and data checks

Run from the repository root:

```bash
python pipeline/08_validate.py
python pipeline/09_season_check.py
python pipeline/10_model_experiments.py all
python pipeline/11_data_checks.py
python pipeline/12_robustness.py
```

### Web-side experiments

Run from the `web/` directory:

```bash
npm run experiments
npm run urban-form
npm run sensitivity
```

### Generate the paper figures

Run from the repository root:

```bash
python research/paper/make_figures.py
```

To compile the paper, install a LaTeX distribution and run from `research/paper/`:

```bash
pdflatex paper.tex
```

For reproducible results, preserve the input-data versions, configuration, random seeds and generated files used for each experiment.

---

## Project structure

```text
.
├── web/                         # Website (React + MapLibre 3D map), tests and experiments
├── pipeline/                    # Data preparation and model scripts
├── reports/                     # Project reports
├── research_notes/              # Research notes and supporting material
├── research/
│   ├── results/                 # Experiment outputs
│   ├── paper/                   # Research paper and figure-generation code
│   └── *.md                     # Methodology, data, results, model card, limitations
├── config.json                  # Project configuration, including GEE project ID
├── requirements.txt             # Python dependencies
└── PLAN.md                      # Project plan
```

---

## Data sources and attribution

This project uses or builds on data from:

- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- [USGS/NASA Landsat](https://www.usgs.gov/landsat-missions)
- [European Space Agency Sentinel-2](https://www.esa.int/Applications/Observing_the_Earth/Copernicus)
- [ESA WorldCover](https://esa-worldcover.org/)
- Meta / World Resources Institute canopy-height data
- Google Open Buildings and Dynamic World
- [WorldPop](https://www.worldpop.org/)
- [NASA SRTM](https://www.earthdata.nasa.gov/data/instruments/srtm)

---

**Urban planning shapes the city. Temperature is one of its consequences.**
