'use strict';
// Question avec musique : rien n'est devoile aux equipes tant que la piste ne joue pas.
process.env.STRICT_CONTROL = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-media-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const { io: ioc } = require('socket.io-client');
const app = require('../server');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, base, ctl, phone, disp;
const client = (role) => new Promise((resolve) => {
  const s = ioc(base, { transports: ['websocket'], reconnection: false });
  s.on('state', (st) => { s.latest = st; });
  s.on('connect', () => { s.emit('register-role', role); resolve(s); });
});
const until = async (s, fn, label) => { for (let i = 0; i < 600; i++) { if (s.latest && fn(s.latest)) return s.latest; await sleep(25); } assert.fail(label); };
const api = (url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  ctl = await client('control'); phone = await client('phone'); disp = await client('display');
});
test.after(() => { [ctl, phone, disp].forEach((s) => s.close()); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

test('QCM avec musique : enonce, choix, reponses et decompte attendent le debut de la piste', async () => {
  const { id: e } = await api('/api/epreuves', { name: 'Blind', response_type: 'qcm', default_points: 10, timer_enabled: true, timer_seconds: 20 });
  await api(`/api/epreuves/${e}/questions`, { text: 'Qui chante ?', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: 'https://www.youtube.com/watch?v=fJ9rUzIMcZQ' });
  const { id: sc } = await api('/api/scenarios', { name: 'S', epreuves: [{ epreuve_id: e }] });
  ctl.emit('sync-teams', [{ name: 'A', value: 0 }]);
  ctl.emit('launch-scenario', sc);
  await until(ctl, (s) => s.game.hasScenario && s.teams.length, 'scenario');
  ctl.emit('launch-epreuve', e);
  ctl.emit('start-epreuve');
  let s = await until(phone, (st) => st.game.current && st.game.current.awaitingMedia, 'attente de la piste');
  assert.equal(s.game.current.question.text, null);
  assert.equal(s.game.current.question.qcm_options, null);
  assert.ok(s.game.current.question.media_url, 'le display doit pouvoir charger la piste');
  assert.equal(s.game.current.answerEndsAt, null);
  phone.emit('submit-answer', { team: 'A', value: 0 });
  disp.emit('media-started');
  s = await until(phone, (st) => !st.game.current.awaitingMedia, 'devoilee');
  assert.equal(s.game.current.question.text, 'Qui chante ?');
  assert.ok(s.game.current.answerEndsAt - Date.now() > 18000);
  assert.ok(!s.game.answers.A, 'reponse envoyee trop tot ignoree');
  // sans ecran capable de jouer : devoilee quand meme apres le delai maximum
  ctl.emit('launch-epreuve', e); ctl.emit('start-epreuve');
  await until(ctl, (st) => st.game.current.awaitingMedia, 'nouvelle attente');
  await until(ctl, (st) => !st.game.current.awaitingMedia, 'repli apres delai');
});
