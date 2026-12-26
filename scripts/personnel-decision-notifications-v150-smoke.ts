import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  minimalPendingResponse,
  normalizePendingNotification,
  resolveNotificationRoute,
} from '../app/notifications/notificationRouting';

const reliability = require('../functions/notificationReliability');
const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let passed = 0;
function check(label: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`);
}

const submissionSource = read('functions/personnelSubmission.js');
const personnelNotificationsSource = read('functions/personnelNotifications.js');
const indexSource = read('functions/index.js');
const providerSource = read('app/notifications/NotificationProvider.tsx');
const routingSource = read('app/notifications/notificationRouting.ts');
const personnelFileSource = read('app/PersonnelFileScreen.tsx');
const coordinatorSource = read('app/notifications/NotificationResponseCoordinator.tsx');
const alertsSource = read('app/AlertsScreen.tsx');

const decisionCases = [
  ['certificate_returned', 'all', 'credential'],
  ['certificate_rejected', 'all', 'credential'],
  ['booking_approved', 'booked', 'booking'],
  ['booking_rejected', 'all', 'booking'],
] as const;

check('four Personnel decision events are Push plus persistent In-App and never expiry-popup events', () => {
  for (const kind of ['certificate_returned', 'certificate_rejected', 'booking_approved', 'booking_rejected']) {
    assert(submissionSource.includes(`notificationKind: "${kind}"`), kind);
  }
  assert(submissionSource.includes('delivery: { inApp: true, push: true }'));
  assert(submissionSource.includes('shouldPush: true'));
  const decisionBlock = submissionSource.slice(
    submissionSource.indexOf('function personnelDecisionNotificationDescriptor'),
    submissionSource.indexOf('function personnelStorageBucket'),
  );
  assert(!decisionBlock.includes('popupOnFirstAppEntry'));
});

check('certificate approval deliberately creates no employee decision notification', () => {
  const descriptorBlock = submissionSource.slice(
    submissionSource.indexOf('function personnelDecisionNotificationDescriptor'),
    submissionSource.indexOf('async function stagePersonnelDecisionNotification'),
  );
  assert(!descriptorBlock.includes('kind === "credential" && normalizedDecision === "approve"'));
});

check('decision notification identity is deterministic and transaction-local', () => {
  assert(submissionSource.includes('personnel_decision:${submissionKind}:${submissionId}:${decision}'));
  assert(submissionSource.includes('notificationDocumentId(eventKey)'));
  assert(submissionSource.includes('const existing = await transaction.get(notificationRef)'));
  assert(submissionSource.includes('transaction.set(notificationRef, document)'));
  const a = reliability.notificationDocumentId('personnel_decision:booking:B-1:approve');
  const b = reliability.notificationDocumentId('personnel_decision:booking:B-1:approve');
  const c = reliability.notificationDocumentId('personnel_decision:booking:B-1:reject');
  assert.equal(a, b);
  assert.notEqual(a, c);
});

check('decision state mutation and notification creation share Firestore transactions', () => {
  assert(submissionSource.includes('await db.runTransaction(async (transaction) => {'));
  assert(submissionSource.includes('await stagePersonnelDecisionNotification(transaction, {'));
  assert(submissionSource.includes('decision: "reject"'));
  assert(submissionSource.includes('decision: "approve"'));
  assert(submissionSource.includes('transaction.set(ref, {'));
});

check('Push payload carries exact Personnel destination metadata', () => {
  for (const field of ['personnelRequirementKey', 'personnelSubmissionId', 'personnelSubmissionKind', 'personnelFilter']) {
    assert(indexSource.includes(`${field}: String(notification.${field} || "")`), field);
  }
});

check('In-App provider preserves the same Personnel destination metadata', () => {
  for (const field of ['personnelRequirementKey', 'personnelSubmissionId', 'personnelSubmissionKind', 'personnelFilter']) {
    assert(providerSource.includes(`${field}:`), field);
  }
});

check('all four employee decision notifications resolve directly to the exact Personnel credential card context', () => {
  for (const [kind, filter, submissionKind] of decisionCases) {
    const route = resolveNotificationRoute({
      notificationId: `N-${kind}`,
      type: 'personnel',
      personnelNotificationKind: kind,
      personnelRequirementKey: 'bls_certificate',
      personnelSubmissionId: `S-${kind}`,
      personnelSubmissionKind: submissionKind,
      personnelFilter: filter,
    }, 'employee', '001353');
    assert.equal(route.route, 'PersonnelFile', kind);
    assert.equal(route.params.initialFilter, filter, kind);
    assert.equal(route.params.initialRequirementKey, 'bls_certificate', kind);
    assert.equal(route.params.initialSubmissionId, `S-${kind}`, kind);
    assert.equal(route.params.initialSubmissionKind, submissionKind, kind);
    assert.equal(route.params.initialPersonnelNotificationKind, kind, kind);
    assert.equal(route.params.initialPersonnelNotificationId, `N-${kind}`, kind);
  }
});

check('OS Push tap and In-App tap resolve to identical Personnel destinations', () => {
  for (const [kind, filter, submissionKind] of decisionCases) {
    const raw = {
      notificationId: `N-${kind}`,
      type: 'personnel',
      personnelNotificationKind: kind,
      personnelRequirementKey: 'fire_response_certificate',
      personnelSubmissionId: `SUB-${kind}`,
      personnelSubmissionKind: submissionKind,
      personnelFilter: filter,
    };
    const inApp = resolveNotificationRoute(raw, 'employee', '001353');
    const pending = minimalPendingResponse({
      actionIdentifier: 'default',
      notification: { date: Date.now(), request: { identifier: raw.notificationId, content: { data: raw } } },
    });
    const push = resolveNotificationRoute(pending, 'employee', '001353');
    assert.deepEqual(push, inApp, kind);
  }
});

check('existing 9Q Review, Operation Booking and Admin Filing notifications retain exact Control Center lanes', () => {
  for (const lane of ['review', 'booking', 'filing']) {
    const route = resolveNotificationRoute({ type: 'personnel', personnelNotificationKind: 'queue', personnelLane: lane }, 'operation', '8994');
    assert.equal(route.route, 'StaffPersonnelFileLookupScreen', lane);
    assert.equal(route.params.initialTab, 'action', lane);
    assert.equal(route.params.initialActionLane, lane, lane);
  }
});

check('expiry In-App alerts now land in Expiring or Expired instead of generic Personnel File', () => {
  const expiring = resolveNotificationRoute({
    notificationId: 'N-E30', type: 'personnel', personnelNotificationKind: 'expiry_30d',
    personnelFilter: 'expiring', personnelRequirementKey: 'acls_certificate',
  }, 'employee', '001353');
  assert.equal(expiring.route, 'PersonnelFile');
  assert.equal(expiring.params.initialFilter, 'expiring');
  assert.equal(expiring.params.initialRequirementKey, 'acls_certificate');

  const expired = resolveNotificationRoute({
    notificationId: 'N-E1', type: 'personnel', personnelNotificationKind: 'expired_1d', personnelFilter: 'expired',
  }, 'employee', '001353');
  assert.equal(expired.params.initialFilter, 'expired');
  assert.equal(expired.params.initialRequirementKey, undefined);
});

check('expiry producer emits direct filter metadata and only focuses a single unambiguous credential', () => {
  assert(personnelNotificationsSource.includes('personnelFilter: kind === "expiry_30d" ? "expiring" : "expired"'));
  assert(personnelNotificationsSource.includes('employeeRows.length === 1 ? cleanText(employeeRows[0].requirementKey, 90) : ""'));
  assert(personnelNotificationsSource.includes('delivery: { inApp: true, push: false }'));
});

check('Personnel File consumes notification params, selects filter, scrolls to credentials and highlights the requirement', () => {
  assert(personnelFileSource.includes("route?.params?.initialFilter"));
  assert(personnelFileSource.includes("route?.params?.initialRequirementKey"));
  assert(personnelFileSource.includes("route?.params?.initialPersonnelNotificationId"));
  assert(personnelFileSource.includes('scrollRef.current?.scrollTo'));
  assert(personnelFileSource.includes('focused={!!focusedRequirementKey && key === focusedRequirementKey}'));
  assert(personnelFileSource.includes('focused && s.itemCardFocused'));
});

check('Personnel route remains allowlisted and no notification can grant Personnel access', () => {
  assert(routingSource.includes("canonicalType === 'personnel'"));
  assert(routingSource.includes("route: 'PersonnelFile'"));
  assert(routingSource.includes("route: 'StaffPersonnelFileLookupScreen'"));
  assert(!routingSource.includes('grantPersonnel'));
  assert(!routingSource.includes('setControlAccess({ allowed: true'));
});

check('foreground, background and cold-start responses share the same production resolver', () => {
  assert(coordinatorSource.includes('Notifications.addNotificationResponseReceivedListener'));
  assert(coordinatorSource.includes('Notifications.getLastNotificationResponseAsync'));
  assert(coordinatorSource.includes('resolveNotificationRoute'));
  assert(alertsSource.includes('resolveNotificationRoute'));
});

check('normalized push response retains all new Personnel fields', () => {
  const normalized = normalizePendingNotification({
    type: 'personnel',
    personnelRequirementKey: 'ACLS_CERTIFICATE',
    personnelSubmissionId: 'SUB-1',
    personnelSubmissionKind: 'BOOKING',
    personnelFilter: 'BOOKED',
  });
  assert.equal(normalized.personnelRequirementKey, 'acls_certificate');
  assert.equal(normalized.personnelSubmissionId, 'SUB-1');
  assert.equal(normalized.personnelSubmissionKind, 'booking');
  assert.equal(normalized.personnelFilter, 'booked');
});

check('decision Push copy contains no reviewer feedback or internal reason codes', () => {
  const block = submissionSource.slice(
    submissionSource.indexOf('function personnelDecisionNotificationDescriptor'),
    submissionSource.indexOf('async function stagePersonnelDecisionNotification'),
  );
  assert(!block.includes('reviewReason'));
  assert(!block.includes('reviewReasonCodes'));
  assert(!block.includes('credential_type_'));
});

check('Personnel decision styling differentiates approval, rejection and return without changing routing', () => {
  const presentation = read('app/notifications/alertPresentation.ts');
  assert(presentation.includes("personnelNotificationKind === 'booking_approved'"));
  assert(presentation.includes("['booking_rejected', 'certificate_rejected']"));
  assert(presentation.includes("personnelNotificationKind === 'certificate_returned'"));
});

console.log(`PERSONNEL DECISION NOTIFICATIONS v1.5.0 SMOKE: ${passed} PASS, 0 FAIL`);
