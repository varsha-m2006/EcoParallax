"""Species recognition.

Two engines:
- VisionModel: sends the image plus the Al Dhafra species list to any vision-capable AI model
  that offers an OpenAI-compatible /chat/completions endpoint, e.g. Google Gemini
  (https://generativelanguage.googleapis.com/v1beta/openai/, free tier with an AI Studio key),
  or a self-hosted model. Configure it in backend/.env (see .env.example):
  ECOPARALLAX_VISION_URL, ECOPARALLAX_VISION_MODEL, ECOPARALLAX_VISION_KEY.
  Standard library only, no extra packages.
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

    def __init__(self, base_url: str | None = None, model: str | None = None, api_key: str | None = None, timeout: int = 90,
                 retry_wait: float = 3.0):
        self.base_url = (base_url or os.environ["ECOPARALLAX_VISION_URL"]).rstrip("/")
        self.model = model or os.environ.get("ECOPARALLAX_VISION_MODEL", "")
        self.api_key = api_key or os.environ.get("ECOPARALLAX_VISION_KEY", "")
        self.reasoning = os.environ.get("ECOPARALLAX_VISION_REASONING", "low")
        self.timeout = timeout
        self.retry_wait = retry_wait
        self._fb = None
        self.name = f"AI vision model ({self.model})" if self.model else "AI vision model"

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json", "User-Agent": "EcoParallax/1.0"}
        if self.api_key:
            h["Authorization"] = f"Bearer {self.api_key}"
        return h

    def _post(self, payload: dict) -> dict:
        import urllib.error
        import urllib.request
        req = urllib.request.Request(f"{self.base_url}/chat/completions", json.dumps(payload).encode(), self._headers())
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            raise RuntimeError(f"HTTP {e.code}: {detail}") from None
        except (TimeoutError, urllib.error.URLError) as e:
            raise RuntimeError(f"connection problem: {e} (timed out or unreachable)") from None

    def list_models(self) -> list[dict]:
        import urllib.request
        req = urllib.request.Request(f"{self.base_url}/models", headers=self._headers())
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read()).get("data", [])

    # errors worth retrying or switching model for: overload, rate limits, server errors, timeouts
    TRANSIENT = ("429", "500", "502", "503", "504", "overload", "high demand", "unavailable", "timed out", "timeout",
                 "resource_exhausted", "temporarily", "try again")
    SKIP = ("image", "tts", "audio", "live", "embedding", "native", "thinking-exp", "learnlm")

    @staticmethod
    def _version(model_id: str) -> float:
        m = re.search(r"(\d+(?:\.\d+)?)", model_id)
        return float(m.group(1)) if m else 99.0  # "-latest" aliases have no number: treat as newest

    def _fallbacks(self) -> list[str]:
        """Other fast models this key can use (from the provider's model list): newest first, full before lite,
        stable before preview. Older generations (below 2.5) are skipped because providers retire them."""
        env = [m.strip() for m in os.environ.get("ECOPARALLAX_VISION_FALLBACK_MODELS", "").split(",") if m.strip()]
        if env:
            return [m for m in env if m != self.model]
        if getattr(self, "_fb", None) is None:
            try:
                ids = [str(m.get("id", "")).replace("models/", "") for m in self.list_models()]
            except Exception:
                ids = []
            flash = [i for i in ids if "flash" in i and not any(k in i for k in self.SKIP) and i != self.model
                     and self._version(i) >= 2.5]
            flash.sort(key=lambda i: (-self._version(i), "lite" in i, "preview" in i or "exp" in i, len(i)))
            self._fb = flash[:4]
        return self._fb

    def _ask(self, model: str, data_url: str, habitat: str) -> dict:
        payload = {"model": model, "max_tokens": 2048, "messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": data_url}},
            {"type": "text", "text": build_prompt(habitat)},
        ]}]}
        if self.reasoning and self.reasoning != "none":
            payload["reasoning_effort"] = self.reasoning
        try:
            return self._post(payload)
        except RuntimeError as e:
            if "reasoning" in str(e).lower() and "reasoning_effort" in payload:  # model without reasoning control
                payload.pop("reasoning_effort")
                return self._post(payload)
            raise

    def identify(self, image: bytes, media_type: str = "image/jpeg", habitat: str = "") -> IdResult:
        import time
        data_url = f"data:{media_type};base64,{base64.b64encode(image).decode()}"
        models, tried, last = [self.model], [], None
        i = 0
        while i < len(models) and i < 6:
            model = models[i]
            tried.append(model)
            for attempt in range(2 if i == 0 else 1):
                try:
                    resp = self._ask(model, data_url, habitat)
                    text = resp["choices"][0]["message"].get("content") or ""
                    if isinstance(text, list):  # some servers return content parts
                        text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
                    m = re.search(r"\{.*\}", text, re.S)
                    if not m:
                        raise RuntimeError("the model did not return a JSON answer (try again)")
                    return normalise(json.loads(m.group(0)), f"AI vision model ({model})")
                except Exception as e:  # noqa: BLE001 - decide below what to do next
                    last = e
                    msg = str(e).lower()
                    # the provider names a replacement model ("please use models/gemini-..."): try it next
                    for sug in re.findall(r"models/([a-z0-9][\w.\-]*[a-z0-9])", str(e), re.I):
                        if sug not in models and "flash" in sug.lower():
                            models.insert(i + 1, sug)
                    if any(k in msg for k in ("404", "not found", "no longer available", "not supported", "deprecated")):
                        break  # this model can't be used: move on to the next one
                    if not any(k in msg for k in self.TRANSIENT) and "json answer" not in msg:
                        raise
                    if attempt == 0 and i == 0:
                        time.sleep(self.retry_wait)
            if i == 0:
                models += [m for m in self._fallbacks() if m not in models]
            i += 1
        raise RuntimeError(f"no AI model answered ({last}). Tried: {', '.join(tried)}. Wait a minute and try again.")


def default_engine():
    """The configured vision model if ECOPARALLAX_VISION_URL is set, else the demo classifier."""
    key = os.environ.get("ECOPARALLAX_VISION_KEY", "")
    if os.environ.get("ECOPARALLAX_VISION_URL") and "paste-your-key" not in key:
        if key or "googleapis.com" not in os.environ["ECOPARALLAX_VISION_URL"]:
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
