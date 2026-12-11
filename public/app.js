'use strict';
// HACCP labels. Client: hash router, scanner input, label printing.

const TZ = 'Europe/Vienna';
const IDLE_MS = 2 * 60 * 1000;
const STATE = {
  open: { label: 'Geöffnet', short: 'GEÖFFNET', field: 'Geöffnet am', tip: 'lt. Hersteller' },
  thawed: { label: 'Aufgetaut', short: 'AUFGETAUT', field: 'Aufgetaut am', tip: 'nicht wieder einfrieren' },
  frozen: { label: 'Eingefroren', short: 'EINGEFROREN', field: 'Eingefroren am', tip: 'bei −18 °C' },
  made: { label: 'Zubereitet', short: 'ZUBEREITET', field: 'Zubereitet am', tip: 'Lagerung bis 3 °C' }
};
const ALLERGEN = {
  A: 'Glutenhaltiges Getreide', B: 'Krebstiere', C: 'Eier', D: 'Fisch', E: 'Erdnüsse', F: 'Soja', G: 'Milch oder Laktose',
  H: 'Schalenfrüchte (Nüsse)', L: 'Sellerie', M: 'Senf', N: 'Sesam', O: 'Sulfite', P: 'Lupinen', R: 'Weichtiere'
};
const FREQ = { daily: 'Täglich', weekly: 'Wöchentlich', monthly: 'Monatlich', use: 'Nach Gebrauch' };
const STATION = {
  pizza: { label: 'Pizza-Station', sub: 'Beläge, Käse, Saucen, Teig' },
  pasta: { label: 'Pasta-Station', sub: 'Saucen, frische Pasta, Ragù, Pesto' }
};

// Browsers count 96 px per inch, whatever the screen really has. For known tablets this zoom
// makes the preview true size; ppi is the screen's density along its long side.
const KNOWN_SCREENS = [
  { long: 1340, short: 800, ppi: 171 },  // Sunmi OrderPAD 3, measured by Android
  { long: 1920, short: 1200, ppi: 260 }  // Sunmi CPad 8.7", from its size
];
const PREVIEW_ZOOM = (() => {
  const dpr = window.devicePixelRatio || 1;
  const side = [screen.width * dpr, screen.height * dpr].sort((a, b) => b - a);
  const known = KNOWN_SCREENS.find(k => Math.abs(side[0] - k.long) < 9 && Math.abs(side[1] - k.short) < 9);
  return known ? known.ppi / (96 * dpr) : 1;
})();
document.documentElement.style.setProperty('--preview-zoom', PREVIEW_ZOOM);

// No zooming. iOS Safari ignores the viewport setting, so pinch is stopped here too.
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// --- Local storage (may be unavailable) -----------------------------------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('haccp.' + key); return v == null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('haccp.' + key, JSON.stringify(value)); } catch (e) { /* memory only */ }
  },
  del(key) {
    try { localStorage.removeItem('haccp.' + key); } catch (e) { /* memory only */ }
  }
};

const app = {
  token: store.get('token', null),
  state: null,
  skew: 0,
  staff: null,
  loginError: '',
  group: 'Alle',
  print: null,
  printer: { found: [], searching: false, status: null, last: null },
  log: { days: 1, station: '', state: '', due: false, q: '', rows: [], selected: null },
  temp: { deviceId: null, value: '', action: '', opId: null },
  tlog: { range: 7, from: '', to: '', device: '', rows: [], total: 0 },
  clean: { areaId: null },
  clog: { range: 7, from: '', to: '', area: '', rows: [], missed: [], total: 0 },
  rep: { range: 30, from: '', to: '', chapter: 'summary', data: null },
  admin: { tab: 'products', q: '', draft: null },
  lang: 'de', // the logged-in person's interface language (see setState)
  langOf: null
};

// --- Small helpers --------------------------------------------------------
const $ = (sel, root) => (root || document).querySelector(sel);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now() + app.skew;
const dateOpt = o => Object.assign({ timeZone: TZ }, o);
const fmtDateLong = t => new Date(t).toLocaleDateString(langPack().locale || 'de-AT', dateOpt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
const fmtDay = t => new Date(t).toLocaleDateString('de-AT', dateOpt({ day: '2-digit', month: '2-digit', year: 'numeric' }));
const fmtShort = t => new Date(t).toLocaleDateString('de-AT', dateOpt({ day: '2-digit', month: '2-digit' }));
const fmtTime = t => new Date(t).toLocaleTimeString('de-AT', dateOpt({ hour: '2-digit', minute: '2-digit' }));
const fmtFull = t => fmtDay(t) + ' ' + fmtTime(t);
const dayKey = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: TZ });
const fmtC = v => String(Number(v).toFixed(1)).replace('.', ',').replace('-', '−') + ' °C';
const fmtDeg = v => String(v).replace('.', ',').replace('-', '−');
const fmtLimit = d => (d.minC == null ? 'max. ' + fmtDeg(d.maxC) : fmtDeg(d.minC) + ' bis ' + fmtDeg(d.maxC)) + ' °C';
const tempOff = (d, v) => (v > d.maxC ? 'high' : d.minC != null && v < d.minC ? 'low' : '');
const opId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const initial = name => esc(String(name).trim().charAt(0).toUpperCase());
const isAdmin = () => !!app.state && app.state.me.role !== 'staff';
const isOwner = () => !!app.state && ['owner', 'admin'].includes(app.state.me.role);
// Mirrors the check in core.js; the tablet or server refuses anyway, this only hides buttons.
const can = perm => isOwner() || (!!app.state && app.state.me.role === 'manager' && (app.state.me.perms || []).includes(perm));
const ROLE = { admin: 'Admin', owner: 'Zentrale', manager: 'Leitung' };
const productById = id => app.state.products.find(p => p.id === id);
const stationsText = list => list.map(s => STATION[s].label.replace('-Station', '')).join(' + ');

const ICON = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  list: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  lock: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  shield: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  calendar: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/></svg>',
  photo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg>',
  scan: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V4h3"/><path d="M18 4h3v3"/><path d="M21 17v3h-3"/><path d="M6 20H3v-3"/><path d="M7 12h10"/></svg>',
  print: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/></svg>',
  minus: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
  pizza: '<svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#F2A7A7" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 0 1 18 0z"/><path d="M12 11l-5 10"/><path d="M12 11l5 10"/><circle cx="9" cy="7" r="1"/><circle cx="14.5" cy="8" r="1"/></svg>',
  pasta: '<svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#A3122A" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h18a9 9 0 0 1-18 0z"/><path d="M8 12c0-3 2-6 2-9"/><path d="M12 12c0-3 2-6 2-9"/><path d="M16 12c0-3 2-6 2-9"/></svg>'
};

function toast(msg, isErr) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.className = ''; }, isErr ? 6000 : 3000);
}

// --- Server access --------------------------------------------------------
class AuthError extends Error {}
// In the Android app the tablet itself answers (local.js); in a browser the server does.
const LOCAL = !!window.HaccpLocal;
async function request(url, body) {
  if (LOCAL) {
    const r = await window.HaccpLocal.request(url, body, app.token);
    if (r.status === 401) throw new AuthError(r.data.error || 'Bitte neu anmelden.');
    if (r.status >= 400) throw new Error(r.data.error || 'Fehler ' + r.status);
    return r.data;
  }
  let res;
  try {
    res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, app.token ? { authorization: 'Bearer ' + app.token } : {}),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (e) {
    throw new Error('Keine Verbindung zum Server. Nichts wurde gespeichert.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AuthError(data.error || 'Bitte neu anmelden.');
  if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
  return data;
}
function setState(next) {
  app.state = next;
  app.skew = new Date(next.now).getTime() - Date.now();
  // Each person and account has a language; the admin toggle overrides it until someone else logs in.
  const who = next.me ? (next.me.username || next.me.staffId || '') + ':' + next.me.role + ':' + next.me.lang : null;
  if (who !== app.langOf) { app.langOf = who; app.lang = (next.me && next.me.lang) || 'de'; }
  if (LOCAL) applyLabelSize(next.settings);
}
// The server writes /label.css; in the app the page sets the same rules itself.
function applyLabelSize(st) {
  if (!st || !document.adoptedStyleSheets) return;
  const key = st.labelW + 'x' + st.labelH;
  if (applyLabelSize.key === key) return;
  applyLabelSize.key = key;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('@page{size:' + st.labelW + 'mm ' + st.labelH + 'mm;margin:0}:root{--label-w:' + st.labelW + 'mm;--label-h:' + st.labelH + 'mm}');
  document.adoptedStyleSheets = [sheet];
}
function endSession() {
  app.token = null;
  app.state = null;
  app.lang = 'de';
  app.langOf = null;
  app.trainingLater = false;
  app.print = null;
  app.admin.draft = null;
  app.staff = null; // reload the names, an admin may have changed them
  app.temp = { deviceId: null, value: '', action: '', opId: null };
  store.del('token');
  store.del('lastActive');
  closeModal();
}
function logout() {
  endSession();
  if (location.hash !== '#/') location.hash = '#/';
  else render();
}
// Runs a call and reports problems; returns undefined when it failed.
async function call(url, body) {
  try {
    const data = await request(url, body);
    if (data.state) setState(data.state);
    return data;
  } catch (e) {
    if (e instanceof AuthError) { toast(e.message, true); logout(); return undefined; }
    toast(e.message, true);
    return undefined;
  }
}

// --- Idle logout ----------------------------------------------------------
function touch() {
  store.set('lastActive', Date.now());
  clearTimeout(touch.t);
  if (app.token) touch.t = setTimeout(() => { toast('Automatisch abgemeldet.'); logout(); }, IDLE_MS);
}
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, touch, true));

// --- Scanner --------------------------------------------------------------
// The Sunmi scanner in keyboard mode types fast and ends with Enter or Tab.
// The later Android shell can call window.HaccpShell.onScan(code) instead.
const wedge = { buf: '', last: 0, gaps: 0, origin: null, timer: null };
function wedgeReset() {
  wedge.buf = ''; wedge.gaps = 0; wedge.origin = null;
  clearTimeout(wedge.timer);
}
function wedgeFire() {
  const code = wedge.buf;
  const origin = wedge.origin;
  wedgeReset();
  if (origin && origin.el) origin.el.value = origin.value;
  handleScan(code);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('.modal-back') && !$('.modal.wide')) { closeModal(); return; }
  if (!app.token) return;
  const el = document.activeElement;
  const isField = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  if (isField && !el.classList.contains('scan-ok')) return;
  const t = Date.now();
  if (t - wedge.last > 90) wedgeReset();
  const gap = t - wedge.last;
  wedge.last = t;
  if (e.key === 'Enter' || e.key === 'Tab') {
    if (wedge.buf.length >= 3 && wedge.gaps >= wedge.buf.length - 2) {
      e.preventDefault();
      wedgeFire();
    } else {
      wedgeReset();
    }
    return;
  }
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!wedge.buf && isField) wedge.origin = { el, value: el.value };
  if (wedge.buf && gap <= 50) wedge.gaps += 1;
  wedge.buf += e.key;
  clearTimeout(wedge.timer);
  wedge.timer = setTimeout(() => {
    if (wedge.buf.length >= 6 && wedge.gaps >= wedge.buf.length - 1) wedgeFire();
    else wedgeReset();
  }, 120);
}, true);

const labelQr = no => 'HACCP-E-' + no;
const deviceQr = id => 'HACCP-G-' + id;
const areaQr = id => 'HACCP-B-' + id;
function handleScan(raw) {
  const code = String(raw).trim();
  if (!app.token || !app.state) return toast('Bitte zuerst anmelden.', true);
  closeModal();
  let m = /^HACCP-G-(.+)$/i.exec(code);
  if (m) {
    const device = app.state.devices.find(d => d.id === m[1].toLowerCase() && d.active);
    if (!device) return toast('Gerät nicht gefunden: ' + code, true);
    pickDevice(device.id);
    return go('#/temperatur');
  }
  m = /^HACCP-B-(.+)$/i.exec(code);
  if (m) {
    const area = app.state.areas.find(a => a.id === m[1].toLowerCase() && a.active);
    if (!area) return toast('Bereich nicht gefunden: ' + code, true);
    app.clean.areaId = area.id;
    return go('#/reinigung');
  }
  m = /^(?:HACCP-E-|#)?(A-\d+)$/i.exec(code);
  if (m) return go('#/protokoll/' + m[1].toUpperCase());
  toast('Unbekannter Code: ' + code, true);
}
window.HaccpShell = Object.assign(window.HaccpShell || {}, { onScan: code => handleScan(String(code)) });

let cameraStream = null;
let cameraLoop = null;
function stopCamera() {
  clearTimeout(cameraLoop);
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
  cameraStream = null;
}
function openScanDialog(title) {
  const canCamera = 'BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  openModal('<h2>' + esc(title) + '</h2>'
    + '<p class="hint">Scan-Taste am Gerät drücken und auf den Code zielen.</p>'
    + (canCamera ? '<button class="btn" data-a="startCamera">Kamera benutzen</button><video hidden playsinline muted></video>' : '')
    + '<form data-form="manualCode" class="stack tight"><div class="field"><label for="manual">Code eingeben</label>'
    + '<input id="manual" name="code" autocomplete="off" data-autofocus></div>'
    + '<div class="btn-row end"><button type="button" class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary">Öffnen</button></div></form>');
}
async function startCamera(btn) {
  const video = $('.modal video');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (!video || !video.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
    cameraStream = stream;
    video.srcObject = stream;
    video.hidden = false;
    btn.hidden = true;
    await video.play();
    const detector = new window.BarcodeDetector();
    const tick = async () => {
      if (!cameraStream) return;
      try {
        const found = await detector.detect(video);
        if (found.length) return handleScan(found[0].rawValue);
      } catch (e) { /* next frame */ }
      cameraLoop = setTimeout(tick, 250);
    };
    tick();
  } catch (e) {
    toast('Kamera nicht verfügbar. Bitte Scanner oder Eingabe nutzen.', true);
  }
}

// --- Modal ----------------------------------------------------------------
let modalHandlers = {};
function openModal(html, cls) {
  $('#modal-root').innerHTML = '<div class="modal-back" data-a="modalBack"><div class="modal' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
  const focus = $('[data-autofocus]', $('#modal-root'));
  if (focus) focus.focus();
}
function closeModal() {
  stopCamera();
  modalHandlers = {};
  $('#modal-root').innerHTML = '';
}
// --- Task photos -------------------------------------------------------------
// Shrinks to at most 1024 px and a JPEG small enough for the site data (synced to the Zentrale).
function shrinkPhoto(src, w, h) {
  const scale = Math.min(1, 1024 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  let url = '';
  for (const q of [0.72, 0.6, 0.5, 0.4, 0.3]) {
    url = c.toDataURL('image/jpeg', q);
    if (url.length < 200 * 1024) break;
  }
  return url;
}
function showPhoto(url) {
  const img = $('.photo-box img');
  if (!img) return;
  img.src = url;
  img.hidden = false;
  $('.photo-box video').hidden = true;
  const empty = $('.photo-box .hint');
  if (empty) empty.hidden = true;
}
let photoDraft = null;
function openPhotoDialog(task) {
  photoDraft = null;
  openModal('<h2>' + tx('Foto') + ': ' + esc(task.name) + '</h2>'
    + '<p class="hint">' + tx('Zeigt dem Team, was bei dieser Aufgabe genau zu reinigen ist.') + '</p>'
    + '<div class="photo-box"><img hidden alt=""><video hidden playsinline muted></video><p class="hint">' + tx(task.photo ? 'Lädt …' : 'Noch kein Foto.') + '</p></div>'
    + '<div class="btn-row"><button type="button" class="btn" data-a="photoCamera">' + ICON.photo + tx('Kamera') + '</button>'
    + '<button type="button" class="btn primary" data-a="photoShot" hidden>' + tx('Aufnehmen') + '</button>'
    + '<label class="btn">' + tx('Aus Galerie') + '<input type="file" accept="image/*" hidden data-photo-file></label></div>'
    + '<div class="btn-row end">' + (task.photo ? '<button type="button" class="btn" data-a="photoRemove" data-id="' + esc(task.id) + '">' + tx('Foto entfernen') + '</button>' : '')
    + '<button type="button" class="btn" data-a="closeModal">' + tx('Abbrechen') + '</button>'
    + '<button type="button" class="btn primary" data-a="photoSave" data-id="' + esc(task.id) + '" disabled>' + tx('Speichern') + '</button></div>', 'photo-modal');
  $('[data-photo-file]').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      photoDraft = shrinkPhoto(bmp, bmp.width, bmp.height);
      stopCamera();
      showPhoto(photoDraft);
      $('[data-a="photoShot"]').hidden = true;
      $('[data-a="photoSave"]').disabled = false;
    } catch (err) {
      toast('Dieses Bild kann nicht geöffnet werden.', true);
    }
  });
  if (task.photo) request('/api/task-photo?id=' + encodeURIComponent(task.id)).then(r => { if (!photoDraft) showPhoto(r.photo); }).catch(() => {});
}
async function openTaskPhoto(task) {
  openModal('<h2>' + esc(task.name) + '</h2><div class="photo-box"><img hidden alt="' + esc(task.name) + '"><video hidden></video><p class="hint">Lädt …</p></div>'
    + '<div class="btn-row end"><button class="btn primary" data-a="closeModal">Schließen</button></div>', 'photo-modal');
  const res = await call('/api/task-photo?id=' + encodeURIComponent(task.id));
  if (res) showPhoto(res.photo);
}

function confirmClose(label, how, after) {
  const word = how === 'used' ? 'Verbraucht' : 'Entsorgt';
  openModal('<h2>' + esc(label.name) + ' als „' + word + '“ markieren?</h2>'
    + '<p class="hint">Etikett ' + esc(label.no) + ' · ' + esc(STATE[label.state].label) + '. Das wird mit Ihrem Namen protokolliert und kann nicht rückgängig gemacht werden.</p>'
    + '<div class="btn-row end"><button class="btn" data-a="closeModal">Abbrechen</button>'
    + '<button class="btn ' + (how === 'used' ? 'dark' : 'primary') + '" data-a="modalCustom" data-key="yes">' + word + '</button></div>');
  modalHandlers = {
    yes: async () => {
      const res = await call('/api/labels/' + encodeURIComponent(label.no) + '/close', { how });
      closeModal();
      if (res) { toast(label.name + ': ' + word.toLowerCase() + '.'); after(res.label); }
    }
  };
}

// --- Printing -------------------------------------------------------------
function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ scalable: true, margin: 2 });
}
function labelHtml(l) {
  const allergens = l.allergensText || (l.allergens.length ? l.allergens.join(', ') : 'keine');
  return '<div class="label">'
    + '<div class="label-head"><div class="label-name">' + esc(l.name) + '</div>' + (l.test ? '<div class="label-test">TEST</div>' : '') + '<div class="label-state">' + esc(STATE[l.state].short) + '</div></div>'
    + '<div class="label-body"><div class="label-lines">'
    + '<div>' + esc(STATE[l.state].field) + ' ' + esc(fmtFull(l.createdAt)) + '</div>'
    + '<div>Verbrauchen bis</div><div class="label-until">' + esc(fmtFull(l.until)) + '</div>'
    + '<div>' + esc(l.by) + ' · ' + esc(STATION[l.station].label) + '</div>'
    + '<div>Allergene: ' + esc(allergens) + '</div>'
    + '<div>#' + esc(l.no) + '</div>'
    + '</div><div class="label-qr">' + qrSvg(labelQr(l.no)) + '</div></div></div>';
}
// Order labels for takeaway: only for finding the right bag, so nothing is saved and there is no QR code.
const ORDER_PROVIDERS = [
  { id: 'foodora', name: 'Foodora', field: 'Bestellnummer', numeric: true },
  { id: 'wolt', name: 'Wolt', field: 'Bestellnummer', numeric: true },
  { id: 'lieferando', name: 'Lieferando', field: 'Name', numeric: false },
  { id: 'abholung', name: 'Abholung', field: 'Nummer', numeric: true }
];
function orderLabelHtml(o, i, n) {
  const p = ORDER_PROVIDERS.find(x => x.id === o.provider);
  // The number or name is as large as fits: --n is its length, the CSS works out the size.
  return '<div class="label order-label"><div class="order-head"><span class="order-provider">' + esc(p.name) + '</span><span class="order-count">' + i + '/' + n + '</span></div>'
    + '<div class="order-ref" style="--n:' + Math.max(1, [...o.ref].length) + '">' + esc(o.ref) + '</div>'
    + '<div class="order-foot">' + esc(o.brand || '') + '</div></div>';
}
function areaLabelHtml(a) {
  return '<div class="label device-label"><div class="label-name">' + esc(a.name) + '</div><div class="label-qr">' + qrSvg(areaQr(a.id)) + '</div>'
    + '<div class="label-limit">Reinigung</div></div>';
}
function deviceLabelHtml(d) {
  return '<div class="label device-label"><div class="label-name">' + esc(d.name) + '</div><div class="label-qr">' + qrSvg(deviceQr(d.id)) + '</div>'
    + '<div class="label-limit">Soll: ' + esc(fmtLimit(d)) + '</div></div>';
}
// The Android shell may take over printing; window.print is the fallback.
// html is one label; payload.qty says how many. A label printer set up in the app gets the label as
// a picture; otherwise the system print dialog opens.
function printHtml(html, payload) {
  const qty = payload.qty || 1;
  if (labelPrinter()) { printOnPrinter([html], qty); return; }
  systemPrint(html.repeat(qty));
}
// Several different labels in one go (order labels 1/3, 2/3, 3/3). Nothing is saved.
function printPages(pages) {
  if (labelPrinter()) { printOnPrinter(pages, 1, true); return; }
  systemPrint(pages.join(''));
}
function systemPrint(html) {
  $('#print-root').innerHTML = html;
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    $('#print-root').innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
// --- Label printer in the app --------------------------------------------------
// The label is drawn exactly as the preview, at the printer's resolution (203 dpi = 8 dots per mm),
// in black and white. The app turns it into printer commands.
const DOTS_PER_MM = 8;
function labelCss() {
  const out = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch (e) { continue; }
    for (const r of rules) if (r.selectorText && /(^|[\s,])\.(label|device-label|order-)/.test(r.selectorText)) out.push(r.cssText);
  }
  return out.join('\n');
}
function labelSize() {
  const s = getComputedStyle(document.documentElement);
  return { w: parseFloat(s.getPropertyValue('--label-w')) || 58, h: parseFloat(s.getPropertyValue('--label-h')) || 40 };
}
async function labelBitmap(html) {
  const { w, h } = labelSize();
  const cssW = w * 96 / 25.4, cssH = h * 96 / 25.4;
  const W = Math.round(w * DOTS_PER_MM), H = Math.round(h * DOTS_PER_MM);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + cssW + ' ' + cssH + '">'
    + '<foreignObject x="0" y="0" width="' + cssW + '" height="' + cssH + '"><div xmlns="http://www.w3.org/1999/xhtml">'
    + '<style>:root,div{--label-w:' + w + 'mm;--label-h:' + h + 'mm}*{box-sizing:border-box}' + labelCss() + '</style>'
    + new XMLSerializer().serializeToString(document.createRange().createContextualFragment(html))
    + '</div></foreignObject></svg>';
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = (d.data[i] * 299 + d.data[i + 1] * 587 + d.data[i + 2] * 114) / 1000 < 150 ? 0 : 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  return { png: canvas.toDataURL('image/png').split(',')[1], widthMm: w, heightMm: h, width: W, height: H };
}
function printLabel(label, qty) {
  printHtml(labelHtml(label), { type: 'label', label, qty, qr: labelQr(label.no) });
}
const NATIVE_PRINTER = !!(window.HaccpNative && typeof window.HaccpNative.printerInfo === 'function');
function labelPrinter() {
  if (!NATIVE_PRINTER) return null;
  try { return JSON.parse(window.HaccpNative.printerInfo() || 'null'); } catch (e) { return null; }
}
// pages: the labels' HTML; one page is printed qty times, several pages once each, in one job.
async function printOnPrinter(pages, qty, unsaved) {
  let jobs;
  try { jobs = []; for (const html of pages) jobs.push(await labelBitmap(html)); } catch (e) { toast(tx('Etikett konnte nicht erstellt werden.'), true); return; }
  app.printer.last = { pages, qty, unsaved };
  toast(tx('Wird gedruckt …'));
  const job = Object.assign({}, jobs[0], { copies: qty });
  if (jobs.length > 1) job.pages = jobs.map(j => j.png);
  window.HaccpNative.printLabel(JSON.stringify(job));
}
// Answers from the app: printers found, status, print results.
function onPrinter(e) {
  const pr = app.printer;
  if (e.event === 'found') { if (!pr.found.some(x => x.id === e.printer.id)) pr.found.push(e.printer); if (routeParts()[1] === 'printer') render(); return; }
  if (e.event === 'searchDone') { pr.searching = false; if (e.error) toast(e.error, true); if (routeParts()[1] === 'printer') render(); return; }
  if (e.event === 'status') { pr.status = e; if (routeParts()[1] === 'printer') render(); else if (!e.ok) toast(e.text, true); return; }
  if (e.event === 'printed') {
    if (e.ok) { toast(tx('Gedruckt.')); return; }
    const last = pr.last;
    openModal('<h2>' + tx('Druck fehlgeschlagen') + '</h2><p>' + esc(e.error || '') + '</p><p class="hint">' + (last && last.unsaved ? '' : tx('Das Etikett ist gespeichert und kann im Protokoll erneut gedruckt werden.')) + '</p>'
      + '<div class="btn-row end"><button class="btn" data-a="closeModal">' + tx('Schließen') + '</button>'
      + (last ? '<button class="btn" data-a="modalCustom" data-key="system">' + tx('Über Android drucken') + '</button><button class="btn primary" data-a="modalCustom" data-key="again">' + tx('Erneut versuchen') + '</button>' : '') + '</div>');
    modalHandlers = {
      again: () => { closeModal(); printOnPrinter(last.pages, last.qty, last.unsaved); },
      system: () => { closeModal(); systemPrint(last.pages.map(h => h.repeat(last.qty)).join('')); }
    };
  }
}
window.HaccpShell = Object.assign(window.HaccpShell || {}, { onPrinter: json => onPrinter(typeof json === 'string' ? JSON.parse(json) : json) });

// --- Date logic -----------------------------------------------------------
function addShelf(t, shelf) {
  if (shelf.unit === 'h') return t + shelf.value * 36e5;
  // Same result as the server for the same moment: calendar days in local time.
  const d = new Date(t);
  d.setDate(d.getDate() + shelf.value);
  return d.getTime();
}
function labelStatus(l) {
  if (l.closed) return l.closed.how === 'used' ? 'used' : 'discarded';
  const until = new Date(l.until).getTime();
  if (until < now()) return 'over';
  if (dayKey(until) === dayKey(now())) return 'today';
  return 'ok';
}
function untilText(l) {
  const st = labelStatus(l);
  if (st === 'used') return 'verbraucht';
  if (st === 'discarded') return 'entsorgt';
  if (st === 'over') return 'abgelaufen';
  if (st === 'today') return 'heute ' + fmtTime(l.until);
  return fmtShort(l.until) + ' ' + fmtTime(l.until);
}
const UNTIL_CLASS = { ok: 'u-ok', today: 'u-due', over: 'u-over', used: 'u-done', discarded: 'u-done' };
const STATUS_TAG = {
  ok: ['Gültig', 'good'], today: ['Heute fällig', 'warn'], over: ['Abgelaufen', 'bad'], used: ['Verbraucht', ''], discarded: ['Entsorgt', '']
};
function sinceText(until) {
  const u = new Date(until).getTime();
  if (dayKey(u) === dayKey(now())) return 'seit ' + fmtTime(u);
  if (dayKey(u) === dayKey(now() - 864e5)) return 'seit gestern';
  return 'seit ' + fmtShort(u);
}
function dueLists() {
  const rows = app.state.openLabels.slice().sort((a, b) => a.until.localeCompare(b.until));
  return { over: rows.filter(l => labelStatus(l) === 'over'), today: rows.filter(l => labelStatus(l) === 'today') };
}
function tempSummary() {
  const today = dayKey(now());
  const byDevice = {};
  app.state.temps.forEach(t => { if (dayKey(t.at) === today) byDevice[t.deviceId] = t; });
  const devices = app.state.devices.filter(d => d.active);
  return { devices, byDevice, done: devices.filter(d => byDevice[d.id]).length };
}
function productProblem(p) {
  if (!Object.values(p.shelf).some(Boolean)) return 'Haltbarkeit fehlt';
  if (!p.allergensChecked) return 'Allergene fehlen';
  return '';
}

// --- Shared pieces --------------------------------------------------------
function clockText() {
  return fmtDay(now()) + ' · ' + fmtTime(now());
}
function who() {
  const me = app.state.me;
  return '<span class="who"><span class="avatar">' + initial(me.name) + '</span>' + esc(me.name) + (ROLE[me.role] ? ' · ' + ROLE[me.role] : '') + '</span>';
}
function topbar(opts) {
  return '<header class="topbar' + (opts.dark ? ' dark' : '') + '"><div class="left">'
    + (opts.back ? '<a class="icon-btn" href="' + esc(opts.back) + '" aria-label="Zurück">' + ICON.back + '</a>' : '')
    + (opts.crumb ? '<p class="crumb">' + esc(opts.crumb) + ' /</p>' : '')
    + '<p class="brand">' + esc(opts.title) + '</p>' + (app.state && app.state.mode === 'test' ? '<span class="test-badge" title="' + esc(tx('Testbetrieb: Etiketten und Nachweise sind nicht gültig.')) + '">TEST</span>' : '') + '</div>'
    + '<div class="right">' + (opts.dark ? '' : '<p class="clock" data-clock>' + esc(clockText()) + '</p>') + who() + (opts.right || '') + '</div></header>';
}

// --- Views ----------------------------------------------------------------
function viewLogin() {
  const staff = app.staff;
  if (LOCAL && !window.HaccpLocal.ready()) return viewSetup();
  return '<div class="login"><div class="login-side">'
    + (LOCAL ? '<button class="icon-btn corner-gear" data-a="openAdmin" aria-label="Verwaltung" title="Verwaltung">' + ICON.gear + '</button>' : '')
    + '<div><p class="place">' + esc([app.brand, app.site && app.site.name].filter(Boolean).join(' · ')) + '</p><h1>HACCP-Etiketten</h1></div>'
    + '<div><p class="big-time" data-time>' + esc(fmtTime(now())) + '</p><p class="big-date" data-date>' + esc(fmtDateLong(now())) + '</p></div></div>'
    + '<div class="login-main">' + updateBannerHtml() + boardHtml()
    + '<button class="order-open" data-a="openOrder">' + ICON.print + '<span>Bestellung drucken<small>Etiketten für Foodora, Wolt, Lieferando, Abholung</small></span></button>'
    + '<h2 class="title">Wer bereitet vor?</h2>'
    + (app.loginError ? '<div class="notice err">' + esc(app.loginError) + ' <button class="btn" data-a="retryStaff">Erneut versuchen</button></div>' : '')
    + (staff && !staff.length && !app.loginError ? '<div class="notice">Noch keine Namen. Die Leitung legt sie unter „Verwaltung“ → Personal an.</div>' : '')
    + '<div class="people">' + (staff || []).map(p => '<button class="person" data-a="login" data-id="' + esc(p.id) + '"><span class="avatar">' + initial(p.name) + '</span>' + esc(p.name) + '</button>').join('') + '</div>'
    + '</div></div>';
}

// The three counters of the station screen, on the name screen too: open work shows before anyone logs in.
function boardHtml() {
  const b = app.board;
  if (!b) return '';
  const dueN = b.over + b.today;
  const tOpen = b.temps.total - b.temps.done;
  const cOpen = b.clean.total - b.clean.done;
  return '<div class="tiles board">'
    + '<div class="tile' + (dueN ? ' alert' : '') + '"><div><strong>Heute fällig</strong><span class="sub">' + esc(dueN ? b.over + ' abgelaufen · ' + b.today + (b.today === 1 ? ' läuft' : ' laufen') + ' heute ab' : 'Nichts fällig') + '</span></div>'
    + (dueN ? '<span class="badge-num">' + dueN + '</span>' : '<span class="ratio">0</span>') + '</div>'
    + '<div class="tile' + (tOpen ? ' alert' : '') + '"><div><strong>Temperaturkontrolle</strong><span class="sub">' + esc(!b.temps.total ? 'Keine Geräte' : tOpen ? tOpen + (tOpen === 1 ? ' Gerät' : ' Geräte') + ' noch offen' : 'Alle Geräte erledigt') + '</span></div>'
    + '<span class="ratio">' + b.temps.done + '/' + b.temps.total + '</span></div>'
    + '<div class="tile' + (cOpen ? ' alert' : '') + '"><div><strong>Reinigung</strong><span class="sub">' + esc(!b.clean.total ? 'Keine Aufgaben' : cOpen ? cOpen + (cOpen === 1 ? ' Aufgabe' : ' Aufgaben') + ' offen' : 'Alles erledigt') + '</span></div>'
    + '<span class="ratio">' + b.clean.done + '/' + b.clean.total + '</span></div></div>';
}

function viewStation() {
  const due = dueLists();
  const dueN = due.over.length + due.today.length;
  const t = tempSummary();
  const open = t.devices.length - t.done;
  const dueSub = dueN ? due.over.length + ' abgelaufen · ' + due.today.length + (due.today.length === 1 ? ' läuft' : ' laufen') + ' heute ab' : 'Nichts fällig';
  const c = cleanSummary();
  const stationCard = (id, dark) => '<a class="station' + (dark ? ' dark' : '') + '" href="#/produkte/' + id + '">' + ICON[id]
    + '<div><strong>' + esc(STATION[id].label) + '</strong><span>' + esc(STATION[id].sub) + '</span></div></a>';
  return topbar({
    title: 'HACCP-Etiketten',
    right: '<a class="btn ghost" href="#/kontrolle">' + ICON.shield + 'Kontrolle</a><a class="btn ghost" href="#/protokoll">' + ICON.list + 'Protokoll</a>'
      + '<button class="btn ghost" data-a="openAdmin">' + ICON.gear + 'Admin</button>'
      + '<button class="btn ghost" data-a="logout" title="' + esc(tx('Ohne Eingabe wird automatisch abgemeldet.')) + '">Abmelden <span class="idle-left" data-idle>' + idleLeft() + '</span></button>'
  }) + '<main class="page">' + trainingBanner() + '<h1 class="title">Station wählen</h1>'
    + '<div class="stations">' + stationCard('pizza', true) + stationCard('pasta', false) + '</div>'
    + '<div class="tiles"><a class="tile' + (dueN ? ' alert' : '') + '" href="#/faellig"><div><strong>Heute fällig</strong><span class="sub">' + esc(dueSub) + '</span></div>'
    + (dueN ? '<span class="badge-num">' + dueN + '</span>' : '') + '</a>'
    + '<a class="tile" href="#/temperatur"><div><strong>Temperaturkontrolle</strong><span class="sub">' + (open ? open + (open === 1 ? ' Gerät' : ' Geräte') + ' noch offen' : 'Alle Geräte erledigt') + '</span></div>'
    + '<span class="ratio">' + t.done + '/' + t.devices.length + '</span></a>'
    + '<a class="tile" href="#/reinigung"><div><strong>Reinigung</strong><span class="sub">' + (c.total - c.done ? (c.total - c.done) + ((c.total - c.done) === 1 ? ' Aufgabe' : ' Aufgaben') + ' offen' : 'Alles erledigt') + '</span></div>'
    + '<span class="ratio">' + c.done + '/' + c.total + '</span></a></div></main>';
}

function viewTrainingGate(own) {
  const blocking = own.some(t => t.blocking);
  return topbar({ title: tx('Schulung offen'), right: '<button class="btn ghost" data-a="logout">' + tx('Abmelden') + '</button>' })
    + '<main class="page narrow"><h1 class="title">' + esc(tx('Hallo')) + ' <span translate="no">' + esc(app.state.me.name) + '</span></h1>'
    + '<p class="lead">' + esc(blocking ? tx('Die Frist ist abgelaufen. Bitte zuerst die Schulung lesen und unterschreiben, dann geht es weiter.')
      : tx('Bitte lies die folgende Schulung und unterschreibe sie. Du kannst sie bis zur Frist verschieben, danach ist sie Pflicht.')) + '</p>'
    + '<div class="training-todo">' + own.map(t => '<div class="training-todo-row' + (t.blocking ? ' alert' : '') + '"><div><strong translate="no">' + esc(t.title) + '</strong>'
      + '<span class="sub">' + esc(t.state === 'due' ? tx('abgelaufen') : tx('noch nicht unterschrieben')) + ' · '
      + esc(t.blocking ? tx('Pflicht ab sofort') : tx('spätestens bis') + ' ' + fmtFull(t.deadline)) + '</span></div>'
      + '<button class="btn primary" data-a="ownTraining" data-training="' + esc(t.id) + '">' + tx('Jetzt lesen') + '</button></div>').join('') + '</div>'
    + (blocking ? '' : '<div class="btn-row end"><button class="btn" data-a="laterTraining">' + tx('Später') + '</button></div>') + '</main>';
}
function trainingBanner() {
  const own = app.state.myTrainings || [];
  if (!own.length) return '';
  const first = own.slice().sort((a, b) => (a.deadline < b.deadline ? -1 : 1))[0];
  return '<div class="training-banner"><span>' + esc(tx('Offene Schulung')) + ': <strong translate="no">' + esc(own.map(t => t.title).join(', ')) + '</strong> · '
    + esc(tx('spätestens bis')) + ' ' + esc(fmtFull(first.deadline)) + '</span><button class="btn primary" data-a="ownTraining" data-training="' + esc(first.id) + '">' + tx('Jetzt lesen') + '</button></div>';
}

function viewProducts(station) {
  const all = app.state.products.filter(p => p.stations.includes(station)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const groups = app.state.lists.groups.filter(g => all.some(p => p.group === g));
  if (app.group !== 'Alle' && !groups.includes(app.group)) app.group = 'Alle';
  const shown = all.filter(p => app.group === 'Alle' || p.group === app.group);
  const pill = g => '<button class="pill' + (app.group === g ? ' on' : '') + '" data-a="group" data-g="' + esc(g) + '">' + esc(g) + '</button>';
  return topbar({ title: STATION[station].label, back: '#/station' })
    + '<main class="page"><div class="title-row"><h1 class="title">Produkt wählen</h1><div class="pills">' + ['Alle'].concat(groups).map(pill).join('') + '</div></div>'
    + '<div class="products"><button class="product quick-tile" data-a="openQuick" data-station="' + station + '"><span class="group">Frei eingeben oder suchen</span><span class="name">+ Freies Etikett</span></button>'
    + shown.map(p => {
      const problem = productProblem(p);
      return '<a class="product" href="#/drucken/' + station + '/' + esc(p.id) + '"><span class="group">' + esc(p.group) + '</span><span class="name">' + esc(p.name) + '</span>'
        + (problem ? '<span class="tag bad missing">' + esc(problem) + '</span>' : '') + '</a>';
    }).join('') + '</div></main>';
}

function ensurePrint(station, product) {
  if (!app.print || app.print.productId !== product.id || app.print.station !== station) {
    const first = app.state.lists.states.find(k => product.shelf[k]);
    app.print = { productId: product.id, station, state: first || null, qty: 1, opId: opId() };
  }
  return app.print;
}
// The preview is the printed label itself, at its configured size.
function previewHtml(p, d) {
  if (!d.state) return '<div class="label"><div class="label-head"><div class="label-name">' + esc(p.name) + '</div></div><div class="label-lines"><div>Keine Haltbarkeit festgelegt</div></div></div>';
  const t = now();
  return labelHtml({
    no: 'VORSCHAU', name: p.name, state: d.state, station: d.station, by: app.state.me.name,
    createdAt: t, until: addShelf(t, p.shelf[d.state]), allergens: p.allergens,
    allergensText: p.allergensChecked ? '' : 'nicht geprüft'
  });
}
function viewPrint(station, productId) {
  const p = productById(productId);
  if (!p || !p.stations.includes(station)) return viewNotFound('Produkt nicht gefunden.', '#/produkte/' + station);
  const d = ensurePrint(station, p);
  const shelf = d.state ? p.shelf[d.state] : null;
  const blocked = !shelf ? 'Für dieses Produkt ist noch keine Haltbarkeit festgelegt. Bitte im Admin-Bereich ergänzen.'
    : !p.allergensChecked ? 'Die Allergene dieses Produkts sind noch nicht geprüft. Bitte im Admin-Bereich bestätigen.' : '';
  const choice = k => {
    const s = p.shelf[k];
    const on = d.state === k;
    return '<button class="choice' + (on ? ' on' : '') + '" data-a="pickState" data-k="' + k + '"' + (s ? '' : ' disabled') + '>' + esc(STATE[k].label)
      + '<small>' + (s ? esc(s.value + (s.unit === 'h' ? ' Stunden' : s.value === 1 ? ' Tag' : ' Tage')) : 'nicht festgelegt') + '</small></button>';
  };
  return topbar({ title: p.name, crumb: STATION[station].label, back: '#/produkte/' + station })
    + '<main class="print-main"><div class="print-top"><div class="print-col">'
    + '<p class="eyebrow">Was wurde gemacht?</p><div class="choices">' + app.state.lists.states.map(choice).join('') + '</div>'
    + (blocked ? '<div class="notice err">' + esc(blocked) + '</div>' : '')
    + '</div><div class="print-col"><p class="eyebrow">Vorschau · ' + esc(app.state.settings.labelW + ' × ' + app.state.settings.labelH) + ' mm</p>'
    + '<div class="preview-frame" id="label-preview">' + previewHtml(p, d) + '</div>'
    + '<p class="hint">Datum und Verbrauchsdatum werden automatisch ausgefüllt.</p></div></div>'
    + '<div class="print-bar"><div class="print-col"><p class="eyebrow">Anzahl Etiketten</p><div class="stepper">'
    + '<button class="step" data-a="qty" data-d="-1" aria-label="Eins weniger">' + ICON.minus + '</button><p class="val">' + d.qty + '</p>'
    + '<button class="step" data-a="qty" data-d="1" aria-label="Eins mehr">' + ICON.plus + '</button></div></div>'
    + '<button class="print-btn" data-a="printLabel"' + (blocked ? ' disabled' : '') + '>' + ICON.print + esc(d.qty === 1 ? '1 Etikett drucken' : d.qty + ' Etiketten drucken') + '</button>'
    + '</div></main>';
}

// --- Free label -----------------------------------------------------------
function quickMatchesHtml() {
  const q = app.quick.name.trim().toLowerCase();
  if (!q) return '';
  const products = app.state.products.filter(p => p.active && p.stations.includes(app.quick.station) && p.name.toLowerCase().includes(q));
  const items = app.state.quickItems.filter(i => i.name.toLowerCase().includes(q));
  const rows = products.slice(0, 6).map(p => {
    const problem = productProblem(p);
    return '<a class="list-row" href="#/drucken/' + app.quick.station + '/' + esc(p.id) + '" data-a="closeModal"><div><p class="name">' + esc(p.name) + '</p><p class="sub">Produkt · ' + esc(p.group) + '</p></div>' + (problem ? '<span class="tag bad">' + esc(problem) + '</span>' : '') + '</a>';
  }).concat(items.slice(0, 6).map(i => '<button type="button" class="list-row" data-a="quickReuse" data-name="' + esc(i.name) + '"><div><p class="name">' + esc(i.name) + '</p><p class="sub">Frei · ' + esc(i.count) + '× · zuletzt ' + esc(fmtShort(i.lastAt)) + '</p></div><span class="tag">übernehmen</span></button>'));
  return rows.length ? '<div class="card quick-matches">' + rows.join('') + '</div>' : '';
}
function quickFormHtml() {
  const d = app.quick;
  const L = app.state.lists;
  return '<form class="product-form" data-form="quick" aria-labelledby="qf"><div class="modal-scroll form">'
    + '<div class="title-row"><h2 id="qf">Freies Etikett · ' + esc(STATION[d.station].label) + '</h2><button type="button" class="btn" data-a="closeModal">Abbrechen</button></div>'
    + '<div class="field"><label for="q-name">Name eingeben oder Produkt suchen</label><input id="q-name" name="name" maxlength="60" autocomplete="off" value="' + esc(d.name) + '"></div>'
    + '<div id="q-matches">' + quickMatchesHtml() + '</div>'
    + '<div class="field"><p class="lab">Was wurde gemacht?</p><div class="quick-states">' + L.states.map(k => '<button type="button" class="toggle' + (d.state === k ? ' on' : '') + '" data-a="quickState" data-k="' + k + '" aria-pressed="' + (d.state === k) + '">' + esc(STATE[k].label) + '</button>').join('') + '</div></div>'
    + '<div class="field"><label for="q-shelf">Haltbarkeit</label><div class="quick-shelf"><input id="q-shelf" name="value" type="number" min="1" value="' + esc(d.value) + '"><select name="unit" aria-label="Einheit"><option value="d"' + (d.unit === 'd' ? ' selected' : '') + '>Tage</option><option value="h"' + (d.unit === 'h' ? ' selected' : '') + '>Stunden</option></select></div></div>'
    + '<div class="field"><p class="lab">Allergene</p><div class="codes">' + L.allergens.map(c => '<button type="button" class="code' + (d.allergens.includes(c) ? ' on' : '') + '" data-a="quickAllergen" data-c="' + c + '" aria-pressed="' + d.allergens.includes(c) + '"><strong>' + c + '</strong>' + esc(ALLERGEN[c]) + '</button>').join('') + '</div>'
    + '<label class="check"><input type="checkbox" name="checked">Allergene geprüft (auch wenn keine enthalten sind)</label></div></div>'
    + '<div class="modal-foot quick-foot"><div class="stepper"><button type="button" class="step" data-a="quickQty" data-d="-1" aria-label="Eins weniger">' + ICON.minus + '</button><p class="val" id="q-qty">' + d.qty + '</p><button type="button" class="step" data-a="quickQty" data-d="1" aria-label="Eins mehr">' + ICON.plus + '</button></div>'
    + '<button class="print-btn" id="q-print">' + ICON.print + '<span>' + esc(printText(d.qty)) + '</span></button></div></form>';
}
// Order labels: provider, number or name, how many items. Opens from the name screen, no login needed.
const ORDER_KEY = 'haccp.order.provider';
function orderFormHtml() {
  const o = app.order;
  const p = ORDER_PROVIDERS.find(x => x.id === o.provider);
  return '<form data-form="order" class="stack tight order-form"><div class="title-row"><h2>Bestellung drucken</h2><button type="button" class="btn" data-a="closeModal">Abbrechen</button></div>'
    + '<div class="order-providers">' + ORDER_PROVIDERS.map(x => '<button type="button" class="toggle' + (x.id === o.provider ? ' on' : '') + '" data-a="orderProvider" data-k="' + x.id + '" aria-pressed="' + (x.id === o.provider) + '">' + esc(x.name) + '</button>').join('') + '</div>'
    + '<div class="field"><label for="o-ref">' + esc(p.field) + '</label><input id="o-ref" name="ref" class="order-input" required maxlength="30" autocomplete="off" spellcheck="false" value="' + esc(o.ref) + '"'
    + (p.numeric ? ' inputmode="numeric"' : ' autocapitalize="words"') + ' data-autofocus></div>'
    + '<div class="modal-foot quick-foot"><div class="stepper"><button type="button" class="step" data-a="orderQty" data-d="-1" aria-label="Eins weniger">' + ICON.minus + '</button><p class="val" id="o-qty">' + o.qty + '</p><button type="button" class="step" data-a="orderQty" data-d="1" aria-label="Eins mehr">' + ICON.plus + '</button></div>'
    + '<button class="print-btn" id="o-print">' + ICON.print + '<span>' + esc(printText(o.qty)) + '</span></button></div></form>';
}
function openOrder() {
  let provider = '';
  try { provider = localStorage.getItem(ORDER_KEY) || ''; } catch (e) { /* no storage: start with the first */ }
  if (!ORDER_PROVIDERS.some(x => x.id === provider)) provider = ORDER_PROVIDERS[0].id;
  app.order = { provider, ref: '', qty: 1 };
  openModal(orderFormHtml(), 'order-modal');
}
const printText = qty => (qty === 1 ? '1 Etikett drucken' : qty + ' Etiketten drucken');
function openQuick(station) {
  app.quick = { station, name: '', state: null, value: '', unit: 'd', allergens: [], qty: 1, opId: opId() };
  openModal(quickFormHtml(), 'wide');
  $('#q-name').focus();
}
function readQuickForm(f) {
  const d = app.quick;
  d.name = String(f.get('name') || '');
  d.value = String(f.get('value') || '').trim();
  d.unit = f.get('unit');
  d.checked = !!f.get('checked');
}

function logQuery() {
  const l = app.log;
  const q = new URLSearchParams();
  if (l.due) q.set('due', '1'); else if (l.days) q.set('days', l.days);
  if (l.station) q.set('station', l.station);
  if (l.state) q.set('state', l.state);
  if (l.q) q.set('q', l.q);
  return '/api/labels?' + q.toString();
}
async function loadLog() {
  const res = await call(logQuery());
  if (!res) return;
  app.log.rows = res.rows;
  if (routeName() === 'protokoll') renderLogParts();
}
function logTableHtml() {
  const rows = app.log.rows;
  if (!rows.length) return '<div class="empty">Keine Einträge für diese Auswahl.</div>';
  const sel = app.log.selected && app.log.selected.no;
  return '<div class="table-wrap"><table><thead><tr><th>Etikett</th><th>Produkt</th><th>Status</th><th>Erstellt</th><th>Bis</th><th class="col-by">Von</th></tr></thead><tbody>'
    + rows.map(l => '<tr class="row' + (l.no === sel ? ' sel' : '') + '" data-a="selectLabel" data-no="' + esc(l.no) + '">'
      + '<td><a class="link-btn" href="#/protokoll/' + esc(l.no) + '">#' + esc(l.no) + '</a></td><td class="strong">' + esc(l.name) + '</td><td>' + esc(STATE[l.state].label) + '</td>'
      + '<td>' + esc(fmtShort(l.createdAt) + ' ' + fmtTime(l.createdAt)) + '</td><td class="' + UNTIL_CLASS[labelStatus(l)] + '">' + esc(untilText(l)) + '</td><td class="col-by">' + esc(l.by) + '</td></tr>').join('')
    + '</tbody></table></div>';
}
function logDetailHtml() {
  const l = app.log.selected;
  if (!l) return '<p class="eyebrow">Details</p><p class="hint">Etikett scannen oder in der Liste antippen.</p>';
  const st = labelStatus(l);
  const tag = STATUS_TAG[st];
  const reprints = l.reprints.reduce((n, r) => n + r.qty, 0);
  return '<div class="detail-head"><p class="eyebrow">Etikett</p><p class="mono">#' + esc(l.no) + '</p></div><h2>' + esc(l.name) + '</h2>'
    + '<div><span class="tag ' + tag[1] + '">' + tag[0] + '</span></div><dl>'
    + '<dt>Status</dt><dd>' + esc(STATE[l.state].label) + '</dd><dt>Erstellt</dt><dd>' + esc(fmtFull(l.createdAt)) + '</dd>'
    + '<dt>Verbr. bis</dt><dd>' + esc(fmtFull(l.until)) + '</dd><dt>Von</dt><dd>' + esc(l.by) + '</dd><dt>Station</dt><dd>' + esc(STATION[l.station].label) + '</dd>'
    + '<dt>Etiketten</dt><dd>' + l.qty + ' Stück' + (reprints ? ' + ' + reprints + ' nachgedruckt' : '') + '</dd><dt>Quelle</dt><dd>' + esc(l.source || '–') + '</dd>'
    + '<dt>Allergene</dt><dd>' + esc(l.allergens.join(', ') || 'keine') + '</dd>'
    + (l.closed ? '<dt>Abschluss</dt><dd>' + esc(fmtFull(l.closed.at) + ' · ' + l.closed.by) + '</dd>' : '') + '</dl>'
    + '<div class="detail-actions"><button class="btn" data-a="reprint">Etikett erneut drucken</button>'
    + (l.closed ? '' : '<div class="grid2"><button class="btn dark" data-a="closeSelected" data-how="used">Verbraucht</button><button class="btn primary" data-a="closeSelected" data-how="discarded">Entsorgt</button></div>') + '</div>';
}
function renderLogParts() {
  const table = $('#log-table');
  const detail = $('#log-detail');
  if (table) table.innerHTML = logTableHtml();
  if (detail) {
    detail.innerHTML = logDetailHtml();
    detail.classList.toggle('none', !app.log.selected);
  }
}
function viewProtocol() {
  const l = app.log;
  const range = (days, text) => '<button class="pill' + (!l.due && l.days === days ? ' on' : '') + '" data-a="logDays" data-days="' + days + '">' + text + '</button>';
  const opt = (value, text, cur) => '<option value="' + esc(value) + '"' + (cur === value ? ' selected' : '') + '>' + esc(text) + '</option>';
  return topbar({ title: 'Protokoll', back: '#/station' })
    + '<main class="page"><div class="split fill"><section class="stack tight" aria-label="Einträge">'
    + '<div class="search-row"><button class="btn dark" data-a="scanDialog" data-title="Etikett scannen">' + ICON.scan + 'QR scannen</button>'
    + '<label class="sr" for="q">Produkt oder Etikett-Nr. suchen</label><input id="q" class="search scan-ok" type="search" autocomplete="off" placeholder="Produkt oder Etikett-Nr. suchen" value="' + esc(l.q) + '"></div>'
    + '<div class="pills">' + range(1, 'Heute') + range(7, '7 Tage') + range(0, 'Alle')
    + '<label class="sr" for="f-station">Station</label><select id="f-station" class="pill-select" data-filter="station">' + opt('', 'Alle Stationen', l.station) + Object.keys(STATION).map(k => opt(k, STATION[k].label, l.station)).join('') + '</select>'
    + '<label class="sr" for="f-state">Status</label><select id="f-state" class="pill-select" data-filter="state">' + opt('', 'Alle Status', l.state) + Object.keys(STATE).map(k => opt(k, STATE[k].label, l.state)).join('') + '</select>'
    + '<button class="pill alert' + (l.due ? ' on' : '') + '" data-a="logDue">Heute fällig / abgelaufen</button></div>'
    + '<div class="card table-card" id="log-table">' + logTableHtml() + '</div></section>'
    + '<aside class="card detail' + (l.selected ? '' : ' none') + '" id="log-detail" aria-label="Details">' + logDetailHtml() + '</aside></div></main>';
}

function viewDue() {
  const due = dueLists();
  const t = tempSummary();
  const row = (l, kind) => '<div class="due-row"><div class="main"><strong>' + esc(l.name) + '</strong> <em>· ' + esc(STATE[l.state].label) + '</em>'
    + '<p>' + esc(STATION[l.station].label) + ' · #' + esc(l.no) + ' · ' + esc(l.by) + '</p></div>'
    + '<p class="due-time ' + kind + '">' + esc(kind === 'over' ? sinceText(l.until) : 'bis ' + fmtTime(l.until)) + '</p>'
    + '<button class="btn" data-a="closeDue" data-no="' + esc(l.no) + '" data-how="used">Verbraucht</button>'
    + '<button class="btn primary" data-a="closeDue" data-no="' + esc(l.no) + '" data-how="discarded">Entsorgt</button></div>';
  const group = (title, kind, rows) => rows.length ? '<div class="due-head ' + kind + '">' + title + '</div>' + rows.map(l => row(l, kind)).join('') : '';
  return topbar({ title: 'Heute fällig', back: '#/station' }) + '<main class="page"><div class="due-sum">'
    + '<div class="due-box red"><span>Abgelaufen</span><span class="n">' + due.over.length + '</span></div>'
    + '<div class="due-box amber"><span>Läuft heute ab</span><span class="n">' + due.today.length + '</span></div>'
    + '<a class="due-box" href="#/temperatur"><span>Temperaturkontrolle<small>' + (t.done === t.devices.length ? 'erledigt' : t.done ? 'noch offen' : 'noch nicht gemacht') + '</small></span><span class="n">' + t.done + '/' + t.devices.length + '</span></a></div>'
    + '<div class="card due-list">' + (due.over.length + due.today.length ? group('Abgelaufen', 'over', due.over) + group('Läuft heute ab', 'today', due.today) : '<div class="empty">Heute ist nichts fällig.</div>') + '</div></main>';
}

function pickDevice(id) {
  if (app.temp.deviceId !== id) app.temp = { deviceId: id, value: '', action: '', opId: opId() };
}
function parseTemp(v) {
  const t = String(v).trim().replace(',', '.').replace('−', '-');
  if (t === '' || t === '-') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function tempStatusHtml(device) {
  const v = parseTemp(app.temp.value);
  if (v == null) return '<p class="hint">Bitte den Messwert eingeben.</p>';
  const off = tempOff(device, v);
  if (!off) return '<div class="okay">Im Grenzwert – keine Maßnahme nötig</div>';
  return '<div class="alarm"><p>Grenzwert ' + (off === 'high' ? 'überschritten' : 'unterschritten') + ' – Maßnahme wählen</p><div class="choices">'
    + app.state.lists.tempActions.map(a => '<button class="choice' + (app.temp.action === a ? ' on' : '') + '" data-a="tempAction" data-v="' + esc(a) + '">' + esc(a) + '</button>').join('')
    + '</div></div>';
}
function tempCanSave(device) {
  const v = parseTemp(app.temp.value);
  return v != null && v >= -50 && v <= 60 && (!tempOff(device, v) || !!app.temp.action);
}
function syncTempPanel(device) {
  const v = parseTemp(app.temp.value);
  const field = $('.temp-field');
  if (field) field.classList.toggle('over', v != null && !!tempOff(device, v));
  const status = $('#temp-status');
  if (status) status.innerHTML = tempStatusHtml(device);
  const save = $('#temp-save');
  if (save) save.disabled = !tempCanSave(device);
}
function viewTemp() {
  const s = tempSummary();
  if (!s.devices.length) return topbar({ title: 'Temperaturkontrolle', back: '#/station', right: '<a class="btn ghost" href="#/temperatur/verlauf">' + ICON.list + 'Verlauf</a>' }) + '<main class="page"><div class="card empty">Noch keine Geräte angelegt.</div></main>';
  if (!s.devices.some(d => d.id === app.temp.deviceId)) {
    const next = s.devices.find(d => !s.byDevice[d.id]) || s.devices[0];
    pickDevice(next.id);
  }
  const device = s.devices.find(d => d.id === app.temp.deviceId);
  const history = app.state.temps.filter(t => t.deviceId === device.id).slice(-5).reverse();
  const v = parseTemp(app.temp.value);
  const card = d => {
    const t = s.byDevice[d.id];
    const off = t && (t.over || t.under);
    return '<button class="device' + (d.id === device.id ? ' sel' : '') + '" data-a="pickDevice" data-id="' + esc(d.id) + '"><div><p class="name">' + esc(d.name) + '</p>'
      + '<p class="sub">' + esc(fmtLimit(d)) + ' · ' + (t ? esc(fmtTime(t.at) + ' · ' + t.by) : 'noch offen') + '</p></div>'
      + (t ? '<div class="right"><p class="value' + (off ? ' over' : '') + '">' + esc(fmtC(t.value)) + '</p><span class="tag ' + (off ? 'bad' : 'good') + '">' + (t.over ? 'zu warm' : t.under ? 'zu kalt' : 'OK') + '</span></div>' : '<div class="right"><span class="tag">offen</span></div>') + '</button>';
  };
  return topbar({ title: 'Temperaturkontrolle', back: '#/station', right: '<a class="btn ghost" href="#/temperatur/verlauf">' + ICON.list + 'Verlauf</a>' }) + '<main class="page"><div class="temp-layout">'
    + '<section class="stack tight temp-list" aria-label="Geräte"><div class="title-row"><h1 class="title">Heute</h1><p class="hint">' + s.done + ' von ' + s.devices.length + ' erledigt</p></div>'
    + s.devices.map(card).join('')
    + '<div class="notice">' + ICON.scan + '<p>QR-Code am Gerät scannen öffnet direkt die Eingabe.</p></div></section>'
    + '<section class="card temp-panel" aria-labelledby="geraet"><div><h2 id="geraet">' + esc(device.name) + '</h2><p class="hint">Grenzwert lt. HACCP-Plan: ' + esc(fmtLimit(device)) + '</p></div>'
    + '<div class="temp-scroll"><div class="temp-entry"><button class="step" data-a="tempStep" data-d="-0.5" aria-label="0,5 Grad weniger">' + ICON.minus + '</button>'
    + '<div class="temp-field' + (v != null && tempOff(device, v) ? ' over' : '') + '"><label class="sr" for="temp-value">Temperatur in Grad Celsius</label><input id="temp-value" inputmode="decimal" autocomplete="off" placeholder="–" value="' + esc(app.temp.value) + '"><span>°C</span></div>'
    + '<button class="step" data-a="tempStep" data-d="0.5" aria-label="0,5 Grad mehr">' + ICON.plus + '</button></div>'
    + '<div id="temp-status">' + tempStatusHtml(device) + '</div>'
    + (history.length ? '<div class="history"><p class="eyebrow">Letzte Messungen</p><ul>' + history.map(t => '<li><span>' + esc(fmtFull(t.at) + ' · ' + t.by) + '</span><span>' + esc(fmtC(t.value)) + (t.action ? ' · ' + esc(t.action) : '') + '</span></li>').join('') + '</ul></div>' : '')
    + '</div><button class="save-btn" id="temp-save" data-a="saveTemp"' + (tempCanSave(device) ? '' : ' disabled') + '>Messung speichern</button>'
    + '</section></div></main>';
}

// --- Cleaning ---------------------------------------------------------------
// The day, the week from Monday, or the month a moment falls in; matches the server.
function periodStartC(t, freq) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  if (freq === 'weekly') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (freq === 'monthly') d.setDate(1);
  return d.getTime();
}
function taskDone(task) {
  const last = app.state.cleanLast[task.id];
  return task.freq !== 'use' && !!last && new Date(last.at).getTime() >= periodStartC(now(), task.freq);
}
function cleanSummary() {
  const tasks = app.state.tasks.filter(t => t.active && t.freq !== 'use');
  return { total: tasks.length, done: tasks.filter(taskDone).length };
}
function viewClean() {
  const areas = app.state.areas.filter(a => a.active);
  const right = '<a class="btn ghost" href="#/reinigung/verlauf">' + ICON.list + 'Verlauf</a>';
  if (!areas.length) return topbar({ title: 'Reinigung', back: '#/station', right }) + '<main class="page"><div class="card empty">Noch keine Bereiche angelegt. Bitte im Admin-Bereich unter „Reinigung“ anlegen.</div></main>';
  const tasksOf = id => app.state.tasks.filter(t => t.active && t.areaId === id);
  const openOf = id => tasksOf(id).filter(t => t.freq !== 'use' && !taskDone(t)).length;
  if (!areas.some(a => a.id === app.clean.areaId)) app.clean.areaId = (areas.find(a => openOf(a.id)) || areas[0]).id;
  const area = areas.find(a => a.id === app.clean.areaId);
  const card = a => {
    const open = openOf(a.id);
    return '<button class="device' + (a.id === area.id ? ' sel' : '') + '" data-a="pickArea" data-id="' + esc(a.id) + '"><div><p class="name">' + esc(a.name) + '</p><p class="sub">' + tasksOf(a.id).length + ' Aufgaben</p></div>'
      + '<div class="right"><span class="tag ' + (open ? 'warn' : 'good') + '">' + (open ? open + ' offen' : 'erledigt') + '</span></div></button>';
  };
  const row = t => {
    const last = app.state.cleanLast[t.id];
    const done = taskDone(t);
    return '<div class="clean-row">' + (t.photo ? '<button class="photo-btn" data-a="taskPhoto" data-id="' + esc(t.id) + '" aria-label="Foto ansehen" title="Foto ansehen">' + ICON.photo + '</button>' : '') + '<div class="main"><p class="name">' + esc(t.name) + '</p><p class="sub">' + esc(FREQ[t.freq])
      + (last ? ' · zuletzt ' + esc(fmtShort(last.at) + ' ' + fmtTime(last.at) + ' · ' + last.by) : ' · noch nie') + '</p></div>'
      + (done ? '<span class="tag good">erledigt</span>' : '<button class="btn primary" data-a="cleanDone" data-id="' + esc(t.id) + '">Erledigt</button>') + '</div>';
  };
  const tasks = tasksOf(area.id);
  return topbar({ title: 'Reinigung', back: '#/station', right }) + '<main class="page"><div class="temp-layout">'
    + '<section class="stack tight temp-list" aria-label="Bereiche"><h1 class="title">Bereiche</h1>' + areas.map(card).join('')
    + '<div class="notice">' + ICON.scan + '<p>QR-Code am Bereich scannen öffnet direkt die Liste.</p></div></section>'
    + '<section class="card temp-panel" aria-labelledby="bereich"><div><h2 id="bereich">' + esc(area.name) + '</h2><p class="hint">Was erledigt ist, mit „Erledigt“ bestätigen. Das wird mit Ihrem Namen protokolliert.</p></div>'
    + '<div class="temp-scroll clean-list">' + (tasks.length ? tasks.map(row).join('') : '<p class="hint">Für diesen Bereich sind noch keine Aufgaben angelegt.</p>') + '</div></section></div></main>';
}

function clogPeriod() {
  const l = app.clog;
  if (l.range) return { from: dayKey(now() - (l.range - 1) * 864e5), to: dayKey(now()) };
  return { from: l.from, to: l.to };
}
async function loadCleanLog() {
  const q = new URLSearchParams(clogPeriod());
  if (app.clog.area) q.set('area', app.clog.area);
  const res = await call('/api/cleanings?' + q.toString());
  if (!res) return;
  Object.assign(app.clog, { rows: res.rows, missed: res.missed, total: res.total });
  const table = $('#clog-table');
  const count = $('#clog-count');
  if (table) table.innerHTML = clogTableHtml();
  if (count) count.innerHTML = clogCountHtml();
}
function periodText(m) {
  if (m.freq === 'daily') return fmtDay(m.from);
  if (m.freq === 'monthly') return new Date(m.from).toLocaleDateString('de-AT', dateOpt({ month: '2-digit', year: 'numeric' }));
  return fmtShort(m.from) + '–' + fmtShort(new Date(m.to).getTime() - 864e5);
}
// Done records and missed periods in one list, newest first.
function clogEntries() {
  const done = app.clog.rows.map(c => ({ sort: c.at, when: fmtFull(c.at), area: c.areaName, task: c.taskName, freq: c.freq, missed: false, by: c.by }));
  const missed = app.clog.missed.map(m => ({ sort: m.to, when: periodText(m), area: m.areaName, task: m.taskName, freq: m.freq, missed: true, by: '' }));
  return done.concat(missed).sort((a, b) => b.sort.localeCompare(a.sort));
}
function clogCountHtml() {
  const { total, missed, rows } = app.clog;
  return total + ' erledigt · ' + missed.length + ' versäumt'
    + (total > rows.length ? ' · angezeigt und exportiert werden die neuesten ' + rows.length + '. Bitte Zeitraum verkleinern.' : '');
}
function clogTableHtml() {
  const list = clogEntries();
  if (!list.length) return '<div class="empty">Keine Einträge in diesem Zeitraum.</div>';
  return '<div class="table-wrap"><table><thead><tr><th>Zeit</th><th>Bereich</th><th>Aufgabe</th><th>Häufigkeit</th><th>Status</th><th class="col-by">Von</th></tr></thead><tbody>'
    + list.map(e => '<tr class="' + (e.missed ? 'off' : '') + '"><td>' + esc(e.when) + '</td><td class="strong">' + esc(e.area) + '</td><td>' + esc(e.task) + '</td><td>' + esc(FREQ[e.freq]) + '</td>'
      + '<td>' + (e.missed ? '<span class="tag bad">nicht erledigt</span>' : '<span class="tag good">erledigt</span>') + '</td><td class="col-by">' + esc(e.by || '–') + '</td></tr>').join('')
    + '</tbody></table></div>';
}
function viewCleanLog() {
  const l = app.clog;
  const period = clogPeriod();
  const pill = (n, label) => '<button class="pill' + (l.range === n ? ' on' : '') + '" data-a="clogRange" data-n="' + n + '">' + label + '</button>';
  const areas = '<label class="sr" for="c-area">Bereich</label><select id="c-area" class="pill-select" data-cfilter="area"><option value="">Alle Bereiche</option>'
    + app.state.areas.map(a => '<option value="' + esc(a.id) + '"' + (l.area === a.id ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('') + '</select>';
  const dates = l.range ? '' : '<label class="sr" for="c-from">Von</label><input id="c-from" class="pill-select" type="date" data-cfilter="from" value="' + esc(period.from) + '">'
    + '<label class="sr" for="c-to">Bis</label><input id="c-to" class="pill-select" type="date" data-cfilter="to" value="' + esc(period.to) + '">';
  return topbar({ title: 'Reinigungs-Verlauf', back: '#/reinigung' })
    + '<main class="page"><div class="pills tlog-filters">' + pill(1, 'Heute') + pill(7, '7 Tage') + pill(30, '30 Tage') + pill(0, 'Zeitraum') + dates + areas
    + (window.HaccpNative ? '' : '<button class="btn dark tlog-export" data-a="clogExport">CSV exportieren</button>') + '</div>'
    + '<p class="hint" id="clog-count">' + clogCountHtml() + '</p>'
    + '<div class="card table-card" id="clog-table">' + clogTableHtml() + '</div></main>';
}
function csvText(v) {
  const s = String(v == null ? '' : v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[";\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}
function clogCsv() {
  const head = ['Zeit', 'Bereich', 'Aufgabe', 'Häufigkeit', 'Status', 'Von'];
  const lines = clogEntries().map(e => [e.when, e.area, e.task, FREQ[e.freq], e.missed ? 'nicht erledigt' : 'erledigt', e.by].map(csvText).join(';'));
  return '\uFEFF' + [head.join(';')].concat(lines).join('\r\n') + '\r\n';
}
function downloadCsv(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// --- Temperature history ---------------------------------------------------
const tempStatus = t => (t.over ? 'zu warm' : t.under ? 'zu kalt' : 'OK');
function tlogPeriod() {
  const l = app.tlog;
  if (l.range) return { from: dayKey(now() - (l.range - 1) * 864e5), to: dayKey(now()) };
  return { from: l.from, to: l.to };
}
async function loadTempLog() {
  const period = tlogPeriod();
  const q = new URLSearchParams(period);
  if (app.tlog.device) q.set('device', app.tlog.device);
  const res = await call('/api/temps?' + q.toString());
  if (!res) return;
  app.tlog.rows = res.rows;
  app.tlog.total = res.total;
  const table = $('#tlog-table');
  const count = $('#tlog-count');
  if (table) table.innerHTML = tlogTableHtml();
  if (count) count.innerHTML = tlogCountHtml();
}
function tlogCountHtml() {
  const { rows, total } = app.tlog;
  const off = rows.filter(t => t.over || t.under).length;
  return total + (total === 1 ? ' Messung' : ' Messungen') + ' · ' + off + (off === 1 ? ' Abweichung' : ' Abweichungen')
    + (total > rows.length ? ' · angezeigt und exportiert werden die neuesten ' + rows.length + '. Bitte Zeitraum verkleinern.' : '');
}
function tlogTableHtml() {
  const rows = app.tlog.rows;
  if (!rows.length) return '<div class="empty">Keine Messungen in diesem Zeitraum.</div>';
  return '<div class="table-wrap"><table><thead><tr><th>Zeit</th><th>Gerät</th><th>Messwert</th><th>Grenzwert</th><th>Status</th><th>Maßnahme</th><th class="col-by">Von</th></tr></thead><tbody>'
    + rows.map(t => '<tr class="' + (t.over || t.under ? 'off' : '') + '"><td>' + esc(fmtFull(t.at)) + '</td><td class="strong">' + esc(t.deviceName) + '</td><td class="strong">' + esc(fmtC(t.value)) + '</td>'
      + '<td>' + esc(fmtLimit(t)) + '</td><td>' + (t.over || t.under ? '<span class="tag bad">' + tempStatus(t) + '</span>' : '<span class="tag good">OK</span>') + '</td><td>' + esc(t.action || '–') + '</td><td class="col-by">' + esc(t.by) + '</td></tr>').join('')
    + '</tbody></table></div>';
}
function viewTempLog() {
  const l = app.tlog;
  const period = tlogPeriod();
  const pill = (n, text) => '<button class="pill' + (l.range === n ? ' on' : '') + '" data-a="tlogRange" data-n="' + n + '">' + text + '</button>';
  const devices = '<label class="sr" for="t-device">Gerät</label><select id="t-device" class="pill-select" data-tfilter="device"><option value="">Alle Geräte</option>'
    + app.state.devices.map(d => '<option value="' + esc(d.id) + '"' + (l.device === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') + '</select>';
  const dates = l.range ? '' : '<label class="sr" for="t-from">Von</label><input id="t-from" class="pill-select" type="date" data-tfilter="from" value="' + esc(period.from) + '">'
    + '<label class="sr" for="t-to">Bis</label><input id="t-to" class="pill-select" type="date" data-tfilter="to" value="' + esc(period.to) + '">';
  return topbar({ title: 'Temperatur-Verlauf', back: '#/temperatur' })
    + '<main class="page"><div class="pills tlog-filters">' + pill(1, 'Heute') + pill(7, '7 Tage') + pill(30, '30 Tage') + pill(0, 'Zeitraum') + dates + devices
    + (window.HaccpNative ? '' : '<button class="btn dark tlog-export" data-a="tlogExport">CSV exportieren</button>') + '</div>'
    + '<p class="hint" id="tlog-count">' + tlogCountHtml() + '</p>'
    + '<div class="card table-card" id="tlog-table">' + tlogTableHtml() + '</div></main>';
}
// The export is a blob download, which the Android shell's WebView cannot save, so the shell has no button.
// Semicolons, BOM and decimal commas open cleanly in a German-language Excel.
function tlogCsv() {
  const text = v => {
    const s = String(v == null ? '' : v);
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return /[";\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
  };
  const num = v => (v == null ? '' : String(v).replace('.', ','));
  const head = ['Datum', 'Uhrzeit', 'Gerät', 'Messwert °C', 'Untergrenze °C', 'Obergrenze °C', 'Status', 'Maßnahme', 'Von'];
  const lines = app.tlog.rows.map(t => [text(fmtDay(t.at)), text(fmtTime(t.at)), text(t.deviceName), num(t.value), num(t.minC), num(t.maxC), text(tempStatus(t)), text(t.action), text(t.by)].join(';'));
  return '\uFEFF' + [head.join(';')].concat(lines).join('\r\n') + '\r\n';
}

// --- Kontrolle: one report with everything an inspector may ask for -------
// On screen by chapter; "Als PDF speichern" prints all chapters on A4, where the
// Android print dialog offers "Save as PDF" without internet.
const REP_CHAPTERS = HaccpReport.CHAPTERS;
function repPeriod() {
  const r = app.rep;
  if (r.range === 'month') return { from: dayKey(now()).slice(0, 8) + '01', to: dayKey(now()) };
  if (r.range) return { from: dayKey(now() - (r.range - 1) * 864e5), to: dayKey(now()) };
  return { from: r.from, to: r.to };
}
async function loadReport() {
  const p = repPeriod();
  if (!p.from || !p.to) return;
  const res = await call('/api/report?' + new URLSearchParams(p).toString());
  app.rep.data = res || null;
  const body = $('#rep-body');
  if (body) body.innerHTML = repChapterHtml(app.rep.chapter);
  const head = $('#rep-head');
  if (head) head.innerHTML = repHeadHtml();
}
const repChapterHtml = id => HaccpReport.chapterHtml(app.rep.data, id);
const repHeadHtml = () => HaccpReport.headHtml(app.rep.data);
function viewReport() {
  const r = app.rep;
  const period = repPeriod();
  const pill = (n, text) => '<button class="pill' + (r.range === n ? ' on' : '') + '" data-a="repRange" data-n="' + n + '">' + text + '</button>';
  const dates = r.range ? '' : '<label class="sr" for="r-from">Von</label><input id="r-from" class="pill-select" type="date" data-rfilter="from" value="' + esc(period.from) + '">'
    + '<label class="sr" for="r-to">Bis</label><input id="r-to" class="pill-select" type="date" data-rfilter="to" value="' + esc(period.to) + '">';
  return topbar({ title: 'Kontrolle', back: '#/station', right: '<button class="btn primary" data-a="printReport">Als PDF speichern</button>' })
    + '<main class="page"><div class="pills">' + pill(1, 'Heute') + pill(7, '7 Tage') + pill(30, '30 Tage') + pill('month', 'Dieser Monat') + pill(0, 'Zeitraum') + dates + '</div>'
    + '<div id="rep-head">' + repHeadHtml() + '</div>'
    + '<div class="rep-layout"><nav class="rep-nav" aria-label="Kapitel">' + REP_CHAPTERS.map(c => '<button class="list-row' + (r.chapter === c[0] ? ' sel' : '') + '" data-a="repChapter" data-c="' + c[0] + '">' + c[1] + '</button>').join('') + '</nav>'
    + '<section class="card rep-body" id="rep-body">' + repChapterHtml(r.chapter) + '</section></div></main>';
}
function printReport() {
  const d = app.rep.data;
  if (!d) return;
  $('#print-root').innerHTML = '<div class="report-print"><h1>HACCP-Kontrollbericht</h1>' + repHeadHtml()
    + REP_CHAPTERS.map(c => '<section><h2>' + c[1] + '</h2>' + repChapterHtml(c[0]) + '</section>').join('') + '</div>';
  document.body.classList.add('printing', 'printing-report');
  // The page rule for labels would lay the report out 58 mm wide; A4 wins while it prints.
  const before = document.adoptedStyleSheets || [];
  const a4 = new CSSStyleSheet();
  a4.replaceSync('@page{size:A4;margin:12mm}');
  document.adoptedStyleSheets = before.concat(a4);
  const done = () => {
    document.adoptedStyleSheets = before;
    document.body.classList.remove('printing', 'printing-report');
    $('#print-root').innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

// Admin texts in English. Only what the admin screens show is translated; stored data stays as it is.
const EN = {
  'Produkte': 'Products', 'Personal': 'Staff', 'Freie Etiketten': 'Free labels', 'Kühlgeräte': 'Fridges', 'Etikett': 'Label',
  'Admin-Bereiche': 'Admin sections', 'Produktliste': 'Product list', 'Suchen': 'Search', 'Produkt suchen': 'Search product', '+ Neu': '+ New',
  'vollständig': 'complete', 'aktiv': 'active', 'inaktiv': 'inactive', 'Haltbarkeit fehlt': 'Shelf life missing', 'Allergene fehlen': 'Allergens missing',
  'Keine Produkte gefunden.': 'No products found.', 'Neues Produkt': 'New product', 'Name': 'Name', 'Kategorie': 'Category', 'Station': 'Station',
  'Lagerung': 'Storage', 'Bitte wählen': 'Please choose', 'Quelle der Haltbarkeit': 'Source of shelf life',
  'Haltbarkeit je Status (leer = dieser Status ist nicht möglich)': 'Shelf life per status (empty = this status is not possible)',
  'Geöffnet': 'Opened', 'Aufgetaut': 'Thawed', 'Eingefroren': 'Frozen', 'Zubereitet': 'Prepared',
  'lt. Hersteller': 'per manufacturer', 'nicht wieder einfrieren': 'do not refreeze', 'bei −18 °C': 'at −18 °C', 'Lagerung bis 3 °C': 'store at max. 3 °C',
  'Tage': 'days', 'Stunden': 'hours', 'Allergene': 'Allergens', 'Allergene geprüft (auch wenn keine enthalten sind)': 'Allergens checked (also when there are none)',
  'Glutenhaltiges Getreide': 'Cereals containing gluten', 'Krebstiere': 'Crustaceans', 'Eier': 'Eggs', 'Fisch': 'Fish', 'Erdnüsse': 'Peanuts',
  'Soja': 'Soy', 'Milch oder Laktose': 'Milk or lactose', 'Schalenfrüchte (Nüsse)': 'Tree nuts', 'Sellerie': 'Celery', 'Senf': 'Mustard',
  'Sesam': 'Sesame', 'Sulfite': 'Sulphites', 'Lupinen': 'Lupin', 'Weichtiere': 'Molluscs',
  'Deaktivieren': 'Deactivate', 'Aktivieren': 'Activate', 'Abbrechen': 'Cancel', 'Produkt speichern': 'Save product', 'Speichern': 'Save',
  'Neue Person': 'New person', 'Name auf Etikett und Protokoll': 'Name on label and log', 'Neues Gerät': 'New fridge',
  'Untergrenze °C (optional)': 'Lower limit °C (optional)', 'Obergrenze lt. HACCP-Plan, °C': 'Upper limit per HACCP plan, °C', 'QR-Code drucken': 'Print QR code',
  'Frei eingegebene Etiketten. „Als Produkt“ öffnet das Formular mit den letzten Werten; Quelle und Allergene bitte dort bestätigen.':
    'Labels typed in freely. "As product" opens the form with the latest values; please confirm the source and allergens there.',
  'zuletzt': 'last', 'Ausblenden': 'Hide', 'Als Produkt': 'As product', 'Noch keine freien Etiketten.': 'No free labels yet.',
  'Etikettgröße': 'Label size',
  'Muss zur Rolle im Drucker passen. Der Inhalt ist für 58 × 40 mm ausgelegt; bei kleineren Größen bitte einen Probedruck machen.':
    'Must match the roll in the printer. The content is laid out for 58 × 40 mm; for smaller sizes please make a test print.',
  'Android-App für das Tablet: ': 'Android app for the tablet: ', 'aktuelle Version herunterladen': 'download the current version',
  'Reinigung': 'Cleaning', 'Bereiche': 'Areas', 'Neuer Bereich': 'New area', 'Name des Bereichs': 'Area name', 'Aufgaben': 'Tasks', 'Aufgabe': 'Task',
  'Neue Aufgabe': 'New task', 'Foto': 'Photo', 'Foto ändern': 'Change photo', 'Kamera': 'Camera', 'Aufnehmen': 'Take photo', 'Aus Galerie': 'From gallery',
  'Foto entfernen': 'Remove photo', 'Foto gespeichert.': 'Photo saved.', 'Foto entfernt.': 'Photo removed.', 'Noch kein Foto.': 'No photo yet.', 'Lädt …': 'Loading …',
  'Zeigt dem Team, was bei dieser Aufgabe genau zu reinigen ist.': 'Shows the team what exactly to clean for this task.',
  'Kamera nicht verfügbar. Bitte „Aus Galerie“ nutzen.': 'Camera not available. Please use “From gallery”.', 'Häufigkeit': 'Frequency', 'Hinzufügen': 'Add', 'Noch keine Aufgaben.': 'No tasks yet.',
  'Täglich': 'Daily', 'Wöchentlich': 'Weekly', 'Monatlich': 'Monthly', 'Nach Gebrauch': 'After use',
  'Standorte': 'Sites', 'Zugänge': 'Access', 'Neuer Standort': 'New site', 'Kürzel auf Etiketten': 'Code on labels', 'dieses Tablet': 'this tablet',
  'Neue Notfall-PIN (leer = bleibt)': 'New emergency PIN (empty = keep)', 'Notfall-PIN (6–12 Ziffern)': 'Emergency PIN (6–12 digits)',
  'Die Notfall-PIN öffnet die Verwaltung dieses Standorts ohne Internet, mit den Standardrechten einer Leitung.':
    'The emergency PIN opens this site\'s administration without internet, with a manager\'s default rights.',
  'Neuer Zugang': 'New access', 'Google-Konto (E-Mail)': 'Google account (email)', 'Rolle': 'Role', 'Leitung eines Standorts': 'Site manager',
  'Zentrale (alle Rechte)': 'Head office (all rights)', 'Zentrale': 'Head office', 'Leitung': 'Manager', 'Rechte der Leitung': 'Manager rights',
  'Die Zentrale hat immer alle Rechte. Änderungen gelten auf dem Tablet ab der nächsten Aktion, auf anderen Tablets nach dem nächsten Abgleich.':
    'Head office always has all rights. Changes apply on this tablet from the next action, on other tablets after the next sync.',
  'Produkte bearbeiten': 'Edit products', 'Berichte': 'Reports', 'Schließen': 'Close',
  'Nur die Zentrale oder eine Leitung mit dem Recht „Produkte bearbeiten“ kann ändern.': 'Only head office or a manager with the right "Edit products" can make changes.',
  'Bildschirm': 'Screen', 'Dichte': 'density', 'Vorschau-Zoom': 'preview zoom', 'Breite in mm': 'Width in mm', 'Höhe in mm': 'Height in mm', 'Probedruck': 'Test print',
  'Bestellung drucken': 'Print order', 'Etiketten für Foodora, Wolt, Lieferando, Abholung': 'Labels for Foodora, Wolt, Lieferando, pickup', 'Bestellnummer': 'Order number', 'Nummer': 'Number', 'Abholung': 'Pickup'
};
// Languages: German is the source text; English lives here, the others in public/lang-*.js (window.HaccpLang).
const LANG_PACKS = Object.assign({ de: { name: 'Deutsch', locale: 'de-AT', dict: {}, rules: [] } }, (typeof window !== 'undefined' && window.HaccpLang) || {});
const langPack = l => LANG_PACKS[l || app.lang] || LANG_PACKS.de;
// The admin toggle switches between German and the person's own language (English if that is German).
const otherLang = () => { const own = app.state && app.state.me && app.state.me.lang; return own && own !== 'de' && LANG_PACKS[own] ? own : 'en'; };
const LANG_OPTIONS = () => Object.keys(LANG_PACKS).map(k => [k, LANG_PACKS[k].name]);
const tx = de => (app.lang !== 'de' && langPack().dict[de]) || de;
// The rest of the interface: station screens, messages from the server, the tablet set-up.
Object.assign(EN, {
  'Pizza-Station': 'Pizza station', 'Beläge, Käse, Saucen, Teig': 'Toppings, cheese, sauces, dough', 'Pasta-Station': 'Pasta station',
  'Saucen, frische Pasta, Ragù, Pesto': 'Sauces, fresh pasta, ragù, pesto', 'Alle': 'All', 'Admin': 'Admin', 'Fehler': 'Error',
  'Bitte neu anmelden.': 'Please log in again.', 'Keine Verbindung zum Server. Nichts wurde gespeichert.': 'No connection to the server. Nothing was saved.',
  'Automatisch abgemeldet.': 'Logged out automatically.', 'Bitte zuerst anmelden.': 'Please log in first.',
  'Scan-Taste am Gerät drücken und auf den Code zielen.': 'Press the scan key on the device and aim at the code.', 'Kamera benutzen': 'Use camera',
  'Code eingeben': 'Enter code', 'Öffnen': 'Open', 'Kamera nicht verfügbar. Bitte Scanner oder Eingabe nutzen.': 'Camera not available. Please use the scanner or type the code.',
  'Dieses Bild kann nicht geöffnet werden.': 'This image cannot be opened.', 'Verbraucht': 'Used up', 'Entsorgt': 'Discarded',
  'Etikett konnte nicht erstellt werden.': 'The label could not be created.', 'Wird gedruckt …': 'Printing …', 'Gedruckt.': 'Printed.',
  'Druck fehlgeschlagen': 'Printing failed', 'Das Etikett ist gespeichert und kann im Protokoll erneut gedruckt werden.': 'The label is saved and can be printed again from the log.',
  'Über Android drucken': 'Print via Android', 'Erneut versuchen': 'Try again', 'Gültig': 'Valid', 'Heute fällig': 'Due today', 'Abgelaufen': 'Expired',
  'seit gestern': 'since yesterday', 'Testbetrieb: Etiketten und Nachweise sind nicht gültig.': 'Test mode: labels and records are not valid.',
  'HACCP-Etiketten': 'HACCP labels', 'Wer bereitet vor?': 'Who is preparing?',
  'Noch keine Namen. Die Leitung legt sie unter „Verwaltung“ → Personal an.': 'No names yet. The manager adds them under “Admin” → Staff.',
  'abgelaufen': 'expired', 'läuft heute ab': 'expires today', 'Nichts fällig': 'Nothing due', 'Temperaturkontrolle': 'Temperature check',
  'Keine Geräte': 'No fridges', 'Alle Geräte erledigt': 'All fridges done', 'Keine Aufgaben': 'No tasks', 'Alles erledigt': 'All done',
  'Kontrolle': 'Inspection', 'Protokoll': 'Log', 'Ohne Eingabe wird automatisch abgemeldet.': 'Without input you are logged out automatically.',
  'Abmelden': 'Log out', 'Station wählen': 'Choose station', 'Produkt wählen': 'Choose product', 'Frei eingeben oder suchen': 'Type freely or search',
  '+ Freies Etikett': '+ Free label', 'Keine Haltbarkeit festgelegt': 'No shelf life set', 'VORSCHAU': 'PREVIEW', 'nicht geprüft': 'not checked',
  'Produkt nicht gefunden.': 'Product not found.',
  'Für dieses Produkt ist noch keine Haltbarkeit festgelegt. Bitte im Admin-Bereich ergänzen.': 'No shelf life is set for this product yet. Please add it in the admin area.',
  'Die Allergene dieses Produkts sind noch nicht geprüft. Bitte im Admin-Bereich bestätigen.': 'The allergens of this product are not checked yet. Please confirm them in the admin area.',
  'Tag': 'day', 'nicht festgelegt': 'not set', 'Was wurde gemacht?': 'What was done?', 'Vorschau': 'Preview',
  'Datum und Verbrauchsdatum werden automatisch ausgefüllt.': 'Date and use-by date are filled in automatically.', 'Anzahl Etiketten': 'Number of labels',
  '1 Etikett drucken': 'Print 1 label', 'Etiketten drucken': 'Print labels', 'Produkt': 'Product', 'Frei': 'Free', 'übernehmen': 'use',
  'Freies Etikett': 'Free label', 'Name eingeben oder Produkt suchen': 'Enter a name or search a product', 'Haltbarkeit': 'Shelf life',
  'Keine Einträge für diese Auswahl.': 'No entries for this selection.', 'Status': 'Status', 'Erstellt': 'Created', 'Bis': 'Until', 'Von': 'From',
  'Details': 'Details', 'Etikett scannen oder in der Liste antippen.': 'Scan a label or tap it in the list.', 'Verbr. bis': 'Use by', 'Verbrauchen bis': 'Use by',
  'Etiketten': 'Labels', 'Stück': 'pcs', 'Quelle': 'Source', 'Abschluss': 'Closed', 'Etikett erneut drucken': 'Print label again', 'QR scannen': 'Scan QR',
  'Produkt oder Etikett-Nr. suchen': 'Search product or label no.', 'Heute': 'Today', '7 Tage': '7 days', '30 Tage': '30 days', 'Alle Stationen': 'All stations',
  'Alle Status': 'All statuses', 'Heute fällig / abgelaufen': 'Due today / expired', 'Läuft heute ab': 'Expires today', 'noch nicht gemacht': 'not done yet',
  'Heute ist nichts fällig.': 'Nothing is due today.', 'Bitte den Messwert eingeben.': 'Please enter the reading.',
  'Im Grenzwert – keine Maßnahme nötig': 'Within the limit – no action needed', 'Grenzwert': 'Limit', 'überschritten': 'exceeded',
  'Grenzwert überschritten – Maßnahme wählen': 'Limit exceeded – choose an action', 'Grenzwert unterschritten – Maßnahme wählen': 'Below the limit – choose an action',
  '– Maßnahme wählen': '– choose an action', 'Verlauf': 'History', 'Noch keine Geräte angelegt.': 'No fridges set up yet.', 'zu warm': 'too warm',
  'zu kalt': 'too cold', 'OK': 'OK', 'QR-Code am Gerät scannen öffnet direkt die Eingabe.': 'Scanning the QR code on the fridge opens the entry directly.',
  'Grenzwert lt. HACCP-Plan:': 'Limit per HACCP plan:', 'Temperatur in Grad Celsius': 'Temperature in degrees Celsius', 'Letzte Messungen': 'Latest readings',
  'Messung speichern': 'Save reading', 'Noch keine Bereiche angelegt. Bitte im Admin-Bereich unter „Reinigung“ anlegen.': 'No areas set up yet. Please add them in the admin area under “Cleaning”.',
  'noch nie': 'never', 'Erledigt': 'Done', 'erledigt': 'done', 'QR-Code am Bereich scannen öffnet direkt die Liste.': 'Scanning the QR code of an area opens its list directly.',
  'Was erledigt ist, mit „Erledigt“ bestätigen. Das wird mit Ihrem Namen protokolliert.': 'Confirm what is done with “Done”. It is logged with your name.',
  'Für diesen Bereich sind noch keine Aufgaben angelegt.': 'No tasks are set up for this area yet.', 'versäumt': 'missed',
  'Keine Einträge in diesem Zeitraum.': 'No entries in this period.', 'Zeit': 'Time', 'Bereich': 'Area', 'nicht erledigt': 'not done', 'Alle Bereiche': 'All areas',
  'Reinigungs-Verlauf': 'Cleaning history', 'Zeitraum': 'Period', 'CSV exportieren': 'Export CSV', 'Messung': 'reading', 'Messungen': 'readings',
  'Abweichung': 'deviation', 'Abweichungen': 'deviations', 'Keine Messungen in diesem Zeitraum.': 'No readings in this period.', 'Messwert': 'Reading',
  'Maßnahme': 'Action', 'Alle Geräte': 'All fridges', 'Temperatur-Verlauf': 'Temperature history', 'Datum': 'Date', 'Uhrzeit': 'Time',
  'Messwert °C': 'Reading °C', 'Untergrenze °C': 'Lower limit °C', 'Obergrenze °C': 'Upper limit °C', 'Als PDF speichern': 'Save as PDF',
  'Dieser Monat': 'This month', 'HACCP-Kontrollbericht': 'HACCP inspection report', 'Abgleich': 'Sync', 'Drucker': 'Printer', 'Gerät': 'Fridge', 'Geräte': 'Fridges',
  'Tablet einrichten': 'Set up tablet',
  'Dieses Tablet gehört noch zu keinem Standort. In der Zentrale (Web) beim Standort „Tablet koppeln“ drücken und den Code hier eingeben.':
    'This tablet does not belong to a site yet. In the head office (web) press “Tablet koppeln” at the site and enter the code here.',
  'Kopplungscode': 'Pairing code', 'Wird gekoppelt …': 'Pairing …', 'Koppeln': 'Pair', 'Braucht einmal Internet. Danach funktioniert das Tablet auch offline.': 'Needs internet once. After that the tablet also works offline.',
  'Dieses Tablet wurde in der Zentrale entkoppelt. Bitte neu koppeln.': 'This tablet was unpaired in the head office. Please pair it again.',
  'Nicht mit der Zentrale gekoppelt.': 'Not paired with the head office.', 'Abgleich gestört': 'Sync problem',
  'Letzter Abgleich mit der Zentrale vor mehr als 24 Stunden.': 'Last sync with the head office more than 24 hours ago.', 'Koppeln fehlgeschlagen.': 'Pairing failed.',
  'Tablet gekoppelt.': 'Tablet paired.', 'Android-App für das Tablet:': 'Android app for the tablet:',
  'Die Etikettgröße wird in der Zentrale (Web) für alle Tablets eingestellt.': 'The label size is set in the head office (web) for all tablets.',
  'Netzwerk': 'Network', 'Abstand zwischen Etiketten (mm)': 'Gap between labels (mm)', 'Versatz (mm)': 'Offset (mm)', 'Druckdichte (0–15)': 'Print density (0–15)',
  'Um 180° drehen': 'Rotate by 180°', 'Entfernen': 'Remove', 'Status prüfen': 'Check status', 'Kein Drucker eingerichtet': 'No printer set up',
  'Ohne Drucker öffnet sich beim Drucken das Android-Druckfenster.': 'Without a printer, printing opens the Android print dialog.', 'Verwenden': 'Use',
  'Suche läuft …': 'Searching …', 'Noch nichts gesucht.': 'Nothing searched yet.', 'Drucker suchen': 'Search printers', 'Testdrucker': 'Test printer',
  'Oder IP-Adresse': 'Or IP address', 'Abgleich mit der Zentrale': 'Sync with the head office', 'Gekoppelt seit': 'Paired since', 'nicht gekoppelt': 'not paired',
  'Letzter Abgleich': 'Last sync', 'Jetzt abgleichen': 'Sync now', 'Neu koppeln': 'Pair again',
  'Code aus der Zentrale beim Standort „Tablet koppeln“. Die Einträge auf diesem Tablet bleiben erhalten.': 'Code from the head office, “Tablet koppeln” at the site. The entries on this tablet are kept.',
  'Verwaltung': 'Admin', 'Benutzername': 'Username', 'Passwort': 'Password', 'Anmelden': 'Log in', 'Mit Notfall-PIN öffnen': 'Open with emergency PIN',
  'Notfall-PIN des Standorts': 'Site emergency PIN', 'Mit PIN öffnen': 'Open with PIN', 'Zugang aus der Zentrale, funktioniert auch ohne Internet.': 'Account from the head office, also works without internet.',
  'Admin-Bereich': 'Admin area', 'Admin-PIN': 'Admin PIN', 'erneut drucken': 'print again', 'Daten bleiben wie auf dem Original. Der Nachdruck wird protokolliert.': 'The data stay as on the original. The reprint is logged.',
  'Drucken': 'Print', 'Keine Einträge zum Exportieren.': 'No entries to export.', 'Keine Messungen zum Exportieren.': 'No readings to export.',
  'Wird abgeglichen …': 'Syncing …', 'Abgeglichen, neue Daten aus der Zentrale.': 'Synced, new data from the head office.', 'Abgeglichen.': 'Synced.',
  'Verbinde …': 'Connecting …', 'Wird geprüft …': 'Checking …', 'Gespeichert.': 'Saved.', 'Sprache der Oberfläche': 'Interface language',
  'Knöpfe und Texte erscheinen in dieser Sprache. Produkte, Geräte, Aufgaben und Etiketten bleiben deutsch.': 'Buttons and texts appear in this language. Products, fridges, tasks and labels stay German.',
  'Schulungen': 'Trainings', 'Person': 'Person', 'alle': 'every', 'Monate': 'months', 'einmalig': 'once', 'fehlt': 'missing',
  'Noch keine Schulungen. Die Texte werden in der Zentrale (Web) unter „Schulungen“ angelegt.': 'No trainings yet. The texts are set up in the head office (web) under “Schulungen”.',
  'Feld antippen, um die Schulung für diese Person zu öffnen. Die Person liest den Text, bestätigt und unterschreibt mit dem Finger. Der Nachweis steht im Kontrollbericht.':
    'Tap a cell to open the training for this person. The person reads the text, confirms and signs with a finger. The record is in the inspection report.',
  'Für': 'For', 'Durchgeführt von': 'Conducted by', 'Ich habe die Schulung gelesen und verstanden.': 'I have read and understood the training.',
  'Unterschrift': 'Signature', 'Hier mit dem Finger unterschreiben': 'Sign here with your finger', 'Unterschrift löschen': 'Clear signature',
  'Unterschreiben und speichern': 'Sign and save', 'Schulung unterschrieben.': 'Training signed.',
  'Bitte bestätigen, dass die Schulung gelesen und verstanden wurde.': 'Please confirm that the training was read and understood.', 'Bitte unterschreiben.': 'Please sign.',
  'Schulung offen': 'Training open', 'Hallo': 'Hello', 'Später': 'Later', 'Jetzt lesen': 'Read now',
  'Die Frist ist abgelaufen. Bitte zuerst die Schulung lesen und unterschreiben, dann geht es weiter.': 'The deadline has passed. Please read and sign the training first, then you can continue.',
  'Bitte lies die folgende Schulung und unterschreibe sie. Du kannst sie bis zur Frist verschieben, danach ist sie Pflicht.': 'Please read and sign the following training. You can put it off until the deadline, after that it is required.',
  'noch nicht unterschrieben': 'not signed yet', 'Pflicht ab sofort': 'required now', 'spätestens bis': 'at the latest by',
  'Offene Schulung': 'Open training', 'Selbststudium in der App': 'Self-study in the app',
  'Schulung nicht gefunden.': 'Training not found.', 'Person nicht gefunden.': 'Person not found.',
  'Zurück': 'Back', 'Foto ansehen': 'View photo', 'Etikett scannen': 'Scan label', 'noch offen': 'still open', 'offen': 'open',
  'Eins weniger': 'One less', 'Eins mehr': 'One more', '0,5 Grad weniger': '0.5 degrees less', '0,5 Grad mehr': '0.5 degrees more', 'Einträge': 'Entries',
  'Kapitel': 'Chapters', 'Einheit': 'Unit',
  // Product categories: the fixed list is translated, the product names are not.
  'Käse': 'Cheese', 'Wurst & Fleisch': 'Cold cuts & meat', 'Gemüse': 'Vegetables', 'Saucen & Teig': 'Sauces & dough',
  // Corrective actions: the button shows English, the record keeps the German value.
  'Tür war offen – geschlossen': 'Door was open – closed', 'Thermostat nachgestellt': 'Thermostat adjusted', 'Ware umgelagert': 'Goods moved',
  'Techniker verständigt': 'Technician called', 'Ware entsorgt': 'Goods discarded',
  // Messages from the server.
  'Anzahl muss zwischen 1 und 50 liegen.': 'Quantity must be between 1 and 50.', 'Bitte Aufgabe eingeben.': 'Please enter a task.', 'Bitte Häufigkeit wählen.': 'Please choose a frequency.',
  'Bitte Kategorie wählen.': 'Please choose a category.', 'Bitte Namen angeben.': 'Please enter a name.', 'Bitte Namen eingeben.': 'Please enter a name.',
  'Bitte Station wählen.': 'Please choose a station.', 'Bitte Status wählen.': 'Please choose a status.', 'Bitte die Haltbarkeit eingeben.': 'Please enter the shelf life.',
  'Bitte ein gültiges Datum wählen.': 'Please choose a valid date.', 'Bitte eine gültige Temperatur eingeben.': 'Please enter a valid temperature.',
  'Bitte einen gültigen Grenzwert eingeben.': 'Please enter a valid limit.', 'Das Enddatum liegt vor dem Startdatum.': 'The end date is before the start date.',
  'Das Foto ist zu groß.': 'The photo is too large.', 'Die Allergene dieses Produkts sind noch nicht geprüft.': 'The allergens of this product are not checked yet.',
  'Die Untergrenze muss unter der Obergrenze liegen.': 'The lower limit must be below the upper limit.', 'Diesen Bereich gibt es schon.': 'This area already exists.',
  'Diesen Namen gibt es schon.': 'This name already exists.', 'Dieses Produkt gehört nicht zu dieser Station.': 'This product does not belong to this station.',
  'Dieses Produkt gibt es schon. Bitte aus der Liste wählen.': 'This product already exists. Please choose it from the list.', 'Dieses Produkt ist deaktiviert.': 'This product is deactivated.',
  'Für diesen Status ist keine Haltbarkeit festgelegt.': 'No shelf life is set for this status.', 'Grenzwert nicht eingehalten: Bitte Maßnahme wählen.': 'Limit not met: please choose an action.',
  'Mindestens eine Person muss aktiv bleiben.': 'At least one person must stay active.', 'Ungültige Aktion.': 'Invalid action.', 'Ungültige Daten.': 'Invalid data.',
  'Ungültiges Foto.': 'Invalid photo.', 'PIN falsch.': 'Wrong PIN.', 'Zu viele Versuche. Bitte in 5 Minuten erneut.': 'Too many attempts. Please try again in 5 minutes.',
  'Benutzername oder Passwort falsch, oder kein Zugang zu diesem Standort.': 'Wrong username or password, or no access to this site.',
  'Der Zugang wurde entzogen.': 'The access was withdrawn.', 'Einstellungen werden in der Zentrale (Web) gepflegt.': 'Settings are managed in the head office (web).',
  'Update verfügbar': 'Update available', 'Version': 'Version', 'installiert': 'installed', 'Jetzt aktualisieren': 'Update now', 'Wird geladen …': 'Downloading …',
  'Nach der Installation schließt sich die App. Danach einfach wieder öffnen. Einträge und Kopplung bleiben erhalten.': 'The app closes after installing. Just open it again. Records and pairing stay.',
  'Update fehlgeschlagen.': 'Update failed.', 'Bitte „Apps aus dieser Quelle zulassen“ einschalten, zurückkehren und erneut „Jetzt aktualisieren“ drücken.': 'Please allow apps from this source, come back and press "Update now" again.',
  'App-Version': 'App version', 'Installiert': 'Installed', 'In der Zentrale': 'In the head office', 'Zuletzt geprüft': 'Last checked', 'Nach Updates suchen': 'Check for updates',
  'Installieren': 'Install', 'Update verfügbar.': 'Update available.', 'Die App ist aktuell.': 'The app is up to date.',
  'Nach jeder Änderung sendet das Tablet innerhalb von etwa 2 Minuten, ohne Internet sobald es wieder da ist. Etikettgröße und Zugänge kommen stündlich aus der Zentrale, ebenso Produktänderungen, die dort für diesen Standort gemacht wurden.': 'After every change the tablet sends within about 2 minutes, without internet as soon as it is back. Label size and accesses come from the head office every hour, as do product changes made there for this site.',
  'Aufgabe nicht gefunden.': 'Task not found.', 'Kein Foto vorhanden.': 'No photo yet.', 'Etikett nicht gefunden.': 'Label not found.',
  'Dieses Etikett ist schon abgeschlossen.': 'This label is already closed.', 'Das Tablet ist noch nicht eingerichtet.': 'The tablet is not set up yet.'
});
// Text with numbers or names in it. Each returns the English text, or null.
const EN_RULES = [
  [/^(\d+) Aufgaben?$/, m => m[1] + (m[1] === '1' ? ' task' : ' tasks')],
  [/^(\d+) offen$/, m => m[1] + ' open'],
  [/^(\d+) abgelaufen$/, m => m[1] + ' expired'],
  [/^(\d+) läuft heute ab$/, m => m[1] + ' expires today'],
  [/^(\d+) laufen heute ab$/, m => m[1] + ' expire today'],
  [/^(\d+) (Geräte?|Aufgaben?) noch offen$/, m => m[1] + (/^Ger/.test(m[2]) ? (m[1] === '1' ? ' fridge' : ' fridges') : (m[1] === '1' ? ' task' : ' tasks')) + ' still open'],
  [/^(\d+) (Geräte?|Aufgaben?) offen$/, m => m[1] + (/^Ger/.test(m[2]) ? (m[1] === '1' ? ' fridge' : ' fridges') : (m[1] === '1' ? ' task' : ' tasks')) + ' open'],
  [/^(\d+) Etiketten drucken$/, m => 'Print ' + m[1] + ' labels'],
  [/^(\d+) (Tage?)$/, m => m[1] + (m[1] === '1' ? ' day' : ' days')],
  [/^(\d+) (Stunden?)$/, m => m[1] + (m[1] === '1' ? ' hour' : ' hours')],
  [/^(\d+) (Messungen?)$/, m => m[1] + (m[1] === '1' ? ' reading' : ' readings')],
  [/^(\d+) (Abweichungen?)$/, m => m[1] + (m[1] === '1' ? ' deviation' : ' deviations')],
  [/^(\d+) (Einträge|Eintrag)$/, m => m[1] + (m[1] === '1' ? ' entry' : ' entries')],
  [/^zuletzt (.+)$/, m => 'last ' + m[1]],
  [/^gültig bis (.+)$/, m => 'valid until ' + m[1]],
  [/^läuft ab (.+)$/, m => 'expires ' + m[1]],
  [/^abgelaufen (.+)$/, m => 'expired ' + m[1]],
  [/^erledigt (.+)$/, m => 'done ' + m[1]],
  [/^(\d+) von (\d+) erledigt$/, m => m[1] + ' of ' + m[2] + ' done'],
  [/^(\d+) erledigt$/, m => m[1] + ' done'],
  [/^(\d+) versäumt$/, m => m[1] + ' missed'],
  [/^Grenzwert lt\. HACCP-Plan: (.+)$/, m => 'Limit per HACCP plan: ' + m[1]],
  [/^(.+) Einheit$/, m => (trUi(m[1]) || m[1]) + ' unit'],
  [/^seit (.+)$/, m => 'since ' + m[1]],
  [/^(.+): erledigt\.$/, m => m[1] + ': done.'],
  [/^(.+) ausgeblendet\.$/, m => m[1] + ' hidden.'],
  [/^(.+) als „(.+)“ markieren\?$/, m => 'Mark ' + m[1] + ' as “' + trUi(m[2]) + '”?'],
  [/^Gerät nicht gefunden: (.+)$/, m => 'Fridge not found: ' + m[1]],
  [/^Bereich nicht gefunden: (.+)$/, m => 'Area not found: ' + m[1]],
  [/^Unbekannter Code: (.+)$/, m => 'Unknown code: ' + m[1]],
  [/^Admin · (.+)$/, m => 'Admin · ' + m[1]],
  [/^Etikett #?(.+) erneut drucken$/, m => 'Print label ' + m[1] + ' again']
];
LANG_PACKS.en = { name: 'English', locale: 'en-GB', dict: EN, rules: EN_RULES };
function trUi(s) {
  const pack = langPack();
  if (Object.prototype.hasOwnProperty.call(pack.dict, s)) return pack.dict[s];
  for (const [re, fn] of pack.rules) { const m = re.exec(s); if (m) return fn(m, trUi); }
  // "Täglich · zuletzt 06.12. · Anna": each part on its own; names and dates stay as they are.
  if (s.includes('·')) {
    const parts = s.split(/(\s*·\s*)/);
    const out = parts.map((p, i) => (i % 2 || !p.trim() ? p : (trUi(p.trim()) || p)));
    return out.join('') === s ? null : out.join('');
  }
  return null;
}
// Translates fixed interface text after rendering. Skips what must stay German: printed labels, the
// inspection report and anything marked translate="no". Typed-in names are not in the dictionary.
const NO_TR = '[translate="no"], .label, #print-root, .report, [class^="rep"], [class*=" rep-"], script, style, textarea';
const TR_ATTRS = ['placeholder', 'title', 'aria-label'];
function trTextNode(n) {
  const raw = n.data;
  const t = raw.trim();
  if (!t || !/[A-Za-zÄÖÜäöü]/.test(t)) return;
  const p = n.parentElement;
  if (p && p.closest(NO_TR)) return;
  const tr = trUi(t);
  if (tr && tr !== t) n.data = raw.replace(t, tr);
}
function trElement(el) {
  if (el.closest(NO_TR)) return;
  TR_ATTRS.forEach(a => { const v = el.getAttribute(a); const tr = v && trUi(v.trim()); if (tr) el.setAttribute(a, tr); });
}
function translateTree(root) {
  if (app.lang === 'de' || !root) return;
  if (root.nodeType === 3) return trTextNode(root);
  if (root.nodeType !== 1) return;
  if (root.closest(NO_TR)) return;
  trElement(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.nodeType === 1 && n.matches(NO_TR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) trTextNode(n); else trElement(n); }
}
new MutationObserver(list => {
  if (app.lang === 'de') return;
  for (const m of list) m.addedNodes.forEach(translateTree);
}).observe(document.body, { childList: true, subtree: true });
document.documentElement.lang = 'de';
// --- Admin views ----------------------------------------------------------
const emptyProduct = () => ({
  id: null, name: '', group: app.state.lists.groups[0], stations: ['pizza'], storage: '', source: '',
  shelf: { open: null, thawed: null, frozen: null, made: null }, allergens: [], allergensChecked: false, active: true
});
const clone = v => JSON.parse(JSON.stringify(v));
// Tabs a manager sees depend on the rights the Zentrale gave them. Products stay readable.
const ADMIN_TABS = [
  { id: 'products', text: 'Produkte', show: () => true, view: () => viewAdminProducts() },
  { id: 'staff', text: 'Personal', show: () => can('staff'), view: () => viewAdminStaff() },
  { id: 'quick', text: 'Freie Etiketten', show: () => can('quick'), view: () => viewAdminQuick() },
  { id: 'devices', text: 'Kühlgeräte', show: () => can('fridges'), view: () => viewAdminDevices() },
  { id: 'cleaning', text: 'Reinigung', show: () => can('cleaning'), view: () => viewAdminCleaning() },
  { id: 'training', text: 'Schulungen', show: () => can('staff') && !!app.state.training, view: () => viewAdminTraining() },
  { id: 'backup', text: 'Abgleich', show: () => SYNC, view: () => viewAdminSync() },
  { id: 'printer', text: 'Drucker', show: () => NATIVE_PRINTER && can('fridges'), view: () => viewAdminPrinter() },
  { id: 'label', text: 'Etikett', show: () => isOwner() || (LOCAL && isAdmin()), view: () => viewAdminLabel() }
];
// Each restaurant keeps its own products (brands and shelf lives differ); the Zentrale can edit them too.
const canProducts = () => can('products');
const PERM_TEXT = { staff: 'Personal', fridges: 'Kühlgeräte', cleaning: 'Reinigung', quick: 'Freie Etiketten', products: 'Produkte bearbeiten', reports: 'Berichte' };
function adminFrame(tab, body) {
  const tabBtn = t => '<a class="pill' + (tab === t.id ? ' on' : '') + '" href="#/admin/' + t.id + '">' + tx(t.text)
    + (t.id === 'quick' && app.state.quickItems.length ? ' (' + app.state.quickItems.length + ')' : '')
    + (t.id === 'training' && trainingOpen() ? ' (' + trainingOpen() + ')' : '') + '</a>';
  const title = app.state.site ? 'Admin · ' + app.state.site.name : 'Admin';
  return topbar({ title, dark: true, back: '#/station', right: '<button class="btn ghost" data-a="toggleLang" translate="no">' + (app.lang !== 'de' ? 'Deutsch' : langPack(otherLang()).name) + '</button>' })
    + '<main class="page"><nav class="tabs" aria-label="' + tx('Admin-Bereiche') + '">' + ADMIN_TABS.filter(t => t.show()).map(tabBtn).join('') + '</nav>'
    + (tab !== 'backup' && syncWarning() ? '<a class="notice err drive-warn" href="#/admin/backup">' + esc(syncWarning()) + '</a>' : '') + body + '</main>';
}
// --- Tablet set-up: a pairing code from the Zentrale (web) ties it to a restaurant ---------
function viewSetup() {
  const pairing = app.pairing;
  return '<div class="setup"><div class="card form"><h1 class="title">Tablet einrichten</h1>'
    + '<p class="hint">Dieses Tablet gehört noch zu keinem Standort. In der Zentrale (Web) beim Standort „Tablet koppeln“ drücken und den Code hier eingeben.</p>'
    + '<form class="stack tight" data-form="pair"><div class="field"><label for="pair-code">Kopplungscode</label><input id="pair-code" name="code" class="pair-input" required maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" data-autofocus></div>'
    + '<div class="btn-row end"><button class="btn primary"' + (pairing ? ' disabled' : '') + '>' + (pairing ? 'Wird gekoppelt …' : 'Koppeln') + '</button></div></form>'
    + '<p class="hint">Braucht einmal Internet. Danach funktioniert das Tablet auch offline.</p></div></div>';
}
// --- Exchange with the Zentrale (app only) ----------------------------------------
// The app answers each request later with an event of the same type through HaccpShell.onSync.
const SYNC = !!(window.HaccpNative && typeof window.HaccpNative.syncStatus === 'function');
const syncWait = {};
const syncCall = (type, start) => new Promise(resolve => { syncWait[type] = resolve; start(); });
function syncStatus() {
  if (!SYNC) return null;
  try { return JSON.parse(window.HaccpNative.syncStatus()); } catch (e) { return null; }
}
const DAY_MS = 24 * 3600 * 1000;
function syncWarning() {
  const d = syncStatus();
  if (!d) return '';
  if (!d.paired) return d.revoked ? tx('Dieses Tablet wurde in der Zentrale entkoppelt. Bitte neu koppeln.') : tx('Nicht mit der Zentrale gekoppelt.');
  if (d.error && d.errorAt > d.lastSync) return tx('Abgleich gestört') + ': ' + d.error;
  if (d.lastSync && Date.now() - d.lastSync > DAY_MS) return tx('Letzter Abgleich mit der Zentrale vor mehr als 24 Stunden.');
  return '';
}
async function pairTablet(code) {
  app.pairing = true;
  render();
  const r = await syncCall('paired', () => window.HaccpNative.zentralePair(String(code || '').trim()));
  app.pairing = false;
  if (!r.ok) { toast(r.error || tx('Koppeln fehlgeschlagen.'), true); render(); return false; }
  toast(tx('Tablet gekoppelt.'));
  window.HaccpLocal.reload();
  return true;
}
// --- App updates from the Zentrale (Android shell only) ------------------------------
const UPDATE = !!(window.HaccpNative && typeof window.HaccpNative.updateStatus === 'function');
function updateStatus() {
  if (!UPDATE) return null;
  try { return JSON.parse(window.HaccpNative.updateStatus()); } catch (e) { return null; }
}
// On the name screen for everyone; the system installer asks before anything is replaced.
function updateBannerHtml() {
  const u = updateStatus();
  if (!u || !u.available) return '';
  return '<div class="notice update-banner"><p><strong>' + tx('Update verfügbar') + ':</strong> ' + tx('Version') + ' ' + esc(u.versionName) + ' (' + tx('installiert') + ': ' + esc(u.current) + ')'
    + '<br><span class="sub">' + tx('Nach der Installation schließt sich die App. Danach einfach wieder öffnen. Einträge und Kopplung bleiben erhalten.') + '</span></p>'
    + '<button class="btn primary" data-a="updateInstall"' + (app.updating ? ' disabled' : '') + '>' + tx(app.updating ? 'Wird geladen …' : 'Jetzt aktualisieren') + '</button></div>';
}
async function startUpdate() {
  app.updating = true;
  render();
  const r = await syncCall('updateStarted', () => window.HaccpNative.updateInstall());
  app.updating = false;
  if (!r.ok) toast(r.error || tx('Update fehlgeschlagen.'), true);
  else if (r.permission) toast(tx('Bitte „Apps aus dieser Quelle zulassen“ einschalten, zurückkehren und erneut „Jetzt aktualisieren“ drücken.'));
  render();
}
window.HaccpShell = Object.assign(window.HaccpShell || {}, {
  onUpdate: () => { if (!app.token || routeParts()[1] === 'backup') render(); },
  onSync: json => {
    const e = typeof json === 'string' ? JSON.parse(json) : json;
    const fn = syncWait[e.event];
    delete syncWait[e.event];
    if (fn) fn(e);
    if (routeParts()[1] === 'backup') render();
  }
});
// New data from the Zentrale, or a new pairing: show the current state.
window.addEventListener('haccp-reload', async () => {
  if (app.token) { const res = await call('/api/state'); if (!res) { logout(); return; } setState(res); render(); } else { app.staff = null; app.loginError = ''; render(); }
});
function firstAdminTab() {
  const t = ADMIN_TABS.find(x => x.show() && x.id !== 'products') || ADMIN_TABS[0];
  return t.id;
}
function finishAdminLogin(res) {
  app.token = res.token;
  store.set('token', res.token);
  closeModal();
  touch();
  go('#/admin/' + firstAdminTab());
}
function productRowsHtml() {
  const q = app.admin.q.toLowerCase();
  const rows = app.state.products.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'de'));
  const sel = app.admin.draft && app.admin.draft.id;
  return rows.map(p => {
    const problem = productProblem(p);
    return '<button class="list-row' + (p.id === sel ? ' sel' : '') + (p.active ? '' : ' off') + '" data-a="editProduct" data-id="' + esc(p.id) + '"><div><p class="name">' + esc(p.name) + '</p><p class="sub">' + esc(stationsText(p.stations)) + ' · ' + esc(p.group) + '</p></div>'
      + (p.active ? '<span class="tag' + (problem ? ' bad' : '') + '">' + esc(tx(problem || 'vollständig')) + '</span>' : '<span class="tag">' + tx('inaktiv') + '</span>') + '</button>';
  }).join('') || '<div class="empty">' + tx('Keine Produkte gefunden.') + '</div>';
}
function productFormHtml(d) {
  const L = app.state.lists;
  const opts = (list, cur, blank) => (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(v => '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
  return '<form class="product-form" data-form="product" aria-labelledby="pf"><div class="modal-scroll form"><h2 id="pf">' + (d.id ? esc(d.name) : tx('Neues Produkt')) + '</h2>'
    + '<div class="form-grid three"><div class="field"><label for="p-name">' + tx('Name') + '</label><input id="p-name" name="name" required maxlength="60" value="' + esc(d.name) + '"></div>'
    + '<div class="field"><label for="p-group">' + tx('Kategorie') + '</label><select id="p-group" name="group">' + opts(L.groups, d.group) + '</select></div>'
    + '<div class="field"><p class="lab">' + tx('Station') + '</p><div class="toggle-row">' + L.stations.map(s => '<button type="button" class="toggle' + (d.stations.includes(s) ? ' on' : '') + '" data-a="toggleStation" data-s="' + s + '" aria-pressed="' + d.stations.includes(s) + '">' + esc(STATION[s].label) + '</button>').join('') + '</div></div>'
    + '<div class="field"><label for="p-storage">' + tx('Lagerung') + '</label><select id="p-storage" name="storage">' + opts(L.storage, d.storage, tx('Bitte wählen')) + '</select></div>'
    + '<div class="field span2"><label for="p-source">' + tx('Quelle der Haltbarkeit') + '</label><select id="p-source" name="source">' + opts(L.sources, d.source, tx('Bitte wählen')) + '</select></div></div>'
    + '<div class="field"><p class="lab">' + tx('Haltbarkeit je Status (leer = dieser Status ist nicht möglich)') + '</p><div class="shelf-grid">' + L.states.map(k => {
      const s = d.shelf[k];
      return '<div class="shelf"><p class="lab">' + esc(tx(STATE[k].label)) + '</p><div class="pair"><input type="number" min="1" name="shelf-' + k + '" aria-label="' + esc(STATE[k].label) + ' Dauer" placeholder="–" value="' + (s ? s.value : '') + '">'
        + '<select name="unit-' + k + '" aria-label="' + esc(STATE[k].label) + ' Einheit"><option value="d"' + (!s || s.unit === 'd' ? ' selected' : '') + '>' + tx('Tage') + '</option><option value="h"' + (s && s.unit === 'h' ? ' selected' : '') + '>' + tx('Stunden') + '</option></select></div><p class="tip">' + esc(tx(STATE[k].tip)) + '</p></div>';
    }).join('') + '</div></div>'
    + '<div class="field"><p class="lab">' + tx('Allergene') + '</p><div class="codes">' + L.allergens.map(c => '<button type="button" class="code' + (d.allergens.includes(c) ? ' on' : '') + '" data-a="toggleAllergen" data-c="' + c + '" aria-pressed="' + d.allergens.includes(c) + '"><strong>' + c + '</strong>' + esc(tx(ALLERGEN[c])) + '</button>').join('') + '</div>'
    + '<label class="check"><input type="checkbox" name="allergensChecked"' + (d.allergensChecked ? ' checked' : '') + '>' + tx('Allergene geprüft (auch wenn keine enthalten sind)') + '</label></div></div>'
    + (canProducts()
      ? '<div class="modal-foot btn-row end">' + (d.id ? '<button type="button" class="btn" data-a="toggleProductActive">' + tx(d.active ? 'Deaktivieren' : 'Aktivieren') + '</button>' : '') + '<button type="button" class="btn" data-a="cancelProduct">' + tx('Abbrechen') + '</button><button class="btn primary">' + tx('Produkt speichern') + '</button></div></form>'
      : '<div class="modal-foot btn-row end"><p class="hint">' + tx('Nur die Zentrale oder eine Leitung mit dem Recht „Produkte bearbeiten“ kann ändern.') + '</p><button type="button" class="btn" data-a="cancelProduct">' + tx('Schließen') + '</button></div></form>');
}
function openProductForm(draft) {
  app.admin.draft = draft;
  openModal(productFormHtml(draft), 'wide');
  if (!draft.id) $('#p-name').focus();
}
function viewAdminProducts() {
  return adminFrame('products', '<section class="stack tight fill" aria-label="' + tx('Produktliste') + '"><div class="search-row"><label class="sr" for="p-search">' + tx('Suchen') + '</label><input id="p-search" class="search" type="search" placeholder="' + tx('Produkt suchen') + '" value="' + esc(app.admin.q) + '">' + (canProducts() ? '<button class="btn primary" data-a="newProduct">' + tx('+ Neu') + '</button>' : '') + '</div>'
    + '<div class="card list-rows" id="product-rows">' + productRowsHtml() + '</div></section>');
}
function viewAdminStaff() {
  const d = app.admin.draft || { id: null, name: '', active: true };
  return adminFrame('staff', '<div class="split list-left fill"><section class="stack tight"><div class="title-row"><h1 class="title">' + tx('Personal') + '</h1><button class="btn primary" data-a="newSimple">' + tx('+ Neu') + '</button></div><div class="card list-rows">'
    + app.state.staff.map(p => '<button class="list-row' + (p.id === d.id ? ' sel' : '') + (p.active ? '' : ' off') + '" data-a="editStaff" data-id="' + esc(p.id) + '"><p class="name">' + esc(p.name) + '</p><span class="tag">' + tx(p.active ? 'aktiv' : 'inaktiv') + '</span></button>').join('')
    + '</div></section><form class="card form" data-form="staff"><h2>' + (d.id ? esc(d.name) : tx('Neue Person')) + '</h2><div class="field"><label for="s-name">' + tx('Name auf Etikett und Protokoll') + '</label><input id="s-name" name="name" required maxlength="40" value="' + esc(d.name) + '"></div>'
    + '<div class="field"><label for="s-lang">' + tx('Sprache der Oberfläche') + '</label><select id="s-lang" name="lang">' + LANG_OPTIONS().map(([v, t]) => '<option value="' + v + '"' + ((d.lang || 'de') === v ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>'
    + '<p class="hint">' + tx('Knöpfe und Texte erscheinen in dieser Sprache. Produkte, Geräte, Aufgaben und Etiketten bleiben deutsch.') + '</p></div>'
    + '<div class="btn-row end">' + (d.id ? '<button type="button" class="btn" data-a="toggleStaffActive">' + tx(d.active ? 'Deaktivieren' : 'Aktivieren') + '</button>' : '') + '<button class="btn primary">' + tx('Speichern') + '</button></div></form></div>');
}
function viewAdminDevices() {
  const d = app.admin.draft || { id: null, name: '', minC: '', maxC: '', active: true };
  return adminFrame('devices', '<div class="split list-left fill"><section class="stack tight"><div class="title-row"><h1 class="title">' + tx('Kühlgeräte') + '</h1><button class="btn primary" data-a="newSimple">' + tx('+ Neu') + '</button></div><div class="card list-rows">'
    + app.state.devices.map(x => '<button class="list-row' + (x.id === d.id ? ' sel' : '') + (x.active ? '' : ' off') + '" data-a="editDevice" data-id="' + esc(x.id) + '"><div><p class="name">' + esc(x.name) + '</p><p class="sub">' + esc(fmtLimit(x)) + '</p></div><span class="tag">' + tx(x.active ? 'aktiv' : 'inaktiv') + '</span></button>').join('')
    + '</div></section><form class="card form" data-form="device"><h2>' + (d.id ? esc(d.name) : tx('Neues Gerät')) + '</h2><div class="form-grid"><div class="field"><label for="d-name">' + tx('Name') + '</label><input id="d-name" name="name" required maxlength="60" value="' + esc(d.name) + '"></div>'
    + '<div class="field"><label for="d-min">' + tx('Untergrenze °C (optional)') + '</label><input id="d-min" name="minC" inputmode="decimal" value="' + esc(d.minC) + '"></div>'
    + '<div class="field"><label for="d-max">' + tx('Obergrenze lt. HACCP-Plan, °C') + '</label><input id="d-max" name="maxC" required inputmode="decimal" value="' + esc(d.maxC) + '"></div></div>'
    + '<div class="btn-row end">' + (d.id ? '<button type="button" class="btn" data-a="printDevice">' + tx('QR-Code drucken') + '</button><button type="button" class="btn" data-a="toggleDeviceActive">' + tx(d.active ? 'Deaktivieren' : 'Aktivieren') + '</button>' : '') + '<button class="btn primary">' + tx('Speichern') + '</button></div></form></div>');
}
// --- Trainings: the manager opens one for a person, who reads it and signs with a finger --------
const trainingOpen = () => (app.state.training ? app.state.training.status.filter(x => x.state === 'missing' || x.state === 'due').length : 0);
function trainingCell(x) {
  const txt = x.state === 'missing' ? 'fehlt'
    : x.state === 'due' ? 'abgelaufen ' + fmtDay(x.until)
    : x.until ? (x.state === 'soon' ? 'läuft ab ' : 'gültig bis ') + fmtDay(x.until)
    : 'erledigt ' + fmtDay(x.lastAt);
  const cls = x.state === 'ok' ? 'good' : x.state === 'soon' ? 'warn' : 'bad';
  return '<button class="training-cell ' + cls + '" data-a="startTraining" data-staff="' + esc(x.staffId) + '" data-training="' + esc(x.trainingId) + '">' + esc(txt) + '</button>';
}
function viewAdminTraining() {
  const tr = app.state.training;
  const defs = tr.defs;
  const staff = app.state.staff.filter(p => p.active);
  const cell = (p, t) => trainingCell(tr.status.find(x => x.staffId === p.id && x.trainingId === t.id));
  const body = !defs.length
    ? '<div class="card empty">' + tx('Noch keine Schulungen. Die Texte werden in der Zentrale (Web) unter „Schulungen“ angelegt.') + '</div>'
    : '<div class="card flush training-wrap"><table class="list training-table"><thead><tr><th>' + tx('Person') + '</th>' + defs.map(t => '<th>' + esc(t.title) + '<br><span class="hint">' + esc(t.validMonths ? tx('alle') + ' ' + t.validMonths + ' ' + tx('Monate') : tx('einmalig')) + '</span></th>').join('') + '</tr></thead><tbody>'
      + staff.map(p => '<tr><td class="strong">' + esc(p.name) + '</td>' + defs.map(t => '<td>' + cell(p, t) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  return adminFrame('training', '<div class="stack tight"><div class="title-row"><h1 class="title">' + tx('Schulungen') + '</h1></div>'
    + '<p class="hint">' + tx('Feld antippen, um die Schulung für diese Person zu öffnen. Die Person liest den Text, bestätigt und unterschreibt mit dem Finger. Der Nachweis steht im Kontrollbericht.') + '</p>'
    + body + '</div>');
}
// "# " heading, "- " list item, empty line = paragraph.
function trainingTextHtml(text) {
  let html = '', list = false;
  const close = () => { if (list) { html += '</ul>'; list = false; } };
  String(text || '').split(/\n/).forEach(line => {
    const l = line.trim();
    if (!l) { close(); return; }
    if (l.startsWith('# ')) { close(); html += '<h3>' + esc(l.slice(2)) + '</h3>'; return; }
    if (l.startsWith('- ')) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + esc(l.slice(2)) + '</li>'; return; }
    close();
    html += '<p>' + esc(l) + '</p>';
  });
  close();
  return html;
}
let signPad = null;
// self: the logged-in staff member signs on their own (from the login prompt), else a manager runs it.
function openTraining(staffId, trainingId, self) {
  const t = self ? (app.state.myTrainings || []).find(x => x.id === trainingId) : app.state.training.defs.find(x => x.id === trainingId);
  const p = self ? { id: app.state.me.staffId, name: app.state.me.name, lang: app.state.me.lang } : app.state.staff.find(x => x.id === staffId);
  if (!t || !p) return;
  // Training texts exist in German and English; every other interface language reads the English text.
  const en = (self ? app.lang : p.lang) !== 'de' && !!t.textEn;
  openModal('<div class="training-head"><h2 translate="no">' + esc(t.title) + '</h2><p class="hint">' + tx('Für') + ': <strong>' + esc(p.name) + '</strong> · ' + tx('Durchgeführt von') + ': ' + (self ? tx('Selbststudium in der App') : esc(app.state.me.name)) + ' · Version ' + esc(t.version) + '</p>'
    + (t.goal ? '<p class="training-goal" translate="no"><strong>Lernziel:</strong> ' + esc(t.goal) + '</p>' : '') + '</div>'
    + '<div class="training-text" translate="no">' + trainingTextHtml(en ? t.textEn : t.text) + '</div>'
    + '<div class="training-sign"><label class="check-row"><input type="checkbox" data-training-read> <span>' + tx('Ich habe die Schulung gelesen und verstanden.') + '</span></label>'
    + '<div class="sign-box"><canvas class="sign-pad" aria-label="' + tx('Unterschrift') + '"></canvas><span class="sign-hint">' + tx('Hier mit dem Finger unterschreiben') + '</span></div>'
    + '<div class="btn-row end"><button type="button" class="btn" data-a="signClear">' + tx('Unterschrift löschen') + '</button><button type="button" class="btn" data-a="closeModal">' + tx('Abbrechen') + '</button>'
    + '<button type="button" class="btn primary" data-a="signSave" data-staff="' + esc(p.id) + '" data-training="' + esc(t.id) + '" data-lang="' + (en ? 'en' : 'de') + '"' + (self ? ' data-self="1"' : '') + ' disabled>' + tx('Unterschreiben und speichern') + '</button></div></div>', 'training-modal');
  signPad = makeSignPad($('.sign-pad'), () => updateSignSave());
  signPad.startedAt = new Date().toISOString();
  $('[data-training-read]').addEventListener('change', updateSignSave);
}
function updateSignSave() {
  const btn = $('[data-a="signSave"]');
  if (btn) btn.disabled = !(signPad && signPad.drawn && $('[data-training-read]').checked);
  const hint = $('.sign-hint');
  if (hint) hint.hidden = !!(signPad && signPad.drawn);
}
function makeSignPad(canvas, onChange) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * ratio;
  canvas.height = canvas.clientHeight * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111';
  const pad = { drawn: false };
  let last = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); last = pos(e); ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, 7); ctx.fillStyle = '#111'; ctx.fill(); });
  canvas.addEventListener('pointermove', e => {
    if (!last) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
    if (!pad.drawn) { pad.drawn = true; onChange(); }
  });
  const end = () => { last = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  pad.clear = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); pad.drawn = false; onChange(); };
  // A small PNG: at most 600 px wide, black on white.
  pad.image = () => {
    const w = Math.min(600, canvas.clientWidth);
    const h = Math.round(w * canvas.clientHeight / canvas.clientWidth);
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const o = out.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, w, h);
    o.drawImage(canvas, 0, 0, w, h);
    return out.toDataURL('image/png');
  };
  return pad;
}

function viewAdminQuick() {
  const items = app.state.quickItems;
  return adminFrame('quick', '<section class="stack tight fill"><p class="hint">' + tx('Frei eingegebene Etiketten. „Als Produkt“ öffnet das Formular mit den letzten Werten; Quelle und Allergene bitte dort bestätigen.') + '</p>'
    + '<div class="card list-rows">' + (items.length ? items.map(i => '<div class="list-row quick-row"><div><p class="name">' + esc(i.name) + '</p><p class="sub">' + esc(i.count) + '× · ' + esc(stationsText(i.stations)) + ' · ' + tx('zuletzt') + ' ' + esc(fmtShort(i.lastAt)) + ' · ' + esc(i.by) + '</p></div>'
      + '<div class="btn-row"><button class="btn" data-a="hideQuick" data-name="' + esc(i.name) + '">' + tx('Ausblenden') + '</button>' + (canProducts() ? '<button class="btn primary" data-a="promoteQuick" data-name="' + esc(i.name) + '">' + tx('Als Produkt') + '</button>' : '') + '</div></div>').join('') : '<div class="empty">' + tx('Noch keine freien Etiketten.') + '</div>') + '</div></section>');
}
function viewAdminCleaning() {
  const d = app.admin.draft || { id: null, name: '', active: true };
  const tasks = d.id ? app.state.tasks.filter(t => t.areaId === d.id) : [];
  const freqOpts = cur => app.state.lists2.freqs.map(f => '<option value="' + f + '"' + (f === cur ? ' selected' : '') + '>' + esc(tx(FREQ[f])) + '</option>').join('');
  const taskRows = tasks.map(t => '<div class="list-row' + (t.active ? '' : ' off') + '"><div><p class="name">' + esc(t.name) + '</p><p class="sub">' + esc(tx(FREQ[t.freq])) + '</p></div>'
    + '<div class="btn-row"><button class="btn" data-a="editTaskPhoto" data-id="' + esc(t.id) + '">' + ICON.photo + tx(t.photo ? 'Foto ändern' : 'Foto') + '</button>'
    + '<button class="btn" data-a="toggleTask" data-id="' + esc(t.id) + '">' + tx(t.active ? 'Deaktivieren' : 'Aktivieren') + '</button></div></div>').join('');
  return adminFrame('cleaning', '<div class="split list-left fill"><section class="stack tight"><div class="title-row"><h1 class="title">' + tx('Bereiche') + '</h1><button class="btn primary" data-a="newSimple">' + tx('+ Neu') + '</button></div><div class="card list-rows">'
    + app.state.areas.map(a => '<button class="list-row' + (a.id === d.id ? ' sel' : '') + (a.active ? '' : ' off') + '" data-a="editArea" data-id="' + esc(a.id) + '"><div><p class="name">' + esc(a.name) + '</p><p class="sub">'
      + app.state.tasks.filter(t => t.areaId === a.id && t.active).length + ' Aufgaben</p></div><span class="tag">' + tx(a.active ? 'aktiv' : 'inaktiv') + '</span></button>').join('')
    + '</div></section><div class="card form clean-admin"><form class="stack tight" data-form="area"><h2>' + (d.id ? esc(d.name) : tx('Neuer Bereich')) + '</h2>'
    + '<div class="field"><label for="a-name">' + tx('Name des Bereichs') + '</label><input id="a-name" name="name" required maxlength="60" value="' + esc(d.name) + '"></div>'
    + '<div class="btn-row end">' + (d.id ? '<button type="button" class="btn" data-a="printArea">' + tx('QR-Code drucken') + '</button><button type="button" class="btn" data-a="toggleArea">' + tx(d.active ? 'Deaktivieren' : 'Aktivieren') + '</button>' : '')
    + '<button class="btn primary">' + tx('Speichern') + '</button></div></form>'
    + (d.id ? '<div class="stack tight"><h2>' + tx('Aufgaben') + '</h2><div class="card list-rows">' + (taskRows || '<div class="empty">' + tx('Noch keine Aufgaben.') + '</div>') + '</div>'
      + '<form class="task-add" data-form="task"><label class="sr" for="t-name">' + tx('Aufgabe') + '</label><input id="t-name" name="name" required maxlength="80" placeholder="' + tx('Neue Aufgabe') + '">'
      + '<label class="sr" for="t-freq">' + tx('Häufigkeit') + '</label><select id="t-freq" name="freq">' + freqOpts('daily') + '</select><button class="btn primary">' + tx('Hinzufügen') + '</button></form></div>' : '')
    + '</div></div>');
}
function viewAdminLabel() {
  const s = app.state.settings;
  const ro = LOCAL ? ' readonly' : '';
  return adminFrame('label', '<form class="card form" data-form="settings"><h2>' + tx('Etikettgröße') + '</h2><p class="hint">' + tx('Muss zur Rolle im Drucker passen. Der Inhalt ist für 58 × 40 mm ausgelegt; bei kleineren Größen bitte einen Probedruck machen.') + '</p>'
    + (window.HaccpNative ? '' : '<p class="hint">' + tx('Android-App für das Tablet: ') + '<a href="/download" target="_blank" rel="noopener">' + tx('aktuelle Version herunterladen') + '</a></p>')
    + '<p class="hint">' + tx('Bildschirm') + ': ' + innerWidth + ' × ' + innerHeight + ' · ' + tx('Dichte') + ' ' + (window.devicePixelRatio || 1) + ' · ' + tx('Vorschau-Zoom') + ' ' + PREVIEW_ZOOM.toFixed(2) + '</p>'
    + '<div class="form-grid"><div class="field"><label for="l-w">' + tx('Breite in mm') + '</label><input id="l-w" name="labelW" type="number" min="30" max="120" required value="' + esc(s.labelW) + '"' + ro + '></div>'
    + '<div class="field"><label for="l-h">' + tx('Höhe in mm') + '</label><input id="l-h" name="labelH" type="number" min="20" max="120" required value="' + esc(s.labelH) + '"' + ro + '></div></div>'
    + (LOCAL ? '<p class="hint">' + tx('Die Etikettgröße wird in der Zentrale (Web) für alle Tablets eingestellt.') + '</p>' : '')
    + '<div class="btn-row end"><button type="button" class="btn" data-a="printTest">' + tx('Probedruck') + '</button>' + (LOCAL ? '' : '<button class="btn primary">' + tx('Speichern') + '</button>') + '</div></form>');
}
// --- Label printer of this tablet (app only) ----------------------------------
const CONN_TEXT = { usb: 'USB', lan: 'Netzwerk', bt: 'Bluetooth', log: 'Test' };
function viewAdminPrinter() {
  const pr = app.printer;
  const cur = labelPrinter();
  const where = p => CONN_TEXT[p.conn] + (p.address ? ' · ' + p.address : '') + (p.mac ? ' · ' + p.mac : '');
  const current = cur
    ? '<div class="card form"><h2>' + esc(cur.name) + '</h2><p class="hint">' + esc(where(cur)) + '</p>'
      + (pr.status ? '<p class="printer-status' + (pr.status.ok ? ' ok' : ' bad') + '">' + esc(pr.status.text) + '</p>' : '')
      + '<form data-form="printerSettings" class="form-grid">'
      + '<div class="field"><label for="p-gap">' + tx('Abstand zwischen Etiketten (mm)') + '</label><input id="p-gap" name="gapMm" type="number" step="0.5" min="0" max="10" value="' + esc(cur.gapMm) + '"></div>'
      + '<div class="field"><label for="p-off">' + tx('Versatz (mm)') + '</label><input id="p-off" name="offsetMm" type="number" step="0.5" min="-10" max="10" value="' + esc(cur.offsetMm) + '"></div>'
      + '<div class="field"><label for="p-den">' + tx('Druckdichte (0–15)') + '</label><input id="p-den" name="density" type="number" min="0" max="15" value="' + esc(cur.density) + '"></div>'
      + '<label class="check"><input type="checkbox" name="flip" value="1"' + (cur.flip ? ' checked' : '') + '>' + tx('Um 180° drehen') + '</label>'
      + '<div class="btn-row end full"><button type="button" class="btn" data-a="printerForget">' + tx('Entfernen') + '</button><button type="button" class="btn" data-a="printerStatus">' + tx('Status prüfen') + '</button><button type="button" class="btn" data-a="printTest">' + tx('Probedruck') + '</button><button class="btn primary">' + tx('Speichern') + '</button></div></form></div>'
    : '<div class="card form"><h2>' + tx('Kein Drucker eingerichtet') + '</h2><p class="hint">' + tx('Ohne Drucker öffnet sich beim Drucken das Android-Druckfenster.') + '</p></div>';
  const list = pr.found.length
    ? pr.found.map(p => '<button class="list-row" data-a="printerUse" data-id="' + esc(p.id) + '"><div><p class="name">' + esc(p.name) + '</p><p class="sub">' + esc(where(p)) + '</p></div><span class="tag">' + tx('Verwenden') + '</span></button>').join('')
    : '<p class="hint pad">' + tx(pr.searching ? 'Suche läuft …' : 'Noch nichts gesucht.') + '</p>';
  return adminFrame('printer', '<div class="split list-left fill"><section class="stack tight"><div class="title-row"><h1 class="title">' + tx('Drucker suchen') + '</h1></div>'
    + '<div class="btn-row">' + ['usb', 'lan', 'bt'].map(m => '<button class="btn" data-a="printerSearch" data-id="' + m + '"' + (pr.searching ? ' disabled' : '') + '>' + tx(CONN_TEXT[m]) + '</button>').join('')
    + (window.HaccpNative.debug && window.HaccpNative.debug() ? '<button class="btn ghost" data-a="printerSearch" data-id="log">' + tx('Testdrucker') + '</button>' : '') + '</div>'
    + '<div class="card list-rows site-rows">' + list + '</div>'
    + '<form class="card form" data-form="printerIp"><div class="form-grid"><div class="field"><label for="p-ip">' + tx('Oder IP-Adresse') + '</label><input id="p-ip" name="address" inputmode="decimal" placeholder="192.168.1.50" required></div>'
    + '<div class="field"><label for="p-port">' + tx('Port') + '</label><input id="p-port" name="port" type="number" value="9100"></div></div><div class="btn-row end"><button class="btn">' + tx('Verwenden') + '</button></div></form></section>'
    + '<section class="stack tight">' + current
    + '<p class="hint">' + tx('Sunmi NT320: vorher in den Etikettenmodus schalten (Netzwerktaste gedrückt halten und Leiser drücken; eine Ansage bestätigt den Modus). Nötig ist Firmware 4.1.19 oder neuer. Die Druckerwahl gilt nur für dieses Tablet.') + '</p></section></div>');
}
function updateCardHtml() {
  const u = updateStatus();
  if (!u) return '';
  const when = ms => (ms ? fmtFull(new Date(ms).toISOString()) : '–');
  return '<h2>' + tx('App-Version') + '</h2><dl class="facts"><dt>' + tx('Installiert') + '</dt><dd>' + esc(u.current) + '</dd>'
    + '<dt>' + tx('In der Zentrale') + '</dt><dd>' + esc(u.versionName || '–') + '</dd>'
    + '<dt>' + tx('Zuletzt geprüft') + '</dt><dd>' + esc(when(u.checkedAt)) + '</dd></dl>'
    + (u.error ? '<div class="notice err">' + esc(u.error) + '</div>' : '')
    + '<div class="btn-row end"><button class="btn" data-a="updateCheck"' + (app.updateChecking ? ' disabled' : '') + '>' + tx('Nach Updates suchen') + '</button>'
    + (u.available ? '<button class="btn primary" data-a="updateInstall"' + (app.updating ? ' disabled' : '') + '>' + tx('Installieren') + ' ' + esc(u.versionName) + '</button>' : '') + '</div>';
}
function viewAdminSync() {
  const d = syncStatus() || {};
  const when = ms => (ms ? fmtFull(new Date(ms).toISOString()) : '–');
  const warn = syncWarning();
  return adminFrame('backup', '<div class="split fill"><div class="card form backup-card"><h2>' + tx('Abgleich mit der Zentrale') + '</h2>'
    + (warn ? '<div class="notice err">' + esc(warn) + '</div>' : '')
    + '<dl class="facts"><dt>' + tx('Zentrale') + '</dt><dd>' + esc(d.url || '–') + '</dd>'
    + '<dt>' + tx('Gekoppelt seit') + '</dt><dd>' + esc(d.paired ? when(d.pairedAt) : tx('nicht gekoppelt')) + '</dd>'
    + '<dt>' + tx('Letzter Abgleich') + '</dt><dd>' + esc(when(d.lastSync)) + '</dd></dl>'
    + '<p class="hint">' + tx('Nach jeder Änderung sendet das Tablet innerhalb von etwa 2 Minuten, ohne Internet sobald es wieder da ist. Etikettgröße und Zugänge kommen stündlich aus der Zentrale, ebenso Produktänderungen, die dort für diesen Standort gemacht wurden.') + '</p>'
    + (d.paired ? '<div class="btn-row end"><button class="btn primary" data-a="syncNow">' + tx('Jetzt abgleichen') + '</button></div>' : '') + updateCardHtml() + '</div>'
    + (d.paired ? '' : '<form class="card form" data-form="pair"><h2>' + tx('Neu koppeln') + '</h2><p class="hint">' + tx('Code aus der Zentrale beim Standort „Tablet koppeln“. Die Einträge auf diesem Tablet bleiben erhalten.') + '</p>'
      + '<div class="field"><label for="pair-code">' + tx('Kopplungscode') + '</label><input id="pair-code" name="code" class="pair-input" required maxlength="9" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX"></div>'
      + '<div class="btn-row end"><button class="btn primary">' + tx('Koppeln') + '</button></div></form>') + '</div>');
}
function viewNotFound(msg, back) {
  return topbar({ title: 'HACCP-Etiketten', back: back || '#/station' }) + '<main class="page"><div class="card empty">' + esc(msg) + '</div></main>';
}

// --- Router ---------------------------------------------------------------
const go = hash => {
  if (location.hash === hash) render();
  else location.hash = hash;
};
const routeParts = () => (location.hash || '#/').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
const routeName = () => routeParts()[0] || '';
function render() {
  const root = $('#app');
  document.documentElement.lang = app.lang || 'de';
  if (!app.token || !app.state) {
    const setupDone = !LOCAL || window.HaccpLocal.ready();
    if (setupDone && !app.token && !app.staff && !app.loginError) loadStaff();
    root.className = '';
    root.innerHTML = viewLogin();
    return;
  }
  root.className = 'screen';
  const [name, a, b] = routeParts();
  let html;
  const own = app.state.myTrainings || [];
  // Open trainings first: they can be put off for a few days, then nothing else works until they are signed.
  if (own.length && (own.some(t => t.blocking) || !app.trainingLater)) html = viewTrainingGate(own);
  else if (name === 'produkte' && STATION[a]) html = viewProducts(a);
  else if (name === 'drucken' && STATION[a]) html = viewPrint(a, b);
  else if (name === 'protokoll') html = viewProtocol();
  else if (name === 'faellig') html = viewDue();
  else if (name === 'temperatur') html = a === 'verlauf' ? viewTempLog() : viewTemp();
  else if (name === 'reinigung') html = a === 'verlauf' ? viewCleanLog() : viewClean();
  else if (name === 'kontrolle') html = viewReport();
  else if (name === 'admin') {
    if (!isAdmin()) { go('#/station'); return; }
    const tab = ADMIN_TABS.find(t => t.id === a && t.show()) || ADMIN_TABS[0];
    app.admin.tab = tab.id;
    html = tab.view();
  } else html = viewStation();
  root.innerHTML = html;
}
async function onRoute() {
  const [name, a] = routeParts();
  if (app.admin.routeTab !== (name === 'admin' ? a || 'products' : null)) {
    app.admin.routeTab = name === 'admin' ? a || 'products' : null;
    app.admin.draft = null;
  }
  window.scrollTo(0, 0);
  if (app.token && app.state && (!name || name === '')) { go('#/station'); return; }
  render();
  if (app.token && app.state && name === 'protokoll') {
    if (a) {
      const res = await call('/api/labels/' + encodeURIComponent(a));
      app.log.selected = res ? res.label : null;
    } else {
      app.log.selected = null;
    }
    await loadLog();
  }
  if (app.token && app.state && name === 'temperatur' && a === 'verlauf') await loadTempLog();
  if (app.token && app.state && name === 'reinigung' && a === 'verlauf') await loadCleanLog();
  if (app.token && app.state && name === 'kontrolle') await loadReport();
}
window.addEventListener('hashchange', onRoute);

async function loadStaff(quiet) {
  const before = JSON.stringify([app.staff, app.board]);
  try {
    const res = await request('/api/staff');
    app.staff = res.staff;
    app.board = res.board || null;
    app.site = res.site || null;
    app.brand = res.brand || '';
    app.loginError = '';
  } catch (e) {
    if (quiet) return; // keep the current list, try again later
    app.staff = [];
    app.loginError = e.message;
  }
  if (!app.token && JSON.stringify([app.staff, app.board]) !== before) render();
}

// --- Actions --------------------------------------------------------------
const actions = {
  async login(el) {
    const res = await call('/api/login', { staffId: el.dataset.id });
    if (!res) return;
    app.token = res.token;
    store.set('token', res.token);
    touch();
    go('#/station');
  },
  retryStaff() { app.loginError = ''; app.staff = null; render(); },
  logout() { logout(); },
  closeModal() { closeModal(); },
  // The product form stays open on a stray tap, so typed values are not lost.
  modalBack(el, e) { if (e.target === el && !$('.modal.wide')) closeModal(); },
  modalCustom(el) { const fn = modalHandlers[el.dataset.key]; if (fn) fn(); },
  scanDialog(el) { openScanDialog(el.dataset.title); },
  startCamera(el) { startCamera(el); },
  openAdmin() {
    if (isAdmin()) return go('#/admin/' + firstAdminTab());
    if (LOCAL) {
      return openModal('<h2>Verwaltung</h2><div class="stack tight"><form data-form="adminLogin" class="stack tight">'
        + '<div class="field"><label for="a-user">Benutzername</label><input id="a-user" name="username" autocomplete="off" autocapitalize="none" spellcheck="false" required data-autofocus></div>'
        + '<div class="field"><label for="a-pass">Passwort</label><input id="a-pass" name="password" type="password" autocomplete="off" required></div>'
        + '<div class="btn-row end"><button type="button" class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary">Anmelden</button></div></form>'
        + '<details class="pin-login"><summary>Mit Notfall-PIN öffnen</summary><form data-form="adminLogin" class="stack tight"><div class="field"><label for="pin">Notfall-PIN des Standorts</label><input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="off" required></div>'
        + '<div class="btn-row end"><button class="btn">Mit PIN öffnen</button></div></form></details>'
        + '<p class="hint">Zugang aus der Zentrale, funktioniert auch ohne Internet.</p></div>');
    }
    openModal('<h2>Admin-Bereich</h2><form data-form="adminLogin" class="stack tight"><div class="field"><label for="pin">Admin-PIN</label><input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="off" required data-autofocus></div>'
      + '<div class="btn-row end"><button type="button" class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary">Öffnen</button></div></form>');
  },
  group(el) { app.group = el.dataset.g; render(); },
  pickState(el) { app.print.state = el.dataset.k; render(); },
  openOrder() { openOrder(); },
  orderProvider(el) {
    const o = app.order;
    o.ref = $('#o-ref').value;
    o.provider = el.dataset.k;
    try { localStorage.setItem(ORDER_KEY, o.provider); } catch (e) { /* remembered only for now */ }
    openModal(orderFormHtml(), 'order-modal');
  },
  orderQty(el) {
    const o = app.order;
    o.qty = Math.min(20, Math.max(1, o.qty + Number(el.dataset.d)));
    $('#o-qty').textContent = o.qty;
    $('#o-print span').textContent = tx(printText(o.qty));
  },
  qty(el) {
    app.print.qty = Math.min(50, Math.max(1, app.print.qty + Number(el.dataset.d)));
    render();
  },
  async printLabel(el) {
    const d = app.print;
    el.disabled = true;
    const res = await call('/api/labels', { opId: d.opId, productId: d.productId, station: d.station, state: d.state, qty: d.qty });
    if (!res) { el.disabled = false; return; }
    printLabel(res.label, d.qty);
    toast('Etikett #' + res.label.no + ' erstellt.');
    const station = d.station;
    app.print = null;
    go('#/produkte/' + station);
  },
  logDays(el) { app.log.days = Number(el.dataset.days); app.log.due = false; render(); loadLog(); },
  logDue() { app.log.due = !app.log.due; render(); loadLog(); },
  selectLabel(el) { go('#/protokoll/' + el.dataset.no); },
  reprint() {
    const l = app.log.selected;
    openModal('<h2>' + esc(l.name) + ' erneut drucken</h2><form data-form="reprint" class="stack tight"><div class="field"><label for="rq">Anzahl Etiketten</label><input id="rq" name="qty" type="number" min="1" max="50" value="1" required data-autofocus></div>'
      + '<p class="hint">Daten bleiben wie auf dem Original. Der Nachdruck wird protokolliert.</p><div class="btn-row end"><button type="button" class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary">Drucken</button></div></form>');
  },
  closeSelected(el) {
    confirmClose(app.log.selected, el.dataset.how, label => { app.log.selected = label; renderLogParts(); loadLog(); });
  },
  closeDue(el) {
    const label = app.state.openLabels.find(l => l.no === el.dataset.no);
    if (label) confirmClose(label, el.dataset.how, () => render());
  },
  pickDevice(el) { pickDevice(el.dataset.id); render(); },
  repRange(el) {
    const n = el.dataset.n;
    app.rep.range = n === 'month' ? 'month' : Number(n);
    if (!app.rep.range) { const p = { from: dayKey(now() - 29 * 864e5), to: dayKey(now()) }; app.rep.from = p.from; app.rep.to = p.to; }
    app.rep.data = null;
    render();
    loadReport();
  },
  repChapter(el) {
    app.rep.chapter = el.dataset.c;
    render();
  },
  printReport() { printReport(); },
  tlogRange(el) {
    const l = app.tlog;
    const n = Number(el.dataset.n);
    if (!n && l.range) Object.assign(l, tlogPeriod());
    l.range = n;
    render();
    loadTempLog();
  },
  pickArea(el) { app.clean.areaId = el.dataset.id; render(); },
  startTraining(el) { openTraining(el.dataset.staff, el.dataset.training); },
  ownTraining(el) { openTraining(null, el.dataset.training, true); },
  laterTraining() { app.trainingLater = true; render(); },
  signClear() { if (signPad) signPad.clear(); },
  async signSave(el) {
    if (!signPad || !signPad.drawn) return;
    el.disabled = true;
    const res = await call(el.dataset.self ? '/api/training-self' : '/api/admin/training-sign', { staffId: el.dataset.staff, trainingId: el.dataset.training, lang: el.dataset.lang, read: true, startedAt: signPad.startedAt, signature: signPad.image() });
    if (!res) { el.disabled = false; return; }
    signPad = null;
    closeModal();
    toast(tx('Schulung unterschrieben.'));
    render();
  },
  taskPhoto(el) { openTaskPhoto(app.state.tasks.find(t => t.id === el.dataset.id)); },
  editTaskPhoto(el) { openPhotoDialog(app.state.tasks.find(t => t.id === el.dataset.id)); },
  async photoCamera(el) {
    const video = $('.photo-box video');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (!video || !video.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
      stopCamera();
      cameraStream = stream;
      video.srcObject = stream;
      video.hidden = false;
      $('.photo-box img').hidden = true;
      const empty = $('.photo-box .hint');
      if (empty) empty.hidden = true;
      await video.play();
      el.hidden = true;
      $('[data-a="photoShot"]').hidden = false;
    } catch (e) {
      toast(tx('Kamera nicht verfügbar. Bitte „Aus Galerie“ nutzen.'), true);
    }
  },
  photoShot(el) {
    const video = $('.photo-box video');
    if (!video || !video.videoWidth) return;
    photoDraft = shrinkPhoto(video, video.videoWidth, video.videoHeight);
    stopCamera();
    showPhoto(photoDraft);
    el.hidden = true;
    $('[data-a="photoCamera"]').hidden = false;
    $('[data-a="photoSave"]').disabled = false;
  },
  async photoSave(el) {
    if (!photoDraft) return;
    el.disabled = true;
    const res = await call('/api/admin/task-photo', { id: el.dataset.id, photo: photoDraft });
    if (!res) { el.disabled = false; return; }
    photoDraft = null;
    closeModal();
    toast(tx('Foto gespeichert.'));
    render();
  },
  async photoRemove(el) {
    const res = await call('/api/admin/task-photo', { id: el.dataset.id, photo: '' });
    if (!res) return;
    closeModal();
    toast(tx('Foto entfernt.'));
    render();
  },
  async cleanDone(el) {
    el.disabled = true;
    const res = await call('/api/cleanings', { opId: opId(), taskId: el.dataset.id });
    if (!res) { el.disabled = false; return; }
    toast(res.entry.taskName + ': erledigt.');
    render();
  },
  clogRange(el) {
    const l = app.clog;
    const n = Number(el.dataset.n);
    if (!n && l.range) Object.assign(l, clogPeriod());
    l.range = n;
    render();
    loadCleanLog();
  },
  clogExport() {
    if (!clogEntries().length) return toast('Keine Einträge zum Exportieren.', true);
    const period = clogPeriod();
    downloadCsv(clogCsv(), 'reinigung_' + period.from + '_' + period.to + '.csv');
  },
  editArea(el) { app.admin.draft = clone(app.state.areas.find(a => a.id === el.dataset.id)); render(); },
  async toggleArea() {
    const d = app.admin.draft;
    const res = await call('/api/admin/area', { id: d.id, name: d.name, active: !d.active });
    if (res) { app.admin.draft = clone(app.state.areas.find(a => a.id === d.id)); render(); }
  },
  async toggleTask(el) {
    const t = app.state.tasks.find(x => x.id === el.dataset.id);
    const res = await call('/api/admin/task', { id: t.id, name: t.name, freq: t.freq, active: !t.active });
    if (res) render();
  },
  printArea() {
    const d = app.admin.draft;
    printHtml(areaLabelHtml(d), { type: 'area', area: d, qr: areaQr(d.id) });
  },
  tlogExport() {
    if (!app.tlog.rows.length) return toast('Keine Messungen zum Exportieren.', true);
    const period = tlogPeriod();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tlogCsv()], { type: 'text/csv;charset=utf-8' }));
    a.download = 'temperaturen_' + period.from + '_' + period.to + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
  tempStep(el) {
    const device = app.state.devices.find(d => d.id === app.temp.deviceId);
    const cur = parseTemp(app.temp.value);
    const last = app.state.temps.filter(t => t.deviceId === device.id).pop();
    const base = cur != null ? cur + Number(el.dataset.d) : last ? last.value : device.maxC;
    app.temp.value = String(Math.round(base * 10) / 10).replace('.', ',');
    $('#temp-value').value = app.temp.value;
    syncTempPanel(device);
  },
  tempAction(el) {
    app.temp.action = el.dataset.v;
    syncTempPanel(app.state.devices.find(d => d.id === app.temp.deviceId));
  },
  async saveTemp(el) {
    const t = app.temp;
    el.disabled = true;
    const res = await call('/api/temps', { opId: t.opId, deviceId: t.deviceId, value: parseTemp(t.value), action: t.action });
    if (!res) { el.disabled = false; return; }
    toast(res.entry.deviceName + ': ' + fmtC(res.entry.value) + ' gespeichert.');
    app.temp = { deviceId: null, value: '', action: '', opId: null };
    render();
  },
  openQuick(el) { openQuick(el.dataset.station); },
  quickState(el) {
    app.quick.state = el.dataset.k;
    document.querySelectorAll('.quick-states .toggle').forEach(b => {
      b.classList.toggle('on', b === el);
      b.setAttribute('aria-pressed', b === el);
    });
  },
  quickAllergen(el) {
    const d = app.quick;
    const on = !d.allergens.includes(el.dataset.c);
    d.allergens = on ? d.allergens.concat(el.dataset.c) : d.allergens.filter(c => c !== el.dataset.c);
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
  },
  quickQty(el) {
    const d = app.quick;
    d.qty = Math.min(50, Math.max(1, d.qty + Number(el.dataset.d)));
    $('#q-qty').textContent = d.qty;
    $('#q-print span').textContent = printText(d.qty);
  },
  // Allergens must be confirmed again: the earlier label may have been a different batch.
  quickReuse(el) {
    const i = app.state.quickItems.find(x => x.name === el.dataset.name);
    Object.assign(app.quick, { name: i.name, state: i.state, value: String(i.shelf.value), unit: i.shelf.unit, allergens: i.allergens.slice() });
    openModal(quickFormHtml(), 'wide');
  },
  promoteQuick(el) {
    const i = app.state.quickItems.find(x => x.name === el.dataset.name);
    const draft = emptyProduct();
    draft.name = i.name;
    draft.stations = i.stations.slice();
    draft.shelf[i.state] = i.shelf;
    draft.allergens = i.allergens.slice();
    openProductForm(draft);
  },
  async hideQuick(el) {
    const res = await call('/api/admin/quick-hide', { name: el.dataset.name });
    if (res) { toast(el.dataset.name + ' ausgeblendet.'); render(); }
  },
  toggleLang() {
    app.lang = app.lang !== 'de' ? 'de' : otherLang();
    render();
  },
  newProduct() { openProductForm(emptyProduct()); },
  editProduct(el) { openProductForm(clone(app.state.products.find(p => p.id === el.dataset.id))); },
  cancelProduct() { app.admin.draft = null; closeModal(); },
  toggleStation(el) {
    const d = app.admin.draft;
    const on = !d.stations.includes(el.dataset.s);
    d.stations = on ? d.stations.concat(el.dataset.s) : d.stations.filter(s => s !== el.dataset.s);
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
  },
  toggleAllergen(el) {
    const d = app.admin.draft;
    const on = !d.allergens.includes(el.dataset.c);
    d.allergens = on ? d.allergens.concat(el.dataset.c) : d.allergens.filter(c => c !== el.dataset.c);
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
  },
  async toggleProductActive() {
    readProductForm();
    const d = app.admin.draft;
    const res = await call('/api/admin/product', Object.assign({}, d, { active: !d.active }));
    if (res) { app.admin.draft = null; closeModal(); toast(d.name + (d.active ? ' deaktiviert.' : ' aktiviert.')); render(); }
  },
  newSimple() { app.admin.draft = null; render(); },
  editStaff(el) { app.admin.draft = clone(app.state.staff.find(p => p.id === el.dataset.id)); render(); },
  editDevice(el) { app.admin.draft = clone(app.state.devices.find(p => p.id === el.dataset.id)); render(); },
  async toggleStaffActive() {
    const d = app.admin.draft;
    const res = await call('/api/admin/staff', { id: d.id, name: d.name, lang: d.lang, active: !d.active });
    if (res) { app.admin.draft = null; render(); }
  },
  async toggleDeviceActive() {
    const d = app.admin.draft;
    const res = await call('/api/admin/device', { id: d.id, name: d.name, minC: d.minC, maxC: d.maxC, active: !d.active });
    if (res) { app.admin.draft = null; render(); }
  },
  printDevice() {
    const d = app.admin.draft;
    printHtml(deviceLabelHtml(d), { type: 'device', device: d, qr: deviceQr(d.id) });
  },
  updateInstall() { startUpdate(); },
  async updateCheck() {
    app.updateChecking = true;
    render();
    const r = await syncCall('updateChecked', () => window.HaccpNative.updateCheck());
    app.updateChecking = false;
    toast(!r.ok ? r.error : r.available ? tx('Update verfügbar.') : tx('Die App ist aktuell.'), !r.ok);
    render();
  },
  async syncNow() {
    toast(tx('Wird abgeglichen …'));
    const r = await syncCall('synced', () => window.HaccpNative.syncNow());
    toast(r.ok ? (r.changed ? tx('Abgeglichen, neue Daten aus der Zentrale.') : tx('Abgeglichen.')) : r.error, !r.ok);
    if (r.ok && r.changed) window.HaccpLocal.reload();
    render();
  },
  printerSearch(el) {
    app.printer.found = [];
    app.printer.searching = true;
    window.HaccpNative.printerSearch(el.dataset.id);
    render();
  },
  printerUse(el) {
    const p = app.printer.found.find(x => x.id === el.dataset.id);
    if (!p) return;
    app.printer.status = null;
    window.HaccpNative.printerUse(JSON.stringify(p));
    toast(tx('Verbinde …'));
    render();
  },
  printerStatus() { app.printer.status = { ok: true, text: tx('Wird geprüft …') }; window.HaccpNative.printerStatus(); render(); },
  printerForget() { window.HaccpNative.printerForget(); app.printer.status = null; render(); },
  printTest() {
    const t = new Date(now()).toISOString();
    const sample = { no: 'A-0000', name: 'Probedruck', state: 'open', station: 'pizza', createdAt: t, until: t, by: app.state.me.name, allergens: [] };
    printHtml(labelHtml(sample), { type: 'test', label: sample, qty: 1, qr: labelQr(sample.no) });
  }
};

function readProductForm() {
  const form = $('form[data-form="product"]');
  const d = app.admin.draft;
  if (!form || !d) return;
  const f = new FormData(form);
  d.name = String(f.get('name') || '');
  d.group = f.get('group');
  d.storage = f.get('storage') || '';
  d.source = f.get('source') || '';
  d.allergensChecked = !!f.get('allergensChecked');
  app.state.lists.states.forEach(k => {
    const value = String(f.get('shelf-' + k) || '').trim();
    d.shelf[k] = value === '' ? null : { value: Number(value), unit: f.get('unit-' + k) };
  });
}

const forms = {
  manualCode(f) { handleScan(f.get('code')); },
  order(f) {
    const o = app.order;
    const ref = String(f.get('ref') || '').trim().replace(/\s+/g, ' ');
    if (!ref) { $('#o-ref').focus(); return; }
    const order = { provider: o.provider, ref, brand: app.brand || (app.site && app.site.name) || '' };
    const pages = [];
    for (let i = 1; i <= o.qty; i++) pages.push(orderLabelHtml(order, i, o.qty));
    closeModal();
    app.order = null;
    printPages(pages);
  },
  async quick(f) {
    readQuickForm(f);
    const d = app.quick;
    const res = await call('/api/labels', {
      quick: true, opId: d.opId, name: d.name, station: d.station, state: d.state, qty: d.qty,
      shelf: { value: d.value, unit: d.unit }, allergens: d.allergens, allergensChecked: d.checked
    });
    if (!res) return;
    closeModal();
    printLabel(res.label, d.qty);
    toast('Etikett #' + res.label.no + ' erstellt.');
    app.quick = null;
    render();
  },
  async adminLogin(f) {
    const body = f.has('pin') ? { pin: f.get('pin') } : { username: f.get('username'), password: f.get('password') };
    const res = await call('/api/admin-login', body);
    if (!res) { const el = $(f.has('pin') ? '#pin' : '#a-pass'); if (el) { el.value = ''; el.focus(); } return; }
    finishAdminLogin(res);
  },
  async pair(f) {
    if (app.pairing) return;
    await pairTablet(f.get('code'));
  },
  async reprint(f) {
    const qty = Number(f.get('qty'));
    const l = app.log.selected;
    const res = await call('/api/labels/' + encodeURIComponent(l.no) + '/reprint', { qty });
    if (!res) return;
    closeModal();
    app.log.selected = res.label;
    renderLogParts();
    printLabel(res.label, qty);
  },
  async product() {
    readProductForm();
    const res = await call('/api/admin/product', app.admin.draft);
    if (!res) return;
    toast(app.admin.draft.name + ' gespeichert.');
    app.admin.draft = null;
    closeModal();
    render();
  },
  async staff(f) {
    const d = app.admin.draft || {};
    const res = await call('/api/admin/staff', { id: d.id || null, name: f.get('name'), lang: f.get('lang'), active: d.id ? d.active : true });
    if (res) { app.admin.draft = null; toast('Gespeichert.'); render(); }
  },
  async area(f) {
    const d = app.admin.draft || {};
    const res = await call('/api/admin/area', { id: d.id || null, name: f.get('name'), active: d.id ? d.active : true });
    if (!res) return;
    const name = String(f.get('name')).trim().toLowerCase();
    app.admin.draft = clone(app.state.areas.find(a => a.id === d.id) || app.state.areas.find(a => a.name.toLowerCase() === name && a.active));
    toast('Gespeichert.');
    render();
  },
  async task(f) {
    const res = await call('/api/admin/task', { areaId: app.admin.draft.id, name: f.get('name'), freq: f.get('freq') });
    if (res) { toast('Gespeichert.'); render(); }
  },
  async device(f) {
    const d = app.admin.draft || {};
    const res = await call('/api/admin/device', { id: d.id || null, name: f.get('name'), minC: f.get('minC'), maxC: f.get('maxC'), active: d.id ? d.active : true });
    if (res) { app.admin.draft = null; toast('Gespeichert.'); render(); }
  },
  printerSettings(f) {
    window.HaccpNative.printerSettings(JSON.stringify({ gapMm: Number(f.get('gapMm')), offsetMm: Number(f.get('offsetMm')), density: Number(f.get('density')), flip: f.get('flip') === '1' }));
    toast(tx('Gespeichert.'));
    render();
  },
  printerIp(f) {
    app.printer.status = null;
    window.HaccpNative.printerUse(JSON.stringify({ conn: 'lan', name: 'Drucker ' + f.get('address'), address: String(f.get('address')).trim(), port: Number(f.get('port')) || 9100 }));
    toast(tx('Verbinde …'));
    render();
  },
  async settings(f) {
    const res = await call('/api/admin/settings', { labelW: f.get('labelW'), labelH: f.get('labelH') });
    if (!res) return;
    $('#label-css').href = '/label.css?v=' + Date.now();
    toast('Gespeichert.');
    render();
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  if (el.tagName === 'TR' && e.target.closest('a')) return;
  const fn = actions[el.dataset.a];
  if (fn) fn(el, e);
});
document.addEventListener('submit', e => {
  const name = e.target.dataset.form;
  if (!name || !forms[name]) return;
  e.preventDefault();
  forms[name](new FormData(e.target));
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'q') {
    app.log.q = el.value.trim();
    clearTimeout(loadLog.t);
    loadLog.t = setTimeout(loadLog, 250);
  } else if (el.id === 'q-name') {
    app.quick.name = el.value;
    $('#q-matches').innerHTML = quickMatchesHtml();
  } else if (el.id === 'p-search') {
    app.admin.q = el.value;
    $('#product-rows').innerHTML = productRowsHtml();
  } else if (el.id === 'temp-value') {
    const device = app.state.devices.find(d => d.id === app.temp.deviceId);
    app.temp.value = el.value;
    syncTempPanel(device);
  }
});
document.addEventListener('change', e => {
  const key = e.target.dataset.filter;
  if (key) { app.log[key] = e.target.value; loadLog(); }
  const tkey = e.target.dataset.tfilter;
  if (tkey) { app.tlog[tkey] = e.target.value; loadTempLog(); }
  const ckey = e.target.dataset.cfilter;
  if (ckey) { app.clog[ckey] = e.target.value; loadCleanLog(); }
  const rkey = e.target.dataset.rfilter;
  if (rkey) { app.rep[rkey] = e.target.value; loadReport(); }
});

// --- Clock and refresh ----------------------------------------------------
// Time left before the automatic logout, shown on the Abmelden button.
function idleLeft() {
  const left = Math.max(0, IDLE_MS - (Date.now() - store.get('lastActive', Date.now())));
  const sec = Math.ceil(left / 1000);
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
setInterval(() => { document.querySelectorAll('[data-idle]').forEach(el => { el.textContent = idleLeft(); }); }, 1000);
function tickClock() {
  document.querySelectorAll('[data-clock]').forEach(el => { el.textContent = clockText(); });
  const preview = $('#label-preview');
  if (preview && app.print) preview.innerHTML = previewHtml(productById(app.print.productId), app.print);
  const time = $('[data-time]');
  if (time) time.textContent = fmtTime(now());
  const date = $('[data-date]');
  if (date) date.textContent = fmtDateLong(now());
}
setInterval(tickClock, 15000);

// Keeps counts on the start and due screens current; forms stay untouched.
setInterval(async () => {
  if (!app.token || !app.state || $('.modal-back')) return;
  const res = await call('/api/state');
  if (!res) return;
  setState(res);
  if (['', 'station', 'faellig'].includes(routeName())) render();
}, 60000);

// A tab can stay open for days without loading the page again. It reloads itself
// when the server has a newer version, but never over a half-filled form.
let loadedBuild = null;
async function checkVersion() {
  if (LOCAL) return; // the app's files only change with an app update
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const { build } = await res.json();
    if (!loadedBuild) { loadedBuild = build; return; }
    if (build && build !== loadedBuild && !$('.modal-back') && !app.temp.value) location.reload();
  } catch (e) { /* offline: next check */ }
  // The login screen of another device picks up new or deactivated staff.
  if (!app.token && app.staff && !app.loginError) loadStaff(true);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
window.addEventListener('pageshow', e => { if (e.persisted) checkVersion(); });
setInterval(checkVersion, 60000);
checkVersion();

// --- Start ----------------------------------------------------------------
async function start() {
  const last = store.get('lastActive', 0);
  if (app.token && Date.now() - last > IDLE_MS) endSession();
  if (app.token) {
    try {
      setState(await request('/api/state'));
      touch();
    } catch (e) {
      if (!(e instanceof AuthError)) toast(e.message, true);
      endSession();
    }
  }
  if (!app.token && location.hash !== '#/' && location.hash !== '') {
    history.replaceState(null, '', '#/');
  }
  onRoute();
}
start();
