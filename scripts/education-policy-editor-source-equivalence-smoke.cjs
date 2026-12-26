'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), cp = require('node:child_process');
const root = path.resolve(__dirname, '..');
const restore = require('./helpers/education-policy-editor-source-equivalence.cjs');
const file = 'app/educationalActivities/EducationalActivityPolicyEditor.tsx';
const current = fs.readFileSync(path.join(root, file));
const original = cp.execFileSync('git', ['show', 'HEAD:' + file], { cwd: root });
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
assert.equal(hash(original), 'ba81712de6ccba84b0c860788035bf7058e09c6beaae597dd3f342fd251ade8b');
assert.deepEqual(restore(current), original); console.log('PASS exact original Git bytes reconstructed; original audited SHA unchanged');
assert.deepEqual(restore(original), original); console.log('PASS unchanged original source still accepted');
for (const [name, changed] of [
  ['business handler change', current.toString().replace('const parsed = Number(candidate);', 'const parsed = 0;')],
  ['missing appearance hook', current.toString().replace('  const educationalStyles = useEducationalStyles();\n', '')],
  ['extra byte drift', current.toString() + '\n'],
]) {
  assert.notEqual(changed, current.toString(), 'Negative fixture must actually change source');
  assert.throws(() => restore(Buffer.from(changed))); console.log('PASS rejects ' + name);
}
console.log('Education Policy Editor exact source equivalence 5/5 PASS; no Production access');
