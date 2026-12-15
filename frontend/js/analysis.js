/* Analytics: counts, population estimates, ecological risk grid, PV conflict checks, history, alerts. */
window.BIO = window.BIO || {};
(function () {
  const A = BIO.analysis = {}, G = BIO.geo, D = BIO.data;
  const MONTH = 30.44 * 864e5;
  const st = sp => BIO.STATUS[(BIO.SP[sp] || {}).status || 'NE'];

  A.windowObs = function (obs, phase) {
    const P = D.PHASES[phase];
    return obs.filter(o => o.t >= P.from && o.t < P.to);
  };
  A.phaseMonths = function (phase) {
    const P = D.PHASES[phase], end = Math.min(P.to, Math.max(Date.now(), D.DATA_END));
    return Math.max(1, (end - P.from) / MONTH);
  };
  A.shannon = function (counts) {
    const tot = counts.reduce((s, c) => s + c, 0);
    return tot ? -counts.reduce((s, c) => s + (c ? (c / tot) * Math.log(c / tot) : 0), 0) : 0;
  };

  /* Chapman mark–resight estimate from individually identified animals in two sessions. */
  A.population = function (list, from, to) {
    const withId = list.filter(o => o.ind);
    if (!withId.length) return { method: null, note: 'No individually identifiable records — use a validated survey method (distance sampling, occupancy).' };
    const mid = from + (to - from) / 2;
    const s1 = new Set(withId.filter(o => o.t < mid).map(o => o.ind)), s2 = new Set(withId.filter(o => o.t >= mid).map(o => o.ind));
    const m = [...s1].filter(x => s2.has(x)).length, n1 = s1.size, n2 = s2.size;
    const uniq = new Set(withId.map(o => o.ind)).size;
    if (m < 3) return { method: null, uniq, note: `Only ${m} re-sighted individuals between sessions — too few for an estimate.` };
    const N = (n1 + 1) * (n2 + 1) / (m + 1) - 1;
    const v = (n1 + 1) * (n2 + 1) * (n1 - m) * (n2 - m) / ((m + 1) ** 2 * (m + 2));
    const se = Math.sqrt(v);
    return { method: 'Chapman mark–resight', N: Math.round(N), lo: Math.max(uniq, Math.round(N - 1.96 * se)), hi: Math.round(N + 1.96 * se), n1, n2, m, uniq };
  };

  A.speciesStats = function (list, phase) {
    const P = D.PHASES[phase], to = Math.min(P.to, Math.max(Date.now(), D.DATA_END));
    const by = {};
    list.forEach(o => {
      const b = by[o.sp] || (by[o.sp] = { sp: o.sp, obs: 0, verified: 0, pending: 0, animals: 0, inds: new Set(), last: 0, breeding: 0, items: [] });
      b.obs++; o.status === 'verified' ? b.verified++ : b.pending++;
      b.animals += o.n || 1; if (o.ind) b.inds.add(o.ind); b.last = Math.max(b.last, o.t);
      if (D.BREEDING.includes(o.beh)) b.breeding++;
      if (o.status === 'verified') b.items.push(o);
    });
    return Object.values(by).map(b => Object.assign(b, { uniq: b.inds.size, pop: A.population(b.items, P.from, to) }))
      .sort((a, b) => b.obs - a.obs);
  };

  /* Ecological risk grid (~10 km cells) from VERIFIED observations only. */
  A.riskCells = function (verified) {
    const cells = {};
    verified.forEach(o => {
      const c = G.cellOf(o.lat, o.lng);
      const cell = cells[c.key] || (cells[c.key] = Object.assign(c, { obs: [], sp: {} }));
      cell.obs.push(o);
      const s = cell.sp[o.sp] || (cell.sp[o.sp] = { n: 0, last: 0, breeding: 0, latest: null });
      s.n++; if (o.t > s.last) { s.last = o.t; s.latest = o; }
      if (D.BREEDING.includes(o.beh)) s.breeding++;
    });
    Object.values(cells).forEach(c => {
      let score = 0; const reasons = [];
      const ids = Object.keys(c.sp), sps = ids.map(id => BIO.SP[id]).filter(Boolean);
      let critBreeding = false;
      sps.forEach(s => {
        const S = BIO.STATUS[s.status], rec = c.sp[s.id];
        if (S.threatened || s.status === 'NT') { score += S.w; reasons.push(`${s.common} (${s.status}) recorded ×${rec.n}`); }
        else if (s.national) { score += 1.5; reasons.push(`Nationally protected: ${s.common}`); }
        if (rec.breeding && s.kind === 'fauna' && (S.threatened || s.national)) {
          score += 4; reasons.push(`Breeding / nesting activity: ${s.common}`);
          if (s.status === 'EN' || s.status === 'CR') critBreeding = true;
        }
      });
      const H = A.shannon(ids.map(id => c.sp[id].n));
      if (H >= 1.2) { score += 2; reasons.push(`High species diversity (H′ = ${H.toFixed(2)})`); }
      else if (H >= 0.7) { score += 1; reasons.push(`Moderate species diversity (H′ = ${H.toFixed(2)})`); }
      if (!reasons.length) reasons.push('Only common species verified; no breeding of protected species');
      c.score = +score.toFixed(1); c.H = H; c.richness = ids.length;
      c.level = critBreeding || score >= 8 ? 'high' : score >= 4 ? 'moderate' : 'low';
      c.reasons = reasons;
      c.center = [(c.s + c.n) / 2, (c.w + c.e) / 2];
      c.habitat = G.habitatAt(c.center[0], c.center[1]);
      c.last = Math.max(...c.obs.map(o => o.t));
    });
    // hotspots = top 10% by Shannon diversity (min richness 4)
    const arr = Object.values(cells).filter(c => c.richness >= 4).sort((a, b) => b.H - a.H);
    arr.slice(0, Math.max(1, Math.ceil(arr.length * 0.1))).forEach(c => { c.hotspot = true; });
    return cells;
  };

  /* PV layout vs biodiversity conflict analysis. */
  A.conflicts = function (L, list, cells) {
    const inside = [], near = [];
    list.forEach(o => {
      if (o.micro) return; // under-panel study records describe operation, not siting conflicts
      const d = G.distToFootprint(L, [o.lat, o.lng]);
      if (d === 0) inside.push(o); else if (d <= 2) near.push(o);
    });
    const concern = a => a.filter(o => BIO.isConcern(BIO.SP[o.sp]));
    const group = a => { const g = {}; a.forEach(o => { g[o.sp] = (g[o.sp] || 0) + 1; }); return Object.entries(g).sort((x, y) => y[1] - x[1]); };
    const touched = Object.values(cells).filter(c => G.cellTouches(L, c));
    const touchedKeys = new Set(touched.map(c => c.key));
    const high = touched.filter(c => c.level === 'high').length, mod = touched.filter(c => c.level === 'moderate').length;
    const neighbours = new Set();
    touched.forEach(c => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = (c.i + a) + ':' + (c.j + b); if (!touchedKeys.has(k) && cells[k] && cells[k].level !== 'low') neighbours.add(k); } });
    const breedingInside = concern(inside).filter(o => D.BREEDING.includes(o.beh));
    // data gaps: grid cells under the footprint with no verified records
    const lats = L.coords.map(p => p[0]), lngs = L.coords.map(p => p[1]);
    const c0 = G.cellOf(Math.min(...lats), Math.min(...lngs)), c1 = G.cellOf(Math.max(...lats), Math.max(...lngs));
    let gaps = 0, under = 0;
    for (let i = c0.i; i <= c1.i; i++) for (let j = c0.j; j <= c1.j; j++) {
      const c = { key: i + ':' + j, i, j, s: i * G.CELL, w: j * G.CELL, n: (i + 1) * G.CELL, e: (j + 1) * G.CELL };
      if (G.cellTouches(L, c)) { under++; if (!cells[c.key]) gaps++; }
    }
    let rec, level;
    if (under && gaps === under && !inside.length && !near.length) { level = 'unknown'; rec = 'Data gap: no verified survey records here. Commission a baseline survey (at least one full year) before any decision — absence of records is not absence of species.'; }
    else if (high || breedingInside.length) { level = 'high'; rec = 'Avoid or redesign: move the footprint out of high-concern cells and away from breeding sites.'; }
    else if (mod || concern(inside).length || concern(near).length) { level = 'moderate'; rec = 'Modify with mitigation: seasonal work windows, wildlife corridors, pre-construction clearance survey and translocation plan.'; }
    else { level = 'low'; rec = 'Proceed with standard monitoring and adaptive management.'; }
    return {
      size: L.type === 'line' ? `${G.lengthKm(L.coords).toFixed(1)} km (±${L.buffer_km || 0.5} km corridor)` : `${G.areaKm2(L.coords).toFixed(1)} km²`,
      inside: inside.length, near: near.length, concernInside: group(concern(inside)), concernNear: group(concern(near)),
      breedingInside: breedingInside.length, high, mod, gaps, under, cells: touched.length, fragmentation: neighbours.size, level, rec
    };
  };

  /* Before / during / after comparison, normalised per month. */
  A.history = function (obs, layouts) {
    const v = obs.filter(o => o.status === 'verified' && !o.micro); // under-panel study uses a separate survey design
    const phases = ['baseline', 'construction', 'operation'];
    const zone = o => layouts.filter(l => l.built).some(l => G.distToFootprint(l, [o.lat, o.lng]) <= 2);
    const out = { phases: {}, species: {} };
    phases.forEach(ph => {
      const w = A.windowObs(v, ph), m = A.phaseMonths(ph);
      const inZ = w.filter(zone), outZ = w.filter(o => !zone(o));
      const counts = {}; w.forEach(o => { counts[o.sp] = (counts[o.sp] || 0) + 1; });
      out.phases[ph] = { months: m, total: w.length / m, inZone: inZ.length / m, outZone: outZ.length / m,
        richness: Object.keys(counts).length, richIn: new Set(inZ.map(o => o.sp)).size, H: A.shannon(Object.values(counts)) };
      Object.entries(counts).forEach(([sp, n]) => { (out.species[sp] = out.species[sp] || {})[ph] = n / m; });
    });
    return out;
  };

  /* Alert rule: species of concern inside (high) or within 2 km (medium) of any layout; breeding escalates. */
  A.alertFor = function (o, layouts) {
    const sp = BIO.SP[o.sp];
    if (!BIO.isConcern(sp) || o.status === 'rejected' || o.micro) return null; // under-panel study records are expected, not conflicts
    let best = null;
    layouts.forEach(L => {
      const d = G.distToFootprint(L, [o.lat, o.lng]);
      if (d <= 2 && (!best || d < best.d)) best = { L, d };
    });
    if (!best) return null;
    let sev = best.d === 0 ? 'high' : 'medium';
    if (D.BREEDING.includes(o.beh) && sp.kind === 'fauna') sev = 'critical';
    return { id: 'AL-' + o.id, obs: o.id, sp: o.sp, layout: best.L.name, layoutId: best.L.id, d: best.d, sev, t: o.t, ack: false, unverified: o.status !== 'verified' };
  };
  /* ---- Breeding-season construction scheduler ----
     Species of concern recorded inside or within 2 km of a layout (all verified history),
     mapped onto their breeding months. restricted = EN/CR breeding, or breeding actually
     recorded at this site; caution = breeding season of another species of concern present. */
  A.MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  A.schedule = function (L, verifiedAll) {
    const present = {}; let nearby = 0;
    verifiedAll.forEach(o => {
      if (G.distToFootprint(L, [o.lat, o.lng]) <= 2) nearby++;
      const sp = BIO.SP[o.sp];
      if (!sp || sp.kind !== 'fauna' || !BIO.isConcern(sp) || !sp.breed) return;
      if (G.distToFootprint(L, [o.lat, o.lng]) > 2) return;
      const p = present[o.sp] || (present[o.sp] = { sp: o.sp, n: 0, breedingSeen: 0 });
      p.n++; if (D.BREEDING.includes(o.beh)) p.breedingSeen++;
    });
    const species = Object.values(present).filter(p => p.n >= 2);
    const months = A.MONTHS.map((name, i) => {
      const m = i + 1, hard = [], soft = [];
      species.forEach(p => {
        const sp = BIO.SP[p.sp];
        if (!sp.breed.includes(m)) return;
        (sp.status === 'EN' || sp.status === 'CR' || p.breedingSeen ? hard : soft).push(sp.common);
      });
      return { name, m, level: hard.length ? 'restricted' : soft.length ? 'caution' : 'open', hard, soft };
    });
    // longest run of open months (wrapping Dec→Jan); fall back to caution months
    const best = lvl => {
      let bestRun = { start: -1, len: 0 };
      for (let st = 0; st < 12; st++) {
        let len = 0;
        while (len < 12 && lvl.includes(months[(st + len) % 12].level)) len++;
        if (len > bestRun.len) bestRun = { start: st, len };
      }
      return bestRun;
    };
    if (!nearby) return { species, months: months.map(x => Object.assign(x, { level: 'unknown' })), window: 'Unknown: no survey data. Run a full-year baseline first', windowKind: 'none' };
    let win = best(['open']), kind = 'open';
    if (!win.len) { win = best(['open', 'caution']); kind = 'caution'; }
    const label = win.len === 12 ? 'Year-round' : win.len ? `${A.MONTHS[win.start]} – ${A.MONTHS[(win.start + win.len - 1) % 12]} (${win.len} month${win.len > 1 ? 's' : ''})` : 'No clear window — phase works by zone';
    return { species, months, window: label, windowKind: win.len ? kind : 'none' };
  };

  /* ---- Under-panel habitat use: paired panel vs control camera traps ---- */
  A.panelUse = function (obs, traps) {
    const pts = traps.filter(t => t.micro), end = Math.max(Date.now(), D.DATA_END);
    if (!pts.length) return null;
    const nights = micro => pts.filter(t => t.micro === micro).reduce((s, t) => s + Math.max(0, (end - t.start) / 864e5), 0);
    const TN = { panel: nights('panel'), control: nights('control') };
    const rec = obs.filter(o => o.micro && o.status === 'verified');
    const mid = o => { const h = new Date(o.t).getUTCHours() + 4; return h >= 11 && h <= 16; }; // UAE local time
    const res = { trapNights: TN, traps: { panel: pts.filter(t => t.micro === 'panel').length, control: pts.filter(t => t.micro === 'control').length }, species: [], months: [] };
    const by = {};
    rec.forEach(o => { const b = by[o.sp] || (by[o.sp] = { sp: o.sp, panel: 0, control: 0, midPanel: 0, midControl: 0 }); b[o.micro]++; if (mid(o)) b[o.micro === 'panel' ? 'midPanel' : 'midControl']++; });
    res.species = Object.values(by).map(b => {
      const rp = b.panel / TN.panel * 100, rc = b.control / TN.control * 100;
      return Object.assign(b, { rateP: rp, rateC: rc, index: rc ? rp / rc : null, midShareP: b.panel ? b.midPanel / b.panel : 0, midShareC: b.control ? b.midControl / b.control : 0 });
    }).sort((a, b) => (b.index || 0) - (a.index || 0));
    const tot = m => rec.filter(o => o.micro === m);
    res.total = { panel: tot('panel').length, control: tot('control').length, rateP: tot('panel').length / TN.panel * 100, rateC: tot('control').length / TN.control * 100 };
    res.total.index = res.total.rateC ? res.total.rateP / res.total.rateC : null;
    res.total.midP = tot('panel').filter(mid).length / Math.max(1, res.total.panel);
    res.total.midC = tot('control').filter(mid).length / Math.max(1, res.total.control);
    for (let m = 0; Date.UTC(2026, m, 1) <= end && m < 24; m++) {
      const a = Date.UTC(2026, m, 1), b = Date.UTC(2026, m + 1, 1);
      const inM = rec.filter(o => o.t >= a && o.t < b), midday = inM.filter(mid);
      const avg = arr => arr.length ? arr.reduce((s, o) => s + o.temp, 0) / arr.length : null;
      res.months.push({ t: a, panel: inM.filter(o => o.micro === 'panel').length, control: inM.filter(o => o.micro === 'control').length,
        tempP: avg(midday.filter(o => o.micro === 'panel')), tempC: avg(midday.filter(o => o.micro === 'control')) });
    }
    return res;
  };
})();
