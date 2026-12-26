'use strict';
// Export / import d'epreuves et de scenarios (archive ZIP : quiz.json + medias/).
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-transfer-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const app = require('../server');
const { createZip, readZip } = require('../archive');
const uploads = path.join(__dirname, '..', 'public', 'uploads');
const uploadsBefore = new Set(fs.existsSync(uploads) ? fs.readdirSync(uploads) : []);
let srv, base;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const importRaw = (buf, query) => fetch(base + '/api/import' + (query || ''), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf }).then((r) => r.json());

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv.close(); fs.readdirSync(uploads).filter((f) => !uploadsBefore.has(f)).forEach((f) => fs.unlinkSync(path.join(uploads, f))); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

test('archive ZIP : aller-retour', () => {
  const z = createZip([{ name: 'a.json', data: Buffer.from('{"x":1}'.repeat(100)) }, { name: 'medias/é.png', data: Buffer.from([1, 2, 3]), store: true }]);
  const m = readZip(z);
  assert.deepEqual([...m.keys()], ['a.json', 'medias/é.png']);
  assert.deepEqual([...m.get('medias/é.png').read()], [1, 2, 3]);
  assert.throws(() => readZip(Buffer.from('pas un zip')));
});

test('export puis import : epreuves manquantes creees, medias copies, doublons reutilises', async () => {
  const img = await fetch(base + '/api/upload', { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([Buffer.from('PNGDATA')]), 'photo.png'); return f; })() }).then((r) => r.json());
  assert.match(img.url, /^\/uploads\//);
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'Cine', response_type: 'qcm', default_points: 7, mode_settings: { mode: 'allfriends', joker: { enabled: true } } });
  await api('POST', `/api/epreuves/${epId}/questions`, { text: 'Q1', images: [img.url, 'https://exemple.test/x.jpg'], qcm_options: ['a', 'b'], qcm_correct_index: 1, teaser: 'Films' });
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'Soiree', epreuves: [{ epreuve_id: epId, mode_override: { mode: 'ranking' }, default_points_override: 9 }] });

  const res = await fetch(base + `/api/export?scenarios=${scId}`);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  const zip = Buffer.from(await res.arrayBuffer());
  const files = readZip(zip);
  const doc = JSON.parse(files.get('quiz.json').read().toString());
  assert.equal(doc.epreuves.length, 1);
  assert.equal(doc.scenarios[0].epreuves[0].name, 'Cine');
  const mediaNames = [...files.keys()].filter((k) => k.startsWith('medias/'));
  assert.equal(mediaNames.length, 1);
  assert.equal(doc.epreuves[0].questions[0].images[0], mediaNames[0]);
  assert.equal(doc.epreuves[0].questions[0].images[1], 'https://exemple.test/x.jpg', 'lien externe conserve');

  // simulation : rien n'est ecrit
  const before = (await api('GET', '/api/epreuves')).length;
  const dry = await importRaw(zip, '?dry=1&conflict=copy');
  assert.equal(dry.scenarios.created[0], 'Soiree (2)');
  assert.equal((await api('GET', '/api/epreuves')).length, before);

  // import tel quel : tout existe deja -> epreuve reutilisee, scenario ignore
  const same = await importRaw(zip);
  assert.deepEqual([same.epreuves.reused, same.epreuves.created, same.scenarios.skipped], [['Cine'], [], ['Soiree']]);

  // on supprime tout puis on reimporte : tout est recree, media recopie
  await api('DELETE', `/api/scenarios/${scId}`);
  await api('DELETE', `/api/epreuves/${epId}`);
  const rep = await importRaw(zip);
  assert.deepEqual([rep.epreuves.created, rep.scenarios.created, rep.medias], [['Cine'], ['Soiree'], 1]);
  const ep = (await api('GET', '/api/epreuves')).find((e) => e.name === 'Cine');
  assert.equal(ep.default_points, 7);
  assert.equal(ep.mode_settings.joker.enabled, true);
  const q = ep.questions[0];
  assert.equal(q.teaser, 'Films');
  assert.match(q.images[0], /^\/uploads\/.+\.png$/);
  assert.notEqual(q.images[0], img.url);
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public', q.images[0])).toString(), 'PNGDATA');
  const sc = (await api('GET', '/api/scenarios')).find((s) => s.name === 'Soiree');
  assert.deepEqual([sc.epreuves[0].mode_override, sc.epreuves[0].default_points_override], [{ mode: 'ranking' }, 9]);

  // mode 'replace' : on abime l'existant puis on reimporte l'archive -> contenu remplace, ids conserves
  await api('POST', `/api/epreuves/${ep.id}/questions`, { text: 'Q en trop', qcm_options: ['x', 'y'], qcm_correct_index: 0 });
  await api('PUT', `/api/epreuves/${ep.id}`, { name: 'Cine', response_type: 'qcm', default_points: 1 });
  const dryR = await importRaw(zip, '?dry=1&conflict=replace');
  assert.deepEqual([dryR.epreuves.replaced, dryR.scenarios.replaced], [['Cine'], ['Soiree']]);
  assert.equal((await api('GET', '/api/epreuves')).find((e) => e.id === ep.id).questions.length, 2, 'simulation : rien ecrit');
  const upd = await importRaw(zip, '?conflict=replace');
  assert.deepEqual([upd.epreuves.replaced, upd.epreuves.created, upd.scenarios.replaced, upd.scenarios.created], [['Cine'], [], ['Soiree'], []]);
  const ep2 = (await api('GET', '/api/epreuves')).find((e) => e.name === 'Cine');
  assert.equal(ep2.id, ep.id);
  assert.equal(ep2.default_points, 7);
  assert.equal(ep2.questions.length, 1);
  const scs = (await api('GET', '/api/scenarios')).filter((x) => x.name === 'Soiree');
  assert.equal(scs.length, 1);
  assert.equal(scs[0].id, sc.id);
  assert.equal(scs[0].epreuves.length, 1);
});

test('import d\'un JSON seul, avertissements et refus des fichiers invalides', async () => {
  const doc = { format: 'thebigteamquiz', version: 1, epreuves: [{ name: 'Seule', response_type: 'direct', questions: [{ text: 'Q', images: ['medias/absent.png'] }] }], scenarios: [{ name: 'S2', epreuves: [{ name: 'Seule' }, { name: 'Fantome' }] }] };
  const r = await importRaw(Buffer.from(JSON.stringify(doc)));
  assert.deepEqual(r.epreuves.created, ['Seule']);
  assert.equal(r.scenarios.created[0], 'S2');
  assert.ok(r.warnings.some((w) => /absent\.png/.test(w)));
  assert.ok(r.warnings.some((w) => /Fantome/.test(w)));
  const bad = await importRaw(Buffer.from('{"format":"autre"}'));
  assert.ok(bad.error);
  const bad2 = await importRaw(Buffer.from('pas du json'));
  assert.ok(bad2.error);
});

test('suppression d\'un scenario avec ses epreuves : seules celles qui ne servent qu\'a lui, medias orphelins nettoyes', async () => {
  const up = (name) => fetch(base + '/api/upload', { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([Buffer.from(name)]), name + '.png'); return f; })() }).then((r) => r.json());
  const mine = await up('exclusif'), shared = await up('partage');
  const { id: e1 } = await api('POST', '/api/epreuves', { name: 'Seule a moi', response_type: 'qcm' });
  const { id: e2 } = await api('POST', '/api/epreuves', { name: 'Partagee', response_type: 'qcm' });
  await api('POST', `/api/epreuves/${e1}/questions`, { text: 'a', images: [mine.url] });
  await api('POST', `/api/epreuves/${e2}/questions`, { text: 'b', images: [shared.url] });
  const { id: s1 } = await api('POST', '/api/scenarios', { name: 'A supprimer', epreuves: [{ epreuve_id: e1 }, { epreuve_id: e2 }] });
  const { id: s2 } = await api('POST', '/api/scenarios', { name: 'A garder', epreuves: [{ epreuve_id: e2 }] });
  // sans l'option : seul le scenario disparait
  const plain = await fetch(base + '/api/scenarios/' + (await api('POST', '/api/scenarios', { name: 'Simple', epreuves: [{ epreuve_id: e1 }] })).id, { method: 'DELETE' }).then((r) => r.json());
  assert.deepEqual(plain.deletedEpreuves, []);
  assert.ok((await api('GET', '/api/epreuves')).some((e) => e.id === e1));
  const res = await fetch(base + '/api/scenarios/' + s1 + '?withEpreuves=1', { method: 'DELETE' }).then((r) => r.json());
  assert.deepEqual([res.deletedEpreuves, res.keptEpreuves, res.deletedMedias], [['Seule a moi'], ['Partagee'], 1]);
  const eps = await api('GET', '/api/epreuves');
  assert.equal(eps.some((e) => e.id === e1), false);
  assert.equal(eps.some((e) => e.id === e2), true);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', mine.url)), false, 'media orphelin supprime');
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', shared.url)), true, 'media encore utilise conserve');
  assert.ok((await api('GET', '/api/scenarios')).some((s) => s.id === s2));
});

test('descriptif d\'epreuve : API, export/import et mise a jour', async () => {
  const { id } = await api('POST', '/api/epreuves', { name: 'Lekeldesmichels', response_type: 'qcm', description: '  Blind test : la réponse est toujours un Michel célèbre.  ' });
  let ep = (await api('GET', '/api/epreuves')).find((e) => e.id === id);
  assert.equal(ep.description, 'Blind test : la réponse est toujours un Michel célèbre.');
  await api('PUT', `/api/epreuves/${id}`, { name: 'Lekeldesmichels', response_type: 'qcm' }); // client ancien : descriptif conserve
  ep = (await api('GET', '/api/epreuves')).find((e) => e.id === id);
  assert.match(ep.description, /Michel/);
  const zip = Buffer.from(await (await fetch(base + `/api/export?epreuves=${id}`)).arrayBuffer());
  assert.match(JSON.parse(readZip(zip).get('quiz.json').read().toString()).epreuves[0].description, /Michel/);
  await api('PUT', `/api/epreuves/${id}`, { name: 'Lekeldesmichels', response_type: 'qcm', description: '' });
  assert.equal((await api('GET', '/api/epreuves')).find((e) => e.id === id).description, null);
  const r = await importRaw(zip, '?conflict=replace');
  assert.deepEqual(r.epreuves.replaced, ['Lekeldesmichels']);
  assert.match((await api('GET', '/api/epreuves')).find((e) => e.id === id).description, /Michel/);
});

test('descriptif de scenario : API, export/import, mise a jour', async () => {
  const { id: e1 } = await api('POST', '/api/epreuves', { name: 'EpDesc', response_type: 'qcm' });
  const { id } = await api('POST', '/api/scenarios', { name: 'ScDesc', description: ' Soiree familiale de 1 h 15 ', epreuves: [{ epreuve_id: e1 }] });
  const get = async () => (await api('GET', '/api/scenarios')).find((s) => s.id === id);
  assert.equal((await get()).description, 'Soiree familiale de 1 h 15');
  await api('PUT', `/api/scenarios/${id}`, { name: 'ScDesc', epreuves: [{ epreuve_id: e1 }] }); // ancien client : conserve
  assert.match((await get()).description, /familiale/);
  const zip = Buffer.from(await (await fetch(base + `/api/export?scenarios=${id}`)).arrayBuffer());
  assert.match(JSON.parse(readZip(zip).get('quiz.json').read().toString()).scenarios[0].description, /familiale/);
  await api('PUT', `/api/scenarios/${id}`, { name: 'ScDesc', description: '', epreuves: [{ epreuve_id: e1 }] });
  assert.equal((await get()).description, null);
  const r = await importRaw(zip, '?conflict=replace');
  assert.deepEqual(r.scenarios.replaced, ['ScDesc']);
  assert.match((await get()).description, /familiale/);
});

test('question musicale : option « afficher la video » (API, export/import)', async () => {
  const { id } = await api('POST', '/api/epreuves', { name: 'Clips', response_type: 'qcm' });
  const url = 'https://www.youtube.com/watch?v=fJ9rUzIMcZQ';
  const q1 = (await api('POST', `/api/epreuves/${id}/questions`, { text: 'Son seul', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: url })).id;
  const q2 = (await api('POST', `/api/epreuves/${id}/questions`, { text: 'Video', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: url, media_show: true })).id;
  const qsOf = async (eid) => (await api('GET', '/api/epreuves')).find((e) => e.id === eid).questions;
  const list = () => qsOf(id);
  let qs = await list();
  assert.equal(qs.find((q) => q.id === q1).media_show, 0);
  assert.equal(qs.find((q) => q.id === q2).media_show, 1);
  await api('PUT', `/api/questions/${q1}`, { text: 'Son seul', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: url, media_show: true });
  await api('PUT', `/api/questions/${q2}`, { text: 'Video', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: '', media_show: true }); // sans lien : remis a 0
  qs = await list();
  assert.equal(qs.find((q) => q.id === q1).media_show, 1);
  assert.equal(qs.find((q) => q.id === q2).media_show, 0);
  await api('PUT', `/api/questions/${q2}`, { text: 'Video', qcm_options: ['a', 'b'], qcm_correct_index: 0, media_url: url, media_show: true });
  const zip = Buffer.from(await (await fetch(base + `/api/export?epreuves=${id}`)).arrayBuffer());
  const exp = JSON.parse(readZip(zip).get('quiz.json').read().toString()).epreuves[0].questions;
  assert.deepEqual(exp.map((q) => !!q.media_show), [true, true]);
  await api('DELETE', `/api/epreuves/${id}`);
  await importRaw(zip);
  const nid = (await api('GET', '/api/epreuves')).find((e) => e.name === 'Clips').id;
  assert.deepEqual((await qsOf(nid)).map((q) => q.media_show), [1, 1]);
});
