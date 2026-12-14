"""Species catalogue for Al Dhafra.

Conservation statuses are IUCN Red List categories as commonly reported. Verify them
against the current IUCN Red List and EAD (Environment Agency - Abu Dhabi) lists
before real-world use.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

STATUS = {
    "CR": {"label": "Critically Endangered", "w": 5, "threatened": True},
    "EN": {"label": "Endangered", "w": 4, "threatened": True},
    "VU": {"label": "Vulnerable", "w": 3, "threatened": True},
    "NT": {"label": "Near Threatened", "w": 2, "threatened": False},
    "LC": {"label": "Least Concern", "w": 0, "threatened": False},
    "NE": {"label": "Not Evaluated", "w": 0, "threatened": False},
}


@dataclass
class Species:
    id: str
    common: str
    sci: str
    kind: str                     # "fauna" | "flora"
    group: str
    status: str                   # key of STATUS
    national: bool = False        # nationally protected / priority species
    indiv: bool = False           # individuals identifiable (tags, markings)
    pool: int = 0                 # demo: number of identifiable individuals
    max_group: int = 1
    rate: float = 0.0             # demo: expected detections per month
    months: Optional[list] = None  # months present / detectable (None = all year)
    breed: list = field(default_factory=list)   # breeding / flowering months
    centers: list = field(default_factory=list)  # demo home ranges [lat, lng, spread_deg]
    added: bool = False           # added at runtime (e.g. AI found an unlisted species)

    @property
    def status_info(self) -> dict:
        return STATUS[self.status]

    @property
    def threatened(self) -> bool:
        return STATUS[self.status]["threatened"]

    @property
    def sensitive(self) -> bool:
        """Exact location is generalised for non-authority users (anti-poaching)."""
        return self.kind == "fauna" and (self.threatened or self.national)

    @property
    def concern(self) -> bool:
        """Of conservation concern: drives risk scoring and alerts."""
        return self.threatened or self.status == "NT" or self.national

    def to_dict(self) -> dict:
        return {
            "id": self.id, "common": self.common, "sci": self.sci, "kind": self.kind, "group": self.group,
            "status": self.status, "status_label": STATUS[self.status]["label"], "national": self.national,
            "breed_months": self.breed, "sensitive": self.sensitive, "concern": self.concern,
        }


S = Species
SPECIES: list[Species] = [
    S("oryx", "Arabian oryx", "Oryx leucoryx", "fauna", "Mammal", "VU", True, True, 30, 8, 4, None, [1, 2, 3, 10, 11, 12], [[23.55, 53.95, .06], [23.30, 54.15, .06]]),
    S("gazelle", "Arabian sand gazelle", "Gazella marica", "fauna", "Mammal", "VU", True, False, 0, 4, 3, None, [2, 3, 4], [[23.45, 52.62, .07], [23.62, 53.30, .06], [23.25, 52.95, .06]]),
    S("houbara", "Asian houbara bustard", "Chlamydotis macqueenii", "fauna", "Bird", "VU", True, True, 22, 2, 3.5, None, [2, 3, 4, 5], [[23.77, 52.93, .05], [23.60, 53.05, .06], [23.40, 52.35, .07]]),
    S("vulture", "Lappet-faced vulture", "Torgos tracheliotos", "fauna", "Bird", "EN", True, True, 8, 2, 1.2, None, [11, 12, 1, 2, 3, 4], [[23.33, 53.22, .04], [23.58, 53.55, .08]]),
    S("eagle", "Steppe eagle", "Aquila nipalensis", "fauna", "Bird", "EN", False, False, 0, 1, 0.8, [11, 12, 1, 2, 3], [], [[23.85, 52.60, .08], [23.65, 53.85, .08]]),
    S("dhub", "Egyptian spiny-tailed lizard", "Uromastyx aegyptia", "fauna", "Reptile", "VU", True, False, 0, 1, 3, [3, 4, 5, 6, 7, 8, 9, 10], [3, 4, 5, 6], [[23.54, 53.65, .03], [23.70, 53.40, .04], [23.80, 52.70, .04]]),
    S("sandcat", "Sand cat", "Felis margarita", "fauna", "Mammal", "LC", True, False, 0, 1, 0.8, None, [3, 4, 5], [[23.00, 53.10, .07], [22.85, 53.70, .08]]),
    S("ruppell", "Rüppell's fox", "Vulpes rueppellii", "fauna", "Mammal", "LC", False, False, 0, 2, 2, None, [3, 4], [[23.20, 52.80, .08], [23.45, 53.40, .08], [22.90, 54.00, .08]]),
    S("redfox", "Arabian red fox", "Vulpes vulpes arabica", "fauna", "Mammal", "LC", False, False, 0, 2, 2.5, None, [3, 4], [[23.14, 53.60, .06], [23.68, 53.72, .05], [24.03, 52.75, .05]]),
    S("hare", "Cape hare", "Lepus capensis", "fauna", "Mammal", "LC", False, False, 0, 2, 3, None, [], [[23.65, 53.20, .10], [23.20, 53.90, .08]]),
    S("courser", "Cream-coloured courser", "Cursorius cursor", "fauna", "Bird", "LC", False, False, 0, 4, 1.5, None, [3, 4, 5], [[23.80, 52.40, .08], [23.75, 53.60, .08]]),
    S("hooplark", "Greater hoopoe-lark", "Alaemon alaudipes", "fauna", "Bird", "LC", False, False, 0, 2, 2, None, [2, 3, 4], [[23.60, 52.90, .10], [23.40, 53.70, .10]]),
    S("monitor", "Desert monitor", "Varanus griseus", "fauna", "Reptile", "LC", False, False, 0, 1, 0.8, [3, 4, 5, 6, 7, 8, 9, 10], [], [[23.05, 53.30, .07], [23.20, 54.20, .07]]),
    S("ghaf", "Ghaf tree", "Prosopis cineraria", "flora", "Tree", "NE", True, False, 0, 6, 2.5, None, [3, 4, 5], [[23.62, 53.68, .04], [23.35, 52.90, .05], [23.12, 53.50, .04]]),
    S("arta", "Arta", "Calligonum comosum", "flora", "Shrub", "NE", False, False, 0, 15, 1.5, None, [2, 3, 4], [[23.10, 53.00, .10], [22.90, 53.80, .10]]),
    S("rimth", "Rimth", "Haloxylon salicornicum", "flora", "Shrub", "NE", False, False, 0, 20, 1.5, None, [10, 11], [[23.85, 52.50, .10], [23.70, 53.10, .10]]),
    S("markh", "Markh", "Leptadenia pyrotechnica", "flora", "Shrub", "NE", False, False, 0, 8, 1.2, None, [3, 4], [[23.30, 53.50, .08], [23.50, 52.80, .08]]),
    S("cistanche", "Desert hyacinth", "Cistanche tubulosa", "flora", "Herb", "NE", True, False, 0, 10, 0.8, [2, 3, 4], [2, 3, 4], [[24.00, 52.20, .05], [23.80, 53.00, .04]]),
    S("sidr", "Sidr", "Ziziphus spina-christi", "flora", "Tree", "LC", False, False, 0, 4, 0.8, None, [], [[23.13, 53.75, .04], [23.12, 53.45, .04]]),
    S("arfaj", "Arfaj", "Rhanterium epapposum", "flora", "Shrub", "NE", False, False, 0, 25, 1.5, None, [3, 4], [[23.75, 52.95, .06], [23.55, 53.60, .06]]),
    S("mangrove", "Grey mangrove", "Avicennia marina", "flora", "Tree", "LC", True, False, 0, 30, 0.6, None, [], [[24.06, 53.40, .015], [24.09, 52.62, .015]]),
]
del S

SP: dict[str, Species] = {s.id: s for s in SPECIES}


def get(sp_id: str) -> Species:
    """Return a species, or a neutral placeholder for unknown ids."""
    return SP.get(sp_id) or Species(sp_id, sp_id, "", "fauna", "Unlisted", "NE")


def find_by_sci(name: str):
    """Match a scientific name (binomial or trinomial) to a known species."""
    want = " ".join((name or "").lower().split()[:2])
    if not want:
        return None
    for s in SPECIES:
        if " ".join(s.sci.lower().split()[:2]) == want:
            return s
    return None


def add_species(sid: str, common: str, sci: str, kind: str, status: str = "NE", group: str = "Unlisted") -> Species:
    """Register a species at runtime (from public records or an AI identification)."""
    if sid not in SP:
        s = Species(sid, (common or sci or sid)[:60], (sci or "")[:80], "flora" if kind == "flora" else "fauna",
                    group or "Unlisted", status if status in STATUS else "NE", added=True)
        SPECIES.append(s)
        SP[sid] = s
    return SP[sid]


def add_unlisted(common: str, sci: str, kind: str) -> Species:
    """Species the AI found outside the catalogue. Reuses a known species when the scientific name matches.
    Unlisted species always need human review."""
    import re
    known = find_by_sci(sci)
    if known:
        return known
    sid = "x-" + re.sub(r"[^a-z0-9]+", "-", (sci or common).lower())[:40]
    return add_species(sid, common or "Unlisted species", sci, kind)
