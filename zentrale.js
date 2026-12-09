'use strict';
// HACCP Zentrale - the franchise's centre on the server.
// Node without external packages. The web pages for the owner, and the tablets' pairing and sync.
// Tablets keep working offline; they send their records here and fetch products and settings.
process.env.TZ = process.env.TZ || 'Europe/Vienna';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./core');
const S = require('./zentrale-store');
const TRAINING_TEMPLATES = require('./zentrale-trainings');
const CSV = require('./zentrale-csv');

const PORT = Number(process.env.PORT || 3160);
const HOST = process.env.HOST || '127.0.0.1';
const WEB = path.join(__dirname, 'public-zentrale');
const SHARED = { '/core.js': 'core.js', '/report.js': 'public/report.js', '/icon.svg': 'public/icon.svg' };
const MAX_WEB_BODY = 2 * 1024 * 1024;
const MAX_SYNC_BODY = 20 * 1024 * 1024;
const SESSION_HOURS = 12;
const CODE_MINUTES = 30;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

const { ApiError } = C;
const bad = msg => new ApiError(400, msg);
const SECRET = S.secret();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png'
};
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
};

// --- Helpers ---------------------------------------------------------------------
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
function safeEqual(a, b) {
  return crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
}
function send(res, status, body, type, extra) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, Object.assign({ 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-store' }, SECURITY, extra || {}));
  res.end(buf);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data), MIME['.json']);
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > max) { reject(new ApiError(413, 'Zu viele Daten.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch (e) { reject(bad('Ungültige Daten.')); }
    });
    req.on('error', reject);
  });
}
const clientIp = req => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
const bearer = req => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

// Failed attempts per key (IP, account): 5 misses lock it for 5 minutes.
const attempts = new Map();
function checkLock(...keys) {
  for (const k of keys) {
    const a = attempts.get(k);
    if (a && a.until > Date.now()) throw new ApiError(429, 'Zu viele Versuche. Bitte in 5 Minuten erneut.');
  }
}
function noteFail(...keys) {
  for (const k of keys) {
    const a = attempts.get(k) || { n: 0, until: 0 };
    a.n += 1;
    if (a.n >= 5) { a.n = 0; a.until = Date.now() + 5 * 60 * 1000; }
    attempts.set(k, a);
  }
}

// --- Web sessions ------------------------------------------------------------------
// Signed, not stored. A changed password, a deactivated account or a new role ends it.
const sign = body => crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
function makeSession(u) {
  const body = Buffer.from(JSON.stringify({ u: u.username, pv: u.passChangedAt || '', exp: Date.now() + SESSION_HOURS * 36e5 })).toString('base64url');
  return body + '.' + sign(body);
}
function readSession(req) {
  const [body, sig] = bearer(req).split('.');
  if (!body || !sig || !safeEqual(sign(body), sig)) return null;
  let t;
  try { t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!(t.exp > Date.now())) return null;
  const u = S.config().users.find(x => x.username === t.u && x.active);
  if (!u || (u.passChangedAt || '') !== t.pv) return null;
  return u;
}
const meOf = u => ({ username: u.username, name: u.name, role: u.role, siteIds: u.siteIds || [], perms: u.role === 'owner' ? C.PERMS.slice() : (u.perms || []).slice() });
const isOwner = me => me.role === 'owner';
function requireOwner(me) { if (!isOwner(me)) throw new ApiError(403, 'Nur für die Zentrale.'); }
function requirePerm(me, perm) { if (!isOwner(me) && !me.perms.includes(perm)) throw new ApiError(403, 'Dafür fehlt die Berechtigung.'); }
function requireSite(me, siteId) {
  const site = S.config().sites.find(x => x.id === siteId);
  if (!site) throw new ApiError(404, 'Standort nicht gefunden.');
  if (!isOwner(me) && !me.siteIds.includes(siteId)) throw new ApiError(403, 'Kein Zugang zu diesem Standort.');
  return site;
}

// --- The Zentrale's state for the browser --------------------------------------------
function siteSummary(site) {
  const latest = S.loadSiteCopy(site.id, 'latest');
  const dev = S.devices().devices.filter(d => d.siteId === site.id && !d.revokedAt);
  return {
    hasTablet: dev.length > 0,
    pendingProducts: S.pendingChanges(site.id).items.length,
    lastSyncAt: dev.reduce((t, d) => (d.lastSyncAt && d.lastSyncAt > t ? d.lastSyncAt : t), '') || null,
    dataAt: latest ? latest.updatedAt : null,
    counts: latest ? { labels: (latest.labels || []).length, temps: (latest.temps || []).length, cleanings: (latest.cleanings || []).length, staff: (latest.staff || []).filter(x => x.active).length } : null,
    devices: dev.map(publicDevice)
  };
}
const publicDevice = d => ({ id: d.id, siteId: d.siteId, name: d.name, pairedAt: d.pairedAt, pairedBy: d.pairedBy, lastSyncAt: d.lastSyncAt || null, lastIp: d.lastIp || null, app: d.app || null, revokedAt: d.revokedAt || null });

function state(me) {
  const cfg = S.config();
  const pub = C.publicConfig(cfg);
  const mine = s => isOwner(me) || me.siteIds.includes(s.id);
  pub.sites = pub.sites.filter(mine).map(s => Object.assign(s, siteSummary(s)));
  if (!isOwner(me)) pub.users = [];
  const codes = S.devices().codes.filter(c => c.exp > Date.now());
  return {
    me,
    config: pub,
    // Each restaurant's own product list, as it is or will be after its tablet's next sync.
    productsBySite: Object.fromEntries(pub.sites.map(x => [x.id, S.siteProducts(x.id)])),
    apk: apkInfo(),
    lists: { states: C.STATES, stations: C.STATIONS, groups: C.GROUPS, storage: C.STORAGE, sources: C.SOURCES, allergens: C.ALLERGENS, perms: C.PERMS, testSource: C.TEST_SOURCE },
    codes: isOwner(me) ? codes.map(c => ({ siteId: c.siteId, exp: new Date(c.exp).toISOString() })) : [],
    revoked: isOwner(me) ? S.devices().devices.filter(d => d.revokedAt).slice(-20).map(publicDevice) : [],
    audit: isOwner(me) ? S.audit().slice(-200).reverse() : []
  };
}

// The product rules are core's; here the "state" is one restaurant's product list.
function productCore(siteId) {
  const st = { products: siteId ? S.siteProducts(siteId) : [], settings: S.config().settings, audit: [] };
  const core = C.createCore({ getState: () => st, save() {} });
  return { st, core };
}

// Copies the products another restaurant has to one without a tablet (a new one being set up).
// Products it already has (same ID or name) stay as they are.
function copyProducts(toId, fromId, me) {
  if (S.hasTablet(toId)) throw new ApiError(409, 'Dieser Standort hat schon ein Tablet. Produkte pflegt jetzt das Tablet.');
  if (toId === fromId) throw bad('Quelle und Ziel sind gleich.');
  const from = requireSite(me, fromId);
  const list = S.siteProducts(toId);
  const ids = new Set(list.map(p => p.id));
  const names = new Set(list.map(p => p.name.toLowerCase()));
  const added = S.siteProducts(fromId).filter(p => !ids.has(p.id) && !names.has(p.name.toLowerCase()));
  S.saveSiteProducts(toId, list.concat(added), me.name);
  return { from, added: added.length };
}

function importProducts(body, me) {
  requirePerm(me, 'products');
  const site = requireSite(me, body.siteId);
  const rows = CSV.readProducts(body.csv);
  if (rows.length > 2000) throw bad('Höchstens 2000 Zeilen.');
  // A dry run on a copy, row by row, so every problem shows at once.
  const products = S.siteProducts(site.id);
  const st = { products, settings: {}, audit: [] };
  const core = C.createCore({ getState: () => st, save() {} });
  const result = { created: [], changed: [], same: 0, errors: [] };
  const seen = new Set();
  for (const r of rows) {
    if (r.error) { result.errors.push({ line: r.line, name: r.name, error: r.error }); continue; }
    const b = r.body;
    let old = b.id ? products.find(p => p.id === b.id) : null;
    if (b.id && !old) { result.errors.push({ line: r.line, name: b.name, error: 'Unbekannte ID. Für neue Produkte die ID leer lassen.' }); continue; }
    if (!old) old = products.find(p => p.name.toLowerCase() === b.name.toLowerCase());
    if (old) b.id = old.id;
    if (b.id && seen.has(b.id)) { result.errors.push({ line: r.line, name: b.name, error: 'Produkt kommt doppelt vor.' }); continue; }
    const before = old ? JSON.stringify(old) : null;
    try {
      const p = core.saveProduct(st, b, me);
      seen.add(p.id);
      if (!before) result.created.push(p.name);
      else if (before !== JSON.stringify(p)) result.changed.push(p.name);
      else result.same += 1;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      result.errors.push({ line: r.line, name: b.name, error: e.message });
    }
  }
  if (body.apply) {
    if (result.errors.length) throw bad('Die Datei hat noch Fehler. Nichts wurde übernommen.');
    if (!result.created.length && !result.changed.length) return result;
    S.saveSiteProducts(site.id, products, me.name);
    S.note(me.name, 'Produkte importiert (' + site.code + '): ' + result.created.length + ' neu, ' + result.changed.length + ' geändert');
    result.applied = true;
  }
  return result;
}

function newCode() {
  const b = crypto.randomBytes(8);
  return Array.from(b, x => CODE_CHARS[x % CODE_CHARS.length]).join('');
}
const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Going live: one step for every restaurant. Tablets clear their records when they receive the
// new resetId; the Zentrale moves the test phase's copies aside.
function goLive(body, me) {
  const cfg = S.config();
  if (cfg.mode !== 'test') throw new ApiError(409, 'Der Echtbetrieb läuft schon.');
  if (String(body.confirm || '').trim() !== 'ECHTBETRIEB') throw bad('Zur Bestätigung bitte genau „ECHTBETRIEB“ eingeben.');
  const resetId = S.today() + '-' + C.randomId().slice(0, 6);
  let moved = 0;
  cfg.sites.forEach(s => {
    // A restaurant without a tablet keeps its prepared product list; tablets keep theirs themselves.
    const keep = S.hasTablet(s.id) ? null : S.siteProducts(s.id);
    moved += S.archiveTestCopies(s.id, resetId);
    if (keep && keep.length) {
      if (body.clearTestValues) C.clearTestValues(keep);
      S.saveSiteCopy(s.id, Object.assign(S.emptySiteCopy(s.id), { products: keep, resetApplied: resetId }));
    }
  });
  cfg.mode = 'live';
  cfg.liveSince = new Date().toISOString();
  cfg.liveBy = me.username;
  cfg.resetId = resetId;
  // The tablets clear the test values in their own product lists too.
  cfg.resetClearsTestValues = !!body.clearTestValues;
  S.saveCentral();
  S.note(me.name, 'Echtbetrieb gestartet (' + resetId + ')' + (body.clearTestValues ? ', Test-Haltbarkeiten gelöscht' : '') + ', ' + moved + ' Test-Sicherungen archiviert');
}

// A restaurant's copy as core sees it: the records plus the Zentrale's settings. The products are the
// restaurant's own list as its tablet last sent it.
function siteState(siteId, day) {
  const cfg = S.config();
  const info = cfg.sites.find(x => x.id === siteId);
  const copy = S.loadSiteCopy(siteId, day || 'latest');
  if (!copy) throw new ApiError(404, 'Für diesen Standort gibt es noch keine Daten.');
  return Object.assign({ staff: [], devices: [], areas: [], tasks: [], cleanings: [], labels: [], temps: [], audit: [], quickHidden: [] }, copy, {
    products: Array.isArray(copy.products) ? copy.products : [], settings: cfg.settings, site: { id: info.id, name: info.name, code: info.code }, mode: cfg.mode,
    trainingDefs: cfg.trainings || []
  });
}

// --- Web API ----------------------------------------------------------------------
async function webApi(req, res, url, params) {
  const isPost = req.method === 'POST';
  if (url === '/api/z/login' && isPost) {
    const ip = clientIp(req);
    const b = await readBody(req, MAX_WEB_BODY);
    const username = String(b.username || '').trim().toLowerCase().slice(0, 40);
    checkLock('ip:' + ip, 'user:' + username);
    const u = S.config().users.find(x => x.username === username && x.active);
    // The same work and answer whether or not the account exists.
    const ok = await C.checkSecret(u ? u.pass : { salt: 'x', iter: 210000, hash: '0' }, String(b.password || ''));
    if (!u || !ok) { noteFail('ip:' + ip, 'user:' + username); throw new ApiError(403, 'Benutzername oder Passwort falsch.'); }
    attempts.delete('ip:' + ip);
    attempts.delete('user:' + username);
    S.note(u.name, 'Angemeldet (Web)');
    return json(res, 200, { token: makeSession(u), state: state(meOf(u)) });
  }

  const u = readSession(req);
  if (!u) throw new ApiError(401, 'Bitte neu anmelden.');
  const me = meOf(u);
  if (url === '/api/z/state' && req.method === 'GET') return json(res, 200, state(me));

  // Downloads: CSV and JSON, read-only.
  if (url === '/api/z/products.csv' && req.method === 'GET') {
    const site = requireSite(me, params.get('siteId'));
    return send(res, 200, CSV.productsCsv(S.siteProducts(site.id)), 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="produkte-' + site.code + '-' + S.today() + '.csv"' });
  }
  if (url === '/api/z/backups' && req.method === 'GET') {
    requirePerm(me, 'reports');
    const site = requireSite(me, params.get('siteId'));
    return json(res, 200, { site: { id: site.id, name: site.name, code: site.code }, days: S.listSiteCopies(site.id) });
  }
  if (url === '/api/z/backup' && req.method === 'GET') {
    requirePerm(me, 'reports');
    const site = requireSite(me, params.get('siteId'));
    const day = params.get('day') || 'latest';
    const copy = S.loadSiteCopy(site.id, day);
    if (!copy) throw new ApiError(404, 'Sicherung nicht gefunden.');
    const format = params.get('format') || 'json';
    const base = 'haccp-' + site.code + '-' + (day === 'latest' ? S.today() : day);
    const fn = { labels: CSV.labelsCsv, temps: CSV.tempsCsv, cleanings: CSV.cleaningsCsv }[format];
    if (fn) return send(res, 200, fn(copy), 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="' + base + '-' + format + '.csv"' });
    if (format !== 'json') throw bad('Unbekanntes Format.');
    return send(res, 200, JSON.stringify(copy, null, 1), MIME['.json'], { 'content-disposition': 'attachment; filename="' + base + '.json"' });
  }
  if (url === '/api/z/report' && req.method === 'GET') {
    requirePerm(me, 'reports');
    const site = requireSite(me, params.get('siteId'));
    const st = siteState(site.id);
    const core = C.createCore({ getState: () => st, save() {} });
    const data = core.report(st, params, { name: me.name });
    S.note(me.name, 'Kontrollbericht ' + site.code + ': ' + params.get('from') + ' bis ' + params.get('to'));
    return json(res, 200, data);
  }

  if (!isPost) throw new ApiError(404, 'Nicht gefunden.');
  const b = await readBody(req, MAX_WEB_BODY);
  const done = () => json(res, 200, { state: state(me) });

  if (url === '/api/z/password') {
    // Own password: the old one is required.
    const ip = clientIp(req);
    checkLock('ip:' + ip, 'user:' + u.username);
    if (!(await C.checkPassword(u, String(b.old || '')))) { noteFail('ip:' + ip, 'user:' + u.username); throw new ApiError(403, 'Bisheriges Passwort falsch.'); }
    u.pass = await C.hashPassword(String(b.password || ''));
    u.passChangedAt = new Date().toISOString();
    S.saveCentral();
    S.note(me.name, 'Eigenes Passwort geändert');
    return json(res, 200, { token: makeSession(u), state: state(me) });
  }
  if (url === '/api/z/product') {
    requirePerm(me, 'products');
    const site = requireSite(me, b.siteId);
    const { st, core } = productCore(site.id);
    const p = core.saveProduct(st, b, me);
    S.saveSiteProducts(site.id, st.products, me.name);
    S.note(me.name, 'Produkt gespeichert (' + site.code + '): ' + p.name + (p.active ? '' : ' (inaktiv)'));
    return json(res, 200, { product: p, state: state(me) });
  }
  if (url === '/api/z/product/delete') {
    // Labels keep their own copy of name, shelf life and allergens, so old labels and reports stay complete.
    requirePerm(me, 'products');
    const site = requireSite(me, b.siteId);
    const list = S.siteProducts(site.id);
    const i = list.findIndex(p => p.id === String(b.id || ''));
    if (i < 0) throw new ApiError(404, 'Produkt nicht gefunden.');
    const [gone] = list.splice(i, 1);
    S.saveSiteProducts(site.id, list, me.name);
    S.note(me.name, 'Produkt gelöscht (' + site.code + '): ' + JSON.stringify(gone));
    return json(res, 200, { state: state(me) });
  }
  if (url === '/api/z/products/import') {
    const result = importProducts(b, me);
    return json(res, 200, { result, state: result.applied ? state(me) : undefined });
  }

  requireOwner(me);
  const cfg = S.config();
  if (url === '/api/z/training') {
    const t = C.saveTraining(cfg, b);
    S.saveCentral();
    S.note(me.name, 'Schulung gespeichert: ' + t.title + ' (Version ' + t.version + (t.active ? '' : ', inaktiv') + ')');
    return done();
  }
  if (url === '/api/z/training-templates') {
    cfg.trainings = cfg.trainings || [];
    const added = TRAINING_TEMPLATES.filter(x => !cfg.trainings.some(t => t.kind === x.kind)).map(x => C.saveTraining(cfg, x));
    if (!added.length) throw new ApiError(409, 'Die Vorlagen sind schon angelegt.');
    S.saveCentral();
    S.note(me.name, 'Schulungsvorlagen angelegt: ' + added.map(t => t.title).join(', '));
    return done();
  }
  if (url === '/api/z/settings') {
    const { st, core } = productCore();
    core.saveSettings(st, b, me);
    cfg.settings = st.settings;
    S.saveCentral();
    S.note(me.name, 'Einstellungen: Etikett ' + st.settings.labelW + ' × ' + st.settings.labelH + ' mm' + (st.settings.brand ? ', Name ' + st.settings.brand : ''));
    return done();
  }
  if (url === '/api/z/site') {
    if (b.copyFrom && b.id && S.hasTablet(b.id)) throw new ApiError(409, 'Dieser Standort hat schon ein Tablet. Produkte pflegt jetzt das Tablet.');
    if (b.copyFrom) requireSite(me, b.copyFrom);
    const s = await C.saveSite(cfg, b);
    S.saveCentral();
    S.note(me.name, 'Standort gespeichert: ' + s.name + ' (' + s.code + ')' + (s.active ? '' : ' (inaktiv)') + (b.pin ? ', neue Notfall-PIN' : ''));
    if (!b.copyFrom) return done();
    const r = copyProducts(s.id, b.copyFrom, me);
    S.note(me.name, 'Produkte übernommen von ' + r.from.name + ' nach ' + s.name + ': ' + r.added);
    return json(res, 200, { copied: r.added, siteId: s.id, state: state(me) });
  }
  if (url === '/api/z/user') {
    const x = await C.saveUser(cfg, b);
    S.saveCentral();
    S.note(me.name, 'Zugang gespeichert: ' + x.username + ' (' + x.role + (x.role === 'manager' ? ': ' + x.perms.join(', ') : '') + ')' + (x.active ? '' : ' (inaktiv)') + (b.password ? ', neues Passwort' : ''));
    return done();
  }
  if (url === '/api/z/pair') {
    const site = requireSite(me, b.siteId);
    if (!site.active) throw bad('Der Standort ist inaktiv.');
    const d = S.devices();
    const code = newCode();
    d.codes = d.codes.filter(c => c.siteId !== site.id && c.exp > Date.now());
    d.codes.push({ hash: sha(code), siteId: site.id, exp: Date.now() + CODE_MINUTES * 60000, by: me.username });
    S.saveDevices();
    S.note(me.name, 'Kopplungscode erstellt für ' + site.name);
    return json(res, 200, { code, exp: new Date(Date.now() + CODE_MINUTES * 60000).toISOString(), state: state(me) });
  }
  if (url === '/api/z/pair/cancel') {
    const d = S.devices();
    d.codes = d.codes.filter(c => c.siteId !== b.siteId);
    S.saveDevices();
    return done();
  }
  if (url === '/api/z/device/revoke') {
    const dev = S.devices().devices.find(x => x.id === b.id && !x.revokedAt);
    if (!dev) throw new ApiError(404, 'Tablet nicht gefunden.');
    dev.revokedAt = new Date().toISOString();
    dev.revokedBy = me.username;
    S.saveDevices();
    S.note(me.name, 'Tablet entkoppelt: ' + dev.name + ' (' + ((cfg.sites.find(s => s.id === dev.siteId) || {}).name || '?') + ')');
    return done();
  }
  if (url === '/api/z/test-data') {
    if (cfg.mode !== 'test') throw bad('Testdaten nur im Testbetrieb.');
    // Restaurants without a tablet get the placeholders in their prepared list; tablets fill their own.
    let n = 0;
    cfg.sites.filter(x => !S.hasTablet(x.id)).forEach(x => {
      const list = S.siteProducts(x.id);
      const k = C.fillTestProducts(list);
      if (k) { S.saveSiteProducts(x.id, list, me.name); n += k; }
    });
    cfg.testDataId = C.randomId(); // tablets add test values, fridges and a cleaning plan when they see a new one
    S.saveCentral();
    S.note(me.name, 'Testdaten geladen: ' + n + ' Produkte ohne Tablet; Produkte, Kühlgeräte und Reinigungsplan folgen auf den Tablets');
    return json(res, 200, { products: n, state: state(me) });
  }
  if (url === '/api/z/golive') {
    goLive(b, me);
    return done();
  }
  throw new ApiError(404, 'Nicht gefunden.');
}

// --- Tablet API -------------------------------------------------------------------
// What a tablet fetches: its part of the config and the product edits made for it in the web.
function centralFor(siteId) {
  const ch = S.pendingChanges(siteId);
  return { config: C.tabletConfig(S.config(), siteId), products: [], productChanges: ch.items };
}
function readDevice(req) {
  const token = bearer(req);
  if (!token) return null;
  const h = sha(token);
  return S.devices().devices.find(d => d.tokenHash === h) || null;
}

async function deviceApi(req, res, url) {
  if (req.method !== 'POST') throw new ApiError(404, 'Nicht gefunden.');
  if (url === '/api/device/pair') {
    const ip = clientIp(req);
    checkLock('pair:' + ip);
    const b = await readBody(req, MAX_WEB_BODY);
    const code = cleanCode(b.code);
    const d = S.devices();
    const entry = code.length === 8 && d.codes.find(c => c.hash === sha(code) && c.exp > Date.now());
    if (!entry) { noteFail('pair:' + ip); throw new ApiError(403, 'Code ungültig oder abgelaufen.'); }
    const site = S.config().sites.find(x => x.id === entry.siteId && x.active);
    if (!site) throw new ApiError(404, 'Standort nicht gefunden oder inaktiv.');
    d.codes = d.codes.filter(c => c !== entry);
    // One tablet per restaurant: a new one replaces the old.
    const now = new Date().toISOString();
    d.devices.filter(x => x.siteId === site.id && !x.revokedAt).forEach(x => { x.revokedAt = now; x.revokedBy = 'ersetzt'; });
    const token = crypto.randomBytes(32).toString('base64url');
    const dev = {
      id: C.randomId(), siteId: site.id, tokenHash: sha(token), name: String(b.name || 'Tablet').slice(0, 60),
      app: String(b.app || '').slice(0, 40), pairedAt: now, pairedBy: entry.by, lastSyncAt: null, lastIp: ip
    };
    d.devices.push(dev);
    S.saveDevices();
    S.note('System', 'Tablet gekoppelt: ' + dev.name + ' für ' + site.name);
    // The last copy, with the web's waiting product edits already in it.
    const copy = S.loadSiteCopy(site.id, 'latest');
    if (copy) { copy.products = S.siteProducts(site.id); copy.productChangeSeq = S.pendingChanges(site.id).seq; }
    return json(res, 200, { token, siteId: site.id, central: centralFor(site.id), site: copy });
  }
  if (url === '/api/device/sync') {
    const dev = readDevice(req);
    if (!dev || dev.revokedAt) return json(res, 401, { error: 'Dieses Tablet ist nicht mehr gekoppelt.', revoked: true });
    const b = await readBody(req, MAX_SYNC_BODY);
    const cfg = S.config();
    if (b.site) {
      const site = b.site;
      if (site.siteId !== dev.siteId || !Array.isArray(site.labels)) throw bad('Die Daten gehören nicht zu diesem Standort.');
      // A tablet that has not cleared its test records yet must not overwrite the live copy.
      if (cfg.resetId && site.resetApplied !== cfg.resetId) S.saveTestLeftover(dev.siteId, cfg.resetId, site);
      else {
        S.saveSiteCopy(dev.siteId, site);
        S.pruneChanges(dev.siteId, site.productChangeSeq);
      }
    }
    dev.lastSyncAt = new Date().toISOString();
    dev.lastIp = clientIp(req);
    if (b.app) dev.app = String(b.app).slice(0, 40);
    S.saveDevices();
    // Web edits for the products count as new as long as the tablet has not confirmed them.
    const fresh = b.centralUpdatedAt !== cfg.updatedAt || S.pendingChanges(dev.siteId).items.length > 0;
    return json(res, 200, { ok: true, at: dev.lastSyncAt, central: fresh ? centralFor(dev.siteId) : null });
  }
  throw new ApiError(404, 'Nicht gefunden.');
}

// --- Tablet app download (android/release.sh publishes here) ---------------------------
// Public, like any app store link: the APK holds no secrets, only the Zentrale's address.
const DOWNLOAD = path.join(__dirname, 'public', 'download');
function apkInfo() {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(DOWNLOAD, 'version.json'), 'utf8'));
    return /^HACCP-[\w.-]+\.apk$/.test(v.file) && fs.existsSync(path.join(DOWNLOAD, v.file)) ? v : null;
  } catch (e) { return null; }
}
function serveDownload(res, url) {
  const v = apkInfo();
  if (url === '/download/version.json') return v ? json(res, 200, v) : json(res, 404, { error: 'Keine App veröffentlicht.' });
  if (url === '/download' || url === '/download/') {
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const body = v
      ? '<p>Version <b>' + esc(v.versionName) + '</b> (' + esc(v.versionCode) + '), ' + (v.size / 1048576).toFixed(1) + ' MB, erstellt ' + esc(new Date(v.builtAt).toLocaleString('de-AT', { timeZone: 'Europe/Vienna' })) + '</p>'
        + '<p><a class="btn" href="/download/' + esc(v.file) + '">App herunterladen</a></p>'
        + '<p class="hint">Auf dem Tablet öffnen und installieren. Bei einer neuen Version einfach darüber installieren: Einträge und Kopplung bleiben erhalten.</p>'
        + '<p class="hint">SHA-256: <code>' + esc(v.sha256) + '</code></p>'
      : '<p>Noch keine App veröffentlicht.</p>';
    const html = '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HACCP-App herunterladen</title>'
      + '<style>body{font:17px/1.5 system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#1c1c1c}.btn{display:inline-block;background:#1c1c1c;color:#fff;padding:14px 22px;border-radius:10px;text-decoration:none;font-weight:600}.hint{color:#666;font-size:14px}code{word-break:break-all}</style>'
      + '</head><body><h1>HACCP-App für das Tablet</h1>' + body + '</body></html>';
    return send(res, 200, html, MIME['.html']);
  }
  if (v && url === '/download/' + v.file) {
    return fs.readFile(path.join(DOWNLOAD, v.file), (err, buf) => {
      if (err) return json(res, 404, { error: 'not found' });
      send(res, 200, buf, 'application/vnd.android.package-archive', { 'content-disposition': 'attachment; filename="' + v.file + '"' });
    });
  }
  return json(res, 404, { error: 'not found' });
}

// --- Static files -------------------------------------------------------------------
function buildId() {
  return ['public-zentrale/index.html', 'public-zentrale/zentrale-app.js', 'public-zentrale/zentrale.css', 'core.js', 'public/report.js']
    .map(f => { try { return fs.statSync(path.join(__dirname, f)).mtimeMs.toString(36); } catch (e) { return '0'; } }).join('-');
}
function serveStatic(res, url) {
  if (url === '/' || url === '/index.html') {
    const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8').replace(/"\/([a-z-]+\.(?:js|css))"/g, '"/$1?v=' + buildId() + '"');
    return send(res, 200, html, MIME['.html']);
  }
  let file;
  if (SHARED[url]) file = path.join(__dirname, SHARED[url]);
  else {
    let rel;
    try { rel = decodeURIComponent(url).replace(/^\/+/, ''); } catch (e) { return json(res, 400, { error: 'bad path' }); }
    file = path.join(WEB, path.normalize(rel));
    if (!file.startsWith(WEB + path.sep)) return json(res, 403, { error: 'forbidden' });
  }
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    send(res, 200, buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', { 'cache-control': 'no-cache' });
  });
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url || '/', 'http://local');
  const url = parsed.pathname;
  try {
    if (url === '/api/health') return json(res, 200, { ok: true, build: buildId() });
    if (url.startsWith('/api/z/')) return await webApi(req, res, url, parsed.searchParams);
    if (url.startsWith('/api/device/')) return await deviceApi(req, res, url);
    if (url.startsWith('/api/')) throw new ApiError(404, 'Nicht gefunden.');
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
    if (url === '/download' || url.startsWith('/download/')) return serveDownload(res, url);
    return serveStatic(res, url);
  } catch (e) {
    if (e instanceof ApiError) return json(res, e.status, { error: e.message });
    console.error(new Date().toISOString(), e);
    return json(res, 500, { error: 'Serverfehler.' });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(new Date().toISOString(), 'HACCP Zentrale läuft auf http://' + HOST + ':' + PORT + ', Daten: ' + S.DIR));
}
module.exports = { server };
