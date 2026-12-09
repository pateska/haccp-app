'use strict';
// Tests the Zentrale server on a temporary data folder: login and lockout, rights, CSV import,
// pairing codes, sync, daily copies, going live and what a tablet may see.
//   node tools/test-zentrale.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'haccp-zentrale-test-'));
process.env.HACCP_ZENTRALE_DATA = DIR;
const C = require('../core');
const S = require('../zentrale-store');
const { server } = require('../zentrale');

let base = '';
let n = 0;
const ok = (cond, what) => { assert.ok(cond, what); n += 1; console.log('OK ' + what); };
async function req(url, body, token, ip) {
  const res = await fetch(base + url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: Object.assign({ 'content-type': 'application/json', 'cf-connecting-ip': ip || '10.0.0.1' }, token ? { authorization: 'Bearer ' + token } : {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()); // keeps the BOM
  let data;
  try { data = JSON.parse(text); } catch (e) { data = text; }
  return { status: res.status, data, headers: res.headers };
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;

  // The first owner, as the CLI makes it.
  const cfg = S.config();
  await C.saveUser(cfg, { username: 'inhaber', name: 'Inhaber', role: 'owner', password: 'richtig-lang-1', isNew: true });
  S.saveCentral();

  let r = await req('/api/z/state');
  ok(r.status === 401, 'state without login: 401');
  r = await req('/api/z/login', { username: 'inhaber', password: 'falsch' });
  ok(r.status === 403, 'wrong password: 403');
  for (let i = 0; i < 4; i += 1) await req('/api/z/login', { username: 'inhaber', password: 'falsch' }, null, '10.0.0.' + (10 + i));
  r = await req('/api/z/login', { username: 'inhaber', password: 'richtig-lang-1' }, null, '10.0.0.99');
  ok(r.status === 429, 'five misses on one account lock it, from any address');
  r = await req('/api/z/login', { username: 'Inhaber ', password: 'richtig-lang-1' }, null, '10.0.0.50');
  ok(r.status === 429, 'the lock holds for the normalised name too');
  // The locks live in the server's memory; go on with a second owner.
  await C.saveUser(S.config(), { username: 'chef', name: 'Chef', role: 'owner', password: 'auch-sehr-lang', isNew: true });
  S.saveCentral();
  r = await req('/api/z/login', { username: 'chef', password: 'auch-sehr-lang' }, null, '10.0.1.1');
  ok(r.status === 200 && r.data.token, 'owner login');
  const T = r.data.token;
  ok(!JSON.stringify(r.data.state).includes('"hash"'), 'no hashes in the browser state');
  ok(Object.keys(r.data.state.productsBySite).length === 0, 'no product list without a restaurant, nothing filled in');

  // Sites and accesses.
  r = await req('/api/z/site', { name: 'Musterstadt', code: 'mst', pin: '123456' }, T);
  ok(r.status === 200, 'site created');
  const klu = r.data.state.config.sites.find(s => s.code === 'MST');
  r = await req('/api/z/site', { name: 'Villach', code: 'VIL', pin: '654321' }, T);
  const vil = r.data.state.config.sites.find(s => s.code === 'VIL');
  r = await req('/api/z/user', { isNew: true, username: 'leitung.klu', name: 'Leitung MST', role: 'manager', siteIds: [klu.id], perms: ['staff', 'reports'], password: 'kurz' }, T);
  ok(r.status === 400, 'short password refused');
  r = await req('/api/z/user', { isNew: true, username: 'leitung.klu', name: 'Leitung MST', role: 'manager', siteIds: [klu.id], perms: ['staff', 'reports'], password: 'leitung-passwort', lang: 'en' }, T);
  ok(r.status === 200 && r.data.state.config.users.find(u => u.username === 'leitung.klu').lang === 'en', 'account language saved');
  ok(C.accessFor(S.config(), 'leitung.klu', klu.id).lang === 'en', 'account language goes to the tablet with the access');
  // Trainings: templates once, owner only, a changed text gets a new version, tablets receive them.
  r = await req('/api/z/training-templates', {}, T);
  ok(r.status === 200 && r.data.state.config.trainings.length === 3, 'three training templates');
  ok((await req('/api/z/training-templates', {}, T)).status === 409, 'templates only once');
  const hy = r.data.state.config.trainings.find(x => x.kind === 'hygiene');
  ok(hy.validMonths === 12 && hy.version === 1 && hy.textEn.length > 100, 'hygiene template: yearly, German and English');
  r = await req('/api/z/training', Object.assign({}, hy, { text: hy.text + '\nNeuer Absatz.' }), T);
  ok(r.data.state.config.trainings.find(x => x.id === hy.id).version === 2, 'changed text: new version');
  r = await req('/api/z/training', Object.assign({}, hy, { text: hy.text + '\nNeuer Absatz.', active: false }), T);
  ok(r.data.state.config.trainings.find(x => x.id === hy.id).version === 2, 'same text: same version');
  await req('/api/z/training', Object.assign({}, hy, { text: hy.text + '\nNeuer Absatz.', active: true }), T);
  ok((await req('/api/z/training', { kind: 'hygiene', title: 'X', validMonths: 99, text: 'lang genug für einen Text hier' }, T)).status === 400, 'validity checked');
  ok(C.tabletConfig(S.config(), klu.id).trainings.length === 3, 'tablets get the trainings');
  ok(r.status === 200, 'manager created');
  await req('/api/z/user', { isNew: true, username: 'leitung.vil', name: 'Leitung VIL', role: 'manager', siteIds: [vil.id], perms: ['staff'], password: 'leitung-passwort' }, T);

  r = await req('/api/z/login', { username: 'leitung.klu', password: 'leitung-passwort' }, null, '10.0.2.1');
  const M = r.data.token;
  ok(r.data.state.config.sites.length === 1 && r.data.state.config.users.length === 0, 'manager sees only own site, no accounts');
  r = await req('/api/z/product', { siteId: klu.id, name: 'Neu', group: 'Käse', stations: ['pizza'] }, M);
  ok(r.status === 403, 'manager without products right: 403');
  r = await req('/api/z/products.csv?siteId=' + vil.id, undefined, M);
  ok(r.status === 403, 'manager cannot read another site\'s products');
  ok(Object.keys((await req('/api/z/state', undefined, M)).data.productsBySite).join() === klu.id, 'manager sees only own site\'s products');
  r = await req('/api/z/site', { name: 'X', code: 'XX', pin: '123456' }, M);
  ok(r.status === 403, 'manager cannot create sites');
  r = await req('/api/z/backups?siteId=' + vil.id, undefined, M);
  ok(r.status === 403, 'manager cannot read another site');
  r = await req('/api/z/product', { siteId: klu.id, name: 'Wegwerf', group: 'Käse', stations: ['pizza'] }, T);
  const gone = r.data.product.id;
  ok(S.loadSiteCopy(klu.id, 'latest').products.some(p => p.id === gone) && !S.siteProducts(vil.id).length, 'no tablet yet: saved in the restaurant\'s copy, only there');
  r = await req('/api/z/product/delete', { siteId: klu.id, id: gone }, M);
  ok(r.status === 403, 'manager without products right cannot delete');
  r = await req('/api/z/product/delete', { siteId: klu.id, id: gone }, T);
  ok(r.status === 200 && !r.data.state.productsBySite[klu.id].some(p => p.id === gone), 'product deleted');
  r = await req('/api/z/product/delete', { siteId: klu.id, id: gone }, T);
  ok(r.status === 404, 'deleting twice: 404');

  // Products.
  const KP = () => S.siteProducts(klu.id);
  r = await req('/api/z/product', { siteId: klu.id, name: 'Burrata', group: 'Käse', stations: ['pizza'], storage: C.STORAGE[0], source: C.SOURCES[0], shelf: { open: { value: 2, unit: 'd' } }, allergens: ['G'], allergensChecked: true }, T);
  ok(r.status === 200 && r.data.product.id, 'product saved');
  r = await req('/api/z/products.csv?siteId=' + klu.id, undefined, T);
  ok(r.status === 200 && r.data.startsWith('﻿ID;Name;') && r.data.includes('Burrata'), 'CSV export');
  const csv = r.data;
  // Edit in the "spreadsheet": change one, add one, one broken row.
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  const burrata = lines.findIndex(l => l.includes(';Burrata;'));
  lines[burrata] = lines[burrata].replace(';2 d;', ';3 d;');
  lines.push(';Stracciatella;Käse;pizza;;Herstellerangabe (Verpackung);2 d;;;;G;ja;ja');
  lines.push(';Kaputt;Käse;pizza;;;zwei Tage;;;;;;');
  r = await req('/api/z/products/import', { siteId: klu.id, csv: lines.join('\r\n') }, T);
  ok(r.status === 200 && r.data.result.created.length === 1 && r.data.result.changed.length === 1 && r.data.result.errors.length === 1, 'import preview: 1 new, 1 changed, 1 error');
  r = await req('/api/z/products/import', { siteId: klu.id, csv: lines.join('\r\n'), apply: true }, T);
  ok(r.status === 400 && !KP().some(p => p.name === 'Stracciatella'), 'nothing applied while there are errors');
  lines.pop();
  r = await req('/api/z/products/import', { siteId: klu.id, csv: lines.join('\r\n'), apply: true }, T);
  ok(r.status === 200 && r.data.result.applied, 'import applied');
  ok(KP().find(p => p.name === 'Burrata').shelf.open.value === 3 && KP().some(p => p.name === 'Stracciatella'), 'import changed the list');
  r = await req('/api/z/products/import', { siteId: klu.id, csv: 'Name,Kategorie,Stationen\nRicotta,Käse,pizza\n' }, T);
  ok(r.status === 200 && r.data.result.created[0] === 'Ricotta', 'comma CSV with fewer columns');

  // Taking over another restaurant's products: only when chosen, only without a tablet.
  r = await req('/api/z/site', { name: 'Graz', code: 'GRZ', pin: '135790' }, T);
  const grz = r.data.state.config.sites.find(s => s.code === 'GRZ');
  ok(!S.siteProducts(grz.id).length, 'new site without a choice: no products');
  r = await req('/api/z/site', { id: grz.id, name: 'Graz', code: 'GRZ', active: true, copyFrom: klu.id }, T);
  ok(r.status === 200 && r.data.copied === KP().length && S.siteProducts(grz.id).map(p => p.name).sort().join() === KP().map(p => p.name).sort().join(), 'products taken over from Musterstadt');
  await req('/api/z/product', Object.assign({}, S.siteProducts(grz.id).find(p => p.name === 'Burrata'), { siteId: grz.id, shelf: { open: { value: 1, unit: 'd' } } }), T);
  ok(KP().find(p => p.name === 'Burrata').shelf.open.value === 3 && S.siteProducts(grz.id).find(p => p.name === 'Burrata').shelf.open.value === 1, 'then each list on its own');
  r = await req('/api/z/site', { id: grz.id, name: 'Graz', code: 'GRZ', active: true, copyFrom: klu.id }, T);
  ok(r.data.copied === 0 && S.siteProducts(grz.id).find(p => p.name === 'Burrata').shelf.open.value === 1, 'taking over again adds nothing, own changes stay');
  r = await req('/api/z/site', { name: 'Linz', code: 'LNZ', pin: '135790', copyFrom: grz.id }, M);
  ok(r.status === 403, 'manager cannot create sites or copy');

  // Pairing.
  r = await req('/api/z/pair', { siteId: klu.id }, T);
  ok(r.status === 200 && /^[A-Z2-9]{8}$/.test(r.data.code), 'pairing code');
  const code = r.data.code;
  r = await req('/api/device/pair', { code: 'AAAAAAAA', name: 'Test' }, null, '10.0.3.1');
  ok(r.status === 403, 'wrong code: 403');
  r = await req('/api/device/pair', { code: code.slice(0, 4) + '-' + code.slice(4).toLowerCase(), name: 'Tablet MST' }, null, '10.0.3.2');
  ok(r.status === 200 && r.data.token && r.data.siteId === klu.id, 'paired with code (dash, lower case)');
  const D = r.data.token;
  const tc = r.data.central.config;
  ok(tc.sites.length === 1 && tc.sites[0].id === klu.id, 'tablet config: only its site');
  ok(tc.users.some(u => u.username === 'leitung.klu') && !tc.users.some(u => u.username === 'leitung.vil'), 'tablet config: no other site\'s manager');
  ok(tc.users.find(u => u.username === 'leitung.klu').pass.hash, 'tablet config: hashes for offline login');
  ok(await C.checkPassword(tc.users.find(u => u.username === 'leitung.klu'), 'leitung-passwort'), 'offline password check works on the copy');
  ok(r.data.site && r.data.site.products.length === KP().length && r.data.central.products.length === 0, 'pairing: the prepared product list comes with the restaurant\'s copy');
  const tabletList = r.data.site.products;
  r = await req('/api/z/site', { id: klu.id, name: 'Musterstadt', code: 'MST', active: true, copyFrom: grz.id }, T);
  ok(r.status === 409, 'no taking over once a tablet is paired');
  r = await req('/api/device/pair', { code, name: 'Zweimal' }, null, '10.0.3.3');
  ok(r.status === 403, 'code works only once');
  // Expired code.
  r = await req('/api/z/pair', { siteId: vil.id }, T);
  S.devices().codes.forEach(c => { if (c.siteId === vil.id) c.exp = Date.now() - 1; });
  S.saveDevices();
  r = await req('/api/device/pair', { code: r.data.code }, null, '10.0.3.4');
  ok(r.status === 403, 'expired code: 403');

  // Sync.
  const site = { version: 3, siteId: klu.id, updatedAt: new Date().toISOString(), staff: [{ id: 's1', name: 'Anna', active: true }], devices: [], areas: [], tasks: [], cleanings: [],
    labelSeq: 1, labels: [{ no: 'MST-A-0001', name: 'Burrata', state: 'open', station: 'pizza', createdAt: new Date().toISOString(), until: new Date().toISOString(), by: 'Anna', qty: 1, reprints: [], closed: null, test: true }],
    temps: [], quickHidden: [], audit: [], products: tabletList };
  r = await req('/api/device/sync', { site, centralUpdatedAt: tc.updatedAt, app: '1.0' }, D);
  ok(r.status === 200 && r.data.central === null, 'sync: nothing new from the Zentrale');
  ok(S.loadSiteCopy(klu.id, 'latest').labels.length === 1 && S.listSiteCopies(klu.id).length === 1, 'sync: latest and today\'s copy');
  await req('/api/device/sync', { site: Object.assign({}, site, { photos: { t1: 'data:image/jpeg;base64,AAAA' } }) }, D);
  ok(S.loadSiteCopy(klu.id, 'latest').photos.t1 && !S.loadSiteCopy(klu.id, S.today()).photos, 'sync: task photos only in the latest copy');
  await req('/api/z/settings', { labelW: 60, labelH: 40 }, T);
  r = await req('/api/device/sync', { centralUpdatedAt: tc.updatedAt }, D);
  ok(r.data.central && r.data.central.config.settings.labelW === 60, 'sync: newer settings come back');
  r = await req('/api/device/sync', { site: Object.assign({}, site, { siteId: vil.id }) }, D);
  ok(r.status === 400, 'sync: another site\'s data refused');
  // Old daily copies go after 400 days.
  const old = path.join(DIR, 'sites', klu.id, '2020-01-01.json');
  fs.writeFileSync(old, '{}');
  await req('/api/device/sync', { site }, D);
  ok(!fs.existsSync(old), 'copies older than 400 days are removed');

  // Web edits for a paired tablet wait until the tablet confirms them.
  const ric = KP().find(p => p.name === 'Stracciatella');
  r = await req('/api/z/product', Object.assign({}, ric, { siteId: klu.id, storage: C.STORAGE[1] }), T);
  ok(r.status === 200 && !S.loadSiteCopy(klu.id, 'latest').products.find(p => p.id === ric.id).storage && KP().find(p => p.id === ric.id).storage === C.STORAGE[1]
    && r.data.state.config.sites.find(x => x.id === klu.id).pendingProducts === 1, 'paired: the web edit waits for the tablet and shows in the web');
  r = await req('/api/device/sync', { centralUpdatedAt: S.config().updatedAt }, D);
  const items = r.data.central && r.data.central.productChanges;
  ok(items && items.length === 1 && items[0].product.storage === C.STORAGE[1] && items[0].by === 'Chef', 'sync: the waiting edit goes to the tablet');
  site.products = tabletList.map(p => (p.id === ric.id ? items[0].product : p));
  r = await req('/api/device/sync', { site: Object.assign({}, site, { productChangeSeq: items[0].seq }), centralUpdatedAt: S.config().updatedAt }, D);
  ok(r.data.central === null && !S.pendingChanges(klu.id).items.length && KP().find(p => p.id === ric.id).storage === C.STORAGE[1], 'confirmed by the tablet: nothing waits any more');
  r = await req('/api/z/product/delete', { siteId: klu.id, id: ric.id }, T);
  r = await req('/api/device/sync', { centralUpdatedAt: S.config().updatedAt }, D);
  ok(r.data.central.productChanges.length === 1 && r.data.central.productChanges[0].deletedId === ric.id && !KP().some(p => p.id === ric.id), 'a deletion waits the same way');
  site.products = site.products.filter(p => p.id !== ric.id);
  site.productChangeSeq = r.data.central.productChanges[0].seq;
  await req('/api/device/sync', { site }, D);

  // Report and downloads.
  r = await req('/api/z/report?siteId=' + klu.id + '&from=2020-01-01&to=2030-01-01', undefined, M);
  ok(r.status === 200 && r.data.summary.labels === 1 && r.data.site.code === 'MST' && r.data.mode === 'test', 'report from the latest copy');
  ok(r.data.products.length === site.products.filter(p => p.active).length && !r.data.products.some(p => p.name === 'Stracciatella'), 'report: the restaurant\'s own products, as its tablet sent them');
  r = await req('/api/z/backup?siteId=' + klu.id + '&day=latest&format=labels', undefined, M);
  ok(r.status === 200 && r.data.includes('MST-A-0001'), 'labels CSV download');
  r = await req('/api/z/backup?siteId=' + klu.id + '&day=../../config', undefined, T);
  ok(r.status === 400, 'no path tricks in backup names');

  // Test data and going live.
  r = await req('/api/z/test-data', {}, T);
  ok(r.status === 200 && S.config().testDataId, 'test data: a testDataId for the tablets');
  const grzList = S.siteProducts(grz.id);
  grzList[0] = Object.assign({}, grzList[0], { source: C.TEST_SOURCE });
  S.saveSiteProducts(grz.id, grzList, 'Test');
  r = await req('/api/z/golive', { confirm: 'ja' }, T);
  ok(r.status === 400 && S.config().mode === 'test', 'go-live needs the typed confirmation');
  r = await req('/api/z/golive', { confirm: 'ECHTBETRIEB', clearTestValues: true }, T);
  ok(r.status === 200 && S.config().mode === 'live' && S.config().resetId, 'live');
  ok(S.siteProducts(grz.id).length === grzList.length && !S.siteProducts(grz.id).some(p => p.source === C.TEST_SOURCE) && S.loadSiteCopy(grz.id, 'latest').resetApplied === S.config().resetId, 'a site without tablet keeps its prepared products, without test values');
  ok(C.tabletConfig(S.config(), klu.id).resetClearsTestValues === true, 'tablets are told to clear test values in their lists');
  ok(!S.loadSiteCopy(klu.id, 'latest') && fs.readdirSync(path.join(DIR, 'sites', klu.id)).some(f => f.startsWith('test-')), 'test copies moved aside');
  r = await req('/api/device/sync', { site, centralUpdatedAt: tc.updatedAt }, D);
  ok(r.status === 200 && r.data.central.config.resetId === S.config().resetId && !S.loadSiteCopy(klu.id, 'latest'), 'a tablet that has not reset yet does not become the live copy');
  r = await req('/api/device/sync', { site: Object.assign({}, site, { labels: [], resetApplied: S.config().resetId }) }, D);
  ok(S.loadSiteCopy(klu.id, 'latest').labels.length === 0, 'after its reset the tablet\'s copy is the live one');

  // A replacement tablet takes over; the old one is refused.
  r = await req('/api/z/pair', { siteId: klu.id }, T);
  r = await req('/api/device/pair', { code: r.data.code, name: 'Neues Tablet' }, null, '10.0.3.5');
  ok(r.status === 200 && r.data.site && r.data.site.siteId === klu.id, 'new tablet gets the last copy');
  r = await req('/api/device/sync', {}, D);
  ok(r.status === 401 && r.data.revoked, 'replaced tablet: 401');
  const D2 = (await req('/api/z/state', undefined, T)).data.config.sites.find(s => s.id === klu.id).devices[0];
  r = await req('/api/z/device/revoke', { id: D2.id }, T);
  ok(r.status === 200 && !r.data.state.config.sites.find(s => s.id === klu.id).devices.length, 'revoke from the web');

  // Accounts.
  r = await req('/api/z/user', { username: 'leitung.klu', role: 'manager', siteIds: [klu.id], perms: [], active: false }, T);
  r = await req('/api/z/state', undefined, M);
  ok(r.status === 401, 'deactivated account: session ends');
  r = await req('/api/z/password', { old: 'auch-sehr-lang', password: 'ein-neues-passwort' }, T);
  ok(r.status === 200 && r.data.token, 'own password changed');
  r = await req('/api/z/state', undefined, T);
  ok(r.status === 401, 'old session ends after a password change');
  r = await req('/api/z/login', { username: 'chef', password: 'ein-neues-passwort' }, null, '10.0.4.1');
  const T2 = r.data.token;
  await req('/api/z/user', { username: 'inhaber', role: 'owner', active: false }, T2);
  r = await req('/api/z/user', { username: 'chef', role: 'owner', active: false }, T2);
  ok(r.status === 400, 'the last active owner stays');

  r = await req('/');
  ok(r.status === 200 && r.data.includes('zentrale-app.js?v='), 'web page');
  r = await req('/report.js');
  ok(r.status === 200 && r.data.includes('HaccpReport'), 'shared report.js');
  r = await req('/download');
  ok(r.status === 200 && /App herunterladen|Noch keine App/.test(r.data), 'download page, without login');
  r = await req('/download/version.json');
  if (r.status === 200) {
    const apk = await fetch(base + '/download/' + r.data.file);
    ok(apk.status === 200 && apk.headers.get('content-type') === 'application/vnd.android.package-archive', 'APK served');
  }
  r = await req('/download/..%2F..%2Fzentrale.js');
  ok(r.status === 404, 'only the published APK is served');
  r = await req('/../data-zentrale/config.json');
  ok(r.status !== 200 || !String(r.data).includes('"users"'), 'data folder not served');

  console.log('\n' + n + ' OK');
  server.close();
  fs.rmSync(DIR, { recursive: true, force: true });
})().catch(e => { console.error(e); server.close(); process.exit(1); });
