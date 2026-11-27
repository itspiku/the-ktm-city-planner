# Tech, Data and Sensing Solutions for Urban Heat (catalogue for a Kathmandu student hackathon)

Research date: 27 Nov 2026. Scope: named, sourced examples of tech-driven heat measurement, prediction, communication and reduction, with notes on what a student team could prototype in days and adapt to Kathmandu (low budget, power cuts, dense old city, smartphone-heavy population, few official sensors). 16 searches/fetches were made. Where a figure could not be verified it is listed under Gaps rather than stated.

---

## 1. Citizen-science heat mapping (car, bike, personal weather stations, low-cost ESP32 networks, DIY WBGT)

### Takeaway
The best precedent for Kathmandu is in Nepal itself. People in Need's "Vayu Cast" project put 15 ESP32 sensors, assembled in Nepal, into Madhesh municipalities in June 2024. It moved from Wi-Fi to GSM and added local backup and auxiliary power so it would survive outages, and it was validated against DHM/WMO stations in Kathmandu Valley. Abroad, the main models are NOAA/CAPA's one-day car traverses ("Heat Watch"), bike-mounted sensors (Yale, Toronto, TU Delft), and quality-controlled crowdsourced Netatmo data (CrowdQC+ R package; a Pune network). DIY WBGT devices exist (about EUR 190 in Valencia; Arduino plus LM35 in Ecuador), but none has been validated for outdoor workers.

### Cited Findings
**Nepal / South Asia**
- **Vayu Cast, Madhesh Province, Nepal (installed June 2024; article dated 2 June 2026).** This is an ESP32-based device assembled locally in Nepal, with dust, temperature, humidity, pressure and power-management modules. 15 units sit at public institutions in Gaur and Siraha municipalities, including the Gaur municipality office. It is led by People in Need with DCA, under the UK FCDO-funded RAIN programme. Partners are Youth Innovation Lab, CSRC, LI-BIRD, Prerana, the Red Cross Red Crescent Climate Centre and the UK Met Office. Unit cost and sensor model numbers are not given. — [People in Need Nepal](https://nepal.peopleinneed.net/en/turning-heat-data-into-action-how-made-in-nepal-low-cost-sensors-can-help-madhesh-prepare-for-extreme-heat-13534gp)
- **Vayu Cast design changes.** (1) The prototype pushed data to sensor.community over Wi-Fi, and Wi-Fi proved a barrier. (2) Switching to GSM let the sensors work where internet is patchy. (3) Local data backup and auxiliary power were added so the units keep working through network and electricity outages. — [People in Need Nepal](https://nepal.peopleinneed.net/en/turning-heat-data-into-action-how-made-in-nepal-low-cost-sensors-can-help-madhesh-prepare-for-extreme-heat-13534gp)
- **Vayu Cast validation at five stations in Kathmandu Valley.** Temperature agreed strongly with DHM/WMO stations and Open-Meteo, and pressure tracked reliably. Humidity read slightly low. PM readings were sensitive to placement and airflow. Planned uses are SMS, radio and social-media alerts, schools changing outdoor schedules, health posts preparing ORS, and municipalities opening cooling spaces. Alert thresholds are not specified. — [People in Need Nepal](https://nepal.peopleinneed.net/en/turning-heat-data-into-action-how-made-in-nepal-low-cost-sensors-can-help-madhesh-prepare-for-extreme-heat-13534gp)
- **Pune, India (network set up 2023).** A dense urban climate network of low-cost Netatmo stations in a high-density Pune neighbourhood was designed for both research and citizen participation. The paper documents setup and quality-control measures. — [Journal of Sensors and Sensor Systems 14, 13 (2025)](https://jsss.copernicus.org/articles/14/13/2025/)

**Car traverses (NOAA / CAPA Heat Watch)**
- **How it works.** CAPA vehicle sensors log ambient temperature, humidity, latitude, longitude, speed and course every second along pre-planned routes. — [CAPA/Heat Watch summary reports, e.g. Chicago 2023](https://www.chicago.gov/content/dam/city/depts/cdph/environment/heat_watch/Summary-Report-Heat-Watch-Chicago_CAPA-12.15.2023.pdf); [climate.gov toolkit](https://toolkit.climate.gov/tool/heat-watch-campaigns)
- **Missoula County, Montana (12 Aug 2025).** Volunteers drove three time windows (6–7 am, 3–4 pm, 7–8 pm) and logged about 76,000 temperature and humidity measurements over 93 sq mi. Partners were the Center for Collaborative Heat Monitoring, CAPA Strategies and OMSI. — [Montana Standard](https://mtstandard.com/news/community/article_1b3abaf3-4dc1-54c0-8e2c-8b4dcf1e1523.html)
- **Tampa, FL.** Vehicle-mounted CAPA sensors use Verizon connectivity to send hyper-local temperature and humidity in real time, funded by an in-kind Verizon donation. The page is dated Aug 2026, and results were not found. — [City of Tampa](https://www.tampa.gov/news/2026-08/tracking-tampas-heat-194251)
- **Cape Town, South Africa (2024).** A Global South Heat Watch-style campaign showed large temperature differences between districts. — [Daily Maverick, 20 Jun 2024](https://www.dailymaverick.co.za/article/2024-06-20-thermal-inequalities-cape-town-heat-mapping-reveals-huge-temperature-differences-between-districts/)
- **Scale.** NOAA-supported campaigns have run in more than 60 cities since 2017, mostly by car. — [Bloomberg CityLab, 2022](https://www.bloomberg.com/news/articles/2022-11-28/citizen-scientists-map-urban-heat-down-to-the-block-level)

**Bike-mounted sensors**
- **Yale "Biking for Science and Health".** Sensors on public and private bikes record temperature, humidity, CO2, ozone and PM, tagged with GPS. Yale describes the approach as low-cost and user-friendly for cities. — [Yale Biking for Science](https://biking-for-science.yale.edu); [Yale Hixon fact sheet 2024](https://hixon.yale.edu/sites/default/files/2024-10/HIX24_FactSheet_BikeSensorstoMapHeat.pdf)
- **University of Toronto Mississauga.** A PhD researcher's bike carried a temperature sensor, GPS and camera. Industrial and commercial areas were consistently the hottest, while green and lakeside areas were cooler. — [U of T News](https://www.utoronto.ca/news/hot-wheels-researcher-pedals-through-mississauga-map-air-temperature-differences)
- **TU Delft / MeteoTracker (PLEA 2022).** A cycle-based IoT sensor was validated against Kestrel heat stress trackers at low riding speed. — [TU Delft research portal](https://research.tudelft.nl/en/publications/validating-a-cycle-based-iot-sensor-for-mapping-intra-urban-air-t/)
- **Montana (ESSD preprint 2025).** A low-cost bike sensor package was deployed more than 200 times over two years. — [ESSD preprint essd-2025-203](https://essd.copernicus.org/preprints/essd-2025-203/essd-2025-203-manuscript-version3.pdf)

**Crowdsourced personal weather stations and QC**
- **CrowdQC+ (Fenner et al., Frontiers in Environmental Science, 2021).** This open-source R package quality-controls crowdsourced air temperature from citizen weather stations, from a few dozen to thousands of stations. It needs no reference station data. It adds spatial QC aimed at radiation errors and a correction for sensor response time, and supports near-real-time use. It was tested on hundreds of Netatmo stations in Amsterdam and Toulouse. It does not handle precipitation, and the authors list tropical cities as future work. — [Frontiers paper](https://www.frontiersin.org/articles/10.3389/fenvs.2021.720747); [GitHub dafenner/CrowdQCplus](https://github.com/dafenner/CrowdQCplus)

**Open-hardware stations**
- **UrbanClimSense.** An open-source LoRa weather station for urban microclimate and outdoor thermal comfort in tropical settings. The repository includes ESP32 firmware for sensor nodes and gateway. It comes from a dataset record and has not been independently verified. — [Mendeley Data](https://data.mendeley.com/datasets/t67z2v2jj8/1)

**DIY WBGT / mean radiant temperature**
- **Valencia, Spain (Sensors, Nov 2023).** A low-cost device estimates WBGT, Thermal Sensation Index and MRT for about EUR 190 per unit. It was tested in an urban district, not on workers. — [PMC10674217](https://pmc.ncbi.nlm.nih.gov/articles/PMC10674217); [DOAJ](https://doaj.org/article/b2e0798240784f68b86a38604b0904c0)
- **Ecuador.** A WBGT meter was built from an Arduino Pro Mini, three LM35 sensors and an LCD. Globe temperature comes from a matte black sphere and wet-bulb temperature from moistened fabric. — [UTI repository record](https://rraae.cedia.edu.ec/vufind/Record/UTI_ce3f230e16e08a901cd9a17ac0df5fa1/Description)
- **Globe-size caveat.** The standard globe is a 150 mm black copper sphere, and smaller DIY globes such as 40 mm need validation. A central Alabama study found the Kestrel uses a 1-inch globe and calculates the 6-inch equivalent, so its WBGT is part measurement and part calculation. — [PMC7240860, Alabama WBGT methods comparison](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7240860/); [PMC8914846](https://pmc.ncbi.nlm.nih.gov/articles/PMC8914846)

### Inferences
- **Hackathon build.** An ESP32 + BME280 or SHT31 + GPS bike or backpack logger that writes to SD and uploads later, so it needs no connectivity, can be built in a weekend. It copies the Heat Watch traverse method using Kathmandu's bicycles, scooters or microbuses. Riding the same route at 6 am, 3 pm and 7 pm, as Missoula did, gives a first heat map of the old city (Asan, Indra Chowk, Patan Durbar Square lanes) against open areas such as Tundikhel.
- **Power cuts.** Vayu Cast's lessons are directly reusable: a GSM SIM module (SIM800L/A7670) instead of Wi-Fi, an SD-card buffer, and a battery or small solar panel. A team could partner with Youth Innovation Lab, which is Kathmandu-based and already built Vayu Cast, rather than start from scratch.
- **QC and siting.** Low-cost sensors need radiation shields (a 3D-printed or plastic-plate Stevenson screen) and CrowdQC+-style QC. Vayu Cast's humidity bias shows why calibration against a DHM station matters.
- **WBGT.** A DIY black-globe WBGT unit (black-painted ping-pong ball or copper float plus DS18B20) is a feasible prototype. Label it "indicative, not validated" given the small-globe caveat.

### Gaps
- Vayu Cast unit cost, sensor part numbers, the exact power solution and alert thresholds are not published in the article.
- No Heat Watch–style traverse in Kathmandu was found. A consolidated list of 2025–2026 Heat Watch cities was not found, though the NOAA/NIHHIS campaign page would have it.
- Barcelona, Rotterdam and Paris crowdsourced-sensor campaigns and Netatmo API terms were not verified in this session.
- No validated DIY WBGT study for outdoor workers was found.

---

## 2. Satellite / AI tools (Landsat/ECOSTRESS LST, Google heat tools, digital twins, ML tree-planting prioritisation)

### Takeaway
Kathmandu already has a Landsat LST literature. It shows roughly 5–7 °C mean LST rise in the city core between 1988 and 2018, and hotspots spreading outward to 2020, so a team can reproduce and extend this in Google Earth Engine in hours. Google's Heat Resilience tool (Sept 2024, 14 U.S. cities) and its rooftop-reflectivity data (50+ global cities) show the "AI on aerial imagery → cooling-intervention prioritisation" pattern. Singapore's Digital Urban Climate Twin is the flagship digital twin, but measured outcomes are not yet published.

### Cited Findings
- **Kathmandu LST, Sarif, Rimal & Stork (2020).** Using April Landsat scenes from 1988, 1998, 2008 and 2018, mean LST rose about 5–7 °C in the city and about 3–5 °C at the boundary. Impervious surfaces warmed most, and mean LST dropped sharply from the centre out to about 15 km. — [Remote Sensing / ISPRS IJGI (MDPI 2220-9964/9/12/726)](https://mdpi.com/2220-9964/9/12/726)
- **Kathmandu, Karunaratne, Athukorala & Murayama (Remote Sensing, Aug 2022).** Landsat 2000, 2013 and 2020 show landscape composition and pattern significantly correlated with mean LST. Hotspots moved east, south, north and west by 2020 as the city expanded. — [MDPI Remote Sensing 14(16):4047](https://www.mdpi.com/2072-4292/14/16/4047)
- **Kathmandu, Khatri et al. (Climate Services, 2025).** MODIS and Landsat analysis on Google Earth Engine found significant LST and UHI-intensity increases driven by impervious surfaces and vegetation loss, and projects further intensification by 2030. This comes from a search summary; the full paper was not read. — [AGRIS record](https://agris.fao.org/search/en/records/65df94700f3e94b9e5da0647)
- **Google Heat Resilience tool (announced Sept 2024).** AI on satellite and aerial imagery estimates how tree planting or reflective roofs could lower surface temperatures. It was piloted in 14 U.S. cities to find vulnerable neighbourhoods. — [Google blog](https://blog.google/outreach-initiatives/sustainability/google-ai-research-extreme-heat-resilience/); [Axios San Antonio, 17 Sept 2024](https://www.axios.com/local/san-antonio/2024/09/17/google-s-heat-intel)
- **Google building-level rooftop reflectivity dataset.** Expanded to 50+ global cities; the exact date was not confirmed. — [Google Research blog](https://research.google/blog/expanding-our-heat-resilience-data-to-50-global-cities/)
- **Google Cool Roofs tool.** Maps roof solar reflectivity from aerial imagery. Stockton, CA used it to scope projects. Google's Tree Canopy tool grew from 14 to nearly 350 cities. — [Google blog: helping people and cities adapt to extreme heat](https://blog.google/outreach-initiatives/sustainability/extreme-heat-support/)
- **Google Search Extreme Heat Alerts.** Developed with the Global Heat Health Information Network, they show when a heat wave is expected to start and end. A later Google post says warnings now reach more than 100 countries. — [Google blog](https://blog.google/outreach-initiatives/sustainability/extreme-heat-support/); [Search Engine Journal](https://www.searchenginejournal.com/new-google-search-advisory-extreme-heat-alerts/483497/)
- **Cooling Singapore 2.0, Digital Urban Climate Twin (DUCT).** Couples city-scale and neighbourhood-scale climate models with anthropogenic-heat models for buildings, traffic, industry and power plants. A 2024 EGU abstract says extra vegetation fraction, EV uptake and building energy efficiency had a "more limited impact" on temperatures than some other measures; the full ranking was truncated in the source. URA says the twin will let policymakers test heat strategies. No measured outcomes were published as of this search. — [EGU24-7058](https://meetingorganizer.copernicus.org/EGU24/EGU24-7058.html); [CARES Cambridge](https://cares.cam.ac.uk/?p=3646); [URA Master Plan 2025, "A Cool City in a Warming World"](https://www.ura.gov.sg/land-planning/master-plan/master-plan-2025/themes/strengthening-urban-resilience/a-cool-city-in-a-warming-world/)

### Inferences
- **Fastest data win.** A GEE notebook can compute Landsat 8/9 LST over Kathmandu Metropolitan City by ward, overlay OpenStreetMap buildings and green space, and rank wards by "heat × population density × low canopy". That gives a tree-planting and cool-roof priority list in the style of Google's tool, buildable in one or two days with only a laptop.
- **ML extension.** Train a regression (random forest/XGBoost) from NDVI, NDBI, building density and elevation to LST. Then simulate "what if this ward's NDVI rose by 0.1", a poor-man's digital twin.
- **Caveat.** LST is surface temperature, not the air temperature people feel. Pairing it with the citizen-sensor traverse in section 1 makes the project stronger.

### Gaps
- Whether Google's Heat Resilience, Cool Roofs or rooftop-reflectivity data cover Kathmandu or any South Asian city was not confirmed.
- ECOSTRESS-specific Kathmandu studies, Microsoft AI heat maps and ML tree-prioritisation case studies were not researched in this session for lack of budget.
- Singapore DUCT quantitative results were not found. The *City and Environment Interactions* "Tools to manage Singapore's heat" paper is the next source.

---

## 3. Shade, cool-route and cool-spot tools (shade routing, MRT mapping, climate shelters)

### Takeaway
ASU's Cool Routes (June 2026) is the most rigorous shade-routing example. It routes by 1 m mean radiant temperature (SOLWEIG model plus modified Dijkstra) and is being open-sourced. Barcelona (400 shelters in summer 2025, 500+ planned for 2026, all within a 10-minute walk) and Paris (about 1,400 cool spots, open data via ArcGIS REST, the EXTREMA Paris app) are the leading open-data cool-spot finders. All three translate directly into a hackathon "nearest cool place / shadiest lane" app for Kathmandu.

### Cited Findings
- **ASU Cool Routes (SHaDE Lab, Tempe; news June 2026).** Routes pedestrians to minimise mean radiant temperature, which includes reflected heat and sun exposure. MRT is forecast at 1 m with SOLWEIG and updated hourly from weather forecasts, accounting for buildings and trees. Over 12 clear test days, rerouting happened in more than 70% of cases with average detours under 3% longer. Press reports about 4.5 °C lower heat load; the paper reports up to 3.84 °C in cool months. Validation with the MaRTy cart found an RMSE of 4.7 °C. It currently covers only the ASU Tempe campus, the team plans to open-source it, and a mobile app is in development. — [ASU News, 10 Jun 2026](https://news.asu.edu/20260610-environment-and-sustainability-new-cool-routes-app-maps-shadiest-routes-your-walk); [EurekAlert](https://www.eurekalert.org/news-releases/1131561); [Grist](https://grist.org/cities/desperate-for-shade-on-your-walk-theres-almost-an-app-for-that/)
- **Barcelona Climate Shelters Network.** About 400 shelters in summer 2025 (402 by June, 46 more than 2024). The city says there will be more than 500 in summer 2026, within a 10-minute walk of every home. Up to 301 cold-weather shelters ran in Jan 2026. The web map has filters for accessibility, toilets and pets. Commercial "microshelters" launched in 2025. The BCN a la Butxaca app maps drinking fountains (one source cites 1,714). — [Barcelona City Council, Climate Shelters Network](https://www.barcelona.cat/barcelona-pel-clima/en/specific-actions/climate-shelters-network); [Barcelona heat 2026](https://www.barcelona.cat/infobarcelona/en/how-does-barcelona-tackle-the-heat_1653480.html); [Diba presentation 2025](https://xarxaenxarxa.diba.cat/sites/xarxaenxarxa.diba.cat/files/xarxa_refugis_bcn_estiu_2025_sessio_a_diba_v2.pdf); [winter shelters](https://ajuntament.barcelona.cat/dretssocials/en/noticia/1588911)
- **Barcelona shade and shelter monitoring (Aug 2025).** A city document on monitoring shade and shelters in municipal markets; it was not read in detail. — [Ajuntament de Barcelona PDF](https://ajuntament.barcelona.cat/mercats/sites/default/files/2025-08/NP.Monitoratge%20ombres%20i%20refugis.pdf)
- **Paris îlots de fraîcheur.** The inventory was compiled by APUR and the City of Paris from three open datasets (cool green spaces, cool equipment/activities, drinking fountains). It is exposed through an ArcGIS REST MapServer and the opendata.paris.fr portal. The City's July 2025 release cites about 1,400 cool spots; the library page says 900+, likely a narrower category. Under Plan Canicule level 3, cooled rooms open in town halls. The EXTREMA Paris app finds nearby cool spots. — [opendata.paris.fr](https://opendata.paris.fr/explore/dataset/ilots-de-fraicheur-espaces-verts-frais/); [data.gouv.fr](https://www.data.gouv.fr/datasets/ilots-de-fraicheur-equipements-activites); [ArcGIS REST](https://capgeo2.paris.fr/opendata/rest/services/DEVE/DEVE_Ilots_de_fraicheur_espaces_verts/MapServer/layers); [Paris press release, Jul 2025](https://cdn.paris.fr/presse/2025/07/07/d1445ada0ecad2a532c885f511661db5.pdf); [Inserm sheet](https://pro.inserm.fr/wp-content/uploads/2024/08/CANICULE_HEAT_WAVE_ILOTS_FRAICHEUR_COOL_ZONES_2025.pdf)
- **Île-de-France.** A regional "find a cool place within 10 min walk" service. — [Île-de-France Region](https://www.iledefrance.fr/toutes-les-actualites/trouver-un-lieu-de-fraicheur-moins-de-10-min-pied-en-ile-de-france)

### Inferences
- **Hackathon build.** A "Shital Thau" (cool place) web app could crowdsource and map Kathmandu cool spots: temples and pati/sattal rest houses, dhunge dhara (stone spouts), public water taps, libraries, malls, shaded courtyards (bahals). It would follow Paris's three-layer data model (green spaces, cool facilities, water points) and Barcelona's 10-minute-walk metric. OpenStreetMap plus a simple Leaflet PWA with offline cache would work when power or data is down.
- **Simplified shade routing.** Cool Routes' SOLWEIG pipeline is heavy. A team could instead compute building shadows from OSM building heights (or the open-source Shadowmap-style sun-position + extrusion method) for a given hour, then weight OSM street edges by "fraction shaded" in OSMnx/Dijkstra. Kathmandu's narrow old-city lanes are largely shaded, so the app could show where heat exposure is highest (open chowks, ring road).

### Gaps
- Shadowmap and Phoenix city "cool corridors" tools were not verified this session. The Cool Routes code repository URL and licence were not found.
- No Kathmandu or South Asian cool-spot map was found.

---

## 4. Heat early warning and communication (SMS/IVR, WhatsApp, wearables, heat-health apps, parametric insurance)

### Takeaway
South Asia leads here. Ahmedabad's 2013 Heat Action Plan uses colour-coded Tmax alert tiers spread by SMS, WhatsApp and other channels, and an evaluation estimated about 1,190 deaths avoided per year in 2014–15. Delhi's IMD + Greenpeace WhatsApp voice-note pilot (June 2025) found voice notes in local languages beat SMS. SEWA's parametric heat insurance (Swiss Re/CRA/Arsht-Rock) paid over 46,000 women in May 2024 and covered about 250,000 by 2025. Wearable pilots for workers remain at the protocol stage.

### Cited Findings
- **Ahmedabad Heat Action Plan (first in South Asia, 2013).** Alert tiers: yellow at forecast Tmax 41–42.9 °C, orange at 43–44.9 °C, red at 45 °C or higher. Channels include SMS, email, radio and WhatsApp. — [NRDC Ahmedabad HAP 2016](https://nrdc.org/sites/default/files/ahmedabad-heat-action-plan-2016.pdf); [Ahmedabad HAP 2018](https://heathealth.info/wp-content/uploads/ahmedabad-heat-action-plan-2018.pdf)
- **Ahmedabad evaluation (2018).** Comparing 2014–2015 with a 2007–2010 baseline, an estimated 1,190 deaths per year were avoided (95% CI 162–2,218). Some press doubles this to about 2,380 over two summers; the difference is annual versus cumulative. SMS was not evaluated separately. — [Hess et al., PMC6236972](https://pmc.ncbi.nlm.nih.gov/articles/PMC6236972); [PreventionWeb](https://www.preventionweb.net/news/india-new-evidence-shows-pioneering-heat-action-plan-helps-millions-avoid-killer-heat)
- **Delhi IMD + Greenpeace India pilot (June 2025).** Simplified heat alerts were translated into Hindi and other languages and sent to street vendors and outdoor workers through community WhatsApp groups. Physical colour-coded heat boards were posted at vending zones, labour chowks and waste sites. Workers said voice notes and alert frequency made it more effective than SMS. — [Greenpeace India](https://www.greenpeace.org/india/en/story/18953/beyond-the-forecast-inside-indias-first-community-led-early-warning-system-for-extreme-weather-for-informal-workers/); [Mongabay India, Jul 2025](https://india.mongabay.com/2025/07/how-informal-workers-made-weather-warnings-more-effective-this-summer/); [Millennium Post](https://www.millenniumpost.in/delhi/imd-greenpeace-launch-heat-alert-pilot-for-outdoor-workers-614746)
- **Bangladesh BAMIS.** A heat alert system built into the government's agro-met platform and app, with an AI-powered chatbot and in-person training for agricultural workers. — [Rockefeller Foundation](https://www.rockefellerfoundation.org/future-proofing-health/how-information-beats-the-heat-in-bangladesh/)
- **SEWA parametric heat insurance (Swiss Re, Climate Resilience for All, SEWA; Arsht-Rock involvement).** The cover replaces part of the income lost when extreme heat stops work. Triggers are percentiles calculated from each location's historic temperature, across 23 cities or communities in NW India. 2023 pilot: 21,000 women in 5 Gujarat districts, but the threshold was set too high and many hot days triggered no payout. 2024: 50,000 members in 22 districts, and more than 46,000 women were paid after the May 2024 heat waves. 2025: about 250,000 women offered products bundling heat with cyclone and excess-rain cover. 2025 payout totals were not found. — [Swiss Re](https://www.swissre.com/our-business/public-sector-solutions/insights/parametric-structure-for-sewa-in-south-east-asia.html); [ILO case study, Jun 2026](https://social-justice-coalition.ilo.org/sites/default/files/2026-06/SEWAs%20journey%20towards%20climate%20resilience%20final%20-%20ILO%20Case%20Study%20.pdf); [NPR, 16 Jul 2025](https://www.npr.org/sections/goats-and-soda/2025/07/16/g-s1-76948/hot-temperatures-insurance-gig-workers-india)
- **Wearables.** Harvard's South Asia Institute plans to instrument homes and workplaces of a few hundred SEWA members in Ahmedabad with sensors and wearables. A Bangladesh protocol would measure agricultural workers' indoor and outdoor exposure with wearables. Both are plans or protocols with no results yet. — [Harvard Mittal SAI](https://mittalsouthasiainstitute.harvard.edu/2024/08/climate-research-field-trip/); [ISRCTN protocol](https://www.isrctn.com/editorial/retrieveFile/4238b41b-7cfa-4fe3-b270-8edcca7d3a67/49972)
- **"Pehra".** A Hindi WhatsApp heat-safety concept with voice calls and wearable-linked alerts, written up on AWS Builder Center. It looks like a demo, not a documented pilot. — [AWS Builder Center](https://builder.aws.com/content/3JMA6qFhctU9hEwkjoxHuqBUXgK/pehra)
- **Regional.** WMO lists new initiatives on extreme heat in South Asia. — [WMO](https://wmo.int/node/38332)

### Inferences
- **Hackathon build.** A Nepali-language WhatsApp/Viber voice-note heat bot could pull Open-Meteo forecasts (free, no key; used by Vayu Cast for validation) or DHM data. It would apply Ahmedabad-style colour tiers recalibrated to Kathmandu's lower thresholds (local-percentile triggers, as in SEWA's design) and push a 20-second voice note plus a printable colour board for tole/ward offices. It works on low-end smartphones and avoids SMS costs. SMS or IVR fallback would serve feature phones.
- **Parametric data prototype.** Using ERA5/Open-Meteo history, compute each ward's 95th-percentile Tmax and simulate how many payout days a SEWA-style trigger would have produced in 2023–2026. This would show the "threshold too high" failure mode.
- Kathmandu's absolute temperatures are lower than Ahmedabad's (Ahmedabad's yellow tier starts at 41 °C), so copying those thresholds would never trigger. Percentile-based thresholds are the transferable idea.

### Gaps
- No Nepal-specific heat SMS or WhatsApp alert system was found beyond Vayu Cast's stated plans. DHM's heat-alert practice was not researched.
- HeatRisk (NWS) and heat-stress apps (e.g., OSHA-NIOSH app) were not verified this session.
- No outcome data was found for the Delhi WhatsApp pilot or the Bangladesh chatbot.

---

## 5. Low-power / off-grid reduction tech (solar misting, IoT irrigation, radiative cooling, thermal cameras, LoRaWAN)

### Takeaway
The strongest evidence is for cheap cool-roof coatings on informal housing. A Heidelberg/Wellcome trial started in early 2025 with 400 Ahmedabad households; a Burkina Faso site showed 1.2–1.7 °C indoor reductions. Earlier Ahmedabad slum studies found reflective white paint, thermocol and Modroof reduced indoor temperature. LoRa/ESP32 open hardware (UrbanClimSense) shows the off-grid sensing route. Solar misting, IoT tree irrigation and thermal-camera hacks could not be verified within the budget.

### Cited Findings
- **Ahmedabad cool-roof RCT (coatings applied early 2025).** 400 households are part of a global trial on indoor heat's effects on health and income, led by a University of Heidelberg epidemiologist and funded by Wellcome. It runs for one year, so results are not yet available. The 1.2–1.7 °C indoor reductions widely quoted in headlines are from the Burkina Faso site over two years, not Ahmedabad; SCMP misattributes them. — [VOA/Reuters, Mar 2025](https://www.voanews.com/a/indian-slums-get-cool-roofs-to-combat-extreme-heat/8004901.html); [SCMP](https://www.scmp.com/news/asia/south-asia/article/3301810/indian-slums-get-cool-roofs-beat-summer-heat)
- **Earlier Ahmedabad slum study.** Thermocol insulation, solar-reflective white roof paint and Modroof reduced indoor temperature compared with untreated roofs. Effect sizes were not captured. — [PMC7227734](https://pmc.ncbi.nlm.nih.gov/articles/PMC7227734)
- **Ahmedabad HAP cool-roof policy.** Mandatory for municipal, commercial and government buildings and prioritised for low-income housing. Credit for the programme photo goes to Mahila Housing Trust and NRDC. No health or mortality evaluation was found. — [NRDC / Eos](https://eos.org/articles/specifically-tailored-action-plans-combat-heat-waves-in-india)
- **LoRa off-grid sensing.** UrbanClimSense provides ESP32 LoRa node and gateway firmware for tropical urban microclimate monitoring. — [Mendeley Data](https://data.mendeley.com/datasets/t67z2v2jj8/1)
- **Outage-resilient design in Nepal.** Vayu Cast added local backup and auxiliary power specifically for electricity outages. — [People in Need Nepal](https://nepal.peopleinneed.net/en/turning-heat-data-into-action-how-made-in-nepal-low-cost-sensors-can-help-madhesh-prepare-for-extreme-heat-13534gp)

### Inferences
- **Hackathon build: "roof-paint A/B test kit".** Pairs of ESP32 + DS18B20 probes (indoor ceiling plus ambient) on painted and unpainted tin-roof rooms in a Kathmandu settlement (e.g., along the Bagmati), logging to SD with solar-USB power. The data shows the indoor temperature difference, mimicking the Heidelberg trial design at tiny scale.
- **Thermal-camera hack.** A MLX90640 (32×24 IR array) on an ESP32 could make a cheap roof and wall surface-temperature "thermal walk" tool. This is unverified in this research and is the team's own idea.
- LoRaWAN only makes sense if a gateway exists; GSM (as Vayu Cast chose) is probably simpler in Kathmandu.

### Gaps
- No sourced examples were found this session for solar-powered misting, IoT smart irrigation of street trees, radiative-cooling films or paints in South Asia, or city LoRaWAN heat networks. The search budget ran out.
- Costs of cool-roof coatings per m² in South Asia were not captured.

---

## 6. Open-source repos, datasets and APIs teams could reuse

### Takeaway
A Kathmandu hackathon can run entirely on free assets: Open-Meteo (forecast and history), sensor.community (open citizen-sensor platform, already used by Vayu Cast), CrowdQC+ (QC for crowdsourced temperature), Landsat via Google Earth Engine (existing Kathmandu LST methods to copy), Paris and Barcelona open cool-spot data models, and, when released, ASU Cool Routes code.

### Cited Findings
- **CrowdQC+ R package.** Open-source QC for citizen weather-station temperature. — [GitHub dafenner/CrowdQCplus](https://github.com/dafenner/CrowdQCplus)
- **sensor.community.** Open platform that Vayu Cast used in its prototype phase; **Open-Meteo** was used as a validation reference. — [People in Need Nepal](https://nepal.peopleinneed.net/en/turning-heat-data-into-action-how-made-in-nepal-low-cost-sensors-can-help-madhesh-prepare-for-extreme-heat-13534gp)
- **UrbanClimSense.** ESP32 LoRa node and gateway firmware. — [Mendeley Data](https://data.mendeley.com/datasets/t67z2v2jj8/1)
- **Paris cool-spot open data (ArcGIS REST and Opendatasoft).** A schema template for a cool-spot finder. — [ArcGIS REST service](https://capgeo2.paris.fr/opendata/rest/services/DEVE/DEVE_Ilots_de_fraicheur_espaces_verts/MapServer/0?f=pjson); [Paris fountains dataset](https://opendata.paris.fr/explore/dataset/fontaines-a-boire/)
- **Barcelona climate shelters list.** Includes filters such as accessibility, toilets and pets. — [Barcelona shelters list](https://www.barcelona.cat/barcelona-pel-clima/en/specific-actions/climate-shelters-network/shelters-list)
- **Google Earth Engine.** Used for MODIS and Landsat Kathmandu LST/UHI analysis (Khatri et al. 2025). — [AGRIS record](https://agris.fao.org/search/en/records/65df94700f3e94b9e5da0647)
- **Google rooftop reflectivity data (50+ cities).** — [Google Research](https://research.google/blog/expanding-our-heat-resilience-data-to-50-global-cities/)
- **ASU Cool Routes.** Planned open-source release. — [ASU News](https://news.asu.edu/20260610-environment-and-sustainability-new-cool-routes-app-maps-shadiest-routes-your-walk)

### Inferences
- **Suggested 48-hour stack.** ESP32 + BME280 + GPS + SD (about USD 10–20 in parts; estimate, not sourced) → CSV → CrowdQC+-style cleaning → Leaflet map. Add a GEE Landsat LST layer, an OSM cool-spot layer (dhunge dhara, pati, temples) and an Open-Meteo-driven Nepali WhatsApp voice-alert bot. Each piece has a named precedent above.
- **Partners and evidence base.** Youth Innovation Lab (Vayu Cast) and the existing Kathmandu LST papers give a local evidence base and possible mentors.

### Gaps
- Devpost/hackathon urban-heat projects, NOAA Heat.gov datasets, C40 / Global Cool Cities Alliance tool lists, and Shadowmap/OSMnx shade-routing repos were not searched within the tool budget.
- The hardware cost estimate above is an inference, not from a source.
