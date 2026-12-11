'use strict';
// Runs public/local.js in Node with a fake app bridge and checks the tablet side: pairing files,
// taking over the Zentrale's copy, account and PIN login offline, rights, blocked Zentrale routes,
// test data and going live as they arrive from the Zentrale. Everything stays in memory.
//   node tools/test-local.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const C = require('../core');

function boot(files) {
  const native = {
    loadFile: n => (files[n] === undefined ? null : files[n]),
    saveFile: (n, json) => { files[n] = json; return true; },
    archiveFile: (n, tag) => { files['archive:' + tag + '-' + n] = files[n]; return true; }
  };
  const ctx = { console, URLSearchParams, TextEncoder, crypto: globalThis.crypto, setTimeout };
  ctx.window = ctx;
  ctx.Event = class { constructor(type) { this.type = type; } };
  ctx.dispatchEvent = () => true;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.HaccpNative = native;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'local.js'), 'utf8'), ctx);
  return { L: ctx.HaccpLocal, call: async (url, body, token) => ctx.HaccpLocal.request(url, body, token) };
}

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed += 1; };
const status = (r, want, msg) => { assert.strictEqual(r.status, want, msg + ': ' + JSON.stringify(r.data)); passed += 1; };

// What the app writes after /api/device/pair: the Zentrale's part for this restaurant.
const paired = (cfg, products, siteId, restore) => ({
  central: JSON.stringify({ config: C.tabletConfig(cfg, siteId), products }),
  tablet: JSON.stringify({ siteId }),
  restore: JSON.stringify(restore || {})
});

(async () => {
  // The Zentrale, as the web would set it up.
  const cfg = C.emptyConfig();
  const pp = await C.saveSite(cfg, { name: 'Test', code: 'pp', pin: '246810' });
  const zw = await C.saveSite(cfg, { name: 'Zweiter', code: 'ZW', pin: '123456' });
  await C.saveUser(cfg, { isNew: true, username: 'owner', name: 'Owner', role: 'owner', password: 'owner-passwort' });
  await C.saveUser(cfg, { isNew: true, username: 'lea', name: 'Lea', role: 'manager', siteIds: [pp.id], perms: ['staff'], password: 'lea-passwort-1' });
  await C.saveUser(cfg, { isNew: true, username: 'zoe', name: 'Zoe', role: 'manager', siteIds: [zw.id], perms: ['staff', 'fridges'], password: 'zoe-passwort-1' });
  const products = C.seedProducts();
  products.push({ id: 'moz', name: 'Mozzarella', group: 'Käse', stations: ['pizza'], storage: '', source: 'Eigene HACCP-Festlegung', shelf: { open: { value: 3, unit: 'd' }, thawed: null, frozen: null, made: null }, allergens: ['G'], allergensChecked: true, active: true });

  let t = boot({});
  status(await t.call('/api/staff'), 409, 'not set up');
  ok((await t.call('/api/setup')).data.paired === false, 'setup: not paired');

  const files = paired(cfg, products, pp.id);
  t = boot(files);
  ok(t.L.ready(), 'ready after pairing');
  ok(JSON.parse(files.site).siteId === pp.id && JSON.parse(files.site).products.length === 0, 'empty site for the restaurant, empty product list');
  ok(!files.central.includes('zoe'), 'other restaurant\'s manager not on this tablet');

  // Owner with the web password, offline.
  status(await t.call('/api/admin-login', { username: 'owner', password: 'falsch-falsch' }), 403, 'wrong password');
  let r = await t.call('/api/admin-login', { username: 'Owner ', password: 'owner-passwort' });
  status(r, 200, 'owner login with the web account');
  const owner = r.data.token;
  ok(r.data.state.me.role === 'owner' && !JSON.stringify(r.data.state).includes('"hash"'), 'owner; no hashes in the page state');
  status(await t.call('/api/admin/staff', { name: 'Anna' }, owner), 200, 'owner adds staff');
  status(await t.call('/api/admin/device', { name: 'Kühlschrank', maxC: '4' }, owner), 200, 'owner adds fridge');
  // Products: the restaurant's own list. Nothing is filled in by itself.
  status(await t.call('/api/admin/product', { name: 'X', group: 'Käse', stations: ['pizza'] }, owner), 200, 'owner adds a product on the tablet');
  const siteList = JSON.parse(files.site).products;
  ok(siteList.length === 1 && siteList[0].name === 'X', 'the list starts empty, central products are not copied in');
  const xId = siteList[0].id;
  // Product edits from the web arrive with the central data, are applied once and confirmed.
  const fromWeb = { id: 'moz', name: 'Mozzarella', group: 'Käse', stations: ['pizza'], storage: '', source: 'Eigene HACCP-Festlegung', shelf: { open: { value: 3, unit: 'd' }, thawed: null, frozen: null, made: null }, allergens: ['G'], allergensChecked: true, active: true };
  const changes = [
    { seq: 1, by: 'Chef', product: fromWeb },
    { seq: 2, by: 'Chef', product: Object.assign({}, JSON.parse(files.site).products[0], { name: 'X neu' }) },
    { seq: 3, by: 'Chef', deletedId: 'nicht-da' }
  ];
  files.central = JSON.stringify({ config: C.tabletConfig(cfg, pp.id), products: [], productChanges: changes });
  t.L.reload();
  await t.call('/api/staff');
  let sp = JSON.parse(files.site);
  ok(sp.productChangeSeq === 3 && sp.products.length === 2 && sp.products.find(p => p.id === xId).name === 'X neu' && sp.products.some(p => p.id === 'moz'), 'web edits applied, confirmed with productChangeSeq');
  ok(sp.audit.some(a => a.by === 'Chef' && a.what.includes('Produkt aus der Zentrale: Mozzarella')), 'web edits in the tablet\'s log');
  status(await t.call('/api/admin/product', Object.assign({}, sp.products.find(p => p.id === xId), { name: 'X lokal' }), owner), 200, 'local edit after that');
  await t.call('/api/staff');
  ok(JSON.parse(files.site).products.find(p => p.id === xId).name === 'X lokal', 'old web edits are not applied again');
  files.central = JSON.stringify({ config: C.tabletConfig(cfg, pp.id), products: [], productChanges: changes.concat({ seq: 4, by: 'Chef', deletedId: xId }) });
  t.L.reload();
  await t.call('/api/staff');
  sp = JSON.parse(files.site);
  ok(sp.productChangeSeq === 4 && !sp.products.some(p => p.id === xId), 'deletion from the web applied');
  status(await t.call('/api/admin/products/template', {}, owner), 404, 'no template loading any more');
  status(await t.call('/api/admin/settings', { labelW: 50, labelH: 30 }, owner), 403, 'settings only in the Zentrale');
  status(await t.call('/api/admin/test-data', {}, owner), 403, 'test data only from the Zentrale');
  status(await t.call('/api/central/site', { name: 'X', code: 'XX' }, owner), 404, 'no Zentrale routes on the tablet');

  // Staff: labels carry the site code and TEST in test mode.
  const staff = (await t.call('/api/staff')).data.staff;
  r = await t.call('/api/login', { staffId: staff[0].id });
  const anna = r.data.token;
  r = await t.call('/api/labels', { productId: 'moz', station: 'pizza', state: 'open', qty: 1 }, anna);
  status(r, 200, 'label');
  ok(r.data.label.no === 'PP-A-0001' && r.data.label.test === true, 'label number with code, marked TEST');
  status(await t.call('/api/admin/staff', { name: 'X' }, anna), 403, 'staff cannot manage');

  // Manager: own rights only; another restaurant's manager is unknown here.
  r = await t.call('/api/admin-login', { username: 'lea', password: 'lea-passwort-1' }, anna);
  status(r, 200, 'manager login');
  const lead = r.data.token;
  status(await t.call('/api/admin/staff', { name: 'Ben' }, lead), 200, 'manager with staff right');
  status(await t.call('/api/admin/device', { name: 'Y', maxC: '4' }, lead), 403, 'manager without fridges right');
  status(await t.call('/api/admin/product', { name: 'Z', group: 'Käse', stations: ['pizza'] }, lead), 403, 'products need the products right');
  status(await t.call('/api/admin-login', { username: 'zoe', password: 'zoe-passwort-1' }), 403, 'manager of another site refused here');

  // New config from the Zentrale: rights taken away apply at the next action.
  const setCentral = () => { files.central = JSON.stringify({ config: C.tabletConfig(cfg, pp.id), products: [] }); t.L.reload(); };
  cfg.users.find(u => u.username === 'lea').perms = [];
  cfg.updatedAt = new Date().toISOString();
  setCentral();
  status(await t.call('/api/admin/staff', { name: 'Cem' }, lead), 403, 'right removed by the Zentrale');
  cfg.users.find(u => u.username === 'lea').active = false;
  setCentral();
  status(await t.call('/api/state', undefined, lead), 401, 'access removed by the Zentrale');

  // Emergency PIN: default manager rights, lockout after 5 misses.
  r = await t.call('/api/admin-login', { pin: '246810' });
  status(r, 200, 'emergency PIN');
  ok(r.data.state.me.role === 'manager' && r.data.state.me.perms.includes('fridges') && !r.data.state.me.perms.includes('products'), 'PIN gives default manager rights');
  for (let i = 0; i < 5; i += 1) await t.call('/api/admin-login', { pin: '000000' });
  status(await t.call('/api/admin-login', { username: 'owner', password: 'owner-passwort' }), 429, 'locked after 5 misses');

  // Test data from the Zentrale: fridges and cleaning plan where there are none, once.
  t = boot(files);
  cfg.testDataId = 'td1';
  C.fillTestProducts(products);
  setCentral();
  r = await t.call('/api/staff');
  let s = JSON.parse(files.site);
  ok(s.testDataApplied === 'td1' && s.tasks.length >= 18 && s.devices.length === 1, 'test data applied: tasks added, existing fridge kept');
  ok(s.products.length === 1 && s.products[0].id === 'moz' && s.products[0].source !== C.TEST_SOURCE, 'test values only where nothing is filled in; real ones kept');
  await t.call('/api/staff');
  ok(JSON.parse(files.site).tasks.length === s.tasks.length, 'test data applied only once');

  // Going live in the Zentrale: the tablet archives, clears its records once, keeps the set-up.
  cfg.mode = 'live';
  cfg.resetId = '2026-12-06-abc123';
  cfg.resetClearsTestValues = true;
  C.clearTestValues(products);
  setCentral();
  await t.call('/api/staff');
  s = JSON.parse(files.site);
  ok(s.labels.length === 0 && s.labelSeq === 0 && s.resetApplied === cfg.resetId, 'records cleared after going live');
  ok(s.staff.length === 2 && s.devices.length === 1 && s.tasks.length >= 18, 'set-up kept');
  ok(!s.products.some(p => p.source === C.TEST_SOURCE) && s.products.find(p => p.id === 'moz').shelf.open.value === 3, 'test values cleared in the site products, real ones kept');
  ok(Object.keys(files).some(k => k.startsWith('archive:TEST-Archiv-') && files[k].includes('PP-A-0001')), 'archive copy made first');
  const auditLen = s.audit.length;
  await t.call('/api/staff');
  ok(JSON.parse(files.site).audit.length === auditLen, 'reset applied only once');
  r = await t.call('/api/login', { staffId: staff[0].id });
  r = await t.call('/api/labels', { productId: 'moz', station: 'pizza', state: 'open', qty: 1 }, r.data.token);
  ok(r.data.label.no === 'PP-A-0001' && !r.data.label.test, 'live label without TEST');
  // Task photo: set by a manager, shown to everyone on request, not in the page state.
  const staffTok = (await t.call('/api/login', { staffId: staff[0].id })).data.token;
  const own = (await t.call('/api/admin-login', { username: 'owner', password: 'owner-passwort' })).data;
  const taskId = JSON.parse(files.site).tasks[0].id;
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from('foto').toString('base64');
  status(await t.call('/api/admin/task-photo', { id: taskId, photo: 'data:image/png;base64,AAAA' }, own.token), 400, 'only JPEG photos');
  status(await t.call('/api/admin/task-photo', { id: taskId, photo: 'data:image/jpeg;base64,' + 'A'.repeat(300 * 1024) }, own.token), 400, 'photo size limit');
  r = await t.call('/api/admin/task-photo', { id: taskId, photo: jpeg }, own.token);
  ok(r.data.state.tasks.find(x => x.id === taskId).photo === true && !JSON.stringify(r.data.state).includes('base64'), 'photo flag in state, no image data');
  r = await t.call('/api/task-photo?id=' + taskId, undefined, staffTok);
  ok(r.data.photo === jpeg, 'staff sees the photo');
  ok(JSON.parse(files.site).photos[taskId] === jpeg, 'photo saved with the site');
  r = await t.call('/api/admin/task-photo', { id: taskId, photo: '' }, own.token);
  status(await t.call('/api/task-photo?id=' + taskId, undefined, staffTok), 404, 'photo removed');
  await t.call('/api/admin/task-photo', { id: taskId, photo: jpeg }, own.token);
  // Interface language per person and per account.
  ok(own.state.me.lang === 'de', 'account language defaults to German');
  r = await t.call('/api/admin/staff', { id: staff[0].id, name: staff[0].name, lang: 'en', active: true }, own.token);
  ok(r.data.state.staff.find(x => x.id === staff[0].id).lang === 'en', 'staff language saved');
  r = await t.call('/api/login', { staffId: staff[0].id });
  ok(r.data.state.me.lang === 'en', 'staff member gets their language at login');
  await t.call('/api/admin/staff', { id: staff[0].id, name: staff[0].name, lang: 'xx', active: true }, own.token);
  ok(JSON.parse(files.site).staff.find(x => x.id === staff[0].id).lang === 'en', 'unknown language keeps the old one');
  for (const lang of ['hu', 'ar']) {
    r = await t.call('/api/admin/staff', { id: staff[0].id, name: staff[0].name, lang, active: true }, own.token);
    ok(r.data.state.staff.find(x => x.id === staff[0].id).lang === lang, 'staff language ' + lang + ' saved');
  }
  await t.call('/api/admin/staff', { id: staff[0].id, name: staff[0].name, lang: 'en', active: true }, own.token);
  // Every language pack translates every German text that English does.
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    const en = Object.keys(new Function(src.slice(src.indexOf('const EN = {'), src.indexOf('// Languages:')).replace(/^const tx = .*$/m, '') + ';return EN;')());
    const g = {};
    for (const l of ['hu', 'ar']) {
      new Function('self', fs.readFileSync(path.join(__dirname, '..', 'public', 'lang-' + l + '.js'), 'utf8'))(g);
      const missing = en.filter(k => !(k in g.HaccpLang[l].dict));
      ok(missing.length === 0, 'lang-' + l + '.js covers every text' + (missing.length ? ': ' + missing.slice(0, 3).join(' | ') : ''));
    }
  }
  // Trainings: texts from the Zentrale, signed on the tablet, shown to managers and in the report.
  const hyg = C.saveTraining(cfg, { kind: 'hygiene', title: 'Hygieneschulung', goal: 'Hygieneregeln kennen', validMonths: 12, text: 'Hände waschen, Kühlkette einhalten, Krankheit melden.' });
  setCentral(); t.L.reload();
  const own2 = (await t.call('/api/admin-login', { username: 'owner', password: 'owner-passwort' })).data;
  ok(own2.state.training.status.filter(x => x.state === 'missing').length === own2.state.staff.filter(x => x.active).length, 'every active person is missing the new training');
  const sig = 'data:image/png;base64,' + 'A'.repeat(400);
  status(await t.call('/api/admin/training-sign', { trainingId: hyg.id, staffId: staff[0].id, signature: sig }, own2.token), 400, 'must confirm reading');
  status(await t.call('/api/admin/training-sign', { trainingId: hyg.id, staffId: staff[0].id, read: true, signature: 'data:image/png;base64,AA' }, own2.token), 400, 'must sign');
  r = await t.call('/api/admin/training-sign', { trainingId: hyg.id, staffId: staff[0].id, read: true, signature: sig, lang: 'en', startedAt: new Date(Date.now() - 7 * 60000).toISOString() }, own2.token);
  const st0 = r.data.state.training.status.find(x => x.staffId === staff[0].id);
  ok(st0.state === 'ok' && st0.until && new Date(st0.until) > new Date(Date.now() + 360 * 864e5), 'signed: valid for 12 months');
  ok(JSON.parse(files.site).trainingLog[0].lang === 'de' && JSON.parse(files.site).trainingLog[0].by === 'Owner', 'no English text: recorded as German, with who conducted it');
  const rec0 = JSON.parse(files.site).trainingLog[0];
  ok(rec0.minutes === 7 && rec0.goal === 'Hygieneregeln kennen' && rec0.place.includes('('), 'record keeps duration, learning goal and place');
  r = await t.call('/api/login', { staffId: staff[0].id });
  ok(r.data.state.training === null, 'staff do not see the training list');
  ok(r.data.state.myTrainings.length === 0, 'signed person has nothing open');
  // In every profile: an open training shows at login, can be put off for 3 days, then blocks.
  const other = (await t.call('/api/staff')).data.staff.find(x => x.id !== staff[0].id);
  r = await t.call('/api/login', { staffId: other.id });
  const mine = r.data.state.myTrainings;
  ok(mine.length === 1 && mine[0].state === 'missing' && !mine[0].blocking && mine[0].text.includes('Hände'), 'open training shown at login, not yet blocking');
  ok(Math.abs(new Date(mine[0].deadline) - Date.now() - 3 * 864e5) < 60000, 'grace period of 3 days from first login');
  const seenKey = Object.keys(JSON.parse(files.site).trainingSeen)[0];
  r = await t.call('/api/login', { staffId: other.id });
  ok(r.data.state.myTrainings[0].deadline === mine[0].deadline, 'deadline does not move on the next login');
  const s3 = JSON.parse(files.site);
  s3.trainingSeen[seenKey] = new Date(Date.now() - 4 * 864e5).toISOString();
  files.site = JSON.stringify(s3); t.L.reload();
  const otherTok = (await t.call('/api/login', { staffId: other.id })).data.token;
  r = await t.call('/api/state', undefined, otherTok);
  ok(r.data.myTrainings[0].blocking, 'past the deadline it blocks');
  status(await t.call('/api/labels', { productId: 'moz', station: 'pizza', state: 'open', qty: 1 }, otherTok), 403, 'no labels while a training is overdue');
  status(await t.call('/api/training-self', { trainingId: hyg.id, read: true }, otherTok), 400, 'self-signing needs a signature too');
  r = await t.call('/api/training-self', { trainingId: hyg.id, read: true, signature: sig, startedAt: new Date(Date.now() - 5 * 60000).toISOString() }, otherTok);
  ok(r.data.state.myTrainings.length === 0, 'self-signed: nothing open');
  const selfRec = JSON.parse(files.site).trainingLog.find(x => x.staffId === other.id);
  ok(selfRec.by.startsWith('Selbststudium in der App') && selfRec.minutes === 5 && selfRec.staffName === other.name, 'recorded as self-study: ' + selfRec.by);
  ok(!Object.keys(JSON.parse(files.site).trainingSeen).length, 'seen mark cleared after signing');
  r = await t.call('/api/labels', { productId: 'moz', station: 'pizza', state: 'open', qty: 1 }, otherTok);
  ok(r.data.label, 'labels work again after signing');
  const today = new Date().toLocaleDateString('sv-SE');
  r = await t.call('/api/report?from=' + today + '&to=' + today, undefined, own2.token);
  ok(r.data.trainings.rows.length === 2 && r.data.trainings.status.find(x => x.staffId === staff[0].id).signature === sig, 'report has the signature');
  let b = (await t.call('/api/staff')).data.board;
  ok(b && b.over === 0 && b.temps.total === 1 && b.temps.done === 0 && b.clean.total >= 10 && b.clean.done === 0, 'name screen counts: ' + JSON.stringify(b));
  const s2 = JSON.parse(files.site);
  s2.labels[0].until = new Date(Date.now() - 60000).toISOString();
  s2.temps.push({ id: 'x', deviceId: s2.devices[0].id, at: new Date().toISOString(), value: 3 });
  files.site = JSON.stringify(s2); t.L.reload();
  b = (await t.call('/api/staff')).data.board;
  ok(b.over === 1 && b.temps.done === 1 && !JSON.stringify(b).includes('Mozzarella'), 'counts follow the records, numbers only');

  // Restart: data comes back from the files, sessions do not.
  t = boot(files);
  ok(t.L.ready(), 'ready after restart');
  status(await t.call('/api/state', undefined, owner), 401, 'sessions end with a restart');

  // A replacement tablet: takes the Zentrale's copy once.
  const copy = JSON.parse(files.site);
  const fresh = paired(cfg, products, pp.id, copy);
  const t3 = boot(fresh);
  ok(t3.L.ready() && JSON.parse(fresh.site).staff.length === 2 && JSON.parse(fresh.site).labels.length === 2, 'replacement tablet took the copy');
  ok(fresh.restore === '{}', 'the copy is used once');
  // Re-paired, same restaurant, with its own records: keeps them.
  fresh.restore = JSON.stringify(Object.assign({}, copy, { labels: [] }));
  t3.L.reload();
  ok(JSON.parse(fresh.site).labels.length === 2, 'own records win over an older copy');
  // Moved to another restaurant: archives its records, starts empty there.
  Object.assign(fresh, paired(cfg, products, zw.id));
  t3.L.reload();
  ok(JSON.parse(fresh.site).siteId === zw.id && JSON.parse(fresh.site).labels.length === 0, 'moved tablet starts empty');
  ok(Object.keys(fresh).some(k => k.startsWith('archive:Standortwechsel-')), 'moved tablet archived its records');
  ok((await t3.call('/api/staff')).data.site.code === 'ZW', 'new restaurant');

  console.log('OK ' + passed + ' checks');
})().catch(e => { console.error(e.message); process.exit(1); });
