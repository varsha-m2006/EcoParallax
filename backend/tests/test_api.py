"""API tests against a temporary database."""
import importlib
import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    os.environ["ECOPARALLAX_DB"] = str(tmp_path_factory.mktemp("db") / "test.db")
    os.environ.pop("ECOPARALLAX_VISION_URL", None)
    os.environ["ECOPARALLAX_DATA"] = "demo"
    import ecoparallax.api as api
    importlib.reload(api)
    return TestClient(api.app), api


def token(c, who):
    r = c.post("/auth/login", json={"email": f"{who}@ecoparallax.app", "password": f"{who}-demo"})
    assert r.status_code == 200
    return {"Authorization": "Bearer " + r.json()["token"]}


def test_auth_required_and_wrong_password(client):
    c, _ = client
    assert c.get("/observations").status_code == 401
    assert c.post("/auth/login", json={"email": "developer@ecoparallax.app", "password": "nope"}).status_code == 401


def test_roles(client):
    c, _ = client
    dev, aut = token(c, "developer"), token(c, "authority")
    assert c.get("/verification-queue", headers=dev).status_code == 403
    assert c.get("/verification-queue", headers=aut).status_code == 200
    d = c.get("/observations", headers=dev).json()
    assert any(o.get("location_generalised") for o in d)
    assert all(o["ind"] is None for o in d)


def test_identify_verify_and_sync(client):
    c, _ = client
    aut = token(c, "authority")
    last = max(o["seq"] for o in c.get("/observations", headers=aut).json())
    r = c.post("/identify", headers=aut, files={"image": ("t.jpg", b"abc", "image/jpeg")}, data={"lat": "23.54", "lng": "53.65"})
    assert r.status_code == 200 and r.json()["saved"]
    new = c.get(f"/observations?after_seq={last}", headers=aut).json()
    assert [o["id"] for o in new] == [r.json()["observation"]["id"]]
    oid = c.get("/verification-queue", headers=aut).json()[0]["id"]
    assert c.post(f"/observations/{oid}/verify", headers=aut, json={"decision": "reject"}).json()["status"] == "rejected"


def test_layouts_and_permissions(client):
    c, _ = client
    dev, aut = token(c, "developer"), token(c, "authority")
    g = {"type": "Polygon", "coordinates": [[[53.0, 23.6], [53.1, 23.6], [53.1, 23.7], [53.0, 23.7], [53.0, 23.6]]]}
    lid = c.post("/layouts", headers=dev, json={"name": "Test", "geometry": g}).json()[0]["id"]
    assert c.get(f"/layouts/{lid}/schedule", headers=dev).status_code == 200
    assert c.delete("/layouts/blockA", headers=aut).status_code == 403   # demo/system layouts are protected
    assert c.delete(f"/layouts/{lid}", headers=dev).status_code == 200


def test_csv_import_and_persistence(client):
    c, api = client
    aut = token(c, "authority")
    csv = "species,lat,lng,date,count\nhoubara,23.6,53.1,2026-12-01,2\nUnknown bird,23.6,53.1,2026-12-01,1\n"
    r = c.post("/observations/import", headers=aut, files={"file": ("s.csv", csv.encode(), "text/csv")}).json()
    assert r["added"] == 1 and r["error_count"] == 1
    n = len(api.store.obs)
    from ecoparallax.store import MonitorStore
    again = MonitorStore(db=api.db)                     # reload from the same database
    assert len(again.obs) == n
    assert any(a["action"] == "import_csv" for a in c.get("/audit", headers=aut).json())


def test_citizen_spotter_upload_only(client):
    c, _ = client
    cit, aut = token(c, "citizen"), token(c, "authority")
    # can see the map (generalised) and upload
    d = c.get("/observations", headers=cit).json()
    assert d and any(o.get("location_generalised") for o in d)
    r = c.post("/identify", headers=cit, files={"image": ("bird.jpg", b"abc", "image/jpeg")}, data={"lat": "23.54", "lng": "53.65"})
    assert r.status_code == 200 and r.json()["saved"]
    oid = r.json()["observation"]["id"]
    # always reviewed, whatever the AI confidence, and only counts once confirmed
    assert r.json()["observation"]["status"] == "pending"
    assert oid in [o["id"] for o in c.get("/verification-queue", headers=aut).json()]
    assert c.post(f"/observations/{oid}/verify", headers=aut, json={"decision": "confirm"}).json()["status"] == "verified"
    # no planning, alerts, simulation or verification
    geom = {"type": "Polygon", "coordinates": [[[53.6, 23.5], [53.7, 23.5], [53.7, 23.6], [53.6, 23.5]]]}
    assert c.post("/layouts", headers=cit, json={"name": "x", "geometry": geom}).status_code == 403
    assert c.post("/simulate/live", headers=cit).status_code == 403
    assert c.get("/verification-queue", headers=cit).status_code == 403
    assert c.post(f"/observations/{oid}/verify", headers=cit, json={"decision": "reject"}).status_code == 403
