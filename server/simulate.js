'use strict';
// Simulations de points (sans serveur de jeu, testables seules) :
//  - previewQuestion : aperçu du calcul des points d'UNE question fictive (formulaire des modes de l'Atelier) ;
//  - simulateScenario : répétition générale d'un scénario complet avec des équipes fictives (estimation).
// Elles reprennent les formules de gamemodes.js ; la logique complète (annonce, minuteurs, mort subite...)
// est volontairement simplifiée : ce sont des estimations pour équilibrer les règles, pas le vrai jeu.

const gm = require('./gamemodes');

const clampInt = (v, min, max, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const clampNum = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

// Applique une réponse (juste / fausse / absente) à un score. Retourne { delta, text }.
function applyOutcome(s, t, ctx) {
  const joker = s.joker.enabled && t.joker;
  const bet = s.bet.enabled && t.bet > 0 ? gm.clampBet(t.bet, t.score) : 0;
  if (t.outcome === 'correct') {
    const scored = !(s.mode === 'bestwins' && ctx.rank > 1);
    if (!scored) return { delta: -Math.min(bet, t.score), text: 'pas premier : aucun point' + (bet ? ', mise perdue −' + Math.min(bet, t.score) : '') };
    const g = gm.computeGain(s, {
      defaultPoints: ctx.defaultPoints, rank: ctx.rank, elapsedMs: t.seconds * 1000, windowMs: ctx.windowMs,
      streak: t.streak, jokerPlayed: joker, catchupMult: ctx.catchupMult
    });
    const parts = ['base ' + g.base];
    if (g.joker !== 1) parts.push('joker ×' + g.joker);
    if (g.chain !== 1) parts.push('chaîne ×' + g.chain);
    if (g.catchup !== 1) parts.push('rattrapage ×' + Math.round(g.catchup * 100) / 100);
    if (s.capPerQuestion > 0 && g.points === s.capPerQuestion) parts.push('plafonné');
    if (bet) return { delta: bet, points: 0, text: 'pari gagné : seule la mise compte, +' + bet };
    if (s.bet.enabled) return { delta: 0, points: 0, text: 'pas de mise : aucun point' };
    return { delta: g.points, points: g.points, text: parts.join(' ') };
  }
  const penalty = t.outcome === 'wrong' && s.mode === 'bestwins' ? Math.min(s.penalty, t.score) : 0;
  const lostBet = Math.min(bet, t.score - penalty);
  const bits = [];
  if (penalty) bits.push('pénalité −' + penalty);
  if (lostBet) bits.push('mise perdue −' + lostBet);
  return { delta: -(penalty + lostBet), text: bits.join(', ') || (t.outcome === 'wrong' ? 'fausse : rien' : 'pas de réponse') };
}

// input : { responseType, defaultPoints, timerSeconds, teams: [{ name, score, outcome, seconds, joker, bet, streak }] }
function previewQuestion(rawSettings, input) {
  const s = gm.normalizeModeSettings(rawSettings, input && input.responseType);
  const defaultPoints = clampInt(input && input.defaultPoints, 0, 100000, 10);
  const windowMs = (clampInt(input && input.timerSeconds, 0, 3600, 0) || s.timeWindow) * 1000;
  const teams = ((input && input.teams) || []).slice(0, 8).map((t, i) => ({
    name: String(t.name || 'Équipe ' + (i + 1)).slice(0, 30),
    score: clampInt(t.score, 0, 100000, 0),
    outcome: ['correct', 'wrong', 'none'].includes(t.outcome) ? t.outcome : 'correct',
    seconds: clampNum(t.seconds, 0, 3600, 5),
    joker: !!t.joker,
    bet: clampInt(t.bet, 0, 100000, 0),
    streak: clampInt(t.streak, 0, 50, 0)
  }));
  const scores = {};
  teams.forEach((t) => { scores[t.name] = t.score; });
  const order = teams.filter((t) => t.outcome === 'correct').sort((a, b) => a.seconds - b.seconds);
  return {
    auto: gm.usesAuto(s),
    rows: teams.map((t) => {
      const rank = order.indexOf(t) + 1;
      const r = applyOutcome(s, t, { rank, defaultPoints, windowMs, catchupMult: gm.catchupMultiplier(s, scores, t.name) });
      return { name: t.name, delta: r.delta, text: r.text, rank: rank || null };
    })
  };
}

// scenario : { epreuves: [{ id, name, response_type, default_points, timer_enabled, timer_seconds, mode_settings, questions: [{ teaser }] }] }
// opts : { teams (2-12), runs (20-1000) }
function simulateScenario(scenario, opts) {
  const nTeams = clampInt(opts && opts.teams, 2, 12, 5);
  const runs = clampInt(opts && opts.runs, 20, 1000, 300);
  const epreuves = scenario.epreuves || [];
  const finals = [];                 // par partie : scores triés décroissants
  const winnerSkillRank = new Array(nTeams).fill(0); // combien de fois l'équipe n°k en niveau gagne
  const perEp = epreuves.map((e) => ({ id: e.id, name: e.name, gainTop: 0, gainLow: 0, maxGain: 0, total: 0 }));
  const rnd = Math.random;

  for (let run = 0; run < runs; run++) {
    const skills = Array.from({ length: nTeams }, (_, i) => 0.8 - (0.45 * i) / Math.max(1, nTeams - 1)); // niveau décroissant
    const speed = skills.map(() => 0.6 + rnd() * 0.8);
    const scores = skills.map(() => 0);
    const jokersScenario = skills.map(() => 0);
    epreuves.forEach((e, ei) => {
      const s = e.mode_settings || gm.normalizeModeSettings(null);
      const auto = gm.usesAuto(s);
      const def = e.default_points || 0;
      const windowMs = (e.timer_enabled && e.timer_seconds > 0 ? e.timer_seconds : s.timeWindow) * 1000;
      const snap = scores.slice();
      const lives = skills.map(() => s.elimination.lives);
      const streak = skills.map(() => 0);
      const betNet = skills.map(() => 0);
      let jokersEp = skills.map(() => 0);
      let winnerPaid = false;
      const nq = Math.max(1, (e.questions || []).length);
      const scoreMap = () => { const m = {}; snap.forEach((v, i) => { m['T' + i] = v; }); return m; };
      for (let q = 0; q < nq; q++) {
        const alive = skills.map((_, i) => i).filter((i) => !s.elimination.enabled || lives[i] > 0);
        if (!alive.length) break;
        // Décisions joker / pari
        const dec = {};
        alive.forEach((i) => {
          const usedJ = s.joker.scope === 'epreuve' ? jokersEp[i] : jokersScenario[i];
          dec[i] = {
            joker: s.joker.enabled && usedJ < s.joker.count && rnd() < 0.3,
            bet: s.bet.enabled && scores[i] > 0 && rnd() < 0.4 ? gm.clampBet(1 + Math.floor(rnd() * scores[i] * 0.6), scores[i]) : 0
          };
        });
        // Qui répond juste, et à quelle vitesse
        const tries = alive.map((i) => ({ i, ok: rnd() < skills[i], t: clampNum((0.15 + rnd() * 0.7) * windowMs / 1000 * (1.5 - skills[i]) / speed[i], 0.5, 3600, 5) }));
        let answered = tries;
        if (e.response_type === 'buzzer') answered = tries.sort((a, b) => a.t - b.t); // le plus rapide buzze d'abord
        const correctList = [];
        let stop = false;
        const wrongSet = new Set();
        const noAnswer = new Set();
        answered.forEach((a) => {
          if (stop) { noAnswer.add(a.i); return; }
          if (a.ok) { correctList.push(a); if (e.response_type === 'buzzer') stop = true; }
          else wrongSet.add(a.i);
        });
        const questionGain = {};
        // Application des points
        const qScores = {};
        correctList.forEach((a, k) => {
          const rank = k + 1;
          let points;
          if (!auto) points = def;
          else {
            const r = applyOutcome(s, {
              name: 'T' + a.i, score: scores[a.i], outcome: 'correct', seconds: a.t, joker: dec[a.i].joker, bet: dec[a.i].bet, streak: streak[a.i]
            }, { rank, defaultPoints: def, windowMs, catchupMult: gm.catchupMultiplier(s, scoreMap(), 'T' + a.i) });
            points = r.delta;
            const noBet = r.points !== undefined ? r.points : 0;
            if (s.capPerEpreuve > 0) {
              const already = Math.max(0, scores[a.i] - snap[a.i] - betNet[a.i]);
              const allowed = Math.max(0, Math.min(noBet, s.capPerEpreuve - already));
              points = points - noBet + allowed;
            }
            if (dec[a.i].joker) { if (s.joker.scope === 'epreuve') jokersEp[a.i]++; else jokersScenario[a.i]++; }
            if (dec[a.i].bet && r.points !== undefined) betNet[a.i] += dec[a.i].bet; else if (dec[a.i].bet) betNet[a.i] += points;
          }
          qScores[a.i] = points;
          streak[a.i] += 1;
        });
        wrongSet.forEach((i) => {
          if (!auto) { qScores[i] = 0; return; }
          const r = applyOutcome(s, { name: 'T' + i, score: scores[i], outcome: 'wrong', seconds: 0, joker: dec[i].joker, bet: dec[i].bet, streak: streak[i] }, { rank: 0, defaultPoints: def, windowMs, catchupMult: 1 });
          qScores[i] = r.delta;
          betNet[i] += r.delta;
          streak[i] = 0;
          if (dec[i].joker) { if (s.joker.scope === 'epreuve') jokersEp[i]++; else jokersScenario[i]++; }
          if (s.elimination.enabled) lives[i] = Math.max(0, lives[i] - 1);
        });
        if (!correctList.length) streak.fill(0); // chaîne : une question sans bonne réponse la remet à zéro
        Object.keys(qScores).forEach((k) => {
          const i = Number(k);
          const before = scores[i];
          scores[i] = Math.max(0, scores[i] + qScores[k]);
          if (scores[i] - before > perEp[ei].maxGain) perEp[ei].maxGain = scores[i] - before;
        });
        if (s.elimination.enabled && !winnerPaid && skills.length > 1) {
          const left = skills.map((_, i) => i).filter((i) => lives[i] > 0);
          if (left.length === 1) { scores[left[0]] += s.elimination.bonus; winnerPaid = true; break; }
        }
      }
      const gains = scores.map((v, i) => v - snap[i]);
      perEp[ei].gainTop += gains[0];
      perEp[ei].gainLow += gains[nTeams - 1];
      perEp[ei].total += gains.reduce((a, b) => a + b, 0);
    });
    const sorted = scores.slice().sort((a, b) => b - a);
    finals.push(sorted);
    const best = Math.max(...scores);
    const winners = scores.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
    winners.forEach((i) => { winnerSkillRank[i] += 1 / winners.length; });
  }

  const avgFinal = Array.from({ length: nTeams }, (_, k) => Math.round(finals.reduce((a, f) => a + f[k], 0) / runs));
  const winChance = winnerSkillRank.map((v) => Math.round((v / runs) * 100));
  const epreuveStats = perEp.map((p, i) => ({
    id: p.id, name: p.name,
    avgTop: Math.round(p.gainTop / runs), avgLow: Math.round(p.gainLow / runs),
    avgTotal: Math.round(p.total / runs), maxGain: p.maxGain,
    defaultPoints: epreuves[i].default_points || 0
  }));

  const warnings = [];
  if (epreuves.length === 0) warnings.push('Le scénario ne contient aucune épreuve.');
  if (nTeams >= 3 && winChance[0] >= 85) warnings.push('L\'équipe la plus forte gagne ' + winChance[0] + ' % des parties : peu de suspense (essayez le rattrapage, les paris ou le plafonnement).');
  if (nTeams >= 3 && winChance[nTeams - 1] < 2) warnings.push('L\'équipe la plus faible n\'a quasiment aucune chance de gagner : pensez au rattrapage.');
  epreuveStats.forEach((e) => {
    if (e.defaultPoints > 0 && e.maxGain > e.defaultPoints * 5) warnings.push('« ' + e.name + ' » : un gain jusqu\'à ' + e.maxGain + ' pts sur une question (×' + Math.round(e.maxGain / e.defaultPoints) + ' les points de base) : envisagez un plafond.');
  });
  epreuves.forEach((e) => {
    const s = e.mode_settings;
    if (s && gm.needsAnnounce(s)) {
      const missing = (e.questions || []).filter((qq) => !qq.teaser || !String(qq.teaser).trim()).length;
      if (missing) warnings.push('« ' + e.name + ' » : ' + missing + ' question(s) sans annonce (obligatoire pour joker/pari).');
    }
  });
  return { teams: nTeams, runs, avgFinal, winChance, epreuves: epreuveStats, warnings };
}

module.exports = { previewQuestion, simulateScenario };
