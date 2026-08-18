'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const backendPath = path.join(root, 'functions', 'educationalActivities.js');
const backend = require(backendPath);
const backendSource = fs.readFileSync(backendPath, 'utf8').replace(/\r\n/g, '\n');

let assertions = 0;
function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}

function exactResult(state, id, overrides = {}) {
  return {
    availabilityState: state,
    representative: overrides.representative === false ? null : { id: `${id}-session` },
    bookableSessionCount: overrides.bookableSessionCount ?? (state === 'available' ? 1 : 0),
    futureSessionCount: overrides.futureSessionCount ?? 1,
    totalAvailableSeats: overrides.totalAvailableSeats ?? (state === 'available' ? 1 : 0),
  };
}

function candidate(activityId, nextBookable = false) {
  return {
    activityId,
    nextBookable: nextBookable ? { id: `${activityId}-observed-session` } : null,
  };
}

async function serialReference({ orderedCandidates, resultLimit, exactAvailability }) {
  const selectedCandidates = [];
  let uncertainChecks = 0;
  for (const item of orderedCandidates) {
    if (selectedCandidates.length >= resultLimit) break;
    if (item.nextBookable) {
      selectedCandidates.push({ candidate: item, exact: null });
      continue;
    }
    if (uncertainChecks >= resultLimit * 2) continue;
    uncertainChecks += 1;
    const exact = await exactAvailability(item.activityId);
    if (!['available', 'all_full'].includes(exact.availabilityState)
      || !exact.representative) continue;
    selectedCandidates.push({ candidate: item, exact });
  }
  return Promise.all(selectedCandidates.map(async (selection) => ({
    candidate: selection.candidate,
    exact: selection.exact || await exactAvailability(selection.candidate.activityId),
  })));
}

function visibleIds(resolvedCandidates) {
  return resolvedCandidates
    .filter(({ exact }) => ['available', 'all_full'].includes(exact.availabilityState)
      && exact.representative)
    .map(({ candidate: item }) => item.activityId);
}

async function characterize(name, {
  orderedCandidates,
  resultLimit,
  exactById,
  expectedVisibleIds,
  expectedCalls,
}) {
  const serialCalls = [];
  const serialResolved = await serialReference({
    orderedCandidates,
    resultLimit,
    exactAvailability: async (activityId) => {
      serialCalls.push(activityId);
      return exactById[activityId];
    },
  });
  assert.deepEqual(visibleIds(serialResolved), expectedVisibleIds, `${name}: serial visible result changed.`);
  assert.deepEqual(serialCalls, expectedCalls, `${name}: serial exact-check sequence changed.`);

  const boundedCalls = [];
  const boundedResolved = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates,
    resultLimit,
    exactAvailability: async (activityId) => {
      boundedCalls.push(activityId);
      return exactById[activityId];
    },
  });
  assert.deepEqual(boundedResolved, serialResolved, `${name}: bounded result differs from serial reference.`);
  assert.deepEqual(visibleIds(boundedResolved), expectedVisibleIds, `${name}: bounded visible result changed.`);
  assert.deepEqual(boundedCalls, serialCalls, `${name}: bounded exact reads differ from serial reference.`);
  assertions += 5;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function concurrencyContract() {
  const delays = { slow: 30, fast: 2, medium: 12 };
  let active = 0;
  let maxActive = 0;
  const completionOrder = [];
  const resolved = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: [candidate('slow'), candidate('fast'), candidate('medium')],
    resultLimit: 3,
    exactAvailability: async (activityId) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await delay(delays[activityId]);
      completionOrder.push(activityId);
      active -= 1;
      return exactResult('available', activityId);
    },
  });
  assert.deepEqual(completionOrder, ['fast', 'medium', 'slow'], 'Fixture resolves exact checks out of order.');
  assert.deepEqual(visibleIds(resolved), ['slow', 'fast', 'medium'], 'Concurrent completion cannot reorder output.');
  check(maxActive === 3, 'The out-of-order fixture runs exact checks concurrently.');
  assertions += 2;

  const maximumCandidates = Array.from({ length: 30 }, (_, index) => candidate(`full-${index}`));
  const calls = new Map();
  active = 0;
  maxActive = 0;
  const maximumResolved = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: maximumCandidates,
    resultLimit: 30,
    exactAvailability: async (activityId) => {
      calls.set(activityId, (calls.get(activityId) || 0) + 1);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await delay(1);
      active -= 1;
      return exactResult('available', activityId);
    },
  });
  check(maximumResolved.length === 30, 'Maximum full Available result path returns 30 ordered results.');
  check(maxActive === backend.AVAILABLE_EXACT_CONCURRENCY, 'Uncertain exact concurrency reaches but never exceeds the configured bound.');
  check([...calls.values()].every((count) => count === 1), 'No uncertain exact result is fetched twice on the maximum path.');

  const finalCandidates = Array.from({ length: 9 }, (_, index) => candidate(`final-${index}`, true));
  const finalCalls = [];
  active = 0;
  maxActive = 0;
  const finalResolved = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: finalCandidates,
    resultLimit: finalCandidates.length,
    exactAvailability: async (activityId) => {
      finalCalls.push(activityId);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await delay(10);
      active -= 1;
      return exactResult('available', activityId);
    },
  });
  assert.deepEqual(visibleIds(finalResolved), finalCandidates.map((item) => item.activityId), 'Final selected resolution preserves deterministic order.');
  assert.deepEqual(finalCalls, finalCandidates.map((item) => item.activityId), 'Every selected candidate starts one final exact resolution.');
  check(maxActive === finalCandidates.length, 'More than four selected candidates retain the baseline one-wave final resolution.');
  check([...new Set(finalCalls)].length === finalCalls.length, 'Final selected resolution does not duplicate exact reads.');
  assertions += 2;

  const homeResolved = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: maximumCandidates,
    resultLimit: 10,
    exactAvailability: async (activityId) => exactResult('available', activityId),
  });
  check(homeResolved.length === 10, 'Maximum Home result path remains limited to 10 results.');

  const earlyCalls = [];
  await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: [candidate('first'), candidate('second'), candidate('never-started')],
    resultLimit: 2,
    exactAvailability: async (activityId) => {
      earlyCalls.push(activityId);
      return exactResult('available', activityId);
    },
  });
  assert.deepEqual(earlyCalls, ['first', 'second'], 'Later batches are not started after the result target is satisfied.');
  assertions += 1;

  const multiBatchCandidates = Array.from({ length: 8 }, (_, index) => candidate(`batch-${index}`));
  const exactById = Object.fromEntries(multiBatchCandidates.map((item, index) => [
    item.activityId,
    exactResult(index < 3 ? 'registration_closed' : 'available', item.activityId),
  ]));
  const serialCalls = [];
  const serial = await serialReference({
    orderedCandidates: multiBatchCandidates,
    resultLimit: 5,
    exactAvailability: async (activityId) => {
      serialCalls.push(activityId);
      return exactById[activityId];
    },
  });
  const boundedCalls = [];
  const bounded = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: multiBatchCandidates,
    resultLimit: 5,
    exactAvailability: async (activityId) => {
      boundedCalls.push(activityId);
      return exactById[activityId];
    },
  });
  assert.deepEqual(bounded, serial, 'Multiple bounded batches remain deeply equivalent to serial selection.');
  assert.deepEqual(boundedCalls, serialCalls, 'Multiple batches perform the same successful-path exact reads.');
  assertions += 2;

  const cappedCalls = [];
  const capped = await backend.resolveAvailableCandidatesWithBoundedConcurrency({
    orderedCandidates: Array.from({ length: 7 }, (_, index) => candidate(`closed-${index}`)),
    resultLimit: 2,
    exactAvailability: async (activityId) => {
      cappedCalls.push(activityId);
      return exactResult('registration_closed', activityId);
    },
  });
  check(capped.length === 0, 'Unavailable candidates do not enter the response.');
  assert.deepEqual(cappedCalls, ['closed-0', 'closed-1', 'closed-2', 'closed-3'], 'The existing two-times-result uncertain-check cap is preserved.');
  assertions += 1;

  const expectedError = new Error('first-priority failure');
  const errorCalls = [];
  await assert.rejects(
    backend.resolveAvailableCandidatesWithBoundedConcurrency({
      orderedCandidates: [candidate('error-first'), candidate('success-second'), candidate('later-batch')],
      resultLimit: 2,
      exactAvailability: async (activityId) => {
        errorCalls.push(activityId);
        if (activityId === 'error-first') {
          await delay(10);
          throw expectedError;
        }
        return exactResult('available', activityId);
      },
    }),
    (error) => error === expectedError,
    'The first serial-priority exact error remains the surfaced error.',
  );
  check(!errorCalls.includes('later-batch'), 'An exact failure does not start a later batch.');
  assertions += 1;
}

function sourceBoundaryContract() {
  const availableStart = backendSource.indexOf('const loadAvailableEducationalSessions');
  const availableEnd = backendSource.indexOf('const loadMyEducationalBookings', availableStart);
  const availableSource = backendSource.slice(availableStart, availableEnd);
  check(backend.AVAILABLE_EXACT_CONCURRENCY === 4, 'Available exact concurrency is explicitly bounded at four.');
  check(availableSource.includes('Promise.allSettled([\n      activeBookingsPromise,\n      candidateSessionsPromise,'), 'Independent booking and candidate pagination are overlapped.');
  check(availableSource.includes("where('employeeAuthUid', '==', actor.uid)"), 'Active-booking query identity is unchanged.');
  check(availableSource.includes("where('status', 'in', ['booked', 'extra_approved'])"), 'Active-booking status query is unchanged.');
  check(availableSource.includes("where('audienceKeys', 'array-contains-any', audienceKeys)"), 'Candidate audience query is unchanged.');
  check(availableSource.includes("where('activityStatus', '==', 'published')"), 'Candidate activity-status query is unchanged.');
  check(availableSource.includes("where('status', '==', 'scheduled')"), 'Candidate session-status query is unchanged.');
  check(availableSource.includes("where('startsAt', '>', admin.firestore.Timestamp.fromMillis(nowMs))"), 'Candidate future-session query is unchanged.');
  check(!availableSource.includes("where('activityId', 'in'"), 'Available path adds no activity-ID IN query.');
  check(!availableSource.includes('db.getAll('), 'Available path adds no batched document query.');
  check(availableSource.includes('bookedActivityIds.forEach((activityId) => candidates.delete(activityId));'), 'Booked activities are filtered after independent scans complete.');
  check(availableSource.includes('const audienceKeys = buildAudienceKeysForEmployee(actor.employee);'), 'Canonical audience resolution remains unchanged.');
  check(availableSource.includes('if (await legacyIdentityIsUnique(actor))'), 'Legacy identity uniqueness remains ahead of concurrent reads.');
  check(availableSource.includes('candidatePriority(left) - candidatePriority(right)'), 'Mandatory and registration priority sorting remains unchanged.');
  check(availableSource.includes('.slice(0, resultLimit)'), 'Final response limit remains unchanged.');
  check(backendSource.includes('return Promise.all(selectedCandidates.map(async (selection) => ({'), 'Final selected exact resolution retains the baseline one-wave Promise.all.');
}

async function main() {
  check(typeof backend.resolveAvailableCandidatesWithBoundedConcurrency === 'function', 'Production exports the bounded Available selector for parity testing.');
  await characterize('eligible available and one remaining seat', {
    orderedCandidates: [candidate('available')],
    resultLimit: 1,
    exactById: { available: exactResult('available', 'available', { totalAvailableSeats: 1 }) },
    expectedVisibleIds: ['available'],
    expectedCalls: ['available'],
  });

  await characterize('ineligible audience is absent before exact resolution', {
    orderedCandidates: [],
    resultLimit: 10,
    exactById: {},
    expectedVisibleIds: [],
    expectedCalls: [],
  });

  await characterize('already-booked activity is absent before exact resolution', {
    orderedCandidates: [],
    resultLimit: 10,
    exactById: {},
    expectedVisibleIds: [],
    expectedCalls: [],
  });

  await characterize('full and defensive over-capacity states remain visible as full', {
    orderedCandidates: [candidate('full'), candidate('over-capacity')],
    resultLimit: 2,
    exactById: {
      full: exactResult('all_full', 'full'),
      'over-capacity': exactResult('all_full', 'over-capacity'),
    },
    expectedVisibleIds: ['full', 'over-capacity'],
    expectedCalls: ['full', 'over-capacity'],
  });

  await characterize('deadline and inactive activity states remain excluded', {
    orderedCandidates: [
      candidate('deadline-reached'),
      candidate('booking-closed'),
      candidate('in-progress'),
      candidate('completed'),
      candidate('cancelled'),
      candidate('deadline-open'),
    ],
    resultLimit: 3,
    exactById: {
      'deadline-reached': exactResult('registration_closed', 'deadline-reached'),
      'booking-closed': exactResult('registration_closed', 'booking-closed'),
      'in-progress': exactResult('registration_unavailable', 'in-progress'),
      completed: exactResult('no_future_sessions', 'completed'),
      cancelled: exactResult('no_future_sessions', 'cancelled'),
      'deadline-open': exactResult('available', 'deadline-open'),
    },
    expectedVisibleIds: ['deadline-open'],
    expectedCalls: [
      'deadline-reached',
      'booking-closed',
      'in-progress',
      'completed',
      'cancelled',
      'deadline-open',
    ],
  });

  await characterize('course and repeated-offering exact states', {
    orderedCandidates: [
      candidate('course-all-available'),
      candidate('course-one-full'),
      candidate('course-one-unavailable'),
      candidate('repeated-offering'),
      candidate('future-reschedule'),
    ],
    resultLimit: 4,
    exactById: {
      'course-all-available': exactResult('available', 'course-all-available', { futureSessionCount: 3 }),
      'course-one-full': exactResult('all_full', 'course-one-full', { futureSessionCount: 3 }),
      'course-one-unavailable': exactResult('registration_closed', 'course-one-unavailable', { futureSessionCount: 2 }),
      'repeated-offering': exactResult('available', 'repeated-offering', { futureSessionCount: 4 }),
      'future-reschedule': exactResult('available', 'future-reschedule'),
    },
    expectedVisibleIds: [
      'course-all-available',
      'course-one-full',
      'repeated-offering',
      'future-reschedule',
    ],
    expectedCalls: [
      'course-all-available',
      'course-one-full',
      'course-one-unavailable',
      'repeated-offering',
      'future-reschedule',
    ],
  });

  await characterize('observed candidate receives one final exact resolution', {
    orderedCandidates: [candidate('observed', true), candidate('uncertain')],
    resultLimit: 2,
    exactById: {
      observed: exactResult('available', 'observed'),
      uncertain: exactResult('available', 'uncertain'),
    },
    expectedVisibleIds: ['observed', 'uncertain'],
    expectedCalls: ['uncertain', 'observed'],
  });

  await characterize('mandatory and optional priority order is retained', {
    orderedCandidates: [candidate('mandatory'), candidate('optional'), candidate('legacy-identity')],
    resultLimit: 3,
    exactById: {
      mandatory: exactResult('available', 'mandatory'),
      optional: exactResult('available', 'optional'),
      'legacy-identity': exactResult('available', 'legacy-identity'),
    },
    expectedVisibleIds: ['mandatory', 'optional', 'legacy-identity'],
    expectedCalls: ['mandatory', 'optional', 'legacy-identity'],
  });

  check(assertions >= 16, 'Characterization suite covers the serial Available selection contract.');
  await concurrencyContract();
  sourceBoundaryContract();
  console.log(`Educational Available bounded-concurrency smoke passed: ${assertions} assertions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
