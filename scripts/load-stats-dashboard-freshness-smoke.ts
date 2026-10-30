import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createDashboardLoadStatsSelections,
  createDashboardLoadStatsSnapshot,
  replaceDashboardLoadStatsResult,
  selectDashboardLoadStatsResult,
} from '../app/loadStats/loadStatsDashboardBinding';
import {
  consumeDashboardLoadStatsSavedSelections,
  createDashboardLoadStatsFreshnessTracker,
  notifyDashboardLoadStatsSaved,
} from '../app/loadStats/loadStatsDashboardFreshness';
import {
  buildLoadStatsDocumentId,
  createLoadStatsRequestTracker,
  createLoadStatsSelection,
} from '../app/loadStats/loadStatsIdentity';
import { createDefaultLoadStatsSummary } from '../app/loadStats/loadStatsSelectors';
import type { LoadStatsReadResult, LoadStatsSelection } from '../app/loadStats/loadStatsTypes';

let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function selection(dateKey: string, shift: string, group: string) {
  return createLoadStatsSelection({ dateKey, shift, group });
}

function submitted(
  target: LoadStatsSelection,
  totalHours: number,
  updatedAt: number,
  updatedByName: string,
): LoadStatsReadResult {
  const summary = {
    group: target.group,
    date: target.dateKey,
    shift: target.shift,
    totalHours,
    totalRequiredStaff: totalHours / 12,
    totalPatients: 0,
    updatedAt: { seconds: updatedAt },
    updatedBy: `actor-${updatedAt}`,
    updatedByName,
    areas: {},
  };
  return {
    status: 'submitted',
    selection: target,
    documentId: buildLoadStatsDocumentId(target),
    documentData: summary,
    summary,
    error: null,
  };
}

function missing(target: LoadStatsSelection): LoadStatsReadResult {
  return {
    status: 'not_submitted',
    selection: target,
    documentId: buildLoadStatsDocumentId(target),
    documentData: null,
    summary: createDefaultLoadStatsSummary(target),
    error: null,
  };
}

function failed(target: LoadStatsSelection): LoadStatsReadResult {
  return {
    status: 'error',
    selection: target,
    documentId: buildLoadStatsDocumentId(target),
    documentData: null,
    summary: createDefaultLoadStatsSummary(target),
    error: new Error('unavailable'),
  };
}

function replace(
  snapshot: ReturnType<typeof createDashboardLoadStatsSnapshot>,
  result: LoadStatsReadResult,
  expected: readonly LoadStatsSelection[],
) {
  const next = replaceDashboardLoadStatsResult(snapshot, result, expected);
  assert.ok(next);
  return next!;
}

async function main() {
  const expected = createDashboardLoadStatsSelections([
    { date: '2026-07-16', shift: 'DAY' },
    { date: '2026-07-16', shift: 'NIGHT' },
  ]);
  const cc = selection('2026-07-16', 'DAY', 'cc');
  const gc = selection('2026-07-16', 'DAY', 'gc');
  const initialResults = expected.map((item) => submitted(item, 12, 100, 'Cached'));
  const cachedSnapshot = createDashboardLoadStatsSnapshot(initialResults);

  await test('older cached CC is replaced by newer exact CC values and metadata', () => {
    const exact = submitted(cc, 36, 200, 'Current CC');
    const next = replace(cachedSnapshot, exact, expected);
    const selected = selectDashboardLoadStatsResult(next, cc);
    assert.equal(selected.status, 'submitted');
    assert.deepEqual(selected.summary, exact.summary);
  });

  await test('older cached GC is replaced by newer exact GC values and metadata', () => {
    const exact = submitted(gc, 48, 300, 'Current GC');
    const next = replace(cachedSnapshot, exact, expected);
    const selected = selectDashboardLoadStatsResult(next, gc);
    assert.equal(selected.summary.totalHours, 48);
    assert.deepEqual(selected.summary.updatedAt, { seconds: 300 });
    assert.equal(selected.summary.updatedByName, 'Current GC');
  });

  await test('cached submitted becomes authoritative not_submitted', () => {
    const next = replace(cachedSnapshot, missing(cc), expected);
    assert.equal(selectDashboardLoadStatsResult(next, cc).status, 'not_submitted');
  });

  await test('cached not_submitted becomes authoritative submitted', () => {
    const base = createDashboardLoadStatsSnapshot(expected.map((item) => item.group === 'gc' ? missing(item) : submitted(item, 12, 100, 'Cached')));
    const next = replace(base, submitted(gc, 24, 400, 'Submitted Now'), expected);
    assert.equal(selectDashboardLoadStatsResult(next, gc).status, 'submitted');
    assert.equal(selectDashboardLoadStatsResult(next, gc).summary.updatedByName, 'Submitted Now');
  });

  await test('exact read error removes stale submitted value from current projection', () => {
    const next = replace(cachedSnapshot, failed(cc), expected);
    assert.equal(selectDashboardLoadStatsResult(next, cc).status, 'error');
    assert.equal(next.valuesBySelection[buildLoadStatsDocumentId(cc)], undefined);
  });

  await test('one focus cycle reads exactly six canonical current/next selections', async () => {
    const reads: string[] = [];
    const tracker = createDashboardLoadStatsFreshnessTracker(async (item) => {
      reads.push(buildLoadStatsDocumentId(item));
      return missing(item);
    });
    const cycle = tracker.beginCycle();
    await tracker.refreshSelections(expected, cycle);
    assert.equal(expected.length, 6);
    assert.equal(reads.length, 6);
    assert.equal(new Set(reads).size, 6);
  });

  await test('duplicate concurrent focus callbacks share six in-flight reads', async () => {
    const reads: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tracker = createDashboardLoadStatsFreshnessTracker(async (item) => {
      reads.push(buildLoadStatsDocumentId(item));
      await gate;
      return missing(item);
    });
    const cycle = tracker.beginCycle();
    const first = tracker.refreshSelections(expected, cycle);
    const duplicate = tracker.refreshSelections(expected, cycle);
    assert.equal(reads.length, 6);
    release();
    await Promise.all([first, duplicate]);
    assert.equal(reads.length, 6);
  });

  await test('modal reuses a successful result from the current focus cycle', async () => {
    let reads = 0;
    const tracker = createDashboardLoadStatsFreshnessTracker(async (item) => {
      reads += 1;
      return submitted(item, 36, 500, 'Focus');
    });
    const cycle = tracker.beginCycle();
    await tracker.refreshSelections([cc], cycle);
    assert.equal(tracker.getCurrentResult(cc)?.status, 'submitted');
    assert.equal(reads, 1);
  });

  await test('modal key absent from current cycle performs one exact read', async () => {
    let reads = 0;
    const tracker = createDashboardLoadStatsFreshnessTracker(async (item) => {
      reads += 1;
      return missing(item);
    });
    tracker.beginCycle();
    assert.equal(tracker.getCurrentResult(gc), null);
    await tracker.refreshSelections([gc], tracker.getCurrentCycleId());
    assert.equal(reads, 1);
  });

  await test('save notification invalidates only the exact saved selection', () => {
    consumeDashboardLoadStatsSavedSelections();
    notifyDashboardLoadStatsSaved(gc);
    const saved = consumeDashboardLoadStatsSavedSelections();
    assert.deepEqual(saved.map(buildLoadStatsDocumentId), [buildLoadStatsDocumentId(gc)]);
    assert.deepEqual(consumeDashboardLoadStatsSavedSelections(), []);
  });

  await test('stale pre-focus response cannot become current after a newer cycle', async () => {
    let releaseOld!: () => void;
    const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
    let call = 0;
    const tracker = createDashboardLoadStatsFreshnessTracker(async (item) => {
      call += 1;
      if (call === 1) {
        await oldGate;
        return submitted(item, 12, 100, 'Old');
      }
      return submitted(item, 48, 900, 'New');
    });
    const oldCycle = tracker.beginCycle();
    const oldRefresh = tracker.refreshSelections([cc], oldCycle);
    const newCycle = tracker.beginCycle();
    const newRefresh = await tracker.refreshSelections([cc], newCycle);
    releaseOld();
    const oldResult = await oldRefresh;
    assert.equal(newRefresh.isCurrentCycle, true);
    assert.equal(oldResult.isCurrentCycle, false);
    assert.equal(tracker.getCurrentResult(cc)?.summary.totalHours, 48);
  });

  await test('wrong date shift or group response cannot win selected request identity', () => {
    const requests = createLoadStatsRequestTracker();
    const old = requests.start(selection('2026-07-15', 'NIGHT', 'cc'));
    const current = requests.start(gc);
    assert.equal(requests.isCurrent(old), false);
    assert.equal(requests.isCurrent(current), true);
  });

  await test('refreshing exact data does not mutate cached source objects', () => {
    const before = JSON.stringify(cachedSnapshot);
    replace(cachedSnapshot, submitted(cc, 60, 1000, 'Immutable'), expected);
    assert.equal(JSON.stringify(cachedSnapshot), before);
  });

  await test('freshness boundary has no Firebase listener query polling or write', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'loadStats', 'loadStatsDashboardFreshness.ts'), 'utf8');
    assert.doesNotMatch(source, /firebase|firestore|onSnapshot|collection\(|query\(|setDoc|addDoc|updateDoc|deleteDoc|setInterval/i);
  });

  await test('dashboard focus cache branch performs authoritative exact refresh', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'OperationsDashboardScreen.tsx'), 'utf8');
    assert.match(source, /handleDashboardFocus\(\)/);
    assert.match(source, /loadStatsRefreshOptions\?\.authoritative/);
    assert.match(source, /loadDashboardLoadStats\(\[slotsForLoad\.current, slotsForLoad\.next\]/);
    assert.match(source, /Updating hours\.\.\./);
    assert.match(source, /notifyDashboardLoadStatsSaved|loadStatsFreshnessRef/);
  });

  await test('editor Save communicates the exact selection without a Firebase write helper', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'LoadStatsScreen.tsx'), 'utf8');
    assert.match(source, /notifyDashboardLoadStatsSaved\(selectionAtSave\)/);
    assert.doesNotMatch(source, /setInterval|onSnapshot/);
  });

  console.log(`\nLoad Stats dashboard freshness smoke: ${passed}/${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
