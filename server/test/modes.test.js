'use strict';
// Modes de jeu des epreuves, de bout en bout (API + Socket.IO) : points automatiques, joker/pari avec phase
// d'annonce, eliminatoire, chaine, mort subite, surcharge par scenario, annulation.
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-modes-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const { io: ioc } = require('socket.io-client');
const app = require('../server');

let srv, base, ctl, phone, display;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client(role) {
  return new Promise((resolve, reject) => {
    const s = ioc(base, { transports: ['websocket'], reconnection: false });
    s.latest = null;
    s.on('state', (st) => { s.latest = st; });
    s.on('connect', () => { s.emit('register-role', role); resolve(s); });
    s.on('connect_error', reject);
  });
}
async function until(sock, pred, what) {
  for (let i = 0; i < 250; i++) {
    if (sock.latest && pred(sock.latest)) return sock.latest;
    await sleep(20);
  }
  assert.fail('Etat attendu non atteint : ' + what);
}
const api = (method, url, body) => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const ack = (sock, event, payload) => new Promise((resolve) => sock.emit(event, payload, resolve));

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  ctl = await client('control');
  phone = await client('phone');
  display = await client('display');
});
test.after(() => { [ctl, phone, display].forEach((s) => s && s.close()); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

// Cree une epreuve + ses questions + un scenario, lance l'epreuve (equipes A/B/C) et renvoie ses ids.
async function setup({ type = 'qcm', mode_settings, override, questions, scores = { A: 0, B: 0, C: 0 }, points = 10, timer = 0 }) {
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'Ep', response_type: type, default_points: points, timer_enabled: !!timer, timer_seconds: timer || 30, mode_settings });
  for (const q of questions) {
    await api('POST', `/api/epreuves/${epId}/questions`, q);
  }
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'Sc', epreuves: [{ epreuve_id: epId, mode_override: override }] });
  ctl.emit('launch-scenario', scId);
  await until(ctl, (s) => s.game.hasScenario && s.game.menuVisible, 'scenario charge');
  ctl.emit('sync-teams', Object.keys(scores).map((name) => ({ name, value: scores[name] })));
  await until(ctl, (s) => s.teams.length === Object.keys(scores).length && s.teamScores.A === scores.A, 'equipes');
  ctl.emit('launch-epreuve', epId);
  await until(ctl, (s) => !s.game.menuVisible && !s.game.epreuveStarted, 'epreuve armee');
  ctl.emit('start-epreuve');
  await until(ctl, (s) => s.game.epreuveStarted, 'epreuve demarree');
  return { epId, scId };
}
const qcm = (text, correct = 1, extra = {}) => ({ text, qcm_options: ['a', 'b', 'c'], qcm_correct_index: correct, host_note: 'b', ...extra });
const answer = (team, value) => phone.emit('submit-answer', { team, value });
const scoresOf = (s) => s.teamScores;

test('API : reglages de mode enregistres, normalises, surcharges par scenario', async () => {
  const { id } = await api('POST', '/api/epreuves', { name: 'X', response_type: 'qcm', mode_settings: { mode: 'ranking', rank1: 20, joker: { enabled: true, count: 3 } } });
  const list = await api('GET', '/api/epreuves');
  const ep = list.find((e) => e.id === id);
  assert.equal(ep.mode_settings.mode, 'ranking');
  assert.equal(ep.mode_settings.rank1, 20);
  assert.equal(ep.mode_settings.joker.count, 3);
  // ancien client : sans mode_settings, les reglages sont conserves
  await api('PUT', `/api/epreuves/${id}`, { name: 'X2', response_type: 'qcm', default_points: 10 });
  assert.equal((await api('GET', '/api/epreuves')).find((e) => e.id === id).mode_settings.mode, 'ranking');
  const { id: sc } = await api('POST', '/api/scenarios', { name: 'S', epreuves: [{ epreuve_id: id, mode_override: { mode: 'allfriends', joker: { count: 1 }, bidon: 5 } }] });
  const scenario = (await api('GET', '/api/scenarios')).find((s) => s.id === sc);
  assert.deepEqual(scenario.epreuves[0].mode_override, { mode: 'allfriends', joker: { count: 1 } });
});

test('QCM "tous copains" : tous les justes marquent, points automatiques', async () => {
  await setup({ mode_settings: { mode: 'allfriends' }, questions: [qcm('Q1')], points: 10 });
  assert.equal(ctl.latest.game.current.mode.auto, true);
  answer('A', 1); answer('B', 1); answer('C', 0);
  const s = await until(ctl, (st) => Object.keys(st.game.validations).length === 3, 'validations');
  assert.deepEqual([scoresOf(s).A, scoresOf(s).B, scoresOf(s).C], [10, 10, 0]);
  assert.equal(s.game.validations.A.status, 'correct');
  assert.equal(s.game.validations.C.status, 'wrong');
  // le telephone ne recoit jamais la bonne reponse ni les notes de l'animateur
  const pub = (await until(phone, (st) => st.game.current, 'etat telephone')).game.current.question;
  assert.equal(pub.qcm_correct_index, undefined);
  assert.equal(pub.host_note, undefined);
});

test('QCM "que le meilleur gagne" : seul le premier juste marque, la faute coute des points', async () => {
  await setup({ mode_settings: { mode: 'bestwins', penalty: 4 }, questions: [qcm('Q1')], scores: { A: 10, B: 10, C: 10 } });
  answer('A', 1);
  await until(ctl, (s) => s.game.validations.A, 'A');
  answer('B', 1); answer('C', 2);
  const s = await until(ctl, (st) => Object.keys(st.game.validations).length === 3, 'validations');
  assert.deepEqual([s.teamScores.A, s.teamScores.B, s.teamScores.C], [20, 10, 6]);
});

test('QCM classement : 1er, 2e, autres', async () => {
  await setup({ mode_settings: { mode: 'ranking', rank1: 10, rank2: 6, rankOthers: 3 }, questions: [qcm('Q1')] });
  for (const t of ['B', 'A', 'C']) { answer(t, 1); await until(ctl, (s) => s.game.validations[t], t); }
  assert.deepEqual([ctl.latest.teamScores.B, ctl.latest.teamScores.A, ctl.latest.teamScores.C], [10, 6, 3]);
});

test('surcharge de scenario : le mode du scenario remplace celui de l\'epreuve', async () => {
  await setup({ mode_settings: { mode: 'allfriends' }, override: { mode: 'ranking', rank1: 50 }, questions: [qcm('Q1')] });
  assert.equal(ctl.latest.game.current.mode.mode, 'ranking');
  answer('A', 1);
  await until(ctl, (s) => s.game.validations.A, 'A');
  assert.equal(ctl.latest.teamScores.A, 50);
});

test('pari (le joker est ignore) : annonce sans enonce, choix secrets, gains et pertes', async () => {
  await setup({
    mode_settings: { mode: 'allfriends', joker: { enabled: true, multiplier: 2, count: 1 }, bet: { enabled: true }, decisionSeconds: 0 },
    questions: [qcm('Question secrete', 1, { teaser: 'Cinéma des années 80' }), qcm('Q2', 1, { teaser: 'Sport' })], scores: { A: 20, B: 20, C: 20 }, points: 10
  });
  // phase d'annonce : le display voit le theme, pas l'enonce ; le gestionnaire voit tout
  const d = await until(display, (s) => s.game.current && s.game.current.mode.phase === 'announce', 'announce');
  assert.equal(d.game.current.question.teaser, 'Cinéma des années 80');
  assert.equal(d.game.current.question.text, null);
  assert.equal(ctl.latest.game.current.question.text, 'Question secrete');
  // personne ne peut repondre avant la revelation
  answer('A', 1);
  await sleep(80);
  assert.equal(ctl.latest.game.answers.A, undefined);
  // choix : A mise 5 (joker refuse, incompatible avec le pari) ; B mise trop haute (plafonnee au score) ; C passe
  assert.deepEqual((await ack(phone, 'set-decision', { team: 'A', joker: true, bet: 5 })).decision, { joker: false, bet: 5 });
  assert.equal((await ack(phone, 'set-decision', { team: 'B', joker: false, bet: 999 })).decision.bet, 20);
  await ack(phone, 'set-decision', { team: 'C', joker: false, bet: 0 });
  const secret = await until(ctl, (s) => s.game.current.mode.decidedTeams.length === 3, 'decisions');
  assert.equal(secret.game.current.mode.decisions.A.joker, false);
  assert.equal((await until(display, (s) => s.game.current.mode.decidedTeams.length === 3, 'display')).game.current.mode.decisions, null);
  ctl.emit('reveal-question');
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revele');
  assert.equal((await until(display, (s) => s.game.current.mode.phase === 'play', 'display revele')).game.current.question.text, 'Question secrete');
  assert.equal(ctl.latest.game.current.mode.settings.joker.enabled, false);
  answer('A', 1); answer('B', 0); answer('C', 1);
  const s = await until(ctl, (st) => Object.keys(st.game.validations).length === 3, 'validations');
  // A : pari gagne = seule la mise (+5, pas les points de la question ni le joker) -> 25 ; B : mise de 20 perdue -> 0 ; C sans mise : 0 -> 20
  assert.deepEqual([s.teamScores.A, s.teamScores.B, s.teamScores.C], [25, 0, 20]);
});

test('joker seul : consomme a la revelation, points doubles, un par scenario', async () => {
  await setup({
    mode_settings: { mode: 'allfriends', joker: { enabled: true, multiplier: 2, count: 1 }, decisionSeconds: 0 },
    questions: [qcm('Q1', 1, { teaser: 'T' }), qcm('Q2', 1, { teaser: 'T' })], points: 10
  });
  assert.equal((await ack(phone, 'set-decision', { team: 'A', joker: true })).decision.joker, true);
  ctl.emit('reveal-question');
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revele');
  assert.equal(ctl.latest.game.current.mode.teams.A.jokersLeft, 0, 'joker consomme');
  answer('A', 1);
  await until(ctl, (s) => s.teamScores.A === 20, 'points doubles');
  ctl.emit('next-question');
  await until(ctl, (s) => s.game.current.questionIndex === 1 && s.game.current.mode.phase === 'announce', 'question 2');
  assert.equal((await ack(phone, 'set-decision', { team: 'A', joker: true })).decision.joker, false);
});

test('pari : une equipe a 0 point mise 1 point sans passer en negatif ; pas de reponse = mise perdue', async () => {
  await setup({ mode_settings: { mode: 'allfriends', bet: { enabled: true }, decisionSeconds: 0 }, questions: [qcm('Q1', 1, { teaser: 'T' }), qcm('Q2', 1, { teaser: 'T' })], scores: { A: 0, B: 10, C: 10 } });
  assert.equal((await ack(phone, 'set-decision', { team: 'A', bet: 7 })).decision.bet, 1);
  await ack(phone, 'set-decision', { team: 'B', bet: 4 });
  ctl.emit('reveal-question');
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revele');
  answer('A', 1); // juste : seule la mise (+1)
  await until(ctl, (s) => s.game.validations.A, 'A');
  assert.equal(ctl.latest.teamScores.A, 1);
  ctl.emit('close-question'); // B n'a pas repondu : mise de 4 perdue
  const s = await until(ctl, (st) => st.game.current.mode.settled, 'cloture');
  assert.deepEqual([s.teamScores.B, s.teamScores.C], [6, 10]);
});

test('chaine : x1, x2, x3 puis remise a zero a la faute', async () => {
  await setup({ mode_settings: { mode: 'allfriends', chain: { enabled: true, cap: 3 } }, questions: [qcm('1'), qcm('2'), qcm('3'), qcm('4')] });
  const expected = [10, 30, 60]; // cumul de A : 10, +20, +30
  for (let i = 0; i < 3; i++) {
    answer('A', 1);
    await until(ctl, (s) => s.game.validations.A, 'A' + i);
    assert.equal(ctl.latest.teamScores.A, expected[i]);
    ctl.emit('next-question');
    await until(ctl, (s) => s.game.current.questionIndex === i + 1, 'suivante');
  }
  answer('A', 0); // faute : serie a zero
  await until(ctl, (s) => s.game.validations.A, 'faute');
  assert.equal(ctl.latest.game.current.mode.teams.A.streak, 0);
});

test('eliminatoire : une faute elimine, derniere equipe en jeu = bonus, vie rendue par l\'animateur', async () => {
  await setup({ mode_settings: { mode: 'allfriends', elimination: { enabled: true, lives: 1, bonus: 25 } }, questions: [qcm('1'), qcm('2')] });
  answer('A', 0); answer('B', 0);
  const s = await until(ctl, (st) => st.game.current.mode.eliminationWinner === 'C', 'vainqueur');
  assert.equal(s.game.current.mode.teams.A.eliminated, true);
  assert.equal(s.teamScores.C, 25);
  ctl.emit('adjust-life', { team: 'A', delta: 1 });
  const s2 = await until(ctl, (st) => st.game.current.mode.teams.A.lives === 1, 'vie rendue');
  assert.equal(s2.game.current.mode.teams.A.eliminated, false);
  ctl.emit('next-question');
  await until(ctl, (st) => st.game.current.questionIndex === 1, 'question 2');
  answer('B', 1); // equipe eliminee : reponse refusee
  await sleep(80);
  assert.equal(ctl.latest.game.answers.B, undefined);
});

test('buzzer "que le meilleur gagne" : points auto, penalite, annulation', async () => {
  await setup({ type: 'buzzer', mode_settings: { mode: 'bestwins', penalty: 3 }, questions: [{ text: 'Q1', host_note: 'r' }], scores: { A: 10, B: 10, C: 10 } });
  phone.emit('buzz', 'A');
  await until(ctl, (s) => s.round.activeTeam === 'A', 'A active');
  const wrong = await ack(ctl, 'resolve-wrong', {});
  assert.equal(wrong.auto, true);
  assert.equal(ctl.latest.teamScores.A, 7);
  assert.equal(ctl.latest.round.lastResult.penalty, 3);
  assert.equal((await ack(ctl, 'undo-auto', {})).ok, true);
  await until(ctl, (s) => s.teamScores.A === 10 && !s.round.excludedTeams.includes('A'), 'annule');
  phone.emit('buzz', 'B');
  await until(ctl, (s) => s.round.activeTeam === 'B', 'B active');
  const good = await ack(ctl, 'resolve-correct', { team: 'B' });
  assert.deepEqual([good.auto, good.points], [true, 10]);
  assert.equal(ctl.latest.teamScores.B, 20);
});

test('mort subite : la main reste a l\'equipe tant qu\'elle ne se trompe pas', async () => {
  await setup({ type: 'buzzer', mode_settings: { mode: 'suddendeath' }, questions: [{ text: 'Q1', host_note: 'r' }, { text: 'Q2', host_note: 'r' }, { text: 'Q3', host_note: 'r' }] });
  phone.emit('buzz', 'A');
  await until(ctl, (s) => s.round.activeTeam === 'A', 'A');
  await ack(ctl, 'resolve-correct', { team: 'A' });
  assert.equal(ctl.latest.game.current.mode.holder, 'A');
  ctl.emit('next-question');
  await until(ctl, (s) => s.game.current.questionIndex === 1 && s.round.open, 'Q2 ouverte');
  phone.emit('buzz', 'B'); // B n'a pas la main
  await sleep(80);
  assert.equal(ctl.latest.round.buzzes.length, 0);
  phone.emit('buzz', 'A');
  await until(ctl, (s) => s.round.activeTeam === 'A', 'A reprend');
  await ack(ctl, 'resolve-wrong', {}); // erreur : la main est perdue
  assert.equal(ctl.latest.game.current.mode.holder, null);
  phone.emit('buzz', 'B');
  await until(ctl, (s) => s.round.activeTeam === 'B', 'B peut buzzer');
});

test('rattrapage : bonus pour l\'equipe en retard, mesure au debut de l\'epreuve', async () => {
  await setup({ mode_settings: { mode: 'allfriends', catchup: { enabled: true, maxBonusPct: 50 } }, questions: [qcm('1')], scores: { A: 100, B: 50, C: 0 }, points: 10 });
  assert.equal(ctl.latest.game.current.mode.teams.C.catchup, 1.5);
  answer('A', 1); answer('C', 1);
  await until(ctl, (s) => s.game.validations.A && s.game.validations.C, 'validations');
  assert.deepEqual([ctl.latest.teamScores.A, ctl.latest.teamScores.C], [110, 15]);
});

test('epreuve sans mode (historique) : validation manuelle inchangee', async () => {
  await setup({ questions: [qcm('1')] });
  assert.equal(ctl.latest.game.current.mode.auto, false);
  answer('A', 1);
  await until(ctl, (s) => s.game.answers.A, 'reponse');
  assert.equal(ctl.latest.game.validations.A, undefined, 'pas de validation automatique');
  ctl.emit('validate-answer', { team: 'A', correct: true });
  await until(ctl, (s) => s.game.validations.A, 'validation manuelle');
  assert.equal(ctl.latest.teamScores.A, 10);
});

test('revelation a l\'unanimite : la question s\'ouvre quand toutes les equipes ont choisi', async () => {
  await setup({ mode_settings: { mode: 'allfriends', bet: { enabled: true }, decisionSeconds: 0 }, questions: [qcm('Q1', 1, { teaser: 'T' })], scores: { A: 5, B: 5, C: 5 } });
  await ack(phone, 'set-decision', { team: 'A', bet: 2 });
  await ack(phone, 'set-decision', { team: 'B', bet: 0 });
  await sleep(2400);
  assert.equal(ctl.latest.game.current.mode.phase, 'announce', 'C n\'a pas choisi : on attend');
  await ack(phone, 'set-decision', { team: 'C', bet: 0 });
  const s = await until(ctl, (st) => st.game.current.mode.revealAt, 'revelation programmee');
  assert.ok(s.game.current.mode.revealAt > Date.now() - 100);
  await until(ctl, (st) => st.game.current.mode.phase === 'play', 'revele tout seul');
});

test('revelation a l\'unanimite desactivable', async () => {
  await setup({ mode_settings: { mode: 'allfriends', bet: { enabled: true }, decisionSeconds: 0, revealWhenAllDecided: false }, questions: [qcm('Q1', 1, { teaser: 'T' })] });
  for (const t of ['A', 'B', 'C']) await ack(phone, 'set-decision', { team: t, bet: 0 });
  await sleep(2600);
  assert.equal(ctl.latest.game.current.mode.phase, 'announce');
});

test('rattrapage : ecart a la moyenne expose, bonus masquable aux equipes', async () => {
  await setup({ mode_settings: { mode: 'allfriends', catchup: { enabled: true, maxBonusPct: 50 } }, questions: [qcm('1')], scores: { A: 100, B: 50, C: 0 } });
  let t = (await until(phone, (st) => st.game.current && st.game.current.mode, 'phone')).game.current.mode.teams.C;
  assert.deepEqual([t.catchup, t.catchupGap], [1.5, 50]);
  await setup({ mode_settings: { mode: 'allfriends', catchup: { enabled: true, maxBonusPct: 50, visible: false } }, questions: [qcm('1')], scores: { A: 100, B: 50, C: 0 } });
  t = (await until(phone, (st) => st.game.current && st.game.current.mode, 'phone')).game.current.mode.teams.C;
  assert.deepEqual([t.catchup, t.catchupGap], [1, 0], 'cache pour les telephones');
  assert.equal(ctl.latest.game.current.mode.teams.C.catchup, 1.5, 'toujours visible pour l\'animateur');
});

test('bilan de fin d\'epreuve : gains nets, bonnes reponses et paris, envoye au display', async () => {
  await setup({ mode_settings: { mode: 'allfriends', bet: { enabled: true }, decisionSeconds: 0, revealWhenAllDecided: false }, questions: [qcm('Q1', 1, { teaser: 'T' })], scores: { A: 10, B: 10, C: 10 } });
  await ack(phone, 'set-decision', { team: 'A', bet: 4 });
  ctl.emit('reveal-question');
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revele');
  answer('A', 1); answer('B', 0);
  await until(ctl, (s) => s.game.validations.A && s.game.validations.B, 'validations');
  ctl.emit('next-question'); // derniere question : retour au menu + bilan
  const d = await until(display, (s) => s.scoreboardVisible && s.scoreboardVisible.type === 'recap', 'bilan');
  const rows = d.scoreboardVisible.rows;
  assert.equal(rows[0].team_name, 'A');
  assert.deepEqual([rows[0].gain, rows[0].correct, rows[0].bet], [4, 1, 4]); // seule la mise (4) est gagnee
  assert.equal(rows.find((r) => r.team_name === 'B').gain, 0);
  assert.match(d.scoreboardVisible.title, /Bilan/);
});

test('plafonds : par question et par epreuve', async () => {
  await setup({ mode_settings: { mode: 'allfriends', capPerQuestion: 6, capPerEpreuve: 10 }, questions: [qcm('1'), qcm('2'), qcm('3')], points: 10 });
  answer('A', 1);
  await until(ctl, (s) => s.teamScores.A === 6, 'plafond par question (6)');
  ctl.emit('next-question');
  await until(ctl, (s) => s.game.current && s.game.current.questionIndex === 1, 'question 2');
  answer('A', 1);
  await until(ctl, (s) => s.teamScores.A === 10, 'plafond par epreuve (10)');
  ctl.emit('next-question');
  await until(ctl, (s) => s.game.current && s.game.current.questionIndex === 2, 'question 3');
  answer('A', 1);
  await until(ctl, (s) => s.game.validations.A, 'validee');
  assert.equal(ctl.latest.teamScores.A, 10, 'plus rien au-dela du plafond');
});

test('scores masques pendant l\'epreuve : seulement pour display et telephones', async () => {
  await setup({ mode_settings: { mode: 'allfriends', hideScores: true }, questions: [qcm('1')], scores: { A: 30, B: 20, C: 10 } });
  const d = await until(display, (s) => s.scoresHidden === true, 'scores masques');
  assert.deepEqual(d.teamScores, {});
  assert.equal(ctl.latest.teamScores.A, 30);
  assert.equal(ctl.latest.scoresHidden, false);
});

test('apercu des points d\'une question fictive', async () => {
  const r = await api('POST', '/api/modes/preview', {
    settings: { mode: 'ranking', rank1: 10, rank2: 6, rankOthers: 3, joker: { enabled: true, multiplier: 2 } },
    defaultPoints: 10, responseType: 'qcm',
    teams: [{ name: 'A', score: 10, outcome: 'correct', seconds: 4, joker: true }, { name: 'B', score: 10, outcome: 'correct', seconds: 2 }, { name: 'C', score: 10, outcome: 'wrong' }]
  });
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x.delta]));
  assert.deepEqual(by, { A: 12, B: 10, C: 0 }); // B 1er (10), A 2e (6 x joker 2)
});

test('repetition generale d\'un scenario : estimation chiffree et alertes', async () => {
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'Sim', response_type: 'qcm', default_points: 10, mode_settings: { mode: 'allfriends', joker: { enabled: true } } });
  await api('POST', `/api/epreuves/${epId}/questions`, qcm('Q'));
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'SimSc', epreuves: [{ epreuve_id: epId }] });
  const r = await api('POST', `/api/scenarios/${scId}/simulate`, { teams: 4, runs: 50 });
  assert.equal(r.teams, 4);
  assert.equal(r.avgFinal.length, 4);
  assert.ok(r.avgFinal[0] >= r.avgFinal[3]);
  assert.equal(r.epreuves.length, 1);
  assert.ok(r.warnings.some((w) => /sans annonce/.test(w)), 'joker sans annonce signale');
});

test('QCM : la bonne reponse n\'est revelee qu\'apres que tout le monde a repondu (ou sur demande), la note va au display seul', async () => {
  await setup({ mode_settings: { mode: 'allfriends' }, questions: [qcm('Q1', 1, { host_note: 'anecdote' }), qcm('Q2', 2)] });
  const s0 = await until(phone, (s) => s.game.current && s.game.current.question.text === 'Q1', 'Q1 sur telephone');
  assert.equal(s0.game.current.answer, undefined, 'rien avant la revelation');
  answer('A', 0); answer('B', 1);
  await sleep(1900);
  assert.equal(phone.latest.game.current.answer, undefined, 'une equipe n\'a pas repondu : pas de revelation');
  answer('C', 1);
  const sp = await until(phone, (s) => s.game.current && s.game.current.answer, 'revelation auto');
  assert.deepEqual([sp.game.current.answer.index, sp.game.current.answer.text, sp.game.current.answer.note], [1, 'b', null]);
  const sd = await until(display, (s) => s.game.current && s.game.current.answer, 'revelation display');
  assert.equal(sd.game.current.answer.note, 'anecdote');
  // reponses verrouillees apres la revelation
  const before = JSON.stringify(ctl.latest.game.answers);
  answer('A', 2); await sleep(100);
  assert.equal(JSON.stringify(ctl.latest.game.answers), before);
  // question suivante : repart a zero, revelation a la demande de l'animateur
  ctl.emit('next-question');
  await until(phone, (s) => s.game.current && s.game.current.question.text === 'Q2' && !s.game.current.answer, 'Q2');
  ctl.emit('reveal-answer');
  const sp2 = await until(phone, (s) => s.game.current && s.game.current.answer, 'revelation manuelle');
  assert.equal(sp2.game.current.answer.text, 'c');
});

test('descriptif d\'epreuve : visible de l\'animateur et des listes du scenario, jamais du display ni des telephones', async () => {
  const { epId } = await setup({ mode_settings: { mode: 'classic' }, questions: [qcm('QD')] });
  await api('PUT', `/api/epreuves/${epId}`, { name: 'Ep', response_type: 'qcm', description: 'Descriptif secret' });
  ctl.emit('launch-scenario', (await api('GET', '/api/scenarios')).slice(-1)[0].id); // recharge le scenario : le descriptif est relu
  const sc = await until(ctl, (s) => s.game.epreuves.some((e) => e.description === 'Descriptif secret'), 'descriptif dans la liste');
  assert.ok(sc.game.epreuves[0].description);
  ctl.emit('launch-epreuve', epId); ctl.emit('start-epreuve');
  const c = await until(ctl, (s) => s.game.epreuveStarted && s.game.current, 'epreuve');
  assert.equal(c.game.current.epreuveDescription, 'Descriptif secret');
  const p = await until(phone, (s) => s.game.epreuveStarted && s.game.current, 'epreuve tel');
  assert.equal(p.game.current.epreuveDescription, null);
});

test('epreuve choisie mais pas lancee : la question n\'est envoyee ni aux telephones ni au display', async () => {
  const { id: epId } = await api('POST', '/api/epreuves', { name: 'Pas lancee', response_type: 'qcm' });
  await api('POST', `/api/epreuves/${epId}/questions`, qcm('QUESTION SECRETE'));
  const { id: scId } = await api('POST', '/api/scenarios', { name: 'ScL', epreuves: [{ epreuve_id: epId }] });
  ctl.emit('launch-scenario', scId);
  await until(ctl, (s) => s.game.hasScenario && s.game.menuVisible, 'scenario');
  ctl.emit('launch-epreuve', epId);
  const c = await until(ctl, (s) => !s.game.menuVisible && !s.game.epreuveStarted && s.game.current, 'epreuve armee');
  assert.equal(c.game.current.question.text, 'QUESTION SECRETE'); // l'animateur peut previsualiser
  const p = await until(phone, (s) => !s.game.menuVisible && !s.game.epreuveStarted && s.game.current, 'tel');
  assert.equal(p.game.current.question.text, null);
  assert.equal(p.game.current.question.qcm_options, null);
  const d = await until(display, (s) => !s.game.menuVisible && !s.game.epreuveStarted && s.game.current, 'display');
  assert.equal(d.game.current.question.text, null);
  ctl.emit('start-epreuve');
  const after = await until(phone, (s) => s.game.epreuveStarted, 'demarree');
  assert.equal(after.game.current.question.text, 'QUESTION SECRETE');
});

test('option hideNote : la note sous la bonne reponse n\'est plus envoyee au display', async () => {
  await setup({ mode_settings: { mode: 'allfriends', hideNote: true, hidePanel: true }, questions: [qcm('QN', 1, { host_note: 'secret anecdote' })] });
  await until(phone, (s) => s.game.current && s.game.current.question.text === 'QN', 'QN');
  answer('A', 1); answer('B', 1); answer('C', 1);
  const sd = await until(display, (s) => s.game.current && s.game.current.answer, 'revelation display');
  assert.equal(sd.game.current.answer.note, null);
  assert.equal(sd.game.current.mode.settings.hidePanel, true);
});

test('pari : une bonne reponse ne rapporte que la mise ; sans mise, aucun point', async () => {
  await setup({ mode_settings: { mode: 'allfriends', bet: { enabled: true }, decisionSeconds: 0, revealWhenAllDecided: false }, questions: [qcm('Q1', 1, { teaser: 'T' })], scores: { A: 20, B: 20, C: 20 }, points: 10 });
  await ack(phone, 'set-decision', { team: 'A', bet: 10 });
  ctl.emit('reveal-question');
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revele');
  answer('A', 1); answer('B', 1);
  await until(ctl, (s) => s.game.validations.A && s.game.validations.B, 'validations');
  assert.deepEqual([ctl.latest.teamScores.A, ctl.latest.teamScores.B], [30, 20]); // A : +10 (mise seule) ; B sans mise : 0
});

test('classement final : les bonnes reponses QCM comptent (et les annulations les retirent)', async () => {
  await setup({ mode_settings: { mode: 'allfriends' }, questions: [qcm('Q1'), qcm('Q2'), qcm('Q3')] });
  ctl.emit('close-game'); // repart de compteurs vides
  await until(ctl, (s) => !s.game.hasScenario, 'remise a zero');
  await setup({ mode_settings: { mode: 'allfriends' }, questions: [qcm('Q1'), qcm('Q2'), qcm('Q3')] });
  for (let i = 0; i < 3; i++) {
    if (i) { ctl.emit('next-question'); await until(ctl, (s) => s.game.current.questionIndex === i, 'question ' + i); }
    answer('A', 1);
    await until(ctl, (s) => s.game.validations.A, 'A');
  }
  ctl.emit('undo-auto');
  await until(ctl, (s) => !s.game.validations.A, 'annule');
  ctl.emit('close-game');
  const s = await until(ctl, (st) => st.scoreboardVisible && st.scoreboardVisible.type === 'closing', 'classement final');
  assert.ok(s.scoreboardVisible.statLines.some((l) => l.endsWith('A (2)')), JSON.stringify(s.scoreboardVisible.statLines));
});

test('QCM chronometre : echeance diffusee aux joueurs, retiree a la revelation', async () => {
  await setup({ mode_settings: { mode: 'allfriends' }, questions: [qcm('Q1')], timer: 30 });
  const s = await until(phone, (st) => st.game.current && st.game.current.answerEndsAt, 'echeance');
  assert.ok(s.game.current.answerEndsAt - s.serverNow <= 30000);
  ctl.emit('reveal-answer');
  await until(phone, (st) => st.game.current.answer && !st.game.current.answerEndsAt, 'revele');
});

test('joker : ajout et retrait sans validation, revelation des que les equipes ayant un joker ont clique, puis plus d\'annonce', async () => {
  await setup({
    mode_settings: { mode: 'allfriends', joker: { enabled: true, count: 1 }, decisionSeconds: 0 },
    questions: [qcm('Q1', 1, { teaser: 'T' }), qcm('Q2', 1, { teaser: 'T' })], points: 10
  });
  const jokerFor = (team, on) => ack(phone, 'set-decision', { team, joker: on });
  await jokerFor('A', true);
  await until(ctl, (s) => s.game.current.mode.decidedTeams.includes('A'), 'A a ajoute');
  await jokerFor('A', false);
  await until(ctl, (s) => !s.game.current.mode.decidedTeams.length, 'A a retire');
  for (const t of ['A', 'B', 'C']) await jokerFor(t, true);
  await until(ctl, (s) => s.game.current.mode.phase === 'play', 'revelee quand tous ont clique');
  ctl.emit('next-question');
  await until(ctl, (s) => s.game.current.questionIndex === 1 && s.game.current.mode.phase === 'play', 'plus de joker : question directe');
});
