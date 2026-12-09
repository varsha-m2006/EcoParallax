"""REST API (FastAPI). Run:  uvicorn ecoparallax.api:app --reload   then open /docs

Role is passed as a header for the prototype (X-Role: developer | authority).
In production, take the role from real authentication and enforce it on the server.
"""
from __future__ import annotations

import uuid
from typing import Literal, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import species as catalogue
from .analysis import cell_public
from .data import PHASES
from .models import Layout
from .store import MonitorStore

app = FastAPI(title="EcoParallax API", version="0.1.0",
              description="AI-assisted species mapping, habitat risk and PV conflict checks for Al Dhafra (prototype, synthetic data).")
# Prototype: allow the browser prototype (any origin) to call the API. Restrict origins in production.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
store = MonitorStore(demo=True)

Phase = Literal["all", "baseline", "construction", "operation"]


def role(x_role: str = Header("developer")) -> str:
    if x_role not in ("developer", "authority"):
        raise HTTPException(400, "X-Role must be developer or authority")
    return x_role


def authority(r: str = Depends(role)) -> str:
    if r != "authority":
        raise HTTPException(403, "Environmental authority role required")
    return r


class VerifyIn(BaseModel):
    decision: Literal["confirm", "reject", "correct"]
    species: Optional[str] = None


class LayoutIn(BaseModel):
    name: str
    geometry: dict             # GeoJSON Polygon / MultiPolygon / LineString / MultiLineString, [lng, lat]
    built: bool = False


@app.get("/health")
def health():
    return {"ok": True, "ai_engine": store.engine.name, "observations": len(store.obs), "layouts": len(store.layouts)}


@app.get("/species")
def list_species():
    return [s.to_dict() for s in catalogue.SPECIES]


@app.get("/phases")
def phases():
    return {k: v["label"] for k, v in PHASES.items()}


@app.get("/observations")
def observations(phase: Phase = "all", species: Optional[str] = None, status: Optional[str] = None, r: str = Depends(role)):
    return store.observations(phase, species, status, r)


@app.get("/observations.geojson")
def observations_geojson(phase: Phase = "all", r: str = Depends(role)):
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [o["lng"], o["lat"]]},
         "properties": {k: v for k, v in o.items() if k not in ("lat", "lng", "alt")}}
        for o in store.observations(phase, role=r)]}


@app.post("/identify")
async def identify(image: UploadFile = File(...), lat: float = Form(...), lng: float = Form(...),
                   source: Literal["camera", "drone", "field", "upload"] = Form("upload")):
    """Upload a photo; the AI identifies it and it is saved as an observation (pending review if < 0.90)."""
    data = await image.read()
    try:
        return store.identify_and_add(data, lat, lng, src=source, media_type=image.content_type or "image/jpeg",
                                      photo_ref=image.filename)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/verification-queue")
def queue(_: str = Depends(authority)):
    q = sorted((o for o in store.obs if o.status == "pending"), key=lambda o: (o.conf, -o.t))
    return [store.view(o, "authority") for o in q]


@app.post("/observations/{oid}/verify")
def verify(oid: str, body: VerifyIn, _: str = Depends(authority)):
    try:
        return store.view(store.verify(oid, body.decision, body.species), "authority")
    except KeyError:
        raise HTTPException(404, "Observation not found")
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/stats")
def stats(phase: Phase = "all"):
    return store.stats(phase)


@app.get("/risk-cells")
def risk_cells(phase: Phase = "all", level: Optional[Literal["high", "moderate", "low"]] = None):
    cells = [cell_public(c) for c in store.risk(phase).values()]
    return [c for c in cells if level is None or c["level"] == level]


@app.get("/layouts")
def layouts():
    return [l.to_dict() for l in store.layouts]


@app.post("/layouts")
def add_layout(body: LayoutIn):
    out = Layout.from_geojson_geometry(f"u{uuid.uuid4().hex[:6]}", body.name[:80], body.geometry)
    if not out:
        raise HTTPException(422, "Geometry must be a Polygon, MultiPolygon, LineString or MultiLineString in [lng, lat]")
    for l in out:
        l.built = body.built
        store.add_layout(l)
    return [l.to_dict() for l in out]


@app.delete("/layouts/{lid}")
def delete_layout(lid: str):
    store.remove_layout(lid)
    return {"deleted": lid}


@app.get("/layouts/{lid}/conflicts")
def conflicts(lid: str, phase: Phase = "all"):
    try:
        return store.conflicts(lid, phase)
    except KeyError:
        raise HTTPException(404, "Layout not found")


@app.get("/layouts/{lid}/schedule")
def schedule(lid: str):
    try:
        return store.schedule(lid)
    except KeyError:
        raise HTTPException(404, "Layout not found")


@app.get("/history")
def history():
    return store.history()


@app.get("/panel-study")
def panel_study():
    return store.panel_use()


@app.get("/alerts")
def alerts(include_acked: bool = False):
    return store.alert_list(include_acked)


@app.post("/alerts/{aid}/ack")
def ack(aid: str):
    if aid not in store.alerts:
        raise HTTPException(404, "Alert not found")
    store.ack(aid)
    return {"ack": aid}


@app.post("/simulate/live")
def simulate(n: int = 1):
    """Add n simulated camera-trap / drone detections (demo)."""
    return store.simulate_live(max(1, min(n, 50)))
