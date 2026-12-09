/* AI species recognition: sends photos to the EcoParallax engine API (/identify) when one is
   configured in js/config.js, otherwise uses a clearly-labelled simulated classifier.
   Also: image downscaling and EXIF GPS/date reading. */
window.BIO = window.BIO || {};
(function () {
  const AI = BIO.ai = { mode: 'checking', api: '' };

  AI.init = async function () {
    AI.api = String(window.ECOPARALLAX_API || '').replace(/\/+$/, '');
    if (!AI.api) return (AI.mode = 'demo');
    try {
      const r = await fetch(AI.api + '/health');
      const h = r.ok ? await r.json() : null;
      AI.engineName = h && h.ai_engine ? String(h.ai_engine) : '';
      AI.mode = r.ok ? 'live' : 'demo';
    } catch (e) { AI.mode = 'demo'; }
    return AI.mode;
  };

  /* Downscale an image file → { blob (for AI), thumb (data URL for storage/display), w, h } */
  AI.prepare = function (file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const draw = max => {
          const k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          return c;
        };
        const big = draw(1024), small = draw(360);
        const thumb = small.toDataURL('image/jpeg', 0.78);
        big.toBlob(blob => { URL.revokeObjectURL(url); resolve({ blob, thumb, w: img.width, h: img.height }); }, 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image.')); };
      img.src = url;
    });
  };

  /* Minimal EXIF reader: GPS position and DateTimeOriginal from JPEG camera-trap / phone images. */
  AI.exif = async function (file) {
    try {
      const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) !== 0xFFD8) return {};
      let off = 2;
      while (off < v.byteLength - 4) {
        const marker = v.getUint16(off), len = v.getUint16(off + 2);
        if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) return readTiff(v, off + 10);
        if ((marker & 0xFF00) !== 0xFF00) break;
        off += 2 + len;
      }
    } catch (e) { /* ignore */ }
    return {};
  };
  function readTiff(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
    const ifd = o => { const n = u16(o), tags = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), val: e + 8 }; } return tags; };
    const rat = o => u32(o) / (u32(o + 4) || 1);
    const str = (tag) => { const p = tag.count > 4 ? u32(tag.val) : tag.val; let s = ''; for (let i = 0; i < tag.count - 1; i++) s += String.fromCharCode(v.getUint8(t + p + i)); return s; };
    const out = {}, ifd0 = ifd(u32(4));
    if (ifd0[0x8825]) {
      const g = ifd(u32(ifd0[0x8825].val));
      const dms = tag => { const p = u32(tag.val); return rat(p) + rat(p + 8) / 60 + rat(p + 16) / 3600; };
      if (g[2] && g[4]) {
        let lat = dms(g[2]), lng = dms(g[4]);
        if (g[1] && String.fromCharCode(v.getUint8(t + g[1].val)) === 'S') lat = -lat;
        if (g[3] && String.fromCharCode(v.getUint8(t + g[3].val)) === 'W') lng = -lng;
        out.lat = +lat.toFixed(6); out.lng = +lng.toFixed(6);
      }
    }
    if (ifd0[0x8769]) {
      const ex = ifd(u32(ifd0[0x8769].val));
      if (ex[0x9003]) {
        const m = str(ex[0x9003]).match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (m) out.t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
      }
    }
    return out;
  }

  function prompt(habitat) {
    const list = BIO.SPECIES.map(s => `${s.id}: ${s.common} (${s.sci}) — ${s.kind}`).join('\n');
    return `You are the species-identification model of a biodiversity monitoring system in Al Dhafra, Abu Dhabi, UAE (camera traps, drones, field photos). Location habitat: ${habitat}.
Identify the main wild organism (animal or plant) in the attached image.
Prefer one of these catalogue ids:
${list}
If the organism is clearly not in the catalogue, use species_id "other" and give its common and scientific name. If there is no organism, or the image is unusable, use "none".
Be calibrated: confidence is your probability (0–1) that the id is correct. Blurry, distant, night or partial views must get lower confidence.
Reply with JSON only, no prose, in exactly this shape:
{"species_id":"...","common_name":"...","scientific_name":"...","kind":"fauna|flora","confidence":0.0,"count":1,"behaviour":"foraging|moving|resting|nesting|with young|burrow / nesting|flowering|fruiting|vegetative|unknown","alternatives":[{"species_id":"...","confidence":0.0}],"reasoning":"one short sentence on the visible features used"}`;
  }

  function parseJSON(text) {
    if (typeof text !== 'string') return text;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('The model did not return JSON.');
    return JSON.parse(m[0]);
  }

  /* Returns a normalised result: { sp, common, sci, kind, conf, n, beh, alt[], reasoning, engine } */
  AI.identify = async function (prepared, habitat, fileName, pos) {
    if (AI.mode === 'live' && pos) {
      const fd = new FormData();
      fd.append('image', prepared.blob, fileName || 'photo.jpg');
      fd.append('lat', pos.lat); fd.append('lng', pos.lng); fd.append('source', pos.src || 'upload');
      const r = await fetch(AI.api + '/identify', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || 'The AI service could not identify this image.');
      const x = j.result || {};
      return normalise({ species_id: x.sp, common_name: x.common, scientific_name: x.sci, kind: x.kind, confidence: x.conf,
        count: x.n, behaviour: x.beh, reasoning: x.reasoning,
        alternatives: (x.alt || []).map(a => ({ species_id: a.sp, confidence: a.conf })) }, x.engine || 'AI vision model');
    }
    // simulated classifier (deterministic from the file name, so re-runs agree)
    await new Promise(r => setTimeout(r, 700));
    let h = 0; for (const ch of (fileName || 'x') + prepared.w + prepared.h) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const sp = BIO.SPECIES[h % BIO.SPECIES.length], conf = 0.55 + ((h >>> 8) % 43) / 100;
    const others = BIO.SPECIES.filter(s => s.kind === sp.kind && s.id !== sp.id);
    return normalise({ species_id: sp.id, confidence: conf, count: 1, behaviour: 'unknown',
      alternatives: [{ species_id: others[h % others.length].id, confidence: +((1 - conf) * 0.6).toFixed(2) }],
      reasoning: 'Simulated result — the AI model is not connected in this view.' }, 'Simulated (demo)');
  };

  function normalise(r, engine) {
    let id = String(r.species_id || 'none').toLowerCase().trim();
    if (id === 'other' || (!BIO.SP[id] && id !== 'none')) {
      const common = String(r.common_name || 'Unlisted species').slice(0, 60), sci = String(r.scientific_name || '').slice(0, 80);
      id = 'x-' + (sci || common).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
      if (!BIO.SP[id]) {
        const s = { id, common, sci, kind: r.kind === 'flora' ? 'flora' : 'fauna', group: 'Unlisted', status: 'NE', centers: [], rate: 0, maxGroup: 1, added: true };
        BIO.SPECIES.push(s); BIO.SP[id] = s;
      }
    }
    const conf = Math.max(0, Math.min(1, Number(r.confidence) || 0));
    const alt = (Array.isArray(r.alternatives) ? r.alternatives : []).filter(a => a && BIO.SP[a.species_id])
      .slice(0, 3).map(a => ({ sp: a.species_id, conf: Math.max(0, Math.min(1, Number(a.confidence) || 0)) }));
    return { sp: id, conf: +conf.toFixed(2), n: Math.max(1, Math.min(500, parseInt(r.count, 10) || 1)),
      beh: String(r.behaviour || 'unknown').slice(0, 30), alt, reasoning: String(r.reasoning || '').slice(0, 300), engine };
  }
})();
