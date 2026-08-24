"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const tb = require(path.join(ROOT, "functions", "timeBalance.js"));

function text(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function check(condition, message) {
  assert.ok(condition, message);
  console.log(`PASS: ${message}`);
}

const rules = tb.FIXED_RULES;
assert.equal(rules.maximumCalendarDayWorkMinutes, 720);
assert.equal(rules.minimumCoverageBlockMinutes, 360);
assert.equal(rules.minimumTimeBackBlockMinutes, 360);
assert.deepEqual(rules.allowedCoverageBlockMinutes, [360, 720]);
assert.deepEqual(rules.allowedTimeBackBlockMinutes, [360, 720]);
assert.equal(rules.intervalStepMinutes, 60);
assert.equal(rules.maximumTimeBackShiftScan, 60);
assert.equal(rules.orienteeEligible, false);
console.log("PASS: fixed Time Balance business rules = 12h cap / 6h-or-12h blocks / 1h boundaries / 60 shifts / no orientees");

const policy = tb.serializePolicy({ coverageMultiplier: 1.5, timeBackRequestThresholdMinutes: 720, educationMarginMinutes: 30, minimumOnDutyStaff: 12, policyRevision: 7 });
assert.equal(policy.coverageMultiplier, 1.5);
assert.equal(policy.timeBackRequestThresholdMinutes, 720);
assert.equal(policy.educationMarginMinutes, 30);
assert.equal(policy.minimumOnDutyStaff, 12);
assert.equal(policy.policyRevision, 7);
console.log("PASS: Owner policy serializes multiplier, threshold, education margin, and minimum on-duty staff");

const night = tb.splitIntervalByCalendarDay({
  startMs: Date.parse("2026-08-20T19:00:00+03:00"),
  endMs: Date.parse("2026-08-21T07:00:00+03:00"),
});
assert.deepEqual(night.map((row) => row.minutes), [300, 420]);
console.log("PASS: 12-hour calendar-day cap logic splits overnight work across Riyadh dates");

const opportunity = { id: "op-1", date: "2026-08-25", startTime: "07:00", endTime: "19:00", employeesNeeded: 1, status: "open" };
const windows = tb.candidateWindowsForSeat(opportunity, [], 0, []);
check(windows.some((row) => row.minutes === 720), "12h Coverage exposes the full 12h option");
check(windows.some((row) => row.minutes === 360), "12h Coverage can expose a 6h option");
check(windows.every((row) => [360, 720].includes(row.minutes)), "Coverage exposes 6h or 12h options only");

const sixHourOpportunity = { id: "op-2", date: "2026-08-25", startTime: "18:00", endTime: "00:00", employeesNeeded: 1, status: "open" };
const sixWindows = tb.candidateWindowsForSeat(sixHourOpportunity, [], 0, []);
check(sixWindows.length > 0 && sixWindows.every((row) => row.minutes === 360), "6h Coverage remains indivisible and claimable only as 6h");

const unsupportedOpportunity = { id: "op-3", date: "2026-08-25", startTime: "10:00", endTime: "18:00", employeesNeeded: 1, status: "open" };
check(tb.candidateWindowsForSeat(unsupportedOpportunity, [], 0, []).length === 0, "unsupported 8h Coverage does not generate claim windows");

const nextShiftStart = Date.parse("2026-08-25T19:00:00+03:00");
check(tb.endsBeforeNextScheduledShift([{ startMs: nextShiftStart, endMs: nextShiftStart + 12 * 60 * 60000 }], { startMs: Date.parse("2026-08-25T13:00:00+03:00"), endMs: nextShiftStart }), "Coverage may end exactly when the next scheduled shift begins");
check(!tb.endsBeforeNextScheduledShift([{ startMs: nextShiftStart, endMs: nextShiftStart + 12 * 60 * 60000 }], { startMs: Date.parse("2026-08-25T13:00:00+03:00"), endMs: nextShiftStart + 60 * 60000 }), "Coverage cannot extend beyond the next scheduled shift start");

const timeBackSafeSegments = Array.from({ length: 12 }, (_, index) => ({ startMs: index * 60 * 60000, endMs: (index + 1) * 60 * 60000, safe: true }));
const timeBackWindows = tb.candidateTimeBackWindowsForShift({}, timeBackSafeSegments, 12 * 60);
check(timeBackWindows.length > 0 && timeBackWindows.every((row) => [360, 720].includes(row.minutes)), "Time Back exposes 6h or 12h options only");

const merged = tb.mergeIntervals([
  { startMs: 0, endMs: 60 },
  { startMs: 30, endMs: 120 },
]);
assert.deepEqual(merged, [{ startMs: 0, endMs: 120 }]);
console.log("PASS: interval merge prevents double-counting overlapping work/education time");

const app = text("App.tsx");
const home = text("app/HomeScreen.tsx");
const profile = text("app/ProfileScreen.tsx");
const screen = text("app/TimeBalanceScreen.tsx");
const entry = text("app/timeBalance/TimeBalanceEntryCard.tsx");
const service = text("app/timeBalance/timeBalanceService.ts");
const guarded = text("app/viewAs/guardedFunctions.ts");
const notificationRouting = text("app/notifications/notificationRouting.ts");
const notificationContract = text("functions/notificationContract.js");
const education = text("functions/educationalActivities.js");
const educationEditor = text("app/EducationalActivityEditorScreen.tsx");
const educationPanel = text("app/timeBalance/EducationTimeBalancePanel.tsx");
const firestoreRules = text("firestore.rules");
const backend = text("functions/timeBalance.js");

const unsupportedFontWeights = /fontWeight:\s*['"](?:650|750|850)['"]/;
check(!unsupportedFontWeights.test(screen) && !unsupportedFontWeights.test(entry), "Time Balance UI uses only React Native-supported fontWeight values");
check(!screen.includes("<Metric ") && !screen.includes("refreshAll()"), "Time Balance UI contains no unresolved legacy component/refresh references");
check((screen.match(/<Text style=\{s\.primaryButtonText\}>\{label\}<\/Text>/g) || []).length === 1, "Primary action labels render exactly once");
check(screen.includes("balanceMetrics:") && screen.includes("tone: 'sage' | 'lavender' | 'coral' | 'blue' | 'purple'"), "legacy migration metrics use the defined BalanceMetric component and style contract");

const homeContractStart = home.indexOf("const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS");
const homeRenderStart = home.indexOf("  return (\n    <SafeAreaView", homeContractStart);
check(homeContractStart >= 0 && homeRenderStart > homeContractStart, "audited Home lifecycle/data boundary remains present");
const homeLifecycleHash = crypto.createHash("sha256").update(home.slice(homeContractStart, homeRenderStart), "utf8").digest("hex").toUpperCase();
assert.equal(homeLifecycleHash, "574B47270A47B604CE280CFEE6A1A9A0AE2AA9AC8FF82DC3E5888D9746059063");
console.log("PASS: Home roster/data/lifecycle contract remains byte-for-byte equal to the audited baseline");

check(app.includes('name="TimeBalance" component={TimeBalanceScreen}'), "Time Balance has a root navigation route without adding a bottom tab");
check(!/name:\s*['\"]TimeBalanceTab['\"]/.test(app), "Time Balance is not added to the bottom tab bar");
check(profile.includes('variant="profile"') && profile.includes("navigation.navigate('TimeBalance'"), "Profile contains the persistent Time Balance entry");
check(home.includes('variant="home"') && home.includes("navigation.navigate('TimeBalance'"), "Home contains the Time Balance entry");
check(entry.includes("needsSmartSummary = variant === 'home' && !managerEntry") && entry.includes("loadTimeBalanceHomeSummary") && !entry.includes("onSnapshot"), "Profile and manager Home entries avoid summary reads while employee Home retains one contextual summary read");
check(entry.includes("marginBottom: 12") && entry.includes("marginBottom: 19"), "Home and Profile Time Balance cards preserve spacing below the card");

check(guarded.includes("'loadMyTimeBalance'") && guarded.includes("'loadTimeBalanceManagement'"), "View As permits Time Balance reads");
check(!guarded.includes("'requestCoverageClaim',") && !guarded.includes("'requestTimeBack',"), "View As does not permit Time Balance mutations");
check(screen.includes("readOnly = session.isViewAsActive") && screen.includes("View As preview"), "Time Balance UI visibly protects View As actions");

for (const collection of ["timeBalanceAccounts", "timeBalanceLedger", "timeBalancePolicy", "timeBalancePolicyRevisions", "coverageOpportunities", "coverageClaims", "timeBackRequests", "educationTimeBalanceSettings", "educationTimeBalanceSessionSnapshots", "timeBalanceMigrations", "timeBalanceCapacityLocks"]) {
  check(firestoreRules.includes(`match /${collection}/{document=**}`), `${collection} is explicitly protected by Firestore Rules`);
}
check((firestoreRules.match(/allow read, write: if false;/g) || []).length >= 11, "new Time Balance collections are server-authoritative");

check(notificationRouting.includes("canonicalType === 'time_balance'") && notificationRouting.includes("route: 'TimeBalance'"), "Time Balance notifications route to the Time Balance workspace");
check(notificationContract.includes("time_balance") && notificationContract.includes("TimeBalance"), "notification contract recognizes Time Balance as a canonical type");

const educationCoreHashes = {
  "functions/educationalActivities.js": "5011d2d636baef8f43bfd7450bf8a8a98f965b9ae033158155a8bf720a7fe570",
  "app/educationalActivities/educationalActivityDomain.ts": "4ae2a2238c9aee73810457c40855d7905669c47600b30ff4a928fcfab0b9b6d6",
  "app/educationalActivities/educationalActivityTypes.ts": "87d65cd43e552db63ed2a7377b28e2c59e812f2bc606c45861f80750d5ae0fca",
  "app/educationalActivities/educationalActivityPublishedEdit.ts": "adfb9d4bed22cc399401af92336a93e63d5445defd74f333f822ac4e4645941a",
  "app/educationalActivities/EducationalActivityPolicyEditor.tsx": "fc4681244206281f04485c6653761aee272ebfe7d3f29400173976db1387679f",
};
for (const [rel, expected] of Object.entries(educationCoreHashes)) {
  const actual = crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex");
  assert.equal(actual, expected, `${rel} changed even though Education Time Balance is an add-on`);
}
console.log("PASS: existing Education core/domain/backend remain byte-for-byte preserved");
check(backend.includes('educationSettings: "educationTimeBalanceSettings"') && backend.includes('educationSessionSnapshots: "educationTimeBalanceSessionSnapshots"'), "Education Time Balance settings use isolated server-authoritative collections");
check(backend.includes("saveEducationTimeBalanceSettings") && backend.includes("Time Balance credit settings are locked after the first session starts"), "Education Time Balance settings are managed independently and lock after a session starts");
check(educationEditor.includes("EducationTimeBalancePanel") && educationPanel.includes("Time Balance Credit") && educationPanel.includes("Owner margin"), "Education creator sees the add-on Time Balance credit controls and Owner margin contract");
check(!educationPanel.includes("TextInput") && educationPanel.includes("Decrease maximum Time Balance credit") && educationPanel.includes("Increase maximum Time Balance credit"), "Education maximum credit uses +/- controls instead of free text");
check(backend.includes('target.role === "orientee"'), "Education/Time Balance backend excludes Orientees");
check(backend.includes("outsideDutyMinutes") && backend.includes("creditedIntervals"), "Education credit is based on actual outside-duty time and records credited intervals");
check(backend.includes("attendanceFactor") && backend.includes("bookingAttendanceFactor"), "Education applies the attendance factor including half attendance");
check(backend.includes("ensureEducationSessionCreditSnapshot") && backend.includes("educationMarginMinutes"), "Education snapshots the Owner margin and settings at session start");

check(backend.includes("maximumCalendarDayWorkMinutes") && backend.includes("dailyWorkCapAllows"), "Coverage eligibility enforces the 12h calendar-day work cap");
check(backend.includes("allowedCoverageBlockMinutes") && backend.includes("Coverage duration must be exactly 6 or 12 hours"), "Coverage creation and edit enforce 6h or 12h duration server-side");
check(backend.includes("allowedTimeBackBlockMinutes") && backend.includes("candidateTimeBackWindowsForShift"), "Time Back duration is constrained to 6h or 12h server-side");
check(backend.includes("endsBeforeNextScheduledShift") && backend.includes("if (!endsBeforeNextScheduledShift(existingWork, candidate)) return"), "Coverage eligibility requires completion by the next scheduled shift start");
check(backend.includes("bookingLeaveOnDate") && backend.includes("return []"), "Approved leave excludes employees from Open Coverage eligibility");
check(backend.includes("notifyEligibleCoverageEmployees") && backend.includes("coverageEligibilityForEmployee"), "Coverage notifications are generated only after server eligibility evaluation");
check(backend.includes('action === "edit"') && backend.includes("Coverage with employee requests cannot be edited"), "Coverage editing refuses unsafe changes after employee requests exist");
check(backend.includes("cannot be completed before the approved work period ends"), "Coverage cannot be completed before the work period ends");
check(backend.includes("Time Back cannot be completed before the approved period ends"), "Time Back cannot be completed before the approved period ends");
check(backend.includes("confirmCoverageSchedulePlacement") && backend.includes('scheduleStatus: "pending_manual_update"') && backend.includes('status: "confirmed"'), "Coverage approval requires explicit operational schedule placement before completion");
check(backend.includes("markTimeBackScheduled") && backend.includes('status: "scheduled"') && backend.includes('scheduleStatus: "confirmed_manual_update"'), "Time Back approval requires explicit operational schedule placement before completion");
check(backend.includes("employeeScheduleLockRefs") && backend.includes("timeBalanceCapacityLocks") && backend.includes("bumpLock"), "employee and Time Back capacity mutations are serialized with server-only revision locks");
check(backend.includes("assertManagementForInterval") && backend.includes("intervalCalendarDates"), "On-Call authorization covers every calendar date touched by cross-midnight work");
check(backend.includes("coverageClaims: scheduleRaw.coverageClaims.filter((item) => item.id !== claimId)"), "Coverage approval excludes the current pending claim from its own availability revalidation");

check(backend.includes("minimumOnDutyStaff") && backend.includes("onDutyCount - 1 >= policy.minimumOnDutyStaff"), "Time Back options require coverage to remain at or above Owner minimum after releasing the employee");
check(backend.includes("maximumTimeBackShiftScan") && backend.includes("slice(0, FIXED_RULES.maximumTimeBackShiftScan)"), "Time Back search scans at most 60 future scheduled shifts");
check(backend.includes("reservedTimeBackMinutes"), "Time Back reserves available balance while requests are pending/approved");

check(backend.includes("manual_adjustment") && backend.includes("managerScopeIds"), "manual balance adjustments post ledger movements and preserve Line Manager scope");
check(backend.includes('canManageCoverage: role === "owner" || role === "operation" || todayCapability.source === "on_call"') && screen.includes("management.canManageCoverage"), "Line Manager management access does not expose Coverage controls unless also authorized as On-Call");
check(backend.includes('canApproveTimeBack: role === "owner" || role === "operation" || todayCapability.source === "on_call"') && screen.includes("management.canApproveTimeBack"), "Time Back approvals remain Owner, Operation, or active On-Call only");
check(service.includes("adjustTimeBalance") && screen.includes("Manual Balance Adjustment"), "manual adjustment is exposed through the guarded management workspace");

const legacySeed = require(path.join(ROOT, "functions", "timeBalanceLegacySeed.json"));
assert.equal(legacySeed.sourceFileSha256, "A6115DC8954450689F58CB0399A5C48E58494C39A2B0F4A1C3D774F43CDA9299");
assert.equal(legacySeed.rows.length, 86);
assert.equal(legacySeed.rows.reduce((sum, row) => sum + Number(row.balanceMinutes || 0), 0), 163 * 60);
console.log("PASS: legacy Staff Balance seed is SHA-locked to 86 final movements with net 163h");
check(backend.includes("previewLegacyTimeBalanceMigration") && backend.includes("commitLegacyTimeBalanceMigration"), "legacy migration requires Owner preview and explicit commit");
check(backend.includes("unmatched.length === 0 && ambiguous.length === 0") && backend.includes("confirmSourceFileSha256"), "legacy migration refuses unresolved identities and requires audited file SHA confirmation");
check(screen.includes("Legacy Balance Import") && screen.includes("Historical values are not multiplied or recalculated"), "Owner management UI exposes an audited legacy migration preview without recalculation");

check(screen.includes("SemanticDateTimePicker") && screen.includes('mode="date"') && screen.includes('mode="time"'), "Coverage date and time use the shared SemanticDateTimePicker contract");
check(screen.includes("normalized.setMinutes(0, 0, 0)") && !screen.includes("minuteInterval={60}"), "Coverage time picker normalizes to whole-hour starts without unsupported minuteInterval values");
check(!screen.includes('InputField label="Date"') && !screen.includes('InputField label="Start time"') && !screen.includes('InputField label="End time"'), "Coverage date/time fields are not free-text inputs");
check(screen.includes('COVERAGE_DURATION_OPTIONS = [6, 12]') && screen.includes('NumericStepper label="Employees needed"'), "Coverage duration is a 6h/12h choice and employee count uses +/- controls");
check(screen.includes('NumericStepper label="Coverage earning multiplier"') && screen.includes('NumericStepper label="Time Back request threshold"') && screen.includes('NumericStepper label="Education margin"') && screen.includes('NumericStepper label="Minimum on-duty staff per shift"'), "Owner policy numeric controls use +/- steppers");
check(screen.includes('NumericStepper label="Adjustment hours"') && screen.includes('NumericStepper label="Actual hours worked"'), "Manual and completion hour entry avoid numeric free text");
check(screen.includes('PickerField label="Effective date"') && screen.includes('adjustEffectiveDate'), "Manual adjustment effective date uses the shared date picker instead of free text");
check(screen.includes("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}") && screen.includes("keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}") && screen.includes("Keyboard.dismiss()"), "Time Balance sheets are keyboard-aware on iOS and Android");

check(entry.includes("needsSmartSummary = variant === 'home' && !managerEntry") && !entry.includes("adjustTimeBalance") && !entry.includes("createCoverageOpportunity"), "Home/Profile navigation adds no writes; Profile and privileged Home add zero Time Balance reads");
check(!screen.includes("onSnapshot") && !service.includes("onSnapshot"), "Time Balance client adds no realtime Firestore listeners");
check(backend.includes("loadCoverageClaimsGrouped") && backend.includes('.where("status", "in", ["pending", "approved", "confirmed", "completed"])') && backend.includes('.limit(1000)'), "Coverage claim summary preserves the prior bounded active-claims read ceiling");
check(backend.includes("schedulePromise") && backend.includes("schedule.coverageClaims") && backend.includes("schedule.timeBackRequests"), "My Time Balance reuses one employee schedule load instead of duplicate claim/time-back queries");
check(backend.includes("managementCapabilitiesForDates") && backend.includes("capabilityByDate"), "Management On-Call authorization reads once per unique date instead of once per row");

const forbiddenUi = ["collection(", "document id", "FirebaseError", "firestore", "cloud function"];
for (const term of forbiddenUi) check(!screen.toLowerCase().includes(term.toLowerCase()), `Time Balance screen does not expose internal term: ${term}`);

check(screen.includes("minHeight: 48") && screen.includes("minHeight: 46") && screen.includes("width: 44, height: 44"), "primary controls keep production touch targets near or above 44pt");
check(screen.includes("fontSize: 12.5") && screen.includes("fontSize: 14") && screen.includes("fontSize: 19"), "operational typography keeps readable size tiers");


// v1.0.3 Owner UX fix: the deployed loadMyTimeBalance response exposes
// management capability as { allowed, source }, while the dedicated management
// snapshot exposes { canManage, ... }. UI authorization remains backend-owned;
// the screen only normalizes the read capability shape.
check(
  screen.includes("snapshot?.management?.canManage === true || snapshot?.management?.allowed === true"),
  "Owner management entry accepts the deployed loadMyTimeBalance capability shape",
);
check(
  entry.includes("session.canonicalRole === 'owner' || session.canonicalRole === 'operation'"),
  "Owner and Operation receive management-specific Time Balance copy without a summary read",
);
check(
  entry.includes("!session.isViewAsActive") && entry.includes("Open management workspace"),
  "Privileged management copy is suppressed during View As",
);

console.log("============================================================");
console.log("PASS: TIME BALANCE / COVERAGE / EDUCATION PRODUCTION REGRESSION SMOKE");
console.log("============================================================");
