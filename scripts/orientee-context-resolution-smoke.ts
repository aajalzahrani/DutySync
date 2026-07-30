import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';

import {
  isOrienteeCode,
  resolveOrienteeTrainerTarget,
} from '../app/scheduleCodeContract';
import {
  orienteeMatchesTrainer as appOrienteeMatchesTrainer,
  resolveOrienteeTargetContext,
} from '../app/orienteeUtils';

const rosterSync = require('../functions/rosterSync');
const functionsMatching = require('../functions/orienteeMatching');

let passed = 0;

function check(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

type MatrixCase = {
  name: string;
  code: string;
  roster: string;
  shift?: string;
  sheet?: string;
  area: string;
  targetShift: string;
  trainerCode: string;
};

const matrix: MatrixCase[] = [
  { name: 'CC O31 Day', code: 'O31', roster: 'cc', shift: 'day', area: 'cc', targetShift: 'day', trainerCode: 'D31' },
  { name: 'CC O31 Night', code: 'O31', roster: 'cc', shift: 'night', area: 'cc', targetShift: 'night', trainerCode: 'N31' },
  { name: 'CC OC31 Day', code: 'OC31', roster: 'cc', shift: 'day', area: 'cc', targetShift: 'day', trainerCode: 'D31' },
  { name: 'CC OC31 Night', code: 'OC31', roster: 'cc', shift: 'night', area: 'cc', targetShift: 'night', trainerCode: 'N31' },
  { name: 'CC OG12 Day', code: 'OG12', roster: 'cc', shift: 'day', area: 'gc', targetShift: 'day', trainerCode: 'D12' },
  { name: 'CC OG12 Night', code: 'OG12', roster: 'cc', shift: 'night', area: 'gc', targetShift: 'night', trainerCode: 'N12' },
  { name: 'GC O12 Day', code: 'O12', roster: 'gc', shift: 'day', area: 'gc', targetShift: 'day', trainerCode: 'D12' },
  { name: 'GC O12 Night', code: 'O12', roster: 'gc', shift: 'night', area: 'gc', targetShift: 'night', trainerCode: 'N12' },
  { name: 'GC OC31 Day', code: 'OC31', roster: 'gc', shift: 'day', area: 'cc', targetShift: 'day', trainerCode: 'D31' },
  { name: 'GC OC31 Night', code: 'OC31', roster: 'gc', shift: 'night', area: 'cc', targetShift: 'night', trainerCode: 'N31' },
  { name: 'GC OG12 Day', code: 'OG12', roster: 'gc', shift: 'day', area: 'gc', targetShift: 'day', trainerCode: 'D12' },
  { name: 'GC OG12 Night', code: 'OG12', roster: 'gc', shift: 'night', area: 'gc', targetShift: 'night', trainerCode: 'N12' },
  { name: 'AMB OC31 Day', code: 'OC31', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'cc', targetShift: 'day', trainerCode: 'D31' },
  { name: 'AMB OG12 Day', code: 'OG12', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'gc', targetShift: 'day', trainerCode: 'D12' },
  { name: 'AMB ONC31 Night', code: 'ONC31', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'cc', targetShift: 'night', trainerCode: 'N31' },
  { name: 'AMB OCN31 Night', code: 'OCN31', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'cc', targetShift: 'night', trainerCode: 'N31' },
  { name: 'AMB ONG12 Night', code: 'ONG12', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'gc', targetShift: 'night', trainerCode: 'N12' },
  { name: 'AMB OGN12 Night', code: 'OGN12', roster: 'ambulatory', sheet: 'Ambulatory-ED-Tech', area: 'gc', targetShift: 'night', trainerCode: 'N12' },
];

for (const fixture of matrix) {
  check(fixture.name, () => {
    const result = resolveOrienteeTrainerTarget({
      orienteeCode: fixture.code,
      sourceRosterType: fixture.roster,
      sourceSheetName: fixture.sheet,
      sourceShift: fixture.shift,
    });
    assert.equal(result.valid, true);
    assert.equal(result.canonical, true);
    assert.equal(result.targetArea, fixture.area);
    assert.equal(result.targetShift, fixture.targetShift);
    assert.equal(result.derivedTargetTrainerCode, fixture.trainerCode);
    assert.equal((result as any).originalDutyCode, undefined);
  });
}

for (const code of ['ONC31', 'OCN31', 'ONG12', 'OGN12']) {
  check(`${code} outside Ambulatory keeps source Day`, () => {
    const result = resolveOrienteeTrainerTarget({ orienteeCode: code, sourceRosterType: 'cc', sourceShift: 'day' });
    assert.equal(result.valid, true);
    assert.equal(result.canonical, false);
    assert.equal(result.targetShift, 'day');
    assert.equal(result.derivedTargetTrainerCode, code.includes('G') ? 'D12' : 'D31');
    assert(result.warnings.includes('legacy_n_syntax_outside_ambulatory'));
  });
}

check('source sheet resolves CC shift and overrides legacy N syntax', () => {
  const result = resolveOrienteeTrainerTarget({
    orienteeCode: 'ONC31',
    sourceRosterType: 'cc',
    sourceSheetName: 'Day',
  });
  assert.equal(result.sourceShift, 'day');
  assert.equal(result.targetShift, 'day');
  assert.equal(result.derivedTargetTrainerCode, 'D31');
});

check('O without number is valid and unassigned', () => {
  const result = resolveOrienteeTrainerTarget({ orienteeCode: 'O', sourceRosterType: 'cc', sourceShift: 'day' });
  assert.equal(result.valid, true);
  assert.equal(result.trainerNumber, '');
  assert.equal(result.derivedTargetTrainerCode, '');
  assert(result.warnings.includes('trainer_number_missing'));
});

for (const code of ['OFF', 'OR', 'OT', 'INVALID']) {
  check(`${code} is not a valid orientee target`, () => {
    const result = resolveOrienteeTrainerTarget({ orienteeCode: code, sourceRosterType: 'cc', sourceShift: 'day' });
    assert.equal(result.valid, false);
    assert.equal(result.derivedTargetTrainerCode, '');
  });
}

check('unsupported O syntax remains unresolved', () => {
  const result = resolveOrienteeTrainerTarget({ orienteeCode: 'O12XX', sourceRosterType: 'cc', sourceSheetName: 'Supervisors' });
  assert.equal(result.valid, false);
  assert.equal(result.derivedTargetTrainerCode, '');
  assert(result.warnings.includes('unsupported_orientee_syntax'));
});

const specialParsingCases = [
  { code: 'O12AD', target: 'AD', metadata: '12', area: 'cc', category: 'supervisor_day', duration: 12 },
  { code: 'O1AD', target: 'AD', metadata: '1', area: 'cc', category: 'supervisor_day', duration: 12 },
  { code: 'O999AD', target: 'AD', metadata: '999', area: 'cc', category: 'supervisor_day', duration: 12 },
  { code: 'O12DS', target: 'DS', metadata: '12', area: 'cc', category: 'supervisor_day', duration: 12 },
  { code: 'O12PD', target: 'PD', metadata: '12', area: 'cc', category: 'supervisor_day', duration: 12 },
  { code: 'OBR', target: 'BR1', metadata: '', area: 'ambulatory', category: 'bronchoscopy', duration: 9 },
];

for (const fixture of specialParsingCases) {
  check(`${fixture.code} resolves exact special schedule target`, () => {
    const result = resolveOrienteeTrainerTarget({
      orienteeCode: fixture.code,
      sourceRosterType: 'cc',
      sourceSheetName: 'Supervisors',
    });
    assert.equal(result.valid, true);
    assert.equal(result.canonical, true);
    assert.equal(result.targetResolutionType, 'special_schedule_code');
    assert.equal(result.specialTargetCode, fixture.target);
    assert.equal(result.derivedTargetTrainerCode, fixture.target);
    assert.equal(result.orienteeMetadataNumber, fixture.metadata);
    assert.equal(result.trainerNumber, '');
    assert.equal(result.targetArea, fixture.area);
    assert.equal(result.targetShift, 'day');
    assert.equal(result.targetCategory, fixture.category);
    assert.equal(result.targetDurationHours, fixture.duration);
    assert.notEqual(result.derivedTargetTrainerCode, 'D12');
    assert.equal((result as any).originalDutyCode, undefined);
  });
}

check('special targets have exact App and Functions automatic matching', () => {
  const cases = [
    { orienteeCode: 'O12AD', targetCode: 'AD', wrongCodes: ['DS'] },
    { orienteeCode: 'O12DS', targetCode: 'DS', wrongCodes: ['AD'] },
    { orienteeCode: 'O12PD', targetCode: 'PD', wrongCodes: ['AD'] },
    { orienteeCode: 'OBR', targetCode: 'BR1', wrongCodes: ['BR', 'P1'] },
  ];
  for (const fixture of cases) {
    const entry = {
      orienteeCode: fixture.orienteeCode,
      sourceRosterType: 'cc',
      sourceSheetName: 'Supervisors',
    };
    const resolved = resolveOrienteeTrainerTarget(entry);
    const exact = { shiftCode: fixture.targetCode, shift: 'day', rosterType: 'cc' };
    assert.equal(appOrienteeMatchesTrainer(exact, entry, resolved.targetArea, resolved.targetShift), true);
    assert.equal(functionsMatching.orienteeMatchesTrainer(exact, entry, resolved.targetArea, resolved.targetShift), true);
    for (const wrongCode of fixture.wrongCodes) {
      const wrong = { shiftCode: wrongCode, shift: 'day', rosterType: 'cc' };
      assert.equal(appOrienteeMatchesTrainer(wrong, entry, resolved.targetArea, resolved.targetShift), false);
      assert.equal(functionsMatching.orienteeMatchesTrainer(wrong, entry, resolved.targetArea, resolved.targetShift), false);
    }
    const wrongShift = { shiftCode: fixture.targetCode, shift: 'night', rosterType: 'cc' };
    assert.equal(appOrienteeMatchesTrainer(wrongShift, entry, resolved.targetArea, resolved.targetShift), false);
    assert.equal(functionsMatching.orienteeMatchesTrainer(wrongShift, entry, resolved.targetArea, resolved.targetShift), false);
  }
});

check('App and Functions context adapters match shared resolution', () => {
  const entry = { orienteeCode: 'OG12', sourceRosterType: 'cc', sourceSheetName: 'Night', sourceShift: 'night' };
  const app = resolveOrienteeTargetContext(entry, '2026-07-12', 'day', 'education');
  const functions = functionsMatching.resolveTargetContext(entry, '2026-07-12', 'day', 'education');
  assert.deepEqual(
    { area: app.targetArea, shift: app.targetShift, code: app.derivedTargetTrainerCode },
    { area: functions.targetArea, shift: functions.targetShift, code: functions.derivedTargetTrainerCode },
  );
  assert.deepEqual(
    { area: app.targetArea, shift: app.targetShift, code: app.derivedTargetTrainerCode },
    { area: 'gc', shift: 'night', code: 'N12' },
  );
});

check('automatic matching requires exact code, area, and shift in App and Functions', () => {
  const entry = { orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' };
  const exact = { shiftCode: 'D31', shift: 'day', rosterType: 'cc' };
  const wrongArea = { shiftCode: 'D31', shift: 'day', rosterType: 'gc' };
  const wrongShift = { shiftCode: 'N31', shift: 'night', rosterType: 'cc' };
  assert.equal(appOrienteeMatchesTrainer(exact, entry, 'cc', 'day'), true);
  assert.equal(functionsMatching.orienteeMatchesTrainer(exact, entry, 'cc', 'day'), true);
  assert.equal(appOrienteeMatchesTrainer(wrongArea, entry, 'cc', 'day'), false);
  assert.equal(functionsMatching.orienteeMatchesTrainer(wrongArea, entry, 'cc', 'day'), false);
  assert.equal(appOrienteeMatchesTrainer(wrongShift, entry, 'cc', 'day'), false);
  assert.equal(functionsMatching.orienteeMatchesTrainer(wrongShift, entry, 'cc', 'day'), false);
});

const date = '2026-07-12';
const sharedTrainerCoverage = [{
  rosterType: 'cc',
  orienteeStaff: [
    { employeeId: 'OR-1', employeeName: 'Orientee One', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' },
    { employeeId: 'OR-2', employeeName: 'Orientee Two', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' },
  ],
  onDutyStaffDay: [{ employeeId: 'T-31', employeeName: 'Trainer', shiftCode: 'D31', shift: 'day', rosterType: 'cc' }],
}];

check('one trainer can automatically satisfy multiple orientees', () => {
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs: sharedTrainerCoverage, date, selectedShift: 'day' });
  assert.equal(result.total, 2);
  assert.equal(result.matched, 2);
});

check('manual cross-area same-shift assignment remains valid', () => {
  const coverageDocs = [{
    rosterType: 'cc',
    orienteeStaff: [{ employeeId: 'OR-1', employeeName: 'Orientee', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' }],
    onDutyStaffDay: [{ employeeId: 'GC-1', employeeName: 'GC Trainer', shiftCode: 'D12', shift: 'day', rosterType: 'gc' }],
  }];
  const manualAssignments = [{
    date,
    status: 'active',
    orienteeKey: `${date}|cc|day|O31|or-1`,
    trainerEmployeeId: 'GC-1',
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, manualAssignments, date, selectedShift: 'day' });
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'manual');
});

check('manual wrong-shift assignment remains invalid', () => {
  const coverageDocs = [{
    rosterType: 'cc',
    orienteeStaff: [{ employeeId: 'OR-1', employeeName: 'Orientee', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' }],
    onDutyStaffNight: [{ employeeId: 'N-1', employeeName: 'Night Trainer', shiftCode: 'N31', shift: 'night', rosterType: 'cc' }],
  }];
  const manualAssignments = [{
    date,
    status: 'active',
    orienteeKey: `${date}|cc|day|O31|or-1`,
    trainerEmployeeId: 'N-1',
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, manualAssignments, date, selectedShift: 'day' });
  assert.equal(result.matched, 0);
  assert.equal(result.rows[0].status, 'unmatched');
});

check('automatic wrong-area trainer remains unmatched', () => {
  const coverageDocs = [{
    rosterType: 'cc',
    orienteeStaff: [{ employeeId: 'OR-1', employeeName: 'Orientee', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day' }],
    onDutyStaffDay: [{ employeeId: 'GC-31', employeeName: 'GC Trainer', shiftCode: 'D31', shift: 'day', rosterType: 'gc' }],
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, date, selectedShift: 'day' });
  assert.equal(result.matched, 0);
  assert.equal(result.rows[0].status, 'unmatched');
});

check('automatic matching rejects wrong-date orientee and trainer rows', () => {
  const coverageDocs = [{
    date,
    rosterType: 'cc',
    orienteeStaff: [
      { employeeId: 'OR-1', employeeName: 'Current Orientee', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day', date },
      { employeeId: 'OR-2', employeeName: 'Old Orientee', orienteeCode: 'O31', sourceRosterType: 'cc', sourceSheetName: 'Day', sourceShift: 'day', date: '2026-07-11' },
    ],
    onDutyStaffDay: [
      { employeeId: 'OLD-31', employeeName: 'Old Trainer', shiftCode: 'D31', shift: 'day', rosterType: 'cc', date: '2026-07-11' },
    ],
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, date, selectedShift: 'day' });
  assert.equal(result.total, 1);
  assert.equal(result.matched, 0);
});

check('special automatic matching rejects wrong-date target employee', () => {
  const coverageDocs = [{
    date,
    rosterType: 'cc',
    orienteeStaff: [{
      employeeId: 'OR-AD', employeeName: 'Supervisor Orientee', orienteeCode: 'O12AD',
      sourceRosterType: 'cc', sourceSheetName: 'Supervisors', date,
    }],
    onDutyStaffDay: [{
      employeeId: 'AD-OLD', employeeName: 'Old AD', shiftCode: 'AD', shift: 'day', rosterType: 'cc', date: '2026-07-11',
    }],
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, date, selectedShift: 'day' });
  assert.equal(result.total, 1);
  assert.equal(result.matched, 0);
  assert.equal(result.rows[0].status, 'unmatched');
});

type LocalVerification = {
  oCodeRows: { cc: number; gc: number; ambulatory: number };
  resolvedCanonically: number;
  legacyNSyntax: number;
  specialScheduleCodeRows: number;
  unresolved: number;
  unresolvedCodePatterns: string[];
  noncanonicalOutsideAmbulatory: string[];
};

function verifyLocalRosters(): LocalVerification {
  const inputDir = path.resolve(__dirname, '../audit-input-period5');
  const files = fs.readdirSync(inputDir).filter((name) => /\.xlsx$/i.test(name));
  const inputs = [
    { roster: 'cc', match: /\(CC\)\.xlsx$/i },
    { roster: 'gc', match: /\(GC\)\.xlsx$/i },
    { roster: 'ambulatory', match: /Ambulatory-ED-Tech/i },
  ];
  const result: LocalVerification = {
    oCodeRows: { cc: 0, gc: 0, ambulatory: 0 },
    resolvedCanonically: 0,
    legacyNSyntax: 0,
    specialScheduleCodeRows: 0,
    unresolved: 0,
    unresolvedCodePatterns: [],
    noncanonicalOutsideAmbulatory: [],
  };
  const unresolvedPatterns = new Set<string>();
  const noncanonicalOutside = new Set<string>();

  for (const input of inputs) {
    const fileName = files.find((name) => input.match.test(name));
    assert(fileName, `Missing local ${input.roster} workbook`);
    const workbook = XLSX.readFile(path.join(inputDir, fileName));
    const rows = rosterSync.__debug.parseWorkbook(workbook, input.roster, fileName);
    for (const row of rows) {
      if (!isOrienteeCode(row.shiftCode)) continue;
      result.oCodeRows[input.roster as keyof LocalVerification['oCodeRows']] += 1;
      const resolution = resolveOrienteeTrainerTarget({
        orienteeCode: row.shiftCode,
        sourceRosterType: input.roster,
        sourceSheetName: row.sourceSheetName,
        sourceShift: row.sourceShift,
      });
      assert.notEqual(row.shiftType, 'OFF', `${input.roster} ${row.shiftCode} was incorrectly stored as OFF`);
      if (resolution.targetShift === 'day') {
        assert.equal(row.shiftType, 'DAY_SHIFT');
        assert.equal(row.startTime, '07:00');
      }
      if (resolution.targetShift === 'night') {
        assert.equal(row.shiftType, 'NIGHT_SHIFT');
        assert.equal(row.startTime, '19:00');
        assert.equal(row.endTime, '07:00');
      }
      if (resolution.valid && resolution.canonical && resolution.derivedTargetTrainerCode) {
        result.resolvedCanonically += 1;
      }
      if (resolution.usedAmbulatoryNightSyntax || resolution.warnings.includes('legacy_n_syntax_outside_ambulatory')) {
        result.legacyNSyntax += 1;
      }
      if (resolution.targetResolutionType === 'special_schedule_code') {
        result.specialScheduleCodeRows += 1;
      }
      if (!resolution.derivedTargetTrainerCode) {
        result.unresolved += 1;
        unresolvedPatterns.add(resolution.normalizedOrienteeCode);
      }
      if (input.roster !== 'ambulatory' && !resolution.canonical) {
        noncanonicalOutside.add(resolution.normalizedOrienteeCode);
      }
    }
  }

  result.unresolvedCodePatterns = [...unresolvedPatterns].sort();
  result.noncanonicalOutsideAmbulatory = [...noncanonicalOutside].sort();
  return result;
}

const localVerification = verifyLocalRosters();
check('local roster verification found O-code rows without exposing identity data', () => {
  assert(localVerification.oCodeRows.cc > 0);
  assert(localVerification.oCodeRows.ambulatory > 0);
  assert(localVerification.resolvedCanonically > 0);
  assert.equal(Object.values(localVerification.oCodeRows).reduce((sum, count) => sum + count, 0), 209);
  assert.equal(localVerification.specialScheduleCodeRows, 14);
  assert.equal(localVerification.unresolved, 0);
  assert.deepEqual(localVerification.unresolvedCodePatterns, []);
});

console.log('\nLOCAL_ROSTER_VERIFICATION');
console.log(JSON.stringify(localVerification, null, 2));
console.log(`\n${passed} orientee context resolution checks passed.`);
