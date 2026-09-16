'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const backend = require(path.join(root, 'functions', 'educatorHub'));
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }
async function checkAsync(name, fn) { await fn(); passed += 1; console.log('PASS ' + name); }

const service = read('app/educatorHub/educatorHubService.ts');
const profile = read('app/EducatorTraineeProfileScreen.tsx');
const homeCard = read('app/educatorHub/EducatorHubHomeCard.tsx');
const spot = read('app/EducatorSpotCheckScreen.tsx');
const backendSource = read('functions/educatorHub.js');

check('Home cache is 60 seconds, single-flight, identity scoped and invalidated after submit', () => {
  assert.match(service, /EDUCATOR_HUB_HOME_CACHE_MS = 60 \* 1000/);
  assert.match(service, /educatorHomeInFlight/);
  assert.match(service, /viewAsCacheSuffix/);
  assert.match(service, /submitEducatorSpotCheck[\s\S]*invalidateEducatorHubHomeCache/);
});

check('View As employee preview cannot inherit the target employee Owner role as an eligibility bypass', () => {
  assert.match(backendSource, /const needsCoverage = actor\.employeeId !== PRIVILEGED_EMPLOYEE_ID[\s\S]*actor\.viewAsPreview \|\| actor\.role !== 'owner'/);
  assert.match(backendSource, /actorRole: actor\.viewAsPreview \? '' : actor\.role/);
});

check('trainee overview no longer performs a history query', () => {
  const start = backendSource.indexOf('async function handleTrainee(payload)');
  const end = backendSource.indexOf('async function handleHistory(payload)', start);
  assert.ok(start >= 0 && end > start);
  const block = backendSource.slice(start, end);
  assert.doesNotMatch(block, /loadHistory\(/);
  assert.match(block, /history: \[\]/);
  assert.match(block, /nextCursorKey: null/);
});

check('history remains explicit, bounded and paginated', () => {
  const start = backendSource.indexOf('async function handleHistory(payload)');
  const end = backendSource.indexOf('async function handleDetails(', start);
  assert.ok(start >= 0 && end > start);
  assert.match(backendSource.slice(end, end + 90), /async function handleDetails\(payload, actor\)/);
  assert.match(backendSource.slice(start, end), /loadHistory\(trainee\.directoryId, payload\?\.cursorKey\)/);
  assert.match(backendSource, /HISTORY_LIMIT = 10/);
  assert.match(backendSource, /orderBy\('historySortKey', 'desc'\)\.limit\(HISTORY_LIMIT\)/);
});

check('profile loads history only after the History tab is requested', () => {
  assert.match(profile, /tab !== 'history'/);
  assert.match(profile, /historyLoaded/);
  assert.match(profile, /loadingHistory/);
  assert.match(profile, /loadInitialHistory/);
  assert.match(profile, /loadEducatorHubHistory\(directoryId\)/);
  assert.match(profile, /Loading Spot Check history/);
});

check('Preceptor closed field is one-row name plus ID badge without email', () => {
  const start = spot.indexOf('function PreceptorField(');
  const end = spot.indexOf('\nfunction ', start + 1);
  const block = spot.slice(start, end);
  assert.match(block, /preceptorSelectedRow/);
  assert.match(block, /preceptorIdPill/);
  assert.match(block, />#\{selected\.employeeId\}</);
  assert.doesNotMatch(block, /selected\.email/);
  assert.doesNotMatch(block, /\[selected\.employeeId, selected\.email\]/);
});

check('Preceptor candidate rows keep name and ID together and operational context below', () => {
  assert.match(spot, /preceptorCandidateHeader/);
  assert.match(spot, /preceptorContext/);
  assert.match(spot, /\[item\.shift, item\.section \|\| item\.unit\]/);
  assert.doesNotMatch(spot, /\[item\.employeeId, item\.shift, item\.section \|\| item\.unit\]/);
});

check('Preceptor layout prevents ID badge from causing horizontal overflow', () => {
  assert.match(spot, /preceptorSelectedRow: \{ flex: 1, minWidth: 0/);
  assert.match(spot, /preceptorCandidateHeader: \{ flexDirection: 'row'[\s\S]*minWidth: 0/);
  assert.match(spot, /preceptorIdPill: \{ flexShrink: 0/);
  assert.match(spot, /preceptorName: \{ flex: 1, minWidth: 0/);
});

check('Home Educator card is materially smaller while retaining responsive compact mode', () => {
  assert.match(homeCard, /minHeight: 144/);
  assert.match(homeCard, /borderRadius: 24/);
  assert.match(homeCard, /width < 380 \|\| fontScale > 1\.12/);
  assert.match(homeCard, /copyCompact: \{ width: '100%' \}/);
});

check('Hub surfaces add no listeners or polling', () => {
  const sources = [service, profile, spot, read('app/EducatorHubScreen.tsx'), read('app/EducatorSpotCheckDetailsScreen.tsx')].join('\n');
  assert.doesNotMatch(sources, /onSnapshot|setInterval\(/);
});

check('Spot Check core write stays bounded and v2 adds only one server-side trainer projection helper', () => {
  const start = backendSource.indexOf('async function handleSubmit(payload, actor)');
  const end = backendSource.indexOf('\n  async function handleFinalizeSpot', start);
  assert.ok(start >= 0 && end > start);
  const block = backendSource.slice(start, end);
  assert.equal((block.match(/transaction\.create\(/g) || []).length, 1);
  assert.equal((block.match(/transaction\.set\(/g) || []).length, 1);
  assert.equal((block.match(/writeTrainerReviewProjection\(/g) || []).length, 1);
  assert.match(block, /if \(workflowV2\) writeTrainerReviewProjection\(/);
  assert.doesNotMatch(block, /transaction\.update\(|transaction\.delete\(/);
});

class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fakeDoc(id, data, exists = true) { return { id, exists, data: () => data }; }
const viewAsConfig = require(path.join(root, 'functions', 'shared', 'viewAsConfig.json'));
function makePreviewDb(reads) {
  const ownerEmail = String(viewAsConfig.ownerEmail || '').trim().toLowerCase();
  assert.ok(ownerEmail, 'View As Owner email must be configured for this regression test.');
  const realOwner = { authUid: 'owner-preview-uid', role: 'owner', employeeId: '1001', fullName: 'Real Owner', email: ownerEmail, isActive: true };
  const targetOwner = { authUid: 'target-owner-uid', role: 'owner', employeeId: '7777', fullName: 'Ineligible Owner Target', email: 'target-owner@example.org', isActive: true };
  return {
    collection(name) {
      if (name === 'employees') return {
        where(field, op, value) {
          assert.equal(op, '==');
          return { limit() { return { async get() {
            reads.push('employees/' + field);
            if (field === 'authUid' && value === 'owner-preview-uid') return { empty: false, docs: [fakeDoc('real-owner-doc', realOwner)] };
            return { empty: true, docs: [] };
          } }; } };
        },
        doc(id) {
          return { async get() {
            reads.push('employees/doc/' + id);
            return id === 'target-owner-doc' ? fakeDoc(id, targetOwner) : fakeDoc(id, {}, false);
          } };
        },
      };
      if (name === 'rosterDailyCoverage') return {
        doc(id) { return { async get() { reads.push('coverage/' + id); return fakeDoc(id, {}, false); } }; },
      };
      if (name === 'shiftEventOperationalLocks') return {
        where(field, op, value) {
          assert.equal(field, 'date'); assert.equal(op, '==');
          return { limit(count) { assert.equal(count, 321); return { async get() { reads.push('operationalLocks/' + value); return { size: 0, docs: [] }; } }; } };
        },
      };
      throw new Error('Unexpected preview collection: ' + name);
    },
  };
}

function makeDb(reads) {
  const employee = { authUid: 'owner-uid', role: 'owner', employeeId: '1001', fullName: 'Owner', email: 'owner@example.org', isActive: true };
  const orientee = { displayName: 'Test Trainee', orienteeId: 'OT-1', kfmcEmail: 'trainee@example.org', level: 'L1', startDate: '2026-08-01', finishDate: '2026-12-01', orienteeActive: true };
  return {
    collection(name) {
      if (name === 'employees') return {
        where(field, op, value) {
          return { limit() { return { async get() { reads.push('employees/authUid'); return { empty: false, docs: [fakeDoc('owner-doc', employee)] }; } }; } };
        },
      };
      if (name === 'orienteeDirectory') return {
        doc(id) { return { async get() { reads.push('orienteeDirectory/' + id); return fakeDoc(id, orientee); } }; },
      };
      if (name === 'educatorHub') return {
        doc(id) {
          return {
            collection(child) {
              if (id === 'spotChecks' && child === 'trainees') {
                return {
                  doc(stableKey) {
                    return {
                      async get() { reads.push('educatorSummary/' + stableKey); return fakeDoc(stableKey, {}, false); },
                      collection(childName) { reads.push('UNEXPECTED/' + childName); throw new Error('Overview must not open spotChecks history.'); },
                    };
                  },
                };
              }
              if (id === 'traineeEvents' && child === 'events') {
                return {
                  where(field, op, value) {
                    assert.equal(field, 'affectedDates'); assert.equal(op, 'array-contains');
                    return { limit(count) { assert.equal(count, 201); return { async get() { reads.push('traineeEvents/' + value); return { size: 0, docs: [] }; } }; } };
                  },
                };
              }
              throw new Error('Unexpected educatorHub path: ' + id + '/' + child);
            },
          };
        },
      };
      throw new Error('Unexpected collection: ' + name);
    },
  };
}

async function main() {
  const previewReads = [];
  const previewHandler = backend.createEducatorHubHandler({
    admin: { firestore: { Timestamp: { fromMillis: (value) => ({ value }) }, FieldValue: { serverTimestamp: () => ({ server: true }) } } },
    db: makePreviewDb(previewReads),
    HttpsError: FakeHttpsError,
    canonicalEmployeeId: (value) => String(value || '').replace(/^0+/, ''),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-09-01',
    isEducation9DCode: (value) => /^9D\d+$/i.test(String(value || '')),
  });
  await checkAsync('View As preview of an ineligible target whose own role is Owner is denied after four coverage docs plus one bounded operational projection read', async () => {
    await assert.rejects(
      () => previewHandler(
        { action: 'access', viewAsPreview: { mode: 'employee', employeeDocumentId: 'target-owner-doc' } },
        { auth: { uid: 'owner-preview-uid', token: { email: String(viewAsConfig.ownerEmail || '').trim().toLowerCase() } } },
      ),
      (error) => error?.code === 'permission-denied',
    );
    assert.equal(previewReads.filter((item) => item.startsWith('coverage/')).length, 4);
    assert.equal(previewReads.filter((item) => item.startsWith('operationalLocks/')).length, 1);
  });

  const reads = [];
  const handler = backend.createEducatorHubHandler({
    admin: { firestore: { Timestamp: { fromMillis: (value) => ({ value }) }, FieldValue: { serverTimestamp: () => ({ server: true }) } } },
    db: makeDb(reads),
    HttpsError: FakeHttpsError,
    canonicalEmployeeId: (value) => String(value || '').replace(/^0+/, ''),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-09-01',
    isEducation9DCode: (value) => /^9D\d+$/i.test(String(value || '')),
  });
  const result = await handler({ action: 'trainee', directoryId: 'trainee-doc' }, { auth: { uid: 'owner-uid' } });
  check('owner-path trainee overview adds one bounded active-event query and still performs zero history reads', () => {
    assert.equal(reads[0], 'employees/authUid');
    assert.equal(reads[1], 'orienteeDirectory/trainee-doc');
    assert.equal(reads.filter((item) => /^educatorSummary\//.test(item)).length, 1);
    assert.equal(reads.filter((item) => item === 'traineeEvents/2026-09-01').length, 1);
    assert.equal(reads.length, 4);
    assert.deepEqual(result.history, []);
    assert.equal(result.nextCursorKey, null);
    assert.equal(reads.some((item) => /UNEXPECTED|spotChecks history/.test(item)), false);
  });
  console.log('EDUCATOR HUB v1.2.4 EFFICIENCY + UI SMOKE: ' + passed + ' checks passed');
}
main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exit(1); });
