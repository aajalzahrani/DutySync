import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createNotificationReadCoordinator,
} from '../app/notifications/notificationReadCoordinator';
import {
  NOTIFICATION_HANDLED_TTL_MS,
  notificationEntityBelongsToUser,
} from '../app/notifications/notificationLifecycle';

const ROOT = path.resolve(__dirname, '..');
const tests: Array<{ name: string; run: () => void | Promise<void> }> = [];
const test = (name: string, run: () => void | Promise<void>) => tests.push({ name, run });

test('100 concurrent opens share one mark-read callable; a later open may retry', async () => {
  const coordinator = createNotificationReadCoordinator();
  let calls = 0;
  const dependencies = {
    authUid: () => 'uid-a',
    getIdToken: async () => 'token-a',
    invoke: async () => { calls += 1; },
    now: () => 1000,
  };
  const results = await Promise.all(Array.from({ length: 100 }, () => coordinator.request('N-1', dependencies)));
  assert(results.every(Boolean));
  assert.equal(calls, 1);
  assert.equal(await coordinator.request('N-1', dependencies), true);
  assert.equal(calls, 2);
});

test('account switch cannot persist success for the old UID', async () => {
  const coordinator = createNotificationReadCoordinator();
  let uid = 'uid-a';
  let releaseToken!: () => void;
  const tokenGate = new Promise<void>((resolve) => { releaseToken = resolve; });
  let calls = 0;
  const operation = coordinator.request('N-2', {
    authUid: () => uid,
    getIdToken: async () => { await tokenGate; return 'token-a'; },
    invoke: async () => { calls += 1; },
    now: () => 1000,
  });
  uid = 'uid-b';
  releaseToken();
  assert.equal(await operation, false);
  assert.equal(calls, 0);
});

test('failed mark-read is retryable and is not cached as success', async () => {
  const coordinator = createNotificationReadCoordinator();
  let calls = 0;
  const dependencies = {
    authUid: () => 'uid-a',
    getIdToken: async () => 'token-a',
    invoke: async () => {
      calls += 1;
      if (calls === 1) throw new Error('offline');
    },
    now: () => 1000,
  };
  await assert.rejects(coordinator.request('N-3', dependencies), /offline/);
  assert.equal(await coordinator.request('N-3', dependencies), true);
  assert.equal(calls, 2);
});

test('missing authenticated user never invokes mark-read callable', async () => {
  const coordinator = createNotificationReadCoordinator();
  let calls = 0;
  const result = await coordinator.request('N-4', {
    authUid: () => '',
    getIdToken: async () => '',
    invoke: async () => { calls += 1; },
    now: () => 1000,
  });
  assert.equal(result, false);
  assert.equal(calls, 0);
});

test('entity authorization is role-aware and does not grant all management roles globally', () => {
  assert.equal(notificationEntityBelongsToUser({}, '1306', 'employee', 'shiftEvents'), true);
  assert.equal(notificationEntityBelongsToUser({}, '1306', 'employee', 'educationalActivities'), true);
  assert.equal(notificationEntityBelongsToUser({}, '1306', 'owner', 'accessRequests'), true);
  assert.equal(notificationEntityBelongsToUser({}, '1306', 'line_manager', 'accessRequests'), false);
  assert.equal(notificationEntityBelongsToUser({ employeeId: '1306' }, '1306', 'line_manager', 'requests'), true);
  assert.equal(notificationEntityBelongsToUser({ employeeId: '2407' }, '1306', 'line_manager', 'requests'), false);
});

test('handled response TTL is bounded to seven days', () => {
  assert.equal(NOTIFICATION_HANDLED_TTL_MS, 7 * 24 * 60 * 60 * 1000);
});

test('production coordinator covers cold start, pending session, dedupe, stale offline, account switch, and missing entity', () => {
  const source = fs.readFileSync(path.join(ROOT, 'app/notifications/NotificationResponseCoordinator.tsx'), 'utf8');
  assert(source.includes('addNotificationResponseReceivedListener'));
  assert(source.includes('getLastNotificationResponseAsync'));
  assert(source.includes('verificationStatus === \'loading\''));
  assert(source.includes('verificationStatus === \'signed_out\''));
  assert(source.includes('verificationStatus === \'stale_offline\''));
  assert(source.includes('notificationMatchesIdentity'));
  assert(source.includes('activeResponseIdRef.current !== pending.responseId'));
  assert(source.includes('queuedResponseRef.current = pending'));
  assert(source.includes('markResponseHandled'));
  const wrongAccountBlock = source.slice(
    source.indexOf("if (!record || String(record.recipientAuthUid||'')!==authUid)"),
    source.indexOf('pending=normalizePendingNotification', source.indexOf("if (!record || String(record.recipientAuthUid||'')!==authUid)")),
  );
  assert(wrongAccountBlock.includes('markResponseHandled(pending.responseId)'));
  assert(wrongAccountBlock.includes('removePendingIfResponse(pending.responseId)'));
  assert(wrongAccountBlock.includes('clearLastNotificationResponseAsync'));
  assert(!wrongAccountBlock.includes('persistPending(pending)'));
  assert(!wrongAccountBlock.includes("navigationRef.navigate('Alerts'"));
  assert(source.includes('This item is no longer available.'));
  assert(source.includes('resolveNotificationResponseRecord(pending.notificationId)'));
  assert(source.includes('markNotificationReadOnce(pending.notificationId)'));
});

test('in-app mark-read keeps optimistic rollback and uses the same service', () => {
  const source = fs.readFileSync(path.join(ROOT, 'app/notifications/NotificationProvider.tsx'), 'utf8');
  assert(source.includes('markNotificationReadOnce(notificationId)'));
  assert(source.includes('setNotifications((current) => current.map'));
  assert(source.includes("setError('Could not mark this notification as read. Tap to retry.')"));
});

(async () => {
  for (const item of tests) {
    await item.run();
    console.log(`PASS: ${item.name}`);
  }
  console.log(`Notification lifecycle smoke passed: ${tests.length}/${tests.length}`);
})().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
