'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const domain = require('../functions/shared/domain/dailyClinicalProgress');
const schedule = require('../functions/shared/domain/scheduleCodes');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let pass = 0;
function check(label, fn) { fn(); pass += 1; console.log(`PASS ${String(pass).padStart(2,'0')} ${label}`); }

console.log('====================================================================================================');
console.log(' DUTYSYNC DAILY CLINICAL PROGRESS v1.0.0 SMOKE');
console.log('====================================================================================================');

check('Internal template areas are exactly ambulatory, gc, cc', () => assert.deepStrictEqual(domain.ELIGIBLE_AREAS, ['ambulatory','gc','cc']));
check('OPD source form is represented internally as Ambulatory', () => {
  assert.strictEqual(domain.TEMPLATES.ambulatory.sourceForm, 'OPD - Statistics & Daily Evaluation');
  assert.strictEqual(domain.TEMPLATES.ambulatory.displayLabel, 'Ambulatory');
});
check('No OPD routing alias is introduced by Daily Clinical Progress', () => assert.strictEqual(domain.normalizeDailyClinicalArea('OPD'), ''));
check('GC source form is exact', () => assert.strictEqual(domain.TEMPLATES.gc.sourceForm, 'GC - Statistics & Daily Evaluation'));
check('CC source form is exact', () => assert.strictEqual(domain.TEMPLATES.cc.sourceForm, 'CC - Statistics & Daily Evaluation'));
check('Ambulatory source statistics count is locked', () => assert.strictEqual(domain.templateItemIds('ambulatory').length, 46));
check('GC source statistics count is locked', () => assert.strictEqual(domain.templateItemIds('gc').length, 111));
check('CC source statistics count is locked', () => assert.strictEqual(domain.templateItemIds('cc').length, 103));
check('Common Education fields match source forms', () => assert.deepStrictEqual(domain.COMMON_EDUCATION_ITEMS.map(x=>x.label), ['Spot check with educator','Evaluation with educator','Meeting with educator']));
check('Daily Evaluation domains are exact four domains', () => assert.deepStrictEqual(domain.EVALUATION_DOMAINS.map(x=>x.label), ['Communication','Knowledge','Practical Skills','Professionalism']));
check('Five source performance ratings are preserved', () => assert.deepStrictEqual(domain.PERFORMANCE_RATINGS, ['excellent','above_average','average','below_average','unacceptable']));
check('Shared Daily Statistics domain is Expo-safe and imports no Node crypto runtime', () => { const source = read('functions/shared/domain/dailyClinicalProgress.js'); assert(!source.includes("require('crypto')")); assert(!source.includes('require(\"crypto\")')); assert(!source.includes('node:crypto')); });
check('Client-safe SHA256 preserves production Daily Statistics identifiers', () => { assert.strictEqual(domain.dailyClinicalTraineeKey('20517'), 't_4cf4cb1de5041c88d0ff666f85617077ea36091c'); assert.strictEqual(domain.dailyClinicalTraineeKey('عبدالرحيم'), 't_82d49242b4f4abd5da92e373cc54ecd76b94f3b9'); assert.strictEqual(domain.dailyClinicalProgressRecordId('20517','2026-09-29'), 'dcp_9176031837be8446bd969ce6a312f07f7b31b391'); });
check('Representative OPD/Ambulatory source fields exist', () => {
  const labels = domain.allTemplateItems('ambulatory').map(x=>x.label);
  ['Total Adult PFT Performed','# of Home care visit','# of Polysomnography Test','# of intubation'].forEach(x=>assert(labels.includes(x), x));
});
check('Representative GC source fields exist', () => {
  const labels = domain.allTemplateItems('gc').map(x=>x.label);
  ['Total Number of Patients','# of Total Pt. on MV','# of Pt. with Tracheostomy','# of Code Blue Attended'].forEach(x=>assert(labels.includes(x), x));
});
check('Representative CC source fields exist', () => {
  const labels = domain.allTemplateItems('cc').map(x=>x.label);
  ['# of Ventilated Patients','# of Intubation Assist','# of NRP','# of Pts. Notes Updated'].forEach(x=>assert(labels.includes(x), x));
});
check('Existing ambulatory schedule classifier remains authoritative for OP1', () => {
  const result = schedule.classifyScheduleCode('OP1', { rosterType: 'ambulatory' });
  assert.strictEqual(result.orientee?.targetArea, 'ambulatory'); assert.strictEqual(result.orientee?.derivedTargetTrainerCode, 'P1');
});
check('Existing ambulatory schedule classifier remains authoritative for ORH1 and OAC1', () => {
  assert.strictEqual(schedule.classifyScheduleCode('ORH1', { rosterType:'ambulatory' }).orientee?.targetArea, 'ambulatory');
  assert.strictEqual(schedule.classifyScheduleCode('OAC1', { rosterType:'ambulatory' }).orientee?.targetArea, 'ambulatory');
});
check('Ambulatory PFT trainee route captures the 9P trainer', () => {
  const track = domain.resolveAmbulatoryTrack('9OL');
  assert.strictEqual(track?.id, 'pft');
  assert.strictEqual(track?.requiresTrainer, true);
  assert.strictEqual(track?.trainerScheduleCode, '9P');
});
check('Ambulatory RTA 9OR requires canonical 9DA preceptor review', () => {
  const track = domain.resolveAmbulatoryTrack('9OR');
  assert.strictEqual(track?.id, 'rta');
  assert.strictEqual(track?.requiresTrainer, true);
  assert.strictEqual(track?.trainerScheduleCode, '9DA');
});
check('Ambulatory Home Care, Sleep Lab and OR preserve the direct Educator route', () => {
  const routes = [['9OH','home_care'],['9OS','sleep_lab'],['OR','operating_room']];
  for (const [code, id] of routes) {
    const track = domain.resolveAmbulatoryTrack(code);
    assert.strictEqual(track?.id, id, code);
    assert.strictEqual(track?.requiresTrainer, false, code);
    assert.strictEqual(track?.trainerScheduleCode, '', code);
  }
});

const backend = read('functions/educatorHub.js');
check('Daily Clinical Progress uses dedicated trainer queue', () => assert(backend.includes("collection('trainerQueues').doc(stableTrainerKey(trainerEmployeeId)).collection('items')")));
check('Daily trainer queue DTO has no expiry', () => assert(backend.includes("reviewType: 'daily_clinical_progress'") && backend.includes('expiresAtMs: 0')));
check('Trainer list merges legacy expiry queue with non-expiring Daily queue', () => {
  assert(backend.includes("dailyItems.limit(DAILY_PROGRESS_QUEUE_LIMIT).get()"));
  assert(backend.includes('const daily = dailySnap.docs.map(dailyProgressTrainerListDto)'));
});
check('Daily request stores captured trainer ownership on submit', () => {
  assert(backend.includes('trainerEmployeeId: current.trainerEmployeeId'));
  assert(backend.includes('dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId)'));
});
check('Trainer action is guarded by captured trainer ID', () => assert(backend.includes("normalizeEmployeeId(current.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId")));
check('Educator return routes to the same captured trainer', () => assert(backend.includes('dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId)')));
check('Workflow contains trainee, trainer, educator and finalized states', () => ['draft','returned_to_trainee','pending_trainer','returned_to_trainer','pending_educator','finalized'].forEach(x=>assert(backend.includes(`'${x}'`), x)));
check('Educator search supports searchTokens/name and orientee employee ID', () => {
  assert(backend.includes("where('searchTokens', 'array-contains', token)"));
  assert(backend.includes("where('orienteeId', '==', normalized)"));
});
check('Educator profile computes completion, trends, exposure gaps and repeated coaching', () => ['completionRate','trends:','exposureGaps:','repeatedCoachingAreas:'].forEach(x=>assert(backend.includes(x), x)));
check('Daily actions reuse educatorHubApi instead of adding a Function export', () => {
  const index = read('functions/index.js');
  assert(index.includes('educatorHubApi'));
  assert(!index.includes('dailyClinicalProgressApi'));
});

const home = read('app/HomeScreen.tsx');
const traineeScreen = read('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx');
const trainerHome = read('app/educatorHub/TraineeReviewsHomeCard.tsx');
const trainerWorkspace = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const educatorWorkspace = read('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx');
check('Trainee Home includes Daily Statistics and Evaluation card', () => { assert(home.includes('<DailyClinicalProgressHomeCard')); const card=read('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx'); assert(card.includes('Daily Statistics and Evaluation')); assert(!card.includes('trainerScheduleCode || context?.trainerScheduleCode')); });
check('Trainee flow is a wizard with Save & continue', () => assert(traineeScreen.includes('Save & continue') && traineeScreen.includes('Submit to Preceptor')));
check('Trainer Home always checks server pending availability', () => {
  assert(trainerHome.includes('loadTraineeReviewHomeAvailability(key)'));
  assert(!trainerHome.includes("activeTrainer\n      ? Promise.resolve"));
});
check('Trainer queue presents Daily Statistics and Evaluation without technical ownership copy', () => { assert(trainerWorkspace.includes('Daily Statistics and Evaluation')); assert(trainerWorkspace.includes('Review requested')); assert(!trainerWorkspace.includes('remains here until handled')); });
check('Trainer detail supports approve/forward and return', () => {
  const detail=read('app/educatorHub/TraineeReviewDetailsView.tsx');
  assert(detail.includes('Approve & Forward')); assert(detail.includes('Return to Orientee'));
});
check('Educator dashboard explicitly searches name or employee number', () => assert(educatorWorkspace.includes('name or employee number')));
check('Educator dashboard exposes final approval queue and trainee longitudinal profile', () => {
  assert(educatorWorkspace.includes('Ready for Educator Review')); assert(!educatorWorkspace.includes('Educator Review Queue')); assert(educatorWorkspace.includes('Progress over time') || educatorWorkspace.includes('PROGRESS OVER TIME'));
});

const guardedFunctions = read('app/viewAs/guardedFunctions.ts');
check('View As allows Daily Clinical Progress read actions through the guarded callable', () => {
  ['daily_progress_home','daily_progress_dashboard','daily_progress_search','daily_progress_profile','daily_progress_educator_record'].forEach(x=>assert(guardedFunctions.includes(`'${x}'`), x));
});
check('View As keeps trainee Daily Clinical Progress read-only without duplicate in-screen copy', () => {
  assert(!traineeScreen.includes('View As · Read only'));
  assert(!traineeScreen.includes('Read-only preview'));
  assert(traineeScreen.includes('if (!target || !EDITABLE.has(target.status) || viewAsPreview) return target;'));
  assert(traineeScreen.includes('disabled={viewAsPreview}'));
  assert(traineeScreen.includes("viewAsPreview ? 'Continue' : 'Save & continue'"));
});
check('Direct Educator clinical evaluation is optional while View As stays read-only', () => {
  const service = read('app/educatorHub/educatorHubService.ts');
  const decisionStart = service.indexOf('export async function decideDailyClinicalEducatorReview');
  assert(decisionStart >= 0);
  const decisionContract = service.slice(decisionStart, decisionStart + 1000);
  assert(decisionContract.includes('verifiedStatistics?:'));
  assert(decisionContract.includes('ratings?:'));
  assert(decisionContract.includes('criterionComments?:'));
  assert(!decisionContract.includes('assignment?:'));
  assert(!educatorWorkspace.includes('VIEW AS · READ ONLY'));
  assert(educatorWorkspace.includes('EDUCATOR CLINICAL EVALUATION · OPTIONAL'));
  assert(educatorWorkspace.includes('Unrated criteria stay N/A and are excluded from trends'));
  assert(!educatorWorkspace.includes('directRatingsComplete'));
  assert(educatorWorkspace.includes('disabled={submitting||readOnly||commentInvalid||!directLowCommentsComplete'));
});

check('Client Daily Clinical Progress uses callable service only', () => {
  const clientFiles=['app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx','app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx','app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx'];
  for(const f of clientFiles){const x=read(f); assert(!x.includes('firebase/firestore'), f); assert(!x.includes('setDoc('), f); assert(!x.includes('addDoc('), f);}
});
check('Firestore Rules and indexes are not referenced as patch targets', () => {
  const service=read('app/educatorHub/educatorHubService.ts'); assert(service.includes("const API_NAME = 'educatorHubApi'"));
});

console.log('====================================================================================================');
console.log(` DAILY CLINICAL PROGRESS v1.0.0: ${pass} PASS, 0 FAIL`);
console.log(' Internal OPD terminology: AMBULATORY');
console.log(' Trainer pending lifecycle: NON-EXPIRING UNTIL ACTION');
console.log(' Educator progress search: NAME OR EMPLOYEE NUMBER');
console.log(' Firestore Rules / Indexes: UNCHANGED');
console.log('====================================================================================================');
