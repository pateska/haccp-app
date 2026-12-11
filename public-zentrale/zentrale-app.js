'use strict';
// HACCP Zentrale - web pages for the owner and managers: products, restaurants, accesses,
// reports and backups. Desktop-first; the product table is edited in place with the keyboard.
(function () {
  const TOKEN_KEY = 'haccp.zentrale.token';
  const app = { token: sessionStorage.getItem(TOKEN_KEY), state: null, filter: { q: '', group: '', missing: false, test: false, inactive: false }, draft: null, rep: { siteId: '', chapter: 'summary', data: null }, backups: null, newRows: 0 };
  const PERM_TEXT = { staff: 'Personal', fridges: 'Kühlgeräte', cleaning: 'Reinigung', quick: 'Freie Etiketten', products: 'Produkte bearbeiten', reports: 'Kontrolle & Sicherungen' };
  const STATE_TEXT = { open: 'offen', thawed: 'aufgetaut', frozen: 'TK', made: 'hergestellt' };
  const STATE_TIP = { open: 'Nach dem Öffnen', thawed: 'Nach dem Auftauen', frozen: 'Eingefroren (−18 °C)', made: 'Nach dem Zubereiten' };
  const STATION_TEXT = { pizza: 'Pizza', pasta: 'Pasta' };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtFull = t => (t ? new Date(t).toLocaleString('de-AT', { timeZone: 'Europe/Vienna', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
  const fmtDay = t => new Date(t).toLocaleDateString('de-AT', { timeZone: 'Europe/Vienna', day: '2-digit', month: '2-digit', year: 'numeric' });
  const dayKey = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });
  const ago = t => {
    if (!t) return 'nie';
    const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
    if (m < 2) return 'gerade eben';
    if (m < 90) return 'vor ' + m + ' Min.';
    if (m < 48 * 60) return 'vor ' + Math.round(m / 60) + ' Std.';
    return 'vor ' + Math.round(m / 1440) + ' Tagen';
  };
  const isOwner = () => app.state && app.state.me.role === 'owner';
  const can = p => app.state && (isOwner() || app.state.me.perms.includes(p));
  const S = () => app.state;

  // --- Server ----------------------------------------------------------------------
  async function request(url, body) {
    const res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, app.token ? { authorization: 'Bearer ' + app.token } : {}),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && app.token) { logout(); throw new Error('Sitzung abgelaufen. Bitte neu anmelden.'); }
    if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
    if (data.state) app.state = data.state;
    else if (url === '/api/z/state') app.state = data;
    return data;
  }
  async function call(url, body) {
    try { return await request(url, body); } catch (e) { toast(e.message, true); return null; }
  }
  async function download(url, fallbackName) {
    const res = await fetch(url, { headers: { authorization: 'Bearer ' + app.token } });
    if (!res.ok) { const d = await res.json().catch(() => ({})); toast(d.error || 'Download fehlgeschlagen.', true); return; }
    const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || fallbackName;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function logout() {
    app.token = null;
    app.state = null;
    sessionStorage.removeItem(TOKEN_KEY);
    render();
  }

  // --- UI helpers ---------------------------------------------------------------------
  let toastTimer = null;
  function toast(text, err) {
    const t = $('#toast');
    t.textContent = text;
    t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ''; }, err ? 5000 : 2500);
  }
  function openModal(html, wide) {
    $('#modal-root').innerHTML = '<div class="overlay" data-close><div class="modal' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
    const f = $('#modal-root [data-autofocus]') || $('#modal-root input, #modal-root button');
    if (f) f.focus();
  }
  const closeModal = () => { $('#modal-root').innerHTML = ''; };
  const route = () => (location.hash.replace(/^#\/?/, '') || 'produkte').split('/')[0];

  // --- Views ------------------------------------------------------------------------------
  // Side menu: on a wide screen it stays as the person left it (localStorage); on a narrow one (phone) it is
  // closed by default, opens over the page and closes again when a page is chosen.
  const NAV_KEY = 'haccp.zentrale.nav';
  const narrow = window.matchMedia('(max-width: 760px)');
  const navOpen = () => (narrow.matches ? !!app.navOpenSmall : localStorage.getItem(NAV_KEY) !== 'closed');
  function syncNav() { const sh = $('.shell'); if (sh) sh.classList.toggle('nav-closed', !navOpen()); }
  narrow.addEventListener('change', () => { app.navOpenSmall = false; syncNav(); });

  function render() {
    const root = $('#app');
    if (!app.token || !app.state) {
      if (app.token && !app.state) { request('/api/z/state').then(render, () => logout()); root.innerHTML = '<div class="login"><p class="hint">Wird geladen …</p></div>'; return; }
      root.innerHTML = viewLogin();
      const u = $('#l-user');
      if (u) u.focus();
      return;
    }
    const pages = [
      ['produkte', 'Produkte', true],
      ['standorte', 'Standorte & Tablets', isOwner()],
      ['zugaenge', 'Zugänge', isOwner()],
      ['schulungen', 'Schulungen', isOwner()],
      ['berichte', 'Kontrolle & Sicherungen', can('reports')],
      ['einstellungen', 'Einstellungen', true]
    ].filter(p => p[2]);
    let r = route();
    if (!pages.some(p => p[0] === r)) r = 'produkte';
    const cfg = S().config;
    const view = { produkte: viewProducts, standorte: viewSites, zugaenge: viewUsers, schulungen: viewTrainings, berichte: viewReports, einstellungen: viewSettings }[r];
    root.innerHTML = '<div class="shell' + (navOpen() ? '' : ' nav-closed') + '"><div class="nav-back" data-a="toggleNav"></div><nav class="side"><div class="brand"><button class="nav-close" data-a="toggleNav" aria-label="Menü einklappen" title="Menü einklappen">‹</button>HACCP Zentrale<small>' + (cfg.settings && cfg.settings.brand ? esc(cfg.settings.brand) + ' · ' : '') + (cfg.mode === 'test' ? 'Testbetrieb' : 'Echtbetrieb') + '</small></div>'
      + pages.map(p => '<a href="#/' + p[0] + '" class="' + (p[0] === r ? 'on' : '') + '">' + p[1] + '</a>').join('')
      + '<div class="me"><span>Angemeldet: <strong>' + esc(S().me.name) + '</strong><br>' + esc(S().me.username) + ' · ' + (isOwner() ? 'Zentrale' : 'Leitung') + '</span><button data-a="logout">Abmelden</button></div></nav>'
      + '<main class="main"><button class="nav-open" data-a="toggleNav" aria-label="Menü öffnen">☰ Menü</button>' + view() + '</main></div>';
    if (r === 'produkte') afterProducts();
  }

  function viewLogin() {
    return '<div class="login"><form class="card" data-form="login"><h1>HACCP Zentrale</h1><p class="hint">Anmeldung für Zentrale und Leitung</p>'
      + '<div class="field"><label for="l-user">Benutzername</label><input id="l-user" name="username" autocomplete="username" required></div>'
      + '<div class="field"><label for="l-pass">Passwort</label><input id="l-pass" name="password" type="password" autocomplete="current-password" required></div>'
      + '<button class="btn primary">Anmelden</button></form></div>';
  }

  // --- Products -------------------------------------------------------------------------
  const shelfStr = sh => (sh ? sh.value + ' ' + sh.unit : '');
  function parseShelf(v) {
    const t = String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!t) return null;
    const m = /^(\d+)\s*(d|t|tag|tage|h|std|stunden?)?$/.exec(t);
    if (!m) throw new Error('Haltbarkeit „' + v + '“: z. B. „3 d“ oder „24 h“.');
    return { value: Number(m[1]), unit: /^(h|std|stunden?)$/.test(m[2] || '') ? 'h' : 'd' };
  }
  const hasShelf = p => Object.values(p.shelf || {}).some(Boolean);
  // What is still missing before a product is ready for a real kitchen.
  function missing(p) {
    const m = [];
    if (!hasShelf(p)) m.push('shelf');
    if (!p.storage) m.push('storage');
    if (hasShelf(p) && !p.source) m.push('source');
    if (!p.allergensChecked) m.push('allergens');
    return m;
  }
  const isTest = p => p.source === S().lists.testSource;
  // Each restaurant has its own product list; the page shows one at a time.
  function curSite() {
    const ids = Object.keys(S().productsBySite || {});
    if (!ids.includes(app.psite)) app.psite = ids[0] || '';
    return app.psite;
  }
  const siteInfo = id => S().config.sites.find(x => x.id === id) || {};
  const P = () => (S().productsBySite || {})[curSite()] || [];
  function visibleProducts() {
    const f = app.filter;
    const q = f.q.trim().toLowerCase();
    return P().filter(p => (f.inactive || p.active)
      && (!q || p.name.toLowerCase().includes(q))
      && (!f.group || p.group === f.group)
      && (!f.missing || missing(p).length)
      && (!f.test || isTest(p)))
      .sort((a, b) => S().lists.groups.indexOf(a.group) - S().lists.groups.indexOf(b.group) || a.name.localeCompare(b.name, 'de'));
  }
  function productRow(p) {
    const L = S().lists;
    const ro = !can('products');
    const dis = ro ? ' disabled' : '';
    const miss = p.id ? missing(p) : [];
    const test = p.id && isTest(p);
    const cls = c => (miss.includes(c) ? ' miss' : '') + (test && c !== 'storage' ? ' testval' : '');
    const opt = (list, v, empty) => (empty !== undefined ? '<option value="">' + empty + '</option>' : '') + list.map(x => '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
    return '<tr data-id="' + esc(p.id || '') + '" data-new="' + (p.id ? '' : p._new) + '" class="' + (p.active ? '' : 'inactive') + '">'
      + '<td class="c-name"><input name="name" value="' + esc(p.name) + '" maxlength="60" aria-label="Name"' + dis + '></td>'
      + '<td class="c-group"><select name="group" aria-label="Kategorie"' + dis + '>' + opt(L.groups, p.group, p.group ? undefined : '–') + '</select></td>'
      + '<td class="c-st">' + L.stations.map(s => '<label><input type="checkbox" name="st-' + s + '"' + ((p.stations || []).includes(s) ? ' checked' : '') + dis + '>' + STATION_TEXT[s] + '</label>').join('') + '</td>'
      + '<td class="c-sel' + cls('storage') + '"><select name="storage" aria-label="Lagerung"' + dis + '>' + opt(L.storage, p.storage, '–') + '</select></td>'
      + '<td class="c-sel' + cls('source') + '"><select name="source" aria-label="Quelle"' + dis + '>' + opt(L.sources, p.source, '–') + '</select></td>'
      + L.states.map(k => '<td class="c-shelf' + cls('shelf') + '"><input name="sh-' + k + '" value="' + esc(shelfStr(p.shelf && p.shelf[k])) + '" placeholder="–" aria-label="' + STATE_TIP[k] + '" title="' + STATE_TIP[k] + ': z. B. 3 d oder 24 h"' + dis + '></td>').join('')
      + '<td class="c-all' + cls('allergens') + '"><input name="allergens" value="' + esc((p.allergens || []).join(', ')) + '" placeholder="z. B. A, G" aria-label="Allergene" title="Buchstaben A–R, mit Komma getrennt"' + dis + '></td>'
      + '<td class="c-chk' + cls('allergens') + '"><input type="checkbox" name="allergensChecked"' + (p.allergensChecked ? ' checked' : '') + ' aria-label="Allergene geprüft"' + dis + '></td>'
      + '<td class="c-chk"><input type="checkbox" name="active"' + (p.active ? ' checked' : '') + ' aria-label="Aktiv"' + dis + '></td>'
      + '<td class="c-del">' + (ro ? '' : '<button type="button" class="del" data-a="deleteProduct" title="Produkt löschen" aria-label="Produkt löschen">×</button>') + '</td>'
      + '</tr>';
  }
  function viewProducts() {
    const L = S().lists;
    const f = app.filter;
    const list = visibleProducts();
    const all = P().filter(p => p.active);
    const si = siteInfo(curSite());
    const sites = S().config.sites;
    const incomplete = all.filter(p => missing(p).length).length;
    const tests = all.filter(isTest).length;
    const rows = (app.newProducts || []).map(productRow).join('') + list.map(productRow).join('');
    if (!sites.length) return '<div class="head"><h1>Produkte</h1></div><div class="card empty">Zuerst unter „Standorte & Tablets“ einen Standort anlegen. Jeder Standort hat seine eigene Produktliste.</div>';
    return '<div class="head"><h1>Produkte</h1>'
      + '<select data-a="pickSite" aria-label="Standort" class="site-pick">' + sites.map(x => '<option value="' + esc(x.id) + '"' + (x.id === curSite() ? ' selected' : '') + '>' + esc(x.name) + ' (' + esc(x.code) + ')</option>').join('') + '</select>'
      + '<span class="tag">' + all.length + ' aktiv</span>'
      + (incomplete ? '<span class="tag bad">' + incomplete + ' unvollständig</span>' : '<span class="tag good">alle vollständig</span>')
      + (tests ? '<span class="tag warn">' + tests + ' mit Testwerten</span>' : '') + '<span class="grow"></span>'
      + '<button class="btn" data-a="exportCsv">CSV exportieren</button>'
      + (can('products') ? '<label class="btn">CSV importieren<input type="file" accept=".csv,text/csv" data-a="importCsv" class="sr"></label><button class="btn primary" data-a="newProduct">+ Neues Produkt</button>' : '') + '</div>'
      + '<div class="filters"><input type="search" placeholder="Suchen …" data-f="q" value="' + esc(f.q) + '" aria-label="Suchen">'
      + '<select data-f="group" aria-label="Kategorie"><option value="">Alle Kategorien</option>' + L.groups.map(g => '<option' + (f.group === g ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select>'
      + '<span class="checks"><label><input type="checkbox" data-f="missing"' + (f.missing ? ' checked' : '') + '>nur unvollständige</label>'
      + '<label><input type="checkbox" data-f="test"' + (f.test ? ' checked' : '') + '>nur Testwerte</label>'
      + '<label><input type="checkbox" data-f="inactive"' + (f.inactive ? ' checked' : '') + '>inaktive zeigen</label></span>'
      + '<span class="grow"></span><span class="legend"><span class="l-miss">fehlt</span><span class="l-test">Testwert</span><span class="l-dirty">nicht gespeichert</span></span></div>'
      + '<p class="hint">Jeder Standort hat seine eigene Liste (andere Marken, andere Haltbarkeit). '
      + (si.hasTablet ? 'Dieser Standort hat ein Tablet: Änderungen hier kommen beim nächsten Abgleich dorthin (spätestens in einer Stunde)' + (si.pendingProducts ? ', <strong>' + si.pendingProducts + ' warten noch</strong>' : '') + '. Auf dem Tablet kann die Leitung sie ebenfalls ändern.'
        : 'Noch kein Tablet: die Liste wird hier vorbereitet und beim Koppeln übernommen.') + '</p>'
      + (can('products') ? '<p class="hint">Direkt in der Tabelle bearbeiten. Gespeichert wird beim Verlassen der Zeile oder mit Enter. Haltbarkeit als „3 d“ (Tage) oder „24 h“ (Stunden).</p>' : '<p class="hint">Nur lesen: Produkte bearbeiten darf die Zentrale oder eine Leitung mit diesem Recht.</p>')
      + '<div class="card flush"><div class="ptable-wrap"><table class="ptable"><thead><tr><th>Name</th><th>Kategorie</th><th>Stationen</th><th>Lagerung</th><th>Quelle</th>'
      + L.states.map(k => '<th title="' + STATE_TIP[k] + '">' + STATE_TEXT[k] + '</th>').join('') + '<th>Allergene</th><th title="Allergene geprüft">geprüft</th><th>aktiv</th><th></th></tr></thead>'
      + '<tbody>' + (rows || '<tr><td colspan="14" class="empty">Keine Produkte für diesen Filter.</td></tr>') + '</tbody></table></div></div>';
  }
  function afterProducts() {
    const n = $('tr[data-new].focus-me input[name=name]');
    if (n) { n.closest('tr').classList.remove('focus-me'); n.focus(); }
  }
  function rowBody(tr) {
    const L = S().lists;
    const v = name => $('[name="' + name + '"]', tr);
    const shelf = {};
    L.states.forEach(k => { shelf[k] = parseShelf(v('sh-' + k).value); });
    return {
      id: tr.dataset.id || null,
      name: v('name').value,
      group: v('group').value,
      stations: L.stations.filter(s => v('st-' + s).checked),
      storage: v('storage').value,
      source: v('source').value,
      shelf,
      allergens: v('allergens').value.toUpperCase().split(/[\s,;]+/).filter(Boolean),
      allergensChecked: v('allergensChecked').checked,
      active: v('active').checked
    };
  }
  function showRowError(tr, msg) {
    tr.classList.add('error');
    let e = tr.nextElementSibling;
    if (!e || !e.classList.contains('row-err')) { e = document.createElement('tr'); e.className = 'row-err'; e.innerHTML = '<td colspan="13"></td>'; tr.after(e); }
    e.firstChild.textContent = msg;
  }
  function clearRowError(tr) {
    tr.classList.remove('error');
    const e = tr.nextElementSibling;
    if (e && e.classList.contains('row-err')) e.remove();
  }
  const saving = new WeakMap();
  async function saveRow(tr) {
    if (!tr.classList.contains('dirty') || saving.get(tr)) return;
    let body;
    try { body = rowBody(tr); } catch (e) { showRowError(tr, e.message); return; }
    saving.set(tr, true);
    try {
      const res = await request('/api/z/product', Object.assign(body, { siteId: curSite() }));
      clearRowError(tr);
      tr.classList.remove('dirty');
      if (tr.dataset.new) app.newProducts = (app.newProducts || []).filter(p => String(p._new) !== tr.dataset.new);
      // Replace just this row, so the cursor stays where it is.
      const tmp = document.createElement('tbody');
      tmp.innerHTML = productRow(res.product);
      const fresh = tmp.firstChild;
      const focused = document.activeElement && tr.contains(document.activeElement) ? document.activeElement.name : null;
      tr.replaceWith(fresh);
      if (focused) { const el = $('[name="' + focused + '"]', fresh); if (el) el.focus(); }
      updateCounts();
      toast('Gespeichert: ' + res.product.name);
    } catch (e) {
      showRowError(tr, e.message);
    } finally {
      saving.delete(tr);
    }
  }
  function updateCounts() {
    const head = $('.main .head');
    if (!head) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = viewProducts();
    head.innerHTML = $('.head', tmp).innerHTML;
  }

  async function importCsv(file) {
    const csv = await file.text();
    const res = await call('/api/z/products/import', { csv, siteId: curSite() });
    if (!res) return;
    const r = res.result;
    const list = (title, items, cls) => (items.length ? '<h3>' + title + ' (' + items.length + ')</h3><p class="' + (cls || '') + '">' + items.map(esc).join(', ') + '</p>' : '');
    const errors = r.errors.length ? '<h3>Fehler (' + r.errors.length + ')</h3><div class="card flush"><table><thead><tr><th>Zeile</th><th>Produkt</th><th>Problem</th></tr></thead><tbody>'
      + r.errors.map(e => '<tr><td>' + e.line + '</td><td>' + esc(e.name || '') + '</td><td>' + esc(e.error) + '</td></tr>').join('') + '</tbody></table></div>' : '';
    const nothing = !r.created.length && !r.changed.length;
    app.pendingCsv = csv;
    openModal('<h2>CSV-Import prüfen</h2><p class="hint">' + esc(file.name) + ' · ' + r.same + ' Produkte unverändert</p>'
      + list('Neu', r.created) + list('Geändert', r.changed) + errors
      + (r.errors.length ? '<p class="notice err">Bitte die Fehler in der Datei korrigieren und erneut importieren. Es wird nichts übernommen, solange es Fehler gibt.</p>'
        : nothing ? '<p class="notice ok">Keine Änderungen.</p>' : '<p class="hint">Produkte, die nicht in der Datei stehen, bleiben unverändert.</p>')
      + '<div class="btns"><button class="btn" data-a="closeModal">Abbrechen</button>' + (!r.errors.length && !nothing ? '<button class="btn primary" data-a="applyCsv" data-autofocus>Übernehmen</button>' : '') + '</div>', true);
  }

  // --- Sites and tablets -------------------------------------------------------------------
  // Products from another restaurant, for one that has no tablet yet. Nothing is copied unless chosen.
  function copyFromHtml(d) {
    const own = d.id ? S().config.sites.find(x => x.id === d.id) : null;
    if (own && own.hasTablet) return '';
    const from = S().config.sites.filter(x => x.id !== d.id && ((S().productsBySite || {})[x.id] || []).length);
    if (!from.length) return '';
    return '<div class="field"><label for="s-copy">Produkte übernehmen von</label><select id="s-copy" name="copyFrom"><option value="">– nichts übernehmen –</option>'
      + from.map(x => '<option value="' + esc(x.id) + '">' + esc(x.name) + ' (' + (S().productsBySite[x.id] || []).length + ' Produkte)</option>').join('') + '</select>'
      + '<p class="hint">Nur solange hier kein Tablet gekoppelt ist. Danach in „Produkte“ anpassen (Marken, Haltbarkeit). Vorhandene Produkte mit gleichem Namen bleiben unverändert.</p></div>';
  }
  function viewSites() {
    const cfg = S().config;
    const d = app.draft && app.draft.kind === 'site' ? app.draft : { kind: 'site', id: null, name: '', code: '', active: true };
    const codeFor = id => S().codes.find(c => c.siteId === id);
    const rows = cfg.sites.map(s => '<tr class="' + (s.active ? '' : 'off') + (d.id === s.id ? ' sel' : '') + '">'
      + '<td><strong>' + esc(s.name) + '</strong><br><span class="hint mono">' + esc(s.code) + '</span></td>'
      + '<td>' + (s.devices.length ? s.devices.map(dev => '<div class="row"><span>' + esc(dev.name) + '</span><span class="tag ' + (dev.lastSyncAt && Date.now() - new Date(dev.lastSyncAt).getTime() < 26 * 36e5 ? 'good' : 'warn') + '">Abgleich ' + esc(ago(dev.lastSyncAt)) + '</span>'
        + '<button class="btn small" data-a="revoke" data-id="' + esc(dev.id) + '" data-name="' + esc(dev.name) + '">Entkoppeln</button></div>').join('') : '<span class="tag warn">kein Tablet</span>')
        + (codeFor(s.id) ? '<div class="hint">Code offen bis ' + esc(fmtFull(codeFor(s.id).exp).slice(-5)) + '</div>' : '') + '</td>'
      + '<td>' + (s.counts ? s.counts.labels + ' Etiketten · ' + s.counts.temps + ' Messungen · ' + s.counts.cleanings + ' Reinigungen<br><span class="hint">Stand ' + esc(fmtFull(s.dataAt)) + '</span>' : '<span class="hint">noch keine Daten</span>') + '</td>'
      + '<td><span class="tag' + (s.active ? ' good' : '') + '">' + (s.active ? 'aktiv' : 'inaktiv') + '</span></td>'
      + '<td class="row"><button class="btn small" data-a="editSite" data-id="' + esc(s.id) + '">Bearbeiten</button>' + (s.active ? '<button class="btn small dark" data-a="pair" data-id="' + esc(s.id) + '">Tablet koppeln</button>' : '') + '</td></tr>').join('');
    return '<div class="head"><h1>Standorte & Tablets</h1></div>'
      + '<div class="card flush"><table class="list"><thead><tr><th>Standort</th><th>Tablet</th><th>Daten</th><th>Status</th><th></th></tr></thead><tbody>'
      + (rows || '<tr><td colspan="5" class="empty">Noch keine Standorte.</td></tr>') + '</tbody></table></div>'
      + '<div class="grid2"><form class="card stack" data-form="site"><h2>' + (d.id ? 'Standort bearbeiten' : 'Neuer Standort') + '</h2>'
      + '<div class="field"><label for="s-name">Name</label><input id="s-name" name="name" required maxlength="60" value="' + esc(d.name) + '"></div>'
      + '<div class="field"><label for="s-code">Kürzel (steht auf jedem Etikett, z. B. W01)</label><input id="s-code" name="code" required maxlength="6" value="' + esc(d.code) + '"' + (d.id ? ' readonly' : '') + '></div>'
      + '<div class="field"><label for="s-pin">' + (d.id ? 'Neue Notfall-PIN (leer = unverändert)' : 'Notfall-PIN (6–12 Ziffern)') + '</label><input id="s-pin" name="pin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"' + (d.id ? '' : ' required') + '></div>'
      + (d.id ? '<span class="checks"><label><input type="checkbox" name="active"' + (d.active ? ' checked' : '') + '>aktiv</label></span>' : '')
      + copyFromHtml(d)
      + '<div class="row"><button class="btn primary">Speichern</button>' + (d.id ? '<button type="button" class="btn" data-a="newSite">Abbrechen</button>' : '') + '</div></form>'
      + '<div class="card stack"><h2>So wird ein Tablet gekoppelt</h2><p class="hint">1. „Tablet koppeln“ beim Standort drücken. Der Code gilt 30 Minuten und nur einmal.<br>2. Auf dem Tablet die HACCP-App öffnen und den Code eingeben.<br>3. Das Tablet holt Einstellungen und die vorbereitete Produktliste des Standorts und sendet seine Einträge ab jetzt hierher, auch wenn es zwischendurch offline war.</p>'
      + '<p class="hint">Tablet-App: ' + (S().apk ? '<a href="/download" target="_blank" rel="noopener">Version ' + esc(S().apk.versionName) + ' herunterladen</a> (Adresse auf dem Tablet öffnen: ' + esc(location.origin) + '/download)' : 'noch keine Version veröffentlicht.') + '</p>'
      + '<p class="hint">Pro Standort gibt es ein Tablet. Ein neu gekoppeltes Tablet ersetzt das alte und übernimmt dessen letzten Stand.</p>'
      + (S().revoked.length ? '<h3>Zuletzt entkoppelt</h3>' + S().revoked.slice().reverse().slice(0, 6).map(x => '<p class="hint">' + esc(x.name) + ' · ' + esc(fmtFull(x.revokedAt)) + '</p>').join('') : '') + '</div></div>';
  }
  function showPair(code, exp) {
    openModal('<h2>Tablet koppeln</h2><p class="hint">Auf dem Tablet unter „Kopplungscode“ eingeben:</p><div class="pair-code mono">' + esc(code.slice(0, 4) + '-' + code.slice(4)) + '</div>'
      + '<p class="hint">Gültig bis ' + esc(fmtFull(exp)) + ', nur einmal verwendbar.</p><div class="btns"><button class="btn primary" data-a="closeModal" data-autofocus>Fertig</button></div>');
  }

  // --- Accesses ------------------------------------------------------------------------------
  function viewUsers() {
    const cfg = S().config;
    const L = S().lists;
    const d = app.draft && app.draft.kind === 'user' ? app.draft
      : { kind: 'user', isNew: true, username: '', name: '', role: 'manager', siteIds: [], perms: ['staff', 'fridges', 'cleaning', 'reports'], active: true, lang: 'de' };
    const siteName = id => (cfg.sites.find(s => s.id === id) || {}).name || '?';
    const rows = cfg.users.map(u => '<tr data-a="editUser" data-id="' + esc(u.username) + '" class="' + (u.active ? '' : 'off') + (d.username === u.username && !d.isNew ? ' sel' : '') + '">'
      + '<td><strong>' + esc(u.name) + '</strong><br><span class="hint mono">' + esc(u.username) + '</span></td>'
      + '<td>' + (u.role === 'owner' ? 'Zentrale (alle Standorte)' : 'Leitung: ' + esc(u.siteIds.map(siteName).join(', '))) + '</td>'
      + '<td>' + (u.role === 'owner' ? 'alles' : esc(u.perms.map(p => PERM_TEXT[p]).join(', ') || '–')) + '</td>'
      + '<td><span class="tag' + (u.active ? ' good' : '') + '">' + (u.active ? 'aktiv' : 'inaktiv') + '</span>' + (u.hasPassword ? '' : ' <span class="tag bad">kein Passwort</span>') + '</td></tr>').join('');
    const manager = d.role === 'manager';
    return '<div class="head"><h1>Zugänge</h1><span class="grow"></span><button class="btn primary" data-a="newUser">+ Neuer Zugang</button></div>'
      + '<p class="hint">Mit diesen Zugängen meldet man sich hier im Web und auf dem Tablet in der Verwaltung an, dort auch ohne Internet. Änderungen erreichen das Tablet beim nächsten Abgleich.</p>'
      + '<div class="grid2"><div class="card flush"><table class="list"><thead><tr><th>Name</th><th>Rolle</th><th>Rechte</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + '<form class="card stack" data-form="user"><h2>' + (d.isNew ? 'Neuer Zugang' : 'Zugang bearbeiten') + '</h2>'
      + '<div class="field"><label for="u-user">Benutzername</label><input id="u-user" name="username" required maxlength="40" autocomplete="off" value="' + esc(d.username) + '"' + (d.isNew ? '' : ' readonly') + '></div>'
      + '<div class="field"><label for="u-name">Anzeigename</label><input id="u-name" name="name" maxlength="60" value="' + esc(d.name) + '"></div>'
      + '<div class="field"><label for="u-lang">Sprache der Tablet-Verwaltung</label><select id="u-lang" name="lang">' + [['de', 'Deutsch'], ['en', 'English'], ['hu', 'Magyar'], ['ar', 'العربية']].map(([v, t]) => '<option value="' + v + '"' + ((d.lang || 'de') === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>'
      + '<div class="field"><label for="u-role">Rolle</label><select id="u-role" name="role" data-a="roleChange"><option value="manager"' + (manager ? ' selected' : '') + '>Leitung eines oder mehrerer Standorte</option><option value="owner"' + (manager ? '' : ' selected') + '>Zentrale (alles)</option></select></div>'
      + (manager ? '<div class="field"><span class="lbl">Standorte</span><div class="checks">' + cfg.sites.map(s => '<label><input type="checkbox" name="siteIds" value="' + esc(s.id) + '"' + (d.siteIds.includes(s.id) ? ' checked' : '') + '>' + esc(s.name) + '</label>').join('') + '</div></div>'
        + '<div class="field"><span class="lbl">Rechte</span><div class="checks">' + L.perms.map(p => '<label><input type="checkbox" name="perms" value="' + p + '"' + (d.perms.includes(p) ? ' checked' : '') + '>' + PERM_TEXT[p] + '</label>').join('') + '</div></div>' : '')
      + '<div class="field"><label for="u-pass">' + (d.isNew ? 'Passwort (mind. 10 Zeichen)' : 'Neues Passwort (leer = unverändert)') + '</label><input id="u-pass" name="password" type="password" autocomplete="new-password" minlength="10"' + (d.isNew ? ' required' : '') + '></div>'
      + (d.isNew ? '' : '<span class="checks"><label><input type="checkbox" name="active"' + (d.active ? ' checked' : '') + '>aktiv</label></span>')
      + '<p class="hint">Das Passwort persönlich oder telefonisch weitergeben, nicht per E-Mail.</p>'
      + '<div class="row"><button class="btn primary">Speichern</button>' + (d.isNew ? '' : '<button type="button" class="btn" data-a="newUser">Abbrechen</button>') + '</div></form></div>';
  }
  function readUserForm(f) {
    const d = app.draft && app.draft.kind === 'user' ? app.draft : { isNew: true };
    return {
      isNew: !!d.isNew, username: f.get('username'), name: f.get('name'), role: f.get('role'),
      siteIds: f.getAll('siteIds'), perms: f.getAll('perms'), password: f.get('password') || '', lang: f.get('lang'),
      active: d.isNew ? true : f.get('active') === 'on'
    };
  }

  // --- Trainings: texts for the tablets; the signatures are in each restaurant's report ----------
  const TRAINING_KIND = { hygiene: 'Jährliche Hygieneschulung', onboarding: 'Erstunterweisung', allergen: 'Allergenschulung' };
  const validText = m => (m ? 'alle ' + m + ' Monate' : 'einmalig');
  function viewTrainings() {
    const list = S().config.trainings || [];
    const d = app.draft && app.draft.kind === 'training' ? app.draft
      : { kind: 'training', id: null, type: 'hygiene', title: '', validMonths: 12, text: '', textEn: '', active: true };
    const rows = list.map(t => '<tr data-a="editTraining" data-id="' + esc(t.id) + '" class="' + (t.active ? '' : 'off') + (d.id === t.id ? ' sel' : '') + '">'
      + '<td><strong>' + esc(t.title) + '</strong><br><span class="hint">' + esc(TRAINING_KIND[t.kind] || t.kind) + '</span></td><td>' + esc(validText(t.validMonths)) + '</td>'
      + '<td>Version ' + esc(t.version) + '<br><span class="hint">' + esc(t.updatedAt ? fmtFull(t.updatedAt) : '') + '</span></td><td>' + (t.textEn ? 'DE + EN' : 'DE') + '</td>'
      + '<td><span class="tag' + (t.active ? ' good' : '') + '">' + (t.active ? 'aktiv' : 'inaktiv') + '</span></td></tr>').join('');
    return '<div class="head"><h1>Schulungen</h1><span class="grow"></span>'
      + (list.length < 3 ? '<button class="btn" data-a="trainingTemplates">Vorlagen anlegen</button>' : '') + '<button class="btn primary" data-a="newTraining">+ Neue Schulung</button></div>'
      + '<p class="hint">Die Texte gehen mit dem nächsten Abgleich auf alle Tablets. Dort öffnet die Leitung unter Verwaltung → Schulungen die Schulung für eine Person; sie liest den Text und unterschreibt mit dem Finger. '
      + 'Wer was wann unterschrieben hat, steht im Kontrollbericht des Standorts. Die Vorlagen sind Entwürfe: bitte vor dem Echtbetrieb prüfen und anpassen.</p>'
      + '<div class="stack"><div class="card flush"><table class="list"><thead><tr><th>Schulung</th><th>Gültig</th><th>Stand</th><th>Sprache</th><th>Status</th></tr></thead><tbody>'
      + (rows || '<tr><td colspan="5" class="empty">Noch keine Schulungen. „Vorlagen anlegen“ übernimmt drei Entwürfe.</td></tr>') + '</tbody></table></div>'
      + '<form class="card stack" data-form="training"><h2>' + (d.id ? 'Schulung bearbeiten' : 'Neue Schulung') + '</h2>'
      + '<div class="row"><div class="field grow"><label for="t-title">Titel</label><input id="t-title" name="title" required maxlength="80" value="' + esc(d.title) + '"></div>'
      + '<div class="field"><label for="t-kind">Art</label><select id="t-kind" name="type">' + Object.keys(TRAINING_KIND).map(k => '<option value="' + k + '"' + (d.type === k ? ' selected' : '') + '>' + TRAINING_KIND[k] + '</option>').join('') + '</select></div>'
      + '<div class="field"><label for="t-months">Gültig (Monate, 0 = einmalig)</label><input id="t-months" name="validMonths" type="number" min="0" max="60" required value="' + esc(d.validMonths) + '"></div></div>'
      + '<div class="field"><label for="t-goal">Lernziel (steht im Schulungsnachweis)</label><input id="t-goal" name="goal" maxlength="300" value="' + esc(d.goal || '') + '"></div>'
      + '<p class="hint">Format: „# “ am Zeilenanfang = Überschrift, „- “ = Aufzählung, Leerzeile = neuer Absatz.</p>'
      + '<div class="field"><label for="t-text">Text (Deutsch)</label><textarea id="t-text" name="text" rows="14" required>' + esc(d.text) + '</textarea></div>'
      + '<div class="field"><label for="t-en">Text (English, optional – für Personen mit englischer Oberfläche)</label><textarea id="t-en" name="textEn" rows="8">' + esc(d.textEn) + '</textarea></div>'
      + (d.id ? '<span class="checks"><label><input type="checkbox" name="active"' + (d.active ? ' checked' : '') + '>aktiv</label></span>' : '')
      + '<p class="hint">Eine Textänderung ergibt eine neue Version. Bisherige Unterschriften bleiben gültig und zeigen ihre Version.</p>'
      + '<div class="row"><button class="btn primary">Speichern</button>' + (d.id ? '<button type="button" class="btn" data-a="newTraining">Abbrechen</button>' : '') + '</div></form></div>';
  }

  // --- Reports and backups -------------------------------------------------------------------
  function viewReports() {
    const sites = S().config.sites;
    if (!sites.length) return '<div class="head"><h1>Kontrolle & Sicherungen</h1></div><p class="empty">Noch keine Standorte.</p>';
    if (!sites.some(s => s.id === app.rep.siteId)) { app.rep.siteId = sites[0].id; app.rep.data = null; app.backups = null; }
    const site = sites.find(s => s.id === app.rep.siteId);
    if (!app.backups || app.backups.site.id !== site.id) loadBackups(site.id);
    const r = app.rep;
    const today = dayKey(Date.now());
    const dl = (day, format, text) => '<button class="btn small" data-a="dl" data-day="' + day + '" data-format="' + format + '">' + text + '</button>';
    const files = day => dl(day, 'json', 'JSON') + dl(day, 'labels', 'Etiketten') + dl(day, 'temps', 'Temperaturen') + dl(day, 'cleanings', 'Reinigung');
    const days = app.backups && app.backups.site.id === site.id ? app.backups.days : null;
    return '<div class="head"><h1>Kontrolle & Sicherungen</h1><span class="grow"></span><label class="sr" for="r-site">Standort</label><select id="r-site" data-a="repSite">'
      + sites.map(s => '<option value="' + esc(s.id) + '"' + (s.id === site.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + ')</option>').join('') + '</select></div>'
      + '<div class="card stack"><h2>Kontrollbericht</h2><p class="hint">Aus dem letzten Stand des Tablets (' + esc(site.dataAt ? fmtFull(site.dataAt) : 'noch keine Daten') + '). Einträge, die das Tablet noch nicht gesendet hat, fehlen.</p>'
      + '<form class="row" data-form="report"><div class="field"><label for="r-from">Von</label><input id="r-from" name="from" type="date" required value="' + esc(r.from || today.slice(0, 8) + '01') + '"></div>'
      + '<div class="field"><label for="r-to">Bis</label><input id="r-to" name="to" type="date" required value="' + esc(r.to || today) + '"></div>'
      + '<button class="btn primary" style="align-self:flex-end">Bericht anzeigen</button>' + (r.data ? '<button type="button" class="btn" style="align-self:flex-end" data-a="printReport">Drucken / als PDF</button>' : '') + '</form>'
      + (r.data ? '<div>' + HaccpReport.headHtml(r.data) + '</div><div class="rep-layout"><nav class="rep-nav">' + HaccpReport.CHAPTERS.map(c => '<button class="' + (r.chapter === c[0] ? 'sel' : '') + '" data-a="repChapter" data-c="' + c[0] + '">' + c[1] + '</button>').join('') + '</nav>'
        + '<section class="rep-body">' + HaccpReport.chapterHtml(r.data, r.chapter) + '</section></div>' : '') + '</div>'
      + '<div class="card stack"><h2>Sicherungen</h2><p class="hint">Der letzte Stand jedes Tages bleibt 400 Tage. CSV-Dateien öffnen direkt in Excel.</p>'
      + '<table class="list"><thead><tr><th>Stand</th><th>Größe</th><th>Herunterladen</th></tr></thead><tbody>'
      + (site.dataAt ? '<tr><td><strong>Aktuell</strong><br><span class="hint">' + esc(fmtFull(site.dataAt)) + '</span></td><td></td><td class="row">' + files('latest') + '</td></tr>' : '')
      + (days ? days.map(x => '<tr><td>' + esc(fmtDay(x.day + 'T12:00:00')) + '</td><td>' + Math.max(1, Math.round(x.size / 1024)) + ' KB</td><td class="row">' + files(x.day) + '</td></tr>').join('') : '<tr><td colspan="3" class="hint">Wird geladen …</td></tr>')
      + (days && !days.length && !site.dataAt ? '<tr><td colspan="3" class="empty">Noch keine Sicherungen.</td></tr>' : '') + '</tbody></table></div>';
  }
  async function loadBackups(siteId) {
    app.backups = { site: { id: siteId }, days: null };
    try { app.backups = await request('/api/z/backups?siteId=' + encodeURIComponent(siteId)); } catch (e) { toast(e.message, true); app.backups.days = []; }
    if (route() === 'berichte') render();
  }
  function printReport() {
    const d = app.rep.data;
    if (!d) return;
    $('#print-root').innerHTML = '<div class="report-print"><h1>HACCP-Kontrollbericht</h1>' + HaccpReport.headHtml(d)
      + HaccpReport.CHAPTERS.map(c => '<section><h2>' + c[1] + '</h2>' + HaccpReport.chapterHtml(d, c[0]) + '</section>').join('') + '</div>';
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); $('#print-root').innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  // --- Settings ----------------------------------------------------------------------------
  function viewSettings() {
    const cfg = S().config;
    const owner = isOwner();
    const mode = cfg.mode === 'test'
      ? '<div class="card stack"><div class="row"><h2>Testbetrieb</h2><span class="mode-test">TEST</span></div>'
        + '<p class="hint">Alle Etiketten tragen „TEST“, Berichte sind als Testdaten markiert. „Testdaten laden“ setzt Platzhalter-Haltbarkeiten und Allergene (als Testwert markiert) und legt auf den Tablets Kühlgeräte und einen Reinigungsplan an, wo noch keine sind.</p>'
        + (owner ? '<div class="row"><button class="btn" data-a="testData">Testdaten laden</button><button class="btn primary" data-a="goLive">Echtbetrieb starten …</button></div>' : '') + '</div>'
      : '<div class="card stack"><h2>Echtbetrieb</h2><p class="hint">Seit ' + esc(fmtFull(cfg.liveSince)) + '.</p></div>';
    const s = cfg.settings;
    return '<div class="head"><h1>Einstellungen</h1></div><div class="grid2">' + mode
      + (owner ? '<form class="card stack" data-form="settings"><h2>Betrieb und Etikett</h2>'
        + '<div class="field"><label for="e-brand">Name des Betriebs</label><input id="e-brand" name="brand" maxlength="60" placeholder="z. B. Pizzeria Muster" value="' + esc(s.brand || '') + '"></div>'
        + '<p class="hint">Erscheint in der Zentrale, auf den Tablets und in den Berichten. Größe der Etiketten auf allen Tablets:</p><div class="row">'
        + '<div class="field"><label for="e-w">Breite (mm)</label><input id="e-w" name="labelW" type="number" min="30" max="120" required value="' + esc(s.labelW) + '"></div>'
        + '<div class="field"><label for="e-h">Höhe (mm)</label><input id="e-h" name="labelH" type="number" min="20" max="120" required value="' + esc(s.labelH) + '"></div></div>'
        + '<div class="row"><button class="btn primary">Speichern</button></div></form>' : '')
      + '<form class="card stack" data-form="password"><h2>Eigenes Passwort</h2>'
      + '<div class="field"><label for="p-old">Bisheriges Passwort</label><input id="p-old" name="old" type="password" autocomplete="current-password" required></div>'
      + '<div class="field"><label for="p-new">Neues Passwort (mind. 10 Zeichen)</label><input id="p-new" name="password" type="password" autocomplete="new-password" minlength="10" required></div>'
      + '<div class="field"><label for="p-new2">Wiederholen</label><input id="p-new2" name="password2" type="password" autocomplete="new-password" minlength="10" required></div>'
      + '<div class="row"><button class="btn primary">Ändern</button></div></form>'
      + (owner ? '<div class="card stack"><h2>Protokoll der Zentrale</h2><div style="max-height:360px;overflow:auto"><table><tbody>'
        + S().audit.map(a => '<tr><td class="hint" style="white-space:nowrap">' + esc(fmtFull(a.at)) + '</td><td>' + esc(a.by) + '</td><td>' + esc(a.what) + '</td></tr>').join('') + '</tbody></table></div></div>' : '')
      + '</div>';
  }

  // --- Actions ---------------------------------------------------------------------------------
  const actions = {
    logout,
    // Only the class changes, so unsaved rows in the products table stay as they are.
    toggleNav() {
      if (narrow.matches) app.navOpenSmall = !app.navOpenSmall;
      else localStorage.setItem(NAV_KEY, navOpen() ? 'closed' : 'open');
      syncNav();
    },
    closeModal,
    newProduct() {
      const n = (app.newRows += 1);
      app.newProducts = [{ _new: n, id: null, name: '', group: app.filter.group || '', stations: ['pizza'], storage: '', source: '', shelf: {}, allergens: [], allergensChecked: false, active: true }].concat(app.newProducts || []);
      render();
      const tr = $('tr[data-new="' + n + '"]');
      if (tr) { tr.classList.add('dirty'); $('input[name=name]', tr).focus(); }
    },
    exportCsv() { download('/api/z/products.csv?siteId=' + encodeURIComponent(curSite()), 'produkte.csv'); },
    pickSite() {},
    async applyCsv() {
      const res = await call('/api/z/products/import', { csv: app.pendingCsv, apply: true, siteId: curSite() });
      if (!res) return;
      closeModal();
      app.pendingCsv = null;
      toast('Übernommen: ' + res.result.created.length + ' neu, ' + res.result.changed.length + ' geändert.');
      render();
    },
    editSite(el) { app.draft = Object.assign({ kind: 'site' }, S().config.sites.find(s => s.id === el.dataset.id)); render(); $('#s-name').focus(); },
    newSite() { app.draft = null; render(); },
    async pair(el) {
      const res = await call('/api/z/pair', { siteId: el.dataset.id });
      if (res) { render(); showPair(res.code, res.exp); }
    },
    revoke(el) {
      openModal('<h2>Tablet entkoppeln?</h2><p>„' + esc(el.dataset.name) + '“ kann danach nichts mehr senden und bekommt keine Änderungen mehr. Die Einträge auf dem Tablet bleiben dort erhalten; was es noch nicht gesendet hat, fehlt hier.</p>'
        + '<div class="btns"><button class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary" data-a="revokeYes" data-id="' + esc(el.dataset.id) + '">Entkoppeln</button></div>');
    },
    deleteProduct(el) {
      const tr = el.closest('tr');
      if (!tr.dataset.id) {
        app.newProducts = (app.newProducts || []).filter(p => String(p._new) !== tr.dataset.new);
        render();
        return;
      }
      const p = P().find(x => x.id === tr.dataset.id);
      openModal('<h2>Produkt löschen?</h2><p>„' + esc(p.name) + '“ verschwindet aus der Liste dieses Standorts und von seinem Tablet beim nächsten Abgleich. Bereits gedruckte Etiketten und Berichte bleiben vollständig, sie haben eine eigene Kopie der Angaben.</p>'
        + '<p class="hint">Nur vorübergehend nicht verwendet? Dann besser „aktiv“ abwählen.</p>'
        + '<div class="btns"><button class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary" data-a="deleteProductYes" data-id="' + esc(p.id) + '">Löschen</button></div>');
    },
    async deleteProductYes(el) {
      const res = await call('/api/z/product/delete', { id: el.dataset.id, siteId: curSite() });
      if (res) { closeModal(); toast('Produkt gelöscht.'); render(); }
    },
    async revokeYes(el) { if (await call('/api/z/device/revoke', { id: el.dataset.id })) { closeModal(); toast('Entkoppelt.'); render(); } },
    editUser(el) {
      const u = S().config.users.find(x => x.username === el.dataset.id);
      app.draft = Object.assign({ kind: 'user', isNew: false }, JSON.parse(JSON.stringify(u)));
      render();
    },
    newUser() { app.draft = null; render(); $('#u-user').focus(); },
    newTraining() { app.draft = null; render(); $('#t-title').focus(); },
    editTraining(el) {
      const t = (S().config.trainings || []).find(x => x.id === el.dataset.id);
      // kind marks the draft's page; the training's own kind travels as type.
      app.draft = Object.assign(JSON.parse(JSON.stringify(t)), { kind: 'training', type: t.kind });
      render();
    },
    async trainingTemplates() {
      const res = await call('/api/z/training-templates', {});
      if (res) { toast('Vorlagen angelegt. Bitte prüfen.'); render(); }
    },
    repChapter(el) { app.rep.chapter = el.dataset.c; render(); },
    printReport,
    dl(el) { download('/api/z/backup?' + new URLSearchParams({ siteId: app.rep.siteId, day: el.dataset.day, format: el.dataset.format }), 'sicherung'); },
    async testData() {
      const res = await call('/api/z/test-data', {});
      if (res) { toast(res.products + ' Produkte mit Testwerten. Die Tablets folgen beim nächsten Abgleich.'); render(); }
    },
    goLive() {
      openModal('<h2>Echtbetrieb starten</h2><p>Das gilt für <strong>alle Standorte</strong>:</p><ul><li>Alle Etiketten, Messungen und Reinigungen aus der Testphase werden auf den Tablets gelöscht, sobald sie den Abgleich bekommen. Jedes Tablet behält vorher eine Archivkopie, und die Test-Sicherungen hier werden beiseitegelegt.</li>'
        + '<li>Personal, Kühlgeräte und Reinigungsplan bleiben.</li><li>Etiketten tragen danach kein „TEST“ mehr.</li></ul>'
        + '<div class="btns"><button class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary" data-a="goLive2">Weiter</button></div>');
    },
    goLive2() {
      const tests = Object.values(S().productsBySite || {}).reduce((n, list) => n + list.filter(isTest).length, 0);
      openModal('<h2>Letzte Bestätigung</h2><form class="stack" data-form="goLive"><div class="field"><label for="g-confirm">Zur Bestätigung „ECHTBETRIEB“ eingeben</label><input id="g-confirm" name="confirm" autocomplete="off" required data-autofocus></div>'
        + (tests ? '<span class="checks"><label><input type="checkbox" name="clearTestValues" value="1" checked>Testwerte bei ' + tests + ' Produkten löschen (Haltbarkeit und Allergene müssen dann echt eingetragen werden)</label></span>' : '')
        + '<div class="btns"><button type="button" class="btn" data-a="closeModal">Abbrechen</button><button class="btn primary">Echtbetrieb starten</button></div></form>');
    }
  };
  const forms = {
    async login(f) {
      try {
        const res = await request('/api/z/login', { username: f.get('username'), password: f.get('password') });
        app.token = res.token;
        sessionStorage.setItem(TOKEN_KEY, res.token);
        render();
      } catch (e) { toast(e.message, true); }
    },
    async site(f) {
      const d = app.draft && app.draft.kind === 'site' ? app.draft : {};
      const res = await call('/api/z/site', { id: d.id || null, name: f.get('name'), code: f.get('code'), pin: f.get('pin'), active: d.id ? f.get('active') === 'on' : true, copyFrom: f.get('copyFrom') || null });
      if (res) { app.draft = null; toast(res.copied !== undefined ? 'Gespeichert, ' + res.copied + ' Produkte übernommen.' : 'Gespeichert.'); render(); }
    },
    async training(f) {
      const d = app.draft && app.draft.kind === 'training' ? app.draft : {};
      const res = await call('/api/z/training', { id: d.id || null, kind: f.get('type'), title: f.get('title'), validMonths: Number(f.get('validMonths')), goal: f.get('goal'),
        text: f.get('text'), textEn: f.get('textEn'), active: d.id ? f.get('active') === 'on' : true });
      if (res) { app.draft = null; toast('Gespeichert.'); render(); }
    },
    async user(f) {
      const res = await call('/api/z/user', readUserForm(f));
      if (res) { app.draft = null; toast('Gespeichert.'); render(); }
    },
    async report(f) {
      app.rep.from = f.get('from');
      app.rep.to = f.get('to');
      const res = await call('/api/z/report?' + new URLSearchParams({ siteId: app.rep.siteId, from: app.rep.from, to: app.rep.to }));
      if (res) { app.rep.data = res; render(); }
    },
    async settings(f) {
      if (await call('/api/z/settings', { brand: f.get('brand'), labelW: f.get('labelW'), labelH: f.get('labelH') })) { toast('Gespeichert.'); render(); }
    },
    async password(f) {
      if (f.get('password') !== f.get('password2')) { toast('Die neuen Passwörter stimmen nicht überein.', true); return; }
      const res = await call('/api/z/password', { old: f.get('old'), password: f.get('password') });
      if (res) { app.token = res.token; sessionStorage.setItem(TOKEN_KEY, res.token); toast('Passwort geändert.'); render(); }
    },
    async goLive(f) {
      const res = await call('/api/z/golive', { confirm: f.get('confirm'), clearTestValues: f.get('clearTestValues') === '1' });
      if (res) { closeModal(); toast('Echtbetrieb gestartet.'); render(); }
    }
  };

  // --- Events --------------------------------------------------------------------------------
  document.addEventListener('click', e => {
    if (e.target.matches('.overlay[data-close]')) { closeModal(); return; }
    const el = e.target.closest('[data-a]');
    if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    const fn = actions[el.dataset.a];
    if (fn) { e.preventDefault(); fn(el); }
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const fn = forms[f.dataset.form];
    if (fn) fn(new FormData(f));
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.a === 'importCsv' && t.files[0]) { importCsv(t.files[0]); t.value = ''; return; }
    if (t.dataset.a === 'pickSite') { app.psite = t.value; app.newProducts = []; render(); return; }
    if (t.dataset.a === 'repSite') { app.rep.siteId = t.value; app.rep.data = null; app.backups = null; render(); return; }
    if (t.dataset.a === 'roleChange') {
      const f = new FormData(t.form);
      app.draft = Object.assign(app.draft && app.draft.kind === 'user' ? app.draft : { kind: 'user', isNew: true }, readUserForm(f), { kind: 'user', role: t.value, isNew: app.draft ? app.draft.isNew : true });
      render();
      return;
    }
    if (t.dataset.f) {
      app.filter[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
      render();
      return;
    }
    const tr = t.closest('.ptable tr[data-id]');
    if (tr) { tr.classList.add('dirty'); if (t.type === 'checkbox') saveRow(tr); }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.f === 'q') {
      app.filter.q = t.value;
      const pos = t.selectionStart;
      render();
      const s = $('[data-f=q]');
      s.focus();
      s.setSelectionRange(pos, pos);
      return;
    }
    const tr = t.closest('.ptable tr[data-id]');
    if (tr) tr.classList.add('dirty');
  });
  // A row is saved when the cursor leaves it.
  document.addEventListener('focusout', e => {
    const tr = e.target.closest && e.target.closest('.ptable tr[data-id]');
    if (!tr) return;
    if (e.relatedTarget && tr.contains(e.relatedTarget)) return;
    saveRow(tr);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#modal-root').innerHTML) { closeModal(); return; }
    const t = e.target;
    const tr = t.closest && t.closest('.ptable tr[data-id]');
    if (!tr || e.key !== 'Enter' || t.tagName === 'SELECT') return;
    e.preventDefault();
    // Enter: save and go to the same column in the next row, as in a spreadsheet.
    let next = tr.nextElementSibling;
    while (next && !next.dataset.hasOwnProperty('id')) next = next.nextElementSibling;
    const target = next && $('[name="' + t.name + '"]', next);
    if (target) target.focus(); else { t.blur(); saveRow(tr); }
  });
  // A new page shows the newest data: tablets may have sent records in the meantime.
  window.addEventListener('hashchange', async () => {
    app.navOpenSmall = false;
    app.draft = null;
    app.backups = null;
    render();
    if (app.token && !$('.ptable tr.dirty')) { try { await request('/api/z/state'); render(); } catch (e) { /* shown on the next action */ } }
  });
  window.addEventListener('beforeunload', e => { if ($('.ptable tr.dirty')) { e.preventDefault(); e.returnValue = ''; } });

  render();
}());
