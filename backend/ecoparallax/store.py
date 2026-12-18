"""Monitoring service: observations, layouts, verification, alerts, role-based views.

Keeps a fast in-memory working set and writes every change through to SQLite when a
database is attached, so data survives restarts. Without a database (tests) it is purely
in memory.
"""
from __future__ import annotations

import csv
import io
import time
import uuid
from dataclasses import replace

from . import analysis, data, gbif, geo
from . import species as catalogue
from .ai import AUTO_ACCEPT, default_engine
from .db import Database
from .models import Layout, Observation
from .species import get

ROLES = ("developer", "authority", "citizen")


class MonitorStore:
    def __init__(self, demo: bool = True, engine=None, db: Database | None = None, seed: str | None = None,
                 gbif_limit: int = 2000, log=print):
        """seed (only used for an empty database): 'gbif' = real public records, 'demo' = synthetic demo data,
        'none' = start empty. Defaults to 'demo' when demo=True (tests), else 'none'."""
        self.db = db
        self.engine = engine or default_engine()
        self.alerts: dict[str, dict] = {}
        self.acked: set[str] = db.acked() if db else set()
        seed = seed or ("demo" if demo else "none")
        if db and db.count_obs():
            self._load_from_db()
            self.data_source = db.get_meta("data_source", "demo")
        else:
            self.layouts, self.obs, self.traps, self.data_source = [], [], [], "empty"
            if seed == "gbif":
                try:
                    log("Loading real public records for Al Dhafra from GBIF (first start only)…")
                    self.obs = gbif.load(gbif_limit, progress=log)
                    if not self.obs:
                        raise RuntimeError("no records returned")
                    self.layouts = [replace(l, built=False, name=l.name.replace("PV ", "Example ").replace(" (proposed, ", " (")) for l in data.DEMO_LAYOUTS]
                    self.data_source = "gbif"
                    log(f"Loaded {len(self.obs)} GBIF records.")
                except Exception as e:  # offline or GBIF down: fall back, clearly labelled
                    log(f"GBIF unavailable ({e}); using demo data instead.")
                    seed = "demo"
            if seed == "demo":
                self.layouts = [replace(l) for l in data.DEMO_LAYOUTS]
                self.obs, self.traps = data.generate(self.layouts)
                self.data_source = "demo"
            self.obs.sort(key=lambda o: o.t)
            if db:
                self._persist_all()
                db.set_meta("data_source", self.data_source)
            else:
                for i, o in enumerate(self.obs, 1):
                    o.seq = i
        self._by_id = {o.id: o for o in self.obs}
        newest = max((o.t for o in self.obs), default=0)
        recent = min(data.DATA_END, newest) - 120 * data.DAY
        for o in self.obs:
            if o.t > recent or o.src == "upload" or o.id.startswith("LV-"):
                self._raise_alert(o)

    # ---- persistence ---------------------------------------------------------
    def _persist_all(self) -> None:
        for s in catalogue.SPECIES:
            self._remember_species(s.id)
        seqs = self.db.insert_obs([o.to_dict() for o in self.obs])
        for o, s in zip(self.obs, seqs):
            o.seq = s
        for l in self.layouts:
            self.db.put("layouts", l.id, l.to_dict())
        for t in self.traps:
            self.db.put("traps", t["id"], t)

    def _load_from_db(self) -> None:
        for s in self.db.all_docs("species_extra"):
            if s.get("id"):
                catalogue.add_species(s["id"], s["common"], s.get("sci", ""), s.get("kind", "fauna"), s.get("status", "NE"), s.get("group", ""))
            else:
                catalogue.add_unlisted(s["common"], s.get("sci", ""), s.get("kind", "fauna"))
        self.obs = []
        for seq, d in self.db.load_obs():
            o = Observation.from_dict(d)
            o.seq = seq
            self.obs.append(o)
        self.obs.sort(key=lambda o: o.t)
        self.layouts = [Layout.from_dict(d) for d in self.db.all_docs("layouts")]
        self.traps = self.db.all_docs("traps")

    def _save_obs(self, o: Observation, new: bool = False) -> None:
        if self.db:
            if new:
                o.seq = self.db.insert_obs([o.to_dict()])[0]
            self.db.update_obs(o.to_dict())
        elif new:
            o.seq = max((x.seq for x in self.obs), default=0) + 1

    def _audit(self, who: str, action: str, target: str = "", detail: str = "") -> None:
        if self.db:
            self.db.audit(who, action, target, detail)

    def _remember_species(self, sp_id: str) -> None:
        s = get(sp_id)
        if s.added and self.db:
            self.db.put("species_extra", s.id, {"id": s.id, "common": s.common, "sci": s.sci, "kind": s.kind,
                                                "status": s.status, "group": s.group})

    # ---- helpers -------------------------------------------------------------
    def _raise_alert(self, o: Observation) -> dict | None:
        a = analysis.alert_for(o, self.layouts)
        if a:
            a["ack"] = a["id"] in self.acked
            self.alerts[a["id"]] = a
        return a

    def get_obs(self, oid: str) -> Observation:
        return self._by_id[oid]

    def get_layout(self, lid: str) -> Layout:
        for l in self.layouts:
            if l.id == lid:
                return l
        raise KeyError(lid)

    @staticmethod
    def view(o: Observation, role: str) -> dict:
        """Role-based view: developers get sensitive species generalised to the 10 km cell, no individual ids."""
        d = o.to_dict()
        d["common"] = get(o.sp).common
        if role != "authority":
            d["ind"] = None
            d["created_by"] = None
            if get(o.sp).sensitive:
                c = geo.cell_of(o.lat, o.lng)
                d["lat"], d["lng"] = c.center
                d["trap"] = None
                d["location_generalised"] = True
        return d

    def traps_view(self, role: str) -> list[dict]:
        if role == "authority":
            return self.traps
        return [t for t in self.traps if t.get("micro") or not get(t.get("sp", "")).sensitive]

    # ---- queries -------------------------------------------------------------
    def observations(self, phase="all", species=None, status=None, role="developer", after_seq: int = 0) -> list[dict]:
        win = analysis.window(self.obs, phase)
        return [self.view(o, role) for o in win
                if o.seq > after_seq and (species is None or o.sp == species) and (status is None or o.status == status)
                and (status == "rejected" or o.status != "rejected")]

    def verified(self, phase="all") -> list[Observation]:
        return [o for o in analysis.window(self.obs, phase) if o.status == "verified"]

    def risk(self, phase="all") -> dict:
        return analysis.risk_cells(self.verified(phase))

    def stats(self, phase="all") -> dict:
        win = [o for o in analysis.window(self.obs, phase) if o.status != "rejected"]
        return {"summary": analysis.summary(self.obs, phase), "species": analysis.species_stats(win, phase)}

    def conflicts(self, lid: str, phase="all") -> dict:
        return analysis.conflicts(self.get_layout(lid), self.verified(phase), self.risk(phase))

    def schedule(self, lid: str) -> dict:
        return analysis.schedule(self.get_layout(lid), self.verified("all"))

    def history(self) -> dict:
        return analysis.history(self.obs, self.layouts)

    def panel_use(self) -> dict | None:
        return analysis.panel_use(self.obs, self.traps)

    def alert_list(self, include_acked=False) -> list[dict]:
        return sorted((a for a in self.alerts.values() if include_acked or not a["ack"]), key=lambda a: -a["t"])

    # ---- commands ------------------------------------------------------------
    def add_observation(self, o: Observation, who: str = "system") -> tuple[Observation, dict | None]:
        if not geo.in_region(o.lat, o.lng):
            raise ValueError("Location is outside the Al Dhafra study area")
        if o.id in self._by_id:
            raise ValueError(f"Observation {o.id} already exists")
        o.created_by = o.created_by or who
        self._save_obs(o, new=True)
        self.obs.append(o)
        self._by_id[o.id] = o
        self._remember_species(o.sp)
        return o, self._raise_alert(o)

    def identify_and_add(self, image: bytes, lat: float, lng: float, src="upload", t: int | None = None,
                         media_type="image/jpeg", photo_ref: str | None = None, who: str = "system",
                         review: bool = False) -> dict:
        """review=True (citizen spotters): always send to a reviewer, whatever the AI confidence."""
        if not geo.in_region(lat, lng):
            raise ValueError("Location is outside the Al Dhafra study area")
        r = self.engine.identify(image, media_type, geo.HABITATS[geo.habitat_at(lat, lng)])
        if r.sp == "none":
            return {"saved": False, "result": r.__dict__ | {"common": "", "sci": "", "kind": ""}}
        status = "pending" if (r.needs_review or review) else "verified"
        o = Observation(id=f"UP-{uuid.uuid4().hex[:10]}", sp=r.sp, lat=round(lat, 5), lng=round(lng, 5),
                        t=t or int(time.time() * 1000), src=src, conf=r.conf, status=status,
                        method=(f"AI auto-accepted (>= {AUTO_ACCEPT:.2f})" if status == "verified"
                                else "Citizen sighting, awaiting reviewer" if review else "Awaiting reviewer"),
                        beh=r.beh, n=r.n, alt=r.alt, reasoning=r.reasoning, engine=r.engine, photo=photo_ref)
        _, alert = self.add_observation(o, who)
        self._audit(who, "identify", o.id, f"{r.sp} {r.conf:.2f}")
        return {"saved": True, "observation": self.view(o, "authority"), "alert": alert,
                "result": r.__dict__ | {"common": get(r.sp).common, "sci": get(r.sp).sci, "kind": get(r.sp).kind}}

    def verify(self, oid: str, decision: str, species: str | None = None, who: str = "system") -> Observation:
        """Reviewer decision: confirm | reject | correct (with species)."""
        o = self.get_obs(oid)
        if decision == "reject":
            o.status, o.method = "rejected", f"Reviewer rejected ({who})"
            self.alerts.pop(f"AL-{oid}", None)
        else:
            if decision == "correct":
                if not species or species not in catalogue.SP:
                    raise ValueError("A valid species id is required to correct an identification")
                prev, o.sp = o.sp, species
                o.method = f"Reviewer corrected (AI said {get(prev).common}) ({who})"
            else:
                o.method = f"Reviewer confirmed ({who})"
            o.status = "verified"
            self._raise_alert(o)
        self._save_obs(o)
        self._audit(who, f"verify:{decision}", oid, o.sp)
        return o

    def add_layout(self, layout: Layout, who: str = "system") -> Layout:
        layout.created_by = who
        self.layouts.append(layout)
        if self.db:
            self.db.put("layouts", layout.id, layout.to_dict())
        for o in self.obs:
            if o.t > data.DATA_END - 90 * data.DAY:
                self._raise_alert(o)
        self._audit(who, "add_layout", layout.id, layout.name)
        return layout

    def remove_layout(self, lid: str, who: str = "system") -> None:
        self.layouts = [l for l in self.layouts if l.id != lid]
        self.alerts = {k: a for k, a in self.alerts.items() if a["layout"] != lid}
        if self.db:
            self.db.delete("layouts", lid)
        self._audit(who, "remove_layout", lid)

    def ack(self, aid: str, who: str = "system") -> None:
        self.alerts[aid]["ack"] = True
        self.acked.add(aid)
        if self.db:
            self.db.ack(aid, who)

    def simulate_live(self, n: int = 1, who: str = "simulator") -> list[dict]:
        out = []
        for _ in range(n):
            o = data.gen_live(self.layouts)
            if geo.in_region(o.lat, o.lng):
                _, a = self.add_observation(o, who)
                out.append({"observation": self.view(o, "authority"), "alert": a})
        return out

    def import_gbif(self, limit: int = 4000, since_year: int = 2015, who: str = "gbif-import", log=print) -> dict:
        """Add new public records from GBIF (existing ones are skipped)."""
        new = [o for o in gbif.load(limit, since_year, progress=log) if o.id not in self._by_id]
        added = 0
        for o in new:
            try:
                self.add_observation(o, who)
                added += 1
            except ValueError:
                pass
        if added and self.data_source != "gbif":
            self.data_source = "gbif + " + self.data_source
            if self.db:
                self.db.set_meta("data_source", self.data_source)
        self._audit(who, "import_gbif", "", f"{added} added")
        return {"added": added}

    def import_csv(self, text: str, who: str = "import") -> dict:
        """Import survey records. Required columns: species, lat, lng, date (ISO 8601 or YYYY-MM-DD).
        Optional: source, count, behaviour, individual, confidence, status. Species may be a catalogue id,
        common name or scientific name. Returns counts and per-row errors."""
        from datetime import datetime, timezone
        by_name = {}
        for s in catalogue.SPECIES:
            for k in (s.id, s.common, s.sci):
                if k:
                    by_name[k.lower()] = s.id
        added, errors = 0, []
        for i, row in enumerate(csv.DictReader(io.StringIO(text)), start=2):
            try:
                row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
                sid = by_name.get(row.get("species", "").lower())
                if not sid:
                    raise ValueError(f"unknown species '{row.get('species', '')}'")
                lat, lng = float(row["lat"]), float(row["lng"])
                ds = row["date"]
                dt = datetime.fromisoformat(ds.replace("Z", "+00:00")) if "T" in ds else datetime.fromisoformat(ds + "T12:00:00+04:00")
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                conf = float(row.get("confidence") or 1.0)
                status = row.get("status") or "verified"
                if status not in ("verified", "pending", "rejected"):
                    raise ValueError("status must be verified, pending or rejected")
                o = Observation(id=f"IM-{uuid.uuid4().hex[:10]}", sp=sid, lat=lat, lng=lng, t=int(dt.timestamp() * 1000),
                                src=row.get("source") or "field", conf=conf, status=status, method=f"Imported ({who})",
                                beh=row.get("behaviour") or "unknown", n=int(row.get("count") or 1), ind=row.get("individual") or None)
                self.add_observation(o, who)
                added += 1
            except (KeyError, ValueError) as e:
                errors.append({"row": i, "error": str(e) if not isinstance(e, KeyError) else f"missing column {e}"})
        self._audit(who, "import_csv", "", f"{added} added, {len(errors)} errors")
        return {"added": added, "errors": errors[:50], "error_count": len(errors)}
