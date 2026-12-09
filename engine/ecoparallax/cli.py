"""Command line:  python -m ecoparallax <command>

  report    [--phase all|baseline|construction|operation]   text summary of everything
  identify  IMAGE --lat 23.6 --lng 53.3                        run the AI on one photo
  export    [--out exports]                                    write JSON / GeoJSON / CSV files
  serve     [--port 8000]                                      start the REST API
"""
from __future__ import annotations

import argparse
import csv
import json
import mimetypes
import os
from datetime import datetime, timezone

from .analysis import MONTHS, cell_public
from .data import PHASES
from .species import get
from .store import MonitorStore


def _d(t: int) -> str:
    return datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%d %b %Y")


def report(store: MonitorStore, phase: str) -> None:
    st = store.stats(phase)
    s = st["summary"]
    print(f"\n=== EcoParallax report: {PHASES[phase]['label']} (synthetic demo data) ===")
    print(f"Observations {s['observations']}  | verified {s['verified']}  | distinct species {s['distinct_species']}"
          f"  | identified individuals {s['identified_individuals']}  | threatened species {s['threatened_species_present']}")
    print(f"Risk cells: high {s['high_cells']}, moderate {s['moderate_cells']}, low {s['low_cells']}  (unscored = no data)")
    print("\nSpecies                          status  obs  verified  counted  indiv  population estimate")
    for x in st["species"]:
        p = x["population"]
        est = f"{p['N']} ({p['lo']}-{p['hi']})" if p["method"] else ("few re-sightings" if p.get("uniq") else "needs survey")
        print(f"  {x['common'][:31]:<31} {x['status']:<6} {x['obs']:>4} {x['verified']:>9} {x['animals_counted']:>8}"
              f" {x['unique_individuals'] or '-':>6}  {est}")
    print("\nPV layouts")
    for l in store.layouts:
        c, sc = store.conflicts(l.id, phase), store.schedule(l.id)
        cal = "".join({"restricted": "X", "caution": "~", "open": ".", "unknown": "?"}[m["level"]] for m in sc["months"])
        print(f"  {l.name} [{'built' if l.built else 'proposed'}, {c['size']}] -> {c['level'].upper()}")
        print(f"     {c['recommendation']}")
        print(f"     inside {c['inside']}, within 2 km {c['within_2km']}, breeding inside {c['breeding_inside']}, "
              f"high/mod cells {c['high_cells']}/{c['moderate_cells']}, data gaps {c['cells_without_data']}")
        print(f"     calendar J-D [{cal}]  (X no heavy works, ~ ecologist on site, . open)  best window: {sc['window']}")
    h = store.history()["phases"]
    print("\nBefore / during / after (verified obs per month)")
    for k, v in h.items():
        print(f"  {k:<13} region {v['obs_per_month']:5.1f}  impact zone {v['impact_zone_per_month']:4.1f}  species {v['richness']}  H' {v['shannon_H']:.2f}")
    u = store.panel_use()
    if u:
        t = u["total"]
        print(f"\nUnder-panel study: {t['rate_panel']:.1f} vs {t['rate_control']:.1f} detections /100 trap-nights "
              f"(index {t['shade_use_index']:.1f}x), midday activity {t['midday_share_panel']:.0%} vs {t['midday_share_control']:.0%}, "
              f"hot-month ground cooling {t['hot_month_cooling_c']:.1f} °C")
        for x in u["species"][:4]:
            print(f"  {x['common']:<30} index {x['shade_use_index']:.1f}x")
    al = store.alert_list()
    print(f"\nOpen alerts: {len(al)}")
    for a in al[:5]:
        where = "inside" if a["distance_km"] == 0 else f"{a['distance_km']} km from"
        print(f"  [{a['severity']}] {a['common']} {where} {a['layout_name']} on {_d(a['t'])}")
    print()


def export(store: MonitorStore, out: str) -> None:
    os.makedirs(out, exist_ok=True)
    obs = store.observations("all", role="authority")
    with open(os.path.join(out, "observations.json"), "w") as f:
        json.dump(obs, f, indent=1)
    with open(os.path.join(out, "observations_public.geojson"), "w") as f:  # developer view: sensitive species generalised
        json.dump({"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [o["lng"], o["lat"]]},
             "properties": {k: o[k] for k in ("id", "sp", "common", "t", "src", "conf", "status", "n", "beh")} | {"generalised": bool(o.get("location_generalised"))}}
            for o in store.observations("all", role="developer")]}, f)
    with open(os.path.join(out, "risk_cells.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["cell", "lat_center", "lng_center", "level", "score", "species", "shannon_H", "verified_obs", "habitat", "hotspot", "reasons"])
        for c in map(cell_public, store.risk("all").values()):
            w.writerow([c["key"], round(c["center"][0], 2), round(c["center"][1], 2), c["level"], c["score"], c["richness"],
                        round(c["H"], 3), c["verified_obs"], c["habitat"], c["hotspot"], "; ".join(c["reasons"])])
    summary = {"stats": store.stats("all"), "history": store.history(), "panel_study": store.panel_use(),
               "layouts": [{"conflicts": store.conflicts(l.id), "schedule": store.schedule(l.id)} for l in store.layouts],
               "alerts": store.alert_list(include_acked=True)}
    with open(os.path.join(out, "summary.json"), "w") as f:
        json.dump(summary, f, indent=1, default=str)
    print(f"Wrote {len(obs)} observations and analysis files to {out}/")


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(prog="ecoparallax", description="EcoParallax (headless engine)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("report"); p.add_argument("--phase", default="all", choices=list(PHASES))
    p = sub.add_parser("identify"); p.add_argument("image"); p.add_argument("--lat", type=float, required=True); p.add_argument("--lng", type=float, required=True)
    p = sub.add_parser("export"); p.add_argument("--out", default="exports")
    p = sub.add_parser("serve"); p.add_argument("--port", type=int, default=8000)
    a = ap.parse_args(argv)
    if a.cmd == "serve":
        import uvicorn
        uvicorn.run("ecoparallax.api:app", host="0.0.0.0", port=a.port)
        return
    store = MonitorStore(demo=True)
    if a.cmd == "report":
        report(store, a.phase)
    elif a.cmd == "export":
        export(store, a.out)
    elif a.cmd == "identify":
        with open(a.image, "rb") as f:
            img = f.read()
        res = store.identify_and_add(img, a.lat, a.lng, media_type=mimetypes.guess_type(a.image)[0] or "image/jpeg", photo_ref=a.image)
        r = res["result"]
        print(f"{store.engine.name}: {get(r['sp']).common} ({r['sp']}), confidence {r['conf']:.2f}"
              f" -> {res['observation']['status'] if res['saved'] else 'not saved'}")
        if r["reasoning"]:
            print("  " + r["reasoning"])
        if res.get("alert"):
            print(f"  ALERT [{res['alert']['severity']}] near {res['alert']['layout_name']}")


if __name__ == "__main__":
    main()
