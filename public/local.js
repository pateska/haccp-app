'use strict';
// HACCP - local mode for the Android app. The tablet keeps its restaurant's records itself and
// answers the same /api/... calls as the Node server, through core.js. Files are written by the
// app (HaccpNative): 'site' holds this restaurant's records, 'central' the Zentrale's config (this
// restaurant's part) and products, 'tablet' which restaurant this tablet belongs to, 'restore' the
// Zentrale's last copy of the records, received when pairing. The app exchanges 'site' and
// 'central' with the Zentrale; settings and accesses are edited there. Products belong to the
// restaurant (site.products, sent with its records): the Zentrale's list is only the template, copied in
// on the first start and loadable later ("Aus Vorlage laden"), since each restaurant buys its own brands.
(function () {
  const N = window.HaccpNative;
  if (!N || typeof N.loadFile !== 'function') return;
  const C = window.HaccpCore;
  const { ApiError } = C;
  const TOKEN_MS = 12 * 3600 * 1000;

  const read = name => { try { return JSON.parse(N.loadFile(name) || 'null'); } catch (e) { return null; } };
  const write = (name, value) => {
    if (!N.saveFile(name, JSON.stringify(value))) throw new ApiError(500, 'Speichern auf dem Tablet fehlgeschlagen.');
  };

  let central = read('central');   // { config, products }
  let tablet = read('tablet');     // { siteId }
  let site = read('site');         // this restaurant's records

  const emptySite = siteId => ({
    version: 0, siteId, updatedAt: new Date().toISOString(),
    staff: [], devices: [], areas: [], tasks: [], cleanings: [],
    labelSeq: 0, labels: [], temps: [], quickHidden: [], audit: []
  });
  const clone = v => JSON.parse(JSON.stringify(v));
  // The restaurant's own product list; a tablet without one starts from the Zentrale's template.
  function ensureProducts() {
    if (!site || Array.isArray(site.products)) return;
    site.products = clone((central && central.products) || []);
    core.note(getState(), 'System', 'Produkte aus der Vorlage der Zentrale übernommen: ' + site.products.length);
    saveSite();
  }
  const ready = () => !!(central && tablet && site && site.siteId === tablet.siteId && siteInfo());
  const hasRecords = x => !!x && ['labels', 'temps', 'cleanings', 'staff', 'devices', 'areas'].some(k => (x[k] || []).length);

  // After pairing: take the Zentrale's last copy when this tablet has nothing of its own for the
  // restaurant (a new or replaced tablet). A tablet moved to another restaurant archives its records first.
  function settle() {
    if (!central || !tablet || !siteInfo()) return;
    const copy = read('restore');
    const usable = copy && copy.siteId === tablet.siteId && Array.isArray(copy.labels);
    const own = site && site.siteId === tablet.siteId;
    if (own && (hasRecords(site) || !usable)) return;
    if (site && !own && hasRecords(site)) archive('Standortwechsel-' + new Date().toISOString().slice(0, 10) + '-' + C.randomId().slice(0, 4));
    site = usable ? Object.assign(emptySite(tablet.siteId), copy) : emptySite(tablet.siteId);
    write('site', site);
    if (usable) write('restore', {});
    core.note(getState(), 'System', usable ? 'Tablet gekoppelt, Daten aus der Zentrale übernommen (Stand ' + (copy.updatedAt || '?') + ')' : 'Tablet gekoppelt für ' + siteInfo().name);
    saveSite();
  }
  const siteInfo = () => central && tablet && central.config.sites.find(x => x.id === tablet.siteId);

  // Who answers for self-study trainings: the site's managers, else the owners.
  function responsibleFor(siteId) {
    const users = (central.config.users || []).filter(u => u.active);
    const managers = users.filter(u => u.role === 'manager' && (u.siteIds || []).includes(siteId));
    return (managers.length ? managers : users.filter(u => u.role === 'owner')).map(u => u.name || u.username);
  }
  // The core sees one object; the shared parts are attached without being saved with the site.
  function getState() {
    if (!ready()) throw new ApiError(409, 'Das Tablet ist noch nicht eingerichtet.');
    const info = siteInfo();
    Object.defineProperties(site, {
      settings: { value: central.config.settings, configurable: true, enumerable: false, writable: true },
      site: { value: { id: info.id, name: info.name, code: info.code }, configurable: true, enumerable: false, writable: true },
      mode: { value: central.config.mode, configurable: true, enumerable: false, writable: true },
      trainingDefs: { value: central.config.trainings || [], configurable: true, enumerable: false, writable: true },
      responsible: { value: responsibleFor(info.id), configurable: true, enumerable: false, writable: true }
    });
    return site;
  }
  function saveSite() {
    site.version += 1;
    site.updatedAt = new Date().toISOString();
    write('site', site);
  }
  // Settings are the Zentrale's; the tablet never saves them (see BLOCKED). Products are saved with the site.
  const core = C.createCore({ getState, save: () => saveSite() });

  // --- From the Zentrale: going live and test data ----------------------------------
  // The owner ends the test phase in the Zentrale, for every restaurant. A tablet clears its
  // records when it receives the new resetId, after an archive copy.
  function archive(tag) {
    if (typeof N.archiveFile !== 'function' || !N.archiveFile('site', tag)) {
      throw new ApiError(500, 'Archivkopie konnte nicht angelegt werden. Nichts wurde gelöscht.');
    }
  }
  function applyReset() {
    const cfg = central && central.config;
    if (!cfg || !cfg.resetId || !site || site.resetApplied === cfg.resetId) return;
    archive('TEST-Archiv-' + cfg.resetId);
    core.clearRecords(site);
    if (cfg.resetClearsTestValues && Array.isArray(site.products)) core.clearTestValues(site.products);
    site.resetApplied = cfg.resetId;
    core.note(getState(), 'System', 'Echtbetrieb gestartet: Testdaten gelöscht (Archivkopie auf dem Tablet)');
    saveSite();
  }
  // Test data from the Zentrale: fridges and a cleaning plan, where there are none.
  function applyTestData() {
    const cfg = central.config;
    if (cfg.mode !== 'test' || !cfg.testDataId || site.testDataApplied === cfg.testDataId) return;
    const n = core.fillTestSite(getState());
    const p = C.fillTestProducts(site.products);
    site.testDataApplied = cfg.testDataId;
    core.note(getState(), 'System', 'Testdaten aus der Zentrale: ' + p + ' Produkte, ' + n.fridges + ' Kühlgeräte, ' + n.areas + ' Bereiche, ' + n.tasks + ' Aufgaben');
    saveSite();
  }

  // --- Sessions ------------------------------------------------------------
  // Kept in memory only: restarting the app logs everyone out, as a timeout would.
  const sessions = new Map();
  function newToken(me) {
    const t = C.randomId() + C.randomId() + C.randomId();
    sessions.set(t, { me, exp: Date.now() + TOKEN_MS });
    return t;
  }
  function session(token) {
    const s = token && sessions.get(token);
    if (!s || s.exp < Date.now()) return null;
    return s.me;
  }
  const fails = { n: 0, until: 0 };

  // --- Setup: pairing happens in the app (HaccpNative.zentralePair), with a code from the Zentrale.
  function setup(method, url) {
    if (url === '/api/setup' && method === 'GET') return { ready: ready(), paired: !!tablet };
    throw new ApiError(404, 'Nicht gefunden.');
  }

  // --- Admin login and the Zentrale ------------------------------------------
  async function adminLogin(body, me) {
    const info = siteInfo();
    if (fails.until > Date.now()) throw new ApiError(429, 'Zu viele Versuche. Bitte in 5 Minuten erneut.');
    const failed = msg => {
      fails.n += 1;
      if (fails.n >= 5) { fails.n = 0; fails.until = Date.now() + 5 * 60 * 1000; }
      return new ApiError(403, msg);
    };
    let access;
    if (body.username !== undefined) {
      // An account from the Zentrale, checked against the copy on this tablet: works offline.
      const user = central.config.users.find(u => u.username === String(body.username || '').trim().toLowerCase() && u.active);
      const ok = await C.checkPassword(user || { pass: { salt: 'x', iter: 210000, hash: '0' } }, String(body.password || ''));
      access = user && ok && C.accessFor(central.config, user.username, info.id);
      if (!access) throw failed('Benutzername oder Passwort falsch, oder kein Zugang zu diesem Standort.');
    } else {
      if (!(await C.checkPin(info, body.pin))) throw failed('PIN falsch.');
      access = { role: 'manager', username: '', name: 'Notfall-PIN', perms: C.DEFAULT_PERMS.slice() };
    }
    fails.n = 0;
    const admin = Object.assign({ staffId: me ? me.staffId : null, name: me ? me.name : access.name }, access);
    core.note(getState(), admin.name, 'Verwaltung geöffnet' + (access.username ? ' (' + access.username + ', ' + access.role + ')' : ' mit Notfall-PIN'));
    saveSite();
    return { token: newToken(admin), state: core.publicState(admin) };
  }

  // A manager's rights come from the current config, not from when they logged in.
  function refreshAccess(me) {
    if (!me.username) return me;
    const access = C.accessFor(central.config, me.username, tablet.siteId);
    if (!access) throw new ApiError(401, 'Der Zugang wurde entzogen.');
    me.role = access.role;
    me.perms = access.perms;
    me.lang = access.lang;
    return me;
  }
  // Edited in the Zentrale (web) only.
  const BLOCKED = ['/api/admin/settings', '/api/admin/test-data'];
  function blocked(path) {
    if (BLOCKED.includes(path)) throw new ApiError(403, 'Einstellungen werden in der Zentrale (Web) gepflegt.');
  }

  // Template products this restaurant does not have yet (same ID or same name). Its own stay untouched.
  function templateMissing() {
    const ids = new Set(site.products.map(p => p.id));
    const names = new Set(site.products.map(p => p.name.toLowerCase()));
    return ((central && central.products) || []).filter(p => p.active && !ids.has(p.id) && !names.has(p.name.toLowerCase()));
  }
  function loadTemplate(body, me) {
    if (me.role !== 'owner' && !(me.perms || []).includes('products')) throw new ApiError(403, 'Dafür fehlt die Berechtigung.');
    const missing = templateMissing();
    if (!body.apply) return { missing: missing.map(p => ({ id: p.id, name: p.name, group: p.group })) };
    const want = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
    const added = missing.filter(p => !want || want.has(p.id)).map(clone);
    if (!added.length) throw new ApiError(409, 'Keine neuen Produkte in der Vorlage.');
    site.products.push(...added);
    core.note(getState(), me.name, 'Aus der Vorlage übernommen: ' + added.map(p => p.name).join(', '));
    saveSite();
    return { added: added.length, state: core.publicState(me) };
  }

  async function handle(method, url, body, token) {
    const path = url.split('?')[0];
    const params = new URLSearchParams(url.split('?')[1] || '');
    if (path === '/api/health') return { ok: true, build: 'local' };
    if (path.startsWith('/api/setup')) return setup(method, path);
    if (!ready()) throw new ApiError(409, 'Das Tablet ist noch nicht eingerichtet.');
    ensureProducts();
    applyReset();
    applyTestData();

    if (path === '/api/staff' && method === 'GET') return { staff: core.staffList(), site: getState().site, brand: (getState().settings || {}).brand || '', board: core.board() };
    if (path === '/api/login' && method === 'POST') {
      const person = core.findStaff(body.staffId);
      const me = { staffId: person.id, name: person.name, role: 'staff' };
      return { token: newToken(me), state: core.loginState(me) };
    }
    const me = session(token);
    // The Verwaltung can be opened from the name screen too, before anyone is on the list.
    if (path === '/api/admin-login' && method === 'POST') return adminLogin(body || {}, me);
    if (!me) throw new ApiError(401, 'Bitte neu anmelden.');
    refreshAccess(me);
    blocked(path);
    if (path === '/api/admin/products/template' && method === 'POST') return loadTemplate(body || {}, me);
    return core.route(method, path, params, body || {}, me);
  }

  try { settle(); } catch (e) { console.error(e); }

  window.HaccpLocal = {
    // Same contract as fetch in app.js: resolves with { status, data }.
    async request(url, body, token) {
      try {
        return { status: 200, data: await handle(body === undefined ? 'GET' : 'POST', url, body, token) };
      } catch (e) {
        if (e instanceof ApiError) return { status: e.status, data: { error: e.message } };
        console.error(e);
        return { status: 500, data: { error: 'Interner Fehler: ' + e.message } };
      }
    },
    ready,
    // The app received newer Zentrale data (or files changed underneath): read the files again.
    reload() {
      central = read('central');
      tablet = read('tablet');
      site = read('site');
      try { settle(); } catch (e) { console.error(e); }
      window.dispatchEvent(new Event('haccp-reload'));
    }
  };
}());
