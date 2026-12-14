"""Real public biodiversity records for Al Dhafra from GBIF (gbif.org).

GBIF aggregates iNaturalist research-grade observations, eBird checklists, museum specimens
and survey datasets. Records are licensed by their publishers (mostly CC0, CC BY or CC BY-NC).
Keep the attribution shown in the app, and cite GBIF when you publish results.

Uses the public GBIF API (no key needed) and the standard library only.
"""
from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from . import geo
from . import species as catalogue
from .models import Observation

API = "https://api.gbif.org/v1"
UA = {"User-Agent": "EcoParallax/1.0 (biodiversity monitoring for solar planning)"}
MAX_UNCERTAINTY_M = 5000


def _get(path: str, params: dict | None = None, timeout: int = 30) -> dict:
    url = f"{API}{path}" + ("?" + urllib.parse.urlencode(params, doseq=True) if params else "")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.loads(r.read())


def region_wkt() -> str:
    """Al Dhafra outline as WKT, counter-clockwise as GBIF requires, so filtering happens on GBIF's side."""
    pts = list(reversed(geo.REGION))
    pts.append(pts[0])
    return "POLYGON((" + ", ".join(f"{lng:.3f} {lat:.3f}" for lat, lng in pts) + "))"


def fetch(limit: int = 2000, since_year: int = 2015, progress=print, max_seconds: int = 120) -> list[dict]:
    """Newest records first (year by year) inside the Al Dhafra outline. Stops at `limit` records or after
    `max_seconds`, keeping whatever has arrived, so the app always starts."""
    import time
    start = time.monotonic()
    out, seen = [], set()
    wkt = region_wkt()
    for year in range(datetime.now(timezone.utc).year, since_year - 1, -1):
        offset = 0
        while len(out) < limit and time.monotonic() - start < max_seconds:
            page = _get("/occurrence/search", {
                "hasCoordinate": "true", "hasGeospatialIssue": "false", "occurrenceStatus": "PRESENT", "year": year,
                "geometry": wkt, "limit": 300, "offset": offset})
            for r in page.get("results", []):
                lat, lng = r.get("decimalLatitude"), r.get("decimalLongitude")
                unc = r.get("coordinateUncertaintyInMeters")
                if lat is None or lng is None or r["key"] in seen or not r.get("species"):
                    continue
                if unc and unc > MAX_UNCERTAINTY_M:
                    continue
                if r.get("kingdom") not in ("Animalia", "Plantae") or not geo.in_region(lat, lng):
                    continue
                seen.add(r["key"])
                out.append(r)
            offset += 300
            if progress:
                progress(f"  GBIF {year}: {len(out)} records so far")
            if page.get("endOfRecords") or offset >= page.get("count", 0) or offset >= 9900:
                break
        if len(out) >= limit or time.monotonic() - start >= max_seconds:
            break
    return out[:limit]


def english_names(species_keys: list[int], max_species: int = 400) -> dict[int, str]:
    """Look up English common names (GBIF vernacular names) for the most frequent species."""
    def one(k):
        try:
            res = _get(f"/species/{k}/vernacularNames", {"limit": 50}, timeout=15).get("results", [])
            eng = [v["vernacularName"] for v in res if v.get("language") == "eng" and v.get("vernacularName")]
            return k, (eng[0] if eng else None)
        except Exception:
            return k, None
    with ThreadPoolExecutor(8) as ex:
        return {k: n for k, n in ex.map(one, species_keys[:max_species]) if n}



def _date_ms(s: str) -> int | None:
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?", s or "")
    if not m:
        m2 = re.match(r"(\d{4})-(\d{2})", s or "")
        if not m2:
            return None
        return int(datetime(int(m2[1]), int(m2[2]), 15, 12, tzinfo=timezone.utc).timestamp() * 1000)
    y, mo, d = int(m[1]), int(m[2]), int(m[3])
    h, mi = (int(m[4]), int(m[5])) if m[4] else (12, 0)
    return int(datetime(y, mo, d, h, mi, tzinfo=timezone.utc).timestamp() * 1000)


SOURCE = {"HUMAN_OBSERVATION": "field", "MACHINE_OBSERVATION": "camera", "OBSERVATION": "field",
          "PRESERVED_SPECIMEN": "field", "MATERIAL_SAMPLE": "field", "LIVING_SPECIMEN": "field"}


def to_observations(raw: list[dict], names: dict[int, str] | None = None) -> list[Observation]:
    names = names or {}
    obs = []
    for r in raw:
        t = _date_ms(r.get("eventDate", ""))
        if t is None:
            continue
        known = catalogue.find_by_sci(r["species"])
        if known:
            sid = known.id
        else:
            sid = f"g-{r.get('speciesKey') or re.sub(r'[^a-z0-9]+', '-', r['species'].lower())}"
            catalogue.add_species(sid, names.get(r.get("speciesKey")) or r.get("vernacularName") or r["species"], r["species"],
                                  "flora" if r.get("kingdom") == "Plantae" else "fauna",
                                  r.get("iucnRedListCategory") or "NE", r.get("class") or r.get("kingdom") or "")
        photo = next((m.get("identifier") for m in r.get("media") or []
                      if m.get("type") == "StillImage" and str(m.get("identifier", "")).startswith("https://")), None)
        who = r.get("recordedBy") or r.get("institutionCode") or "unknown observer"
        lm = re.search(r"licenses/([a-z-]+)/([\d.]+)", r.get("license") or "")
        lic = f"CC {lm[1].upper()} {lm[2]}" if lm else ("CC0" if "zero" in (r.get("license") or "") else "")
        obs.append(Observation(
            id=f"GBIF-{r['key']}", sp=sid, lat=round(r["decimalLatitude"], 5), lng=round(r["decimalLongitude"], 5), t=t,
            src=SOURCE.get(r.get("basisOfRecord"), "field"), conf=1.0, status="verified",
            method=f"Public record: {r.get('datasetName') or 'GBIF dataset'}",
            beh=(r.get("behavior") or "unknown")[:30].lower(), n=int(r.get("individualCount") or 1),
            photo=photo, attribution=f"{who} · {lic}".strip(" ·"), link=f"https://www.gbif.org/occurrence/{r['key']}"))
    return obs


def load(limit: int = 2000, since_year: int = 2015, progress=print) -> list[Observation]:
    raw = fetch(limit, since_year, progress)
    counts: dict[int, int] = {}
    for r in raw:
        if r.get("speciesKey") and not catalogue.find_by_sci(r.get("species", "")):
            counts[r["speciesKey"]] = counts.get(r["speciesKey"], 0) + 1
    keys = sorted(counts, key=lambda k: -counts[k])
    if progress:
        progress(f"  looking up English names for {min(len(keys), 150)} species…")
    names = english_names(keys, 150)
    return to_observations(raw, names)
