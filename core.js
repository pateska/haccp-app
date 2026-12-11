'use strict';
// HACCP - data rules shared by the Node server and the Android app.
// No I/O here: the host loads and saves the state and decides who "me" is.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HaccpCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const STATES = ['open', 'thawed', 'frozen', 'made'];
  const STATIONS = ['pizza', 'pasta'];
  const GROUPS = ['Käse', 'Wurst & Fleisch', 'Fisch', 'Gemüse', 'Saucen & Teig'];
  const STORAGE = ['Kühlschrank 0–4 °C', 'Kühlschrank 10–12 °C', 'Tiefkühler −18 °C', 'Trocken / Raumtemperatur'];
  // The test source marks placeholder values until real ones from the HACCP plan replace them.
  const SOURCES = ['Herstellerangabe (Verpackung)', 'Eigene HACCP-Festlegung', 'Hygieneleitlinie', 'Testwert (nicht geprüft)'];
  const ALLERGENS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'L', 'M', 'N', 'O', 'P', 'R'];
  const FREQS = ['daily', 'weekly', 'monthly', 'use'];
  const TEMP_ACTIONS = ['Tür war offen – geschlossen', 'Thermostat nachgestellt', 'Ware umgelagert', 'Techniker verständigt', 'Ware entsorgt'];
  // What an owner can grant a restaurant manager.
  const PERMS = ['staff', 'fridges', 'cleaning', 'quick', 'products', 'reports'];
  // Interface languages, per staff member and per account. Typed-in names and printed labels stay German.
  const LANGS = ['de', 'en', 'hu', 'ar'];
  const pickLang = (v, old) => (LANGS.includes(v) ? v : old || 'de');
  const DEFAULT_PERMS = ['staff', 'fridges', 'cleaning', 'reports'];
  // Trainings: the Zentrale keeps the texts (config.trainings), each tablet keeps who signed what (site.trainingLog).
  // validMonths 0 = once (e.g. the first briefing of a new person).
  const TRAINING_KINDS = ['hygiene', 'onboarding', 'allergen'];
  const MAX_SIGNATURE = 80 * 1024;
  const SOON_DAYS = 30;
  // A staff member may put off an expired or missing training this many days after first seeing it, then the
  // app lets them do nothing else until it is signed.
  const TRAINING_GRACE_DAYS = 3;
  const SELF_STUDY = 'Selbststudium in der App';
  const TEST_SOURCE = 'Testwert (nicht geprüft)';
  // A pizzeria's starter list. A new Zentrale starts with it, without shelf lives or allergens:
  // those must come from the manufacturer or the HACCP plan.
  const SEED_PRODUCTS = [
    ['Fior di latte', 'Käse', ['pizza']], ['Mozzarella di Bufala', 'Käse', ['pizza']], ['Parmigiano', 'Käse', ['pizza', 'pasta']],
    ['Grana Padano', 'Käse', ['pizza', 'pasta']], ['Gorgonzola', 'Käse', ['pizza']], ['Schafskäse', 'Käse', ['pizza']],
    ['Prosciutto crudo', 'Wurst & Fleisch', ['pizza']], ['Prosciutto cotto', 'Wurst & Fleisch', ['pizza', 'pasta']],
    ['San Daniele', 'Wurst & Fleisch', ['pizza', 'pasta']], ['Salame piccante', 'Wurst & Fleisch', ['pizza']], ['Speck', 'Wurst & Fleisch', ['pizza']],
    ['Thunfisch', 'Fisch', ['pizza', 'pasta']], ['Rucola', 'Gemüse', ['pizza']], ['Champignons', 'Gemüse', ['pizza', 'pasta']],
    ['Basilikum', 'Gemüse', ['pizza', 'pasta']], ['Cocktailtomaten', 'Gemüse', ['pizza']], ['Getrocknete Tomaten', 'Gemüse', ['pizza']],
    ['Melanzani', 'Gemüse', ['pizza']], ['Karamellisierte Zwiebeln', 'Gemüse', ['pizza', 'pasta']], ['Zucchinicreme', 'Saucen & Teig', ['pizza']],
    ['Salsa Pomodoro', 'Saucen & Teig', ['pizza', 'pasta']], ['Teigballen', 'Saucen & Teig', ['pizza']], ['Ragù', 'Saucen & Teig', ['pasta']],
    ['Pesto', 'Saucen & Teig', ['pizza', 'pasta']], ['Frische Pasta', 'Saucen & Teig', ['pasta']]
  ];
  // Placeholders for trying the app, marked with TEST_SOURCE: [open, thawed, frozen, made, allergens].
  const td = v => ({ value: v, unit: 'd' });
  const th = v => ({ value: v, unit: 'h' });
  const TEST_PRODUCTS = {
    'Fior di latte': [td(3), null, null, null, ['G']], 'Mozzarella di Bufala': [td(2), null, null, null, ['G']],
    'Parmigiano': [td(14), null, null, null, ['G']], 'Grana Padano': [td(14), null, null, null, ['G']], 'Gorgonzola': [td(5), null, null, null, ['G']],
    'Schafskäse': [td(5), null, null, null, ['G']], 'Prosciutto crudo': [td(5), null, null, null, []], 'Prosciutto cotto': [td(3), null, null, null, []],
    'San Daniele': [td(5), null, null, null, []], 'Salame piccante': [td(7), null, null, null, []], 'Speck': [td(7), null, null, null, []],
    'Thunfisch': [td(2), null, null, null, ['D']], 'Rucola': [td(2), null, null, null, []], 'Cocktailtomaten': [td(3), null, null, null, []],
    'Getrocknete Tomaten': [td(7), null, null, null, ['O']], 'Melanzani': [null, null, null, td(3), []],
    'Karamellisierte Zwiebeln': [null, td(2), td(90), td(3), []], 'Zucchinicreme': [null, null, null, td(3), ['G']],
    'Salsa Pomodoro': [null, td(2), td(90), td(3), []], 'Teigballen': [null, th(24), td(30), th(48), ['A']],
    'Ragù': [null, td(2), td(90), td(3), ['L', 'O']], 'Pesto': [td(7), td(2), td(90), td(3), ['G', 'H']], 'Frische Pasta': [null, td(1), td(30), td(2), ['A', 'C']]
  };
  const TEST_AREAS = {
    'Pizza-Station': [['Arbeitsflächen reinigen und desinfizieren', 'daily'], ['Kühlschrank Pizza-Station innen reinigen', 'weekly'], ['Teigspachtel und Werkzeuge reinigen', 'use']],
    'Pasta-Station': [['Arbeitsflächen reinigen und desinfizieren', 'daily'], ['Kühlschrank Pasta-Station innen reinigen', 'weekly'], ['Töpfe und Pfannen reinigen', 'use']],
    'Pizzaofen': [['Ofenboden abkehren', 'daily'], ['Ofen außen und Umgebung reinigen', 'weekly']],
    'Kühlraum': [['Boden wischen', 'daily'], ['Regale reinigen', 'weekly'], ['Komplett ausräumen, reinigen und desinfizieren', 'monthly']],
    'Tiefkühler': [['Abtauen und reinigen', 'monthly']],
    'Spüle': [['Spülmaschine und Siebe reinigen', 'daily'], ['Spülbecken desinfizieren', 'daily'], ['Abfluss reinigen', 'weekly']],
    'Küche allgemein': [['Boden wischen', 'daily'], ['Mülleimer leeren und reinigen', 'daily'], ['Filter der Abzugshaube reinigen', 'monthly']],
    'Schneidemaschine': [['Zerlegen, reinigen und desinfizieren', 'use']]
  };
  const TEST_FRIDGES = [['Kühlschrank Pizza-Station', null, 4], ['Kühlschrank Pasta-Station', null, 4], ['Tiefkühler', null, -18], ['Kühlraum', null, 4]];
  function seedProducts() {
    return SEED_PRODUCTS.map(([name, group, stations]) => ({
      id: randomId(), name, group, stations, storage: '', source: '',
      shelf: { open: null, thawed: null, frozen: null, made: null }, allergens: [], allergensChecked: false, active: true
    }));
  }
  // Test mode only: placeholder shelf lives and allergens, marked with TEST_SOURCE.
  // Existing values are never overwritten. Returns how many products got them.
  function fillTestProducts(products) {
    let n = 0;
    products.forEach(p => {
      const t = TEST_PRODUCTS[p.name];
      if (!t || Object.values(p.shelf || {}).some(Boolean) || p.allergensChecked) return;
      p.shelf = { open: t[0], thawed: t[1], frozen: t[2], made: t[3] };
      p.allergens = t[4].slice();
      p.allergensChecked = true;
      p.source = TEST_SOURCE;
      p.storage = p.storage || STORAGE[0];
      n += 1;
    });
    return n;
  }
  function clearTestValues(products) {
    products.forEach(p => {
      if (p.source !== TEST_SOURCE) return;
      Object.assign(p, { shelf: { open: null, thawed: null, frozen: null, made: null }, allergens: [], allergensChecked: false, source: '' });
    });
  }
  const MAX_ROWS = 200;
  const RECENT_TEMPS = 400;
  const MAX_PHOTO = 240 * 1024; // characters of the data URL; the client sends far less
  const MAX_TEMP_ROWS = 5000;

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const bad = msg => new ApiError(400, msg);

  function randomId() {
    const b = new Uint8Array(5);
    globalThis.crypto.getRandomValues(b);
    return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  }

  // --- Roles ---------------------------------------------------------------
  // 'admin' is the single-restaurant web app's PIN login; it may do everything, like an owner.
  const isOwner = me => me.role === 'owner' || me.role === 'admin';
  const isManager = me => isOwner(me) || me.role === 'manager';
  function can(me, perm) {
    if (isOwner(me)) return true;
    return me.role === 'manager' && (me.perms || []).includes(perm);
  }
  function requirePerm(me, perm) {
    if (!can(me, perm)) throw new ApiError(403, 'Dafür fehlt die Berechtigung.');
  }
  function requireOwner(me) {
    if (!isOwner(me)) throw new ApiError(403, 'Nur für die Zentrale.');
  }

  // --- Helpers -------------------------------------------------------------
  const text = (v, max = 120) => String(v == null ? '' : v).trim().slice(0, max);
  function startOfDay(offset) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return d.getTime();
  }
  // Days keep the time of day across a daylight-saving change; hours are exact.
  function addShelf(iso, shelf) {
    const d = new Date(iso);
    if (shelf.unit === 'h') d.setTime(d.getTime() + shelf.value * 36e5);
    else d.setDate(d.getDate() + shelf.value);
    return d.toISOString();
  }

  function createCore(opts) {
    const id = opts.id || randomId;
    const getState = opts.getState;
    // kind: 'site' for the restaurant's own records, 'central' for products and settings.
    const save = opts.save;

    function findProduct(s, productId) {
      const x = s.products.find(v => v.id === productId);
      if (!x) throw new ApiError(404, 'Produkt nicht gefunden.');
      return x;
    }
    // Accepts the number with or without the restaurant code, so old QR codes keep working.
    function findLabel(s, no) {
      const want = String(no).toLowerCase();
      const code = s.site && s.site.code ? s.site.code.toLowerCase() + '-' : '';
      const x = s.labels.find(v => {
        const have = v.no.toLowerCase();
        return have === want || (code && (have === code + want || code + have === want));
      });
      if (!x) throw new ApiError(404, 'Etikett nicht gefunden.');
      return x;
    }
    function note(s, by, what) {
      s.audit.push({ at: new Date().toISOString(), by, what });
      if (s.audit.length > 5000) s.audit.splice(0, s.audit.length - 5000);
    }
    function cleanData(s) {
      s.areas = s.areas || [];
      s.tasks = s.tasks || [];
      s.cleanings = s.cleanings || [];
      // Task photos (what to clean), by task id: small JPEG data URLs, kept apart from the task list.
      if (!s.photos || typeof s.photos !== 'object') s.photos = {};
      s.trainingLog = s.trainingLog || [];
      // When a person first saw an open training at login ("staffId|trainingId|lastRecordId" -> ISO time).
      if (!s.trainingSeen || typeof s.trainingSeen !== 'object') s.trainingSeen = {};
      return s;
    }

    function publicState(me) {
      const s = getState();
      const active = v => v.active;
      const admin = isManager(me);
      cleanData(s);
      const person = me && me.staffId ? s.staff.find(x => x.id === me.staffId) : null;
      return {
        me: Object.assign({}, me, { lang: me.lang || (person && person.lang) || 'de' }),
        now: new Date().toISOString(),
        site: s.site || null,
        mode: s.mode || 'live',
        lists: { states: STATES, stations: STATIONS, groups: GROUPS, storage: STORAGE, sources: SOURCES, allergens: ALLERGENS, tempActions: TEMP_ACTIONS, perms: PERMS, langs: LANGS },
        staff: admin ? s.staff : s.staff.filter(active),
        products: admin ? s.products : s.products.filter(active),
        devices: admin ? s.devices : s.devices.filter(active),
        settings: s.settings,
        openLabels: s.labels.filter(l => !l.closed),
        quickItems: quickItems(s),
        lists2: { freqs: FREQS },
        areas: admin ? s.areas : s.areas.filter(active),
        tasks: (admin ? s.tasks : s.tasks.filter(t => t.active && s.areas.some(a => a.id === t.areaId && a.active))).map(t => Object.assign({}, t, { photo: !!s.photos[t.id] })),
        cleanLast: lastCleanings(s),
        temps: s.temps.slice(-RECENT_TEMPS),
        training: admin ? { defs: trainingDefs(s), status: trainingStatus(s) } : null,
        myTrainings: person ? myTrainings(s, person.id) : []
      };
    }
    // The state after a staff login: marks open trainings as seen, so the grace period starts.
    function loginState(me) {
      const s = getState();
      if (me && me.staffId && myTrainings(s, me.staffId, true).length) save('site');
      return publicState(me);
    }

    // --- Staff login -------------------------------------------------------
    function staffList() {
      return getState().staff.filter(x => x.active).map(x => ({ id: x.id, name: x.name }));
    }
    // Counts for the name screen, before anyone logs in: numbers only, no names or products.
    function board() {
      const s = cleanData(getState());
      const nowMs = Date.now();
      const today = periodStart(nowMs, 'daily');
      const tomorrow = nextPeriod(today, 'daily');
      let over = 0, dueToday = 0;
      s.labels.forEach(l => {
        if (l.closed) return;
        const until = new Date(l.until).getTime();
        if (until < nowMs) over += 1;
        else if (until < tomorrow) dueToday += 1;
      });
      const devices = s.devices.filter(d => d.active);
      const measured = new Set(s.temps.filter(t => new Date(t.at).getTime() >= today).map(t => t.deviceId));
      const last = lastCleanings(s);
      const tasks = s.tasks.filter(t => t.active && t.freq !== 'use' && s.areas.some(a => a.id === t.areaId && a.active));
      const cleanDone = tasks.filter(t => last[t.id] && new Date(last[t.id].at).getTime() >= periodStart(nowMs, t.freq)).length;
      return {
        over, today: dueToday,
        temps: { done: devices.filter(d => measured.has(d.id)).length, total: devices.length },
        clean: { done: cleanDone, total: tasks.length }
      };
    }
    function findStaff(staffId) {
      const person = getState().staff.find(x => x.id === staffId && x.active);
      if (!person) throw new ApiError(404, 'Person nicht gefunden.');
      return person;
    }

    // --- Labels ------------------------------------------------------------
    function createLabel(s, b, me) {
      const opId = text(b.opId, 60);
      const dup = opId && s.labels.find(l => l.opId === opId);
      if (dup) return dup;
      if (!STATES.includes(b.state)) throw bad('Bitte Status wählen.');
      const qty = Number(b.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) throw bad('Anzahl muss zwischen 1 und 50 liegen.');
      const fields = b.quick ? quickFields(s, b) : productFields(s, b);
      s.labelSeq += 1;
      const createdAt = new Date().toISOString();
      const prefix = s.site && s.site.code ? s.site.code + '-A-' : 'A-';
      // A snapshot: later changes to the product must not rewrite what was printed.
      const label = Object.assign({
        no: prefix + String(s.labelSeq).padStart(4, '0'),
        opId,
        state: b.state,
        station: b.station,
        createdAt,
        until: addShelf(createdAt, fields.shelf),
        by: me.name,
        qty,
        reprints: [],
        closed: null
      }, fields, s.mode === 'test' ? { test: true } : {});
      s.labels.push(label);
      return label;
    }
    function productFields(s, b) {
      const p = findProduct(s, text(b.productId, 40));
      if (!p.active) throw bad('Dieses Produkt ist deaktiviert.');
      if (!p.stations.includes(b.station)) throw bad('Dieses Produkt gehört nicht zu dieser Station.');
      const shelf = p.shelf[b.state];
      if (!shelf) throw bad('Für diesen Status ist keine Haltbarkeit festgelegt.');
      if (!p.allergensChecked) throw bad('Die Allergene dieses Produkts sind noch nicht geprüft.');
      return { productId: p.id, name: p.name, group: p.group, shelf, source: p.source, storage: p.storage, allergens: p.allergens };
    }
    // A free label has no stored data behind it, so whoever prints it states shelf life and allergens.
    function quickFields(s, b) {
      const name = text(b.name, 60);
      if (!name) throw bad('Bitte Namen eingeben.');
      if (!STATIONS.includes(b.station)) throw bad('Bitte Station wählen.');
      const shelf = cleanShelf(b.shelf);
      if (!shelf) throw bad('Bitte die Haltbarkeit eingeben.');
      if (!b.allergensChecked) throw bad('Bitte die Allergene prüfen und bestätigen.');
      const same = s.products.find(p => p.active && p.name.toLowerCase() === name.toLowerCase());
      if (same && same.stations.includes(b.station) && same.shelf[b.state] && same.allergensChecked) {
        throw bad('Dieses Produkt gibt es schon. Bitte aus der Liste wählen.');
      }
      return {
        quick: true, productId: null, name, group: '', shelf, source: 'Freie Eingabe', storage: '',
        allergens: ALLERGENS.filter(a => (b.allergens || []).includes(a))
      };
    }
    // Free labels grouped by name, newest values first. These can become fixed products.
    function quickItems(s) {
      const hidden = s.quickHidden || [];
      const fixed = new Set(s.products.filter(p => p.active).map(p => p.name.toLowerCase()));
      const items = new Map();
      for (let i = s.labels.length - 1; i >= 0; i -= 1) {
        const l = s.labels[i];
        const key = l.name.toLowerCase();
        if (!l.quick || fixed.has(key) || hidden.includes(key)) continue;
        const item = items.get(key);
        if (item) {
          item.count += 1;
          if (!item.stations.includes(l.station)) item.stations.push(l.station);
        } else {
          items.set(key, { name: l.name, state: l.state, shelf: l.shelf, allergens: l.allergens, stations: [l.station], count: 1, lastAt: l.createdAt, by: l.by });
        }
      }
      return [...items.values()];
    }
    function queryLabels(s, params) {
      const q = text(params.get('q'), 60).toLowerCase().replace(/^#/, '');
      const days = Number(params.get('days') || 0);
      const station = params.get('station') || '';
      const state = params.get('state') || '';
      const due = params.get('due') === '1';
      const since = days > 0 ? startOfDay(1 - days) : 0;
      const dayEnd = startOfDay(1);
      const rows = [];
      for (let i = s.labels.length - 1; i >= 0 && rows.length < MAX_ROWS; i -= 1) {
        const l = s.labels[i];
        if (due) {
          if (l.closed || new Date(l.until).getTime() >= dayEnd) continue;
        } else if (new Date(l.createdAt).getTime() < since) {
          continue;
        }
        if (station && l.station !== station) continue;
        if (state && l.state !== state) continue;
        if (q && !l.name.toLowerCase().includes(q) && !l.no.toLowerCase().includes(q)) continue;
        rows.push(l);
      }
      return rows;
    }

    // --- Temperatures ------------------------------------------------------
    function saveTemp(s, b, me) {
      const opId = text(b.opId, 60);
      const dup = opId && s.temps.find(t => t.opId === opId);
      if (dup) return dup;
      const device = s.devices.find(d => d.id === b.deviceId && d.active);
      if (!device) throw new ApiError(404, 'Gerät nicht gefunden.');
      const value = Number(b.value);
      if (b.value === '' || b.value == null || !Number.isFinite(value) || value < -50 || value > 60) {
        throw bad('Bitte eine gültige Temperatur eingeben.');
      }
      const over = value > device.maxC;
      const under = device.minC != null && value < device.minC;
      const action = over || under ? text(b.action, 120) : '';
      if ((over || under) && !TEMP_ACTIONS.includes(action)) throw bad('Grenzwert nicht eingehalten: Bitte Maßnahme wählen.');
      const entry = {
        id: id(), opId, deviceId: device.id, deviceName: device.name, minC: device.minC == null ? null : device.minC, maxC: device.maxC,
        value: Math.round(value * 10) / 10, over, under, action, at: new Date().toISOString(), by: me.name
      };
      s.temps.push(entry);
      return entry;
    }

    // --- Cleaning ----------------------------------------------------------
    // Areas hold tasks; every tick is a record that cannot be changed later.
    function lastCleanings(s) {
      const last = {};
      cleanData(s).cleanings.forEach(c => { last[c.taskId] = { at: c.at, by: c.by }; });
      return last;
    }
    // Start of the period a moment falls in: the day, the week from Monday, or the month.
    function periodStart(t, freq) {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      if (freq === 'weekly') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      if (freq === 'monthly') d.setDate(1);
      return d.getTime();
    }
    function nextPeriod(t, freq) {
      const d = new Date(t);
      if (freq === 'daily') d.setDate(d.getDate() + 1);
      else if (freq === 'weekly') d.setDate(d.getDate() + 7);
      else d.setMonth(d.getMonth() + 1);
      return d.getTime();
    }
    function saveCleaning(s, b, me) {
      cleanData(s);
      const opId = text(b.opId, 60);
      const dup = opId && s.cleanings.find(c => c.opId === opId);
      if (dup) return dup;
      const task = s.tasks.find(t => t.id === b.taskId && t.active);
      const area = task && s.areas.find(a => a.id === task.areaId && a.active);
      if (!task || !area) throw new ApiError(404, 'Aufgabe nicht gefunden.');
      const entry = {
        id: id(), opId, taskId: task.id, taskName: task.name, areaId: area.id, areaName: area.name,
        freq: task.freq, at: new Date().toISOString(), by: me.name
      };
      s.cleanings.push(entry);
      return entry;
    }
    function missedCleanings(s, from, to, areaId) {
      const missed = [];
      const until = Math.min(to, Date.now());
      s.tasks.forEach(task => {
        if (task.freq === 'use' || (areaId && task.areaId !== areaId)) return;
        const area = s.areas.find(a => a.id === task.areaId);
        // Only periods after the task existed, and only while it and its area were active.
        if (!task.active || !area || !area.active) return;
        const done = s.cleanings.filter(c => c.taskId === task.id).map(c => new Date(c.at).getTime());
        for (let p = periodStart(Math.max(from, new Date(task.createdAt).getTime()), task.freq); p < until; p = nextPeriod(p, task.freq)) {
          const end = nextPeriod(p, task.freq);
          if (end > until) break;
          if (end <= from) continue;
          if (!done.some(t => t >= p && t < end)) {
            missed.push({ taskId: task.id, taskName: task.name, areaId: area.id, areaName: area.name, freq: task.freq, from: new Date(p).toISOString(), to: new Date(end).toISOString() });
          }
        }
      });
      missed.sort((a, b) => b.from.localeCompare(a.from));
      return missed;
    }
    // Records of a period plus the periods in which a scheduled task was not done.
    function queryCleanings(s, params) {
      cleanData(s);
      const { from, to } = dayRange(params);
      const areaId = params.get('area') || '';
      const rows = [];
      let total = 0;
      for (let i = s.cleanings.length - 1; i >= 0; i -= 1) {
        const c = s.cleanings[i];
        const at = new Date(c.at).getTime();
        if (at < from || at >= to || (areaId && c.areaId !== areaId)) continue;
        total += 1;
        if (rows.length < MAX_TEMP_ROWS) rows.push(c);
      }
      return { rows, total, missed: missedCleanings(s, from, to, areaId).slice(0, MAX_TEMP_ROWS) };
    }
    function saveArea(s, b, me) {
      cleanData(s);
      const name = text(b.name, 60);
      if (!name) throw bad('Bitte Namen eingeben.');
      if (s.areas.some(a => a.id !== b.id && a.active && a.name.toLowerCase() === name.toLowerCase())) throw bad('Diesen Bereich gibt es schon.');
      const active = b.active !== false;
      let area;
      if (b.id) {
        area = s.areas.find(a => a.id === b.id);
        if (!area) throw new ApiError(404, 'Bereich nicht gefunden.');
        Object.assign(area, { name, active });
      } else {
        area = { id: id(), name, active };
        s.areas.push(area);
      }
      note(s, me.name, 'Bereich gespeichert: ' + name + (active ? '' : ' (inaktiv)'));
      return area;
    }
    function saveTask(s, b, me) {
      cleanData(s);
      const name = text(b.name, 80);
      if (!name) throw bad('Bitte Aufgabe eingeben.');
      if (!FREQS.includes(b.freq)) throw bad('Bitte Häufigkeit wählen.');
      const active = b.active !== false;
      let task;
      if (b.id) {
        task = s.tasks.find(t => t.id === b.id);
        if (!task) throw new ApiError(404, 'Aufgabe nicht gefunden.');
        // A deactivated task starts its schedule fresh when it comes back.
        if (active && !task.active) task.createdAt = new Date().toISOString();
        Object.assign(task, { name, freq: b.freq, active });
      } else {
        if (!s.areas.some(a => a.id === b.areaId)) throw new ApiError(404, 'Bereich nicht gefunden.');
        task = { id: id(), areaId: b.areaId, name, freq: b.freq, active, createdAt: new Date().toISOString() };
        s.tasks.push(task);
      }
      note(s, me.name, 'Aufgabe gespeichert: ' + name + ' (' + b.freq + ')' + (active ? '' : ' (inaktiv)'));
      return task;
    }

    // --- Trainings: read on the tablet, signed by the person, kept with the site's records ---
    const trainingDefs = s => (s.trainingDefs || []).filter(t => t.active);
    function addMonths(iso, n) {
      const d = new Date(iso);
      d.setMonth(d.getMonth() + n);
      return d.toISOString();
    }
    // Each active person against each active training: ok, soon (within 30 days), due (expired) or missing.
    function trainingStatus(s) {
      cleanData(s);
      const now = Date.now();
      const out = [];
      s.staff.filter(p => p.active).forEach(p => trainingDefs(s).forEach(t => {
        const last = s.trainingLog.filter(r => r.staffId === p.id && r.trainingId === t.id).sort((a, b) => (a.at < b.at ? 1 : -1))[0] || null;
        const until = last && t.validMonths ? addMonths(last.at, t.validMonths) : null;
        const end = until ? new Date(until).getTime() : Infinity;
        const state = !last ? 'missing' : end < now ? 'due' : end < now + SOON_DAYS * 864e5 ? 'soon' : 'ok';
        out.push({ staffId: p.id, staffName: p.name, trainingId: t.id, title: t.title, validMonths: t.validMonths, lastId: last ? last.id : null, lastAt: last ? last.at : null, until, state });
      }));
      return out;
    }
    // The trainings a person still has to sign (expired or missing), with the text, newest deadline last.
    function myTrainings(s, staffId, mark) {
      cleanData(s);
      const now = Date.now();
      return trainingStatus(s).filter(x => x.staffId === staffId && (x.state === 'due' || x.state === 'missing')).map(x => {
        const key = staffId + '|' + x.trainingId + '|' + (x.lastId || '-');
        if (mark && !s.trainingSeen[key]) s.trainingSeen[key] = new Date(now).toISOString();
        const seen = s.trainingSeen[key] ? new Date(s.trainingSeen[key]).getTime() : now;
        const deadline = new Date(seen + TRAINING_GRACE_DAYS * 864e5).toISOString();
        const t = trainingDefs(s).find(d => d.id === x.trainingId);
        return { id: t.id, kind: t.kind, title: t.title, goal: t.goal || '', version: t.version || 1, text: t.text, textEn: t.textEn || '',
          state: x.state, until: x.until, deadline, blocking: new Date(deadline).getTime() <= now };
      });
    }
    function requireTrainings(s, me) {
      if (!me || me.role !== 'staff' || !me.staffId) return;
      const open = myTrainings(s, me.staffId).filter(t => t.blocking);
      if (open.length) throw new ApiError(403, 'Bitte zuerst die Schulung abschließen: ' + open.map(t => t.title).join(', ') + '.');
    }
    // A staff member signs on their own: recorded as self-study, with the site's managers as responsible.
    function signOwnTraining(s, b, me) {
      if (!me || !me.staffId) throw new ApiError(403, 'Nur für angemeldete Mitarbeiter.');
      const resp = (s.responsible || []).join(', ');
      return signTraining(s, Object.assign({}, b, { staffId: me.staffId }), { name: SELF_STUDY + (resp ? ' (verantwortlich: ' + resp + ')' : '') }, me.name);
    }
    function signTraining(s, b, me, actor) {
      cleanData(s);
      const t = trainingDefs(s).find(x => x.id === b.trainingId);
      if (!t) throw new ApiError(404, 'Schulung nicht gefunden.');
      const p = s.staff.find(x => x.id === b.staffId && x.active);
      if (!p) throw new ApiError(404, 'Person nicht gefunden.');
      if (b.read !== true) throw bad('Bitte bestätigen, dass die Schulung gelesen und verstanden wurde.');
      const sig = b.signature;
      if (typeof sig !== 'string' || sig.length < 200 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(sig)) throw bad('Bitte unterschreiben.');
      if (sig.length > MAX_SIGNATURE) throw bad('Die Unterschrift ist zu groß.');
      // What the Leitlinie Personalschulung asks to record: place, date and time, topic and learning goal,
      // duration, who conducted it, and the signature.
      const now = Date.now();
      const started = new Date(b.startedAt).getTime();
      const minutes = Number.isFinite(started) && started <= now ? Math.max(1, Math.min(600, Math.round((now - started) / 60000))) : null;
      const rec = {
        id: id(), trainingId: t.id, kind: t.kind, title: t.title, goal: t.goal || '', version: t.version || 1, lang: b.lang === 'en' && t.textEn ? 'en' : 'de',
        place: s.site ? s.site.name + ' (' + s.site.code + ')' : '', minutes,
        staffId: p.id, staffName: p.name, at: new Date(now).toISOString(), by: me.name, signature: sig
      };
      s.trainingLog.push(rec);
      Object.keys(s.trainingSeen).forEach(k => { if (k.startsWith(p.id + '|' + t.id + '|')) delete s.trainingSeen[k]; });
      note(s, actor || me.name, 'Schulung unterschrieben: ' + t.title + ' – ' + p.name);
      return rec;
    }

    // A photo that shows what the task means. photo: a JPEG data URL, or empty to remove it.
    function saveTaskPhoto(s, b, me) {
      cleanData(s);
      const task = s.tasks.find(t => t.id === b.id);
      if (!task) throw new ApiError(404, 'Aufgabe nicht gefunden.');
      if (!b.photo) {
        delete s.photos[task.id];
        note(s, me.name, 'Foto entfernt: ' + task.name);
        return;
      }
      if (typeof b.photo !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(b.photo)) throw bad('Ungültiges Foto.');
      if (b.photo.length > MAX_PHOTO) throw bad('Das Foto ist zu groß.');
      s.photos[task.id] = b.photo;
      note(s, me.name, 'Foto gespeichert: ' + task.name);
    }

    // The whole log for a period, newest first. Days are local calendar days.
    function dayRange(params) {
      const day = (value, offset) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
        if (!m) throw bad('Bitte ein gültiges Datum wählen.');
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offset).getTime();
      };
      const from = day(params.get('from'), 0);
      const to = day(params.get('to'), 1);
      if (to <= from) throw bad('Das Enddatum liegt vor dem Startdatum.');
      return { from, to };
    }
    function queryTemps(s, params) {
      const { from, to } = dayRange(params);
      const deviceId = params.get('device') || '';
      const rows = [];
      let total = 0;
      for (let i = s.temps.length - 1; i >= 0; i -= 1) {
        const t = s.temps[i];
        const at = new Date(t.at).getTime();
        if (at < from || at >= to || (deviceId && t.deviceId !== deviceId)) continue;
        total += 1;
        if (rows.length < MAX_TEMP_ROWS) rows.push(t);
      }
      return { rows, total };
    }

    // --- Admin -------------------------------------------------------------
    function cleanShelf(v) {
      if (!v || v.value === '' || v.value == null) return null;
      const value = Number(v.value);
      const unit = v.unit === 'h' ? 'h' : 'd';
      if (!Number.isInteger(value) || value < 1 || value > (unit === 'h' ? 720 : 3650)) {
        throw bad('Haltbarkeit muss eine ganze Zahl sein (1–3650 Tage oder 1–720 Stunden).');
      }
      return { value, unit };
    }
    function saveProduct(s, b, me) {
      const name = text(b.name, 60);
      if (!name) throw bad('Bitte Namen eingeben.');
      if (!GROUPS.includes(b.group)) throw bad('Bitte Kategorie wählen.');
      const stations = STATIONS.filter(x => (b.stations || []).includes(x));
      if (!stations.length) throw bad('Bitte mindestens eine Station wählen.');
      if (b.storage && !STORAGE.includes(b.storage)) throw bad('Ungültige Lagerung.');
      if (b.source && !SOURCES.includes(b.source)) throw bad('Ungültige Quelle.');
      const shelf = {};
      STATES.forEach(k => { shelf[k] = cleanShelf(b.shelf && b.shelf[k]); });
      if (STATES.some(k => shelf[k]) && !b.source) throw bad('Bitte die Quelle der Haltbarkeit angeben.');
      const dup = s.products.find(p => p.id !== b.id && p.active && p.name.toLowerCase() === name.toLowerCase());
      if (dup) throw bad('Dieses Produkt gibt es schon.');
      const fields = {
        name, group: b.group, stations, storage: b.storage || '', source: b.source || '', shelf,
        allergens: ALLERGENS.filter(a => (b.allergens || []).includes(a)),
        allergensChecked: !!b.allergensChecked,
        active: b.active !== false
      };
      let p;
      if (b.id) {
        p = findProduct(s, b.id);
        Object.assign(p, fields);
      } else {
        p = Object.assign({ id: id() }, fields);
        s.products.push(p);
      }
      note(s, me.name, 'Produkt gespeichert: ' + JSON.stringify(p));
      return p;
    }
    function saveStaff(s, b, me) {
      const name = text(b.name, 40);
      if (!name) throw bad('Bitte Namen eingeben.');
      const active = b.active !== false;
      const others = s.staff.filter(x => x.id !== b.id && x.active);
      if (others.some(x => x.name.toLowerCase() === name.toLowerCase())) throw bad('Diesen Namen gibt es schon.');
      if (!active && !others.length) throw bad('Mindestens eine Person muss aktiv bleiben.');
      let x;
      if (b.id) {
        x = s.staff.find(v => v.id === b.id);
        if (!x) throw new ApiError(404, 'Person nicht gefunden.');
        Object.assign(x, { name, active, lang: pickLang(b.lang, x.lang) });
      } else {
        x = { id: id(), name, active, lang: pickLang(b.lang) };
        s.staff.push(x);
      }
      note(s, me.name, 'Person gespeichert: ' + name + (active ? '' : ' (inaktiv)'));
      return x;
    }
    function saveDevice(s, b, me) {
      const name = text(b.name, 60);
      if (!name) throw bad('Bitte Namen eingeben.');
      const limit = v => {
        const n = Number(String(v).trim().replace(',', '.').replace('−', '-'));
        if (!Number.isFinite(n) || n < -50 || n > 60) throw bad('Bitte einen gültigen Grenzwert eingeben.');
        return n;
      };
      if (b.maxC === '' || b.maxC == null) throw bad('Bitte einen gültigen Grenzwert eingeben.');
      const maxC = limit(b.maxC);
      const minC = b.minC === '' || b.minC == null ? null : limit(b.minC);
      if (minC != null && minC >= maxC) throw bad('Die Untergrenze muss unter der Obergrenze liegen.');
      const active = b.active !== false;
      let x;
      if (b.id) {
        x = s.devices.find(v => v.id === b.id);
        if (!x) throw new ApiError(404, 'Gerät nicht gefunden.');
        Object.assign(x, { name, minC, maxC, active });
      } else {
        x = { id: id(), name, minC, maxC, active };
        s.devices.push(x);
      }
      note(s, me.name, 'Gerät gespeichert: ' + name + (minC == null ? '' : ' min. ' + minC + ' °C') + ' max. ' + maxC + ' °C' + (active ? '' : ' (inaktiv)'));
      return x;
    }
    function hideQuick(s, b, me) {
      const name = text(b.name, 60);
      if (!name) throw bad('Bitte Namen angeben.');
      s.quickHidden = (s.quickHidden || []).concat(name.toLowerCase());
      note(s, me.name, 'Freies Etikett ausgeblendet: ' + name);
    }
    function saveSettings(s, b, me) {
      const labelW = Number(b.labelW);
      const labelH = Number(b.labelH);
      if (!Number.isFinite(labelW) || labelW < 30 || labelW > 120 || !Number.isFinite(labelH) || labelH < 20 || labelH > 120) {
        throw bad('Etikettgröße: Breite 30–120 mm, Höhe 20–120 mm.');
      }
      const next = { labelW, labelH };
      // The business name shown on the tablets, the Zentrale and the reports. Optional.
      if (b.brand !== undefined) next.brand = String(b.brand || '').trim().slice(0, 60);
      s.settings = Object.assign({}, s.settings, next);
      note(s, me.name, 'Etikettgröße: ' + labelW + ' × ' + labelH + ' mm' + (next.brand !== undefined ? ' · Name: ' + (next.brand || '–') : ''));
    }

    // --- Kontrolle: everything an inspector may ask for, for one period ------
    // Read-only; opening it is logged. Rows are oldest first, as a printed record reads.
    function report(s, params, me) {
      cleanData(s);
      const { from, to } = dayRange(params);
      const inRange = iso => { const t = new Date(iso).getTime(); return t >= from && t < to; };
      const temps = s.temps.filter(t => inRange(t.at));
      const cleanings = s.cleanings.filter(c => inRange(c.at));
      const missed = missedCleanings(s, from, to, '').reverse();
      const labels = s.labels.filter(l => inRange(l.createdAt) || (l.closed && inRange(l.closed.at)));
      const devices = s.devices.filter(d => d.active || temps.some(t => t.deviceId === d.id)).map(d => ({
        id: d.id, name: d.name, minC: d.minC == null ? null : d.minC, maxC: d.maxC, active: d.active,
        rows: temps.filter(t => t.deviceId === d.id)
      }));
      const now = Date.now();
      return {
        site: s.site || null,
        mode: s.mode || 'live',
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
        createdAt: new Date().toISOString(),
        by: me.name,
        brand: (s.settings && s.settings.brand) || '',
        summary: {
          temps: temps.length,
          deviations: temps.filter(t => t.over || t.under).length,
          cleanings: cleanings.length,
          missed: missed.length,
          labels: labels.filter(l => inRange(l.createdAt)).length,
          discarded: labels.filter(l => l.closed && l.closed.how === 'discarded' && inRange(l.closed.at)).length,
          overdue: s.labels.filter(l => !l.closed && new Date(l.until).getTime() < now).length
        },
        devices,
        cleaning: {
          areas: s.areas.filter(a => a.active).map(a => ({ name: a.name, tasks: s.tasks.filter(t => t.areaId === a.id && t.active).map(t => ({ name: t.name, freq: t.freq })) })),
          rows: cleanings,
          missed
        },
        labels,
        products: s.products.filter(p => p.active).map(p => ({ name: p.name, group: p.group, stations: p.stations, storage: p.storage, source: p.source, shelf: p.shelf, allergens: p.allergens, allergensChecked: p.allergensChecked })),
        staff: s.staff.map(x => ({ name: x.name, active: x.active })),
        // The current state with the last signature as proof, and what was signed in the period.
        trainings: {
          status: trainingStatus(s).map(x => {
            const r = x.lastId ? s.trainingLog.find(l => l.id === x.lastId) : null;
            return Object.assign({}, x, { by: r ? r.by : null, version: r ? r.version : null, signature: r ? r.signature : null });
          }),
          rows: s.trainingLog.filter(r => inRange(r.at))
        },
        audit: s.audit.filter(a => inRange(a.at))
      };
    }

    // Test mode only: placeholder shelf lives and allergens, fridges and a cleaning plan, so the
    // app can be tried. Existing values are never overwritten.
    function fillTestData(s, me) {
      if (s.mode !== 'test') throw bad('Testdaten nur im Testbetrieb.');
      const n = Object.assign({ products: fillTestProducts(s.products) }, fillTestSite(s));
      note(s, me.name, 'Testdaten geladen: ' + n.products + ' Produkte, ' + n.fridges + ' Kühlgeräte, ' + n.areas + ' Bereiche, ' + n.tasks + ' Aufgaben');
      return n;
    }
    // The restaurant's part: fridges and a cleaning plan.
    function fillTestSite(s) {
      cleanData(s);
      const n = { fridges: 0, areas: 0, tasks: 0 };
      if (!s.devices.length) {
        TEST_FRIDGES.forEach(([name, minC, maxC]) => { s.devices.push({ id: id(), name, minC, maxC, active: true }); n.fridges += 1; });
      }
      Object.entries(TEST_AREAS).forEach(([name, tasks]) => {
        let area = s.areas.find(a => a.name.toLowerCase() === name.toLowerCase());
        if (!area) { area = { id: id(), name, active: true }; s.areas.push(area); n.areas += 1; }
        tasks.forEach(([task, freq]) => {
          if (s.tasks.some(t => t.areaId === area.id && t.name.toLowerCase() === task.toLowerCase())) return;
          s.tasks.push({ id: id(), areaId: area.id, name: task, freq, active: true, createdAt: new Date().toISOString() });
          n.tasks += 1;
        });
      });
      return n;
    }
    // Going live: the test records go, the set-up stays. The caller archives a copy first.
    function clearRecords(s) {
      // Training signatures from the test phase go too: the texts were drafts then.
      Object.assign(s, { labelSeq: 0, labels: [], temps: [], cleanings: [], quickHidden: [], audit: [], trainingLog: [], trainingSeen: {} });
    }

    // Admin routes: the permission each needs and whether it changes the shared data.
    const ADMIN = {
      '/api/admin/product': { perm: 'products', kind: 'central', fn: saveProduct },
      '/api/admin/settings': { owner: true, kind: 'central', fn: saveSettings },
      '/api/admin/staff': { perm: 'staff', kind: 'site', fn: saveStaff },
      '/api/admin/device': { perm: 'fridges', kind: 'site', fn: saveDevice },
      '/api/admin/quick-hide': { perm: 'quick', kind: 'site', fn: hideQuick },
      '/api/admin/area': { perm: 'cleaning', kind: 'site', fn: saveArea },
      '/api/admin/task': { perm: 'cleaning', kind: 'site', fn: saveTask },
      '/api/admin/task-photo': { perm: 'cleaning', kind: 'site', fn: saveTaskPhoto },
      '/api/admin/training-sign': { perm: 'staff', kind: 'site', fn: signTraining },
      // Touches both; the local host saves the site with every central save.
      '/api/admin/test-data': { owner: true, kind: 'central', fn: fillTestData }
    };

    // Every data route after login. params: URLSearchParams, body: parsed JSON for POST.
    // Returns the response data; throws ApiError for a refusal.
    function route(method, url, params, body, me) {
      const s = getState();
      const isPost = method === 'POST';
      const changed = (kind, extra) => { save(kind); return Object.assign(extra || {}, { state: publicState(me) }); };

      if (url === '/api/state' && method === 'GET') return publicState(me);
      if (url === '/api/training-self' && isPost) return changed('site', { signed: !!signOwnTraining(s, body, me) });
      // Past the grace period an open training blocks every other change.
      if (isPost) requireTrainings(s, me);
      if (url === '/api/task-photo' && method === 'GET') {
        const photo = cleanData(s).photos[params.get('id') || ''];
        if (!photo) throw new ApiError(404, 'Kein Foto vorhanden.');
        return { photo };
      }

      if (url === '/api/labels' && method === 'GET') return { rows: queryLabels(s, params) };
      if (url === '/api/labels' && isPost) return changed('site', { label: createLabel(s, body, me) });
      const m = /^\/api\/labels\/([^/]+)(?:\/(close|reprint))?$/.exec(url);
      if (m) {
        const label = findLabel(s, decodeURIComponent(m[1]));
        if (!m[2] && method === 'GET') return { label };
        if (m[2] === 'close' && isPost) {
          if (body.how !== 'used' && body.how !== 'discarded') throw bad('Ungültige Aktion.');
          if (label.closed) throw new ApiError(409, 'Dieses Etikett ist schon abgeschlossen.');
          label.closed = { how: body.how, at: new Date().toISOString(), by: me.name };
          return changed('site', { label });
        }
        if (m[2] === 'reprint' && isPost) {
          const qty = Number(body.qty);
          if (!Number.isInteger(qty) || qty < 1 || qty > 50) throw bad('Anzahl muss zwischen 1 und 50 liegen.');
          label.reprints.push({ at: new Date().toISOString(), by: me.name, qty });
          return changed('site', { label });
        }
      }

      if (url === '/api/temps' && method === 'GET') return queryTemps(s, params);
      if (url === '/api/temps' && isPost) return changed('site', { entry: saveTemp(s, body, me) });
      if (url === '/api/cleanings' && method === 'GET') return queryCleanings(s, params);
      if (url === '/api/cleanings' && isPost) return changed('site', { entry: saveCleaning(s, body, me) });

      if (url === '/api/report' && method === 'GET') {
        const data = report(s, params, me);
        note(s, me.name, 'Kontrollbericht geöffnet: ' + params.get('from') + ' bis ' + params.get('to'));
        save('site');
        return data;
      }

      if (url.startsWith('/api/admin/') && isPost) {
        const r = ADMIN[url];
        if (!r) throw new ApiError(404, 'Nicht gefunden.');
        if (r.owner) requireOwner(me); else requirePerm(me, r.perm);
        r.fn(s, body, me);
        return changed(r.kind);
      }
      throw new ApiError(404, 'Nicht gefunden.');
    }

    return { route, publicState, loginState, staffList, board, findStaff, note, cleanData, missedCleanings, dayRange, report, saveProduct, saveSettings, fillTestSite, clearRecords, clearTestValues };
  }

  // --- Zentrale: restaurants and who may manage them ----------------------
  // The config lives on the Zentrale server; each tablet gets its own part of it.
  function emptyConfig() {
    return { version: 0, updatedAt: new Date().toISOString(), mode: 'test', sites: [], users: [], settings: { labelW: 58, labelH: 40 } };
  }
  const cleanUsername = v => text(v, 40).toLowerCase();
  const hex = buf => Array.from(new Uint8Array(buf), x => x.toString(16).padStart(2, '0')).join('');
  const PBKDF2_ITER = 210000;
  // PBKDF2-SHA256 through WebCrypto: the same code runs in Node and in the tablet's WebView.
  async function pbkdf2(secret, salt, iter) {
    const key = await globalThis.crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), 'PBKDF2', false, ['deriveBits']);
    const bits = await globalThis.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256);
    return hex(bits);
  }
  function sameHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }
  async function hashSecret(secret) {
    const salt = randomId() + randomId() + randomId();
    return { salt, iter: PBKDF2_ITER, hash: await pbkdf2(secret, salt, PBKDF2_ITER) };
  }
  async function checkSecret(stored, secret) {
    if (!stored || !stored.hash || !secret) return false;
    let h;
    if (stored.iter) h = await pbkdf2(secret, stored.salt, stored.iter);
    else h = hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stored.salt + ':' + String(secret)))); // before PBKDF2
    return sameHex(h, stored.hash);
  }
  function checkPasswordRules(pw) {
    if (typeof pw !== 'string' || pw.length < 10) throw bad('Passwort: mindestens 10 Zeichen.');
    if (pw.length > 200) throw bad('Passwort zu lang.');
  }
  const hashPassword = pw => { checkPasswordRules(pw); return hashSecret(pw); };
  const checkPassword = (user, pw) => checkSecret(user && user.pass, pw);
  const checkPin = (site, pin) => checkSecret(site && site.pin, pin);
  // pin: a new emergency PIN or empty to keep the old one.
  async function saveSite(cfg, b) {
    const name = text(b.name, 60);
    if (!name) throw bad('Bitte Namen eingeben.');
    const code = text(b.code, 6).toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(code)) throw bad('Kürzel: 2–6 Buchstaben oder Ziffern.');
    if (cfg.sites.some(x => x.id !== b.id && x.code === code)) throw bad('Dieses Kürzel gibt es schon.');
    const pin = text(b.pin, 12);
    if (pin && !/^\d{6,12}$/.test(pin)) throw bad('Notfall-PIN: 6–12 Ziffern.');
    let site;
    if (b.id) {
      site = cfg.sites.find(x => x.id === b.id);
      if (!site) throw new ApiError(404, 'Standort nicht gefunden.');
      if (site.code !== code) throw bad('Das Kürzel steht auf gedruckten Etiketten und kann nicht mehr geändert werden.');
      Object.assign(site, { name, active: b.active !== false });
    } else {
      if (!pin) throw bad('Bitte eine Notfall-PIN festlegen.');
      site = { id: randomId(), name, code, active: true, pin: null };
      cfg.sites.push(site);
    }
    if (pin) site.pin = await hashSecret(pin);
    return site;
  }
  // password: a new password, or empty to keep the old one (required for a new account).
  async function saveUser(cfg, b) {
    const username = cleanUsername(b.username);
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw bad('Benutzername: 3–40 Zeichen, nur a–z, 0–9, Punkt, Bindestrich, Unterstrich.');
    const role = b.role === 'owner' ? 'owner' : 'manager';
    const siteIds = cfg.sites.filter(x => (b.siteIds || []).includes(x.id)).map(x => x.id);
    if (role === 'manager' && !siteIds.length) throw bad('Bitte mindestens einen Standort wählen.');
    const perms = PERMS.filter(p => (b.perms || []).includes(p));
    const active = b.active !== false;
    let user = cfg.users.find(u => u.username === username);
    if (user && b.isNew) throw bad('Diesen Benutzernamen gibt es schon.');
    if (!user && !b.isNew) throw new ApiError(404, 'Zugang nicht gefunden.');
    if (!user && !b.password) throw bad('Bitte ein Passwort festlegen.');
    const others = cfg.users.filter(u => u.username !== username);
    // The Zentrale must not lock itself out.
    if ((role !== 'owner' || !active) && !others.some(u => u.role === 'owner' && u.active)) {
      throw bad('Mindestens ein aktiver Zentrale-Zugang muss bleiben.');
    }
    const pass = b.password ? await hashPassword(b.password) : null;
    const fields = { username, name: text(b.name, 60) || username, role, siteIds: role === 'owner' ? [] : siteIds, perms: role === 'owner' ? [] : perms, active, lang: pickLang(b.lang, user && user.lang) };
    if (user) Object.assign(user, fields);
    else { user = Object.assign(fields, { pass: null }); cfg.users.push(user); }
    if (pass) { user.pass = pass; user.passChangedAt = new Date().toISOString(); }
    return user;
  }
  const publicUser = u => ({ username: u.username, name: u.name, role: u.role, siteIds: u.siteIds, perms: u.perms, active: u.active, lang: u.lang || 'de', hasPassword: !!u.pass, passChangedAt: u.passChangedAt || null });
  // What a browser may see: no PIN or password hashes.
  function publicConfig(cfg) {
    return {
      mode: cfg.mode,
      liveSince: cfg.liveSince || null,
      updatedAt: cfg.updatedAt,
      settings: cfg.settings,
      sites: cfg.sites.map(x => ({ id: x.id, name: x.name, code: x.code, active: x.active, hasPin: !!x.pin })),
      users: cfg.users.map(publicUser),
      trainings: cfg.trainings || []
    };
  }
  // What one restaurant's tablet gets: its own site, the owners and its own managers, with the
  // hashes it needs to check a login offline. Other restaurants' managers stay on the server.
  function tabletConfig(cfg, siteId) {
    const site = cfg.sites.find(x => x.id === siteId);
    return {
      version: cfg.version, updatedAt: cfg.updatedAt, mode: cfg.mode, liveSince: cfg.liveSince || null, liveBy: cfg.liveBy || null,
      resetId: cfg.resetId || null, resetClearsTestValues: !!cfg.resetClearsTestValues, testDataId: cfg.testDataId || null, settings: cfg.settings,
      sites: site ? [site] : [],
      users: cfg.users.filter(u => u.role === 'owner' || (u.siteIds || []).includes(siteId)),
      trainings: cfg.trainings || []
    };
  }
  // A training text, edited in the Zentrale. A changed text gets a new version; signatures keep theirs.
  function saveTraining(cfg, b) {
    cfg.trainings = cfg.trainings || [];
    const title = text(b.title, 80);
    if (!title) throw bad('Bitte einen Titel eingeben.');
    if (!TRAINING_KINDS.includes(b.kind)) throw bad('Bitte die Art der Schulung wählen.');
    const months = Number(b.validMonths);
    if (!Number.isInteger(months) || months < 0 || months > 60) throw bad('Gültigkeit: 0 bis 60 Monate.');
    const body = String(b.text == null ? '' : b.text).trim().slice(0, 20000);
    if (body.length < 20) throw bad('Bitte den Schulungstext eingeben.');
    const textEn = String(b.textEn == null ? '' : b.textEn).trim().slice(0, 20000);
    const goal = text(b.goal, 300);
    let t = b.id ? cfg.trainings.find(x => x.id === b.id) : null;
    if (b.id && !t) throw new ApiError(404, 'Schulung nicht gefunden.');
    const changed = !t || t.title !== title || t.text !== body || t.textEn !== textEn || (t.goal || '') !== goal;
    if (!t) { t = { id: randomId(), version: 0 }; cfg.trainings.push(t); }
    Object.assign(t, { kind: b.kind, title, goal, validMonths: months, text: body, textEn, active: b.active !== false });
    if (changed) { t.version += 1; t.updatedAt = new Date().toISOString(); }
    return t;
  }
  // An account's rights at one restaurant, or null.
  function accessFor(cfg, username, siteId) {
    const u = cfg.users.find(x => x.username === cleanUsername(username) && x.active);
    if (!u) return null;
    const lang = u.lang || 'de';
    if (u.role === 'owner') return { role: 'owner', username: u.username, name: u.name, lang, perms: PERMS.slice() };
    if (!u.siteIds.includes(siteId)) return null;
    return { role: 'manager', username: u.username, name: u.name, lang, perms: u.perms.slice() };
  }

  return {
    createCore, ApiError, can, isOwner, isManager, randomId,
    emptyConfig, fillTestProducts, clearTestValues, saveSite, saveUser, saveTraining, publicConfig, publicUser, tabletConfig, accessFor, hashPassword, checkPassword, checkPin, hashSecret, checkSecret, seedProducts, TEST_SOURCE,
    STATES, STATIONS, GROUPS, STORAGE, SOURCES, ALLERGENS, FREQS, TEMP_ACTIONS, PERMS, DEFAULT_PERMS, TRAINING_KINDS
  };
}));
