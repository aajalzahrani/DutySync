import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildOrienteeScheduleTrainerRequest,
  createOrienteeScheduleTrainerCoordinator,
  orienteeManualDocId,
  shouldCommitOrienteeTrainerResult,
  type OrienteeScheduleTrainerReads,
} from '../app/orienteeScheduleTrainer';
import type {
  HomeCoverageDocument,
  HomeOrienteeManualAssignment,
  HomeOrienteeTrainerSummary,
} from '../app/homeRosterLink';
import type { RosterItem } from '../app/useRoster';

const root = path.resolve(__dirname, '..');
let assertions = 0;

function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS ${message}`);
}

function source(relativePath: string) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function workItem(overrides: Partial<RosterItem> = {}): RosterItem {
  return {
    id: 'ambulatory_A001306_2026_p5_2026-07-29',
    rosterType: 'ambulatory',
    sourceRosterType: 'ambulatory',
    employeeId: 'A001306',
    employeeIdNormalized: 'A001306',
    employeeName: 'TEST ORIENTEE',
    date: '2026-07-29',
    shiftCode: 'OC44',
    shiftType: 'DAY_SHIFT',
    shiftLabel: 'Orientee Day Shift',
    startTime: '07:00',
    endTime: '19:00',
    targetArea: 'cc',
    targetShift: 'day',
    trainerNumber: '44',
    derivedTargetTrainerCode: 'D44',
    uploadKey: 'ambulatory_2026_p5_upload_1',
    scheduleSortTime: 1000,
    isOrientee: true,
    ...overrides,
  };
}

function coverage(overrides: Partial<HomeCoverageDocument> = {}): HomeCoverageDocument {
  return {
    id: '2026-07-29_cc',
    date: '2026-07-29',
    rosterType: 'cc',
    coverageStaff: [{
      employeeId: '0044',
      employeeIdNormalized: '44',
      employeeName: 'TEST TRAINER DAY',
      shiftCode: 'D44',
      shift: 'day',
      rosterType: 'cc',
      area: 'cc',
    }],
    ...overrides,
  };
}

type ReadHarness = {
  coordinator: ReturnType<typeof createOrienteeScheduleTrainerCoordinator>;
  counts: { coverage: number; manual: number };
  coverageIds: string[];
  manualIds: string[];
};

function harness(input: {
  coverageById?: Record<string, HomeCoverageDocument | null>;
  manualById?: Record<string, HomeOrienteeManualAssignment | null>;
  delay?: Promise<void>;
} = {}): ReadHarness {
  const counts = { coverage: 0, manual: 0 };
  const coverageIds: string[] = [];
  const manualIds: string[] = [];
  const reads: OrienteeScheduleTrainerReads = {
    readCoverageDocument: async (documentId) => {
      counts.coverage += 1;
      coverageIds.push(documentId);
      if (input.delay) await input.delay;
      return input.coverageById?.[documentId] ?? coverage();
    },
    readManualAssignmentDocument: async (documentId) => {
      counts.manual += 1;
      manualIds.push(documentId);
      if (input.delay) await input.delay;
      return input.manualById?.[documentId] ?? null;
    },
  };
  return {
    coordinator: createOrienteeScheduleTrainerCoordinator(reads),
    counts,
    coverageIds,
    manualIds,
  };
}

function readTotal(test: ReadHarness) {
  return test.counts.coverage + test.counts.manual;
}

async function run() {
  const calendarSource = source('app/CalendarScreen.tsx');
  const homeSource = source('app/HomeScreen.tsx');
  const sessionSource = source('app/session/AppSessionContext.tsx');
  const hookSource = source('app/useRosterCalendar.ts');
  const firestoreAdapterSource = source('app/orienteeScheduleTrainerFirestore.ts');
  const manualRepositorySource = source('app/educationOperations/educationTrainerRepository.ts');
  const coordinatorSource = source('app/orienteeScheduleTrainer.ts');
  const combinedTrainerSource = `${firestoreAdapterSource}\n${coordinatorSource}`;

  check(
    (calendarSource.match(/useRosterCalendar\(/g) || []).length === 1,
    'Calendar reuses the existing useRosterCalendar hook exactly once.',
  );
  check(
    calendarSource.includes('trainerSelectionDate !== selectedDate'),
    'Opening Calendar does not load trainer data before an explicit day selection.',
  );
  check(
    calendarSource.includes('setTrainerSelectionDate(null)') && calendarSource.includes('changeMonth('),
    'Changing month clears trainer selection and performs zero trainer reads.',
  );
  check(
    /title="Schedule"[\s\S]*?value="Calendar"[\s\S]*?graphic="schedule"[\s\S]*?navigation\.navigate\('Calendar', \{ user \}\)/.test(homeSource)
      && /\{!showcase\s*&&\s*\([\s\S]*?testID="home-action-grid"[\s\S]*?\{!isOrientee\s*&&\s*personnelFileCardEnabled\s*&&\s*\(/.test(homeSource),
    'Orientee Home exposes Schedule Calendar without exposing Personnel File.',
  );
  check(
    sessionSource.includes('const viewerUser = showcaseUser || viewAsState?.user || currentUser')
      && sessionSource.includes('const viewerEmployeeId = useMemo(() =>')
      && sessionSource.includes('canonicalEmployeeId(viewerUser?.employeeIdNormalized || viewerUser?.employeeId || viewerUser?.id)')
      && homeSource.includes('const employeeId = session.viewerEmployeeId ||')
      && calendarSource.includes('const employeeId = session.viewerEmployeeId ||'),
    'Home and Calendar use the canonical Session viewer identity.',
  );
  check(
    !homeSource.includes("collection(db, 'orienteeManualAssignments')"),
    'Home no longer scans date-wide manual assignments.',
  );
  check(
    firestoreAdapterSource.includes('readEducationTrainerManualAssignmentDocument<HomeOrienteeManualAssignment>(documentId)')
      && manualRepositorySource.includes("doc(db, 'orienteeManualAssignments', normalizedDocumentId)"),
    'Manual assignment loading delegates one exact document ID to the single repository.',
  );
  check(
    manualRepositorySource.indexOf('getDocFromCache(reference)')
      < manualRepositorySource.indexOf('getDoc(reference)'),
    'Firestore local cache is checked before a server document read.',
  );
  check(
    !/\b(getDocs|query|where|collection)\s*\(/.test(firestoreAdapterSource),
    'Trainer Firestore adapter has no collection or month-wide query.',
  );
  check(
    !/\b(onSnapshot|addSnapshotListener)\s*\(/.test(combinedTrainerSource),
    'Trainer lookup adds zero Firestore listeners.',
  );
  check(
    !/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(
      `${combinedTrainerSource}\n${calendarSource}`,
    ),
    'Trainer Calendar adds zero Firestore writes.',
  );
  check(
    !hookSource.includes('rosterDailyCoverage'),
    'Monthly Calendar does not load rosterDailyCoverage for calendar cells.',
  );

  const normal = harness();
  const normalResult = await normal.coordinator.load({
    employeeId: '001306',
    isOrientee: false,
    item: workItem({ employeeId: '001306', employeeIdNormalized: '1306' }),
  });
  check(normalResult === null && readTotal(normal) === 0, 'Normal employee adds zero trainer reads.');

  const off = harness();
  const offResult = await off.coordinator.load({
    employeeId: 'A001306',
    isOrientee: true,
    item: workItem({ shiftCode: 'OFF', shiftType: 'OFF', shiftLabel: 'Off Duty' }),
  });
  check(offResult === null && readTotal(off) === 0, 'Orientee Off selection adds zero trainer reads.');

  const leave = harness();
  const leaveResult = await leave.coordinator.load({
    employeeId: 'A001306',
    isOrientee: true,
    item: workItem({ shiftCode: 'AL', shiftType: 'VACATION', shiftLabel: 'Annual Leave' }),
  });
  check(leaveResult === null && readTotal(leave) === 0, 'Orientee Leave selection adds zero trainer reads.');

  const uncached = harness();
  const uncachedInput = { employeeId: 'A001306', isOrientee: true, item: workItem() };
  const uncachedResult = await uncached.coordinator.load(uncachedInput);
  check(readTotal(uncached) === 2, 'Uncached workday uses exactly two direct document reads.');
  check(
    uncached.coverageIds[0] === '2026-07-29_cc',
    'Uncached workday reads only the resolved target coverage document.',
  );
  check(
    uncached.manualIds[0] === orienteeManualDocId(
      '2026-07-29',
      '2026-07-29|cc|day|OC44|a001306',
    ),
    'Manual assignment document ID matches the Dashboard orientee key contract.',
  );
  check(
    uncachedResult?.name === 'TEST TRAINER DAY' && uncachedResult.code === 'D44',
    'Automatic trainer matching returns the expected name and code.',
  );

  await uncached.coordinator.load(uncachedInput);
  check(readTotal(uncached) === 2, 'Selecting the same day twice does not repeat reads.');

  const homeCached = harness();
  const homeTrainer: HomeOrienteeTrainerSummary = {
    status: 'matched',
    name: 'HOME TRAINER',
    code: 'D44',
    expectedCode: 'D44',
  };
  homeCached.coordinator.prime(uncachedInput, homeTrainer);
  const homeResult = await homeCached.coordinator.load(uncachedInput);
  check(
    readTotal(homeCached) === 0 && homeResult?.name === 'HOME TRAINER',
    'Current day uses the Home trainer cache with zero reads.',
  );

  const freshUploadInput = {
    ...uncachedInput,
    item: workItem({ uploadKey: 'ambulatory_2026_p5_upload_2', scheduleSortTime: 2000 }),
  };
  await homeCached.coordinator.load(freshUploadInput);
  check(readTotal(homeCached) === 2, 'A newer roster upload invalidates the prior trainer cache key.');

  let releaseDelay: (() => void) | null = null;
  const delayed = new Promise<void>((resolve) => {
    releaseDelay = resolve;
  });
  const concurrent = harness({ delay: delayed });
  const concurrentCalls = Array.from({ length: 100 }, () =>
    concurrent.coordinator.load(uncachedInput));
  await Promise.resolve();
  check(readTotal(concurrent) === 2, 'One hundred concurrent selections share one two-read operation.');
  releaseDelay?.();
  await Promise.all(concurrentCalls);
  check(readTotal(concurrent) === 2, 'Single-flight completion does not schedule duplicate follow-up reads.');

  const manualProbe = buildOrienteeScheduleTrainerRequest(uncachedInput);
  assert.ok(manualProbe);
  const manualAssignment: HomeOrienteeManualAssignment = {
    id: manualProbe.manualDocumentId,
    date: '2026-07-29',
    status: 'active',
    orienteeKey: '2026-07-29|cc|day|OC44|a001306',
    orienteeEmployeeId: 'A001306',
    orienteeEmployeeIdNormalized: 'A001306',
    orienteeCode: 'OC44',
    targetArea: 'cc',
    targetShift: 'day',
    trainerEmployeeId: '0099',
    trainerEmployeeIdNormalized: '99',
    trainerName: 'MANUAL TRAINER',
    trainerShiftCode: 'D99',
  };
  const manualCoverage = coverage({
    coverageStaff: [
      ...(coverage().coverageStaff || []),
      {
        employeeId: '0099',
        employeeIdNormalized: '99',
        employeeName: 'MANUAL TRAINER',
        shiftCode: 'D99',
        shift: 'day',
        rosterType: 'cc',
        area: 'cc',
      },
    ],
  });
  const manual = harness({
    coverageById: { '2026-07-29_cc': manualCoverage },
    manualById: { [manualProbe.manualDocumentId]: manualAssignment },
  });
  const manualResult = await manual.coordinator.load(uncachedInput);
  check(
    manualResult?.status === 'manual'
      && manualResult.name === 'MANUAL TRAINER'
      && manualResult.code === 'D99',
    'Manual Assignment has priority over automatic trainer matching.',
  );
  check(readTotal(manual) === 2, 'Manual-priority resolution remains within two reads.');

  const crossAreaInput = {
    employeeId: 'A001306',
    isOrientee: true,
    item: workItem({
      date: '2026-07-30',
      shiftCode: 'ONG5',
      shiftType: 'NIGHT_SHIFT',
      targetArea: 'gc',
      targetShift: 'night',
      trainerNumber: '5',
      derivedTargetTrainerCode: 'N5',
      startTime: '19:00',
      endTime: '07:00',
    }),
  };
  const crossArea = harness({
    coverageById: {
      '2026-07-30_gc': coverage({
        id: '2026-07-30_gc',
        date: '2026-07-30',
        rosterType: 'gc',
        coverageStaff: [{
          employeeId: '0005',
          employeeIdNormalized: '5',
          employeeName: 'CROSS AREA TRAINER',
          shiftCode: 'N5',
          shift: 'night',
          rosterType: 'gc',
          area: 'gc',
        }],
      }),
    },
  });
  const crossAreaResult = await crossArea.coordinator.load(crossAreaInput);
  check(
    crossArea.coverageIds[0] === '2026-07-30_gc'
      && crossAreaResult?.name === 'CROSS AREA TRAINER',
    'Cross-area lookup uses the target schedule table.',
  );
  check(readTotal(crossArea) <= 3, 'Rare cross-area lookup stays below the strict three-read ceiling.');

  check(
    !shouldCommitOrienteeTrainerResult({
      requestId: 1,
      latestRequestId: 2,
      requestedDate: '2026-07-29',
      selectedDate: '2026-07-30',
    }),
    'A stale prior-day trainer response cannot overwrite the latest selection.',
  );
  check(
    shouldCommitOrienteeTrainerResult({
      requestId: 2,
      latestRequestId: 2,
      requestedDate: '2026-07-30',
      selectedDate: '2026-07-30',
    }),
    'The latest matching trainer response may commit.',
  );

  check(
    buildOrienteeScheduleTrainerRequest(uncachedInput)?.employeeId === 'A001306',
    'Letter-prefixed employee identity remains intact in the trainer cache key.',
  );
  check(
    !/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\b/.test(
      combinedTrainerSource,
    ),
    'All tested trainer paths have zero writes.',
  );
  check(
    !/query\s*\(\s*collection\s*\(\s*db\s*,\s*['"]orienteeManualAssignments['"]\s*\)[\s\S]*where\s*\(\s*['"]date['"]/.test(
      `${homeSource}\n${firestoreAdapterSource}`,
    ),
    'No date-wide orienteeManualAssignments query remains in the app trainer path.',
  );

  console.log(`\nOrientee Schedule Calendar smoke passed: ${assertions} assertions.`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
