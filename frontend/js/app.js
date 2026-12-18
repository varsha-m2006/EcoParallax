/* EcoParallax web app: map, tabs, sign-in, and sync with the backend (or an offline demo). */
{
  const G = BIO.geo, D = BIO.data, A = BIO.analysis, AI = BIO.ai, API = BIO.api;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtD = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDT = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ll = (lat, lng) => `${(+lat).toFixed(4)}°N, ${(+lng).toFixed(4)}°E`;
  const spOf = id => BIO.SP[id] || { id, common: id, sci: '', kind: 'fauna', status: 'NE' };
  const SRC = { camera: 'Camera trap', drone: 'Drone', field: 'Field researcher', upload: 'Upload' };
  const LEVEL = { high: 'High concern', moderate: 'Moderate concern', low: 'Lower concern', unknown: 'Data gap' };
  const COL = { high: '#c8371f', moderate: '#e08a1e', low: '#4f8f3a', unknown: '#8b8178' };
  const ROLE = { developer: 'Solar developer', authority: 'Environmental authority', citizen: 'Citizen spotter' };
  const STORE = 'ecoparallax-local-v1';
  const confCls = c => c >= 0.9 ? 'highc' : c >= 0.75 ? 'midc' : 'lowc';
  const stBadge = s => `<span class="st ${esc(s.status)}" title="${esc((BIO.STATUS[s.status] || BIO.STATUS.NE).label)}">${esc(s.status)}</span>${s.national ? ' <span class="np" title="Nationally protected / priority species">NP</span>' : ''}`;
  const pct = x => Math.round(x * 100) + '%';
  const isSim = o => !!o && (o.live || /^LV-/.test(o.id || ''));   /* records from the simulated demo live feed */
  const srcLabel = o => (SRC[o.src] || o.src) + (isSim(o) ? ' (simulated demo)' : '');
  const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  /* ---------- state ---------- */
  const S = {
    mode: 'local', role: null, user: null, phase: 'all', tab: 'overview',
    obs: [], traps: [], layouts: [], alerts: [], acks: {}, decisions: {},
    layers: { sat: true, risk: true, obs: true, hotspots: true, pv: true, traps: false, pending: true },
    spFilter: null, live: null, liveCount: 0, draft: null, picking: false, view: null,
    thumbs: {}, idResults: [], idForm: { lat: '23.62000', lng: '53.30000', src: 'camera', time: nowLocal() },
    lastSeq: 0, seenAlerts: new Set(), poll: null, idRendered: false
  };
  const photo = o => S.thumbs[o.id] || (o.photo && /^(data:image\/|https:\/\/)/.test(o.photo) ? o.photo : BIO.placeholderPhoto(o.sp));
  document.addEventListener('error', e => { const im = e.target; if (im.tagName === 'IMG' && im.dataset.sp && !im.dataset.fb) { im.dataset.fb = 1; im.src = BIO.placeholderPhoto(im.dataset.sp); } }, true);
  const ensureSpecies = o => {
    if (!BIO.SP[o.sp]) {
      const s = { id: o.sp, common: o.common || o.sp, sci: '', kind: 'fauna', group: 'Unlisted', status: 'NE', centers: [], rate: 0, maxGroup: 1, added: true };
      BIO.SPECIES.push(s); BIO.SP[s.id] = s;
    }
  };

  /* ---------- alerts (one shape for both modes) ---------- */
  const fromServerAlert = a => ({ id: a.id, obs: a.obs, sp: a.sp, layoutId: a.layout, layoutName: a.layout_name, d: a.distance_km, sev: a.severity, t: a.t, unverified: a.unverified, ack: a.ack });
  function raiseLocalAlert(o, notify) {
    const a = A.alertFor(o, S.layouts);
    if (!a) return null;
    const x = { id: a.id, obs: a.obs, sp: a.sp, layoutId: a.layoutId, layoutName: a.layout, d: a.d, sev: a.sev, t: a.t, unverified: a.unverified, ack: !!S.acks[a.id] };
    const i = S.alerts.findIndex(y => y.id === x.id);
    if (i >= 0) { S.alerts[i] = Object.assign(S.alerts[i], { sev: x.sev, unverified: x.unverified }); return S.alerts[i]; }
    S.alerts.push(x);
    if (notify) alertToast(x);
    S.seenAlerts.add(x.id);
    return x;
  }
  function alertToast(a) {
    toast(`${a.sev === 'critical' ? 'Critical' : a.sev === 'high' ? 'High' : 'Medium'} alert: ${spOf(a.sp).common} ${a.d === 0 ? 'inside' : (+a.d).toFixed(1) + ' km from'} ${a.layoutName}`, a.sev);
  }

  /* ---------- offline demo storage ---------- */
  async function localInit() {
    let real = null;
    if (window.ECOPARALLAX_OFFLINE_DATA !== 'demo') {
      try {
        $('signinNote').textContent = 'Loading real public wildlife records for Al Dhafra from GBIF…';
        real = await BIO.gbif.load(2500, n => { $('signinNote').textContent = `Loading real public wildlife records from GBIF… ${n}`; });
      } catch (e) { real = null; }
    }
    if (real && real.length) {
      S.obs = real; S.traps = []; S.dataSource = 'gbif';
      S.layouts = D.LAYOUTS.map(l => Object.assign({ created_by: 'system' }, l, { built: false, name: l.name.replace('PV ', 'Example ').replace(' (proposed, ', ' (') }));
    } else {
      const gen = D.generate();
      S.obs = gen.obs; S.traps = gen.traps; S.dataSource = 'demo';
      S.layouts = D.LAYOUTS.map(l => Object.assign({ created_by: 'system' }, l));
    }
    let st = null;
    try { st = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { st = null; }
    if (st) {
      (st.species || []).forEach(s => { if (!BIO.SP[s.id]) { BIO.SPECIES.push(s); BIO.SP[s.id] = s; } });
      (st.added || []).forEach(o => { if (BIO.SP[o.sp] && !S.obs.some(x => x.id === o.id)) S.obs.push(o); });
      S.decisions = st.decisions || {};
      Object.entries(S.decisions).forEach(([id, d]) => { const o = S.obs.find(x => x.id === id); if (o) Object.assign(o, d); });
      (st.layouts || []).forEach(l => S.layouts.push(l));
      S.acks = st.acks || {};
      if (st.role) S.role = st.role;
    }
    S.obs.sort((a, b) => a.t - b.t);
    const newest = Math.max(0, ...S.obs.map(o => o.t));
    S.obs.filter(o => o.t > Math.min(D.DATA_END, newest) - 120 * 864e5 || o.user || o.live).forEach(o => raiseLocalAlert(o, false));
  }
  let saveTimer = null;
  function save() {
    if (S.mode !== 'local') return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const added = S.obs.filter(o => o.user || o.live).slice(-300);
      const keep = added.filter(o => o.photo).slice(-25).map(o => o.id);
      const st = { role: S.role, decisions: S.decisions, acks: S.acks, layouts: S.layouts.filter(l => l.created_by === 'you'),
        species: BIO.SPECIES.filter(s => s.added), added: added.map(o => keep.includes(o.id) ? o : Object.assign({}, o, { photo: null })) };
      try { localStorage.setItem(STORE, JSON.stringify(st)); } catch (e) { /* storage unavailable or full */ }
    }, 400);
  }

  /* ---------- server sync ---------- */
  function mergeObs(list) {
    let changed = 0;
    const idx = new Map(S.obs.map((o, i) => [o.id, i]));
    list.forEach(o => {
      ensureSpecies(o);
      if (idx.has(o.id)) S.obs[idx.get(o.id)] = o; else { S.obs.push(o); changed++; }
      S.lastSeq = Math.max(S.lastSeq, o.seq || 0);
    });
    if (changed) S.obs.sort((a, b) => a.t - b.t);
    return changed;
  }
  async function serverLoad() {
    const [species, obs, traps, layouts, alerts] = await Promise.all([API.req('/species'), API.observations(0), API.traps(), API.layouts(), API.alerts()]);
    species.forEach(s => { if (!BIO.SP[s.id]) { const x = { id: s.id, common: s.common, sci: s.sci, kind: s.kind, group: s.group, status: BIO.STATUS[s.status] ? s.status : 'NE', national: s.national, breed: s.breed_months, centers: [], rate: 0, maxGroup: 1, added: true }; BIO.SPECIES.push(x); BIO.SP[x.id] = x; } });
    S.dataSource = (API.health && API.health.data_source) || 'demo';
    S.obs = []; S.lastSeq = 0; mergeObs(obs);
    S.traps = traps; S.layouts = layouts; S.alerts = alerts.map(fromServerAlert);
    S.alerts.forEach(a => S.seenAlerts.add(a.id));
  }
  async function pull() {
    if (S.mode !== 'server' || !API.token) return;
    try {
      const [obs, alerts] = await Promise.all([API.observations(S.lastSeq), API.alerts()]);
      const before = S.alerts.map(a => a.id + a.ack + a.sev).join();
      const added = mergeObs(obs) + obs.length;
      S.alerts = alerts.map(fromServerAlert);
      S.alerts.forEach(a => { if (!S.seenAlerts.has(a.id)) { S.seenAlerts.add(a.id); if (!a.ack) alertToast(a); } });
      if (added || before !== S.alerts.map(a => a.id + a.ack + a.sev).join()) scheduleRender();
    } catch (e) { /* offline for a moment; next poll retries */ }
  }

  /* ---------- derived view ---------- */
  function compute() {
    const win = A.windowObs(S.obs.filter(o => o.status !== 'rejected'), S.phase);
    const verified = win.filter(o => o.status === 'verified');
    S.view = { win, verified, filtered: S.spFilter ? win.filter(o => o.sp === S.spFilter) : win, cells: A.riskCells(verified) };
  }
  const hideExact = o => S.role !== 'authority' && BIO.isSensitive(spOf(o.sp));

  /* ---------- map ---------- */
  const map = L.map('map', { minZoom: 6, maxZoom: 16, zoomSnap: 0.5, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.fitBounds(L.latLngBounds(G.REGION), { padding: [10, 10] });
  [['base', 250], ['risk', 400], ['green', 402], ['hot', 405], ['pv', 410], ['obsP', 420]].forEach(([n, z]) => { map.createPane(n).style.zIndex = z; });
  map.getPane('base').style.pointerEvents = 'none';
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 18, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
  const schematic = L.layerGroup(), outline = L.layerGroup().addTo(map);
  (function basemap() {
    const o = { pane: 'base', interactive: false };
    L.polygon(G.SEA, Object.assign({ stroke: false, fillColor: '#a9c7d6', fillOpacity: .85 }, o)).addTo(schematic);
    L.polygon(G.REGION, Object.assign({ stroke: false, fillColor: '#ecd3a8', fillOpacity: .78 }, o)).addTo(schematic);
    L.polygon([[22.98, 51.66], [22.98, 54.63], [22.65, 55.05], [22.62, 52.60], [22.95, 51.58]], Object.assign({ stroke: false, fillColor: '#dcae74', fillOpacity: .6 }, o)).addTo(schematic);
    L.polygon(G.SABKHA, Object.assign({ color: '#bdb39c', weight: 1, dashArray: '4 4', fillColor: '#f1ebdd', fillOpacity: .85 }, o)).addTo(schematic);
    L.polyline(G.LIWA, Object.assign({ color: '#7f9f5c', weight: 10, opacity: .7, lineCap: 'round' }, o)).addTo(schematic);
    G.ROADS.forEach(r => L.polyline(r.pts, Object.assign({ color: '#7d705e', weight: 2, opacity: .9 }, o)).addTo(schematic));
    L.polygon(G.REGION, Object.assign({ color: '#fff3df', weight: 2, dashArray: '6 5', fill: false }, o)).addTo(outline);
    const lbl = (at, text, cls) => L.marker(at, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'lbl ' + cls, html: esc(text), iconSize: null }) }).addTo(outline);
    G.TOWNS.forEach(t => lbl(t.at, t.name, 'lbl-town'));
    G.LABELS.forEach(t => lbl(t.at, t.name, t.cls));
    lbl([23.02, 53.55], 'Liwa Oasis', 'lbl-area');
  })();
  let tileOk = false, tileErr = 0;
  sat.on('tileload', () => { tileOk = true; });
  sat.on('tileerror', () => { tileErr++; });
  function setBase() {
    if (S.layers.sat) { map.removeLayer(schematic); sat.addTo(map); $('map').classList.add('sat'); }
    else { map.removeLayer(sat); schematic.addTo(map); $('map').classList.remove('sat'); }
  }
  setBase();
  setTimeout(() => {
    if (S.layers.sat && !tileOk) {
      S.layers.sat = false; document.querySelector('[data-layer=sat]').checked = false; setBase();
      toast('Satellite imagery isn\'t reachable from here, so the map shows the schematic basemap.');
    }
  }, 6000);
  const grp = { risk: L.layerGroup().addTo(map), green: L.layerGroup().addTo(map), hot: L.layerGroup().addTo(map), pv: L.layerGroup().addTo(map), obs: L.layerGroup().addTo(map), traps: L.layerGroup().addTo(map), draft: L.layerGroup().addTo(map) };

  function cellPopup(c) {
    const ids = Object.keys(c.sp).sort((a, b) => ((BIO.STATUS[spOf(b).status] || {}).w - (BIO.STATUS[spOf(a).status] || {}).w) || c.sp[b].n - c.sp[a].n);
    const top = ids.map(spOf)[0];
    const seen = new Set(), thumbs = [];
    c.obs.slice().sort((a, b) => b.t - a.t).forEach(o => { if (thumbs.length < 3 && !seen.has(o.sp)) { seen.add(o.sp); thumbs.push(o); } });
    return `<div class="pop"><h4>Zone ${esc(ll(c.center[0], c.center[1]))}</h4>
      <span class="lvl ${c.level}">${LEVEL[c.level]}</span>${c.hotspot ? ' <span class="lvl unknown">Diversity hotspot</span>' : ''}
      <dl><dt>Habitat</dt><dd>${esc(G.HABITATS[c.habitat])}</dd>
      <dt>Extent</dt><dd>${c.s.toFixed(1)}–${c.n.toFixed(1)}°N, ${c.w.toFixed(1)}–${c.e.toFixed(1)}°E (≈10×10 km)</dd>
      <dt>Verified sightings</dt><dd>${c.obs.length}</dd><dt>Species</dt><dd>${c.richness} (Shannon H′ ${c.H.toFixed(2)})</dd>
      <dt>Last sighting</dt><dd>${fmtD(c.last)}</dd><dt>Highest status</dt><dd>${top ? stBadge(top) + ' ' + esc(top.common) : '—'}</dd>
      <dt>Risk score</dt><dd>${c.score}</dd></dl>
      <b>Why this level</b><ul>${c.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      <div class="thumbs">${thumbs.map(o => `<img src="${esc(photo(o))}" data-sp="${esc(o.sp)}" alt="${esc(spOf(o.sp).common)}">`).join('')}</div>
      <table><tr><th>Species</th><th class="num">Verified</th><th class="num">Last seen</th></tr>
      ${ids.map(id => { const s = spOf(id), r = c.sp[id]; return `<tr><td>${esc(s.common)} ${stBadge(s)}${r.breeding ? ' <b title="breeding / nesting recorded">B</b>' : ''}</td><td class="num">${r.n}</td><td class="num">${fmtD(r.last)}</td></tr>`; }).join('')}</table>
      ${S.role !== 'authority' ? '<p class="muted">Exact locations of sensitive species are generalised to this 10 km zone.</p>' : ''}</div>`;
  }
  function obsPopup(o) {
    const s = spOf(o.sp), gen = hideExact(o), c = G.cellOf(o.lat, o.lng);
    const pos = gen ? `Approximate: zone ${ll((c.s + c.n) / 2, (c.w + c.e) / 2)}` : ll(o.lat, o.lng);
    return `<div class="pop"><h4>${esc(s.common)} ${stBadge(s)}</h4><div class="sci">${esc(s.sci)}</div>
      <img class="photo" src="${esc(photo(o))}" data-sp="${esc(o.sp)}" alt="${esc(s.common)}">${o.attribution ? `<div class="credit">Photo and record: ${esc(o.attribution)}</div>` : ''}
      <dl><dt>Record</dt><dd>${esc(o.id)}</dd><dt>Date</dt><dd>${fmtDT(o.t)}</dd><dt>GPS</dt><dd>${esc(pos)}</dd>
      <dt>Habitat</dt><dd>${esc(G.HABITATS[G.habitatAt(o.lat, o.lng)])}</dd>
      <dt>Source</dt><dd>${esc(srcLabel(o))}${o.trap && !gen ? ' · ' + esc(o.trap) : ''}</dd>
      <dt>AI confidence</dt><dd><span class="conf ${confCls(o.conf)}">${(+o.conf).toFixed(2)}</span></dd>
      <dt>Status</dt><dd>${esc(o.status)}: ${esc(o.method)}</dd>
      <dt>Count</dt><dd>${o.n} ${s.kind === 'flora' ? 'plant(s)' : 'animal(s)'}</dd><dt>Behaviour</dt><dd>${esc(o.beh)}</dd>
      ${o.ind && S.role === 'authority' ? `<dt>Individual</dt><dd>${esc(o.ind)}</dd>` : ''}
      <dt>Conservation</dt><dd>${esc((BIO.STATUS[s.status] || BIO.STATUS.NE).label)}${s.national ? '; nationally protected' : ''}</dd></dl>
      ${o.reasoning ? `<p class="muted">${esc(o.engine || 'AI')}: ${esc(o.reasoning)}</p>` : ''}
      ${o.link && /^https:\/\//.test(o.link) ? `<a href="${esc(o.link)}" target="_blank" rel="noopener">View the original record on GBIF</a>` : ''}</div>`;
  }
  function layoutPopup(l) {
    const r = A.conflicts(l, S.view.verified, S.view.cells);
    return `<div class="pop"><h4>${esc(l.name)}</h4><span class="lvl ${r.level}">${LEVEL[r.level]}</span>
      <dl><dt>Footprint</dt><dd>${esc(r.size)}</dd><dt>Status</dt><dd>${l.built ? 'Built' : 'Proposed'}</dd>
      <dt>Inside</dt><dd>${r.inside} verified sightings</dd><dt>Within 2 km</dt><dd>${r.near} verified sightings</dd></dl>
      <p>${esc(r.rec)}</p><button type="button" class="btn small" data-act="pv-open">Open in Solar planning</button></div>`;
  }

  /* Green zones: lower-concern cells with real survey records, not a diversity hotspot, and with no
     high- or moderate-concern cell next to them. Areas with no records are data gaps, never green. */
  function greenZones() {
    const C = S.view.cells;
    return Object.values(C).filter(c => {
      if (c.level !== 'low' || c.hotspot) return false;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const n = C[(c.i + a) + ':' + (c.j + b)];
        if (n && n !== c && (n.level === 'high' || n.level === 'moderate')) return false;
      }
      return true;
    });
  }
  const cellKm2 = c => Math.abs(c.n - c.s) * 111 * Math.abs(c.e - c.w) * 111 * Math.cos((c.s + c.n) / 2 * Math.PI / 180);
  function greenPopup(c) {
    return `<div class="pop"><h4>Green zone</h4><span class="lvl low">Suggested area for panels</span>
      <p>Only common species have been verified here, it is not a diversity hotspot, and no high- or moderate-concern zone touches it.</p>
      <dl><dt>Area</dt><dd>about ${cellKm2(c).toFixed(1)} km²</dd><dt>Species recorded</dt><dd>${c.richness}</dd><dt>Records</dt><dd>${c.obs.length}</dd></dl>
      <p class="muted">A green zone is a starting point, not a permit: run a pre-construction survey before building.</p>
      <button type="button" class="btn small" data-act="pv-open">Open in Solar planning</button></div>`;
  }
  function greenToast() {
    const g = greenZones();
    toast(g.length ? `${g.length} green zones shown · about ${Math.round(g.reduce((t, c) => t + cellKm2(c), 0))} km² with lower wildlife concern` : 'No green zones for this period: every recorded area is near a concern zone');
  }

  function renderMap() {
    Object.values(grp).forEach(g => g.clearLayers());
    const V = S.view, cells = Object.values(V.cells);
    if (S.layers.risk) cells.forEach(c => L.rectangle([[c.s, c.w], [c.n, c.e]], { pane: 'risk', color: COL[c.level], weight: .7, fillColor: COL[c.level], fillOpacity: S.layers.sat ? .45 : .38 })
      .bindPopup(() => cellPopup(c), { maxWidth: 340 }).addTo(grp.risk));
    if (S.layers.green) greenZones().forEach(c => L.rectangle([[c.s, c.w], [c.n, c.e]], { pane: 'green', color: '#2fd35a', weight: 2.5, fillColor: '#2fd35a', fillOpacity: .42 })
      .bindPopup(() => greenPopup(c), { maxWidth: 340 }).addTo(grp.green));
    if (S.layers.hotspots) cells.filter(c => c.hotspot).forEach(c => L.rectangle([[c.s, c.w], [c.n, c.e]], { pane: 'hot', color: S.layers.sat ? '#fff' : '#1b1b1b', weight: 2.5, dashArray: '6 4', fill: false })
      .bindPopup(() => cellPopup(c), { maxWidth: 340 }).addTo(grp.hot));
    if (S.layers.pv) S.layouts.forEach(l => {
      const o = { pane: 'pv', color: l.built ? '#1d1d1d' : '#6b3fa0', weight: l.type === 'line' ? 5 : 3, dashArray: l.built ? null : '7 5', fillColor: l.built ? '#1b2a4a' : '#6b3fa0', fillOpacity: .3 };
      (l.type === 'line' ? L.polyline(l.coords, o) : L.polygon(l.coords, o)).bindPopup(() => layoutPopup(l), { maxWidth: 340 }).addTo(grp.pv);
    });
    if (S.layers.obs) {
      const genCells = {};
      V.filtered.forEach(o => {
        if (o.status === 'pending' && !S.layers.pending) return;
        if (hideExact(o) || o.location_generalised) {
          const c = G.cellOf(o.lat, o.lng), g = genCells[c.key] || (genCells[c.key] = { c, sp: {} });
          g.sp[o.sp] = (g.sp[o.sp] || 0) + 1; return;
        }
        const concern = BIO.isConcern(spOf(o.sp)), pend = o.status === 'pending';
        L.circleMarker([o.lat, o.lng], { pane: 'obsP', radius: concern ? 5.5 : 4, color: S.layers.sat ? '#fff' : (concern ? '#0b3d7a' : '#1f6fd1'), weight: pend ? 2 : 1,
          fillColor: '#1f6fd1', fillOpacity: pend ? 0 : .85 }).bindPopup(() => obsPopup(o), { maxWidth: 340 }).addTo(grp.obs);
      });
      Object.values(genCells).forEach(g => {
        const c = g.c;
        L.marker([(c.s + c.n) / 2, (c.w + c.e) / 2], { icon: L.divIcon({ className: 'gen-icon', iconSize: [13, 13] }) })
          .bindPopup(`<div class="pop"><h4>Sensitive species present</h4><p class="muted">Location shown to the nearest 10 km zone to protect these species.</p><ul>${Object.entries(g.sp).map(([id, n]) => `<li>${esc(spOf(id).common)} ${stBadge(spOf(id))}: ${n} sightings</li>`).join('')}</ul></div>`, { maxWidth: 340 })
          .addTo(grp.obs);
      });
    }
    if (S.layers.traps) S.traps.forEach(t => {
      if (S.role !== 'authority' && !t.micro && BIO.isSensitive(spOf(t.sp))) return;
      const n = S.view.win.filter(o => o.trap === t.id).length;
      L.marker([t.lat, t.lng], { icon: L.divIcon({ className: 'trap-icon' + (t.micro ? ' ' + t.micro : ''), html: t.micro === 'panel' ? 'P' : t.micro === 'control' ? 'C' : 'CT', iconSize: [16, 14] }) })
        .bindPopup(`<div class="pop"><h4>${esc(t.id)}</h4><dl><dt>Type</dt><dd>${t.micro === 'panel' ? 'Under-panel camera' : t.micro === 'control' ? 'Open-ground control camera' : 'Camera trap'}</dd><dt>Position</dt><dd>${esc(ll(t.lat, t.lng))}</dd><dt>Detections</dt><dd>${n} in period</dd></dl></div>`).addTo(grp.traps);
    });
    drawDraft();
  }
  function flyTo(o) {
    const c = G.cellOf(o.lat, o.lng), gen = hideExact(o) || o.location_generalised;
    const at = gen ? [(c.s + c.n) / 2, (c.w + c.e) / 2] : [o.lat, o.lng];
    map.setView(at, gen ? 10 : 12);
    L.popup({ maxWidth: 340 }).setLatLng(at).setContent(obsPopup(o)).openOn(map);
  }

  /* ---------- drawing layouts and picking locations ---------- */
  function drawDraft() {
    if (!S.draft) return;
    const pts = S.draft;
    if (pts.length > 1) L.polyline(pts, { pane: 'pv', color: '#6b3fa0', weight: 3, dashArray: '4 4' }).addTo(grp.draft);
    pts.forEach(p => L.circleMarker(p, { pane: 'pv', radius: 4, color: '#6b3fa0', fillColor: '#fff', fillOpacity: 1 }).addTo(grp.draft));
    $('drawMsg').textContent = `${pts.length} point${pts.length === 1 ? '' : 's'}: click the map to add more.`;
  }
  function startDraw() { S.draft = []; S.picking = false; $('drawbar').classList.remove('hidden'); $('pickbar').classList.add('hidden'); $('drawName').value = ''; map.closePopup(); $('map').classList.add('drawing'); renderMap(); }
  function endDraw() { S.draft = null; $('drawbar').classList.add('hidden'); if (!S.picking) $('map').classList.remove('drawing'); grp.draft.clearLayers(); }
  const toGeometry = (type, coords) => type === 'line'
    ? { type: 'LineString', coordinates: coords.map(p => [p[1], p[0]]) }
    : { type: 'Polygon', coordinates: [coords.map(p => [p[1], p[0]]).concat([[coords[0][1], coords[0][0]]])] };
  async function addLayout(name, type, coords) {
    if (S.mode === 'server') {
      const out = await API.addLayout(name, toGeometry(type, coords));
      out.forEach(l => S.layouts.push(l));
      await pull();
    } else {
      S.layouts.push({ id: 'u' + Date.now().toString(36) + Math.floor(Math.random() * 1e3), name, type, coords, buffer_km: type === 'line' ? 0.5 : undefined, built: false, created_by: 'you' });
      S.obs.filter(o => o.t > D.DATA_END - 90 * 864e5).forEach(o => raiseLocalAlert(o, false));
      save();
    }
  }
  async function saveDraft(type) {
    const need = type === 'line' ? 2 : 3;
    if (S.draft.length < need) { toast(`Add at least ${need} points first.`); return; }
    const name = $('drawName').value.trim() || `New ${type === 'line' ? 'route' : 'solar area'} ${S.layouts.length + 1}`;
    const coords = S.draft.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
    endDraw();
    try { await addLayout(name, type, coords); setTab('pv'); render(); toast(`“${name}” added. Conflict check updated.`); }
    catch (e) { toast(e.message); }
  }
  map.on('click', e => {
    if (S.draft) { S.draft.push([e.latlng.lat, e.latlng.lng]); grp.draft.clearLayers(); drawDraft(); return; }
    if (S.picking) {
      S.idForm.lat = e.latlng.lat.toFixed(5); S.idForm.lng = e.latlng.lng.toFixed(5);
      S.picking = false; $('pickbar').classList.add('hidden'); $('map').classList.remove('drawing');
      L.circleMarker(e.latlng, { radius: 7, color: '#6b3fa0', weight: 3, fill: false }).addTo(grp.draft);
      setTimeout(() => grp.draft.clearLayers(), 2500);
      if (S.tab === 'identify') { $('idLat').value = S.idForm.lat; $('idLng').value = S.idForm.lng; }
    }
  });
  const canDelete = l => l.created_by && l.created_by !== 'system' && (S.mode === 'local' || S.role === 'authority' || (S.user && l.created_by === S.user.email));

  /* ---------- panel slots (layout: 3 cards, middle card, big card) ---------- */
  const head = (title, right) => `<div class="card-h"><h3>${title}</h3>${right ? `<span class="muted">${right}</span>` : ''}</div>`;
  const kpi = (label, num, sub, cls) => `<div class="k-label">${label}</div><div class="k-num ${cls || ''}">${num}</div><div class="k-sub">${sub || ''}</div>`;
  function slots(a, b, c, mid, big) { $('sA').innerHTML = a; $('sB').innerHTML = b; $('sC').innerHTML = c; $('sMid').innerHTML = mid; $('sBig').innerHTML = big; }

  function setTab(t) {
    if (S.role === 'citizen') t = 'identify';
    S.tab = t; S.idRendered = false;
    document.querySelectorAll('.tabstrip button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    renderTab();
  }
  function renderTab() {
    ({ overview: renderOverview, identify: renderIdentify, verify: renderVerify, pv: renderPV, history: renderHistory, panels: renderPanels, alerts: renderAlerts })[S.tab]();
    $('verifyBadge').textContent = S.role === 'authority' ? (S.obs.filter(o => o.status === 'pending').length || '') : '';
    $('alertBadge').textContent = S.alerts.filter(a => !a.ack).length || '';
  }

  function renderOverview() {
    const V = S.view, ss = A.speciesStats(V.win, S.phase), vs = A.speciesStats(V.verified, S.phase), cells = Object.values(V.cells);
    const threatened = vs.filter(s => (BIO.STATUS[spOf(s.sp).status] || {}).threatened).length;
    const max = Math.max(1, ...ss.map(s => s.obs));
    slots(
      kpi('Verified sightings', V.verified.length.toLocaleString(), `${V.win.length.toLocaleString()} detections · ${V.win.length - V.verified.length} awaiting review`),
      kpi('Species recorded', vs.length, `${threatened} threatened · ${ss.reduce((s, x) => s + x.uniq, 0)} animals individually identified`, 'green'),
      kpi('High-concern zones', cells.filter(c => c.level === 'high').length, `${cells.filter(c => c.level === 'moderate').length} moderate · unshaded areas have no data yet`, 'red'),
      head('Monthly verified sightings', S.layouts.some(l => l.built) ? 'shaded: construction 2025' : esc(dataLabel())) + '<div class="spark" id="spark"></div>',
      head(esc(D.PHASES[S.phase].label), S.spFilter ? 'filtered: click the row again to clear' : 'click a species to show it alone on the map') +
      `<div class="scroll"><table><thead><tr><th>Species</th><th class="num">Detections</th><th class="num">Verified</th><th class="num">Individuals</th><th class="num">Population estimate</th></tr></thead><tbody>
      ${ss.map(s => { const sp = spOf(s.sp), p = s.pop; return `<tr class="click ${S.spFilter === s.sp ? 'sel' : ''}" data-act="sp-filter" data-id="${esc(s.sp)}">
        <td>${esc(sp.common)} ${stBadge(sp)}<div class="sci">${esc(sp.sci)}</div><div class="bar" style="width:${(s.obs / max * 100).toFixed(1)}%"></div></td>
        <td class="num">${s.obs}</td><td class="num">${s.verified}</td><td class="num">${s.uniq || '—'}</td>
        <td class="num" title="${esc(p.method ? `${p.method}: n1=${p.n1}, n2=${p.n2}, re-sighted=${p.m}` : p.note)}">${p.method ? `${p.N} <span class="muted">(${p.lo}–${p.hi})</span>` : `<span class="muted">${p.uniq ? 'few re-sightings' : 'needs survey'}</span>`}</td></tr>`; }).join('') || '<tr><td colspan="5">No sightings in this period.</td></tr>'}
      </tbody></table><p class="muted small">Detections can include the same animal many times. Population is estimated only where re-sightings of individually identified animals support a Chapman mark–resight estimate.</p></div>`);
    drawLine($('spark'), monthly(), [{ k: 'v', c: '#b4551f' }], true);
  }
  function monthly() {
    const v = S.obs.filter(o => o.status === 'verified' && !o.micro && (!S.spFilter || o.sp === S.spFilter));
    const first = v.length ? new Date(Math.min(...v.map(o => o.t))).getUTCFullYear() : 2024;
    const months = []; for (let y = Math.max(first, new Date().getUTCFullYear() - 6), m = 0; Date.UTC(y, m, 1) <= Date.now(); m === 11 ? (y++, m = 0) : m++) months.push(Date.UTC(y, m, 1));
    return months.map((t, i) => ({ t, v: v.filter(o => o.t >= t && o.t < (months[i + 1] || Infinity)).length }));
  }
  function drawLine(el, rows, series, shadeConstruction) {
    if (!el || !rows.length) return;
    const W = el.clientWidth || 400, H = el.clientHeight || 90;
    const mx = Math.max(1, ...rows.flatMap(r => series.map(s => r[s.k] || 0)));
    const x = i => 6 + i * (W - 12) / Math.max(1, rows.length - 1), y = v => H - 16 - v / mx * (H - 28);
    let shade = '';
    if (shadeConstruction) {
      const c0 = rows.findIndex(r => r.t >= D.PHASES.construction.from), c1 = rows.findIndex(r => r.t >= D.PHASES.operation.from);
      if (c0 >= 0 && c1 > c0) shade = `<rect x="${x(c0)}" y="0" width="${x(c1) - x(c0)}" height="${H - 16}" fill="rgba(180,85,31,.13)"/>`;
    }
    const labels = rows.map((r, i) => { const d = new Date(r.t); return (rows.length > 14 ? d.getUTCMonth() === 0 : i % 2 === 0) ? `<text x="${x(i)}" y="${H - 3}" font-size="10" fill="#8a6a50" text-anchor="${i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}">${rows.length > 14 ? d.getUTCFullYear() : d.toLocaleDateString('en-GB', { month: 'short' })}</text>` : ''; }).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart">${shade}
      ${series.map(s => `<path d="M${rows.map((r, i) => `${x(i).toFixed(1)},${y(r[s.k] || 0).toFixed(1)}`).join('L')}" fill="none" stroke="${s.c}" stroke-width="2.2" stroke-linejoin="round"/>` +
        rows.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(r[s.k] || 0).toFixed(1)}" r="2.4" fill="${s.c}"><title>${new Date(r.t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}: ${r[s.k] || 0}</title></circle>`).join('')).join('')}
      <text x="6" y="11" font-size="10" fill="#8a6a50">max ${mx}/month</text>${labels}</svg>`;
  }

  /* --- identify --- */
  function renderIdentify() {
    if (!S.idRendered) {
      const f = S.idForm;
      slots(
        head('Upload photos') + `<label class="drop" id="drop"><input type="file" id="files" accept="image/*" multiple><span>Drop images here<br><u>or choose files</u></span></label>`,
        head('Location', `<button type="button" class="btn small ghost" id="pickBtn" style="min-height:22px;padding:1px 7px">Pick on map</button>`) +
          `<div class="two"><label>Latitude<input id="idLat" type="number" step="0.00001" value="${esc(f.lat)}"></label><label>Longitude<input id="idLng" type="number" step="0.00001" value="${esc(f.lng)}"></label></div><span class="k-sub">Photo GPS overrides this.</span>`,
        head('Source and time') + `<label>Source<select id="idSrc">${['camera', 'drone', 'field'].map(k => `<option value="${k}" ${f.src === k ? 'selected' : ''}>${SRC[k]}</option>`).join('')}</select></label><label>Date and time<input id="idTime" type="datetime-local" value="${esc(f.time)}"></label>`,
        head('How identification works', esc(aiLabel())) + (S.role === 'citizen' ? `<p class="small" style="margin:0">Thank you for spotting wildlife. The AI model suggests the species, then an environmental authority reviewer checks every citizen sighting before it counts on the map. Use the photo's GPS or pick the location on the map. Exact locations of sensitive species are never shown publicly.</p>` : `<p class="small" style="margin:0">Each photo is identified by the AI model and located from its own GPS when it has one (otherwise from the location you set) and saved as a sighting. Results at 0.90 confidence or above are accepted automatically. Anything lower, or a species outside the catalogue, goes to an environmental authority reviewer in <b>Verify</b>. Protected species found near a solar layout raise an alert.</p>`),
        head('Results', '') + '<div class="scroll" id="idResults"></div>');
      bindIdentify(); S.idRendered = true;
    }
    renderIdResults();
  }
  function bindIdentify() {
    const drop = $('drop');
    $('files').onchange = e => { handleFiles([...e.target.files]); e.target.value = ''; };
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => handleFiles([...e.dataTransfer.files]));
    $('idLat').oninput = e => { S.idForm.lat = e.target.value; };
    $('idLng').oninput = e => { S.idForm.lng = e.target.value; };
    $('idSrc').onchange = e => { S.idForm.src = e.target.value; };
    $('idTime').oninput = e => { S.idForm.time = e.target.value; };
    $('pickBtn').onclick = () => { endDraw(); S.picking = true; map.closePopup(); $('pickbar').classList.remove('hidden'); $('map').classList.add('drawing'); };
  }
  function renderIdResults() {
    const el = $('idResults'); if (!el) return;
    el.innerHTML = S.idResults.map(r => {
      if (r.state === 'working') return `<div class="item"><b>${esc(r.name)}</b><div class="muted">${esc(r.msg)}</div></div>`;
      if (r.state === 'error') return `<div class="item"><b>${esc(r.name)}</b><div class="err">${esc(r.msg)}</div></div>`;
      if (r.state === 'none') return `<div class="item vrow"><img src="${esc(r.thumb)}" alt=""><div><b>No organism detected</b><div class="muted">${esc(r.reasoning)}</div></div></div>`;
      const o = S.obs.find(x => x.id === r.obsId) || r.o, s = spOf(o.sp);
      return `<div class="item vrow"><img src="${esc(r.thumb)}" alt="${esc(s.common)}"><div>
        <b>${esc(s.common)}</b> ${stBadge(s)} <span class="sci">${esc(s.sci)}</span>
        <div>Confidence <span class="conf ${confCls(o.conf)}">${(+o.conf).toFixed(2)}</span> · ${o.n} in frame · ${esc(o.beh)} · <b>${o.status === 'verified' ? 'added to map' : S.role === 'citizen' ? 'sent to an expert for review' : 'sent to review'}</b>${r.alert ? ` · <span class="lvl ${esc(r.alert)}">alert</span>` : ''}</div>
        <div class="muted small">${esc(r.engine || '')} · ${esc(ll(o.lat, o.lng))}${r.gps ? ' (photo GPS)' : ''} · ${fmtDT(o.t)}${o.reasoning ? ' · ' + esc(o.reasoning) : ''}</div>
        <button type="button" class="btn small ghost" data-act="show" data-id="${esc(o.id)}">Show on map</button></div></div>`;
    }).join('') || '<p class="muted">Identified photos appear here.</p>';
  }
  async function handleFiles(files) {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const r = { name: file.name, state: 'working', msg: 'Reading image…' };
      S.idResults.unshift(r); renderIdResults();
      try {
        const [prep, ex] = await Promise.all([AI.prepare(file), AI.exif(file)]);
        r.thumb = prep.thumb;
        const lat = ex.lat != null ? ex.lat : parseFloat(S.idForm.lat), lng = ex.lng != null ? ex.lng : parseFloat(S.idForm.lng);
        r.gps = ex.lat != null;
        if (!isFinite(lat) || !isFinite(lng)) throw new Error('Set a valid latitude and longitude.');
        if (!G.inRegion(lat, lng)) throw new Error(`Location ${ll(lat, lng)} is outside the Al Dhafra study area${r.gps ? ' (from the photo GPS)' : ''}.`);
        const t = ex.t || (S.idForm.time ? new Date(S.idForm.time).getTime() : Date.now());
        r.msg = 'Identifying…'; renderIdResults();
        if (S.mode === 'server') {
          const res = await API.identify(prep.blob, file.name, lat, lng, S.idForm.src, t);
          r.engine = res.result && res.result.engine;
          if (!res.saved) { r.state = 'none'; r.reasoning = res.result && res.result.reasoning; }
          else {
            const o = res.observation; ensureSpecies(o); S.thumbs[o.id] = prep.thumb; mergeObs([o]);
            r.state = 'done'; r.obsId = o.id; r.alert = res.alert && res.alert.severity;
            await pull();
          }
        } else {
          const id = await AI.identify(prep, G.HABITATS[G.habitatAt(lat, lng)], file.name);
          r.engine = id.engine;
          if (id.sp === 'none') { r.state = 'none'; r.reasoning = id.reasoning; }
          else {
            const unlisted = spOf(id.sp).added, status = id.conf >= 0.9 && !unlisted && S.role !== 'citizen' ? 'verified' : 'pending';
            const o = { id: 'UP-' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), sp: id.sp, lat: +lat.toFixed(5), lng: +lng.toFixed(5), t, src: S.idForm.src,
              trap: null, conf: id.conf, status, method: status === 'verified' ? 'AI auto-accepted (≥ 0.90)' : 'Awaiting reviewer', ind: null, beh: id.beh, n: id.n,
              alt: id.alt, photo: prep.thumb, reasoning: id.reasoning, engine: id.engine, user: true };
            S.obs.push(o); const a = raiseLocalAlert(o, true); save();
            r.state = 'done'; r.obsId = o.id; r.o = o; r.alert = a && a.sev;
          }
        }
      } catch (e) { r.state = 'error'; r.msg = e && e.message ? e.message : 'Identification failed.'; }
      renderIdResults(); scheduleRender();
    }
  }

  /* --- verify --- */
  function renderVerify() {
    const q = S.obs.filter(o => o.status === 'pending').sort((a, b) => a.conf - b.conf || b.t - a.t);
    const auth = S.role === 'authority';
    const opts = BIO.SPECIES.map(s => `<option value="${esc(s.id)}">${esc(s.common)}</option>`).join('');
    slots(
      kpi('Awaiting review', q.length, 'AI detections below 0.90 confidence', q.length ? 'orange' : ''),
      kpi('Low confidence', q.filter(o => o.conf < 0.75).length, 'below 0.75: check carefully', 'red'),
      kpi('Outside catalogue', q.filter(o => spOf(o.sp).added).length, 'species the AI could not match'),
      head('Review rules') + `<p class="small" style="margin:0">${auth ? 'Lowest confidence first. Confirm the AI, pick one of its alternatives, correct the species or reject the record. Confirmed records feed the risk map, statistics and alerts. Rejected ones are excluded. Every decision is logged with your name.' : 'Verification is done by environmental authority reviewers. As a solar developer you see only records that are verified or clearly marked as unverified.'}</p>`,
      head('Queue', auth ? `${Math.min(40, q.length)} of ${q.length}` : '') + `<div class="scroll">${!auth ? '<p class="muted">Sign in with an environmental authority account to review detections.</p>' :
      q.slice(0, 40).map(o => { const s = spOf(o.sp); return `<div class="item vrow"><img src="${esc(photo(o))}" data-sp="${esc(o.sp)}" alt="">
        <div><b>${esc(s.common)}</b> ${stBadge(s)} · <span class="conf ${confCls(o.conf)}">${(+o.conf).toFixed(2)}</span> <span class="muted small">${esc(srcLabel(o))} · ${fmtDT(o.t)} · ${esc(ll(o.lat, o.lng))}</span>
        ${o.alt && o.alt.length ? `<div class="small">Alternatives: ${o.alt.map(a => `<button type="button" class="btn ghost small" data-act="v-set" data-id="${esc(o.id)}" data-sp="${esc(a.sp)}">${esc(spOf(a.sp).common)} ${(+a.conf).toFixed(2)}</button>`).join(' ')}</div>` : ''}
        <div class="row"><button type="button" class="btn ok small" data-act="v-ok" data-id="${esc(o.id)}">Confirm</button>
        <select aria-label="Correct species" id="sel-${esc(o.id)}" style="width:auto">${opts}</select><button type="button" class="btn ghost small" data-act="v-fix" data-id="${esc(o.id)}">Correct</button>
        <button type="button" class="btn danger small" data-act="v-no" data-id="${esc(o.id)}">Reject</button><button type="button" class="btn ghost small" data-act="show" data-id="${esc(o.id)}">Map</button></div></div></div>`; }).join('') || '<p>The queue is empty.</p>'}</div>`);
    if (auth) q.slice(0, 40).forEach(o => { const s = $('sel-' + o.id); if (s) s.value = o.sp; });
  }
  async function decide(id, decision, sp) {
    const o = S.obs.find(x => x.id === id); if (!o) return;
    try {
      if (S.mode === 'server') { mergeObs([await API.verify(id, decision, sp)]); await pull(); }
      else {
        const prev = o.sp;
        if (decision === 'reject') { o.status = 'rejected'; o.method = 'Reviewer rejected'; S.alerts = S.alerts.filter(a => a.obs !== id); }
        else { o.status = 'verified'; if (sp) o.sp = sp; o.method = sp && sp !== prev ? `Reviewer corrected (AI said ${spOf(prev).common})` : 'Reviewer confirmed'; raiseLocalAlert(o, true); }
        S.decisions[id] = { status: o.status, sp: o.sp, method: o.method }; save();
      }
      render();
    } catch (e) { toast(e.message); }
  }

  /* --- solar planning --- */
  function renderPV() {
    const V = S.view, all = S.obs.filter(o => o.status === 'verified');
    const rs = S.layouts.map(l => ({ l, r: A.conflicts(l, V.verified, V.cells), sc: A.schedule(l, all) }));
    const order = { high: 3, moderate: 2, unknown: 1, low: 0 };
    const worst = rs.slice().sort((a, b) => order[b.r.level] - order[a.r.level])[0];
    const list = a => a.map(([sp, n]) => `${esc(spOf(sp).common)} ×${n}`).join(', ') || 'none';
    slots(
      kpi('Layouts', S.layouts.length, `${S.layouts.filter(l => l.built).length} built · ${S.layouts.filter(l => !l.built).length} proposed`),
      kpi('Needs redesign', rs.filter(x => x.r.level === 'high').length, worst ? `highest: ${esc(worst.l.name)}` : '', 'red'),
      kpi('Data gaps', rs.filter(x => x.r.level === 'unknown').length, 'layouts with no survey data: survey first', 'orange'),
      head('Check a new layout') + `<p class="small" style="margin:0 0 6px">Draw a solar area or a road on the map, or import GeoJSON. Each layout is checked against verified sightings, risk zones and breeding seasons within 2 km.</p>
        <div class="row"><button type="button" class="btn" data-act="draw">Draw layout</button><button type="button" class="btn ghost" data-act="import-geo">Import GeoJSON</button></div>`,
      head('Conflict reports', esc(D.PHASES[S.phase].label)) + `<div class="scroll">${rs.map(({ l, r, sc }) => `<div class="item">
        <div class="card-h"><h3>${esc(l.name)}</h3><span class="lvl ${r.level}">${LEVEL[r.level]}</span></div>
        <div class="muted small">${l.built ? 'Built' : 'Proposed'} · ${esc(r.size)}${l.created_by && l.created_by !== 'system' ? ' · added by ' + esc(l.created_by === 'you' ? 'you' : l.created_by) : ''}</div>
        <p style="margin:4px 0"><b>Recommendation:</b> ${esc(r.rec)}</p>
        <table><tr><td>Verified sightings inside / within 2 km</td><td class="num">${r.inside} / ${r.near}</td></tr>
        <tr><td>Species of concern inside</td><td>${list(r.concernInside)}</td></tr><tr><td>Species of concern within 2 km</td><td>${list(r.concernNear)}</td></tr>
        <tr><td>Breeding records inside</td><td class="num">${r.breedingInside}</td></tr><tr><td>Risk zones overlapped (high / moderate)</td><td class="num">${r.high} / ${r.mod} of ${r.under}</td></tr>
        <tr><td>Zones with no survey data</td><td class="num">${r.gaps}</td></tr><tr><td>Neighbouring high/moderate zones (fragmentation)</td><td class="num">${r.fragmentation}</td></tr></table>
        <div class="small" style="margin-top:6px"><b>Construction calendar</b>: best window for clearing and earthworks: ${esc(sc.window)}</div>
        <div class="cal">${sc.months.map(m => `<div class="m ${m.level}" title="${esc(m.name + ': ' + (m.level === 'unknown' ? 'no survey data' : [m.hard.length ? 'no heavy works: ' + m.hard.join(', ') : '', m.soft.length ? 'ecologist on site: ' + m.soft.join(', ') : ''].filter(Boolean).join(' · ') || 'open'))}">${m.name}</div>`).join('')}</div>
        <div class="row"><button type="button" class="btn ghost small" data-act="zoom-layout" data-id="${esc(l.id)}">Zoom to</button>${canDelete(l) ? `<button type="button" class="btn danger small" data-act="del-layout" data-id="${esc(l.id)}">Delete</button>` : ''}</div></div>`).join('')}
        <p class="muted small">Red months: no heavy works (endangered species breeding, or breeding recorded on site). Orange: works only with an ecologist present. The UAE summer midday work break applies on top.</p></div>`);
  }

  /* --- history --- */
  function renderHistory() {
    const h = A.history(S.obs, S.layouts), ph = ['baseline', 'construction', 'operation'], nm = { baseline: 'Before (2024)', construction: 'During (2025)', operation: 'After (2026)' };
    const P = h.phases, ch = (a, b) => b ? ` · ${a >= b ? '+' : ''}${Math.round((a - b) / b * 100)}% vs before` : '';
    const built = S.layouts.some(l => l.built), key = built ? 'inZone' : 'total';
    const mx = Math.max(...ph.map(p => P[p][key]), .01);
    const rows = Object.entries(h.species).map(([sp, v]) => ({ sp, b: v.baseline || 0, c: v.construction || 0, o: v.operation || 0 }))
      .sort((a, b) => (BIO.isConcern(spOf(b.sp)) - BIO.isConcern(spOf(a.sp))) || b.b - a.b);
    slots(
      kpi(built ? 'Before · 2024' : '2024', P.baseline[key].toFixed(1), built ? 'sightings per month near built solar' : 'sightings per month, whole region'),
      kpi(built ? 'During · 2025' : '2025', P.construction[key].toFixed(1), 'per month' + ch(P.construction[key], P.baseline[key]), built ? 'red' : ''),
      kpi(built ? 'After · 2026' : '2026', P.operation[key].toFixed(1), 'per month' + ch(P.operation[key], P.baseline[key]), built ? 'orange' : ''),
      head(built ? 'Impact zone: within 2 km of built solar' : 'Region by year', built ? '' : 'no built solar in this data yet') + ph.map(p => `<div class="hbar"><span>${built ? nm[p] : nm[p].replace(/^.*\((\d+)\)$/, '$1')}</span><span class="track"><i style="width:${(P[p][key] / mx * 100).toFixed(1)}%;background:${p === 'baseline' ? '#4f8f3a' : p === 'construction' ? '#c8371f' : '#e08a1e'}"></i></span><b class="num">${P[p][key].toFixed(1)}</b></div>`).join(''),
      head('Before, during and after', 'verified sightings per month') + `<div class="scroll"><table>
        <tr><th></th>${ph.map(p => `<th class="num">${nm[p]}</th>`).join('')}</tr>
        <tr><td>Whole region</td>${ph.map(p => `<td class="num">${P[p].total.toFixed(1)}</td>`).join('')}</tr>
        <tr><td>Away from solar</td>${ph.map(p => `<td class="num">${P[p].outZone.toFixed(1)}</td>`).join('')}</tr>
        <tr><td>Species, whole region</td>${ph.map(p => `<td class="num">${P[p].richness}</td>`).join('')}</tr>
        <tr><td>Species, impact zone</td>${ph.map(p => `<td class="num">${P[p].richIn}</td>`).join('')}</tr>
        <tr><td>Shannon diversity H′</td>${ph.map(p => `<td class="num">${P[p].H.toFixed(2)}</td>`).join('')}</tr></table>
        <table style="margin-top:10px"><thead><tr><th>Species</th><th class="num">Before</th><th class="num">During</th><th class="num">After</th><th class="num">Change</th></tr></thead><tbody>
        ${rows.map(r => { const c = r.b ? (r.o - r.b) / r.b * 100 : null; return `<tr><td>${esc(spOf(r.sp).common)} ${stBadge(spOf(r.sp))}</td><td class="num">${r.b.toFixed(1)}</td><td class="num">${r.c.toFixed(1)}</td><td class="num">${r.o.toFixed(1)}</td>
          <td class="num" style="color:${c == null ? 'inherit' : c <= -20 ? '#c8371f' : c >= 20 ? '#4f8f3a' : 'inherit'}">${c == null ? '—' : (c > 0 ? '+' : '') + c.toFixed(0) + '%'}</td></tr>`; }).join('')}</tbody></table>
        <p class="muted small">Rates are normalised per month so phases of different length compare fairly. Detection rates also depend on survey effort.</p></div>`);
  }

  /* --- under panels --- */
  function renderPanels() {
    const u = A.panelUse(S.obs, S.traps);
    if (!u) { slots(kpi('Shade-use index', '—', 'needs paired cameras'), kpi('Midday cooling', '—', 'needs temperature data'), kpi('Midday activity', '—', 'needs camera time stamps'),
      head('Under-panel study') + '<p class="small" style="margin:0">This study starts once cameras are installed under the panels of an operating solar plant, alongside matching cameras on open ground 2.5–4 km away. Public records can\'t supply this, so nothing is shown until real camera data comes in.</p>',
      head('How it will work') + '<div class="scroll"><p class="small">Each camera\'s detections are counted per 100 camera-nights, so panel and open-ground sites compare fairly. The shade-use index (panel ÷ open ground) shows whether wildlife uses panel shade as heat shelter, and ground temperature at each detection measures the cooling. Upload camera photos in <b>Identify</b> with the source set to camera trap.</p></div>'); return; }
    const tM = u.months.filter(m => m.tempP != null && m.tempC != null);
    const hot = tM.filter(m => D.AIR_MAX[new Date(m.t).getUTCMonth()] >= 40);
    const coolHot = hot.length ? hot.reduce((a, m) => a + (m.tempC - m.tempP), 0) / hot.length : null;
    slots(
      kpi('Shade-use index', u.total.index ? u.total.index.toFixed(1) + '×' : '—', `${u.total.rateP.toFixed(1)} vs ${u.total.rateC.toFixed(1)} detections per 100 camera-nights`, 'green'),
      kpi('Midday cooling', coolHot != null ? '−' + coolHot.toFixed(0) + '°C' : '—', 'ground under panels vs open, hot months'),
      kpi('Midday activity', pct(u.total.midP), `under panels, vs ${pct(u.total.midC)} on open ground`, 'orange'),
      head('Monthly detections', `<span style="color:#6b3fa0">● under panels</span> &nbsp;<span style="color:#c27a1a">● open ground</span>`) + '<div class="spark" id="panelSpark"></div>',
      head('By species', `${u.traps.panel} panel and ${u.traps.control} control cameras since Jan 2026`) + `<div class="scroll"><table><thead><tr><th>Species</th><th class="num">Under panels</th><th class="num">Open ground</th><th class="num">Index</th><th class="num">Midday share</th></tr></thead><tbody>
        ${u.species.map(b => { const sp = spOf(b.sp); return `<tr><td>${esc(sp.common)} ${stBadge(sp)}</td><td class="num">${b.rateP.toFixed(2)}</td><td class="num">${b.rateC.toFixed(2)}</td>
          <td class="num" style="color:${b.index >= 1.5 ? '#4f8f3a' : b.index != null && b.index <= .67 ? '#c8371f' : 'inherit'}"><b>${b.index != null ? b.index.toFixed(1) + '×' : '—'}</b></td><td class="num">${pct(b.midShareP)} / ${pct(b.midShareC)}</td></tr>`; }).join('')}</tbody></table>
        <table style="margin-top:10px"><thead><tr><th>Month</th><th class="num">Midday ground °C under panels</th><th class="num">Open ground</th><th class="num">Difference</th></tr></thead><tbody>
        ${tM.map(m => `<tr><td>${new Date(m.t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</td><td class="num">${m.tempP.toFixed(1)}</td><td class="num">${m.tempC.toFixed(1)}</td><td class="num">${(m.tempP - m.tempC).toFixed(1)}</td></tr>`).join('')}</tbody></table>
        <p class="muted small">An index above 1 means more activity under the panels than on open ground. More use is not automatically good: predators may follow prey, and panel-washing water attracts animals. Shade also changes how well heat-triggered cameras detect animals.</p></div>`);
    drawLine($('panelSpark'), u.months.map(m => ({ t: m.t, p: m.panel, c: m.control })), [{ k: 'c', c: '#c27a1a' }, { k: 'p', c: '#6b3fa0' }], false);
  }

  /* --- alerts --- */
  function renderAlerts() {
    const list = S.alerts.slice().sort((a, b) => (a.ack - b.ack) || b.t - a.t), open = S.alerts.filter(a => !a.ack);
    slots(
      kpi('Open alerts', open.length, `${S.alerts.length} in total`, open.length ? 'red' : ''),
      kpi('Critical', open.filter(a => a.sev === 'critical').length, 'breeding of a protected animal near a layout', 'red'),
      kpi('High', open.filter(a => a.sev === 'high').length, `${open.filter(a => a.sev === 'medium').length} medium (within 2 km)`, 'orange'),
      head('Alert rules', `<button type="button" class="btn small ghost" data-act="ack-all" ${S.alerts.some(a => !a.ack) ? '' : 'disabled title="No open alerts"'}>Acknowledge all</button>`) + '<p class="small" style="margin:0">An alert is raised when a species of conservation concern is detected inside a solar layout (high) or within 2 km of one (medium). Breeding or nesting raises it to critical. Unverified AI detections are marked as such until a reviewer confirms them.</p>',
      head('Alerts', S.mode === 'server' ? 'updates every 15 s' : '') + `<div class="scroll">${list.slice(0, 100).map(a => { const s = spOf(a.sp), o = S.obs.find(x => x.id === a.obs); return `<div class="item sev-${a.sev} ${a.ack ? 'acked' : ''}">
        <div class="card-h"><h3>${esc(s.common)} ${stBadge(s)}</h3><span class="lvl ${a.sev}">${a.sev}</span></div>
        <div>${a.d === 0 ? 'Inside' : (+a.d).toFixed(1) + ' km from'} <b>${esc(a.layoutName)}</b>${o && D.BREEDING.includes(o.beh) ? ' · ' + esc(o.beh) : ''}</div>
        <div class="muted small">${fmtDT(a.t)}${o ? ' · ' + esc(srcLabel(o)) : isSim({ id: a.obs }) ? ' · simulated demo' : ''}${a.unverified ? ' · unverified AI detection' : ''}${o && S.role === 'authority' ? ' · ' + esc(ll(o.lat, o.lng)) : ''}</div>
        <div class="row">${o ? `<button type="button" class="btn ghost small" data-act="show" data-id="${esc(o.id)}">Show on map</button>` : ''}${a.ack ? '<span class="muted small">acknowledged</span>' : `<button type="button" class="btn small" data-act="ack" data-id="${esc(a.id)}">Acknowledge</button>`}</div></div>`; }).join('') || '<p>No alerts. Turn on the demo live feed, or upload a photo of a protected species near a solar layout, to see alerts.</p>'}</div>`);
  }
  async function ack(ids) {
    try {
      for (const id of ids) {
        if (S.mode === 'server') await API.ack(id);
        const a = S.alerts.find(x => x.id === id); if (a) a.ack = true; S.acks[id] = 1;
      }
      save(); renderTab();
    } catch (e) { toast(e.message); }
  }

  /* ---------- export / import modal ---------- */
  let modalAction = null;
  function modal({ title, note, text, editable, action }) {
    $('modalTitle').textContent = title; $('modalNote').innerHTML = note || '';
    const ta = $('modalText'); ta.value = text || ''; ta.readOnly = !editable;
    modalAction = action || null; $('modalAct').textContent = action ? action.label : 'Copy';
    $('modal').classList.remove('hidden'); ta.focus();
  }
  $('modalClose').onclick = () => $('modal').classList.add('hidden');
  $('modalAct').onclick = async () => {
    if (modalAction) { modalAction.fn($('modalText').value); return; }
    try { await navigator.clipboard.writeText($('modalText').value); toast('Copied to clipboard.'); }
    catch (e) { $('modalText').select(); toast('Press Ctrl/Cmd+C to copy the selected text.'); }
  };
  function exportMenu() {
    const feats = S.view.filtered.map(o => {
      const gen = hideExact(o), c = G.cellOf(o.lat, o.lng), s = spOf(o.sp);
      const at = gen ? [(c.s + c.n) / 2, (c.w + c.e) / 2] : [o.lat, o.lng];
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [+at[1].toFixed(5), +at[0].toFixed(5)] },
        properties: { id: o.id, species: s.common, scientific: s.sci, status_iucn: s.status, date: new Date(o.t).toISOString(), source: o.src, ai_confidence: o.conf,
          verification: o.status, count: o.n, behaviour: o.beh, individual: S.role === 'authority' ? o.ind : null, location_generalised: gen } };
    });
    const rows = [['zone', 'lat_center', 'lng_center', 'level', 'score', 'species', 'shannon_H', 'verified_sightings', 'last_sighting', 'habitat', 'reasons']];
    Object.values(S.view.cells).forEach(c => rows.push([c.key, c.center[0].toFixed(2), c.center[1].toFixed(2), c.level, c.score, c.richness, c.H.toFixed(3), c.obs.length, new Date(c.last).toISOString().slice(0, 10), G.HABITATS[c.habitat], c.reasons.join('; ')]));
    const csv = rows.map(r => r.map(v => /[",;\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(',')).join('\n');
    const gj = JSON.stringify({ type: 'FeatureCollection', features: feats }, null, 1);
    const canImport = S.mode === 'server' && S.role === 'authority';
    modal({ title: 'Export data', text: gj,
      note: `<span class="row"><button type="button" class="btn small" id="exGj">Sightings (GeoJSON)</button><button type="button" class="btn small ghost" id="exCsv">Risk zones (CSV)</button>${canImport ? '<label class="btn small ghost" style="flex-direction:row">Import survey CSV<input type="file" id="imCsv" accept=".csv,text/csv" hidden></label>' : ''}</span>
        <span class="muted small">${feats.length} sightings · ${esc(D.PHASES[S.phase].label)}${S.role !== 'authority' ? ' · sensitive species generalised' : ''}</span>` });
    $('exGj').onclick = () => { $('modalText').value = gj; };
    $('exCsv').onclick = () => { $('modalText').value = csv; };
    if (canImport) $('imCsv').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const r = await API.importCsv(f); toast(`Imported ${r.added} records${r.error_count ? `, ${r.error_count} rows skipped` : ''}.`); $('modalText').value = JSON.stringify(r, null, 1); await pull(); }
      catch (err) { toast(err.message); }
    };
  }
  async function importGeoJSON(txt) {
    let gj; try { gj = JSON.parse(txt); } catch (e) { toast('That is not valid JSON.'); return; }
    const feats = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [{ type: 'Feature', geometry: gj, properties: {} }];
    let n = 0;
    const conv = ring => ring.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(p => [+p[1], +p[0]]);
    for (const f of feats || []) {
      const g = f && f.geometry; if (!g) continue;
      const name = String((f.properties && (f.properties.name || f.properties.Name)) || `Imported layout ${S.layouts.length + 1}`).slice(0, 80);
      const polys = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const r of polys) { const c = conv(r); if (c.length > 1 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1]) c.pop(); if (c.length >= 3) { try { await addLayout(name, 'polygon', c); n++; } catch (e) { toast(e.message); } } }
      for (const r of lines) { const c = conv(r); if (c.length >= 2) { try { await addLayout(name, 'line', c); n++; } catch (e) { toast(e.message); } } }
    }
    if (!n) { toast('No Polygon or LineString found (coordinates must be [longitude, latitude]).'); return; }
    $('modal').classList.add('hidden'); setTab('pv'); render(); toast(`Imported ${n} layout${n > 1 ? 's' : ''}.`);
  }

  /* ---------- live feed ---------- */
  function toggleLive() {
    if (S.live) { clearInterval(S.live); S.live = null; $('live').classList.remove('live'); $('liveV').textContent = 'Off'; return; }
    S.live = setInterval(async () => {
      if (S.mode === 'server') { try { await API.simulate(1); await pull(); } catch (e) { toast(e.message); } }
      else { const o = D.genLive(S.layouts); o.live = true; S.obs.push(o); raiseLocalAlert(o, true); save(); scheduleRender(); }
      S.liveCount++; $('liveV').textContent = `On · ${S.liveCount} new`;
    }, 4000);
    $('live').classList.add('live'); $('liveV').textContent = 'On';
    toast('Demo live feed on: simulated camera-trap and drone detections every 4 seconds, to show how real devices would report in. No real devices are connected yet.');
  }

  function toast(msg, cls) {
    const t = document.createElement('div'); t.className = 'toast ' + (cls || ''); t.textContent = msg;
    $('toasts').appendChild(t); setTimeout(() => t.remove(), 6000);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  }

  /* ---------- render ---------- */
  let rafId = 0;
  function scheduleRender() { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(render); }
  function render() {
    if (!S.role) return;
    document.body.classList.toggle('citizen', S.role === 'citizen');
    if (S.role === 'citizen' && S.tab !== 'identify') {
      S.tab = 'identify'; S.idRendered = false;
      document.querySelectorAll('.tabstrip button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'identify'));
    }
    compute(); renderMap(); renderTab();
    const note = $('spFilterNote');
    if (S.spFilter) { note.classList.remove('hidden'); note.innerHTML = `Showing only <b>${esc(spOf(S.spFilter).common)}</b> <button type="button" class="btn ghost small" data-act="sp-clear">Show all</button>`; }
    else note.classList.add('hidden');
    $('accountK').textContent = S.mode === 'server' ? (S.user ? S.user.name || S.user.email : 'Signed in') : 'Offline demo as';
    $('accountV').textContent = ROLE[S.role] || 'Sign in';
  }
  const aiLabel = () => S.mode === 'server'
    ? (API.health && API.health.ai_live ? 'AI: ' + String(API.health.ai_engine).replace('AI vision model', 'live model').replace(/[()]/g, '') : 'AI: demo model (no key set)')
    : (AI.mode === 'live' ? 'AI: live model' : 'AI: demo model (run the server for real AI)');
  const dataLabel = () => /gbif/.test(S.dataSource || '') ? `Data: real public records (GBIF) · ${S.obs.filter(o => /^GBIF-/.test(o.id)).length.toLocaleString()}` : 'Data: demo (synthetic)';

  /* ---------- sign-in ---------- */
  function showSignin() {
    $('signin').classList.remove('hidden');
    $('signinServer').classList.toggle('hidden', S.mode !== 'server');
    $('signinLocal').classList.toggle('hidden', S.mode === 'server');
    $('signinNote').textContent = S.mode === 'server' ? 'Sign in with your EcoParallax account.' : (S.dataSource === 'gbif' ? 'Real public records loaded. No server is connected, so this runs in your browser.' : 'No server is connected, so EcoParallax runs in your browser.');
    $('siErr').classList.add('hidden');
    if (S.mode === 'server') setTimeout(() => $('siEmail').focus(), 50);
  }
  async function startSession() {
    $('signin').classList.add('hidden');
    if (S.mode === 'server') {
      S.user = API.user; S.role = API.user.role;
      try { await serverLoad(); } catch (e) { toast(e.message); }
      clearInterval(S.poll); S.poll = setInterval(pull, 15000);
    }
    S.idRendered = false;
    const dc = $('dataStatus'); dc.textContent = dataLabel(); dc.className = 'chip ' + (S.dataSource === 'demo' ? 'demo' : 'on');
    render();
  }
  $('signinForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (S.mode !== 'server') return;
    try { await API.login($('siEmail').value, $('siPass').value); $('siPass').value = ''; await startSession(); }
    catch (err) { $('siErr').textContent = err.message; $('siErr').classList.remove('hidden'); }
  });
  document.querySelectorAll('[data-role-pick]').forEach(b => b.onclick = () => { S.role = b.dataset.rolePick; save(); map.closePopup(); startSession(); });
  const ROLE_NAME = ROLE;
  const closeAcct = () => $('acctModal').classList.add('hidden');
  async function signOut() {
    closeAcct();
    if (S.mode === 'server') { await API.logout(); clearInterval(S.poll); S.user = null; S.obs = []; }
    S.role = null; save();
    showSignin();
    toast('Signed out');
  }
  $('account').onclick = () => {
    if (!S.role) { showSignin(); return; }
    $('acctName').textContent = S.mode === 'server' && S.user ? (S.user.name || S.user.email) : ROLE_NAME[S.role] || S.role;
    $('acctRole').textContent = (ROLE_NAME[S.role] || S.role) + (S.mode === 'server' && S.user ? ' · ' + S.user.email : ' · offline demo');
    $('acctModal').classList.remove('hidden');
    setTimeout(() => $('acctCancel').focus(), 50);
  };
  $('acctOut').onclick = signOut;
  $('acctSwitch').onclick = signOut;
  $('acctCancel').onclick = closeAcct;
  $('acctModal').addEventListener('click', e => { if (e.target.id === 'acctModal') closeAcct(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAcct(); });
  API.onSignedOut = () => { clearInterval(S.poll); S.role = null; showSignin(); };

  /* ---------- events ---------- */
  $('phase').innerHTML = Object.entries(D.PHASES).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join('');
  $('phase').onchange = e => { S.phase = e.target.value; render(); };
  document.querySelectorAll('.tabstrip button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  document.querySelectorAll('#layers input').forEach(i => i.onchange = () => { S.layers[i.dataset.layer] = i.checked; if (i.dataset.layer === 'sat') setBase(); renderMap(); if (i.dataset.layer === 'green' && i.checked) greenToast(); });
  $('live').onclick = toggleLive;
  $('exportBtn').onclick = exportMenu;
  $('drawPoly').onclick = () => saveDraft('polygon');
  $('drawLine').onclick = () => saveDraft('line');
  $('drawUndo').onclick = () => { if (S.draft) { S.draft.pop(); grp.draft.clearLayers(); drawDraft(); } };
  $('drawCancel').onclick = endDraw;
  $('pickCancel').onclick = () => { S.picking = false; $('pickbar').classList.add('hidden'); $('map').classList.remove('drawing'); };
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    if (act === 'sp-filter') { S.spFilter = S.spFilter === id ? null : id; render(); }
    else if (act === 'sp-clear') { S.spFilter = null; render(); }
    else if (act === 'show') { const o = S.obs.find(x => x.id === id); if (o) { if (S.spFilter && S.spFilter !== o.sp) { S.spFilter = null; render(); } flyTo(o); } }
    else if (act === 'v-ok') decide(id, 'confirm');
    else if (act === 'v-no') decide(id, 'reject');
    else if (act === 'v-set') decide(id, 'correct', b.dataset.sp);
    else if (act === 'v-fix') { const s = $('sel-' + id); if (s) decide(id, 'correct', s.value); }
    else if (act === 'pv-open') { map.closePopup(); setTab('pv'); }
    else if (act === 'draw') startDraw();
    else if (act === 'import-geo') modal({ title: 'Import a layout (GeoJSON)', note: 'Paste a Polygon, MultiPolygon, LineString or FeatureCollection. Coordinates in [longitude, latitude] (WGS84).', text: '', editable: true, action: { label: 'Import', fn: importGeoJSON } });
    else if (act === 'zoom-layout') { const l = S.layouts.find(x => x.id === id); if (l) map.fitBounds(L.latLngBounds(l.coords), { padding: [60, 60], maxZoom: 13 }); }
    else if (act === 'del-layout') {
      try {
        if (S.mode === 'server') await API.deleteLayout(id);
        S.layouts = S.layouts.filter(x => x.id !== id); S.alerts = S.alerts.filter(a => a.layoutId !== id); save(); render();
      } catch (err) { toast(err.message); }
    }
    else if (act === 'ack') ack([id]);
    else if (act === 'ack-all') {
      const open = S.alerts.filter(a => !a.ack).map(a => a.id);
      if (!open.length) toast('No open alerts to acknowledge.');
      else ack(open).then(() => toast(`${open.length} alert${open.length === 1 ? '' : 's'} acknowledged`));
    }
  });
  window.addEventListener('resize', () => { map.invalidateSize(); if (S.tab === 'overview' || S.tab === 'panels') renderTab(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('modal').classList.add('hidden'); if (S.draft) endDraw(); } });

  /* ---------- boot ---------- */
  (async function boot() {
    const [mode] = await Promise.all([API.detect(), AI.init()]);
    S.mode = mode;
    const chip = $('aiStatus');
    if (mode === 'local') { showSignin(); $('signinLocal').classList.add('hidden'); await localInit(); $('signinLocal').classList.remove('hidden'); $('signinNote').textContent = S.dataSource === 'gbif' ? 'Real public records loaded. No server is connected, so this runs in your browser.' : 'No server or internet data is reachable, so this runs on demo data in your browser.'; }
    chip.textContent = aiLabel();
    chip.className = 'chip ' + (/demo/i.test(aiLabel()) ? 'demo' : 'on');
    if (mode === 'server' && API.user) startSession();
    else if (mode === 'local' && S.role) startSession();
    else showSignin();
  })();
}
