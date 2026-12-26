import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildDashboardContext } from '../app/dashboard/dashboardContext';
import {
  buildLoadStatsDocumentId,
  createLoadStatsRequestTracker,
  createLoadStatsSelection,
  isSameLoadStatsSelection,
} from '../app/loadStats/loadStatsIdentity';
import {
  canEditLoadStats,
  normalizeLoadStatsSummary,
  projectLoadStatsFormValues,
} from '../app/loadStats/loadStatsSelectors';
import {
  createLoadStatsService,
  LOAD_STATS_COLLECTION,
  type LoadStatsDocumentSnapshot,
  type LoadStatsServiceAdapter,
} from '../app/loadStats/loadStatsService';
import type { LoadStatsSelection } from '../app/loadStats/loadStatsTypes';
import { getRoleCapabilities } from '../app/roles';

let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function selection(dateKey: string, shift: string, group: string) {
  return createLoadStatsSelection({ dateKey, shift, group });
}

function submittedData(target: LoadStatsSelection, extra: Record<string, unknown> = {}) {
  return {
    date: target.dateKey,
    shift: target.shift,
    group: target.group,
    areas: {},
    totalHours: 0,
    totalRequiredStaff: 0,
    totalPatients: 0,
    ...extra,
  };
}

function createMockAdapter(documents: Record<string, Record<string, unknown>> = {}) {
  const reads: Array<{ collection: string; id: string }> = [];
  const writes: Array<{ collection: string; id: string; payload: Record<string, unknown>; options: { merge: true } }> = [];
  const timestamp = Object.freeze({ kind: 'server-timestamp' });
  const adapter: LoadStatsServiceAdapter = {
    async readDocument(collection, id) {
      reads.push({ collection, id });
      return documents[id] ? { exists: true, data: documents[id] } : { exists: false };
    },
    async writeDocument(collection, id, payload, options) {
      writes.push({ collection, id, payload, options });
    },
    serverTimestamp: () => timestamp,
  };
  return { adapter, reads, writes, timestamp };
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

async function main() {
await test('document ID preserves Day production format', () => {
  assert.equal(buildLoadStatsDocumentId(selection('2026-07-14', 'day', 'cc')), '2026-07-14_DAY_CC');
});

await test('document ID preserves Night production format and another group', () => {
  assert.equal(buildLoadStatsDocumentId(selection('2026-07-15', 'NIGHT', 'gc')), '2026-07-15_NIGHT_GC');
});

await test('document ID preserves Clinic production format', () => {
  assert.equal(buildLoadStatsDocumentId(selection('2026-07-19', 'clinic', 'clinics')), '2026-07-19_CLINIC_CLINICS');
});

await test('selection trims date/group and normalizes casing', () => {
  assert.equal(buildLoadStatsDocumentId(createLoadStatsSelection({ dateKey: ' 2026-07-14 ', shift: ' night ', group: ' cc ' })), '2026-07-14_NIGHT_CC');
});

await test('invalid date is rejected', () => {
  assert.throws(() => selection('2026-02-30', 'DAY', 'cc'), /Invalid Load Stats date/);
});

await test('invalid shift is rejected', () => {
  assert.throws(() => selection('2026-07-14', 'current', 'cc'), /Invalid Load Stats shift/);
});

await test('empty group is rejected', () => {
  assert.throws(() => selection('2026-07-14', 'DAY', '  '), /group is required/);
});

await test('date, shift, and group each change document identity', () => {
  const base = buildLoadStatsDocumentId(selection('2026-07-14', 'DAY', 'cc'));
  assert.notEqual(base, buildLoadStatsDocumentId(selection('2026-07-15', 'DAY', 'cc')));
  assert.notEqual(base, buildLoadStatsDocumentId(selection('2026-07-14', 'NIGHT', 'cc')));
  assert.notEqual(base, buildLoadStatsDocumentId(selection('2026-07-14', 'DAY', 'er')));
});

await test('strict read never falls back to another date, shift, or group', async () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const other = selection('2026-07-15', 'NIGHT', 'gc');
  const mock = createMockAdapter({ [buildLoadStatsDocumentId(other)]: submittedData(other, { totalHours: 88 }) });
  const result = await createLoadStatsService(mock.adapter).readLoadStats(target);
  assert.equal(result.status, 'not_submitted');
  assert.equal(result.summary.totalHours, 0);
  assert.deepEqual(mock.reads, [{ collection: LOAD_STATS_COLLECTION, id: buildLoadStatsDocumentId(target) }]);
});

await test('missing exact document stays Not Submitted with zero defaults and no metadata', async () => {
  const mock = createMockAdapter();
  const result = await createLoadStatsService(mock.adapter).readLoadStats(selection('2026-07-14', 'DAY', 'er'));
  assert.equal(result.status, 'not_submitted');
  assert.equal(result.summary.totalHours, 0);
  assert.equal(result.summary.totalRequiredStaff, 0);
  assert.equal(result.summary.totalPatients, 0);
  assert.equal(result.summary.updatedAt, undefined);
  assert.equal(result.summary.updatedBy, undefined);
  assert.equal(result.error, null);
  assert.equal(mock.writes.length, 0);
});

await test('submitted all-zero document remains Submitted', async () => {
  const target = selection('2026-07-14', 'NIGHT', 'cc');
  const mock = createMockAdapter({ [buildLoadStatsDocumentId(target)]: submittedData(target) });
  const result = await createLoadStatsService(mock.adapter).readLoadStats(target);
  assert.equal(result.status, 'submitted');
  assert.equal(result.summary.totalHours, 0);
  assert.equal(result.summary.totalRequiredStaff, 0);
});

await test('complete normalization preserves totals, areas, and update metadata', () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const updatedAt = { seconds: 123 };
  const summary = normalizeLoadStatsSummary(submittedData(target, {
    areas: { AICU: { hours: 24, requiredStaff: 2 } },
    totalHours: 24,
    totalRequiredStaff: 2,
    updatedAt,
    updatedBy: 'actor',
    updatedByName: 'Test Actor',
  }), target);
  assert.equal(summary.totalHours, 24);
  assert.equal(summary.areas.AICU.hours, 24);
  assert.equal(summary.updatedAt, updatedAt);
  assert.equal(summary.updatedBy, 'actor');
});

await test('partial normalization preserves numeric-string and area fallback behavior', () => {
  const target = selection('2026-07-14', 'DAY', 'gc');
  const summary = normalizeLoadStatsSummary(submittedData(target, {
    areas: { UNIT: { actualHours: '12' as unknown as number, requiredStaff: '1.5' as unknown as number } },
    totalHours: null,
    totalRequiredStaff: undefined,
    ignoredField: 'ignored',
  }), target);
  assert.equal(summary.totalHours, 12);
  assert.equal(summary.totalRequiredStaff, 1.5);
  assert.equal(summary.areas.UNIT.hours, 12);
  assert.equal((summary as any).ignoredField, undefined);
});

await test('null and missing numeric fields normalize to zero', () => {
  const target = selection('2026-07-14', 'DAY', 'er');
  const summary = normalizeLoadStatsSummary(submittedData(target, { areas: { ER: { hours: null as unknown as number } } }), target);
  assert.equal(summary.areas.ER.hours, 0);
  assert.equal(summary.areas.ER.requiredStaff, 0);
});

await test('form projection preserves blanks and raw numeric string display', () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const values = projectLoadStatsFormValues({ areas: { A: { hours: '01' as unknown as number }, B: { hours: null as unknown as number } } }, target, ['A', 'B', 'C']);
  assert.deepEqual(values, { A: '01', B: '', C: '' });
});

await test('one normal selection load performs exactly one document read', async () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const mock = createMockAdapter({ [buildLoadStatsDocumentId(target)]: submittedData(target) });
  await createLoadStatsService(mock.adapter).readLoadStats(target);
  assert.equal(mock.reads.length, 1);
  assert.equal(mock.writes.length, 0);
});

await test('malformed context document is an error, not Not Submitted', async () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const mock = createMockAdapter({
    [buildLoadStatsDocumentId(target)]: submittedData(selection('2026-07-15', 'DAY', 'cc')),
  });
  const result = await createLoadStatsService(mock.adapter).readLoadStats(target);
  assert.equal(result.status, 'error');
  assert.ok(result.error);
});

await test('save uses exact selected ID, one merged write, and current metadata fields', async () => {
  const target = selection('2026-07-14', 'DAY', 'cc');
  const mock = createMockAdapter();
  const result = await createLoadStatsService(mock.adapter).saveLoadStats({
    selection: target,
    areas: ['AICU'],
    values: { AICU: '24' },
    ideals: { AICU: 12 },
    actor: { employeeId: '00123', fullName: 'Test Actor' },
  });
  assert.equal(result.documentId, '2026-07-14_DAY_CC');
  assert.equal(mock.writes.length, 1);
  assert.equal(mock.writes[0].collection, LOAD_STATS_COLLECTION);
  assert.deepEqual(mock.writes[0].options, { merge: true, expectedRevision: 0 });
  assert.equal(mock.writes[0].payload.updatedAt, mock.timestamp);
  assert.equal(mock.writes[0].payload.updatedBy, '00123');
  assert.equal(mock.writes[0].payload.updatedByName, 'Test Actor');
  assert.equal((mock.writes[0].payload.areas as any).AICU.requiredStaff, 2);
});

await test('date, shift, and group changes alter only the exact save destination', async () => {
  const mock = createMockAdapter();
  const service = createLoadStatsService(mock.adapter);
  const targets = [
    selection('2026-07-14', 'DAY', 'cc'),
    selection('2026-07-15', 'DAY', 'cc'),
    selection('2026-07-14', 'NIGHT', 'cc'),
    selection('2026-07-14', 'DAY', 'gc'),
  ];
  for (const target of targets) {
    await service.saveLoadStats({ selection: target, areas: [], values: {}, ideals: {}, actor: {} });
  }
  assert.deepEqual(mock.writes.map((write) => write.id), targets.map(buildLoadStatsDocumentId));
});

await test('save forwards the loaded revision rather than silently resetting concurrency authority', async () => {
  const mock=createMockAdapter();
  await createLoadStatsService(mock.adapter).saveLoadStats({selection:selection('2026-07-14','DAY','er'),areas:['ER'],values:{ER:'34'},ideals:{ER:17},actor:{},expectedRevision:7});
  assert.deepEqual(mock.writes[0].options,{merge:true,expectedRevision:7});
});

for (const staleOutcome of ['submitted', 'missing', 'error'] as const) {
  await test(`read race rejects stale ${staleOutcome} response`, async () => {
    const targetA = selection('2026-07-14', 'DAY', 'cc');
    const targetB = selection('2026-07-15', 'NIGHT', 'gc');
    const pending = new Map<string, ReturnType<typeof deferred<LoadStatsDocumentSnapshot>>>();
    const adapter: LoadStatsServiceAdapter = {
      readDocument: async (_collection, id) => {
        const request = deferred<LoadStatsDocumentSnapshot>();
        pending.set(id, request);
        return request.promise;
      },
      writeDocument: async () => undefined,
      serverTimestamp: () => null,
    };
    const service = createLoadStatsService(adapter);
    const tracker = createLoadStatsRequestTracker();
    let visible = '';
    const tokenA = tracker.start(targetA);
    const readA = service.readLoadStats(targetA)
      .then((result) => { if (tracker.isCurrent(tokenA)) visible = result.status; })
      .catch(() => { if (tracker.isCurrent(tokenA)) visible = 'error'; });
    const tokenB = tracker.start(targetB);
    const readB = service.readLoadStats(targetB)
      .then((result) => { if (tracker.isCurrent(tokenB)) visible = `${result.status}:B`; });
    pending.get(buildLoadStatsDocumentId(targetB))!.resolve({ exists: true, data: submittedData(targetB) });
    await readB;
    assert.equal(visible, 'submitted:B');
    const pendingA = pending.get(buildLoadStatsDocumentId(targetA))!;
    if (staleOutcome === 'submitted') pendingA.resolve({ exists: true, data: submittedData(targetA) });
    else if (staleOutcome === 'missing') pendingA.resolve({ exists: false });
    else pendingA.reject(new Error('read failed'));
    await readA;
    assert.equal(visible, 'submitted:B');
  });
}

await test('save race keeps immutable A destination and does not replace visible B', async () => {
  const targetA = selection('2026-07-14', 'DAY', 'cc');
  const targetB = selection('2026-07-15', 'NIGHT', 'gc');
  const writeDone = deferred<void>();
  const writes: string[] = [];
  const service = createLoadStatsService({
    readDocument: async () => ({ exists: false }),
    writeDocument: async (_collection, id) => {
      writes.push(id);
      await writeDone.promise;
    },
    serverTimestamp: () => null,
  });
  let activeSelection = targetA;
  let visible = 'A';
  const savePromise = service.saveLoadStats({ selection: targetA, areas: [], values: {}, ideals: {}, actor: {} })
    .then((result) => {
      if (isSameLoadStatsSelection(activeSelection, result.selection)) visible = 'saved-A';
    });
  activeSelection = targetB;
  visible = 'B';
  writeDone.resolve();
  await savePromise;
  assert.deepEqual(writes, ['2026-07-14_DAY_CC']);
  assert.equal(visible, 'B');
});

await test('DashboardContext selected Load Stats identity stays independent from current slot', () => {
  const context = buildDashboardContext({
    now: new Date('2026-07-14T07:00:00.000Z'),
    selectedDateKey: '2026-07-16',
    selectedShift: 'night',
  });
  const target = selection(context.loadStatsDateKey, context.loadStatsShift, 'gc');
  assert.equal(buildLoadStatsDocumentId(target), '2026-07-16_NIGHT_GC');
  assert.notEqual(target.dateKey, context.currentSlot.dateKey);
});

await test('Load Stats role parity reuses dashboard authorization', () => {
  ['owner', 'operation', 'line_manager', 'supervisor', 'employee', 'orientee'].forEach((role) => {
    assert.equal(canEditLoadStats(role), getRoleCapabilities(role).canUseDashboard);
  });
});

await test('pure Load Stats source boundary excludes UI, Functions, and unrelated domains', () => {
  const root = process.cwd();
  ['loadStatsTypes.ts', 'loadStatsIdentity.ts', 'loadStatsSelectors.ts', 'loadStatsService.ts'].forEach((file) => {
    const source = fs.readFileSync(path.join(root, 'app', 'loadStats', file), 'utf8');
    assert.doesNotMatch(source, /from ['"]react(?:-native)?['"]/);
    assert.doesNotMatch(source, /OperationsDashboardScreen|functions\/|clinicMidnight|education|orientee|scheduleCode/i);
  });
  const serviceSource = fs.readFileSync(path.join(root, 'app', 'loadStats', 'loadStatsService.ts'), 'utf8');
  assert.doesNotMatch(serviceSource, /firebase|onSnapshot|getDocs|where\(|orderBy\(/i);
});

await test('production adapter reads exact identity and sends save through the revision-guarded callable', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'app', 'loadStats', 'loadStatsFirestoreService.ts'), 'utf8');
  assert.match(source, /getDoc\(doc\(db, collectionName, documentId\)\)/);
  assert.doesNotMatch(source, /setDoc\(/);
  const calls:any[]=[];
  const {productionModule}=require('./helpers/production-source-harness.cjs');
  const adapter=productionModule('app/loadStats/loadStatsFirestoreService.ts',{
    'firebase/firestore':{doc:(...args:any[])=>args,getDoc:async()=>({exists:()=>false}),serverTimestamp:()=>({syntheticServerTimestamp:true})},
    '../firebaseConfig':{db:{},cloudFunctions:{}},
    './loadStatsService':{createLoadStatsService},
    '../viewAs/guardedFunctions':{httpsCallable:(_:unknown,name:string)=>async(payload:unknown)=>{calls.push({name,payload});}},
  });
  await adapter.saveLoadStats({selection:selection('2026-07-14','DAY','er'),areas:['ER'],values:{ER:'34'},ideals:{ER:17},actor:{employeeId:'forged',fullName:'forged'},expectedRevision:7});
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'mutateLoadStatsShift');
  assert.equal(calls[0].payload.expectedRevision,7);
  assert.equal(calls[0].payload.documentId,'2026-07-14_DAY_ER');
  for(const field of ['updatedAt','submittedAt','updatedBy','updatedByName'])assert.equal(field in calls[0].payload.data,false);
  assert.doesNotMatch(source, /getDocs|onSnapshot|where\(|orderBy\(/);
});

console.log(`\nLoad Stats service smoke: ${passed}/${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
