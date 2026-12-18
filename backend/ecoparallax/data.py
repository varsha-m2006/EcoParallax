"""Synthetic demo data: camera traps, observations (Jan 2024 to Nov 2026) and PV layouts.

Everything here is invented demo data, loaded only into an empty database. It is seeded, so it is the same on every
run. Replace `generate()` with a loader for real camera-trap, drone and field records.
"""
from __future__ import annotations

import calendar
import math
import random
import time
from datetime import datetime, timezone

from . import geo
from .models import BREEDING, Layout, Observation
from .species import SP, SPECIES

DAY = 86_400_000
HOUR = 3_600_000


def utc_ms(y: int, m: int, d: int = 1, h: int = 0) -> int:
    """UTC timestamp in ms; month is 1-12 and may overflow into the next year."""
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return int(datetime(y, m, d, h, tzinfo=timezone.utc).timestamp() * 1000)


START = utc_ms(2024, 1)
DATA_END = utc_ms(2026, 11, 30, 23)
PHASES = {
    "all": {"label": "All data", "from": 0, "to": math.inf},
    "baseline": {"label": "Baseline 2024 (pre-construction)", "from": utc_ms(2024, 1), "to": utc_ms(2025, 1)},
    "construction": {"label": "Construction 2025", "from": utc_ms(2025, 1), "to": utc_ms(2026, 1)},
    "operation": {"label": "Operation 2026", "from": utc_ms(2026, 1), "to": math.inf},
}

DEMO_LAYOUTS = [
    Layout("blockA", "PV Block A (Ghayathi South)", "polygon", [(23.795, 52.895), (23.795, 52.965), (23.750, 52.965), (23.750, 52.895)], built=True),
    Layout("blockB", "PV Block B (Madinat Zayed SW)", "polygon", [(23.565, 53.615), (23.565, 53.685), (23.520, 53.685), (23.520, 53.615)], built=True),
    Layout("roadB", "Access road to Block B", "line", [(23.69, 53.70), (23.63, 53.67), (23.565, 53.65)], built=True, buffer_km=0.5),
    Layout("blockC", "PV Block C (proposed, Tarif South)", "polygon", [(23.935, 53.575), (23.935, 53.645), (23.890, 53.645), (23.890, 53.575)], built=False),
]

# Under-panel study
PANEL_START = utc_ms(2026, 1)
AIR_MAX = [24, 26, 30, 36, 41, 43, 44, 44, 41, 37, 31, 26]  # approx. daily max air temp (°C) by month
PANEL_SPECIES = {  # detections per trap per month: (under panels, open-ground control)
    "hare": (1.2, 0.8), "redfox": (0.6, 0.4), "ruppell": (0.4, 0.4), "dhub": (0.8, 0.5),
    "hooplark": (0.8, 1.0), "courser": (0.3, 0.6), "monitor": (0.2, 0.15),
}
SUMMER = (5, 6, 7, 8, 9)


class Mulberry32:
    """Small seeded PRNG (same algorithm as the web app)."""
    M = 0xFFFFFFFF

    def __init__(self, seed: int):
        self.a = seed & self.M

    @staticmethod
    def _imul(a: int, b: int) -> int:
        return (a & 0xFFFFFFFF) * (b & 0xFFFFFFFF) & 0xFFFFFFFF

    def __call__(self) -> float:
        M = self.M
        self.a = (self.a + 0x6D2B79F5) & M
        a = self.a
        t = self._imul(a ^ (a >> 15), 1 | a)
        t = ((t + self._imul(t ^ (t >> 7), 61 | t)) & M) ^ t
        return ((t ^ (t >> 14)) & M) / 4294967296


def _gauss(r) -> float:
    return math.sqrt(-2 * math.log(r() or 1e-9)) * math.cos(2 * math.pi * r())


def _poisson(r, lam: float) -> int:
    L, k, p = math.exp(-lam), 0, 1.0
    while True:
        k += 1
        p *= r()
        if p <= L:
            return k - 1


def _pick(r, seq):
    return seq[int(r() * len(seq))]


def _point_near(r, c) -> tuple[float, float]:
    for _ in range(20):
        lat = c[0] + _gauss(r) * c[2]
        lng = c[1] + _gauss(r) * c[2] / math.cos(math.radians(c[0]))
        if geo.in_region(lat, lng):
            return lat, lng
    return c[0], c[1]


def _behaviour(r, sp, month: int) -> str:
    if sp.breed and month in sp.breed and r() < 0.3:
        if sp.kind == "flora":
            return "flowering"
        return {"Bird": "nesting", "Reptile": "burrow / nesting"}.get(sp.group, "with young")
    if sp.kind == "flora":
        return _pick(r, ["vegetative", "vegetative", "fruiting", "dormant"])
    return _pick(r, ["foraging", "moving", "resting", "foraging"])


def _alternatives(r, sp, conf: float) -> list:
    pool = [s for s in SPECIES if s.kind == sp.kind and s.id != sp.id and not s.added]
    a = _pick(r, pool)
    b = _pick(r, [s for s in pool if s.id != a.id])
    rest = 1 - conf
    return [{"sp": a.id, "conf": round(rest * 0.65, 2)}, {"sp": b.id, "conf": round(rest * 0.25, 2)}]


def make_traps() -> list[dict]:
    r = Mulberry32(7)
    traps = []
    for s in SPECIES:
        if s.kind != "fauna":
            continue
        for ci, c in enumerate(s.centers):
            traps.append({"id": f"CT-{len(traps) + 1:02d}", "lat": c[0] + (r() - 0.5) * 0.02,
                          "lng": c[1] + (r() - 0.5) * 0.02, "sp": s.id, "ci": ci})
    return traps


def generate(layouts: list[Layout] | None = None) -> tuple[list[Observation], list[dict]]:
    """Seeded synthetic survey data including a simulated construction impact on built layouts."""
    layouts = layouts if layouts is not None else DEMO_LAYOUTS
    r = Mulberry32(20241)
    obs: list[Observation] = []
    traps = make_traps()
    built = [l for l in layouts if l.built]

    def impacted(p):
        return any(geo.dist_to_footprint(l, p) <= 1 for l in built)

    seq = 0
    y, m = 2024, 1
    while utc_ms(y, m) <= DATA_END:
        m_start, m_days = utc_ms(y, m), calendar.monthrange(y, m)[1]
        for sp in SPECIES:
            if sp.added or (sp.months and m not in sp.months):
                continue
            for _ in range(_poisson(r, sp.rate)):
                ci = int(r() * len(sp.centers))
                c = sp.centers[ci]
                t = min(m_start + r() * m_days * DAY, DATA_END)
                trap = None
                sr = r()
                if sp.kind == "fauna" and sr < 0.55:
                    trap = next(tp for tp in traps if tp["sp"] == sp.id and tp["ci"] == ci)
                    src, p = "camera", (trap["lat"], trap["lng"])
                elif sr < (0.75 if sp.kind == "fauna" else 0.5):
                    src, p = "drone", _point_near(r, c)
                else:
                    src, p = "field", _point_near(r, c)
                if impacted(p):  # simulated construction impact
                    if t >= PHASES["operation"]["from"]:
                        keep = 0.45 if sp.kind == "fauna" else 0.15
                    elif t >= PHASES["construction"]["from"]:
                        keep = 0.2 if sp.kind == "fauna" else 0.1
                    else:
                        keep = 1
                    if r() > keep:
                        continue
                conf = 0.9 + r() * 0.1 if src == "field" else (0.6 if src == "camera" else 0.55) + r() * 0.42
                if src == "field":
                    status, method = "verified", "Field expert ID"
                elif conf >= 0.9:
                    status, method = "verified", "AI auto-accepted (>= 0.90)"
                elif t > DATA_END - 45 * DAY:
                    status, method = "pending", "Awaiting reviewer"
                elif r() < 0.1:
                    status, method = "rejected", "Reviewer rejected"
                else:
                    status, method = "verified", "Reviewer confirmed"
                ind = None
                if sp.indiv and r() < (0.3 if src == "field" else 0.55):
                    per = math.ceil(sp.pool / len(sp.centers))
                    idx = ci * per + int(r() * per)
                    ind = f"{sp.id[:3].upper()}-{min(idx, sp.pool - 1) + 1:03d}"
                grp = 1 + int(r() * sp.max_group) if sp.kind == "flora" else 1 + int(r() * r() * sp.max_group)
                seq += 1
                obs.append(Observation(
                    id=f"OB-{seq:05d}", sp=sp.id, lat=round(p[0], 5), lng=round(p[1], 5), t=int(round(t)),
                    src=src, trap=trap and trap["id"], conf=round(conf, 2), status=status, method=method, ind=ind,
                    beh=_behaviour(r, sp, m), n=grp, alt=[] if src == "field" else _alternatives(r, sp, conf)))
        m += 1
        if m > 12:
            y, m = y + 1, 1
    _gen_panel(Mulberry32(5150), obs, traps, layouts)
    obs.sort(key=lambda o: o.t)
    return obs, traps


def _gen_panel(r, obs: list[Observation], traps: list[dict], layouts: list[Layout]) -> None:
    """Paired camera traps: 3 under panel rows per built block, 3 open-ground controls 2.5-4 km away."""
    seq = 0
    for bi, L in enumerate([l for l in layouts if l.built and l.type == "polygon"]):
        lat = sum(p[0] for p in L.coords) / len(L.coords)
        lng = sum(p[1] for p in L.coords) / len(L.coords)
        for k in range(3):
            traps.append({"id": f"PT-{bi + 1}{k + 1}", "lat": round(lat + (k - 1) * 0.012, 5), "lng": round(lng + (k - 1) * 0.015, 5),
                          "micro": "panel", "block": L.id, "start": PANEL_START})
            ang, d = (k / 3) * 2 * math.pi + bi, 0.03 + r() * 0.012
            traps.append({"id": f"CT-{bi + 1}{k + 1}C", "lat": round(lat + math.sin(ang) * d, 5),
                          "lng": round(lng + math.cos(ang) * d * 1.1, 5), "micro": "control", "block": L.id, "start": PANEL_START})
    for tp in [t for t in traps if t.get("micro")]:
        m = 1
        while utc_ms(2026, m) <= DATA_END:
            m_start, m_days, summer = utc_ms(2026, m), calendar.monthrange(2026, m)[1], m in SUMMER
            for sid, (rp, rc) in PANEL_SPECIES.items():
                sp = SP[sid]
                if sp.months and m not in sp.months:
                    continue
                lam = rp * (1.6 if summer else 1) if tp["micro"] == "panel" else rc * (0.7 if summer else 1)
                for _ in range(_poisson(r, lam)):
                    mid_share = (0.5 if summer else 0.25) if tp["micro"] == "panel" else (0.1 if summer else 0.25)
                    hour = 11 + int(r() * 5) if r() < mid_share else _pick(r, [0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23])
                    # hour is UAE local time (UTC+4)
                    t = min(m_start + int(r() * m_days) * DAY + (hour - 4) * HOUR + int(r() * HOUR), DATA_END)
                    heat = 1 if 11 <= hour <= 16 else 0.6 if 8 <= hour <= 18 else 0.1
                    air = AIR_MAX[m - 1]
                    ground = air - 3 + heat * 2 + (r() - 0.5) * 3 if tp["micro"] == "panel" else air - 8 + heat * 24 + (r() - 0.5) * 4
                    conf = round(0.62 + r() * 0.37, 2)
                    recent = t >= DATA_END - 45 * DAY
                    status = "pending" if conf < 0.75 and recent else "verified"
                    method = "AI auto-accepted (>= 0.90)" if conf >= 0.9 else "Awaiting reviewer" if status == "pending" else "Reviewer confirmed"
                    seq += 1
                    obs.append(Observation(
                        id=f"PN-{seq:05d}", sp=sid, lat=tp["lat"], lng=tp["lng"], t=t, src="camera", trap=tp["id"], conf=conf,
                        status=status, method=method,
                        beh="resting in shade" if 11 <= hour <= 16 and tp["micro"] == "panel" else _pick(r, ["foraging", "moving", "resting"]),
                        n=1, alt=_alternatives(r, sp, conf), micro=tp["micro"], temp=round(ground, 1)))
            m += 1


def gen_live(layouts: list[Layout], rng: random.Random | None = None) -> Observation:
    """One simulated live detection; about a third land near a PV layout to exercise alerts."""
    rng = rng or random.Random()
    r = rng.random
    month = datetime.now(timezone.utc).month
    if layouts and r() < 0.35:
        L = _pick(r, layouts)
        if L.type == "line":
            i, u = int(r() * (len(L.coords) - 1)), r()
            a, b = L.coords[i], L.coords[i + 1]
            base = (a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]))
        else:
            base = (sum(p[0] for p in L.coords) / len(L.coords), sum(p[1] for p in L.coords) / len(L.coords))
        p = _point_near(r, (base[0], base[1], 0.03))
        sp = SP[_pick(r, ["houbara", "dhub", "gazelle", "vulture", "hare", "redfox", "ghaf"])]
    else:
        avail = [s for s in SPECIES if not s.added and (not s.months or month in s.months)]
        u = r() * sum(s.rate for s in avail)
        sp = avail[0]
        for s in avail:
            u -= s.rate
            if u < 0:
                sp = s
                break
        p = _point_near(r, _pick(r, sp.centers))
    src = "drone" if sp.kind == "flora" else ("camera" if r() < 0.6 else "drone")
    conf = round(0.55 + r() * 0.44, 2)
    return Observation(
        id=f"LV-{int(time.time() * 1000):x}{int(r() * 1e4)}", sp=sp.id, lat=round(p[0], 5), lng=round(p[1], 5),
        t=int(time.time() * 1000), src=src, conf=conf, status="verified" if conf >= 0.9 else "pending",
        method="Simulated demo feed, AI auto-accepted (>= 0.90)" if conf >= 0.9 else "Simulated demo feed, awaiting reviewer",
        beh=_behaviour(r, sp, month), alt=_alternatives(r, sp, conf))


__all__ = ["START", "DATA_END", "PHASES", "DEMO_LAYOUTS", "BREEDING", "generate", "gen_live", "make_traps", "utc_ms"]
