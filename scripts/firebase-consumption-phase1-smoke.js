#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

function noUndefined(value, seen = new Set()) {
  if (value === undefined) return false;
  if (value === null || typeof value !== "object") return true;
  if (seen.has(value)) return true;
  seen.add(value);
  if (Array.isArray(value)) return value.every((item) => noUndefined(item, seen));
  return Object.values(value).every((item) => noUndefined(item, seen));
}

const dashboard = read("app/OperationsDashboardScreen.tsx");
const experience = read("app/dashboard/OperationsDashboardExperience.tsx");
const functionsIndex = read("functions/index.js");
const pulseSource = read("functions/operationsPulseReadModel.js");

for (const forbidden of [
  "loadLiveRequestsSnapshot",
  "requestsSnapshot",
  "dashboard-request-grid",
  "RequestStat",
  "StatusBarRow",
  "ACTIONABLE_SWAP_STATUSES",
  "collection(db, 'requests')",
  "collection(db, 'swaps')",
  "summaries', 'dashboard_current'",
]) {
  assert.equal(dashboard.includes(forbidden), false, `Dashboard reporting residue must be absent: ${forbidden}`);
}

assert.equal(experience.includes("pendingRequests"), false, "Dashboard hero must not receive a Request counter.");
assert.equal(experience.includes('label="Requests"'), false, "Dashboard hero must not render a Request signal.");
assert.match(dashboard, /title="Operational Signals"/);
assert.match(dashboard, /subtitle="Schedule freshness and publishing tools"/);
assert.match(dashboard, /return subscribeScheduleSignals\(/, 'Dashboard delegates schedule invalidation to the version-aware service.');
assert.match(read('app/versionedScheduleReader.ts'), /doc\(db, 'systemSignals', 'scheduleChanges'\)/, 'Shared service retains legacy schedule signals.');
require('./consumption-schedule-invalidation-behavior.cjs');

for (const forbidden of [
  "DASHBOARD_SUMMARY_REF",
  "emptyDashboardRequestsSnapshot",
  "summarizeRequestDoc",
  "summarizeSwapDoc",
  "rebuildDashboardRequestsSnapshot",
  "ensureDashboardRequestsSnapshotInitialized",
  "applyDashboardRequestsSnapshotDelta",
  "syncDashboardRequestsSummaryOnRequestWrite",
  "syncDashboardRequestsSummaryOnSwapWrite",
  "dashboard_current",
]) {
  assert.equal(functionsIndex.includes(forbidden), false, `Dashboard-only backend aggregation residue must be absent: ${forbidden}`);
}

assert.match(functionsIndex, /exports\.createSwapRequest/, "Underlying Shift Swap product export remains.");
assert.match(pulseSource, /syncOperationsPulseOnRequestWrite/, "Operations Pulse request domain remains because it is not Dashboard reporting.");
assert.match(pulseSource, /syncOperationsPulseOnSwapWrite/, "Operations Pulse swap domain remains because it is not Dashboard reporting.");
assert.match(pulseSource, /\.\.\.\(sequence > 0 \? \{ codeChangeSequence: sequence \} : \{\}\)/, "Optional codeChangeSequence is omitted when absent/non-positive.");
assert.equal((pulseSource.match(/stableClone\(computeDayDocument\(/g) || []).length, 5, "Every Operations Pulse day-document write sanitizes the computed payload at the Firestore boundary.");

const pulse = require(path.join(ROOT, "functions", "operationsPulseReadModel.js"));
class FakeHttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fakeFunctions = { https: { HttpsError: FakeHttpsError } };
const fakeFunctionsV1 = {
  runWith: () => ({
    https: { onCall: (handler) => handler },
    firestore: { document: () => ({ onWrite: (handler) => handler }) },
  }),
};
const fakeDb = { collection: () => ({ doc: () => ({}) }) };
const model = pulse.createOperationsPulseReadModel({
  functions: fakeFunctions,
  functionsV1: fakeFunctionsV1,
  admin: {},
  db: fakeDb,
  normalizeRole: (value) => String(value || "").trim().toLowerCase(),
  evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => "2026-08-30",
  normalizeCallableInvocation: (data, context) => ({ payload: data || {}, context: context || {} }),
  planBaseline: null,
});

const settings = {
  ccAreas: { GICU: { minDay: 1, minNight: 1 } },
  gcAreas: {},
  erArea: { minDay: 1, minNight: 1 },
  ccIdealCount: 1,
  gcIdealCount: 1,
  erIdealCount: 1,
};
const roster = {
  cc: {
    counts: { ccDay: 1, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 0 },
    onDutyStaffDay: [{
      employeeId: "001",
      employeeIdNormalized: "1",
      employeeName: "A Staff",
      area: "cc",
      category: "cc",
      shift: "day",
      shiftCode: "D1",
    }],
    onDutyStaffNight: [],
    coverageStaff: [],
  },
};

const legacyMissingSequence = {
  id: "legacy-no-sequence",
  employeeId: "001",
  employeeIdNormalized: "1",
  employeeName: "A Staff",
  eventType: "early_leave",
  eventTypeLabel: "Early Leave",
  status: "operation_closed",
  startDate: "2026-08-30",
  endDate: "2026-08-30",
  affectedDates: ["2026-08-30"],
  shift: "day",
  area: "cc",
  originalShiftCode: "D1",
  newShiftCode: "",
  code: "",
  hours: 0,
  createdAtMillis: 1,
};

const legacyComputed = model.__debug.computeDayDocument({
  date: "2026-08-30",
  engine: { roster, loadStats: {}, events: { legacy: legacyMissingSequence } },
}, settings, null);

const legacyReport = legacyComputed.computed.eventReport.find((item) => item.id === "legacy-no-sequence");
assert.ok(legacyReport, "Legacy Event Report row exists.");
assert.equal(Object.prototype.hasOwnProperty.call(legacyReport, "codeChangeSequence"), false, "Missing optional codeChangeSequence is omitted.");
assert.equal(noUndefined(legacyComputed), true, "Legacy Operations Pulse computed payload contains no nested undefined.");

const sequenced = model.__debug.normalizeEvent("seq-3", {
  employeeId: "001",
  employeeName: "A Staff",
  eventType: "code_change",
  eventTypeLabel: "Code Change",
  status: "operation_closed",
  startDate: "2026-08-30",
  endDate: "2026-08-30",
  affectedDates: ["2026-08-30"],
  shift: "day",
  area: "cc",
  originalShiftCode: "D1",
  newShiftCode: "D2",
  codeChangeSequence: 3,
});
const sequencedComputed = model.__debug.computeDayDocument({
  date: "2026-08-30",
  engine: { roster, loadStats: {}, events: { seq: sequenced } },
}, settings, null);
const sequencedReport = sequencedComputed.computed.eventReport.find((item) => item.id === "seq-3");
assert.equal(sequencedReport?.codeChangeSequence, 3, "Present canonical codeChangeSequence is preserved.");

console.log("DUTYSYNC FIREBASE CONSUMPTION PHASE 1 SMOKE: PASS");
