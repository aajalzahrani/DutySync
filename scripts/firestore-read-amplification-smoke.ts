import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  loadNotificationReadBatch,
  subscribeInitialSnapshotBatch,
} from '../app/firestoreReadPolicy';
import {
  createBoundedHomeRosterUploadLookup,
  selectLatestTopLevelRosterUploadId,
  selectTrustedHomeRosterUploadId,
} from '../app/homeRosterUploadPolicy';
import { createNotificationRegistrationCoordinator } from '../app/notifications/notificationRegistrationCoordinator';

const ROOT = path.resolve(__dirname, '..');
const XLSX = require('xlsx');
const {
  buildOneDriveContentBaselinePatch,
  decideOneDriveQueueImport,
  findActiveOneDriveQueueMatch,
  hashWorkbookModelSemanticContent,
  hashWorkbookSemanticContent,
  shouldPersistOneDriveContentBaselineForSkip,
} = require('../functions/oneDriveContentHash');
let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function read(relativePath: string) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

type MockListener<T> = {
  active: boolean;
  next: (snapshot: T) => void;
  error: (error: unknown) => void;
};

function createListenerHarness<TSource extends string, TSnapshot>() {
  const listeners = new Map<TSource, MockListener<TSnapshot>>();
  let attachments = 0;
  let activeListeners = 0;
  let unsubscribes = 0;

  return {
    subscribe(source: TSource, next: (snapshot: TSnapshot) => void, error: (error: unknown) => void) {
      attachments += 1;
      activeListeners += 1;
      const listener = { active: true, next, error };
      listeners.set(source, listener);
      return () => {
        if (!listener.active) return;
        listener.active = false;
        activeListeners -= 1;
        unsubscribes += 1;
      };
    },
    emit(source: TSource, snapshot: TSnapshot) {
      const listener = listeners.get(source);
      if (listener?.active) listener.next(snapshot);
    },
    fail(source: TSource, error: unknown) {
      const listener = listeners.get(source);
      if (listener?.active) listener.error(error);
    },
    counts() {
      return { attachments, activeListeners, unsubscribes };
    },
  };
}

function makeSemanticWorkbook({
  value = 'D15',
  formula = '',
  sheetName = 'Schedule',
  ref = 'A1:B2',
  merge = '',
  date1904 = false,
  title = '',
  style = null as any,
} = {}) {
  const sheet: any = {
    A1: { t: 's', v: 'Employee', w: 'Employee' },
    B1: { t: 's', v: '2026-07-21', w: '2026-07-21' },
    A2: { t: 's', v: 'Example', w: 'Example' },
    B2: formula
      ? { t: 'n', v: 1, w: '1', f: formula }
      : { t: 's', v: value, w: value },
    '!ref': ref,
    ...(merge ? { '!merges': [XLSX.utils.decode_range(merge)] } : {}),
  };
  if (style) sheet.B2.s = style;
  return {
    SheetNames: [sheetName],
    Sheets: { [sheetName]: sheet },
    Workbook: { WBProps: { date1904 } },
    Props: { Title: title },
  };
}

type QueueRecord = {
  id: string;
  rosterType: string;
  status: string;
  contentHash?: string;
  fileHash?: string;
};

function createActiveQueueLookup(records: QueueRecord[], calls: any[] = []) {
  return {
    calls,
    lookup: async ({ hashField, hashValue, rosterType, status, limit }: any) => {
      calls.push({ hashField, hashValue, rosterType, status, limit });
      const match = records
        .filter((record) => record.rosterType === rosterType)
        .filter((record) => record.status === status)
        .filter((record) => (record as any)[hashField] === hashValue)
        .slice(0, limit)[0];
      return match || null;
    },
  };
}

function mergeContentBaseline(state: any, patch: any) {
  return {
    ...state,
    ...patch,
    lastContentHashByRosterType: {
      ...(state.lastContentHashByRosterType || {}),
      ...(patch.lastContentHashByRosterType || {}),
    },
  };
}

async function main() {
  await test('OneDrive semantic hash ignores workbook package metadata but detects cell changes', () => {
    const makeWorkbook = (value: string, title: string) => {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['Employee', '2026-07-21'],
        ['Example', value],
      ]), 'Schedule');
      workbook.Props = { Title: title, Author: title };
      return XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
    };
    const first = makeWorkbook('D15', 'first package metadata');
    const sameCells = makeWorkbook('D15', 'second package metadata');
    const changedCell = makeWorkbook('N15', 'second package metadata');
    const rawHash = (value: string) => crypto.createHash('sha1').update(Buffer.from(value, 'base64')).digest('hex');

    assert.notEqual(rawHash(first), rawHash(sameCells));
    assert.equal(hashWorkbookSemanticContent(first), hashWorkbookSemanticContent(sameCells));
    assert.notEqual(hashWorkbookSemanticContent(first), hashWorkbookSemanticContent(changedCell));
  });

  await test('semantic hash ignores core metadata and visual style-only changes', () => {
    const base = makeSemanticWorkbook({ title: 'first' });
    const metadataChanged = makeSemanticWorkbook({ title: 'second' });
    const styleChanged = makeSemanticWorkbook({ title: 'first', style: { fill: { fgColor: { rgb: 'FF0000' } } } });
    assert.equal(hashWorkbookModelSemanticContent(base), hashWorkbookModelSemanticContent(metadataChanged));
    assert.equal(hashWorkbookModelSemanticContent(base), hashWorkbookModelSemanticContent(styleChanged));
  });

  await test('semantic hash changes for populated cell and formula changes', () => {
    assert.notEqual(
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ value: 'D15' })),
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ value: 'N15' })),
    );
    assert.notEqual(
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ formula: '1+0' })),
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ formula: '2-1' })),
    );
  });

  await test('semantic hash changes for sheet name merge and importer range changes', () => {
    const base = hashWorkbookModelSemanticContent(makeSemanticWorkbook());
    assert.notEqual(base, hashWorkbookModelSemanticContent(makeSemanticWorkbook({ sheetName: 'Roster' })));
    assert.notEqual(base, hashWorkbookModelSemanticContent(makeSemanticWorkbook({ merge: 'A1:B1' })));
    assert.notEqual(base, hashWorkbookModelSemanticContent(makeSemanticWorkbook({ ref: 'A1:C20' })));
  });

  await test('semantic hash includes the Excel date1904 system flag', () => {
    assert.notEqual(
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ date1904: false })),
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ date1904: true })),
    );
  });

  await test('identical importer-consumed workbook models have identical semantic hashes', () => {
    assert.equal(
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ formula: '1+0', merge: 'A1:B1', date1904: true })),
      hashWorkbookModelSemanticContent(makeSemanticWorkbook({ formula: '1+0', merge: 'A1:B1', date1904: true })),
    );
  });

  await test('production queue decision preserves force sync and defaults legacy jobs to non-forced', () => {
    assert.deepEqual(decideOneDriveQueueImport({ forceSync: false, matchesProcessed: true }), {
      forceSync: false, matchesProcessed: true, shouldImport: false, reason: 'unchanged_content',
    });
    assert.equal(decideOneDriveQueueImport({ forceSync: true, matchesProcessed: true }).shouldImport, true);
    assert.equal(decideOneDriveQueueImport({ forceSync: undefined, matchesProcessed: true }).shouldImport, false);
    assert.equal(decideOneDriveQueueImport({ forceSync: false, matchesProcessed: false }).shouldImport, true);
    assert.equal(decideOneDriveQueueImport({ forceSync: true, matchesProcessed: false }).shouldImport, true);
  });

  await test('direct force processing imports unchanged schedule content through the production decision', () => {
    const directJobData = { forceSync: true };
    const decision = decideOneDriveQueueImport({
      forceSync: directJobData.forceSync,
      matchesProcessed: true,
    });
    assert.equal(decision.shouldImport, true);
    assert.equal(decision.reason, 'forced');
  });

  await test('force queued behind an active lock remains forced when the worker retries it', () => {
    const persistedQueueJob = { forceSync: true };
    const workerDecision = decideOneDriveQueueImport({
      forceSync: persistedQueueJob.forceSync,
      matchesProcessed: true,
    });
    assert.equal(workerDecision.shouldImport, true);
    assert.equal(workerDecision.forceSync, true);
  });

  await test('new active queue job is detected by matching semantic content first', async () => {
    const harness = createActiveQueueLookup([
      { id: 'semantic', rosterType: 'cc', status: 'queued', contentHash: 'content-a', fileHash: 'raw-a' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      contentHash: 'content-a', fileHash: 'raw-a', rosterType: 'cc', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match?.id, 'semantic');
    assert.deepEqual(harness.calls, [
      { hashField: 'contentHash', hashValue: 'content-a', rosterType: 'cc', status: 'queued', limit: 1 },
    ]);
  });

  await test('legacy active queue job without contentHash is detected by raw-hash fallback', async () => {
    const harness = createActiveQueueLookup([
      { id: 'legacy', rosterType: 'gc', status: 'queued', fileHash: 'raw-legacy' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      contentHash: 'new-semantic', fileHash: 'raw-legacy', rosterType: 'gc', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match?.id, 'legacy');
    assert.deepEqual(harness.calls.map((call) => `${call.hashField}:${call.status}`), [
      'contentHash:queued', 'contentHash:importing', 'fileHash:queued',
    ]);
  });

  await test('active queue match from another roster type is ignored', async () => {
    const harness = createActiveQueueLookup([
      { id: 'other', rosterType: 'gc', status: 'queued', contentHash: 'same', fileHash: 'same-raw' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      contentHash: 'same', fileHash: 'same-raw', rosterType: 'cc', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match, null);
  });

  await test('historical rows cannot hide an active queued match because status is filtered before limit', async () => {
    const history = Array.from({ length: 12 }, (_, index) => ({
      id: `history-${index}`,
      rosterType: 'admin',
      status: index % 2 ? 'done' : 'skipped',
      contentHash: 'same-content',
      fileHash: 'same-raw',
    }));
    const harness = createActiveQueueLookup([
      ...history,
      { id: 'active-after-history', rosterType: 'admin', status: 'queued', contentHash: 'same-content', fileHash: 'same-raw' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      contentHash: 'same-content', fileHash: 'same-raw', rosterType: 'admin', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match?.id, 'active-after-history');
    assert.equal(harness.calls[0].status, 'queued');
    assert.equal(harness.calls[0].limit, 1);
  });

  await test('historical done job alone does not block a new queue job', async () => {
    const harness = createActiveQueueLookup([
      { id: 'done', rosterType: 'ambulatory', status: 'done', contentHash: 'same', fileHash: 'same-raw' },
    ]);
    assert.equal(await findActiveOneDriveQueueMatch({
      contentHash: 'same', fileHash: 'same-raw', rosterType: 'ambulatory', lookupActiveMatch: harness.lookup,
    }), null);
  });

  await test('active importing queue job is detected', async () => {
    const harness = createActiveQueueLookup([
      { id: 'importing', rosterType: 'cc', status: 'importing', contentHash: 'content-importing' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      contentHash: 'content-importing', rosterType: 'cc', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match?.id, 'importing');
  });

  await test('active queued job is detected', async () => {
    const harness = createActiveQueueLookup([
      { id: 'queued', rosterType: 'gc', status: 'queued', fileHash: 'raw-queued' },
    ]);
    const match = await findActiveOneDriveQueueMatch({
      fileHash: 'raw-queued', rosterType: 'gc', lookupActiveMatch: harness.lookup,
    });
    assert.equal(match?.id, 'queued');
  });

  await test('failed queue job is ignored', async () => {
    const harness = createActiveQueueLookup([
      { id: 'failed', rosterType: 'cc', status: 'failed', contentHash: 'failed-content', fileHash: 'failed-raw' },
    ]);
    assert.equal(await findActiveOneDriveQueueMatch({
      contentHash: 'failed-content', fileHash: 'failed-raw', rosterType: 'cc', lookupActiveMatch: harness.lookup,
    }), null);
  });

  await test('changed semantic content with a different raw hash is not blocked', async () => {
    const harness = createActiveQueueLookup([
      { id: 'old', rosterType: 'cc', status: 'queued', contentHash: 'old-content', fileHash: 'old-raw' },
    ]);
    assert.equal(await findActiveOneDriveQueueMatch({
      contentHash: 'new-content', fileHash: 'new-raw', rosterType: 'cc', lookupActiveMatch: harness.lookup,
    }), null);
  });

  await test('changed Staff Data cooldown skip does not advance baseline and remains importable later', () => {
    const state = { lastContentHashByRosterType: { staff_data: 'processed-old' } };
    assert.equal(shouldPersistOneDriveContentBaselineForSkip('cooldown'), false);
    const afterCooldownSkip = mergeContentBaseline(state, {});
    assert.equal(afterCooldownSkip.lastContentHashByRosterType.staff_data, 'processed-old');
    assert.notEqual(afterCooldownSkip.lastContentHashByRosterType.staff_data, 'changed-new');
    assert.equal(decideOneDriveQueueImport({
      forceSync: false,
      matchesProcessed: afterCooldownSkip.lastContentHashByRosterType.staff_data === 'changed-new',
    }).shouldImport, true);
  });

  await test('changed Orientee Data cooldown skip does not become the baseline', () => {
    assert.equal(shouldPersistOneDriveContentBaselineForSkip('cooldown'), false);
    const state = { lastContentHashByRosterType: { orientee_data: 'old' } };
    assert.deepEqual(mergeContentBaseline(state, {}), state);
  });

  await test('changed Personnel File cooldown skip does not become the baseline', () => {
    assert.equal(shouldPersistOneDriveContentBaselineForSkip('cooldown'), false);
    const state = { lastContentHashByRosterType: { personnel_file: 'old' } };
    assert.deepEqual(mergeContentBaseline(state, {}), state);
  });

  await test('proven unchanged typed files may learn the semantic baseline', () => {
    assert.equal(shouldPersistOneDriveContentBaselineForSkip('unchanged'), true);
    assert.equal(shouldPersistOneDriveContentBaselineForSkip('force_unchanged'), true);
    assert.deepEqual(buildOneDriveContentBaselinePatch('staff_data', 'learned'), {
      lastContentHash: 'learned',
      lastContentHashByRosterType: { staff_data: 'learned' },
    });
  });

  await test('successful import updates only its roster baseline and preserves other roster hashes', () => {
    const state = { lastContentHashByRosterType: { cc: 'old-cc', gc: 'keep-gc' } };
    const result = mergeContentBaseline(state, buildOneDriveContentBaselinePatch('cc', 'new-cc'));
    assert.deepEqual(result.lastContentHashByRosterType, { cc: 'new-cc', gc: 'keep-gc' });
  });

  await test('Staff Data baseline update preserves Personnel and Orientee hashes', () => {
    const state = { lastContentHashByRosterType: { personnel_file: 'personnel', orientee_data: 'orientee' } };
    const result = mergeContentBaseline(state, buildOneDriveContentBaselinePatch('staff_data', 'staff'));
    assert.deepEqual(result.lastContentHashByRosterType, {
      personnel_file: 'personnel', orientee_data: 'orientee', staff_data: 'staff',
    });
  });

  await test('independent roster baseline patches cannot overwrite each other', () => {
    const ccPatch = buildOneDriveContentBaselinePatch('cc', 'cc-new');
    const gcPatch = buildOneDriveContentBaselinePatch('gc', 'gc-new');
    const result = mergeContentBaseline(mergeContentBaseline({}, ccPatch), gcPatch);
    assert.deepEqual(result.lastContentHashByRosterType, { cc: 'cc-new', gc: 'gc-new' });
  });

  await test('failed import path never updates the semantic baseline', () => {
    const source = read('functions/index.js');
    const successStart = source.indexOf('async function finalizeOneDriveImportSuccess');
    const failureStart = source.indexOf('async function finalizeOneDriveImportFailure');
    const failureEnd = source.indexOf('async function processOneDriveQueueJob', failureStart);
    const successSource = source.slice(successStart, failureStart);
    const failureSource = source.slice(failureStart, failureEnd);
    assert.ok(successStart >= 0 && failureStart > successStart && failureEnd > failureStart);
    assert.match(successSource, /buildOneDriveContentBaselinePatch\(importedRosterType, contentHash\)/);
    assert.doesNotMatch(failureSource, /buildOneDriveContentBaselinePatch|lastContentHashByRosterType/);
  });

  await test('OneDrive queue checks semantic content before roster import reads', () => {
    const source = read('functions/index.js');
    const processStart = source.indexOf('async function processOneDriveQueueJob');
    const processEnd = source.indexOf('exports.requestOneDriveScheduleSync', processStart);
    const processSource = source.slice(processStart, processEnd);
    assert.ok(processStart >= 0 && processEnd > processStart);
    assert.ok(processSource.indexOf('hashOneDriveWorkbookContent(fileContentBase64)') >= 0);
    assert.match(processSource, /decideOneDriveQueueImport/);
    assert.match(processSource, /const forceSync = jobData\.forceSync === true/);
    assert.ok(processSource.indexOf('decideOneDriveQueueImport') < processSource.indexOf('importOneDriveSupportedFile'));
    assert.match(processSource, /reason: "unchanged_content"/);
    assert.match(source, /lastContentHashByRosterType/);
    assert.match(source, /findActiveOneDriveQueueMatch/);
    assert.match(source, /\.where\(hashField, "==", hashValue\)/);
    assert.match(source, /\.where\("rosterType", "==", activeRosterType\)/);
    assert.match(source, /\.where\("status", "==", status\)/);
    assert.match(source, /\.limit\(limit\)/);
    assert.doesNotMatch(source, /\.limit\(6\)/);
    assert.doesNotMatch(source, /\.\.\.getOneDriveContentHashByType\(settings\)/);
    assert.ok((source.match(/shouldPersistOneDriveContentBaselineForSkip\(typedSkip\.reason\)/g) || []).length >= 2);
    assert.match(source, /result\.reason !== "unchanged_content"/);
    assert.match(source, /if \(importsAttempted >= 4\) break/);
    assert.ok((source.match(/forceSync: isForceForThisRoster/g) || []).length >= 4);
    assert.match(source, /isDuplicateFile && !isForceForThisRoster/);
    assert.match(source, /queuedAfterForceMessage/);
  });

  await test('notification startup skips duplicate canonical getDocs', async () => {
    const reads = { canonical: 0, legacyUser: 0, legacyEmployee: 0 };
    const result = await loadNotificationReadBatch({
      includeCanonical: false,
      readCanonical: async () => { reads.canonical += 1; return ['canonical']; },
      readLegacyUser: async () => { reads.legacyUser += 1; return ['legacy-user']; },
      readLegacyEmployee: async () => { reads.legacyEmployee += 1; return ['legacy-employee']; },
    });
    assert.deepEqual(reads, { canonical: 0, legacyUser: 1, legacyEmployee: 1 });
    assert.equal(result.canonical, undefined);
  });

  await test('notification registration shares one callable across 100 concurrent lifecycle requests', async () => {
    let callableCount = 0;
    let persisted: any = null;
    const coordinator = createNotificationRegistrationCoordinator({
      now: () => 1_000,
      load: async () => persisted,
      save: async (_context, value) => { persisted = value; },
      getCurrentAccountId: () => 'account-a',
      getPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      getExpoPushToken: async () => 'ExpoPushToken[fixture]',
      refreshIdToken: async () => undefined,
      invoke: async (payload) => {
        callableCount += 1;
        return { enabled: payload.enabled, registrationStatus: 'active' };
      },
    });
    const request = {
      accountId: 'account-a',
      deviceId: 'device-a',
      employeeId: '001306',
      source: 'foreground' as const,
      desiredEnabled: true,
      platform: 'android' as const,
      appVersion: '1.28.83',
      buildNumber: '133',
    };
    await Promise.all(Array.from({ length: 100 }, () => coordinator.request(request)));
    assert.equal(callableCount, 1);
    assert.equal(JSON.parse(persisted.success.signature).employeeId, '001306');
  });

  await test('explicit notification refresh reads each intended source once', async () => {
    const reads = { getDocs: 0 };
    const read = async () => { reads.getDocs += 1; return []; };
    await loadNotificationReadBatch({ readCanonical: read, readLegacyUser: read, readLegacyEmployee: read });
    assert.equal(reads.getDocs, 3);
  });

  await test('roster initial snapshots replace direct getDoc reads and publish one batch', async () => {
    const harness = createListenerHarness<'roster-a' | 'roster-b', { exists: boolean }>();
    const snapshots: string[] = [];
    let initialPublishes = 0;
    let changes = 0;
    let getDocCalls = 0;
    const batch = subscribeInitialSnapshotBatch({
      sources: ['roster-a', 'roster-b'] as const,
      subscribe: harness.subscribe,
      applySnapshot: (source) => snapshots.push(source),
      onInitialComplete: () => { initialPublishes += 1; },
      onChange: () => { changes += 1; },
    });

    harness.emit('roster-a', { exists: true });
    assert.equal(initialPublishes, 0);
    harness.emit('roster-b', { exists: false });
    await batch.initial;

    assert.equal(getDocCalls, 0);
    assert.deepEqual(snapshots, ['roster-a', 'roster-b']);
    assert.equal(initialPublishes, 1);
    assert.equal(changes, 0);
    assert.deepEqual(harness.counts(), { attachments: 2, activeListeners: 2, unsubscribes: 0 });

    harness.emit('roster-a', { exists: true });
    assert.equal(changes, 1);
    assert.equal(harness.counts().attachments, 2, 'Data changes must not reattach listeners.');
    batch.unsubscribe();
    assert.deepEqual(harness.counts(), { attachments: 2, activeListeners: 0, unsubscribes: 2 });
  });

  await test('cleanup before initial delivery prevents late listener work', async () => {
    const harness = createListenerHarness<'roster', undefined>();
    let initialPublishes = 0;
    const batch = subscribeInitialSnapshotBatch({
      sources: ['roster'],
      subscribe: harness.subscribe,
      applySnapshot: () => assert.fail('A cleaned-up listener must not apply a late snapshot.'),
      onInitialComplete: () => { initialPublishes += 1; },
      onChange: () => assert.fail('A cleaned-up listener must not publish a change.'),
    });
    batch.unsubscribe();
    await batch.initial;
    harness.emit('roster', undefined);
    assert.equal(initialPublishes, 0);
    assert.deepEqual(harness.counts(), { attachments: 1, activeListeners: 0, unsubscribes: 1 });
  });

  await test('employee change unsubscribes the old logical roster source', async () => {
    const oldHarness = createListenerHarness<'old', unknown>();
    const oldBatch = subscribeInitialSnapshotBatch({
      sources: ['old'], subscribe: oldHarness.subscribe, applySnapshot: () => undefined,
      onInitialComplete: () => undefined, onChange: () => undefined,
    });
    oldBatch.unsubscribe();
    await oldBatch.initial;

    const newHarness = createListenerHarness<'new', unknown>();
    const newBatch = subscribeInitialSnapshotBatch({
      sources: ['new'], subscribe: newHarness.subscribe, applySnapshot: () => undefined,
      onInitialComplete: () => undefined, onChange: () => undefined,
    });
    assert.equal(oldHarness.counts().activeListeners, 0);
    assert.equal(newHarness.counts().activeListeners, 1);
    newBatch.unsubscribe();
    await newBatch.initial;
    assert.equal(newHarness.counts().activeListeners, 0);
  });

  await test('listener errors settle initial loading without adding a read', async () => {
    const harness = createListenerHarness<'roster', unknown>();
    let errors = 0;
    let initialPublishes = 0;
    const batch = subscribeInitialSnapshotBatch({
      sources: ['roster'], subscribe: harness.subscribe, applySnapshot: () => undefined,
      onInitialComplete: () => { initialPublishes += 1; }, onChange: () => undefined,
      onError: () => { errors += 1; },
    });
    harness.fail('roster', new Error('fixture'));
    await batch.initial;
    assert.equal(errors, 1);
    assert.equal(initialPublishes, 1);
    batch.unsubscribe();
  });

  await test('NotificationProvider uses one live canonical source and legacy-only startup refresh', () => {
    const source = read('app/notifications/NotificationProvider.tsx');
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 1);
    assert.equal((source.match(/buildCanonicalNotificationQuery\(db, notificationIdentity, pageLimit\)/g) || []).length, 2);
    assert.match(
      source,
      /where\('employeeIdNormalized', '==', notificationEmployeeId\),\s*limit\(3\)/,
    );
    assert.match(source, /loadNotificationReadBatch\(\{/);
    assert.match(source, /refresh\(\{ includeCanonical: false \}\)/);
    assert.match(source, /if \(canonicalReadyRef\.current\) publish\(\)/);
    assert.match(source, /canonicalReadyRef\.current = true/);
    assert.doesNotMatch(source, /const \[canonical, legacyUser, legacyEmployee\] = await Promise\.all/);
  });

  await test('useRoster production path has no direct getDoc before document listeners', () => {
    const source = read('app/useRoster.ts');
    assert.doesNotMatch(source, /\bgetDoc\b/);
    assert.match(source, /subscribeInitialSnapshotBatch/);
    assert.match(source, /directInitial: directBatch\.initial/);
    assert.match(source, /Promise\.all\(\[fallbackPromise, directInitial\]\)/);
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 3);
  });

  await test('calendar roster production path has no direct getDoc before document listeners', () => {
    const source = read('app/useRosterCalendar.ts');
    assert.doesNotMatch(source, /\bgetDoc\b/);
    assert.match(source, /subscribeInitialSnapshotBatch/);
    assert.match(source, /loadSequenceRef/);
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 3);
  });

  await test('calendar mount and initial focus share one contextual load while manual refresh remains forced', () => {
    const hook = read('app/useRosterCalendar.ts');
    const screen = read('app/CalendarScreen.tsx');
    assert.match(hook, /calendarRefreshRef/);
    assert.match(hook, /current\?\.key === calendarContextKey && current\.promise/);
    assert.match(hook, /!force && current\?\.key === calendarContextKey/);
    assert.match(hook, /const refresh = useCallback\(\(\) => requestCalendarLoad\(true\)/);
    assert.match(hook, /const refreshOnFocus = useCallback\(\(\) => requestCalendarLoad\(false\)/);
    assert.match(screen, /addListener\?\.\('focus', \(\) => refreshOnFocus\(\)\)/);
  });

  await test('Home uses loaded shift upload keys without roster metadata reads', () => {
    assert.equal(selectTrustedHomeRosterUploadId({ uploadKey: 'cc_2026_p5' }, { uploadKey: 'gc_2026_p5' }), 'cc_2026_p5');
    assert.equal(selectTrustedHomeRosterUploadId(null, { uploadKey: 'gc_2026_p5' }), 'gc_2026_p5');
    assert.equal(selectTrustedHomeRosterUploadId({ uploadKey: 'cc_1306_2026_p5' }, null), '');
    assert.equal(selectTrustedHomeRosterUploadId(null, null), '');
  });

  await test('Home bounded fallback returns only a valid roster-upload contract key', () => {
    assert.equal(selectLatestTopLevelRosterUploadId([
      { id: 'cc', latestUploadKey: 'cc', uploadKey: 'cc_2026_p5', uploadedAtMs: 20 },
    ]), 'cc_2026_p5');
    assert.equal(selectLatestTopLevelRosterUploadId([
      { id: 'cc', latestUploadKey: 'cc_1306_2026_p5', uploadedAtMs: 30 },
      { id: 'gc', latestUploadKey: 'gc_2026_p5', uploadedAtMs: 20 },
    ]), 'gc_2026_p5');
    assert.equal(selectLatestTopLevelRosterUploadId([
      { id: 'cc', latestUploadKey: 'cc', uploadedAtMs: 30 },
    ]), '');
  });

  await test('Home bounded fallback performs four reads, shares in-flight work, and honors TTL', async () => {
    let now = 1_000;
    let reads = 0;
    let releaseReads: (() => void) | null = null;
    const blocker = new Promise<void>((resolve) => { releaseReads = resolve; });
    const lookup = createBoundedHomeRosterUploadLookup({
      now: () => now,
      ttlMs: 60_000,
      readTopLevel: async (rosterType) => {
        reads += 1;
        await blocker;
        return { id: rosterType, latestUploadKey: `${rosterType}_2026_p5`, uploadedAtMs: rosterType === 'cc' ? 10 : 1 };
      },
    });
    const first = lookup();
    const simultaneousFocus = lookup();
    assert.equal(reads, 4);
    releaseReads?.();
    assert.equal(await first, 'cc_2026_p5');
    assert.equal(await simultaneousFocus, 'cc_2026_p5');
    assert.equal(reads, 4);
    now += 15_000;
    assert.equal(await lookup(), 'cc_2026_p5');
    assert.equal(reads, 4);
    now += 45_001;
    assert.equal(await lookup(), 'cc_2026_p5');
    assert.equal(reads, 8);
  });

  await test('Home lifecycle keeps its gate and cannot invoke comprehensive roster discovery', () => {
    const source = read('app/HomeScreen.tsx');
    assert.match(source, /homeRefreshRef/);
    assert.match(source, /current\?\.key === refreshKey && current\.promise/);
    assert.match(source, /HOME_LIFECYCLE_REFRESH_COOLDOWN_MS/);
    assert.match(source, /showLoadStatsCard && !loading/);
    assert.match(source, /selectTrustedHomeRosterUploadId\(todayShift, nextShift\)/);
    assert.match(source, /loadBoundedHomeRosterUploadId\(\)/);
    assert.doesNotMatch(source, /loadCurrentRosterUploads/);
    assert.doesNotMatch(source, /currentRosterUploads/);
  });

  await test('Dashboard stages one non-overlapping coverage read set for fast core and weekly enrichment', () => {
    const source = read('app/OperationsDashboardScreen.tsx');
    assert.match(source, /const coverageDates = dashboardRosterCoverageDates\(loadContext\)/);
    assert.match(source, /const coreCoverageDates = uniqueStrings\(\[slotsForLoad\.current\.date, slotsForLoad\.next\.date\]\)/);
    assert.match(source, /const remainingCoverageDates = coverageDates\.filter\(\(date\) => !coreCoverageDates\.includes\(date\)\)/);
    assert.match(source, /const coreCoverageDocsPromise = loadCoverageDocsByDates\(coreCoverageDates\)/);
    assert.match(source, /const remainingCoverageDocsPromise = loadCoverageDocsByDates\(remainingCoverageDates\)/);
    assert.match(source, /\{ \.\.\.coreCoverageDocs, \.\.\.remainingCoverageDocs \}/);
    assert.match(source, /const \{ weeklyCoverage, current: baseTodayCoverage, next: baseNextCoverage \} = rosterCoverage/);
    assert.doesNotMatch(source, /loadOperationalCoveragePair/);
    assert.doesNotMatch(source, /loadLiveRequestsSnapshot/);
    assert.doesNotMatch(source, /collection\(db, ['\"]requests['\"]/);
    assert.doesNotMatch(source, /collection\(db, ['\"]swaps['\"]/);
  });

  await test('read reduction diff adds no client listeners writes or periodic timers', () => {
    const changedClientPaths = [
      'app/HomeScreen.tsx',
      'app/CalendarScreen.tsx',
      'app/useRosterCalendar.ts',
      'app/OperationsDashboardScreen.tsx',
    ];
    const diff = execFileSync('git', ['diff', 'HEAD', '--', ...changedClientPaths], { cwd: ROOT, encoding: 'utf8' });
    const additions = diff.split(/\r?\n/).filter((line) => line.startsWith('+') && !line.startsWith('+++')).join('\n');
    assert.doesNotMatch(additions, /\bonSnapshot\s*\(/);
    assert.doesNotMatch(additions, /\b(?:setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\s*\(/);
    assert.doesNotMatch(additions, /setInterval\s*\(/);
  });

  await test('roster concurrent initial sources and calendar stale-load guards retain lifecycle protection', () => {
    const roster = read('app/useRoster.ts');
    const calendar = read('app/useRosterCalendar.ts');
    const fallbackPosition = roster.indexOf('const fallbackPromise = getDocs(fallbackQuery);');
    const subscriptionPosition = roster.indexOf('const directBatch = subscribeInitialSnapshotBatch', fallbackPosition);
    const combinedAwaitPosition = roster.indexOf('const initialSources = await awaitHomeRosterInitialSources({', subscriptionPosition);
    assert.ok(fallbackPosition >= 0 && subscriptionPosition > fallbackPosition && combinedAwaitPosition > subscriptionPosition);
    assert.match(roster, /isActive: \(\) => mounted/);
    assert.match(roster, /if \(!isActive\(\)\) return \{ completed: false as const, fallback: null \};/);
    assert.match(roster, /unsubscribers\.forEach\(\(unsub\) => unsub\?\.\(\)\);/);
    assert.match(calendar, /if \(loadSequence !== loadSequenceRef\.current\) return;/);
    assert.match(calendar, /loadSequenceRef\.current \+= 1;/);
  });

  await test('current roster discovery retains a context-scoped shared in-flight promise', () => {
    const source = read('app/currentRosterUploads.ts');
    assert.match(source, /const entries = new Map<string, CurrentRosterUploadsCacheEntry>\(\);/);
    assert.match(source, /const contextKey = getCurrentRosterSelectionContextKey\(now\);/);
    assert.match(source, /if \(!force && entry\?\.cachedPromise\) return entry\.cachedPromise;/);
    assert.match(source, /entry\.cachedPromise = promise;/);
    assert.match(source, /createCurrentRosterUploadsCache\(loadCurrentRosterUploadsInternal\)/);
  });

  await test('client Firebase initialization remains single-instance', () => {
    const firebaseConfig = read('app/firebaseConfig.ts');
    assert.equal((firebaseConfig.match(/initializeApp\(/g) || []).length, 1);
    assert.equal((firebaseConfig.match(/getFirestore\(/g) || []).length, 1);
    assert.doesNotMatch(read('App.tsx'), /initializeApp\(|initializeFirestore\(/);
  });

  await test('read-policy correction introduces no Firebase operations itself', () => {
    const source = read('app/firestoreReadPolicy.ts');
    assert.doesNotMatch(source, /from ['"]firebase|require\(['"]firebase|\bgetDoc\(|\bgetDocs\(|\bonSnapshot\(|\bcollection\(|\bquery\(|\bwhere\(/i);
    assert.doesNotMatch(source, /setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction/i);
  });

  await test('changed client paths add no Firestore writes or periodic timers', () => {
    const source = [
      read('app/firestoreReadPolicy.ts'),
      read('app/notifications/NotificationProvider.tsx'),
      read('app/useRoster.ts'),
      read('app/useRosterCalendar.ts'),
    ].join('\n');
    assert.doesNotMatch(source, /\bsetDoc\b|\bupdateDoc\b|\baddDoc\b|\bdeleteDoc\b|\bwriteBatch\b/);
    assert.doesNotMatch(source, /setInterval\(/);
  });

  await test('business selectors and protected feature modules are outside the correction helper', () => {
    const source = read('app/firestoreReadPolicy.ts');
    assert.doesNotMatch(source, /getNextDuty|getNearestLeaveOrOff|coverage|LoadStats|supervisor|deleteMyAccount|accountDeletion/i);
  });

  console.log(`\nFirestore read amplification smoke: ${passed}/${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
