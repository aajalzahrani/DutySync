const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const { isV2CallableRequest, normalizeCallableInvocation } = require(path.join(root, 'functions', 'callableInvocation'));

let assertions = 0;
function check(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS: ${message}`);
}
function equal(actual, expected, message) {
  assert.deepStrictEqual(actual, expected, message);
  assertions += 1;
  console.log(`PASS: ${message}`);
}
function source(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

const v2Request = {
  data: { action: 'approve', eventId: 'evt-1' },
  auth: { uid: 'auth-123', token: { email: 'user@example.com' } },
  app: { appId: 'app-1' },
  instanceIdToken: 'iid',
  rawRequest: { headers: {} },
};

check(isV2CallableRequest(v2Request), 'v2 CallableRequest is detected from its request envelope');
const normalizedV2 = normalizeCallableInvocation(v2Request, undefined);
equal(normalizedV2.payload, v2Request.data, 'v2 payload is request.data');
check(normalizedV2.context === v2Request, 'v2 context preserves the original CallableRequest object');
equal(normalizedV2.context.auth, v2Request.auth, 'v2 auth is preserved byte-for-byte through normalization');
equal(normalizedV2.context.auth.uid, 'auth-123', 'v2 authenticated uid remains available to existing permission checks');
equal(normalizedV2.context.auth.token.email, 'user@example.com', 'v2 auth token claims remain available to existing identity checks');

const v2Unauthenticated = {
  data: { action: 'read' },
  rawRequest: { headers: {} },
};
check(isV2CallableRequest(v2Unauthenticated), 'unauthenticated v2 CallableRequest is still detected correctly');
const normalizedUnauthenticated = normalizeCallableInvocation(v2Unauthenticated, undefined);
check(normalizedUnauthenticated.context === v2Unauthenticated, 'unauthenticated v2 request context is preserved without inventing auth');
check(!normalizedUnauthenticated.context.auth, 'normalizer does not manufacture authentication for unauthenticated callers');

const streamingResponse = { sendChunk() {} };
const normalizedStreaming = normalizeCallableInvocation(v2Request, streamingResponse);
check(normalizedStreaming.context === v2Request, 'v2 detection does not depend on the optional streaming response argument');

const v1Context = { auth: { uid: 'v1-auth', token: { email: 'v1@example.com' } } };
const v1Payload = { action: 'load', periodKey: '2026-08' };
check(!isV2CallableRequest(v1Payload), 'plain v1 callable payload is not misclassified as v2');
const normalizedV1 = normalizeCallableInvocation(v1Payload, v1Context);
equal(normalizedV1.payload, v1Payload, 'v1 callable payload behavior is preserved');
check(normalizedV1.context === v1Context, 'v1 callable context behavior is preserved');
equal(normalizedV1.context.auth.uid, 'v1-auth', 'v1 auth context remains available');

const existingNestedDataPayload = { data: { legacy: true }, extra: 'ignored-by-existing-contract' };
const normalizedLegacyNested = normalizeCallableInvocation(existingNestedDataPayload, v1Context);
equal(normalizedLegacyNested.payload, { legacy: true }, 'existing v1 nested-data normalization behavior is preserved');

const index = source('functions/index.js');
check(
  /const \{ createSelfDeleteAccountHandler: createSelfDeleteAccountCoreHandler \} = require\('\.\/selfDeleteAccount'\);[\s\S]*?function createSelfDeleteAccountHandler\(options\) \{[\s\S]*?normalizeCallableInvocation\(requestOrData, responseOrContext\)[\s\S]*?handler\(payload, context\)[\s\S]*?exports\.deleteMyAccount = functions\.https\.onCall\(createSelfDeleteAccountHandler\(\{/m.test(index),
  'deleteMyAccount preserves the audited export boundary while adapting v2 auth before the unchanged deletion handler',
);
check(
  /exports\.mutateShiftEventOperational = functions\.https\.onCall\(async \(requestOrData, responseOrContext\) => \{[\s\S]*?normalizeCallableInvocation\(requestOrData, responseOrContext\)/m.test(index),
  'Events mutation remains wired through the centralized callable normalizer',
);
check(
  /exports\.finalizeSwapDecision = functions\.https\.onCall\(async \(requestOrData, responseOrContext\) => \{[\s\S]*?normalizeCallableInvocation\(requestOrData, responseOrContext\)/m.test(index),
  'Requests/Swap final decision remains wired through the centralized callable normalizer',
);
check(
  /exports\.validateActingSupervisorAccess = functions\.https\.onCall\(async \(requestOrData, responseOrContext\) => \{[\s\S]*?normalizeCallableInvocation\(requestOrData, responseOrContext\)/m.test(index),
  'Acting Supervisor validation remains wired through the centralized callable normalizer',
);
check(
  /exports\.reviewAccessRequest = functions\.https\.onCall\(async \(requestOrData, responseOrContext\) => \{[\s\S]*?normalizeCallableInvocation\(requestOrData, responseOrContext\)/m.test(index),
  'Access Request review remains wired through the centralized callable normalizer',
);
check(
  /exports\.markNotificationRead\s*=\s*functions\.https\.onCall\(async \(requestOrData\s*,\s*responseOrContext\)\s*=>\s*\{[\s\S]*?normalizeCallableInvocation\(requestOrData\s*,\s*responseOrContext\)[\s\S]*?notificationAckHandler\(payload\s*,\s*context\)/m.test(index),
  'Notification read mutation remains wired through the centralized callable normalizer',
);
check(
  /exports\.submitAccessRequest = functions\.https\.onCall\(async \(data\) => \{/m.test(index),
  'pre-login submitAccessRequest remains intentionally auth-free and unchanged',
);
check(
  /exports\.importScheduleManually = functionsV1[\s\S]*?\.https\.onCall\(async \(data, context\) => \{/m.test(index),
  'manual roster import remains explicitly v1',
);

const education = source('functions/educationalActivities.js');
check(
  /return functions\.https\.onCall\(async \(request\) => \{[\s\S]*?request\?\.data[\s\S]*?handler\(data, request \|\| \{\}\)/m.test(education),
  'Education keeps its native v2 request/auth handling and is not rerouted through legacy context semantics',
);

const pulse = source('functions/operationsPulseReadModel.js');
check(/loadOperationsPulseReadModel: functionsV1[\s\S]*?\.https\.onCall/m.test(pulse), 'Operations Pulse read model remains explicitly v1');
const plan = source('functions/planBaselineService.js');
check(/functionsV1\.runWith\([\s\S]*?\.https\.onCall/m.test(plan), 'Plan Baseline callables remain explicitly v1');

const eventClient = source('app/events/shiftEventMutation.ts');
check(/httpsCallable\(cloudFunctions, 'mutateShiftEventOperational'\)/.test(eventClient), 'Events client callable target is unchanged');
const swapClient = source('app/swapDecisionService.ts');
for (const name of ['createSwapRequest', 'respondToSwap', 'finalizeSwapDecision']) {
  check(swapClient.includes(`httpsCallable(cloudFunctions, '${name}')`), `Requests/Swap client target ${name} is unchanged`);
}
const educationClient = source('app/educationalActivities/educationalActivityService.ts');
check(educationClient.includes('httpsCallable(cloudFunctions, name)'), 'Education client callable transport is unchanged');
const guardedFunctions = source('app/viewAs/guardedFunctions.ts');
check(guardedFunctions.includes('assertViewAsMutationAllowed'), 'View As mutation guard remains present');
check(guardedFunctions.includes('assertExecutiveShowcaseProductionAllowed'), 'Executive Showcase production guard remains present');

console.log(`callable-auth-v2-compat-smoke: ${assertions} assertions passed`);
