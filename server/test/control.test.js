'use strict';
// Lancement autonome : sans le mot de passe, ni gestion HTTP, ni pilotage, ni reponses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io: ioc } = require('socket.io-client');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-ctl-'));
const port = 3000 + 500 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let child;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { QUIZ_DATA_DIR: dir, PORT: String(port), MANAGER_PASSWORD: 'test-password' });
delete env.STRICT_CONTROL;

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/leaderboard'); return; } catch (e) { await sleep(100); } }
  throw new Error('serveur absent');
});
test.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = (p, method = 'GET', token, body) => fetch(base + p, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { 'x-manager-token': token } : {}), body: body && JSON.stringify(body) });
const login = async (password) => (await (await call('/api/login', 'POST', null, { password })).json()).token;
const client = (token) => new Promise((resolve) => {
  const s = ioc(base, { transports: ['websocket'], auth: { token }, reconnection: false });
  s.refused = [];
  s.on('unauthorized', (i) => s.refused.push(i.event));
  s.on('state', (st) => { s.latest = st; });
  s.on('connect', () => resolve(s));
});

test('HTTP : gestion fermee sans jeton, classement public', async () => {
  for (const [m, p] of [['GET', '/api/epreuves'], ['get', '/API/EPREUVES/'], ['POST', '/api/epreuves'], ['GET', '/api/export'], ['GET', '/api/trash'], ['DELETE', '/api/games/1']]) {
    assert.equal((await call(p, m.toUpperCase())).status, 401, `${m} ${p}`);
    assert.equal((await call(p, m.toUpperCase(), 'f'.repeat(64))).status, 401, `jeton faux ${p}`);
  }
  assert.equal((await call('/api/leaderboard')).status, 200);
  assert.equal((await call('/api/epreuves', 'GET', await login('test-password'))).status, 200);
});

test('Socket.IO : un telephone ne devient pas gestionnaire ; le jeton ouvre le pilotage ; changer le mot de passe le retire', async () => {
  const token = await login('test-password');
  const phone = await client();
  const boss = await client(token);
  for (const s of [phone, boss]) s.emit('register-role', 'control');
  phone.emit('sync-teams', [{ name: 'Pirate', score: 999 }]);
  phone.emit('close-game');
  boss.emit('sync-teams', [{ name: 'Aigles', score: 0 }]);
  await sleep(300);
  assert.deepEqual(phone.refused, ['sync-teams', 'close-game']);
  assert.deepEqual(boss.refused, []);
  assert.deepEqual(boss.latest.teams, ['Aigles']);
  assert.ok('resume' in boss.latest);
  assert.equal(phone.latest.resume, null);

  // connexion apres coup : auth-control donne les droits
  const late = await client();
  late.emit('register-role', 'control');
  assert.deepEqual(await new Promise((r) => late.emit('auth-control', token, r)), { ok: true });
  late.emit('lock-all');
  await sleep(200);
  assert.deepEqual(late.refused, []);

  const res = await (await call('/api/change-password', 'POST', token, { currentPassword: 'test-password', newPassword: 'nouveau-mot-de-passe' })).json();
  assert.ok(res.token && res.token !== token);
  boss.emit('lock-all');
  await sleep(200);
  assert.deepEqual(boss.refused, ['lock-all'], 'ancien jeton retire');
  assert.equal((await call('/api/epreuves', 'GET', token)).status, 401);
  assert.equal((await call('/api/epreuves', 'GET', res.token)).status, 200);
  [phone, boss, late].forEach((s) => s.close());
});
