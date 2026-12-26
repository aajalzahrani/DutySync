'use strict';

// Source/runtime contract closure only. Uses synthetic records and performs no
// network, Firebase, credential, employee-data, or production operations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const routingSource = read('app/notifications/notificationRouting.ts');
const providerSource = read('app/notifications/NotificationProvider.tsx');
const backendSource = read('functions/index.js');
const coordinatorSource = read('app/notifications/NotificationResponseCoordinator.tsx');
const alertsSource = read('app/AlertsScreen.tsx');

const routing = {};
const compiledRouting = ts.transpileModule(routingSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
});
vm.runInNewContext(compiledRouting.outputText, { exports: routing, console, Date }, { timeout: 3000 });

const providerAst = ts.createSourceFile(
  'NotificationProvider.tsx', providerSource, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX,
);
let normalizeNode;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'normalizeNotification') normalizeNode = node;
  ts.forEachChild(node, visit);
}
visit(providerAst);
assert(normalizeNode, 'Expected current NotificationProvider normalizer');
const provider = {};
const compiledNormalizer = ts.transpileModule(normalizeNode.getText(providerAst), {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;
vm.runInNewContext(`${compiledNormalizer}\nthis.normalize = normalizeNotification;`, provider, { timeout: 3000 });

const payloadStart = backendSource.indexOf('    const payloadData = {\n      notificationId: context.params.id');
assert(payloadStart >= 0, 'Expected current sendPushOnNotificationCreated payload');
const objectStart = backendSource.indexOf('{', payloadStart);
const objectEnd = backendSource.indexOf('\n    };', objectStart);
assert(objectStart >= 0 && objectEnd > objectStart, 'Expected bounded Expo payload object');
const payloadExpression = backendSource.slice(objectStart, objectEnd + 6).replace(/;\s*$/, '');

function pushPayload(notification) {
  return vm.runInNewContext(`(${payloadExpression})`, {
    notification,
    userId: '9001',
    context: { params: { id: notification.notificationId } },
  }, { timeout: 3000 });
}

const stable = (value) => JSON.stringify(value);
let passed = 0;
function test(name, run) {
  run();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}
function notification(id, type, extra = {}) {
  return {
    notificationId: id,
    type,
    recipientAuthUid: 'fixture_uid',
    recipientEmployeeId: '9001',
    entityId: '',
    ...extra,
  };
}
function resolve(raw, role) {
  const target = routing.resolveNotificationRoute(raw, role, '9001');
  assert(routing.NOTIFICATION_ROUTE_ALLOWLIST.includes(target.route));
  return target;
}
function allTransports(name, persisted, role, expectedRoute, expectedParams) {
  test(`${name} / persisted + in-app + push`, () => {
    const original = resolve(persisted, role);
    const inApp = resolve(provider.normalize(persisted.notificationId, persisted), role);
    const expoData = pushPayload(persisted);
    const pending = routing.minimalPendingResponse({
      actionIdentifier: 'default',
      notification: {
        date: Date.now(),
        request: { identifier: persisted.notificationId, content: { data: expoData } },
      },
    });
    const external = resolve(pending, role);
    assert.equal(original.route, expectedRoute);
    for (const target of [original, inApp, external]) {
      assert.equal(target.route, expectedRoute, `route divergence: ${stable(target)}`);
      assert.equal(stable(target.params), stable(original.params), `param divergence: ${stable([original.params, target.params])}`);
      for (const [key, value] of Object.entries(expectedParams)) assert.equal(target.params[key], value);
    }
  });
}

allTransports('Daily clinical orientee', notification('n01', 'daily_clinical_progress', {
  entityId: 'dc01', data: { recordId: 'dc01', dateKey: '2026-10-22', dailyClinicalAudience: 'trainee' },
}), 'orientee', 'DailyClinicalProgress', { dateKey: '2026-10-22', recordId: 'dc01' });
allTransports('Daily clinical preceptor', notification('n02', 'daily_clinical_progress', {
  entityId: 'review02', data: { recordId: 'review02', dateKey: '2026-10-22', dailyClinicalAudience: 'trainer' },
}), 'employee', 'MyEvaluationDetails', { trainerReviewId: 'review02' });
allTransports('Daily clinical educator', notification('n03', 'daily_clinical_progress', {
  data: { dateKey: '2026-10-22', dailyClinicalAudience: 'educator' },
}), 'educator', 'EducatorHub', { mode: 'clinicalProgress' });
allTransports('Summative orientee', notification('n04', 'management', {
  entityType: 'summative_evaluation', entityId: 'summative04',
}), 'orientee', 'MyEvaluationDetails', { evaluationId: 'summative04' });
allTransports('Summative educator', notification('n05', 'management', {
  entityType: 'summative_evaluation', entityId: 'summative05',
}), 'educator', 'EducatorEvaluationDetails', { evaluationId: 'summative05' });
allTransports('Spot Check orientee', notification('n06', 'management', {
  entityType: 'spot_check', entityId: 'spot06', data: { directoryId: 'dir06' },
}), 'orientee', 'MyEvaluationDetails', { reviewType: 'spot_check', spotCheckId: 'spot06' });
allTransports('Spot Check educator', notification('n07', 'management', {
  entityType: 'spot_check', entityId: 'spot07', data: { directoryId: 'dir07' },
}), 'educator', 'EducatorSpotCheckDetails', { spotCheckId: 'spot07', directoryId: 'dir07' });
allTransports('Request submitted', notification('n08', 'request', {
  entityId: 'req08', requestId: 'req08',
}), 'employee', 'RequestDetails', { requestId: 'req08' });
allTransports('Request approved', notification('n09', 'approval', {
  entityId: 'req09', requestId: 'req09',
}), 'employee', 'RequestDetails', { requestId: 'req09' });
allTransports('Request rejected', notification('n10', 'rejection', {
  entityId: 'req10', requestId: 'req10',
}), 'employee', 'RequestDetails', { requestId: 'req10' });
allTransports('Booking employee', notification('n11', 'booking', {
  entityId: 'bk11', bookingId: 'bk11',
}), 'employee', 'Bookings', { bookingId: 'bk11' });
allTransports('Swap employee', notification('n12', 'swap', {
  entityId: 'sw12', swapId: 'sw12', status: 'pending_b',
}), 'employee', 'SwapInbox', { swapId: 'sw12' });
allTransports('Swap operation review', notification('n13', 'swap', {
  entityId: 'sw13', swapId: 'sw13', status: 'pending_operation',
}), 'operation', 'SwapApprovals', { swapId: 'sw13' });
allTransports('Time Back completed nested context', notification('n14', 'time_balance', {
  entityId: 'movement14', data: { timeBalanceSubtype: 'time_back_completed', timeBackRequestId: 'timeBack14' },
}), 'employee', 'TimeBalance', { entityId: 'movement14', timeBackRequestId: 'timeBack14', timeBalanceSubtype: 'time_back_completed' });
allTransports('Coverage claim nested context', notification('n15', 'time_balance', {
  entityId: 'claim15', data: { timeBalanceSubtype: 'coverage_approved', claimId: 'claim15' },
}), 'employee', 'TimeBalance', { entityId: 'claim15', claimId: 'claim15', timeBalanceSubtype: 'coverage_approved' });
allTransports('Access Request owner', notification('n16', 'access_request', {
  entityId: 'ar16', requestId: 'ar16',
}), 'owner', 'AccessRequests', { requestId: 'ar16' });
allTransports('Event unchanged', notification('n17', 'event', {
  entityId: 'evt17', eventId: 'evt17',
}), 'employee', 'Events', { eventId: 'evt17' });
allTransports('Educational activity unchanged', notification('n18', 'educational_activity', {
  entityId: 'edu18', activityId: 'edu18', sessionId: 'session18',
}), 'employee', 'EducationalActivityDetails', { activityId: 'edu18', sessionId: 'session18' });
allTransports('Personnel submission', notification('n19', 'personnel', {
  personnelNotificationKind: 'submission_reviewed', personnelSubmissionId: 'sub19', personnelSubmissionKind: 'credential',
}), 'employee', 'PersonnelFile', { initialSubmissionId: 'sub19', initialSubmissionKind: 'credential' });

test('Current producers persist the routing fields consumed by the resolver', () => {
  const educatorHub = read('functions/educatorHub.js');
  const summative = read('functions/educatorSummative.js');
  const personnel = read('functions/personnelSubmission.js');
  const timeBalance = read('functions/timeBalance.js');
  const swaps = read('functions/swapDecision.js');
  const workflow = read('functions/r3TrustedWorkflow.js');
  assert(educatorHub.includes('dailyClinicalAudience: audience'));
  assert(educatorHub.includes("entityType: 'spot_check'"));
  assert(educatorHub.includes('data: { spotCheckId, directoryId'));
  assert(summative.includes("entityType: 'summative_evaluation'"));
  assert(personnel.includes('personnelSubmissionId: submissionId'));
  assert(timeBalance.includes('timeBalanceSubtype: subtype'));
  assert(timeBalance.includes('data: { timeBackRequestId: requestId }'));
  assert(timeBalance.includes('data: { opportunityId: initialOpportunity.id, claimId }'));
  assert(swaps.includes('data: {'));
  assert(swaps.includes('swapId,'));
  assert(workflow.includes("[isRequest ? 'requestId' : 'bookingId']:intent.entityId"));
});

test('Operation cannot open owner-only Access Requests', () => {
  const target = resolve(notification('n20', 'access_request', { requestId: 'ar20' }), 'operation');
  assert.equal(target.route, 'Alerts');
  assert.equal(target.authorized, false);
  assert(read('firestore.rules').includes('match /accessRequests/{requestId}'));
});
test('Spot Check without directory ID fails closed for educator', () => {
  assert.equal(resolve(notification('n21', 'management', { entityType: 'spot_check', entityId: 'spot21' }), 'educator').route, 'Alerts');
});
test('Unknown type cannot provide an arbitrary deep link', () => {
  assert.equal(resolve(notification('n22', 'unknown', { targetRoute: 'EmployeeManagement' }), 'employee').route, 'Alerts');
});
test('Missing request record ID cannot resolve to a category list', () => {
  assert.equal(resolve(notification('n23', 'request'), 'employee').route, 'Alerts');
});
test('Legacy UID-less lock-screen payload stays generic', () => {
  const start = backendSource.indexOf('    const safePayloadData');
  const end = backendSource.indexOf('    const messages =', start);
  const legacyChunk = backendSource.slice(start, end);
  assert(legacyChunk.includes("legacyAuthority ? {type:'notification'} : payloadData"));
  assert(coordinatorSource.includes("pending.type === 'notification'"));
  assert(coordinatorSource.includes("navigationRef.navigate('Alerts', {})"));
});
test('Expired response falls back safely instead of opening stale entity', () => {
  const loadStart = coordinatorSource.indexOf('async function loadPending()');
  const loadEnd = coordinatorSource.indexOf('export function NotificationResponseCoordinator', loadStart);
  assert(loadStart >= 0 && loadEnd > loadStart);
  assert(!coordinatorSource.slice(loadStart, loadEnd).includes('Number(data.expiresAt || 0) <= Date.now()'));
  assert(coordinatorSource.includes('if (pending.expiresAt <= Date.now())'));
  assert(coordinatorSource.includes("navigationRef.navigate('Alerts', {})"));
});
test('Read-receipt failures never suppress navigation', () => {
  assert(coordinatorSource.includes('void markNotificationReadOnce(pending.notificationId).catch(() => false)'));
  assert(alertsSource.includes('void markAlertRead(item).catch(() => false)'));
});
test('Session and duplicate-tap boundaries remain enforced', () => {
  assert(coordinatorSource.includes('responseBelongsToUser'));
  assert(coordinatorSource.includes('removePendingIfResponse(pending.responseId)'));
  assert(coordinatorSource.includes('markResponseHandled(pending.responseId)'));
  assert(coordinatorSource.includes('handled.some((item) => item.id === pending.responseId'));
});
test('Detail consumers use exact IDs and retain server/rules authorization', () => {
  assert(read('app/RequestDetailsScreen.tsx').includes("getDoc(doc(db, 'requests', requestId))"));
  assert(read('app/AccessRequestsScreen.tsx').includes("getDoc(doc(db, 'accessRequests', focusRequestId))"));
  assert(read('app/BookingsScreen.tsx').includes("getDoc(doc(db, 'bookings', focusBookingId))"));
  assert(read('app/SwapInboxScreen.tsx').includes("getDoc(doc(db, 'swaps', String(focusSwapId)))"));
  assert(read('app/PersonnelFileScreen.tsx').includes('portalState.submissions.find'));
  assert(read('app/PersonnelFileScreen.tsx').includes('portalStateViewerKey !== portalViewerKey'));
  assert(read('app/TimeBalanceScreen.tsx').includes('const linkedRequestId = linkedTimeBackRequestId || linkedClaimId || linkedEntityId'));
  assert(read('app/TimeBalanceScreen.tsx').includes('const linkedRecordUnavailable = Boolean'));
  assert(read('app/MyEvaluationDetailsScreen.tsx').includes('if (trainerReviewId) return <TraineeReviewDetailsView'));
  assert(read('app/MyEvaluationDetailsScreen.tsx').includes('<MySpotCheckDetailsView'));
});
test('Every detail destination is registered in the application stack', () => {
  const app = read('App.tsx');
  for (const name of [
    'RequestDetails', 'AccessRequests', 'TimeBalance', 'Bookings', 'SwapInbox',
    'MyEvaluationDetails', 'EducatorSpotCheckDetails', 'EducatorEvaluationDetails',
    'DailyClinicalProgress', 'EducatorHub', 'PersonnelFile', 'EducationalActivityDetails', 'Events',
  ]) assert(app.includes(`name="${name}"`), `Not registered: ${name}`);
});

console.log(`Notification routing guarded closure: ${passed}/${passed} PASS. No Firebase operations performed.`);
