'use strict';
// Effets d'ecran : bibliotheque, declenchement manuel, regles automatiques par scenario, export/import.
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-fx-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const { io: ioc } = require('socket.io-client');
const app = require('../server');
const { readZip } = require('../archive');

let srv, base, ctl, phone, display;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client(role) {
  return new Promise((resolve, reject) => {
    const s = ioc(base, { transports: ['websocket'], reconnection: false });
    s.latest = null; s.fxs = [];
    s.on('state', (st) => { s.latest = st; });
    s.on('fx', (p) => s.fxs.push(p));
    s.on('connect', () => { s.emit('register-role', role); resolve(s); });
    s.on('connect_error', reject);
  });
}
async function until(sock, pred, what) {
  for (let i = 0; i < 150; i++) { if (sock.latest && pred(sock.latest)) return sock.latest; await sleep(20); }
  assert.fail('Etat attendu non atteint : ' + what);
}
async function untilFx(sock, n, what) {
  for (let i = 0; i < 150; i++) { if (sock.fxs.length >= n) return sock.fxs; await sleep(20); }
  assert.fail('Effet attendu non recu : ' + what);
}
const api = (method, url, body) => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json().then((j) => Object.assign(j, { _status: r.status })));
const clear = () => [ctl, phone, display].forEach((s) => { s.fxs.length = 0; });

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  ctl = await client('control'); phone = await client('phone'); display = await client('display');
});
test.after(() => { [ctl, phone, display].forEach((s) => s && s.close()); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

test('bibliotheque : creation, liste, refus des urls dangereuses, suppression', async () => {
  const bad = await api('POST', '/api/fx', { name: 'Mauvais', media: 'javascript:alert(1)' });
  assert.equal(bad._status, 400);
  const ok = await api('POST', '/api/fx', { name: 'Bravo GIF', media: 'https://exemple.test/bravo.gif', jingle: 'win', caption: 'Bravo {team}', duration: 3 });
  assert.match(ok.key, /^fx-bravo-gif-/);
  const list = await api('GET', '/api/fx');
  assert.ok(list.builtin.length >= 11 && list.events.length >= 10);
  const mine = list.library.find((e) => e.key === ok.key);
  assert.deepEqual([mine.media_type, mine.duration, mine.jingle], ['image', 3000, 'win']);
  await api('DELETE', '/api/fx/' + ok.key);
  assert.equal((await api('GET', '/api/fx')).library.some((e) => e.key === ok.key), false);
});

test('declenchement manuel : projecteur et gestionnaire, telephones sur option', async () => {
  clear();
  ctl.emit('play-fx', { fx: 'confetti', caption: 'Bravo !' });
  const got = await untilFx(display, 1, 'display');
  assert.deepEqual([got[0].animation, got[0].jingle, got[0].caption], ['confetti', 'win', 'Bravo !']);
  await untilFx(ctl, 1, 'control');
  await sleep(150);
  assert.equal(phone.fxs.length, 0, 'pas de telephone par defaut');
  ctl.emit('play-fx', { fx: 'flash', phones: true });
  await untilFx(phone, 1, 'phone');
  ctl.emit('play-fx', { fx: 'inconnu' });
  await sleep(150);
  assert.equal(display.fxs.length, 2);
});

async function setupScenario(fx_rules, answerTeam) {
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'FX', response_type: 'qcm', default_points: 10, mode_settings: { mode: 'allfriends' } });
  await api('POST', `/api/epreuves/${epId}/questions`, { text: 'Q', qcm_options: ['a', 'b'], qcm_correct_index: 0 });
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'SC-FX', epreuves: [{ epreuve_id: epId }], fx_rules });
  ctl.emit('launch-scenario', scId);
  await until(ctl, (s) => s.game.hasScenario && s.game.menuVisible, 'scenario');
  ctl.emit('sync-teams', [{ name: 'A', value: 0 }, { name: 'B', value: 0 }]);
  await until(ctl, (s) => s.teams.length === 2, 'equipes');
  ctl.emit('launch-epreuve', epId);
  await until(ctl, (s) => !s.game.menuVisible, 'epreuve');
  clear();
  ctl.emit('start-epreuve');
  await until(ctl, (s) => s.game.epreuveStarted, 'demarree');
  return { epId, scId };
}

test('regles automatiques : demarrage, premiere bonne reponse avec nom de l\'equipe, fin d\'epreuve', async () => {
  await setupScenario({ enabled: true, rules: [
    { event: 'epreuve-start', fx: 'jingle-drumroll' },
    { event: 'first-correct', fx: 'confetti', caption: '🎉 {team} !' },
    { event: 'epreuve-end', fx: 'jingle-fanfare' }
  ] });
  let fxs = await untilFx(display, 1, 'demarrage');
  assert.equal(fxs[0].jingle, 'drumroll');
  phone.emit('submit-answer', { team: 'B', value: 0 });
  fxs = await untilFx(display, 2, 'premiere bonne reponse');
  assert.deepEqual([fxs[1].event, fxs[1].caption], ['first-correct', '🎉 B !']);
  ctl.emit('next-question');
  fxs = await untilFx(display, 3, 'fin d\'epreuve');
  assert.equal(fxs[2].event, 'epreuve-end');
  assert.equal(ctl.latest.game.fxEnabled, true);
});

test('effets desactives : aucune regle jouee', async () => {
  await setupScenario({ enabled: false, rules: [{ event: 'epreuve-start', fx: 'flash' }, { event: 'first-correct', fx: 'confetti' }] });
  phone.emit('submit-answer', { team: 'A', value: 0 });
  await until(ctl, (s) => s.teamScores.A === 10, 'points');
  await sleep(200);
  assert.equal(display.fxs.length, 0);
  assert.equal(ctl.latest.game.fxEnabled, false);
});

test('regle limitee a une epreuve, changement de leader', async () => {
  const { epId } = await setupScenario({ enabled: true, rules: [
    { event: 'epreuve-start', fx: 'flash', epreuve: 999999 },
    { event: 'leader-change', fx: 'stars', caption: '👑 {team}' }
  ] });
  await sleep(150);
  assert.equal(display.fxs.length, 0, "regle d'une autre epreuve ignoree");
  phone.emit('submit-answer', { team: 'A', value: 0 });
  await until(ctl, (s) => s.teamScores.A === 10, 'A en tete');
  assert.equal(display.fxs.length, 0, 'premier leader : pas de changement');
  ctl.emit('sync-teams', [{ name: 'A', value: 10 }, { name: 'B', value: 30 }]);
  const fxs = await untilFx(display, 1, 'changement de leader');
  assert.equal(fxs[0].caption, '👑 B');
  assert.ok(epId);
});

test('export / import : regles et effets personnalises conserves', async () => {
  const { key } = await api('POST', '/api/fx', { name: 'Voyage', media: 'https://exemple.test/v.gif', jingle: 'fanfare' });
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'EX', response_type: 'qcm' });
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'SC-EXPORT', epreuves: [{ epreuve_id: epId }], fx_rules: { enabled: true, phones: true, rules: [{ event: 'wrong', fx: key, caption: 'Oups' }, { event: 'bet-won', fx: 'stars' }] } });
  const zip = Buffer.from(await (await fetch(base + '/api/export?scenarios=' + scId)).arrayBuffer());
  const doc = JSON.parse(readZip(zip).get('quiz.json').read().toString());
  assert.equal(doc.fx.length, 1);
  assert.equal(doc.scenarios[0].fx_rules.rules.length, 2);
  await api('DELETE', '/api/scenarios/' + scId);
  await api('DELETE', '/api/fx/' + key);
  const rep = await fetch(base + '/api/import', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: zip }).then((r) => r.json());
  assert.equal(rep.fx, 1);
  const sc = (await api('GET', '/api/scenarios')).find((s) => s.name === 'SC-EXPORT');
  assert.deepEqual([sc.fx_rules.enabled, sc.fx_rules.phones, sc.fx_rules.rules[0].fx], [true, true, key]);
  assert.ok((await api('GET', '/api/fx')).library.some((e) => e.key === key));
});

test('recherche de GIF : non configuree, puis via un faux GIPHY (cle jamais exposee, filtre d\'hotes)', async () => {
  delete process.env.GIPHY_API_KEY;
  assert.deepEqual(await api('GET', '/api/gif-search?q=bravo').then((r) => [r.configured, r.results.length]), [false, 0]);
  const seen = [];
  const fake = http.createServer((req, res) => {
    seen.push(req.url);
    if (/boom/.test(req.url)) { res.statusCode = 500; return res.end('{}'); }
    const g = (id, host) => ({ id, title: 'GIF ' + id, images: { downsized_large: { url: `https://${host}/media/${id}/giphy.gif?cid=x` }, fixed_height_small: { url: `https://${host}/media/${id}/100.gif` } } });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [g('a1', 'media1.giphy.com'), g('b2', 'evil.example.com')], pagination: { total_count: 100, count: 2, offset: 0 } }));
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.GIPHY_API_KEY = 'secret-key';
  process.env.GIPHY_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  try {
    const r = await api('GET', '/api/gif-search?q=bravo%20les%20amis');
    assert.equal(r.configured, true);
    assert.deepEqual(r.results.map((x) => x.id), ['a1'], 'hotes non GIPHY ecartes');
    assert.equal(r.next, 24);
    assert.ok(!JSON.stringify(r).includes('secret-key'), 'la cle ne sort jamais du serveur');
    assert.match(seen[0], /\/v1\/gifs\/search\?.*rating=g.*q=bravo\+les\+amis/);
    await api('GET', '/api/gif-search');
    assert.match(seen[1], /\/v1\/gifs\/trending/);
    const bad = await api('GET', '/api/gif-search?q=boom');
    assert.equal(bad._status, 502);
    assert.match(bad.error, /GIPHY/);
  } finally { delete process.env.GIPHY_API_KEY; delete process.env.GIPHY_API_BASE; fake.close(); }
});

test('cle GIPHY saisie dans l\'app : statut sans jamais renvoyer la cle, effacement', async () => {
  delete process.env.GIPHY_API_KEY;
  assert.equal((await api('GET', '/api/giphy-key')).configured, false);
  const put = await api('PUT', '/api/giphy-key', { key: '  abc123DEF  ' });
  assert.equal(put.configured, true);
  assert.equal(put.source, 'app');
  assert.ok(!JSON.stringify(put).includes('abc123'));
  assert.equal((await api('GET', '/api/gif-search?q=x')).configured, true);
  const bad = await api('PUT', '/api/giphy-key', { key: 'a b<c>' });
  assert.equal(bad._status, 400);
  const del = await api('PUT', '/api/giphy-key', { key: '' });
  assert.equal(del.configured, false);
});

test('banque de sons Freesound : cle, recherche CC0, import (licence verifiee, fichier cree)', async () => {
  delete process.env.FREESOUND_API_KEY;
  assert.equal((await api('GET', '/api/sound-search?q=applause')).configured, false);
  const seen = [];
  const fake = http.createServer((req, res) => {
    seen.push(req.url);
    if (req.url.startsWith('/preview/')) { res.setHeader('content-type', 'audio/mpeg'); return res.end(Buffer.from('ID3fakeaudio')); }
    res.setHeader('content-type', 'application/json');
    const port = fake.address().port;
    if (req.url.startsWith('/apiv2/search/text/')) {
      return res.end(JSON.stringify({ next: 'x', results: [
        { id: 11, name: 'Applause', duration: 3.2, username: 'bob', previews: { 'preview-hq-mp3': `http://127.0.0.1:${port}/preview/11.mp3` } },
        { id: 12, name: 'Evil', duration: 1, username: 'eve', previews: { 'preview-hq-mp3': 'https://evil.example.com/x.mp3' } }] }));
    }
    const m = req.url.match(/^\/apiv2\/sounds\/(\d+)\//);
    if (m) return res.end(JSON.stringify({ id: +m[1], name: 'Applause.wav', license: m[1] === '11' ? 'http://creativecommons.org/publicdomain/zero/1.0/' : 'http://creativecommons.org/licenses/by/4.0/', previews: { 'preview-hq-mp3': `http://127.0.0.1:${port}/preview/${m[1]}.mp3` } }));
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.FREESOUND_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  try {
    const put = await api('PUT', '/api/freesound-key', { key: 'fskey12345' });
    assert.equal(put.configured, true);
    assert.ok(!JSON.stringify(put).includes('fskey12345'));
    const r = await api('GET', '/api/sound-search?q=applause');
    assert.deepEqual(r.results.map((x) => x.id), [11], 'hote non Freesound ecarte');
    assert.equal(r.next, 2);
    assert.ok(!JSON.stringify(r).includes('fskey12345'));
    assert.match(decodeURIComponent(seen[0].replace(/\+/g, " ")), /license:"Creative Commons 0"/);
    const imp = await api('POST', '/api/sound-import', { id: 11 });
    assert.match(imp.url, /^\/uploads\/[0-9a-f-]+\.mp3$/);
    const file = path.join(app.uploadsDir || path.join(__dirname, '..', 'public', 'uploads'), path.basename(imp.url));
    assert.ok(fs.existsSync(file));
    fs.unlinkSync(file);
    assert.equal((await api('POST', '/api/sound-import', { id: 13 }))._status, 403, 'licence non CC0 refusee');
    assert.equal((await api('POST', '/api/sound-import', { id: 'abc' }))._status, 400);
    assert.equal((await api('PUT', '/api/freesound-key', { key: '' })).configured, false);
  } finally { delete process.env.FREESOUND_API_BASE; fake.close(); }
});

test('console d\'effets : effets masques memorises cote serveur', async () => {
  assert.deepEqual((await api('GET', '/api/fx')).hidden, []);
  const r = await api('PUT', '/api/fx-console', { hidden: ['flash', 'rain', 'flash', 42] });
  assert.deepEqual(r.hidden, ['flash', 'rain']);
  assert.deepEqual((await api('GET', '/api/fx')).hidden, ['flash', 'rain']);
  assert.equal((await api('PUT', '/api/fx-console', { hidden: 'x' }))._status, 400);
  assert.equal((await api('PUT', '/api/fx-console', {}))._status, 400);
  const o = await api('PUT', '/api/fx-console', { order: ['rain', 'confetti', 'rain'] });
  assert.deepEqual(o.order, ['rain', 'confetti']);
  assert.deepEqual(o.hidden, ['flash', 'rain'], 'l\'ordre seul ne touche pas aux masques');
  assert.deepEqual((await api('GET', '/api/fx')).order, ['rain', 'confetti']);
  await api('PUT', '/api/fx-console', { order: [] });
  await api('PUT', '/api/fx-console', { hidden: [] });
});

test('effets integres : modifier, retablir l\'original, supprimer, restaurer', async () => {
  const lib = () => api('GET', '/api/fx');
  assert.deepEqual((await lib()).removed, []);
  assert.equal((await api('PUT', '/api/fx/confetti', { name: 'Confettis dores', animation: 'confetti', jingle: 'fanfare', duration: 5, caption: 'Bravo' })).ok, true);
  assert.equal((await lib()).library.find((e) => e.key === 'confetti').name, 'Confettis dores');
  await api('DELETE', '/api/fx/confetti?restore=1');
  assert.equal((await lib()).library.some((e) => e.key === 'confetti'), false);
  assert.deepEqual((await lib()).removed, []);
  await api('DELETE', '/api/fx/flash');
  assert.deepEqual((await lib()).removed, ['flash']);
  const lim = (await api('GET', '/api/fx')).builtin.length; assert.ok(lim >= 11);
  ctl.emit('play-fx', { fx: 'flash' }); await sleep(200);
  assert.equal(display.fxs.filter((f) => f.fx === 'flash').length, 0, 'effet supprime : rien n\'est envoye');
  await api('POST', '/api/fx-restore', {});
  assert.deepEqual((await lib()).removed, []);
  ctl.emit('play-fx', { fx: 'flash' });
  await untilFx(display, 1, 'flash restaure');
});
