'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = process.env.DUTYSYNC_SUMMATIVE_BUILD_ROOT || path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === './educatorHub') return {
    buildDutyRosterSnapshot(){}, buildDutyContextForTrainee(){}, collectEducation9DIds(){ return new Set(); }, resolveAccessDecision(){ return { allowed:false }; },
  };
  return originalLoad.call(this, request, parent, isMain);
};
const backend = require(path.join(root, 'functions', 'educatorSummative.js'));
Module._load = originalLoad;
const template = require(path.join(root, 'functions', 'educatorSummativeTemplateV1.js'));
const source = read('functions/educatorSummative.js');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
check('template has exactly 17 criteria', () => assert.equal(template.CRITERIA.length, 17));
check('section counts are exactly 2/5/3/7', () => assert.deepEqual(template.SECTIONS.map(([, ids]) => ids.length), [2,5,3,7]));
check('five performance ratings are followed by separate N/A', () => {
  assert.deepEqual(template.PERFORMANCE_RATINGS, ['excellent','above_average','average','below_average','unacceptable']);
  assert.deepEqual(template.RATINGS, [...template.PERFORMANCE_RATINGS, 'not_applicable']);
});
check('equal-weight scoring is criterion based and N/A excluded', () => {
  let responses = Object.fromEntries(template.CRITERIA.map((id) => [id, 'excellent']));
  assert.deepEqual({ rated: template.calculateScore(responses).ratedCount, total: template.calculateScore(responses).totalPoints, avg: template.calculateScore(responses).averageScore }, { rated:17,total:85,avg:5 });
  responses = Object.fromEntries(template.CRITERIA.map((id, i) => [id, i === 0 ? 'not_applicable' : 'average']));
  assert.deepEqual({ rated: template.calculateScore(responses).ratedCount, total: template.calculateScore(responses).totalPoints, avg: template.calculateScore(responses).averageScore }, { rated:16,total:48,avg:3 });
});
check('orientee projection contains no performance score fields', () => {
  const safe = backend.safeOrienteeRecord({ id:'e1', templateVersion:1, status:'pending_trainee_review', directoryId:'d', traineeName:'T', orienteeId:'1', dateKey:'2026-09-02', level:'beginner', shift:'Day', section:'CC', category:'Pediatric', unit:'PICU', workloadHandled:1, workloadTotal:2, workloadPercent:50, totalMonths:2, evaluatorName:'E', preceptorName:'P', responses:{}, educatorNoteAssignment:'', preceptorRecommendations:'', score:{averageScore:4.8,totalPoints:80,ratedCount:17,sections:{}}, averageScore:4.8,totalPoints:80,ratedCount:17,sections:{}, submittedAtMs:1,updatedAtMs:1 });
  for (const key of ['score','averageScore','totalPoints','ratedCount','sections','rank','cohortAverage','percentile']) assert.equal(Object.prototype.hasOwnProperty.call(safe,key), false, key);
});
check('Summative storage remains independent from Educational Activities', () => {
  assert.match(source, /ROOT_COLLECTION = 'educatorHub'/); assert.match(source, /ROOT_DOCUMENT = 'training'/); assert.doesNotMatch(source, /educationalActivities|educationalActivity/i);
});
check('workflow includes pending, review, approved, rejected and tombstone states', () => {
  for (const value of ['pending_trainee_review','pending_final_approval','review_requested','finalized','rejected','deleted']) assert(source.includes(value), value);
});
check('employee 8994 is Owner-level only inside Summative authorization', () => {
  assert.match(source, /actor\.role === 'owner' \|\| actor\.employeeId === '8994'/);
  assert.match(source, /accessReason: actor\.role === 'owner' \? 'owner' : 'employee_8994'/);
});
check('original evaluator or Hub admin can manage evaluation', () => assert.match(source, /isHubAdmin\(actor\) \|\| clean\(item\?\.evaluatorEmployeeId/));
check('final approval follows the review-round contract with admin override', () => {
  assert.match(source, /function canFinalizeEvaluation\(actor, item\)/);
  assert.match(source, /item\?\.status === STATUS\.PENDING_FINAL/);
  assert.match(source, /if \(isHubAdmin\(actor\)\) return true/);
  assert.match(source, /Number\(item\?\.reviewRound \|\| 0\) >= 2 && history\.length > 0/);
  // The user-facing noun changed to orientee. Exercise the actual predicate
  // instead of treating an English copy freeze as authorization coverage.
  const {productionFunction}=require('./helpers/production-source-harness.cjs');
  const file='functions/educatorSummative.js';
  const isHubAdmin=productionFunction(file,'isHubAdmin',{});
  const canManageEvaluation=productionFunction(file,'canManageEvaluation',{isHubAdmin,clean:(v)=>String(v||'')});
  const canFinalize=productionFunction(file,'canFinalizeEvaluation',{isHubAdmin,canManageEvaluation,STATUS:{PENDING_FINAL:'pending_final_approval',REVIEW_REQUESTED:'review_requested'}});
  const educator={role:'employee',employeeId:'E'},other={role:'employee',employeeId:'X'};
  const record={evaluatorEmployeeId:'E',status:'review_requested',reviewRound:1,reviewHistory:[{}]};
  assert.equal(canFinalize(educator,record),false);
  assert.equal(canFinalize(educator,{...record,reviewRound:2}),true);
  assert.equal(canFinalize(other,{...record,reviewRound:2}),false);
  assert.equal(canFinalize({role:'owner'},record),true);
  assert.equal(canFinalize(educator,{...record,status:'pending_final_approval'}),true);
  assert.match(source, /finalizedWithOpenReview: current\.status === STATUS\.REVIEW_REQUESTED/);
  assert.match(source, /'finalized_override'/);
});
check('review resolution supports revise and keep-evaluation return to trainee', () => {
  assert.match(source, /async function handleRevise/); assert.match(source, /async function handleMaintain/); assert.match(source, /status: STATUS\.PENDING_TRAINEE/); assert.match(source, /MAX_REVIEW_HISTORY = 20/);
});
check('Owner or 8994 can reject and delete with audited reasons', () => {
  assert.match(source, /Only Owner or employee 8994 can reject evaluations/); assert.match(source, /Only Owner or employee 8994 can delete evaluations/);
  assert.match(source, /rejectedByEmployeeId/); assert.match(source, /deletedByEmployeeId/); assert.match(source, /deleteReason/);
});
check('preceptor directory search is bounded and explicit server action', () => {
  assert.match(source, /action === 'preceptor_search'/); assert.match(source, /staffSearchTokens', 'array-contains'/); assert.match(source, /PRECEPTOR_SEARCH_LIMIT = 20/);
});
check('notifications use central deduplicated notification reliability helper', () => {
  assert.match(source, /require\('\.\/notificationReliability'\)/); assert.match(source, /createNotificationOnce/);
  for (const phrase of ['New evaluation received','Orientee accepted evaluation','Orientee requested review','Response submitted','Review request submitted','Evaluation updated','Review completed','Evaluation approved']) assert(source.includes(phrase), phrase);
});
check('notification event keys are deterministic across retries', () => {
  assert.match(source, /summative:\$\{id\}:trainee:\$\{decision\}:round:\$\{notificationRound\}:educator/); assert.match(source, /summative:\$\{id\}:trainee:\$\{decision\}:round:\$\{notificationRound\}:trainee/);
  assert.match(source, /summative:\$\{id\}:finalized/); assert.match(source, /summative:\$\{id\}:rejected/);
});
check('employee View As is read-only and limited to My Evaluations reads', () => {
  for (const action of ['my_summary','my_list','my_details']) assert(source.includes(`'${action}'`));
  assert.match(source, /if \(!isHubAdmin\(realActor\)\) throw new HttpsError\('permission-denied', 'Educator Hub administrator access is required for orientee preview/);
});
check('evaluation date supports Riyadh today/past and blocks future', () => {
  assert.equal(backend.validateEvaluationDate('2026-09-02','2026-09-02'),'2026-09-02'); assert.equal(backend.validateEvaluationDate('2026-08-30','2026-09-02'),'2026-08-30'); assert.throws(() => backend.validateEvaluationDate('2026-09-03','2026-09-02'), /future/i);
});
check('all-N/A evaluation is rejected before persistence', () => assert.ok((source.match(/if \(!score\.ratedCount\) throw new HttpsError/g) || []).length >= 2));
check('months in training is calculated from trainee start date', () => {
  assert.equal(backend.monthsBetweenIso('2026-01-15','2026-09-14'),7);
  assert.equal(backend.monthsBetweenIso('2026-01-15','2026-09-15'),8);
  assert.match(source, /context = \{ \.\.\.context, totalMonths: monthsBetweenIso\(trainee\.startDate, context\.dateKey\) \}/);
});
check('preceptee recommendations are preserved in orientee projection and revision history', () => {
  const safe = backend.safeOrienteeRecord({ id:'e2', templateVersion:1, status:'pending_trainee_review', directoryId:'d', traineeName:'T', orienteeId:'1', dateKey:'2026-09-02', level:'beginner', shift:'Day', section:'CC', category:'Adult', unit:'GICU', workloadHandled:1, workloadTotal:2, workloadPercent:50, totalMonths:2, evaluatorName:'E', preceptorName:'P', responses:{}, educatorNoteAssignment:'', preceptorRecommendations:'P', precepteeRecommendations:'T', submittedAtMs:1, updatedAtMs:1 });
  assert.equal(safe.precepteeRecommendations,'T');
  assert.match(source,/previousPrecepteeRecommendations/);
});
check('backend adds no realtime listener or periodic polling', () => assert.doesNotMatch(source, /onSnapshot|setInterval|setTimeout/));
check('regression helpers remain exported', () => { for (const name of ['createEducatorSummativeCallable','createEducatorSummativeHandler','safeOrienteeRecord','calculateScore','nextOverview','nextTraineeSummary']) assert.equal(typeof backend[name], 'function', name); });
console.log(`EDUCATOR SUMMATIVE v1.1 BACKEND SMOKE: ${passed} checks passed`);
