'use strict';
// HACCP Zentrale - CSV for spreadsheets. Semicolon and a BOM, so Excel in German opens the file
// directly; import also takes commas (Numbers, Google Sheets).
const C = require('./core');

const STATE_COLS = [['open', 'offen'], ['thawed', 'aufgetaut'], ['frozen', 'TK'], ['made', 'hergestellt']];
const PRODUCT_HEAD = ['ID', 'Name', 'Kategorie', 'Stationen', 'Lagerung', 'Quelle', 'offen', 'aufgetaut', 'TK', 'hergestellt', 'Allergene', 'Allergene geprüft', 'aktiv'];

function cell(v) {
  let t = v == null ? '' : String(v);
  // A leading = + - @ would run as a formula in a spreadsheet.
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
const table = (head, rows) => '﻿' + [head].concat(rows).map(r => r.map(cell).join(';')).join('\r\n') + '\r\n';

const shelfText = s => (s ? s.value + ' ' + s.unit : '');
const yes = v => (v ? 'ja' : 'nein');

function productsCsv(products) {
  return table(PRODUCT_HEAD, products.map(p => [
    p.id, p.name, p.group, (p.stations || []).join(', '), p.storage, p.source,
    ...STATE_COLS.map(([k]) => shelfText(p.shelf && p.shelf[k])),
    (p.allergens || []).join(', '), yes(p.allergensChecked), yes(p.active)
  ]));
}

// --- Records --------------------------------------------------------------------
const closedText = c => (!c ? '' : c.how === 'used' ? 'Verbraucht' : c.how === 'discarded' ? 'Entsorgt' : c.how);
function labelsCsv(site) {
  return table(['Nr', 'Produkt', 'Zustand', 'Station', 'Erstellt', 'Verbrauchen bis', 'Von', 'Menge', 'Abgeschlossen', 'Am', 'Durch', 'Test'],
    (site.labels || []).map(l => [l.no, l.name, l.state, l.station, l.createdAt, l.until, l.by, l.qty, closedText(l.closed),
      l.closed ? l.closed.at : '', l.closed ? l.closed.by : '', l.test ? 'ja' : '']));
}
function tempsCsv(site) {
  return table(['Zeit', 'Gerät', 'Wert °C', 'Min °C', 'Max °C', 'Abweichung', 'Maßnahme', 'Von'],
    (site.temps || []).map(t => [t.at, t.deviceName, t.value, t.minC == null ? '' : t.minC, t.maxC, t.over || t.under ? 'ja' : '', t.action, t.by]));
}
function cleaningsCsv(site) {
  return table(['Zeit', 'Bereich', 'Aufgabe', 'Häufigkeit', 'Von'],
    (site.cleanings || []).map(c => [c.at, c.areaName, c.taskName, c.freq, c.by]));
}

// --- Reading --------------------------------------------------------------------
function parse(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}
const unquote = v => String(v || '').trim().replace(/^'(?=[=+\-@])/, '');
const list = v => unquote(v).split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
const bool = (v, dflt) => {
  const t = unquote(v).toLowerCase();
  if (!t) return dflt;
  if (['ja', 'yes', 'x', '1', 'true', 'wahr'].includes(t)) return true;
  if (['nein', 'no', '0', 'false', 'falsch', '-'].includes(t)) return false;
  throw new Error('„' + v + '“ ist weder ja noch nein');
};
function shelf(v) {
  const t = unquote(v).toLowerCase().replace(',', '.');
  if (!t) return null;
  const m = /^(\d+)\s*(d|t|tag|tage|h|std|stunde|stunden)?$/.exec(t);
  if (!m) throw new Error('Haltbarkeit „' + v + '“: z. B. „3 d“ oder „24 h“');
  return { value: m[1], unit: /^(h|std|stunde|stunden)$/.test(m[2] || '') ? 'h' : 'd' };
}
const findOption = (options, v) => options.find(o => o.toLowerCase() === unquote(v).toLowerCase());

// Each row as a product body for core's saveProduct, or the reason it cannot be one.
function readProducts(text) {
  const rows = parse(text);
  if (!rows.length) throw new C.ApiError(400, 'Die Datei ist leer.');
  const head = rows[0].map(h => unquote(h).toLowerCase());
  const col = name => head.indexOf(name.toLowerCase());
  if (col('Name') < 0) throw new C.ApiError(400, 'Spalte „Name“ fehlt. Bitte die exportierte Datei als Vorlage nehmen.');
  const get = (r, name) => (col(name) < 0 ? undefined : r[col(name)]);
  return rows.slice(1).map((r, i) => {
    const line = i + 2;
    try {
      const b = { name: unquote(get(r, 'Name')) };
      const idv = unquote(get(r, 'ID'));
      if (idv) b.id = idv;
      const group = get(r, 'Kategorie');
      b.group = findOption(C.GROUPS, group) || unquote(group);
      b.stations = list(get(r, 'Stationen')).map(x => x.toLowerCase());
      const storage = unquote(get(r, 'Lagerung'));
      b.storage = storage ? findOption(C.STORAGE, storage) || storage : '';
      const source = unquote(get(r, 'Quelle'));
      b.source = source ? findOption(C.SOURCES, source) || source : '';
      b.shelf = {};
      STATE_COLS.forEach(([k, label]) => { b.shelf[k] = shelf(get(r, label)); });
      b.allergens = list(get(r, 'Allergene')).map(x => x.toUpperCase());
      const unknown = b.allergens.filter(a => !C.ALLERGENS.includes(a));
      if (unknown.length) throw new Error('Unbekannte Allergene: ' + unknown.join(', '));
      b.allergensChecked = bool(get(r, 'Allergene geprüft'), false);
      b.active = bool(get(r, 'aktiv'), true);
      return { line, body: b };
    } catch (e) {
      return { line, name: unquote(get(r, 'Name')), error: e.message };
    }
  });
}

module.exports = { productsCsv, labelsCsv, tempsCsv, cleaningsCsv, readProducts, parse, PRODUCT_HEAD };
