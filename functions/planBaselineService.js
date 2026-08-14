"use strict";

const XLSX = require("xlsx");
const rosterSync = require("./rosterSync");
const { createBoundedBatchWriter } = require("./rosterImportBatchWriter");

const PERIOD_COLLECTION = "rosterPlanBaselinePeriods";
const VERSION_COLLECTION = "rosterPlanBaselineVersions";
const DAY_COLLECTION = "rosterPlanBaselineDays";
const CAPACITY_COLLECTION = "operationsCapacityPeriods";
const ROSTER_TYPES = Object.freeze(["cc", "gc", "ambulatory", "admin"]);
const CAPACITY_AREAS = Object.freeze(["cc", "gc", "er"]);
const PERIOD_DAYS = 42;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ANCHOR_P1_START_UTC = Date.UTC(2026, 0, 11);

function clean(value) { return String(value == null ? "" : value).trim(); }
function safeNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function normalizeEmployeeId(value) {
  const normalized = clean(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) return "";
  return /^\d+$/.test(normalized) ? normalized.replace(/^0+/, "") : normalized;
}
function isIsoDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(clean(value)); }
function parseDateKeyUtc(value) {
  if (!isIsoDate(value)) return new Date(ANCHOR_P1_START_UTC);
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}
function toIsoDateUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
function addIsoDays(value, days) {
  return toIsoDateUtc(new Date(parseDateKeyUtc(value).getTime() + Number(days || 0) * MS_PER_DAY));
}
function enumerateDates(start, end) {
  const values = [];
  let cursor = start;
  while (cursor <= end) {
    values.push(cursor);
    cursor = addIsoDays(cursor, 1);
  }
  return values;
}
function absolutePeriodIndex(dateKey) {
  return Math.floor((parseDateKeyUtc(dateKey).getTime() - ANCHOR_P1_START_UTC) / (PERIOD_DAYS * MS_PER_DAY));
}
function periodStartFromIndex(index) {
  return toIsoDateUtc(new Date(ANCHOR_P1_START_UTC + index * PERIOD_DAYS * MS_PER_DAY));
}
function firstPeriodIndexOfYear(year) {
  const janIndex = absolutePeriodIndex(`${year}-01-01`);
  return Number(periodStartFromIndex(janIndex).slice(0, 4)) === year ? janIndex : janIndex + 1;
}
function periodForDate(dateKey) {
  const index = absolutePeriodIndex(dateKey);
  const start = periodStartFromIndex(index);
  const year = Number(start.slice(0, 4));
  const period = index - firstPeriodIndexOfYear(year) + 1;
  const end = addIsoDays(start, PERIOD_DAYS - 1);
  return Object.freeze({
    key: `${year}_p${period}`,
    year,
    period,
    label: `Period ${period} ${year}`,
    start,
    end,
    dates: Object.freeze(enumerateDates(start, end)),
  });
}
function previousPeriod(period) {
  return periodForDate(addIsoDays(period.start, -1));
}
function periodFromYearNumber(year, periodNumber) {
  const startIndex = firstPeriodIndexOfYear(Number(year)) + Number(periodNumber) - 1;
  const resolved = periodForDate(periodStartFromIndex(startIndex));
  return resolved.year === Number(year) && resolved.period === Number(periodNumber) ? resolved : null;
}
function dayDocId(versionId, date, rosterType) {
  return `${versionId}__${date}__${rosterType}`;
}
function autoVersionId(periodKey) {
  return `${periodKey}_auto_v1`;
}
function compactStaff(item, fallbackRosterType, fallbackDate, fallbackShift, kind) {
  const shiftCode = clean(item?.shiftCode);
  const employeeName = clean(item?.employeeName);
  if (!shiftCode || !employeeName) return null;
  return {
    employeeId: clean(item?.employeeId),
    employeeIdNormalized: clean(item?.employeeIdNormalized || item?.employeeId),
    employeeName,
    rosterType: clean(item?.rosterType || fallbackRosterType).toLowerCase(),
    area: clean(item?.area || (kind === "coverage" ? item?.category : "")).toLowerCase(),
    category: clean(item?.category || item?.area).toLowerCase(),
    shift: clean(item?.shift || fallbackShift).toLowerCase(),
    shiftCode,
    date: clean(item?.date || fallbackDate),
    isExcluded: item?.isExcluded === true,
  };
}
function compactCoverageSource(raw, fallbackId = "") {
  if (!raw) return null;
  const rosterType = clean(raw.rosterType || fallbackId.split("_").pop()).toLowerCase();
  const date = clean(raw.date || fallbackId.slice(0, 10));
  const compactList = (value, fallbackShift = "", kind = "duty") => (Array.isArray(value) ? value : [])
    .map((item) => compactStaff(item, rosterType, date, fallbackShift, kind))
    .filter(Boolean);
  return {
    rosterType,
    date,
    sourceFile: clean(raw.sourceFile),
    summaryHash: clean(raw.summaryHash),
    uploadKey: clean(raw.uploadKey),
    importId: clean(raw.importId),
    counts: {
      ccDay: safeNumber(raw.ccDay), ccNight: safeNumber(raw.ccNight),
      gcDay: safeNumber(raw.gcDay), gcNight: safeNumber(raw.gcNight),
      erDay: safeNumber(raw.erDay), erNight: safeNumber(raw.erNight),
      activePftClinic: safeNumber(raw.activePftClinic), activePrClinic: safeNumber(raw.activePrClinic),
      activeBronchoscopyClinic: safeNumber(raw.activeBronchoscopyClinic), activeAmbulatoryClinic: safeNumber(raw.activeAmbulatoryClinic),
      racdCoordinator: safeNumber(raw.racdCoordinator), educator9D: safeNumber(raw.educator9D),
    },
    onDutyStaffDay: compactList(raw.onDutyStaffDay, "day", "duty"),
    onDutyStaffNight: compactList(raw.onDutyStaffNight, "night", "duty"),
    coverageStaff: compactList(raw.coverageStaff, "", "coverage"),
  };
}
function baselineDayPayload({ versionId, period, rosterType, source, captureMode, sourceImportId, sourceUploadKey, sourceFile }) {
  return {
    versionId,
    periodKey: period.key,
    year: period.year,
    period: period.period,
    date: source.date,
    rosterType,
    captureMode,
    sourceImportId: clean(sourceImportId || source.importId),
    sourceUploadKey: clean(sourceUploadKey || source.uploadKey),
    sourceFile: clean(sourceFile || source.sourceFile),
    source,
  };
}
function emptySourceState() {
  return Object.fromEntries(ROSTER_TYPES.map((type) => [type, { status: "missing", capturedDates: 0, importId: "", uploadKey: "", sourceFile: "" }]));
}
function allSourcesReady(sources) {
  return ROSTER_TYPES.every((type) => sources?.[type]?.status === "ready" && safeNumber(sources?.[type]?.capturedDates) >= PERIOD_DAYS);
}
function normalizeCapacityGroup(value, key) {
  return {
    key,
    staffCount: Math.max(0, Math.round(safeNumber(value?.staffCount))),
    shiftsPerEmployee: Math.max(0, safeNumber(value?.shiftsPerEmployee)),
  };
}
function normalizeCapacityArea(value) {
  return {
    dayNeed: Math.max(0, safeNumber(value?.dayNeed)),
    nightNeed: Math.max(0, safeNumber(value?.nightNeed)),
    groups: [normalizeCapacityGroup(value?.groups?.[0], "A"), normalizeCapacityGroup(value?.groups?.[1], "B")],
  };
}
function normalizeCapacityConfig(raw, period) {
  const scheduleDays = Math.max(1, Math.min(60, Math.round(safeNumber(raw?.scheduleDays, PERIOD_DAYS))));
  const areas = Object.fromEntries(CAPACITY_AREAS.map((area) => [area, normalizeCapacityArea(raw?.areas?.[area])]));
  return { periodKey: period.key, year: period.year, period: period.period, scheduleDays, areas };
}
function calculateCapacity(config) {
  const areas = {};
  let requiredOperationalShifts = 0;
  let availableStaffShifts = 0;
  let eligibleStaffCount = 0;
  CAPACITY_AREAS.forEach((area) => {
    const input = config?.areas?.[area] || normalizeCapacityArea({});
    const dayRequired = safeNumber(input.dayNeed) * safeNumber(config.scheduleDays);
    const nightRequired = safeNumber(input.nightNeed) * safeNumber(config.scheduleDays);
    const required = dayRequired + nightRequired;
    const groups = (input.groups || []).map((group) => ({
      key: clean(group.key),
      staffCount: safeNumber(group.staffCount),
      shiftsPerEmployee: safeNumber(group.shiftsPerEmployee),
      capacity: safeNumber(group.staffCount) * safeNumber(group.shiftsPerEmployee),
    }));
    const available = groups.reduce((sum, group) => sum + group.capacity, 0);
    const staffCount = groups.reduce((sum, group) => sum + group.staffCount, 0);
    const balance = available - required;
    const activeShiftContributions = [...new Set(groups.filter((group) => group.staffCount > 0 && group.shiftsPerEmployee > 0).map((group) => group.shiftsPerEmployee))];
    const normalShiftsPerEmployee = activeShiftContributions.length === 1 ? activeShiftContributions[0] : null;
    areas[area] = {
      dayNeed: safeNumber(input.dayNeed), nightNeed: safeNumber(input.nightNeed), scheduleDays: safeNumber(config.scheduleDays),
      dayRequired, nightRequired, requiredOperationalShifts: required,
      groups, eligibleStaffCount: staffCount, availableStaffShifts: available,
      balance, coveragePct: required > 0 ? (available / required) * 100 : 0,
      normalShiftsPerEmployee,
      requiredStaffEquivalent: normalShiftsPerEmployee ? required / normalShiftsPerEmployee : null,
    };
    requiredOperationalShifts += required;
    availableStaffShifts += available;
    eligibleStaffCount += staffCount;
  });
  const activeShiftContributions = [...new Set(Object.values(areas).map((area) => area.normalShiftsPerEmployee).filter((value) => value > 0))];
  const normalShiftsPerEmployee = activeShiftContributions.length === 1 ? activeShiftContributions[0] : null;
  return {
    scheduleDays: safeNumber(config.scheduleDays),
    areas,
    requiredOperationalShifts,
    availableStaffShifts,
    eligibleStaffCount,
    balance: availableStaffShifts - requiredOperationalShifts,
    coveragePct: requiredOperationalShifts > 0 ? (availableStaffShifts / requiredOperationalShifts) * 100 : 0,
    normalShiftsPerEmployee,
    requiredStaffEquivalent: normalShiftsPerEmployee ? requiredOperationalShifts / normalShiftsPerEmployee : null,
  };
}
function memberKey(member) {
  const id = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
  const name = clean(member?.employeeName).toLowerCase().replace(/\s+/g, " ");
  return id ? `id:${id}` : name ? `name:${name}` : "";
}
function baselineEmployeeProfile(byDate) {
  const profiles = new Map();
  Object.entries(byDate || {}).forEach(([date, rosterMap]) => {
    const daily = new Map();
    Object.values(rosterMap || {}).forEach((source) => {
      const members = [
        ...(source?.onDutyStaffDay || []),
        ...(source?.onDutyStaffNight || []),
        ...(source?.coverageStaff || []),
      ];
      members.forEach((member) => {
        const key = memberKey(member);
        const shiftCode = clean(member?.shiftCode).toUpperCase();
        if (!key || !shiftCode) return;
        const observation = daily.get(key) || {
          employeeId: clean(member?.employeeId || member?.employeeIdNormalized),
          employeeIdNormalized: normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId),
          employeeName: clean(member?.employeeName),
          codes: new Set(),
        };
        observation.codes.add(shiftCode);
        daily.set(key, observation);
      });
    });
    daily.forEach((observation, key) => {
      const codes = [...observation.codes];
      if (!codes.length) return;
      const profile = profiles.get(key) || {
        employeeId: observation.employeeId,
        employeeIdNormalized: observation.employeeIdNormalized,
        employeeName: observation.employeeName,
        workingAssignments: 0,
        nineCodeAssignments: 0,
      };
      profile.workingAssignments += 1;
      if (codes.every((code) => code.startsWith("9"))) profile.nineCodeAssignments += 1;
      profiles.set(key, profile);
    });
  });
  return new Map([...profiles.entries()].map(([key, profile]) => [key, {
    ...profile,
    nineCodeRatio: profile.workingAssignments > 0 ? profile.nineCodeAssignments / profile.workingAssignments : 0,
    excludedFromOperationalLeave: profile.workingAssignments > 0 && profile.nineCodeAssignments / profile.workingAssignments > 0.70,
  }]));
}
function leaveShiftsFromDays(days) {
  const total = Math.max(0, Math.floor(safeNumber(days)));
  if (total < 5) return 0;
  const fullWeeks = Math.floor(total / 7);
  const remainder = total % 7;
  return fullWeeks * 4 + (remainder >= 5 ? 4 : 0);
}

function createCoverageCaptureDb() {
  const captured = new Map();
  const makeRef = (collectionName, id) => ({ collectionName, id, path: `${collectionName}/${id}` });
  const db = {
    collection(collectionName) {
      return {
        doc(id) { return makeRef(collectionName, id); },
        where() {
          return { get: async () => ({ docs: [] }) };
        },
      };
    },
    batch() {
      const operations = [];
      return {
        set(ref, data) { operations.push({ type: "set", ref, data }); },
        delete(ref) { operations.push({ type: "delete", ref }); },
        async commit() {
          operations.forEach((operation) => {
            if (operation.ref.collectionName !== "rosterDailyCoverage") return;
            if (operation.type === "delete") captured.delete(operation.ref.id);
            else captured.set(operation.ref.id, operation.data);
          });
        },
      };
    },
  };
  return { db, captured };
}

async function parseWorkbookToCoverage(admin, { fileContentBase64, fileName }) {
  const base64 = clean(fileContentBase64).replace(/^data:[^,]+,/, "").replace(/\s/g, "");
  if (!base64) throw new Error("Schedule file content is required.");
  const workbook = XLSX.read(Buffer.from(base64, "base64"), { type: "buffer" });
  const rosterType = rosterSync.__debug.inferRosterTypeFromWorkbook(workbook);
  if (!ROSTER_TYPES.includes(rosterType)) throw new Error("Could not identify this schedule as CC, GC, Ambulatory, or Admin.");
  const rows = rosterSync.__debug.parseWorkbook(workbook, rosterType, clean(fileName));
  if (!Array.isArray(rows) || !rows.length) throw new Error("No valid schedule rows were found in this workbook.");
  const year = safeNumber(rows[0]?.year);
  const periodNumber = safeNumber(rows[0]?.period);
  const period = periodFromYearNumber(year, periodNumber);
  if (!period) throw new Error("Could not resolve the schedule period from this workbook.");
  if (rows.some((row) => safeNumber(row.year) !== year || safeNumber(row.period) !== periodNumber)) {
    throw new Error("The workbook contains rows from more than one reporting period.");
  }
  const capture = createCoverageCaptureDb();
  const fakeAdmin = {
    firestore: {
      FieldPath: admin.firestore.FieldPath,
      FieldValue: { serverTimestamp: () => null },
    },
  };
  await rosterSync.__debug.saveCoverageSummaries({ admin: fakeAdmin, db: capture.db }, rows, rosterType, clean(fileName), "manual_baseline", "manual_baseline");
  const byDate = {};
  period.dates.forEach((date) => {
    const raw = capture.captured.get(`${date}_${rosterType}`);
    if (raw) byDate[date] = compactCoverageSource(raw, `${date}_${rosterType}`);
  });
  const missingDates = period.dates.filter((date) => !byDate[date]);
  if (missingDates.length) throw new Error(`The workbook did not produce all ${PERIOD_DAYS} schedule days. Missing ${missingDates.length} day(s).`);
  return { rosterType, period, byDate, sourceFile: clean(fileName), parsedRows: rows.length };
}

function createPlanBaselineService({ functions, functionsV1, admin, db, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh, normalizeCallableInvocation }) {
  async function resolveActor(context) {
    const uid = clean(context?.auth?.uid);
    if (!uid) throw new functions.https.HttpsError("unauthenticated", "Authentication is required.");
    const tokenEmail = clean(context?.auth?.token?.email).toLowerCase();
    let employeeSnap = await db.collection("employees").where("authUid", "==", uid).limit(2).get();
    if (employeeSnap.empty && tokenEmail) employeeSnap = await db.collection("employees").where("email", "==", tokenEmail).limit(2).get();
    if (employeeSnap.size !== 1) throw new functions.https.HttpsError("permission-denied", "A unique active employee account is required.");
    const employeeDoc = employeeSnap.docs[0];
    const employee = employeeDoc.data() || {};
    const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
    if (!access.allowed) throw new functions.https.HttpsError("permission-denied", "Active employee access is required.");
    return {
      uid,
      employeeId: clean(employee.employeeId || employeeDoc.id),
      employeeName: clean(employee.fullName || employee.name || employee.employeeName || employee.employeeId || employeeDoc.id),
      role: normalizeRole(employee.role),
    };
  }
  async function assertOwner(context) {
    const actor = await resolveActor(context);
    if (actor.role !== "owner") throw new functions.https.HttpsError("permission-denied", "Plan Baseline management is available to the Owner only.");
    return actor;
  }
  async function loadActiveBaselineForPeriod(period) {
    const periodSnap = await db.collection(PERIOD_COLLECTION).doc(period.key).get();
    const meta = periodSnap.exists ? periodSnap.data() || {} : {};
    const activeVersionId = clean(meta.activeVersionId);
    if (!activeVersionId) return { status: clean(meta.status || "missing"), activeVersionId: "", byDate: null, meta };
    const refs = period.dates.flatMap((date) => ROSTER_TYPES.map((type) => db.collection(DAY_COLLECTION).doc(dayDocId(activeVersionId, date, type))));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    const byDate = Object.fromEntries(period.dates.map((date) => [date, {}]));
    let found = 0;
    snaps.forEach((snap) => {
      if (!snap.exists) return;
      const data = snap.data() || {};
      const date = clean(data.date);
      const rosterType = clean(data.rosterType).toLowerCase();
      if (!byDate[date] || !ROSTER_TYPES.includes(rosterType) || !data.source) return;
      byDate[date][rosterType] = data.source;
      found += 1;
    });
    if (found !== period.dates.length * ROSTER_TYPES.length) {
      return { status: "partial", activeVersionId, byDate, meta: { ...meta, baselineDocsFound: found, baselineDocsExpected: period.dates.length * ROSTER_TYPES.length } };
    }
    return { status: "ready", activeVersionId, byDate, meta: { ...meta, baselineDocsFound: found, baselineDocsExpected: found } };
  }
  async function loadCapacitySettingsForPeriod(period, { inherit = true } = {}) {
    const ref = db.collection(CAPACITY_COLLECTION).doc(period.key);
    const snap = await ref.get();
    if (snap.exists) {
      const data = snap.data() || {};
      const config = normalizeCapacityConfig(data, period);
      return { status: clean(data.status || "confirmed"), sourcePeriodKey: clean(data.sourcePeriodKey), config, calculated: calculateCapacity(config), saved: true };
    }
    if (!inherit) {
      const config = normalizeCapacityConfig({}, period);
      return { status: "missing", sourcePeriodKey: "", config, calculated: calculateCapacity(config), saved: false };
    }
    const previous = previousPeriod(period);
    const previousSnap = await db.collection(CAPACITY_COLLECTION).doc(previous.key).get();
    if (previousSnap.exists) {
      const previousConfig = normalizeCapacityConfig(previousSnap.data() || {}, previous);
      const config = normalizeCapacityConfig({ scheduleDays: previousConfig.scheduleDays, areas: previousConfig.areas }, period);
      return { status: "inherited", sourcePeriodKey: previous.key, config, calculated: calculateCapacity(config), saved: false };
    }
    const config = normalizeCapacityConfig({}, period);
    return { status: "missing", sourcePeriodKey: "", config, calculated: calculateCapacity(config), saved: false };
  }
  async function getVersion(versionId) {
    if (!versionId) return null;
    const snap = await db.collection(VERSION_COLLECTION).doc(versionId).get();
    return snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null;
  }
  async function listVersions(periodKey) {
    const snap = await db.collection(VERSION_COLLECTION).where("periodKey", "==", periodKey).get();
    return snap.docs.map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
      .sort((left, right) => safeNumber(right.versionNumber) - safeNumber(left.versionNumber))
      .slice(0, 8);
  }
  async function loadControl(payload, context) {
    const actor = await assertOwner(context);
    const anchorDate = clean(payload?.anchorDate || todayIsoRiyadh());
    if (!isIsoDate(anchorDate)) throw new functions.https.HttpsError("invalid-argument", "A valid anchor date is required.");
    const period = periodForDate(anchorDate);
    const periodSnap = await db.collection(PERIOD_COLLECTION).doc(period.key).get();
    const meta = periodSnap.exists ? periodSnap.data() || {} : {};
    const activeVersion = await getVersion(clean(meta.activeVersionId));
    const draftVersion = await getVersion(clean(meta.manualDraftVersionId));
    const capacity = await loadCapacitySettingsForPeriod(period, { inherit: true });
    const history = await listVersions(period.key);
    const activeBaseline = activeVersion ? await loadActiveBaselineForPeriod(period) : null;
    const employeeProfiles = activeBaseline?.status === "ready" ? baselineEmployeeProfile(activeBaseline.byDate) : new Map();
    const eligibleOperationalStaffCount = [...employeeProfiles.values()].filter((profile) => !profile.excludedFromOperationalLeave).length;
    const excludedNineCodeEmployeeCount = [...employeeProfiles.values()].filter((profile) => profile.excludedFromOperationalLeave).length;
    return {
      period,
      canManage: true,
      baseline: {
        status: clean(meta.status || (activeVersion ? "ready" : "missing")),
        activeVersionId: clean(meta.activeVersionId),
        activeVersion,
        draftVersionId: clean(meta.manualDraftVersionId),
        draftVersion,
        sources: activeVersion?.sources || meta.autoSources || emptySourceState(),
        history,
        eligibleOperationalStaffCount,
        excludedNineCodeEmployeeCount,
      },
      capacity,
    };
  }
  async function onCoverageCreate(snap, context) {
    const raw = snap.exists ? snap.data() || {} : {};
    const date = clean(raw.date || context?.params?.coverageId?.slice(0, 10));
    const rosterType = clean(raw.rosterType || context?.params?.coverageId?.split("_").pop()).toLowerCase();
    const sourceImportId = clean(raw.importId);
    const sourceUploadKey = clean(raw.uploadKey);
    if (!isIsoDate(date) || !ROSTER_TYPES.includes(rosterType) || !sourceImportId || !sourceUploadKey) return null;
    const period = periodForDate(date);
    const versionId = autoVersionId(period.key);
    const periodRef = db.collection(PERIOD_COLLECTION).doc(period.key);
    const versionRef = db.collection(VERSION_COLLECTION).doc(versionId);
    const dayRef = db.collection(DAY_COLLECTION).doc(dayDocId(versionId, date, rosterType));
    const source = compactCoverageSource(raw, snap.id);
    if (!source) return null;

    await db.runTransaction(async (transaction) => {
      const [periodSnap, versionSnap, existingDaySnap] = await Promise.all([
        transaction.get(periodRef), transaction.get(versionRef), transaction.get(dayRef),
      ]);
      const periodData = periodSnap.exists ? periodSnap.data() || {} : {};
      if (clean(periodData.activeVersionId)) return;
      const versionData = versionSnap.exists ? versionSnap.data() || {} : {};
      const sources = { ...emptySourceState(), ...(versionData.sources || {}) };
      const currentSource = { ...(sources[rosterType] || {}) };
      if (currentSource.importId && clean(currentSource.importId) !== sourceImportId) return;
      if (currentSource.completedImportId && clean(currentSource.completedImportId) !== sourceImportId) return;
      if (existingDaySnap.exists) return;
      const capturedDates = safeNumber(currentSource.capturedDates) + 1;
      const completionConfirmed = clean(currentSource.completedImportId) === sourceImportId;
      sources[rosterType] = {
        ...currentSource,
        status: completionConfirmed && capturedDates >= PERIOD_DAYS ? "ready" : completionConfirmed ? "awaiting_capture" : "capturing",
        capturedDates,
        importId: sourceImportId,
        uploadKey: sourceUploadKey,
        sourceFile: clean(raw.sourceFile || currentSource.sourceFile),
      };
      const ready = allSourcesReady(sources);
      transaction.set(dayRef, {
        ...baselineDayPayload({ versionId, period, rosterType, source, captureMode: "auto", sourceImportId, sourceUploadKey, sourceFile: raw.sourceFile }),
        capturedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      transaction.set(versionRef, {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        versionNumber: 1,
        source: "auto",
        status: ready ? "active" : "capturing",
        sources,
        activatedAt: ready ? admin.firestore.FieldValue.serverTimestamp() : (versionData.activatedAt || null),
        createdAt: versionData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(periodRef, {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        label: period.label,
        start: period.start,
        end: period.end,
        status: ready ? "ready" : "capturing",
        activeVersionId: ready ? versionId : "",
        latestVersionNumber: Math.max(1, safeNumber(periodData.latestVersionNumber, 1)),
        autoSources: sources,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return null;
  }

  async function loadCompletedCoverageSnapshot(period, rosterType, importId, uploadKey) {
    const refs = period.dates.map((date) => db.collection("rosterDailyCoverage").doc(`${date}_${rosterType}`));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    if (snaps.length !== PERIOD_DAYS || snaps.some((snap) => !snap.exists)) return null;
    const byDate = {};
    for (const snap of snaps) {
      const raw = snap.data() || {};
      if (clean(raw.importId) !== importId || clean(raw.uploadKey) !== uploadKey) return null;
      const source = compactCoverageSource(raw, snap.id);
      if (!source || !isIsoDate(source.date)) return null;
      byDate[source.date] = source;
    }
    return Object.keys(byDate).length === PERIOD_DAYS ? byDate : null;
  }

  async function backfillAutoSourceDays(period, versionId, rosterType, importId, uploadKey, sourceFile, byDate) {
    const writer = createBoundedBatchWriter({ db });
    for (const date of period.dates) {
      const source = byDate?.[date];
      if (!source) throw new Error(`Completed ${rosterType} import is missing ${date}.`);
      await writer.set(db.collection(DAY_COLLECTION).doc(dayDocId(versionId, date, rosterType)), {
        ...baselineDayPayload({ versionId, period, rosterType, source, captureMode: "auto", sourceImportId: importId, sourceUploadKey: uploadKey, sourceFile }),
        capturedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
    }
    await writer.flush();
  }

  async function confirmCompletedAutoImport(change, context) {
    const after = change?.after;
    if (!after?.exists) return null;
    const raw = after.data() || {};
    const uploadId = clean(context?.params?.uploadId || after.id);
    const uploadKey = clean(raw.uploadKey);
    const rosterType = clean(raw.rosterType).toLowerCase();
    const importId = clean(raw.importId);
    const year = safeNumber(raw.year);
    const periodNumber = safeNumber(raw.period);
    if (clean(raw.currentPhase).toLowerCase() !== "completed") return null;
    if (!uploadKey || uploadId !== uploadKey || !ROSTER_TYPES.includes(rosterType) || !importId) return null;
    const period = periodFromYearNumber(year, periodNumber);
    if (!period) return null;
    const versionId = autoVersionId(period.key);
    const periodRef = db.collection(PERIOD_COLLECTION).doc(period.key);
    const versionRef = db.collection(VERSION_COLLECTION).doc(versionId);

    const reserved = await db.runTransaction(async (transaction) => {
      const [periodSnap, versionSnap] = await Promise.all([transaction.get(periodRef), transaction.get(versionRef)]);
      const periodData = periodSnap.exists ? periodSnap.data() || {} : {};
      if (clean(periodData.activeVersionId)) return false;
      const versionData = versionSnap.exists ? versionSnap.data() || {} : {};
      const sources = { ...emptySourceState(), ...(versionData.sources || {}) };
      const current = { ...(sources[rosterType] || {}) };

      // The first completed import for a roster type is immutable. Later daily uploads never move Plan.
      if (current.completedImportId && clean(current.completedImportId) !== importId) return false;
      if (clean(current.completedImportId) === importId && current.status === "ready" && safeNumber(current.capturedDates) >= PERIOD_DAYS) return false;
      sources[rosterType] = {
        ...current,
        status: "awaiting_capture",
        sourceFile: clean(raw.sourceFile || current.sourceFile),
        completedImportId: importId,
        completedUploadKey: uploadKey,
        completedAtMs: safeNumber(raw.completedAtMs || raw.importStartedAtMs),
      };
      transaction.set(versionRef, {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        versionNumber: 1,
        source: "auto",
        status: "capturing",
        sources,
        activatedAt: versionData.activatedAt || null,
        createdAt: versionData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(periodRef, {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        label: period.label,
        start: period.start,
        end: period.end,
        status: "capturing",
        activeVersionId: "",
        latestVersionNumber: Math.max(1, safeNumber(periodData.latestVersionNumber, 1)),
        autoSources: sources,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    if (!reserved) return null;

    const completedSnapshot = await loadCompletedCoverageSnapshot(period, rosterType, importId, uploadKey);
    if (!completedSnapshot) {
      throw new Error(`Completed ${rosterType} coverage is not fully readable yet; retry baseline capture.`);
    }
    await backfillAutoSourceDays(period, versionId, rosterType, importId, uploadKey, clean(raw.sourceFile), completedSnapshot);

    await db.runTransaction(async (transaction) => {
      const [periodSnap, versionSnap] = await Promise.all([transaction.get(periodRef), transaction.get(versionRef)]);
      const periodData = periodSnap.exists ? periodSnap.data() || {} : {};
      if (clean(periodData.activeVersionId)) return;
      const versionData = versionSnap.exists ? versionSnap.data() || {} : {};
      const sources = { ...emptySourceState(), ...(versionData.sources || {}) };
      const current = { ...(sources[rosterType] || {}) };
      if (clean(current.completedImportId) !== importId || clean(current.completedUploadKey) !== uploadKey) return;
      sources[rosterType] = {
        ...current,
        status: "ready",
        capturedDates: PERIOD_DAYS,
        importId,
        uploadKey,
        sourceFile: clean(raw.sourceFile || current.sourceFile),
      };
      const ready = allSourcesReady(sources);
      transaction.set(versionRef, {
        status: ready ? "active" : "capturing",
        sources,
        activatedAt: ready ? admin.firestore.FieldValue.serverTimestamp() : (versionData.activatedAt || null),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(periodRef, {
        status: ready ? "ready" : "capturing",
        activeVersionId: ready ? versionId : "",
        autoSources: sources,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return null;
  }

  async function ensureManualDraft(period, actor) {
    const periodRef = db.collection(PERIOD_COLLECTION).doc(period.key);
    return db.runTransaction(async (transaction) => {
      const periodSnap = await transaction.get(periodRef);
      const meta = periodSnap.exists ? periodSnap.data() || {} : {};
      const existingDraftId = clean(meta.manualDraftVersionId);
      if (existingDraftId) return { versionId: existingDraftId, versionNumber: safeNumber(meta.latestVersionNumber, 1), activeVersionId: clean(meta.activeVersionId), created: false };
      const versionNumber = Math.max(0, safeNumber(meta.latestVersionNumber)) + 1;
      const versionId = `${period.key}_manual_v${versionNumber}_${Date.now().toString(36)}`;
      transaction.set(db.collection(VERSION_COLLECTION).doc(versionId), {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        versionNumber,
        source: "manual_override",
        status: "draft",
        sources: emptySourceState(),
        createdByEmployeeId: actor.employeeId,
        createdByName: actor.employeeName,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      transaction.set(periodRef, {
        periodKey: period.key,
        year: period.year,
        period: period.period,
        label: period.label,
        start: period.start,
        end: period.end,
        manualDraftVersionId: versionId,
        latestVersionNumber: versionNumber,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return { versionId, versionNumber, activeVersionId: clean(meta.activeVersionId), created: true };
    });
  }
  async function copyActiveIntoDraft(period, activeVersionId, draftVersionId) {
    if (!activeVersionId) return;
    const sourceRefs = period.dates.flatMap((date) => ROSTER_TYPES.map((type) => db.collection(DAY_COLLECTION).doc(dayDocId(activeVersionId, date, type))));
    const sourceSnaps = sourceRefs.length ? await db.getAll(...sourceRefs) : [];
    const sourceDocs = sourceSnaps.filter((snap) => snap.exists).map((snap) => snap.data() || {});
    const targetRefs = sourceDocs.map((data) => db.collection(DAY_COLLECTION).doc(dayDocId(draftVersionId, clean(data.date), clean(data.rosterType))));
    const targetSnaps = targetRefs.length ? await db.getAll(...targetRefs) : [];
    const existingTargetIds = new Set(targetSnaps.filter((snap) => snap.exists).map((snap) => snap.id));
    const writer = createBoundedBatchWriter({ db });
    for (let index = 0; index < sourceDocs.length; index += 1) {
      const data = sourceDocs[index];
      const targetRef = targetRefs[index];
      if (!targetRef || existingTargetIds.has(targetRef.id)) continue;
      await writer.set(targetRef, {
        ...data,
        versionId: draftVersionId,
        captureMode: "manual_clone",
        clonedFromVersionId: activeVersionId,
        capturedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
    }
    await writer.flush();
    const activeVersion = await getVersion(activeVersionId);
    if (activeVersion?.sources) {
      await db.collection(VERSION_COLLECTION).doc(draftVersionId).set({ sources: activeVersion.sources, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }
  }
  async function stageManualOverride(payload, context) {
    const actor = await assertOwner(context);
    const parsed = await parseWorkbookToCoverage(admin, { fileContentBase64: payload?.fileContentBase64, fileName: payload?.fileName });
    const period = parsed.period;
    const draft = await ensureManualDraft(period, actor);
    if (draft.created && draft.activeVersionId) await copyActiveIntoDraft(period, draft.activeVersionId, draft.versionId);
    const writer = createBoundedBatchWriter({ db });
    for (const date of period.dates) {
      const source = parsed.byDate[date];
      await writer.set(db.collection(DAY_COLLECTION).doc(dayDocId(draft.versionId, date, parsed.rosterType)), {
        ...baselineDayPayload({ versionId: draft.versionId, period, rosterType: parsed.rosterType, source, captureMode: "manual_override", sourceFile: parsed.sourceFile }),
        capturedAt: admin.firestore.FieldValue.serverTimestamp(),
        overriddenByEmployeeId: actor.employeeId,
        overriddenByName: actor.employeeName,
      }, { merge: false });
    }
    await writer.flush();
    const versionRef = db.collection(VERSION_COLLECTION).doc(draft.versionId);
    const versionSnap = await versionRef.get();
    const version = versionSnap.exists ? versionSnap.data() || {} : {};
    const sources = { ...emptySourceState(), ...(version.sources || {}) };
    sources[parsed.rosterType] = {
      status: "ready",
      capturedDates: PERIOD_DAYS,
      importId: "manual_override",
      uploadKey: "manual_baseline",
      sourceFile: parsed.sourceFile,
    };
    await versionRef.set({
      sources,
      status: allSourcesReady(sources) ? "ready" : "draft",
      lastOverrideRosterType: parsed.rosterType,
      lastOverrideFile: parsed.sourceFile,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    const active = draft.activeVersionId ? await getVersion(draft.activeVersionId) : null;
    const activeSource = active?.sources?.[parsed.rosterType] || null;
    return {
      period,
      draftVersionId: draft.versionId,
      rosterType: parsed.rosterType,
      sourceFile: parsed.sourceFile,
      parsedRows: parsed.parsedRows,
      readyToActivate: allSourcesReady(sources),
      sourceBefore: activeSource,
      sourceAfter: sources[parsed.rosterType],
    };
  }
  async function activateManualDraft(payload, context) {
    const actor = await assertOwner(context);
    const anchorDate = clean(payload?.anchorDate || todayIsoRiyadh());
    if (!isIsoDate(anchorDate)) throw new functions.https.HttpsError("invalid-argument", "A valid anchor date is required.");
    const period = periodForDate(anchorDate);
    const periodRef = db.collection(PERIOD_COLLECTION).doc(period.key);
    const result = await db.runTransaction(async (transaction) => {
      const periodSnap = await transaction.get(periodRef);
      const meta = periodSnap.exists ? periodSnap.data() || {} : {};
      const draftVersionId = clean(meta.manualDraftVersionId);
      if (!draftVersionId) throw new functions.https.HttpsError("failed-precondition", "No Plan Baseline draft is ready for this period.");
      const versionRef = db.collection(VERSION_COLLECTION).doc(draftVersionId);
      const versionSnap = await transaction.get(versionRef);
      if (!versionSnap.exists) throw new functions.https.HttpsError("data-loss", "The Plan Baseline draft is unavailable.");
      const version = versionSnap.data() || {};
      if (!allSourcesReady(version.sources || {})) throw new functions.https.HttpsError("failed-precondition", "CC, GC, Ambulatory, and Admin baseline files must all be ready before activation.");
      const previousActive = clean(meta.activeVersionId);
      transaction.set(versionRef, {
        status: "active",
        activatedByEmployeeId: actor.employeeId,
        activatedByName: actor.employeeName,
        activatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      if (previousActive && previousActive !== draftVersionId) {
        transaction.set(db.collection(VERSION_COLLECTION).doc(previousActive), {
          status: "superseded",
          supersededByVersionId: draftVersionId,
          supersededAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      transaction.set(periodRef, {
        status: "ready",
        activeVersionId: draftVersionId,
        manualDraftVersionId: "",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return { activeVersionId: draftVersionId, previousActiveVersionId: previousActive };
    });
    return { period, ...result };
  }
  async function saveCapacity(payload, context) {
    const actor = await assertOwner(context);
    const anchorDate = clean(payload?.anchorDate || todayIsoRiyadh());
    if (!isIsoDate(anchorDate)) throw new functions.https.HttpsError("invalid-argument", "A valid anchor date is required.");
    const period = periodForDate(anchorDate);
    const config = normalizeCapacityConfig(payload?.config || {}, period);
    const calculated = calculateCapacity(config);
    const ref = db.collection(CAPACITY_COLLECTION).doc(period.key);
    const existing = await ref.get();
    const existingData = existing.exists ? existing.data() || {} : null;
    const history = Array.isArray(existingData?.history) ? existingData.history.slice(-9) : [];
    if (existingData) history.push({
      scheduleDays: safeNumber(existingData.scheduleDays),
      areas: existingData.areas || {},
      status: clean(existingData.status),
      changedByEmployeeId: clean(existingData.updatedByEmployeeId),
      changedAt: existingData.updatedAt || null,
    });
    await ref.set({
      ...config,
      status: existing.exists ? "edited" : "confirmed",
      sourcePeriodKey: clean(payload?.sourcePeriodKey),
      calculated,
      history,
      updatedByEmployeeId: actor.employeeId,
      updatedByName: actor.employeeName,
      confirmedAt: existingData?.confirmedAt || admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: false });
    return { period, status: existing.exists ? "edited" : "confirmed", config, calculated };
  }

  const wrapCallable = (handler) => functionsV1.runWith({ timeoutSeconds: 180, memory: "512MB" }).https.onCall(async (requestOrData, responseOrContext) => {
    const normalized = typeof normalizeCallableInvocation === "function"
      ? normalizeCallableInvocation(requestOrData, responseOrContext)
      : { payload: requestOrData || {}, context: responseOrContext || {} };
    return handler(normalized.payload || {}, normalized.context || {});
  });

  return {
    exports: {
      loadPlanBaselineControl: wrapCallable(loadControl),
      stagePlanBaselineOverride: wrapCallable(stageManualOverride),
      activatePlanBaselineDraft: wrapCallable(activateManualDraft),
      saveOperationsCapacityPeriod: wrapCallable(saveCapacity),
      capturePlanBaselineOnCoverageCreate: functionsV1.runWith({ timeoutSeconds: 120, memory: "256MB", failurePolicy: true })
        .firestore.document("rosterDailyCoverage/{coverageId}").onCreate(onCoverageCreate),
      confirmPlanBaselineOnRosterUploadWrite: functionsV1.runWith({ timeoutSeconds: 180, memory: "512MB", failurePolicy: true })
        .firestore.document("rosterUploads/{uploadId}").onWrite(confirmCompletedAutoImport),
    },
    helpers: {
      periodForDate,
      previousPeriod,
      loadActiveBaselineForPeriod,
      loadCapacitySettingsForPeriod,
      baselineEmployeeProfile,
      leaveShiftsFromDays,
      calculateCapacity,
    },
    __debug: {
      compactCoverageSource,
      leaveShiftsFromDays,
      baselineEmployeeProfile,
      normalizeCapacityConfig,
      calculateCapacity,
      parseWorkbookToCoverage,
      periodForDate,
      allSourcesReady,
      loadCompletedCoverageSnapshot,
    },
  };
}

module.exports = {
  PERIOD_COLLECTION,
  VERSION_COLLECTION,
  DAY_COLLECTION,
  CAPACITY_COLLECTION,
  ROSTER_TYPES,
  CAPACITY_AREAS,
  createPlanBaselineService,
  __debug: {
    periodForDate,
    previousPeriod,
    compactCoverageSource,
    baselineEmployeeProfile,
    leaveShiftsFromDays,
    normalizeCapacityConfig,
    calculateCapacity,
  },
};
