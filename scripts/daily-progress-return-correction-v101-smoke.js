'use strict';
// Read-only, dependency-free regression against actual DutySync production handler source.
// No emulators, credentials, service calls, or Production data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'functions/educatorHub.js'), 'utf8');
const clientEducator = fs.readFileSync(path.join(root, 'app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx'), 'utf8');
const clientPreceptor = fs.readFileSync(path.join(root, 'app/educatorHub/TraineeReviewDetailsView.tsx'), 'utf8');
const workflow = require('../functions/dailyClinicalProgressWorkflow');
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const reason = 'Please correct the inaccurate shift information and resubmit for review.';
const note = 'A complete and appropriate review note with enough detail for validation.';
let passed = 0;
async function check(label, test) {
  await test();
  passed++;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`);
}
function extract(start, end, name) {
  const first = backend.indexOf(start);
  const last = backend.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Actual handler ${name} not located`);
  return backend.slice(first, last);
}
const trainerCode = extract('  async function handleDailyProgressTrainerDecision(', '\n  async function getOrienteeForDailyProgress(', 'trainer');
const timeoutCode = extract('  async function processDailyProgressTimeoutTask(', '\n  async function reconcileDailyProgressTimeouts(', 'timeout');
const status = {
  PENDING_TRAINER: 'pending_trainer', PENDING_EDUCATOR: 'pending_educator',
  RETURNED_TRAINEE: 'returned_to_trainee', RETURNED_TRAINER: 'returned_to_trainer', FINALIZED: 'finalized',
};
const optionalNote = (value, label = 'Note') => {
  const text = String(value ?? '').trim();
  if (text.length > 500) throw new HttpsError('invalid-argument', `${label} must be no more than 500 characters.`);
  return text;
};
const requiredNote = (value, label = 'Note') => {
  const text = optionalNote(value, label);
  if (text.length < 50) throw new HttpsError('invalid-argument', `${label} must be at least 50 characters.`);
  return text;
};
const ref = key => ({ key, id: 'RECORD' });
function runTrainer(input, changes = {}) {
  const operations = [];
  const notifications = [];
  const record = {
    id: 'RECORD', directoryId: 'DIRECTORY', status: status.PENDING_TRAINER,
    revision: 7, trainerEmployeeId: 'PRECEPTOR', orienteeId: 'ORIENTEE', requiresTrainer: true,
    trainerRatings: {}, statistics: {}, preceptorComment:'', area: 'cc', trackId: 'cc',
    dateKey: '2026-10-27', ...changes,
  };
  const tx = {
    get: async item => {
      if (item.key === 'trainerQueue') return { exists: true, data: () => ({ directoryId: 'DIRECTORY', trainerEmployeeId: 'PRECEPTOR' }) };
      if (item.key === 'record') return { exists: true, id: 'RECORD', data: () => record };
      throw Error(`Unexpected read: ${item.key}`);
    },
    set: (item, patch) => operations.push({ kind:'set', key:item.key, patch }),
    delete: item => operations.push({ kind:'delete', key:item.key }),
  };
  const deps = {
    clean: (value, max = 500) => String(value ?? '').trim().slice(0, max),
    dailyProgressTrainerQueue: () => ({ doc: () => ref('trainerQueue') }),
    dailyProgressRecordRef: () => ref('record'),
    dailyProgressRecordDto: (_id, value) => ({ id:'RECORD', ...value }),
    dailyProgressTraineeRoot: () => ref('traineeRoot'),
    dailyProgressEducatorQueue: () => ({ doc: () => ref('educatorQueue') }),
    DAILY_PROGRESS_STATUS: status, HttpsError,
    normalizeEmployeeId: v => v, canonicalEmployeeId: v => v,
    DAILY_PROGRESS_EVALUATION_DOMAINS: [{ id:'communication', label:'Communication' }],
    sanitizeDailyRatings: v => v || {},
    sanitizeDailyNumericMap: v => v || {},
    dailyProgressTemplateItemIds: () => [],
    sanitizeDailyCriterionComments: (raw = {}, ratings = {}, { requireLowRatings = false } = {}) => {
      const result = Object.fromEntries(Object.entries(raw || {}).map(([key,value]) => [key, optionalNote(value, key)]));
      if (requireLowRatings && ['below_average','unacceptable'].includes(ratings.communication)) {
        result.communication = requiredNote(result.communication, 'Communication comment');
      }
      return result;
    },
    dailyProgressOptionalNote: optionalNote, dailyProgressRequiredNote: requiredNote,
    db: { runTransaction: callback => callback(tx) },
    applyDailyProgressTimeout: () => 0,
    appendDailyProgressTimeline: () => ({ lastWorkflowSnapshot: { event:'reviewed' } }),
    admin: { firestore: { FieldValue: { serverTimestamp: () => 'SERVER_TIME' } } },
    applyDailyProgressSummaryTransition: () => {},
    dailyProgressQueueProjection: () => ({ status:'queued' }),
    scheduleDailyProgressTimeoutAfterCommit: async () => {},
    notifyDailyProgress: async data => { notifications.push(data); return {created:true}; },
    loadDailyProgressTimeline: async () => [],
  };
  const handler = new Function('deps', `with (deps) { ${trainerCode}\nreturn handleDailyProgressTrainerDecision; }`)(deps);
  return {
    result: handler({ recordId:'RECORD', expectedRevision:7, decision:'return', reason, ...input }, { employeeId:'PRECEPTOR', name:'Preceptor' }),
    operations, notifications,
  };
}
function runTimeout({ returnedStatus = status.RETURNED_TRAINER, revision = 7, expectedRevision = 7,
  future = false, notificationFailure = false } = {}) {
  const now = Date.now();
  const record = { id:'RECORD', directoryId:'DIRECTORY', status:returnedStatus, revision,
    dateKey:'2026-10-27', orienteeId:'ORIENTEE', trainerEmployeeId:'PRECEPTOR', requiresTrainer:true,
    actionDueAtMs:now-60, trainerReturnReason:'Please fix this item.' };
  const state = new Map([
    ['record', { ...record }],
    ['timeout', { dueAtMs:future ? now + 60*60*1000 : now-60, expectedRevision, expectedStatus:returnedStatus }],
  ]);
  const writes = [];
  const notifications = [];
  const schedules = [];
  const tx = {
    get: async item => {
      if (!state.has(item.key)) return { exists:false, id:'RECORD', data: () => undefined };
      return { exists:true, id:'RECORD', data: () => ({ ...state.get(item.key) }) };
    },
    delete: item => { writes.push({ kind:'delete',key:item.key }); state.delete(item.key); },
    set: (item, fields) => { writes.push({kind:'set',key:item.key}); state.set(item.key,{...fields}); },
  };
  const deps = {
    clean:(v,max=500) => String(v ?? '').trim().slice(0,max),
    dailyProgressRecordRef: () => ref('record'), dailyProgressTimeoutRef: () => ref('timeout'),
    dailyProgressRecordDto:(_id,data) => ({id:'RECORD',...data}),
    DAILY_PROGRESS_STATUS:status, dailyProgressAutoProcessTargetStatus:workflow.autoProcessTargetStatus,
    db:{ runTransaction: callback => callback(tx) },
    scheduleDailyProgressTimeoutAfterCommit:async task => schedules.push(task),
    notifyDailyProgress:async data => { notifications.push(data); return notificationFailure ? {created:false,reason:'notification_failed'} : {created:true}; },
    applyDailyProgressTimeout:()=>0,
    appendDailyProgressTimeline:()=>({lastWorkflowSnapshot:{}}),
    admin:{firestore:{FieldValue:{serverTimestamp:()=> 'SERVER_TIME'}}},
    dailyProgressTrainerQueue:()=>({doc:()=>ref('trainerQueue')}),
    dailyProgressEducatorQueue:()=>({doc:()=>ref('educatorQueue')}),
    dailyProgressTraineeRoot:()=>ref('traineeRoot'),
    dailyProgressQueueProjection:()=>({status:'queued'}),
    applyDailyProgressSummaryTransition:()=>{},
  };
  const handler = new Function('deps', `with (deps) { ${timeoutCode}\nreturn processDailyProgressTimeoutTask; }`)(deps);
  return { result: () => handler({directoryId:'DIRECTORY',recordId:'RECORD'}), record, state, writes, notifications, schedules };
}
(async () => {
  await check('Return reason at 50 characters is valid', async () => {
    const x=runTrainer({ reason:'A'.repeat(50), preceptorComment:'', ratings:{}, criterionComments:{} });
    const y=await x.result;assert.equal(y.record.status,status.RETURNED_TRAINEE);
    assert.equal(x.notifications[0].recipientEmployeeId,'ORIENTEE');
    assert.equal(x.operations.find(p=>p.key==='record').patch.trainerReturnReason,'A'.repeat(50));
  });
  await check('Return reason at 500 characters is valid', async () => {
    assert.equal((await runTrainer({reason:'B'.repeat(500),preceptorComment:''}).result).record.status,status.RETURNED_TRAINEE);
  });
  await check('Return rejects 49-character, blank, and 501-character reasons without writes', async () => {
    for (const bad of ['','C'.repeat(49),'D'.repeat(501)]) {
      const x=runTrainer({reason:bad,preceptorComment:''});
      await assert.rejects(x.result, error => error.code==='invalid-argument');
      assert.equal(x.operations.length,0);
    }
  });
  await check('Return with blank Preceptor note and incomplete low-rating comments preserves previous approval note', async () => {
    const x=runTrainer({preceptorComment:'',ratings:{communication:'below_average'},criterionComments:{}},
      {preceptorComment:'Review previously completed with a saved approval note.'});
    const y=await x.result;assert.equal(y.record.status,status.RETURNED_TRAINEE);
    assert.equal(y.record.preceptorComment,'Review previously completed with a saved approval note.');
  });
  await check('Approval still requires Preceptor note', async () => {
    const x=runTrainer({decision:'approve',preceptorComment:'',ratings:{communication:'average'}});
    await assert.rejects(x.result,error=>error.code==='invalid-argument');assert.equal(x.operations.length,0);
  });
  await check('Approval still requires low-rating comments', async () => {
    const x=runTrainer({decision:'approve',preceptorComment:note,ratings:{communication:'unacceptable'},criterionComments:{}});
    await assert.rejects(x.result,error=>error.code==='invalid-argument');assert.equal(x.operations.length,0);
  });
  await check('Approval with complete Preceptor note and ratings still reaches Educator', async () => {
    const x=runTrainer({decision:'approve',preceptorComment:note,ratings:{communication:'average'}});
    assert.equal((await x.result).record.status,status.PENDING_EDUCATOR);
  });
  await check('Already returned to Preceptor cannot be returned again to Orientee', async () => {
    const x=runTrainer({}, {status:status.RETURNED_TRAINER});
    await assert.rejects(x.result,error=>error.code==='failed-precondition');assert.equal(x.operations.length,0);
  });
  await check('Stale revision is rejected before Return writes', async () => {
    const x=runTrainer({expectedRevision:2});
    await assert.rejects(x.result,error=>error.code==='aborted');assert.equal(x.operations.length,0);
  });
  await check('Return timeout handler intercepts historical auto-forward routes before transition', () => {
    assert.ok(timeoutCode.indexOf('if ([DAILY_PROGRESS_STATUS.RETURNED_TRAINEE, DAILY_PROGRESS_STATUS.RETURNED_TRAINER].includes(current.status))') < timeoutCode.indexOf('const status = dailyProgressAutoProcessTargetStatus(current)'));
    for (const value of [status.RETURNED_TRAINER,status.RETURNED_TRAINEE]) {
      assert.equal(workflow.deadlineForStatus(value,1000),1000+48*60*60*1000);
    }
    assert.equal(workflow.autoProcessTargetStatus({status:status.PENDING_TRAINER}),status.PENDING_EDUCATOR);
  });
  for (const returnedStatus of [status.RETURNED_TRAINER,status.RETURNED_TRAINEE]) {
    await check(`${returnedStatus} reminder keeps status, revision, queue and timeline intact`, async () => {
      const x=runTimeout({returnedStatus});
      const first=await x.result();assert.equal(first.reminded,true);assert.equal(first.status,returnedStatus);
      assert.deepEqual(x.state.get('record'),x.record);
      assert.deepEqual(x.writes,[{kind:'delete',key:'timeout'}]);
      assert.equal(x.notifications.length,1);
      assert.equal(x.notifications[0].status,returnedStatus);
      assert.equal(x.notifications[0].recipientEmployeeId,returnedStatus===status.RETURNED_TRAINEE?'ORIENTEE':'PRECEPTOR');
      assert.equal(x.notifications[0].eventKey,'daily-progress:RECORD:correction-overdue:7');
      const second=await x.result();assert.equal(second.skipped,true);assert.equal(x.notifications.length,1);
    });
  }
  await check('Stale timer revision deletes timeout but never changes returned entry', async () => {
    const x=runTimeout({expectedRevision:6});const result=await x.result();
    assert.equal(result.reason,'stale_revision');assert.deepEqual(x.state.get('record'),x.record);
    assert.equal(x.notifications.length,0);assert.equal(x.state.has('timeout'),false);
  });
  await check('Not-due correction schedules safely without sending early', async () => {
    const x=runTimeout({future:true});const result=await x.result();
    assert.equal(result.reason,'not_due');assert.equal(x.notifications.length,0);
    assert.equal(x.state.has('timeout'),true);assert.equal(x.schedules.length,1);
  });
  await check('Failed reminder keeps durable timer for retry with unchanged record', async () => {
    const x=runTimeout({notificationFailure:true});
    await assert.rejects(x.result(),/delivery failed/);
    assert.equal(x.state.has('timeout'),true);assert.deepEqual(x.state.get('record'),x.record);
  });
  await check('Educator Return no longer gates on approval notes or low-rating comments', () => {
    assert.ok(clientEducator.includes("decision === 'approve' && commentInvalid"));
    assert.ok(clientEducator.includes("decision === 'approve' && direct && !directLowCommentsComplete"));
    assert.ok(clientEducator.includes("decision, ...(decision === 'approve' ? { educatorComment: comment } : {})"));
    assert.ok(clientPreceptor.includes("decision === 'approve' && commonInvalid"));
    assert.ok(clientPreceptor.includes("decision === 'approve' && lowCommentInvalid"));
  });
  console.log(`DAILY PROGRESS RETURN FOR CORRECTION v1.0.1: ${passed}/${passed} PASS`);
})().catch(error => { console.error(error.stack||error); process.exitCode=1; });
