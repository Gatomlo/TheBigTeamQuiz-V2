'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gm = require('../gamemodes');

test('normalisation : valeurs par defaut et bornes', () => {
  const s = gm.normalizeModeSettings(null);
  assert.equal(s.mode, 'classic');
  assert.equal(gm.usesAuto(s), false);
  assert.equal(gm.needsAnnounce(s), false);
  const t = gm.normalizeModeSettings({ mode: 'inconnu', penalty: -4, joker: { enabled: 1, multiplier: 99, count: 0 } });
  assert.equal(t.mode, 'classic');
  assert.equal(t.penalty, 0);
  assert.equal(t.joker.multiplier, 10);
  assert.equal(t.joker.count, 1);
  assert.equal(gm.needsAnnounce(t), true);
});

test('le mode est restreint selon le type de reponse', () => {
  assert.equal(gm.normalizeModeSettings({ mode: 'suddendeath' }, 'qcm').mode, 'classic');
  assert.equal(gm.normalizeModeSettings({ mode: 'suddendeath' }, 'buzzer').mode, 'suddendeath');
  assert.equal(gm.normalizeModeSettings({ mode: 'ranking' }, 'buzzer').mode, 'classic');
  assert.equal(gm.normalizeModeSettings({ mode: 'ranking' }, 'qcm').mode, 'ranking');
});

test('surcharge de scenario : fusion champ par champ', () => {
  const base = { mode: 'allfriends', joker: { enabled: true, count: 2 }, chain: { enabled: true, cap: 4 } };
  const over = { mode: 'timecounts', joker: { count: 1 } };
  const m = gm.mergeModeSettings(base, over, 'qcm');
  assert.equal(m.mode, 'timecounts');
  assert.equal(m.joker.enabled, true);   // conserve de l'epreuve
  assert.equal(m.joker.count, 1);         // surcharge
  assert.equal(m.chain.cap, 4);
  // une surcharge peut aussi desactiver un modificateur
  assert.equal(gm.mergeModeSettings(base, { joker: { enabled: false } }).joker.enabled, false);
  // sans surcharge : les reglages de l'epreuve tels quels
  assert.equal(gm.mergeModeSettings(base, null).mode, 'allfriends');
});

test('classement : 1er, 2e, les autres', () => {
  const s = gm.normalizeModeSettings({ mode: 'ranking', rank1: 10, rank2: 6, rankOthers: 3 });
  assert.deepEqual([1, 2, 3, 7].map((rank) => gm.basePoints(s, { defaultPoints: 99, rank })), [10, 6, 3, 3]);
});

test('le temps compte : degressif, plancher respecte', () => {
  const s = gm.normalizeModeSettings({ mode: 'timecounts', timeFloorPct: 20 });
  const p = (elapsedMs) => gm.basePoints(s, { defaultPoints: 100, elapsedMs, windowMs: 10000 });
  assert.equal(p(0), 100);
  assert.equal(p(5000), 60);
  assert.equal(p(10000), 20);
  assert.equal(p(99999), 20); // jamais sous le plancher
});

test('chaine : x1, x2, x3 puis plafond', () => {
  const s = gm.normalizeModeSettings({ chain: { enabled: true, cap: 3 } });
  assert.deepEqual([0, 1, 2, 3, 9].map((n) => gm.chainMultiplier(s, n)), [1, 2, 3, 3, 3]);
  assert.equal(gm.chainMultiplier(gm.normalizeModeSettings({}), 5), 1);
});

test('rattrapage : proportionnel a l ecart, jamais pour le meneur', () => {
  const s = gm.normalizeModeSettings({ catchup: { enabled: true, maxBonusPct: 50 } });
  const scores = { A: 100, B: 50, C: 0 }; // moyenne 50, minimum 0
  assert.equal(gm.catchupMultiplier(s, scores, 'A'), 1);
  assert.equal(gm.catchupMultiplier(s, scores, 'B'), 1);
  assert.equal(gm.catchupMultiplier(s, scores, 'C'), 1.5);
  const s2 = gm.normalizeModeSettings({ catchup: { enabled: true, maxBonusPct: 50, onlyLast: true } });
  assert.equal(gm.catchupMultiplier(s2, { A: 10, B: 10, C: 4 }, 'B'), 1);
  assert.equal(gm.catchupMultiplier(s2, { A: 10, B: 10, C: 4 }, 'C'), 1.5);
  // egalite parfaite : pas de bonus ; une seule equipe : pas de bonus
  assert.equal(gm.catchupMultiplier(s, { A: 5, B: 5 }, 'A'), 1);
  assert.equal(gm.catchupMultiplier(s, { A: 5 }, 'A'), 1);
});

test('pari : libre, minimum 1, plafonne au score', () => {
  assert.equal(gm.clampBet(0, 50), 0);
  assert.equal(gm.clampBet('abc', 50), 0);
  assert.equal(gm.clampBet(20, 50), 20);
  assert.equal(gm.clampBet(500, 50), 50);
  assert.equal(gm.clampBet(7, 0), 1); // equipe a 0 : mise "gratuite" de 1
});

test('gain complet : joker x chaine x rattrapage', () => {
  const s = gm.normalizeModeSettings({ joker: { enabled: true, multiplier: 2 }, chain: { enabled: true, cap: 3 }, catchup: { enabled: true } });
  const g = gm.computeGain(s, { defaultPoints: 10, rank: 1, streak: 2, jokerPlayed: true, catchupMult: 1.5 });
  assert.equal(g.points, 90); // 10 x 2 x 3 x 1.5
  assert.equal(gm.computeGain(s, { defaultPoints: 10, rank: 1, streak: 0, jokerPlayed: false, catchupMult: 1 }).points, 10);
});

test('surcharge nettoyee : seules les cles presentes sont gardees', () => {
  assert.equal(gm.sanitizeOverride(null), null);
  assert.equal(gm.sanitizeOverride({}), null);
  assert.deepEqual(gm.sanitizeOverride({ mode: 'ranking', joker: { count: 3 }, inconnu: 1 }), { mode: 'ranking', joker: { count: 3 } });
  assert.deepEqual(gm.sanitizeOverride({ penalty: 9999 }), { penalty: 1000 });
});
