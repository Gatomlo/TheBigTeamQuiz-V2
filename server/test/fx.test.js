'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fx = require('../fx');

test('regles normalisees : evenements inconnus et reglages invalides ecartes', () => {
  const r = fx.normalizeRules({ enabled: 1, rules: [{ event: 'first-correct', fx: 'confetti', caption: 'x'.repeat(200), epreuve: '7' }, { event: 'bidon', fx: 'flash' }, { event: 'wrong' }, null] });
  assert.equal(r.enabled, true);
  assert.equal(r.rules.length, 1);
  assert.equal(r.rules[0].caption.length, 80);
  assert.equal(r.rules[0].epreuve, 7);
  assert.deepEqual(fx.normalizeRules(null), { enabled: false, phones: false, rules: [] });
  assert.equal(fx.normalizeRules('pas du json').rules.length, 0);
});

test('effet personnalise : urls sures uniquement, doit faire quelque chose', () => {
  assert.equal(fx.normalizeCustom({ name: 'A', media: 'javascript:alert(1)' }), null);
  assert.equal(fx.normalizeCustom({ name: 'A', media: 'http://x/y.gif' }), null);
  assert.equal(fx.normalizeCustom({ name: '' , jingle: 'win' }), null);
  const c = fx.normalizeCustom({ name: 'Bravo', media: '/uploads/a.gif', sound: 'https://x.test/s.mp3', animation: 'confetti', duration: 5 });
  assert.deepEqual([c.media_type, c.duration, c.animation], ['image', 5000, 'confetti']);
  assert.equal(fx.normalizeCustom({ name: 'V', media: '/uploads/v.mp4' }).media_type, 'video');
});

test('message : legende avec {team}, effet integre ou personnalise, inconnu = null', () => {
  const p = fx.buildPayload('confetti', '🎉 {team} !', { team: 'Tigres' }, {});
  assert.deepEqual([p.animation, p.jingle, p.caption], ['confetti', 'win', '🎉 Tigres !']);
  const lib = { k1: { name: 'Mon GIF', media: '/uploads/g.gif', media_type: 'image', sound: null, animation: null, jingle: 'fanfare', duration: 2000, caption: 'Bravo {team}' } };
  const c = fx.buildPayload('k1', '', { team: 'A' }, lib);
  assert.deepEqual([c.media, c.mediaType, c.caption, c.duration], ['/uploads/g.gif', 'image', 'Bravo A', 2000]);
  assert.equal(fx.buildPayload('nope', '', {}, lib), null);
});

test('regles applicables : desactive, evenement et epreuve', () => {
  const s = fx.normalizeRules({ enabled: true, rules: [{ event: 'wrong', fx: 'shake' }, { event: 'wrong', fx: 'rain', epreuve: 3 }] });
  assert.equal(fx.matchRules(s, 'wrong', 1).length, 1);
  assert.equal(fx.matchRules(s, 'wrong', 3).length, 2);
  assert.equal(fx.matchRules(s, 'correct', 3).length, 0);
  assert.equal(fx.matchRules({ ...s, enabled: false }, 'wrong', 3).length, 0);
  fx.SUGGESTED_RULES.forEach((r) => assert.ok(fx.buildPayload(r.fx, '', {}, {}), 'effet conseille connu : ' + r.fx));
});

test('anti-rafale', () => {
  const t = fx.createThrottle(1000);
  assert.equal(t('a', 0), true);
  assert.equal(t('a', 500), false);
  assert.equal(t('b', 500), true);
  assert.equal(t('a', 1500), true);
});
