'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const ORIGINAL = 'ba81712de6ccba84b0c860788035bf7058e09c6beaae597dd3f342fd251ade8b';
const REVIEWED = '0f75a0fc08004086ab2fe296bfd92da6abf63c5c7922a9fd6620cecddee7d9ab';
// Exact reversible presentation delta only. The original Time Balance / Education
// business-source digest is NOT updated. Unknown source bytes still fail closed.
module.exports = function originalPolicyEditor(bytes) {
  if (hash(bytes) === ORIGINAL) return bytes;
  assert.equal(hash(bytes), REVIEWED, 'Unreviewed Education Policy Editor source');
  let source = bytes.toString('utf8');
  const imported = "import { useEducationalStyles } from './EducationalActivitiesUI';";
  const hook = '  const educationalStyles = useEducationalStyles();\n';
  assert.equal(source.split(imported).length - 1, 1, 'Unique reviewed style hook import');
  assert.equal(source.split(hook).length - 1, 6, 'Exactly six unconditional appearance context reads');
  source = source.replace(imported, "import { educationalStyles } from './EducationalActivitiesUI';").split(hook).join('');
  const original = Buffer.from(source, 'utf8');
  assert.equal(hash(original), ORIGINAL, 'Policy logic, handlers, layout or source bytes changed');
  return original;
};
