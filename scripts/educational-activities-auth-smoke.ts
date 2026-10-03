import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  educationalActivityFallbackMessage,
  invokeAuthenticatedEducationalCallable,
  normalizeEducationalActivityError,
} from '../app/educationalActivities/educationalActivityAuth';

const ROOT = path.resolve(__dirname, '..');
const backend = require(path.join(ROOT, 'functions', 'educationalActivities.js'));
const backendSource = fs.readFileSync(path.join(ROOT, 'functions', 'educationalActivities.js'), 'utf8');
const serviceSource = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityService.ts'),
  'utf8',
);
let assertions = 0;

function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

class TestHttpsError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = `functions/${code}`;
  }
}

async function main() {
let capturedV2Handler: ((request: any) => Promise<any>) | null = null;
const fakeFunctions = {
  https: {
    onCall: (handler: (request: any) => Promise<any>) => {
      capturedV2Handler = handler;
      return handler;
    },
  },
};
let receivedData: any = null;
let receivedContext: any = null;
backend.createEducationalV2Callable(fakeFunctions, async (data: any, context: any) => {
  receivedData = data;
  receivedContext = context;
  return { ok: true };
});
const authenticatedRequest = {
  data: { activityId: 'activity-safe' },
  auth: { uid: 'auth-safe', token: { email: 'masked@example.test' } },
};
const adapterResult = await capturedV2Handler!(authenticatedRequest);
check(adapterResult.ok === true, 'The Gen 2 callable adapter returns the production handler result.');
check(receivedData === authenticatedRequest.data, 'The Gen 2 callable adapter reads request.data.');
check(receivedContext.auth === authenticatedRequest.auth, 'The Gen 2 callable adapter passes request.auth to actor resolution.');

function actorResolverFor(employee: any | null) {
  const snap = employee
    ? {
      empty: false,
      size: 1,
      docs: [{ id: 'employee-doc', data: () => employee }],
    }
    : { empty: true, size: 0, docs: [] };
  const query = {
    where: () => query,
    limit: () => query,
    get: async () => snap,
  };
  return backend.createEducationalActorResolver({
    admin: { auth: () => ({ verifyIdToken: async () => ({}) }) },
    db: { collection: () => query },
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-07-26',
    HttpsError: TestHttpsError,
  });
}

for (const role of ['owner', 'operation', 'line_manager', 'employee']) {
  const actor = await actorResolverFor({
    authUid: 'auth-safe',
    employeeId: '001306',
    fullName: 'Safe Employee',
    role,
  })({ auth: { uid: 'auth-safe', token: {} } }, {});
  check(actor.role === role, `Authenticated ${role} reaches the shared employee resolver.`);
  check(actor.employeeIdNormalized === '001306', `Authenticated ${role} keeps exact employee identity.`);
  check(actor.employeeIdLegacyNormalized === '1306', `Authenticated ${role} keeps the legacy adapter separately.`);
}

await assert.rejects(
  () => actorResolverFor(null)({ auth: { uid: 'auth-safe', token: {} } }, {}),
  (error: any) => error.code === 'functions/failed-precondition'
    && error.message === 'Your employee profile could not be verified.',
);
assertions += 1;
await assert.rejects(
  () => actorResolverFor(null)({ auth: null }, {}),
  (error: any) => error.code === 'functions/unauthenticated'
    && error.message === 'Session expired. Please sign in again.',
);
assertions += 1;

let releaseAuthReady = () => {};
const authReadyGate = new Promise<void>((resolve) => {
  releaseAuthReady = resolve;
});
const readyUser = { uid: 'ready-user', getIdToken: async () => 'unused' };
const gatedAuth: any = {
  currentUser: null,
  authStateReady: async () => {
    await authReadyGate;
    gatedAuth.currentUser = readyUser;
  },
};
let gatedInvocations = 0;
const gatedRequest = invokeAuthenticatedEducationalCallable({
  auth: gatedAuth,
  invoke: async () => {
    gatedInvocations += 1;
    return 'loaded';
  },
});
await Promise.resolve();
check(gatedInvocations === 0, 'Educational Activities does not call the backend before Firebase Auth is ready.');
releaseAuthReady();
check(await gatedRequest === 'loaded' && gatedInvocations === 1, 'Educational Activities loads once after Firebase Auth becomes ready.');

let tokenRefreshes = 0;
let staleInvocations = 0;
let successfulWrites = 0;
const staleUser = {
  uid: 'stale-user',
  getIdToken: async (forceRefresh?: boolean) => {
    if (forceRefresh) tokenRefreshes += 1;
    return 'unused';
  },
};
const staleAuth: any = {
  currentUser: staleUser,
  authStateReady: async () => {},
};
const recovered = await invokeAuthenticatedEducationalCallable({
  auth: staleAuth,
  invoke: async () => {
    staleInvocations += 1;
    if (staleInvocations === 1) {
      const error: any = new Error('expired');
      error.code = 'functions/unauthenticated';
      throw error;
    }
    successfulWrites += 1;
    return 'saved';
  },
});
check(recovered === 'saved', 'A stale token recovers inside the same operation.');
check(staleInvocations === 2 && tokenRefreshes === 1, 'A stale token performs exactly one refresh and one retry.');
check(successfulWrites === 1, 'The authentication retry does not duplicate a successful write.');

let repeatedUnauthenticatedInvocations = 0;
await assert.rejects(
  () => invokeAuthenticatedEducationalCallable({
    auth: staleAuth,
    invoke: async () => {
      repeatedUnauthenticatedInvocations += 1;
      const error: any = new Error('expired');
      error.code = 'functions/unauthenticated';
      throw error;
    },
  }),
  /expired/,
);
assertions += 1;
check(repeatedUnauthenticatedInvocations === 2, 'Repeated unauthenticated responses stop after one retry.');

await assert.rejects(
  () => invokeAuthenticatedEducationalCallable({
    auth: { currentUser: null, authStateReady: async () => {} },
    invoke: async () => 'not-called',
  }),
  /Session expired/,
);
assertions += 1;

check(
  normalizeEducationalActivityError(
    { code: 'functions/internal', message: 'INTERNAL' },
    'Unable to load Educational Activities.',
  ).message === 'Educational Activities service error. Try again.',
  'Raw INTERNAL is distinguished from an empty result.',
);
check(
  normalizeEducationalActivityError(
    { code: 'functions/failed-precondition', message: 'Employee account unavailable.' },
  ).message === 'Your employee profile could not be verified.',
  'An authenticated account without a valid employee record receives the profile message.',
);
check(
  normalizeEducationalActivityError(
    { code: 'functions/permission-denied', message: 'Access restricted.' },
  ).message === 'You do not have access to this action.',
  'Authorization failures receive a concise access message.',
);
check(
  (normalizeEducationalActivityError(
    { code: 'educational/malformed-response', message: 'invalid' },
  ) as any).kind === 'malformed_response',
  'Malformed responses retain a distinct diagnostic category.',
);
check(
  (normalizeEducationalActivityError(
    { code: 'functions/unavailable', message: 'offline' },
  ) as any).kind === 'network',
  'Network failures retain a distinct diagnostic category.',
);
check(
  (normalizeEducationalActivityError(
    { code: 'functions/failed-precondition', message: 'Session unavailable.' },
  ) as any).kind === 'business',
  'Failed preconditions preserve precise business validation.',
);
check(
  educationalActivityFallbackMessage('saveEducationalActivityDraft') === 'Could not save activity.'
    && educationalActivityFallbackMessage('publishEducationalActivity') === 'Could not publish activity.',
  'Save and publish use operation-specific fallback messages.',
);
check(
  backendSource.includes("const onEducationalCall = (handler) => createEducationalV2Callable(functions, handler)")
    && backendSource.includes('const saveEducationalActivityDraft = onEducationalCall')
    && backendSource.includes('const publishEducationalActivity = onEducationalCall')
    && backendSource.includes('const loadManagedEducationalActivities = onEducationalCall')
    && backendSource.includes('const loadAvailableEducationalSessions = onEducationalCall'),
  'Save, publish, management, and employee list operations all use the Gen 2 adapter.',
);
check(
  backendSource.includes("const EDUCATION_MANAGEMENT_ACCESS_REASONS = new Set(['owner', 'employee_8994', 'education_9d'])")
    && backendSource.includes('resolveEducatorHubAccess'),
  'Education management reuses Educator Hub authority while excluding weekend-only access.',
);
check(!serviceSource.includes('idToken })'), 'The production client no longer sends an ID token inside callable payload data.');
check(!serviceSource.includes('Sign in to continue.'), 'The production client no longer emits the incorrect sign-in message.');

console.log(`Educational Activities auth smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
