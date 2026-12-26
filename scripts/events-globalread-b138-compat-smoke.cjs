'use strict';
// The original GlobalRead inverse runs against its exact B137 source. The
// currently published B138 rules are checked separately, without weakening
// the historical inverse or changing deployed permissions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const historical = fs.readFileSync(path.join(root,
  'artifacts/event-intelligence-20261218/historical-protected-source/firestore.rules'));
const bridge = require('./helpers/reviewed-events-global-read-rules.cjs');
assert.equal(sha(historical), '92B15811A572BFAEE94EAC8321A938225100512229B9C107BF34CA8730CF7ED6');
assert.equal(sha(bridge.originalRules(historical)),
  'DC8DBF7EF7DCD844BB4C5E3890F2E5A37ADABE3C778DB0513ADF8C0022B6DB81');
const tampered = Buffer.from(historical); tampered[200] ^= 1;
assert.throws(() => bridge.originalRules(tampered));

const active = execFileSync('git', ['show',
  '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.rules']);
const current = fs.readFileSync(path.join(root, 'firestore.rules'));
assert.deepEqual(Buffer.from(current.toString('utf8').replace(/\r\n/g, '\n')), active,
  'B138 rules must preserve the exact published source with only line ending variation');
const text = current.toString('utf8');
const match = text.match(/^    match \/shiftEvents\/\{eventId\} \{\r?\n([\s\S]*?)^    \}/m);
assert(match, 'explicit shiftEvents rules block required');
assert.match(match[1], /currentAccessPrincipal\(\)\.data\.role in \['owner', 'operation', 'line_manager', 'supervisor'\]/);
assert.match(match[1], /rehearsalManagedOrSelf\(resource\.data\.get\('employeeIdNormalized'/);
assert.match(match[1], /^\s*allow write: if false;\s*$/m);
assert.equal((match[1].match(/^\s*allow\s+/gm) || []).length, 2);
assert.match(text, /match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
assert.equal((text.match(/match \/shiftEvents\/\{eventId\} \{/g) || []).length, 1);
console.log('B138 GLOBALREAD: historical inverse and tamper denial PASS; published rules and operational/self access with direct-write denial PASS');
