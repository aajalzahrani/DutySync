import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildEducationOrienteeDetailsRows,
  buildEducationSummativeOnDutyOptions,
} from '../app/educationOperations/educationTrainerDomain';
import {
  calculateSummativeScore,
  SUMMATIVE_PERFORMANCE_RATINGS,
  SUMMATIVE_RATINGS,
} from '../app/educatorHub/summativeTemplateV1';
import type {
  OnDutyStaffMember,
  OrienteeStaffMember,
  SelectedCoverageTile,
} from '../app/dashboard/coverage/coverageTypes';

const root = path.resolve(process.cwd());
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const backendMatching = require(path.join(root, 'functions', 'orienteeMatching.js'));
const summativeBackend = require(path.join(root, 'functions', 'educatorSummative.js'));
const summativeTemplateBackend = require(path.join(root, 'functions', 'educatorSummativeTemplateV1.js'));

let passed = 0;
function check(name: string, assertion: () => void) {
  assertion();
  passed += 1;
  console.log(`PASS ${name}`);
}

const date = '2026-09-02';
const orientees: OrienteeStaffMember[] = ['A264446', 'A264440'].map((employeeId) => ({
  employeeId,
  employeeIdNormalized: employeeId,
  employeeName: `Fixture ${employeeId}`,
  orienteeCode: 'OC40',
  shiftCode: 'OC40',
  sourceRosterType: 'ambulatory',
  sourceShift: 'day',
  targetArea: 'cc',
  targetShift: 'day',
  trainerNumber: '40',
  derivedTargetTrainerCode: 'D40',
  targetResolutionType: 'numeric_trainer',
  date,
}));

function trainer(employeeId: string, shiftCode: string, rosterType = 'cc', shift = 'day'): OnDutyStaffMember {
  return {
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: `Trainer ${employeeId}`,
    rosterType,
    area: rosterType,
    category: rosterType,
    shift,
    shiftCode,
    date,
  };
}

function tile(trainers: OnDutyStaffMember[]): SelectedCoverageTile {
  return {
    title: 'Today 9D', area: 'educator9d', shift: 'day', value: 2, ideal: 0, date,
    staff: [], allShiftStaff: trainers, orienteeStaff: orientees,
    coverageDay: {
      date, activeShift: 'day', dayShift: 0, nightShift: 0, ccDay: 0, ccNight: 0,
      gcDay: 0, gcNight: 0, erDay: 0, erNight: 0, activePftClinic: 0,
      activePrClinic: 0, activeBronchoscopyClinic: 0, activeAmbulatoryClinic: 0,
      racdCoordinator: 0, educator9D: 2, ccStaff: 0, gcStaff: 0, erStaff: 0,
      onDutyStaffDay: trainers, onDutyStaffNight: [], coverageStaff: trainers, orienteeStaff: orientees,
    },
  };
}

function backendCoverage(trainers: OnDutyStaffMember[]) {
  return [
    { id: `${date}_ambulatory`, date, rosterType: 'ambulatory', orienteeStaff: orientees },
    { id: `${date}_cc`, date, rosterType: 'cc', onDutyStaffDay: trainers, coverageStaff: trainers },
  ];
}

check('OC40 resolves to CC Day D40 for both production regression identities', () => {
  for (const orientee of orientees) {
    const context = backendMatching.resolveTargetContext(orientee, date, 'day', 'education');
    assert.equal(context.targetArea, 'cc');
    assert.equal(context.targetShift, 'day');
    assert.equal(context.derivedTargetTrainerCode, 'D40');
  }
});

check('D40 absent stays unmatched with no nearby-code substitution in client and backend', () => {
  const trainers = [trainer('T39', 'D39'), trainer('T36', 'D36'), trainer('T29', 'D29')];
  const rows = buildEducationOrienteeDetailsRows(tile(trainers));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.status === 'unmatched' && row.trainerCode === 'D40' && row.trainerName === 'Not assigned'));
  const result = backendMatching.evaluateEducationMatches({ coverageDocs: backendCoverage(trainers), date, selectedShift: 'day' });
  assert.equal(result.matched, 0);
  assert.equal(result.unmatched, 2);
  assert.ok(result.rows.every((row: any) => !row.trainer && row.context.derivedTargetTrainerCode === 'D40'));
});

check('exactly one canonical CC Day D40 auto-matches in client and backend', () => {
  const trainers = [trainer('T40', 'D40')];
  const rows = buildEducationOrienteeDetailsRows(tile(trainers));
  assert.ok(rows.every((row) => row.status === 'matched' && row.trainerEmployeeId === 'T40'));
  const result = backendMatching.evaluateEducationMatches({ coverageDocs: backendCoverage(trainers), date, selectedShift: 'day' });
  assert.equal(result.matched, 2);
  assert.ok(result.rows.every((row: any) => row.trainer?.employeeId === 'T40'));
});

check('wrong-area D40 and wrong-shift D40 never match', () => {
  for (const trainers of [[trainer('GC40', 'D40', 'gc', 'day')], [trainer('CC40N', 'D40', 'cc', 'night')]]) {
    assert.ok(buildEducationOrienteeDetailsRows(tile(trainers)).every((row) => row.status === 'unmatched'));
    assert.equal(backendMatching.evaluateEducationMatches({ coverageDocs: backendCoverage(trainers), date, selectedShift: 'day' }).matched, 0);
  }
});

check('ambiguous duplicate canonical D40 identities fail closed', () => {
  const trainers = [trainer('T40A', 'D40'), trainer('T40B', 'D40')];
  assert.ok(buildEducationOrienteeDetailsRows(tile(trainers)).every((row) => row.status === 'unmatched'));
  assert.equal(backendMatching.evaluateEducationMatches({ coverageDocs: backendCoverage(trainers), date, selectedShift: 'day' }).matched, 0);
});

check('New Summative on-duty projection reuses loaded coverage and preserves unavailable D40 context', () => {
  const options = buildEducationSummativeOnDutyOptions(tile([trainer('T39', 'D39')]));
  assert.deepEqual(options.map((item) => item.rosterIdentity).sort(), ['A264440', 'A264446']);
  assert.ok(options.every((item) => item.dutyContext.expectedTrainerCode === 'D40'));
  assert.ok(options.every((item) => item.dutyContext.preceptorEmployeeId === '' && item.dutyContext.trainerMatchStatus === 'unmatched'));
});

check('five performance ratings are separate from N/A and N/A is excluded from scoring', () => {
  assert.deepEqual(SUMMATIVE_PERFORMANCE_RATINGS, ['excellent', 'above_average', 'average', 'below_average', 'unacceptable']);
  assert.deepEqual(SUMMATIVE_RATINGS, [...SUMMATIVE_PERFORMANCE_RATINGS, 'not_applicable']);
  const responses = Object.fromEntries(summativeTemplateBackend.CRITERIA.map((id: string, index: number) => [id, index === 0 ? 'not_applicable' : 'excellent']));
  const score = calculateSummativeScore(responses);
  assert.equal(score.ratedCount, 16);
  assert.equal(score.percentageScore, 100);
});

check('low ratings require trimmed comments and server enforces the 200-character maximum', () => {
  const criterion = summativeTemplateBackend.CRITERIA[0];
  assert.throws(() => summativeBackend.validateCriterionComments({}, { [criterion]: 'below_average' }), /Comment is required/);
  assert.throws(() => summativeBackend.validateCriterionComments({ [criterion]: 'x'.repeat(201) }, { [criterion]: 'unacceptable' }), /cannot exceed 200/);
  assert.equal(summativeBackend.validateCriterionComments({ [criterion]: 'x'.repeat(200) }, { [criterion]: 'below_average' })[criterion].length, 200);
});

check('0-100 scoring and legacy 1-5 compatibility remain exact', () => {
  assert.equal(summativeBackend.percentageFromLegacy({ totalPoints: 24, ratedCount: 5 }), 96);
  assert.equal(summativeBackend.percentageFromLegacy({ averageScore: 3 }), 60);
  assert.equal(summativeBackend.percentageFromLegacy({ averageScore: 5 }), 100);
});

check('orientee DTO recursively strips every numeric performance analytics field', () => {
  const sanitized = summativeBackend.sanitizeOrienteeDto({
    id: 'evaluation', status: 'finalized', responses: { a: 'average' },
    score: { totalPoints: 3, ratedCount: 1, averageScore: 3, sections: { a: { totalPoints: 3 } } },
    percentageScore: 60, latestScore: 4, previousScorePercent: 70, ranking: 1,
    nested: { cohortAverage: 4.2, safeText: 'preserved' },
  });
  const serialized = JSON.stringify(sanitized);
  for (const field of ['score', 'percentageScore', 'latestScore', 'previousScorePercent', 'ranking', 'cohortAverage', 'totalPoints', 'ratedCount']) {
    assert.ok(!serialized.includes(`"${field}"`), field);
  }
  assert.equal(sanitized.nested.safeText, 'preserved');
});

const formSource = read('app/EducatorSummativeScreen.tsx');
const serviceSource = read('app/educatorHub/educatorHubService.ts');
const hubSource = read('app/EducatorHubScreen.tsx');
const backendSource = read('functions/educatorSummative.js');
const spotBackendSource = read('functions/educatorHub.js');

check('Level begins unselected while revisions preserve the stored level', () => {
  assert.match(formSource, /useState<SummativeLevel \| ''>\(''\)/);
  assert.match(formSource, /setLevel\(\(item\.level as SummativeLevel\) \|\| ''\)/);
});

check('N/A is an independent reversible control and rating choices meet 44-point targets', () => {
  assert.match(formSource, /notApplicable \? undefined : 'not_applicable'/);
  assert.match(formSource, /disabled=\{notApplicable\}/);
  assert.match(formSource, /ratingChoice:\s*\{[^}]*minHeight:\s*(?:4[4-9]|[5-9]\d)/);
  assert.match(formSource, /naToggle:\s*\{[^}]*minHeight:\s*44/);
});

check('Hub cache is identity/date scoped, cache-first, single-flight and stale-while-revalidate', () => {
  assert.match(serviceSource, /educatorHomeCache\?\.key === key/);
  assert.match(serviceSource, /educatorHomeInFlight\?\.key === key/);
  assert.match(hubSource, /educatorHomeContextKey = `\$\{homeCacheIdentity\}:\$\{todayDateKey\}`/);
  assert.match(hubSource, /const cached = peekEducatorHubHomeCache\(educatorHomeContextKey\)/);
  assert.match(hubSource, /setLoading\(!cached\)/);
  assert.match(hubSource, /cached\?\.stale === true/);
});

check('Summative mount and focus reads share one in-flight callable without weakening later refreshes', () => {
  const summativeService = read('app/educatorHub/summativeService.ts');
  assert.match(summativeService, /summativeReadInFlight = new Map/);
  assert.match(summativeService, /loadSummativeCenter\(\).*callSummativeRead<SummativeCenterData>\('center', 'center'\)/);
  assert.match(summativeService, /loadSummativeDashboard\(\).*callSummativeRead<SummativeDashboardData>\('dashboard', 'dashboard'\)/);
  assert.match(summativeService, /summativeReadInFlight\.delete\(key\)/);
});

check('normal Summative path receives and projects already-loaded Today coverage', () => {
  assert.match(hubSource, /setTodayCoverageTile/);
  assert.match(hubSource, /todayCoverageTile/);
  assert.match(formSource, /buildEducationSummativeOnDutyOptions\(todayCoverageTile\)/);
});

check('Spot Check storage is independent from Educational Activities', () => {
  assert.match(spotBackendSource, /HUB_ROOT_COLLECTION = 'educatorHub'/);
  assert.match(spotBackendSource, /HUB_ROOT_DOCUMENT = 'spotChecks'/);
  assert.doesNotMatch(spotBackendSource, /db\.collection\('educationalActivities'\)/);
});

check('dashboard summaries are workflow-first with finalized performance joined secondarily', () => {
  assert.match(backendSource, /latestEvaluationUpdatedAtMs/);
  assert.match(backendSource, /totalEvaluations > 0/);
  assert.match(backendSource, /performanceByKey/);
  assert.match(backendSource, /latestScorePercent/);
  assert.match(backendSource, /previousScorePercent/);
});

check('revision snapshots preserve prior comments, responses, notes and recommendations', () => {
  for (const field of ['previousResponses', 'previousCriterionComments', 'previousEducatorNoteAssignment', 'previousPreceptorRecommendations', 'previousPrecepteeRecommendations']) {
    assert.ok(backendSource.includes(field), field);
  }
  assert.match(backendSource, /hasOwnProperty\.call\(payload \|\| \{\}, 'preceptorRecommendations'\)/);
  assert.match(backendSource, /hasOwnProperty\.call\(payload \|\| \{\}, 'precepteeRecommendations'\)/);
  assert.match(read('app/educatorHub/SummativeUI.tsx'), /Previous Versions/);
});

check('backend requires a validated preceptor and never trusts a client score', () => {
  assert.match(backendSource, /if \(!preceptor\) throw new HttpsError\('invalid-argument', 'Select a valid preceptor/);
  assert.match(backendSource, /const score = calculateScore\(responses\)/);
  assert.doesNotMatch(backendSource, /score\s*=\s*payload\?\./);
});

check('trainee notifications use the central pipeline and contain no numeric performance payload', () => {
  assert.match(backendSource, /require\('\.\/notificationReliability'\)/);
  const notifyBody = backendSource.slice(backendSource.indexOf('async function notifySummative'), backendSource.indexOf('function createEducatorSummativeHandler'));
  assert.doesNotMatch(notifyBody, /averageScore|percentageScore|ratedCount|totalPoints/);
});

check('changed production surfaces add no listeners, polling or AppState refresh loops', () => {
  const changedProduction = [
    'app/EducatorHubScreen.tsx', 'app/EducatorSummativeScreen.tsx',
    'app/educationOperations/educationTrainerDomain.ts', 'app/educatorHub/educatorHubService.ts',
    'functions/educatorHub.js', 'functions/educatorSummative.js', 'functions/orienteeMatching.js',
  ].map(read).join('\n');
  for (const marker of ['onSnapshot(', 'setInterval(', 'AppState.addEventListener']) assert.ok(!changedProduction.includes(marker), marker);
});

console.log(`EDUCATOR HUB v1.2 FINAL SMOKE: ${passed} checks passed`);
