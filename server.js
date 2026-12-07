'use strict';
// HACCP labels. Node HTTP server without external packages.
process.env.TZ = process.env.TZ || 'Europe/Vienna';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const HaccpCore = require('./core');

const PORT = Number(process.env.PORT || 3150);
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_PIN = process.env.HACCP_ADMIN_PIN || '';
const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 256 * 1024;
const TOKEN_HOURS = 12;

if (!ADMIN_PIN) {
  console.error('HACCP_ADMIN_PIN muss gesetzt sein.');
  process.exit(1);
}

const SECRET = db.secret();
const core = HaccpCore.createCore({ id: db.id, getState: db.load, save: () => db.save() });
const { ApiError } = HaccpCore;
const bad = msg => new ApiError(400, msg);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.apk': 'application/vnd.android.package-archive'
};
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:"
};

// --- Auth ---------------------------------------------------------------
// Staff pick their name without a PIN, so the name on a record is a statement,
// not a proof. Only the admin area is protected.
function sign(body) {
  return crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
}
function makeToken(staffId, name, role) {
  const body = Buffer.from(JSON.stringify({ staffId, name, role, exp: Date.now() + TOKEN_HOURS * 36e5 })).toString('base64url');
  return body + '.' + sign(body);
}
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
function readToken(req) {
  const raw = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const [body, sig] = raw.split('.');
  if (!body || !sig || !safeEqual(sign(body), sig)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return t.exp > Date.now() ? t : null;
  } catch (e) { return null; }
}

// Failed PIN attempts per client: 5 misses lock that client for 5 minutes.
const attempts = new Map();
function clientIp(req) {
  return String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
}
function checkLock(ip) {
  const a = attempts.get(ip);
  if (a && a.until > Date.now()) throw new ApiError(429, 'Zu viele Versuche. Bitte in 5 Minuten erneut.');
}
function noteFail(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= 5) { a.n = 0; a.until = Date.now() + 5 * 60 * 1000; }
  attempts.set(ip, a);
}

// --- HTTP ---------------------------------------------------------------
// Changes whenever a client file changes, so open tabs can notice a new version.
function buildId() {
  return ['public/index.html', 'public/app.js', 'public/styles.css', 'public/local.js', 'public/report.js', 'core.js']
    .map(f => fs.statSync(path.join(__dirname, f)).mtimeMs.toString(36)).join('-');
}
function json(res, status, data) {
  const buf = Buffer.from(JSON.stringify(data));
  res.writeHead(status, Object.assign({
    'content-type': MIME['.json'], 'content-length': buf.length, 'cache-control': 'no-store'
  }, SECURITY));
  res.end(buf);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new ApiError(413, 'Zu viele Daten.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch (e) { reject(bad('Ungültige Daten.')); }
    });
    req.on('error', reject);
  });
}
// The current Android app. The page is not cached, so it always links the newest file.
function downloadPage(res) {
  let v = null;
  try { v = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'download', 'version.json'), 'utf8')); } catch (e) { /* not published yet */ }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const body = v
    ? '<p class="hint">Version ' + esc(v.versionName) + ' · ' + esc(new Date(v.builtAt).toLocaleDateString('de-AT')) + ' · ' + Math.round(v.size / 1024) + ' KB</p>'
      + '<a class="btn primary" href="/download/' + encodeURIComponent(v.file) + '" download>App herunterladen</a>'
      + '<p class="hint">Nach dem Download die Datei öffnen und die Installation aus dieser Quelle erlauben. Eine neuere Version wird über die alte installiert, die Daten bleiben erhalten.</p>'
      + '<p class="hint mono">SHA-256: ' + esc(v.sha256) + '</p>'
    : '<p class="hint">Es ist noch keine App veröffentlicht.</p>';
  const html = '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>HACCP-App herunterladen</title><link rel="stylesheet" href="/styles.css?v=' + buildId() + '"></head>'
    + '<body><main class="page download-page"><div class="card form"><h1 class="title">HACCP-App für Android</h1>' + body + '</div></main></body></html>';
  res.writeHead(v ? 200 : 404, Object.assign({ 'content-type': MIME['.html'], 'cache-control': 'no-store' }, SECURITY));
  res.end(html);
}

function serveStatic(res, url) {
  if (url === '/download' || url === '/download/') return downloadPage(res);
  // The shared rules also run in the Android app, so the page loads them too.
  // Test servers only: a fake Android bridge, so local mode can be tried in a browser.
  if (process.env.HACCP_DEV_NATIVE === '1' && url === '/dev-native.js') {
    const buf = fs.readFileSync(path.join(__dirname, 'tools', 'dev-native.js'));
    res.writeHead(200, Object.assign({ 'content-type': MIME['.js'], 'cache-control': 'no-store' }, SECURITY));
    return res.end(buf);
  }
  if (url === '/core.js') {
    const buf = fs.readFileSync(path.join(__dirname, 'core.js'));
    res.writeHead(200, Object.assign({ 'content-type': MIME['.js'], 'content-length': buf.length, 'cache-control': 'no-cache' }, SECURITY));
    return res.end(buf);
  }
  if (url === '/label.css') {
    const { labelW, labelH } = db.load().settings;
    const css = '@page{size:' + labelW + 'mm ' + labelH + 'mm;margin:0}:root{--label-w:' + labelW + 'mm;--label-h:' + labelH + 'mm}\n';
    res.writeHead(200, Object.assign({ 'content-type': MIME['.css'], 'cache-control': 'no-cache' }, SECURITY));
    return res.end(css);
  }
  // Cloudflare stretches browser caching of .js and .css to hours, whatever we send.
  // Versioned URLs in the page make every new version a new address.
  if (url === '/' || url === '/index.html') {
    const { labelW, labelH } = db.load().settings;
    const build = buildId();
    const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
      .replace(/"\/(app\.js|core\.js|local\.js|report\.js|styles\.css|vendor\/qrcode\.js)"/g, '"/$1?v=' + build + '"')
      .replace('"/label.css"', '"/label.css?v=' + labelW + 'x' + labelH + '"')
      .replace('<script src="/core.js', process.env.HACCP_DEV_NATIVE === '1' ? '<script src="/dev-native.js"></script>\n<script src="/core.js' : '<script src="/core.js');
    res.writeHead(200, Object.assign({ 'content-type': MIME['.html'], 'cache-control': 'no-store' }, SECURITY));
    return res.end(html);
  }
  let rel;
  try { rel = decodeURIComponent(url).replace(/^\/+/, ''); }
  catch (e) { return json(res, 400, { error: 'bad path' }); }
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, Object.assign({
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': buf.length,
      'cache-control': 'no-cache'
    }, SECURITY));
    res.end(buf);
  });
}

async function api(req, res, url, params) {
  const isPost = req.method === 'POST';
  if (url === '/api/health' && req.method === 'GET') return json(res, 200, { ok: true, build: buildId() });

  if (url === '/api/staff' && req.method === 'GET') return json(res, 200, { staff: core.staffList(), board: core.board() });
  if (url === '/api/login' && isPost) {
    const b = await readBody(req);
    const person = core.findStaff(b.staffId);
    const me = { staffId: person.id, name: person.name, role: 'staff' };
    return json(res, 200, { token: makeToken(person.id, person.name, 'staff'), state: core.loginState(me) });
  }

  const token = readToken(req);
  if (!token) throw new ApiError(401, 'Bitte neu anmelden.');
  const me = { staffId: token.staffId, name: token.name, role: token.role };

  if (url === '/api/admin-login' && isPost) {
    const ip = clientIp(req);
    checkLock(ip);
    const b = await readBody(req);
    if (!safeEqual(b.pin, ADMIN_PIN)) { noteFail(ip); throw new ApiError(403, 'PIN falsch.'); }
    attempts.delete(ip);
    const admin = { staffId: me.staffId, name: me.name, role: 'admin' };
    return json(res, 200, { token: makeToken(me.staffId, me.name, 'admin'), state: core.publicState(admin) });
  }

  const body = isPost ? await readBody(req) : undefined;
  return json(res, 200, core.route(req.method, url, params, body, me));
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url || '/', 'http://local');
  const url = parsed.pathname;
  try {
    if (url.startsWith('/api/')) return await api(req, res, url, parsed.searchParams);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
    return serveStatic(res, url);
  } catch (e) {
    if (e instanceof ApiError) return json(res, e.status, { error: e.message });
    console.error(new Date().toISOString(), e);
    return json(res, 500, { error: 'Serverfehler.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(new Date().toISOString(), 'HACCP läuft auf http://' + HOST + ':' + PORT);
});
