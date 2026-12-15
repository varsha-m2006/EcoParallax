/* Connection to the EcoParallax backend.
   mode 'server': the page was opened from the backend (python -m ecoparallax serve) or js/config.js
                  points at one. All data, sign-in, AI identification and changes go through the API.
   mode 'local' : no backend reachable (e.g. GitHub Pages). The app runs an offline demo in the browser. */
window.BIO = window.BIO || {};
(function () {
  const API = BIO.api = { mode: 'local', base: '', token: null, user: null, health: null };
  const TOKEN_KEY = 'ecoparallax-token';

  API.detect = async function () {
    const cfg = window.ECOPARALLAX_API;
    const bases = cfg ? [String(cfg).replace(/\/+$/, '')] : (location.protocol.startsWith('http') ? [''] : []);
    for (const b of bases) {
      try {
        const r = await fetch(b + '/health', { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (j && j.app === 'EcoParallax') { API.mode = 'server'; API.base = b; API.health = j; break; }
      } catch (e) { /* not reachable */ }
    }
    if (API.mode === 'server') {
      try { API.token = sessionStorage.getItem(TOKEN_KEY); } catch (e) { API.token = null; }
      if (API.token) {
        try { API.user = await API.req('/auth/me'); } catch (e) { API.token = null; API.user = null; }
      }
    }
    return API.mode;
  };

  API.req = async function (path, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    if (API.token) headers.Authorization = 'Bearer ' + API.token;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    const r = await fetch(API.base + path, { method: opts.method || 'GET', headers, body: opts.body });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== '/auth/login') { API.token = null; API.user = null; if (API.onSignedOut) API.onSignedOut(); }
    if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Request failed (' + r.status + ')');
    return j;
  };

  API.login = async function (email, password) {
    const j = await API.req('/auth/login', { method: 'POST', json: { email, password } });
    API.token = j.token; API.user = j.user;
    try { sessionStorage.setItem(TOKEN_KEY, j.token); } catch (e) { /* storage unavailable */ }
    return j.user;
  };
  API.logout = async function () {
    try { await API.req('/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
    API.token = null; API.user = null;
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
  };

  API.observations = after => API.req('/observations?after_seq=' + (after || 0));
  API.traps = () => API.req('/traps');
  API.layouts = () => API.req('/layouts');
  API.alerts = () => API.req('/alerts?include_acked=true');
  API.verify = (id, decision, species) => API.req('/observations/' + encodeURIComponent(id) + '/verify', { method: 'POST', json: { decision, species } });
  API.addLayout = (name, geometry) => API.req('/layouts', { method: 'POST', json: { name, geometry } });
  API.deleteLayout = id => API.req('/layouts/' + encodeURIComponent(id), { method: 'DELETE' });
  API.ack = id => API.req('/alerts/' + encodeURIComponent(id) + '/ack', { method: 'POST' });
  API.simulate = n => API.req('/simulate/live?n=' + (n || 1), { method: 'POST' });
  API.identify = function (blob, name, lat, lng, src, t) {
    const fd = new FormData();
    fd.append('image', blob, name || 'photo.jpg');
    fd.append('lat', lat); fd.append('lng', lng); fd.append('source', src || 'upload');
    if (t) fd.append('t', Math.round(t));
    return API.req('/identify', { method: 'POST', body: fd });
  };
  API.importCsv = function (file) {
    const fd = new FormData(); fd.append('file', file, file.name);
    return API.req('/observations/import', { method: 'POST', body: fd });
  };
})();
