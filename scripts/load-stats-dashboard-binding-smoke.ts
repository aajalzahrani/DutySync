import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createDashboardLoadStatsSelections,
  createDashboardLoadStatsSnapshot,
  createDashboardTileLoadStatsSelection,
  createLoadStatsNavigationParams,
  isValidDashboardLoadStatsSnapshot,
  readLoadStatsSelectionFromRouteParams,
  selectDashboardLoadStatsResult,
} from '../app/loadStats/loadStatsDashboardBinding';
import {
  buildLoadStatsDocumentId,
  createLoadStatsRequestTracker,
  createLoadStatsSelection,
} from '../app/loadStats/loadStatsIdentity';
import { createLoadStatsService, LOAD_STATS_COLLECTION, type LoadStatsServiceAdapter } from '../app/loadStats/loadStatsService';
import type { LoadStatsReadResult, LoadStatsSelection } from '../app/loadStats/loadStatsTypes';

let passed = 0;
let parityComparisons = 0;
let mismatches = 0;

async function test(name: string, run: () => void | Promise<void>) {
  try {
    await run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    mismatches += 1;
    throw error;
  }
}

function selection(dateKey: string, shift: string, group: string) {
  return createLoadStatsSelection({ dateKey, shift, group });
}

function data(target: LoadStatsSelection, extra: Record<string, unknown> = {}) {
  return { date: target.dateKey, shift: target.shift, group: target.group, areas: {}, totalHours: 0, totalRequiredStaff: 0, totalPatients: 0, ...extra };
}

function mockService(documents: Record<string, Record<string, unknown>> = {}) {
  const reads: string[] = [];
  const writes: string[] = [];
  const adapter: LoadStatsServiceAdapter = {
    async readDocument(collection, id) {
      assert.equal(collection, LOAD_STATS_COLLECTION);
      reads.push(id);
      return documents[id] ? { exists: true, data: documents[id] } : { exists: false };
    },
    async writeDocument(_collection, id) { writes.push(id); },
    serverTimestamp: () => null,
  };
  return { service: createLoadStatsService(adapter), reads, writes };
}

function compareResult(read: LoadStatsReadResult, snapshot: ReturnType<typeof createDashboardLoadStatsSnapshot>) {
  const dashboard = selectDashboardLoadStatsResult(snapshot, read.selection);
  parityComparisons += 1;
  assert.equal(dashboard.status, read.status);
  assert.equal(dashboard.documentId, read.documentId);
  assert.deepStrictEqual(dashboard.selection, read.selection);
  assert.deepStrictEqual(dashboard.summary, read.summary);
}

async function main() {
  const idCases = [
    ['DAY', 'cc'], ['NIGHT', 'cc'], ['DAY', 'gc'], ['NIGHT', 'gc'], ['DAY', 'er'], ['NIGHT', 'er'], ['CLINIC', 'clinics'],
  ] as const;
  await test('dashboard and screen document IDs match for all approved contexts', () => {
    idCases.forEach(([shift, group]) => {
      const target = selection('2026-07-16', shift, group);
      assert.equal(buildLoadStatsDocumentId(target), `2026-07-16_${shift}_${group.toUpperCase()}`);
    });
  });

  await test('submitted result has deep dashboard/screen parity', async () => {
    const target = selection('2026-07-16', 'DAY', 'cc');
    const mock = mockService({ [buildLoadStatsDocumentId(target)]: data(target, { totalHours: 36, totalRequiredStaff: 3, updatedAt: { seconds: 10 }, updatedByName: 'TEST ACTOR' }) });
    const read = await mock.service.readLoadStats(target);
    const snapshot = createDashboardLoadStatsSnapshot([read]);
    compareResult(read, snapshot);
    assert.equal(mock.reads.length, 1);
    assert.equal(mock.writes.length, 0);
  });

  await test('missing result has identical defaults and no fallback or write', async () => {
    const target = selection('2026-07-16', 'DAY', 'cc');
    const other = selection('2026-07-15', 'NIGHT', 'gc');
    const mock = mockService({ [buildLoadStatsDocumentId(other)]: data(other, { totalHours: 99 }) });
    const read = await mock.service.readLoadStats(target);
    const snapshot = createDashboardLoadStatsSnapshot([read]);
    compareResult(read, snapshot);
    assert.equal(read.status, 'not_submitted');
    assert.deepEqual(mock.reads, [buildLoadStatsDocumentId(target)]);
    assert.equal(mock.writes.length, 0);
  });

  await test('submitted all-zero remains Submitted in both paths', async () => {
    const target = selection('2026-07-16', 'NIGHT', 'er');
    const mock = mockService({ [buildLoadStatsDocumentId(target)]: data(target) });
    const read = await mock.service.readLoadStats(target);
    compareResult(read, createDashboardLoadStatsSnapshot([read]));
    assert.equal(read.status, 'submitted');
  });

  await test('malformed exact document is Error in both paths', async () => {
    const target = selection('2026-07-16', 'DAY', 'er');
    const wrong = selection('2026-07-17', 'DAY', 'er');
    const mock = mockService({ [buildLoadStatsDocumentId(target)]: data(wrong) });
    const read = await mock.service.readLoadStats(target);
    compareResult(read, createDashboardLoadStatsSnapshot([read]));
    assert.equal(read.status, 'error');
  });

  const expected = createDashboardLoadStatsSelections([{ date: '2026-07-15', shift: 'NIGHT' }, { date: '2026-07-16', shift: 'DAY' }]);
  const completeResults = expected.map((target, index) => ({
    status: index % 2 ? 'not_submitted' : 'submitted',
    selection: target,
    documentId: buildLoadStatsDocumentId(target),
    documentData: index % 2 ? null : data(target),
    summary: index % 2 ? { group: target.group, date: target.dateKey, shift: target.shift, totalHours: 0, totalRequiredStaff: 0, totalPatients: 0, areas: {} } : { group: target.group, date: target.dateKey, shift: target.shift, totalHours: 0, totalRequiredStaff: 0, totalPatients: 0, areas: {} },
    error: null,
  })) as LoadStatsReadResult[];
  const completeSnapshot = createDashboardLoadStatsSnapshot(completeResults);

  await test('complete exact cache is accepted', () => {
    assert.equal(isValidDashboardLoadStatsSnapshot(completeSnapshot, expected), true);
  });

  for (const field of ['date', 'shift', 'group'] as const) {
    await test(`wrong-${field} cache payload is rejected`, () => {
      const submittedKey = completeSnapshot.selectionKeys.find((key) => completeSnapshot.statusBySelection[key] === 'submitted')!;
      const submitted = completeSnapshot.valuesBySelection[submittedKey];
      const wrong = field === 'date'
        ? '2026-07-17'
        : field === 'shift'
          ? submitted.shift === 'NIGHT' ? 'DAY' : 'NIGHT'
          : 'other';
      const malformed = {
        ...completeSnapshot,
        valuesBySelection: { ...completeSnapshot.valuesBySelection, [submittedKey]: { ...submitted, [field]: wrong } },
      };
      assert.equal(isValidDashboardLoadStatsSnapshot(malformed, expected), false);
    });
  }

  await test('incomplete legacy cache is rejected', () => {
    assert.equal(isValidDashboardLoadStatsSnapshot({ valuesBySelection: completeSnapshot.valuesBySelection }, expected), false);
    assert.equal(selectDashboardLoadStatsResult({ valuesBySelection: completeSnapshot.valuesBySelection } as any, expected[0]).status, 'error');
  });

  await test('key/payload identity mismatch is rejected', () => {
    const firstKey = completeSnapshot.selectionKeys[0];
    const otherSubmittedKey = completeSnapshot.selectionKeys.find((key) => key !== firstKey && completeSnapshot.statusBySelection[key] === 'submitted')!;
    const malformed = { ...completeSnapshot, valuesBySelection: { ...completeSnapshot.valuesBySelection, [firstKey]: completeSnapshot.valuesBySelection[otherSubmittedKey] } };
    assert.equal(isValidDashboardLoadStatsSnapshot(malformed, expected), false);
  });

  await test('selected July 16 Day CC is independent from current July 15 Night', () => {
    const selected = createDashboardTileLoadStatsSelection({ date: '2026-07-16', shift: 'day', area: 'cc' });
    assert.ok(selected);
    assert.equal(buildLoadStatsDocumentId(selected!), '2026-07-16_DAY_CC');
  });

  await test('navigation preserves the immutable exact selected identity', () => {
    const selected = createDashboardTileLoadStatsSelection({ date: '2026-07-16', shift: 'night', area: 'gc' })!;
    const params = createLoadStatsNavigationParams(selected, 'GC Night Shift');
    assert.deepEqual(params.loadStatsSelection, selected);
    assert.equal(buildLoadStatsDocumentId(params.loadStatsSelection), '2026-07-16_NIGHT_GC');
    assert.deepEqual({ dateKey: params.date, shift: params.shift, group: params.group }, selected);
    assert.deepEqual(readLoadStatsSelectionFromRouteParams(params), selected);
  });

  await test('clinic tile preserves Clinic/clinics identity', () => {
    const selected = createDashboardTileLoadStatsSelection({ date: '2026-07-19', shift: 'clinic', area: 'pft' });
    assert.equal(buildLoadStatsDocumentId(selected!), '2026-07-19_CLINIC_CLINICS');
  });

  await test('latest exact request wins the read race', () => {
    const tracker = createLoadStatsRequestTracker();
    const oldRequest = tracker.start(selection('2026-07-15', 'NIGHT', 'cc'));
    const latestRequest = tracker.start(selection('2026-07-16', 'DAY', 'cc'));
    assert.equal(tracker.isCurrent(oldRequest), false);
    assert.equal(tracker.isCurrent(latestRequest), true);
  });

  await test('invalid cache causes one existing exact read and no writes', async () => {
    const target = selection('2026-07-16', 'DAY', 'gc');
    assert.equal(isValidDashboardLoadStatsSnapshot({}, [target]), false);
    const mock = mockService();
    await mock.service.readLoadStats(target);
    assert.deepEqual(mock.reads, ['2026-07-16_DAY_GC']);
    assert.equal(mock.writes.length, 0);
  });

  await test('binding source has no Firebase query listener write or fallback', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'loadStats', 'loadStatsDashboardBinding.ts'), 'utf8');
    assert.doesNotMatch(source, /firebase|firestore|onSnapshot|collection\(|query\(|setDoc|addDoc|updateDoc|deleteDoc|new Date\(|Date\.now\(/i);
  });

  await test('production screens use the shared route and cache binding', () => {
    const dashboard = fs.readFileSync(path.join(process.cwd(), 'app', 'OperationsDashboardScreen.tsx'), 'utf8');
    const editor = fs.readFileSync(path.join(process.cwd(), 'app', 'LoadStatsScreen.tsx'), 'utf8');
    assert.match(dashboard, /isValidDashboardLoadStatsSnapshot\(summary\.loadStatsSnapshot/);
    assert.match(dashboard, /createLoadStatsNavigationParams\(/);
    assert.match(dashboard, /DASHBOARD_SUMMARY_CACHE_KEY = 'dutysync:dashboard:summary:v5'/);
    assert.match(dashboard, /DASHBOARD_COVERAGE_CACHE_KEY = `dutysync:dashboard:coverage:\$\{DASHBOARD_CACHE_SCHEMA_VERSION\}`/);
    assert.match(editor, /readLoadStatsSelectionFromRouteParams\(route\?\.params\)/);
    assert.doesNotMatch(dashboard, /doc\(db, ['"]loadStatsShifts['"]/);
    assert.doesNotMatch(editor, /doc\(db, ['"]loadStatsShifts['"]/);
  });

  console.log(`\nLoad Stats dashboard binding smoke: ${passed}/${passed} passed`);
  console.log(`Dashboard/screen deep parity comparisons: ${parityComparisons}`);
  console.log(`Parity mismatches: ${mismatches}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
