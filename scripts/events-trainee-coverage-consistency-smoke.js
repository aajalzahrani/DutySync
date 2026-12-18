"use strict";

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  buildEventTraineeCoverageNotificationPlan,
  coverageRowsFingerprint,
} = require('../functions/eventTraineeCoverageNotifications');

const statuses = new Set(['pending_operation_review','approved_schedule_pending_update','operation_closed']);
const row = (displacedTrainerEmployeeId = '100', replacementTrainerEmployeeId = '200') => ({
  itemKey: '2026-11-12|cc|day|O1|900',
  orienteeKey: '2026-11-12|cc|day|O1|900', date: '2026-11-12',
  traineeEmployeeId: '900', traineeName: 'Test Orientee',
  displacedTrainerEmployeeId, replacementTrainerEmployeeId,
  replacementTrainerName: `Test Replacement ${replacementTrainerEmployeeId}`,
  coverageDocumentId: '2026-11-12_test_coverage',
});
const record = (revision, rows, status='pending_operation_review') => ({
  status, operationalRevision:revision, scheduleImpactStatus:'active',
  traineeCoverageAssignments: rows,
});
const plan = (before, after) => buildEventTraineeCoverageNotificationPlan({
  eventId:'event-fixture', before, after, activeStatuses:statuses,
});
const concise = (arr) => arr.map(({recipientEmployeeId,action}) => `${recipientEmployeeId}:${action}`).sort();
const create = plan(null, record(1,[row()]));
assert.deepEqual(concise(create), ['100:displaced','200:assigned','900:assigned']);
assert.equal(new Set(create.map((x)=>x.eventKey)).size, 3);
assert.deepEqual(plan(record(1,[row()]),record(2,[row()])), []);
const replaced = plan(record(1,[row()]),record(2,[row('100','300')]));
assert.deepEqual(concise(replaced), ['200:released','300:assigned','900:assigned']);
const reassignedSource = plan(record(1,[row()]),record(2,[row('101','200')]));
assert.deepEqual(concise(reassignedSource), ['100:restored','101:displaced']);
assert.notEqual(coverageRowsFingerprint(record(1,[row()]),statuses),
  coverageRowsFingerprint(record(2,[row('101','200')]),statuses));
const cancelled = plan(record(1,[row()]),record(2,[row()],'cancelled'));
assert.deepEqual(concise(cancelled), ['100:restored','200:released','900:cancelled']);
const missingHistorical = plan(null,record(1,[row('','200')]));
assert.deepEqual(concise(missingHistorical),['200:assigned','900:assigned']);
const duplicate = plan(null,record(1,[row(),row()]));
assert.deepEqual(concise(duplicate),['100:displaced','200:assigned','900:assigned']);
for(const item of [...create,...replaced,...reassignedSource,...cancelled]) {
  assert.equal(item.eventKey.startsWith('event_trainee_coverage:'),true);
  assert.ok(item.recipientEmployeeId && item.title && item.body);
}

const workspace = fs.readFileSync(path.join(__dirname,'../app/educatorHub/EducationTrainerWorkspace.tsx'),'utf8');
const eventScreen = fs.readFileSync(path.join(__dirname,'../app/EventsScreen.tsx'),'utf8');
const dashboard = fs.readFileSync(path.join(__dirname,'../app/OperationsDashboardScreen.tsx'),'utf8');
assert.ok(workspace.includes("source: 'education_hub_quick_code_change'"));
assert.ok(workspace.includes('getEducationTileMatchingShift(selected)'));
assert.ok(!workspace.includes('getEducationTileDefaultShift('));
assert.ok(workspace.includes("navigateAfterWorkspaceDismiss('EventsTab'"));
assert.ok(workspace.includes('newShiftCode,') && workspace.includes('originalArea,'));
assert.ok(!workspace.includes('createOperationalShiftEvent('), 'Educator Hub must not directly mutate staff Events');
assert.ok(eventScreen.includes("if (prefillEventType === 'code_change') setNewShiftCode"));
assert.ok(eventScreen.includes('traineeCoveragePlan: traineeCoverageItems.map'));
assert.ok(eventScreen.includes('previewOperationalTraineeCoverage('));
assert.ok(eventScreen.includes('prefill.newShiftCode ||'));
assert.ok(dashboard.includes('function continueQuickCodeChangeInEvents()'), 'Dashboard must route code changes through Events');
assert.ok(dashboard.includes("source: 'dashboard_quick_code_change'"));
assert.ok(dashboard.includes("actingSupervisorAccess ? 'Events' : 'EventsTab'"));
assert.ok(!dashboard.includes('createOperationalShiftEvent('), 'Dashboard must not bypass orientee coverage selection');
console.log('PASS Events integrated client routing and trainer-coverage notification transitions: 8 cases');
