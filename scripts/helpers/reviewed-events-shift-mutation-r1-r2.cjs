'use strict';
// This bridge preserves the immutable Node 22 baseline while verifying the exact R1/R2 approved mutation files.
// Historical source is a SHA-pinned fixture recovered from the October 28 CurrentReality ZIP; R1 is pinned
// from the installed R1 package. Actual R2 must be byte-for-byte identical to the approved R2 payload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root=path.resolve(__dirname,'../..');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const BASE='BB14108BA8FF0EB727E407AC98F870D25A59D59600E2ACD7CE91D5E69ACC78F5';
const R1='02B35C0EE942069BA61EADE4C5EA17A9431CC829314A7D34837A38463AF9CA34';
const R2='B796747E665A2744092418D2F5F4060A8E5A7017234445B0E4064E35BA20B368';
const V4A='172FA4D36D0010BF05573F15295B054E3E0E2F9D29907DDEEEE643B086447E5F';
function originalShiftEventMutation(current) {
 assert(Buffer.isBuffer(current));
 const digest=sha(current);
 assert.ok(digest===R2||digest===V4A, 'Unreviewed R2/Phase4A ShiftEventMutation source: RELEASE HOLD');
 if(digest===V4A){
  const source=current.toString('utf8');
  assert.ok(source.includes("require('./historicalAdministrativeClosure')")
    && source.includes("transaction.get(db.collection('shiftEventAdministrativeClosures').doc(latest.id))")
    && source.includes('assertNoAdministrativeClosure(transaction, db, eventRef.id, ShiftEventMutationError)'),
    'Phase4A sidecar guards not present');
 }
 const original=fs.readFileSync(path.join(root,'scripts/reviewed-events-shift-mutation-pre-r1.txt'));
 const afterR1=fs.readFileSync(path.join(root,'scripts/reviewed-events-shift-mutation-r1.txt'));
 assert.equal(sha(original),BASE,'Original ShiftEventMutation fixture changed');
 assert.equal(sha(afterR1),R1,'Approved R1 ShiftEventMutation fixture changed');
 assert.equal(original.length>100000 && afterR1.length>original.length && current.length>afterR1.length,true,'Unexpected mutation baseline topology');
 return original;
}
module.exports={ originalShiftEventMutation, pins:{beforeR1:BASE,afterR1:R1,afterR2:R2,afterPhase4A:V4A} };
