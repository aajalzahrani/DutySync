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
  console.log(`PASS: ${message}`);
};

const dashboard = read("app/OperationsDashboardScreen.tsx");
const hub = read("app/EducatorHubScreen.tsx");
const domain = read("app/educationOperations/educationTrainerDomain.ts");
const repository = read("app/educationOperations/educationTrainerRepository.ts");
const adapter = read("app/orienteeScheduleTrainerFirestore.ts");
const workspace = read("app/educatorHub/EducatorHubEducationWorkspace.tsx");
const trainer = read("app/educatorHub/EducationTrainerWorkspace.tsx");
const eventContext = read("app/events/eventScheduleContext.ts");
const operational = read("app/educationOperations/operationalCoverageData.ts");

check("trainer domain reuses canonical orientee matcher and target resolver", () => {
  assert.match(domain, /orienteeMatchesTrainer/);
  assert.match(domain, /resolveOrienteeTargetContext/);
});

check("shared trainer domain is pure and owns Dashboard trainer projections", () => {
  assert.match(domain, /buildEducationOrienteeDetailsRows/);
  assert.doesNotMatch(domain, /firebase|firestore|onSnapshot|setDoc|getDocs/);
});

check("Dashboard delegates trainer domain without retaining duplicate implementations", () => {
  assert.match(dashboard, /const getTrainerPoolForTile = getEducationTrainerPoolForTile/);
  assert.match(dashboard, /const buildOrienteeDetailsRows = buildEducationOrienteeDetailsRows/);
});

check("Dashboard tile shift resolver delegates to the shared domain without semantic drift", () => {
  assert.match(dashboard, /const getTileDefaultShift = getEducationTileDefaultShift/);
});

check("manual assignment Firestore ownership is a single app repository", () => {
  const owners = [];
  const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(target);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && /["']orienteeManualAssignments["']/.test(fs.readFileSync(target, "utf8"))) {
      owners.push(path.relative(root, target).replace(/\\/g, "/"));
    }
  });
  walk(path.join(root, "app"));
  assert.deepEqual(owners.sort(), ["app/educationOperations/educationTrainerRepository.ts"]);
});

check("date-wide manual assignment query remains exactly bounded at 200", () => {
  assert.match(repository, /query\(collection\(db, 'orienteeManualAssignments'\), where\('date', '==', date\), limit\(200\)\)/);
  assert.match(repository, /if \(!tile \|\| snap\.size < 200\) return assignments/);
});

check("saturation fallback remains deterministic direct-document recovery only", () => {
  assert.match(repository, /expectedDocs\.map\(\(item\) => getDoc\(doc\(db, 'orienteeManualAssignments', item\.docId\)\)\)/);
});

check("manual assignment save uses verified server authority and mandatory read-back", () => {
  assert.match(repository, /httpsCallable\(cloudFunctions, 'traineeAttendanceApi'\)/);
  assert.match(repository, /action: 'save_manual_assignment'/);
  assert.match(repository, /result\?\.data\?\.assignment/);
  assert.match(repository, /if \(!persisted\?\.id\)/);
  assert.doesNotMatch(repository, /setDoc\(/);
  assert.match(trainer, /saveOrienteeManualAssignmentVerified\(docId, assignment\)/);
});

check("Calendar and Home exact-document behavior remains cache-first through repository delegation", () => {
  assert.match(adapter, /readEducationTrainerManualAssignmentDocument/);
  assert.ok(repository.indexOf("getDocFromCache(reference)") < repository.indexOf("getDoc(reference)"));
});

check("Phase 2B and Phase 2C modules add no listener polling or AppState polling", () => {
  assert.doesNotMatch(domain + repository + workspace + trainer, /onSnapshot\s*\(|setInterval\s*\(|AppState\s*\./);
});

check("Dashboard Preceptor-to-Orientee operational surfaces remain present", () => {
  assert.match(dashboard, /Preceptor Matches/);
  assert.match(dashboard, /Select Preceptor/);
  assert.match(dashboard, /Change Preceptor/);
  assert.match(dashboard, /buildEducationMatchedOrienteesByStaffKey/);
  assert.match(domain, /getMatchedEducationOrienteesForMember/);
});

check("Education three-day cards remain absent from Dashboard presentation", () => {
  assert.doesNotMatch(dashboard, /dashboard-education-grid/);
  assert.doesNotMatch(dashboard, /educator-hub-education-grid/);
  assert.match(workspace, /educator-hub-education-grid/);
});

check("Hub to Dashboard workspace dependency is removed in Phase 2C", () => {
  assert.doesNotMatch(hub, /OperationsDashboardScreen/);
  assert.match(hub, /educatorHub\/EducatorHubEducationWorkspace/);
});

check("Phase 2A operational coverage and existing Event Booking paths remain reused", () => {
  assert.match(operational, /loadOperationalCoverageDocsByDates/);
  assert.match(eventContext, /loadEducationEventImpactMap/);
  assert.match(eventContext, /loadConfirmedBookingLeaveImpactMap/);
  assert.match(workspace, /selectCoverageDayWithEventImpacts/);
});

check("new files contain no mojibake replacement markers", () => {
  assert.doesNotMatch(domain + repository + workspace + trainer, /\u00C2|\uFFFD/);
});

console.log(`EDUCATOR HUB PHASE 2B ARCHITECTURE SMOKE: ${count} checks passed`);
