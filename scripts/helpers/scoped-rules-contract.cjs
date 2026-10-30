'use strict';
// Local review contract only. This is not certification of every wildcard path,
// deployed-client compatibility, or authorization to replace Production Rules.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=function verifyScopedRules(){
 const actual=crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'../../firestore.rules'))).digest('hex').toUpperCase();
 assert.equal(actual,'E07E774504C1EE97836AD253AEBBF53E30BB861201D3412C54F4A901B20D3A0F','Reviewed UID-bridge candidate changed; re-review required');
 const receiptPath=process.env.DUTYSYNC_REVIEWED_RULES_EVIDENCE;
 assert.ok(receiptPath,'Matching external real-Emulator matrix receipt required, not a blanket Rules freeze waiver');
 const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
 assert.equal(receipt.testedRulesSha256,actual);assert.equal(receipt.productionApproved,false);assert.equal(receipt.decision,'TARGETED_CASES_ONLY_PASS');
 assert.ok(receipt.security.length>=1584);assert.ok(receipt.security.every(row=>row.pass));
 assert.ok(receipt.compatibility.length>=6);assert.ok(receipt.compatibility.every(row=>row.pass));
 assert.equal(receipt.policyVersion,'uid-bridge-seven-day-v2');
 assert.equal(receipt.supportedDistributedBinariesVerified,false,'Local policy review cannot certify installed binaries');
 assert.equal(receipt.legacyExpectedAllowBaselineCases,10);
 const historical=receipt.security.filter(row=>row.label.endsWith(' historical own GET'));
 assert.equal(historical.length,10);assert.ok(historical.every(row=>row.expected==='DENY'&&row.actual==='DENY'));
 const bridgePath=process.env.DUTYSYNC_UID_BRIDGE_EVIDENCE,boundaryPath=process.env.DUTYSYNC_RULES_BOUNDARY_EVIDENCE;
 assert.ok(bridgePath&&boundaryPath,'Independent current-client bridge and boundary evidence required');
 const bridge=JSON.parse(fs.readFileSync(bridgePath,'utf8')),boundary=JSON.parse(fs.readFileSync(boundaryPath,'utf8'));
 assert.equal(bridge.testedRulesSha256,actual);assert.equal(bridge.passed,90);assert.equal(bridge.failed,0);
 assert.equal(bridge.results.length,90);assert.ok(bridge.results.every(row=>row.pass));
 assert.equal(bridge.supportedDistributedBinariesVerified,false);assert.equal(bridge.old1970CasesResolvedAsAuthorizedAccess,false);
 const ownership=boundary.results.filter(row=>row.variant==='current');assert.equal(ownership.length,8);
 assert.ok(ownership.every(row=>row.rulesSha256===actual&&row.pass));
 return true;
};
