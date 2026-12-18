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
