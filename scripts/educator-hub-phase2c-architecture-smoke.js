"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
let count = 0;
const check = (message, assertion) => { assertion(); count += 1; console.log(`PASS: ${message}`); };
const dashboard = read("app/OperationsDashboardScreen.tsx");
const workspace = read("app/educatorHub/EducatorHubEducationWorkspace.tsx");
const trainer = read("app/educatorHub/EducationTrainerWorkspace.tsx");
const domain = read("app/educationOperations/educationTrainerDomain.ts");
const repository = read("app/educationOperations/educationTrainerRepository.ts");
const operational = read("app/educationOperations/operationalCoverageData.ts");
const event = read("app/events/eventScheduleContext.ts");

check("Dashboard no longer owns Hub workspace and contains no extracted three-day presentation residue", () => {
  assert.doesNotMatch(dashboard, /EducatorHubEducationWorkspace|educator-hub-education-grid|function EducationDayTile|function buildEducationTile|todayEducationTile|tomorrowEducationTile|upcomingEducationTile|educationSurface|educationRow|educatorHubEducationWrap|educatorHubEducationHero|educatorHubEducationInlineErrorText|educationDayTile/);
  assert.match(dashboard, /function CoverageStaffModal/);
  assert.match(dashboard, /Preceptor Matches/);
  assert.match(dashboard, /buildEducationMatchedOrienteesByStaffKey/);
});
check("Dashboard Preceptor to Orientee surfaces remain intact", () => {
  assert.match(dashboard, /Preceptor Matches/);
  assert.match(dashboard, /Select Preceptor/);
  assert.match(dashboard, /Change Preceptor/);
  assert.match(dashboard, /buildEducationMatchedOrienteesByStaffKey/);
});
check("Hub Trainer workspace delegates all matching to the Phase 2B domain", () => {
  assert.match(trainer, /buildEducationOrienteeDetailsRows/);
  assert.match(trainer, /selectAvailableEducationTrainersForOrientee/);
  assert.match(domain, /orienteeMatchesTrainer/);
});
check("Hub Trainer workspace delegates all storage to the single repository", () => {
  assert.match(trainer, /loadOrienteeManualAssignmentsForDate/);
  assert.match(trainer, /saveOrienteeManualAssignmentVerified/);
  assert.doesNotMatch(trainer, /firebase|firestore|collection\(|getDoc\(|getDocs\(|setDoc\(/i);
});
check("manual assignment repository remains the only app collection owner", () => {
  const owners = [];
  const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && /["']orienteeManualAssignments["']/.test(fs.readFileSync(file, "utf8"))) owners.push(path.relative(root, file).replace(/\\/g, "/"));
  });
  walk(path.join(root, "app"));
  assert.deepEqual(owners.sort(), ["app/educationOperations/educationTrainerRepository.ts"]);
});
check("manual assignment UX uses the authenticated server authority callable", () => {
  assert.match(repository, /httpsCallable\(cloudFunctions, 'traineeAttendanceApi'\)/);
  assert.match(repository, /save_manual_assignment/);
  assert.doesNotMatch(repository, /setDoc\(assignmentRef/);
  assert.match(repository, /educationManualAssignmentServerTimestamp/);
});
check("Hub write permissions preserve the existing operational role gate", () => assert.match(trainer, /\['owner', 'operation', 'line_manager', 'supervisor'\]\.includes\(currentRole\)/));
check("View As and Executive Showcase remain non-writing", () => {
  assert.match(trainer, /isViewAsActive\(\)/);
  assert.match(trainer, /isExecutiveShowcaseRuntimeActive\(\)/);
  assert.match(trainer, /const canManage = canManageByRole && !viewAsReadOnly && !showcaseBlocked/);
  assert.match(trainer, /const canWriteStaffEvents = canManageByRole && !viewAsReadOnly && !showcaseBlocked/);
});
check("three-day coverage keeps canonical Riyadh context and exact four-doc loader", () => {
  assert.match(workspace, /buildDashboardContext/);
  assert.match(workspace, /buildEducationCalendarContext/);
  assert.match(operational, /OPERATIONAL_COVERAGE_TYPES = \['cc', 'gc', 'admin', 'ambulatory'\] as const/);
});
check("Event and Booking impacts use one existing shared query path", () => {
  assert.match(workspace, /loadEducationEventImpactMap/);
  assert.match(event, /export async function loadEducationEventImpactMap/);
  assert.match(event, /loadConfirmedBookingLeaveImpactMap/);
  assert.doesNotMatch(workspace, /shiftEvents|loadConfirmedBookingLeaveImpactMap/);
});
check("settings read stays in the existing operational coverage data file", () => {
  assert.match(operational, /loadOperationalCoverageSettingsDocument/);
  assert.doesNotMatch(workspace, /firebase|firestore|getDoc\(|doc\(/i);
});
check("new Hub files introduce no listeners polling AppState or N plus one reads", () => assert.doesNotMatch(workspace + trainer, /onSnapshot\s*\(|setInterval\s*\(|AppState\s*\.|for\s*\([^)]*orientee[^)]*\)[\s\S]{0,180}(getDoc|getDocs|query)\s*\(/i));
check("responsive and touch contracts are explicit", () => {
  assert.match(workspace, /maxColumns=\{3\}/);
  assert.match(trainer, /screenWidth >= 560 \? 3 : 2/);
  assert.match(workspace, /width:44,height:44/);
  assert.match(trainer, /minHeight:44/);
});
check("new source contains no mojibake replacement markers", () => assert.doesNotMatch(workspace + trainer, /\u00C2|\uFFFD/));

console.log(`EDUCATOR HUB PHASE 2C ARCHITECTURE SMOKE: ${count} checks passed`);
