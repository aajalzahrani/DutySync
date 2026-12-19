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
const equal = (actual, expected, message) => { assert.equal(actual, expected, message); checks += 1; };
const ok = (value, message) => { assert.ok(value, message); checks += 1; };

function event(overrides = {}) {
  return {
    id: 'wave3-event',
    employeeId: '1001',
    employeeName: 'Employee',
    eventType: 'early_leave',
    startDate: '2026-09-14',
    endDate: '2026-09-14',
    shift: 'day',
    status: 'approved_schedule_pending_update',
    operationalRevision: 1,
    ...overrides,
  };
}

const earlyDay = eventLifecycleSchedule(event());
equal(earlyDay.lifecycleDueAt, '2026-09-14T16:00:00.000Z', 'Early Leave waits until 19:00 Riyadh Day shift end');
equal(earlyDay.lifecycleStage, 'line_manager_closure_scheduled', 'Early Leave records explicit closure scheduling');

const lateNight = eventLifecycleSchedule(event({ eventType: 'late_coming', shift: 'night' }));
equal(lateNight.lifecycleDueAt, '2026-09-15T04:00:00.000Z', 'Late Coming waits until 07:00 Riyadh next-day Night shift end');
equal(lateNight.lifecycleStage, 'line_manager_closure_scheduled', 'Late Coming uses the same shift-end closure contract');

const dueEarly = dueLifecycleTransition(event({ lifecycleDueAt: earlyDay.lifecycleDueAt }), '2026-09-14T16:10:00.000Z');
equal(dueEarly.kind, 'line_manager_closure_due', 'Due Early Leave becomes a visible Line Manager closure task');
equal(dueEarly.patch.status, 'schedule_updated_pending_line_manager_closure', 'Wave 3 uses the existing Line Manager closure status');
equal(dueEarly.patch.lastAutomatedByName, 'DutySync', 'System transition is visibly attributed to DutySync');
equal(dueEarly.patch.lastAutomatedReason, 'Operational shift ended', 'System transition stores the shift-end reason');

const waitingClosure = eventLifecycleSchedule(event({ status: 'schedule_updated_pending_line_manager_closure' }));
equal(waitingClosure.lifecycleDueAt, null, 'Closure-ready attendance Event does not requeue itself');
equal(waitingClosure.lifecycleStage, 'line_manager_closure_due', 'Closure-ready attendance Event remains explicitly due');

const closed = eventLifecycleSchedule(event({ status: 'line_manager_closed' }));
equal(closed.lifecycleDueAt, null, 'Human-closed attendance Event is terminal');
equal(closed.lifecycleStage, 'complete', 'Human-closed attendance Event is complete');

const shiftMutation = read('functions/shiftEventMutation.js');
const index = read('functions/index.js');
const workflow = read('app/events/eventWorkflow.ts');
const queryPagination = read('app/events/eventQueryPagination.ts');
const eventStatus = read('app/events/eventStatus.ts');
const detail = read('app/events/components/EventDetailExperience.tsx');
const modal = read('app/events/components/EventDetailsModal.tsx');
const ios = read('app/events/components/IosEventDetailsScreen.tsx');
const screen = read('app/EventsScreen.tsx');
const exportSource = read('app/officialScheduleExport.ts');
const impactSource = read('app/events/eventImpactPresentation.ts');

ok(shiftMutation.includes('const ATTENDANCE_CLOSURE_EVENT_TYPES = new Set(["early_leave", "late_coming"])'), 'server closure automation is limited to Early Leave and Late Coming');
ok(shiftMutation.includes('status: "schedule_updated_pending_line_manager_closure"'), 'server reuses the existing closure status instead of inventing a new workflow state');
ok(shiftMutation.includes('status: "line_manager_closed"'), 'human completion uses the existing terminal Line Manager status');
ok(shiftMutation.includes('mutationType = completingAttendanceClosure ? "complete_line_manager_closure" : "complete_follow_up"'), 'attendance closure remains auditable through the existing mutation callable');
ok(shiftMutation.includes('"lineManagerClosedAt", "lineManagerClosedBy", "lineManagerClosedByName"'), 'closure metadata is server-owned and stripped from create input');
ok(shiftMutation.includes('const EVENT_LIFECYCLE_AUTOMATION_VERSION = "events_wave3_v1"'), 'newly touched Events are versioned as Wave 3 without backfill');

ok(index.includes('EVENT_LINE_MANAGER_CLOSURE_TYPES = new Set(["early_leave", "late_coming"])'), 'closure notification policy is limited to the two attendance Event types');
ok(index.includes('reason === "line_manager_closure"'), 'scheduler emits an explicit closure reason rather than mislabeling it follow-up');
ok(index.includes('lineManagerClosures = transitions.filter((item) => item.kind === "line_manager_closure_due")'), 'scheduler dispatches notifications only for actual closure-ready transitions');
ok(index.includes('.schedule("10 7,10,19 * * *")'), 'Wave 3 reuses the three existing bounded lifecycle checkpoints');

ok(workflow.includes('isEventOperationsRole(role)') && workflow.includes("status === 'schedule_updated_pending_line_manager_closure'")
  && workflow.includes("type === 'early_leave' || type === 'late_coming'"),
  'current client restricts closure action to Owner/Operation for the explicit attendance state');
ok(workflow.includes('canTakeEventAction(event, role, userEmployeeId, managedEmployeeIds)'), 'My Actions retains approval tasks and adds closure tasks without making closure an approval');
require('tsx/cjs');
const {createPendingReviewQueryPlans} = require('../app/events/eventQueryPagination.ts');
const closurePlan = createPendingReviewQueryPlans({role:'line_manager'}).filter((plan) => plan.purpose === 'pending_closure');
equal(closurePlan.length, 1, 'pending closure has one bounded query plan');
ok(closurePlan[0].filters.some((filter) => filter.field === 'status' && filter.operator === '=='
  && filter.value === 'schedule_updated_pending_line_manager_closure'), 'closure query is status scoped');
ok(closurePlan[0].filters.some((filter) => filter.field === 'eventType' && filter.operator === 'in'
  && filter.value.join(',') === 'early_leave,late_coming'), 'closure stream reads only attendance Event types');
ok(!queryPagination.includes("pending:closure:global"), 'Wave 3 adds no global Line Manager closure query');

ok(eventStatus.includes("status === 'approved_schedule_pending_update') return 'Active'"), 'approved attendance Event copy reflects the real lifecycle rather than a fake schedule update');
ok(eventStatus.includes("status === 'schedule_updated_pending_line_manager_closure') return 'Ready to close'"), 'closure-ready status is clear to the final user');
ok(detail.includes("{ key: 'schedule_update', label: 'Shift End' }"), 'attendance workflow journey replaces misleading Schedule Update copy with Shift End');
ok(detail.includes("lastAutomatedAction === 'line_manager_closure_due'"), 'activity timeline shows the DutySync system transition');
ok(detail.includes('lineManagerClosedAt') && detail.includes('lineManagerClosedByName'), 'activity timeline shows the human closure');
ok(modal.includes('attendanceClosureAction ? "Close Event" : "Complete follow-up"'), 'Android details presents Close Event instead of follow-up language');
ok(ios.includes('attendanceClosureAction ? "Close Event" : "Complete follow-up"'), 'iOS details presents Close Event instead of follow-up language');
ok(screen.includes("status: 'line_manager_closed'"), 'same Event screen path supports closure state reconciliation');

ok(impactSource.includes("Base Home and Calendar roster stays unchanged."), 'Wave 3 preserves the existing no-roster-impact contract');
ok(impactSource.includes("Coverage counts stay unchanged; the Event remains tracked."), 'Wave 3 preserves the existing no-coverage-impact contract');
ok(exportSource.includes("event.eventType === 'early_leave' || event.eventType === 'late_coming'"), 'Official Schedule Export keeps attendance annotation behavior');
ok(exportSource.includes("const marker = event.eventType === 'early_leave' ? 'ELV' : 'LC'"), 'Official Schedule Export retains ELV/LC markers');

ok(!screen.includes('onSnapshot('), 'Wave 3 adds no Events client listener');
ok(!shiftMutation.includes('setInterval(') && !shiftMutation.includes('setTimeout('), 'Wave 3 adds no server polling timers');

console.log(`events-automation-wave3-smoke: ${checks} assertions passed`);
