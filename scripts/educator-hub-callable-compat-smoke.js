'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const backend = require(path.join(root, 'functions', 'educatorHub.js'));
const { normalizeCallableInvocation } = require(path.join(root, 'functions', 'callableInvocation.js'));
const indexSource = fs.readFileSync(path.join(root, 'functions', 'index.js'), 'utf8');
const backendSource = fs.readFileSync(path.join(root, 'functions', 'educatorHub.js'), 'utf8');

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }

class FakeHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fakeEmployeeSnapshot(data) {
  return {
    empty: false,
    docs: [{ id: 'employee-doc', data: () => data }],
  };
}

function createFakeDb(employee) {
  return {
    collection(name) {
      assert.equal(name, 'employees');
      return {
        where(field, op, value) {
          assert.equal(field, 'authUid');
          assert.equal(op, '==');
          assert.equal(value, 'owner-uid');
          return {
            limit(count) {
              assert.equal(count, 1);
              return { get: async () => fakeEmployeeSnapshot(employee) };
            },
          };
        },
      };
    },
  };
}

function createCoverageAwareFakeDb(employee, coverageById, coverageReads, operationalLockReads) {
  return {
    collection(name) {
      if (name === 'employees') {
        return {
          where(field, op, value) {
            assert.equal(field, 'authUid');
            assert.equal(op, '==');
            assert.equal(value, 'educator-uid');
            return {
              limit(count) {
                assert.equal(count, 1);
                return { get: async () => fakeEmployeeSnapshot(employee) };
              },
            };
          },
        };
      }
      if (name === 'rosterDailyCoverage') {
        return {
          doc(id) {
            coverageReads.push(id);
            return {
              get: async () => ({
                id,
                exists: Object.prototype.hasOwnProperty.call(coverageById, id),
                data: () => coverageById[id] || {},
              }),
            };
          },
        };
      }
      if (name === 'shiftEventOperationalLocks') {
        return {
          where(field, op, value) {
            assert.equal(field, 'date');
            assert.equal(op, '==');
            return {
              limit(count) {
                assert.equal(count, 321);
                return {
                  get: async () => {
                    operationalLockReads.push(value);
                    return { size: 0, docs: [] };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
  };
}

function createSubmitFakeDb(employee) {
  const stored = new Map([
    ['orienteeDirectory/trainee-doc', {
      employeeId: 'A001',
      fullName: 'Test Trainee',
      isActive: true,
      searchTokens: ['test'],
    }],
  ]);
  const snapshot = (ref) => ({
    id: ref.id,
    exists: stored.has(ref.path),
    data: () => stored.get(ref.path) || {},
  });
  const documentRef = (pathValue) => {
    const id = pathValue.split('/').at(-1);
    return {
      id,
      path: pathValue,
      collection(name) { return collectionRef(`${pathValue}/${name}`); },
      async get() { return snapshot(this); },
    };
  };
  const collectionRef = (pathValue) => ({
    doc(id) { return documentRef(`${pathValue}/${id}`); },
    where(field, op, value) {
      if (pathValue === 'employees') {
        assert.equal(field, 'authUid');
        assert.equal(op, '==');
        assert.equal(value, 'owner-submit-uid');
        return {
          limit(count) {
            assert.equal(count, 1);
            return { get: async () => fakeEmployeeSnapshot(employee) };
          },
        };
      }
      if (pathValue === 'shiftEventOperationalLocks') {
        assert.equal(field, 'date');
        assert.equal(op, '==');
        return {
          limit(count) {
            assert.equal(count, 321);
            return { get: async () => ({ size: 0, docs: [] }) };
          },
        };
      }
      if (pathValue === 'educatorHub/traineeEvents/events') {
        assert.equal(field, 'affectedDates');
        assert.equal(op, 'array-contains');
        return {
          limit(count) {
            assert.equal(count, 201);
            return { get: async () => ({ size: 0, docs: [] }) };
          },
        };
      }
      throw new Error(`Unexpected query collection: ${pathValue}`);
    },
  });
  return {
    stored,
    collection: collectionRef,
    async runTransaction(run) {
      const transaction = {
        get: async (ref) => snapshot(ref),
        create(ref, value) {
          if (stored.has(ref.path)) throw new Error(`Document already exists: ${ref.path}`);
          stored.set(ref.path, value);
        },
        set(ref, value, options) {
          const current = stored.get(ref.path) || {};
          stored.set(ref.path, options?.merge ? { ...current, ...value } : value);
        },
      };
      return run(transaction);
    },
  };
}

check('functions index imports the Educator Hub handler factory', () => assert.match(indexSource, /createEducatorHubHandler/));
check('functions index exports educatorHubApi through the production callable adapter', () => {
  assert.match(indexSource, /createEducatorHubCallable/);
  assert.match(indexSource, /normalizeCallableInvocation/);
  assert.match(indexSource, /exports\.educatorHubApi = functions\.https\.onCall\(educatorHubCallable\)/);
});
check('backend is payload/context based and contains no direct v2 request envelope reads', () => {
  assert.match(backendSource, /educatorHubHandler\(payload = \{\}, context = \{\}\)/);
  assert.doesNotMatch(backendSource, /request\?\.data|request\?\.auth/);
});

async function main() {
  const calls = [];
  const callable = backend.createEducatorHubCallable({
    handler: async (payload, context) => {
      calls.push({ payload, context });
      return { action: payload.action, uid: context.auth?.uid || '' };
    },
    normalizeCallableInvocation,
  });
  const v1Context = { auth: { uid: 'v1-user' } };
  const v1Result = await callable({ action: 'recent' }, v1Context);
  check('v1 invocation reaches the production Educator callable with payload and context intact', () => {
    assert.deepEqual(v1Result, { action: 'recent', uid: 'v1-user' });
    assert.deepEqual(calls[0], { payload: { action: 'recent' }, context: v1Context });
  });

  const v2Request = { rawRequest: {}, data: { action: 'history', cursorKey: 'cursor' }, auth: { uid: 'v2-user' } };
  const v2Result = await callable(v2Request);
  check('v2 invocation reaches the same production Educator callable with request auth intact', () => {
    assert.deepEqual(v2Result, { action: 'history', uid: 'v2-user' });
    assert.deepEqual(calls[1], { payload: v2Request.data, context: v2Request });
  });

  const employee = {
    authUid: 'owner-uid',
    role: 'owner',
    employeeId: '1001',
    fullName: 'Owner User',
    email: 'owner@example.com',
    isActive: true,
  };
  let evaluatedDate = '';
  let todayCalls = 0;
  const handler = backend.createEducatorHubHandler({
    admin: { firestore: { Timestamp: { fromMillis: (value) => ({ value }) }, FieldValue: { serverTimestamp: () => ({ server: true }) } } },
    db: createFakeDb(employee),
    HttpsError: FakeHttpsError,
    canonicalEmployeeId: (value) => String(value || '').replace(/^0+/, ''),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    evaluateEmployeeAccess: (_data, dateKey) => { evaluatedDate = dateKey; return { allowed: true }; },
    todayIsoRiyadh: () => { todayCalls += 1; return '2026-08-31'; },
    isEducation9DCode: (value) => /^9D\d+$/i.test(String(value || '')),
  });

  const result = await handler({ action: 'access' }, { auth: { uid: 'owner-uid', token: { email: 'owner@example.com' } } });
  check('Owner access succeeds through context.auth rather than client role claims', () => {
    assert.equal(result.allowed, true);
    assert.equal(result.reason, 'owner');
  });
  check('Riyadh date is sampled once for actor authorization and returned consistently', () => {
    assert.equal(todayCalls, 1);
    assert.equal(evaluatedDate, '2026-08-31');
    assert.equal(result.todayDateKey, '2026-08-31');
  });

  const coverageReads = [];
  const operationalLockReads = [];
  const educatorHandler = backend.createEducatorHubHandler({
    admin: { firestore: { Timestamp: { fromMillis: (value) => ({ value }) }, FieldValue: { serverTimestamp: () => ({ server: true }) } } },
    db: createCoverageAwareFakeDb(
      { authUid: 'educator-uid', role: 'employee', employeeId: '004567', isActive: true },
      {
        '2026-08-31_cc': { coverageStaff: [{ employeeId: '004567', shiftCode: '9D2' }] },
        '2026-08-31_gc': { coverageStaff: [{ employeeId: '9994', shiftCode: '9D' }] },
        '2026-08-31_ambulatory': { coverageStaff: [{ employeeId: '9995', shiftCode: '9DA' }] },
        '2026-08-31_admin': { coverageStaff: [] },
      },
      coverageReads,
      operationalLockReads,
    ),
    HttpsError: FakeHttpsError,
    canonicalEmployeeId: (value) => String(value || '').replace(/^0+/, ''),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-08-31',
    isEducation9DCode: (value) => /^9D\d+$/i.test(String(value || '')),
  });
  const educatorResult = await educatorHandler(
    { action: 'access' },
    { auth: { uid: 'educator-uid' } },
  );
  check('non-privileged access reads four date-scoped coverage documents plus one bounded operational-lock projection', () => {
    assert.deepEqual(coverageReads, [
      '2026-08-31_cc',
      '2026-08-31_gc',
      '2026-08-31_ambulatory',
      '2026-08-31_admin',
    ]);
    assert.deepEqual(operationalLockReads, ['2026-08-31']);
    assert.deepEqual(educatorResult, { allowed: true, reason: 'education_9d', todayDateKey: '2026-08-31' });
  });

  const submitDb = createSubmitFakeDb({
    authUid: 'owner-submit-uid',
    role: 'owner',
    employeeId: '1001',
    fullName: 'Owner User',
    isActive: true,
  });
  const submitHandler = backend.createEducatorHubHandler({
    admin: { firestore: { Timestamp: { fromMillis: (value) => ({ value }) }, FieldValue: { serverTimestamp: () => ({ server: true }) } } },
    db: submitDb,
    HttpsError: FakeHttpsError,
    canonicalEmployeeId: (value) => String(value || '').replace(/^0+/, ''),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-08-31',
    isEducation9DCode: (value) => /^9D\d+$/i.test(String(value || '')),
  });
  const submitContext = { auth: { uid: 'owner-submit-uid' } };
  const submitPayload = {
    action: 'submit',
    directoryId: 'trainee-doc',
    clientRequestId: 'stable-request-id',
    dateKey: '2026-08-31',
    templateVersion: 1,
    responses: { 'general.activeSelfDirection': { state: 'done', note: '' } },
    decision: 'approved',
    workloadHandled: 1,
    workloadTotal: 1,
    shift: 'Day',
  };
  const firstSubmit = await submitHandler(submitPayload, submitContext);
  const duplicateSubmit = await submitHandler(submitPayload, submitContext);
  check('identical retries reuse the deterministic Spot Check document without a second write', () => {
    assert.equal(firstSubmit.duplicate, false);
    assert.equal(duplicateSubmit.duplicate, true);
    assert.equal(firstSubmit.spotCheckId, duplicateSubmit.spotCheckId);
    const spotCheckPaths = [...submitDb.stored.keys()].filter((key) => /\/trainees\/[^/]+\/spotChecks\//.test(key));
    assert.equal(spotCheckPaths.length, 1);
  });
  await assert.rejects(
    () => submitHandler({ ...submitPayload, shift: 'Night' }, submitContext),
    (error) => error && error.code === 'already-exists',
  );
  passed += 1;
  console.log('PASS conflicting content for the same clientRequestId is rejected explicitly');

  await assert.rejects(
    () => handler({ action: 'access' }, {}),
    (error) => error && error.code === 'unauthenticated',
  );
  passed += 1;
  console.log('PASS unauthenticated invocation is rejected before any access decision');

  console.log(`EDUCATOR HUB CALLABLE COMPAT SMOKE: ${passed} checks passed`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
