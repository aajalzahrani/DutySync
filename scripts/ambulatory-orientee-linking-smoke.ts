import assert from 'node:assert/strict';

const contract = require('../functions/shared/domain/scheduleCodes.js');
const functionsMatching = require('../functions/orienteeMatching.js');
import {
  orienteeMatchesTrainer as appOrienteeMatchesTrainer,
  resolveOrienteeTargetContext,
} from '../app/orienteeUtils';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

type AmbulatoryFixture = {
  orienteeCode: string;
  trainerCode: string;
  category: string;
};

const ambulatoryFixtures: AmbulatoryFixture[] = [
  { orienteeCode: 'OBR1', trainerCode: 'BR1', category: 'bronchoscopy' },
  { orienteeCode: 'OP1', trainerCode: 'P1', category: 'pft' },
  { orienteeCode: 'OP7', trainerCode: 'P7', category: 'pft' },
  { orienteeCode: 'OP11', trainerCode: 'P11', category: 'pft' },
  { orienteeCode: 'OP15', trainerCode: 'P15', category: 'pft' },
  { orienteeCode: 'ORH1', trainerCode: 'RH1', category: 'pr' },
  { orienteeCode: 'OAC1', trainerCode: 'C1', category: 'racd' },
];

for (const fixture of ambulatoryFixtures) {
  check(`${fixture.orienteeCode} resolves exactly inside Ambulatory`, () => {
    const resolved = contract.resolveOrienteeTrainerTarget({
      orienteeCode: fixture.orienteeCode,
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
    });
    assert.equal(resolved.valid, true);
    assert.equal(resolved.canonical, true);
    assert.equal(resolved.targetArea, 'ambulatory');
    assert.equal(resolved.targetShift, 'day');
    assert.equal(resolved.derivedTargetTrainerCode, fixture.trainerCode);
    assert.equal(resolved.targetResolutionType, 'special_schedule_code');
    assert.equal(resolved.specialTargetCode, fixture.trainerCode);
    assert.equal(resolved.targetCategory, fixture.category);
    assert.equal(resolved.targetDurationHours, 9);
    assert.deepEqual(resolved.warnings, []);
  });

  check(`${fixture.orienteeCode} classifies as 9-hour Ambulatory orientee`, () => {
    const classified = contract.classifyScheduleCode(fixture.orienteeCode, {
      rosterType: 'ambulatory',
      sourceRosterType: 'ambulatory',
      sourceShift: 'day',
    });
    assert.equal(classified.classification, 'orientee');
    assert.equal(classified.isOrientee, true);
    assert.equal(classified.isWorking, true);
    assert.equal(classified.shift, 'day');
    assert.equal(classified.area, 'ambulatory');
    assert.equal(classified.durationHours, 9);
    assert.equal(classified.orientee?.derivedTargetTrainerCode, fixture.trainerCode);
  });

  check(`${fixture.orienteeCode} exact trainer matches in App and Functions`, () => {
    const entry = {
      orienteeCode: fixture.orienteeCode,
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
    };
    const trainer = {
      shiftCode: fixture.trainerCode,
      shift: 'day',
      rosterType: 'ambulatory',
      area: 'ambulatory',
    };
    const context = resolveOrienteeTargetContext(entry, '2026-08-25', 'day', 'ambulatory');
    assert.equal(context.targetArea, 'ambulatory');
    assert.equal(context.targetShift, 'day');
    assert.equal(context.derivedTargetTrainerCode, fixture.trainerCode);
    assert.equal(appOrienteeMatchesTrainer(trainer, entry, 'ambulatory', 'day'), true);
    assert.equal(functionsMatching.orienteeMatchesTrainer(trainer, entry, 'ambulatory', 'day'), true);
  });

  check(`${fixture.orienteeCode} rejects wrong trainer code`, () => {
    const entry = {
      orienteeCode: fixture.orienteeCode,
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
    };
    const wrongTrainer = {
      shiftCode: fixture.trainerCode === 'P1' ? 'P7' : 'P1',
      shift: 'day',
      rosterType: 'ambulatory',
      area: 'ambulatory',
    };
    assert.equal(appOrienteeMatchesTrainer(wrongTrainer, entry, 'ambulatory', 'day'), false);
    assert.equal(functionsMatching.orienteeMatchesTrainer(wrongTrainer, entry, 'ambulatory', 'day'), false);
  });
}

check('legacy OBR remains BR1', () => {
  const resolved = contract.resolveOrienteeTrainerTarget({
    orienteeCode: 'OBR',
    sourceRosterType: 'cc',
    sourceShift: 'night',
  });
  assert.equal(resolved.valid, true);
  assert.equal(resolved.derivedTargetTrainerCode, 'BR1');
  assert.equal(resolved.targetArea, 'ambulatory');
  assert.equal(resolved.targetShift, 'day');
  assert.equal(resolved.specialTargetCode, 'BR1');
});

for (const fixture of [
  { code: 'OC1', area: 'cc', target: 'D1' },
  { code: 'OC21', area: 'cc', target: 'D21' },
  { code: 'OG1', area: 'gc', target: 'D1' },
  { code: 'OG21', area: 'gc', target: 'D21' },
]) {
  check(`${fixture.code} routed day contract is preserved`, () => {
    const resolved = contract.resolveOrienteeTrainerTarget({
      orienteeCode: fixture.code,
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
    });
    assert.equal(resolved.valid, true);
    assert.equal(resolved.targetResolutionType, 'numeric_trainer');
    assert.equal(resolved.targetArea, fixture.area);
    assert.equal(resolved.targetShift, 'day');
    assert.equal(resolved.derivedTargetTrainerCode, fixture.target);
    assert.equal(resolved.specialTargetCode, null);
  });
}

for (const fixture of [
  { code: 'ONC1', area: 'cc', target: 'N1' },
  { code: 'OCN1', area: 'cc', target: 'N1' },
  { code: 'ONG1', area: 'gc', target: 'N1' },
  { code: 'OGN1', area: 'gc', target: 'N1' },
]) {
  check(`${fixture.code} routed night contract is preserved`, () => {
    const resolved = contract.resolveOrienteeTrainerTarget({
      orienteeCode: fixture.code,
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Night',
      sourceShift: 'night',
    });
    assert.equal(resolved.valid, true);
    assert.equal(resolved.targetResolutionType, 'numeric_trainer');
    assert.equal(resolved.targetArea, fixture.area);
    assert.equal(resolved.targetShift, 'night');
    assert.equal(resolved.derivedTargetTrainerCode, fixture.target);
    assert.equal(resolved.usedAmbulatoryNightSyntax, true);
  });
}

check('OC1 remains CC D1 and never becomes Ambulatory C1', () => {
  const resolved = contract.resolveOrienteeTrainerTarget({
    orienteeCode: 'OC1',
    sourceRosterType: 'ambulatory',
    sourceShift: 'day',
  });
  assert.equal(resolved.targetArea, 'cc');
  assert.equal(resolved.derivedTargetTrainerCode, 'D1');
  assert.notEqual(resolved.derivedTargetTrainerCode, 'C1');
});

for (const code of ['OBR1', 'OP1', 'OP7', 'OP11', 'OP15', 'ORH1', 'OAC1']) {
  check(`${code} exact clinic syntax is Ambulatory-only`, () => {
    const resolved = contract.resolveOrienteeTrainerTarget({
      orienteeCode: code,
      sourceRosterType: 'cc',
      sourceShift: 'day',
    });
    assert.equal(resolved.valid, false);
    assert.equal(resolved.targetResolutionType, 'unsupported');
    assert.equal(resolved.derivedTargetTrainerCode, '');
    assert(resolved.warnings.includes('unsupported_orientee_syntax'));
  });
}

for (const code of ['OR', 'OT', 'OFF']) {
  check(`${code} remains non-orientee`, () => assert.equal(contract.isOrienteeCode(code), false));
}

check('OP7 backend education evaluation auto-matches P7', () => {
  const date = '2026-08-25';
  const coverageDocs = [{
    id: `${date}_ambulatory`,
    date,
    rosterType: 'ambulatory',
    orienteeStaff: [{
      employeeId: 'OR-P7',
      employeeName: 'P7 Orientee',
      orienteeCode: 'OP7',
      shiftCode: 'OP7',
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
      date,
    }],
    onDutyStaffDay: [{
      employeeId: 'TR-P7',
      employeeName: 'P7 Trainer',
      shiftCode: 'P7',
      shift: 'day',
      rosterType: 'ambulatory',
      area: 'pft',
      date,
    }],
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, date, selectedShift: 'day' });
  assert.equal(result.total, 1);
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'matched');
  assert.equal(result.rows[0].trainer?.shiftCode, 'P7');
});

check('OAC1 backend education evaluation auto-matches C1', () => {
  const date = '2026-08-25';
  const coverageDocs = [{
    id: `${date}_ambulatory`,
    date,
    rosterType: 'ambulatory',
    orienteeStaff: [{
      employeeId: 'OR-C1',
      employeeName: 'C1 Orientee',
      orienteeCode: 'OAC1',
      shiftCode: 'OAC1',
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Day',
      sourceShift: 'day',
      date,
    }],
    onDutyStaffDay: [{
      employeeId: 'TR-C1',
      employeeName: 'C1 Trainer',
      shiftCode: 'C1',
      shift: 'day',
      rosterType: 'ambulatory',
      area: 'racd',
      date,
    }],
  }];
  const result = functionsMatching.evaluateEducationMatches({ coverageDocs, date, selectedShift: 'day' });
  assert.equal(result.total, 1);
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'matched');
  assert.equal(result.rows[0].trainer?.shiftCode, 'C1');
});

console.log(`\n${passed} Ambulatory orientee linking checks passed.`);
