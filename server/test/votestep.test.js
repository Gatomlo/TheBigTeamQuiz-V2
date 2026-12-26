'use strict';
// Etapes de vote du scenario : options preparees, egalite, vote reserve aux derniers, scenario autonome.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io: ioc } = require('socket.io-client');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-vs-'));
const port = 3000 + 900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let child, ctl, phone, A, B, C;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { QUIZ_DATA_DIR: dir, PORT: String(port), MANAGER_PASSWORD: 'test-password', STRICT_CONTROL: '0' }), stdio: 'ignore'
  });
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/leaderboard'); break; } catch (e) { await sleep(100); } }
  const client = (role) => new Promise((resolve) => {
    const s = ioc(base, { transports: ['websocket'], reconnection: false });
    s.on('state', (st) => { s.latest = st; });
    s.on('connect', () => { s.emit('register-role', role); resolve(s); });
  });
  ctl = await client('control');
  phone = await client('phone');
  const api = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const mk = async (name) => {
    const { id } = await api('/api/epreuves', { name, response_type: 'qcm', default_points: 10, description: 'secret' });
    await api(`/api/epreuves/${id}/questions`, { text: '?', qcm_options: ['a', 'b'], qcm_correct_index: 0 });
    return id;
  };
  A = await mk('A'); B = await mk('B'); C = await mk('C');
});
test.after(() => { ctl.close(); phone.close(); child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const api = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const until = async (fn, label) => { for (let i = 0; i < 400; i++) { if (ctl.latest && fn(ctl.latest)) return ctl.latest; await sleep(25); } throw new Error(label + ' : ' + JSON.stringify(ctl.latest && { vote: ctl.latest.vote, auto: ctl.latest.game.auto })); };
const ask = (s, ev, payload) => new Promise((r) => s.emit(ev, payload, r));
const vote = (team, id) => ask(phone, 'cast-vote', { team, epreuveId: id });
async function launch(epreuves, settings, scores = { X: 0, Y: 0, Z: 0 }) {
  const { id } = await api('/api/scenarios', { name: 'S' + Math.random(), epreuves, vote_settings: settings });
  ctl.emit('close-game');
  await until((s) => !s.game.hasScenario && !s.teams.length, 'vide');
  ctl.emit('sync-teams', Object.entries(scores).map(([name, value]) => ({ name, value })));
  await until((s) => s.teams.length === 3, 'equipes');
  ctl.emit('launch-scenario', id);
  await until((s) => s.game.hasScenario, 'scenario');
  return id;
}

test('etape de vote : options preparees, meme epreuve avec deux modes, egalite tranchee par l\'animateur, derniers seuls votants', async () => {
  const scId = await launch([
    { epreuve_id: A, vote_group: 1, vote_last: true },
    { epreuve_id: A, vote_group: 1, vote_last: true, mode_override: { mode: 'allfriends' } },
    { epreuve_id: B, vote_group: 1, vote_last: true },
    { epreuve_id: A },
    { epreuve_id: B, vote_group: 2 },
    { epreuve_id: C, vote_group: 2 }
  ], { stepLaunch: 'manual', duration: 0 }, { X: 0, Y: 0, Z: 20 });
  let s = ctl.latest;
  const ids = s.game.epreuves.map((e) => e.id);
  assert.equal(new Set(ids).size, 6, 'chaque entree a son identifiant');
  assert.equal(s.game.pendingVoteGroup, 1);
  assert.equal(s.vote, null, 'lancement manuel');
  assert.deepEqual(s.game.epreuves[0].tags, ['Classique']);
  assert.deepEqual(s.game.epreuves[1].tags, ['Tous copains']);

  assert.deepEqual(await ask(ctl, 'start-step-vote', { group: 1 }), { ok: true });
  s = await until((st) => st.vote && st.vote.status === 'open', 'ouvert');
  assert.deepEqual(s.vote.options, ids.slice(0, 3));
  assert.deepEqual(s.vote.voters, ['X', 'Y']);
  assert.equal((await vote('Z', ids[0])).ok, false, 'Z mene : ne vote pas');
  await vote('X', ids[0]);
  await vote('Y', ids[1]);
  s = await until((st) => st.vote.status === 'closed', 'clos');
  assert.equal(s.vote.needsHost, true);
  assert.equal(s.vote.winnerId, null);
  ctl.emit('set-vote-winner', ids[1]);
  s = await until((st) => st.vote && st.vote.winnerId === ids[1], 'tranche');
  ctl.emit('launch-epreuve', ids[1]);
  s = await until((st) => !st.game.menuVisible, 'lancee');
  assert.equal(s.game.current.mode.mode, 'allfriends');
  assert.deepEqual(s.game.playedEpreuveIds.sort(), [ids[0], ids[1], ids[3]].sort(), 'l\'epreuve A n\'est plus reproposee');
  assert.deepEqual(s.game.skippedEpreuveIds, [ids[2]]);
  // l'etape suivante : A deja jouee, on passe au groupe 2, ou B revient
  assert.equal(s.game.pendingVoteGroup, 2);
  // export / import : les groupes sont conserves
  const zip = await (await fetch(base + '/api/export?scenarios=' + scId)).arrayBuffer();
  await fetch(base + '/api/import?conflict=copy', { method: 'POST', body: zip });
  const list = await (await fetch(base + '/api/scenarios')).json();
  const copy = list.find((x) => x.id !== scId && x.name.startsWith(list.find((y) => y.id === scId).name));
  assert.deepEqual(copy.epreuves.map((e) => [e.vote_group, !!e.vote_last]), [[1, true], [1, true], [1, true], [null, false], [2, false], [2, false]]);
});

test('lancement automatique de l\'etape de vote et descriptif absent du vote', async () => {
  await launch([{ epreuve_id: A, vote_group: 1 }, { epreuve_id: B, vote_group: 1 }], { stepLaunch: 'auto', duration: 0 });
  const s = await until((st) => st.vote && st.vote.status === 'open', 'ouvert tout seul');
  assert.equal(s.vote.step, true);
  assert.equal(s.vote.voters, null);
});

test('scenario autonome : vote d\'etape, tirage au sort puis presentation de la gagnante', async () => {
  await launch([{ epreuve_id: A, vote_group: 1 }, { epreuve_id: B, vote_group: 1 }],
    { duration: 30, autopilot: { enabled: true, readySeconds: 1 } });
  let s = await until((st) => st.game.auto && st.game.auto.phase === 'vote' && st.vote, 'vote autonome');
  const [a, b] = s.vote.options;
  await vote('X', a); await vote('Y', b);
  ctl.emit('auto-skip'); // cloture : egalite -> tirage
  s = await until((st) => st.vote && st.vote.status === 'closed', 'clos');
  assert.equal(s.vote.needsHost, false);
  assert.ok([a, b].includes(s.vote.winnerId));
  const winner = s.vote.winnerId;
  ctl.emit('auto-skip'); // lancement sans attendre
  s = await until((st) => st.game.auto && st.game.auto.phase !== 'vote', 'presentation');
  assert.ok(s.game.playedEpreuveIds.includes(winner));
  assert.equal(s.game.skippedEpreuveIds.length, 1);
  ctl.emit('auto-stop');
});
