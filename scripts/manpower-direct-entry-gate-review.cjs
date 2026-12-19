'use strict';
/** Exact Patch02 security contract regression. No real Emulator/production implied. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const gate=require('./firebase-production-release-gate');
const contract=require('./b138-protection/firebase-production-release-gate.b138.contract.json');
const historicalContract=require('./firebase-production-release-gate.contract.json');
const read=p=>fs.readFileSync(path.join(root,p));
const sha=p=>crypto.createHash('sha256').update(read(p)).digest('hex').toUpperCase();
const text=p=>read(p).toString('utf8');
let n=0;
function check(ok,label){assert.ok(ok,label);n+=1;console.log('PASS '+label);}
const protectedPaths=[
 'app/HomeScreen.tsx',
 'app/LoadStatsScreen.tsx',
 'app/manpower/ManpowerDirectEntryCard.tsx',
 'app/manpower/manpowerOperationalService.ts',
 'functions/manpowerDirectEntry.js',
 'functions/manpowerOperationalDispatcher.js',
 'functions/manpowerOperationalReadModel.js',
 'functions/manpowerOperationalResponse.js',
 'scripts/manpower-direct-entry-patch02-smoke.cjs',
 'scripts/manpower-direct-entry-gate-review.cjs',
];
for(const file of protectedPaths) {
  check(!!contract.protectedFiles[file],`protected pin exists ${file}`);
  check(contract.protectedFiles[file]===sha(file),`exact reviewed protected bytes ${file}`);
}
const originalRules='B7D7F98D1A563A6823AC85E58916A3A406FE5239058830502A42FDC4C8931010';
const originalIndexes='30B72726D97025B67B7FEE1C9A4439DDE9143D43362E31DBDECEB8A00FFEC625';
// Rules source is unchanged from the matching protected contract. The fallback
// default deny provides no client read/write for the new direct-entry collection.
check(crypto.createHash('sha256').update(read('scripts/firebase-production-release-gate.contract.json')).digest('hex').toUpperCase()===contract.lastReviewedChange.historicalContractSha256,
  'immutable historical B137 contract remains preserved');
check(sha('firestore.rules')===contract.protectedFiles['firestore.rules'],'Current secure Rules match reviewed protected contract');
check(sha('firestore.indexes.json')==='388E6E49B27CB5C96F691F6380B5F9B9479D050C4E77DD011F1F537EEC2EF675'
  && JSON.parse(text('firestore.indexes.json')).indexes.length===53,'B138 indexes match reviewed 53-entry topology');
check(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/m.test(text('firestore.rules')),
  'default deny covers new direct-entry collection');
check(!/manpowerNeededDirectEntries/.test(text('firestore.rules')),'no new client allow grants');
const response=text('functions/manpowerOperationalResponse.js');
check(response.includes('return await direct.runDirect('),'direct uses existing authenticated callable');
check(response.includes('const directSnap = await tx.get('),'push response reconciles direct record inside transaction');
const direct=text('functions/manpowerDirectEntry.js');
check(direct.includes('principalHasCurrentAccess('),'real principal pre-check');
check(direct.includes('dispatcher.loadDispatchAuthority('),'server-authoritative Chair and Acting proof');
check(direct.includes('tx.create(auditRef,'),'immutable exact audit');
check(direct.includes('tx.set(db.collection("dashboardCoverageRevisions")'),'revision refresh matches official dashboard channel');
check(direct.includes('if (pending && !trustedIssuedTarget(') && direct.includes('const updateOwnRequest=!!pending && validIssuedRequest('),'historical notification validated; only current-recipient Push document updated');
check(!direct.includes('db.collection("notifications")'),'direct entry does not issue Push');
check(direct.includes('stop("response_already_recorded")'),'existing official answer not overwritten');
const model=text('functions/manpowerOperationalReadModel.js');
check(model.includes('officialChairNeed || projected'),'NIGHT official need overrides derived workload');
check(model.includes('slot.shift === "NIGHT"') && model.includes('const directDocs = slot.shift === "NIGHT"'),
  'DAY dashboard never reads or projects manually entered department need');
check(direct.includes('if (target?.shift === "DAY") return null;')
  && !direct.includes('for (const shift of ["DAY","NIGHT"])'),
  'DAY manual entry rejected in server status and in historical projection');
check(model.includes('hoursValue:hours.staff'),'workload stays a separate metric');
check(model.includes('MAX_READ_DOCUMENTS = 15'),'bounded exact read extension');
const dispatcher=text('functions/manpowerOperationalDispatcher.js');
check(dispatcher.includes('state:"direct_response_exists"'),'avoid redundant Push dispatch after direct answer');
const client=text('app/manpower/manpowerOperationalService.ts');
check(client.includes("action:'direct_status'")&&client.includes("action:'direct_submit'"),'bounded callable surface');
check(!client.includes('recipientAuthUid:')&&!client.includes('actorEmployeeId:'),'client cannot inject actor claim');
const ui=text('app/manpower/ManpowerDirectEntryCard.tsx');
check(ui.includes("verificationStatus==='verified'")&&ui.includes('!session.isViewAsActive'),'real verified session only');
check(ui.includes('!session.isShowcaseActive')&&ui.includes('!isDemo'),'no View As or demo direct actions');
check(ui.includes("general_care' && total<2"),'GC includes both CCRT teams');
check(ui.includes("input('BRONCH'")&&ui.includes("input('PFT'")&&ui.includes("input('PR'"),'clinic needs breakdown');
check(client.includes("row.shift === 'NIGHT' || row.shift === 'CLINIC'")
  && client.includes('(NIGHT|CLINIC)_'), 'client discards old DAY targets and cannot submit DAY');
const entry=text('app/LoadStatsScreen.tsx');
check(entry.includes("route?.params?.directManpower === true && !managementCanEdit"),
  'Chair navigation does not create generic Load Stats editing power');
const home=text('app/HomeScreen.tsx');
check(home.includes('!showLoadStatsCard && hasDirectNeed'),'only server-qualified Chair sees extra Home entry');
const surface=gate.computeQuerySurface();
check(surface.fileCount===contract.querySurface.fileCount && surface.overallSha256===contract.querySurface.overallSha256,
  'all existing Firestore query surfaces preserved');
check(sha('functions/index.js')===contract.protectedFiles['functions/index.js'],'Functions export inventory unchanged');
for(const required of ['scripts/manpower-direct-entry-patch02-smoke.cjs','scripts/manpower-direct-entry-gate-review.cjs']) {
  check(contract.requiredSmokeChecks.some(x=>x.command==='node'&&x.args?.length===1&&x.args[0]===required),
    'official release gate runs '+required);
}
const results=[];
gate.verifyProtectedFiles({protectedFiles:Object.fromEntries(protectedPaths.map(p=>[p,contract.protectedFiles[p]]))},
  {pass:x=>results.push(true),fail:x=>results.push(false)});
check(results.length===protectedPaths.length && results.every(Boolean),'official verifier accepts only exact reviewed bytes');
const negative=[];
gate.verifyProtectedFiles({protectedFiles:{'functions/manpowerDirectEntry.js':'0'.repeat(64)}},
  {pass:x=>negative.push('PASS'),fail:x=>negative.push('FAIL')});
check(negative.length===1&&negative[0]==='FAIL','protected-source tampering still fails closed');
console.log(`PATCH02 GATE REVIEW ${n}/${n} PASS — EMULATOR + LIVE PRODUCTION CHECKS NOT RUN`);
