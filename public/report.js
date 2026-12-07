'use strict';
// HACCP - the Kontrolle report's pages, shared by the tablet app and the web Zentrale.
// d is the data of /api/report (core.report). Text is German, as an inspector reads it.
(function (root) {
  const TZ = 'Europe/Vienna';
  const STATE = { open: { label: 'Geöffnet' }, thawed: { label: 'Aufgetaut' }, frozen: { label: 'Eingefroren' }, made: { label: 'Zubereitet' } };
  const ALLERGEN = {
    A: 'Glutenhaltiges Getreide', B: 'Krebstiere', C: 'Eier', D: 'Fisch', E: 'Erdnüsse', F: 'Soja', G: 'Milch oder Laktose',
    H: 'Schalenfrüchte (Nüsse)', L: 'Sellerie', M: 'Senf', N: 'Sesam', O: 'Sulfite', P: 'Lupinen', R: 'Weichtiere'
  };
  const FREQ = { daily: 'Täglich', weekly: 'Wöchentlich', monthly: 'Monatlich', use: 'Nach Gebrauch' };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateOpt = o => Object.assign({ timeZone: TZ }, o);
  const fmtDay = t => new Date(t).toLocaleDateString('de-AT', dateOpt({ day: '2-digit', month: '2-digit', year: 'numeric' }));
  const fmtTime = t => new Date(t).toLocaleTimeString('de-AT', dateOpt({ hour: '2-digit', minute: '2-digit' }));
  const fmtFull = t => fmtDay(t) + ' ' + fmtTime(t);
  const fmtC = v => String(Number(v).toFixed(1)).replace('.', ',').replace('-', '−') + ' °C';
  const fmtDeg = v => String(v).replace('.', ',').replace('-', '−');
  const fmtLimit = d => (d.minC == null ? 'max. ' + fmtDeg(d.maxC) : fmtDeg(d.minC) + ' bis ' + fmtDeg(d.maxC)) + ' °C';
  const tempStatus = t => (t.over ? 'zu warm' : t.under ? 'zu kalt' : 'OK');

  const CHAPTERS = [
    ['summary', 'Übersicht'], ['fridges', 'Kühlgeräte'], ['cleaning', 'Reinigung'],
    ['labels', 'Etiketten'], ['products', 'Produkte'], ['trainings', 'Schulungen'], ['staff', 'Personal & Änderungen']
  ];
  const shelfText = sh => (sh ? sh.value + (sh.unit === 'h' ? ' Std.' : sh.value === 1 ? ' Tag' : ' Tage') : '–');
  const repTable = (head, rows, empty) => rows.length
    ? '<table class="rep-table"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>'
    : '<p class="empty">' + empty + '</p>';
  function chapterHtml(d, id) {
    if (!d) return '<p class="empty">Wird geladen …</p>';
    const s = d.summary;
    if (id === 'summary') {
      const box = (n, text, bad) => '<div class="rep-num' + (bad && n ? ' bad' : '') + '"><strong>' + n + '</strong><span>' + text + '</span></div>';
      const tOpen = d.trainings ? d.trainings.status.filter(x => x.state === 'missing' || x.state === 'due').length : 0;
      return '<div class="rep-nums">' + box(s.temps, 'Temperaturmessungen') + box(s.deviations, 'Abweichungen', true) + box(s.cleanings, 'Reinigungen erledigt')
        + box(s.missed, 'Reinigungen versäumt', true) + box(s.labels, 'Etiketten erstellt') + box(s.discarded, 'Etiketten entsorgt') + box(s.overdue, 'Offene Etiketten abgelaufen (heute)', true) + box(tOpen, 'Schulungen fehlend oder abgelaufen', true) + '</div>'
        + '<p class="hint">Alle Einträge sind mit Name und Uhrzeit gespeichert und können nachträglich nicht geändert werden. Abweichungen sind mit der getroffenen Maßnahme vermerkt.</p>';
    }
    if (id === 'fridges') {
      return d.devices.map(dev => '<h3>' + esc(dev.name) + ' · Soll ' + esc(fmtLimit(dev)) + (dev.active ? '' : ' (inaktiv)') + '</h3>'
        + repTable(['Zeit', 'Messwert', 'Status', 'Maßnahme', 'Von'], dev.rows.map(t => '<tr class="' + (t.over || t.under ? 'off' : '') + '"><td>' + esc(fmtFull(t.at)) + '</td><td class="strong">' + esc(fmtC(t.value)) + '</td><td>' + esc(tempStatus(t)) + '</td><td>' + esc(t.action || '–') + '</td><td>' + esc(t.by) + '</td></tr>'), 'Keine Messungen in diesem Zeitraum.')).join('')
        || '<p class="empty">Keine Kühlgeräte angelegt.</p>';
    }
    if (id === 'cleaning') {
      const c = d.cleaning;
      return '<h3>Reinigungsplan</h3>' + repTable(['Bereich', 'Aufgabe', 'Häufigkeit'], [].concat(...c.areas.map(a => a.tasks.map(t => '<tr><td>' + esc(a.name) + '</td><td>' + esc(t.name) + '</td><td>' + esc(FREQ[t.freq]) + '</td></tr>'))), 'Kein Reinigungsplan angelegt.')
        + '<h3>Versäumt</h3>' + repTable(['Zeitraum', 'Bereich', 'Aufgabe'], c.missed.map(m => '<tr class="off"><td>' + esc(fmtDay(m.from)) + (m.freq === 'daily' ? '' : ' – ' + esc(fmtDay(new Date(m.to).getTime() - 1))) + '</td><td>' + esc(m.areaName) + '</td><td>' + esc(m.taskName) + '</td></tr>'), 'Nichts versäumt.')
        + '<h3>Erledigt</h3>' + repTable(['Zeit', 'Bereich', 'Aufgabe', 'Von'], c.rows.map(r => '<tr><td>' + esc(fmtFull(r.at)) + '</td><td>' + esc(r.areaName) + '</td><td>' + esc(r.taskName) + '</td><td>' + esc(r.by) + '</td></tr>'), 'Keine Reinigungen in diesem Zeitraum.');
    }
    if (id === 'labels') {
      const closed = l => (l.closed ? (l.closed.how === 'used' ? 'Verbraucht ' : 'Entsorgt ') + fmtFull(l.closed.at) + ' · ' + l.closed.by : 'offen');
      return repTable(['Nr.', 'Produkt', 'Status', 'Erstellt', 'Verbrauchen bis', 'Von', 'Abschluss'], d.labels.map(l => '<tr><td class="mono">' + esc(l.no) + '</td><td class="strong">' + esc(l.name) + (l.quick ? ' (frei)' : '') + '</td><td>' + esc(STATE[l.state].label) + '</td><td>' + esc(fmtFull(l.createdAt)) + '</td><td>' + esc(fmtFull(l.until)) + '</td><td>' + esc(l.by) + '</td><td>' + esc(closed(l)) + '</td></tr>'), 'Keine Etiketten in diesem Zeitraum.');
    }
    if (id === 'products') {
      return repTable(['Produkt', 'Lagerung', 'Geöffnet', 'Aufgetaut', 'Eingefroren', 'Zubereitet', 'Quelle', 'Allergene'], d.products.map(p => '<tr><td class="strong">' + esc(p.name) + '</td><td>' + esc(p.storage || '–') + '</td>'
        + ['open', 'thawed', 'frozen', 'made'].map(k => '<td>' + esc(shelfText(p.shelf[k])) + '</td>').join('') + '<td>' + esc(p.source || '–') + '</td><td>' + esc(p.allergensChecked ? (p.allergens.join(', ') || 'keine') : 'nicht geprüft') + '</td></tr>'), 'Keine Produkte.')
        + '<p class="hint">Allergene: ' + Object.keys(ALLERGEN).map(k => k + ' ' + ALLERGEN[k]).join(' · ') + '</p>';
    }
    if (id === 'trainings') {
      const t = d.trainings || { status: [], rows: [] };
      const sig = x => (x.signature ? '<img class="rep-sig" src="' + esc(x.signature) + '" alt="Unterschrift ' + esc(x.staffName) + '">' : '');
      const STATUS = { ok: 'gültig', soon: 'läuft bald ab', due: 'abgelaufen', missing: 'fehlt' };
      return '<h3>Aktueller Stand</h3>' + repTable(['Person', 'Schulung', 'Zuletzt', 'Gültig bis', 'Status', 'Durchgeführt von', 'Unterschrift'], t.status.map(x => '<tr class="' + (x.state === 'missing' || x.state === 'due' ? 'off' : '') + '">'
        + '<td class="strong">' + esc(x.staffName) + '</td><td>' + esc(x.title) + (x.version ? ' (V' + esc(x.version) + ')' : '') + '</td><td>' + esc(x.lastAt ? fmtDay(x.lastAt) : '–') + '</td>'
        + '<td>' + esc(x.until ? fmtDay(x.until) : x.lastAt ? 'unbefristet' : '–') + '</td><td>' + esc(STATUS[x.state]) + '</td><td>' + esc(x.by || '–') + '</td><td>' + sig(x) + '</td></tr>'), 'Keine Schulungen angelegt.')
        + '<h3>Im Zeitraum unterschrieben</h3>' + repTable(['Datum, Uhrzeit', 'Ort', 'Dauer', 'Person', 'Schulung und Lernziel', 'Durchgeführt von', 'Unterschrift'], t.rows.map(r => '<tr><td>' + esc(fmtFull(r.at)) + '</td><td>' + esc(r.place || '–') + '</td>'
        + '<td>' + esc(r.minutes ? r.minutes + ' Min.' : '–') + '</td><td class="strong">' + esc(r.staffName) + '</td>'
        + '<td>' + esc(r.title) + ' (V' + esc(r.version) + (r.lang === 'en' ? ', englisch' : '') + ')' + (r.goal ? '<br><span class="hint">' + esc(r.goal) + '</span>' : '') + '</td><td>' + esc(r.by) + '</td><td>' + sig(r) + '</td></tr>'), 'Keine Schulungen in diesem Zeitraum.')
        + '<p class="hint">Jede Person hat den Schulungstext am Tablet gelesen, „gelesen und verstanden“ bestätigt und eigenhändig unterschrieben.</p>';
    }
    return '<h3>Personal</h3><p>' + (d.staff.map(x => esc(x.name) + (x.active ? '' : ' (inaktiv)')).join(', ') || '–') + '</p>'
      + '<h3>Änderungen im Zeitraum</h3>' + repTable(['Zeit', 'Wer', 'Was'], d.audit.map(a => '<tr><td>' + esc(fmtFull(a.at)) + '</td><td>' + esc(a.by) + '</td><td class="rep-what">' + esc(a.what) + '</td></tr>'), 'Keine Änderungen.');
  }
  function headHtml(d) {
    if (!d) return '';
    return (d.mode === 'test' ? '<p class="test-banner">TESTDATEN – kein gültiger Nachweis</p>' : '')
      + '<p class="rep-meta">' + esc((d.brand ? d.brand + ' · ' : '') + (d.site ? d.site.name + ' (' + d.site.code + ')' : '')) + ' · Zeitraum ' + esc(fmtDay(d.from)) + ' – ' + esc(fmtDay(new Date(d.to).getTime() - 1))
      + ' · erstellt ' + esc(fmtFull(d.createdAt)) + ' von ' + esc(d.by) + '</p>';
  }

  root.HaccpReport = { CHAPTERS, chapterHtml, headHtml, shelfText, ALLERGEN, FREQ };
}(typeof self !== 'undefined' ? self : this));
