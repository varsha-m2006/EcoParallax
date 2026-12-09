"""Geometry helpers and a schematic outline of Al Dhafra.

The outline, coast and habitat zones are approximate and for demonstration only.
Replace them with official boundaries and habitat maps for real use.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

LatLng = tuple[float, float]

# Schematic Al Dhafra outline [lat, lng]; the first 11 points trace the coast west -> east.
REGION: list[LatLng] = [(24.24, 51.57), (24.12, 51.60), (24.03, 51.76), (23.96, 52.02), (24.02, 52.33), (24.12, 52.60),
                        (24.17, 52.95), (24.08, 53.25), (24.11, 53.50), (24.17, 53.82), (24.22, 54.05),
                        (23.60, 54.10), (23.05, 54.55), (22.65, 55.05), (22.62, 52.60), (22.95, 51.58)]
COAST = REGION[1:11]
SABKHA: list[LatLng] = [(24.00, 52.05), (23.95, 52.35), (23.75, 52.55), (23.45, 52.50), (23.35, 52.25), (23.60, 52.05)]
LIWA: list[LatLng] = [(23.08, 53.28), (23.12, 53.45), (23.15, 53.62), (23.14, 53.78), (23.10, 53.95), (23.03, 54.10), (22.95, 54.20)]

HABITATS = {
    "coastal": "Coastal fringe & mangrove",
    "sabkha": "Sabkha (salt flat)",
    "oasis": "Liwa oasis & farm belt",
    "dune": "Rub' al Khali dune sea",
    "interdune": "Megadunes & interdune corridors",
    "gravel": "Gravel plain & low dunes",
}

CELL = 0.1  # analysis grid size in degrees (~10 km)
R_EARTH = 6371.0


def pip(lat: float, lng: float, poly: list[LatLng]) -> bool:
    """Point-in-polygon (ray casting)."""
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        yi, xi = poly[i]
        yj, xj = poly[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def in_region(lat: float, lng: float) -> bool:
    return pip(lat, lng, REGION)


def km(a: LatLng, b: LatLng) -> float:
    """Great-circle distance in km."""
    d_lat, d_lng = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(d_lat / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(d_lng / 2) ** 2
    return 2 * R_EARTH * math.asin(math.sqrt(h))


def _proj(p: LatLng, lat0: float) -> tuple[float, float]:
    return math.radians(p[1]) * R_EARTH * math.cos(math.radians(lat0)), math.radians(p[0]) * R_EARTH


def seg_km(p: LatLng, a: LatLng, b: LatLng) -> float:
    """Distance from point p to segment a-b in km (local flat projection)."""
    lat0 = p[0]
    P, A, B = _proj(p, lat0), _proj(a, lat0), _proj(b, lat0)
    dx, dy = B[0] - A[0], B[1] - A[1]
    L = dx * dx + dy * dy
    t = ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L if L else 0.0
    t = max(0.0, min(1.0, t))
    return math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy)


def line_km(p: LatLng, pts: list[LatLng]) -> float:
    return min(seg_km(p, pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def poly_edge_km(p: LatLng, poly: list[LatLng]) -> float:
    return line_km(p, list(poly) + [poly[0]])


def area_km2(poly: list[LatLng]) -> float:
    lat0 = sum(p[0] for p in poly) / len(poly)
    P = [_proj(p, lat0) for p in poly]
    a = 0.0
    j = len(P) - 1
    for i in range(len(P)):
        a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1])
        j = i
    return abs(a / 2)


def length_km(pts: list[LatLng]) -> float:
    return sum(km(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def coast_lat_at(lng: float) -> float:
    c = COAST
    if lng <= c[0][1]:
        return c[0][0]
    for i in range(len(c) - 1):
        if c[i][1] <= lng <= c[i + 1][1]:
            t = (lng - c[i][1]) / (c[i + 1][1] - c[i][1])
            return c[i][0] + t * (c[i + 1][0] - c[i][0])
    return c[-1][0]


def habitat_at(lat: float, lng: float) -> str:
    """Very simple habitat classifier from position (demo stand-in for a habitat map)."""
    cl = coast_lat_at(lng)
    if lat > cl - 0.04:
        return "coastal"
    if pip(lat, lng, SABKHA) or lat > cl - 0.14:
        return "sabkha"
    if line_km((lat, lng), LIWA) < 7:
        return "oasis"
    if lat < 22.98:
        return "dune"
    if lat < 23.45:
        return "interdune"
    return "gravel"


@dataclass(frozen=True)
class Cell:
    i: int
    j: int

    @property
    def key(self) -> str:
        return f"{self.i}:{self.j}"

    @property
    def s(self) -> float: return self.i * CELL
    @property
    def n(self) -> float: return (self.i + 1) * CELL
    @property
    def w(self) -> float: return self.j * CELL
    @property
    def e(self) -> float: return (self.j + 1) * CELL

    @property
    def center(self) -> LatLng:
        return ((self.s + self.n) / 2, (self.w + self.e) / 2)


def cell_of(lat: float, lng: float) -> Cell:
    return Cell(math.floor(lat / CELL), math.floor(lng / CELL))


# ---- PV layout footprints (polygon, or line with a buffer corridor) ----

def in_footprint(layout, p: LatLng) -> bool:
    if layout.type == "line":
        return line_km(p, layout.coords) <= (layout.buffer_km or 0.5)
    return pip(p[0], p[1], layout.coords)


def dist_to_footprint(layout, p: LatLng) -> float:
    """0 if inside the footprint, else distance in km to its edge."""
    if layout.type == "line":
        return max(0.0, line_km(p, layout.coords) - (layout.buffer_km or 0.5))
    return 0.0 if pip(p[0], p[1], layout.coords) else poly_edge_km(p, layout.coords)


def cell_touches(layout, c: Cell, n: int = 5) -> bool:
    for a in range(n):
        for b in range(n):
            p = (c.s + (a + 0.5) * CELL / n, c.w + (b + 0.5) * CELL / n)
            if in_footprint(layout, p):
                return True
    return any(c.s <= q[0] < c.n and c.w <= q[1] < c.e for q in layout.coords)
