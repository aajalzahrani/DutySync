import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

import { getPeriodForDate, getPeriodsForYear } from '../app/usePeriodCalculation';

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

function loadTypeScriptModule(relativePath: string, stubs: Record<string, unknown>) {
  const filename = path.join(ROOT, relativePath);
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: filename,
  }).outputText;
  const module = { exports: {} as Record<string, any> };
  const wrapper = new vm.Script(`(function (exports, require, module, __filename, __dirname) { ${output}\n})`, {
    filename,
  }).runInThisContext();
  const localRequire = (request: string) => {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    throw new Error(`Unexpected import while loading ${relativePath}: ${request}`);
  };
  wrapper(module.exports, localRequire, module, filename, path.dirname(filename));
  return module.exports;
}

function emptyUploads(marker: string) {
  return {
    admin: { marker },
    cc: null,
    gc: null,
    ambulatory: null,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const rosterModule = loadTypeScriptModule('app/currentRosterUploads.ts', {
  'firebase/firestore': { doc: () => ({}), getDoc: async () => ({}) },
  './firebaseConfig': { db: {} },
  './rosterCacheScope': { buildRosterCacheScope: () => '' },
  './usePeriodCalculation': { getPeriodForDate, getPeriodsForYear },
});

const calendarModule = loadTypeScriptModule('app/useRosterCalendar.ts', {
  react: {
    useCallback: (value: unknown) => value,
    useEffect: () => undefined,
    useMemo: (factory: () => unknown) => factory(),
    useRef: (value: unknown) => ({ current: value }),
    useState: (value: unknown) => [value, () => undefined],
  },
  '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => undefined },
  'firebase/firestore': {
    collection: () => ({}),
    doc: () => ({}),
    limit: () => ({}),
    onSnapshot: () => () => undefined,
    query: () => ({}),
    where: () => ({}),
  },
  './firebaseConfig': { db: {} },
  './demoData': { getDemoRosterItems: () => [], isDemoUser: () => false },
  './firestoreReadPolicy': { subscribeInitialSnapshotBatch: () => ({ initial: Promise.resolve(), unsubscribe: () => undefined }) },
  './bookingScheduleImpact': { normalizeBookingLeaveImpacts: () => [] },
  './currentRosterUploads': {
    buildRosterDocIdsForEmployee: () => [],
    buildRosterUploadScope: () => '',
    loadCurrentRosterUploads: async () => ({}),
  },
  './useRoster': {
    getPeriodForDate,
    getRosterSourceLabel: () => '',
    normalizeEmployeeId: (value: unknown) => String(value || '').trim(),
    toIsoDate: (value: Date) => value.toISOString().slice(0, 10),
  },
  './schedulingPublishedCalendar': {
    loadPublishedSchedulingCalendar: async () => ({}),
    mergePublishedScheduleCalendar: (rows: unknown) => rows,
  },
  './performance/performanceLogger': {
    startPerformancePhase: () => ({ success: () => undefined, failure: () => undefined }),
  },
});

const createCache = rosterModule.createCurrentRosterUploadsCache as (
  loader: (date: Date) => Promise<any>,
  now?: () => number,
  ttl?: number,
) => (date?: Date, force?: boolean) => Promise<any>;
const contextKey = rosterModule.getCurrentRosterSelectionContextKey as (date: Date) => string;
const createCalendarLifecycle = calendarModule.createRosterCalendarLoadLifecycle as (options: {
  isCurrent: () => boolean;
  setLoading: (value: boolean) => void;
  onError: (error: unknown) => void;
  onFinally: () => void;
}) => {
  handleError: (error: unknown) => void;
  finish: () => void;
};

async function runCalendarLifecycle(options: {
  isCurrent: () => boolean;
  setLoading: (value: boolean) => void;
  run: () => Promise<void>;
  onError: (error: unknown) => void;
  onFinally: () => void;
}) {
  const { run, ...lifecycleOptions } = options;
  const lifecycle = createCalendarLifecycle(lifecycleOptions);
  try {
    await run();
  } catch (error) {
    lifecycle.handleError(error);
  } finally {
    lifecycle.finish();
  }
}

function localDate(year: number, month: number, day: number, hour = 12) {
  return new Date(year, month - 1, day, hour, 0, 0, 0);
}

async function assertSequentialIsolation(first: Date, second: Date) {
  let calls = 0;
  const load = createCache(async (date) => {
    calls += 1;
    return emptyUploads(contextKey(date));
  }, () => 1_000);
  const firstResult = await load(first);
  const secondResult = await load(second);
  assert.equal(calls, contextKey(first) === contextKey(second) ? 1 : 2);
  return { firstResult, secondResult };
}

async function main() {
  await test('same requested selection date reuses the context cache', async () => {
    let calls = 0;
    const load = createCache(async (date) => {
      calls += 1;
      return emptyUploads(contextKey(date));
    }, () => 1_000);
    const morning = localDate(2026, 8, 18, 7);
    const evening = localDate(2026, 8, 18, 20);
    const first = await load(morning);
    const second = await load(evening);
    assert.equal(contextKey(morning), contextKey(evening));
    assert.equal(calls, 1);
    assert.strictEqual(first, second);
  });

  await test('different dates in one roster period remain isolated because date-range precedence uses the exact date', async () => {
    const first = localDate(2026, 8, 10);
    const second = localDate(2026, 8, 11);
    assert.deepEqual(
      [getPeriodForDate(first).year, getPeriodForDate(first).period],
      [getPeriodForDate(second).year, getPeriodForDate(second).period],
    );
    assert.notEqual(contextKey(first), contextKey(second));
    const results = await assertSequentialIsolation(first, second);
    assert.notEqual(results.firstResult.admin.marker, results.secondResult.admin.marker);
  });

  await test('current month then next month cannot reuse metadata', async () => {
    await assertSequentialIsolation(localDate(2026, 8, 18), localDate(2026, 9, 18));
  });

  await test('next month then current month cannot reuse metadata', async () => {
    await assertSequentialIsolation(localDate(2026, 9, 18), localDate(2026, 8, 18));
  });

  await test('year-boundary contexts cannot reuse metadata', async () => {
    await assertSequentialIsolation(localDate(2026, 12, 31), localDate(2027, 1, 1));
  });

  await test('current and previous operational periods cannot reuse metadata', async () => {
    const current = localDate(2026, 8, 18);
    const previous = new Date(getPeriodForDate(current).startDate);
    previous.setDate(previous.getDate() - 1);
    await assertSequentialIsolation(current, previous);
  });

  await test('current and future operational periods cannot reuse metadata', async () => {
    const current = localDate(2026, 8, 18);
    const future = new Date(getPeriodForDate(current).endDate);
    future.setDate(future.getDate() + 1);
    await assertSequentialIsolation(current, future);
  });

  async function assertConcurrentIsolation(first: Date, second: Date) {
    const pending = new Map<string, ReturnType<typeof deferred<any>>>();
    let calls = 0;
    const load = createCache((date) => {
      calls += 1;
      const key = contextKey(date);
      const operation = deferred<any>();
      pending.set(key, operation);
      return operation.promise;
    }, () => 1_000);
    const firstPromise = load(first);
    const secondPromise = load(second);
    assert.equal(calls, 2);
    pending.get(contextKey(first))?.resolve(emptyUploads(contextKey(first)));
    pending.get(contextKey(second))?.resolve(emptyUploads(contextKey(second)));
    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);
    assert.notEqual(firstResult.admin.marker, secondResult.admin.marker);
  }

  await test('Home today followed immediately by Calendar future month uses independent flights', async () => {
    await assertConcurrentIsolation(localDate(2026, 8, 18), localDate(2026, 11, 1));
  });

  await test('Calendar future month followed immediately by Home today uses independent flights', async () => {
    await assertConcurrentIsolation(localDate(2026, 11, 1), localDate(2026, 8, 18));
  });

  await test('concurrent requests for the same context remain single-flight', async () => {
    const operation = deferred<any>();
    let calls = 0;
    const load = createCache(async () => {
      calls += 1;
      return operation.promise;
    }, () => 1_000);
    const date = localDate(2026, 8, 18);
    const first = load(date);
    const second = load(date);
    assert.equal(calls, 1);
    const value = emptyUploads('same-context');
    operation.resolve(value);
    const results = await Promise.all([first, second]);
    assert.strictEqual(results[0], value);
    assert.strictEqual(results[1], value);
  });

  function calendarHarness() {
    let current = true;
    let loading = false;
    const loadingTransitions: boolean[] = [];
    const errors: unknown[] = [];
    let finalizations = 0;
    return {
      options(run: () => Promise<void>) {
        return {
          isCurrent: () => current,
          setLoading(value: boolean) {
            loading = value;
            loadingTransitions.push(value);
          },
          run,
          onError(error: unknown) {
            errors.push(error);
          },
          onFinally() {
            finalizations += 1;
          },
        };
      },
      deactivate() {
        current = false;
      },
      state() {
        return { current, loading, loadingTransitions, errors, finalizations };
      },
    };
  }

  await test('metadata discovery rejection clears loading for the active Calendar request', async () => {
    const harness = calendarHarness();
    await runCalendarLifecycle(harness.options(async () => {
      await Promise.all([Promise.resolve('published'), Promise.reject(new Error('metadata failed'))]);
    }));
    assert.equal(harness.state().loading, false);
    assert.deepEqual(harness.state().loadingTransitions, [true, false]);
    assert.equal(harness.state().errors.length, 1);
    assert.equal(harness.state().finalizations, 1);
  });

  await test('published discovery rejection keeps the imported fallback path and clears loading', async () => {
    const harness = calendarHarness();
    let fallbackUsed = false;
    await runCalendarLifecycle(harness.options(async () => {
      const published = Promise.reject(new Error('published failed')).catch(() => {
        fallbackUsed = true;
        return 'legacy';
      });
      await Promise.all([published, Promise.resolve('metadata')]);
    }));
    assert.equal(fallbackUsed, true);
    assert.equal(harness.state().loading, false);
    assert.equal(harness.state().errors.length, 0);
  });

  await test('both discoveries start and one rejection reaches active cleanup', async () => {
    const harness = calendarHarness();
    let publishedStarted = false;
    let metadataStarted = false;
    await runCalendarLifecycle(harness.options(async () => {
      const published = Promise.resolve().then(() => {
        publishedStarted = true;
        return 'published';
      });
      const metadata = Promise.resolve().then(() => {
        metadataStarted = true;
        throw new Error('metadata failed');
      });
      await Promise.all([published, metadata]);
    }));
    assert.equal(publishedStarted, true);
    assert.equal(metadataStarted, true);
    assert.equal(harness.state().loading, false);
    assert.equal(harness.state().errors.length, 1);
  });

  await test('stale failed request cannot clear loading for the newer active request', async () => {
    let sequence = 1;
    let loading = false;
    const oldOperation = deferred<void>();
    const newOperation = deferred<void>();
    const oldErrors: unknown[] = [];
    const oldRun = runCalendarLifecycle({
      isCurrent: () => sequence === 1,
      setLoading: (value) => { loading = value; },
      run: () => oldOperation.promise,
      onError: (error) => { oldErrors.push(error); },
      onFinally: () => undefined,
    });
    sequence = 2;
    const newRun = runCalendarLifecycle({
      isCurrent: () => sequence === 2,
      setLoading: (value) => { loading = value; },
      run: () => newOperation.promise,
      onError: () => undefined,
      onFinally: () => undefined,
    });
    oldOperation.reject(new Error('stale metadata failed'));
    await oldRun;
    assert.equal(oldErrors.length, 1);
    assert.equal(loading, true);
    newOperation.resolve();
    await newRun;
    assert.equal(loading, false);
  });

  await test('unmount during load prevents post-cleanup state updates', async () => {
    const harness = calendarHarness();
    const operation = deferred<void>();
    const run = runCalendarLifecycle(harness.options(() => operation.promise));
    harness.deactivate();
    operation.resolve();
    await run;
    assert.deepEqual(harness.state().loadingTransitions, [true]);
    assert.equal(harness.state().finalizations, 1);
  });

  await test('production Calendar discovery is inside the lifecycle and keeps published fallback', () => {
    const source = read('app/useRosterCalendar.ts');
    const lifecycleStart = source.indexOf('const lifecycle = createRosterCalendarLoadLifecycle({');
    const tryStart = source.indexOf('    try {', lifecycleStart);
    const discoveryStart = source.indexOf('const [publishedSchedule, currentUploads] = await Promise.all([', tryStart);
    const lifecycleFinish = source.indexOf('lifecycle.finish();', discoveryStart);
    assert(lifecycleStart >= 0 && tryStart > lifecycleStart && discoveryStart > tryStart && lifecycleFinish > discoveryStart);
    assert(source.slice(discoveryStart, lifecycleFinish).includes('loadPublishedSchedulingCalendar'));
    assert(source.slice(discoveryStart, lifecycleFinish).includes('loadCurrentRosterUploads'));
    assert(source.slice(discoveryStart, lifecycleFinish).includes("return { items: [], coveredDates: new Set<string>(), activeVersionIds: [], conflicts: [] };"));
  });

  await test('Sprint 3A adds no Firestore writes or new query/listener shapes', () => {
    const uploads = read('app/currentRosterUploads.ts');
    const calendar = read('app/useRosterCalendar.ts');
    const combined = `${uploads}\n${calendar}`;
    assert(!/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(combined));
    assert.equal((calendar.match(/\bonSnapshot\s*\(/g) || []).length, 3);
    assert.equal((calendar.match(/\bquery\s*\(/g) || []).length, 2);
    assert.equal((calendar.match(/\bcollection\s*\(/g) || []).length, 2);
    assert(uploads.includes('const periodKeys = [currentPeriod, nextPeriod, previousPeriod];'));
    assert(uploads.includes('raw.isActive === true'));
    assert(uploads.includes('raw.isCurrent === true'));
    assert(uploads.includes('raw.current === true'));
    assert(uploads.includes('latestUploadKey'));
  });

  console.log(`Performance Sprint 3A roster/calendar safety smoke passed (${passed} tests).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
