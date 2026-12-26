'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = process.env.DUTYSYNC_SOURCE_ROOT || path.join(__dirname, '..');
const policy = require(path.join(root, 'functions/educationTimingPolicy.js'));
let count = 0;
const check = (name, fn) => { fn(); count++; console.log(`PASS ${String(count).padStart(2,'0')} ${name}`); };
const today = '2026-10-30';
const scheduled = policy.assessmentScheduleId('spot_check', 'T1', '2026-10-28');
function route(payload, kind, actual = today, current = today) {
  return policy.resolveSubmissionSchedule(payload, kind, actual, current);
}
check('Old Spot Check today remains allowed without scheduleId', () => {
  assert.deepEqual(route({}, 'spot_check'), { allowed: true, mode: 'legacy', scheduleId: '' });
});
check('Old Spot Check yesterday still fails', () => assert.equal(route({}, 'spot_check', '2026-10-29').allowed, false));
check('Old Spot Check two days ago still fails', () => assert.equal(route({}, 'spot_check', '2026-10-28').allowed, false));
check('Old Spot Check tomorrow fails', () => assert.equal(route({}, 'spot_check', '2026-10-31').allowed, false));
check('Old Summative today remains allowed without scheduleId', () => {
  assert.deepEqual(route({}, 'summative'), { allowed: true, mode: 'legacy', scheduleId: '' });
});
check('Old Summative earlier date remains allowed without scheduleId', () => {
  assert.deepEqual(route({}, 'summative', '2026-10-04'), { allowed: true, mode: 'legacy', scheduleId: '' });
});
check('Old Summative future date is rejected', () => assert.equal(route({}, 'summative', '2026-11-01').allowed, false));
check('New Spot Check uses only scheduled path with valid id', () => {
  assert.deepEqual(route({scheduleId: scheduled}, 'spot_check', '2026-10-28'), {allowed:true,mode:'scheduled',scheduleId:scheduled});
});
check('New Summative uses only scheduled path with valid id', () => {
  assert.deepEqual(route({scheduleId: scheduled}, 'summative', '2026-10-28'), {allowed:true,mode:'scheduled',scheduleId:scheduled});
});
check('New caller with an empty scheduleId cannot fall back to legacy', () => {
  for (const kind of ['spot_check', 'summative']) assert.equal(route({scheduleId:''}, kind).allowed, false);
});
check('New caller with null or nonstring scheduleId cannot fall back', () => {
  for (const id of [null, true, 23, {}, [], undefined]) assert.equal(route({scheduleId:id}, 'summative').allowed, false);
});
check('Malformed schedule id is rejected', () => {
  for(const id of ['plan_','plan_'+ 'x'.repeat(40),' '+scheduled+'x','plan_'+ 'b'.repeat(41)]) assert.equal(route({scheduleId:id}, 'spot_check').allowed,false);
});
check('Unverified planned date alone cannot claim scheduled mode', () => {
  for(const kind of ['spot_check','summative']) assert.equal(route({plannedDateKey:'2026-10-30'},kind).allowed,false);
});
check('Bad ISO days and invalid kind fail closed', () => {
  for(const kind of ['spot_check','summative','invalid']) assert.equal(route({},kind,'2026-02-30').allowed,false);
  assert.equal(route({},'bad').allowed,false);
});
check('No future date on scheduled path', () => assert.equal(route({scheduleId:scheduled}, 'spot_check', '2026-10-31').allowed,false));
check('Scheduled plan still checks kind, trainee, window and immutable provenance', () => {
  const plan={schemaVersion:1, kind:'spot_check', directoryId:'T1',plannedDateKey:'2026-10-28',source:'educator_explicit_date_planning',createdAtMs:100};
  assert.equal(policy.verifyAssessmentPlan(plan,{kind:'spot_check',directoryId:'T1',actualDateKey:'2026-10-30',todayDateKey:today}),true);
  assert.equal(policy.verifyAssessmentPlan(plan,{kind:'summative',directoryId:'T1',actualDateKey:'2026-10-30',todayDateKey:today}),false);
  assert.equal(policy.verifyAssessmentPlan(plan,{kind:'spot_check',directoryId:'T2',actualDateKey:'2026-10-30',todayDateKey:today}),false);
  assert.equal(policy.verifyAssessmentPlan(plan,{kind:'spot_check',directoryId:'T1',actualDateKey:'2026-10-31',todayDateKey:'2026-11-01'}),false);
  assert.equal(policy.verifyAssessmentPlan({...plan,source:'imported_historical'},{kind:'spot_check',directoryId:'T1',actualDateKey:'2026-10-30',todayDateKey:today}),false);
});
const hub=fs.readFileSync(path.join(root,'functions/educatorHub.js'),'utf8');
const sum=fs.readFileSync(path.join(root,'functions/educatorSummative.js'),'utf8');
check('Both submit handlers use centralized compatibility policy',()=>{
  assert.match(hub,/resolveSubmissionSchedule\(payload, 'spot_check', validated\.dateKey, actor\.todayDateKey\)/);
  assert.match(sum,/resolveSubmissionSchedule\(payload, 'summative', context\.dateKey, actor\.todayDateKey\)/);
});
check('Legacy requests skip only plan read, not the existing duty checks',()=>{
  assert.match(hub,/scheduleRef \? scheduleRef\.get\(\) : Promise\.resolve\(null\)/);
  assert.match(sum,/scheduleRef \? await scheduleRef\.get\(\) : null/);
  assert.match(hub,/loadActiveTraineeEventsForDate\(validated\.dateKey\)/);
  assert.match(hub,/resolveControlledDutyChoice/);
  assert.match(sum,/assertDutyContext\(actor, trainee, context, payload\)/);
});
check('New scheduled submissions still read and check plan inside both transactions',()=>{
  assert.match(hub,/scheduleRef \? transaction\.get\(scheduleRef\) : Promise\.resolve\(null\)/);
  assert.match(hub,/scheduleRef && \(!verifiedPlan\.exists \|\| !verifyAssessmentPlan\(verifiedPlan\.data\(\)/);
  assert.match(sum,/scheduleRef \? tx\.get\(scheduleRef\) : Promise\.resolve\(null\)/);
  assert.match(sum,/scheduleRef && \(!verifiedPlan\.exists \|\| !verifyAssessmentPlan\(verifiedPlan\.data\(\)/);
});
check('No fabricated scheduled-plan metadata on legacy records',()=>{
  assert.match(hub,/\.\.\.\(scheduleRef \? \{ plannedDateKey: clean\(planSnap\.data\(\)\?\.plannedDateKey, 20\), scheduleId: scheduleRef\.id \} : \{\}\)/);
  assert.match(sum,/\.\.\.\(scheduleRef \? \{ plannedDateKey: clean\(planSnap\.data\(\)\?\.plannedDateKey, 20\), scheduleId: scheduleRef\.id \} : \{\}\)/);
});
check('New scheduling actions and View As protection stay registered',()=>{
  assert.match(hub,/action === 'plan_spot_date'/);
  assert.match(sum,/action === 'plan_date'/);
  assert.match(hub,/View As is read-only/);
});
check('No modification to callable exports is needed',()=>{
  const index=fs.readFileSync(path.join(root,'functions/index.js'),'utf8');
  assert.match(index,/exports\.educatorHubApi =/);
  assert.match(index,/exports\.educatorSummativeApi =/);
});
console.log(`EDUCATION TIMING BACKWARD COMPATIBILITY: ${count}/${count} PASS`);
