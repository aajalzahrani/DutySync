import assert from 'node:assert/strict';
import {
  buildLoadStatsSavePayload,
  findIncompleteLoadStatsAreas,
} from '../app/loadStats/loadStatsSelectors';

const reminder = require('../functions/loadStatsReminder');

const selection = { dateKey: '2026-08-27', shift: 'DAY' as const, group: 'cc' };
const areas = ['A', 'B', 'C'];
const ideals = { A: 12, B: 12, C: 12 };
const actor = { employeeId: '123' };

const partialValues = { A: '24', B: '', C: '0' };
const partialStates = { A: 'active' as const, B: '' as const, C: 'closed' as const };
assert.deepEqual(findIncompleteLoadStatsAreas({ areas, values: partialValues, operationalStates: partialStates }), ['B']);
const partial = buildLoadStatsSavePayload({ selection, areas, values: partialValues, operationalStates: partialStates, ideals, actor, updatedAt: 'TS' });
assert.equal(partial.submissionStatus, 'in_progress');
assert.equal('submittedAt' in partial, false);
assert.deepEqual(Object.keys(partial.areas).sort(), ['A', 'C']);
assert.equal((partial.areas as any).A.hours, 24);
assert.equal((partial.areas as any).C.operationalStatus, 'closed');

const settings = { ccAreas: { A: {}, B: {}, C: {} }, gcAreas: { X: {} } };
const partialReminder = reminder.evaluateLoadStatsCompleteness({
  settings,
  group: 'CC',
  documentData: {
    date: '2026-08-27', shift: 'DAY', group: 'cc', schemaVersion: 2,
    submissionStatus: partial.submissionStatus,
    areas: partial.areas,
  },
  targetDate: '2026-08-27', targetShift: 'DAY',
});
assert.equal(partialReminder.complete, false);
assert.equal(partialReminder.safeToNotify, true);
assert.ok(partialReminder.missingAreas.includes('B'));

const completeValues = { A: '24', B: '12', C: '0' };
const completeStates = { A: 'active' as const, B: 'active' as const, C: 'closed' as const };
const complete = buildLoadStatsSavePayload({ selection, areas, values: completeValues, operationalStates: completeStates, ideals, actor, updatedAt: 'TS2' });
assert.equal(complete.submissionStatus, 'complete');
assert.equal(complete.submittedAt, 'TS2');
assert.deepEqual(Object.keys(complete.areas).sort(), ['A', 'B', 'C']);
const completeReminder = reminder.evaluateLoadStatsCompleteness({
  settings,
  group: 'CC',
  documentData: {
    date: '2026-08-27', shift: 'DAY', group: 'cc', schemaVersion: 2,
    submissionStatus: complete.submissionStatus,
    areas: complete.areas,
  },
  targetDate: '2026-08-27', targetShift: 'DAY',
});
assert.equal(completeReminder.complete, true);
assert.deepEqual(completeReminder.missingAreas, []);

assert.deepEqual(reminder.RUN_CONFIG['0400'], { targetShift: 'DAY', responsibleShift: 'NIGHT', reminderStage: 'initial' });
assert.deepEqual(reminder.RUN_CONFIG['0645'], { targetShift: 'DAY', responsibleShift: 'NIGHT', reminderStage: 'reminder' });
assert.deepEqual(reminder.RUN_CONFIG['1600'], { targetShift: 'NIGHT', responsibleShift: 'DAY', reminderStage: 'initial' });
assert.deepEqual(reminder.RUN_CONFIG['1845'], { targetShift: 'NIGHT', responsibleShift: 'DAY', reminderStage: 'reminder' });

console.log('PASS: Load Stats partial save preserves reminder completeness contract and reminder times.');
