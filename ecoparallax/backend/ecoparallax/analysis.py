"""Analytics: counts vs population, ecological risk grid, PV conflict checks,
breeding-season construction calendar, before/during/after history, under-panel study, alerts."""
from __future__ import annotations

import math
import time
from collections import Counter, defaultdict

from . import geo
from .data import AIR_MAX, DATA_END, PHASES, utc_ms
from .models import Layout, Observation
from .species import STATUS, get

MONTH_MS = 30.44 * 86_400_000
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _now() -> int:
    return max(int(time.time() * 1000), DATA_END)


def window(obs: list[Observation], phase: str) -> list[Observation]:
    P = PHASES[phase]
    return [o for o in obs if P["from"] <= o.t < P["to"]]


def phase_months(phase: str) -> float:
    P = PHASES[phase]
    return max(1.0, (min(P["to"], _now()) - P["from"]) / MONTH_MS)


def shannon(counts) -> float:
    counts = [c for c in counts if c]
    tot = sum(counts)
    return -sum((c / tot) * math.log(c / tot) for c in counts) if tot else 0.0


# ---------------------------------------------------------------- counting vs population

def population(verified: list[Observation], start: int, end: int) -> dict:
    """Chapman mark-resight estimate from individually identified animals in two sessions
    (first and second half of the window). Assumes a closed population."""
    with_id = [o for o in verified if o.ind]
    if not with_id:
        return {"method": None, "note": "No individually identifiable records. Use a validated survey method (distance sampling, occupancy)."}
    mid = start + (end - start) / 2
    s1 = {o.ind for o in with_id if o.t < mid}
    s2 = {o.ind for o in with_id if o.t >= mid}
    m, n1, n2 = len(s1 & s2), len(s1), len(s2)
    uniq = len({o.ind for o in with_id})
    if m < 3:
        return {"method": None, "uniq": uniq, "note": f"Only {m} re-sighted individuals between sessions: too few for an estimate."}
    N = (n1 + 1) * (n2 + 1) / (m + 1) - 1
    var = (n1 + 1) * (n2 + 1) * (n1 - m) * (n2 - m) / ((m + 1) ** 2 * (m + 2))
    se = math.sqrt(var)
    return {"method": "Chapman mark-resight", "N": round(N), "lo": max(uniq, round(N - 1.96 * se)),
            "hi": round(N + 1.96 * se), "n1": n1, "n2": n2, "m": m, "uniq": uniq}


def species_stats(obs_in_window: list[Observation], phase: str) -> list[dict]:
    """Per species: detections, verified, animals counted (can double count), unique individuals, population estimate."""
    P = PHASES[phase]
    end = min(P["to"], _now())
    by: dict[str, dict] = {}
    for o in obs_in_window:
        b = by.setdefault(o.sp, {"sp": o.sp, "obs": 0, "verified": 0, "pending": 0, "animals": 0, "inds": set(),
                                 "last": 0, "breeding": 0, "items": []})
        b["obs"] += 1
        b["verified" if o.status == "verified" else "pending"] += 1
        b["animals"] += o.n or 1
        if o.ind:
            b["inds"].add(o.ind)
        b["last"] = max(b["last"], o.t)
        if o.breeding:
            b["breeding"] += 1
        if o.status == "verified":
            b["items"].append(o)
    out = []
    for b in by.values():
        out.append({"sp": b["sp"], "common": get(b["sp"]).common, "status": get(b["sp"]).status, "obs": b["obs"],
                    "verified": b["verified"], "pending": b["pending"], "animals_counted": b["animals"],
                    "unique_individuals": len(b["inds"]), "breeding_records": b["breeding"], "last": b["last"],
                    "population": population(b["items"], P["from"], end)})
    return sorted(out, key=lambda x: -x["obs"])


def summary(obs: list[Observation], phase: str) -> dict:
    win = [o for o in window(obs, phase) if o.status != "rejected"]
    ver = [o for o in win if o.status == "verified"]
    stats = species_stats(win, phase)
    cells = risk_cells(ver)
    return {
        "phase": phase, "observations": len(win), "verified": len(ver),
        "distinct_species": len({o.sp for o in ver}),
        "identified_individuals": sum(s["unique_individuals"] for s in stats),
        "threatened_species_present": len({o.sp for o in ver if get(o.sp).threatened}),
        "high_cells": sum(1 for c in cells.values() if c["level"] == "high"),
        "moderate_cells": sum(1 for c in cells.values() if c["level"] == "moderate"),
        "low_cells": sum(1 for c in cells.values() if c["level"] == "low"),
    }


# ---------------------------------------------------------------- ecological risk grid

def risk_cells(verified: list[Observation]) -> dict[str, dict]:
    """Score ~10 km grid cells from VERIFIED records only.
    Unscored cells mean no data, which is not the same as low concern."""
    cells: dict[str, dict] = {}
    for o in verified:
        c = geo.cell_of(o.lat, o.lng)
        cell = cells.setdefault(c.key, {"cell": c, "obs": [], "sp": {}})
        cell["obs"].append(o)
        s = cell["sp"].setdefault(o.sp, {"n": 0, "last": 0, "breeding": 0})
        s["n"] += 1
        s["last"] = max(s["last"], o.t)
        if o.breeding:
            s["breeding"] += 1
    for cell in cells.values():
        score, reasons, crit_breeding = 0.0, [], False
        for sid, rec in cell["sp"].items():
            s = get(sid)
            S = STATUS[s.status]
            if S["threatened"] or s.status == "NT":
                score += S["w"]
                reasons.append(f"{s.common} ({s.status}) recorded x{rec['n']}")
            elif s.national:
                score += 1.5
                reasons.append(f"Nationally protected: {s.common}")
            if rec["breeding"] and s.kind == "fauna" and (S["threatened"] or s.national):
                score += 4
                reasons.append(f"Breeding / nesting activity: {s.common}")
                if s.status in ("EN", "CR"):
                    crit_breeding = True
        H = shannon([r["n"] for r in cell["sp"].values()])
        if H >= 1.2:
            score += 2
            reasons.append(f"High species diversity (H' = {H:.2f})")
        elif H >= 0.7:
            score += 1
            reasons.append(f"Moderate species diversity (H' = {H:.2f})")
        if not reasons:
            reasons.append("Only common species verified; no breeding of protected species")
        c = cell["cell"]
        cell.update({
            "key": c.key, "center": c.center, "bounds": [c.s, c.w, c.n, c.e], "score": round(score, 1), "H": H,
            "richness": len(cell["sp"]), "level": "high" if crit_breeding or score >= 8 else "moderate" if score >= 4 else "low",
            "reasons": reasons, "habitat": geo.habitat_at(*c.center), "last": max(o.t for o in cell["obs"]), "hotspot": False,
        })
    ranked = sorted([c for c in cells.values() if c["richness"] >= 4], key=lambda c: -c["H"])
    for c in ranked[:max(1, math.ceil(len(ranked) * 0.1))]:
        c["hotspot"] = True
    return cells


def cell_public(c: dict) -> dict:
    """JSON-friendly view of a risk cell."""
    return {k: c[k] for k in ("key", "center", "bounds", "level", "score", "H", "richness", "reasons", "habitat", "last", "hotspot")} | {
        "verified_obs": len(c["obs"]),
        "species": [{"sp": sid, "common": get(sid).common, "status": get(sid).status, **rec} for sid, rec in c["sp"].items()],
    }


# ---------------------------------------------------------------- PV conflict analysis

def conflicts(layout: Layout, verified: list[Observation], cells: dict[str, dict]) -> dict:
    inside, near = [], []
    for o in verified:
        if o.micro:  # under-panel study records describe operation, not siting conflicts
            continue
        d = geo.dist_to_footprint(layout, (o.lat, o.lng))
        if d == 0:
            inside.append(o)
        elif d <= 2:
            near.append(o)
    concern = lambda arr: [o for o in arr if get(o.sp).concern]
    group = lambda arr: Counter(o.sp for o in arr).most_common()
    touched = [c for c in cells.values() if geo.cell_touches(layout, c["cell"])]
    touched_keys = {c["key"] for c in touched}
    high = sum(1 for c in touched if c["level"] == "high")
    mod = sum(1 for c in touched if c["level"] == "moderate")
    neighbours = set()
    for c in touched:
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                k = f"{c['cell'].i + a}:{c['cell'].j + b}"
                if k not in touched_keys and k in cells and cells[k]["level"] != "low":
                    neighbours.add(k)
    breeding_inside = [o for o in concern(inside) if o.breeding]
    lats, lngs = [p[0] for p in layout.coords], [p[1] for p in layout.coords]
    c0, c1 = geo.cell_of(min(lats), min(lngs)), geo.cell_of(max(lats), max(lngs))
    under = gaps = 0
    for i in range(c0.i, c1.i + 1):
        for j in range(c0.j, c1.j + 1):
            c = geo.Cell(i, j)
            if geo.cell_touches(layout, c):
                under += 1
                gaps += c.key not in cells
    if under and gaps == under and not inside and not near:
        level, rec = "unknown", ("Data gap: no verified survey records here. Commission a baseline survey (at least one "
                                 "full year) before any decision. Absence of records is not absence of species.")
    elif high or breeding_inside:
        level, rec = "high", "Avoid or redesign: move the footprint out of high-concern cells and away from breeding sites."
    elif mod or concern(inside) or concern(near):
        level, rec = "moderate", ("Modify with mitigation: seasonal work windows, wildlife corridors, pre-construction "
                                  "clearance survey and translocation plan.")
    else:
        level, rec = "low", "Proceed with standard monitoring and adaptive management."
    size = (f"{geo.length_km(layout.coords):.1f} km (+/-{layout.buffer_km or 0.5} km corridor)" if layout.type == "line"
            else f"{geo.area_km2(layout.coords):.1f} km2")
    return {
        "layout": layout.id, "name": layout.name, "size": size, "level": level, "recommendation": rec,
        "inside": len(inside), "within_2km": len(near),
        "concern_inside": group(concern(inside)), "concern_within_2km": group(concern(near)),
        "breeding_inside": len(breeding_inside), "high_cells": high, "moderate_cells": mod,
        "cells_under_footprint": under, "cells_without_data": gaps, "adjacent_concern_cells": len(neighbours),
    }


# ---------------------------------------------------------------- breeding-season scheduler

def schedule(layout: Layout, verified_all: list[Observation]) -> dict:
    """12-month construction calendar from breeding seasons of concern species within 2 km.
    restricted = EN/CR breeding, or breeding actually recorded at this site; caution = other breeding seasons."""
    present: dict[str, dict] = {}
    nearby = 0
    for o in verified_all:
        if geo.dist_to_footprint(layout, (o.lat, o.lng)) > 2:
            continue
        nearby += 1
        sp = get(o.sp)
        if sp.kind != "fauna" or not sp.concern or not sp.breed:
            continue
        p = present.setdefault(o.sp, {"sp": o.sp, "n": 0, "breeding_seen": 0})
        p["n"] += 1
        p["breeding_seen"] += o.breeding
    species = [p for p in present.values() if p["n"] >= 2]
    months = []
    for i, name in enumerate(MONTHS):
        m, hard, soft = i + 1, [], []
        for p in species:
            sp = get(p["sp"])
            if m in sp.breed:
                (hard if sp.status in ("EN", "CR") or p["breeding_seen"] else soft).append(sp.common)
        months.append({"month": name, "level": "restricted" if hard else "caution" if soft else "open", "restricted_by": hard, "caution_for": soft})
    if not nearby:
        for x in months:
            x["level"] = "unknown"
        return {"layout": layout.id, "species": species, "months": months,
                "window": "Unknown: no survey data. Run a full-year baseline first.", "window_kind": "none"}

    def best(levels):
        run = (-1, 0)
        for st in range(12):
            n = 0
            while n < 12 and months[(st + n) % 12]["level"] in levels:
                n += 1
            if n > run[1]:
                run = (st, n)
        return run

    (st, n), kind = best({"open"}), "open"
    if not n:
        (st, n), kind = best({"open", "caution"}), "caution"
    label = ("Year-round" if n == 12 else f"{MONTHS[st]} - {MONTHS[(st + n - 1) % 12]} ({n} month{'s' if n > 1 else ''})" if n
             else "No clear window: phase works by zone")
    return {"layout": layout.id, "species": species, "months": months, "window": label, "window_kind": kind if n else "none",
            "note": "UAE summer midday work break (12:30-15:00, mid-June to mid-September) applies on top of this."}


# ---------------------------------------------------------------- before / during / after

def history(obs: list[Observation], layouts: list[Layout]) -> dict:
    """Verified records per month in each phase, inside vs outside a 2 km impact zone around built layouts."""
    # under-panel study records use a separate, targeted survey design, so they are excluded here
    v = [o for o in obs if o.status == "verified" and not o.micro]
    built = [l for l in layouts if l.built]
    zone = lambda o: any(geo.dist_to_footprint(l, (o.lat, o.lng)) <= 2 for l in built)
    out = {"phases": {}, "species": defaultdict(dict)}
    for ph in ("baseline", "construction", "operation"):
        w, months = window(v, ph), phase_months(ph)
        in_z = [o for o in w if zone(o)]
        counts = Counter(o.sp for o in w)
        out["phases"][ph] = {
            "months": round(months, 2), "obs_per_month": len(w) / months, "impact_zone_per_month": len(in_z) / months,
            "elsewhere_per_month": (len(w) - len(in_z)) / months, "richness": len(counts),
            "richness_impact_zone": len({o.sp for o in in_z}), "shannon_H": shannon(counts.values()),
        }
        for sp, n in counts.items():
            out["species"][sp][ph] = n / months
    out["species"] = dict(out["species"])
    return out


# ---------------------------------------------------------------- under-panel habitat study

def panel_use(obs: list[Observation], traps: list[dict]) -> dict | None:
    pts = [t for t in traps if t.get("micro")]
    if not pts:
        return None
    end = _now()
    tn = {m: sum(max(0, (end - t["start"]) / 86_400_000) for t in pts if t["micro"] == m) for m in ("panel", "control")}
    rec = [o for o in obs if o.micro and o.status == "verified"]
    local_hour = lambda o: (o.t // 3_600_000 + 4) % 24  # UAE = UTC+4
    mid = lambda o: 11 <= local_hour(o) <= 16
    by: dict[str, dict] = {}
    for o in rec:
        b = by.setdefault(o.sp, {"sp": o.sp, "panel": 0, "control": 0, "mid_panel": 0, "mid_control": 0})
        b[o.micro] += 1
        if mid(o):
            b["mid_" + o.micro] += 1
    species = []
    for b in by.values():
        rp, rc = b["panel"] / tn["panel"] * 100, b["control"] / tn["control"] * 100
        species.append(b | {"common": get(b["sp"]).common, "rate_panel": rp, "rate_control": rc,
                            "shade_use_index": rp / rc if rc else None,
                            "midday_share_panel": b["mid_panel"] / b["panel"] if b["panel"] else 0,
                            "midday_share_control": b["mid_control"] / b["control"] if b["control"] else 0})
    species.sort(key=lambda s: -(s["shade_use_index"] or 0))
    P = [o for o in rec if o.micro == "panel"]
    C = [o for o in rec if o.micro == "control"]
    months = []
    m = 1
    while utc_ms(2026, m) <= end and m <= 24:
        a, b = utc_ms(2026, m), utc_ms(2026, m + 1)
        in_m = [o for o in rec if a <= o.t < b]
        md = [o for o in in_m if mid(o)]
        avg = lambda arr: sum(o.temp for o in arr) / len(arr) if arr else None
        months.append({"month_start": a, "panel": sum(o.micro == "panel" for o in in_m), "control": sum(o.micro == "control" for o in in_m),
                       "midday_temp_panel": avg([o for o in md if o.micro == "panel"]),
                       "midday_temp_control": avg([o for o in md if o.micro == "control"]),
                       "air_max": AIR_MAX[(m - 1) % 12]})
        m += 1
    both = [x for x in months if x["midday_temp_panel"] is not None and x["midday_temp_control"] is not None]
    hot = [x for x in both if x["air_max"] >= 40]
    return {
        "trap_nights": tn, "traps": {"panel": sum(t["micro"] == "panel" for t in pts), "control": sum(t["micro"] == "control" for t in pts)},
        "total": {"panel": len(P), "control": len(C), "rate_panel": len(P) / tn["panel"] * 100, "rate_control": len(C) / tn["control"] * 100,
                  "shade_use_index": (len(P) / tn["panel"]) / (len(C) / tn["control"]) if C else None,
                  "midday_share_panel": sum(map(mid, P)) / max(1, len(P)), "midday_share_control": sum(map(mid, C)) / max(1, len(C)),
                  "mean_midday_cooling_c": sum(x["midday_temp_control"] - x["midday_temp_panel"] for x in both) / len(both) if both else None,
                  "hot_month_cooling_c": sum(x["midday_temp_control"] - x["midday_temp_panel"] for x in hot) / len(hot) if hot else None},
        "species": species, "months": months,
    }


# ---------------------------------------------------------------- alerts

def alert_for(o: Observation, layouts: list[Layout]) -> dict | None:
    """Species of concern inside a layout (high) or within 2 km (medium); breeding fauna escalates to critical."""
    sp = get(o.sp)
    if not sp.concern or o.status == "rejected" or o.micro:
        return None
    best = None
    for L in layouts:
        d = geo.dist_to_footprint(L, (o.lat, o.lng))
        if d <= 2 and (best is None or d < best[1]):
            best = (L, d)
    if not best:
        return None
    sev = "high" if best[1] == 0 else "medium"
    if o.breeding and sp.kind == "fauna":
        sev = "critical"
    return {"id": f"AL-{o.id}", "obs": o.id, "sp": o.sp, "common": sp.common, "layout": best[0].id, "layout_name": best[0].name,
            "distance_km": round(best[1], 2), "severity": sev, "t": o.t, "unverified": o.status != "verified", "ack": False}
