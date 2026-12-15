"""Core records: observations (detections) and PV infrastructure layouts."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Optional

BREEDING = ("nesting", "with young", "burrow / nesting")


@dataclass
class Observation:
    """One detection of a species. Many detections can be the same animal."""
    id: str
    sp: str                       # species id
    lat: float
    lng: float
    t: int                        # unix time in milliseconds (UTC)
    src: str                      # camera | drone | field | upload
    conf: float                   # AI confidence 0..1
    status: str                   # verified | pending | rejected
    method: str                   # how it was verified
    beh: str = "unknown"          # behaviour (nesting, foraging, flowering...)
    n: int = 1                    # animals / plants in frame
    trap: Optional[str] = None    # camera-trap id
    ind: Optional[str] = None     # individual id (tag, markings), if recognisable
    alt: list = field(default_factory=list)  # alternative AI ids [{"sp":..,"conf":..}]
    micro: Optional[str] = None   # under-panel study: "panel" | "control"
    temp: Optional[float] = None  # ground temperature at detection (°C)
    reasoning: str = ""
    engine: str = ""
    photo: Optional[str] = None   # path/URL or data URI
    seq: int = 0                  # insertion order in the database (for incremental sync)
    attribution: Optional[str] = None  # observer and licence for public records
    link: Optional[str] = None    # source record page
    created_by: Optional[str] = None

    @property
    def breeding(self) -> bool:
        return self.beh in BREEDING

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "Observation":
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in d.items() if k in known})


@dataclass
class Layout:
    """Proposed or built PV infrastructure: a polygon (array) or a line (road, cable) with a buffer."""
    id: str
    name: str
    type: str                     # polygon | line
    coords: list                  # [(lat, lng), ...]
    built: bool = False
    buffer_km: Optional[float] = None
    created_by: Optional[str] = None

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "Layout":
        known = {f for f in cls.__dataclass_fields__}
        x = cls(**{k: v for k, v in d.items() if k in known})
        x.coords = [tuple(p) for p in x.coords]
        return x

    @classmethod
    def from_geojson_geometry(cls, lid: str, name: str, geom: dict) -> list["Layout"]:
        """Convert a GeoJSON geometry ([lng, lat] order) into one or more layouts."""
        out = []
        conv = lambda ring: [(float(p[1]), float(p[0])) for p in ring]
        g = geom.get("type")
        polys = [geom["coordinates"][0]] if g == "Polygon" else [p[0] for p in geom["coordinates"]] if g == "MultiPolygon" else []
        lines = [geom["coordinates"]] if g == "LineString" else geom["coordinates"] if g == "MultiLineString" else []
        for k, ring in enumerate(polys):
            c = conv(ring)
            if len(c) > 1 and c[0] == c[-1]:
                c.pop()
            if len(c) >= 3:
                out.append(cls(f"{lid}-p{k}", name, "polygon", c))
        for k, ring in enumerate(lines):
            c = conv(ring)
            if len(c) >= 2:
                out.append(cls(f"{lid}-l{k}", name, "line", c, buffer_km=0.5))
        return out
