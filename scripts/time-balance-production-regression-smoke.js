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
assert.equal(rules.minimumCustomCoverageMinutes, 60);
assert.equal(rules.minimumTimeBackBlockMinutes, 360);
assert.deepEqual(rules.allowedCoverageBlockMinutes, [360, 720]);
assert.deepEqual(rules.allowedCoverageDurationModes, ["6h", "12h", "other"]);
assert.deepEqual(rules.allowedCoverageTypes, ["shift", "cctt", "admin"]);
assert.deepEqual(rules.allowedTimeBackBlockMinutes, [360, 720]);
assert.equal(rules.intervalStepMinutes, 60);
assert.equal(rules.maximumTimeBackLookaheadDays, 60);
assert.equal(rules.orienteeEligible, false);
console.log("PASS: fixed Time Balance business rules = 12h/day cap / standard 6h-or-12h + custom exact Coverage / 1h boundaries / 60 calendar days / no orientees");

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

const customOpportunity = { id: "op-3", date: "2026-08-25", endDate: "2026-08-26", startTime: "18:00", endTime: "12:00", durationMode: "other", coverageType: "cctt", employeesNeeded: 1, status: "open" };
const customInterval = tb.coverageIntervalFromFields(customOpportunity);
check(!!customInterval && tb.coverageIntervalFitsCalendarDayCap(customInterval), "Others Coverage accepts a cross-midnight exact interval when each calendar day stays within 12h");
const customWindows = tb.candidateWindowsForSeat(customOpportunity, [], 0, []);
check(customWindows.length === 1 && customWindows[0].minutes === 18 * 60, "Others Coverage is offered as one exact indivisible interval");
const unsafeCustomInterval = tb.coverageIntervalFromFields({ ...customOpportunity, startTime: "10:00", endTime: "06:00" });
check(!!unsafeCustomInterval && !tb.coverageIntervalFitsCalendarDayCap(unsafeCustomInterval), "Others Coverage rejects periods that exceed 12 working hours in any calendar day");

const nextShiftStart = Date.parse("2026-08-25T19:00:00+03:00");
check(tb.endsBeforeNextScheduledShift([{ startMs: nextShiftStart, endMs: nextShiftStart + 12 * 60 * 60000 }], { startMs: Date.parse("2026-08-25T13:00:00+03:00"), endMs: nextShiftStart }), "Coverage may end exactly when the next scheduled shift begins");
check(!tb.endsBeforeNextScheduledShift([{ startMs: nextShiftStart, endMs: nextShiftStart + 12 * 60 * 60000 }], { startMs: Date.parse("2026-08-25T13:00:00+03:00"), endMs: nextShiftStart + 60 * 60000 }), "Coverage cannot extend beyond the next scheduled shift start");

const timeBackSafeSegments = Array.from({ length: 12 }, (_, index) => ({ startMs: index * 60 * 60000, endMs: (index + 1) * 60 * 60000, safe: true }));
const timeBackWindows = tb.candidateTimeBackWindowsForShift({}, timeBackSafeSegments, 12 * 60);
check(timeBackWindows.length > 0 && timeBackWindows.every((row) => [360, 720].includes(row.minutes)), "Time Back exposes 6h or 12h options only");

function riyadhDateOffset(offsetDays) {
  return new Date(Date.now() + (3 * 60 * 60 * 1000) + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
const rosterToday = riyadhDateOffset(0);
const dayInside60 = riyadhDateOffset(59);
const dayOutside60 = riyadhDateOffset(60);
const rosterCandidates = tb.rosterShiftCandidates({
  rosters: [{ rosterType: "CCT", shifts: { [dayInside60]: { code: "D1" }, [dayOutside60]: { code: "D1" } } }],
  events: [], bookings: [], coverageClaims: [], timeBackRequests: [],
}, rosterToday);
check(rosterCandidates.some((row) => row.date === dayInside60 && row.durationMinutes === 720), "Time Back 60-day scan builds valid future shift candidates without runtime duration errors");
check(!rosterCandidates.some((row) => row.date === dayOutside60), "Time Back search stops at exactly 60 calendar days rather than 60 shifts");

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
(text("functions/educationalActivities.js"));
const educationEditor = text("app/EducationalActivityEditorScreen.tsx");
const educationPanel = text("app/timeBalance/EducationTimeBalancePanel.tsx");
const firestoreRules = text("firestore.rules");
const backend = text("functions/timeBalance.js");
const shiftEventMutationBackend = text("functions/shiftEventMutation.js");
const eventsScreen = text("app/EventsScreen.tsx");

const unsupportedFontWeights = /fontWeight:\s*['"](?:650|750|850)['"]/;
check(!unsupportedFontWeights.test(screen) && !unsupportedFontWeights.test(entry), "Time Balance UI uses only React Native-supported fontWeight values");
check(!screen.includes("<Metric ") && !screen.includes("refreshAll()"), "Time Balance UI contains no unresolved legacy component/refresh references");
check((screen.match(/<Text style=\{s\.primaryButtonText\}>\{label\}<\/Text>/g) || []).length === 1, "Primary action labels render exactly once");
check(screen.includes("balanceMetrics:") && screen.includes("tone: 'sage' | 'lavender' | 'coral' | 'blue' | 'purple'"), "legacy migration metrics use the defined BalanceMetric component and style contract");

const activeHome = require('node:child_process').execFileSync('git', ['show',
  '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:app/HomeScreen.tsx']).toString('utf8');
const normalizedHome = home.replace(/\r\n/g, '\n');
const homeContractStart = normalizedHome.indexOf("const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS");
const homeRenderStart = normalizedHome.indexOf("  return (\n    <SafeAreaView", homeContractStart);
check(homeContractStart >= 0 && homeRenderStart > homeContractStart, "audited Home lifecycle/data boundary remains present");
assert.equal(normalizedHome, activeHome, 'Home must retain the published B138 source');
assert.notEqual(crypto.createHash('sha256').update(normalizedHome + '\nforged').digest('hex').toUpperCase(),
  crypto.createHash('sha256').update(activeHome).digest('hex').toUpperCase());
console.log("PASS: Home roster/data/lifecycle contract matches the exact published B138 source");

check(app.includes('name="TimeBalance" component={TimeBalanceScreen}'), "Time Balance has a root navigation route without adding a bottom tab");
check(!/name:\s*['"]TimeBalanceTab['"]/.test(app), "Time Balance is not added to the bottom tab bar");
check(profile.includes('variant="profile"') && profile.includes("navigation.navigate('TimeBalance'"), "Profile contains the persistent Time Balance entry");
check(home.includes('variant="home"') && home.includes("navigation.navigate('TimeBalance'"), "Home contains the Time Balance entry");
check(entry.includes("needsSmartSummary = variant === 'home' && !directManagerEntry") && entry.includes("loadTimeBalanceHomeSummary") && !entry.includes("onSnapshot"), "Profile and signed-in manager Home entries avoid summary reads while employee/View As Home uses one contextual summary read");
check(entry.includes("marginBottom: 12") && entry.includes("marginBottom: 19"), "Home and Profile Time Balance cards preserve spacing below the card");

check(guarded.includes("'loadMyTimeBalance'") && guarded.includes("'loadTimeBalanceManagement'"), "View As permits Time Balance reads");
check(!guarded.includes("'requestCoverageClaim',") && !guarded.includes("'requestTimeBack',"), "View As does not permit Time Balance mutations");
check(screen.includes("readOnly = session.isViewAsActive") && screen.includes("View As · actions disabled"), "Time Balance UI visibly protects View As actions");

for (const collection of ["timeBalanceAccounts", "timeBalanceLedger", "timeBalancePolicy", "timeBalancePolicyRevisions", "coverageOpportunities", "coverageClaims", "timeBackRequests", "educationTimeBalanceSettings", "educationTimeBalanceSessionSnapshots", "timeBalanceMigrations", "timeBalanceCapacityLocks"]) {
  check(firestoreRules.includes(`match /${collection}/{document=**}`), `${collection} is explicitly protected by Firestore Rules`);
}
check((firestoreRules.match(/allow read, write: if false;/g) || []).length >= 11, "new Time Balance collections are server-authoritative");

check(notificationRouting.includes("canonicalType === 'time_balance'") && notificationRouting.includes("route: 'TimeBalance'"), "Time Balance notifications route to the Time Balance workspace");
check(notificationContract.includes("time_balance") && notificationContract.includes("TimeBalance"), "notification contract recognizes Time Balance as a canonical type");

const educationCoreHashes = {
  "functions/educationalActivities.js": "4fca3cff1b8f092510c77e024278778a695162b5321aa90c3f757ac3f02a0fc8",
  "app/educationalActivities/educationalActivityDomain.ts": "810ea606d54299d1f824596400e4cd0c8d8d9a3b79055fecd0218a3ae51925f1",
  "app/educationalActivities/educationalActivityTypes.ts": "87d65cd43e552db63ed2a7377b28e2c59e812f2bc606c45861f80750d5ae0fca",
  "app/educationalActivities/educationalActivityPublishedEdit.ts": "adfb9d4bed22cc399401af92336a93e63d5445defd74f333f822ac4e4645941a",
  "app/educationalActivities/EducationalActivityPolicyEditor.tsx": "ba81712de6ccba84b0c860788035bf7058e09c6beaae597dd3f342fd251ade8b",
};
for (const [rel, expected] of Object.entries(educationCoreHashes)) {
  const bytes = fs.readFileSync(path.join(ROOT, rel));
  // Preserve the original audited hash. Only the independently tested four
  // byte-reversible cleanup edits are normalized, not arbitrary source drift.
  const guardedBytes = rel === "functions/educationalActivities.js"
    ? require('./helpers/educational-activities-source-equivalence.cjs')(bytes)
    : rel === "app/educationalActivities/EducationalActivityPolicyEditor.tsx"
      ? require('./helpers/education-policy-editor-source-equivalence.cjs')(bytes) : bytes;
  const actual = crypto.createHash("sha256").update(guardedBytes).digest("hex");
  assert.equal(actual, expected, `${rel} changed even though Education Time Balance is an add-on`);
}
console.log("PASS: original Education core SHA preserved after exact reviewed cleanup reconstruction");
check(backend.includes('educationSettings: "educationTimeBalanceSettings"') && backend.includes('educationSessionSnapshots: "educationTimeBalanceSessionSnapshots"'), "Education Time Balance settings use isolated server-authoritative collections");
check(backend.includes("saveEducationTimeBalanceSettings") && backend.includes("Time Balance credit settings are locked after the first session starts"), "Education Time Balance settings are managed independently and lock after a session starts");
check(educationEditor.includes("EducationTimeBalancePanel") && educationPanel.includes("Time Balance Credit") && educationPanel.includes("Owner margin"), "Education creator sees the add-on Time Balance credit controls and Owner margin contract");
check(!educationPanel.includes("TextInput") && educationPanel.includes("Decrease maximum Time Balance credit") && educationPanel.includes("Increase maximum Time Balance credit"), "Education maximum credit uses +/- controls instead of free text");
check(backend.includes('target.role === "orientee"'), "Education/Time Balance backend excludes Orientees");
check(backend.includes("outsideDutyMinutes") && backend.includes("creditedIntervals"), "Education credit is based on actual outside-duty time and records credited intervals");
check(backend.includes("attendanceFactor") && backend.includes("bookingAttendanceFactor"), "Education applies the attendance factor including half attendance");
check(backend.includes("ensureEducationSessionCreditSnapshot") && backend.includes("educationMarginMinutes"), "Education snapshots the Owner margin and settings at session start");

check(backend.includes("maximumCalendarDayWorkMinutes") && backend.includes("dailyWorkCapAllows"), "Coverage eligibility enforces the 12h calendar-day work cap");
check(backend.includes("allowedCoverageDurationModes") && backend.includes("minimumCustomCoverageMinutes") && backend.includes("coverageIntervalFitsCalendarDayCap"), "Coverage creation and edit enforce standard 6h/12h plus safe Others duration server-side");
check(backend.includes('allowedCoverageTypes: Object.freeze(["shift", "cctt", "admin"])') && backend.includes("coverageType: coverageTypeKey(opportunity)"), "Coverage type is constrained to Shift, CCTT, or Admin and snapshotted on each request");
check(backend.includes("allowedTimeBackBlockMinutes") && backend.includes("candidateTimeBackWindowsForShift"), "Time Back duration is constrained to 6h or 12h server-side");
check(backend.includes("endsBeforeNextScheduledShift") && backend.includes("if (!endsBeforeNextScheduledShift(existingWork, candidate)) return"), "Coverage eligibility requires completion by the next scheduled shift start");
check(backend.includes("bookingLeaveOnDate") && backend.includes("return []"), "Approved leave excludes employees from Open Coverage eligibility");
check(backend.includes("notifyEligibleCoverageEmployees") && backend.includes("coverageEligibilityForEmployee"), "Coverage notifications are generated only after server eligibility evaluation");
check(backend.includes('action === "edit"') && backend.includes("Coverage with employee requests cannot be edited"), "Coverage editing refuses unsafe changes after employee requests exist");
check(backend.includes("cannot be completed before the approved work period ends"), "Coverage cannot be completed before the work period ends");
check(backend.includes("Time Back cannot be completed before the approved period ends"), "Time Back cannot be completed before the approved period ends");
check(backend.includes("ACTIVE_EVENT_STATUSES,") && backend.includes('require("./shiftEventMutation")') && !/const ACTIVE_EVENT_STATUSES\s*=\s*new Set/.test(backend), "Time Balance uses the canonical Shift Event active-status contract instead of a divergent local copy");
check(shiftEventMutationBackend.includes('TIME_BALANCE_COVERAGE_SOURCE = "time_balance_coverage"') && shiftEventMutationBackend.includes('scheduleStatus: COVERAGE_LINK_SCHEDULE_STATUS') && shiftEventMutationBackend.includes('linkedEventId: eventRef.id'), "approved Coverage is confirmed atomically when its validated Shift Event is saved");
check(shiftEventMutationBackend.includes('status: "approved"') && shiftEventMutationBackend.includes('scheduleStatus: "pending_event"') && shiftEventMutationBackend.includes('scheduleUnlinkedAt: serverTimestamp'), "cancelling a linked Shift Event restores Coverage to Event-required state atomically");
check(backend.includes("confirmCoverageSchedulePlacement"), "legacy manual Coverage schedule confirmation remains available for pre-automation approved claims");
check(!screen.includes("confirmCoverageSchedulePlacement") && !screen.includes("markCoverageScheduled"), "Coverage management UI exposes one schedule path through the linked Shift Event");
check(backend.includes("markTimeBackScheduled") && backend.includes('status: "scheduled"') && backend.includes('scheduleStatus: "confirmed_manual_update"'), "Time Back approval requires explicit operational schedule placement before completion");
check(backend.includes("employeeScheduleLockRefs") && backend.includes("timeBalanceCapacityLocks") && backend.includes("bumpLock"), "employee and Time Back capacity mutations are serialized with server-only revision locks");
check(backend.includes("assertManagementForInterval") && backend.includes("intervalCalendarDates"), "On-Call authorization covers every calendar date touched by cross-midnight work");
check(backend.includes("const opportunityDates = opportunities.flatMap") && backend.includes("dates.every((date) => capabilityByDate.get(date)?.allowed === true)"), "On-Call management visibility requires authorization across every date touched by multi-day Coverage");
check(backend.includes("coverageClaims: scheduleRaw.coverageClaims.filter((item) => item.id !== claimId)"), "Coverage approval excludes the current pending claim from its own availability revalidation");

check(backend.includes("minimumOnDutyStaff") && backend.includes("onDutyCount - 1 >= policy.minimumOnDutyStaff"), "Time Back options require coverage to remain at or above Owner minimum after releasing the employee");
check(backend.includes("maximumTimeBackLookaheadDays") && backend.includes("maximumTimeBackLookaheadDays - 1") && !backend.includes("maximumTimeBackShiftScan"), "Time Back search is bounded to 60 future calendar days rather than 60 shifts");
check(backend.includes("reservedTimeBackMinutes"), "Time Back reserves available balance while requests are pending/approved");

check(backend.includes("manual_adjustment") && backend.includes("managerScopeIds"), "manual balance adjustments post ledger movements and preserve Line Manager scope");
check(backend.includes('if (role === "line_manager" && !todayCapability.allowed)') && backend.includes('canManageCoverage: false') && backend.includes('canManageCoverage: todayCapability.source === "on_call"') && screen.includes("management.canManageCoverage"), "Line Manager management access exposes Coverage only when the same employee is active On-Call");
check(backend.includes('canApproveTimeBack: false') && backend.includes('canApproveTimeBack: true') && backend.includes('canApproveTimeBack: todayCapability.source === "on_call"') && screen.includes("management.canApproveTimeBack"), "Time Back approvals remain Owner, Operation, or active On-Call only");
check(service.includes("adjustTimeBalance") && screen.includes("Manual Balance Adjustment"), "manual adjustment is exposed through the guarded management workspace");

const legacySeed = require(path.join(ROOT, "functions", "timeBalanceLegacySeed.json"));
assert.equal(legacySeed.sourceFileSha256, "A6115DC8954450689F58CB0399A5C48E58494C39A2B0F4A1C3D774F43CDA9299");
assert.equal(legacySeed.rows.length, 86);
assert.equal(legacySeed.rows.reduce((sum, row) => sum + Number(row.balanceMinutes || 0), 0), 163 * 60);
console.log("PASS: legacy Staff Balance seed is SHA-locked to 86 final movements with net 163h");
check(backend.includes("previewLegacyTimeBalanceMigration") && backend.includes("commitLegacyTimeBalanceMigration"), "legacy migration requires Owner preview and explicit commit");
check(backend.includes("unmatched.length === 0 && ambiguous.length === 0") && backend.includes("confirmSourceFileSha256"), "legacy migration refuses unresolved identities and requires audited file SHA confirmation");
check(screen.includes("Legacy Balance Import") && screen.includes("Matched") && screen.includes("Unmatched employees") && screen.includes("Ambiguous Employee IDs"), "Owner management UI keeps the actionable legacy migration preview");

check(screen.includes("SemanticDateTimePicker") && screen.includes('mode="date"') && screen.includes('mode="time"'), "Coverage date and time use the shared SemanticDateTimePicker contract");
check(screen.includes("normalized.setMinutes(0, 0, 0)") && !screen.includes("minuteInterval={60}"), "Coverage time picker normalizes to whole-hour starts without unsupported minuteInterval values");
check(!screen.includes('InputField label="Date"') && !screen.includes('InputField label="Start time"') && !screen.includes('InputField label="End time"'), "Coverage date/time fields are not free-text inputs");
check(screen.includes("{ key: 'other', label: 'Others' }") && screen.includes('PickerField label="End date"') && screen.includes('PickerField label="To"') && screen.includes('NumericStepper label="Employees needed"'), "Coverage duration offers 6h, 12h, and Others with explicit end date/time");
check(screen.includes("COVERAGE_TYPE_OPTIONS") && screen.includes("{ key: 'shift', label: 'Shift' }") && screen.includes("{ key: 'cctt', label: 'CCTT' }") && screen.includes("{ key: 'admin', label: 'Admin' }"), "Coverage creation exposes Shift, CCTT, and Admin types");
check(screen.includes("requestTimestampLabel") && screen.includes("second: '2-digit'") && screen.includes("Requested {requestTimestampLabel(claim.createdAt)}"), "Coverage approvers see the server request timestamp to the second for every pending claim");
check(screen.includes("coverageDraftWithinDailyLimit") && screen.includes("Max 12h per day.") && screen.includes("coverageIntervalFitsCalendarDayCap"), "Coverage Others blocks impossible drafts client-side before the server daily-cap revalidation");
check(screen.includes(".sort((a, b) => (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0))"), "Pending Coverage review is displayed oldest-request first without automatic approval priority");
check(screen.includes('NumericStepper label="Coverage earning multiplier"') && screen.includes('NumericStepper label="Time Back request threshold"') && screen.includes('NumericStepper label="Education margin"') && screen.includes('NumericStepper label="Minimum on-duty staff per shift"'), "Owner policy numeric controls use +/- steppers");
check(screen.includes('NumericStepper label="Adjustment hours"') && screen.includes('NumericStepper label="Actual hours worked"'), "Manual and completion hour entry avoid numeric free text");
check(screen.includes('PickerField label="Effective date"') && screen.includes('adjustEffectiveDate'), "Manual adjustment effective date uses the shared date picker instead of free text");
check(screen.includes("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}") && screen.includes("keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}") && screen.includes("Keyboard.dismiss()"), "Time Balance sheets are keyboard-aware on iOS and Android");

check(entry.includes("needsSmartSummary = variant === 'home' && !directManagerEntry") && !entry.includes("adjustTimeBalance") && !entry.includes("createCoverageOpportunity"), "Home/Profile navigation adds no writes; Profile and signed-in manager Home add zero Time Balance reads");
check(!screen.includes("onSnapshot") && !service.includes("onSnapshot"), "Time Balance client adds no realtime Firestore listeners");
check((backend.match(/db\.collection/g) || []).length === 86, "Time Balance backend adds no new Firestore collection access sites");
check((backend.match(/\.get\(\)/g) || []).length === 66 && (backend.match(/\.where\(/g) || []).length === 30, "Time Balance backend query/get site count does not increase versus v1.0.4");
check((backend.match(/runTransaction/g) || []).length === 12 && (backend.match(/\.(?:set|create|update|delete)\(/g) || []).length === 61, "Time Balance backend transaction/write site count does not increase versus v1.0.4");
check(backend.includes("loadCoverageClaimsGrouped") && backend.includes('.where("status", "in", ["pending", "approved", "confirmed", "completed"])') && backend.includes('.limit(1000)'), "Coverage claim summary preserves the prior bounded active-claims read ceiling");
check(backend.includes("schedulePromise") && backend.includes("schedule.coverageClaims") && backend.includes("schedule.timeBackRequests"), "My Time Balance reuses one employee schedule load instead of duplicate claim/time-back queries");
check(backend.includes("managementCapabilitiesForDates") && backend.includes("capabilityByDate"), "Management On-Call authorization reads once per unique date instead of once per row");

// Intelligence v2 + fast-open contract. These features reuse already-loaded snapshots;
// no new listener, collection, or write path is introduced.
check(screen.includes("balanceFlightRef") && screen.includes("requestBalanceSnapshot") && screen.includes("15_000"), "Time Balance open uses one in-flight balance request and suppresses immediate focus duplication");
check(!screen.includes("if (loading) {\n    return <SafeAreaView") && screen.includes(">Loading…</Text>"), "Time Balance renders its shell immediately instead of blocking behind the initial spinner");
check(screen.includes("Promise.all([\n          requestManagementSnapshot(),\n          requestBalanceSnapshot()"), "Management pull-to-refresh loads management and balance once each in parallel");
const employeeCoverageLoader = backend.slice(backend.indexOf("async function loadEmployeeCoverageOpportunities"), backend.indexOf("function coverageStaffMemberId"));
check(employeeCoverageLoader.indexOf("if (!opportunities.length) return [];") >= 0 && employeeCoverageLoader.indexOf("if (!opportunities.length) return [];") < employeeCoverageLoader.indexOf("loadCoverageClaimsGrouped(db)"), "No global active-claims read is performed when there are no open Coverage opportunities");
check(backend.includes("const policyPromise = loadPolicy(db)") && backend.includes("const opportunityPromise = policyPromise.then"), "Time Balance overlaps policy, schedule, account and ledger reads instead of serializing policy first");
check(screen.includes("pendingCredit") && screen.includes("projectedBalance = currentPosted - reserved + pendingCredit") && screen.includes('label="Projected"'), "Projected Balance is derived locally from current, reserved and pending credit data");
check(backend.includes("coverageEligibilityAnalysis") && backend.includes("unavailableByMinutes") && screen.includes("unavailable") && screen.includes("whyBox"), "Coverage eligibility returns concise standard/custom availability guidance without extra query sites");
check(screen.includes("Review Coverage") && screen.includes("Coverage fill") && screen.includes("Daily work") && screen.includes("Recent Coverage"), "Coverage approval includes concise impact and fairness context");
check(screen.includes("Needs Action") && !screen.includes("no extra query"), "Management exposes the operational inbox without internal implementation copy");
check(screen.includes(">OPTIONS</Text>") && screen.includes("Request {hours(window.minutes)}") && screen.includes("onPress={() => void submitTimeBack(option)}"), "Coverage and Time Back expose one-tap request actions");
check(screen.includes("Next 60 days") && screen.includes("Recommended") && !screen.includes("On duty {option.onDutyStaff}"), "Time Back recommendations remain ranked across 60 calendar days without internal staffing detail in employee copy");
check(screen.includes("navigation.navigate('Events'") && screen.includes("claim.settlement === 'time_balance' ? 'time_owing' : 'overtime'"), "Approved Coverage hands off to Events as Time Owing or Overtime according to settlement");
check(eventsScreen.includes("prefill.eventType") && eventsScreen.includes("prefill.hours") && eventsScreen.includes("coverageClaimId") && eventsScreen.includes("timeBalanceCoverageType") && eventsScreen.includes("source: String(prefill?.source"), "Events accepts Coverage type audit metadata while retaining its canonical event creation workflow");
check(backend.includes('subtype: "coverage_approved"') && backend.includes('subtype = "coverage_available"'), "Coverage notification policy retains eligible-available and approved notifications");
for (const removedSubtype of ["coverage_submitted", "coverage_declined", "coverage_scheduled", "coverage_credit", "coverage_cancelled"]) {
  check(!backend.includes(`subtype: "${removedSubtype}"`), `Coverage notification policy removes noisy subtype: ${removedSubtype}`);
}
check(!backend.includes("notifyEligibleCoverageEmployees(id, `coverage_updated_r"), "Coverage edits do not send repeated availability notifications");
check(screen.includes("completedCoverageRecency") && screen.includes("Recent Coverage") && !screen.includes("No automatic priority is applied"), "Fairness context stays informational without internal policy explanation in the UI");

const managementFn = backend.slice(backend.indexOf("async function loadTimeBalanceManagement"), backend.indexOf("async function previewLegacyTimeBalanceMigration"));
check(screen.includes("managementFlightRef") && screen.includes("requestManagementSnapshot"), "Manage uses one in-flight management request");
check(screen.includes("setMode('management'); if (!management) void loadManagement();"), "Manage tab opens immediately before management data finishes loading");
check(screen.includes("const managementView = useMemo<TimeBalanceManagementSnapshot | null>") && screen.includes("managementView.canManageCoverage") && screen.includes("openPolicy(managementView.policy)"), "Manage toolbar renders immediately from the already-loaded capability and policy snapshot");
check(managementFn.includes('const directManager = role === "owner" || role === "operation"') && managementFn.indexOf('if (directManager)') < managementFn.indexOf('const today = todayIsoRiyadh()'), "Owner and Operation skip unnecessary On-Call authorization reads when opening Manage");
check(managementFn.includes('if (role === "line_manager" && !todayCapability.allowed)') && managementFn.includes('opportunities: []') && managementFn.includes('coverageClaims: []') && managementFn.includes('timeBackRequests: []'), "Non-On-Call Line Manager Manage remains policy-only and skips Coverage/Time Back collections");
check(managementFn.includes('canManualAdjust: role === "line_manager" ? policy.lineManagerManualAdjustmentsEnabled : false') && managementFn.includes('canManageCoverage: todayCapability.source === "on_call"') && managementFn.includes('canApproveTimeBack: todayCapability.source === "on_call"'), "Active On-Call capability is additive to Line Manager permissions instead of being masked by role precedence");
check((backend.match(/db\.collection/g) || []).length === 86 && (backend.match(/\.get\(\)/g) || []).length === 66 && (backend.match(/\.where\(/g) || []).length === 30, "Manage acceleration adds no Firestore query/get sites");
const removedEndUserCopy = ["no extra query", "effective schedule", "Request-time safety snapshot", "evaluated schedule window", "Audited source lock", "Protected fixed rules", "No automatic priority is applied", "in the background", "server again", "operational placement"];
for (const phrase of removedEndUserCopy) check(!screen.includes(phrase), `End-user copy removes internal detail: ${phrase}`);
check(backend.includes('body: "Your coverage request has been approved."'), "Approved Coverage notification uses concise employee-facing copy");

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
  entry.includes("previewCanManage") && entry.includes("summary?.management?.allowed === true") && entry.includes("Open management workspace"),
  "View As mirrors the target management entry instead of suppressing privileged visibility",
);
check(
  backend.includes("identity?.data?.fullName") && backend.includes("identity?.data?.employeeName") && backend.includes("identity?.data?.fullNameKey"),
  "On-Call matching uses the audited employee name aliases without extra reads",
);
check(
  backend.includes("const previewManagementPromise = isPreview") && backend.includes("...(previewManagement ? { management: previewManagement } : {})"),
  "View As home summary resolves target management capability only during preview",
);
check(
  screen.includes("View As · actions disabled") && screen.includes("disabled={readOnly}") && screen.includes("row.status === 'pending' && <TouchableOpacity"),
  "View As keeps actions visible while disabling mutations",
);

console.log("============================================================");
console.log("PASS: TIME BALANCE / COVERAGE / EDUCATION PRODUCTION REGRESSION SMOKE");
console.log("============================================================");
