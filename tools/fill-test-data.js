// Fills a test system through the admin API: cleaning areas and tasks, and placeholder shelf lives and
// allergens marked "Testwert (nicht geprüft)". Products that already have values are left as they are.
// Usage: PIN=<admin pin> node tools/fill-test-data.js (talks to 127.0.0.1:3150, or BASE=http://127.0.0.1:3198 for a test server)
const B = process.env.BASE || 'http://127.0.0.1:3150';
const r = async (p, b, t) => {
  const x = await fetch(B + p, { method: b === undefined ? 'GET' : 'POST', headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
  const d = await x.json();
  if (!x.ok) throw new Error(p + ' ' + x.status + ' ' + JSON.stringify(b).slice(0, 80) + ' ' + d.error);
  return d;
};
const AREAS = {
  'Pizza-Station': [['Arbeitsflächen reinigen und desinfizieren', 'daily'], ['Kühlschrank Pizza-Station innen reinigen', 'weekly'], ['Teigspachtel und Werkzeuge reinigen', 'use']],
  'Pasta-Station': [['Arbeitsflächen reinigen und desinfizieren', 'daily'], ['Kühlschrank Pasta-Station innen reinigen', 'weekly'], ['Töpfe und Pfannen reinigen', 'use']],
  'Pizzaofen': [['Ofenboden abkehren', 'daily'], ['Ofen außen und Umgebung reinigen', 'weekly']],
  'Kühlraum': [['Boden wischen', 'daily'], ['Regale reinigen', 'weekly'], ['Komplett ausräumen, reinigen und desinfizieren', 'monthly']],
  'Tiefkühler': [['Abtauen und reinigen', 'monthly']],
  'Spüle': [['Spülmaschine und Siebe reinigen', 'daily'], ['Spülbecken desinfizieren', 'daily'], ['Abfluss reinigen', 'weekly']],
  'Küche allgemein': [['Boden wischen', 'daily'], ['Mülleimer leeren und reinigen', 'daily'], ['Filter der Abzugshaube reinigen', 'monthly']],
  'Schneidemaschine': [['Zerlegen, reinigen und desinfizieren', 'use']]
};
const d = (v) => ({ value: v, unit: 'd' });
const h = (v) => ({ value: v, unit: 'h' });
const FRIDGE = 'Kühlschrank 0–4 °C';
// [open, thawed, frozen, made], allergens, storage
const PRODUCTS = {
  'Fior di latte': [d(3), null, null, null, ['G']],
  'Mozzarella di Bufala': [d(2), null, null, null, ['G']],
  'Parmigiano': [d(14), null, null, null, ['G']],
  'Grana Padano': [d(14), null, null, null, ['G']],
  'Gorgonzola': [d(5), null, null, null, ['G']],
  'Schafskäse': [d(5), null, null, null, ['G']],
  'Prosciutto crudo': [d(5), null, null, null, []],
  'Prosciutto cotto': [d(3), null, null, null, []],
  'San Daniele': [d(5), null, null, null, []],
  'Salame piccante': [d(7), null, null, null, []],
  'Speck': [d(7), null, null, null, []],
  'Thunfisch': [d(2), null, null, null, ['D']],
  'Rucola': [d(2), null, null, null, []],
  'Cocktailtomaten': [d(3), null, null, null, []],
  'Getrocknete Tomaten': [d(7), null, null, null, ['O']],
  'Melanzani': [null, null, null, d(3), []],
  'Karamellisierte Zwiebeln': [null, d(2), d(90), d(3), []],
  'Zucchinicreme': [null, null, null, d(3), ['G']],
  'Salsa Pomodoro': [null, d(2), d(90), d(3), []],
  'Teigballen': [null, h(24), d(30), h(48), ['A']],
  'Ragù': [null, d(2), d(90), d(3), ['L', 'O']],
  'Pesto': [d(7), d(2), d(90), d(3), ['G', 'H']],
  'Frische Pasta': [null, d(1), d(30), d(2), ['A', 'C']]
};
(async () => {
  const staff = (await r('/api/staff')).staff[0];
  const T = (await r('/api/login', { staffId: staff.id })).token;
  let s = (await r('/api/admin-login', { pin: process.env.PIN }, T));
  const A = s.token; s = s.state;
  let areas = 0, tasks = 0, products = 0, skipped = [];
  for (const [name, list] of Object.entries(AREAS)) {
    let area = s.areas.find(a => a.name.toLowerCase() === name.toLowerCase());
    if (!area) { s = (await r('/api/admin/area', { name }, A)).state; area = s.areas.find(a => a.name === name); areas += 1; }
    for (const [task, freq] of list) {
      if (s.tasks.some(t => t.areaId === area.id && t.name.toLowerCase() === task.toLowerCase())) continue;
      s = (await r('/api/admin/task', { areaId: area.id, name: task, freq }, A)).state; tasks += 1;
    }
  }
  for (const [name, [open, thawed, frozen, made, allergens]] of Object.entries(PRODUCTS)) {
    const p = s.products.find(x => x.name === name);
    if (!p) { skipped.push(name + ' (fehlt)'); continue; }
    if (Object.values(p.shelf).some(Boolean) || p.allergensChecked) { skipped.push(name + ' (hat Werte)'); continue; }
    s = (await r('/api/admin/product', Object.assign({}, p, {
      shelf: { open, thawed, frozen, made }, allergens, allergensChecked: true,
      source: 'Testwert (nicht geprüft)', storage: FRIDGE
    }), A)).state; products += 1;
  }
  console.log('areas added', areas, 'tasks added', tasks, 'products filled', products, 'skipped', skipped.join(', ') || '-');
  const st = (await r('/api/state', undefined, A));
  console.log('totals: areas', st.areas.length, 'tasks', st.tasks.length, 'complete products', st.products.filter(p => p.allergensChecked && Object.values(p.shelf).some(Boolean)).length + '/' + st.products.length);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
