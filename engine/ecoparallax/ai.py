"""Species recognition.

Two engines:
- VisionModel: sends the image plus the Al Dhafra species catalogue to any vision-capable AI model
  that offers an OpenAI-compatible /chat/completions endpoint (hosted or self-hosted).
  Configure it with ECOPARALLAX_VISION_URL (base URL), ECOPARALLAX_VISION_MODEL and,
  if needed, ECOPARALLAX_VISION_KEY. It uses the standard library only, with no extra packages.
- DemoClassifier: deterministic fake results so the pipeline runs offline. Clearly labelled.

A production system would put a camera-trap detector (e.g. MegaDetector) in front, plus a species
classifier fine-tuned on regional images. Keep the human verification queue either way.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
from dataclasses import dataclass, field

from . import species as catalogue

AUTO_ACCEPT = 0.90  # below this, or for unlisted species, a human reviewer must verify


@dataclass
class IdResult:
    sp: str
    conf: float
    n: int = 1
    beh: str = "unknown"
    alt: list = field(default_factory=list)
    reasoning: str = ""
    engine: str = ""

    @property
    def needs_review(self) -> bool:
        return self.conf < AUTO_ACCEPT or catalogue.get(self.sp).added


def build_prompt(habitat: str) -> str:
    lines = "\n".join(f"{s.id}: {s.common} ({s.sci}) - {s.kind}" for s in catalogue.SPECIES if not s.added)
    return f"""You are the species-identification model of a biodiversity monitoring system in Al Dhafra, Abu Dhabi, UAE (camera traps, drones, field photos). Location habitat: {habitat}.
Identify the main wild organism (animal or plant) in the attached image.
Prefer one of these catalogue ids:
{lines}
If the organism is clearly not in the catalogue, use species_id "other" and give its common and scientific name. If there is no organism, or the image is unusable, use "none".
Be calibrated: confidence is your probability (0-1) that the id is correct. Blurry, distant, night or partial views must get lower confidence.
Reply with JSON only, in exactly this shape:
{{"species_id":"...","common_name":"...","scientific_name":"...","kind":"fauna|flora","confidence":0.0,"count":1,"behaviour":"foraging|moving|resting|nesting|with young|burrow / nesting|flowering|fruiting|vegetative|unknown","alternatives":[{{"species_id":"...","confidence":0.0}}],"reasoning":"one short sentence on the visible features used"}}"""


def normalise(raw: dict, engine: str) -> IdResult:
    sid = str(raw.get("species_id") or "none").lower().strip()
    if sid == "other" or (sid not in catalogue.SP and sid != "none"):
        sid = catalogue.add_unlisted(str(raw.get("common_name") or "Unlisted species"), str(raw.get("scientific_name") or ""),
                                     str(raw.get("kind") or "fauna")).id
    clamp = lambda x: max(0.0, min(1.0, float(x or 0)))
    alts = [{"sp": a["species_id"], "conf": round(clamp(a.get("confidence")), 2)}
            for a in (raw.get("alternatives") or []) if isinstance(a, dict) and a.get("species_id") in catalogue.SP][:3]
    try:
        n = max(1, min(500, int(raw.get("count") or 1)))
    except (TypeError, ValueError):
        n = 1
    return IdResult(sp=sid, conf=round(clamp(raw.get("confidence")), 2), n=n, beh=str(raw.get("behaviour") or "unknown")[:30],
                    alt=alts, reasoning=str(raw.get("reasoning") or "")[:300], engine=engine)


class DemoClassifier:
    """Offline stand-in: deterministic from the image bytes. Results are NOT real identifications."""
    name = "Simulated (demo)"

    def identify(self, image: bytes, media_type: str = "image/jpeg", habitat: str = "") -> IdResult:
        h = int(hashlib.sha256(image).hexdigest(), 16)
        pool = [s for s in catalogue.SPECIES if not s.added]
        sp = pool[h % len(pool)]
        conf = 0.55 + ((h >> 8) % 43) / 100
        others = [s for s in pool if s.kind == sp.kind and s.id != sp.id]
        return normalise({"species_id": sp.id, "confidence": conf, "count": 1,
                          "alternatives": [{"species_id": others[h % len(others)].id, "confidence": (1 - conf) * 0.6}],
                          "reasoning": "Simulated result: no AI model connected."}, self.name)


class VisionModel:
    """Any vision model behind an OpenAI-compatible chat-completions API."""
    name = "AI vision model"

    def __init__(self, base_url: str | None = None, model: str | None = None, api_key: str | None = None, timeout: int = 60):
        self.base_url = (base_url or os.environ["ECOPARALLAX_VISION_URL"]).rstrip("/")
        self.model = model or os.environ.get("ECOPARALLAX_VISION_MODEL", "")
        self.api_key = api_key or os.environ.get("ECOPARALLAX_VISION_KEY", "")
        self.timeout = timeout

    def _post(self, payload: dict) -> dict:
        import urllib.request
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(f"{self.base_url}/chat/completions", json.dumps(payload).encode(), headers)
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read())

    def identify(self, image: bytes, media_type: str = "image/jpeg", habitat: str = "") -> IdResult:
        data_url = f"data:{media_type};base64,{base64.b64encode(image).decode()}"
        resp = self._post({"model": self.model, "max_tokens": 600, "messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": data_url}},
            {"type": "text", "text": build_prompt(habitat)},
        ]}]})
        text = resp["choices"][0]["message"]["content"]
        if isinstance(text, list):  # some servers return content parts
            text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
        m = re.search(r"\{.*\}", text, re.S)
        if not m:
            raise ValueError("Model did not return JSON")
        return normalise(json.loads(m.group(0)), self.name)


def default_engine():
    """The configured vision model if ECOPARALLAX_VISION_URL is set, else the demo classifier."""
    if os.environ.get("ECOPARALLAX_VISION_URL"):
        return VisionModel()
    return DemoClassifier()


def exif_gps_and_time(image: bytes) -> dict:
    """Read GPS (lat, lng) and DateTimeOriginal from JPEG EXIF if Pillow is installed; {} otherwise."""
    try:
        from io import BytesIO
        from PIL import Image
        ex = Image.open(BytesIO(image)).getexif()
        out = {}
        gps = ex.get_ifd(0x8825)
        if gps and 2 in gps and 4 in gps:
            dms = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
            lat, lng = dms(gps[2]), dms(gps[4])
            out["lat"] = -lat if gps.get(1) == "S" else lat
            out["lng"] = -lng if gps.get(3) == "W" else lng
        dt = ex.get_ifd(0x8769).get(0x9003)
        if dt:
            from datetime import datetime, timedelta, timezone
            local = datetime.strptime(dt, "%Y:%m:%d %H:%M:%S").replace(tzinfo=timezone(timedelta(hours=4)))  # assume UAE time
            out["t"] = int(local.timestamp() * 1000)
        return out
    except Exception:
        return {}
