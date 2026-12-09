/* Geometry helpers + schematic basemap of Al Dhafra (approximate outlines, NOT survey boundaries). */
window.BIO = window.BIO || {};
(function () {
  const G = BIO.geo = {};

  // Schematic Al Dhafra outline, [lat, lng]. First 11 points trace the coast west -> east.
  G.REGION = [[24.24,51.57],[24.12,51.60],[24.03,51.76],[23.96,52.02],[24.02,52.33],[24.12,52.60],[24.17,52.95],[24.08,53.25],[24.11,53.50],[24.17,53.82],[24.22,54.05],
    [23.60,54.10],[23.05,54.55],[22.65,55.05],[22.62,52.60],[22.95,51.58]];
  G.COAST = G.REGION.slice(1, 11);
  G.SEA = G.REGION.slice(0, 11).concat([[24.35,54.30],[24.50,54.50],[26.3,54.50],[26.3,51.62],[24.60,51.62]]);
  G.SABKHA = [[24.00,52.05],[23.95,52.35],[23.75,52.55],[23.45,52.50],[23.35,52.25],[23.60,52.05]];
  G.LIWA = [[23.08,53.28],[23.12,53.45],[23.15,53.62],[23.14,53.78],[23.10,53.95],[23.03,54.10],[22.95,54.20]];
  G.ROADS = [
    { name: 'E11', pts: [[24.03,51.82],[24.04,52.30],[24.09,52.73],[24.08,53.45],[24.10,53.85],[24.18,54.05]] },
    { name: 'E45', pts: [[24.05,53.75],[23.69,53.70],[23.40,53.75],[23.14,53.79]] },
    { name: 'Ghayathi road', pts: [[24.08,52.85],[23.84,52.81],[23.75,53.20],[23.69,53.70]] }
  ];
  G.TOWNS = [
    { name: 'Madinat Zayed', at: [23.69,53.70] }, { name: 'Liwa (Mezaira\'a)', at: [23.14,53.79] },
    { name: 'Ruwais', at: [24.09,52.73] }, { name: 'Mirfa', at: [24.08,53.45] },
    { name: 'Ghayathi', at: [23.84,52.81] }, { name: 'Sila', at: [24.03,51.76] }
  ];
  G.LABELS = [
    { name: 'Arabian Gulf', at: [24.75,52.8], cls: 'lbl-sea' },
    { name: 'Saudi Arabia', at: [22.55,52.0], cls: 'lbl-country' },
    { name: 'Rub\' al Khali', at: [22.78,53.5], cls: 'lbl-area' },
    { name: 'Sabkha Matti', at: [23.68,52.30], cls: 'lbl-area' }
  ];

  G.CELL = 0.1; // ~10 km analysis grid

  G.pip = function (lat, lng, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  G.inRegion = (lat, lng) => G.pip(lat, lng, G.REGION);

  const R = 6371, rad = d => d * Math.PI / 180;
  G.km = function (a, b) {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  // local equirectangular projection (km) around lat0
  const proj = (p, lat0) => [rad(p[1]) * R * Math.cos(rad(lat0)), rad(p[0]) * R];
  G.segKm = function (p, a, b) {
    const lat0 = p[0], P = proj(p, lat0), A = proj(a, lat0), B = proj(b, lat0);
    const dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy;
    let t = L ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy);
  };
  G.lineKm = function (p, pts) {
    let d = Infinity;
    for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, G.segKm(p, pts[i], pts[i + 1]));
    return d;
  };
  G.polyEdgeKm = (p, poly) => G.lineKm(p, poly.concat([poly[0]]));
  G.areaKm2 = function (poly) {
    const lat0 = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const P = poly.map(p => proj(p, lat0));
    let a = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]);
    return Math.abs(a / 2);
  };
  G.lengthKm = pts => pts.slice(1).reduce((s, p, i) => s + G.km(pts[i], p), 0);

  G.coastLatAt = function (lng) {
    const c = G.COAST;
    if (lng <= c[0][1]) return c[0][0];
    for (let i = 0; i < c.length - 1; i++) {
      if (lng >= c[i][1] && lng <= c[i + 1][1]) {
        const t = (lng - c[i][1]) / (c[i + 1][1] - c[i][1]);
        return c[i][0] + t * (c[i + 1][0] - c[i][0]);
      }
    }
    return c[c.length - 1][0];
  };

  G.HABITATS = {
    coastal: 'Coastal fringe & mangrove',
    sabkha: 'Sabkha (salt flat)',
    oasis: 'Liwa oasis & farm belt',
    dune: 'Rub\' al Khali dune sea',
    interdune: 'Megadunes & interdune corridors',
    gravel: 'Gravel plain & low dunes'
  };
  G.habitatAt = function (lat, lng) {
    const cl = G.coastLatAt(lng);
    if (lat > cl - 0.04) return 'coastal';
    if (G.pip(lat, lng, G.SABKHA) || lat > cl - 0.14) return 'sabkha';
    if (G.lineKm([lat, lng], G.LIWA) < 7) return 'oasis';
    if (lat < 22.98) return 'dune';
    if (lat < 23.45) return 'interdune';
    return 'gravel';
  };

  G.cellOf = function (lat, lng) {
    const i = Math.floor(lat / G.CELL), j = Math.floor(lng / G.CELL);
    return { key: i + ':' + j, i, j, s: i * G.CELL, w: j * G.CELL, n: (i + 1) * G.CELL, e: (j + 1) * G.CELL };
  };

  /* Footprint tests for a PV layout: polygon or line (with buffer). */
  G.inFootprint = function (L, p) {
    return L.type === 'line' ? G.lineKm(p, L.coords) <= (L.buffer_km || 0.5) : G.pip(p[0], p[1], L.coords);
  };
  G.distToFootprint = function (L, p) {
    if (L.type === 'line') return Math.max(0, G.lineKm(p, L.coords) - (L.buffer_km || 0.5));
    return G.pip(p[0], p[1], L.coords) ? 0 : G.polyEdgeKm(p, L.coords);
  };
  G.cellTouches = function (L, c) {
    const n = 5;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const p = [c.s + (a + 0.5) * G.CELL / n, c.w + (b + 0.5) * G.CELL / n];
      if (G.inFootprint(L, p)) return true;
    }
    return L.coords.some(p => p[0] >= c.s && p[0] < c.n && p[1] >= c.w && p[1] < c.e);
  };
})();
