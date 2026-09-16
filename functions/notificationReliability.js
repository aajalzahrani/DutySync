"use strict";

const crypto = require("crypto");
const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { buildCanonicalNotificationFields } = require("./notificationContract");

const DEVICE_SEEN_WRITE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const VALID_PERMISSION_STATUSES = new Set(["granted", "denied", "undetermined"]);

function canonicalRecipientId(employee = {}, fallback = "") {
  try {
    return canonicalEmployeeId(employee.employeeIdNormalized || employee.employeeId || fallback);
  } catch {
    return "";
  }
}

function isValidDeviceId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || "").trim());
}

function isValidExpoPushToken(value) {
  return /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(String(value || "").trim());
}

function normalizePermissionStatus(value) {
  const status = String(value || "undetermined").trim().toLowerCase();
  return VALID_PERMISSION_STATUSES.has(status) ? status : "undetermined";
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function notificationEligibility(employee, now = new Date()) {
  const access = evaluateEmployeeAccess(employee || {}, todayIsoRiyadh(now));
  if (!access.allowed) return { eligible: false, reason: access.reason || "access_blocked", access };
  return { eligible: true, reason: "eligible", access };
}

function isEligibleNotificationRecipient(employee, now = new Date()) {
  return notificationEligibility(employee, now).eligible;
}

function sanitizeFirestoreValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeFirestoreValue).filter((item) => item !== undefined);
  if (value && typeof value === "object" && !(value instanceof Date) && typeof value.toDate !== "function") {
    return Object.fromEntries(Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, sanitizeFirestoreValue(item)]));
  }
  return value;
}

function notificationDocumentId(eventKey) {
  return `notification_${crypto.createHash("sha256").update(String(eventKey || "")).digest("hex").slice(0, 40)}`;
}

function buildNotificationDocument({ admin, notificationId, eventKey, recipientEmployeeId, type, title, body, pushTitle, pushBody, entityType, entityId, targetRoute, data = {} }) {
  const recipientId = canonicalRecipientId({ employeeId: recipientEmployeeId }, recipientEmployeeId);
  const cleanEventKey = String(eventKey || "").trim();
  if (!recipientId || !cleanEventKey) return null;
  const contractFields = buildCanonicalNotificationFields({
    type,
    recipientEmployeeId,
    entityType,
    entityId,
    targetRoute,
    data,
  });
  const document = sanitizeFirestoreValue({
    notificationId: String(notificationId || notificationDocumentId(cleanEventKey)),
    recipientEmployeeId: recipientId,
    userId: recipientId,
    employeeId: recipientId,
    title: String(title || "DutySync"),
    message: String(body || ""),
    body: String(body || ""),
    pushTitle: String(pushTitle || title || "DutySync"),
    pushBody: String(pushBody || "A DutySync update is available."),
    eventKey: cleanEventKey,
    ...data,
    ...contractFields,
    read: false,
    isRead: false,
    deliveryStatus: "pending",
  });

  // Firestore FieldValue sentinels are class instances, not plain data. Passing
  // serverTimestamp() through sanitizeFirestoreValue strips its prototype and
  // can persist a map instead of a Timestamp. Attach the sentinel only after
  // sanitizing the user/data payload so Firestore receives it byte-for-byte.
  return {
    ...document,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
}

async function createNotificationOnce({ db, admin, eventKey, recipientEmployeeId, type, title, body, pushTitle, pushBody, entityType, entityId, targetRoute, data = {} }) {
  const recipientId = canonicalRecipientId({ employeeId: recipientEmployeeId }, recipientEmployeeId);
  const cleanEventKey = String(eventKey || "").trim();
  if (!recipientId || !cleanEventKey) return { id: "", created: false, reason: "missing_identity" };

  const ref = db.collection("notifications").doc(notificationDocumentId(cleanEventKey));
  const result = await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) return false;
    tx.create(ref, buildNotificationDocument({
      admin,
      notificationId: ref.id,
      eventKey: cleanEventKey,
      recipientEmployeeId: recipientId,
      type,
      title,
      body,
      pushTitle,
      pushBody,
      entityType,
      entityId,
      targetRoute,
      data,
    }));
    return true;
  });
  return { id: ref.id, created: result, reason: result ? "created" : "duplicate" };
}

function devicePayloadChanged(previous, next) {
  const keys = ["employeeId", "authUid", "expoPushToken", "platform", "enabled", "permissionStatus", "registrationStatus", "appVersion", "buildNumber", "runtimeVersion", "updateId"];
  return keys.some((key) => JSON.stringify(previous?.[key] ?? null) !== JSON.stringify(next?.[key] ?? null));
}

async function registerDevice({ db, admin, employee, employeeDocId, authUid, payload, now = new Date() }) {
  const deviceId = String(payload?.deviceId || "").trim();
  const permissionStatus = normalizePermissionStatus(payload?.permissionStatus);
  const expoPushToken = String(payload?.expoPushToken || "").trim() || null;
  const enabled = payload?.enabled !== false && permissionStatus === "granted" && !!expoPushToken;
  if (!isValidDeviceId(deviceId)) throw new Error("invalid_device_id");
  if (permissionStatus === "granted" && !isValidExpoPushToken(expoPushToken)) throw new Error("invalid_expo_push_token");
  if (expoPushToken && !isValidExpoPushToken(expoPushToken)) throw new Error("invalid_expo_push_token");

  const employeeId = canonicalRecipientId(employee, employeeDocId);
  if (!employeeId) throw new Error("missing_employee_id");
  const ref = db.collection("notificationDevices").doc(deviceId);
  const previousSnap = await ref.get();
  const previous = previousSnap.exists ? previousSnap.data() || {} : {};
  const next = {
    deviceId,
    employeeId,
    employeeDocId: String(employeeDocId || ""),
    authUid: String(authUid || "") || null,
    expoPushToken,
    platform: payload?.platform === "ios" ? "ios" : "android",
    enabled,
    permissionStatus,
    registrationStatus: enabled ? "active" : permissionStatus === "denied" ? "disabled" : "error",
    appVersion: String(payload?.appVersion || ""),
    buildNumber: String(payload?.buildNumber || ""),
    runtimeVersion: String(payload?.runtimeVersion || "").trim(),
    updateId: String(payload?.updateId || "").trim().toLowerCase(),
  };
  const staleSeen = now.getTime() - timestampMillis(previous.lastSeenAt) >= DEVICE_SEEN_WRITE_COOLDOWN_MS;
  const changed = !previousSnap.exists || devicePayloadChanged(previous, next) || staleSeen;

  if (changed) {
    await ref.set({
      ...next,
      ...(previousSnap.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
      tokenUpdatedAt: previous.expoPushToken === expoPushToken ? previous.tokenUpdatedAt || null : admin.firestore.FieldValue.serverTimestamp(),
      disabledAt: enabled ? null : previous.disabledAt || admin.firestore.FieldValue.serverTimestamp(),
      disabledReason: enabled ? null : permissionStatus === "denied" ? "PermissionDenied" : "RegistrationUnavailable",
    }, { merge: true });
  }

  let duplicatesDisabled = 0;
  if (expoPushToken) {
    const duplicates = await db.collection("notificationDevices").where("expoPushToken", "==", expoPushToken).limit(20).get();
    const writer = db.bulkWriter();
    duplicates.docs.forEach((docSnap) => {
      if (docSnap.id === deviceId) return;
      const row = docSnap.data() || {};
      if (row.enabled !== true && row.registrationStatus === "disabled") return;
      writer.set(docSnap.ref, {
        enabled: false,
        registrationStatus: "disabled",
        disabledAt: admin.firestore.FieldValue.serverTimestamp(),
        disabledReason: "DuplicateToken",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      duplicatesDisabled += 1;
    });
    await writer.close();
  }

  return { deviceId, employeeId, enabled, permissionStatus, registrationStatus: next.registrationStatus, changed, duplicatesDisabled };
}

async function updateOwnedDevice({ db, admin, employee, employeeDocId, deviceId, enabled, reason }) {
  if (!isValidDeviceId(deviceId)) throw new Error("invalid_device_id");
  const employeeId = canonicalRecipientId(employee, employeeDocId);
  const ref = db.collection("notificationDevices").doc(deviceId);
  const snap = await ref.get();
  if (!snap.exists) return { deviceId, changed: false, missing: true };
  const previous = snap.data() || {};
  if (String(previous.employeeId || "") !== employeeId) throw new Error("device_not_owned");
  const permissionGranted = normalizePermissionStatus(previous.permissionStatus) === "granted";
  const nextEnabled = enabled === true && permissionGranted && isValidExpoPushToken(previous.expoPushToken);
  const nextStatus = nextEnabled ? "active" : "disabled";
  const changed = previous.enabled !== nextEnabled || previous.registrationStatus !== nextStatus;
  if (changed) {
    await ref.set({
      enabled: nextEnabled,
      registrationStatus: nextStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      disabledAt: nextEnabled ? null : admin.firestore.FieldValue.serverTimestamp(),
      disabledReason: nextEnabled ? null : String(reason || "UserDisabled"),
    }, { merge: true });
  }
  return { deviceId, changed, enabled: nextEnabled, registrationStatus: nextStatus, permissionStatus: normalizePermissionStatus(previous.permissionStatus) };
}

async function disableAllNotificationDevicesForEmployee({ db, admin, employeeId, reason }) {
  const cleanId = canonicalRecipientId({ employeeId }, employeeId);
  if (!cleanId) return { disabled: 0 };
  const snap = await db.collection("notificationDevices").where("employeeId", "==", cleanId).limit(100).get();
  const writer = db.bulkWriter();
  let disabled = 0;
  snap.docs.forEach((docSnap) => {
    const row = docSnap.data() || {};
    if (row.enabled !== true && row.registrationStatus === "disabled") return;
    writer.set(docSnap.ref, {
      enabled: false,
      registrationStatus: "disabled",
      disabledAt: admin.firestore.FieldValue.serverTimestamp(),
      disabledReason: String(reason || "AccountDisabled"),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    disabled += 1;
  });
  await writer.close();
  return { disabled };
}

async function collectDeliveryTargets({ db, employee, employeeDocId }) {
  const employeeId = canonicalRecipientId(employee, employeeDocId);
  if (!employeeId) return [];
  const snap = await db.collection("notificationDevices").where("employeeId", "==", employeeId).limit(50).get();
  const active = snap.docs.map((docSnap) => ({ deviceId: docSnap.id, ...(docSnap.data() || {}) }))
    .filter((device) => device.enabled === true
      && device.registrationStatus === "active"
      && normalizePermissionStatus(device.permissionStatus) === "granted"
      && isValidExpoPushToken(device.expoPushToken));
  const byToken = new Map();
  active.forEach((device) => byToken.set(String(device.expoPushToken), { deviceId: device.deviceId, token: String(device.expoPushToken), legacy: false }));
  if (!byToken.size && employee?.notificationsEnabled !== false) {
    const legacyToken = String(employee?.pushToken || employee?.expoPushToken || "").trim();
    if (isValidExpoPushToken(legacyToken)) byToken.set(legacyToken, { deviceId: "legacy", token: legacyToken, legacy: true });
  }
  return Array.from(byToken.values());
}

function maskPushToken(value) {
  const token = String(value || "");
  if (token.length < 12) return "***";
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

module.exports = {
  buildNotificationDocument,
  collectDeliveryTargets,
  createNotificationOnce,
  disableAllNotificationDevicesForEmployee,
  isEligibleNotificationRecipient,
  isValidDeviceId,
  isValidExpoPushToken,
  maskPushToken,
  normalizePermissionStatus,
  notificationDocumentId,
  notificationEligibility,
  registerDevice,
  updateOwnedDevice,
};
