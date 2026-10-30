import assert from 'node:assert/strict';
import {
  selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts,
} from '../app/dashboard/coverage/coverageSelectors';
import type { DashboardEventImpact } from '../app/dashboard/coverage/coverageTypes';

// Importer can place an ordinary-duty employee in both of these raw arrays.
const date = '2026-10-23';
const employee = {
  employeeId: '7817',
  employeeIdNormalized: '7817',
  employeeName: 'FIXTURE PERSON',
  rosterType: 'cc',
  area: 'cc',
  shift: 'day',
  shiftCode: 'D5',
  shiftLabel: 'CC Day',
};
const source = selectCoverageDayFromDocuments({
  date,
  docs: [{ date, rosterType: 'cc', onDutyStaffDay: [employee], coverageStaff: [employee] }],
  forcedShift: 'DAY',
  currentSlot: { date, shift: 'DAY' },
});
const change: DashboardEventImpact = {
  id: 'change-7817', employeeId: employee.employeeId,
  employeeIdNormalized: employee.employeeIdNormalized,
  employeeName: employee.employeeName,
  eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'operation_closed',
  startDate: date, endDate: date, affectedDates: [date], shift: 'day',
  area: 'gc', originalShiftCode: 'D5', newShiftCode: 'D12', operationalRevision: 1,
};
const moved = selectCoverageDayWithEventImpacts(source, [change]);
const all = [...moved.onDutyStaffDay, ...moved.onDutyStaffNight, ...moved.coverageStaff];
assert.equal(all.filter((item) => item.employeeIdNormalized === employee.employeeId).length, 1,
  'Code Change must not leave an old copy in coverageStaff');
assert.equal(all.filter((item) => item.employeeIdNormalized === employee.employeeId && item.shiftCode === 'D5').length, 0,
  'Old code must disappear from both imported arrays');
assert.equal(all.find((item) => item.employeeIdNormalized === employee.employeeId)?.shiftCode, 'D12',
  'Single destination must have the authorized new code');
const restored = selectCoverageDayWithEventImpacts(source, []);
assert.equal(restored.onDutyStaffDay[0]?.shiftCode, 'D5', 'Cancellation restores raw roster without modifying source');
console.log('PASS 4/4 Code Change dual-import record regression (isolated).');
