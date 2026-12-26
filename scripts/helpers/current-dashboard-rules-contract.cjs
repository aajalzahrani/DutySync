'use strict';
// Release-scoped assertion for the unchanged R3/R4 active Rules, NOT the
// historical uid-bridge-seven-day-v2 candidate and NOT a deployment permit.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sha = x => crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const CURRENT = '48D859D46A977978244C004631B03FC432DAE0F370E64FAE9B601EBEFD5C395D';
const GLOBAL_READ = '3882B5E05F4A7133A31BDFB8CA50A4EDDE7CC52696D09F95320A81508F76425E';
const HISTORICAL_R3_BEFORE_GLOBAL_READ = 'DC8DBF7EF7DCD844BB4C5E3890F2E5A37ADABE3C778DB0513ADF8C0022B6DB81';
const BEFORE = 'E3F0354C33409C2FD4AAFDC69421AF8425D51A8B1B9750FF802F725506C48F25';
const R3_ADDITION = 'F73F8E3CC0B6EF37618DC91057561271F357EA01E0F2102E7C76A9A4D4E9D0D2';
const UID_BRIDGE_HELPER = 'A66C189E530D3B6966EF713C712E2515A5546882F0225BEB6080AF5E878881CF';
const R3_REVIEW_HELPER = '624A4AE4E69F3F1A9C2962C1ED6EB56AD72256C1519070CBC513E08EFA59D14B';
module.exports = function verifyActiveR3Rules() {
  const root = path.resolve(__dirname, '../..');
  const file = relative => fs.readFileSync(path.join(root, relative));
  const currentRules = file('firestore.rules');
  assert.equal(sha(currentRules),'92B15811A572BFAEE94EAC8321A938225100512229B9C107BF34CA8730CF7ED6','Current secure Rules changed');
  const rules = require('./b137-approved18-source-provenance.cjs').beforeProtected('firestore.rules',currentRules);
  assert.equal(sha(rules), CURRENT, 'Active Rules historical lineage changed');
  const release = JSON.parse(file('scripts/firebase-production-release-gate.contract.json'));
  const r3 = JSON.parse(file('scripts/dashboard-event-coverage-r3.contract.json'));
  assert.equal(release.protectedFiles['firestore.rules'], sha(currentRules), 'Official release Rules pin diverged');
  assert.equal(r3.sourcePins['firestore.rules'], HISTORICAL_R3_BEFORE_GLOBAL_READ, 'R3 historical Rules pin diverged');
  assert.equal(require('./reviewed-events-global-read-rules.cjs').currentRulesSha256, GLOBAL_READ, 'GlobalRead historical Rules review pin diverged');
  assert.equal(sha(require('./reviewed-events-global-read-rules.cjs').beforeAdministrativeClosureRules(rules)), GLOBAL_READ, 'Phase 4A Rules overlay changed outside the reviewed addition');
  assert.equal(r3.signalRulesAdditionSha256, R3_ADDITION, 'R3 signal Rules delta pin diverged');
  // Keep the historical candidate and its independent Emulator receipts intact.
  // The earlier helper verifies E07E... and productionApproved=false: it is
  // still required for the separate build-manpower-security-rehearsal flow.
  assert.equal(sha(file('scripts/helpers/scoped-rules-contract.cjs')),
    UID_BRIDGE_HELPER, 'Historic UID-bridge Rules proof changed');
  assert.match(file('scripts/build-manpower-security-rehearsal.cjs').toString('utf8'),
    /require\('\.\/helpers\/scoped-rules-contract\.cjs'\)\(\)/,
    'Historic UID-bridge rehearsal no longer uses its strict receipt validator');
  const r3Original = require('./reviewed-dashboard-universal-visibility-r1.cjs')
    .originalReviewedR3Helper(require('./reviewed-events-global-read-rules.cjs')
      .originalR3Helper(file('scripts/helpers/reviewed-dashboard-coverage-r3.cjs')));
  assert.equal(sha(r3Original), 'C4E194D078BB8FB1F1F8A334C2DCE6EC78088B899926406E37FB7E02038F6165',
    'Original reviewed R3 Rules canonicalizer not recovered');
  const canonical = require('./reviewed-dashboard-coverage-r3.cjs').canonicalRules(rules);
  assert.equal(sha(canonical), BEFORE, 'Changes outside reviewed R3 Rules addition detected');
  // The separate real-Emulator 4454/4454 and 114/114 R3 receipts are prior
  // QA evidence on this exact CURRENT hash, not tests rerun here.
  return true;
};
