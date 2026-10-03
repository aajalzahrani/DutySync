import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { resolveManagedEmployeeIds, type EmployeeScopeDocument } from '../app/managerScopeCore';
import { canViewEvent } from '../app/events/eventWorkflow';
import type { ShiftEvent } from '../app/events/eventTypes';

const root = path.resolve(__dirname, '..');
const eventsSource = fs.readFileSync(path.join(root, 'app', 'EventsScreen.tsx'), 'utf8');

const documents: EmployeeScopeDocument[] = [
  { id: 'LM2', data: { employeeId: 'LM2', lineManagerId: 'LM1', role: 'line_manager', isActive: true } },
  { id: 'E-DIRECT', data: { employeeId: 'E-DIRECT', lineManagerEmployeeId: 'LM1', isActive: true } },
  { id: 'E-NESTED-1', data: { employeeId: 'E-NESTED-1', lineManagerId: 'LM2', isActive: true } },
  { id: 'E-NESTED-2', data: { employeeId: 'E-NESTED-2', lineManager: 'LM2', isActive: true } },
  { id: 'E-UNRELATED', data: { employeeId: 'E-UNRELATED', lineManagerId: 'OTHER', isActive: true } },
  { id: 'E-INACTIVE', data: { employeeId: 'E-INACTIVE', lineManagerId: 'LM1', isActive: false } },
];

const queryBoundary = async (field: 'lineManagerId' | 'lineManagerEmployeeId' | 'lineManager', operator: '==' | 'in', value: string | string[]) => {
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

function event(employeeId: string, createdBy = 'CREATOR'): ShiftEvent {
  return {
    id: `event-${employeeId}`,
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: employeeId,
    eventType: 'sick_leave',
    eventTypeLabel: 'Sick Leave',
    status: 'pending_operation_review',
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
  assert.equal(scope.has('LM2'), true, 'Line Manager sees a directly managed Line Manager');
  assert.equal(scope.has('E-DIRECT'), true, 'Line Manager sees direct employees');
  assert.equal(scope.has('E-NESTED-1'), true, 'Line Manager sees employees managed by a directly managed Line Manager');
  assert.equal(scope.has('E-NESTED-2'), true, 'manager-reference aliases preserve nested scope');
  assert.equal(scope.has('E-UNRELATED'), false, 'unrelated employees stay outside the Line Manager scope');
  assert.equal(scope.has('E-INACTIVE'), false, 'inactive employees stay outside the managed scope');

  assert.equal(canViewEvent(event('E-DIRECT'), 'line_manager', 'LM1', managed), true);
  assert.equal(canViewEvent(event('E-NESTED-1'), 'line_manager', 'LM1', managed), true);
  assert.equal(canViewEvent(event('E-UNRELATED'), 'line_manager', 'LM1', managed), false);
  assert.equal(canViewEvent(event('ANY'), 'owner', 'OWNER', []), true);
  assert.equal(canViewEvent(event('ANY'), 'operation', 'OP', []), true);
  assert.equal(canViewEvent(event('ANY', 'SUP1'), 'supervisor', 'SUP1', []), true);
  assert.equal(canViewEvent(event('ANY', 'SUP2'), 'supervisor', 'SUP1', []), false);

  assert.match(eventsSource, /function defaultEventSectionForRole\(role: string\): EventSection[\s\S]*role === 'owner'[\s\S]*role === 'operation'[\s\S]*role === 'line_manager'[\s\S]*\? 'pending' : 'events'/);
  assert.match(eventsSource, /const \[section, setSection\] = useState<EventSection>\(initialSection\)/);
  assert.match(eventsSource, /\{ key: 'events', label: 'Ongoing' \}/);
  assert.match(eventsSource, /currentRole === 'supervisor' \? \[\] : \[\{/);
  assert.match(eventsSource, /section !== 'pending' \|\| currentRole === 'supervisor' \|\| !scopeReady/);
  assert.match(eventsSource, /const eventCreationAllowedEmployeeIds = actingSupervisorRequested && Array\.isArray\(route\?\.params\?\.actingAllowedEmployeeIds\)[\s\S]*\? route\.params\.actingAllowedEmployeeIds[\s\S]*: undefined;/);
  assert.doesNotMatch(eventsSource, /const eventCreationAllowedEmployeeIds = currentRole === 'line_manager'/);
  assert.match(eventsSource, /allowedEmployeeIds=\{eventCreationAllowedEmployeeIds\}/);
  assert.match(eventsSource, /resolveEventPrefillAccess\(\{[\s\S]*employeeId: eventPrefill\?\.employeeId,[\s\S]*allowedEmployeeIds: eventCreationAllowedEmployeeIds,[\s\S]*scopeReady: true,[\s\S]*\}\)/);
  assert.match(eventsSource, /if \(!requestedEventId \|\| requestedEventId\.includes\('\/'\) \|\| deepLinkGuardRef\.current\.has\(requestedEventId\)\) return;[\s\S]*if \(currentRole === 'line_manager' && !scopeReady\) return;/);

  console.log('Events role scope + default My Actions smoke: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
