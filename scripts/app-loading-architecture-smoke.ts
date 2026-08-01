import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  classifyDataLoadError,
  createLatestRequestGuard,
  dataLoadErrorMessage,
} from '../app/dataLoading/dataLoadingCore';

const root = path.resolve(__dirname, '..');
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const require = createRequire(import.meta.url);
const { normalizeCallableInvocation } = require('../functions/callableInvocation.js');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

function checkBefore(source: string, first: string, second: string, message: string) {
  const firstIndex = source.indexOf(first);
  const secondIndex = source.indexOf(second);
  check(firstIndex >= 0 && secondIndex >= 0 && firstIndex < secondIndex, message);
}

async function main() {
  assert.equal(classifyDataLoadError({ code: 'failed-precondition', message: 'create_composite index' }), 'missing-index');
  assertions += 1;
  assert.equal(classifyDataLoadError({ code: 'permission-denied' }), 'permission-denied');
  assertions += 1;
  assert.equal(classifyDataLoadError({ code: 'unavailable' }), 'network');
  assertions += 1;
  assert.match(dataLoadErrorMessage({ code: 'failed-precondition', message: 'index required' }, 'fallback'), /database index/i);
  assertions += 1;

  const requestGuard = createLatestRequestGuard();
  const oldRequest = requestGuard.begin();
  const currentRequest = requestGuard.begin();
  assert.equal(requestGuard.isCurrent(oldRequest), false);
  assert.equal(requestGuard.isCurrent(currentRequest), true);
  assertions += 2;
  requestGuard.invalidate();
  assert.equal(requestGuard.isCurrent(currentRequest), false);
  assertions += 1;

  const v2Request = { data: { targetScope: 'all' }, auth: { uid: 'test-auth' }, rawRequest: {} };
  const v2Invocation = normalizeCallableInvocation(v2Request, { status() {} });
  assert.deepEqual(v2Invocation.payload, { targetScope: 'all' });
  assert.equal(v2Invocation.context, v2Request);
  assertions += 2;
  const legacyContext = { auth: { uid: 'legacy-auth' } };
  const legacyInvocation = normalizeCallableInvocation({ targetScope: 'all' }, legacyContext);
  assert.deepEqual(legacyInvocation.payload, { targetScope: 'all' });
  assert.equal(legacyInvocation.context, legacyContext);
  assertions += 2;
  const untrustedLegacyPayload = { rawRequest: {}, auth: { uid: 'forged' }, data: { targetScope: 'all' } };
  const untrustedLegacyInvocation = normalizeCallableInvocation(untrustedLegacyPayload, legacyContext);
  assert.equal(untrustedLegacyInvocation.context, legacyContext);
  assertions += 1;

  const notifications = read('app/notifications/NotificationProvider.tsx');
  check(notifications.includes("startPerformancePhase('notifications', 'canonical-listener-initial')"), 'Notification listener uses production timing instrumentation.');
  check(notifications.includes('setNotifications(parsed.rows.map'), 'Notification cache restores rows.');
  check(/setNotifications\(parsed\.rows\.map[\s\S]{0,220}setLoading\(false\);/.test(notifications), 'Notification cache ends initial blank loading before live refresh.');
  check(notifications.includes('identitySourceKey'), 'Notification listener lifecycle uses a stable identity key.');
  check(notifications.includes("dataLoadErrorMessage(listenerError"), 'Notification listener surfaces classified errors.');

  const educationalScreen = read('app/EducationalActivitiesScreen.tsx');
  const educationalService = read('app/educationalActivities/educationalActivityService.ts');
  check(educationalScreen.includes('peekEducationalActivitiesCache(user)'), 'Educational screen renders service cache immediately.');
  check(educationalScreen.includes('loadInFlightRef.current'), 'Educational focus and mount loads share one in-flight request.');
  check(educationalScreen.includes("performance.failure({ code: 'stale-response' })"), 'Educational stale completions are ignored and measured.');
  checkBefore(educationalService, 'const active = inFlight.get(key);', 'if (!force)', 'Forced educational refresh reuses an active single-flight request.');
  check(educationalService.includes("readCache<EducationalAvailablePage>(availableEducationalCacheKey(user, { home: true }))"), 'Available screen can reuse the Home educational cache.');

  const dashboard = read('app/OperationsDashboardScreen.tsx');
  checkBefore(dashboard, 'const coreCommitted = !hasDisplayedValidSummary && commitValidSummary(coreSummary);', "startPerformancePhase('dashboard', 'background-enrichment')", 'Dashboard commits authoritative core coverage before auxiliary enrichment.');
  check(dashboard.includes('setLoadError(dataLoadErrorMessage(error'), 'Dashboard exposes classified cold-load failures.');
  check(dashboard.includes('!summary && loadError'), 'Dashboard has a resolved error state instead of an endless spinner.');
  check(!dashboard.includes('setSummary(fallbackSummary('), 'Dashboard never commits fallback zero coverage as a resolved summary.');

  const accessRequests = read('app/AccessRequestsScreen.tsx');
  const swapApprovals = read('app/SwapApprovalsScreen.tsx');
  check(accessRequests.includes('accessRequestsCache.get(cacheKey)'), 'Access Requests renders cached rows before background refresh.');
  check(!/catch \(error\)[\s\S]{0,300}setRequests\(\[\]\)/.test(accessRequests), 'Access Requests preserves valid rows after refresh failure.');
  check(swapApprovals.includes('swapApprovalsCache.get(cacheKey)'), 'Swap Approvals renders cached rows before background refresh.');
  check(!/catch \(error\)[\s\S]{0,300}setSwaps\(\[\]\)/.test(swapApprovals), 'Swap Approvals preserves valid rows after refresh failure.');

  const profile = read('app/ProfileGroupDetailScreen.tsx');
  check(profile.includes('broadcastPreviewInFlight.get(previewKey)'), 'Broadcast preview is account-and-scope keyed single-flight.');
  check(profile.includes('currentAuthUser.getIdToken()'), 'Broadcast preview obtains the current Firebase ID token.');
  check(profile.includes('targetScope: broadcastTargetScope, idToken'), 'Broadcast preview keeps the callable contract and adds the existing auth fallback token.');
  check(profile.includes('disabled={broadcasting || !broadcastPreviewVerified}'), 'A stale cached preview never authorizes sending.');

  const roster = read('app/useRoster.ts');
  check(roster.includes('if (mounted && !hasCachedItems) setItems([]);'), 'Home roster preserves cached rows when background refresh fails.');

  const functionsIndex = read('functions/index.js');
  check(functionsIndex.includes("require('./callableInvocation')"), 'Production callables normalize the installed Gen2 invocation shape.');
  check(!/functions\.https\.onCall\(async \(data, context\)/.test(functionsIndex), 'No Gen2 callable still treats the HTTP response as callable context.');
  check(/functionsV1\s*\.runWith\(\{ timeoutSeconds: 540, memory: '1GB' \}\)\s*\.https\.onCall\(async \(data, context\)/.test(functionsIndex), 'The explicit Gen1 manual import keeps its supported legacy signature.');

  const performanceLogger = read('app/performance/performanceLogger.ts');
  check(performanceLogger.includes('typeof __DEV__'), 'Performance logs are development-only.');
  check(performanceLogger.includes('[PERF][${screenName}][${phase}] start'), 'Performance start format is stable.');
  check(performanceLogger.includes('success durationMs='), 'Performance success format includes duration.');
  check(performanceLogger.includes('failure durationMs='), 'Performance failure format includes duration and error code.');

  console.log(`App loading architecture smoke passed (${assertions} assertions).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
