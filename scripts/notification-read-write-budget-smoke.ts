import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const source = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const tests: Array<{ name: string; run: () => void }> = [];
const test = (name: string, run: () => void) => tests.push({ name, run });

test('notification provider has no direct Firestore listener and one cleaned-up active timer', () => {
  const provider = source('app/notifications/NotificationProvider.tsx');
  const history = source('app/notifications/notificationHistoryService.ts');
  assert.equal((provider.match(/onSnapshot\(/g) || []).length, 0);
  assert.equal((provider.match(/setInterval\(/g) || []).length, 1);
  assert.equal((provider.match(/clearInterval\(/g) || []).length, 1);
  assert(provider.includes("AppState.currentState === 'active'"));
  assert(provider.includes('setInterval(refreshActive, 30000)'));
  assert(provider.includes('createServerNotificationHistoryPager()'));
  assert(history.includes("cloudFunctions, 'getMyNotificationHistory'"));
  assert(!history.includes("collection(db, 'notifications')"));
});

test('routing adds no listener and performs at most one direct entity read', () => {
  const coordinator = source('app/notifications/NotificationResponseCoordinator.tsx');
  const validation = source('app/notifications/notificationTargetValidation.ts');
  assert.equal((coordinator.match(/onSnapshot\(/g) || []).length, 0);
  assert.equal((validation.match(/getDoc\(doc\(db, target\.entityCollection, target\.entityId\)\)/g) || []).length, 1);
  assert.equal((coordinator.match(/validateNotificationTarget\(/g) || []).length, 1);
  assert(!coordinator.includes('where(\'date\''));
});

test('UID-less push taps and record recovery do not run client identity queries', () => {
  const coordinator = source('app/notifications/NotificationResponseCoordinator.tsx');
  const start = coordinator.indexOf('if (!pending.recipientAuthUid && !pending.notificationId');
  const end = coordinator.indexOf('const record=pending.notificationId', start);
  assert(start >= 0 && end > start, 'UID-less legacy branch and server recovery must exist');
  const legacyBlock = coordinator.slice(start, end);
  assert(legacyBlock.includes("navigationRef.navigate('Alerts'"));
  assert(!legacyBlock.includes('getDocs('), 'UID-less legacy tap must not query identities');
  assert(coordinator.includes('resolveNotificationResponseRecord(pending.notificationId)'));
  assert(coordinator.includes("String(record.recipientAuthUid||'')!==authUid"));
  assert.equal((coordinator.match(/collection\(db, 'employees'\)/g) || []).length, 0);
  assert.equal((coordinator.match(/collection\(db, 'employeeNotificationIdentities'\)/g) || []).length, 0);
});

test('mark read is one notification read and at most one notification write', () => {
  const functions = source('functions/index.js');
  const serverAck = source('functions/notificationServerAck.js');
  assert(functions.includes("require('./notificationServerAck').createNotificationAckHandler"));
  assert.equal((functions.match(/exports\.markNotificationRead\s*=/g) || []).length, 1);
  assert.equal((serverAck.match(/transaction\.get\(ref\)/g) || []).length, 1);
  assert.equal((serverAck.match(/transaction\.update\(ref/g) || []).length, 1);
  assert(serverAck.includes('ownsInboxNotification(snapshot.data(),reader)'));
  assert(!serverAck.includes('notificationSummaries'));
  assert(!serverAck.includes('transaction.getAll'));
});

test('push tap mark-read requests are single-flight and account-keyed', () => {
  const service = source('app/notifications/notificationReadService.ts');
  const coordinator = source('app/notifications/notificationReadCoordinator.ts');
  assert(service.includes('createNotificationReadCoordinator'));
  assert(coordinator.includes('const inFlight = new Map<string, Promise<boolean>>()'));
  assert(coordinator.includes('const key = `${uid}:${cleanId}`'));
  assert(coordinator.includes('if (active) return active'));
  assert.equal((service.match(/httpsCallable\(cloudFunctions, 'markNotificationRead'\)/g) || []).length, 1);
});

test('client workflows add zero direct notification document writes', () => {
  const files = [
    'app/BookingsScreen.tsx',
    'app/OperationsPortalScreen.tsx',
    'app/RequestsScreen.tsx',
  ];
  files.forEach((file) => {
    const body = source(file);
    assert(body.includes('mutateTrustedWorkflow'), file);
    assert(!body.includes("collection(db, 'notifications')"), file);
    assert(!body.includes('buildClientNotificationDocument'), file);
  });
});

test('swap workflow adds no client-side notification write budget', () => {
  const files = [
    'app/SwapInboxScreen.tsx',
    'app/SwapRequestScreen.tsx',
    'app/SwapApprovalsScreen.tsx',
  ];
  files.forEach((file) => {
    const body = source(file);
    assert(body.includes('swapDecisionService'), `${file} must use the callable swap service`);
    assert(!body.includes('buildClientNotificationDocument'), `${file} must not build swap notifications on the client`);
    assert(!body.includes("collection(db, 'notifications')"), `${file} must not write swap notifications on the client`);
  });

  const service = source('app/swapDecisionService.ts');
  assert.equal((service.match(/httpsCallable\(cloudFunctions,/g) || []).length >= 3, true);
});

test('device registration single-flight and cooldown implementation is unchanged', () => {
  const coordinator = source('app/notifications/notificationRegistrationCoordinator.ts');
  const registration = source('app/notifications/deviceRegistration.ts');
  assert(coordinator.includes('const inFlight = new Map<string, InFlightEntry>()'));
  assert(coordinator.includes('NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS'));
  assert(registration.includes('registrationCoordinator.request'));
});

test('no notification correction introduces client Firestore writes beyond mark-read callable', () => {
  const files = [
    'app/notifications/NotificationProvider.tsx',
    'app/notifications/NotificationResponseCoordinator.tsx',
    'app/notifications/notificationRouting.ts',
    'app/notifications/foregroundNotificationPolicy.ts',
    'app/notifications/notificationReadService.ts',
    'app/notifications/notificationTargetValidation.ts',
  ];
  const combined = files.map(source).join('\n');
  ['setDoc(', 'addDoc(', 'updateDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction('].forEach((marker) => {
    assert(!combined.includes(marker), marker);
  });
});

for (const item of tests) {
  item.run();
  console.log(`PASS: ${item.name}`);
}
console.log(`Notification read/write budget smoke passed: ${tests.length}/${tests.length}`);
