import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildDashboardContext } from '../app/dashboard/dashboardContext';
import { SUPERVISOR_CONTACTS, createSupervisorCallUrl } from '../app/dashboard/supervisors/supervisorContacts';
import { selectOnDutySupervisors } from '../app/dashboard/supervisors/supervisorSelectors';
import type { SupervisorCoverageStaff, SupervisorShift, SupervisorSlotShift } from '../app/dashboard/supervisors/supervisorTypes';

let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function member(code: string, name: string, employeeId = name) {
  return { employeeId, employeeIdNormalized: employeeId, employeeName: name, shiftCode: code };
}

function project(shift: SupervisorShift | SupervisorSlotShift, staff: SupervisorCoverageStaff[]) {
  return selectOnDutySupervisors({ coverageDay: { coverageStaff: staff }, shift });
}

async function main() {
  const mixedStaff = [
    member('AD', 'Adult Day'),
    member('PD', 'Pediatric Day'),
    member('DS', 'Day Supervisor'),
    member('NS', 'Night Supervisor'),
    member('D12', 'Ordinary Staff'),
  ];

  await test('Day CC expects AD PD DS and excludes NS', () => {
    const result = project('DAY', mixedStaff);
    assert.deepEqual(result.cc.expectedCodes, ['AD', 'PD', 'DS']);
    assert.deepEqual(result.cc.rows.map((row) => row.code), ['AD', 'PD', 'DS']);
    assert.equal(result.cc.rows.some((row) => row.code === 'NS'), false);
  });

  await test('Night CC expects only NS', () => {
    const result = project('NIGHT', mixedStaff);
    assert.deepEqual(result.cc.expectedCodes, ['NS']);
    assert.deepEqual(result.cc.rows[0].employees.map((item) => item.employeeName), ['Night Supervisor']);
  });

  await test('Day GC expects only DS', () => {
    const result = project('DAY', mixedStaff);
    assert.deepEqual(result.gc.expectedCodes, ['DS']);
    assert.deepEqual(result.gc.rows[0].employees.map((item) => item.employeeName), ['Day Supervisor']);
  });

  await test('Night GC expects only NS', () => {
    const result = project('NIGHT', mixedStaff);
    assert.deepEqual(result.gc.expectedCodes, ['NS']);
    assert.deepEqual(result.gc.rows[0].employees.map((item) => item.employeeName), ['Night Supervisor']);
  });

  await test('before 07:00 uses supplied previous-date Night and current-date Day slots', () => {
    const context = buildDashboardContext({ now: new Date('2026-07-16T02:30:00.000Z'), userRole: 'operation' });
    assert.deepEqual(context.currentSlot, { dateKey: '2026-07-15', shift: 'night' });
    assert.deepEqual(context.nextSlot, { dateKey: '2026-07-16', shift: 'day' });
    assert.deepEqual(project(context.currentSlot.shift, mixedStaff).cc.expectedCodes, ['NS']);
    assert.deepEqual(project(context.nextSlot.shift, mixedStaff).cc.expectedCodes, ['AD', 'PD', 'DS']);
  });

  await test('after 19:00 uses supplied current-date Night and next-date Day slots', () => {
    const context = buildDashboardContext({ now: new Date('2026-07-16T16:30:00.000Z'), userRole: 'operation' });
    assert.deepEqual(context.currentSlot, { dateKey: '2026-07-16', shift: 'night' });
    assert.deepEqual(context.nextSlot, { dateKey: '2026-07-17', shift: 'day' });
    assert.deepEqual(project(context.currentSlot.shift, mixedStaff).gc.expectedCodes, ['NS']);
    assert.deepEqual(project(context.nextSlot.shift, mixedStaff).gc.expectedCodes, ['DS']);
  });

  await test('missing expected code remains an explicit empty row for Not assigned UI', () => {
    const result = project('DAY', []);
    assert.deepEqual(result.cc.rows.map((row) => [row.code, row.employees.length]), [['AD', 0], ['PD', 0], ['DS', 0]]);
    assert.deepEqual(result.gc.rows.map((row) => [row.code, row.employees.length]), [['DS', 0]]);
  });

  await test('multiple employees with one code preserve source order and duplicates', () => {
    const staff = [member('DS', 'Second In Source', '0002'), member('DS', 'First By Name', '0001'), member('DS', 'Second In Source', '0002')];
    const result = project('DAY', staff);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'DS')?.employees.map((item) => item.employeeName), [
      'Second In Source', 'First By Name', 'Second In Source',
    ]);
    assert.equal(result.cc.rows.find((row) => row.code === 'DS')?.employees[0].employeeId, '0002');
  });

  await test('unrelated and approximate codes are excluded', () => {
    const result = project('DAY', [member('D12', 'Ordinary'), member('ADS', 'Approximate'), member('DS ', 'Normalized Exact')]);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'AD')?.employees, []);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'DS')?.employees.map((item) => item.employeeName), ['Normalized Exact']);
  });

  await test('fixed service-line phone constants are exact', () => {
    assert.equal(SUPERVISOR_CONTACTS.adultCc.phoneNumber, '+966539418025');
    assert.equal(SUPERVISOR_CONTACTS.pediatricCc.phoneNumber, '+966539417255');
    assert.equal(SUPERVISOR_CONTACTS.generalCare.phoneNumber, '+966539418024');
  });

  await test('call URL formatting is exact', () => {
    assert.equal(createSupervisorCallUrl(SUPERVISOR_CONTACTS.adultCc.phoneNumber), 'tel:+966539418025');
    assert.equal(createSupervisorCallUrl(SUPERVISOR_CONTACTS.pediatricCc.phoneNumber), 'tel:+966539417255');
    assert.equal(createSupervisorCallUrl(SUPERVISOR_CONTACTS.generalCare.phoneNumber), 'tel:+966539418024');
  });

  await test('selector does not mutate coverageStaff', () => {
    const staff = mixedStaff.map((item) => Object.freeze({ ...item }));
    const before = JSON.stringify(staff);
    selectOnDutySupervisors({ coverageDay: Object.freeze({ coverageStaff: Object.freeze(staff) }), shift: 'DAY' });
    assert.equal(JSON.stringify(staff), before);
  });

  await test('selector boundary has no Firebase React clock or mutation APIs', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'dashboard', 'supervisors', 'supervisorSelectors.ts'), 'utf8');
    assert.doesNotMatch(source, /firebase|firestore|react|new Date\(|Date\.now\(|push\(|splice\(|sort\(/i);
  });

  await test('card confirms calls handles dial failure and exposes accessibility labels', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'dashboard', 'supervisors', 'OnDutySupervisorsCard.tsx'), 'utf8');
    assert.match(source, /Alert\.alert\(contact\.confirmationTitle/);
    assert.match(source, /Linking\.canOpenURL\(url\)/);
    assert.match(source, /Linking\.openURL\(url\)/);
    assert.match(source, /Call unavailable/);
    assert.match(source, /accessibilityLabel=\{contact\.accessibilityLabel\}/);
    assert.match(source, /Not assigned/);
  });

  await test('dashboard inserts card after Coverage without changing coverage selectors', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'OperationsDashboardScreen.tsx'), 'utf8');
    const coverage = source.indexOf('title="Coverage"');
    const supervisors = source.indexOf('title="On-Duty Supervisors"');
    const weekly = source.indexOf('title="Weekly View"');
    assert.ok(coverage >= 0 && supervisors > coverage && weekly > supervisors);
    assert.match(source, /currentSlot\.date/);
    assert.match(source, /shift: currentSlot\.shift/);
    assert.match(source, /coverageDay: today/);
    assert.match(source, /shift: nextSlot\.shift/);
    assert.match(source, /coverageDay: nextCoverage/);
    assert.match(source, /selectCoverageShiftBlock\(/);
  });

  console.log(`\nDashboard supervisors card smoke: ${passed}/${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
