import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildClientNotificationDocument } from '../app/notifications/notificationDocument';
import {
  CANONICAL_NOTIFICATION_TYPES,
  minimalPendingResponse,
  normalizeNotificationType,
  resolveNotificationRoute,
} from '../app/notifications/notificationRouting';

const backendContract = require('../functions/notificationContract');
const backendReliability = require('../functions/notificationReliability');
const ROOT = path.resolve(__dirname, '..');
const tests: Array<{ name: string; run: () => void | Promise<void> }> = [];
const test = (name: string, run: () => void | Promise<void>) => tests.push({ name, run });
const source = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

const fakeAdmin = {
  firestore: {
    FieldValue: {
      serverTimestamp: () => ({ serverTimestamp: true }),
    },
  },
};

test('client and backend publish the same canonical type registry', () => {
  assert.deepEqual([...CANONICAL_NOTIFICATION_TYPES], [...backendContract.CANONICAL_NOTIFICATION_TYPES]);
});

test('legacy aliases normalize without allowing arbitrary new types', () => {
  assert.equal(normalizeNotificationType('request_approved'), 'approval');
  assert.equal(normalizeNotificationType('educational_attendance_request'), 'attendance');
  assert.equal(normalizeNotificationType('educational_activity_updated'), 'educational_activity');
  assert.equal(normalizeNotificationType('roster_sync'), 'schedule_sync');
  assert.equal(backendContract.normalizeNotificationType('educational_session_cancelled'), 'educational_activity');
  assert.equal(normalizeNotificationType('unknown_internal_type'), 'broadcast');
});

test('client builder emits the complete canonical document and preserves leading zeros', () => {
  const row = buildClientNotificationDocument({
    recipientEmployeeId: '001306',
    recipientEmployeeDocumentId: '001306',
    recipientEmployeeIdExact: '001306',
    type: 'booking',
    title: 'Booking update',
    body: 'Your booking changed.',
    bookingId: 'BOOK-A001306',
    createdAt: { seconds: 1 },
  });
  assert.equal(row.recipientEmployeeId, '001306');
  assert.equal(row.recipientEmployeeIdExact, '001306');
  assert.equal(row.recipientIdentitySchemaVersion, 2);
  assert.equal(row.bookingId, 'BOOK-A001306');
  assert.equal(row.entityId, 'BOOK-A001306');
  assert.equal(row.targetId, 'BOOK-A001306');
  assert.equal(row.targetRoute, 'Bookings');
  assert.equal(row.message, row.body);
  assert.equal(row.read, false);
  assert.equal(row.isRead, false);
});

test('alphanumeric employee and entity IDs remain strings', () => {
  const row = buildClientNotificationDocument({
    recipientEmployeeId: 'A001306',
    recipientEmployeeIdExact: 'A001306',
    type: 'swap',
    title: 'Swap update',
    body: 'A swap changed.',
    swapId: 'SWAP-A001306',
    createdAt: { seconds: 1 },
  });
  assert.equal(row.recipientEmployeeId, 'A001306');
  assert.equal(row.recipientEmployeeIdExact, 'A001306');
  assert.equal(row.swapId, 'SWAP-A001306');
});

test('entity notifications cannot be created without their entity ID', () => {
  assert.throws(() => buildClientNotificationDocument({
    recipientEmployeeId: '1306',
    type: 'booking',
    title: 'Booking update',
    body: 'Body',
    createdAt: { seconds: 1 },
  }), /entity is required/);
  assert.throws(() => backendContract.buildCanonicalNotificationFields({
    recipientEmployeeId: '1306',
    type: 'event',
  }), /entity is required/);
});

test('backend builder and Expo payload round-trip preserve every routing field', () => {
  const document = backendReliability.buildNotificationDocument({
    admin: fakeAdmin,
    eventKey: 'booking:BOOK-1:001306',
    recipientEmployeeId: '001306',
    type: 'booking',
    title: 'Booking update',
    body: 'Body',
    entityType: 'booking',
    entityId: 'BOOK-1',
    targetRoute: 'EmployeeManagement',
    data: {
      recipientAuthUid: 'uid-1306',
      recipientEmployeeDocumentId: '001306',
      recipientEmployeeIdExact: '001306',
      bookingId: 'BOOK-1',
      relatedId: 'BOOK-1',
      status: 'confirmed',
    },
  });
  const response = {
    actionIdentifier: 'default',
    notification: {
      request: {
        identifier: document.notificationId,
        content: { data: document },
      },
    },
  };
  const pending = minimalPendingResponse(response);
  assert.equal(pending.notificationId, document.notificationId);
  assert.equal(pending.recipientAuthUid, 'uid-1306');
  assert.equal(pending.recipientEmployeeDocumentId, '001306');
  assert.equal(pending.recipientEmployeeIdExact, '001306');
  assert.equal(pending.entityType, 'booking');
  assert.equal(pending.entityId, 'BOOK-1');
  assert.equal(pending.targetType, 'booking');
  assert.equal(pending.targetId, 'BOOK-1');
  assert.equal(pending.relatedId, 'BOOK-1');
  assert.equal(pending.bookingId, 'BOOK-1');
  assert.equal(pending.status, 'confirmed');
  assert.equal(resolveNotificationRoute(pending, 'employee', '001306').route, 'Bookings');
  assert.equal(document.targetRoute, 'Bookings');
});

test('schedule synchronization contract is hidden and cannot request push', () => {
  const fields = backendContract.buildCanonicalNotificationFields({
    recipientEmployeeId: '1306',
    type: 'schedule_sync',
    targetRoute: 'EmployeeManagement',
    data: { shouldPush: true },
  });
  assert.equal(fields.type, 'schedule_sync');
  assert.equal(fields.targetRoute, '');
  assert.equal(fields.hiddenFromAlerts, true);
  assert.equal(fields.shouldPush, false);
});

test('client workflows delegate notification creation to the trusted server writer', () => {
  const files = [
    'app/BookingsScreen.tsx',
    'app/OperationsPortalScreen.tsx',
    'app/RequestsScreen.tsx',
  ];
  files.forEach((file) => {
    const body = source(file);
    assert(body.includes('mutateTrustedWorkflow'), `${file} does not use the trusted workflow service`);
    assert(!body.includes("collection(db, 'notifications')"), `${file} must not write notification documents directly`);
    assert(!body.includes('buildClientNotificationDocument'), `${file} must not mint trusted notification identity on the client`);
  });
});

test('swap screens delegate notification ownership to the callable backend', () => {
  const files = [
    'app/SwapInboxScreen.tsx',
    'app/SwapRequestScreen.tsx',
    'app/SwapApprovalsScreen.tsx',
  ];
  files.forEach((file) => {
    const body = source(file);
    assert(body.includes('swapDecisionService'), `${file} must use the production swap callable service`);
    assert(!body.includes('buildClientNotificationDocument'), `${file} must not build final swap notifications on the client`);
    assert(!body.includes("collection(db, 'notifications')"), `${file} must not write final swap notifications on the client`);
  });

  const service = source('app/swapDecisionService.ts');
  assert(service.includes("httpsCallable(cloudFunctions, 'createSwapRequest')"));
  assert(service.includes("httpsCallable(cloudFunctions, 'respondToSwap')"));
  assert(service.includes("httpsCallable(cloudFunctions, 'finalizeSwapDecision')"));

  const backend = source('functions/swapDecision.js');
  assert(backend.includes('buildNotificationDocument'));
  assert(backend.includes('writeNotificationPlan'));
});

test('backend producers use the backend contract or deterministic builder', () => {
  const reliability = source('functions/notificationReliability.js');
  const index = source('functions/index.js');
  const education = source('functions/educationalActivities.js');
  const swap = source('functions/swapDecision.js');
  assert(reliability.includes('buildCanonicalNotificationFields'));
  assert(index.includes('buildCanonicalNotificationFields'));
  assert(education.includes('buildCanonicalNotificationFields'));
  assert(swap.includes('buildNotificationDocument'));
});

(async () => {
  for (const item of tests) {
    await item.run();
    console.log(`PASS: ${item.name}`);
  }
  console.log(`Notification contract smoke passed: ${tests.length}/${tests.length}`);
})().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
