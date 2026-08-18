import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '..');
let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function read(relativePath: string) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function loadUseRosterModule() {
  const relativePath = 'app/useRoster.ts';
  const filename = path.join(ROOT, relativePath);
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: filename,
  }).outputText;
  const module = { exports: {} as Record<string, any> };
  const wrapper = new vm.Script(`(function (exports, require, module, __filename, __dirname) { ${output}\n})`, {
    filename,
  }).runInThisContext();
  const stubs: Record<string, unknown> = {
    react: {
      useEffect: () => undefined,
      useMemo: (factory: () => unknown) => factory(),
      useState: (value: unknown) => [value, () => undefined],
    },
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => undefined },
    'firebase/firestore': {
      collection: () => ({}),
      doc: (_db: unknown, _collection: string, id: string) => ({ id }),
      getDocs: async () => ({ docs: [], size: 0 }),
      limit: () => ({}),
      onSnapshot: () => () => undefined,
      query: () => ({}),
      where: () => ({}),
    },
    './firebaseConfig': { db: {} },
    './dashboard/dashboardContext': { buildDashboardTimeContext: () => ({}) },
    './demoData': { getDemoRosterItems: () => [], isDemoUser: () => false },
    './firestoreReadPolicy': { subscribeInitialSnapshotBatch: () => ({ initial: Promise.resolve(), unsubscribe: () => undefined }) },
    './shiftTiming': { matchesShiftSlotType: () => false },
    './bookingScheduleImpact': { normalizeBookingLeaveImpacts: () => [] },
    './rosterIdentity': { normalizeRosterEmployeeId: (value: unknown) => String(value || '').trim() },
    './scheduleCodeContract': {
      classifyScheduleCode: () => ({}),
      getDisplayLabelForCode: () => '',
      normalizeScheduleCode: (value: unknown) => String(value || '').trim().toUpperCase(),
    },
    './currentRosterUploads': {
      buildRosterDocIdsForEmployee: () => [],
      buildRosterUploadScope: () => '',
      loadCurrentRosterUploads: async () => ({}),
    },
    './performance/performanceLogger': {
      startPerformancePhase: () => ({ success: () => undefined, failure: () => undefined }),
    },
  };
  const localRequire = (request: string) => {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    throw new Error(`Unexpected import while loading ${relativePath}: ${request}`);
  };
  wrapper(module.exports, localRequire, module, filename, path.dirname(filename));
  return module.exports;
}

type TestDocument = {
  marker: string;
  startDate?: string;
  endDate?: string;
  uploadKey?: string;
};

type InitialDocument = { id: string; data: TestDocument };
type DirectUpdate = { id: string; data: TestDocument | null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

const rosterModule = loadUseRosterModule();
const awaitInitialSources = rosterModule.awaitHomeRosterInitialSources as <T>(options: {
  fallbackPromise: Promise<T>;
  directInitial: Promise<void>;
  isActive: () => boolean;
  onReady: (fallback: T) => void | Promise<void>;
  onFailure: () => void;
}) => Promise<{ completed: boolean; fallback: T | null }>;
const mergeInitialDocuments = rosterModule.mergeHomeRosterInitialDocuments as <T>(
  target: Map<string, T>,
  fallbackDocuments: readonly { id: string; data: T }[],
  directUpdates: readonly { id: string; data: T | null }[],
  shouldInclude: (document: { id: string; data: T }) => boolean,
) => void;
const getPeriodForDate = rosterModule.getPeriodForDate as (date: Date | string) => { period: number; year: number };

function baselineSerialMerge(
  fallbackDocuments: readonly InitialDocument[],
  directUpdates: readonly DirectUpdate[],
  shouldInclude: (document: InitialDocument) => boolean = () => true,
) {
  const target = new Map<string, TestDocument>();
  fallbackDocuments.forEach((document) => {
    if (shouldInclude(document) && !target.has(document.id)) target.set(document.id, document.data);
  });
  directUpdates.forEach((update) => {
    if (update.data !== null) target.set(update.id, update.data);
    else target.delete(update.id);
  });
  return target;
}

function mapEntries(map: Map<string, TestDocument>) {
  return Array.from(map.entries());
}

function assertMergeParity(
  fallbackDocuments: readonly InitialDocument[],
  directUpdates: readonly DirectUpdate[],
  shouldInclude: (document: InitialDocument) => boolean = () => true,
) {
  const expected = baselineSerialMerge(fallbackDocuments, directUpdates, shouldInclude);
  const actual = new Map<string, TestDocument>([['transient-direct-state', { marker: 'must-clear' }]]);
  mergeInitialDocuments(actual, fallbackDocuments, directUpdates, shouldInclude);
  assert.deepEqual(mapEntries(actual), mapEntries(expected));
  return actual;
}

function doc(id: string, marker: string, overrides: Partial<TestDocument> = {}): InitialDocument {
  return { id, data: { marker, ...overrides } };
}

async function main() {
  await test('production starts fallback and direct listeners before awaiting either source', () => {
    const source = read('app/useRoster.ts');
    const fallbackStart = source.indexOf('const fallbackPromise = getDocs(fallbackQuery);');
    const directStart = source.indexOf('const directBatch = subscribeInitialSnapshotBatch', fallbackStart);
    const combinedAwait = source.indexOf('const initialSources = await awaitHomeRosterInitialSources({', directStart);
    assert(fallbackStart >= 0 && directStart > fallbackStart && combinedAwait > directStart);
    assert(!source.slice(fallbackStart, directStart).includes('await '));
    assert(source.slice(combinedAwait).includes('fallbackPromise,'));
    assert(source.slice(combinedAwait).includes('directInitial: directBatch.initial'));
  });

  await test('fallback slow and listeners fast wait for fallback before one commit', async () => {
    const fallback = deferred<string>();
    const direct = deferred<void>();
    let commits = 0;
    const operation = awaitInitialSources({
      fallbackPromise: fallback.promise,
      directInitial: direct.promise,
      isActive: () => true,
      onReady: () => { commits += 1; },
      onFailure: () => undefined,
    });
    direct.resolve();
    await flushMicrotasks();
    assert.equal(commits, 0);
    fallback.resolve('fallback');
    const result = await operation;
    assert.equal(result.completed, true);
    assert.equal(commits, 1);
  });

  await test('fallback fast and listeners slow wait for listeners before one commit', async () => {
    const fallback = deferred<string>();
    const direct = deferred<void>();
    let commits = 0;
    const operation = awaitInitialSources({
      fallbackPromise: fallback.promise,
      directInitial: direct.promise,
      isActive: () => true,
      onReady: () => { commits += 1; },
      onFailure: () => undefined,
    });
    fallback.resolve('fallback');
    await flushMicrotasks();
    assert.equal(commits, 0);
    direct.resolve();
    await operation;
    assert.equal(commits, 1);
  });

  await test('sources resolving together produce one initial commit', async () => {
    let commits = 0;
    const result = await awaitInitialSources({
      fallbackPromise: Promise.resolve('fallback'),
      directInitial: Promise.resolve(),
      isActive: () => true,
      onReady: () => { commits += 1; },
      onFailure: () => undefined,
    });
    assert.equal(result.completed, true);
    assert.equal(commits, 1);
  });

  await test('duplicate roster ID preserves direct-over-fallback value and baseline insertion order', () => {
    const actual = assertMergeParity(
      [doc('shared', 'fallback'), doc('legacy', 'legacy')],
      [{ id: 'shared', data: { marker: 'direct' } }],
    );
    assert.equal(actual.get('shared')?.marker, 'direct');
    assert.deepEqual(Array.from(actual.keys()), ['shared', 'legacy']);
  });

  await test('fallback-only legacy roster document is preserved', () => {
    const actual = assertMergeParity([doc('legacy-only', 'legacy')], []);
    assert.equal(actual.get('legacy-only')?.marker, 'legacy');
  });

  await test('direct-only roster document is preserved', () => {
    const actual = assertMergeParity([], [{ id: 'direct-only', data: { marker: 'direct' } }]);
    assert.equal(actual.get('direct-only')?.marker, 'direct');
  });

  await test('empty fallback preserves direct initial snapshots', () => {
    const actual = assertMergeParity([], [{ id: 'direct', data: { marker: 'direct' } }]);
    assert.equal(actual.size, 1);
  });

  await test('empty direct snapshot deletes a duplicate fallback document', () => {
    const actual = assertMergeParity([doc('missing-direct', 'fallback')], [{ id: 'missing-direct', data: null }]);
    assert.equal(actual.size, 0);
  });

  await test('employee or metadata context change while in flight prevents commit', async () => {
    const fallback = deferred<string>();
    const direct = deferred<void>();
    let active = true;
    let commits = 0;
    const operation = awaitInitialSources({
      fallbackPromise: fallback.promise,
      directInitial: direct.promise,
      isActive: () => active,
      onReady: () => { commits += 1; },
      onFailure: () => undefined,
    });
    active = false;
    fallback.resolve('old-context');
    direct.resolve();
    const result = await operation;
    assert.equal(result.completed, false);
    assert.equal(commits, 0);
  });

  await test('unmount while both sources are in flight prevents state commit', async () => {
    const fallback = deferred<string>();
    const direct = deferred<void>();
    let mounted = true;
    let commits = 0;
    const operation = awaitInitialSources({
      fallbackPromise: fallback.promise,
      directInitial: direct.promise,
      isActive: () => mounted,
      onReady: () => { commits += 1; },
      onFailure: () => undefined,
    });
    mounted = false;
    direct.resolve();
    fallback.resolve('unmounted');
    const result = await operation;
    assert.equal(result.completed, false);
    assert.equal(commits, 0);
  });

  await test('fallback rejection unsubscribes direct listeners and preserves failure', async () => {
    const direct = deferred<void>();
    let failures = 0;
    let commits = 0;
    await assert.rejects(awaitInitialSources({
      fallbackPromise: Promise.reject(new Error('fallback failed')),
      directInitial: direct.promise,
      isActive: () => true,
      onReady: () => { commits += 1; },
      onFailure: () => { failures += 1; direct.resolve(); },
    }), /fallback failed/);
    assert.equal(failures, 1);
    assert.equal(commits, 0);
  });

  await test('listener initialization error keeps fallback when no direct snapshot mutation exists', async () => {
    const fallbackDocuments = [doc('listener-error', 'fallback')];
    let merged = new Map<string, TestDocument>();
    await awaitInitialSources({
      fallbackPromise: Promise.resolve(fallbackDocuments),
      directInitial: Promise.resolve(),
      isActive: () => true,
      onReady: (fallback) => {
        merged = assertMergeParity(fallback, []);
      },
      onFailure: () => undefined,
    });
    assert.equal(merged.get('listener-error')?.marker, 'fallback');
  });

  const currentDate = new Date(2026, 7, 18, 12, 0, 0, 0);
  const currentPeriod = getPeriodForDate(currentDate);

  await test('current-period documents retain serial output', () => {
    assertMergeParity(
      [doc(`cc_1306_${currentPeriod.year}_p${currentPeriod.period}`, 'fallback-current')],
      [{ id: `cc_1306_${currentPeriod.year}_p${currentPeriod.period}`, data: { marker: 'direct-current' } }],
    );
  });

  await test('next-period documents retain serial output', () => {
    const nextDate = new Date(2026, 8, 20, 12, 0, 0, 0);
    const period = getPeriodForDate(nextDate);
    assertMergeParity([doc(`gc_1306_${period.year}_p${period.period}`, 'next')], []);
  });

  await test('previous operational-period documents retain serial output', () => {
    const previousDate = new Date(2026, 7, 8, 12, 0, 0, 0);
    const period = getPeriodForDate(previousDate);
    assertMergeParity([doc(`admin_1306_${period.year}_p${period.period}`, 'previous')], []);
  });

  await test('month-boundary document merge retains serial output', () => {
    assertMergeParity(
      [doc('cc_1306_august', 'august', { endDate: '2026-08-31' }), doc('cc_1306_september', 'september', { startDate: '2026-09-01' })],
      [{ id: 'cc_1306_september', data: { marker: 'september-direct', startDate: '2026-09-01' } }],
    );
  });

  await test('year-boundary document merge retains serial output', () => {
    assertMergeParity(
      [doc('gc_1306_2026', '2026', { endDate: '2026-12-31' }), doc('gc_1306_2027', '2027', { startDate: '2027-01-01' })],
      [{ id: 'gc_1306_2027', data: { marker: '2027-direct', startDate: '2027-01-01' } }],
    );
  });

  await test('Night crossing midnight retains previous operational document ordering', () => {
    const actual = assertMergeParity(
      [doc('cc_1306_previous-night', 'previous-night'), doc('cc_1306_current-day', 'current-day')],
      [{ id: 'cc_1306_previous-night', data: { marker: 'previous-night-direct' } }],
    );
    assert.deepEqual(Array.from(actual.keys()), ['cc_1306_previous-night', 'cc_1306_current-day']);
  });

  await test('early future roster upload remains available', () => {
    const actual = assertMergeParity(
      [doc('cc_1306_current', 'current')],
      [{ id: 'cc_1306_future', data: { marker: 'future', uploadKey: 'cc_2026_p7' } }],
    );
    assert.equal(actual.get('cc_1306_future')?.marker, 'future');
  });

  await test('replacement/current upload preserves direct authoritative document', () => {
    const actual = assertMergeParity(
      [doc('cc_1306_2026_p6', 'older', { uploadKey: 'cc_2026_p6_old' })],
      [{ id: 'cc_1306_2026_p6', data: { marker: 'replacement', uploadKey: 'cc_2026_p6' } }],
    );
    assert.equal(actual.get('cc_1306_2026_p6')?.uploadKey, 'cc_2026_p6');
  });

  await test('production initial recompute waits for both sources and overlays remain later', () => {
    const source = read('app/useRoster.ts');
    const combinedAwait = source.indexOf('const initialSources = await awaitHomeRosterInitialSources({');
    const initialRecompute = source.indexOf("await recompute().catch((error) => console.log('useRoster initial recompute error:'", combinedAwait);
    const shiftEvents = source.indexOf("collection(db, 'shiftEvents')", combinedAwait);
    const bookings = source.indexOf("collection(db, 'bookings')", combinedAwait);
    assert(combinedAwait >= 0 && initialRecompute > combinedAwait && shiftEvents > initialRecompute && bookings > shiftEvents);
    assert(source.includes('onInitialComplete: () => undefined'));
    assert(source.includes('if (!initialMergeComplete) return;'));
  });

  await test('query listener write and callable structure remains unchanged', () => {
    const source = read('app/useRoster.ts');
    assert.equal((source.match(/\bgetDocs\s*\(/g) || []).length, 1);
    assert.equal((source.match(/\bonSnapshot\s*\(/g) || []).length, 3);
    assert.equal((source.match(/\bquery\s*\(/g) || []).length, 3);
    assert.equal((source.match(/\bcollection\s*\(/g) || []).length, 3);
    assert.equal((source.match(/\bhttpsCallable\s*\(/g) || []).length, 0);
    assert(!/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(source));
    assert(source.includes("where('employeeIdNormalized', '==', normalizedId), limit(60)"));
    assert(source.includes("where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES)"));
    assert(source.includes("where('employeeId', '==', String(employeeId || normalizedId).trim())"));
  });

  console.log(`Performance Sprint 3B Home roster concurrency smoke passed (${passed} tests).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
