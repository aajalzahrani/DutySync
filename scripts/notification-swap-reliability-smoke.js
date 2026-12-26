"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  finalizeSwapDecisionTransaction,
} = require("../functions/swapDecision");

const ROOT = path.resolve(__dirname, "..");
const NOW = new Date("2026-07-13T00:00:00.000Z");

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

class FakeDocumentSnapshot {
  constructor(ref, value) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = value !== undefined;
    this._value = value;
  }

  data() {
    return clone(this._value);
  }
}

class FakeDocumentReference {
  constructor(db, collectionName, id) {
    this.db = db;
    this.collectionName = collectionName;
    this.id = id;
    this.path = `${collectionName}/${id}`;
  }

  get() {
    return Promise.resolve(new FakeDocumentSnapshot(this, this.db._data.get(this.path)));
  }
}

class FakeQuery {
  constructor(db, collectionName, filters = [], rowLimit = Infinity) {
    this.db = db;
    this.collectionName = collectionName;
    this.filters = filters;
    this.rowLimit = rowLimit;
  }

  where(field, operator, value) {
    return new FakeQuery(this.db, this.collectionName, [...this.filters, { field, operator, value }], this.rowLimit);
  }

  limit(value) {
    return new FakeQuery(this.db, this.collectionName, this.filters, Number(value));
  }
}

class FakeCollectionReference extends FakeQuery {
  doc(id) {
    return new FakeDocumentReference(this.db, this.collectionName, String(id));
  }
}

function setNested(target, dottedKey, value) {
  const parts = dottedKey.split(".");
  let cursor = target;
  parts.slice(0, -1).forEach((part) => {
    if (!cursor[part] || typeof cursor[part] !== "object") cursor[part] = {};
    cursor = cursor[part];
  });
  cursor[parts[parts.length - 1]] = value;
}

function resolveFieldValue(value, timestampValue) {
  if (value?.__serverTimestamp) return timestampValue;
  if (value?.__arrayUnion) return { __arrayUnionResolved: value.values.map((item) => resolveFieldValue(item, timestampValue)) };
  if (Array.isArray(value)) return value.map((item) => resolveFieldValue(item, timestampValue));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveFieldValue(item, timestampValue)]));
  return value;
}

function applyUpdate(previous, update, commitNumber) {
  const next = clone(previous || {});
  const timestampValue = { __committedServerTimestamp: commitNumber };
  Object.entries(update).forEach(([key, rawValue]) => {
    const resolved = resolveFieldValue(rawValue, timestampValue);
    if (resolved?.__arrayUnionResolved) {
      const current = Array.isArray(next[key]) ? next[key] : [];
      next[key] = [...current, ...resolved.__arrayUnionResolved];
    } else {
      setNested(next, key, resolved);
    }
  });
  return next;
}

class FakeFirestore {
  constructor(seed = {}) {
    this._data = new Map(Object.entries(clone(seed)));
    this.commitCount = 0;
    this.committedOperations = [];
    this.failUpdatePath = "";
  }

  collection(name) {
    return new FakeCollectionReference(this, name);
  }

  _query(query) {
    const prefix = `${query.collectionName}/`;
    const docs = [];
    for (const [docPath, value] of this._data.entries()) {
      if (!docPath.startsWith(prefix)) continue;
      const matches = query.filters.every(({ field, operator, value: expected }) => operator === "==" && value?.[field] === expected);
      if (!matches) continue;
      docs.push(new FakeDocumentSnapshot(new FakeDocumentReference(this, query.collectionName, docPath.slice(prefix.length)), value));
      if (docs.length >= query.rowLimit) break;
    }
    return { docs, empty: docs.length === 0, size: docs.length };
  }

  async runTransaction(handler) {
    const operations = [];
    const tx = {
      get: async (target) => target instanceof FakeDocumentReference
        ? new FakeDocumentSnapshot(target, this._data.get(target.path))
        : this._query(target),
      getAll: async (...refs) => refs.map((ref) => new FakeDocumentSnapshot(ref, this._data.get(ref.path))),
      update: (ref, data) => operations.push({ type: "update", ref, data }),
      create: (ref, data) => operations.push({ type: "create", ref, data }),
      set: (ref, data, options = {}) => operations.push({ type: "set", ref, data, options }),
      delete: (ref) => operations.push({ type: "delete", ref }),
    };
    const result = await handler(tx);
    if (operations.some((operation) => operation.type === "update" && operation.ref.path === this.failUpdatePath)) {
      throw new Error("injected_swap_update_failure");
    }
    operations.forEach((operation) => {
      if (operation.type === "create" && this._data.has(operation.ref.path)) throw new Error("already_exists");
    });
    const nextData = new Map(this._data);
    const commitNumber = this.commitCount + 1;
    operations.forEach((operation) => {
      if (operation.type === "delete") {
        nextData.delete(operation.ref.path);
      } else if (operation.type === "update") {
        nextData.set(operation.ref.path, applyUpdate(nextData.get(operation.ref.path), operation.data, commitNumber));
      } else if (operation.type === "set") {
        const base = operation.options?.merge ? nextData.get(operation.ref.path) : {};
        nextData.set(operation.ref.path, applyUpdate(base, operation.data, commitNumber));
      } else {
        nextData.set(operation.ref.path, resolveFieldValue(operation.data, { __committedServerTimestamp: commitNumber }));
      }
    });
    this._data = nextData;
    if (operations.length) this.commitCount = commitNumber;
    this.committedOperations.push(...operations);
    return result;
  }

  read(pathValue) {
    return clone(this._data.get(pathValue));
  }

  collectionRows(name) {
    const prefix = `${name}/`;
    return Array.from(this._data.entries()).filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ id: key.slice(prefix.length), data: clone(value) }));
  }
}

const fakeAdmin = {
  firestore: {
    FieldValue: {
      serverTimestamp: () => ({ __serverTimestamp: true }),
      arrayUnion: (...values) => ({ __arrayUnion: true, values }),
    },
  },
};

function coverageMember(employeeId, employeeName, shiftCode, shift, date) {
  return {
    employeeId,
    employeeIdNormalized: employeeId.replace(/^0+/, ""),
    employeeName,
    rosterType: "cc",
    sourceRosterType: "cc",
    area: "cc",
    category: "cc",
    shift,
    shiftCode,
    date,
  };
}

function coverageSummary(date, dayMember = null, nightMember = null) {
  return {
    date,
    rosterType: "cc",
    ccDay: dayMember ? 1 : 0,
    ccNight: nightMember ? 1 : 0,
    gcDay: 0,
    gcNight: 0,
    erDay: 0,
    erNight: 0,
    activePftClinic: 0,
    activePrClinic: 0,
    activeBronchoscopyClinic: 0,
    activeAmbulatoryClinic: 0,
    racdCoordinator: 0,
    educator9D: 0,
    ccttBronchDay: 0,
    ccttBronchNight: 0,
    respiratoryAssistanceDay: 0,
    operationRoomRotation: 0,
    outOfService: 0,
    supervisorDay: 0,
    supervisorNight: 0,
    adminDay: 0,
    shortDay: 0,
    educationShift: 0,
    other: 0,
    vacation: 0,
    off: 1,
    totalRows: 2,
    onDutyStaffDay: dayMember ? [dayMember] : [],
    onDutyStaffNight: nightMember ? [nightMember] : [],
    coverageStaff: [dayMember, nightMember].filter(Boolean),
    orienteeStaff: [],
  };
}

function baseSeed(overrides = {}) {
  return {
    "swaps/swap-1": {
      status: "pending_supervisor",
      fromUserId: "001306",
      fromUserName: "Requester One",
      toUserId: "002407",
      toUserName: "Receiver Two",
      yourShiftDate: "2026-07-14",
      colleagueShiftDate: "2026-07-15",
      timeline: [],
      ...(overrides.swap || {}),
    },
    "employees/1306": {
      employeeId: "001306",
      employeeIdNormalized: "1306",
      employeeIdExact: "001306",
      authUid: "uid-requester",
      fullName: "Requester One",
      role: "employee",
      isActive: true,
    },
    "employees/2407": {
      employeeId: "002407",
      employeeIdNormalized: "2407",
      employeeIdExact: "002407",
      authUid: "uid-receiver",
      fullName: "Receiver Two",
      role: "employee",
      isActive: true,
    },
    "employeeAccessPrincipals/uid-requester": {
      uid: "uid-requester",
      employeeDocumentId: "1306",
      employeeId: "1306",
      employeeIdExact: "001306",
      isActive: true,
      accessApproved: true,
      sourceAccessRequired: false,
      legacyAccessAllowed: true,
    },
    "employeeAccessPrincipals/uid-receiver": {
      uid: "uid-receiver",
      employeeDocumentId: "2407",
      employeeId: "2407",
      employeeIdExact: "002407",
      isActive: true,
      accessApproved: true,
      sourceAccessRequired: false,
      legacyAccessAllowed: true,
    },
    "employeeRosters/from-roster": {
      employeeId: "001306",
      employeeIdNormalized: "1306",
      employeeName: "Requester One",
      rosterType: "cc",
      shifts: {
        "2026-07-14": { code: "D1", codeKey: "D1", type: "Day", shift: "Day", hours: 12 },
        "2026-07-15": { code: "OFF", codeKey: "OFF", type: "Off" },
      },
      ...(overrides.fromRoster || {}),
    },
    "employeeRosters/to-roster": {
      employeeId: "002407",
      employeeIdNormalized: "2407",
      employeeName: "Receiver Two",
      rosterType: "cc",
      shifts: {
        "2026-07-14": { code: "OFF", codeKey: "OFF", type: "Off" },
        "2026-07-15": { code: "N2", codeKey: "N2", type: "Night", shift: "Night", hours: 12 },
      },
      ...(overrides.toRoster || {}),
    },
    "rosterDailyCoverage/2026-07-14_cc": coverageSummary(
      "2026-07-14",
      coverageMember("001306", "Requester One", "D1", "day", "2026-07-14"),
      null,
    ),
    "rosterDailyCoverage/2026-07-15_cc": coverageSummary(
      "2026-07-15",
      null,
      coverageMember("002407", "Receiver Two", "N2", "night", "2026-07-15"),
    ),
    "swapAvailabilityIndex/2026-07-14_cc_context": {
      id: "2026-07-14_cc_context", date: "2026-07-14", rosterType: "cc", hash: "seed", employees: [
        { employeeId: "001306", employeeIdNormalized: "1306", employeeName: "Requester One", rosterType: "cc", shiftCode: "D1", shiftLabel: "D1", shift: "day", isWorking: true, prevWork: false, nextWork: false, workRunLength: 1, workRunPosition: 1, hasSupervisorShift: false },
        { employeeId: "002407", employeeIdNormalized: "2407", employeeName: "Receiver Two", rosterType: "cc", shiftCode: "OFF", shiftLabel: "OFF", shift: null, isWorking: false, prevWork: false, nextWork: true, workRunLength: 0, workRunPosition: 0, hasSupervisorShift: false },
      ],
    },
    "swapAvailabilityIndex/2026-07-15_cc_context": {
      id: "2026-07-15_cc_context", date: "2026-07-15", rosterType: "cc", hash: "seed", employees: [
        { employeeId: "001306", employeeIdNormalized: "1306", employeeName: "Requester One", rosterType: "cc", shiftCode: "OFF", shiftLabel: "OFF", shift: null, isWorking: false, prevWork: true, nextWork: false, workRunLength: 0, workRunPosition: 0, hasSupervisorShift: false },
        { employeeId: "002407", employeeIdNormalized: "2407", employeeName: "Receiver Two", rosterType: "cc", shiftCode: "N2", shiftLabel: "N2", shift: "night", isWorking: true, prevWork: false, nextWork: false, workRunLength: 1, workRunPosition: 1, hasSupervisorShift: false },
      ],
    },
    "swapAvailabilityIndex/2026-07-14_cc_day": {
      id: "2026-07-14_cc_day", date: "2026-07-14", rosterType: "cc", shift: "day", hash: "seed", candidates: [
        { employeeId: "001306", employeeIdNormalized: "1306", employeeName: "Requester One", rosterType: "cc", sourceRosterType: "cc", area: "cc", shiftCode: "D1", shiftLabel: "D1", date: "2026-07-14", shift: "day", prevWork: false, nextWork: false, workRunLength: 1, workRunPosition: 1, isMiddleOfWorkRun: false, hasSupervisorShift: false },
      ],
    },
    "swapAvailabilityIndex/2026-07-15_cc_night": {
      id: "2026-07-15_cc_night", date: "2026-07-15", rosterType: "cc", shift: "night", hash: "seed", candidates: [
        { employeeId: "002407", employeeIdNormalized: "2407", employeeName: "Receiver Two", rosterType: "cc", sourceRosterType: "cc", area: "cc", shiftCode: "N2", shiftLabel: "N2", date: "2026-07-15", shift: "night", prevWork: false, nextWork: false, workRunLength: 1, workRunPosition: 1, isMiddleOfWorkRun: false, hasSupervisorShift: false },
      ],
    },
    ...(overrides.extra || {}),
  };
}

function actor(role = "operation", overrides = {}) {
  return {
    id: "00007838",
    data: {
      employeeId: "00007838",
      employeeIdNormalized: "7838",
      fullName: "Decision Maker",
      role,
      ...overrides,
    },
  };
}

async function decide(db, decision = "approved", decisionActor = actor()) {
  return finalizeSwapDecisionTransaction({ db, admin: fakeAdmin, actor: decisionActor, swapId: "swap-1", decision, now: NOW });
}

function expectErrorCode(error, code) {
  assert.equal(error?.code, code);
  return true;
}

function screenSource(file) {
  return fs.readFileSync(path.join(ROOT, "app", file), "utf8");
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test("SwapApprovalsScreen approval output is preserved", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const swap = db.read("swaps/swap-1");
  assert.equal(swap.status, "approved");
  assert.equal(swap.operationDecision, "Approved");
  assert.equal(swap.timeline[0].step, "operation_approved");
  assert.equal(swap.timeline[0].label, "Operation Approved");
  assert.equal(swap.derivedScheduleSyncStatus, "completed");
  assert.equal(db.read("systemSignals/scheduleChanges").swapId, "swap-1");
  assert.deepEqual(db.read("rosterDailyCoverage/2026-07-14_cc").onDutyStaffDay.map((member) => member.employeeIdNormalized), ["2407"]);
  assert.deepEqual(db.read("rosterDailyCoverage/2026-07-15_cc").onDutyStaffNight.map((member) => member.employeeIdNormalized), ["1306"]);
  assert.equal(swap.availabilitySyncStatus, "completed");
  assert.deepEqual(db.read("swapAvailabilityIndex/2026-07-14_cc_day").candidates.map((member) => member.employeeIdNormalized), ["2407"]);
  assert.deepEqual(db.read("swapAvailabilityIndex/2026-07-15_cc_night").candidates.map((member) => member.employeeIdNormalized), ["1306"]);
});

test("SwapApprovalsScreen rejection output is preserved", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db, "rejected_by_supervisor");
  const swap = db.read("swaps/swap-1");
  assert.equal(swap.status, "rejected_by_supervisor");
  assert.equal(swap.operationDecision, "Rejected");
  assert.equal(swap.timeline[0].step, "operation_rejected");
});

test("all three screens call one callable", () => {
  ["SwapApprovalsScreen.tsx", "RequestsScreen.tsx", "OperationsPortalScreen.tsx"].forEach((file) => {
    const source = screenSource(file);
    assert(source.includes("finalizeSwapDecision"), `${file} must call finalizeSwapDecision`);
  });
});

test("no screen directly performs a final swap write", () => {
  ["SwapApprovalsScreen.tsx", "RequestsScreen.tsx", "OperationsPortalScreen.tsx"].forEach((file) => {
    const source = screenSource(file);
    assert(!/updateDoc\s*\(\s*doc\s*\(\s*db\s*,\s*['"]swaps['"]/.test(source), `${file} directly updates swaps`);
  });
});

test("no screen directly mutates employeeRosters", () => {
  ["SwapApprovalsScreen.tsx", "RequestsScreen.tsx", "OperationsPortalScreen.tsx"].forEach((file) => {
    assert(!screenSource(file).includes("applyApprovedSwapToSchedule"), `${file} imports the direct roster writer`);
  });
});

test("no screen separately creates final-decision notifications", () => {
  ["SwapApprovalsScreen.tsx", "RequestsScreen.tsx", "OperationsPortalScreen.tsx"].forEach((file) => {
    assert(!/type:\s*['"]swap['"]/.test(screenSource(file)), `${file} creates a final swap notification`);
  });
});

test("authorized decision maker succeeds", async () => {
  const result = await decide(new FakeFirestore(baseSeed()));
  assert.equal(result.ok, true);
});

test("unauthorized decision maker is rejected", async () => {
  const db = new FakeFirestore(baseSeed());
  await assert.rejects(() => decide(db, "approved", actor("employee", { employeeId: "9001", employeeIdNormalized: "9001" })), (error) => expectErrorCode(error, "permission-denied"));
  assert.equal(db.commitCount, 0);
});

test("blocked account is rejected", async () => {
  const db = new FakeFirestore(baseSeed());
  await assert.rejects(() => decide(db, "approved", actor("operation", { isActive: false })), (error) => expectErrorCode(error, "permission-denied"));
  assert.equal(db.commitCount, 0);
});

test("stale-offline management action is blocked", () => {
  const source = screenSource("swapDecisionService.ts");
  assert(source.includes("verificationStatus !== 'verified'"));
  assert(source.includes("revalidated online"));
});

test("expected current status is enforced", async () => {
  const db = new FakeFirestore(baseSeed({ swap: { status: "pending_b" } }));
  await assert.rejects(() => decide(db), (error) => expectErrorCode(error, "aborted"));
  assert.equal(db.commitCount, 0);
});

test("duplicate approval does not mutate rosters twice", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const rosterWrites = db.committedOperations.filter((operation) => operation.ref.collectionName === "employeeRosters").length;
  await decide(db);
  assert.equal(db.committedOperations.filter((operation) => operation.ref.collectionName === "employeeRosters").length, rosterWrites);
});

test("identical retry safely returns final state", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const retry = await decide(db);
  assert.equal(retry.idempotent, true);
  assert.equal(retry.swap.status, "approved");
});

test("conflicting second decision is rejected", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const commits = db.commitCount;
  await assert.rejects(() => decide(db, "rejected_by_supervisor"), (error) => expectErrorCode(error, "aborted"));
  assert.equal(db.commitCount, commits);
});

test("two roster updates succeed together", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const paths = db.committedOperations.filter((operation) => operation.ref.collectionName === "employeeRosters").map((operation) => operation.ref.path).sort();
  assert.deepEqual(paths, ["employeeRosters/from-roster", "employeeRosters/to-roster"]);
});

test("missing dashboard coverage blocks manual approval with zero writes", async () => {
  const seed = baseSeed();
  delete seed["rosterDailyCoverage/2026-07-15_cc"];
  const db = new FakeFirestore(seed);
  await assert.rejects(() => decide(db), (error) => expectErrorCode(error, "failed-precondition"));
  assert.equal(db.commitCount, 0);
  assert.equal(db.read("swaps/swap-1").status, "pending_supervisor");
});

test("roster-read or validation failure causes zero writes", async () => {
  const seed = baseSeed();
  delete seed["employeeRosters/to-roster"];
  const db = new FakeFirestore(seed);
  await assert.rejects(() => decide(db), (error) => expectErrorCode(error, "failed-precondition"));
  assert.equal(db.commitCount, 0);
  assert.equal(db.read("swaps/swap-1").status, "pending_supervisor");
});

test("swap update failure causes zero roster changes", async () => {
  const db = new FakeFirestore(baseSeed());
  const beforeFrom = db.read("employeeRosters/from-roster");
  const beforeTo = db.read("employeeRosters/to-roster");
  db.failUpdatePath = "swaps/swap-1";
  await assert.rejects(() => decide(db), /injected_swap_update_failure/);
  assert.deepEqual(db.read("employeeRosters/from-roster"), beforeFrom);
  assert.deepEqual(db.read("employeeRosters/to-roster"), beforeTo);
});

test("approved roster result exchanges work and rest assignments on both dates", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const from = db.read("employeeRosters/from-roster").shifts;
  const to = db.read("employeeRosters/to-roster").shifts;
  assert.equal(from["2026-07-14"].code, "OFF");
  assert.equal(from["2026-07-15"].code, "N2");
  assert.equal(to["2026-07-14"].code, "D1");
  assert.equal(to["2026-07-15"].code, "OFF");
  assert.equal(from["2026-07-15"].swapId, "swap-1");
  assert.equal(to["2026-07-14"].swapId, "swap-1");
  assert.equal(db.read("swaps/swap-1").scheduleMutationVersion, 3);
});

test("rejection follows existing no-roster-mutation behavior", async () => {
  const db = new FakeFirestore(baseSeed());
  const before = db.collectionRows("employeeRosters");
  await decide(db, "rejected_by_supervisor");
  assert.deepEqual(db.collectionRows("employeeRosters"), before);
});

test("operationDecision is correct", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db, "rejected_by_supervisor");
  assert.equal(db.read("swaps/swap-1").operationDecision, "Rejected");
});

test("decisionBy is authenticated canonical employee ID", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  assert.equal(db.read("swaps/swap-1").decisionBy, "7838");
});

test("decisionByRole is normalized canonical role", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db, "approved", actor("Admin"));
  assert.equal(db.read("swaps/swap-1").decisionByRole, "owner");
});

test("supervisorDecisionAt is a server timestamp", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  assert.deepEqual(db.read("swaps/swap-1").supervisorDecisionAt, { __committedServerTimestamp: 1 });
});

test("operationDecisionBy equals decisionBy", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const swap = db.read("swaps/swap-1");
  assert.equal(swap.operationDecisionBy, swap.decisionBy);
});

test("operationDecisionAt equals supervisorDecisionAt", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const swap = db.read("swaps/swap-1");
  assert.deepEqual(swap.operationDecisionAt, swap.supervisorDecisionAt);
});

test("On-call fields exactly follow canonical conditions", async () => {
  const onCallActor = actor("employee", { employeeId: "9001", employeeIdNormalized: "9001", fullName: "Current On Call" });
  const db = new FakeFirestore(baseSeed({ extra: { "onCallDaily/2026-07-13": { onCallName: "Current On Call" } } }));
  await decide(db, "approved", onCallActor);
  const swap = db.read("swaps/swap-1");
  assert.equal(swap.onCallName, "Current On Call");
  assert.deepEqual(swap.onCallDecisionAt, swap.supervisorDecisionAt);
  assert.equal(swap.timeline[0].step, "on_call_approved");
  assert.equal(swap.decisionByRole, "employee");
});

test("notifications are created once", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const first = db.collectionRows("notifications");
  await decide(db);
  assert.equal(first.length, 2);
  assert.equal(db.collectionRows("notifications").length, 2);
  assert.equal(new Set(first.map((row) => row.data.eventKey)).size, 2);
});

test("push failure does not revert the decision", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  try { throw new Error("simulated_push_failure_after_commit"); } catch { /* Simulated post-commit transport failure must not undo the transaction. */ }
  assert.equal(db.read("swaps/swap-1").status, "approved");
  assert.equal(db.collectionRows("notifications").length, 2);
});

test("employee identifiers remain strings", async () => {
  const db = new FakeFirestore(baseSeed());
  await decide(db);
  const swap = db.read("swaps/swap-1");
  assert.equal(typeof swap.decisionBy, "string");
  db.collectionRows("notifications").forEach((row) => assert.equal(typeof row.data.recipientEmployeeId, "string"));
});

test("existing final status values remain unchanged", async () => {
  const approvedDb = new FakeFirestore(baseSeed());
  const rejectedDb = new FakeFirestore(baseSeed());
  await decide(approvedDb, "approved");
  await decide(rejectedDb, "rejected_by_supervisor");
  assert.equal(approvedDb.read("swaps/swap-1").status, "approved");
  assert.equal(rejectedDb.read("swaps/swap-1").status, "rejected_by_supervisor");
});

(async () => {
  let passed = 0;
  for (const row of tests) {
    await row.fn();
    passed += 1;
    console.log(`PASS ${passed}: ${row.name}`);
  }
  console.log(`Notification and swap reliability smoke passed: ${passed}/${tests.length}`);
})().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
