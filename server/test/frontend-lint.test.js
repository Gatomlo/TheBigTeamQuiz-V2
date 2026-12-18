'use strict';
// Garde-fou : deux `function f()` de meme nom dans main.js s'ecrasent en silence (le dernier gagne).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('main.js : pas de fonction de premier niveau declaree deux fois', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'main.js'), 'utf8');
  const seen = new Map(), dups = [];
  for (const m of src.matchAll(/^function ([A-Za-z0-9_$]+)\s*\(/gm)) {
    if (seen.has(m[1])) dups.push(m[1]); seen.set(m[1], true);
  }
  assert.deepEqual(dups, []);
});

test('fxAbsUrl : garde le prefixe de BUZZ_SERVER_URL (passerelle)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'main.js'), 'utf8');
  const fn = src.match(/^function fxAbsUrl\(u\)\{[\s\S]*?^\}/m)[0];
  const make = (base) => new Function('BUZZ_SERVER_URL', fn + '; return fxAbsUrl;')(base);
  assert.equal(make('https://h/quiz')('/uploads/a.mp3'), 'https://h/quiz/uploads/a.mp3');
  assert.equal(make('https://h/quiz/')('/uploads/a.mp3'), 'https://h/quiz/uploads/a.mp3');
  assert.equal(make('http://127.0.0.1:3099')('/uploads/a.mp3'), 'http://127.0.0.1:3099/uploads/a.mp3');
  assert.equal(make('https://h')('https://cdn.freesound.org/x.mp3'), 'https://cdn.freesound.org/x.mp3');
});
