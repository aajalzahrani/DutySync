import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Functions module exports pure contract helpers even though the callable itself is injected at runtime.
const mutation = require('../functions/shiftEventMutation.js');

let checks = 0;
function ok(value: unknown, message: string) {
  assert.ok(value, message);
  checks += 1;
}
function equal(actual: unknown, expected: unknown, message: string) {
  assert.equal(actual, expected, message);
  checks += 1;
}

const base = {
  status: 'approved_schedule_pending_update',
  scheduleImpactStatus: 'active',
  employeeId: '00123',
  employeeIdNormalized: '123',
  startDate: '2026-08-17',
  endDate: '2026-08-17',
  affectedDates: ['2026-08-17'],
  durationDays: 1,
  shift: 'night',
  area: 'cc',
};

function event(overrides: Record<string, any> = {}) {
  return { id: overrides.id || 'event-a', ...base, ...overrides };
}

// Deterministic lock identities.
equal(mutation.employeeLockId('123', '2026-08-17', 'night'), 'employee__123__2026-08-17__night', 'employee lock is deterministic by employee + service date + shift');
equal(mutation.codeLockId('cc', 'NS', '2026-08-17', 'night'), 'code__cc__NS__2026-08-17__night', 'code lock is deterministic by group + code + service date + shift');
equal(mutation.codeLockId('gc', 'NS', '2026-08-17', 'night'), 'code__gc__NS__2026-08-17__night', 'same Supervisor code remains independent across operational groups');

// Effective reservation semantics: MOVE reserves, REMOVE releases while preserving the underlying target.
const codeChange = event({ id: 'move', eventType: 'code_change', originalShiftCode: 'N12', newShiftCode: 'N18', updatedAt: '2026-08-17T20:00:00Z' });
let state = mutation.buildEmployeeSlotState([codeChange], '123', '2026-08-17', 'night');
equal(state.underlyingReservedCode, 'N18', 'Code Change underlying assignment is the target code');
equal(state.effectiveReservedCode, 'N18', 'Code Change reserves the target while no Leave overlays it');
equal(state.effectiveReservedGroup, 'cc', 'Code Change reserves the target in its operational group');

const leave = event({ id: 'leave', eventType: 'sick_leave', updatedAt: '2026-08-17T21:00:00Z' });
state = mutation.buildEmployeeSlotState([codeChange, leave], '123', '2026-08-17', 'night');
equal(state.underlyingReservedCode, 'N18', 'Leave preserves the underlying Code Change assignment for later restoration');
equal(state.effectiveReservedCode, '', 'Leave releases the currently effective Code Change code');
equal(state.effectiveReservedGroup, '', 'Leave releases the operational code group too');
equal(state.removeEvent?.id, 'leave', 'Leave is the active REMOVE overlay');

// Candidate compatibility / duplicate prevention.
equal(mutation.mutationConflictForCandidate([codeChange], leave, '123', '2026-08-17', 'night'), null, 'Leave may overlay an existing Code Change');
const moveOverLeave = mutation.mutationConflictForCandidate([leave], codeChange, '123', '2026-08-17', 'night');
equal(moveOverLeave?.code, 'employee_unavailable', 'Code Change cannot enter a slot already covered by Leave/Absence');
const secondMove = event({ id: 'move-2', eventType: 'code_change', originalShiftCode: 'N18', newShiftCode: 'N20', codeChangeSequence: 2, createdAt: '2026-08-17T21:00:00Z' });
equal(mutation.mutationConflictForCandidate([codeChange], secondMove, '123', '2026-08-17', 'night'), null, 'another Code Change is allowed for the same employee operational slot');
state = mutation.buildEmployeeSlotState([
  { ...codeChange, codeChangeSequence: 1, createdAt: '2026-08-17T20:00:00Z' },
  secondMove,
], '123', '2026-08-17', 'night');
equal(state.effectiveReservedCode, 'N20', 'sequential Code Changes reserve the final target code');
equal(state.hasConflict, false, 'multiple Code Changes no longer create an employee-slot conflict');
equal(state.moveEvents.length, 2, 'the employee-slot state keeps the full movement chain');
const otherRemove = mutation.mutationConflictForCandidate([leave], event({ id: 'annual', eventType: 'annual_leave' }), '123', '2026-08-17', 'night');
equal(otherRemove?.code, 'employee_remove_conflict', 'a second active Leave/Absence on the same operational slot is rejected');

// Target identities: Supervisor codes are group-specific; D50/N50 retain ER group semantics.
const ccDs = mutation.eventTargetIdentity(event({ eventType: 'code_change', shift: 'day', area: 'cc', newShiftCode: 'DS', startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] }));
equal(ccDs.code, 'DS', 'CC Supervisor target keeps DS');
equal(ccDs.group, 'cc', 'CC DS resolves to Critical Care group');
equal(ccDs.shift, 'day', 'DS is a Day Supervisor target');
equal(ccDs.isSupervisor, true, 'DS is classified as Supervisor');
const gcDs = mutation.eventTargetIdentity(event({ eventType: 'code_change', shift: 'day', area: 'gc', newShiftCode: 'DS', startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] }));
equal(gcDs.group, 'gc', 'GC DS resolves independently to General Care group');
const d50 = mutation.eventTargetIdentity(event({ eventType: 'code_change', shift: 'day', area: 'er', newShiftCode: 'D50', startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] }));
equal(d50.group, 'er', 'D50 remains in the ER operational group');
equal(d50.code, 'D50', 'D50 identity is preserved');

// Static production boundary assertions.
const eventsScreen = fs.readFileSync(path.resolve('app/EventsScreen.tsx'), 'utf8');
const dashboard = fs.readFileSync(path.resolve('app/OperationsDashboardScreen.tsx'), 'utf8');
const detailExperience = fs.readFileSync(path.resolve('app/events/components/EventDetailExperience.tsx'), 'utf8');
const detailsModal = fs.readFileSync(path.resolve('app/events/components/EventDetailsModal.tsx'), 'utf8');
const iosDetails = fs.readFileSync(path.resolve('app/events/components/IosEventDetailsScreen.tsx'), 'utf8');
const workflow = fs.readFileSync(path.resolve('app/events/eventWorkflow.ts'), 'utf8');
const availability = fs.readFileSync(path.resolve('app/events/shiftCodeAvailability.ts'), 'utf8');
const mutationClient = fs.readFileSync(path.resolve('app/events/shiftEventMutation.ts'), 'utf8');
const mutationFunction = fs.readFileSync(path.resolve('functions/shiftEventMutation.js'), 'utf8');
const pulseReadModel = fs.readFileSync(path.resolve('functions/operationsPulseReadModel.js'), 'utf8');
const scheduleContext = fs.readFileSync(path.resolve('app/events/eventScheduleContext.ts'), 'utf8');
const coverageSelectors = fs.readFileSync(path.resolve('app/dashboard/coverage/coverageSelectors.ts'), 'utf8');
const functionsIndex = fs.readFileSync(path.resolve('functions/index.js'), 'utf8');
const actingSupervisorServer = fs.readFileSync(path.resolve('app/actingSupervisor/actingSupervisorServer.ts'), 'utf8');

ok(!/addDoc\(collection\(db,\s*['"]shiftEvents['"]\)/.test(eventsScreen), 'New Event has no direct shiftEvents addDoc write');
ok(!/addDoc\(collection\(db,\s*['"]shiftEvents['"]\)/.test(dashboard), 'Dashboard Quick Code Change has no direct shiftEvents addDoc write');
ok(/createOperationalShiftEvent\(/.test(eventsScreen), 'New Event routes through the shared operational mutation client');
ok(/navigateAfterCoverageModalDismiss\([\s\S]*?eventPrefill: \{[\s\S]*?source: 'dashboard_quick_code_change'/.test(dashboard), 'Dashboard Quick Code Change routes the prefilled action through Events');
ok(/amendOperationalShiftEvent\(/.test(eventsScreen), 'Amend routes through the operational mutation client');
ok(/decideOperationalShiftEvent\(/.test(mutationClient), 'Approve/reject/cancel route through the same mutation boundary');
ok(/httpsCallable\(cloudFunctions, ['"]mutateShiftEventOperational['"]\)/.test(mutationClient), 'client uses the guarded callable wrapper');
ok(/mutateShiftEventOperational/.test(functionsIndex) && /createShiftEventMutationHandler/.test(functionsIndex), 'Functions index exports the mutation callable');
ok(/db\.runTransaction/.test(mutationFunction), 'server mutation uses a Firestore transaction');
ok(/const lockPlans = \[\];[\s\S]*prepareEmployeeSlotLock[\s\S]*lockPlans\.forEach\(\(plan\) => applyEmployeeSlotLockPlan/.test(mutationFunction), 'all employee/code lock reads are prepared before lock writes');
ok(/collection\("revisions"\)\.doc\(revisionDocId\(revision\)\)/.test(mutationFunction), 'every mutation writes immutable revision history');
ok(/persistedSnap = await db\.collection\("shiftEvents"\)\.doc\(result\.eventId\)\.get\(\)/.test(mutationFunction), 'callable returns the persisted post-commit Event rather than serverTimestamp placeholders');
ok(/const amendableFields = \[/.test(mutationFunction) && !/\.\.\.current,\s*\.\.\.event,/.test(mutationFunction), 'server Amend is field-whitelisted instead of trusting arbitrary client fields');
ok(!/event_type_locked/.test(mutationFunction) && /requestedType/.test(mutationFunction), 'server Amend accepts a recognized Event Type change instead of locking the type');
ok(/canonicalizeCodeChangeMutation/.test(mutationFunction) && /codeChangeSequence/.test(mutationFunction), 'server assigns authoritative Code Change movement sequence and source metadata');
ok(/code_change_history_locked/.test(mutationFunction), 'server protects historical Code Changes when a later movement already exists');
ok(/EVENT TYPE · EDITABLE/.test(eventsScreen) && /handleEventTypeSelection/.test(eventsScreen), 'Amend UI exposes Event Type editing while keeping the employee identity locked');
ok(/excludeEventId/.test(scheduleContext) && /effectiveAssignments/.test(eventsScreen), 'amend availability excludes the Event being edited and uses the current effective assignment');
ok(/orderedCoverageEventImpacts/.test(coverageSelectors) && /codeChangeSequence/.test(coverageSelectors), 'dashboard coverage applies multiple Code Changes in deterministic movement order');
ok(/orderedOperationalEvents/.test(pulseReadModel) && /codeChangeSequence/.test(pulseReadModel), 'Operations Pulse uses deterministic Code Change chronology instead of document ID order');
ok(/scheduleImpactStatus: "active"/.test(mutationFunction), 'Create forces active schedule impact server-side');
ok(/canonicalEmployeeId\(employeeId\)/.test(mutationFunction) && /loadActiveEventsForDates\(transaction, db, affectedDates, canonicalEmployeeId\)/.test(mutationFunction), 'legacy/current Event IDs are canonicalized before conflict evaluation');
ok(/array-contains-any/.test(mutationFunction) && /offset \+= 30/.test(mutationFunction), 'current affectedDates conflict scan batches operational dates in Firestore-supported chunks');
ok(/where\(\"startDate\", \"<=\", rangeEnd\)/.test(mutationFunction) && /where\(\"endDate\", \">=\", rangeStart\)/.test(mutationFunction), 'mutation scan includes the existing start/end overlap fallback for legacy Events');
ok(/rosterDailyCoverage/.test(mutationFunction) && /assertTargetNotUsedByBaseCoverage/.test(mutationFunction), 'server transaction validates target occupancy against base roster coverage');
ok(/loadConfirmedBookingLeaveEvents/.test(mutationFunction) && /periodLabels/.test(mutationFunction), 'server transaction includes confirmed Booking Leave in effective availability');
ok(/loadEmployeeRosterDocsForMutation/.test(mutationFunction) && /assertCodeChangeBaseEligibility/.test(mutationFunction), 'server independently verifies Code Change source assignment from employeeRosters');
ok(/CREATE_ROLES = new Set\(\["owner", "operation", "line_manager", "supervisor"\]\)/.test(mutationFunction)
  && /EVENT_OPERATIONS_ROLES = new Set\(\["owner", "operation"\]\)/.test(mutationFunction)
  && /if \(!EVENT_OPERATIONS_ROLES\.has\(role\)/.test(mutationFunction), 'historical broad create roles remain distinct from Owner/Operation decision authority');
ok(/baseAssignmentForOperationalSlot/.test(mutationFunction) && /targetCodeLockId/.test(mutationFunction), 'base assignment is restored through conflict validation without creating a fake event code lock');
ok(/canAmendEvent/.test(workflow) && /owner/.test(workflow) && /operation/.test(workflow), 'production workflow defines Amend permission for Owner/Operation');
ok(/accessibilityLabel="Amend Event"/.test(detailsModal) && /testID="event-action-amend"/.test(detailsModal) && /onPress=\{\(\) => onAmend\(item\)\}/.test(detailsModal), 'non-iOS details exposes the operational Amend control and preserves its handler');
ok(/accessibilityLabel="Amend Event"/.test(iosDetails) && /testID="ios-event-action-amend"/.test(iosDetails) && /runEventDetailsRouteAmend\(eventId\)/.test(iosDetails), 'iOS details exposes the operational Amend control and preserves its route handler');
ok(!/Atomic update/.test(detailsModal) && !/Atomic update/.test(iosDetails), 'Amend UI omits implementation-language copy while preserving the operational action');
ok(/item\.amendmentCount[\s\S]*?item\.operationalRevision[\s\S]*?<HeroMeta icon="create-outline" text="Updated" tone="revision"/.test(detailExperience)
  && /heroMetaRevision/.test(detailExperience), 'amended Events surface a plain-language Updated identity in the details hero without an extra read');
ok(/buildSupervisorAssignmentTargets/.test(availability) && /kind: 'supervisor'/.test(availability), 'shared availability catalog includes Supervisor targets');
ok(/SUP/.test(eventsScreen) && /supervisorCodeBadge/.test(eventsScreen), 'New Event picker visually distinguishes Supervisor codes');
ok(/SUP/.test(dashboard) && /supervisorPillBadge/.test(dashboard), 'Dashboard Quick Code Change visually distinguishes Supervisor codes');
ok(/OperationalMutationConflictCard/.test(eventsScreen), 'New Event/Amend displays premium inline conflict feedback');
ok(/useEffect\(\(\) => \{\s*if \(isAmendMode\) return;[\s\S]*?eventType === 'death_leave'[\s\S]*?\}, \[eventType, isAmendMode\]\);/.test(eventsScreen), 'create-only defaults cannot overwrite a saved amendment draft');
ok(/OperationalMutationConflictCard/.test(eventsScreen) && /eventPrefill: \{[\s\S]*?source: 'dashboard_quick_code_change'/.test(dashboard), 'Dashboard prefill reaches the Events form that displays atomic conflict feedback');
ok(/from ['"]\.\.\/viewAs\/guardedFunctions['"]/.test(actingSupervisorServer), 'Acting Supervisor callable validation stays behind the View As guard');
ok(!/from ['"]firebase\/functions['"]/.test(actingSupervisorServer), 'Acting Supervisor validator no longer bypasses View As with direct firebase/functions callable access');

console.log(`events-operational-mutation-smoke: ${checks} assertions passed`);
