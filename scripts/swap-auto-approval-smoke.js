"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  closeStartedSwapRequests,
  createSwapRequestTransaction,
  validateSmartSwapDiscovery,
  reconcileLegacySwapAcceptanceTransaction,
  respondToSwapTransaction,
  shouldReconcileLegacyAcceptanceWrite,
} = require("../functions/swapDecision");
const { normalizeSwapAutoApprovalSettings } = require("../functions/swapAutoApproval");

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function getPath(object, path) {
  return String(path || "").split(".").reduce((current, key) => current == null ? undefined : current[key], object);
}

function setPath(object, path, value) {
  const keys = String(path || "").split(".");
  let current = object;
  keys.slice(0, -1).forEach((key) => {
    if (!current[key] || typeof current[key] !== "object" || Array.isArray(current[key])) current[key] = {};
    current = current[key];
  });
  current[keys[keys.length - 1]] = value;
}

function applyValue(previous, value) {
  if (value && value.__fieldValue === "arrayUnion") {
    const result = Array.isArray(previous) ? [...previous] : [];
    value.values.forEach((item) => {
      const encoded = JSON.stringify(item);
      if (!result.some((existing) => JSON.stringify(existing) === encoded)) result.push(clone(item));
    });
    return result;
  }
  if (value && value.__fieldValue === "serverTimestamp") return "SERVER_TIMESTAMP";
  return clone(value);
}

class DocumentSnapshot {
  constructor(ref, value) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = value !== undefined;
    this._value = value;
  }
  data() {
    return this.exists ? clone(this._value) : undefined;
  }
}

class QuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

class DocumentReference {
  constructor(db, collectionName, id) {
    this.db = db;
    this.collectionName = collectionName;
    this.id = id;
    this.path = `${collectionName}/${id}`;
  }
  async get() {
    return this.db._docSnapshot(this);
  }
}

class Query {
  constructor(db, collectionName, filters = [], max = Infinity) {
    this.db = db;
    this.collectionName = collectionName;
    this.filters = filters;
    this.max = max;
  }
  where(field, operator, value) {
    assert(["==", "<="].includes(operator));
    return new Query(this.db, this.collectionName, [...this.filters, { field, operator, value }], this.max);
  }
  limit(max) {
    return new Query(this.db, this.collectionName, this.filters, max);
  }
  async get() {
    return this.db._querySnapshot(this);
  }
}

class CollectionReference extends Query {
  doc(id) {
    const resolved = id || `auto_${String(++this.db._autoId).padStart(4, "0")}`;
    return new DocumentReference(this.db, this.collectionName, resolved);
  }
}

class Transaction {
  constructor(db) {
    this.db = db;
    this.writes = [];
  }
  async get(target) {
    if (target instanceof DocumentReference) return this.db._docSnapshot(target);
    if (target instanceof Query) return this.db._querySnapshot(target);
    throw new Error("Unsupported transaction read target");
  }
  async getAll(...refs) {
    return Promise.all(refs.map((ref) => this.get(ref)));
  }
  create(ref, data) {
    if (this.db._store.has(ref.path)) throw new Error(`already-exists:${ref.path}`);
    this.writes.push({ type: "create", ref, data: clone(data) });
  }
  update(ref, patch) {
    this.writes.push({ type: "update", ref, data: patch });
  }
  set(ref, data, options = {}) {
    this.writes.push({ type: "set", ref, data, options });
  }
  delete(ref) {
    this.writes.push({ type: "delete", ref });
  }
  commit() {
    this.writes.forEach((write) => {
      if (write.type === "delete") {
        this.db._store.delete(write.ref.path);
        return;
      }
      if (write.type === "create") {
        const created = {};
        Object.entries(write.data || {}).forEach(([key, value]) => setPath(created, key, applyValue(undefined, value)));
        this.db._store.set(write.ref.path, created);
        return;
      }
      if (write.type === "set") {
        const current = write.options?.merge ? clone(this.db._store.get(write.ref.path) || {}) : {};
        Object.entries(write.data || {}).forEach(([path, value]) => setPath(current, path, applyValue(getPath(current, path), value)));
        this.db._store.set(write.ref.path, current);
        return;
      }
      const current = clone(this.db._store.get(write.ref.path) || {});
      Object.entries(write.data || {}).forEach(([path, value]) => {
        setPath(current, path, applyValue(getPath(current, path), value));
      });
      this.db._store.set(write.ref.path, current);
    });
  }
}

class MockFirestore {
  constructor(seed = {}) {
    this._store = new Map(Object.entries(seed).map(([path, value]) => [path, clone(value)]));
    this._autoId = 0;
  }
  collection(name) {
    return new CollectionReference(this, name);
  }
  async runTransaction(work) {
    const tx = new Transaction(this);
    const result = await work(tx);
    tx.commit();
    return result;
  }
  _docSnapshot(ref) {
    return new DocumentSnapshot(ref, this._store.get(ref.path));
  }
  _querySnapshot(query) {
    const prefix = `${query.collectionName}/`;
    const rows = [];
    for (const [path, data] of this._store.entries()) {
      if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) continue;
      const matches = query.filters.every(({ field, operator, value }) => {
        const actual = getPath(data, field);
        if (operator === "<=") return actual <= value;
        return actual === value;
      });
      if (!matches) continue;
      const id = path.slice(prefix.length);
      rows.push(new DocumentSnapshot(new DocumentReference(this, query.collectionName, id), data));
      if (rows.length >= query.max) break;
    }
    return new QuerySnapshot(rows);
  }
  data(path) {
    return clone(this._store.get(path));
  }
  patch(path, update) {
    const current = clone(this._store.get(path) || {});
    Object.entries(update).forEach(([key, value]) => setPath(current, key, clone(value)));
    this._store.set(path, current);
  }
  entries(prefix = "") {
    return Array.from(this._store.entries())
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, value]) => [path, clone(value)]);
  }
}

const admin = {
  firestore: {
    FieldValue: {
      serverTimestamp: () => ({ __fieldValue: "serverTimestamp" }),
      arrayUnion: (...values) => ({ __fieldValue: "arrayUnion", values }),
    },
    Timestamp: {
      fromDate: (value) => value.toISOString(),
    },
  },
};

function shift(code, type = "Day") {
  return {
    code,
    codeKey: code,
    type,
    label: code,
    rosterType: "cc",
    sourceRosterType: "cc",
    period: 8,
    year: 2026,
  };
}

function roster(employeeId, pattern) {
  const shifts = {};
  Object.entries(pattern).forEach(([date, code]) => {
    shifts[date] = shift(code, String(code).startsWith("N") ? "Night" : "Day");
  });
  return {
    rosterType: "cc",
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: `Employee ${employeeId}`,
    period: 8,
    year: 2026,
    shifts,
  };
}

function coverageMember(employeeId, employeeName, shiftCode, shift) {
  return {
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName,
    rosterType: "cc",
    sourceRosterType: "cc",
    area: "cc",
    category: "cc",
    shift,
    shiftCode,
    date: shift === "night" ? "2026-08-13" : "2026-08-10",
  };
}

function coverageSummary(date, dayEmployeeId = "", nightEmployeeId = "") {
  const dayMember = dayEmployeeId ? coverageMember(dayEmployeeId, `Employee ${dayEmployeeId}`, "D", "day") : null;
  const nightMember = nightEmployeeId ? coverageMember(nightEmployeeId, `Employee ${nightEmployeeId}`, "N", "night") : null;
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

// R3: The notification producer requires a currently verified UID principal.
// The test's employee rows alone are no longer recipient authority.
function seedVerifiedNotificationPrincipal(seed, employeeDocumentId) {
  const row = seed[`employees/${employeeDocumentId}`];
  assert(row && row.employeeId, 'A seeded employee is required for notification authority');
  const uid = `uid_${employeeDocumentId}`;
  const employeeIdExact = String(row.employeeId);
  row.authUid = uid;
  row.employeeIdExact = employeeIdExact;
  seed[`employeeAccessPrincipals/${uid}`] = {
    uid,
    employeeId: String(row.employeeIdNormalized || row.employeeId),
    employeeIdExact,
    employeeDocumentId,
    role: row.role,
    isActive: true,
    accessApproved: true,
    manuallyDisabled: false,
    sourceAccessRequired: true,
    sourceRecordEligible: true,
    accessStartsAt: null,
    accessEndsAt: null,
  };
}

function baseSeed(autoApprovalEnabled) {
  const dates = [];
  for (let day = 7; day <= 18; day += 1) dates.push(`2026-08-${String(day).padStart(2, "0")}`);
  const aCodes = {
    "2026-08-07": "OFF",
    "2026-08-08": "D",
    "2026-08-09": "D",
    "2026-08-10": "D",
    "2026-08-11": "OFF",
    "2026-08-12": "OFF",
    "2026-08-13": "OFF",
    "2026-08-14": "D",
    "2026-08-15": "D",
    "2026-08-16": "OFF",
    "2026-08-17": "OFF",
    "2026-08-18": "D",
  };
  const bCodes = {
    "2026-08-07": "D",
    "2026-08-08": "OFF",
    "2026-08-09": "OFF",
    "2026-08-10": "OFF",
    "2026-08-11": "N",
    "2026-08-12": "N",
    "2026-08-13": "D",
    "2026-08-14": "OFF",
    "2026-08-15": "D",
    "2026-08-16": "D",
    "2026-08-17": "OFF",
    "2026-08-18": "OFF",
  };
  dates.forEach((date) => {
    if (!aCodes[date]) aCodes[date] = "OFF";
    if (!bCodes[date]) bCodes[date] = "OFF";
  });
  const seed = {
    "systemSettings/swapAutoApproval": {
      configVersion: 2,
      autoApprovalEnabled,
      smartSwapsOnly: true,
      fallbackToOperation: true,
      allowSameDaySwap: false,
      minimumLeadHours: 1,
      closeAtShiftStart: true,
    },
    "settings/personnelFile": { enabled: false, enforcement: { enabled: false, blockSwap: false } },
    "employees/1001": { employeeId: "1001", employeeIdNormalized: "1001", fullName: "Requester", role: "employee", isActive: true },
    "employees/1002": { employeeId: "1002", employeeIdNormalized: "1002", fullName: "Receiver", role: "employee", isActive: true },
    "employees/9001": { employeeId: "9001", employeeIdNormalized: "9001", fullName: "Operation User", role: "operation", isActive: true },
    "employeeRosters/cc_1001_2026_p8": roster("1001", aCodes),
    "employeeRosters/cc_1002_2026_p8": roster("1002", bCodes),
    "rosterDailyCoverage/2026-08-10_cc": coverageSummary("2026-08-10", "1001", ""),
    "rosterDailyCoverage/2026-08-13_cc": coverageSummary("2026-08-13", "1002", ""),
  };

  const workState = (code) => ({
    isWorking: String(code).toUpperCase() !== "OFF",
    shift: String(code).toUpperCase().startsWith("N") ? "night" : String(code).toUpperCase() === "OFF" ? null : "day",
  });
  dates.forEach((date) => {
    const aState = workState(aCodes[date]);
    const bState = workState(bCodes[date]);
    const employees = [
      { employeeId: "1001", employeeIdNormalized: "1001", employeeName: "Employee 1001", rosterType: "cc", shiftCode: aCodes[date], shiftLabel: aCodes[date], shift: aState.shift, isWorking: aState.isWorking, prevWork: false, nextWork: false, workRunLength: 0, workRunPosition: 0, hasSupervisorShift: false },
      { employeeId: "1002", employeeIdNormalized: "1002", employeeName: "Employee 1002", rosterType: "cc", shiftCode: bCodes[date], shiftLabel: bCodes[date], shift: bState.shift, isWorking: bState.isWorking, prevWork: false, nextWork: false, workRunLength: 0, workRunPosition: 0, hasSupervisorShift: false },
    ];
    seed[`swapAvailabilityIndex/${date}_cc_context`] = { id: `${date}_cc_context`, date, rosterType: "cc", sourceFile: "smoke.xlsx", employees, hash: "seed" };
    ["day", "night"].forEach((shiftKey) => {
      const candidates = employees.filter((employee) => employee.isWorking && employee.shift === shiftKey).map((employee) => ({
        employeeId: employee.employeeId, employeeIdNormalized: employee.employeeIdNormalized, employeeName: employee.employeeName, rosterType: "cc", sourceRosterType: "cc", area: "cc", shiftCode: employee.shiftCode, shiftLabel: employee.shiftLabel, date, shift: shiftKey, prevWork: false, nextWork: false, workRunLength: 0, workRunPosition: 0, isMiddleOfWorkRun: false, hasSupervisorShift: false,
      }));
      if (candidates.length) seed[`swapAvailabilityIndex/${date}_cc_${shiftKey}`] = { id: `${date}_cc_${shiftKey}`, date, rosterType: "cc", shift: shiftKey, sourceFile: "smoke.xlsx", candidates, hash: "seed" };
    });
  });
  ['1001', '1002', '9001'].forEach((id) => seedVerifiedNotificationPrincipal(seed, id));
  return seed;
}


function linkedSeed(autoApprovalEnabled = true) {
  const seed = baseSeed(autoApprovalEnabled);
  seed["employees/1003"] = { employeeId: "1003", employeeIdNormalized: "1003", fullName: "Receiver C", role: "employee", isActive: true };
  seedVerifiedNotificationPrincipal(seed, '1003');
  const allDates = [];
  for (let day = 4; day <= 24; day += 1) allDates.push(`2026-08-${String(day).padStart(2, "0")}`);
  const requesterRoster = seed["employeeRosters/cc_1001_2026_p8"];
  const receiverBRoster = seed["employeeRosters/cc_1002_2026_p8"];
  allDates.forEach((date) => {
    if (!requesterRoster.shifts[date]) requesterRoster.shifts[date] = shift("OFF");
    if (!receiverBRoster.shifts[date]) receiverBRoster.shifts[date] = shift("OFF");
  });
  requesterRoster.shifts["2026-08-20"] = shift("D");
  requesterRoster.shifts["2026-08-21"] = shift("D");
  const cWorkDates = new Set(["2026-08-13", "2026-08-14", "2026-08-15", "2026-08-16", "2026-08-19"]);
  const cCodes = Object.fromEntries(allDates.map((date) => [date, cWorkDates.has(date) ? "D" : "OFF"]));
  seed["employeeRosters/cc_1003_2026_p8"] = roster("1003", cCodes);

  function rowFor(id, name, code) {
    const normalized = String(code || "OFF").toUpperCase();
    const working = normalized !== "OFF";
    const shiftKey = normalized.startsWith("N") ? "night" : working ? "day" : null;
    return {
      employeeId: id,
      employeeIdNormalized: id,
      employeeName: name,
      rosterType: "cc",
      sourceRosterType: "cc",
      area: "cc",
      shiftCode: normalized,
      shiftLabel: normalized,
      shift: shiftKey,
      isWorking: working,
      prevWork: false,
      nextWork: false,
      workRunLength: 0,
      workRunPosition: 0,
      isMiddleOfWorkRun: false,
      hasSupervisorShift: false,
    };
  }

  allDates.forEach((date) => {
    const aCode = requesterRoster.shifts[date]?.code || "OFF";
    const bCode = receiverBRoster.shifts[date]?.code || "OFF";
    const cCode = cCodes[date] || "OFF";
    const employees = [rowFor("1001", "Employee 1001", aCode), rowFor("1002", "Employee 1002", bCode), rowFor("1003", "Employee 1003", cCode)];
    seed[`swapAvailabilityIndex/${date}_cc_context`] = { id: `${date}_cc_context`, date, rosterType: "cc", sourceFile: "linked-smoke.xlsx", employees, hash: "linked-seed" };
    ["day", "night"].forEach((shiftKey) => {
      const candidates = employees.filter((employee) => employee.isWorking && employee.shift === shiftKey).map((employee) => ({ ...employee, date }));
      const key = `swapAvailabilityIndex/${date}_cc_${shiftKey}`;
      if (candidates.length) seed[key] = { id: `${date}_cc_${shiftKey}`, date, rosterType: "cc", shift: shiftKey, sourceFile: "linked-smoke.xlsx", candidates, hash: "linked-seed" };
      else delete seed[key];
    });
  });

  seed["rosterDailyCoverage/2026-08-10_cc"] = coverageSummary("2026-08-10", "1001", "");
  seed["rosterDailyCoverage/2026-08-13_cc"] = coverageSummary("2026-08-13", "1002", "");
  seed["rosterDailyCoverage/2026-08-16_cc"] = coverageSummary("2026-08-16", "1003", "");
  seed["rosterDailyCoverage/2026-08-18_cc"] = coverageSummary("2026-08-18", "1001", "");
  return seed;
}

const LINKED_CREATE_PAYLOAD = {
  requestMode: "smart",
  requestShape: "linked",
  linkedLegs: [
    { toUserId: "1002", yourShiftDate: "2026-08-10", colleagueShiftDate: "2026-08-13" },
    { toUserId: "1003", yourShiftDate: "2026-08-18", colleagueShiftDate: "2026-08-16" },
  ],
  note: "Linked smoke test",
};

async function createLinked(db, now = NOW) {
  return createSwapRequestTransaction({
    db,
    admin,
    actor: actor("1001", "Requester"),
    payload: LINKED_CREATE_PAYLOAD,
    now,
  });
}

function actor(employeeId, fullName) {
  return {
    id: employeeId,
    callerUid: `uid_${employeeId}`,
    data: { employeeId, employeeIdNormalized: employeeId, fullName, role: "employee", isActive: true },
  };
}

const NOW = new Date("2026-08-05T12:00:00Z");
const CREATE_PAYLOAD = {
  toUserId: "1002",
  yourShiftDate: "2026-08-10",
  colleagueShiftDate: "2026-08-13",
  requestMode: "smart",
  note: "Smoke test",
};

async function create(db, requestMode = "smart") {
  return createSwapRequestTransaction({
    db,
    admin,
    actor: actor("1001", "Requester"),
    payload: { ...CREATE_PAYLOAD, requestMode },
    now: NOW,
  });
}


function legacyAccept(db, swapId, count = 1, base = new Date("2026-08-05T12:05:00Z")) {
  const before = db.data(`swaps/${swapId}`);
  const timeline = Array.isArray(before.timeline) ? [...before.timeline] : [];
  for (let index = 0; index < count; index += 1) {
    const at = new Date(base.getTime() + index * 9000).toISOString();
    timeline.push({
      step: "employee_accepted",
      label: "Employee Accepted",
      by: "Receiver",
      note: "",
      at,
    });
  }
  db.patch(`swaps/${swapId}`, {
    status: "pending_supervisor",
    employeeBResponse: "Accepted",
    respondedByBAt: timeline.at(-1)?.at || base.toISOString(),
    updatedAt: timeline.at(-1)?.at || base.toISOString(),
    timeline,
  });
  return { before, after: db.data(`swaps/${swapId}`) };
}

function employeeAcceptedCount(swap) {
  return (Array.isArray(swap?.timeline) ? swap.timeline : []).filter((event) => (
    String(event?.step || "").trim().toLowerCase() === "employee_accepted"
    || String(event?.label || "").trim().toLowerCase() === "employee accepted"
  )).length;
}

function sourceContractChecks() {
  const root = path.resolve(__dirname, "..");
  const indexSource = fs.readFileSync(path.join(root, "functions", "index.js"), "utf8");
  const inboxSource = fs.readFileSync(path.join(root, "app", "SwapInboxScreen.tsx"), "utf8");
  const requestSource = fs.readFileSync(path.join(root, "app", "SwapRequestScreen.tsx"), "utf8");
  const approvalsSource = fs.readFileSync(path.join(root, "app", "SwapApprovalsScreen.tsx"), "utf8");
  assert(indexSource.includes("exports.createSwapRequest"));
  assert(indexSource.includes("exports.respondToSwap"));
  assert(indexSource.includes("exports.reconcileLegacySwapAcceptance"));
  assert(indexSource.includes("shouldReconcileLegacyAcceptanceWrite"));
  assert(indexSource.includes("reconcileLegacySwapAcceptanceTransaction"));
  assert(indexSource.includes("exports.getSwapAutoApprovalSettings"));
  assert(indexSource.includes("exports.setSwapAutoApprovalEnabled"));
  assert(indexSource.includes("exports.closeStartedSwapRequests"));
  assert(indexSource.includes("Only Owner can manage Swap Auto Approval"));
  assert(indexSource.includes("role !== 'owner'"));
  assert(inboxSource.includes("respondToSwap(item.id, 'accept')"));
  assert(!inboxSource.includes("updateDoc(doc(db, 'swaps'"));
  assert(requestSource.includes("await createSwapRequest("));
  assert(requestSource.includes("requestShape: 'linked'"));
  assert(!requestSource.includes("checkPersonnelFileRequestAllowed"));
  assert(!requestSource.includes("addDoc(collection(db, 'swaps'"));
  assert(approvalsSource.includes("Swap Auto Approval"));
  assert(approvalsSource.includes("role === 'owner'"));
  assert(indexSource.includes("swapDerivedScheduleSync"));
  assert(approvalsSource.includes("Recent Swap History"));
  const swapDecisionSource = fs.readFileSync(path.join(root, "functions", "swapDecision.js"), "utf8");
  assert(swapDecisionSource.includes("swapOpenDeadlines"));
  assert(swapDecisionSource.includes('const SWAP_ACCEPTANCE_GUARD_COLLECTION = "swapAcceptanceGuardStates"'));
  assert(swapDecisionSource.includes('"respond_to_swap_callable"'));
  assert(swapDecisionSource.includes('"legacy_acceptance_reconciliation"'));
  assert(fs.readFileSync(path.join(root, "functions", "swapAutoApproval.js"), "utf8").includes("SWAP_AUTO_APPROVAL_CONFIG_VERSION"));
  assert(fs.readFileSync(path.join(root, "functions", "swapAutoApproval.js"), "utf8").includes("smartShiftGroupMatch"));
  assert(requestSource.includes("smartShiftType"));
  assert(requestSource.includes("primarySuggestions"));
  const suggestionsSource = fs.readFileSync(path.join(root, "app", "useSwapSuggestions.ts"), "utf8");
  assert(!suggestionsSource.includes("VALIDATION_RADIUS_DAYS"));
  assert(suggestionsSource.includes("_context"));
  assert(suggestionsSource.includes("validateSmartSwapCandidates"));
  assert(suggestionsSource.includes("setCandidates([])"));
  assert(suggestionsSource.includes("setStale(true)"));
  assert(indexSource.includes("discoveryOnly"));
  assert(swapDecisionSource.includes("validateSmartSwapDiscovery"));
  assert(approvalsSource.includes("1-Hour Cutoff"));
}

async function run() {
  sourceContractChecks();
  assert.equal(normalizeSwapAutoApprovalSettings({ autoApprovalEnabled: true }).autoApprovalEnabled, false);
  assert.equal(normalizeSwapAutoApprovalSettings({ configVersion: 2, autoApprovalEnabled: true }).autoApprovalEnabled, true);


  // Smart discovery is read-only and fail-closed against the authoritative Single validator.
  {
    const db = new MockFirestore(baseSeed(true));
    const eligible = await validateSmartSwapDiscovery({
      db,
      actor: actor("1001", "Requester"),
      payload: {
        requestShape: "single",
        candidates: [{
          key: "1002",
          toUserId: "1002",
          yourShiftDate: "2026-08-10",
          colleagueShiftDate: "2026-08-13",
        }],
      },
      now: NOW,
    });
    assert.deepEqual(eligible.eligibleKeys, ["1002"]);
    assert.equal(db.entries("swaps/").length, 0);

    const insideCutoff = await validateSmartSwapDiscovery({
      db,
      actor: actor("1001", "Requester"),
      payload: {
        requestShape: "single",
        candidates: [{
          key: "1002",
          toUserId: "1002",
          yourShiftDate: "2026-08-10",
          colleagueShiftDate: "2026-08-13",
        }],
      },
      now: new Date("2026-08-10T03:30:00Z"),
    });
    assert.deepEqual(insideCutoff.eligibleKeys, []);

    const started = await validateSmartSwapDiscovery({
      db,
      actor: actor("1001", "Requester"),
      payload: {
        requestShape: "single",
        candidates: [{
          key: "1002",
          toUserId: "1002",
          yourShiftDate: "2026-08-10",
          colleagueShiftDate: "2026-08-13",
        }],
      },
      now: new Date("2026-08-10T04:01:00Z"),
    });
    assert.deepEqual(started.eligibleKeys, []);
  }

  // Linked discovery validates the full A+B+C package, not two independent legs.
  {
    const db = new MockFirestore(linkedSeed(true));
    const eligible = await validateSmartSwapDiscovery({
      db,
      actor: actor("1001", "Requester"),
      payload: {
        requestShape: "linked",
        candidates: [{ key: "linked", linkedLegs: LINKED_CREATE_PAYLOAD.linkedLegs }],
      },
      now: NOW,
    });
    assert.deepEqual(eligible.eligibleKeys, ["linked"]);
    assert.equal(db.entries("swaps/").length, 0);

    const duplicateReceiver = await validateSmartSwapDiscovery({
      db,
      actor: actor("1001", "Requester"),
      payload: {
        requestShape: "linked",
        candidates: [{
          key: "invalid-linked",
          linkedLegs: [
            LINKED_CREATE_PAYLOAD.linkedLegs[0],
            { ...LINKED_CREATE_PAYLOAD.linkedLegs[1], toUserId: "1002" },
          ],
        }],
      },
      now: NOW,
    });
    assert.deepEqual(duplicateReceiver.eligibleKeys, []);
  }

  {
    const seed = baseSeed(true);
    const receiverRoster = seed["employeeRosters/cc_1002_2026_p8"];
    receiverRoster.shifts["2026-08-13"] = shift("N", "Night");
    const context = seed["swapAvailabilityIndex/2026-08-13_cc_context"].employees;
    const receiverContext = context.find((item) => item.employeeIdNormalized === "1002");
    receiverContext.shiftCode = "N";
    receiverContext.shiftLabel = "N";
    receiverContext.shift = "night";
    receiverContext.isWorking = true;
    seed["swapAvailabilityIndex/2026-08-13_cc_night"] = {
      id: "2026-08-13_cc_night",
      date: "2026-08-13",
      rosterType: "cc",
      shift: "night",
      sourceFile: "smoke.xlsx",
      candidates: [{
        employeeId: "1002",
        employeeIdNormalized: "1002",
        employeeName: "Employee 1002",
        rosterType: "cc",
        sourceRosterType: "cc",
        area: "cc",
        shiftCode: "N",
        shiftLabel: "N",
        date: "2026-08-13",
        shift: "night",
        prevWork: false,
        nextWork: false,
        workRunLength: 0,
        workRunPosition: 0,
        isMiddleOfWorkRun: false,
        hasSupervisorShift: false,
      }],
      hash: "seed",
    };

    const smartDb = new MockFirestore(seed);
    await assert.rejects(
      () => createSwapRequestTransaction({
        db: smartDb,
        admin,
        actor: actor("1001", "Requester"),
        payload: CREATE_PAYLOAD,
        now: NOW,
      }),
      (error) => error && error.code === "failed-precondition" && /same shift group/i.test(error.message)
    );

    const manualDb = new MockFirestore(seed);
    const manualCreated = await createSwapRequestTransaction({
      db: manualDb,
      admin,
      actor: actor("1001", "Requester"),
      payload: { ...CREATE_PAYLOAD, requestMode: "manual" },
      now: NOW,
    });
    assert.equal(manualCreated.swap.requestMode, "manual");
  }

  {
    const seed = baseSeed(true);
    seed["orienteeManualAssignments/assignment_1"] = {
      status: "active",
      date: "2026-08-10",
      orienteeEmployeeId: "3001",
      orienteeEmployeeIdNormalized: "3001",
      orienteeName: "Orientee One",
      orienteeCode: "O1",
      trainerEmployeeId: "1001",
      trainerEmployeeIdNormalized: "1001",
      trainerName: "Requester",
      targetArea: "cc",
      targetShift: "day",
    };
    const db = new MockFirestore(seed);
    const created = await create(db);
    assert.equal(created.serverValidatedSmartSwap, true);
    assert.equal(created.autoApprovalCandidate, true);
    assert.equal(db.data(`swaps/${created.swapId}`).serverValidatedSmartSwap, true);
    assert.equal(db.data(`swaps/${created.swapId}`).status, "pending_b");
    assert.equal(db.data(`swaps/${created.swapId}`).autoApprovalLeadHours, 1);
    assert.equal(db.data(`swaps/${created.swapId}`).closesAtShiftStart, true);
    assert.equal(db.data(`swaps/${created.swapId}`).earliestShiftStartAt, "2026-08-10T04:00:00.000Z");
    assert.equal(db.data(`swaps/${created.swapId}`).autoApprovalCutoffAt, "2026-08-10T03:00:00.000Z");
    assert.equal(db.data(`swapOpenDeadlines/${created.swapId}`).earliestShiftStartAt, "2026-08-10T04:00:00.000Z");
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "auto_approved");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "approved");
    assert.equal(db.data(`swapOpenDeadlines/${created.swapId}`), undefined);
    const requesterRoster = db.data("employeeRosters/cc_1001_2026_p8").shifts;
    const receiverRoster = db.data("employeeRosters/cc_1002_2026_p8").shifts;
    assert.equal(requesterRoster["2026-08-10"].code, "OFF");
    assert.equal(requesterRoster["2026-08-13"].code, "D");
    assert.equal(receiverRoster["2026-08-10"].code, "D");
    assert.equal(receiverRoster["2026-08-13"].code, "OFF");
    assert.equal(db.data(`swaps/${created.swapId}`).scheduleMutationVersion, 3);
    assert.equal(db.data(`swaps/${created.swapId}`).derivedScheduleSyncStatus, "completed");
    assert.equal(db.data(`swaps/${created.swapId}`).availabilitySyncStatus, "completed");
    assert(db.data(`swaps/${created.swapId}`).availabilityDocumentIds.length > 0);
    assert.equal(db.data(`swaps/${created.swapId}`).orienteeReviewCount, 1);
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").lastScheduleChangeType, "swap");
    assert.equal(db.data("employeeRosters/cc_1002_2026_p8").lastScheduleChangeId, created.swapId);
    const coverageDay = db.data("rosterDailyCoverage/2026-08-10_cc");
    const coverageTarget = db.data("rosterDailyCoverage/2026-08-13_cc");
    assert.deepEqual(coverageDay.onDutyStaffDay.map((item) => item.employeeIdNormalized), ["1002"]);
    assert.deepEqual(coverageTarget.onDutyStaffDay.map((item) => item.employeeIdNormalized), ["1001"]);
    assert.equal(coverageDay.lastScheduleChangeId, created.swapId);
    assert.equal(db.data("systemSignals/scheduleChanges").swapId, created.swapId);
    assert(db.data("systemSignals/scheduleChanges").availabilityDocumentIds.length > 0);
    assert.deepEqual(db.data("swapAvailabilityIndex/2026-08-10_cc_day").candidates.map((item) => item.employeeIdNormalized), ["1002"]);
    assert.deepEqual(db.data("swapAvailabilityIndex/2026-08-13_cc_day").candidates.map((item) => item.employeeIdNormalized), ["1001"]);
    const context10 = db.data("swapAvailabilityIndex/2026-08-10_cc_context").employees;
    const context13 = db.data("swapAvailabilityIndex/2026-08-13_cc_context").employees;
    assert.equal(context10.find((item) => item.employeeIdNormalized === "1001").isWorking, false);
    assert.equal(context10.find((item) => item.employeeIdNormalized === "1002").isWorking, true);
    assert.equal(context13.find((item) => item.employeeIdNormalized === "1001").isWorking, true);
    assert.equal(context13.find((item) => item.employeeIdNormalized === "1002").isWorking, false);
    assert.equal(db.data("orienteeManualAssignments/assignment_1").status, "inactive");
    assert.equal(db.data("orienteeManualAssignments/assignment_1").reviewStatus, "needs_review");
    assert.equal(db.entries("orienteeAssignmentReviewQueue/").length, 1);
    const managementNotifications = db.entries("notifications/").filter(([, value]) => value.recipientEmployeeId === "9001");
    assert.equal(managementNotifications.length, 1);
    assert.equal(managementNotifications[0][1].targetRoute, "SwapApprovals");
    assert.equal(managementNotifications[0][1].recipientAuthUid, "uid_9001");
    assert.equal(managementNotifications[0][1].recipientEmployeeDocumentId, "9001");
    assert.equal(managementNotifications[0][1].recipientIdentitySchemaVersion, 2);
    const repeated = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(repeated.idempotent, true);
  }

  {
    const seed = baseSeed(true);
    seed["swapAvailabilityIndex/2026-08-13_cc_day"].candidates = [];
    const db = new MockFirestore(seed);
    const created = await create(db);
    assert.equal(created.serverValidatedSmartSwap, false);
    assert.equal(created.autoApprovalCandidate, false);
    assert(db.data(`swaps/${created.swapId}`).autoApprovalEvaluationAtCreation.reasons.includes("smart_candidate_not_verified"));
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.autoApprovalReason, "smart_swap_not_verified");
    assert.equal(stored.operationReviewReason, "smart_candidate_not_verified");
    assert(!String(stored.timeline.at(-1).note || "").includes("smart_candidate_not_verified"));
  }

  {
    const seed = baseSeed(true);
    delete seed["swapAvailabilityIndex/2026-08-12_cc_context"];
    const db = new MockFirestore(seed);
    const created = await create(db);
    assert.equal(created.serverValidatedSmartSwap, true);
    assert.equal(created.autoApprovalCandidate, false);
    assert(db.data(`swaps/${created.swapId}`).autoApprovalEvaluationAtCreation.reasons.includes("availability_context_missing"));
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).operationReviewReason, "availability_context_missing");
  }

  {
    const seed = baseSeed(false);
    seed["employees/1001"].employeeId = "001001";
    seed["employees/1002"].employeeId = "001002";
    const db = new MockFirestore(seed);
    const created = await createSwapRequestTransaction({
      db,
      admin,
      actor: actor("001001", "Requester"),
      payload: { ...CREATE_PAYLOAD, toUserId: "001002" },
      now: NOW,
    });
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.fromUserId, "001001");
    assert.equal(stored.fromUserIdNormalized, "1001");
    assert.equal(stored.toUserId, "001002");
    assert.equal(stored.toUserIdNormalized, "1002");
  }

  {
    const seed = baseSeed(true);
    delete seed["rosterDailyCoverage/2026-08-13_cc"];
    const db = new MockFirestore(seed);
    const created = await create(db);
    assert.equal(created.autoApprovalCandidate, false);
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert(accepted.validation.reasons.includes("coverage_documents_missing"));
  }

  {
    const db = new MockFirestore(baseSeed(false));
    const created = await create(db);
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "pending_supervisor");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "D");
  }

  {
    const seed = baseSeed(true);
    seed["employeeRosters/cc_1001_2026_p8"].shifts["2026-08-14"] = shift("OFF");
    const db = new MockFirestore(seed);
    const created = await create(db);
    assert.equal(created.serverValidatedSmartSwap, true);
    assert.equal(created.autoApprovalCandidate, false);
    assert(db.data(`swaps/${created.swapId}`).autoApprovalEvaluationAtCreation.reasons.includes("work_rest_pattern_invalid"));

    db.patch("employeeRosters/cc_1001_2026_p8", { "shifts.2026-08-14": shift("D") });
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "auto_approved");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "approved");
  }

  {
    const seed = baseSeed(true);
    seed["settings/personnelFile"] = {
      enabled: true,
      enforcement: { enabled: true, blockSwap: true },
      rules: { expiredBlocks: true, missingRequiredBlocks: true, nearlyExpiredBlocks: false, bookedDoesNotBlock: true },
      blockingCertificateKeys: { bls_certificate: true },
    };
    seed["personnelFiles/1001"] = {
      items: [{ certificateKey: "bls_certificate", status: "Expired", blocksSwap: true }],
    };
    const db = new MockFirestore(seed);
    await assert.rejects(
      () => create(db),
      (error) => error && error.code === "failed-precondition" && /Personnel File requirements must be resolved/i.test(error.message)
    );
  }

  {
    const seed = baseSeed(true);
    seed["settings/personnelFile"] = {
      enabled: true,
      enforcement: { enabled: true, blockSwap: true },
      rules: { expiredBlocks: true, missingRequiredBlocks: true, nearlyExpiredBlocks: false, bookedDoesNotBlock: true },
      blockingCertificateKeys: { bls_certificate: true },
    };
    seed["personnelFiles/1001"] = {
      items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }],
    };
    seed["personnelFiles/1002"] = {
      items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }],
    };
    const db = new MockFirestore(seed);
    const created = await create(db);
    db.patch("personnelFiles/1002", {
      items: [{ certificateKey: "bls_certificate", status: "Missing Required", blocksSwap: true }],
    });
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.operationReviewReason, "personnel_file_blocked");
    assert(stored.operationReviewHardReasons.includes("personnel_file_blocked"));
    assert.match(String(stored.timeline.at(-1).note || ""), /Personnel File requirements must be resolved/i);
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db, "manual");
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.serverValidatedSmartSwap, false);
    assert.equal(stored.autoApprovalCandidate, false);
    assert.equal(stored.autoApprovalReason, "manual_swap_requires_operation");
    assert.equal(stored.operationReviewReason, "manual_swap_requires_operation");
    assert.match(String(stored.timeline.at(-1).note || ""), /Manual Swap requests require Operation approval/i);
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    db.patch("employeeRosters/cc_1002_2026_p8", { "shifts.2026-08-13.code": "N2", "shifts.2026-08-13.codeKey": "N2" });
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert(accepted.validation.reasons.includes("schedule_changed_after_request"));
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    const rejected = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "reject",
      now: NOW,
    });
    assert.equal(rejected.outcome, "rejected");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "rejected_by_b");
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).finalStatus, "rejected_by_b");
    assert.equal(db.data(`swapOpenDeadlines/${created.swapId}`), undefined);
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await createSwapRequestTransaction({
      db,
      admin,
      actor: actor("1001", "Requester"),
      payload: CREATE_PAYLOAD,
      now: new Date("2026-08-09T14:30:00Z"),
    });
    assert.equal(created.autoApprovalCandidate, true);
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-10T03:00:00Z"),
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert.equal(accepted.validation.checks.leadTimeValid, false);
  }

  {
    const db = new MockFirestore(baseSeed(true));
    await assert.rejects(
      () => createSwapRequestTransaction({
        db,
        admin,
        actor: actor("1001", "Requester"),
        payload: { ...CREATE_PAYLOAD, colleagueShiftDate: CREATE_PAYLOAD.yourShiftDate },
        now: NOW,
      }),
      (error) => error && error.code === "failed-precondition" && /same date/i.test(error.message)
    );
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-10T04:01:00Z"),
    });
    assert.equal(accepted.outcome, "closed_shift_started");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "closed_shift_started");
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).finalStatus, "closed_shift_started");
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    const closed = await closeStartedSwapRequests({
      db,
      admin,
      now: new Date("2026-08-10T04:05:00Z"),
    });
    assert.equal(closed.scannedCount, 1);
    assert.equal(closed.closedCount, 1);
    assert.equal(db.data(`swaps/${created.swapId}`).status, "closed_shift_started");
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).source, "shift_start_closure");
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).finalStatus, "closed_shift_started");
    assert.equal(db.data(`swapOpenDeadlines/${created.swapId}`), undefined);
  }

  {
    const seed = baseSeed(true);
    seed["swapOpenDeadlines/stale_swap"] = {
      swapId: "stale_swap",
      earliestShiftStartAt: "2026-08-10T04:00:00.000Z",
    };
    seed["swaps/stale_swap"] = { status: "approved", earliestShiftStartAt: "2026-08-10T04:00:00.000Z" };
    const db = new MockFirestore(seed);
    const cleaned = await closeStartedSwapRequests({
      db,
      admin,
      now: new Date("2026-08-10T04:05:00Z"),
    });
    assert.equal(cleaned.cleanedCount, 1);
    assert.equal(db.data("swapOpenDeadlines/stale_swap"), undefined);
  }

  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    await assert.rejects(
      () => respondToSwapTransaction({
        db,
        admin,
        actor: actor("1001", "Requester"),
        swapId: created.swapId,
        response: "accept",
        now: NOW,
      }),
      (error) => error && error.code === "permission-denied"
    );
  }


  // Legacy-client direct acceptance is reconciled through the same server validation path.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    const transition = legacyAccept(db, created.swapId, 8);
    assert.equal(shouldReconcileLegacyAcceptanceWrite(transition.before, transition.after), true);

    const reconciled = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-05T12:07:00Z"),
    });
    assert.equal(reconciled.outcome, "auto_approved");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.status, "approved");
    assert.equal(stored.autoApproved, true);
    assert.equal(stored.autoApprovalEvaluation.source, "legacy_acceptance_reconciliation");
    assert.equal(stored.legacyAcceptanceReconciliation.state, "completed");
    assert.equal(stored.legacyAcceptanceReconciliation.finalStatus, "approved");
    assert.equal(stored.legacyAcceptanceReconciliation.observedEmployeeAcceptedCount, 8);
    assert.equal(stored.legacyAcceptanceReconciliation.suppressedDuplicateEmployeeAcceptedCount, 7);
    assert.equal(employeeAcceptedCount(stored), 1);
    const guardState = db.data(`swapAcceptanceGuardStates/${created.swapId}`);
    assert.equal(guardState.state, "completed");
    assert.equal(guardState.source, "legacy_acceptance_reconciliation");
    assert.equal(guardState.finalStatus, "approved");
    assert.equal(guardState.observedEmployeeAcceptedCount, 8);
    assert.equal(guardState.suppressedDuplicateEmployeeAcceptedCount, 7);

    const notificationCount = db.entries("notifications/").length;
    const requesterRoster = JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8"));
    const receiverRoster = JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8"));
    for (let index = 0; index < 7; index += 1) {
      const repeated = await reconcileLegacySwapAcceptanceTransaction({
        db,
        admin,
        swapId: created.swapId,
        now: new Date(`2026-08-05T12:${String(8 + index).padStart(2, "0")}:00Z`),
      });
      assert.equal(repeated.idempotent, true);
    }
    assert.equal(db.entries("notifications/").length, notificationCount);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8")), requesterRoster);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8")), receiverRoster);

    // A late legacy retry cannot regress a completed server Auto Approval.
    const regression = legacyAccept(db, created.swapId, 1, new Date("2026-08-05T12:30:00Z"));
    assert.equal(shouldReconcileLegacyAcceptanceWrite(regression.before, regression.after), true);
    const repaired = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-05T12:31:00Z"),
    });
    assert.equal(repaired.outcome, "terminal_status_repaired");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "approved");
    assert.equal(employeeAcceptedCount(db.data(`swaps/${created.swapId}`)), 1);
    assert.equal(db.entries("notifications/").length, notificationCount);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8")), requesterRoster);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8")), receiverRoster);
  }

  // Auto Approval OFF: legacy acceptance remains pending Operation with a friendly server reason.
  {
    const db = new MockFirestore(baseSeed(false));
    const created = await create(db);
    legacyAccept(db, created.swapId, 3);
    const result = await reconcileLegacySwapAcceptanceTransaction({ db, admin, swapId: created.swapId, now: NOW });
    assert.equal(result.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.status, "pending_supervisor");
    assert.equal(stored.operationReviewReason, "auto_approval_disabled");
    assert.equal(stored.legacyAcceptanceReconciliation.finalStatus, "pending_supervisor");
    assert.equal(employeeAcceptedCount(stored), 1);
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).finalStatus, "pending_supervisor");

    // Repeated old-client writes after reconciliation stay canonical without replaying notifications.
    const notificationCount = db.entries("notifications/").length;
    for (let index = 0; index < 4; index += 1) {
      const retry = legacyAccept(db, created.swapId, 1, new Date(`2026-08-05T13:${String(index).padStart(2, "0")}:00Z`));
      assert.equal(shouldReconcileLegacyAcceptanceWrite(retry.before, retry.after), true);
      const repaired = await reconcileLegacySwapAcceptanceTransaction({
        db,
        admin,
        swapId: created.swapId,
        now: new Date(`2026-08-05T13:${String(index).padStart(2, "0")}:30Z`),
      });
      assert.equal(repaired.outcome, "duplicate_acceptance_repaired");
      assert.equal(employeeAcceptedCount(db.data(`swaps/${created.swapId}`)), 1);
      assert.equal(db.entries("notifications/").length, notificationCount);
    }
  }

  // Personnel File is re-read at legacy acceptance time and can defer the swap.
  {
    const seed = baseSeed(true);
    seed["settings/personnelFile"] = {
      enabled: true,
      enforcement: { enabled: true, blockSwap: true },
      rules: { expiredBlocks: true, missingRequiredBlocks: true, nearlyExpiredBlocks: false, bookedDoesNotBlock: true },
      blockingCertificateKeys: { bls_certificate: true },
    };
    seed["personnelFiles/1001"] = { items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }] };
    seed["personnelFiles/1002"] = { items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }] };
    const db = new MockFirestore(seed);
    const created = await create(db);
    db.patch("personnelFiles/1002", { items: [{ certificateKey: "bls_certificate", status: "Expired", blocksSwap: true }] });
    legacyAccept(db, created.swapId, 2);
    const result = await reconcileLegacySwapAcceptanceTransaction({ db, admin, swapId: created.swapId, now: NOW });
    assert.equal(result.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.operationReviewReason, "personnel_file_blocked");
    assert(stored.operationReviewHardReasons.includes("personnel_file_blocked"));
    assert.equal(employeeAcceptedCount(stored), 1);
  }

  // One-hour cutoff is re-evaluated on the server for legacy acceptance.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    legacyAccept(db, created.swapId, 1, new Date("2026-08-10T02:59:00Z"));
    const result = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-10T03:00:00Z"),
    });
    assert.equal(result.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).operationReviewReason, "minimum_lead_time_not_met");
  }

  // Shift Started closes a legacy acceptance instead of approving or leaving it open.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    legacyAccept(db, created.swapId, 1, new Date("2026-08-10T04:00:30Z"));
    const result = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-10T04:01:00Z"),
    });
    assert.equal(result.outcome, "closed_shift_started");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.status, "closed_shift_started");
    assert.equal(stored.legacyAcceptanceReconciliation.finalStatus, "closed_shift_started");
    assert.equal(employeeAcceptedCount(stored), 1);
  }

  // Manual swaps never become Auto Approved through the legacy guard.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db, "manual");
    legacyAccept(db, created.swapId, 4);
    const result = await reconcileLegacySwapAcceptanceTransaction({ db, admin, swapId: created.swapId, now: NOW });
    assert.equal(result.outcome, "pending_operation");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.operationReviewReason, "manual_swap_requires_operation");
    assert.equal(stored.autoApproved, false);
    assert.equal(employeeAcceptedCount(stored), 1);
  }

  // A current-client pending Operation acceptance may wake the Firestore guard, but the
  // separate server-owned state makes that trigger idempotent without replaying side effects.
  {
    const db = new MockFirestore(baseSeed(false));
    const created = await create(db);
    const before = db.data(`swaps/${created.swapId}`);
    await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    const after = db.data(`swaps/${created.swapId}`);
    assert.equal(after.status, "pending_supervisor");
    assert(after.autoApprovalEvaluation);
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).source, "respond_to_swap_callable");
    assert.equal(shouldReconcileLegacyAcceptanceWrite(before, after), true);
    const notificationCount = db.entries("notifications/").length;
    const guardRun = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-05T12:12:00Z"),
      observedBeforeStatus: before.status,
    });
    assert.equal(guardRun.idempotent, true);
    assert.equal(guardRun.outcome, "pending_operation");
    assert.equal(db.entries("notifications/").length, notificationCount);
  }

  // A late old client cannot regress a swap auto-approved by the normal callable path.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    const approved = db.data(`swaps/${created.swapId}`);
    assert.equal(approved.status, "approved");
    assert.equal(approved.autoApproved, true);
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).source, "respond_to_swap_callable");
    const notificationCount = db.entries("notifications/").length;
    const requesterRoster = JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8"));
    const receiverRoster = JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8"));
    const regression = legacyAccept(db, created.swapId, 1, new Date("2026-08-05T12:20:00Z"));
    assert.equal(shouldReconcileLegacyAcceptanceWrite(regression.before, regression.after), true);
    const repaired = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-05T12:21:00Z"),
      observedBeforeStatus: regression.before.status,
    });
    assert.equal(repaired.outcome, "terminal_status_repaired");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "approved");
    assert.equal(db.entries("notifications/").length, notificationCount);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8")), requesterRoster);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8")), receiverRoster);
  }

  // Existing completed production records that predate the new server-owned state are
  // repaired from the observed terminal transition only; no roster or notification replay.
  {
    const db = new MockFirestore(baseSeed(true));
    const created = await create(db);
    db.patch(`swaps/${created.swapId}`, {
      status: "approved",
      employeeBResponse: "Accepted",
      autoApproved: false,
      operationDecision: "Approved",
      scheduleApplied: true,
      timeline: [
        { step: "submitted", label: "Submitted", by: "Requester", at: "2026-08-05T10:00:00.000Z" },
        { step: "employee_accepted", label: "Employee Accepted", by: "Receiver", at: "2026-08-05T10:05:00.000Z" },
        { step: "operation_approved", label: "Approved", by: "Owner", at: "2026-08-05T10:10:00.000Z" },
      ],
    });
    const notificationCount = db.entries("notifications/").length;
    const requesterRoster = JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8"));
    const receiverRoster = JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8"));
    const regression = legacyAccept(db, created.swapId, 2, new Date("2026-08-05T12:40:00Z"));
    assert.equal(regression.before.status, "approved");
    assert.equal(shouldReconcileLegacyAcceptanceWrite(regression.before, regression.after), true);
    const repaired = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: created.swapId,
      now: new Date("2026-08-05T12:41:00Z"),
      observedBeforeStatus: regression.before.status,
    });
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(repaired.outcome, "terminal_status_repaired");
    assert.equal(stored.status, "approved");
    assert.equal(stored.autoApproved, false);
    assert.equal(stored.operationDecision, "Approved");
    assert.equal(employeeAcceptedCount(stored), 1);
    assert.equal(db.data(`swapAcceptanceGuardStates/${created.swapId}`).source, "legacy_guard_terminal_observation");
    assert.equal(db.entries("notifications/").length, notificationCount);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8")), requesterRoster);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8")), receiverRoster);
  }


  // R3: A disabled or absent source-backed principal must never receive an
  // identity-less management alert, even when the swap itself is valid.
  for (const principalState of ["missing", "revoked"]) {
    const seed = baseSeed(false);
    const principalKey = "employeeAccessPrincipals/uid_9001";
    if (principalState === "missing") delete seed[principalKey];
    else seed[principalKey].sourceRecordEligible = false;
    const db = new MockFirestore(seed);
    const created = await create(db);
    const accepted = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver"),
      swapId: created.swapId,
      response: "accept",
      now: NOW,
    });
    assert.equal(accepted.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "pending_supervisor");
    assert.equal(db.entries("notifications/").filter(([, value]) => value.recipientEmployeeId === "9001").length, 0);
    assert(db.entries("notifications/").every(([, value]) => typeof value.recipientAuthUid === "string" && value.recipientAuthUid.length > 0));
  }

  // Linked Smart Swap: one request, two private responses, one grouped finalization.
  {
    const db = new MockFirestore(linkedSeed(true));
    const created = await createLinked(db);
    const storedAtCreation = db.data(`swaps/${created.swapId}`);
    assert.equal(storedAtCreation.requestShape, "linked");
    assert(/^LS-/.test(storedAtCreation.requestCode));
    assert.equal(storedAtCreation.linkedLegs.length, 2);
    assert.equal(storedAtCreation.responseSummary.required, 2);
    assert.equal(storedAtCreation.responseSummary.accepted, 0);
    const linkedNotifications = db.entries("notifications/").filter(([, value]) => ["1002", "1003"].includes(value.recipientEmployeeId));
    assert.equal(linkedNotifications.length, 2);
    assert.deepEqual(linkedNotifications.map(([, value]) => value.recipientAuthUid).sort(), ["uid_1002", "uid_1003"]);
    assert(linkedNotifications.every(([, value]) => value.recipientIdentitySchemaVersion === 2));

    const requesterBefore = JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8"));
    const receiverBBefore = JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8"));
    const receiverCBefore = JSON.stringify(db.data("employeeRosters/cc_1003_2026_p8"));
    const first = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver B"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-05T12:05:00Z"),
    });
    assert.equal(first.outcome, "waiting_for_linked_participant");
    const afterFirst = db.data(`swaps/${created.swapId}`);
    assert.equal(afterFirst.status, "pending_b");
    assert.equal(afterFirst.responseSummary.accepted, 1);
    assert.equal(afterFirst.linkedLegs[0].responseStatus, "accepted");
    assert.equal(afterFirst.linkedLegs[1].responseStatus, "waiting");
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1001_2026_p8")), requesterBefore);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1002_2026_p8")), receiverBBefore);
    assert.equal(JSON.stringify(db.data("employeeRosters/cc_1003_2026_p8")), receiverCBefore);
    assert.equal(afterFirst.scheduleApplied, undefined);

    const repeatedFirst = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1002", "Receiver B"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-05T12:06:00Z"),
    });
    assert.equal(repeatedFirst.idempotent, true);
    assert.equal(db.data(`swaps/${created.swapId}`).responseSummary.accepted, 1);

    const second = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1003", "Receiver C"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-05T12:07:00Z"),
    });
    assert.equal(second.outcome, "auto_approved");
    const approved = db.data(`swaps/${created.swapId}`);
    assert.equal(approved.status, "approved");
    assert.equal(approved.autoApproved, true);
    assert.equal(approved.responseSummary.accepted, 2);
    assert.equal(approved.scheduleMutationVersion, 4);
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "OFF");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-13"].code, "D");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-18"].code, "OFF");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-16"].code, "D");
    assert.equal(db.data("employeeRosters/cc_1002_2026_p8").shifts["2026-08-10"].code, "D");
    assert.equal(db.data("employeeRosters/cc_1002_2026_p8").shifts["2026-08-13"].code, "OFF");
    assert.equal(db.data("employeeRosters/cc_1003_2026_p8").shifts["2026-08-18"].code, "D");
    assert.equal(db.data("employeeRosters/cc_1003_2026_p8").shifts["2026-08-16"].code, "OFF");
    assert.equal(shouldReconcileLegacyAcceptanceWrite(afterFirst, approved), false);

    const notificationCount = db.entries("notifications/").length;
    const repeatedSecond = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1003", "Receiver C"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-05T12:08:00Z"),
    });
    assert.equal(repeatedSecond.idempotent, true);
    assert.equal(db.entries("notifications/").length, notificationCount);
  }

  // Linked rejection closes the entire request and preserves a human reason.
  {
    const db = new MockFirestore(linkedSeed(true));
    const created = await createLinked(db);
    await respondToSwapTransaction({ db, admin, actor: actor("1002", "Receiver B"), swapId: created.swapId, response: "accept", now: NOW });
    const rejected = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1003", "Receiver C"),
      swapId: created.swapId,
      response: "reject",
      declineReasonCode: "schedule_conflict",
      now: new Date("2026-08-05T12:10:00Z"),
    });
    assert.equal(rejected.outcome, "rejected");
    const stored = db.data(`swaps/${created.swapId}`);
    assert.equal(stored.status, "rejected_by_b");
    assert.equal(stored.rejectionReasonCode, "schedule_conflict");
    assert.equal(stored.rejectionReasonLabel, "Schedule conflict");
    assert.equal(stored.linkedLegs[1].declineReasonLabel, "Schedule conflict");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "D");
  }

  // Linked request with Auto Approval disabled waits for Operation only after both responses.
  {
    const db = new MockFirestore(linkedSeed(false));
    const created = await createLinked(db);
    const first = await respondToSwapTransaction({ db, admin, actor: actor("1002", "Receiver B"), swapId: created.swapId, response: "accept", now: NOW });
    assert.equal(first.outcome, "waiting_for_linked_participant");
    const second = await respondToSwapTransaction({ db, admin, actor: actor("1003", "Receiver C"), swapId: created.swapId, response: "accept", now: new Date("2026-08-05T12:10:00Z") });
    assert.equal(second.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "pending_supervisor");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "D");
  }

  // Linked final acceptance inside the cutoff is routed to final review, not partially applied.
  {
    const db = new MockFirestore(linkedSeed(true));
    const created = await createLinked(db);
    await respondToSwapTransaction({ db, admin, actor: actor("1002", "Receiver B"), swapId: created.swapId, response: "accept", now: NOW });
    const second = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1003", "Receiver C"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-10T03:30:00Z"),
    });
    assert.equal(second.outcome, "pending_operation");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "pending_supervisor");
    assert.equal(db.data(`swaps/${created.swapId}`).operationReviewReason, "minimum_lead_time_not_met");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "D");
  }

  // Linked final acceptance after the earliest shift start closes without schedule mutation.
  {
    const db = new MockFirestore(linkedSeed(true));
    const created = await createLinked(db);
    await respondToSwapTransaction({ db, admin, actor: actor("1002", "Receiver B"), swapId: created.swapId, response: "accept", now: NOW });
    const second = await respondToSwapTransaction({
      db,
      admin,
      actor: actor("1003", "Receiver C"),
      swapId: created.swapId,
      response: "accept",
      now: new Date("2026-08-10T04:01:00Z"),
    });
    assert.equal(second.outcome, "closed_shift_started");
    assert.equal(db.data(`swaps/${created.swapId}`).status, "closed_shift_started");
    assert.equal(db.data("employeeRosters/cc_1001_2026_p8").shifts["2026-08-10"].code, "D");
  }

  // Personnel enforcement covers all three linked participants before any request is created.
  {
    const seed = linkedSeed(true);
    seed["settings/personnelFile"] = {
      enabled: true,
      enforcement: { enabled: true, blockSwap: true },
      rules: { expiredBlocks: true, missingRequiredBlocks: true, nearlyExpiredBlocks: false, bookedDoesNotBlock: true },
      blockingCertificateKeys: { bls_certificate: true },
    };
    seed["personnelFiles/1001"] = { items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }] };
    seed["personnelFiles/1002"] = { items: [{ certificateKey: "bls_certificate", status: "Active", blocksSwap: true }] };
    seed["personnelFiles/1003"] = { items: [{ certificateKey: "bls_certificate", status: "Expired", blocksSwap: true }] };
    const db = new MockFirestore(seed);
    await assert.rejects(
      () => createLinked(db),
      (error) => error && error.code === "failed-precondition" && /Personnel File/i.test(error.message)
    );
    assert.equal(db.entries("swaps/").length, 0);
  }

  console.log("PASS: swap auto approval workflow smoke");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
