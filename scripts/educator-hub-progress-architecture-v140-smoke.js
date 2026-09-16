'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const spotBackend = require('../functions/educatorHub');
const sumBackend = require('../functions/educatorSummative');
const backfill = require('./backfill-spot-progress-v140');
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`PASS ${name}`); };

const app = read('App.tsx');
const hub = read('app/EducatorHubScreen.tsx');
const spot = read('app/EducatorSpotCheckScreen.tsx');
const spotUi = read('app/educatorHub/EducatorHubUI.tsx');
const service = read('app/educatorHub/educatorHubService.ts');
const trainerHome = read('app/educatorHub/TraineeReviewsHomeCard.tsx');
const sumForm = read('app/EducatorSummativeScreen.tsx');
const sumDash = read('app/EducatorTrainingDashboardScreen.tsx');
const sumBackendSource = read('functions/educatorSummative.js');
const spotBackendSource = read('functions/educatorHub.js');

check('Spot workflow counter transitions are exact and non-negative', () => {
  let state = spotBackend.nextSpotWorkflowCounterState({}, '', spotBackend.SPOT_STATUS.PENDING_TRAINEE);
  assert.deepEqual(state, { workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0 });
  state = spotBackend.nextSpotWorkflowCounterState(state, spotBackend.SPOT_STATUS.PENDING_TRAINEE, spotBackend.SPOT_STATUS.PENDING_FINAL);
  assert.deepEqual(state, { workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 1, finalizedCount: 0 });
  state = spotBackend.nextSpotWorkflowCounterState(state, spotBackend.SPOT_STATUS.PENDING_FINAL, spotBackend.SPOT_STATUS.FINALIZED);
  assert.deepEqual(state, { workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, finalizedCount: 1 });
});

check('Spot v2 parent summary is updated in submit, trainee response and final approval transactions', () => {
  assert.match(spotBackendSource, /nextSpotWorkflowCounterState\(current, '', SPOT_STATUS\.PENDING_TRAINEE\)/);
  assert.match(spotBackendSource, /nextSpotWorkflowCounterState\(parent, SPOT_STATUS\.PENDING_TRAINEE, SPOT_STATUS\.PENDING_FINAL\)/);
  assert.match(spotBackendSource, /nextSpotWorkflowCounterState\(parent, SPOT_STATUS\.PENDING_FINAL, SPOT_STATUS\.FINALIZED\)/);
  assert.match(spotBackendSource, /latestSpotCheckStatus/);
});

check('Spot progress dashboard is one bounded parent-summary read and expand-only history', () => {
  assert.match(spotBackendSource, /SPOT_PROGRESS_LIMIT = 80/);
  assert.match(spotBackendSource, /orderBy\('latestSpotCheckUpdatedAtMs', 'desc'\)\.limit\(SPOT_PROGRESS_LIMIT\)/);
  assert.match(hub, /loadSpotCheckProgress\(\)/);
  assert.match(hub, /toggleProgressTrainee/);
  assert.match(hub, /loadEducatorHubHistory\(directoryId\)/);
  assert.doesNotMatch(hub, /progressTrainees\.map[\s\S]{0,1200}loadEducatorHubHistory/);
});

check('Clinical Activity never renders a fake percentage without a denominator', () => {
  assert.match(spot, /const workloadPercent = total > 0 \?[^:]+: null/);
  assert.match(spot, /workloadPercent !== null \?/);
  assert.doesNotMatch(spot, /CLINICAL SNAPSHOT/);
  assert.match(spotUi, /const percent = hasDenominator \?[^:]+: null/);
});

check('Clinical, training and activity context are separated in Spot and Summative', () => {
  for (const source of [spot, sumForm]) {
    assert.match(source, /Clinical (?:context|Context|Activity)|CLINICAL (?:CONTEXT|ACTIVITY)/);
    assert.match(source, /Training Context|TRAINING CONTEXT/);
    assert.match(source, /Clinical Activity|CLINICAL ACTIVITY/);
  }
  assert.doesNotMatch(sumForm, /ROSTER-DERIVED|AUTO MATCHED|On-duty list \+ staff search/);
});

check('Education Operations is lazy and no longer mounted unconditionally on Hub landing', () => {
  assert.match(hub, /operationsOpen \? <EducatorHubEducationWorkspace/);
  assert.match(hub, /Education Operations/);
  assert.match(hub, /Clinical Assessments/);
});

check('Spot Check Center is a root stack destination with workflow tabs', () => {
  assert.match(app, /name="EducatorSpotCheckCenter" component=\{EducatorHubScreen\}/);
  assert.match(hub, /mode === 'spotCheck'/);
  assert.match(hub, /New Spot Check/);
  assert.match(hub, /Spot Check Progress/);
});

check('Trainer Review Home resolves discoverability with one bounded server availability read', () => {
  assert.match(service, /loadTraineeReviewHomeAvailability/);
  assert.match(service, /TRAINEE_REVIEW_HOME_CACHE_MS = 60 \* 1000/);
  assert.match(trainerHome, /loadTraineeReviewHomeAvailability/);
  assert.match(spotBackendSource, /where\('expiresAtMs', '>=', Date\.now\(\)\).*limit\(1\)/);
  assert.doesNotMatch(trainerHome, /firebase\/firestore/);
});

check('Trainer Summative review resolves the canonical collection', () => {
  assert.match(spotBackendSource, /collection\('summativeEvaluations'\)\.doc\(projection\.sourceId\)/);
  assert.doesNotMatch(spotBackendSource, /collection\('evaluations'\)\.doc\(projection\.sourceId\)/);
});

check('Summative dashboard is workflow-first and performance is secondary', () => {
  assert.match(sumBackendSource, /orderBy\('latestEvaluationUpdatedAtMs', 'desc'\)/);
  assert.match(sumBackendSource, /\.filter\(\(item\) => item\.totalEvaluations > 0\)/);
  assert.match(sumBackendSource, /performanceByKey/);
  assert.match(sumDash, /SUMMATIVE PROGRESS/);
  assert.match(sumDash, /PERFORMANCE INSIGHTS/);
  assert.match(sumDash, /item\.performance/);
  assert.doesNotMatch(sumDash, /RANKING|RankingRow|podium-outline/);
  assert.equal(typeof sumBackend.workflowDashboardDto, 'function');
});


check('Spot progress backfill aggregates existing workflow v2 records deterministically', () => {
  const name = 'projects/p/databases/(default)/documents/educatorHub/spotChecks/trainees/t_abc';
  const doc = (id, status, updatedAtMs, dateKey) => ({ name: `${name}/spotChecks/${id}`, fields: { workflowVersion: { integerValue: '2' }, status: { stringValue: status }, updatedAtMs: { integerValue: String(updatedAtMs) }, dateKey: { stringValue: dateKey } } });
  const row = backfill.aggregate([
    doc('sc_1', 'pending_trainee_review', 100, '2026-09-01'),
    doc('sc_2', 'pending_final_approval', 200, '2026-09-02'),
    doc('sc_3', 'finalized', 300, '2026-09-03'),
  ], name);
  assert.deepEqual({ total: row.workflowV2SpotCheckCount, trainee: row.pendingTraineeReviewCount, approval: row.pendingFinalApprovalCount, finalized: row.finalizedCount, latest: row.latestSpotCheckId }, { total: 3, trainee: 1, approval: 1, finalized: 1, latest: 'sc_3' });
  const write = backfill.writeFor(row, '2026-09-10T06:00:00.000000Z');
  assert.equal(write.currentDocument.updateTime, '2026-09-10T06:00:00.000000Z');
  assert.equal(write.currentDocument.exists, undefined);
});

check('No new client listeners, polling or direct Firestore writes were introduced', () => {
  const client = [hub, spot, spotUi, service, trainerHome, sumForm, sumDash].join('\n');
  assert.doesNotMatch(client, /onSnapshot|setInterval\(|AppState\.addEventListener|setDoc\(|updateDoc\(|addDoc\(|deleteDoc\(/);
});

check('No rules, indexes or package edits are required by this architecture', () => {
  const projectPackage = JSON.parse(read('package.json'));
  assert.ok(projectPackage.dependencies);
  assert.doesNotMatch(spotBackendSource + sumBackendSource, /firestore\.indexes|firestore\.rules/);
});

console.log(`EDUCATOR HUB PROGRESS ARCHITECTURE v1.4.0 SMOKE: ${passed} checks passed`);
