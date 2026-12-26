'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  dueLifecycleTransition,
  eventLifecycleSchedule,
} = require('../functions/shiftEventMutation');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let checks = 0;
const equal = (a, b, message) => { assert.equal(a, b, message); checks += 1; };
const ok = (value, message) => { assert.ok(value, message); checks += 1; };

function event(overrides = {}) {
  return {
    id: 'event-1',
    employeeId: '1001',
    employeeName: 'Employee',
    eventType: 'sick_leave',
    startDate: '2026-09-14',
    endDate: '2026-09-14',
    shift: 'day',
    status: 'approved_schedule_pending_update',
    operationalRevision: 1,
    ...overrides,
  };
}

const codeDay = eventLifecycleSchedule(event({ eventType: 'code_change', shift: 'day' }));
equal(codeDay.lifecycleDueAt, '2026-09-14T16:00:00.000Z', 'Day Code Change auto-close is scheduled for 19:00 Riyadh');
equal(codeDay.lifecycleStage, 'auto_close_scheduled', 'Day Code Change has explicit scheduled lifecycle stage');

const codeNight = eventLifecycleSchedule(event({ eventType: 'code_change', shift: 'night' }));
equal(codeNight.lifecycleDueAt, '2026-09-15T04:00:00.000Z', 'Night Code Change auto-close is scheduled for 07:00 Riyadh next day');

const sick = eventLifecycleSchedule(event({ eventType: 'sick_leave', endDate: '2026-09-14' }));
equal(sick.followUpDueDate, '2026-09-28', 'Leave follow-up retains the existing 14-day policy');
equal(sick.lifecycleDueAt, '2026-09-28T07:00:00.000Z', 'Leave follow-up is due at 10:00 Riyadh on the existing due date');

const absence = eventLifecycleSchedule(event({ eventType: 'absence', status: 'approved_schedule_pending_update', endDate: '2026-09-20' }));
equal(absence.followUpDueDate, '2026-10-04', 'Absence uses the same source-backed 14-day follow-up policy');

const awaitingManager = eventLifecycleSchedule(event({ eventType: 'annual_leave', status: 'pending_line_manager_approval' }));
equal(awaitingManager.lifecycleDueAt, null, 'Leave does not schedule follow-up before Line Manager approval');
equal(awaitingManager.lifecycleStage, 'waiting', 'Pending approval remains waiting rather than silently progressing');

const managerApproved = eventLifecycleSchedule(event({ eventType: 'annual_leave', status: 'line_manager_approved' }));
ok(!!managerApproved.lifecycleDueAt, 'Line Manager-approved Leave schedules follow-up');

const codeTransition = dueLifecycleTransition(event({
  eventType: 'code_change',
  shift: 'day',
  lifecycleDueAt: '2026-09-14T16:00:00.000Z',
}), '2026-09-14T16:10:00.000Z');
equal(codeTransition.kind, 'code_change_closed', 'Due Code Change receives deterministic system closure');
equal(codeTransition.patch.status, 'operation_closed', 'Code Change closure uses the existing operation_closed status');
equal(codeTransition.patch.lastAutomatedByName, 'DutySync', 'Automatic closure is visibly attributed to DutySync');
equal(codeTransition.patch.lastAutomatedReason, 'Operational shift ended', 'Automatic closure persists a human-readable reason');

const followTransition = dueLifecycleTransition(event({
  eventType: 'sick_leave',
  lifecycleDueAt: '2026-09-28T07:00:00.000Z',
}), '2026-09-28T07:10:00.000Z');
equal(followTransition.kind, 'follow_up_due', 'Due Leave transitions only to visible follow-up due');
equal(followTransition.patch.status, 'schedule_updated_pending_line_manager_followup', 'Leave does not auto-complete human follow-up');
equal(followTransition.patch.followUpStatus, 'due', 'Follow-up status is explicit');
equal(followTransition.patch.lastAutomatedByName, 'DutySync', 'Follow-up due action is visibly attributed to DutySync');

const notDue = dueLifecycleTransition(event({ lifecycleDueAt: '2026-10-01T07:00:00.000Z' }), '2026-09-30T07:00:00.000Z');
equal(notDue, null, 'Future lifecycle action is not executed early');

const stale = dueLifecycleTransition(event({
  eventType: 'sick_leave',
  status: 'pending_line_manager_approval',
  lifecycleDueAt: '2026-09-14T07:00:00.000Z',
}), '2026-09-14T08:00:00.000Z');
equal(stale.kind, 'stale_due', 'Stale lifecycle marker is cleared without inventing a workflow transition');
equal(stale.patch.lifecycleDueAt, null, 'Stale lifecycle marker is removed');

const shiftMutation = read('functions/shiftEventMutation.js');
const index = read('functions/index.js');
const screen = read('app/EventsScreen.tsx');
const modal = read('app/events/components/EventDetailsModal.tsx');
const ios = read('app/events/components/IosEventDetailsScreen.tsx');
const detail = read('app/events/components/EventDetailExperience.tsx');
const workflow = read('app/events/eventWorkflow.ts');
const dataSource = read('app/events/eventDataSource.ts');
const routeStore = read('app/events/eventDetailsRouteStore.ts');

ok(index.includes('.schedule("10 7,10,19 * * *")') && index.includes('processDueEventLifecycle'), 'existing scheduled Event function performs bounded lifecycle sweeps at operational checkpoints');
ok(!index.includes('dailyEventFollowUpReminders disabled for Events workflow.'), 'Wave 2 no longer leaves the existing lifecycle scheduler disabled');
ok(/\.where\(['"]lifecycleDueAt['"],\s*['"]<=['"],\s*nowIso\)/.test(shiftMutation)
  && /\.orderBy\(['"]lifecycleDueAt['"],\s*['"]asc['"]\)/.test(shiftMutation)
  && shiftMutation.includes('startAfter(cursor)') && shiftMutation.includes('maxScanned = 2500'),
  'lifecycle scheduler uses bounded, ordered due-field pages instead of client polling');
ok(!shiftMutation.includes('setInterval(') && !shiftMutation.includes('setTimeout('), 'Wave 2 adds no polling timers');
ok(!screen.includes('onSnapshot(') && !dataSource.includes('onSnapshot('), 'Wave 2 adds no Event client listener');
ok(shiftMutation.includes('action === "follow_up_complete"'), 'follow-up completion uses the existing Event mutation callable');
ok(dataSource.includes('completeEventFollowUpTransaction') && routeStore.includes('runEventDetailsRouteFollowUp'), 'follow-up action stays on the existing Event route/data path');
ok(workflow.includes('isEventOperationsRole(role)') && workflow.includes('schedule_updated_pending_line_manager_followup')
  && shiftMutation.includes('if (!EVENT_OPERATIONS_ROLES.has(role) || (!completingHrFollowUp && !completingAttendanceClosure))'),
  'current client and server grant follow-up only to Owner/Operation in the explicit due state');
ok(screen.includes('!session.isViewAsActive') && screen.includes('canCompleteEventFollowUp'), 'View As keeps the new mutation action read-only');
ok(modal.includes('Complete follow-up') && ios.includes('Complete follow-up'), 'follow-up action is concise and available on both detail presentations');
ok(detail.includes('label="Follow-up ready"') && detail.includes('label="Completed"') && detail.includes("DutySync"), 'automatic lifecycle activity is visible to the end user');
ok(index.includes('reason === "follow_up"') && index.includes('getLineManagerIdForEvent'), 'follow-up due is routed to the current Line Manager');
ok(index.includes('lifecycleAction: "follow_up_due"'), 'follow-up notification records its lifecycle reason');
ok(!shiftMutation.includes('collection("eventLifecycle') && !shiftMutation.includes("collection('eventLifecycle"), 'Wave 2 creates no new lifecycle collection');

console.log(`events-automation-wave2-smoke: ${checks} assertions passed`);
