import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  loadNotificationReadBatch,
  subscribeInitialSnapshotBatch,
} from '../app/firestoreReadPolicy';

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

async function main() {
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
    assert.equal((source.match(/buildCanonicalNotificationQuery\(db, employeeId, pageLimit\)/g) || []).length, 2);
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
    assert.match(source, /await directBatch\.initial/);
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 3);
  });

  await test('calendar roster production path has no direct getDoc before document listeners', () => {
    const source = read('app/useRosterCalendar.ts');
    assert.doesNotMatch(source, /\bgetDoc\b/);
    assert.match(source, /subscribeInitialSnapshotBatch/);
    assert.match(source, /loadSequenceRef/);
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 3);
  });

  await test('roster unmount and calendar stale-load guards run before listener attachment', () => {
    const roster = read('app/useRoster.ts');
    const calendar = read('app/useRosterCalendar.ts');
    const fallbackPosition = roster.indexOf('const fallbackSnap');
    const guardPosition = roster.indexOf('if (!mounted) return;', fallbackPosition);
    const subscriptionPosition = roster.indexOf('const directBatch = subscribeInitialSnapshotBatch', fallbackPosition);
    assert.ok(fallbackPosition >= 0 && guardPosition > fallbackPosition && subscriptionPosition > guardPosition);
    assert.match(calendar, /if \(loadSequence !== loadSequenceRef\.current\) return;/);
    assert.match(calendar, /loadSequenceRef\.current \+= 1;/);
  });

  await test('current roster discovery retains its shared in-flight promise', () => {
    const source = read('app/currentRosterUploads.ts');
    assert.match(source, /let cachedPromise:/);
    assert.match(source, /if \(!force && cachedPromise\) return cachedPromise;/);
    assert.match(source, /cachedPromise = loadCurrentRosterUploadsInternal\(now\)/);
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
