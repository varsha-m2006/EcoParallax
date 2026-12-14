/* Real public records for Al Dhafra from GBIF (gbif.org), loaded in the browser when no backend
   is running (e.g. on GitHub Pages). GBIF's API allows cross-origin requests and needs no key.
   Mirrors backend/ecoparallax/gbif.py. */
window.BIO = window.BIO || {};
(function () {
  const API = 'https://api.gbif.org/v1';
  const MAX_UNC = 5000;
  const WKT = () => 'POLYGON((' + BIO.geo.REGION.slice().reverse().concat([BIO.geo.REGION[BIO.geo.REGION.length - 1]]).map(p => `${p[1].toFixed(3)} ${p[0].toFixed(3)}`).join(', ') + '))';
  const SOURCE = { HUMAN_OBSERVATION: 'field', MACHINE_OBSERVATION: 'camera' };
  const GB = BIO.gbif = {};

  async function get(path, params) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(API + path + (params ? '?' + new URLSearchParams(params) : ''), { signal: ctl.signal });
      if (!r.ok) throw new Error('GBIF ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  const findBySci = name => {
    const want = String(name || '').toLowerCase().split(/\s+/).slice(0, 2).join(' ');
    return BIO.SPECIES.find(s => s.sci.toLowerCase().split(/\s+/).slice(0, 2).join(' ') === want);
  };
  GB.findBySci = findBySci;
  const dateMs = s => {
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:T(\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 15, m[4] ? +m[4] : 12, m[5] ? +m[5] : 0);
  };
  const licence = l => {
    const m = /licenses\/([a-z-]+)\/([\d.]+)/.exec(String(l || ''));
    return m ? `CC ${m[1].toUpperCase()} ${m[2]}` : /zero/.test(String(l || '')) ? 'CC0' : '';
  };

  GB.load = async function (limit, onProgress) {
    limit = limit || 2500;
    const raw = [], seen = new Set(), t0 = Date.now();
    for (let year = new Date().getUTCFullYear(); year >= 2015 && raw.length < limit && Date.now() - t0 < 45000; year--) {
      for (let offset = 0; raw.length < limit && offset < 3000 && Date.now() - t0 < 45000; offset += 300) {
        const page = await get('/occurrence/search', { hasCoordinate: 'true', hasGeospatialIssue: 'false', occurrenceStatus: 'PRESENT',
          year, geometry: WKT(), limit: 300, offset });
        (page.results || []).forEach(r => {
          if (r.decimalLatitude == null || !r.species || seen.has(r.key)) return;
          if (r.coordinateUncertaintyInMeters > MAX_UNC) return;
          if (r.kingdom !== 'Animalia' && r.kingdom !== 'Plantae') return;
          if (!BIO.geo.inRegion(r.decimalLatitude, r.decimalLongitude)) return;
          seen.add(r.key); raw.push(r);
        });
        if (onProgress) onProgress(raw.length);
        if (page.endOfRecords) break;
      }
    }
    // English names for the most frequent species not in the catalogue
    const counts = {};
    raw.forEach(r => { if (r.speciesKey && !findBySci(r.species)) counts[r.speciesKey] = (counts[r.speciesKey] || 0) + 1; });
    const keys = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 60), names = {};
    for (let i = 0; i < keys.length; i += 8) {
      await Promise.all(keys.slice(i, i + 8).map(async k => {
        try { const v = (await get('/species/' + k + '/vernacularNames', { limit: 50 })).results || []; const e = v.find(x => x.language === 'eng'); if (e) names[k] = e.vernacularName; }
        catch (e) { /* keep scientific name */ }
      }));
    }
    const obs = [];
    raw.slice(0, limit).forEach(r => {
      const t = dateMs(r.eventDate); if (t == null) return;
      const known = findBySci(r.species);
      let sp = known && known.id;
      if (!sp) {
        sp = 'g-' + (r.speciesKey || r.species.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
        if (!BIO.SP[sp]) {
          const s = { id: sp, common: String(names[r.speciesKey] || r.vernacularName || r.species).slice(0, 60), sci: r.species, kind: r.kingdom === 'Plantae' ? 'flora' : 'fauna',
            group: r.class || r.kingdom, status: BIO.STATUS[r.iucnRedListCategory] ? r.iucnRedListCategory : 'NE', centers: [], rate: 0, maxGroup: 1, added: true };
          BIO.SPECIES.push(s); BIO.SP[sp] = s;
        }
      }
      const m = (r.media || []).find(x => x.type === 'StillImage' && /^https:\/\//.test(x.identifier || ''));
      obs.push({ id: 'GBIF-' + r.key, sp, lat: +(+r.decimalLatitude).toFixed(5), lng: +(+r.decimalLongitude).toFixed(5), t,
        src: SOURCE[r.basisOfRecord] || 'field', trap: null, conf: 1, status: 'verified', method: 'Public record: ' + (r.datasetName || 'GBIF dataset'),
        ind: null, beh: String(r.behavior || 'unknown').toLowerCase().slice(0, 30), n: +r.individualCount || 1, alt: [],
        photo: m ? m.identifier : null, attribution: [(r.recordedBy || r.institutionCode || 'unknown observer'), licence(r.license)].filter(Boolean).join(' · '),
        link: 'https://www.gbif.org/occurrence/' + r.key });
    });
    return obs.sort((a, b) => a.t - b.t);
  };
})();
