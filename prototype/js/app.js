/* UI wiring for the EcoParallax prototype. */
{
  const G = BIO.geo, D = BIO.data, A = BIO.analysis, AI = BIO.ai;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtD = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDT = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ll = (lat, lng) => `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
  const spOf = id => BIO.SP[id] || { id, common: id, sci: '', kind: 'fauna', status: 'NE' };
  const SRC = { camera: 'Camera trap', drone: 'Drone', field: 'Field researcher', upload: 'Upload' };
  const LEVEL = { high: 'High concern', moderate: 'Moderate concern', low: 'Lower identified concern', unknown: 'Data gap' };
  const COL = { high: '#d33a2c', moderate: '#f08c1a', low: '#3f9b4b', unknown: '#8b8f93' };
  const STORE = 'ecoparallax-v1';
  const confCls = c => c >= 0.9 ? 'highc' : c >= 0.75 ? 'midc' : 'lowc';
  const stBadge = s => `<span class="st ${esc(s.status)}" title="${esc(BIO.STATUS[s.status].label)}">${esc(s.status)}</span>${s.national ? ' <span class="np" title="Nationally protected / priority species">NP</span>' : ''}`;
  const photo = o => o.photo || BIO.placeholderPhoto(o.sp);

  /* ---------- state ---------- */
  const gen = D.generate();
  const S = {
    role: 'authority', phase: 'all', tab: 'overview', obs: gen.obs, traps: gen.traps,
    layouts: D.LAYOUTS.map(l => Object.assign({}, l)), alerts: [], decisions: {}, acks: {},
    layers: { risk: true, obs: true, hotspots: true, pv: true, traps: false, pending: true },
    spFilter: null, live: null, liveCount: 0, draft: null, picking: false, view: null
  };

  function load() {
    let st = null;
    try { st = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { st = null; }
    if (!st) return;
    (st.species || []).forEach(s => { if (!BIO.SP[s.id]) { BIO.SPECIES.push(s); BIO.SP[s.id] = s; } });
    (st.added || []).forEach(o => { if (BIO.SP[o.sp] && !S.obs.some(x => x.id === o.id)) S.obs.push(o); });
    S.decisions = st.decisions || {};
    Object.entries(S.decisions).forEach(([id, d]) => { const o = S.obs.find(x => x.id === id); if (o) Object.assign(o, d); });
    (st.layouts || []).forEach(l => S.layouts.push(l));
    S.acks = st.acks || {};
    if (st.role) S.role = st.role;
  }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const added = S.obs.filter(o => o.user || o.live).slice(-300);
      const withPhoto = added.filter(o => o.photo).slice(-25).map(o => o.id);
      const st = {
        role: S.role, decisions: S.decisions, acks: S.acks, layouts: S.layouts.filter(l => l.user),
        species: BIO.SPECIES.filter(s => s.added), added: added.map(o => withPhoto.includes(o.id) ? o : Object.assign({}, o, { photo: null }))
      };
      try { localStorage.setItem(STORE, JSON.stringify(st)); } catch (e) { /* storage unavailable or full */ }
    }, 400);
  }

  /* ---------- derived view ---------- */
  function compute() {
    const win = A.windowObs(S.obs.filter(o => o.status !== 'rejected'), S.phase);
    const verified = win.filter(o => o.status === 'verified');
    S.view = { win, verified, filtered: S.spFilter ? win.filter(o => o.sp === S.spFilter) : win, cells: A.riskCells(verified) };
  }
  const hideExact = o => S.role === 'developer' && BIO.isSensitive(spOf(o.sp));

  /* ---------- map ---------- */
  const map = L.map('map', { attributionControl: false, minZoom: 6, maxZoom: 14, zoomSnap: 0.5 });
  map.fitBounds(L.latLngBounds(G.REGION), { padding: [10, 10] });
  [['base', 250], ['risk', 400], ['hot', 405], ['pv', 410], ['obsP', 420]].forEach(([n, z]) => { map.createPane(n).style.zIndex = z; });
  map.getPane('base').style.pointerEvents = 'none';
  (function basemap() {
    const o = { pane: 'base', interactive: false };
    L.polygon(G.SEA, Object.assign({ stroke: false, fillColor: '#b9d3e0', fillOpacity: 1 }, o)).addTo(map);
    L.polygon(G.REGION, Object.assign({ color: '#9c845a', weight: 1.5, fillColor: '#ead6ae', fillOpacity: 1 }, o)).addTo(map);
    L.polygon([[22.98, 51.66], [22.98, 54.63], [22.65, 55.05], [22.62, 52.60], [22.95, 51.58]], Object.assign({ stroke: false, fillColor: '#e0bd84', fillOpacity: 0.7 }, o)).addTo(map);
    L.polygon(G.SABKHA, Object.assign({ color: '#bdb39c', weight: 1, dashArray: '4 4', fillColor: '#efeadf', fillOpacity: 0.9 }, o)).addTo(map);
    L.polyline(G.LIWA, Object.assign({ color: '#8fae6c', weight: 10, opacity: 0.75, lineCap: 'round' }, o)).addTo(map);
    G.ROADS.forEach(r => L.polyline(r.pts, Object.assign({ color: '#8f8574', weight: 2, opacity: 0.9 }, o)).addTo(map));
    const lbl = (at, text, cls) => L.marker(at, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'lbl ' + cls, html: esc(text), iconSize: null }) }).addTo(map);
    G.TOWNS.forEach(t => lbl(t.at, t.name, 'lbl-town'));
    G.LABELS.forEach(t => lbl(t.at, t.name, t.cls));
    lbl([23.02, 53.55], 'Liwa Oasis', 'lbl-area');
  })();
  const grp = { risk: L.layerGroup().addTo(map), hot: L.layerGroup().addTo(map), pv: L.layerGroup().addTo(map), obs: L.layerGroup().addTo(map), traps: L.layerGroup().addTo(map), draft: L.layerGroup().addTo(map) };

  function cellPopup(c) {
    const ids = Object.keys(c.sp).sort((a, b) => (BIO.STATUS[spOf(b).status].w - BIO.STATUS[spOf(a).status].w) || c.sp[b].n - c.sp[a].n);
    const top = ids.map(spOf).sort((a, b) => BIO.STATUS[b.status].w - BIO.STATUS[a.status].w)[0];
    const latest = c.obs.slice().sort((a, b) => b.t - a.t);
    const thumbs = []; const seen = new Set();
    latest.forEach(o => { if (thumbs.length < 3 && !seen.has(o.sp)) { seen.add(o.sp); thumbs.push(o); } });
    return `<div class="pop"><h4>Grid cell ${esc(ll(c.center[0], c.center[1]))}</h4>
      <span class="lvl ${c.level}">${LEVEL[c.level]}</span>${c.hotspot ? ' <span class="lvl unknown">Diversity hotspot</span>' : ''}
      <dl><dt>Habitat</dt><dd>${esc(G.HABITATS[c.habitat])}</dd>
      <dt>Extent</dt><dd>${c.s.toFixed(1)}–${c.n.toFixed(1)}°N, ${c.w.toFixed(1)}–${c.e.toFixed(1)}°E (≈10×10 km)</dd>
      <dt>Verified obs.</dt><dd>${c.obs.length}</dd>
      <dt>Species</dt><dd>${c.richness} (Shannon H′ ${c.H.toFixed(2)})</dd>
      <dt>Last observed</dt><dd>${fmtD(c.last)}</dd>
      <dt>Highest status</dt><dd>${top ? stBadge(top) + ' ' + esc(top.common) : '—'}</dd>
      <dt>Risk score</dt><dd>${c.score}</dd></dl>
      <b>Why this level</b><ul>${c.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      <div class="thumbs">${thumbs.map(o => `<img src="${esc(photo(o))}" alt="${esc(spOf(o.sp).common)}">`).join('')}</div>
      <table><tr><th>Species detected</th><th class="num">Verified</th><th class="num">Last seen</th></tr>
      ${ids.map(id => { const s = spOf(id), r = c.sp[id]; return `<tr><td>${esc(s.common)} ${stBadge(s)}${r.breeding ? ' <b title="breeding / nesting recorded">B</b>' : ''}</td><td class="num">${r.n}</td><td class="num">${fmtD(r.last)}</td></tr>`; }).join('')}</table>
      ${S.role === 'developer' ? '<p class="muted">Exact locations of sensitive species are generalised to this 10 km cell.</p>' : ''}</div>`;
  }

  function obsPopup(o) {
    const s = spOf(o.sp), gen = hideExact(o), c = G.cellOf(o.lat, o.lng);
    const pos = gen ? `Generalised to cell ${ll((c.s + c.n) / 2, (c.w + c.e) / 2)}` : ll(o.lat, o.lng);
    return `<div class="pop"><h4>${esc(s.common)} ${stBadge(s)}</h4><div class="sci">${esc(s.sci)}</div>
      <img class="photo" src="${esc(photo(o))}" alt="${esc(s.common)}">
      <dl><dt>Record</dt><dd>${esc(o.id)}</dd><dt>Date</dt><dd>${fmtDT(o.t)}</dd>
      <dt>GPS</dt><dd>${esc(pos)}</dd><dt>Habitat</dt><dd>${esc(G.HABITATS[G.habitatAt(o.lat, o.lng)])}</dd>
      <dt>Source</dt><dd>${esc(SRC[o.src] || o.src)}${o.trap && !gen ? ' · ' + esc(o.trap) : ''}</dd>
      <dt>AI confidence</dt><dd><span class="conf ${confCls(o.conf)}">${o.conf.toFixed(2)}</span></dd>
      <dt>Status</dt><dd>${esc(o.status)} — ${esc(o.method)}</dd>
      <dt>Count</dt><dd>${o.n} ${s.kind === 'flora' ? 'plant(s)' : 'animal(s)'} in frame</dd>
      <dt>Behaviour</dt><dd>${esc(o.beh)}</dd>
      ${o.ind && S.role === 'authority' ? `<dt>Individual</dt><dd>${esc(o.ind)}</dd>` : ''}
      <dt>Conservation</dt><dd>${esc(BIO.STATUS[s.status].label)}${s.national ? '; nationally protected / priority' : ''}</dd></dl>
      ${o.reasoning ? `<p class="muted">${esc(o.engine || 'AI')}: ${esc(o.reasoning)}</p>` : ''}</div>`;
  }

  function layoutPopup(L0) {
    const r = A.conflicts(L0, S.view.verified, S.view.cells);
    return `<div class="pop"><h4>${esc(L0.name)}</h4><span class="lvl ${r.level}">${LEVEL[r.level]}</span>
      <dl><dt>Footprint</dt><dd>${esc(r.size)}</dd><dt>Status</dt><dd>${L0.built ? 'Built' : 'Proposed'}</dd>
      <dt>Inside</dt><dd>${r.inside} verified obs.</dd><dt>Within 2 km</dt><dd>${r.near} verified obs.</dd></dl>
      <p>${esc(r.rec)}</p><button type="button" class="btn small" data-act="pv-open" data-id="${esc(L0.id)}">Open in PV planning</button></div>`;
  }

  function renderMap() {
    Object.values(grp).forEach(g => g.clearLayers());
    const V = S.view, cells = Object.values(V.cells);
    if (S.layers.risk) cells.forEach(c => {
      L.rectangle([[c.s, c.w], [c.n, c.e]], { pane: 'risk', color: COL[c.level], weight: 0.6, fillColor: COL[c.level], fillOpacity: 0.36 })
        .bindPopup(() => cellPopup(c), { maxWidth: 330 }).addTo(grp.risk);
    });
    if (S.layers.hotspots) cells.filter(c => c.hotspot).forEach(c => {
      L.rectangle([[c.s, c.w], [c.n, c.e]], { pane: 'hot', color: '#1b1b1b', weight: 2.5, dashArray: '6 4', fill: false })
        .bindPopup(() => cellPopup(c), { maxWidth: 330 }).addTo(grp.hot);
    });
    if (S.layers.pv) S.layouts.forEach(l => {
      const o = { pane: 'pv', color: l.built ? '#111' : '#6b3fa0', weight: l.type === 'line' ? 5 : 3, dashArray: l.built ? null : '7 5', fillColor: l.built ? '#1b2a4a' : '#6b3fa0', fillOpacity: 0.28 };
      (l.type === 'line' ? L.polyline(l.coords, o) : L.polygon(l.coords, o)).bindPopup(() => layoutPopup(l), { maxWidth: 330 }).addTo(grp.pv);
    });
    if (S.layers.obs) {
      const genCells = {};
      V.filtered.forEach(o => {
        if (o.status === 'pending' && !S.layers.pending) return;
        if (hideExact(o)) {
          const c = G.cellOf(o.lat, o.lng), g = genCells[c.key] || (genCells[c.key] = { c, sp: {} });
          g.sp[o.sp] = (g.sp[o.sp] || 0) + 1; return;
        }
        const concern = BIO.isConcern(spOf(o.sp)), pend = o.status === 'pending';
        L.circleMarker([o.lat, o.lng], { pane: 'obsP', radius: concern ? 5.5 : 4, color: concern ? '#0b3d7a' : '#1f6fd1', weight: pend ? 2 : 1,
          fillColor: '#1f6fd1', fillOpacity: pend ? 0 : 0.75 }).bindPopup(() => obsPopup(o), { maxWidth: 330 }).addTo(grp.obs);
      });
      Object.values(genCells).forEach(g => {
        const c = g.c;
        L.marker([(c.s + c.n) / 2, (c.w + c.e) / 2], { icon: L.divIcon({ className: 'gen-icon', iconSize: [13, 13] }) })
          .bindPopup(`<div class="pop"><h4>Sensitive species present</h4><p class="muted">Location generalised to a 10 km cell to protect these species.</p><ul>${Object.entries(g.sp).map(([id, n]) => `<li>${esc(spOf(id).common)} ${stBadge(spOf(id))} — ${n} obs.</li>`).join('')}</ul></div>`, { maxWidth: 330 })
          .addTo(grp.obs);
      });
    }
    if (S.layers.traps) S.traps.forEach(t => {
      if (S.role === 'developer' && BIO.isSensitive(spOf(t.sp))) return;
      const n = S.view.win.filter(o => o.trap === t.id).length;
      L.marker([t.lat, t.lng], { icon: L.divIcon({ className: 'trap-icon' + (t.micro ? ' ' + t.micro : ''), html: t.micro === 'panel' ? 'P' : t.micro === 'control' ? 'C' : 'CT', iconSize: [16, 14] }) })
        .bindPopup(`<div class="pop"><h4>${esc(t.id)}</h4><dl><dt>Type</dt><dd>${t.micro === 'panel' ? 'Under-panel trap (shade study)' : t.micro === 'control' ? 'Open-ground control trap' : 'Camera trap'}</dd><dt>Position</dt><dd>${esc(ll(t.lat, t.lng))}</dd><dt>Detections</dt><dd>${n} in period</dd></dl></div>`).addTo(grp.traps);
    });
    drawDraft();
  }

  function flyTo(o) {
    const c = G.cellOf(o.lat, o.lng), gen = hideExact(o);
    const at = gen ? [(c.s + c.n) / 2, (c.w + c.e) / 2] : [o.lat, o.lng];
    map.setView(at, gen ? 10 : 11);
    L.popup({ maxWidth: 330 }).setLatLng(at).setContent(obsPopup(o)).openOn(map);
  }

  /* ---------- drawing PV layouts & picking locations ---------- */
  function drawDraft() {
    if (!S.draft) return;
    const pts = S.draft;
    if (pts.length > 1) L.polyline(pts, { pane: 'pv', color: '#6b3fa0', weight: 3, dashArray: '4 4' }).addTo(grp.draft);
    pts.forEach(p => L.circleMarker(p, { pane: 'pv', radius: 4, color: '#6b3fa0', fillColor: '#fff', fillOpacity: 1 }).addTo(grp.draft));
    $('drawMsg').textContent = `${pts.length} point${pts.length === 1 ? '' : 's'} — click the map to add more.`;
  }
  function startDraw() { S.draft = []; S.picking = false; $('drawbar').classList.remove('hidden'); $('pickbar').classList.add('hidden'); $('drawName').value = ''; map.closePopup(); map.getContainer().classList.add('drawing'); renderMap(); }
  function endDraw() { S.draft = null; $('drawbar').classList.add('hidden'); if (!S.picking) map.getContainer().classList.remove('drawing'); grp.draft.clearLayers(); }
  function saveDraft(type) {
    const need = type === 'line' ? 2 : 3;
    if (S.draft.length < need) { toast(`Add at least ${need} points first.`); return; }
    const name = $('drawName').value.trim() || `Custom ${type === 'line' ? 'route' : 'PV area'} ${S.layouts.filter(l => l.user).length + 1}`;
    addLayout({ id: 'u' + Date.now().toString(36), name, type, coords: S.draft.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]), buffer_km: type === 'line' ? 0.5 : undefined, built: false, user: true });
    endDraw();
  }
  function addLayout(l) {
    S.layouts.push(l);
    S.obs.filter(o => o.t > D.DATA_END - 90 * 864e5).forEach(o => raiseAlert(o, false));
    save(); setTab('pv'); render();
    toast(`Layout “${l.name}” added — conflict check updated.`);
  }
  map.on('click', e => {
    if (S.draft) { S.draft.push([e.latlng.lat, e.latlng.lng]); grp.draft.clearLayers(); drawDraft(); return; }
    if (S.picking) {
      $('idLat').value = e.latlng.lat.toFixed(5); $('idLng').value = e.latlng.lng.toFixed(5);
      S.picking = false; $('pickbar').classList.add('hidden'); map.getContainer().classList.remove('drawing');
      L.circleMarker(e.latlng, { radius: 7, color: '#6b3fa0', weight: 3, fill: false }).addTo(grp.draft);
      setTimeout(() => grp.draft.clearLayers(), 2500);
    }
  });

  /* ---------- alerts ---------- */
  function raiseAlert(o, notify) {
    const a = A.alertFor(o, S.layouts);
    if (!a) return null;
    const ex = S.alerts.find(x => x.id === a.id);
    if (ex) { Object.assign(ex, { unverified: a.unverified, sev: a.sev }); return ex; }
    a.ack = !!S.acks[a.id]; S.alerts.push(a);
    if (notify) toast(`${a.sev === 'critical' ? 'Critical' : a.sev === 'high' ? 'High' : 'Medium'} alert: ${spOf(a.sp).common} ${a.d === 0 ? 'inside' : a.d.toFixed(1) + ' km from'} ${a.layout}`, a.sev);
    return a;
  }

  /* ---------- tabs ---------- */
  function setTab(t) {
    S.tab = t;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.tab').forEach(el => el.classList.toggle('hidden', el.id !== 'tab-' + t));
    renderTab();
  }
  function renderTab() {
    ({ overview: renderOverview, identify: () => {}, verify: renderVerify, pv: renderPV, history: renderHistory, panels: renderPanels, alerts: renderAlerts })[S.tab]();
    $('verifyBadge').textContent = S.role === 'authority' ? (S.obs.filter(o => o.status === 'pending').length || '') : '';
    $('alertBadge').textContent = S.alerts.filter(a => !a.ack).length || '';
  }

  function renderOverview() {
    const V = S.view, ss = A.speciesStats(V.win, S.phase);
    const vs = A.speciesStats(V.verified, S.phase);
    const cells = Object.values(V.cells);
    const threatened = vs.filter(s => BIO.STATUS[spOf(s.sp).status].threatened).length;
    const max = Math.max(1, ...ss.map(s => s.obs));
    $('tab-overview').innerHTML = `
      <h2>${esc(D.PHASES[S.phase].label)}</h2>
      <div class="kpis">
        <div class="kpi"><b>${V.win.length.toLocaleString()}</b><span>Observations (detections)</span></div>
        <div class="kpi"><b>${V.verified.length.toLocaleString()}</b><span>Verified observations</span></div>
        <div class="kpi"><b>${vs.length}</b><span>Distinct species (verified)</span></div>
        <div class="kpi"><b>${ss.reduce((s, x) => s + x.uniq, 0)}</b><span>Individually identified animals</span></div>
        <div class="kpi"><b>${threatened}</b><span>Threatened species present</span></div>
        <div class="kpi"><b>${cells.filter(c => c.level === 'high').length} / ${cells.filter(c => c.level === 'moderate').length}</b><span>High / moderate cells</span></div>
      </div>
      <div class="explain"><b>Counting vs population.</b> Observations are detections: the same animal can be photographed many times. “Individuals” counts animals recognised by markings, rings or tags. Population estimates appear only where re-sightings of identified animals support a mark–resight (Chapman) estimate; others need a validated survey.</div>
      <h3>Monthly verified observations</h3>
      <div class="spark" id="spark"></div>
      <p class="muted">Shaded: construction 2025. Click a species to show only it on the map.</p>
      <table><thead><tr><th>Species</th><th class="num">Obs.</th><th class="num">Verified</th><th class="num">Counted</th><th class="num">Individuals</th><th class="num">Pop. estimate</th></tr></thead><tbody>
      ${ss.map(s => { const sp = spOf(s.sp), p = s.pop; return `<tr class="click ${S.spFilter === s.sp ? 'sel' : ''}" data-act="sp-filter" data-id="${esc(s.sp)}">
        <td>${esc(sp.common)} ${stBadge(sp)}<div class="sci">${esc(sp.sci)}</div><div class="bar" style="width:${(s.obs / max * 100).toFixed(1)}%"></div></td>
        <td class="num">${s.obs}</td><td class="num">${s.verified}</td><td class="num">${s.animals}</td><td class="num">${s.uniq || '—'}</td>
        <td class="num" title="${esc(p.method ? `${p.method}: n1=${p.n1}, n2=${p.n2}, re-sighted=${p.m}` : p.note)}">${p.method ? `${p.N} <span class="muted">(${p.lo}–${p.hi})</span>` : `<span class="muted">${p.uniq ? 'few re-sightings' : 'needs survey'}</span>`}</td></tr>`; }).join('') || '<tr><td colspan="6">No observations in this period.</td></tr>'}
      </tbody></table>
      <p class="muted">“Counted” sums animals / plants in frame across detections, so it can double-count. Hover a population cell for the method.</p>
      <div class="row"><button type="button" class="btn ghost" data-act="export-geojson">Export observations (GeoJSON)</button><button type="button" class="btn ghost" data-act="export-csv">Export risk zones (CSV)</button></div>`;
    drawSpark();
  }
  function drawSpark() {
    const el = $('spark'); if (!el) return;
    const W = el.clientWidth || 400, H = el.clientHeight || 110;
    const v = S.obs.filter(o => o.status === 'verified' && !o.micro && (!S.spFilter || o.sp === S.spFilter)); // panel study excluded (separate survey design)
    const months = []; for (let y = 2024, m = 0; Date.UTC(y, m, 1) <= Date.now(); m === 11 ? (y++, m = 0) : m++) months.push(Date.UTC(y, m, 1));
    const counts = months.map((t, i) => v.filter(o => o.t >= t && o.t < (months[i + 1] || Infinity)).length);
    const mx = Math.max(1, ...counts), x = i => 4 + i * (W - 8) / Math.max(1, months.length - 1), y = c => H - 18 - c / mx * (H - 30);
    const c0 = months.findIndex(t => t >= D.PHASES.construction.from), c1 = months.findIndex(t => t >= D.PHASES.operation.from);
    const yr = months.map((t, i) => new Date(t).getUTCMonth() === 0 ? `<text x="${x(i)}" y="${H - 3}" font-size="10" fill="#5d665f">${new Date(t).getUTCFullYear()}</text>` : '').join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly verified observations">
      <rect x="${x(c0)}" y="0" width="${x(c1) - x(c0)}" height="${H - 16}" fill="#f6e3c7"/>
      <path d="M${counts.map((c, i) => `${x(i).toFixed(1)},${y(c).toFixed(1)}`).join('L')}" fill="none" stroke="#1f6fd1" stroke-width="2"/>
      ${counts.map((c, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(c).toFixed(1)}" r="2" fill="#1f6fd1"><title>${new Date(months[i]).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}: ${c}</title></circle>`).join('')}
      <text x="4" y="11" font-size="10" fill="#5d665f">max ${mx}/month</text>${yr}</svg>`;
  }

  function renderVerify() {
    const el = $('tab-verify');
    if (S.role !== 'authority') { el.innerHTML = '<h2>Verification queue</h2><p class="muted">Available to environmental authority reviewers. Switch role at the top to review uncertain AI detections.</p>'; return; }
    const q = S.obs.filter(o => o.status === 'pending').sort((a, b) => a.conf - b.conf || b.t - a.t);
    const opts = BIO.SPECIES.map(s => `<option value="${esc(s.id)}">${esc(s.common)}</option>`).join('');
    el.innerHTML = `<h2>Verification queue · ${q.length}</h2><p class="muted">Lowest confidence first. Confirmed records feed the risk map and statistics; rejected ones are excluded.</p>
      ${q.slice(0, 40).map(o => { const s = spOf(o.sp); return `<div class="card vcard"><img src="${esc(photo(o))}" alt="">
        <div><b>${esc(s.common)}</b> ${stBadge(s)} · <span class="conf ${confCls(o.conf)}">${o.conf.toFixed(2)}</span>
        <div class="muted">${esc(SRC[o.src] || o.src)} · ${fmtDT(o.t)} · ${esc(ll(o.lat, o.lng))}</div>
        ${o.alt && o.alt.length ? `<div class="alts">Alternatives: ${o.alt.map(a => `<button type="button" class="btn ghost small" data-act="v-set" data-id="${esc(o.id)}" data-sp="${esc(a.sp)}">${esc(spOf(a.sp).common)} ${a.conf.toFixed(2)}</button>`).join(' ')}</div>` : ''}
        ${o.reasoning ? `<div class="muted">${esc(o.reasoning)}</div>` : ''}
        <div class="row"><button type="button" class="btn ok small" data-act="v-ok" data-id="${esc(o.id)}">Confirm</button>
        <select aria-label="Correct species" id="sel-${esc(o.id)}">${opts}</select><button type="button" class="btn ghost small" data-act="v-fix" data-id="${esc(o.id)}">Correct</button>
        <button type="button" class="btn danger small" data-act="v-no" data-id="${esc(o.id)}">Reject</button>
        <button type="button" class="btn ghost small" data-act="show" data-id="${esc(o.id)}">Map</button></div></div></div>`; }).join('') || '<p>Queue is empty.</p>'}
      ${q.length > 40 ? `<p class="muted">Showing 40 of ${q.length}.</p>` : ''}`;
    q.slice(0, 40).forEach(o => { const s = $('sel-' + o.id); if (s) s.value = o.sp; });
  }
  function decide(id, status, sp) {
    const o = S.obs.find(x => x.id === id); if (!o) return;
    const prev = o.sp;
    o.status = status; if (sp) o.sp = sp;
    o.method = status === 'rejected' ? 'Reviewer rejected' : sp && sp !== prev ? `Reviewer corrected (AI said ${spOf(prev).common})` : 'Reviewer confirmed';
    S.decisions[id] = { status: o.status, sp: o.sp, method: o.method };
    if (status === 'rejected') S.alerts = S.alerts.filter(a => a.obs !== id); else raiseAlert(o, true);
    save(); render();
  }

  function renderPV() {
    const V = S.view;
    $('tab-pv').innerHTML = `<h2>PV installation overlay</h2>
      <p class="muted">Each layout is checked against verified records and risk cells for: ${esc(D.PHASES[S.phase].label)}. Records within 2 km count as “near”.</p>
      <div class="row"><button type="button" class="btn" data-act="draw">Draw new layout</button><button type="button" class="btn ghost" data-act="import">Import GeoJSON</button></div>
      ${S.layouts.map(l => { const r = A.conflicts(l, V.verified, V.cells); const list = a => a.map(([sp, n]) => `${esc(spOf(sp).common)} ×${n}`).join(', ') || 'none';
        return `<div class="card"><div class="row" style="margin:0;justify-content:space-between"><b>${esc(l.name)}</b><span class="lvl ${r.level}">${LEVEL[r.level]}</span></div>
        <div class="muted">${l.built ? 'Built' : 'Proposed'}${l.user ? ' · added by you' : ''} · ${esc(r.size)}</div>
        <p><b>Recommendation:</b> ${esc(r.rec)}</p>
        <table><tr><td>Verified obs. inside / within 2 km</td><td class="num">${r.inside} / ${r.near}</td></tr>
        <tr><td>Species of concern inside</td><td>${list(r.concernInside)}</td></tr>
        <tr><td>Species of concern within 2 km</td><td>${list(r.concernNear)}</td></tr>
        <tr><td>Breeding / nesting records inside</td><td class="num">${r.breedingInside}</td></tr>
        <tr><td>Risk cells overlapped (high / moderate)</td><td class="num">${r.high} / ${r.mod} of ${r.under}</td></tr>
        <tr><td>Cells with no survey data</td><td class="num">${r.gaps}</td></tr>
        <tr><td>Adjacent high/moderate cells (fragmentation)</td><td class="num">${r.fragmentation}</td></tr></table>
        ${scheduleHTML(l)}
        <div class="row"><button type="button" class="btn ghost small" data-act="zoom-layout" data-id="${esc(l.id)}">Zoom to</button>
        ${l.user ? `<button type="button" class="btn danger small" data-act="del-layout" data-id="${esc(l.id)}">Delete</button>` : ''}</div></div>`; }).join('')}`;
  }

  function scheduleHTML(l) {
    const sc = A.schedule(l, S.obs.filter(o => o.status === 'verified'));
    const tip = m => m.level === 'unknown' ? 'No survey data' : m.hard.length || m.soft.length ? [m.hard.length ? 'Restricted: ' + m.hard.join(', ') : '', m.soft.length ? 'Caution: ' + m.soft.join(', ') : ''].filter(Boolean).join(' · ') : 'No breeding season of recorded species of concern';
    return `<h3>Construction calendar</h3>
      <div class="cal">${sc.months.map(m => `<div class="m ${m.level}" title="${esc(m.name + ': ' + tip(m))}"><b>${m.name[0]}</b><span>${m.name}</span></div>`).join('')}</div>
      <div class="cal-key"><span><i class="restricted"></i>No heavy works</span><span><i class="caution"></i>Works with ecologist on site</span><span><i class="open"></i>Open window</span></div>
      <p><b>Best window for clearing and earthworks:</b> ${esc(sc.window)}</p>
      ${sc.species.length ? `<ul class="drivers">${sc.species.map(p => { const sp = spOf(p.sp); return `<li>${esc(sp.common)} ${stBadge(sp)}: breeds ${sp.breed.map(m => A.MONTHS[m - 1]).join(', ')}${p.breedingSeen ? ' · <b>breeding recorded at this site</b>' : ''} (${p.n} records within 2 km)</li>`; }).join('')}</ul>` : ''}
      <p class="muted">Based on all verified records within 2 km. The UAE summer midday work break (12:30–15:00, mid-June to mid-September) applies on top of this.</p>`;
  }

  function renderPanels() {
    const u = A.panelUse(S.obs, S.traps), el = $('tab-panels');
    if (!u) { el.innerHTML = '<p>No under-panel traps configured.</p>'; return; }
    const tM = u.months.filter(m => m.tempP != null && m.tempC != null);
    const cool = tM.length ? tM.reduce((a, m) => a + (m.tempC - m.tempP), 0) / tM.length : null;
    const hot = tM.filter(m => D.AIR_MAX[new Date(m.t).getUTCMonth()] >= 40);
    const coolHot = hot.length ? hot.reduce((a, m) => a + (m.tempC - m.tempP), 0) / hot.length : null;
    const pct = x => Math.round(x * 100) + '%';
    el.innerHTML = `<h2>Wildlife use of shade under the panels</h2>
      <p class="muted">Paired camera traps since Jan 2026: ${u.traps.panel} under panel rows inside built blocks, and ${u.traps.control} on open ground 2.5–4 km away as controls. Rates are per 100 trap-nights, so effort is comparable.</p>
      <div class="kpis">
        <div class="kpi"><b>${u.total.rateP.toFixed(1)}</b><span>Detections /100 trap-nights, under panels</span></div>
        <div class="kpi"><b>${u.total.rateC.toFixed(1)}</b><span>Detections /100 trap-nights, open ground</span></div>
        <div class="kpi"><b>${u.total.index ? u.total.index.toFixed(1) + '×' : '—'}</b><span>Shade-use index (panel ÷ control)</span></div>
        <div class="kpi"><b>${pct(u.total.midP)} / ${pct(u.total.midC)}</b><span>Midday activity (11:00–16:59) panel / open</span></div>
        <div class="kpi"><b>${cool != null ? '−' + cool.toFixed(1) + '°C' : '—'}</b><span>Midday ground temp under panels vs open (all months)</span></div>
        <div class="kpi"><b>${coolHot != null ? '−' + coolHot.toFixed(1) + '°C' : '—'}</b><span>Same, in hot months (≥ 40°C air)</span></div>
      </div>
      <h3>Monthly detections: under panels vs open ground</h3>
      <div class="spark" id="panelSpark"></div>
      <div class="cal-key"><span><i style="background:#6b3fa0"></i>Under panels</span><span><i style="background:#c27a1a"></i>Open-ground control</span></div>
      <h3>By species</h3>
      <table><thead><tr><th>Species</th><th class="num">Panel rate</th><th class="num">Control rate</th><th class="num">Index</th><th class="num">Midday share P / C</th></tr></thead><tbody>
      ${u.species.map(b => { const sp = spOf(b.sp); return `<tr><td>${esc(sp.common)} ${stBadge(sp)}</td><td class="num">${b.rateP.toFixed(2)}</td><td class="num">${b.rateC.toFixed(2)}</td>
        <td class="num" style="color:${b.index >= 1.5 ? '#3f9b4b' : b.index != null && b.index <= 0.67 ? '#d33a2c' : 'inherit'}"><b>${b.index != null ? b.index.toFixed(1) + '×' : '—'}</b></td><td class="num">${pct(b.midShareP)} / ${pct(b.midShareC)}</td></tr>`; }).join('')}</tbody></table>
      <h3>Midday ground temperature (camera sensor, °C)</h3>
      <table><thead><tr><th>Month</th><th class="num">Under panels</th><th class="num">Open ground</th><th class="num">Difference</th></tr></thead><tbody>
      ${tM.map(m => `<tr><td>${new Date(m.t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</td><td class="num">${m.tempP.toFixed(1)}</td><td class="num">${m.tempC.toFixed(1)}</td><td class="num">${(m.tempP - m.tempC).toFixed(1)}</td></tr>`).join('')}</tbody></table>
      <div class="explain" style="margin-top:12px"><b>Reading this.</b> An index above 1 means a species is more active under the panels than on open ground. Rising midday use in summer suggests the panels work as heat shelter. Higher use is not automatically good, though. Predators may follow prey under the rows, and panel-washing water can attract animals into the plant. Shade also changes how well heat-triggered cameras detect animals, so test detection rates at each site before drawing conclusions.</div>
      <p><b>Design levers to test:</b> keep native shrubs between rows, use wildlife-permeable fencing, avoid herbicides, add refuges for spiny-tailed lizard burrows, and leave corridors through large arrays.</p>
      <p class="muted">Demo data. The panel effect here is simulated to show how the analysis works.</p>`;
    const el2 = $('panelSpark'), W = el2.clientWidth || 400, H = el2.clientHeight || 110;
    const ms = u.months, mx = Math.max(1, ...ms.map(m => Math.max(m.panel, m.control)));
    const x = i => 6 + i * (W - 12) / Math.max(1, ms.length - 1), y = v => H - 16 - v / mx * (H - 28);
    const line = (k, c) => `<path d="M${ms.map((m, i) => `${x(i).toFixed(1)},${y(m[k]).toFixed(1)}`).join('L')}" fill="none" stroke="${c}" stroke-width="2.2"/>` + ms.map((m, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(m[k]).toFixed(1)}" r="2.5" fill="${c}"><title>${new Date(m.t).toLocaleDateString('en-GB', { month: 'short' })}: ${m[k]}</title></circle>`).join('');
    el2.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly detections under panels vs control">${line('control', '#c27a1a')}${line('panel', '#6b3fa0')}
      ${ms.map((m, i) => i % 2 === 0 ? `<text x="${x(i)}" y="${H - 2}" font-size="10" fill="#5d665f" text-anchor="middle">${new Date(m.t).toLocaleDateString('en-GB', { month: 'short' })}</text>` : '').join('')}<text x="6" y="11" font-size="10" fill="#5d665f">max ${mx}/month</text></svg>`;
  }

  function renderHistory() {
    const h = A.history(S.obs, S.layouts), ph = ['baseline', 'construction', 'operation'], nm = { baseline: 'Before (2024)', construction: 'During (2025)', operation: 'After (2026)' };
    const mx = Math.max(...ph.map(p => h.phases[p].inZone), 0.01);
    const rows = Object.entries(h.species).map(([sp, v]) => ({ sp, b: v.baseline || 0, c: v.construction || 0, o: v.operation || 0 }))
      .sort((a, b) => (BIO.isConcern(spOf(b.sp)) - BIO.isConcern(spOf(a.sp))) || b.b - a.b);
    const chg = r => r.b ? ((r.o - r.b) / r.b * 100) : null;
    $('tab-history').innerHTML = `<h2>Before, during and after construction</h2>
      <p class="muted">Verified records, normalised per month so phases of different length compare fairly. “Impact zone” = within 2 km of built PV blocks and roads.</p>
      <table><tr><th></th>${ph.map(p => `<th class="num">${nm[p]}</th>`).join('')}</tr>
      <tr><td>Obs. per month, whole region</td>${ph.map(p => `<td class="num">${h.phases[p].total.toFixed(1)}</td>`).join('')}</tr>
      <tr><td>Obs. per month, impact zone</td>${ph.map(p => `<td class="num">${h.phases[p].inZone.toFixed(1)}</td>`).join('')}</tr>
      <tr><td>Obs. per month, elsewhere</td>${ph.map(p => `<td class="num">${h.phases[p].outZone.toFixed(1)}</td>`).join('')}</tr>
      <tr><td>Species, whole region</td>${ph.map(p => `<td class="num">${h.phases[p].richness}</td>`).join('')}</tr>
      <tr><td>Species, impact zone</td>${ph.map(p => `<td class="num">${h.phases[p].richIn}</td>`).join('')}</tr>
      <tr><td>Shannon diversity H′</td>${ph.map(p => `<td class="num">${h.phases[p].H.toFixed(2)}</td>`).join('')}</tr></table>
      <h3>Detections per month in the impact zone</h3>
      ${ph.map(p => `<div style="margin:4px 0"><div class="row" style="margin:0;justify-content:space-between"><span>${nm[p]}</span><b>${h.phases[p].inZone.toFixed(1)}</b></div><div class="bar" style="width:${(h.phases[p].inZone / mx * 100).toFixed(1)}%;height:10px;background:${p === 'construction' ? '#d33a2c' : p === 'operation' ? '#f08c1a' : '#1f6fd1'}"></div></div>`).join('')}
      <h3>By species (obs. per month)</h3>
      <table><thead><tr><th>Species</th><th class="num">Before</th><th class="num">During</th><th class="num">After</th><th class="num">Change</th></tr></thead><tbody>
      ${rows.map(r => { const c = chg(r); return `<tr><td>${esc(spOf(r.sp).common)} ${stBadge(spOf(r.sp))}</td><td class="num">${r.b.toFixed(1)}</td><td class="num">${r.c.toFixed(1)}</td><td class="num">${r.o.toFixed(1)}</td>
        <td class="num" style="color:${c == null ? 'inherit' : c <= -20 ? '#d33a2c' : c >= 20 ? '#3f9b4b' : 'inherit'}">${c == null ? '—' : (c > 0 ? '+' : '') + c.toFixed(0) + '%'}</td></tr>`; }).join('')}</tbody></table>
      <p class="muted">Demo data includes a simulated construction impact so the comparison has something to show. Detection rates also depend on survey effort; normalise by camera-trap nights in real use.</p>`;
  }

  function renderAlerts() {
    const list = S.alerts.slice().sort((a, b) => (a.ack - b.ack) || b.t - a.t);
    $('tab-alerts').innerHTML = `<h2>Automatic alerts</h2>
      <p class="muted">Raised when a species of conservation concern is detected inside a PV layout (high) or within 2 km (medium). Breeding or nesting raises it to critical.</p>
      <div class="row"><button type="button" class="btn ghost small" data-act="ack-all">Acknowledge all</button></div>
      ${list.slice(0, 80).map(a => { const s = spOf(a.sp), o = S.obs.find(x => x.id === a.obs); return `<div class="card alert-${a.sev} ${a.ack ? 'acked' : ''}">
        <div class="row" style="margin:0;justify-content:space-between"><b>${esc(s.common)} ${stBadge(s)}</b><span class="lvl ${a.sev}">${a.sev}</span></div>
        <div>${a.d === 0 ? 'Inside' : a.d.toFixed(1) + ' km from'} <b>${esc(a.layout)}</b>${o && D.BREEDING.includes(o.beh) ? ' · ' + esc(o.beh) : ''}</div>
        <div class="muted">${fmtDT(a.t)} · ${o ? esc(SRC[o.src] || o.src) : ''}${a.unverified ? ' · unverified AI detection' : ''}${o && S.role === 'authority' ? ' · ' + esc(ll(o.lat, o.lng)) : ''}</div>
        <div class="row">${o ? `<button type="button" class="btn ghost small" data-act="show" data-id="${esc(o.id)}">Show on map</button>` : ''}${a.ack ? '' : `<button type="button" class="btn small" data-act="ack" data-id="${esc(a.id)}">Acknowledge</button>`}</div></div>`; }).join('') || '<p>No alerts. Start the live feed or add a layout to see alerts.</p>'}`;
  }

  /* ---------- AI identification ---------- */
  async function handleFiles(files) {
    const qEl = $('idQueue');
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const card = document.createElement('div'); card.className = 'card';
      card.innerHTML = `<b>${esc(file.name)}</b><div class="muted">Reading image…</div>`;
      qEl.prepend(card);
      try {
        const [prep, ex] = await Promise.all([AI.prepare(file), AI.exif(file)]);
        let lat = ex.lat != null ? ex.lat : parseFloat($('idLat').value), lng = ex.lng != null ? ex.lng : parseFloat($('idLng').value);
        if (!isFinite(lat) || !isFinite(lng)) throw new Error('Set a valid latitude and longitude.');
        if (!G.inRegion(lat, lng)) throw new Error(`Location ${ll(lat, lng)} is outside the Al Dhafra study area${ex.lat != null ? ' (from photo GPS)' : ''}.`);
        const formT = $('idTime').value ? new Date($('idTime').value).getTime() : Date.now();
        const t = ex.t || formT;
        card.querySelector('.muted').textContent = AI.mode === 'live' ? 'Identifying with the AI model…' : 'Identifying (simulated)…';
        const r = await AI.identify(prep, G.HABITATS[G.habitatAt(lat, lng)], file.name, { lat, lng, src: $('idSrc').value });
        if (r.sp === 'none') { card.innerHTML = `<div class="result"><img src="${esc(prep.thumb)}" alt=""><div><b>No organism detected</b><div class="muted">${esc(r.reasoning)}</div><div class="muted">Not saved.</div></div></div>`; continue; }
        const unlisted = spOf(r.sp).added;
        const status = r.conf >= 0.9 && !unlisted ? 'verified' : 'pending';
        const o = { id: 'UP-' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), sp: r.sp, lat: +lat.toFixed(5), lng: +lng.toFixed(5), t, src: $('idSrc').value,
          trap: null, conf: r.conf, status, method: status === 'verified' ? 'AI auto-accepted (≥ 0.90)' : 'Awaiting reviewer', ind: null, beh: r.beh, n: r.n,
          alt: r.alt, photo: prep.thumb, reasoning: r.reasoning, engine: r.engine, user: true };
        S.obs.push(o);
        const al = raiseAlert(o, true);
        save(); render();
        const s = spOf(o.sp);
        card.innerHTML = `<div class="result"><img src="${esc(prep.thumb)}" alt="${esc(s.common)}"><div>
          <b>${esc(s.common)}</b> ${stBadge(s)}<div class="sci">${esc(s.sci)}</div>
          <div>Confidence <span class="conf ${confCls(o.conf)}">${o.conf.toFixed(2)}</span> · ${o.n} in frame · ${esc(o.beh)}</div>
          <div class="muted">${esc(r.engine)} · ${esc(ll(o.lat, o.lng))}${ex.lat != null ? ' (photo GPS)' : ''} · ${fmtDT(o.t)}</div>
          ${o.alt.length ? `<div class="alts">Alternatives: ${o.alt.map(a => `${esc(spOf(a.sp).common)} ${a.conf.toFixed(2)}`).join(', ')}</div>` : ''}
          ${r.reasoning ? `<div class="muted">${esc(r.reasoning)}</div>` : ''}
          <div><b>${status === 'verified' ? 'Added to map (auto-accepted)' : 'Sent to verification queue'}</b>${unlisted ? ' · species not in catalogue' : ''}${al ? ` · <span class="lvl ${al.sev}">alert raised</span>` : ''}</div>
          <div class="row"><button type="button" class="btn ghost small" data-act="show" data-id="${esc(o.id)}">Show on map</button></div></div></div>`;
      } catch (e) {
        card.innerHTML = `<b>${esc(file.name)}</b><div style="color:#d33a2c">${esc(e && e.message ? e.message : 'Identification failed.')}</div>`;
      }
    }
  }

  /* ---------- export / import modal ---------- */
  let modalAction = null;
  function modal({ title, note, text, editable, action }) {
    $('modalTitle').textContent = title; $('modalNote').textContent = note || '';
    const ta = $('modalText'); ta.value = text || ''; ta.readOnly = !editable;
    modalAction = action || null;
    $('modalCopy').textContent = action ? action.label : 'Copy';
    $('modal').classList.remove('hidden'); ta.focus();
  }
  $('modalClose').onclick = () => $('modal').classList.add('hidden');
  $('modalCopy').onclick = async () => {
    if (modalAction) { modalAction.fn($('modalText').value); return; }
    try { await navigator.clipboard.writeText($('modalText').value); toast('Copied to clipboard.'); }
    catch (e) { $('modalText').select(); toast('Press Ctrl/Cmd+C to copy the selected text.'); }
  };
  function exportGeoJSON() {
    const feats = S.view.filtered.map(o => {
      const gen = hideExact(o), c = G.cellOf(o.lat, o.lng), s = spOf(o.sp);
      const at = gen ? [(c.s + c.n) / 2, (c.w + c.e) / 2] : [o.lat, o.lng];
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [+at[1].toFixed(5), +at[0].toFixed(5)] },
        properties: { id: o.id, species: s.common, scientific: s.sci, status_iucn: s.status, date: new Date(o.t).toISOString(), source: o.src, ai_confidence: o.conf,
          verification: o.status, count: o.n, behaviour: o.beh, individual: S.role === 'authority' ? o.ind : null, location_generalised: gen } };
    });
    modal({ title: 'Observations (GeoJSON)', note: `${feats.length} features · ${D.PHASES[S.phase].label}${S.role === 'developer' ? ' · sensitive species generalised' : ''}`, text: JSON.stringify({ type: 'FeatureCollection', features: feats }, null, 1) });
  }
  function exportCSV() {
    const rows = [['cell', 'lat_center', 'lng_center', 'level', 'score', 'species', 'shannon_H', 'verified_obs', 'last_obs', 'habitat', 'reasons']];
    Object.values(S.view.cells).forEach(c => rows.push([c.key, c.center[0].toFixed(2), c.center[1].toFixed(2), c.level, c.score, c.richness, c.H.toFixed(3), c.obs.length, new Date(c.last).toISOString().slice(0, 10), G.HABITATS[c.habitat], c.reasons.join('; ')]));
    modal({ title: 'Risk zones (CSV)', note: `${rows.length - 1} grid cells`, text: rows.map(r => r.map(v => /[",;\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(',')).join('\n') });
  }
  function importGeoJSON(txt) {
    let gj; try { gj = JSON.parse(txt); } catch (e) { toast('That is not valid JSON.'); return; }
    const feats = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [{ type: 'Feature', geometry: gj, properties: {} }];
    let n = 0;
    const conv = ring => ring.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(p => [+p[1], +p[0]]);
    (feats || []).forEach((f, i) => {
      const g = f && f.geometry, name = (f.properties && (f.properties.name || f.properties.Name)) || `Imported layout ${S.layouts.length + 1}`;
      if (!g) return;
      const polys = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      polys.forEach((r, k) => { let c = conv(r); if (c.length > 1 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1]) c.pop(); if (c.length >= 3) { S.layouts.push({ id: 'u' + Date.now().toString(36) + i + k, name: String(name).slice(0, 80), type: 'polygon', coords: c, built: false, user: true }); n++; } });
      lines.forEach((r, k) => { const c = conv(r); if (c.length >= 2) { S.layouts.push({ id: 'u' + Date.now().toString(36) + 'l' + i + k, name: String(name).slice(0, 80), type: 'line', buffer_km: 0.5, coords: c, built: false, user: true }); n++; } });
    });
    if (!n) { toast('No Polygon or LineString geometry found (coordinates must be [lng, lat]).'); return; }
    S.obs.filter(o => o.t > D.DATA_END - 90 * 864e5).forEach(o => raiseAlert(o, false));
    $('modal').classList.add('hidden'); save(); setTab('pv'); render(); toast(`Imported ${n} layout${n > 1 ? 's' : ''}.`);
  }

  /* ---------- live feed ---------- */
  function toggleLive() {
    if (S.live) { clearInterval(S.live); S.live = null; $('live').textContent = 'Start live feed'; return; }
    S.live = setInterval(() => {
      const o = D.genLive(S.layouts); S.obs.push(o); S.liveCount++;
      raiseAlert(o, true); save(); scheduleRender();
      $('live').textContent = `Stop live feed · ${S.liveCount} new`;
    }, 4000);
    $('live').textContent = 'Stop live feed';
    toast('Live feed started: simulated camera-trap and drone detections every 4 seconds.');
  }

  function toast(msg, cls) {
    const t = document.createElement('div'); t.className = 'toast ' + (cls || ''); t.textContent = msg;
    $('toasts').appendChild(t); setTimeout(() => t.remove(), 6000);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  }

  /* ---------- render loop ---------- */
  let rafId = 0;
  function scheduleRender() { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(render); }
  function render() {
    compute(); renderMap(); renderTab();
    document.querySelectorAll('#role button').forEach(b => b.classList.toggle('on', b.dataset.role === S.role));
    const note = $('spFilterNote');
    if (S.spFilter) { note.classList.remove('hidden'); note.innerHTML = `Showing only <b>${esc(spOf(S.spFilter).common)}</b> <button type="button" class="btn ghost small" data-act="sp-clear">Show all</button>`; }
    else note.classList.add('hidden');
  }

  /* ---------- events ---------- */
  $('phase').innerHTML = Object.entries(D.PHASES).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join('');
  $('phase').onchange = e => { S.phase = e.target.value; render(); };
  document.querySelectorAll('#role button').forEach(b => b.onclick = () => { S.role = b.dataset.role; map.closePopup(); save(); render(); });
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  document.querySelectorAll('#layers input').forEach(i => i.onchange = () => { S.layers[i.dataset.layer] = i.checked; renderMap(); });
  $('live').onclick = toggleLive;
  $('drawPoly').onclick = () => saveDraft('polygon');
  $('drawLine').onclick = () => saveDraft('line');
  $('drawUndo').onclick = () => { if (S.draft) { S.draft.pop(); grp.draft.clearLayers(); drawDraft(); } };
  $('drawCancel').onclick = endDraw;
  $('pickBtn').onclick = () => { endDraw(); S.picking = true; map.closePopup(); $('pickbar').classList.remove('hidden'); map.getContainer().classList.add('drawing'); };
  $('pickCancel').onclick = () => { S.picking = false; $('pickbar').classList.add('hidden'); map.getContainer().classList.remove('drawing'); };
  $('files').onchange = e => { handleFiles([...e.target.files]); e.target.value = ''; };
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handleFiles([...e.dataTransfer.files]));
  const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  $('idTime').value = now.toISOString().slice(0, 16);

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    if (act === 'sp-filter') { S.spFilter = S.spFilter === id ? null : id; render(); }
    else if (act === 'sp-clear') { S.spFilter = null; render(); }
    else if (act === 'show') { const o = S.obs.find(x => x.id === id); if (o) { if (S.spFilter && S.spFilter !== o.sp) { S.spFilter = null; render(); } flyTo(o); } }
    else if (act === 'v-ok') decide(id, 'verified');
    else if (act === 'v-no') decide(id, 'rejected');
    else if (act === 'v-set') decide(id, 'verified', b.dataset.sp);
    else if (act === 'v-fix') { const s = $('sel-' + id); if (s) decide(id, 'verified', s.value); }
    else if (act === 'pv-open') { map.closePopup(); setTab('pv'); }
    else if (act === 'draw') startDraw();
    else if (act === 'import') modal({ title: 'Import PV layout (GeoJSON)', note: 'Paste a Polygon, MultiPolygon, LineString or FeatureCollection. Coordinates in [longitude, latitude] (WGS84).', text: '', editable: true, action: { label: 'Import', fn: importGeoJSON } });
    else if (act === 'zoom-layout') { const l = S.layouts.find(x => x.id === id); if (l) map.fitBounds(L.latLngBounds(l.coords), { padding: [60, 60], maxZoom: 12 }); }
    else if (act === 'del-layout') { S.layouts = S.layouts.filter(x => x.id !== id); S.alerts = S.alerts.filter(a => a.layoutId !== id); save(); render(); }
    else if (act === 'ack') { const a = S.alerts.find(x => x.id === id); if (a) { a.ack = true; S.acks[id] = 1; save(); renderTab(); } }
    else if (act === 'ack-all') { S.alerts.forEach(a => { a.ack = true; S.acks[a.id] = 1; }); save(); renderTab(); }
    else if (act === 'export-geojson') exportGeoJSON();
    else if (act === 'export-csv') exportCSV();
  });
  window.addEventListener('resize', () => { if (S.tab === 'overview') drawSpark(); });

  /* ---------- boot ---------- */
  load();
  S.obs.sort((a, b) => a.t - b.t);
  S.obs.filter(o => o.t > D.DATA_END - 120 * 864e5 || o.user || o.live).forEach(o => raiseAlert(o, false));
  render();
  AI.init().then(mode => {
    const p = $('aiStatus');
    p.textContent = mode === 'live' ? (/simulated|demo/i.test(AI.engineName) ? 'AI: engine connected (demo model)' : 'AI: model connected') : 'AI: demo mode (simulated IDs)';
    p.className = 'pill ' + (mode === 'live' ? 'on' : 'demo');
  });
}
