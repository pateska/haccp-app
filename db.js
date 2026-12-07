'use strict';
// HACCP - data store. Atomic writes + rotating backups.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { seedProducts } = require('./core');

const DIR = process.env.HACCP_DATA || path.join(__dirname, 'data');
const FILE = path.join(DIR, 'haccp.json');
const BACKUPS = path.join(DIR, 'backups');
const SECRET_FILE = path.join(DIR, 'secret.key');
const KEEP = 40;
const BACKUP_EVERY_MS = 10 * 60 * 1000;

const id = () => crypto.randomBytes(5).toString('hex');

const EMPTY = () => ({
  version: 0,
  updatedAt: new Date().toISOString(),
  staff: [{ id: id(), name: 'Mitarbeiter', active: true }],
  products: seedProducts(),
  devices: [
    { id: id(), name: 'Kühlschrank Pizza-Station', maxC: 4, active: true },
    { id: id(), name: 'Kühlschrank Pasta-Station', maxC: 4, active: true },
    { id: id(), name: 'Tiefkühler', maxC: -18, active: true },
    { id: id(), name: 'Kühlraum', maxC: 4, active: true }
  ],
  settings: { labelW: 58, labelH: 40 },
  labelSeq: 0,
  labels: [],
  temps: [],
  audit: []
});

let state = null;
let lastBackup = 0;

function ensure() {
  fs.mkdirSync(BACKUPS, { recursive: true });
}

function load() {
  if (state) return state;
  ensure();
  if (fs.existsSync(FILE)) {
    state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } else {
    state = EMPTY();
    save();
  }
  return state;
}

function backup(force) {
  if (!fs.existsSync(FILE)) return;
  const now = Date.now();
  if (!force && now - lastBackup < BACKUP_EVERY_MS) return;
  lastBackup = now;
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(FILE, path.join(BACKUPS, 'haccp-' + stamp + '.json'));
  const old = fs.readdirSync(BACKUPS).filter(f => f.endsWith('.json')).sort();
  old.slice(0, Math.max(0, old.length - KEEP)).forEach(f => fs.unlinkSync(path.join(BACKUPS, f)));
}

function save() {
  backup();
  state.version += 1;
  state.updatedAt = new Date().toISOString();
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
}

function secret() {
  ensure();
  if (!fs.existsSync(SECRET_FILE)) {
    fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(SECRET_FILE, 'utf8').trim();
}

module.exports = { load, save, secret, id };
