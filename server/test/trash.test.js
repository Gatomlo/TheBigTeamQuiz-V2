'use strict';
// Corbeille : copie de securite avant suppression / mise a jour, et restauration.
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-trash-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const app = require('../server');
let srv, base;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

test('supprimer une epreuve la met a la corbeille, restaurable', async () => {
  const { id } = await api('POST', '/api/epreuves', { name: 'Ephemere', response_type: 'buzzer' });
  await api('POST', `/api/epreuves/${id}/questions`, { text: 'Q1', host_note: 'R1' });
  await api('DELETE', `/api/epreuves/${id}`);
  assert.equal((await api('GET', '/api/epreuves')).some((e) => e.name === 'Ephemere'), false);
  const list = await api('GET', '/api/trash');
  assert.equal(list.length, 1);
  const r = await api('POST', `/api/trash/${list[0].file}/restore`);
  assert.equal(r.epreuves.created.length, 1);
  const back = (await api('GET', '/api/epreuves')).find((e) => e.name === 'Ephemere');
  assert.equal(back.questions.length, 1);
  assert.equal(back.questions[0].host_note, 'R1');
});

test('nom de fichier de corbeille invalide refuse', async () => {
  const res = await fetch(base + '/api/trash/..%2Fquiz.db/restore', { method: 'POST' });
  assert.ok(res.status === 400 || res.status === 404);
});
