"use strict";

const { canonicalEmployeeId } = require("./employeeIdentity");
const { notificationEligibility, isValidExpoPushToken } = require("./notificationReliability");

const TIME_ZONE = "Asia/Riyadh";
const DAY_CODES = new Set(["DS", "AD", "PD", "GDS"]);
const NIGHT_CODES = new Set(["NS", "AN", "PN", "GNS"]);
const MAX_DENIED_DEVICE_DOCS = 500;
const MAX_DEVICES_PER_EMPLOYEE = 50;

function text(value) {
  return String(value ?? "").trim();
}

function normalizeEmployeeId(value) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return "";
  }
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function riyadhClockParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, hour: Number(map.hour) };
}

function addIsoDateDays(dateKey, count) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function currentSupervisorContext(now = new Date()) {
  const clock = riyadhClockParts(now);
  if (clock.hour < 7) {
    return { serviceDate: addIsoDateDays(clock.date, -1), shift: "NIGHT", codes: NIGHT_CODES };
  }
  if (clock.hour < 19) {
    return { serviceDate: clock.date, shift: "DAY", codes: DAY_CODES };
  }
  return { serviceDate: clock.date, shift: "NIGHT", codes: NIGHT_CODES };
}

function classifyDeviceHealth(devices) {
  const active = devices.filter((device) => device.enabled === true
    && text(device.registrationStatus).toLowerCase() === "active"
    && text(device.permissionStatus).toLowerCase() === "granted"
    && isValidExpoPushToken(device.expoPushToken));
  const denied = devices.filter((device) => text(device.permissionStatus).toLowerCase() === "denied");
  if (active.length) return { status: "ready", active, denied };
  if (denied.length) return { status: "denied", active, denied };
  if (!devices.length) return { status: "no_device", active, denied };
  if (devices.some((device) => text(device.permissionStatus).toLowerCase() === "granted")) {
    return { status: "disabled", active, denied };
  }
  return { status: "unavailable", active, denied };
}

async function loadOnDutySupervisorAssignments(db, now = new Date()) {
  const context = currentSupervisorContext(now);
  const assignments = new Map();
  for (const group of ["CC", "GC"]) {
    const rosterId = `${context.serviceDate}_${group.toLowerCase()}`;
    const snap = await db.collection("rosterDailyCoverage").doc(rosterId).get();
    if (!snap.exists) continue;
    const rows = Array.isArray(snap.data()?.coverageStaff) ? snap.data().coverageStaff : [];
    rows.forEach((row) => {
      const shiftCode = text(row?.shiftCode).toUpperCase();
      const employeeId = normalizeEmployeeId(row?.employeeIdNormalized || row?.employeeId);
      if (!context.codes.has(shiftCode) || !employeeId) return;
      const explicitArea = text(row?.area || row?.effectiveArea).toUpperCase();
      const effectiveGroup = shiftCode === "GDS" || shiftCode === "GNS"
        ? "GC"
        : explicitArea === "CC" || explicitArea === "GC"
          ? explicitArea
          : group;
      const list = assignments.get(employeeId) || [];
      const key = `${effectiveGroup}:${shiftCode}:${context.serviceDate}:${context.shift}`;
      if (!list.some((item) => `${item.group}:${item.shiftCode}:${item.serviceDate}:${item.shift}` === key)) {
        list.push({ group: effectiveGroup, shiftCode, serviceDate: context.serviceDate, shift: context.shift });
      }
      assignments.set(employeeId, list);
    });
  }
  return { context, assignments };
}

async function loadEmployee(db, employeeId) {
  const direct = await db.collection("employees").doc(employeeId).get();
  if (direct.exists) return { id: direct.id, data: direct.data() || {} };
  const snapshot = await db.collection("employees")
    .where("employeeIdNormalized", "==", employeeId)
    .limit(2)
    .get();
  if (snapshot.size !== 1) return null;
  return { id: snapshot.docs[0].id, data: snapshot.docs[0].data() || {} };
}

async function loadDevicesForEmployee(db, employeeId) {
  const snapshot = await db.collection("notificationDevices")
    .where("employeeId", "==", employeeId)
    .limit(MAX_DEVICES_PER_EMPLOYEE)
    .get();
  return snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
}

async function loadDeniedEmployeeIds(db) {
  const snapshot = await db.collection("notificationDevices")
    .where("permissionStatus", "==", "denied")
    .limit(MAX_DENIED_DEVICE_DOCS)
    .get();
  return new Set(snapshot.docs
    .map((docSnap) => normalizeEmployeeId((docSnap.data() || {}).employeeId))
    .filter(Boolean));
}

function healthRow({ employeeId, employee, devices, assignments }) {
  const health = classifyDeviceHealth(devices);
  const latestDevice = devices.slice().sort((left, right) => (
    timestampMillis(right.updatedAt || right.lastSeenAt) - timestampMillis(left.updatedAt || left.lastSeenAt)
  ))[0] || null;
  return {
    employeeId,
    employeeName: text(employee.fullName || employee.employeeName || employee.staffProfile?.fullName || "Employee"),
    role: text(employee.role || "employee").toLowerCase(),
    status: health.status,
    permissionStatus: text(latestDevice?.permissionStatus || (devices.length ? "undetermined" : "not_registered")).toLowerCase(),
    platform: text(latestDevice?.platform || ""),
    deviceCount: devices.length,
    activeDeviceCount: health.active.length,
    deniedDeviceCount: health.denied.length,
    disabledReason: text(latestDevice?.disabledReason || ""),
    registrationStatus: text(latestDevice?.registrationStatus || ""),
    lastSeenAt: timestampMillis(latestDevice?.lastSeenAt || latestDevice?.updatedAt) || null,
    onDutySupervisor: assignments.length > 0,
    assignments,
  };
}

async function buildNotificationHealth({ db, now = new Date() }) {
  const [deniedEmployeeIds, onDuty] = await Promise.all([
    loadDeniedEmployeeIds(db),
    loadOnDutySupervisorAssignments(db, now),
  ]);

  const relevantEmployeeIds = new Set([
    ...deniedEmployeeIds,
    ...onDuty.assignments.keys(),
  ]);

  const rows = [];
  for (const employeeId of relevantEmployeeIds) {
    const [employeeRecord, devices] = await Promise.all([
      loadEmployee(db, employeeId),
      loadDevicesForEmployee(db, employeeId),
    ]);
    if (!employeeRecord) continue;
    const eligibility = notificationEligibility(employeeRecord.data, now);
    if (!eligibility.eligible) continue;
    const assignments = onDuty.assignments.get(employeeId) || [];
    const row = healthRow({
      employeeId,
      employee: employeeRecord.data,
      devices,
      assignments,
    });
    // Global rows are issue-first. Ready rows are returned only for the current
    // on-duty supervisor set so the panel remains low-read and operational.
    if (!row.onDutySupervisor && row.status === "ready") continue;
    rows.push(row);
  }

  const priority = { denied: 0, no_device: 1, disabled: 2, unavailable: 3, ready: 4 };
  rows.sort((left, right) => {
    if (left.onDutySupervisor !== right.onDutySupervisor) return left.onDutySupervisor ? -1 : 1;
    const byStatus = (priority[left.status] ?? 9) - (priority[right.status] ?? 9);
    if (byStatus) return byStatus;
    return left.employeeName.localeCompare(right.employeeName, "en");
  });

  const counts = rows.reduce((acc, row) => {
    if (row.status === "denied") acc.denied += 1;
    if (row.onDutySupervisor) {
      acc.onDutyTotal += 1;
      if (row.status === "ready") acc.onDutyReady += 1;
      else acc.onDutyAtRisk += 1;
    }
    if (row.status !== "ready") acc.needsAttention += 1;
    return acc;
  }, {
    visibleRows: 0,
    denied: 0,
    needsAttention: 0,
    onDutyTotal: 0,
    onDutyReady: 0,
    onDutyAtRisk: 0,
  });
  counts.visibleRows = rows.length;

  return {
    generatedAt: now.toISOString(),
    scope: "denied_global_plus_current_on_duty",
    currentOperationalShift: {
      serviceDate: onDuty.context.serviceDate,
      shift: onDuty.context.shift,
    },
    counts,
    rows,
  };
}

function createNotificationHealthHandler({ functions, db, resolveCaller, normalizeRole }) {
  return async (payload, context) => {
    const caller = await resolveCaller(context, payload || {});
    const role = normalizeRole(caller?.data?.role);
    if (!caller || !["owner", "operation"].includes(role)) {
      throw new functions.https.HttpsError("permission-denied", "Only Owner or Operation can view Notification Health.");
    }
    return buildNotificationHealth({ db });
  };
}

module.exports = {
  MAX_DENIED_DEVICE_DOCS,
  MAX_DEVICES_PER_EMPLOYEE,
  TIME_ZONE,
  buildNotificationHealth,
  classifyDeviceHealth,
  createNotificationHealthHandler,
  currentSupervisorContext,
  healthRow,
  loadDeniedEmployeeIds,
  loadDevicesForEmployee,
  loadOnDutySupervisorAssignments,
};
