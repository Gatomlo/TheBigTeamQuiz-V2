'use strict';
// Corbeille : copie de securite avant suppression / mise a jour, et restauration.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-extras-'));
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

const { createZip, readZip } = require('../archive');
const importRaw = (buf, query) => fetch(base + '/api/import' + (query || ''), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf }).then((r) => r.json());

test('difficulte, duree prevue et pioche : enregistres, exportes et reimportes', async () => {
  const { id } = await api('POST', '/api/epreuves', { name: 'Diff', response_type: 'buzzer' });
  const q = await api('POST', `/api/epreuves/${id}/questions`, { text: 'Q', host_note: 'R', difficulty: 3 });
  await api('PUT', `/api/questions/${q.id}`, { text: 'Q', host_note: 'R', difficulty: 2 });
  const sc = await api('POST', '/api/scenarios', { name: 'Extras', epreuves: [{ epreuve_id: id, duration_override: 12, pick_count: 1 }] });
  const ep = (await api('GET', '/api/epreuves')).find((e) => e.name === 'Diff');
  assert.equal(ep.questions[0].difficulty, 2);
  const s = (await api('GET', '/api/scenarios')).find((x) => x.id === sc.id);
  assert.equal(s.epreuves[0].duration_override, 12);
  assert.equal(s.epreuves[0].pick_count, 1);
  const zip = Buffer.from(await (await fetch(base + `/api/export?scenarios=${sc.id}`)).arrayBuffer());
  const doc = JSON.parse(readZip(zip).get('quiz.json').read().toString());
  assert.equal(doc.epreuves[0].questions[0].difficulty, 2);
  assert.equal(doc.scenarios[0].epreuves[0].pick_count, 1);
  const r = await importRaw(zip, '?conflict=copy');
  assert.equal(r.scenarios.created.length, 1);
  const copy = (await api('GET', '/api/scenarios')).find((x) => x.name !== 'Extras' && x.name.startsWith('Extras'));
  assert.equal(copy.epreuves[0].duration_override, 12);
});
