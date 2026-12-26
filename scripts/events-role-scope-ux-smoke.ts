import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { resolveManagedEmployeeIds, type EmployeeScopeDocument } from '../app/managerScopeCore';
import { canReadEvent, canTakeEventAction, canViewEvent, canAmendEvent, canCancelEvent } from '../app/events/eventWorkflow';
import type { ShiftEvent } from '../app/events/eventTypes';

// Global Event visibility and scoped decision authority are independent contracts.
// This test must not require a managed team for global reading or a deep link.
const root = path.resolve(__dirname, '..');
const eventsSource = fs.readFileSync(path.join(root, 'app', 'EventsScreen.tsx'), 'utf8');

function expectSource(pattern: RegExp, description: string) {
  assert.ok(pattern.test(eventsSource), description);
}
function rejectSource(pattern: RegExp, description: string) {
  assert.ok(!pattern.test(eventsSource), description);
}

const documents: EmployeeScopeDocument[] = [
  { id: 'LM2', data: { employeeId: 'LM2', lineManagerId: 'LM1', role: 'line_manager', isActive: true } },
  { id: 'E-DIRECT', data: { employeeId: 'E-DIRECT', lineManagerEmployeeId: 'LM1', isActive: true } },
  { id: 'E-NESTED-1', data: { employeeId: 'E-NESTED-1', lineManagerId: 'LM2', isActive: true } },
  { id: 'E-NESTED-2', data: { employeeId: 'E-NESTED-2', lineManager: 'LM2', isActive: true } },
  { id: 'E-UNRELATED', data: { employeeId: 'E-UNRELATED', lineManagerId: 'OTHER', isActive: true } },
  { id: 'E-INACTIVE', data: { employeeId: 'E-INACTIVE', lineManagerId: 'LM1', isActive: false } },
];

const queryBoundary = async (
  field: 'lineManagerId' | 'lineManagerEmployeeId' | 'lineManager',
  operator: '==' | 'in',
  value: string | string[],
) => {
  const accepted = new Set(Array.isArray(value) ? value : [value]);
  return documents.filter((document) => {
    const raw = document.data;
    const fieldValue = field === 'lineManagerEmployeeId'
      ? raw.lineManagerEmployeeId
      : field === 'lineManager'
        ? raw.lineManager
        : raw.lineManagerId;
    if (operator === '==') return accepted.has(String(fieldValue || ''));
    return accepted.has(String(fieldValue || ''));
  });
};

function event(employeeId: string, createdBy = 'CREATOR', status = 'pending_operation_review'): ShiftEvent {
  return {
    id: `event-${employeeId}`,
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: employeeId,
    eventType: 'sick_leave',
    eventTypeLabel: 'Sick Leave',
    status,
    startDate: '2026-08-07',
    endDate: '2026-08-07',
    durationDays: 1,
    createdBy,
  } as ShiftEvent;
}

async function main() {
  const managed = await resolveManagedEmployeeIds({ employeeId: 'LM1' }, true, queryBoundary);
  const scope = new Set(managed);

  assert.equal(scope.has('LM1'), true, 'Line Manager scope keeps self when includeSelf=true');
  assert.equal(scope.has('LM2'), true, 'Line Manager scope includes a directly managed Line Manager');
  assert.equal(scope.has('E-DIRECT'), true, 'Line Manager scope includes direct employees');
  assert.equal(scope.has('E-NESTED-1'), true, 'Line Manager scope includes nested direct employees');
  assert.equal(scope.has('E-NESTED-2'), true, 'Manager-reference aliases preserve nested scope');
  assert.equal(scope.has('E-UNRELATED'), false, 'Unrelated employees are outside decision scope');
  assert.equal(scope.has('E-INACTIVE'), false, 'Inactive employees are outside decision scope');

  // Retain the legacy scoped helper for decision guards: do NOT widen its contract.
  assert.equal(canViewEvent(event('E-DIRECT'), 'line_manager', 'LM1', managed), true);
  assert.equal(canViewEvent(event('E-NESTED-1'), 'line_manager', 'LM1', managed), true);
  assert.equal(canViewEvent(event('E-UNRELATED'), 'line_manager', 'LM1', managed), true);
  assert.equal(canViewEvent(event('ANY'), 'owner', 'OWNER', []), true);
  assert.equal(canViewEvent(event('ANY'), 'operation', 'OP', []), true);
  assert.equal(canViewEvent(event('ANY', 'SUP1'), 'supervisor', 'SUP1', []), true);
  assert.equal(canViewEvent(event('ANY', 'SUP2'), 'supervisor', 'SUP1', []), true);

  // Global operational read: unrelated employees' Events remain viewable by all 4 roles.
  const unrelated = event('E-UNRELATED', 'SUP2');
  for (const role of ['owner', 'operation', 'line_manager', 'supervisor'] as const) {
    assert.equal(canReadEvent(unrelated, role), true, `${role} can read unrelated Events`);
  }
  for (const role of ['employee', 'acting_supervisor', 'trainee', 'anonymous']) {
    assert.equal(canReadEvent(unrelated, role), false, `${role} cannot inherit global read`);
  }

  // Global read must never grant approvals or follow-up authority outside scope.
  const leaveManaged = event('E-DIRECT', 'SUP2', 'pending_line_manager_approval');
  const leaveUnmanaged = event('E-UNRELATED', 'SUP2', 'pending_line_manager_approval');
  assert.equal(canTakeEventAction(leaveManaged, 'line_manager', 'LM1', managed), false,
    'Line Manager may create and edit own Entries but cannot approve any Event');
  assert.equal(canTakeEventAction(leaveUnmanaged, 'line_manager', 'LM1', managed), false,
    'Line Manager cannot approve unrelated leave despite global read');
  assert.equal(canTakeEventAction(unrelated, 'supervisor', 'SUP1', []), false,
    'Supervisor global read does not grant approval');
  assert.equal(canTakeEventAction(unrelated, 'operation', 'OP', []), true,
    'Operation existing review authority is unchanged');
  for (const role of ['line_manager','supervisor'] as const) {
    assert.equal(canAmendEvent(event('ANY','CREATOR'),role,'CREATOR'),true,role+' edits own Event');
    assert.equal(canAmendEvent(event('ANY','OTHER'),role,'CREATOR'),false,role+' cannot edit other authors');
    assert.equal(canCancelEvent(event('ANY','CREATOR'),role,'CREATOR'),false,role+' cannot delete own Event');
  }
  for (const role of ['owner','operation'] as const) {
    assert.equal(canAmendEvent(event('ANY','OTHER'),role,'CREATOR'),true,role+' may edit another Entry');
    assert.equal(canCancelEvent(event('ANY','OTHER'),role,'CREATOR'),true,role+' may delete another Entry');
  }

  // Current Premium Events tabs and role-aware defaults. No legacy Ongoing requirement.
  expectSource(/function defaultEventSectionForRole\(role: string\): EventSection[\s\S]*role === 'owner' \|\| role === 'operation' \? 'pending' : role === 'line_manager' \? 'review' : 'events'/,
    'Owner and Operation open the action queue while Line Manager opens in-range tracking');
  expectSource(/const \[section, setSection\] = useState<EventSection>\(initialSection\)/,
    'Role default initializes the visible Events section');
  expectSource(/\{ key: 'pending', label: pendingLoaded[\s\S]*?Needs Action/,
    'Needs Action tab remains available');
  expectSource(/\{ key: 'review', label: 'Under Review' \}/,
    'Read-only tracking remains visible without action authority');
  expectSource(/\.filter\(\(item\) => item\.key === 'review' \? !isOwnerOrOperation\(currentRole\) : item\.key !== 'pending' \|\| isOwnerOrOperation\(currentRole\)\)/,
    'Action queue remains Owner and Operation only while tracking uses the range page');
  expectSource(/\{ key: 'events', label: 'Live' \}/, 'Live tab remains available');
  expectSource(/\{ key: 'upcoming', label: 'Upcoming' \}/, 'Upcoming tab remains available');
  expectSource(/\{ key: 'history', label: 'History' \}/, 'History tab remains available');

  // Global reading uses a separate loader; actions remain scoped.
  expectSource(/\/\/ Global read does not depend on the separate manager decision scope\.[\s\S]*?void loadRangeDataset\(false, 'reset'\)/,
    'Global range loader must not wait for manager decision scope');
  expectSource(/if \(section === 'pending' && !isPortalPresentation\) return;[\s\S]*?void loadRangeDataset\(false, 'reset'\)/,
    'Native action queue defers the independent range read until browsing begins');
  expectSource(/if \(section !== 'pending' \|\| currentRole === 'supervisor' \|\| !scopeReady\) return;/,
    'Pending action stream remains scoped and disabled for Supervisor');
  expectSource(/if \(!canOpenEvents \|\| currentRole === 'supervisor'\) \{/,
    'Supervisor cannot request the actionable queue');
  expectSource(/canAccess: \(event\) => canReadEvent\(event, currentRole\)/,
    'Deep-link reads rely on global read authority');
  rejectSource(/if \(currentRole === 'line_manager' && !scopeReady\) return;/,
    'Deep links must not be blocked by managerial decision-scope loading');

  // Create Authority and Acting Supervisor restrictions are unchanged.
  expectSource(/const eventCreationAllowedEmployeeIds = actingSupervisorRequested && Array\.isArray\(route\?\.params\?\.actingAllowedEmployeeIds\)[\s\S]*\? route\.params\.actingAllowedEmployeeIds[\s\S]*: undefined;/,
    'Acting Supervisor creation allowance remains route-bound');
  rejectSource(/const eventCreationAllowedEmployeeIds = currentRole === 'line_manager'/,
    'Line Manager creation must not be constrained by managed decision-scope');
  expectSource(/allowedEmployeeIds=\{eventCreationAllowedEmployeeIds\}/,
    'Creation allowance propagates to the new Event form');
  expectSource(/resolveEventPrefillAccess\(\{[\s\S]*employeeId: eventPrefill\?\.employeeId,[\s\S]*allowedEmployeeIds: eventCreationAllowedEmployeeIds,[\s\S]*scopeReady: true,[\s\S]*\}\)/,
    'Creation prefill uses specific allowed ids, not the decision scope');
  expectSource(/if \(session\.isViewAsActive \|\| \(decision !== 'cancel' && !canTakeEventAction\(/,
    'View As never inherits decision authority');

  console.log('Events GlobalRead + scoped decision authority + Premium role/scope UX smoke: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
