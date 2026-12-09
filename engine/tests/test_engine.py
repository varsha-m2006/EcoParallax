"""Run with:  cd engine && python -m pytest -q"""
import math

import pytest

from ecoparallax import analysis, data, geo
from ecoparallax.ai import DemoClassifier, normalise
from ecoparallax.models import Layout, Observation
from ecoparallax.store import MonitorStore


@pytest.fixture(scope="module")
def store():
    return MonitorStore(demo=True, engine=DemoClassifier())


def obs(**kw):
    base = dict(id="T1", sp="houbara", lat=23.77, lng=52.93, t=data.DATA_END, src="camera", conf=0.95,
                status="verified", method="test")
    base.update(kw)
    return Observation(**base)


def test_generation_is_deterministic_and_inside_region():
    a, _ = data.generate()
    b, _ = data.generate()
    assert [o.id for o in a] == [o.id for o in b]
    assert len(a) > 1000
    assert all(geo.in_region(o.lat, o.lng) for o in a)


def test_geometry_basics():
    sq = [(0, 0), (0, 1), (1, 1), (1, 0)]
    assert geo.pip(0.5, 0.5, sq) and not geo.pip(1.5, 0.5, sq)
    assert geo.km((24, 54), (24, 54)) == 0
    assert 110 < geo.km((0, 0), (1, 0)) < 112          # 1 degree of latitude ~ 111 km
    assert geo.habitat_at(22.8, 53.5) == "dune"


def test_chapman_estimate():
    day = data.DAY
    # session 1: A,B,C,D ; session 2: A,B,C,E  -> n1=4, n2=4, m=3 -> N = 5*5/4 - 1 = 5.25
    recs = [obs(id=f"o{i}", ind=x, t=i * day) for i, x in enumerate("ABCD")] + \
           [obs(id=f"p{i}", ind=x, t=100 * day + i * day) for i, x in enumerate("ABCE")]
    p = analysis.population(recs, 0, 110 * day)
    assert p["method"] and p["N"] == round(5.25) and p["m"] == 3


def test_population_needs_resightings():
    p = analysis.population([obs(ind="A")], 0, data.DATA_END)
    assert p["method"] is None


def test_risk_levels_and_breeding_escalation():
    cells = analysis.risk_cells([obs(sp="vulture", beh="nesting")])
    (c,) = cells.values()
    assert c["level"] == "high"                         # EN species breeding -> high
    cells = analysis.risk_cells([obs(sp="hare")])
    assert next(iter(cells.values()))["level"] == "low"


def test_conflicts_and_data_gap(store):
    a = store.conflicts("blockA")
    assert a["level"] in ("high", "moderate") and a["inside"] > 0
    c = store.conflicts("blockC")
    assert c["level"] == "unknown"                      # no data is not "low concern"


def test_schedule_blocks_breeding_months(store):
    s = store.schedule("blockA")
    levels = {m["month"]: m["level"] for m in s["months"]}
    assert levels["Mar"] == "restricted"                # houbara breeding recorded on site
    assert "Jul" in s["window"]


def test_alert_rule():
    L = Layout("x", "Test block", "polygon", [(23.80, 52.90), (23.80, 52.96), (23.74, 52.96), (23.74, 52.90)])
    assert analysis.alert_for(obs(), [L])["severity"] == "high"
    assert analysis.alert_for(obs(beh="nesting"), [L])["severity"] == "critical"
    assert analysis.alert_for(obs(sp="hare"), [L]) is None          # common species: no alert
    assert analysis.alert_for(obs(lat=23.0, lng=54.0), [L]) is None  # far away


def test_role_generalises_sensitive_locations(store):
    o = next(o for o in store.obs if o.sp == "houbara")
    dev, auth = store.view(o, "developer"), store.view(o, "authority")
    assert auth["lat"] == o.lat
    assert dev["location_generalised"] and dev["lat"] != o.lat and dev["ind"] is None


def test_verification_flow(store):
    o = next(o for o in store.obs if o.status == "pending")
    store.verify(o.id, "correct", "gazelle")
    assert o.status == "verified" and o.sp == "gazelle"


def test_identify_pipeline_demo(store):
    res = store.identify_and_add(b"fake-image-bytes", 23.62, 53.3)
    assert res["saved"] and res["observation"]["engine"].startswith("Simulated")
    with pytest.raises(ValueError):
        store.identify_and_add(b"x", 25.5, 55.5)        # outside study area


def test_normalise_unlisted_species_goes_to_review():
    r = normalise({"species_id": "other", "common_name": "Desert hedgehog", "scientific_name": "Paraechinus aethiopicus",
                   "kind": "fauna", "confidence": 0.97}, "test")
    assert r.sp.startswith("x-") and r.needs_review


def test_panel_study(store):
    u = store.panel_use()
    assert u["total"]["shade_use_index"] > 1
    assert u["total"]["midday_share_panel"] > u["total"]["midday_share_control"]


def test_history_phases(store):
    h = store.history()["phases"]
    assert set(h) == {"baseline", "construction", "operation"}
    assert h["construction"]["impact_zone_per_month"] < h["baseline"]["impact_zone_per_month"]
    assert all(math.isfinite(v["obs_per_month"]) for v in h.values())


def test_vision_model_connector_parses_response(monkeypatch):
    from ecoparallax.ai import VisionModel
    vm = VisionModel(base_url="http://example.invalid/v1", model="any")
    reply = '{"species_id":"houbara","confidence":0.93,"count":1,"behaviour":"foraging","alternatives":[],"reasoning":"test"}'
    monkeypatch.setattr(vm, "_post", lambda payload: {"choices": [{"message": {"content": "Here: " + reply}}]})
    r = vm.identify(b"img", "image/jpeg", "Gravel plain")
    assert r.sp == "houbara" and r.conf == 0.93 and not r.needs_review
