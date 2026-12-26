"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
let count = 0;
const check = (message, assertion) => {
  assertion();
  count += 1;
  console.log(`PASS ${message}`);
};

const dashboard = read("app/OperationsDashboardScreen.tsx");
const hub = read("app/EducatorHubScreen.tsx");
const workspace = read("app/educatorHub/EducatorHubEducationWorkspace.tsx");
const trainer = read("app/educatorHub/EducationTrainerWorkspace.tsx");
const repository = read("app/educationOperations/educationTrainerRepository.ts");
const eventContext = read("app/events/eventScheduleContext.ts");
const trainerDomain = read("app/educationOperations/educationTrainerDomain.ts");

check("Dashboard Education three-day presentation residue is fully removed while trainer operations remain", () => {
  assert.doesNotMatch(dashboard, /dashboard-education-grid|educator-hub-education-grid|export function EducatorHubEducationWorkspace|function EducationDayTile|function buildEducationTile|todayEducationTile|tomorrowEducationTile|upcomingEducationTile|educationSurface|educationRow|educatorHubEducationWrap|educatorHubEducationHero|educatorHubEducationInlineErrorText|educationDayTile/);
  assert.match(dashboard, /function CoverageStaffModal/);
  assert.match(dashboard, /Preceptor Matches/);
  assert.match(dashboard, /buildEducationMatchedOrienteesByStaffKey/);
  assert.match(trainerDomain, /export function getMatchedEducationOrienteesForMember/);
});

check("Educator Hub owns the premium standalone Education workspace", () => {
  assert.match(hub, /\.\/educatorHub\/EducatorHubEducationWorkspace/);
  assert.match(workspace, /educator-hub-education-workspace/);
  assert.match(workspace, /educator-hub-education-grid/);
  assert.doesNotMatch(hub, /OperationsDashboardScreen/);
});

check("Education workspace uses a dedicated Trainer workspace instead of Dashboard modal reuse", () => {
  assert.match(workspace, /EducationTrainerWorkspace/);
  assert.match(trainer, /educator-hub-trainer-workspace/);
  assert.doesNotMatch(workspace, /CoverageStaffModal/);
});

check("Education workspace uses authorized server snapshot with canonical coverage and sanitized Event/Booking impacts", () => {
  assert.match(workspace, /loadEducatorHubEducationCoverageSnapshot/);
  assert.doesNotMatch(workspace, /loadOperationalCoverageDocsByDates|loadEducationEventImpactMap/);
  const coverageRead = read('functions/educationCoverageRead.js');
  assert.match(coverageRead, /collection\('rosterDailyCoverage'\)/);
  assert.match(coverageRead, /collection\('shiftEvents'\)/);
  assert.match(coverageRead, /collection\('bookings'\)/);
  assert.match(eventContext, /loadConfirmedBookingLeaveImpactMap/);
  assert.match(workspace, /selectCoverageDayWithEventImpacts/);
});

check("Education workspace is identity-scoped single-flight and short-lived cached", () => {
  assert.match(workspace, /60 \* 1000/);
  assert.match(workspace, /educatorHubEducationInFlight/);
  assert.match(workspace, /cacheIdentity/);
});

check("Riyadh Education date semantics remain shared with Dashboard context", () => {
  assert.match(workspace, /buildDashboardContext/);
  assert.match(workspace, /buildEducationCalendarContext/);
  assert.match(workspace, /addIsoDateDays\(calendar\.todayDateKey, 2\)/);
});

check("Trainer management and Dashboard mutation boundaries stay unchanged", () => {
  assert.match(trainer, /\['owner', 'operation', 'line_manager', 'supervisor'\]/);
  assert.match(trainer, /const viewAsReadOnly = isViewAsActive\(\)/);
  assert.match(trainer, /const showcaseBlocked = isExecutiveShowcaseRuntimeActive\(\)/);
  assert.match(trainer, /const canManage = canManageByRole && !viewAsReadOnly && !showcaseBlocked/);
  assert.match(dashboard, /Preceptor Matches/);
});

check("Trainer-to-trainee visual relationship is preserved", () => {
  assert.match(trainer, /Preceptor: \{unavailable\?'Not on duty':row\.trainerName\}/);
  assert.match(trainer, /Target: \{row\.targetAreaLabel\} \{row\.targetShiftLabel\}/);
  assert.match(dashboard, /buildEducationMatchedOrienteesByStaffKey/);
  assert.match(trainerDomain, /export function getMatchedEducationOrienteesForMember/);
});

check("Manual trainer assignment query stays bounded and writes through verified server authority", () => {
  assert.match(repository, /where\('date', '==', date\), limit\(200\)/);
  assert.match(repository, /httpsCallable\(cloudFunctions, 'traineeAttendanceApi'\)/);
  assert.match(repository, /action: 'save_manual_assignment'/);
  assert.match(repository, /expectedRevision:/);
  assert.match(repository, /result\?\.data\?\.assignment/);
  assert.match(repository, /if \(!persisted\?\.id\)/);
});

check("Hub verifies server access before rendering direct Education workspace", () => {
  assert.match(hub, /verifyEducatorHubAccess\(\)/);
  assert.match(hub, /verifiedAccessKey !== accessIdentityKey/);
  assert.match(hub, /<EducatorHubEducationWorkspace/);
});

check("View As employee preview and Showcase boundaries remain explicit", () => {
  assert.match(hub, /session\.isViewAsActive && isViewAsEmployeePreview\(\)/);
  assert.match(hub, /isShowcaseActive === true/);
  assert.match(trainer, /isViewAsActive\(\)/);
  assert.match(trainer, /isExecutiveShowcaseRuntimeActive\(\)/);
});

check("Spot Check progressive disclosure remains present", () => {
  assert.match(hub, /activeTool/);
  assert.match(hub, /spotCheck/);
});

check("Spot Check home data still does not load from the standalone Education workspace", () => {
  assert.doesNotMatch(workspace, /loadEducatorHubHome|searchEducatorHubOrientees/);
});

check("Generated source contains no mojibake encoding marker", () => {
  assert.doesNotMatch(dashboard + hub + workspace + trainer, /\u00C2|\uFFFD/);
});

check("Premium interaction targets preserve 44pt minimums and responsive trainer grid behavior", () => {
  assert.match(workspace, /width:44,height:44/);
  assert.match(trainer, /minHeight:44/);
  assert.match(trainer, /screenWidth >= 560 \? 3 : 2/);
  assert.match(trainer, /width:'31\.5%'/);
  assert.match(trainer, /width:'48%'/);
});

console.log(`EDUCATOR HUB EDUCATION WORKSPACE v1.3.0 SMOKE: ${count} checks passed`);
