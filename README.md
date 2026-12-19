# EcoParallax

**Biodiversity intelligence for solar development in Al Dhafra, Abu Dhabi.**
Tatweer Hackathon, Environment track · v1.0

### Try it
- **Live app (real data + live AI):** https://ecoparallax.onrender.com
- **GitHub Pages:** https://varsha-m2006.github.io/EcoParallax/frontend/ (uses the same server)
- Demo sign-in: `developer@ecoparallax.app` / `developer-demo`, `authority@ecoparallax.app` / `authority-demo`, or `citizen@ecoparallax.app` / `citizen-demo`
- Hosted on a free server: if nobody has used it for a while, the first visit can take up to a minute to wake up.

### Why this matters (sources)
- **A real Al Dhafra solar project shows the exact problem.** The environmental and social impact assessment for the Masdar Hybrid Project (about 5 GWp of solar plus a 20 GWh battery on about 60 km² in eastern Al Dhafra) finds Critical Habitat on the sites and confirmed burrows of the Vulnerable Egyptian spiny-tailed lizard. It rates the permanent loss of desert habitat and of protected or rare species as Major impacts before mitigation ([Masdar Hybrid Project ESIA executive summary, prepared by AECOM, Rev. 02](https://masdar.ae/-/media/corporate-revamp/projects/downloads/rtc/masdar-hybrid-project-12-esiarev2cleanexecutive-summary.pdf)). This is the kind of site-by-site screening EcoParallax is built to make faster and to keep updating after construction starts.
- **Solar in Abu Dhabi is very large and still growing.** The 2 GW Al Dhafra Solar PV plant covers more than 20 km² of desert with almost 4 million panels ([UAE Government portal](https://u.ae/en/information-and-services/environment-and-energy/water-and-energy/types-of-energy-sources/solar-energy); [Masdar](https://masdar.ae/en/renewables/our-projects/al-dhafra-solar-pv)). EWEC says Abu Dhabi will be home to four of the world's largest solar plants ([Gulf Business, 2023](https://gulfbusiness.com/en/2023/energy/uae-launches-largest-single-site-solar-plant)).
- **Large desert solar farms can harm wildlife.** Reviews from the US Geological Survey list wildlife deaths during construction, habitat loss, fragmentation and barriers to movement, noise and changes to the local microclimate ([USGS, 2011](https://pubs.usgs.gov/publication/70007092); [USGS, 2024](https://pubs.usgs.gov/publication/70259413)). The US Fish & Wildlife Service notes that facility fences can split up habitat and migration corridors ([USFWS](https://www.fws.gov/project/wildlife-friendly-solar-energy)).
- **Western Abu Dhabi holds threatened species.** The Asian houbara is listed as Vulnerable, and the Al Houbara Important Bird Area in the far west of Abu Dhabi supports wintering birds ([BirdLife International](https://datazone.birdlife.org/site/factsheet/al-houbara-iba-united-arab-emirates/details)). EAD names habitat decline among the houbara's key threats ([EAD](https://www.ead.gov.ae/Discover-Our-Biodiversity/Birds/Houbara-Bustard)).

The general wildlife reviews come from US deserts. In the UAE, evidence like the Masdar assessment is gathered one project at a time and is hard to compare across sites, which is one reason EcoParallax collects and verifies local sightings in one shared map.

### A 3-minute route through the app
Open **https://ecoparallax.onrender.com** and follow one solar project from first look to approval:

1. **Look at the land as a developer.** Sign in with `developer@ecoparallax.app` / `developer-demo`. The map shows real public wildlife records for Al Dhafra. Click any coloured square to see why it is high, moderate or lower concern.
2. **Find where to build.** In **Layers**, tick **Green zones (build here first)**. Click a bright green square: lower-concern ground, with real records, away from sensitive zones.
3. **Test your own plan.** Open **Planning**, press **Draw layout**, click three or more points on the map, then **Save as solar area**. Read its conflict report and the month-by-month construction calendar built from local breeding seasons.
4. **Report a sighting.** Open **Identify** and upload a wildlife photo. The AI names the species and gives a confidence score. Below 0.90 it waits for a reviewer.
5. **Review it as the authority.** Click the account button (top right), **Switch account**, and sign in with `authority@ecoparallax.app` / `authority-demo`. Open **Verify** and confirm or correct the record. Authorities see exact locations that developers don't.
6. **Join in as a citizen.** Switch to `citizen@ecoparallax.app` / `citizen-demo`. Citizens only get **Identify**, and every photo they send goes to an authority first.
7. **Optional: see alerts.** As developer or authority, turn on **Live feed (demo)** for a few seconds (simulated detections), then open **Alerts**.

### Who pays
This is our planned model; we have not tested it with paying customers yet.
- **Solar developers pay per project** for the site screening, conflict reports and construction calendar. Finding wildlife conflicts before design is cheaper than redesigning a layout or pausing construction later.
- **Environmental authorities** would use it under a government licence, since it gives them continuous monitoring and verified records for the projects they approve.
- **Citizen spotters use it free.** Their sightings add data in places surveys don't reach.

### Changes since Milestone 3 (15 December)
- **Citizen spotters (new role).** Members of the public can sign in, view the public map and upload wildlife photos. Every citizen sighting goes to an environmental authority for review, however confident the AI is, so fake or mistaken photos never count. Sensitive species are shown only to the nearest 10 km. Citizens see only the Identify tab.
- **Demo live feed clearly labelled.** The live feed is a simulation of camera-trap and drone detections. The button now reads "Live feed (demo)" and every simulated record and alert is marked "simulated demo", so it can't be mistaken for real devices.
- **Acknowledge all.** It now confirms how many alerts it acknowledged, and is greyed out when there are none.
- **Hosting.** The live app is kept awake, so it opens straight away. The hosted version loads 800 recent GBIF records so it starts quickly.

Solar parks in Al Dhafra are expanding into the habitat of threatened desert species such as the Asian houbara bustard, the Arabian sand gazelle and the Egyptian spiny-tailed lizard. Environmental checks today are usually one survey done before construction. EcoParallax turns camera-trap, drone and field records into a **live biodiversity map**. It tells solar developers where and when to build, and gives environmental authorities continuous monitoring with alerts through construction and operation.

> **Real data:** on first start the app loads up to 2,000 recent **public wildlife records for Al Dhafra from GBIF** (gbif.org), which includes iNaturalist research-grade observations, eBird checklists and other datasets, with each record's IUCN status, photo and observer credit. These are genuine sightings by the public and researchers, not our own survey. If GBIF can't be reached, the app falls back to clearly labelled demo data. The solar layouts are **examples** for planning. The under-panel study shows nothing until real paired-camera data comes in.

## Features

| Area | What it does |
|---|---|
| **Accounts and roles** | Sign-in with three roles. **Citizen spotters** can view the public map and upload wildlife photos; every citizen sighting goes to an authority for review before it counts. **Solar developers** see sensitive species locations only to the nearest 10 km zone (anti-poaching). **Environmental authorities** see exact data, verify records, import data and read the audit log |
| **AI identification** | Upload camera-trap, drone or field photos. GPS and date are read from the photo, the AI model identifies the species, and the record is saved. Results below 0.90 confidence, or outside the species catalogue, go to human review |
| **Verification** | Reviewers confirm, correct (or pick an AI alternative) or reject. Every decision is logged with the reviewer's name |
| **Live map** | Satellite or schematic basemap, risk zones (red / orange / green with reasons), sightings, diversity hotspots, solar layouts and camera traps |
| **Green zones** | Suggested areas for panels: lower-concern zones with real records, not a hotspot and not next to any high- or moderate-concern zone. Areas with no records are never marked green |
| **Counting vs population** | Detections, individually identified animals and Chapman mark–resight population estimates are kept separate |
| **Solar planning** | Draw or import (GeoJSON) solar areas and roads. Each one gets a conflict report (species of concern inside / within 2 km, breeding records, risk zones, fragmentation, data gaps) and a recommendation |
| **Construction calendar** | A month-by-month window for clearing and earthworks, built from the breeding seasons of species recorded at each site |
| **History** | Before / during / after construction comparison, inside vs outside the impact zone |
| **Under-panel study** | Paired cameras under the panels and on open ground: shade-use index, midday activity and ground temperature |
| **Alerts** | Protected species detected inside or near a layout. Breeding makes it critical. Updates every 15 s, with acknowledgement |
| **Demo live feed** | A simulated stream of camera-trap and drone detections that shows how real devices would report in. Its records are labelled "simulated demo". No real devices are connected yet |
| **Data in and out** | CSV import of survey records, GeoJSON / CSV export, REST API with interactive docs |
| **Persistence** | SQLite database: data survives restarts. Sessions, audit trail and alert acknowledgements are stored |

## Run it

**Windows:** double-click `run.bat`. **macOS / Linux:** `./run.sh`. Both install the requirements, start the server and open **http://localhost:8000**.

Manual start:

```bash
cd backend
pip install -r requirements.txt
python -m ecoparallax serve            # web app: http://localhost:8000   API docs: http://localhost:8000/docs
```

**Docker:** `docker build -t ecoparallax . && docker run -p 8000:8000 -v ecoparallax-data:/data ecoparallax`

**Demo accounts** (created on first start):

| Role | Email | Password |
|---|---|---|
| Solar developer | `developer@ecoparallax.app` | `developer-demo` |
| Environmental authority | `authority@ecoparallax.app` | `authority-demo` |
| Citizen spotter | `citizen@ecoparallax.app` | `citizen-demo` |

Before a real deployment, set `ECOPARALLAX_DEVELOPER_PASSWORD` and `ECOPARALLAX_AUTHORITY_PASSWORD`, or create real accounts with `python -m ecoparallax add-user EMAIL --role authority`.

**Static hosting (e.g. GitHub Pages):** the `frontend/` folder also runs on its own. With no server reachable, it loads real GBIF records directly in the browser (or demo data if GBIF is unreachable). AI identification uses the demo model there. To point a hosted frontend at a hosted backend, set `window.ECOPARALLAX_API` in `frontend/js/config.js`.

## Data

**Public records (default).** An empty database is filled from GBIF on first start (`ECOPARALLAX_DATA=gbif`). To add newer records later:

```bash
python -m ecoparallax import-gbif --limit 2000      # or, as an authority user: POST /observations/import-gbif
```

Every GBIF record keeps its observer and licence (mostly CC0, CC BY or CC BY-NC) and links back to the original record. Cite GBIF when you publish results. The GitHub Pages version (no server) loads up to 2,500 recent records straight from GBIF in the browser.

**Your own survey data.** Import CSV files (authority account → **Export** → *Import survey CSV*, or `python -m ecoparallax import my_survey.csv`). Required columns are `species, lat, lng, date`. Optional columns are `source, count, behaviour, individual, confidence, status`. See `backend/sample_import.csv`.

**Demo data** (synthetic, for offline demos): `ECOPARALLAX_DATA=demo` before the first start. To start completely empty: `ECOPARALLAX_DATA=none`.

## Turn on real AI identification (free)

1. Get a free Gemini API key at https://aistudio.google.com/apikey (Google account needed).
2. Open `backend/.env` (created on first run from `.env.example`) and paste the key into `ECOPARALLAX_VISION_KEY=`.
3. Check it: `cd backend && python -m ecoparallax test-ai path/to/photo.jpg`. This prints the connection status, the available models and an identification.
4. Restart the app. The top bar now shows **AI: live model**.

If the model is busy (free tiers sometimes are), the app retries once and then switches automatically to another Flash model your key can use. You can pin the backups with `ECOPARALLAX_VISION_FALLBACK_MODELS`. Any other vision model with an OpenAI-compatible API also works: change `ECOPARALLAX_VISION_URL` and `ECOPARALLAX_VISION_MODEL`. Without a key, identification runs a clearly labelled demo model. **Never commit `.env`**: it holds your key, and `.gitignore` already excludes it. Real AI runs only through the server, because a key must never sit in a public web page.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ECOPARALLAX_DB` | `ecoparallax.db` | SQLite database file |
| `ECOPARALLAX_DATA` | `gbif` | what an empty database starts with: `gbif`, `demo` or `none` |
| `ECOPARALLAX_GBIF_LIMIT` | `2000` | GBIF records loaded on first start |
| `ECOPARALLAX_CORS_ORIGINS` | `*` | origins allowed to call the API (restrict in production) |
| `ECOPARALLAX_FRONTEND` | `../frontend` | folder served as the web app |
| `ECOPARALLAX_VISION_*` | (unset) | AI model connection (see above) |

## Project structure

```
frontend/            Web app (HTML/CSS/JS, Leaflet). Layout follows the team's design
  index.html, css/app.css, img/background.jpg
  js/api.js          backend connection, sign-in, sync (falls back to running in the browser)
  js/gbif.js         loads public GBIF records when there is no server
  js/app.js          map, tabs, identification, verification, planning, alerts
  js/analysis.js     risk scoring, population, conflicts, calendar, history, panel study
backend/
  ecoparallax/
    api.py           REST API + serves the web app
    auth.py          accounts, password hashing (PBKDF2), sessions
    db.py            SQLite persistence and audit trail
    store.py         monitoring service: records, verification, layouts, alerts, CSV import
    analysis.py      the same analytics as the browser, in Python
    ai.py            AI identification connector and demo model, EXIF reader
    species.py, geo.py, models.py, data.py, cli.py
    gbif.py          public records from GBIF
  tests/             27 automated tests (engine, API, GBIF import, AI connector)
  .env.example       settings template (AI key, data source)
  sample_import.csv  import template
run.bat, run.sh, Dockerfile, render.yaml (hosting on Render: set ECOPARALLAX_VISION_KEY as a secret)
```

## API overview

Sign in with `POST /auth/login`, then send `Authorization: Bearer <token>`. Full interactive docs are at `/docs`.

`GET /observations?after_seq=` · `POST /identify` · `GET /verification-queue` · `POST /observations/{id}/verify` · `POST /observations/import` · `GET /stats` · `GET /risk-cells` · `GET|POST|DELETE /layouts` · `GET /layouts/{id}/conflicts` · `GET /layouts/{id}/schedule` · `GET /history` · `GET /panel-study` · `GET /alerts` · `POST /alerts/{id}/ack` · `GET /audit` · `POST /users`

## Method notes

- **Risk score per zone** (verified records only): each threatened species adds its IUCN weight (CR 5, EN 4, VU 3, NT 2), each nationally protected species adds 1.5, breeding of a protected animal adds 4, and Shannon H′ ≥ 1.2 adds 2 (≥ 0.7 adds 1). A zone is **High** at a score ≥ 8 or with EN/CR breeding, **Moderate** at ≥ 4, and **Lower** otherwise. Unshaded areas have no data, which is different from low concern.
- **Population:** a Chapman estimate needs at least 3 re-sighted individuals between two sessions and assumes a closed population. Otherwise the app says a validated survey is needed.
- **Calendar:** a month is *restricted* if an EN/CR species breeds then, or if breeding was recorded on site. It is *caution* if another species of concern breeds then.
- **Under-panel study:** rates are per 100 camera-nights. More activity under panels is not automatically good, and shade affects how heat-triggered cameras detect animals.

## Credits

**Use of AI tools:** we used an AI assistant to help write code and documentation. The design, testing with real users and all decisions were our own. Species identification inside the app uses Google's Gemini vision model.

Biodiversity records: GBIF.org and the original data publishers (iNaturalist, eBird and others), under each record's licence. Map library: Leaflet (BSD-2-Clause). Satellite imagery: Esri World Imagery (Esri, Maxar, Earthstar Geographics). Fonts: Fraunces and Manrope (SIL Open Font License).