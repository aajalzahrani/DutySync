"use strict";

const path = require("path");

const root = path.resolve(__dirname, "..");
const pulse = require(path.join(root, "functions", "operationsPulseReadModel.js"));

let assertions = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  assertions += 1;
  console.log(`PASS: ${message}`);
}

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

const date = "2026-08-30";
const employee = {
  employeeId: "001",
  employeeIdNormalized: "001",
  employeeName: "Sequence Staff",
  rosterType: "cc",
  area: "cc",
  category: "cc",
  shift: "day",
  shiftCode: "D1",
};

const roster = {
  cc: {
    counts: { ccDay: 1, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 0 },
    onDutyStaffDay: [employee],
    onDutyStaffNight: [],
    coverageStaff: [],
  },
};

const settings = {
  ccAreas: {},
  gcAreas: {},
  erArea: { minDay: 0, minNight: 0 },
  ccIdealCount: 0,
  gcIdealCount: 0,
  erIdealCount: 0,
};

function move(id, sequence, area, source, target, createdAtMillis) {
  return model.__debug.normalizeEvent(id, {
    employeeId: "001",
    employeeIdNormalized: "001",
    employeeName: "Sequence Staff",
    eventType: "code_change",
    eventTypeLabel: "Code Change",
    status: "operation_closed",
    startDate: date,
    endDate: date,
    affectedDates: [date],
    shift: "day",
    area,
    originalShiftCode: source,
    newShiftCode: target,
    codeChangeSequence: sequence,
    createdAt: { toMillis: () => createdAtMillis },
  });
}

// Intentionally insert in the wrong object/document-ID order. Runtime must follow
// codeChangeSequence, not Firestore document ID or map insertion order.
const events = {
  a_last_document_id: move("a_last_document_id", 3, "er", "DG3", "D50", 300),
  z_first_document_id: move("z_first_document_id", 1, "cc", "D1", "D2", 100),
  m_middle_document_id: move("m_middle_document_id", 2, "gc", "D2", "DG3", 200),
};

const result = model.__debug.computeDayDocument({
  date,
  engine: { roster, events, loadStats: {} },
}, settings, null);

const point = (group) => result.computed.coveragePoints.find((item) => item.group === group && item.shift === "day");
assert(point("cc")?.actual === 0, "sequential Code Changes remove the employee from CC");
assert(point("gc")?.actual === 0, "the intermediate GC movement does not remain as final staffing");
assert(point("er")?.actual === 1, "the final Code Change places the employee in ER");

const reportMoves = result.computed.eventReport.filter((item) => item.eventType === "code_change");
assert(reportMoves.length === 3, "all three Code Changes remain visible in the Event Report");
assert(
  reportMoves.map((item) => item.id).join(",") === "z_first_document_id,m_middle_document_id,a_last_document_id",
  "Operations Pulse orders multiple Code Changes by authoritative movement sequence"
);
assert(
  reportMoves.map((item) => item.codeChangeSequence).join(",") === "1,2,3",
  "Operations Pulse preserves Code Change sequence metadata"
);

console.log(`events-multi-code-change-pulse-smoke: ${assertions} assertions passed`);
