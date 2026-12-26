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

function member(code: string, name: string, employeeId = name, rosterType: 'cc' | 'gc' = 'cc') {
  return { employeeId, employeeIdNormalized: employeeId, employeeName: name, rosterType, shiftCode: code };
}

function project(shift: SupervisorShift | SupervisorSlotShift, staff: SupervisorCoverageStaff[]) {
  return selectOnDutySupervisors({ coverageDay: { coverageStaff: staff }, shift });
}

async function main() {
  const mixedStaff = [
    member('AD', 'Adult Day'),
    member('PD', 'Pediatric Day'),
    member('DS', 'CC Day Supervisor'),
    member('AN', 'Adult Night'),
    member('PN', 'Pediatric Night'),
    member('NS', 'CC Night Supervisor'),
    member('DS', 'GC Day Supervisor', 'GC-DS', 'gc'),
    member('GDS', 'GC Cross Day Supervisor', 'GC-GDS', 'cc'),
    member('NS', 'GC Night Supervisor', 'GC-NS', 'gc'),
    member('GNS', 'GC Cross Night Supervisor', 'GC-GNS', 'cc'),
    member('D12', 'Ordinary Staff'),
  ];

  await test('Day CC expects AD PD DS and excludes NS', () => {
    const result = project('DAY', mixedStaff);
    assert.deepEqual(result.cc.expectedCodes, ['AD', 'PD', 'DS']);
    assert.deepEqual(result.cc.rows.map((row) => row.code), ['AD', 'PD', 'DS']);
    assert.deepEqual(result.cc.rows.flatMap((row) => row.employees.map((item) => item.employeeName)), [
      'Adult Day', 'Pediatric Day', 'CC Day Supervisor',
    ]);
    assert.equal(result.cc.rows.some((row) => row.code === 'NS'), false);
  });

  await test('Night CC expects AN PN NS in exact order and matches all three codes', () => {
    const result = project('NIGHT', mixedStaff);
    assert.deepEqual(result.cc.expectedCodes, ['AN', 'PN', 'NS']);
    assert.deepEqual(result.cc.rows.map((row) => row.code), ['AN', 'PN', 'NS']);
    assert.deepEqual(result.cc.rows.map((row) => row.employees.map((item) => item.employeeName)), [
      ['Adult Night'],
      ['Pediatric Night'],
      ['CC Night Supervisor'],
    ]);
  });

  await test('Day GC expects DS and GDS, including GDS sourced from CC', () => {
    const result = project('DAY', mixedStaff);
    assert.deepEqual(result.gc.expectedCodes, ['DS', 'GDS']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'DS')?.employees.map((item) => item.employeeName), ['GC Day Supervisor']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'GDS')?.employees.map((item) => item.employeeName), ['GC Cross Day Supervisor']);
  });

  await test('Night GC expects NS and GNS, including GNS sourced from CC', () => {
    const result = project('NIGHT', mixedStaff);
    assert.deepEqual(result.gc.expectedCodes, ['NS', 'GNS']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'NS')?.employees.map((item) => item.employeeName), ['GC Night Supervisor']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'GNS')?.employees.map((item) => item.employeeName), ['GC Cross Night Supervisor']);
  });

  await test('same Day code in both tables remains isolated to its own section', () => {
    const result = project('DAY', [
      member('DS', 'CC DS', 'CC-DS', 'cc'),
      member('DS', 'GC DS', 'GC-DS', 'gc'),
    ]);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'DS')?.employees.map((item) => item.employeeName), ['CC DS']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'DS')?.employees.map((item) => item.employeeName), ['GC DS']);
  });

  await test('same Night code in both tables remains isolated to its own section', () => {
    const result = project('NIGHT', [
      member('NS', 'CC NS', 'CC-NS', 'cc'),
      member('NS', 'GC NS', 'GC-NS', 'gc'),
    ]);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'NS')?.employees.map((item) => item.employeeName), ['CC NS']);
    assert.deepEqual(result.gc.rows.find((row) => row.code === 'NS')?.employees.map((item) => item.employeeName), ['GC NS']);
  });

  await test('before 07:00 uses supplied previous-date Night and current-date Day slots', () => {
    const context = buildDashboardContext({ now: new Date('2026-07-16T02:30:00.000Z'), userRole: 'operation' });
    assert.deepEqual(context.currentSlot, { dateKey: '2026-07-15', shift: 'night' });
    assert.deepEqual(context.nextSlot, { dateKey: '2026-07-16', shift: 'day' });
    assert.deepEqual(project(context.currentSlot.shift, mixedStaff).cc.expectedCodes, ['AN', 'PN', 'NS']);
    assert.deepEqual(project(context.nextSlot.shift, mixedStaff).cc.expectedCodes, ['AD', 'PD', 'DS']);
  });

  await test('after 19:00 uses supplied current-date Night and next-date Day slots', () => {
    const context = buildDashboardContext({ now: new Date('2026-07-16T16:30:00.000Z'), userRole: 'operation' });
    assert.deepEqual(context.currentSlot, { dateKey: '2026-07-16', shift: 'night' });
    assert.deepEqual(context.nextSlot, { dateKey: '2026-07-17', shift: 'day' });
    assert.deepEqual(project(context.currentSlot.shift, mixedStaff).gc.expectedCodes, ['NS', 'GNS']);
    assert.deepEqual(project(context.nextSlot.shift, mixedStaff).gc.expectedCodes, ['DS', 'GDS']);
  });

  await test('missing correct-table code does not fall back to the other table', () => {
    const expectedCodes = ['AN', 'PN', 'NS'] as const;
    for (const missingCode of expectedCodes) {
      const availableStaff = expectedCodes
        .filter((code) => code !== missingCode)
        .map((code) => member(code, `${code} Employee`));
      availableStaff.push(member(missingCode, `Wrong-table ${missingCode}`, `GC-${missingCode}`, 'gc'));
      const result = project('NIGHT', availableStaff);
      assert.equal(result.cc.rows.find((row) => row.code === missingCode)?.employees.length, 0);
    }
    const gcMissing = project('NIGHT', [member('NS', 'CC NS only', 'CC-NS', 'cc')]);
    assert.equal(gcMissing.gc.rows.find((row) => row.code === 'NS')?.employees.length, 0);
    const cardSource = fs.readFileSync(path.join(process.cwd(), 'app', 'dashboard', 'supervisors', 'OnDutySupervisorsCard.tsx'), 'utf8');
    assert.match(cardSource, /employee\?\.employeeName \|\| \(namesLimited \? 'Names unavailable' : 'Not assigned'\)/);
  });

  await test('multiple correct-table employees preserve source order and exclude other-table matches', () => {
    const staff = [
      member('AN', 'Second In Source', '0002', 'cc'),
      member('AN', 'Wrong-table Between', 'GC-AN', 'gc'),
      member('AN', 'First By Name', '0001', 'cc'),
      member('AN', 'Second In Source', '0002', 'cc'),
    ];
    const result = project('NIGHT', staff);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'AN')?.employees.map((item) => item.employeeName), [
      'Second In Source', 'First By Name', 'Second In Source',
    ]);
    assert.equal(result.cc.rows.find((row) => row.code === 'AN')?.employees[0].employeeId, '0002');
  });

  await test('normalized exact matching excludes prefix and approximate Night codes', () => {
    const result = project('NIGHT', [
      member('an ', 'Normalized AN'),
      member('AN1', 'AN Prefix'),
      member('PNS', 'PN Approximate'),
      member('NSS', 'NS Approximate'),
    ]);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'AN')?.employees.map((item) => item.employeeName), ['Normalized AN']);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'PN')?.employees, []);
    assert.deepEqual(result.cc.rows.find((row) => row.code === 'NS')?.employees, []);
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
    assert.match(source, /effectiveSupervisorArea\(member\) === 'cc'/);
    assert.match(source, /effectiveSupervisorArea\(member\) === 'gc'/);
    assert.match(source, /code === 'GDS' \|\| code === 'GNS'/);
    assert.doesNotMatch(source, /firebase|firestore|getDoc|getDocs|setDoc|updateDoc|onSnapshot|query\(|cache|new Date\(|Date\.now\(|push\(|splice\(|sort\(/i);
  });

  await test('card confirms calls handles dial failure and exposes accessibility labels', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'dashboard', 'supervisors', 'OnDutySupervisorsCard.tsx'), 'utf8');
    assert.match(source, /selectOnDutySupervisors\(\{ coverageDay: slot\.coverageDay, shift: slot\.shift \}\)/);
    assert.match(source, /Alert\.alert\(contact\.confirmationTitle/);
    assert.match(source, /Linking\.canOpenURL\(url\)/);
    assert.match(source, /Linking\.openURL\(url\)/);
    assert.match(source, /Call unavailable/);
    assert.match(source, /accessibilityLabel=\{contact\.accessibilityLabel\}/);
    assert.match(source, /Not assigned/);
    assert.match(source, /style=\{styles\.groups\}/);
    assert.match(source, /style=\{styles\.columnDivider\}/);
    assert.match(source, /\{contact\.phoneNumber\}/);
    assert.match(source, /backgroundColor: colors\.coral/);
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
