'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const read=p=>fs.readFileSync(path.join(root,p));
const lineage=require('./helpers/reviewed-events-shift-mutation-r1-r2.cjs');
const current=read('functions/shiftEventMutation.js');
assert.equal(sha(current),lineage.pins.afterPhase4A);
assert.notEqual(lineage.pins.afterR2,lineage.pins.afterPhase4A);
assert.equal(sha(read('scripts/reviewed-events-shift-mutation-r1.txt')),lineage.pins.afterR1);
assert.equal(sha(lineage.originalShiftEventMutation(current)),lineage.pins.beforeR1);
const tampered=Buffer.from(current);tampered[100]^=1;
assert.throws(()=>lineage.originalShiftEventMutation(tampered));
console.log('PASS R1/R2 backend source provenance and unauthorized mutation rejection');
const release=JSON.parse(read('scripts/firebase-production-release-gate.contract.json'));
for(const name of ['scripts/helpers/reviewed-events-shift-mutation-r1-r2.cjs','scripts/reviewed-events-shift-mutation-pre-r1.txt','scripts/reviewed-events-shift-mutation-r1.txt','scripts/events-r1-r2-shift-mutation-lineage-smoke.cjs','scripts/node-runtime-22-smoke.js','scripts/dashboard-universal-history-smoke.cjs'])
 assert.equal(release.protectedFiles[name],sha(read(name)),'Missing pinned lineage proof '+name);
assert.equal(release.protectedFiles['functions/shiftEventMutation.js'],sha(current));
assert.equal(require('./helpers/reviewed-dashboard-coverage-r3.cjs').verify().sourcePins['firestore.rules'], 'DC8DBF7EF7DCD844BB4C5E3890F2E5A37ADABE3C778DB0513ADF8C0022B6DB81');
console.log('PASS Historical Runtime/Shift/Rules source proofs all protected by Production gate');
