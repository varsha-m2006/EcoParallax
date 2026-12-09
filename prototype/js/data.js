/* Synthetic demo data: camera traps, observations (2024 → Nov 2026), PV layouts.
   Deterministic (seeded) so every viewer sees the same baseline. Replace D.generate()
   with a loader for real survey data (see README). */
window.BIO = window.BIO || {};
(function () {
  const D = BIO.data = {}, G = BIO.geo;
  const DAY = 864e5;
  D.START = Date.UTC(2024, 0, 1);
  D.DATA_END = Date.UTC(2026, 10, 30, 23, 0);
  D.PHASES = {
    all: { label: 'All data (Jan 2024 – now)', from: D.START, to: Infinity },
    baseline: { label: 'Baseline 2024 (pre-construction)', from: Date.UTC(2024, 0, 1), to: Date.UTC(2025, 0, 1) },
    construction: { label: 'Construction 2025', from: Date.UTC(2025, 0, 1), to: Date.UTC(2026, 0, 1) },
    operation: { label: 'Operation 2026', from: Date.UTC(2026, 0, 1), to: Infinity }
  };

  D.LAYOUTS = [
    { id: 'blockA', name: 'PV Block A (Ghayathi South)', type: 'polygon', built: true, coords: [[23.795,52.895],[23.795,52.965],[23.750,52.965],[23.750,52.895]] },
    { id: 'blockB', name: 'PV Block B (Madinat Zayed SW)', type: 'polygon', built: true, coords: [[23.565,53.615],[23.565,53.685],[23.520,53.685],[23.520,53.615]] },
    { id: 'roadB', name: 'Access road to Block B', type: 'line', built: true, buffer_km: 0.5, coords: [[23.69,53.70],[23.63,53.67],[23.565,53.65]] },
    { id: 'blockC', name: 'PV Block C (proposed, Tarif South)', type: 'polygon', built: false, coords: [[23.935,53.575],[23.935,53.645],[23.890,53.645],[23.890,53.575]] }
  ];

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  D.rand = Math.random;
  const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const poisson = (r, l) => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; };
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const pad = (n, w) => String(n).padStart(w, '0');

  function pointNear(r, c) {
    for (let k = 0; k < 20; k++) {
      const lat = c[0] + gauss(r) * c[2], lng = c[1] + gauss(r) * c[2] / Math.cos(c[0] * Math.PI / 180);
      if (G.inRegion(lat, lng)) return [lat, lng];
    }
    return [c[0], c[1]];
  }

  function behaviour(r, sp, month) {
    if (sp.breed && sp.breed.includes(month) && r() < 0.3) {
      if (sp.kind === 'flora') return 'flowering';
      return sp.group === 'Bird' ? 'nesting' : sp.group === 'Reptile' ? 'burrow / nesting' : 'with young';
    }
    return sp.kind === 'flora' ? pick(r, ['vegetative', 'vegetative', 'fruiting', 'dormant']) : pick(r, ['foraging', 'moving', 'resting', 'foraging']);
  }
  D.BREEDING = ['nesting', 'with young', 'burrow / nesting'];

  function alternatives(r, sp, conf) {
    const pool = BIO.SPECIES.filter(s => s.kind === sp.kind && s.id !== sp.id);
    const a = pick(r, pool), b = pick(r, pool.filter(s => s.id !== a.id));
    const rest = 1 - conf;
    return [{ sp: a.id, conf: +(rest * 0.65).toFixed(2) }, { sp: b.id, conf: +(rest * 0.25).toFixed(2) }];
  }

  D.makeTraps = function () {
    const r = mulberry32(7), traps = [];
    BIO.SPECIES.filter(s => s.kind === 'fauna').forEach(s => s.centers.forEach((c, ci) => {
      const p = [c[0] + (r() - 0.5) * 0.02, c[1] + (r() - 0.5) * 0.02];
      traps.push({ id: 'CT-' + pad(traps.length + 1, 2), lat: p[0], lng: p[1], sp: s.id, ci });
    }));
    return traps;
  };

  D.generate = function () {
    const r = mulberry32(20241), obs = [], traps = D.makeTraps();
    const built = D.LAYOUTS.filter(l => l.built);
    const impacted = p => built.some(l => G.distToFootprint(l, p) <= 1);
    let seq = 0;
    for (let y = 2024, m = 0; Date.UTC(y, m, 1) <= D.DATA_END; m === 11 ? (y++, m = 0) : m++) {
      const mStart = Date.UTC(y, m, 1), mDays = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      BIO.SPECIES.forEach(sp => {
        if (sp.months && !sp.months.includes(m + 1)) return;
        const k = poisson(r, sp.rate);
        for (let n = 0; n < k; n++) {
          const ci = Math.floor(r() * sp.centers.length), c = sp.centers[ci];
          const t = Math.min(mStart + r() * mDays * DAY, D.DATA_END);
          let src, p, trap = null;
          const sr = r();
          if (sp.kind === 'fauna' && sr < 0.55) { trap = traps.find(tp => tp.sp === sp.id && tp.ci === ci); src = 'camera'; p = [trap.lat, trap.lng]; }
          else if (sr < (sp.kind === 'fauna' ? 0.75 : 0.5)) { src = 'drone'; p = pointNear(r, c); }
          else { src = 'field'; p = pointNear(r, c); }
          // simulated construction impact on built layouts
          if (impacted(p)) {
            const keep = t >= D.PHASES.operation.from ? (sp.kind === 'fauna' ? 0.45 : 0.15) : t >= D.PHASES.construction.from ? (sp.kind === 'fauna' ? 0.2 : 0.1) : 1;
            if (r() > keep) continue;
          }
          const conf = src === 'field' ? 0.9 + r() * 0.1 : (src === 'camera' ? 0.6 : 0.55) + r() * 0.42;
          let status, method;
          if (src === 'field') { status = 'verified'; method = 'Field expert ID'; }
          else if (conf >= 0.9) { status = 'verified'; method = 'AI auto-accepted (≥ 0.90)'; }
          else if (t > D.DATA_END - 45 * DAY) { status = 'pending'; method = 'Awaiting reviewer'; }
          else if (r() < 0.1) { status = 'rejected'; method = 'Reviewer rejected'; }
          else { status = 'verified'; method = 'Reviewer confirmed'; }
          let ind = null;
          if (sp.indiv && r() < (src === 'field' ? 0.3 : 0.55)) {
            const per = Math.ceil(sp.pool / sp.centers.length), idx = ci * per + Math.floor(r() * per);
            ind = sp.id.slice(0, 3).toUpperCase() + '-' + pad(Math.min(idx, sp.pool - 1) + 1, 3);
          }
          const grp = sp.kind === 'flora' ? 1 + Math.floor(r() * sp.maxGroup) : 1 + Math.floor(r() * r() * sp.maxGroup);
          obs.push({
            id: 'OB-' + pad(++seq, 5), sp: sp.id, lat: +p[0].toFixed(5), lng: +p[1].toFixed(5), t: Math.round(t),
            src, trap: trap && trap.id, conf: +conf.toFixed(2), status, method, ind,
            beh: behaviour(r, sp, m + 1), n: grp, alt: src === 'field' ? [] : alternatives(r, sp, conf)
          });
        }
      });
    }
    genPanel(mulberry32(5150), obs, traps);
    obs.sort((a, b) => a.t - b.t);
    return { obs, traps };
  };

  /* ---- Under-panel habitat monitoring (operation phase) ----
     Paired camera traps: 3 under panel rows inside each built PV block, 3 in open "control"
     ground 2.5–4 km outside. Records carry micro = 'panel' | 'control' and ground temperature. */
  D.PANEL_START = Date.UTC(2026, 0, 1);
  D.AIR_MAX = [24, 26, 30, 36, 41, 43, 44, 44, 41, 37, 31, 26]; // typical daily max °C by month (approx.)
  D.PANEL_SPECIES = { // detections per trap per month: [under panels, control]
    hare: [1.2, 0.8], redfox: [0.6, 0.4], ruppell: [0.4, 0.4], dhub: [0.8, 0.5],
    hooplark: [0.8, 1.0], courser: [0.3, 0.6], monitor: [0.2, 0.15]
  };
  const SUMMER = [5, 6, 7, 8, 9];
  function genPanel(r, obs, traps) {
    let seq = 0;
    D.LAYOUTS.filter(l => l.built && l.type === 'polygon').forEach((L0, bi) => {
      const lat = L0.coords.reduce((a, p) => a + p[0], 0) / L0.coords.length, lng = L0.coords.reduce((a, p) => a + p[1], 0) / L0.coords.length;
      for (let k = 0; k < 3; k++) {
        traps.push({ id: `PT-${bi + 1}${k + 1}`, lat: +(lat + (k - 1) * 0.012).toFixed(5), lng: +(lng + (k - 1) * 0.015).toFixed(5), micro: 'panel', block: L0.id, start: D.PANEL_START });
        const ang = (k / 3) * 2 * Math.PI + bi, d = 0.03 + r() * 0.012;
        traps.push({ id: `CT-${bi + 1}${k + 1}C`, lat: +(lat + Math.sin(ang) * d).toFixed(5), lng: +(lng + Math.cos(ang) * d * 1.1).toFixed(5), micro: 'control', block: L0.id, start: D.PANEL_START });
      }
    });
    traps.filter(t => t.micro).forEach(tp => {
      for (let m = 0; Date.UTC(2026, m, 1) <= D.DATA_END; m++) {
        const mStart = Date.UTC(2026, m, 1), mDays = new Date(Date.UTC(2026, m + 1, 0)).getUTCDate(), summer = SUMMER.includes(m + 1);
        Object.entries(D.PANEL_SPECIES).forEach(([id, rates]) => {
          const sp = BIO.SP[id];
          if (sp.months && !sp.months.includes(m + 1)) return;
          const lam = tp.micro === 'panel' ? rates[0] * (summer ? 1.6 : 1) : rates[1] * (summer ? 0.7 : 1);
          const k = poisson(r, lam);
          for (let n = 0; n < k; n++) {
            const midShare = tp.micro === 'panel' ? (summer ? 0.5 : 0.25) : (summer ? 0.1 : 0.25);
            const hour = r() < midShare ? 11 + Math.floor(r() * 5) : pick(r, [0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23]);
            const t = Math.min(mStart + Math.floor(r() * mDays) * DAY + (hour - 4) * 36e5 + Math.floor(r() * 36e5), D.DATA_END); // hour is UAE local (UTC+4)
            const heat = hour >= 11 && hour <= 16 ? 1 : hour >= 8 && hour <= 18 ? 0.6 : 0.1;
            const air = D.AIR_MAX[m];
            const ground = tp.micro === 'panel' ? air - 3 + heat * 2 + (r() - 0.5) * 3 : air - 8 + heat * 24 + (r() - 0.5) * 4;
            const conf = +(0.62 + r() * 0.37).toFixed(2);
            obs.push({ id: 'PN-' + pad(++seq, 5), sp: id, lat: tp.lat, lng: tp.lng, t, src: 'camera', trap: tp.id, conf,
              status: conf >= 0.75 || t < D.DATA_END - 45 * DAY ? 'verified' : 'pending', method: conf >= 0.9 ? 'AI auto-accepted (≥ 0.90)' : t < D.DATA_END - 45 * DAY || conf >= 0.75 ? 'Reviewer confirmed' : 'Awaiting reviewer',
              ind: null, beh: hour >= 11 && hour <= 16 && tp.micro === 'panel' ? 'resting in shade' : pick(r, ['foraging', 'moving', 'resting']),
              n: 1, alt: alternatives(r, sp, conf), micro: tp.micro, temp: +ground.toFixed(1) });
          }
        });
      }
    });
  }

  /* One simulated live detection; about a third land near a PV layout to exercise alerts. */
  D.genLive = function (layouts) {
    const r = Math.random, month = new Date().getUTCMonth() + 1;
    let sp, p;
    if (layouts.length && r() < 0.35) {
      const L = pick(r, layouts);
      const base = L.type === 'line' ? (() => { const i = Math.floor(r() * (L.coords.length - 1)), u = r(); return [L.coords[i][0] + u * (L.coords[i + 1][0] - L.coords[i][0]), L.coords[i][1] + u * (L.coords[i + 1][1] - L.coords[i][1])]; })()
        : [L.coords.reduce((s, q) => s + q[0], 0) / L.coords.length, L.coords.reduce((s, q) => s + q[1], 0) / L.coords.length];
      p = pointNear(r, [base[0], base[1], 0.03]);
      sp = BIO.SP[pick(r, ['houbara', 'dhub', 'gazelle', 'vulture', 'hare', 'redfox', 'ghaf'])];
    } else {
      const avail = BIO.SPECIES.filter(s => !s.months || s.months.includes(month));
      const tot = avail.reduce((s, x) => s + x.rate, 0);
      let u = r() * tot; sp = avail.find(s => (u -= s.rate) < 0) || avail[0];
      p = pointNear(r, pick(r, sp.centers));
    }
    const src = sp.kind === 'flora' ? 'drone' : (r() < 0.6 ? 'camera' : 'drone');
    const conf = +(0.55 + r() * 0.44).toFixed(2);
    return {
      id: 'LV-' + Date.now().toString(36) + Math.floor(r() * 1e4), sp: sp.id, lat: +p[0].toFixed(5), lng: +p[1].toFixed(5), t: Date.now(),
      src, trap: null, conf, status: conf >= 0.9 ? 'verified' : 'pending', method: conf >= 0.9 ? 'AI auto-accepted (≥ 0.90)' : 'Awaiting reviewer',
      ind: null, beh: behaviour(r, sp, month), n: 1, alt: alternatives(r, sp, conf), live: true
    };
  };
})();
