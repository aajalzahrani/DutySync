import assert from 'node:assert/strict';

import {
  buildSupervisorAssignmentTargets,
  isCcttBronchOperationalCode,
  resolveOperationalCodeIdentity,
} from '../app/events/operationalCodeCatalog';
import {
  createBaseOperationalAssignment,
  operationalMutationKind,
  operationalMutationPrecedence,
  resolveEffectiveOperationalAssignment,
} from '../app/events/operationalAssignment';

let checks = 0;
function equal<T>(actual: T, expected: T, message: string) {
  assert.equal(actual, expected, message);
  checks += 1;
}
function ok(value: unknown, message: string) {
  assert.ok(value, message);
  checks += 1;
}

function event(overrides: Record<string, unknown>) {
  return {
    id: 'event-1',
    eventType: 'code_change',
    shift: 'night',
    area: 'cc',
    newShiftCode: 'N18',
    updatedAt: '2026-08-17T10:00:00.000Z',
    ...overrides,
  };
}

const d50 = resolveOperationalCodeIdentity('D50', { sourceGroup: 'gc' });
equal(d50.group, 'er', 'D50 remains in the ER operational group');
equal(d50.specialty, 'cctt_bronch', 'D50 keeps CCTT + Bronch specialty identity');
equal(d50.displayLabel, 'D50 CCTT + Bronch', 'D50 keeps CCTT + Bronch display semantics');
equal(d50.occupancyKey, 'er|D50', 'D50 occupancy belongs to the ER group');

const n50 = resolveOperationalCodeIdentity('N50', { sourceGroup: 'cc' });
equal(n50.group, 'er', 'N50 remains in the ER operational group');
equal(n50.specialty, 'cctt_bronch', 'N50 keeps CCTT + Bronch specialty identity');
equal(n50.occupancyKey, 'er|N50', 'N50 occupancy belongs to the ER group');
ok(isCcttBronchOperationalCode(' d50 '), 'D50 specialty detection normalizes input');
ok(isCcttBronchOperationalCode('N50'), 'N50 specialty detection is canonical');

const daySupervisors = buildSupervisorAssignmentTargets('day');
const nightSupervisors = buildSupervisorAssignmentTargets('night');
equal(daySupervisors.length, 5, 'Day supervisor catalog has CC3 + GC2 operational targets');
equal(nightSupervisors.length, 5, 'Night supervisor catalog has CC3 + GC2 operational targets');
ok(daySupervisors.some((target) => target.key === 'cc|AD'), 'CC AD target is available in the canonical catalog');
ok(daySupervisors.some((target) => target.key === 'cc|PD'), 'CC PD target is available in the canonical catalog');
ok(daySupervisors.some((target) => target.key === 'cc|DS'), 'CC DS target is available in the canonical catalog');
ok(daySupervisors.some((target) => target.key === 'gc|DS'), 'GC DS target is distinct from CC DS');
ok(daySupervisors.some((target) => target.key === 'gc|GDS'), 'GC GDS target is available in the canonical catalog');
ok(nightSupervisors.some((target) => target.key === 'cc|AN'), 'CC AN target is available in the canonical catalog');
ok(nightSupervisors.some((target) => target.key === 'cc|PN'), 'CC PN target is available in the canonical catalog');
ok(nightSupervisors.some((target) => target.key === 'cc|NS'), 'CC NS target is available in the canonical catalog');
ok(nightSupervisors.some((target) => target.key === 'gc|NS'), 'GC NS target is distinct from CC NS');
ok(nightSupervisors.some((target) => target.key === 'gc|GNS'), 'GC GNS target is available in the canonical catalog');
equal(resolveOperationalCodeIdentity('DS', { sourceGroup: 'cc' }).group, 'cc', 'DS resolves to CC when the operational group context is CC');
equal(resolveOperationalCodeIdentity('DS', { sourceGroup: 'gc' }).group, 'gc', 'DS resolves to GC when the operational group context is GC');
equal(resolveOperationalCodeIdentity('GDS', { sourceGroup: 'cc' }).group, 'gc', 'GDS remains explicitly GC even when the source context is CC');
equal(resolveOperationalCodeIdentity('GNS', { sourceGroup: 'cc' }).group, 'gc', 'GNS remains explicitly GC even when the source context is CC');

equal(operationalMutationKind('annual_leave'), 'remove', 'Annual Leave is a REMOVE impact');
equal(operationalMutationKind('booking_leave'), 'remove', 'Confirmed Booking Leave is a REMOVE impact');
equal(operationalMutationKind('code_change'), 'move', 'Code Change is a MOVE impact');
equal(operationalMutationKind('overtime'), 'add', 'Overtime is an ADD impact');
equal(operationalMutationKind('time_owing'), 'add', 'Time Owing is an ADD impact');
ok(operationalMutationPrecedence('remove') > operationalMutationPrecedence('move'), 'REMOVE precedence is above MOVE');
ok(operationalMutationPrecedence('move') > operationalMutationPrecedence('add'), 'MOVE precedence is above ADD');

const baseNight = createBaseOperationalAssignment({ code: 'N12', group: 'cc', shift: 'night' });
const moved = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [event({ id: 'move-1', newShiftCode: 'N18' })],
});
equal(moved.effective.code, 'N18', 'Code Change moves the effective assignment to N18');
equal(moved.effective.group, 'cc', 'Code Change preserves the selected CC target group');
equal(moved.releasedCode, 'N12', 'Code Change releases the previous effective code');
equal(moved.reservedCode, 'N18', 'Code Change reserves the new code');
equal(moved.hasConflict, false, 'Single valid Code Change has no conflict');

const movedThenLeave = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [
    event({ id: 'move-1', newShiftCode: 'N18', updatedAt: '2026-08-17T09:00:00.000Z' }),
    event({ id: 'leave-1', eventType: 'sick_leave', newShiftCode: '', updatedAt: '2026-08-17T10:00:00.000Z' }),
  ],
});
equal(movedThenLeave.underlying.code, 'N18', 'Leave overlays the effective Code Change rather than erasing its underlying assignment');
equal(movedThenLeave.effective.isUnavailable, true, 'Leave makes the employee operationally unavailable');
equal(movedThenLeave.effective.isWorking, false, 'Leave removes the employee from working coverage');
equal(movedThenLeave.releasedCode, 'N18', 'Leave releases the currently effective N18 code, not stale base N12');
equal(movedThenLeave.underlyingReservedCode, 'N18', 'Underlying Code Change target remains explicit for restoration after Leave ends');
equal(movedThenLeave.reservedCode, '', 'Leave frees N18 in the current operational occupancy state');
equal(movedThenLeave.hasConflict, false, 'Layered Code Change plus Leave is a supported precedence sequence');

const leaveRemoved = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [event({ id: 'move-1', newShiftCode: 'N18' })],
});
equal(leaveRemoved.effective.code, 'N18', 'Removing/cancelling the Leave naturally restores the underlying Code Change');

const baseOff = createBaseOperationalAssignment({ code: 'OFF', group: 'cc', shift: 'night', isWorking: false, isOff: true });
const overtime = resolveEffectiveOperationalAssignment({
  base: baseOff,
  operationalShift: 'night',
  events: [event({ id: 'ot-1', eventType: 'overtime', newShiftCode: '', code: 'N8' })],
});
equal(overtime.effective.code, 'N8', 'Overtime can ADD a working assignment from OFF');
equal(overtime.effective.isWorking, true, 'Overtime from OFF becomes working');
equal(overtime.releasedCode, '', 'ADD from OFF does not release a working code');
equal(overtime.reservedCode, 'N8', 'ADD reserves its target code');

const invalidMoveFromOff = resolveEffectiveOperationalAssignment({
  base: baseOff,
  operationalShift: 'night',
  events: [event({ id: 'move-off', newShiftCode: 'N9' })],
});
equal(invalidMoveFromOff.effective.code, 'OFF', 'Code Change does not silently turn OFF into working');
ok(invalidMoveFromOff.conflicts.some((item) => item.code === 'move_requires_working_base'), 'Code Change from OFF is reported as a conflict');

const invalidAddFromWorking = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [event({ id: 'ot-working', eventType: 'overtime', newShiftCode: '', code: 'N9' })],
});
equal(invalidAddFromWorking.effective.code, 'N12', 'ADD does not silently duplicate a base working assignment');
ok(invalidAddFromWorking.conflicts.some((item) => item.code === 'add_requires_nonworking_base'), 'ADD on a working base is reported as a conflict');

const sequencedMoves = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [
    event({ id: 'move-3', newShiftCode: 'N20', codeChangeSequence: 3, createdAt: '2026-08-17T10:00:00.000Z' }),
    event({ id: 'move-1', newShiftCode: 'N18', codeChangeSequence: 1, createdAt: '2026-08-17T12:00:00.000Z' }),
    event({ id: 'move-2', newShiftCode: 'N19', codeChangeSequence: 2, createdAt: '2026-08-17T11:00:00.000Z' }),
  ],
});
equal(sequencedMoves.effective.code, 'N20', 'Multiple Code Changes apply in explicit operational sequence and the last movement wins');
equal(sequencedMoves.effective.sourceEventId, 'move-3', 'the final Code Change remains the effective assignment source');
equal(sequencedMoves.hasConflict, false, 'multiple sequential Code Changes are a supported movement chain');
ok(sequencedMoves.appliedEventIds.includes('move-1') && sequencedMoves.appliedEventIds.includes('move-2') && sequencedMoves.appliedEventIds.includes('move-3'), 'all sequential Code Changes are applied rather than suppressing earlier moves');
equal(sequencedMoves.suppressedEventIds.length, 0, 'valid Code Change history is not reported as suppressed');

const duplicateLeaves = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [
    event({ id: 'leave-a', eventType: 'annual_leave', newShiftCode: '' }),
    event({ id: 'leave-b', eventType: 'sick_leave', newShiftCode: '' }),
  ],
});
equal(duplicateLeaves.effective.isUnavailable, true, 'Duplicate REMOVE impacts still resolve unavailable deterministically');
ok(duplicateLeaves.conflicts.some((item) => item.code === 'multiple_remove_impacts'), 'Duplicate Leave impacts are explicitly flagged for future prevention');

const toD50 = resolveEffectiveOperationalAssignment({
  base: createBaseOperationalAssignment({ code: 'D12', group: 'cc', shift: 'day' }),
  operationalShift: 'day',
  events: [event({ id: 'to-d50', shift: 'day', area: 'er', newShiftCode: 'D50' })],
});
equal(toD50.effective.group, 'er', 'Code Change to D50 enters the ER operational group');
equal(toD50.effective.identity.specialty, 'cctt_bronch', 'Code Change to D50 retains CCTT + Bronch specialty metadata');

const toSupervisor = resolveEffectiveOperationalAssignment({
  base: createBaseOperationalAssignment({ code: 'N14', group: 'cc', shift: 'night' }),
  operationalShift: 'night',
  events: [event({ id: 'to-an', area: 'cc', newShiftCode: 'AN' })],
});
equal(toSupervisor.effective.code, 'AN', 'Staff can resolve to a supervisor assignment target');
equal(toSupervisor.effective.identity.isSupervisor, true, 'Supervisor assignment remains semantically classified as supervisor');
equal(toSupervisor.effective.group, 'cc', 'CC supervisor assignment resolves in the CC operational group');

const crossToGcSupervisor = resolveEffectiveOperationalAssignment({
  base: createBaseOperationalAssignment({ code: 'N14', group: 'cc', shift: 'night' }),
  operationalShift: 'night',
  events: [event({ id: 'to-gns', area: 'gc', newShiftCode: 'GNS' })],
});
equal(crossToGcSupervisor.effective.code, 'GNS', 'Cross-area Supervisor Code Change resolves the explicit GNS target');
equal(crossToGcSupervisor.effective.group, 'gc', 'GNS remains in the GC operational group');

const shiftMismatch = resolveEffectiveOperationalAssignment({
  base: baseNight,
  operationalShift: 'night',
  events: [event({ id: 'wrong-shift', shift: 'night', newShiftCode: 'D18' })],
});
equal(shiftMismatch.effective.code, 'N12', 'Day target cannot silently replace a Night operational assignment');
ok(shiftMismatch.conflicts.some((item) => item.code === 'target_shift_mismatch'), 'Target shift mismatch is reported explicitly');

console.log(`Events operational assignment smoke passed: ${checks} assertions`);
