import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const source = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const tests: Array<{ name: string; run: () => void }> = [];
const test = (name: string, run: () => void) => tests.push({ name, run });

test('notification provider owns exactly one listener and no polling timer', () => {
  const provider = source('app/notifications/NotificationProvider.tsx');
  assert.equal((provider.match(/onSnapshot\(/g) || []).length, 1);
  assert.equal((provider.match(/setInterval\(/g) || []).length, 0);
  assert(provider.includes('refresh({ includeCanonical: false })'));
});

test('routing adds no listener and performs at most one direct entity read', () => {
  const coordinator = source('app/notifications/NotificationResponseCoordinator.tsx');
  const validation = source('app/notifications/notificationTargetValidation.ts');
  assert.equal((coordinator.match(/onSnapshot\(/g) || []).length, 0);
  assert.equal((validation.match(/getDoc\(doc\(db, target\.entityCollection, target\.entityId\)\)/g) || []).length, 1);
  assert.equal((coordinator.match(/validateNotificationTarget\(/g) || []).length, 1);
  assert(!coordinator.includes('where(\'date\''));
});

test('schema-v2 push taps do not run employee identity queries', () => {
  const coordinator = source('app/notifications/NotificationResponseCoordinator.tsx');
  const legacyBlock = coordinator.slice(
    coordinator.indexOf('if (!responseBelongsToUser && pending.recipientIdentitySchemaVersion < 2)'),
    coordinator.indexOf('if (!responseBelongsToUser)'),
  );
  assert(legacyBlock.includes("where('employeeIdNormalized', '==', employeeId)"));
  assert(legacyBlock.includes('limit(3)'));
  assert.equal((coordinator.match(/collection\(db, 'employees'\)/g) || []).length, 1);
});

test('mark read is one notification read and at most one notification write', () => {
  const functions = source('functions/index.js');
  const block = functions.slice(
    functions.indexOf('exports.markNotificationRead'),
    functions.indexOf('async function loadBroadcastAudience'),
  );
  assert.equal((block.match(/tx\.get\(notifRef\)/g) || []).length, 1);
  assert.equal((block.match(/tx\.update\(notifRef/g) || []).length, 1);
  assert(!block.includes('notificationSummaries'));
  assert(!block.includes('refreshNotificationSummaryCount'));
  assert(!block.includes('tx.getAll'));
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

test('direct notification producers use one document builder', () => {
  const files = [
    'app/BookingsScreen.tsx',
    'app/OperationsPortalScreen.tsx',
    'app/RequestsScreen.tsx',
  ];
  files.forEach((file) => {
    const body = source(file);
    assert(body.includes('buildClientNotificationDocument'), file);
    assert(!body.includes("collection(db, 'notifications'), {\n"), file);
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
