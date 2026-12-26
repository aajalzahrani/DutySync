'use strict';
// Offline behavior tests extracted from the current Educator Hub function itself.
// No Firebase connection, app user credentials, or Production writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'functions/educatorHub.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'app/educatorHub/educatorHubService.ts'), 'utf8');
const startMarker = '// BEGIN EDUCATION QUALITY REPORT HELPERS v1.0.0';
const endMarker = '// END EDUCATION QUALITY REPORT HELPERS v1.0.0';
const start = backend.indexOf(startMarker);
const end = backend.indexOf(endMarker, start);
assert(start >= 0 && end > start, 'Actual quality helper source not found');
const helpers = new Function("const DAILY_PROGRESS_STATUS={PENDING_EDUCATOR:'pending_educator'};\n" + backend.slice(start, end) + '\nreturn {resolveEducationQualityApprovalContract, validateEducationQualityReview, wasPreceptorAutoForwarded, hadPreceptorAutoForwarded};')();
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const valid = { assignmentQuality: 2, statisticsAccuracy: 1, preceptorComments: 'not_assessed', feedback: 'Statistics require careful verification.' };
const V1 = 'daily_progress_educator_decide';
const V2 = 'daily_progress_educator_decide_v2';
const resolve = (action, payload, needsPreceptor = true, decision = 'approve') =>
  helpers.resolveEducationQualityApprovalContract(action, payload, needsPreceptor, decision, HttpsError);
const reject = (fn, code = 'invalid-argument') => assert.throws(fn, error => error instanceof HttpsError && error.code === code);
let passed = 0;
async function check(label, fn) { await fn(); console.log(`PASS ${String(++passed).padStart(2,'0')} ${label}`); }

const functionStart = backend.indexOf('  async function handleDailyProgressEducatorDecision(');
const functionEnd = backend.indexOf('\n  async function handleDailyProgressDelete(', functionStart);
assert(functionStart >= 0 && functionEnd > functionStart, 'Actual educator decision handler not found');
const extracted = backend.slice(functionStart, functionEnd);
function runDecision(action, input = {}, recordPatch = {}) {
  const operations = [];
  const logs = [];
  const status = { PENDING_EDUCATOR: 'pending_educator', RETURNED_TRAINER: 'returned_to_trainer', RETURNED_TRAINEE: 'returned_to_trainee', FINALIZED: 'finalized' };
  const record = {
    id: 'RECORD', directoryId: 'DIR', status: status.PENDING_EDUCATOR,
    revision: 7, orienteeId: 'ORI', traineeName: 'Orientee', dateKey: '2026-10-08',
    requiresTrainer: true, trainerEmployeeId: 'PRECEPTOR', trainerName: 'Preceptor', trainerApprovedAtMs: 1200,
    trainerRatings: { area: 'meets_expectations' }, educatorVerifiedStatistics: {}, educatorRatings: {}, educatorCriterionComments: {},
    ...recordPatch,
  };
  const ref = id => ({ id, collection: child => ({ doc: doc => ref(`${id}/${child}/${doc}`) }) });
  const tx = {
    get: async () => ({ exists: true, id: 'RECORD', data: () => record }),
    set: (doc, patch, options) => operations.push({ type: 'set', ref: doc.id, patch, options }),
    create: (doc, patch) => operations.push({ type: 'create', ref: doc.id, patch }),
    delete: doc => operations.push({ type: 'delete', ref: doc.id }),
  };
  const deps = {
    DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION: 'daily_progress_educator_decide_v3',
    DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION: 'daily_progress_educator_decide_v4',
    DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION: V2,
    // Unit fixtures represent separately proven historical records. Security of
    // provenance establishment is exercised by the real-transaction floor suite.
    readDailyProgressApprovalContract: async () => ({ ref: ref('contract/RECORD'), policy: { minimumVersion: 1, revision: 1 } }),
    clean: (value, limit = 200) => String(value ?? '').trim().slice(0, limit),
    DAILY_PROGRESS_STATUS: status,
    DAILY_PROGRESS_EVALUATION_DOMAINS: [{ id:'area', label:'Area' }],
    dailyProgressRecordRef: () => ref('daily/RECORD'),
    dailyProgressEducatorQueue: () => ({ doc: id => ref(`educator/${id}`) }),
    dailyProgressRecordDto: (_id, raw) => ({ ...raw }),
    dailyProgressOptionalNote: value => String(value ?? '').trim(),
    dailyProgressRequiredNote: (value, title) => { if (!String(value ?? '').trim()) throw new HttpsError('invalid-argument', `${title} required`); return String(value).trim(); },
    sanitizeDailyNumericMap: value => value || {},
    sanitizeDailyRatings: value => value || {},
    sanitizeDailyCriterionComments: value => value || {},
    dailyProgressTemplateItemIds: () => [],
    resolveEducationQualityApprovalContract: resolve,
    wasPreceptorAutoForwarded: helpers.wasPreceptorAutoForwarded,
    hadPreceptorAutoForwarded: helpers.hadPreceptorAutoForwarded,
    HttpsError,
    db: { runTransaction: fn => fn({ ...tx, update: (doc, patch) => operations.push({ type: 'update', ref: doc.id, patch }) }) },
    applyDailyProgressTimeout: () => 0,
    appendDailyProgressTimeline: () => ({ lastWorkflowSnapshot: {status:'ok'} }),
    admin: { firestore: { FieldValue: { serverTimestamp: () => '__server_timestamp__' } } },
    educationQualityReviewRef: () => ref('privateQuality/RECORD'),
    dailyProgressTraineeRoot: () => ref('trainee/DIR'),
    dailyProgressTrainerQueue: id => ({ doc: () => ref(`trainer/${id}`) }),
    dailyProgressQueueProjection: () => ({ status:'queued' }),
    applyDailyProgressSummaryTransition: () => {},
    scheduleDailyProgressTimeoutAfterCommit: async () => {},
    notifyDailyProgress: async () => {},
    loadDailyProgressTimeline: async () => [],
    console: { info: (...args) => logs.push(args.join(' ')) },
  };
  const handler = new Function('deps', `with (deps) { ${extracted}\nreturn handleDailyProgressEducatorDecision; }`)(deps);
  const payload = { directoryId: 'DIR', recordId: 'RECORD', decision: 'approve', expectedRevision: 7,
    educatorComment: 'Reviewed the record.', ...input };
  const result = handler(payload, { name: 'Educator', employeeId: 'EDUCATOR' }, action);
  return { result, operations, logs };
}

(async () => {
  await check('Legacy contract accepts historical no-quality approval', () => {
    const x = resolve(V1, {}); assert.equal(x.review, null); assert.equal(x.state, 'legacy_unrated'); assert.equal(x.contractVersion, 1);
  });
  await check('New contract rejects absent quality rather than silently downgrading', () => reject(() => resolve(V2, {})));
  await check('New contract rejects incomplete quality', () => reject(() => resolve(V2, { preceptorQuality: {assignmentQuality:2} })));
  await check('New contract rejects one-star quality without feedback', () => reject(() => resolve(V2, { preceptorQuality: {...valid,feedback:''} })));
  await check('New contract accepts explicit N/A and valid feedback', () => {
    const x=resolve(V2, {preceptorQuality:valid}); assert.equal(x.review.ratings.preceptorComments,'not_assessed'); assert.equal(x.state,'assessed'); assert.equal(x.contractVersion,2);
  });
  await check('Legacy contract rejects quality-bearing requests to avoid ambiguous action', () => reject(() => resolve(V1, { preceptorQuality: valid })));
  await check('New contract rejects quality submitted with Return decision', () => reject(() => resolve(V2, {preceptorQuality:valid}, true, 'return')));
  await check('New contract rejects quality submitted on direct Educator approval', () => reject(() => resolve(V2, {preceptorQuality:valid}, false)));
  await check('Direct Educator approvals remain supported without Preceptor quality', () => {
    for (const action of [V1,V2]) assert.equal(resolve(action,{},false).review,null);
  });
  await check('Unknown approval contracts fail closed', () => reject(() => resolve('other_decide',{})));
  await check('New client invokes v4 unconditionally, never auto-falls back to legacy', () => {
    assert.match(service,/callEducatorHub<\{ ok: true; record: DailyClinicalProgressRecord \}>\('daily_progress_educator_decide_v4', input as any\)/);
    assert.doesNotMatch(service,/callEducatorHub<\{ ok: true; record: DailyClinicalProgressRecord \}>\('daily_progress_educator_decide', input as any\)/);
    assert.doesNotMatch(service,/catch\s*\([^)]*\)\s*\{[^}]*daily_progress_educator_decide/);
  });
  await check('Server dispatch accepts all versioned authenticated actions through same authorization gate', () => {
    assert.match(backend,/const actor = await assertAccess\(context \|\| \{\}, payload, action\)/);
    assert.match(backend,/DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION, DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION/);
    assert.doesNotMatch(backend.split('const VIEW_AS_READ_ACTIONS')[1].split(';')[0],/daily_progress_educator_decide/);
  });
  await check('Actual transaction: legacy approval finalizes without creating fabricated quality', async () => {
    const x=runDecision(V1); const result=await x.result;
    assert.equal(result.record.status,'finalized');
    assert.equal(x.operations.filter(y=>y.type==='create' && y.ref.startsWith('privateQuality')).length,0);
    const saved=x.operations.find(y=>y.type==='set' && y.ref==='daily/RECORD').patch;
    assert.equal(saved.preceptorQualityReviewState,'legacy_unrated'); assert.equal(saved.preceptorQualityContractVersion,1);
    assert.equal(x.logs.length,1); assert.doesNotMatch(x.logs[0],/PRECEPTOR|ORI|DIR|EDUCATOR/);
  });
  await check('Actual transaction: v2 missing quality cannot change record or queues', async () => {
    const x=runDecision(V2); await assert.rejects(x.result,error=>error.code==='invalid-argument'); assert.equal(x.operations.length,0);
  });
  await check('Actual transaction: v2 malformed quality cannot change record or queues', async () => {
    const x=runDecision(V2,{preceptorQuality:{...valid, statisticsAccuracy:5}});
    await assert.rejects(x.result,error=>error.code==='invalid-argument'); assert.equal(x.operations.length,0);
  });
  await check('Actual transaction: v2 complete quality finalized and private review created exactly once', async () => {
    const x=runDecision(V2,{preceptorQuality:valid}); await x.result;
    const creates=x.operations.filter(y=>y.type==='create' && y.ref==='privateQuality/RECORD'); assert.equal(creates.length,1);
    assert.equal(creates[0].patch.preceptorEmployeeId,'PRECEPTOR'); assert.equal(creates[0].patch.educatorEmployeeId,'EDUCATOR');
    const saved=x.operations.find(y=>y.type==='set' && y.ref==='daily/RECORD').patch;
    assert.equal(saved.preceptorQualityReviewState,'assessed'); assert.equal(saved.preceptorQualityContractVersion,2);
    assert.equal(x.logs.length,0);
  });
  await check('Actual transaction: legacy action with supplied quality rejects and creates nothing', async () => {
    const x=runDecision(V1,{preceptorQuality:valid}); await assert.rejects(x.result,error=>error.code==='invalid-argument'); assert.equal(x.operations.length,0);
  });
  await check('Actual transaction: expected-revision guard remains effective for both contracts', async () => {
    for(const action of [V1,V2]){const x=runDecision(action,{expectedRevision:3,...(action===V2?{preceptorQuality:valid}:{})});
      await assert.rejects(x.result,error=>error.code==='aborted');assert.equal(x.operations.length,0);}
  });
  await check('Actual transaction: missing actual Preceptor approval remains blocked in both contracts', async () => {
    for(const action of [V1,V2]){const x=runDecision(action,action===V2?{preceptorQuality:valid}:{},{trainerEmployeeId:'',trainerApprovedAtMs:0});
      await assert.rejects(x.result,error=>error.code==='failed-precondition');assert.equal(x.operations.length,0);}
  });
  await check('Actual transaction: missing verified Preceptor rating still blocked for legacy and v2', async () => {
    for(const action of [V1,V2]){const x=runDecision(action,action===V2?{preceptorQuality:valid}:{},{trainerRatings:{}});
      await assert.rejects(x.result,error=>error.code==='failed-precondition');assert.equal(x.operations.length,0);}
  });
  await check('Actual transaction: direct Educator route on v2 finalizes without private quality', async () => {
    const x=runDecision(V2,{educatorComment:''},{requiresTrainer:false,trainerEmployeeId:'',trainerApprovedAtMs:0});
    const value=await x.result;assert.equal(value.record.status,'finalized');
    assert.equal(x.operations.filter(y=>y.type==='create' && y.ref.startsWith('privateQuality')).length,0);
    assert.equal(x.operations.find(y=>y.type==='set' && y.ref==='daily/RECORD').patch.preceptorQualityReviewState,undefined);
  });
  await check('Actual transaction: return on v2 does not require quality and goes to correct queue', async () => {
    const x=runDecision(V2,{decision:'return', reason:'Additional review is required.'});
    const value=await x.result;assert.equal(value.record.status,'returned_to_trainer');
    assert.equal(x.operations.filter(y=>y.type==='create' && y.ref.startsWith('privateQuality')).length,0);
  });
  await check('Return with blank approval comment preserves prior comment and history', async () => {
    for (const action of [V1,V2,'daily_progress_educator_decide_v3']) {
      const x=runDecision(action, { decision:'return', educatorComment:'', reason:'This review requires a corrected entry.' },
        { educatorComment:'Previously saved approval text' });
      const value=await x.result; assert.equal(value.record.status,'returned_to_trainer');
      const saved=x.operations.find(y=>y.type==='set' && y.ref==='daily/RECORD').patch;
      assert.equal(saved.educatorComment,'Previously saved approval text');
      assert.equal(saved.educatorReturnReason,'This review requires a corrected entry.');
      assert.equal(x.operations.filter(y=>y.type==='create' && y.ref.startsWith('privateQuality')).length,0);
    }
  });
  await check('Return on direct route accepts incomplete low-rating comment', async () => {
    const x=runDecision(V2,{ decision:'return', educatorComment:'', reason:'The entry needs correction before approval.',
      ratings:{area:'below_average'}, criterionComments:{} }, {requiresTrainer:false,trainerEmployeeId:'',trainerApprovedAtMs:0,educatorComment:'Existing note'});
    const value=await x.result; assert.equal(value.record.status,'returned_to_trainee');
    assert.equal(x.operations.find(y=>y.type==='set' && y.ref==='daily/RECORD').patch.educatorComment,'Existing note');
  });
  console.log(`EDUCATION QUALITY LEGACY-CLIENT COMPATIBILITY v1.0.3: ${passed}/${passed} PASS`);
})().catch(error=>{console.error(error.stack || error);process.exitCode=1;});
