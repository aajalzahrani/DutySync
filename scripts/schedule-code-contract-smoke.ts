import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const contract = require('../functions/shared/domain/scheduleCodes.js');
const rosterSync = require('../functions/rosterSync.js');

let passed = 0;

function check(name: string, assertion: () => void) {
  assertion();
  passed += 1;
  console.log(`PASS ${name}`);
}

function expectClassification(code: string, expected: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const actual = contract.classifyScheduleCode(code, options);
  Object.entries(expected).forEach(([key, value]) => assert.deepEqual(actual[key], value, `${code}.${key}`));
}

for (const [code, shift, area] of [
  ['DCC', 'day', 'cc'],
  ['NCC', 'night', 'cc'],
  ['DGC', 'day', 'gc'],
  ['NGC', 'night', 'gc'],
] as const) {
  check(`${code} composite coverage`, () => expectClassification(code, { shift, area, durationHours: 12, isWorking: true }));
}

for (const [code, shift] of [['D40', 'day'], ['D45', 'day'], ['N40', 'night'], ['N45', 'night']] as const) {
  check(`${code} exact ER range`, () => expectClassification(code, { shift, area: 'er', classification: 'er_coverage' }));
}
for (const code of ['D46', 'N46']) {
  check(`${code} is not ER`, () => assert.notEqual(contract.classifyScheduleCode(code).area, 'er'));
}

check('D50 ER CCTT + Bronch Day', () => expectClassification('D50', { shift: 'day', area: 'er', classification: 'er_coverage', displayLabel: 'D50 CCTT + Bronch' }));
check('N50 ER CCTT + Bronch Night', () => expectClassification('N50', { shift: 'night', area: 'er', classification: 'er_coverage', displayLabel: 'N50 CCTT + Bronch' }));
check('GDS is GC Day supervisor even from CC source', () => expectClassification('GDS', { shift: 'day', area: 'gc', classification: 'supervisor', isWorking: true }, { rosterType: 'cc', sourceRosterType: 'cc' }));
check('GNS is GC Night supervisor even from CC source', () => expectClassification('GNS', { shift: 'night', area: 'gc', classification: 'supervisor', isWorking: true }, { rosterType: 'cc', sourceRosterType: 'cc' }));
check('DS keeps source roster area', () => expectClassification('DS', { shift: 'day', area: 'cc', classification: 'supervisor' }, { rosterType: 'cc' }));
check('NS keeps source roster area', () => expectClassification('NS', { shift: 'night', area: 'gc', classification: 'supervisor' }, { rosterType: 'gc' }));

for (const code of ['DA', 'DA1', 'DA2', 'DA10']) {
  check(`${code} Respiratory Assistance`, () => expectClassification(code, {
    classification: 'respiratory_assistance',
    shift: 'day',
    area: 'respiratory_assistance',
    durationHours: 12,
  }));
}
check('DAN remains unknown', () => expectClassification('DAN', { recognized: false, classification: 'unknown', shift: null }));

check('OR precedence and duty', () => expectClassification('OR', {
  classification: 'operation_room_rotation', isWorking: true, isOrientee: false, durationHours: 9, isNineDuty: true,
}));
check('OT precedence and overtime', () => expectClassification('OT', {
  classification: 'overtime', isWorking: false, isOrientee: false, isNineDuty: false,
}));
check('OFF precedence', () => expectClassification('OFF', { classification: 'off', isWorking: false, isOrientee: false }));

for (const code of ['PMAH', 'GRADUATION']) {
  check(`${code} out of service`, () => expectClassification(code, { isOutOfService: true, isWorking: false, isOrientee: false }));
}
check('first PMAH date wins', () => assert.deepEqual(
  contract.findFirstOutOfServiceDate({ '2026-07-13': 'D1', '2026-07-14': 'PMAH', '2026-07-15': 'PMAH' }),
  { effectiveDate: '2026-07-14', sourceCode: 'PMAH' },
));
check('first GRADUATION date wins regardless of input order', () => assert.deepEqual(
  contract.findFirstOutOfServiceDate({ '2026-07-16': 'GRADUATION', '2026-07-14': 'GRADUATION', '2026-07-13': 'N1' }),
  { effectiveDate: '2026-07-14', sourceCode: 'GRADUATION' },
));
check('cutoff starts on effective date', () => {
  const cutoff = { effectiveDate: '2026-07-14', sourceCode: 'PMAH' };
  assert.equal(contract.isDateOnOrAfterCutoff('2026-07-13', cutoff), false);
  assert.equal(contract.isDateOnOrAfterCutoff('2026-07-14', cutoff), true);
  assert.equal(contract.isDateOnOrAfterCutoff('2026-07-15', cutoff), true);
});

for (const code of ['9D1', '9D7', '9D01']) {
  check(`${code} valid Education`, () => expectClassification(code, { isEducationDuty: true, area: 'education', durationHours: 9 }));
}
for (const code of ['9D', '9DA']) {
  check(`${code} generic 9-duty but not Education`, () => expectClassification(code, { isNineDuty: true, isEducationDuty: false }));
}

const census = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../audit-output/dashboard-code-census.json'), 'utf8'));
const startsWith9 = census.startsWith9 as string[];
check('all observed starts-with-9 census codes are 9-duty', () => {
  assert(startsWith9.length > 0);
  startsWith9.forEach((code) => assert.equal(contract.isNineDutyCode(code), true, code));
});

for (const code of ['ED', 'P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1', 'OR']) {
  check(`${code} exact 9-duty equivalent`, () => assert.equal(contract.isNineDutyCode(code), true));
}
for (const code of ['BR', 'RH', 'CC', 'GC', 'OT', 'O9', 'PB9']) {
  check(`${code} excluded from 9-duty`, () => assert.equal(contract.isNineDutyCode(code), false));
}

for (const code of ['O', 'O21', 'OC21', 'ONG21']) {
  check(`${code} orientee`, () => assert.equal(contract.isOrienteeCode(code), true));
}
for (const code of ['OR', 'OT', 'OFF']) {
  check(`${code} is not orientee`, () => assert.equal(contract.isOrienteeCode(code), false));
}

check('unknown stays explicitly unknown and non-working', () => expectClassification('NOT_APPROVED', {
  recognized: false, classification: 'unknown', shift: null, isWorking: false,
}));
check('original duty is never inferred from O-code text', () => {
  assert.equal(contract.isNineDutyCode('O9'), false);
  assert.equal(contract.parseOrienteeCode('O9', { sourceArea: 'cc' }).trainerNumber, '9');
});
check('all 157 observed census codes have canonical classifications', () => {
  const observed = census.records.filter((record: any) => record.rosterOccurrenceCount > 0);
  assert.equal(observed.length, 157);
  const unknown = observed.filter((record: any) => !contract.classifyScheduleCode(record.normalizedCode, {
    rosterType: record.evidence.find((item: any) => item.rosterType)?.rosterType,
  }).recognized);
  assert.deepEqual(unknown.map((record: any) => record.normalizedCode), []);
});

check('Functions adapter follows canonical approved cases', () => {
  const analyze = rosterSync.__debug.analyzeCoverageCode;
  assert.deepEqual({ shift: analyze('D50', 'cc').shift, area: analyze('D50', 'cc').area }, { shift: 'day', area: 'er' });
  assert.deepEqual({ shift: analyze('DA2', 'ambulatory').shift, area: analyze('DA2', 'ambulatory').area }, { shift: 'day', area: 'respiratory_assistance' });
  assert.equal(analyze('OR', 'admin').isOrientee, false);
  assert.equal(analyze('OT', 'admin').isOrientee, false);
  assert.equal(analyze('PMAH', 'cc').isOutOfService, true);
});

console.log(`\n${passed} canonical schedule-code contract checks passed.`);
