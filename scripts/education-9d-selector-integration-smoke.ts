import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { selectCoverageDayFromDocuments, selectCoverageDayWithEventImpacts } from '../app/dashboard/coverage/coverageSelectors';
import { selectEducationCoverageForDate } from '../app/dashboard/educationCalendarContext';
import { getMatchedEducationOrienteesForMember } from '../app/educationOperations/educationTrainerDomain';
const require = createRequire(import.meta.url);
const { _tested: projection } = require('../functions/educationCoverageRead');
const date = '2026-10-22';
let passed = 0;
function check(name: string, run: () => void) { run(); console.log(`PASS ${++passed} ${name}`); }
const staff = { employeeId: '1001', employeeIdNormalized: '1001', employeeName: 'Synthetic Educator', rosterType: 'admin', shiftCode: '9D1', shift: 'day', area: 'education', category: 'educator9d', date };
function base() { return selectCoverageDayFromDocuments({ date, docs: [{ rosterType: 'admin', date, coverageStaff: [staff], onDutyStaffDay: [], onDutyStaffNight: [], orienteeStaff: [] }], currentSlot: { date, shift: 'DAY' } }); }
const count = (day: any) => selectEducationCoverageForDate([day], date).educationStaff.length;
check('Sanitized imported 9D1 staff are selected by actual canonical selector', () => assert.equal(count(base()), 1));
check('Confirmation Sent preserves roster coverage while remaining separate from Acting authorization', () => {
  const impacts = projection.bookingProjection('sent', { employeeId: '1001', status: 'Confirmation Sent', segments: [{ vacationType: 'Annual Leave', from: date, to: date }] }, date, new Set(['1001']));
  assert.equal(impacts.length, 0); assert.equal(count(selectCoverageDayWithEventImpacts(base(), impacts)), 1);
});
check('Confirmed booking removes 9D staff through actual selector without exposing leave reason', () => {
  const impacts = projection.bookingProjection('confirmed', { employeeId: '1001', status: 'Confirmed', segments: [{ vacationType: 'Annual Leave', from: date, to: date }] }, date, new Set(['1001']));
  assert.equal(impacts.length, 1); assert.equal(count(selectCoverageDayWithEventImpacts(base(), impacts)), 0); assert.equal(impacts[0].code, '');
});
check('Medical absence affects count but hides the specific medical type', () => {
  const impact = projection.eventProjection('medical', { employeeId: '1001', eventType: 'sick_leave', status: 'operation_closed', startDate: date, affectedDates: [date], shift: 'day' });
  assert.equal(impact.eventType, 'absence'); assert.equal(count(selectCoverageDayWithEventImpacts(base(), [impact])), 0);
});
check('Code change removes education assignment and preserves canonical shift-code placement', () => {
  const impact = projection.eventProjection('change', { employeeId: '1001', eventType: 'code_change', status: 'operation_closed', affectedDates: [date], shift: 'day', newShiftCode: '9P1', area: 'ambulatory' });
  assert.equal(count(selectCoverageDayWithEventImpacts(base(), [impact])), 0);
});
check('9D overtime for a previously absent roster member enters education coverage', () => {
  const impact = projection.eventProjection('support', { employeeId: '1002', employeeName: 'Synthetic Support', eventType: 'overtime', status: 'operation_closed', affectedDates: [date], startDate: date, shift: 'day', code: '9D2', area: 'education' });
  assert.equal(count(selectCoverageDayWithEventImpacts(base(), [impact])), 2);
});
check('Duplicate confirmed absence does not double-subtract staff', () => {
  const impacts = projection.bookingProjection('confirmed', { employeeId: '1001', status: 'Confirmed', segments: [{ vacationType: 'Annual Leave', from: date, to: date }] }, date, new Set(['1001']));
  assert.equal(count(selectCoverageDayWithEventImpacts(base(), [...impacts, ...impacts])), 0);
});
check('Matching metadata survives sanitized projection for a preceptor/orientee pair', () => {
  const preceptor: any = { employeeId: '3001', employeeName: 'Synthetic Preceptor', shiftCode: 'D1', rosterType: 'cc', area: 'cc', shift: 'day' };
  const projected = projection.projectDocument('cc', date, { exists: true, data: () => ({ orienteeStaff: [{ employeeId: '4001', employeeName: 'Synthetic Orientee', orienteeCode: 'OC1', trainerNumber: 1, trainerScope: 'cc', targetArea: 'cc', targetShift: 'day', sourceRosterType: 'cc', sourceShift: 'day', date }] }) }, Error);
  assert.equal(getMatchedEducationOrienteesForMember(preceptor, 'cc', projected.orienteeStaff, 'day').length, 1);
  assert.equal(getMatchedEducationOrienteesForMember({ ...preceptor, isExcluded: true }, 'cc', projected.orienteeStaff, 'day').length, 0);
});
console.log(JSON.stringify({ passed, failed: 0, productionAccess: false }));
