"""EcoParallax REST API + web app server.

Run:   python -m ecoparallax serve        (web app at http://localhost:8000, API docs at /docs)

Auth:  POST /auth/login {email, password} -> {token, user}; send `Authorization: Bearer <token>`.
       Developers see sensitive species generalised to 10 km cells; authorities see exact data,
       the verification queue, imports and the audit log.
Config (environment variables):
  ECOPARALLAX_DB                  SQLite file (default ecoparallax.db)
  ECOPARALLAX_DATA                what an empty database starts with: gbif (real public records, default), demo, none
  ECOPARALLAX_GBIF_LIMIT          how many GBIF records to load on first start (default 2000)
  ECOPARALLAX_FRONTEND            folder with the web app (default ../frontend next to this package)
  ECOPARALLAX_CORS_ORIGINS        comma-separated origins allowed to call the API (default *)
  ECOPARALLAX_VISION_URL / _MODEL / _KEY   AI vision model (see ai.py)
"""
from __future__ import annotations

import os
import uuid
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import auth
from .config import load_env
from . import species as catalogue
from .analysis import cell_public
from .data import PHASES
from .db import Database
from .models import Layout
from .store import MonitorStore

MAX_UPLOAD = 15 * 1024 * 1024
load_env()

app = FastAPI(title="EcoParallax API", version="1.0.0",
              description="AI-assisted species mapping, habitat risk and PV conflict checks for Al Dhafra.")
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get("ECOPARALLAX_CORS_ORIGINS", "*").split(","),
                   allow_methods=["*"], allow_headers=["*"])

db = Database(os.environ.get("ECOPARALLAX_DB", "ecoparallax.db"))
auth.seed_demo_users(db)
store = MonitorStore(db=db, seed=os.environ.get("ECOPARALLAX_DATA", "gbif"),
                     gbif_limit=int(os.environ.get("ECOPARALLAX_GBIF_LIMIT", "2000")))

Phase = Literal["all", "baseline", "construction", "operation"]


# ---------------------------------------------------------------- auth dependencies

def current_user(authorization: Optional[str] = Header(None)) -> dict:
    token = authorization.split(" ", 1)[1] if authorization and authorization.lower().startswith("bearer ") else None
    u = auth.user_for_token(db, token)
    if not u:
        raise HTTPException(401, "Sign in required")
    return u


def authority(u: dict = Depends(current_user)) -> dict:
    if u["role"] != "authority":
        raise HTTPException(403, "Environmental authority role required")
    return u


def staff(u: dict = Depends(current_user)) -> dict:
    """Solar developers and authorities. Citizen spotters can only view the map and upload sightings."""
    if u["role"] not in ("developer", "authority"):
        raise HTTPException(403, "Not available to citizen spotters")
    return u


class LoginIn(BaseModel):
    email: str
    password: str


class VerifyIn(BaseModel):
    decision: Literal["confirm", "reject", "correct"]
    species: Optional[str] = None


class LayoutIn(BaseModel):
    name: str
    geometry: dict             # GeoJSON Polygon / MultiPolygon / LineString / MultiLineString, [lng, lat]
    built: bool = False


class UserIn(BaseModel):
    email: str
    password: str
    role: Literal["developer", "authority", "citizen"]
    name: str = ""


# ---------------------------------------------------------------- public

@app.get("/health")
def health():
    return {"ok": True, "app": "EcoParallax", "version": app.version, "ai_engine": store.engine.name,
            "ai_live": not store.engine.name.startswith("Simulated"), "data_source": store.data_source,
            "observations": len(store.obs), "layouts": len(store.layouts)}


@app.post("/auth/login")
def login(body: LoginIn):
    r = auth.login(db, body.email, body.password)
    if not r:
        raise HTTPException(401, "Wrong email or password")
    token, user = r
    db.audit(user["email"], "login")
    return {"token": token, "user": user}


@app.get("/auth/me")
def me(u: dict = Depends(current_user)):
    return u


@app.post("/auth/logout")
def logout(authorization: Optional[str] = Header(None)):
    if authorization and " " in authorization:
        db.drop_session(authorization.split(" ", 1)[1])
    return {"ok": True}


@app.get("/species")
def list_species():
    return [s.to_dict() for s in catalogue.SPECIES]


@app.get("/phases")
def phases():
    return {k: v["label"] for k, v in PHASES.items()}


# ---------------------------------------------------------------- data (signed in)

@app.get("/observations")
def observations(phase: Phase = "all", species: Optional[str] = None, status: Optional[str] = None,
                 after_seq: int = 0, u: dict = Depends(current_user)):
    return store.observations(phase, species, status, u["role"], after_seq)


@app.get("/observations.geojson")
def observations_geojson(phase: Phase = "all", u: dict = Depends(current_user)):
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [o["lng"], o["lat"]]},
         "properties": {k: v for k, v in o.items() if k not in ("lat", "lng", "alt")}}
        for o in store.observations(phase, role=u["role"])]}


@app.get("/traps")
def traps(u: dict = Depends(current_user)):
    return store.traps_view(u["role"])


@app.post("/identify")
async def identify(image: UploadFile = File(...), lat: float = Form(...), lng: float = Form(...),
                   source: Literal["camera", "drone", "field", "upload"] = Form("upload"),
                   t: Optional[int] = Form(None), u: dict = Depends(current_user)):
    """Upload a photo; the AI identifies it and it is saved as an observation (pending review if < 0.90)."""
    blob = await image.read()
    if len(blob) > MAX_UPLOAD:
        raise HTTPException(413, "Image is larger than 15 MB")
    if not (image.content_type or "").startswith("image/"):
        raise HTTPException(415, "Upload an image file")
    try:
        res = store.identify_and_add(blob, lat, lng, src=source, t=t, media_type=image.content_type,
                                     photo_ref=image.filename, who=u["email"],
                                     review=u["role"] == "citizen")
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception as e:  # AI service unreachable, quota, bad key
        raise HTTPException(502, f"The AI service failed: {e}")
    if res.get("observation"):
        res["observation"] = store.view(store.get_obs(res["observation"]["id"]), u["role"])
    return res


@app.get("/stats")
def stats(phase: Phase = "all", _: dict = Depends(current_user)):
    return store.stats(phase)


@app.get("/risk-cells")
def risk_cells(phase: Phase = "all", level: Optional[Literal["high", "moderate", "low"]] = None, _: dict = Depends(current_user)):
    cells = [cell_public(c) for c in store.risk(phase).values()]
    return [c for c in cells if level is None or c["level"] == level]


@app.get("/layouts")
def layouts(_: dict = Depends(current_user)):
    return [l.to_dict() for l in store.layouts]


@app.post("/layouts")
def add_layout(body: LayoutIn, u: dict = Depends(staff)):
    out = Layout.from_geojson_geometry(f"u{uuid.uuid4().hex[:6]}", body.name.strip()[:80] or "Untitled layout", body.geometry)
    if not out:
        raise HTTPException(422, "Geometry must be a Polygon, MultiPolygon, LineString or MultiLineString in [lng, lat]")
    for l in out:
        l.built = body.built
        store.add_layout(l, u["email"])
    return [l.to_dict() for l in out]


@app.delete("/layouts/{lid}")
def delete_layout(lid: str, u: dict = Depends(staff)):
    try:
        l = store.get_layout(lid)
    except KeyError:
        raise HTTPException(404, "Layout not found")
    if l.created_by in (None, "system") or (u["role"] != "authority" and l.created_by != u["email"]):
        raise HTTPException(403, "You can only delete layouts you added")
    store.remove_layout(lid, u["email"])
    return {"deleted": lid}


@app.get("/layouts/{lid}/conflicts")
def conflicts(lid: str, phase: Phase = "all", _: dict = Depends(current_user)):
    try:
        return store.conflicts(lid, phase)
    except KeyError:
        raise HTTPException(404, "Layout not found")


@app.get("/layouts/{lid}/schedule")
def schedule(lid: str, _: dict = Depends(current_user)):
    try:
        return store.schedule(lid)
    except KeyError:
        raise HTTPException(404, "Layout not found")


@app.get("/history")
def history(_: dict = Depends(current_user)):
    return store.history()


@app.get("/panel-study")
def panel_study(_: dict = Depends(current_user)):
    return store.panel_use()


@app.get("/alerts")
def alerts(include_acked: bool = False, _: dict = Depends(current_user)):
    return store.alert_list(include_acked)


@app.post("/alerts/{aid}/ack")
def ack(aid: str, u: dict = Depends(staff)):
    if aid not in store.alerts:
        raise HTTPException(404, "Alert not found")
    store.ack(aid, u["email"])
    return {"ack": aid}


@app.post("/simulate/live")
def simulate(n: int = 1, u: dict = Depends(staff)):
    """Add n simulated camera-trap / drone detections (demo and testing)."""
    return store.simulate_live(max(1, min(n, 20)), f"simulator:{u['email']}")


# ---------------------------------------------------------------- authority only

@app.get("/verification-queue")
def queue(_: dict = Depends(authority)):
    q = sorted((o for o in store.obs if o.status == "pending"), key=lambda o: (o.conf, -o.t))
    return [store.view(o, "authority") for o in q]


@app.post("/observations/{oid}/verify")
def verify(oid: str, body: VerifyIn, u: dict = Depends(authority)):
    try:
        return store.view(store.verify(oid, body.decision, body.species, u["email"]), "authority")
    except KeyError:
        raise HTTPException(404, "Observation not found")
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/observations/import-gbif")
def import_gbif(limit: int = 1000, u: dict = Depends(authority)):
    """Fetch new public records for Al Dhafra from GBIF."""
    try:
        return store.import_gbif(max(1, min(limit, 10000)), who=u["email"], log=lambda *_: None)
    except Exception as e:
        raise HTTPException(502, f"GBIF could not be reached: {e}")


@app.post("/observations/import")
async def import_csv(file: UploadFile = File(...), u: dict = Depends(authority)):
    """Import survey records from CSV (columns: species, lat, lng, date; optional source, count, behaviour,
    individual, confidence, status)."""
    text = (await file.read()).decode("utf-8-sig", errors="replace")
    return store.import_csv(text, u["email"])


@app.get("/audit")
def audit(limit: int = 200, _: dict = Depends(authority)):
    return db.audit_log(min(limit, 1000))


@app.post("/users")
def create_user(body: UserIn, _: dict = Depends(authority)):
    if len(body.password) < 8:
        raise HTTPException(422, "Password must be at least 8 characters")
    auth.create_user(db, body.email, body.password, body.role, body.name)
    return {"created": body.email.lower(), "role": body.role}


# ---------------------------------------------------------------- web app

_frontend = Path(os.environ.get("ECOPARALLAX_FRONTEND", Path(__file__).resolve().parents[2] / "frontend"))
if _frontend.is_dir():
    app.mount("/", StaticFiles(directory=str(_frontend), html=True), name="frontend")
