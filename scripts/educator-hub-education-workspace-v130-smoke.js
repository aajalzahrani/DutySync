'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8').replace(/^\uFEFF/, '');
const dashboard = read('app/OperationsDashboardScreen.tsx');
const hub = read('app/EducatorHubScreen.tsx');
const service = read('app/educatorHub/educatorHubService.ts');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}
function count(source, pattern) {
  return (source.match(pattern) || []).length;
}

check('Dashboard Education visual block is removed without deleting its operational helpers', () => {
  assert.doesNotMatch(dashboard, /testID=["']dashboard-education-grid["']/);
  assert.match(dashboard, /function buildEducationTile\(/);
  assert.match(dashboard, /function EducationDayTile\(/);
  assert.match(dashboard, /const todayEducationTile = buildEducationTile\(/);
  assert.match(dashboard, /const tomorrowEducationTile = buildEducationTile\(/);
  assert.match(dashboard, /const upcomingEducationTile = buildEducationTile\(/);
});

check('Educator Hub owns the premium shared Education workspace', () => {
  assert.match(dashboard, /export function EducatorHubEducationWorkspace\(/);
  assert.match(dashboard, /testID=["']educator-hub-education-workspace["']/);
  assert.match(dashboard, /testID=["']educator-hub-education-grid["']/);
  assert.match(hub, /import \{ EducatorHubEducationWorkspace \} from '\.\/OperationsDashboardScreen'/);
  assert.match(hub, /<EducatorHubEducationWorkspace/);
});

check('Education workspace reuses the exact existing CoverageStaffModal implementation', () => {
  assert.equal(count(dashboard, /function CoverageStaffModal\(\{/g), 1);
  const workspaceStart = dashboard.indexOf('export function EducatorHubEducationWorkspace');
  const modalStart = dashboard.indexOf('function CoverageStaffModal({', workspaceStart);
  assert.ok(workspaceStart >= 0 && modalStart > workspaceStart);
  const workspace = dashboard.slice(workspaceStart, modalStart);
  assert.match(workspace, /<CoverageStaffModal/);
});

check('Education workspace reuses canonical Dashboard coverage plus existing Event and Booking impact paths', () => {
  const workspaceStart = dashboard.indexOf('async function loadEducatorHubEducationWorkspaceData');
  const workspaceEnd = dashboard.indexOf('function CoverageStaffModal({', workspaceStart);
  const workspace = dashboard.slice(workspaceStart, workspaceEnd);
  assert.match(workspace, /loadCoverageDocsByDates\(dates\)/);
  assert.match(workspace, /selectDashboardRosterCoverage\([\s\S]*dashboardContext,[\s\S]*docsByDate,[\s\S]*dates,[\s\S]*\)\.weeklyCoverage/);
  assert.match(workspace, /loadShiftEventImpactMapByQuery\(dates\)/);
  assert.match(workspace, /loadConfirmedBookingLeaveImpactMap\(dates\)/);
  assert.match(workspace, /getDoc\(doc\(db, 'settings', 'coverage'\)\)/);
  assert.match(workspace, /applyEventImpactsToCoverageDay/);
  assert.doesNotMatch(workspace, /buildCoverageDay\s*\(/);
  assert.doesNotMatch(workspace, /onSnapshot\s*\(/);
  assert.doesNotMatch(workspace, /setInterval\s*\(/);
  assert.doesNotMatch(workspace, /setTimeout\s*\(/);
  assert.doesNotMatch(workspace, /collection\(db, 'rosterDailyCoverage'\)/);
});

check('Education workspace is identity-scoped, single-flight and short-lived cached', () => {
  assert.match(dashboard, /EDUCATOR_HUB_EDUCATION_CACHE_MS = 60 \* 1000/);
  assert.match(dashboard, /educatorHubEducationCacheKey\(cacheIdentity, educationCalendarContext\.todayDateKey\)/);
  assert.match(dashboard, /educatorHubEducationInFlight\?\.key === key/);
  assert.match(dashboard, /loadedIdentity === cacheIdentity/);
});

check('Riyadh Education date semantics remain shared with Dashboard context', () => {
  assert.match(dashboard, /buildDashboardContext\(\{/);
  assert.match(dashboard, /buildEducationCalendarContext\(dashboardContext\.educationCalendarDateKey\)/);
  assert.match(dashboard, /addIsoDateDays\(educationCalendarContext\.todayDateKey, 2\)/);
});

check('Trainer management and Dashboard mutation boundaries stay unchanged', () => {
  assert.match(dashboard, /const canAdjust = false;/);
  assert.match(dashboard, /const canManageOrientees = \['owner', 'operation', 'line_manager', 'supervisor'\]\.includes\(currentRole\)/);
  assert.match(dashboard, /View As is read-only\. Exit preview mode before assigning a trainer\./);
  assert.match(dashboard, /Trainer assignment is unavailable while Executive Showcase is active\./);
});

check('Trainer-to-trainee visual relationship is preserved', () => {
  assert.match(dashboard, /getMatchedOrienteesForMember/);
  assert.match(dashboard, /memberOrientees\.length === 1 \? 'Trainee' : `Trainees/);
  assert.match(dashboard, /orienteeBadgeNames/);
  assert.match(dashboard, /Trainer Matches/);
  assert.match(dashboard, /Select Trainer/);
  assert.match(dashboard, /Change Trainer/);
});

check('Manual trainer assignment query and verified read-back stay exactly bounded', () => {
  assert.equal(count(dashboard, /collection\(db, 'orienteeManualAssignments'\)/g), 1);
  assert.match(dashboard, /where\('date', '==', date\), limit\(200\)/);
  assert.match(dashboard, /getDoc\(doc\(db, 'orienteeManualAssignments', item\.docId\)\)/);
  assert.match(dashboard, /trainer-assignment\/readback-missing/);
});

check('Hub verifies server access before rendering direct Education workspace', () => {
  const verify = hub.indexOf('verifyEducatorHubAccess()');
  const render = hub.indexOf('<EducatorHubEducationWorkspace');
  assert.ok(verify >= 0 && render > verify);
  assert.match(hub, /verifiedAccessKey !== accessIdentityKey/);
  assert.match(hub, /No Education workspace data was opened/);
});

check('View As employee preview and Showcase boundaries remain explicit', () => {
  assert.match(hub, /session\.isViewAsActive && !viewAsPreview/);
  assert.match(hub, /\(session as any\)\.isShowcaseActive === true/);
  assert.doesNotMatch(hub, /from ['"]firebase\/firestore['"]/);
});

check('Spot Check is a progressive-disclosure tool and keeps all existing workflows', () => {
  assert.match(hub, /activeTool === 'landing'/);
  assert.match(hub, /activeTool !== 'spotCheck'/);
  assert.match(hub, /testID=["']educator-hub-spot-check-tool["']/);
  assert.match(hub, /title="On Duty Today"/);
  assert.match(hub, /title="Recent trainees"/);
  assert.match(hub, /Find trainee/);
  assert.match(hub, /resolveOnDutyTrainee/);
  assert.match(hub, /navigation\.navigate\('EducatorSpotCheck'/);
});

check('Spot Check home data remains cached and does not load on Hub landing', () => {
  assert.match(service, /EDUCATOR_HUB_HOME_CACHE_MS = 60 \* 1000/);
  assert.match(service, /educatorHomeInFlight/);
  assert.match(hub, /activeTool !== 'spotCheck'/);
  assert.match(hub, /loadEducatorHubHome\(homeCacheIdentity\)/);
});

check('Generated Dashboard and Hub source contain no mojibake encoding marker', () => {
  assert.doesNotMatch(dashboard, /\u00C2/);
  assert.doesNotMatch(hub, /\u00C2/);
  assert.doesNotMatch(dashboard, /\uFFFD/);
  assert.doesNotMatch(hub, /\uFFFD/);
});

check('Premium interaction targets preserve 44pt minimums and responsive grid behavior', () => {
  assert.match(dashboard, /educatorHubEducationRefresh: \{ width: 44, height: 44/);
  assert.match(dashboard, /educatorHubEducationRetry: \{ minHeight: 44/);
  assert.match(dashboard, /minItemWidth=\{86\}[\s\S]*maxColumns=\{3\}/);
  assert.match(hub, /spotToolCard: \{ minHeight: 126/);
  assert.match(hub, /toolBack: \{ minHeight: 52/);
  assert.match(hub, /accessRetry: \{ minHeight: 44/);
});

console.log(`EDUCATOR HUB EDUCATION WORKSPACE v1.3.0 SMOKE: ${passed} checks passed`);