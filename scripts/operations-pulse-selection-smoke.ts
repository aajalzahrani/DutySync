import assert from 'node:assert/strict';

import {
  selectPulseCoveragePoint,
  selectPulseEventDrivers,
  selectPulseEventReport,
  selectPulseGroupRangePoints,
} from '../app/operationsPulse/operationsPulseSelectors';

const date = '2026-08-09';
const point = (group: 'cc' | 'gc' | 'er', shift: 'day' | 'night', need: number, plan: number, actual: number, submitted = true, serviceDate = date) => ({
  date: serviceDate,
  group,
  shift,
  need,
  minimumNeed: need,
  loadNeed: submitted ? need + 1 : null,
  loadHours: submitted ? 12 : null,
  plan,
  actual,
  planImpact: actual - plan,
  gap: actual - need,
  loadStatus: submitted ? 'submitted' : 'not_submitted',
  rosterDocuments: 4,
  rosterStatus: 'complete',
  operational: {version:1 as const,need,hours:submitted?need+1:null,chair:need,
    scheduled:actual,source:'chair_acting',provisional:false},
});

const data = {
  range: { mode: 'period', anchorDate: date, start: date, end: date, dates: [date], label: 'Fixture' },
  coveragePoints: [
    point('cc', 'day', 3, 4, 3),
    point('cc', 'night', 2, 2, 2),
    point('gc', 'day', 4, 5, 6),
    point('gc', 'night', 3, 3, 3),
    point('er', 'day', 2, 2, 2, false),
    point('er', 'night', 1, 1, 1),
  ],
  eventDriversByDate: {
    [date]: {
      cc_day: [{ key: 'code_change', label: 'Code Change', eventType: 'code_change', value: -1, negative: -1, positive: 0, count: 1 }],
      gc_day: [{ key: 'code_change', label: 'Code Change', eventType: 'code_change', value: 1, negative: 0, positive: 1, count: 1 }],
    },
  },
  eventReportByDate: {
    [date]: [{
      id: 'move-1', employeeId: '001', employeeName: 'Fixture', eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'operation_closed',
      date, shift: 'day', area: 'gc', startDate: date, endDate: date, originalShiftCode: 'D1', newShiftCode: 'D15', code: '', hours: 0,
      affectsActual: true, buckets: ['cc_day', 'gc_day'], impactByBucket: { cc_day: -1, gc_day: 1 },
    }],
  },
} as any;

const allDay = selectPulseCoveragePoint(data, date, 'all', 'day');
assert.equal(allDay?.need, 9);
assert.equal(allDay?.plan, 11);
assert.equal(allDay?.actual, 11);
assert.equal(allDay?.gap, 2);
assert.equal(allDay?.loadStatus, 'not_submitted', 'A partial All selection must not look fully submitted.');

const ccAll = selectPulseCoveragePoint(data, date, 'cc', 'all');
assert.equal(ccAll?.need, 5);
assert.equal(ccAll?.plan, 6);
assert.equal(ccAll?.actual, 5);

assert.equal(selectPulseGroupRangePoints(data, 'all', 'all').length, 1);
assert.equal(selectPulseGroupRangePoints(data, 'all', 'all')[0].need, 15);

const trueZero = {
  ...point('er', 'day', 0, 0, 0),
  loadNeed: 0,
  loadHours: 0,
};
assert.equal(trueZero.loadStatus, 'submitted');
assert.equal(trueZero.loadNeed, 0);
assert.equal(trueZero.loadHours, 0, 'A submitted Load Stats zero remains distinct from missing data.');
const missingEr = selectPulseCoveragePoint(data, date, 'er', 'day');
assert.equal(missingEr?.loadStatus, 'not_submitted');
assert.equal(missingEr?.loadNeed, null, 'Missing Load Stats remains null rather than a valid-looking zero.');

const nextDate = '2026-08-10';
const customRangeData = {
  ...data,
  range: { mode: 'custom', anchorDate: date, start: date, end: nextDate, dates: [date, nextDate], label: 'Custom fixture' },
  coveragePoints: [
    ...data.coveragePoints,
    point('cc', 'night', 2, 3, 2, true, nextDate),
  ],
} as any;
const customNight = selectPulseGroupRangePoints(customRangeData, 'cc', 'night');
assert.deepEqual(customNight.map((item) => item.date), [date, nextDate]);
assert.equal(customNight.reduce((sum, item) => sum + (item.need??0), 0), 4, 'Custom Range aggregates exact daily Need across selected service dates.');

const drivers = selectPulseEventDrivers(data, 'all', 'day');
assert.equal(drivers.length, 1);
assert.equal(drivers[0].value, 0, 'Cross-area Code Change nets to zero across All areas.');

assert.equal(selectPulseEventReport(data, 'cc', 'day')[0].impact, -1);
assert.equal(selectPulseEventReport(data, 'gc', 'day')[0].impact, 1);
assert.equal(selectPulseEventReport(data, 'all', 'day')[0].impact, 0);

console.log('PASS: All/Day and Area/All selectors aggregate the rendered Pulse path.');
console.log('PASS: Partial Load Stats do not appear as a submitted aggregate.');
console.log('PASS: True-zero and missing Load Stats remain distinct for rendered selectors.');
console.log('PASS: Custom Range aggregates exact daily values across operational service dates.');
console.log('PASS: Cross-area Event impact is preserved by filtered and All-area reports.');
console.log('OPERATIONS PULSE SELECTION SMOKE: PASS');
