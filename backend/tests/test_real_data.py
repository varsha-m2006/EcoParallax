"""GBIF import and AI connector, tested with responses shaped like the real services."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from ecoparallax import gbif
from ecoparallax import species as catalogue
from ecoparallax.ai import VisionModel
from ecoparallax.store import MonitorStore

PAGE = {"offset": 0, "limit": 300, "endOfRecords": True, "count": 4, "results": [
    {"key": 6130106824, "species": "Passer domesticus", "speciesKey": 5231190, "kingdom": "Animalia", "class": "Aves",
     "decimalLatitude": 24.0, "decimalLongitude": 52.638204, "eventDate": "2026-01-08T13:28:18", "basisOfRecord": "HUMAN_OBSERVATION",
     "iucnRedListCategory": "LC", "datasetName": "iNaturalist research-grade observations", "recordedBy": "leodragon87",
     "license": "http://creativecommons.org/licenses/by-nc/4.0/legalcode",
     "media": [{"type": "StillImage", "identifier": "https://inaturalist-open-data.s3.amazonaws.com/photos/606831146/original.jpg"}]},
    {"key": 2, "species": "Chlamydotis macqueenii", "speciesKey": 2474953, "kingdom": "Animalia", "class": "Aves",
     "decimalLatitude": 23.77, "decimalLongitude": 52.93, "eventDate": "2025-03-02", "basisOfRecord": "HUMAN_OBSERVATION",
     "iucnRedListCategory": "VU", "datasetName": "eBird", "license": "http://creativecommons.org/publicdomain/zero/1.0/legalcode"},
    {"key": 3, "species": "Neophron percnopterus", "speciesKey": 2480726, "kingdom": "Animalia", "class": "Aves",
     "decimalLatitude": 23.53, "decimalLongitude": 53.65, "eventDate": "2024-11", "basisOfRecord": "HUMAN_OBSERVATION",
     "iucnRedListCategory": "EN", "datasetName": "eBird", "individualCount": 2},
    {"key": 4, "species": "Far away", "kingdom": "Animalia", "decimalLatitude": 25.2, "decimalLongitude": 55.3, "eventDate": "2025-01-01"},
]}


def test_gbif_mapping(monkeypatch):
    monkeypatch.setattr(gbif, "_get", lambda path, params=None, timeout=30:
                        PAGE if path.startswith("/occurrence") else {"results": [{"language": "eng", "vernacularName": "Egyptian Vulture"}]})
    obs = gbif.load(limit=50, since_year=2026, progress=None)
    assert len(obs) == 3                                     # the record outside Al Dhafra is dropped
    by = {o.id: o for o in obs}
    assert by["GBIF-2"].sp == "houbara"                      # matched to the catalogue
    v = by["GBIF-3"]
    assert catalogue.get(v.sp).status == "EN" and catalogue.get(v.sp).common == "Egyptian Vulture" and v.n == 2
    assert by["GBIF-6130106824"].photo.startswith("https://") and "leodragon87" in by["GBIF-6130106824"].attribution
    assert all(o.status == "verified" and o.link.startswith("https://www.gbif.org/") for o in obs)


def test_store_seeds_from_gbif(monkeypatch):
    monkeypatch.setattr(gbif, "_get", lambda path, params=None, timeout=30: PAGE if path.startswith("/occurrence") else {"results": []})
    st = MonitorStore(seed="gbif", log=lambda *_: None)
    assert st.data_source == "gbif" and len(st.obs) == 3 and not any(l.built for l in st.layouts)
    assert st.panel_use() is None                            # no invented under-panel data with real records


def test_store_falls_back_when_gbif_down(monkeypatch):
    def boom(*a, **k): raise OSError("offline")
    monkeypatch.setattr(gbif, "_get", boom)
    st = MonitorStore(seed="gbif", log=lambda *_: None)
    assert st.data_source == "demo" and len(st.obs) > 1000


class FakeAI(BaseHTTPRequestHandler):
    """Minimal OpenAI-compatible server, like Gemini's endpoint."""
    seen = {}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeAI.seen = {"auth": self.headers.get("Authorization"), "body": body}
        content = body["messages"][0]["content"]
        assert content[0]["image_url"]["url"].startswith("data:image/jpeg;base64,")
        ans = {"species_id": "other", "common_name": "Egyptian vulture", "scientific_name": "Neophron percnopterus",
               "kind": "fauna", "confidence": 0.94, "count": 1, "behaviour": "resting", "alternatives": [], "reasoning": "white plumage, yellow face"}
        out = json.dumps({"choices": [{"message": {"role": "assistant", "content": "```json\n" + json.dumps(ans) + "\n```"}}]}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)

    def do_GET(self):
        out = json.dumps({"data": [{"id": "models/gemini-flash-latest"}]}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)

    def log_message(self, *a): pass


def test_vision_model_end_to_end():
    srv = HTTPServer(("127.0.0.1", 0), FakeAI)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    vm = VisionModel(base_url=f"http://127.0.0.1:{srv.server_port}/v1beta/openai", model="gemini-flash-latest", api_key="k123")
    assert vm.list_models()[0]["id"].endswith("flash-latest")
    catalogue.add_species("g-2480726", "Egyptian Vulture", "Neophron percnopterus", "fauna", "EN", "Aves")
    r = vm.identify(b"\xff\xd8fake", "image/jpeg", "Gravel plain")
    srv.shutdown()
    assert FakeAI.seen["auth"] == "Bearer k123" and FakeAI.seen["body"]["model"] == "gemini-flash-latest"
    assert r.sp == "g-2480726" and r.conf == 0.94          # "other" answer matched to the known species by scientific name
