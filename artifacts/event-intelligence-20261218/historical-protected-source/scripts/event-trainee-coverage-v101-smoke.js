"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  candidateRows,
  eventNeedsTraineeCoverage,
  nextCoverageState,
  resolveEventCoverageRelationship,
} = require(path.join(__dirname, "..", "functions", "eventTraineeCoverage"));

const canonical = (value) => String(value || "").trim().replace(/^0+/, "") || String(value || "").trim();
const trainer = (employeeId, shiftCode, area) => ({ employeeId, employeeIdNormalized: employeeId, employeeName: `Trainer ${employeeId}`, shiftCode, rosterType: area, area });
const relationship = {
  orienteeKey: "trainee-101",
  traineeEmployeeId: "101",
  trainerEmployeeId: "A",
  trainer: trainer("A", "D12", "cc"),
  manual: true,
  status: "manual",
  entry: { employeeId: "101", employeeName: "Trainee 101", trainerCode: "D12" },
  context: { date: "2026-09-20", targetShift: "day", targetArea: "cc" },
};

assert.equal(eventNeedsTraineeCoverage("annual_leave"), true);
assert.equal(eventNeedsTraineeCoverage("code_change"), true);
assert.equal(eventNeedsTraineeCoverage("early_leave"), true);
assert.equal(eventNeedsTraineeCoverage("late_coming"), true);
assert.equal(eventNeedsTraineeCoverage("overtime"), false);
assert.equal(eventNeedsTraineeCoverage("time_owing"), false);
console.log("PASS coverage-required Event policy");

const stateAB = {
  revision: 1,
  layers: [{ sourceEventId: "EV-A", displacedTrainerEmployeeId: "A", replacementTrainerEmployeeId: "B", targetShift: "day", targetArea: "cc" }],
};
let result = resolveEventCoverageRelationship({ relationship, state: stateAB, trainerPool: [trainer("B", "D12", "cc")], canonicalEmployeeId: canonical });
assert.equal(result.trainerEmployeeId, "B");
assert.equal(result.status, "event_coverage");
console.log("PASS A -> B temporary coverage");

const stateABC = {
  revision: 2,
  layers: [
    { sourceEventId: "EV-A", displacedTrainerEmployeeId: "A", replacementTrainerEmployeeId: "B", targetShift: "day", targetArea: "cc" },
    { sourceEventId: "EV-B", displacedTrainerEmployeeId: "B", replacementTrainerEmployeeId: "C", targetShift: "day", targetArea: "cc" },
  ],
};
result = resolveEventCoverageRelationship({ relationship, state: stateABC, trainerPool: [trainer("C", "D12", "cc")], canonicalEmployeeId: canonical });
assert.equal(result.trainerEmployeeId, "C");
assert.deepEqual(result.eventCoverageChain.map((item) => item.sourceEventId), ["EV-A", "EV-B"]);
console.log("PASS nested A -> B -> C coverage when A and B are unavailable");

result = resolveEventCoverageRelationship({ relationship, state: stateABC, trainerPool: [trainer("A", "D12", "cc"), trainer("B", "D12", "cc")], canonicalEmployeeId: canonical, excludeEventId: "EV-A" });
assert.equal(result.trainerEmployeeId, "A");
assert.equal(result.eventCoverageApplied, false);
console.log("PASS amendment preview excludes its own existing layer");

const conflicting = {
  revision: 3,
  layers: [
    { sourceEventId: "EV-A1", displacedTrainerEmployeeId: "A", replacementTrainerEmployeeId: "B", targetShift: "day" },
    { sourceEventId: "EV-A2", displacedTrainerEmployeeId: "A", replacementTrainerEmployeeId: "C", targetShift: "day" },
  ],
};
result = resolveEventCoverageRelationship({ relationship, state: conflicting, trainerPool: [trainer("B", "D12", "cc"), trainer("C", "D12", "cc")], canonicalEmployeeId: canonical });
assert.equal(result.status, "TRAINER_REASSIGNMENT_REQUIRED");
assert.equal(result.trainerEmployeeId, "");
console.log("PASS conflicting trainer coverage fails closed");

const pool = [
  trainer("A", "D12", "cc"),
  trainer("101", "D12", "cc"),
  trainer("B", "D12", "cc"),
  trainer("C", "D12", "gc"),
];
const candidates = candidateRows({ relationship, trainerPool: pool, canonicalEmployeeId: canonical, excludedEmployeeId: "A" });
assert.deepEqual(candidates.map((item) => item.employeeId), ["B", "C"]);
assert.equal(candidates[0].sameArea, true);
console.log("PASS candidate list excludes affected trainer and trainee, preserves same-shift options");

const firstState = nextCoverageState({
  existingState: null,
  date: "2026-09-20",
  relationship,
  eventId: "EV-A",
  layer: { sourceEventId: "EV-A", displacedTrainerEmployeeId: "A", replacementTrainerEmployeeId: "B" },
  actor: { employeeId: "9000", name: "Operation" },
  serverTimestamp: "SERVER_TIME",
});
assert.equal(firstState.layers.length, 1);
const nestedState = nextCoverageState({
  existingState: firstState,
  date: "2026-09-20",
  relationship,
  eventId: "EV-B",
  layer: { sourceEventId: "EV-B", displacedTrainerEmployeeId: "B", replacementTrainerEmployeeId: "C" },
  actor: { employeeId: "9000", name: "Operation" },
  serverTimestamp: "SERVER_TIME",
});
assert.equal(nestedState.layers.length, 2);
const afterAEnds = nextCoverageState({
  existingState: nestedState,
  date: "2026-09-20",
  relationship,
  eventId: "EV-A",
  layer: null,
  removeOnly: true,
  actor: { employeeId: "9000", name: "Operation" },
  serverTimestamp: "SERVER_TIME",
});
assert.deepEqual(afterAEnds.layers.map((item) => item.sourceEventId), ["EV-B"]);
console.log("PASS Event-owned layers add/remove independently");

const root = path.join(__dirname, "..");
const eventsUi = fs.readFileSync(path.join(root, "app", "EventsScreen.tsx"), "utf8");
const attendance = fs.readFileSync(path.join(root, "functions", "traineeAttendance.js"), "utf8");
const mutation = fs.readFileSync(path.join(root, "functions", "shiftEventMutation.js"), "utf8");
const coverageModule = fs.readFileSync(path.join(root, "functions", "eventTraineeCoverage.js"), "utf8");
const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");
assert(eventsUi.includes("Keep training covered"));
assert(eventsUi.includes("Use for all"));
assert(eventsUi.includes("BEST MATCH"));
assert(eventsUi.includes("previewOperationalTraineeCoverage"));
assert(eventsUi.includes("if (step < 3)"));
assert(eventsUi.includes("if (step !== 3) return;"));
assert(attendance.includes('where("date", "==", dateKey).limit(EVENT_TRAINER_COVERAGE_LIMIT + 1)'));
assert(attendance.includes('lock?.traineeCoverageUnavailable === true'));
assert(mutation.includes('traineeCoverageUnavailable: state.relevant.some((event) => eventNeedsTraineeCoverage(event?.eventType))'));
assert(!attendance.includes("Promise.all(baseRelationships.map((relationship) => db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION)"));
assert(mutation.includes('action === "trainer_coverage_preview"'));
assert(mutation.includes("traineeCoveragePlan"));
assert(!coverageModule.includes("sendPush"));
assert(!coverageModule.includes("notifications"));
assert(rules.includes("match /traineeEventTrainerCoverage/{document=**}"));
if (!rules.includes("collectionId != 'traineeEventTrainerCoverage'")) {
  // The reviewed whitelist Rules have no broad collectionId wildcard at all.
  // Exact composition proof prevents this alternative from accepting new grants.
  require('./helpers/r3-rules-consistency-review.cjs')(
    Buffer.from(rules), fs.readFileSync(path.join(root, 'security/firestore.final-closure-candidate.rules')),
  );
  assert.match(rules,/match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
}
console.log("PASS polished UX + step-scoped preview + reviewed coverage notification pipeline + bounded server-only authority");

const indexSource = fs.readFileSync(path.join(root, "functions", "index.js"), "utf8");
const reviewedIndexesBytes = fs.readFileSync(path.join(root, "firestore.indexes.json"));
const indexes = JSON.parse(reviewedIndexesBytes.toString("utf8"));
const contract = JSON.parse(fs.readFileSync(path.join(root, "scripts", "firebase-production-release-gate.contract.json"), "utf8"));
const functions = contract.expectedFunctions || [];
const reviewed = require('./helpers/r3-function-inventory.cjs')(require('./helpers/v7-release-compat.cjs').historicalContract(contract));
assert.equal(reviewed.preserved155.length,155);
assert.equal(reviewed.educationReads.length,1);
assert.equal(reviewed.total-reviewed.dashboard.length,156,'All prior Functions remain; exact R3 Dashboard additions are independently pinned by inventory review');
assert.equal(reviewed.original.length,149);
assert.equal(reviewed.history.length,1);
assert.equal(reviewed.added.length,1);
assert.equal(reviewed.deferred.length,5);
assert.equal(reviewed.coverageSaves.length,1);
assert.deepEqual(reviewed.management.map(x=>x.name).sort(),[
  'getManpowerFeatureAvailability','manpowerOfficialCalendarApi','mutateManpowerVacationBooking',
]);
assert.deepEqual(contract.stagedRelease.newFunctions.slice().sort(),reviewed.added.map(x=>x.name).sort());
assert.deepEqual(contract.stagedRelease.approvedEndpoints,['getMyNotificationHistory']);
assert.equal(contract.stagedRelease.productionRulesApproved,false);
assert.equal(contract.stagedRelease.productionOtaApproved,false);
assert.equal(contract.stagedRelease.manpowerTriggersApproved,false);
assert((contract.expectedFunctions || []).some((item) => item.name === "technicalSupportApi" && item.version === "v2" && item.trigger === "callable" && item.runtime === "nodejs22"));
assert((contract.expectedFunctions || []).some((item) => item.name === "processTraineeAttendanceAutoCheckoutTask" && item.version === "v1" && item.trigger === "taskQueue" && item.runtime === "nodejs22"));
const preserved47 = require('./helpers/v7-release-compat.cjs').historicalIndexes(reviewedIndexesBytes);
require('./helpers/index-evolution-contract.cjs')(JSON.parse(preserved47.toString('utf8')));
assert.equal(indexes.indexes.length, 52, 'original 47 + three v5 Events indexes + two SHA-proven B137 search indexes');
assert.equal(JSON.parse(require('./helpers/v7-release-compat.cjs').historicalIndexes(reviewedIndexesBytes)).indexes.length,50,'Historical v5 index snapshot is exact');
assert.equal((indexes.indexes || []).filter((item) => item.collectionGroup === "traineeAttendance" && item.fields?.[0]?.fieldPath === "traineeEmployeeId" && item.fields?.[1]?.fieldPath === "date").length, 1);
assert(indexSource.includes("exports.claimCurrentDeviceAccountBinding"));
// Event coverage notifications are now an intentional, separately reviewed
// extension. The old invariant that index.js must never mention Event coverage
// is replaced by positive orchestration, recipient, idempotency and security
// checks. All other historical regression assertions remain unchanged.
const coverageNotificationSource = fs.readFileSync(path.join(root, "functions", "eventTraineeCoverageNotifications.js"), "utf8");
assert(indexSource.includes("require('./eventTraineeCoverageNotifications')"), "Event coverage notification planner must be explicitly imported");
assert(indexSource.includes('await notifyEventTraineeCoverageChanges(eventId, before, after);'), "Event trigger must process creation, amendment and cancellation");
assert(indexSource.includes('if (previous === next) return;'), "Unchanged coverage including later Approval must not notify again");
assert(indexSource.includes('coverageRowsFingerprint(currentSnapshot.data() || {}, ACTIVE_EVENT_STATUSES) !== next'), "Outdated trigger deliveries must be ignored");
assert(indexSource.includes('db.collection("traineeEventTrainerCoverage").doc(plan.coverageDocumentId).get()'), "Committed server-only Event coverage must be checked");
assert(indexSource.includes('await createNotificationOnce({'), "Deduplicated notification creation must be used");
assert(indexSource.includes('if (result?.reason === "recipient_unverified")'), "Unverified recipients must remain quarantined");
assert(indexSource.includes('await sendEventNotifications(eventId, after, "created");'), "Original Event notifications must remain active");
assert(coverageNotificationSource.includes("crypto.createHash('sha256')"), "Notification event keys must remain deterministic");
assert(coverageNotificationSource.includes('if (!isActive(event, activeStatuses)) return [];'), "Inactive Event coverage must not generate assignments");
assert(!coverageNotificationSource.includes('sendPush('), "Coverage planner must not bypass the trusted push pipeline");
assert(rules.includes('match /traineeEventTrainerCoverage/{document=**}'), "Coverage authority must remain server-only");
assert(rules.includes("match /deviceAccountBindings/{document=**}"));
assert(attendance.includes("LATE_CHECK_IN_THRESHOLD_MS = 60 * 1000"));
assert(attendance.includes('latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE"'));
console.log("PASS Device Account Binding and Attendance Lateness remain intact; original index definitions and only the pending protected Booking index are preserved");

console.log("EVENT TRAINEE COVERAGE v1.0.1 REBASE smoke passed: 9 groups.");
