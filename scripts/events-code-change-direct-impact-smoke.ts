import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { canCancelEvent, initialEventWorkflowState, isActionableEvent } from '../app/events/eventWorkflow';
import { validateEventDraft } from '../app/events/eventValidation';
import { eventWorkflowStatusLabelForEvent } from '../app/events/eventStatus';
import { eventImpactPreviewForType } from '../app/events/eventImpactPresentation';
import { selectCoverageDayWithEventImpacts } from '../app/dashboard/coverage/coverageSelectors';
import type { ShiftEvent } from '../app/events/eventTypes';

const ROOT = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function event(overrides: Partial<ShiftEvent> = {}): ShiftEvent {
  return {
    id: 'code-change',
    employeeId: '00123',
    employeeIdNormalized: '123',
    employeeName: 'Employee',
    eventType: 'code_change',
    eventTypeLabel: 'Code Change',
    status: 'approved_schedule_pending_update',
    startDate: '2026-08-08',
    endDate: '2026-08-08',
    durationDays: 1,
    affectedDates: ['2026-08-08'],
    shift: 'night',
    area: 'er',
    originalShiftCode: 'N12',
    newShiftCode: 'N18',
    ...overrides,
  };
}

function checkSource(relative: string, patterns: RegExp[]) {
  const source = read(relative);
  patterns.forEach((pattern) => assert.match(source, pattern, `${relative} must match ${pattern}`));
}

async function main() {
  assert.deepEqual(initialEventWorkflowState('code_change'), {
    status: 'approved_schedule_pending_update',
    requiresOperationApproval: false,
  });
  assert.deepEqual(initialEventWorkflowState('annual_leave'), {
    status: 'pending_operation_review',
    requiresOperationApproval: true,
  });
  assert.equal(isActionableEvent(event(), 'operation'), false);
  assert.equal(canCancelEvent(event(), 'operation'), true);
  assert.equal(eventWorkflowStatusLabelForEvent(event()), 'Active');
  assert.equal(event().status, 'approved_schedule_pending_update', 'operational status remains distinct from the concise display label');
  assert.equal(eventImpactPreviewForType('code_change').officialExport, 'New code is used in the Official Schedule Export.');
  assert.equal(eventImpactPreviewForType('early_leave').homeCalendar, 'Base Home and Calendar roster stays unchanged.');

  const baseCoverageDay: any = {
    date: '2026-08-08',
    activeShift: 'night',
    ccDay: 0, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 1,
    dayShift: 0, nightShift: 1, ccStaff: 0, gcStaff: 0, erStaff: 1,
    activePftClinic: 0, activePrClinic: 0, activeBronchoscopyClinic: 0, activeAmbulatoryClinic: 0,
    racdCoordinator: 0, educator9D: 0,
    onDutyStaffDay: [],
    onDutyStaffNight: [{
      employeeId: '00123', employeeIdNormalized: '123', employeeName: 'Employee',
      rosterType: 'er', area: 'er', areaLabel: 'ER', shift: 'night', shiftCode: 'N12', shiftLabel: 'N12', date: '2026-08-08',
    }],
    coverageStaff: [],
    orienteeStaff: [{ employeeId: '00999', employeeIdNormalized: '999', employeeName: 'Orientee', orienteeCode: 'O1' }],
  };
  const impactedCoverage = selectCoverageDayWithEventImpacts(baseCoverageDay, [event() as any]);
  assert.equal(impactedCoverage.onDutyStaffNight[0]?.shiftCode, 'N18');
  assert.deepEqual(impactedCoverage.orienteeStaff, baseCoverageDay.orienteeStaff);


  const invalid = validateEventDraft({
    employeeId: '00123',
    eventType: 'code_change',
    startDate: '2026-08-08',
    durationDays: '1',
    reason: 'Coverage adjustment',
    newShiftCode: '',
    shift: 'night',
    area: 'er',
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.errors.newShiftCode, 'New shift code is required.');

  const valid = validateEventDraft({
    employeeId: '00123',
    eventType: 'code_change',
    startDate: '2026-08-08',
    durationDays: '1',
    reason: 'Coverage adjustment',
    newShiftCode: ' n 18 ',
    shift: 'night',
    area: 'er',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized?.newShiftCode, 'N18');

  checkSource('app/EventsScreen.tsx', [
    /const initialWorkflow = initialEventWorkflowState\(eventType\)/,
    /status: initialWorkflow\.status/,
    /requiresOperationApproval: initialWorkflow\.requiresOperationApproval/,
    /newShiftCode: validation\.normalized\.newShiftCode/,
  ]);
  assert.doesNotMatch(read('app/EventsScreen.tsx'), /Impact Preview|eventImpactPreviewForType|Code Change skips approval and moves straight to schedule update tracking/);

  checkSource('app/OperationsDashboardScreen.tsx', [
    /source: 'dashboard_quick_code_change'/,
    /eventType: 'code_change'/,
    /navigateAfterCoverageModalDismiss\(actingSupervisorAccess \? 'Events' : 'EventsTab'/,
  ]);
  assert.doesNotMatch(read('app/OperationsDashboardScreen.tsx').slice(
    read('app/OperationsDashboardScreen.tsx').indexOf('function continueQuickCodeChangeInEvents()'),
    read('app/OperationsDashboardScreen.tsx').indexOf('function openSelectedLoadStatsEditor()')),
  /mutateOperationalShiftEvent|addDoc\(/, 'Dashboard Quick Code Change must use the shared Event editor and server transaction');

  for (const relative of [
    'app/dashboard/coverage/coverageSelectors.ts',
    'app/useRoster.ts',
    'app/useRosterCalendar.ts',
    'app/officialScheduleExport.ts',
  ]) {
    checkSource(relative, [
      /approved_schedule_pending_update/,
      /event\.eventType === 'code_change'/,
      /event\.newShiftCode \|\| event\.code/,
    ]);
  }

  checkSource('app/officialScheduleExport.ts', [
    /collection\(db, 'shiftEvents'\)/,
    /where\('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES\)/,
    /writeOfficialScheduleWorkbook/,
    /Print\.printToFileAsync/,
  ]);

  console.log('Events Code Change direct-impact smoke: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
