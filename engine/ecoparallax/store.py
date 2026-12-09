"""In-memory monitoring service: holds observations and layouts, applies roles, raises alerts.

Swap this class for a database-backed one (e.g. PostgreSQL + PostGIS) in production;
the API layer only talks to these methods.
"""
from __future__ import annotations

import time
import uuid
from dataclasses import replace

from . import analysis, data, geo
from .ai import AUTO_ACCEPT, default_engine
from .models import Layout, Observation
from .species import get

ROLES = ("developer", "authority")


class MonitorStore:
    def __init__(self, demo: bool = True, engine=None):
        self.layouts: list[Layout] = [replace(l) for l in data.DEMO_LAYOUTS] if demo else []
        self.obs, self.traps = data.generate(self.layouts) if demo else ([], [])
        self.alerts: dict[str, dict] = {}
        self.engine = engine or default_engine()
        recent = data.DATA_END - 120 * data.DAY
        for o in self.obs:
            if o.t > recent:
                self._raise_alert(o)

    # ---- helpers -------------------------------------------------------------
    def _raise_alert(self, o: Observation) -> dict | None:
        a = analysis.alert_for(o, self.layouts)
        if a:
            prev = self.alerts.get(a["id"])
            a["ack"] = bool(prev and prev["ack"])
            self.alerts[a["id"]] = a
        return a

    def get_obs(self, oid: str) -> Observation:
        for o in self.obs:
            if o.id == oid:
                return o
        raise KeyError(oid)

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
        d["photo"] = None if (o.photo or "").startswith("data:") else o.photo
        if role != "authority":
            d["ind"] = None
            if get(o.sp).sensitive:
                c = geo.cell_of(o.lat, o.lng)
                d["lat"], d["lng"] = c.center
                d["trap"] = None
                d["location_generalised"] = True
        return d

    # ---- queries -------------------------------------------------------------
    def observations(self, phase="all", species=None, status=None, role="developer") -> list[dict]:
        win = analysis.window(self.obs, phase)
        return [self.view(o, role) for o in win
                if (species is None or o.sp == species) and (status is None or o.status == status)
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
    def add_observation(self, o: Observation) -> tuple[Observation, dict | None]:
        if not geo.in_region(o.lat, o.lng):
            raise ValueError("Location is outside the Al Dhafra study area")
        self.obs.append(o)
        return o, self._raise_alert(o)

    def identify_and_add(self, image: bytes, lat: float, lng: float, src="upload", t: int | None = None,
                         media_type="image/jpeg", photo_ref: str | None = None) -> dict:
        if not geo.in_region(lat, lng):
            raise ValueError("Location is outside the Al Dhafra study area")
        r = self.engine.identify(image, media_type, geo.HABITATS[geo.habitat_at(lat, lng)])
        if r.sp == "none":
            return {"saved": False, "result": r.__dict__ | {"common": "", "sci": ""}}
        status = "pending" if r.needs_review else "verified"
        o = Observation(id=f"UP-{uuid.uuid4().hex[:10]}", sp=r.sp, lat=round(lat, 5), lng=round(lng, 5),
                        t=t or int(time.time() * 1000), src=src, conf=r.conf, status=status,
                        method=f"AI auto-accepted (>= {AUTO_ACCEPT:.2f})" if status == "verified" else "Awaiting reviewer",
                        beh=r.beh, n=r.n, alt=r.alt, reasoning=r.reasoning, engine=r.engine, photo=photo_ref)
        _, alert = self.add_observation(o)
        return {"saved": True, "observation": self.view(o, "authority"), "alert": alert,
                "result": r.__dict__ | {"common": get(r.sp).common, "sci": get(r.sp).sci, "kind": get(r.sp).kind}}

    def verify(self, oid: str, decision: str, species: str | None = None) -> Observation:
        """Reviewer decision: confirm | reject | correct (with species)."""
        o = self.get_obs(oid)
        if decision == "reject":
            o.status, o.method = "rejected", "Reviewer rejected"
            self.alerts.pop(f"AL-{oid}", None)
            return o
        if decision == "correct":
            if not species:
                raise ValueError("species is required to correct an identification")
            prev, o.sp = o.sp, species
            o.method = f"Reviewer corrected (AI said {get(prev).common})"
        else:
            o.method = "Reviewer confirmed"
        o.status = "verified"
        self._raise_alert(o)
        return o

    def add_layout(self, layout: Layout) -> Layout:
        self.layouts.append(layout)
        for o in self.obs:
            if o.t > data.DATA_END - 90 * data.DAY:
                self._raise_alert(o)
        return layout

    def remove_layout(self, lid: str) -> None:
        self.layouts = [l for l in self.layouts if l.id != lid]
        self.alerts = {k: a for k, a in self.alerts.items() if a["layout"] != lid}

    def ack(self, aid: str) -> None:
        self.alerts[aid]["ack"] = True

    def simulate_live(self, n: int = 1) -> list[dict]:
        out = []
        for _ in range(n):
            o = data.gen_live(self.layouts)
            if geo.in_region(o.lat, o.lng):
                _, a = self.add_observation(o)
                out.append({"observation": self.view(o, "authority"), "alert": a})
        return out
