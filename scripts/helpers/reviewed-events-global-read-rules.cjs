'use strict';
// EXACT GlobalRead v0.1.0 inverse. This is review evidence, not a runtime permission or deployment bypass.
// The two full-file SHA256 pre/postimages came from the October 28 CurrentReality and signed patch manifest.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const RULES_BEFORE = 'DC8DBF7EF7DCD844BB4C5E3890F2E5A37ADABE3C778DB0513ADF8C0022B6DB81';
const RULES_AFTER = '3882B5E05F4A7133A31BDFB8CA50A4EDDE7CC52696D09F95320A81508F76425E';
const PHASE4A_AFTER = '48D859D46A977978244C004631B03FC432DAE0F370E64FAE9B601EBEFD5C395D';
const PHASE4A_INSERT = "    // Phase 4A: authoritative historical closure sidecars are server-owned.\n    // All client reads/writes/lists are blocked. A bounded authenticated\n    // callable performs verified, least-privilege presence checks instead.\n    match /shiftEventAdministrativeClosures/{eventId} {\n      allow read, write: if false;\n    }\n\n";
const DASHBOARD_HELPER_BEFORE = 'D78716BD240A763B12E8F4CFD6A43784CD75FE6928DAA5AF8999EDE861742856';
const DASHBOARD_HELPER_AFTER = '2BB32657D321A70903CF6BDF3FCD3F05092BCDF38176C004567889BCC2262CF5';
const historicalRule = "      allow read: if rehearsalOperationalReader()\n        || rehearsalManagedOrSelf(resource.data.get('employeeIdNormalized', resource.data.get('employeeId', '')));";
const approvedGlobalRead = "      // Global Events reading for verified operational roles only.\n      // Creation, approval, closure and revisions stay server-authoritative.\n      allow read: if (rehearsalAccess()\n          && currentAccessPrincipal().data.role in ['owner', 'operation', 'line_manager', 'supervisor'])\n        || rehearsalManagedOrSelf(resource.data.get('employeeIdNormalized', resource.data.get('employeeId', '')));";
const previousVerify = "function verifyBytes(file,bytes){const reviewed=file==='functions/index.js'?m13.original(file,bytes):file==='functions/dashboardCoverageRead.js'?require('./reviewed-dashboard-universal-visibility-r1.cjs').originalCoverageRead(bytes):bytes;assert.equal(sha(reviewed),contract.sourcePins[file],'Unreviewed Dashboard R3 source '+file);}";
const currentVerify = "function verifyBytes(file,bytes){const reviewed=file==='firestore.rules'?require('./reviewed-events-global-read-rules.cjs').originalRules(bytes):file==='functions/index.js'?m13.original(file,bytes):file==='functions/dashboardCoverageRead.js'?require('./reviewed-dashboard-universal-visibility-r1.cjs').originalCoverageRead(bytes):bytes;assert.equal(sha(reviewed),contract.sourcePins[file],'Unreviewed Dashboard R3 source '+file);}";
const previousCanonical = "function canonicalRules(bytes){verifyBytes('firestore.rules',bytes);const text=bytes.toString('utf8'),start=text.indexOf('    // Non-PII, server-owned date revisions only.')";
const currentCanonical = "function canonicalRules(bytes){verifyBytes('firestore.rules',bytes);const text=require('./reviewed-events-global-read-rules.cjs').originalRules(bytes).toString('utf8'),start=text.indexOf('    // Non-PII, server-owned date revisions only.')";
function exactInverse(bytes, sourceSha, originalSha, pairs, name) {
  assert(Buffer.isBuffer(bytes), `${name}: expected Buffer`);
  assert.equal(sha(bytes), sourceSha, `${name}: unreviewed new source`);
  let source = bytes.toString('utf8');
  for (const [original, approved] of pairs) {
    assert.equal(source.split(approved).length, 2, `${name}: approved delta occurrence must be exactly one`);
    source = source.replace(approved, original);
  }
  const original = Buffer.from(source, 'utf8');
  assert.equal(sha(original), originalSha, `${name}: original reviewed source not recoverable`);
  return original;
}
function beforeAdministrativeClosureRules(bytes) {
  assert(Buffer.isBuffer(bytes), 'Phase 4A Rules must be a buffer');
  bytes=require('./b137-approved18-source-provenance.cjs').beforeProtected('firestore.rules',bytes);
  const digest=sha(bytes);
  if(digest===RULES_AFTER)return bytes;
  assert.equal(digest,PHASE4A_AFTER,'Unreviewed Phase 4A Rules bytes');
  const value=bytes.toString('utf8');
  assert.equal(value.split(PHASE4A_INSERT).length,2,'Exactly one protected sidecar deny block');
  const previous=Buffer.from(value.replace(PHASE4A_INSERT,''),'utf8');
  assert.equal(sha(previous),RULES_AFTER,'Phase 4A inverse does not restore exact GlobalRead Rules');
  return previous;
}
function originalRules(bytes) {
  return exactInverse(beforeAdministrativeClosureRules(bytes), RULES_AFTER, RULES_BEFORE,
    [[historicalRule, approvedGlobalRead]], 'Events GlobalRead rules');
}
function originalR3Helper(bytes) {
  return exactInverse(bytes, DASHBOARD_HELPER_AFTER, DASHBOARD_HELPER_BEFORE,
    [[previousVerify, currentVerify], [previousCanonical, currentCanonical]], 'Dashboard R3 helper GlobalRead adapter');
}
module.exports = { originalRules, beforeAdministrativeClosureRules, originalR3Helper, historicalRulesSha256: RULES_BEFORE, currentRulesSha256: RULES_AFTER, historicalClosureRulesSha256: PHASE4A_AFTER };
