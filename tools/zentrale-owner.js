'use strict';
// Creates a Zentrale owner account, or sets a new password for one, on the server.
// The password is typed hidden and never leaves this machine.
//   node tools/zentrale-owner.js            (data in ./data-zentrale or HACCP_ZENTRALE_DATA)
const readline = require('readline');
const C = require('../core');
const S = require('../zentrale-store');

function ask(question, hidden) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = s => { if (s.includes(question)) rl.output.write(s); else if (s !== '\r\n' && s !== '\n') rl.output.write('*'); };
    }
    rl.question(question, answer => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer.trim()); });
  });
}

(async () => {
  const cfg = S.config();
  console.log('Daten: ' + S.DIR);
  const owners = cfg.users.filter(u => u.role === 'owner');
  if (owners.length) console.log('Vorhandene Zentrale-Zugänge: ' + owners.map(u => u.username + (u.active ? '' : ' (inaktiv)')).join(', '));
  const username = (await ask('Benutzername: ')).toLowerCase();
  const existing = cfg.users.find(u => u.username === username);
  if (existing && existing.role !== 'owner') { console.error('Dieser Benutzername gehört einer Leitung. Bitte im Web ändern.'); process.exit(1); }
  const name = existing ? existing.name : (await ask('Anzeigename: ')) || username;
  const password = await ask('Passwort (mind. 10 Zeichen): ', true);
  const again = await ask('Passwort wiederholen: ', true);
  if (password !== again) { console.error('Die Passwörter stimmen nicht überein. Nichts geändert.'); process.exit(1); }
  try {
    await C.saveUser(cfg, { username, name, role: 'owner', active: true, password, isNew: !existing });
  } catch (e) { console.error(e.message); process.exit(1); }
  S.saveCentral();
  S.note('Konsole', (existing ? 'Neues Passwort für ' : 'Zentrale-Zugang angelegt: ') + username);
  console.log(existing ? 'Passwort geändert.' : 'Zugang angelegt.');
})();
