import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CANONICAL_NOTIFICATION_TYPES,
  minimalPendingResponse,
  notificationMatchesCurrentEntity,
  NOTIFICATION_ROUTE_ALLOWLIST,
  resolveNotificationRoute,
  routeContextEntityId,
} from '../app/notifications/notificationRouting';

const ROOT = path.resolve(__dirname, '..');
const tests: Array<{ name: string; run: () => void }> = [];
const test = (name: string, run: () => void) => tests.push({ name, run });

const cases = [
  ['access_request', { requestId: 'AR-1' }, 'owner', 'AccessRequests', 'requestId'],
  ['request', { requestId: 'REQ-1' }, 'employee', 'MainTabs', 'requestId'],
  ['approval', { requestId: 'REQ-2' }, 'employee', 'MainTabs', 'requestId'],
  ['rejection', { requestId: 'REQ-3' }, 'employee', 'MainTabs', 'requestId'],
  ['day_off_request', { requestId: 'REQ-4' }, 'employee', 'MainTabs', 'requestId'],
  ['leave_request', { requestId: 'REQ-5' }, 'employee', 'MainTabs', 'requestId'],
  ['annual_leave', { requestId: 'REQ-6' }, 'employee', 'MainTabs', 'requestId'],
  ['booking', { bookingId: 'BOOK-1' }, 'employee', 'Bookings', 'bookingId'],
  ['swap', { swapId: 'SWAP-1', status: 'pending_b' }, 'employee', 'SwapInbox', 'swapId'],
  ['event', { eventId: 'EVENT-1' }, 'employee', 'Events', 'eventId'],
  ['educational_activity', { activityId: 'ACT-1' }, 'employee', 'EducationalActivityDetails', 'activityId'],
  ['educational_session_reminder', { activityId: 'ACT-2', sessionId: 'SESSION-1' }, 'employee', 'EducationalActivityDetails', 'activityId'],
  ['attendance', { activityId: 'ACT-3', sessionId: 'SESSION-2' }, 'employee', 'EducationalActivityDetails', 'activityId'],
  ['trainer_updated', {}, 'orientee', 'Alerts', 'notificationId'],
  ['orientee_matching', {}, 'orientee', 'Alerts', 'notificationId'],
  ['orientee_matching_review', {}, 'owner', 'Alerts', 'notificationId'],
  ['management', { entityId: 'A001306' }, 'owner', 'EmployeeManagement', 'employeeId'],
  ['daily_clinical_progress', { recordId: 'DCP-TRAINEE-1', dateKey: '2026-09-29', dailyClinicalAudience: 'trainee' }, 'orientee', 'DailyClinicalProgress', 'dateKey'],
  ['broadcast', {}, 'employee', 'Alerts', 'notificationId'],
] as const;

test('every visible canonical type resolves through the production resolver', () => {
  cases.forEach(([type, data, role, route, param]) => {
    const target = resolveNotificationRoute({ notificationId: `N-${type}`, type, ...data }, role, '001306');
    assert.equal(target.route, route, type);
    if (param === 'requestId' && route === 'MainTabs') {
      assert.equal(target.params.params.requestId, (data as any).requestId);
    } else if (param !== 'notificationId') {
      assert.equal(target.params[param], (data as any)[param] || (data as any).entityId, type);
    }
  });
  assert(CANONICAL_NOTIFICATION_TYPES.includes('schedule_sync'));
});

test('Daily Clinical Progress routing preserves audience and clinical date across Expo normalization', () => {
  const trainerRaw = { type: 'daily_clinical_progress', recordId: 'DCP-TRAINER-1', entityId: 'DCP-TRAINER-1', dailyClinicalAudience: 'trainer', dateKey: '2026-09-29' };
  const trainer = resolveNotificationRoute(trainerRaw, 'employee', '9001');
  assert.equal(trainer.route, 'MyEvaluationDetails');
  assert.equal(trainer.params.trainerReviewId, 'DCP-TRAINER-1');

  const pending = minimalPendingResponse({
    actionIdentifier: 'default',
    notification: { date: Date.now(), request: { identifier: 'DCP-NOTIFICATION', content: { data: trainerRaw } } },
  });
  assert.equal(pending.dailyClinicalAudience, 'trainer');
  assert.equal(pending.recordId, 'DCP-TRAINER-1');
  assert.equal(pending.dateKey, '2026-09-29');
  const pushed = resolveNotificationRoute(pending, 'employee', '9001');
  assert.equal(pushed.route, 'MyEvaluationDetails');
  assert.equal(pushed.params.trainerReviewId, 'DCP-TRAINER-1');

  const educator = resolveNotificationRoute({ type: 'daily_clinical_progress', recordId: 'DCP-ED-1', dailyClinicalAudience: 'educator' }, 'employee', '8994');
  assert.equal(educator.route, 'EducatorHub');
  assert.equal(educator.params.mode, 'clinicalProgress');
});

test('CC-style leading-zero and alphanumeric IDs survive route resolution', () => {
  const request = resolveNotificationRoute({ type: 'request', requestId: 'REQ-A001306' }, 'employee', 'A001306');
  assert.equal(request.params.params.requestId, 'REQ-A001306');
  const management = resolveNotificationRoute({ type: 'management', entityId: '001306' }, 'owner', '7838');
  assert.equal(management.params.employeeId, '001306');
});

test('arbitrary targetRoute is ignored in favor of the allowlisted type route', () => {
  const target = resolveNotificationRoute({
    type: 'booking',
    bookingId: 'BOOK-1',
    targetRoute: 'EmployeeManagement',
  }, 'employee', '1306');
  assert.equal(target.route, 'Bookings');
  assert(NOTIFICATION_ROUTE_ALLOWLIST.includes(target.route));
});

test('role denied management and access notifications fall back safely', () => {
  const management = resolveNotificationRoute({ notificationId: 'N-1', type: 'management', entityId: '1306' }, 'employee', '1306');
  const access = resolveNotificationRoute({ notificationId: 'N-2', type: 'access_request', requestId: 'AR-1' }, 'employee', '1306');
  assert.equal(management.route, 'Alerts');
  assert.equal(management.authorized, false);
  assert.equal(access.route, 'Alerts');
  assert.equal(access.authorized, false);
});

test('swap review route uses role and status rather than Firestore targetRoute', () => {
  assert.equal(resolveNotificationRoute({ type: 'swap', swapId: 'S-1', status: 'pending_supervisor', targetRoute: 'SwapInbox' }, 'operation', '7838').route, 'SwapApprovals');
  assert.equal(resolveNotificationRoute({ type: 'swap', swapId: 'S-1', status: 'pending_supervisor', targetRoute: 'SwapApprovals' }, 'employee', '1306').route, 'SwapInbox');
});

test('in-app data and Expo response data produce the same route and params', () => {
  const raw = {
    notificationId: 'N-BOOK',
    type: 'booking',
    entityType: 'booking',
    entityId: 'BOOK-7',
    targetType: 'booking',
    targetId: 'BOOK-7',
    relatedId: 'BOOK-7',
    bookingId: 'BOOK-7',
    recipientAuthUid: 'uid-1',
    recipientEmployeeDocumentId: '001306',
    recipientEmployeeIdExact: '001306',
    recipientIdentitySchemaVersion: 2,
  };
  const inApp = resolveNotificationRoute(raw, 'employee', '001306');
  const pending = minimalPendingResponse({
    actionIdentifier: 'default',
    notification: { date: Date.now(), request: { identifier: 'N-BOOK', content: { data: raw } } },
  });
  const push = resolveNotificationRoute(pending, 'employee', '001306');
  assert.deepEqual(push, inApp);
});

test('pending TTL is anchored to the Expo notification date and does not reset on restart', () => {
  const notificationDate = Date.now() - 2 * 60 * 60 * 1000;
  const pending = minimalPendingResponse({
    actionIdentifier: 'default',
    notification: {
      date: notificationDate,
      request: { identifier: 'N-TTL', content: { data: { type: 'broadcast' } } },
    },
  });
  assert.equal(pending.createdAt, notificationDate);
  assert.equal(pending.expiresAt, notificationDate + 24 * 60 * 60 * 1000);
});

test('foreground suppression requires the same leaf route and same entity', () => {
  const data = { type: 'request', requestId: 'REQ-1' };
  assert.equal(routeContextEntityId({ params: { requestId: 'REQ-1' } }), 'REQ-1');
  assert.equal(notificationMatchesCurrentEntity(data, 'RequestsTab', 'REQ-1'), true);
  assert.equal(notificationMatchesCurrentEntity(data, 'RequestsTab', 'REQ-2'), false);
  assert.equal(notificationMatchesCurrentEntity(data, 'Bookings', 'REQ-1'), false);
});

test('actual App route registry contains every resolver destination', () => {
  const app = fs.readFileSync(path.join(ROOT, 'App.tsx'), 'utf8');
  NOTIFICATION_ROUTE_ALLOWLIST.filter((route) => route !== 'MainTabs').forEach((route) => {
    assert(app.includes(`name="${route}"`), `${route} is missing from App.tsx`);
  });
  assert(app.includes("name: 'RequestsTab'"));
});

test('Alerts and push coordinator import the one production resolver', () => {
  const alerts = fs.readFileSync(path.join(ROOT, 'app/AlertsScreen.tsx'), 'utf8');
  const coordinator = fs.readFileSync(path.join(ROOT, 'app/notifications/NotificationResponseCoordinator.tsx'), 'utf8');
  assert(alerts.includes("import { resolveNotificationRoute } from './notifications/notificationRouting'"));
  assert(coordinator.includes('resolveNotificationRoute'));
  assert(!alerts.includes("navigation.navigate('Bookings'"));
  assert(!alerts.includes("navigation.navigate('Events'"));
  assert(!alerts.includes("navigation.navigate('AccessRequests'"));
});

for (const item of tests) {
  item.run();
  console.log(`PASS: ${item.name}`);
}
console.log(`Notification routing smoke passed: ${tests.length}/${tests.length}`);
