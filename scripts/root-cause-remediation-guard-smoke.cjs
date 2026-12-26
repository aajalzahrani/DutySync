'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const {verifyAudit}=require('./root-cause-ownership-gate.cjs');
const {report}=require('./root-cause-release-diff.cjs');
const evidence=path.resolve(__dirname,'../../evidence/prior-authorized-audit/01-NOTIFICATION-IDENTITY-AGGREGATES.json');
// Evidence may be absent on the customer's computer: tests stay synthetic.
const fixture={collectionExhausted:true,boundary:'COLLECTION_EXHAUSTED_AT_AUDIT_TIME',notificationsInspected:757,
 categories:{canonicalUidBound:218,employeeDocumentBound:0,exactEmployeeIdBound:0,legacyOnly:539,missingRecipient:0},
 checks:{uidPrincipalConsistentRows:131,ownershipUnresolvedRows:626,confirmedConflictRows:87}};
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('full aggregate is not treated as proof of 626 individual owners',()=>{const r=verifyAudit(fixture);assert.equal(r.unresolved,626);assert.equal(r.confirmedConflicts,87);assert.equal(r.recipientAttributionAllowed,false);assert.equal(r.verdict,'OWNERSHIP_HOLD')});
test('counts are checked before classification',()=>assert.throws(()=>verifyAudit({...fixture,notificationsInspected:756}),/balance/));
test('partial scan cannot be certified exhaustive',()=>assert.equal(verifyAudit({...fixture,collectionExhausted:false}).exhaustiveAtAuditTime,false));
test('negative counts cannot pass',()=>assert.throws(()=>verifyAudit({...fixture,checks:{...fixture.checks,confirmedConflictRows:-1}}),/negative/));
test('conflict count cannot exceed unresolved count',()=>assert.throws(()=>verifyAudit({...fixture,checks:{...fixture.checks,confirmedConflictRows:627}}),/Conflicts/));
test('even zero unresolved aggregate is not immutable row-level proof',()=>{const r=verifyAudit({...fixture,notificationsInspected:131,categories:{canonicalUidBound:131,employeeDocumentBound:0,exactEmployeeIdBound:0,legacyOnly:0,missingRecipient:0},checks:{uidPrincipalConsistentRows:131,ownershipUnresolvedRows:0,confirmedConflictRows:0}});assert.equal(r.recipientAttributionAllowed,false);assert.equal(r.verdict,'ROW_PROVENANCE_NOT_VERIFIED');});
test('contract drift remains a HOLD, never auto-updates baseline',()=>{assert.equal(report.readiness,'HOLD');assert(report.protected.changed>=28);assert(report.directFunctionExports.unreviewedNewNames.length>=10);assert(report.querySurface.changed);});
test('diff output does not depend on Production credentials or document reads',()=>{assert.equal(report.offlineOnly,true);assert.equal(report.projectRead,false);});
console.log(`ROOT CAUSE AUDIT GUARDS: ${passed}/${passed} PASS - OFFLINE ONLY`);
