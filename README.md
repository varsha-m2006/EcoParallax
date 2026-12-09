# EcoParallax

**AI-powered geospatial biodiversity monitoring for solar PV development in Al Dhafra, Abu Dhabi.**
Tatweer Hackathon, Environment track · **Prototype v0.1**

Solar parks in Al Dhafra are expanding into the habitat of threatened desert species such as the Asian houbara bustard, the Arabian sand gazelle and the Egyptian spiny-tailed lizard. Wildlife checks today are usually one survey done before construction, written up as a report and then shelved. This project turns camera-trap, drone and field observations into a **live biodiversity map**. It tells developers and environmental authorities where to avoid building, when to schedule works, and what happens to wildlife during and after construction.

> ⚠️ **All data in this repository is synthetic**: observations, risk zones, PV layouts and the map outline. Conservation statuses should be verified against the IUCN Red List and EAD before real use.

## What it does

| | Feature |
|---|---|
| 1 | **AI species identification**: photos are identified by an AI vision model, with GPS and date read from the photo |
| 2 | **Human verification queue**: detections below 0.90 confidence, and species outside the catalogue, need a reviewer |
| 3 | **Counting vs population**: separates *detections*, *individually identified animals* and *population estimates* (Chapman mark–resight, only where re-sightings support it) |
| 4 | **Ecological risk map**: ~10 km grid scored from threatened species, breeding activity and diversity (Shannon H′). Red, orange and green zones, each with its reasons. *No data ≠ low concern* |
| 5 | **PV layout overlay**: draw or import (GeoJSON) solar areas and roads. Checks for species of concern inside / within 2 km, breeding sites, high-risk cells, fragmentation and data gaps, and gives a recommendation |
| 6 | **Breeding-season construction calendar**: a month-by-month window for clearing and earthworks, built from the breeding seasons of species recorded at each site |
| 7 | **Under-panel habitat study**: paired camera traps under the panels and on open ground measure whether wildlife uses panel shade as heat shelter (activity index, midday use, ground temperature) |
| 8 | **Before / during / after comparison**: detection rates per month by construction phase, inside vs outside the impact zone |
| 9 | **Automatic alerts**: a protected species detected inside or near a layout raises an alert. Breeding records are critical |
| 10 | **Role-based access**: developers see sensitive species generalised to 10 km cells (anti-poaching); authorities see exact locations and verify records |

## Repository layout

```
engine/            Headless core (Python, no UI): the actual system logic
  ecoparallax/
    species.py     species catalogue (status, protection, breeding seasons)
    geo.py         geometry, analysis grid, habitat classifier, schematic map outline
    models.py      Observation and Layout records
    data.py        seeded synthetic data generator (replace with real data loader)
    analysis.py    stats, population, risk scoring, PV conflicts, calendar, history, panel study, alerts
    ai.py          species identification (pluggable AI vision model or offline demo), EXIF GPS/date
    store.py       monitoring service (roles, verification, alerts)
    api.py         REST API (FastAPI)
    cli.py         command line: report / identify / export / serve
  tests/           pytest suite
prototype/         Web prototype (live map UI): open prototype/index.html
sample_output/     Example exports produced by the engine (JSON, GeoJSON, CSV)
```

## Run the engine

```bash
cd engine
pip install -r requirements.txt          # core alone needs only Python 3.10+

python -m ecoparallax report           # full text report (add --phase baseline|construction|operation)
python -m ecoparallax export --out exports
python -m ecoparallax identify photo.jpg --lat 23.62 --lng 53.30
python -m ecoparallax serve            # REST API -> http://localhost:8000/docs
python -m pytest -q                      # tests
```

**Real AI identification:** point the engine at any vision-capable model with an OpenAI-compatible API by setting `ECOPARALLAX_VISION_URL` (base URL), `ECOPARALLAX_VISION_MODEL` and, if needed, `ECOPARALLAX_VISION_KEY`. Without them the engine uses a clearly labelled *simulated* classifier, so everything still runs offline.

**Connect the web prototype to the engine:** run `python -m ecoparallax serve`, then set `window.ECOPARALLAX_API = 'http://localhost:8000'` in `prototype/js/config.js`. Uploaded photos then go through the engine's `/identify` endpoint.

### API (prototype; role sent as header `X-Role: developer | authority`)

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/observations`, `/observations.geojson` | detections (role-aware location generalisation) |
| POST | `/identify` | upload a photo + lat/lng → AI ID → saved observation (+ alert if needed) |
| GET | `/verification-queue` · POST `/observations/{id}/verify` | reviewer workflow (authority only) |
| GET | `/stats`, `/risk-cells` | counts, population estimates, risk zones |
| GET/POST/DELETE | `/layouts` | PV layouts (GeoJSON in) |
| GET | `/layouts/{id}/conflicts`, `/layouts/{id}/schedule` | conflict report, construction calendar |
| GET | `/history`, `/panel-study` | before/during/after, under-panel study |
| GET/POST | `/alerts`, `/alerts/{id}/ack` | alerts |
| POST | `/simulate/live?n=5` | simulated live detections (demo) |

## Run the web prototype

**Live demo:** turn on GitHub Pages (*Settings → Pages → Deploy from a branch → `main` / root*) and open `https://<your-username>.github.io/<repo-name>/prototype/`.

Or open `prototype/index.html` in a browser (no build step), or serve the folder with `python -m http.server`. Things to try: click a red cell, switch between the developer and authority views, start the live feed, draw a layout in **PV planning**, and open **History** and **Under panels**.

## Method notes

- **Risk score per cell** (verified records only): each threatened species adds its IUCN weight (CR 5, EN 4, VU 3, NT 2), each nationally protected species adds 1.5, breeding of a protected animal adds 4, and Shannon H′ ≥ 1.2 adds 2 (≥ 0.7 adds 1). A cell is **High** at a score ≥ 8 or with EN/CR breeding, **Moderate** at ≥ 4, and **Low** otherwise. An unshaded cell is a data gap.
- **Population:** a Chapman estimate needs at least 3 re-sighted individuals between two sessions and assumes a closed population. Everything else is reported as "needs a validated survey method".
- **Calendar:** a month is *restricted* if an EN/CR species breeds then, or if breeding was recorded at that site. It is *caution* if another species of concern breeds then. The UAE summer midday work break applies on top.
- **Under-panel study:** rates are per 100 trap-nights. An index above 1 means more activity under the panels. Shade also affects how heat-triggered cameras detect animals, so test detection rates at each site before drawing conclusions.

## Roadmap to production

1. Load real camera-trap, drone and field data into a PostGIS database, replacing `data.generate()`.
2. Put a camera-trap detector (e.g. MegaDetector) in front of a species classifier fine-tuned on UAE imagery, and keep human verification.
3. Use real basemaps, official boundaries and protected-area layers.
4. Add authentication with server-enforced roles, plus an audit trail.
5. Normalise for survey effort and add occupancy / distance-sampling models.
