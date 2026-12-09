'use strict';
// HACCP Zentrale - files on the server. Atomic writes; files are read again when another
// process (the owner CLI) changed them.
//
//   config.json             sites, accounts, settings, mode (core.emptyConfig)
//   products.json           the former shared product template (2.1); no longer read, kept as archive
//   devices.json            paired tablets and open pairing codes (hashes only)
//   audit.json              who changed what in the Zentrale
//   secret.key              signs the web sessions
//   sites/<siteId>/latest.json        the restaurant's records as its tablet last sent them
//   sites/<siteId>/<YYYY-MM-DD>.json  the last state of each day, kept KEEP_DAYS days
//   sites/<siteId>/test-<resetId>/    the test phase's copies, moved aside when going live
//   sites/<siteId>/product-changes.json  product edits from the web, waiting for the paired tablet
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./core');

const DIR = process.env.HACCP_ZENTRALE_DATA || path.join(__dirname, 'data-zentrale');
const KEEP_DAYS = 400;
const AUDIT_MAX = 5000;

const file = name => path.join(DIR, name);
const cache = new Map(); // name -> { mtimeMs, value }

function writeAtomic(target, text) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, target);
}

function read(name, fallback) {
  const f = file(name);
  let st;
  try { st = fs.statSync(f); } catch (e) {
    const value = fallback();
    write(name, value);
    return value;
  }
  const c = cache.get(name);
  if (c && c.mtimeMs === st.mtimeMs) return c.value;
  const value = JSON.parse(fs.readFileSync(f, 'utf8'));
  cache.set(name, { mtimeMs: st.mtimeMs, value });
  return value;
}
function write(name, value) {
  writeAtomic(file(name), JSON.stringify(value, null, 1));
  cache.set(name, { mtimeMs: fs.statSync(file(name)).mtimeMs, value });
}

const config = () => read('config.json', C.emptyConfig);
const products = () => read('products.json', C.seedProducts);
const devices = () => read('devices.json', () => ({ devices: [], codes: [] }));
const audit = () => read('audit.json', () => []);

// Every change to config or products gives the tablets something new to fetch.
function saveCentral() {
  const cfg = config();
  cfg.version = (cfg.version || 0) + 1;
  cfg.updatedAt = new Date().toISOString();
  write('products.json', products());
  write('config.json', cfg);
}
const saveDevices = () => write('devices.json', devices());
function note(by, what) {
  const a = audit();
  a.push({ at: new Date().toISOString(), by, what });
  if (a.length > AUDIT_MAX) a.splice(0, a.length - AUDIT_MAX);
  write('audit.json', a);
}

function secret() {
  const f = file('secret.key');
  if (!fs.existsSync(f)) writeAtomic(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8').trim();
}

// --- Restaurants' records ------------------------------------------------------
const SAFE_ID = /^[a-f0-9]{6,20}$/;
function siteDir(siteId) {
  if (!SAFE_ID.test(siteId)) throw new C.ApiError(400, 'Ungültiger Standort.');
  return file(path.join('sites', siteId));
}
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' }); // YYYY-MM-DD

function saveSiteCopy(siteId, site) {
  const dir = siteDir(siteId);
  const text = JSON.stringify(site);
  writeAtomic(path.join(dir, 'latest.json'), text);
  // Task photos are set-up, not records: the latest copy keeps them for a restore, the daily ones do not.
  writeAtomic(path.join(dir, today() + '.json'), site.photos ? JSON.stringify(Object.assign({}, site, { photos: undefined })) : text);
  prune(dir);
}
function prune(dir) {
  const cut = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const f of fs.readdirSync(dir)) {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(f);
    if (m && m[1] < cut) fs.unlinkSync(path.join(dir, f));
  }
}
// name: 'latest' or a day. Null when there is none.
function loadSiteCopy(siteId, name) {
  if (name !== 'latest' && !/^\d{4}-\d{2}-\d{2}$/.test(name)) throw new C.ApiError(400, 'Ungültige Sicherung.');
  const f = path.join(siteDir(siteId), name + '.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
}
function listSiteCopies(siteId) {
  const dir = siteDir(siteId);
  let files = [];
  try { files = fs.readdirSync(dir); } catch (e) { return []; }
  return files.filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse()
    .map(f => ({ day: f.slice(0, 10), size: fs.statSync(path.join(dir, f)).size }));
}
// Going live: the test phase's copies leave the list, but stay on disk.
function archiveTestCopies(siteId, resetId) {
  const dir = siteDir(siteId);
  let files = [];
  try { files = fs.readdirSync(dir); } catch (e) { return 0; }
  const to = path.join(dir, 'test-' + resetId);
  let n = 0;
  for (const f of files) {
    if (f !== 'latest.json' && !/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
    fs.mkdirSync(to, { recursive: true });
    fs.renameSync(path.join(dir, f), path.join(to, f));
    n += 1;
  }
  return n;
}
// --- Products: each restaurant's own list ------------------------------------------
// The list lives in the restaurant's copy (latest.json). Without a paired tablet the web writes it
// there directly; with one, web edits wait in product-changes.json until the tablet has applied them
// (it sends back productChangeSeq), so the tablet stays the owner of its records.
function emptySiteCopy(siteId) {
  return { version: 0, siteId, updatedAt: new Date().toISOString(), staff: [], devices: [], areas: [], tasks: [], cleanings: [],
    labelSeq: 0, labels: [], temps: [], quickHidden: [], audit: [], products: [] };
}
function loadChanges(siteId) {
  try { return JSON.parse(fs.readFileSync(path.join(siteDir(siteId), 'product-changes.json'), 'utf8')); } catch (e) { return { seq: 0, items: [] }; }
}
function saveChanges(siteId, ch) {
  writeAtomic(path.join(siteDir(siteId), 'product-changes.json'), JSON.stringify(ch));
}
// Changes the tablet has not applied yet, judged by the copy it last sent.
function pendingChanges(siteId) {
  const copy = loadSiteCopy(siteId, 'latest');
  const done = (copy && copy.productChangeSeq) || 0;
  const ch = loadChanges(siteId);
  return { seq: ch.seq, items: ch.items.filter(x => x.seq > done) };
}
function applyChanges(list, items) {
  items.forEach(x => {
    const i = list.findIndex(p => p.id === (x.product ? x.product.id : x.deletedId));
    if (x.product) { if (i >= 0) list[i] = x.product; else list.push(x.product); } else if (i >= 0) list.splice(i, 1);
  });
  return list;
}
// What the restaurant's list is, or will be once its tablet has the waiting changes.
function siteProducts(siteId) {
  const copy = loadSiteCopy(siteId, 'latest');
  const list = JSON.parse(JSON.stringify((copy && Array.isArray(copy.products)) ? copy.products : []));
  return applyChanges(list, pendingChanges(siteId).items);
}
const hasTablet = siteId => devices().devices.some(d => d.siteId === siteId && !d.revokedAt);
// Writes a restaurant's new list: straight into its copy, or as changes for its tablet.
function saveSiteProducts(siteId, list, by) {
  if (hasTablet(siteId)) {
    const before = new Map(siteProducts(siteId).map(p => [p.id, JSON.stringify(p)]));
    const ch = loadChanges(siteId);
    const add = x => { ch.seq += 1; ch.items.push(Object.assign({ seq: ch.seq, at: new Date().toISOString(), by }, x)); };
    list.forEach(p => { if (before.get(p.id) !== JSON.stringify(p)) add({ product: p }); });
    const ids = new Set(list.map(p => p.id));
    before.forEach((v, id) => { if (!ids.has(id)) add({ deletedId: id }); });
    saveChanges(siteId, ch);
    return;
  }
  const copy = loadSiteCopy(siteId, 'latest') || emptySiteCopy(siteId);
  copy.products = list;
  copy.updatedAt = new Date().toISOString();
  saveSiteCopy(siteId, copy);
}
// After a sync: drop the changes the tablet confirms.
function pruneChanges(siteId, doneSeq) {
  const ch = loadChanges(siteId);
  const keep = ch.items.filter(x => x.seq > (doneSeq || 0));
  if (keep.length !== ch.items.length) { ch.items = keep; saveChanges(siteId, ch); }
}

function saveTestLeftover(siteId, resetId, site) {
  writeAtomic(path.join(siteDir(siteId), 'test-' + resetId, 'late-upload.json'), JSON.stringify(site));
}

module.exports = {
  DIR, config, products, devices, audit, saveCentral, saveDevices, note, secret,
  saveSiteCopy, loadSiteCopy, listSiteCopies, archiveTestCopies, saveTestLeftover, today,
  emptySiteCopy, pendingChanges, siteProducts, saveSiteProducts, pruneChanges, hasTablet
};
