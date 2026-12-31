'use strict';
// Scenario autonome (sans animateur) : attente « Pret ? », enchainement des epreuves/questions, points automatiques, fin.
process.env.STRICT_CONTROL = '0'; // ces essais pilotent sans se connecter (voir security.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-auto-'));
process.env.QUIZ_DATA_DIR = dir;
process.env.MANAGER_PASSWORD = 'test-password';
const { io: ioc } = require('socket.io-client');
const app = require('../server');

let srv, base, ctl, phone;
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
async function until(sock, pred, what, tries = 400) {
  for (let i = 0; i < tries; i++) {
    if (sock.latest && pred(sock.latest)) return sock.latest;
    await sleep(25);
  }
  assert.fail('Etat attendu non atteint : ' + what);
}
const api = (method, url, body) => fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const qcm = (text, correct = 1) => ({ text, qcm_options: ['a', 'b', 'c'], qcm_correct_index: correct });

test.before(async () => {
  srv = http.createServer(app);
  app.attachToServer(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  ctl = await client('control');
  phone = await client('phone');
});
test.after(() => { [ctl, phone].forEach((s) => s && s.close()); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); });

async function mkEpreuve(name, type, questions, extra = {}) {
  const { id } = await api('POST', '/api/epreuves', { name, response_type: type, default_points: 10, timer_enabled: false, timer_seconds: 30, description: 'Regle de ' + name, ...extra });
  for (const q of questions) await api('POST', `/api/epreuves/${id}/questions`, q);
  return id;
}

test('scenario autonome : pret -> epreuves -> questions -> classement final, sans animateur', async () => {
  const e1 = await mkEpreuve('Ep1', 'qcm', [qcm('Q1', 1), qcm('Q2', 2)]);
  const eBuzz = await mkEpreuve('Buzz', 'buzzer', [{ text: 'B1' }]); // non jouable sans animateur : ignoree
  const e2 = await mkEpreuve('Ep2', 'qcm', [qcm('Q3', 0)]);
  const { id: scId } = await api('POST', '/api/scenarios', {
    name: 'Auto', epreuves: [e1, eBuzz, e2].map((id) => ({ epreuve_id: id })),
    vote_settings: { auto: true, autopilot: { enabled: true, readySeconds: 0, questionSeconds: 60, revealSeconds: 1, recapSeconds: 1 } }
  });
  const saved = (await api('GET', '/api/scenarios')).find((s) => s.id === scId);
  assert.equal(saved.vote_settings.autopilot.enabled, true);

  ctl.emit('launch-scenario', scId);
  let s = await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'lobby', 'salle d\'attente');
    ctl.emit('sync-teams', [{ name: 'A', value: 0 }, { name: 'B', value: 0 }]);
  await until(ctl, (st) => st.teams.length === 2, 'equipes');

  // une seule equipe prete : on attend
  phone.emit('set-ready', { team: 'A' });
  s = await until(ctl, (st) => st.game.auto.ready.includes('A'), 'A prete');
  assert.equal(s.game.auto.phase, 'lobby');
  phone.emit('set-ready', { team: 'B' });
  s = await until(ctl, (st) => st.game.auto.phase === 'intro', 'presentation de l\'epreuve 1');
  assert.equal(s.game.current.epreuveName, 'Ep1');
  assert.equal(s.game.epreuveStarted, false);
  await until(phone, (st) => st.game.current && st.game.current.epreuveName === 'Ep1', 'telephone : epreuve 1');
  assert.equal(phone.latest.game.current.question.text, null, 'question masquee aux joueurs avant le depart');
  assert.equal(phone.latest.game.auto.phase, 'intro');

  phone.emit('set-ready', { team: 'A' }); phone.emit('set-ready', { team: 'B' });
  s = await until(ctl, (st) => st.game.epreuveStarted && st.game.auto.phase === 'play', 'epreuve demarree');
  assert.equal(s.game.current.question.text, 'Q1');

  // Q1 : A juste (index 1), B faux -> revelation automatique, puis question suivante toute seule
  phone.emit('submit-answer', { team: 'A', value: 1 }); phone.emit('submit-answer', { team: 'B', value: 0 });
  s = await until(ctl, (st) => st.game.current && st.game.current.answer && st.game.current.answer.index === 1, 'bonne reponse revelee');
  assert.equal(s.teamScores.A, 10);
  assert.equal(s.teamScores.B, 0);
  s = await until(ctl, (st) => st.game.current && st.game.current.question.text === 'Q2', 'question 2 sans intervention', 200);
  phone.emit('submit-answer', { team: 'A', value: 2 }); phone.emit('submit-answer', { team: 'B', value: 2 });
  s = await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'recap', 'bilan de l\'epreuve');
  assert.deepEqual([s.teamScores.A, s.teamScores.B], [20, 10]);

  // epreuve suivante = Ep2 (l'epreuve a buzzer est sautee)
  s = await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'intro' && st.game.current.epreuveName === 'Ep2', 'epreuve 2', 200);
  phone.emit('set-ready', { team: 'A' }); phone.emit('set-ready', { team: 'B' });
  await until(ctl, (st) => st.game.epreuveStarted && st.game.current.question.text === 'Q3', 'question 3');
  phone.emit('submit-answer', { team: 'A', value: 0 }); phone.emit('submit-answer', { team: 'B', value: 1 });

  // fin : classement final, equipes videes, plus d'etat autonome
  s = await until(ctl, (st) => st.scoreboardVisible && st.scoreboardVisible.type === 'closing', 'classement final', 300);
  assert.equal(s.scoreboardVisible.rows[0].team_name, 'A');
  assert.equal(s.scoreboardVisible.rows[0].score, 30);
  assert.equal(s.game.auto, null);
});

test('scenario autonome : delai maximum, pause, passer l\'etape, reprise en main', async () => {
  const e1 = await mkEpreuve('Ep', 'qcm', [qcm('Q1', 1), qcm('Q2', 1)]);
  const { id: scId } = await api('POST', '/api/scenarios', {
    name: 'Auto2', epreuves: [{ epreuve_id: e1 }],
    vote_settings: { autopilot: { enabled: true, readySeconds: 1, questionSeconds: 3, revealSeconds: 1, recapSeconds: 1 } }
  });
  ctl.emit('launch-scenario', scId);
  await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'lobby', 'attente');
  ctl.emit('sync-teams', [{ name: 'A', value: 0 }, { name: 'B', value: 0 }]);
  await until(ctl, (st) => st.teams.length === 2, 'equipes');
  // personne n'appuie sur « Pret » : le delai maximum lance quand meme la partie
  await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'intro', 'delai maximum du lobby', 200);
  ctl.emit('auto-pause');
  let s = await until(ctl, (st) => st.game.auto.paused, 'pause');
  await sleep(1500);
  assert.equal(ctl.latest.game.auto.phase, 'intro', 'en pause : rien ne demarre');
  ctl.emit('auto-skip'); // passer l'etape = demarrer l'epreuve
  s = await until(ctl, (st) => st.game.epreuveStarted, 'epreuve lancee par « passer »');
  ctl.emit('auto-resume');
  // la bonne reponse arrive a la fin du temps (3 s) meme sans reponse
  s = await until(ctl, (st) => st.game.current && st.game.current.answer, 'bonne reponse a la fin du temps', 300);
  ctl.emit('auto-stop');
  s = await until(ctl, (st) => st.game.auto === null, 'reprise en main');
  await sleep(1500);
  assert.equal(ctl.latest.game.current.question.text, 'Q1', 'plus d\'enchainement automatique apres la reprise en main');
});

test('scenario autonome : media en erreur sur le display -> question zappee', async () => {
  const disp = await client('display');
  const e = await mkEpreuve('Clips', 'qcm', [
    { ...qcm('Musique KO', 1), media_url: 'https://www.youtube.com/watch?v=fJ9rUzIMcZQ' }, qcm('Suivante', 0)
  ]);
  const { id } = await api('POST', '/api/scenarios', { name: 'AutoMedia', epreuves: [{ epreuve_id: e }],
    vote_settings: { auto: false, autopilot: { enabled: true, readySeconds: 0, questionSeconds: 60, revealSeconds: 1, recapSeconds: 1 } } });
  ctl.emit('launch-scenario', id);
  await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'lobby', 'attente');
  ctl.emit('sync-teams', [{ name: 'A', value: 0 }]);
  await until(ctl, (st) => st.teams.length === 1, 'equipe');
  phone.emit('set-ready', { team: 'A' });
  await until(ctl, (st) => st.game.auto.phase === 'intro', 'intro');
  phone.emit('set-ready', { team: 'A' });
  await until(ctl, (st) => st.game.epreuveStarted && st.game.current.question.text === 'Musique KO', 'question musicale');
  phone.emit('embed-error', 101); // un telephone ne peut pas declencher le repli
  await sleep(200);
  assert.equal(ctl.latest.game.current.question.text, 'Musique KO');
  disp.emit('embed-error', 101);
  await until(ctl, (st) => st.game.current && st.game.current.question.text === 'Suivante', 'question zappee');
  disp.close();
  ctl.emit('auto-stop');
  await sleep(100);
});

test('scenario autonome : pause demandee par un telephone (temps gele, saisies refusees, reprise)', async () => {
  const e = await mkEpreuve('Pause', 'qcm', [qcm('P1', 1)]);
  const { id } = await api('POST', '/api/scenarios', { name: 'AutoPause', epreuves: [{ epreuve_id: e }],
    vote_settings: { autopilot: { enabled: true, readySeconds: 0, questionSeconds: 3, revealSeconds: 1, recapSeconds: 1 } } });
  ctl.emit('close-game');
  await until(ctl, (st) => !st.teams.length, 'plus d\'equipe');
  ctl.emit('launch-scenario', id);
  await until(ctl, (st) => st.game.auto && st.game.auto.phase === 'lobby', 'attente');
  ctl.emit('sync-teams', [{ name: 'A', value: 0 }]);
  await until(ctl, (st) => st.teams.length === 1, 'equipe');
  phone.emit('set-ready', { team: 'A' });
  await until(ctl, (st) => st.game.auto.phase === 'intro', 'intro');
  phone.emit('set-ready', { team: 'A' });
  await until(ctl, (st) => st.game.epreuveStarted && st.game.current.answerEndsAt, 'question chronometree');
  phone.emit('player-pause', { team: 'Inconnue' });
  phone.emit('player-pause', { team: 'A' });
  let s = await until(ctl, (st) => st.game.auto.paused, 'pause');
  assert.equal(s.game.auto.pausedBy, 'A');
  assert.equal(s.game.current.answerEndsAt, null);
  phone.emit('submit-answer', { team: 'A', value: 1 });
  await sleep(3500); // plus long que le temps de la question
  assert.ok(!ctl.latest.game.current.answer, 'rien n\'est revele pendant la pause');
  assert.equal(ctl.latest.teamScores.A, 0, 'reponse refusee pendant la pause');
  phone.emit('player-resume', { team: 'A' });
  s = await until(ctl, (st) => !st.game.auto.paused, 'reprise');
  assert.ok(s.game.current.answerEndsAt - Date.now() > 2000, 'le temps restant est conserve');
  phone.emit('submit-answer', { team: 'A', value: 1 });
  await until(ctl, (st) => st.teamScores.A === 10, 'reponse acceptee');
  ctl.emit('auto-stop');
  await sleep(100);
});
