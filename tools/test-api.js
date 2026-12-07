'use strict';
// Runs a fixed scenario against a test server and prints the answers with ids and times masked,
// so two server versions can be compared with diff. Never point this at live data.
//   BASE=http://127.0.0.1:3198 PIN=test-admin node tools/test-api.js > out.txt
const BASE = process.env.BASE || 'http://127.0.0.1:3198';
const PIN = process.env.PIN || 'test-admin';
let token = null;

async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
const ids = new Map();
function mask(v) {
  return JSON.parse(JSON.stringify(v), (k, x) => {
    if (typeof x !== 'string') return x;
    if (/^\d{4}-\d\d-\d\dT/.test(x)) return '<time>';
    if (/^[0-9a-f]{10}$/.test(x)) {
      if (!ids.has(x)) ids.set(x, '<id' + ids.size + '>');
      return ids.get(x);
    }
    return x;
  });
}
function show(name, r) {
  const d = Object.assign({}, r.data);
  delete d.token;
  console.log('## ' + name + ' ' + r.status);
  console.log(JSON.stringify(mask(d), null, 1));
}
const today = new Date().toLocaleDateString('sv-SE');

(async () => {
  let r = await call('GET', '/api/staff'); show('staff', r);
  const staffId = r.data.staff[0].id;
  show('state without login', await call('GET', '/api/state'));
  r = await call('POST', '/api/login', { staffId }); show('login', r);
  token = r.data.token;
  const st = r.data.state;
  show('admin route as staff', await call('POST', '/api/admin/staff', { name: 'X' }));
  show('wrong pin', await call('POST', '/api/admin-login', { pin: 'nope' }));
  r = await call('POST', '/api/admin-login', { pin: PIN }); show('admin login', r);
  token = r.data.token;

  const p = st.products[0];
  show('label without shelf', await call('POST', '/api/labels', { productId: p.id, station: p.stations[0], state: 'open', qty: 1 }));
  show('save product', await call('POST', '/api/admin/product', Object.assign({}, p, {
    shelf: { open: { value: 3, unit: 'd' }, thawed: null, frozen: null, made: { value: 12, unit: 'h' } },
    source: 'Eigene HACCP-Festlegung', allergens: ['G'], allergensChecked: true
  })));
  r = await call('POST', '/api/labels', { productId: p.id, station: p.stations[0], state: 'open', qty: 2, opId: 'op1' }); show('label', r);
  const no = r.data.label.no;
  show('label again same opId', await call('POST', '/api/labels', { productId: p.id, station: p.stations[0], state: 'open', qty: 2, opId: 'op1' }));
  show('quick label', await call('POST', '/api/labels', { quick: true, name: 'Kräuterbutter', station: 'pizza', state: 'made', qty: 1, shelf: { value: 2, unit: 'd' }, allergens: ['G'], allergensChecked: true }));
  show('get label', await call('GET', '/api/labels/' + encodeURIComponent(no)));
  show('reprint', await call('POST', '/api/labels/' + encodeURIComponent(no) + '/reprint', { qty: 1 }));
  show('close', await call('POST', '/api/labels/' + encodeURIComponent(no) + '/close', { how: 'used' }));
  show('close twice', await call('POST', '/api/labels/' + encodeURIComponent(no) + '/close', { how: 'used' }));
  show('labels list', await call('GET', '/api/labels?days=1'));

  const dev = st.devices[0];
  show('temp ok', await call('POST', '/api/temps', { deviceId: dev.id, value: '3', opId: 't1' }));
  show('temp over no action', await call('POST', '/api/temps', { deviceId: dev.id, value: '9' }));
  show('temp over', await call('POST', '/api/temps', { deviceId: dev.id, value: '9', action: 'Thermostat nachgestellt' }));
  show('save device', await call('POST', '/api/admin/device', { name: 'Weinkühler', minC: '10', maxC: '12' }));
  show('temps', await call('GET', '/api/temps?from=' + today + '&to=' + today));

  r = await call('POST', '/api/admin/area', { name: 'Küche' }); show('area', r);
  const area = r.data.state.areas.find(a => a.name === 'Küche');
  r = await call('POST', '/api/admin/task', { areaId: area.id, name: 'Boden wischen', freq: 'daily' }); show('task', r);
  const task = r.data.state.tasks.find(t => t.name === 'Boden wischen');
  show('cleaning', await call('POST', '/api/cleanings', { taskId: task.id, opId: 'c1' }));
  show('cleanings', await call('GET', '/api/cleanings?from=' + today + '&to=' + today));
  show('staff save', await call('POST', '/api/admin/staff', { name: 'Anna' }));
  show('settings', await call('POST', '/api/admin/settings', { labelW: 58, labelH: 40 }));
  show('quick hide', await call('POST', '/api/admin/quick-hide', { name: 'Kräuterbutter' }));
  show('unknown', await call('POST', '/api/admin/nothing', {}));
})().catch(e => { console.error(e); process.exit(1); });
