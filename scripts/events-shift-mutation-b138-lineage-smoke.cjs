'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const rel='functions/shiftEventMutation.js';
const historical=fs.readFileSync(path.join(root,'artifacts/event-intelligence-20261218/historical-protected-source',rel));
const oldContract=require('./firebase-production-release-gate.contract.json');
const b138=require('./b138-protection/firebase-production-release-gate.b138.contract.json');
assert.equal(sha(historical),oldContract.protectedFiles[rel]);
const lineage=require('./helpers/reviewed-events-shift-mutation-r1-r2.cjs');
const incident=require('./helpers/reviewed-hanin-faisal-coverage-delta.cjs');
const phase4a=incident.undo(rel,historical);
assert.equal(sha(phase4a),lineage.pins.afterPhase4A);
assert.equal(sha(lineage.originalShiftEventMutation(phase4a)),lineage.pins.beforeR1);
const tampered=Buffer.from(historical);tampered[100]^=1;
assert.throws(()=>incident.undo(rel,tampered));
const current=fs.readFileSync(path.join(root,rel));
const active=execFileSync('git',['show','1bb6a31c032ff1059ffb10d485c4708a1ca31f67:'+rel]);
assert.deepEqual(Buffer.from(current.toString('utf8').replace(/\r\n/g,'\n')),active);
assert.equal(sha(current),b138.protectedFiles[rel]);
const text=current.toString('utf8');
for(const marker of [
  'const EVENT_OPERATIONS_ROLES = new Set(["owner", "operation"]);',
  'const BULK_ACTOR_ROLES = new Set(["owner", "operation"]);',
  'await assertCurrentEventPrincipal({',
  'await transaction.get(db.collection("employeeAccessPrincipals").doc(uid))',
  'await transaction.get(db.collection("employees").doc(docId))'])assert(text.includes(marker),marker);
console.log('B138 SHIFT MUTATION: historical R1/R2 inverse and tamper denial PASS; active source and Owner/Operation transaction authority PASS');
