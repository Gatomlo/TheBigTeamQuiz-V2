'use strict';
// Reprise apres coupure (instantane SQLite) et jeton animateur (STRICT_CONTROL), avec de vrais redemarrages du serveur.
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io: ioc } = require('socket.io-client');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function start(dir, port, extraEnv) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { QUIZ_DATA_DIR: dir, PORT: String(port), MANAGER_PASSWORD: 'test-password' }, extraEnv || {}),
    stdio: 'ignore'
  });
  return child;
}
async function connect(port) {
  for (let i = 0; i < 100; i++) {
    try {
      const s = ioc('http://127.0.0.1:' + port, { transports: ['websocket'], reconnection: false });
      s.latest = null;
      s.on('state', (st) => { s.latest = st; });
      await new Promise((res, rej) => { s.on('connect', res); s.on('connect_error', rej); });
      s.emit('register-role', 'control');
      return s;
    } catch (e) { await sleep(100); }
  }
  throw new Error('serveur injoignable');
}
async function until(s, pred, what) {
  for (let i = 0; i < 100; i++) { if (s.latest && pred(s.latest)) return s.latest; await sleep(30); }
  assert.fail('Etat attendu non atteint : ' + what);
}
const stop = (child) => new Promise((r) => { child.on('exit', r); child.kill('SIGKILL'); });

test('reprise apres coupure : equipes, scores et epreuve retrouves', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-resume-'));
  let child = start(dir, 3191);
  let c = await connect(3191);
  c.emit('sync-teams', [{ name: 'A', value: 12 }, { name: 'B', value: 7 }]);
  await until(c, (s) => s.teams.length === 2 && s.teamScores.A === 12, 'equipes');
  await sleep(2000); // instantane
  c.close();
  await stop(child);

  child = start(dir, 3192);
  c = await connect(3192);
  const s = await until(c, (st) => st.resume, 'reprise proposee');
  assert.equal(s.resume.teams, 2);
  assert.equal(s.teams.length, 0);
  c.emit('resume-game');
  const r = await until(c, (st) => st.teams.length === 2, 'partie restauree');
  assert.deepEqual([r.teamScores.A, r.teamScores.B], [12, 7]);
  assert.equal(r.resume, null);
  c.close();
  await stop(child);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('jeton animateur : le pilotage exige le jeton avec STRICT_CONTROL=1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-strict-'));
  const child = start(dir, 3193, { STRICT_CONTROL: '1' });
  const c = await connect(3193);
  let unauthorized = 0;
  c.on('unauthorized', () => { unauthorized++; });
  c.emit('sync-teams', [{ name: 'X', value: 1 }]);
  await sleep(300);
  assert.equal(unauthorized, 1);
  assert.equal(c.latest.teams.length, 0);
  const login = await fetch('http://127.0.0.1:3193/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'test-password' }) }).then((r) => r.json());
  assert.ok(login.token);
  const bad = await new Promise((res) => c.emit('auth-control', 'faux', res));
  assert.equal(bad.ok, false);
  const good = await new Promise((res) => c.emit('auth-control', login.token, res));
  assert.equal(good.ok, true);
  c.emit('sync-teams', [{ name: 'X', value: 1 }]);
  await until(c, (s) => s.teams.length === 1, 'pilotage autorise avec jeton');
  c.close();
  await stop(child);
  fs.rmSync(dir, { recursive: true, force: true });
});
