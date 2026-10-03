'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = process.env.DUTYSYNC_SUMMATIVE_BUILD_ROOT || path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
let n = 0;
function check(name, fn) { fn(); n += 1; console.log(`PASS ${name}`); }
const contract = require(path.join(root, 'functions', 'notificationContract.js'));
const hub = read('functions/educatorHub.js');
const sum = read('functions/educatorSummative.js');
const guard = read('app/viewAs/guardedFunctions.ts');
const home = read('app/HomeScreen.tsx');
const list = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const details = read('app/educatorHub/TraineeReviewDetailsView.tsx');
const service = read('app/educatorHub/educatorHubService.ts');
check('Educator Hub notifications reuse the known management type while explicit Alerts routing stays isolated', () => {
  assert.equal(contract.normalizeNotificationType('management'), 'management');
  assert.equal(contract.allowedTargetRoute('management', 'Alerts'), 'Alerts');
  assert.equal(contract.allowedTargetRoute('management', 'EmployeeManagement'), 'EmployeeManagement');
  assert.equal(contract.allowedTargetRoute('management', 'UnexpectedRoute'), 'EmployeeManagement');
  const fields = contract.buildCanonicalNotificationFields({
    type: 'management', recipientEmployeeId: '8994', entityType: 'summative_evaluation', entityId: 'sum_1', targetRoute: 'Alerts',
    data: { relatedId: 'sum_1', shouldPush: true },
  });
  assert.equal(fields.type, 'management');
  assert.equal(fields.targetRoute, 'Alerts');
  assert.equal(fields.entityType, 'summative_evaluation');
  assert.equal(fields.entityId, 'sum_1');
  assert.equal(fields.shouldPush, true);
});
check('Summative trainee response notifies educator and trainee with deterministic distinct keys', () => {
  assert.match(sum, /summative:\$\{id\}:trainee:\$\{decision\}:round:\$\{notificationRound\}:educator/);
  assert.match(sum, /summative:\$\{id\}:trainee:\$\{decision\}:round:\$\{notificationRound\}:trainee/);
  assert.match(sum, /Promise\.all\(\[/);
  assert.match(sum, /recipientEmployeeId: evaluatorEmployeeId/);
  assert.match(sum, /recipientEmployeeId: actor\.employeeId/);
});
check('Spot Check notifications cover submit, trainee response and final approval', () => {
  for (const token of ['spot:${spotCheckId}:submitted', 'spot:${id}:trainee_response:educator', 'spot:${id}:trainee_response:trainee', 'spot:${spotCheckId}:finalized:trainee']) assert.ok(hub.includes(token), token);
  assert.match(hub, /type: 'management'/);
  assert.match(hub, /targetRoute: 'Alerts'/);
});
check('Trainer employee View As is read-only end-to-end', () => {
  for (const action of ['trainer_reviews_home','trainer_reviews_list','trainer_review_details','trainer_review_history']) { assert.ok(hub.includes(`'${action}'`)); assert.ok(guard.includes(`'${action}'`)); }
  const clientSet = guard.match(/const EDUCATOR_HUB_VIEW_AS_READ_ACTIONS = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(clientSet);
  assert.ok(!clientSet[1].includes('trainer_review_view'));
  assert.match(home, /\(!session\.isViewAsActive \|\| isViewAsEmployeePreview\(\)\)/);
  assert.match(list, /session\.isViewAsActive && !viewAsPreview/);
  assert.match(details, /!viewAsPreview && value/);
});
check('Trainer read caches are View-As scoped', () => {
  assert.match(service, /function traineeReviewScopeKey/);
  assert.match(service, /viewAsCacheSuffix\(\)/);
  assert.match(service, /trainer_reviews_list:\$\{scope\}/);
  assert.match(service, /trainer_review_details:\$\{trainerReviewId\}\$\{viewAsCacheSuffix\(\)\}/);
  assert.match(service, /trainer_review_history:\$\{scope\}/);
  assert.match(service, /persistTraineeReviewHomeUntil\(identity, normalized\.hasReviews/);
  assert.doesNotMatch(service, /persistTraineeReviewHomeUntil\(key, normalized\.hasReviews/);
});
check('No Hub client listener, polling or direct Firestore write was added', () => {
  const client = [guard, list, details, service].join('\n');
  assert.doesNotMatch(client, /onSnapshot|setInterval\(|AppState\.addEventListener/);
  assert.doesNotMatch(service, /firebase\/firestore/);
});
console.log(`EDUCATOR HUB NOTIFICATIONS + TRAINER VIEW AS v1.5.0 SMOKE: ${n} checks passed`);
