'use strict';
// Integration proof: production handler + callable normalizer + real Firestore
// transactions. Only notifications/task delivery are isolated from the network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '..');
const projectId = process.env.GCLOUD_PROJECT;
if (process.versions.node.split('.')[0] !== '22' || !projectId?.startsWith('demo-') ||
    !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
  throw Error('Node 22 and an explicitly selected local demo-* Firestore Emulator are required.');
}
const admin = require(path.join(root, 'functions/node_modules/firebase-admin'));
const { createEducatorHubHandler, createEducatorHubCallable } = require('../functions/educatorHub');
const { normalizeCallableInvocation } = require('../functions/callableInvocation');
const app = admin.initializeApp({ projectId }, 'quality-floor-proof');
const db = app.firestore();
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const date = '2026-10-15';
const handler = createEducatorHubHandler({ admin, db, HttpsError,
  canonicalEmployeeId: v => String(v || '').trim().replace(/^0+(?=\d)/, ''),
  normalizeRole: v => String(v || '').trim().toLowerCase(),
  evaluateEmployeeAccess: () => ({ allowed: true }), todayIsoRiyadh: () => date,
  isEducation9DCode: v => /^9D\d+$/.test(v),
  createNotification: async () => ({ created: true }), scheduleDailyProgressTimeoutTask: async () => {},
});
const callable = createEducatorHubCallable({ handler, normalizeCallableInvocation });
const V = { 1: 'daily_progress_educator_decide', 2: 'daily_progress_educator_decide_v2', 3: 'daily_progress_educator_decide_v3' };
const comment = 'Synthetic clinical reflection with enough detail for the required review validation.';
const Q = { assignmentQuality: 2, statisticsAccuracy: 2, preceptorComments: 2, feedback: '' };
const ratings = { communication: 'average', knowledge: 'average', practical_skills: 'average', professionalism: 'average' };
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const clinical = db.collection('educatorHub').doc('dailyClinicalProgress');
const quality = db.collection('educatorHub').doc('qualityReports').collection('records');
const results = [];
const runId = Date.now().toString(36);
const ctx = uid => ({ auth: { uid } });
async function call(uid, action, body = {}, envelope = 'handler') {
  const data = { action, ...body };
  if (envelope === 'v1') return callable(data, ctx(uid));
  if (envelope === 'v2') return callable({ data, auth: { uid }, rawRequest: {} });
  return handler(data, ctx(uid));
}
async function test(name, fn) {
  if (process.argv.includes('--extra-only') && !name.startsWith('EXTRA ')) return;
  try { await fn(); results.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, status: 'FAIL', error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); }
}
const policyId = (directoryId, recordId) => 'q_' + sha(directoryId + '|' + recordId).slice(0, 40);
function refs(directoryId, recordId) {
  return { record: clinical.collection('trainees').doc('t_' + sha(directoryId).slice(0, 40)).collection('items').doc(recordId),
    policy: clinical.collection('approvalContracts').doc(policyId(directoryId, recordId)),
    quality: quality.doc(policyId(directoryId, recordId)), queue: clinical.collection('educatorQueue').doc(recordId) };
}
async function databaseState() {
  const all = {};
  async function walk(collection) { await Promise.all((await collection.listDocuments()).map(async ref => {
    const snap = await ref.get(); if (snap.exists) all[ref.path] = snap.data();
    await Promise.all((await ref.listCollections()).map(walk));
  })); }
  await Promise.all((await db.listCollections()).map(walk));
  return JSON.stringify(Object.fromEntries(Object.entries(all).sort()));
}
async function rejectsUnchanged(fn, code) {
  const before = await databaseState();
  await assert.rejects(fn, e => !code || e.code === code);
  assert.equal(await databaseState(), before, 'A rejected request changed persisted state');
}
let serial = 0;
async function assessment(code = '9OL', historyVersion = null) {
  const id = 'A_FLOOR_' + runId + '_' + (++serial), uid = 'orientee-' + runId + '-' + serial;
  await db.collection('employees').doc(id).set({ employeeId: id, authUid: uid, role: 'orientee',
    effectivePersonType: 'orientee', fullName: 'Synthetic Orientee', orienteeProfileRef: 'orienteeDirectory/' + id });
  await db.collection('orienteeDirectory').doc(id).set({ orienteeId: id, displayName: 'Synthetic Orientee',
    orienteeActive: true, level: 'Beginner', startDate: '2026-10-01', finishDate: '2026-12-01' });
  const orientee = { employeeId: id, employeeName: 'Synthetic Orientee', orienteeCode: code,
    shiftCode: code, sourceRosterType: 'ambulatory', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day' };
  await db.collection('rosterDailyCoverage').doc(date + '_ambulatory').set({ date, rosterType: 'ambulatory',
    orienteeStaff: [orientee], coverageStaff: ['9P','9DA'].map((c,i) => ({ employeeId: 'PRECEPTOR_' + i,
      employeeName: 'Synthetic Preceptor', shiftCode: c, sourceRosterType: 'ambulatory', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day' })) });
  const opened = await call(uid, 'daily_progress_open', { dateKey: date, version: 1, createdAt: '2000-01-01', minimumVersion: 1 });
  const r = refs(id, opened.record.id);
  await call(uid, 'daily_progress_save_draft', { recordId: r.record.id, statistics: {}, education: {},
    traineeReflection: comment, shiftSatisfaction: 5, approvalContractNonce: 'forged', approvalContract: { minimumVersion: 1 } });
  await call(uid, 'daily_progress_submit', { recordId: r.record.id, contractVersion: 1 });
  if (code === '9OL' || code === '9OR') await call(code === '9OL' ? 'preceptor-0' : 'preceptor-1', 'daily_progress_trainer_decide', {
    recordId: r.record.id, decision: 'approve', preceptorComment: comment, verifiedStatistics: {}, ratings, criterionComments: {} });
  if (historyVersion) {
    // Reconstruct a separate synthetic archival assessment as a trusted test
    // administrator. This is not a callable migration or evidence of Production.
    const raw = (await r.record.get()).data(); delete raw.approvalContractNonce;
    const historicId = 'HISTORY_' + serial;
    const h = refs(id, historicId);
    await h.record.create(raw);
    const snap = await h.record.get();
    const historicalRef = historyVersion === 1 ? 'bf4ef935dc8385c94221f2f6a92bbe8d9c4bf7ea' : '533d6d8';
    const historicalSource = cp.execFileSync('git', ['show', historicalRef + ':functions/educatorHub.js'], { cwd: root });
    const evidence = { schemaVersion: 1, state: 'reviewed', directoryId: id, recordId: historicId,
      orienteeId: raw.orienteeId, dateKey: raw.dateKey, createdAtMs: raw.createdAtMs,
      recordCreateTimeSeconds: snap.createTime.seconds, recordCreateTimeNanos: snap.createTime.nanoseconds,
      contractVersion: historyVersion, releaseSourceSha256: sha(historicalSource), snapshotSha256: sha(JSON.stringify(raw)) };
    const digest = sha(JSON.stringify(evidence));
    await clinical.collection('approvalContractEvidence').doc(digest).create(evidence);
    await h.policy.create({ schemaVersion: 1, source: 'reviewed_historical_import', state: 'active', directoryId: id,
      recordId: historicId, initialVersion: historyVersion, minimumVersion: historyVersion, revision: 1, evidenceSha256: digest });
    await h.queue.set({ directoryId: id, recordId: historicId, status: 'pending_educator' });
    return { ...h, directoryId: id, uid, revision: raw.revision };
  }
  return { ...r, directoryId: id, uid, revision: (await r.record.get()).data().revision };
}
const body = r => ({ directoryId: r.directoryId, recordId: r.record.id, decision: 'approve', educatorComment: comment, reason: '', expectedRevision: r.revision });
async function approve(r, version = 3, overrides = {}, uid = 'owner', envelope = 'handler') {
  return call(uid, V[version], { ...body(r), ...(version > 1 ? { preceptorQuality: Q } : {}), ...overrides }, envelope);
}
async function main() {
  await db.collection('employees').doc('OWNER').set({ employeeId: 'OWNER', authUid: 'owner', role: 'owner', fullName: 'Synthetic Owner' });
  await db.collection('employees').doc('EDUCATOR').set({ employeeId: 'EDUCATOR', authUid: 'educator', role: 'employee', fullName: 'Synthetic Educator' });
  await db.collection('employees').doc('OTHER').set({ employeeId: 'OTHER', authUid: 'other', role: 'employee', fullName: 'Synthetic Other' });
  for (const i of [0,1]) await db.collection('employees').doc('PRECEPTOR_' + i).set({ employeeId: 'PRECEPTOR_' + i, authUid: 'preceptor-' + i, role: 'employee', fullName: 'Synthetic Preceptor' });
  await db.collection('rosterDailyCoverage').doc(date + '_cc').set({ date, rosterType: 'cc', coverageStaff: [{ employeeId: 'EDUCATOR', shiftCode: '9D1', rosterType: 'cc', sourceShift: 'day', shift: 'day' }] });
  await test('Server creates floor3 despite forged legacy fields; save/submit cannot alter provenance', async () => {
    const r = await assessment(); const p = (await r.policy.get()).data(), raw = (await r.record.get()).data();
    assert.equal(p.minimumVersion,3); assert.equal(p.initialVersion,3); assert.equal(p.assessmentNonce,raw.approvalContractNonce); assert.notEqual(raw.approvalContractNonce,'forged');
  });
  await test('Historical payload extracted from real client remains valid with protected historical proof', async () => {
    const r = await assessment('9OL',1);
    const old = cp.execFileSync('git',['show','bf4ef935dc8385c94221f2f6a92bbe8d9c4bf7ea:app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx'],{cwd:root,encoding:'utf8'});
    const line=old.split('\n').find(l=>l.includes('await decideDailyClinicalEducatorReview({'));
    const expression=line.slice(line.indexOf('({')+1,line.lastIndexOf(' as any)'));
    const payload=new Function('record','decision','comment','reason','direct','directStatistics','directRatings','directCriterionComments','return ('+expression+');')({directoryId:r.directoryId,id:r.record.id,revision:r.revision},'approve',comment,'',false,{},{},{});
    assert.equal(Object.hasOwn(payload,'preceptorQuality'),false);
    await call('owner',V[1],payload,'v1'); assert.equal((await r.record.get()).data().status,'finalized'); assert.equal((await r.quality.get()).exists,false);
  });
  await test('Proven v2 supports historical Not Assessed and one-star feedback',async()=>{const r=await assessment('9OL',2);await approve(r,2,{preceptorQuality:{...Q,statisticsAccuracy:1,preceptorComments:'not_assessed',feedback:'Synthetic improvement feedback.'}});assert.equal((await r.quality.get()).data().ratings.preceptorComments,'not_assessed');});
  await test('Proven v3 approval writes private review and finalized policy atomically',async()=>{const r=await assessment();await approve(r);assert.equal((await r.record.get()).data().status,'finalized');assert.equal((await r.policy.get()).data().state,'finalized');assert.equal((await r.quality.get()).exists,true);assert.equal((await r.queue.get()).exists,false);});
  await test('Invalid v3 then same-user legacy downgrade both reject with zero writes',async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,3,{preceptorQuality:undefined}),'invalid-argument');await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  for(const endpoint of ['handler','v1','v2'])for(const actionVersion of [1,2])await test(`Floor3 blocks older action v${actionVersion} via ${endpoint} envelope`,async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,actionVersion,{},'owner',endpoint),'failed-precondition');});
  for(const v of [undefined,{assignmentQuality:2},{...Q,assignmentQuality:3},{...Q,assignmentQuality:1},{...Q,preceptorComments:'not_assessed'}])await test('Floor3 invalid/missing quality cannot finalize '+JSON.stringify(v),async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,3,{preceptorQuality:v}),'invalid-argument');});
  await test('Version/requestId/provenance/createdAt spoof cannot lower server floor',async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,1,{version:3,contractVersion:1,requestId:'different',createdAt:'2000-01-01',approvalContract:{minimumVersion:1},preceptorQualityContractVersion:1}),'failed-precondition');});
  await test('V3 one-star feedback succeeds with exact supplied scores',async()=>{const r=await assessment();await approve(r,3,{preceptorQuality:{...Q,assignmentQuality:1,feedback:'Synthetic improvement feedback.'}});assert.equal((await r.quality.get()).data().ratings.assignmentQuality,1);});
  await test('Missing protected provenance fails closed even for actual historical payload',async()=>{const r=await assessment('9OL',1);await r.policy.delete();await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('Random historical evidence digest fails closed',async()=>{const r=await assessment('9OL',1);await r.policy.update({evidenceSha256:'a'.repeat(64)});await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('Contradictory floor below initial requirement fails closed',async()=>{const r=await assessment();await r.policy.update({minimumVersion:1});await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('New assessment cannot reuse a historical policy',async()=>{const r=await assessment();const h=await assessment('9OL',1);const p=(await h.policy.get()).data();await r.policy.set({...p,directoryId:r.directoryId,recordId:r.record.id});await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('Older/newer concurrent requests cannot downgrade floor3 final state',async()=>{const r=await assessment();const settled=await Promise.allSettled([approve(r,1),approve(r,3)]);assert.equal(settled[0].status,'rejected');assert.equal(settled[1].status,'fulfilled');assert.equal((await r.policy.get()).data().minimumVersion,3);assert.equal((await r.quality.get()).exists,true);});
  await test('Duplicate concurrent valid approvals create only one immutable review',async()=>{const r=await assessment();const settled=await Promise.allSettled([approve(r),approve(r)]);assert.equal(settled.filter(s=>s.status==='fulfilled').length,1);assert.equal((await r.policy.get()).data().revision,2);});
  await test('Retry cannot change finalized quality or floor',async()=>{const r=await assessment();await approve(r);await rejectsUnchanged(()=>approve(r,1),'failed-precondition');await rejectsUnchanged(()=>approve(r,3),'failed-precondition');});
  await test('Stale revision cannot write quality or policy',async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,3,{expectedRevision:r.revision-1}),'aborted');});
  await test('Existing immutable review conflict rolls back finalization and policy update',async()=>{const r=await assessment();await r.quality.create({sentinel:'existing'});await rejectsUnchanged(()=>approve(r));});
  for(const uid of ['other','preceptor-0'])await test(uid+' cannot establish or modify provenance through approval',async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,3,{},uid),'permission-denied');});
  await test('Owner and roster-authorized Educator share floor enforcement',async()=>{const r=await assessment();await rejectsUnchanged(()=>approve(r,1,{},'educator'),'failed-precondition');await approve(r,3,{},'educator');assert.equal((await r.quality.get()).data().educatorEmployeeId,'EDUCATOR');});
  await test('View As cannot open assessment or write policy',async()=>{await rejectsUnchanged(()=>call('owner','daily_progress_open',{dateKey:date,viewAsPreview:{mode:'employee',employeeDocumentId:'EDUCATOR'}}),'failed-precondition');});
  await test('View As cannot approve through any version',async()=>{const r=await assessment();for(const v of [1,2,3])await rejectsUnchanged(()=>approve(r,v,{viewAsPreview:{mode:'employee',employeeDocumentId:'EDUCATOR'}}),'failed-precondition');});
  await test('Unknown policy mutation/import actions are not exposed to authenticated users',async()=>{await rejectsUnchanged(()=>call('owner','daily_progress_contract_import',{minimumVersion:1}),'invalid-argument');});
  await test('Forged v2-shaped payload cannot replace the real v1 employee context',async()=>{
    await rejectsUnchanged(()=>callable({rawRequest:{},auth:{uid:'owner'},data:{action:'education_quality_report',startDate:date,endDate:date}},{auth:{uid:'other'},rawRequest:{}}),'permission-denied');
  });
  await test('Forged v2-shaped payload cannot authenticate an anonymous v1 caller',async()=>{
    await rejectsUnchanged(()=>callable({rawRequest:{},auth:{uid:'owner'},data:{action:'education_quality_report',startDate:date,endDate:date}},{rawRequest:{}}),'unauthenticated');
  });
  await test('Return/amend/resubmit preserve authoritative floor',async()=>{const r=await assessment();const p=(await r.policy.get()).data();await call('owner',V[1],{...body(r),decision:'return',reason:comment});const amended=await call('preceptor-0','daily_progress_trainer_decide',{recordId:r.record.id,decision:'approve',preceptorComment:comment,verifiedStatistics:{},ratings,criterionComments:{}});assert.deepEqual((await r.policy.get()).data(),p);r.revision=amended.record.revision;await rejectsUnchanged(()=>approve(r,1),'failed-precondition');await approve(r);});
  await test('Delete/cancellation preserves floor; legitimate recreation receives fresh v3 provenance',async()=>{const r=await assessment();const before=(await r.policy.get()).data();await call('owner','daily_progress_delete',{directoryId:r.directoryId,recordId:r.record.id,reason:comment,expectedRevision:r.revision});assert.equal((await r.policy.get()).data().state,'cancelled');const reopened=await call(r.uid,'daily_progress_open',{dateKey:date,version:1});assert.equal(reopened.record.status,'draft');const policy=(await r.policy.get()).data();assert.equal(policy.minimumVersion,3);assert.notEqual(policy.assessmentNonce,before.assessmentNonce);});
  for(const code of ['9OR','9OS','9OH'])await test(code+' full real transaction workflow respects existing routing',async()=>{const r=await assessment(code);await approve(r,3,code==='9OR'?{}:{preceptorQuality:undefined});assert.equal((await r.record.get()).data().status,'finalized');if(code!=='9OR')assert.equal((await r.quality.get()).exists,false);});
  await test('Education Reports stay available and unauthorized report read is denied',async()=>{const r=await call('owner','education_quality_report',{startDate:date,endDate:date});assert.ok(r.rows.educator);await rejectsUnchanged(()=>call('other','education_quality_report',{startDate:date,endDate:date}),'permission-denied');});
  await test('EXTRA Historical floor1 successfully upgrades to v3 monotonically',async()=>{const r=await assessment('9OL',1);await approve(r,3);assert.equal((await r.policy.get()).data().minimumVersion,3);assert.equal((await r.policy.get()).data().initialVersion,1);await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('EXTRA Server-raised v3 floor on historical v2 rejects both older actions',async()=>{const r=await assessment('9OL',2);await db.runTransaction(async tx=>{const p=await tx.get(r.policy);tx.update(r.policy,{minimumVersion:Math.max(3,p.data().minimumVersion),revision:p.data().revision+1});});for(const v of [1,2])await rejectsUnchanged(()=>approve(r,v),'failed-precondition');await approve(r,3);});
  await test('EXTRA Historical evidence with wrong creation identity fails closed',async()=>{const r=await assessment('9OL',1);const p=(await r.policy.get()).data();await clinical.collection('approvalContractEvidence').doc(p.evidenceSha256).update({recordCreateTimeNanos:0});await rejectsUnchanged(()=>approve(r,1),'failed-precondition');});
  await test('EXTRA Unrelated role cannot create an assessment policy through Open',async()=>{await rejectsUnchanged(()=>call('other','daily_progress_open',{dateKey:date}));});
  await test('EXTRA 48-hour returned-correction reminder cannot lower contract floor',async()=>{const r=await assessment();await call('owner',V[1],{...body(r),decision:'return',reason:comment});const raw=(await r.record.get()).data();const p=(await r.policy.get()).data();const timeout=clinical.collection('timeouts').doc(r.record.id);await timeout.set({recordId:r.record.id,directoryId:r.directoryId,expectedStatus:raw.status,expectedRevision:raw.revision,dueAtMs:Date.now()-1000});const transition=await handler.processDailyProgressTimeoutTask({directoryId:r.directoryId,recordId:r.record.id});assert.equal(transition.reminded,true);assert.equal((await r.record.get()).data().status,'returned_to_trainer');assert.equal((await r.record.get()).data().revision,raw.revision);assert.deepEqual((await r.policy.get()).data(),p);});
  await test('Historical finalized record stays finalized/readable without a new score or date rewrite',async()=>{
    const r=await assessment('9OL',1),before=(await r.record.get()).data();await approve(r,1);
    const finalized=(await r.record.get()).data();assert.equal(finalized.dateKey,before.dateKey);assert.equal(finalized.createdAtMs,before.createdAtMs);assert.equal(finalized.preceptorQualityReviewState,'legacy_unrated');assert.equal((await r.quality.get()).exists,false);
    const read=await call('owner','daily_progress_educator_record',{directoryId:r.directoryId,recordId:r.record.id});assert.equal(read.record.status,'finalized');
    await rejectsUnchanged(()=>approve(r,3),'failed-precondition');assert.deepEqual((await r.record.get()).data(),finalized);
  });
  await test('Historical pending record read changes neither original date nor audit/provenance',async()=>{
    const r=await assessment('9OL',1),before=await databaseState();const read=await call('owner','daily_progress_educator_record',{directoryId:r.directoryId,recordId:r.record.id});assert.equal(read.record.status,'pending_educator');assert.equal(await databaseState(),before);
  });
  for(const version of [1,2])await test('Historical v'+version+' Return/amend/resubmit keeps original floor and accepts original contract',async()=>{
    const r=await assessment('9OL',version),policy=(await r.policy.get()).data(),original=(await r.record.get()).data();
    await call('owner',V[version],{...body(r),decision:'return',reason:comment});
    const amended=await call('preceptor-0','daily_progress_trainer_decide',{recordId:r.record.id,decision:'approve',preceptorComment:comment,verifiedStatistics:{},ratings,criterionComments:{}});
    r.revision=amended.record.revision;assert.deepEqual((await r.policy.get()).data(),policy);await approve(r,version);
    const finalized=(await r.record.get()).data();assert.equal(finalized.dateKey,original.dateKey);assert.equal(finalized.createdAtMs,original.createdAtMs);assert.equal(finalized.preceptorQualityContractVersion,version);
  });
  await test('EXTRA Owner-revalidated legacy record gets a new v3 floor without invented historical source',async()=>{
    const r=await assessment('9OL'),original=(await r.record.get()).data();
    await r.policy.delete();
    await r.record.update({approvalContractNonce:admin.firestore.FieldValue.delete()});
    await rejectsUnchanged(()=>approve(r,3),'failed-precondition');
    const current=await r.record.get(),raw=current.data();
    const evidence={schemaVersion:1,state:'reviewed',kind:'owner_current_revalidation',
      directoryId:r.directoryId,recordId:r.record.id,orienteeId:raw.orienteeId,dateKey:raw.dateKey,
      createdAtMs:raw.createdAtMs,recordCreateTimeSeconds:current.createTime.seconds,
      recordCreateTimeNanos:current.createTime.nanoseconds,contractVersion:3,reviewedRevision:raw.revision,
      reviewReference:'EMULATOR-OWNER-REVALIDATION-001',reviewerAccountSha256:sha('test-owner'),
      snapshotSha256:sha(JSON.stringify(raw))};
    const id=sha(JSON.stringify(evidence));
    await clinical.collection('approvalContractEvidence').doc(id).create(evidence);
    await r.policy.create({schemaVersion:1,source:'reviewed_owner_revalidation',state:'active',
      directoryId:r.directoryId,recordId:r.record.id,initialVersion:3,minimumVersion:3,revision:1,evidenceSha256:id});
    await rejectsUnchanged(()=>approve(r,1),'failed-precondition');
    await rejectsUnchanged(()=>approve(r,2),'failed-precondition');
    await approve(r,3);
    const after=(await r.record.get()).data();
    assert.equal(after.status,'finalized');assert.equal(after.dateKey,original.dateKey);
    assert.equal(after.createdAtMs,original.createdAtMs);
    assert.equal(after.approvalContractNonce,undefined);
    assert.equal((await r.policy.get()).data().initialVersion,3);
  });
  await test('EXTRA Forged owner evidence for legacy record is rejected without mutations',async()=>{
    const r=await assessment('9OL');await r.policy.delete();
    await r.record.update({approvalContractNonce:admin.firestore.FieldValue.delete()});
    const current=await r.record.get(),raw=current.data();
    const id='f'.repeat(64);
    await clinical.collection('approvalContractEvidence').doc(id).create({schemaVersion:1,state:'reviewed',kind:'owner_current_revalidation',
      directoryId:r.directoryId,recordId:r.record.id,orienteeId:raw.orienteeId,dateKey:raw.dateKey,
      createdAtMs:raw.createdAtMs,recordCreateTimeSeconds:current.createTime.seconds,
      recordCreateTimeNanos:0,contractVersion:3,reviewedRevision:raw.revision,
      reviewReference:'EMULATOR-OWNER-REVALIDATION-002',reviewerAccountSha256:'a'.repeat(64),snapshotSha256:'b'.repeat(64)});
    await r.policy.create({schemaVersion:1,source:'reviewed_owner_revalidation',state:'active',
      directoryId:r.directoryId,recordId:r.record.id,initialVersion:3,minimumVersion:3,revision:1,evidenceSha256:id});
    await rejectsUnchanged(()=>approve(r,3),'failed-precondition');
  });
  await test('Final approval does not authenticate a new UID from a matching email alone',async()=>{
    const r=await assessment();await db.collection('employees').doc('OWNER').update({email:'synthetic-owner@example.invalid'});
    await rejectsUnchanged(()=>handler({action:V[3],...body(r),preceptorQuality:Q},{auth:{uid:'unlinked-uid',token:{email:'synthetic-owner@example.invalid'}}}),'permission-denied');
  });
  await test('Duplicate UID profile cannot choose an Owner record for any final review version',async()=>{
    const r=await assessment(),duplicate=db.collection('employees').doc('DUPLICATE_OWNER');await duplicate.set({employeeId:'DUPLICATE',authUid:'owner',role:'employee'});
    try{for(const version of [1,2,3])await rejectsUnchanged(()=>approve(r,version),'permission-denied');}finally{await duplicate.delete();}
  });
  for(const version of [1,2,3])await test('Verified original contract v'+version+' remains pending correction after 48-hour reminder',async()=>{
    const r=await assessment('9OL',version===3?null:version),original=(await r.record.get()).data();
    await call('owner',V[version],{...body(r),decision:'return',reason:comment,educatorComment:''});
    const raw=(await r.record.get()).data();assert.equal(raw.actionDueAtMs-raw.lastActionAtMs,48*60*60*1000);
    const timeout=clinical.collection('timeouts').doc(r.record.id);
    await timeout.set({recordId:r.record.id,directoryId:r.directoryId,expectedStatus:raw.status,expectedRevision:raw.revision,dueAtMs:Date.now()-1000});
    const reminder=await handler.processDailyProgressTimeoutTask({directoryId:r.directoryId,recordId:r.record.id});assert.equal(reminder.reminded,true);assert.equal(reminder.status,'returned_to_trainer');
    assert.equal((await timeout.get()).exists,false);
    const retry=await handler.processDailyProgressTimeoutTask({directoryId:r.directoryId,recordId:r.record.id});assert.equal(retry.skipped,true);
    const returned=(await r.record.get()).data();assert.equal(returned.status,'returned_to_trainer');assert.equal(returned.revision,raw.revision);
    const resubmitted=await call('preceptor-0','daily_progress_trainer_decide',{recordId:r.record.id,decision:'approve',preceptorComment:comment,verifiedStatistics:{},ratings,criterionComments:{}});
    r.revision=resubmitted.record.revision;assert.equal(resubmitted.record.status,'pending_educator');
    if(version===3){await rejectsUnchanged(()=>approve(r,version,{latePreceptorProcessing:{decision:'justified',comment:comment}}),'invalid-argument');await approve(r,3);}
    else await approve(r,version);
    const finalized=(await r.record.get()).data();assert.equal(finalized.dateKey,original.dateKey);assert.equal(finalized.createdAtMs,original.createdAtMs);
    if(version===1){assert.equal(finalized.latePreceptorReviewState,undefined);assert.equal((await r.quality.get()).exists,false);}
  });
  if(process.env.DUTYSYNC_EVIDENCE_DIR)fs.writeFileSync(path.join(process.env.DUTYSYNC_EVIDENCE_DIR,process.argv.includes('--extra-only')?'contract-floor-extra-results.json':'contract-floor-emulator-results.json'),JSON.stringify({node:process.version,projectId,results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2));
  console.log('CONTRACT FLOOR EMULATOR '+results.filter(r=>r.status==='PASS').length+' PASS / '+results.filter(r=>r.status==='FAIL').length+' FAIL');
  if(results.some(r=>r.status==='FAIL'))process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
