"use strict";

const crypto = require("crypto");

const DEVICE_ACCOUNT_BINDINGS_COLLECTION = "deviceAccountBindings";
const DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION = 1;
const DEVICE_ACCOUNT_BINDING_VERIFY_WRITE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const EXPECTED_APPLICATION_IDS = Object.freeze({
  android: "com.aajalzahrani.staffreqsnew",
  ios: "com.aajalzahrani.dutysyncios",
});

class DeviceAccountBindingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DeviceAccountBindingError";
    this.code = code;
  }
}

function clean(value, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizePlatform(value) {
  const platform = clean(value, 20).toLowerCase();
  if (platform === "android" || platform === "ios") return platform;
  throw new DeviceAccountBindingError("invalid-device-platform", "A supported mobile platform is required.");
}

function normalizeDeviceIdentifier(platform, value) {
  const raw = clean(value, 180).toLowerCase();
  if (!raw) throw new DeviceAccountBindingError("device-identity-unavailable", "Device identity is unavailable.");
  if (platform === "android" && !/^[0-9a-f]{8,64}$/.test(raw)) {
    throw new DeviceAccountBindingError("invalid-device-identifier", "Invalid Android device identifier.");
  }
  if (platform === "ios" && !/^[0-9a-f-]{16,80}$/.test(raw)) {
    throw new DeviceAccountBindingError("invalid-device-identifier", "Invalid iOS device identifier.");
  }
  return raw;
}

function deviceBindingKey({ platform, applicationId, deviceIdentifier }) {
  return crypto
    .createHash("sha256")
    .update(`dutysync-device-binding-v${DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION}\0${platform}\0${applicationId}\0${deviceIdentifier}`)
    .digest("hex");
}

function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
  if (value instanceof Date) return value.getTime();
  if (Number.isFinite(Number(value))) return Number(value);
  return 0;
}

function validateActor(actor) {
  const uid = clean(actor?.uid, 200);
  const employeeDocumentId = clean(actor?.employeeDocumentId, 240);
  const employeeId = clean(actor?.employeeId, 120);
  const linkedAuthUid = clean(actor?.linkedAuthUid, 200);
  if (!uid || !employeeDocumentId || !employeeId) {
    throw new DeviceAccountBindingError("invalid-device-binding-actor", "Employee identity is incomplete.");
  }
  if (!linkedAuthUid || linkedAuthUid !== uid) {
    throw new DeviceAccountBindingError("employee-auth-mismatch", "Employee profile is not linked to this account.");
  }
  if (actor?.accessAllowed !== true) {
    throw new DeviceAccountBindingError("employee-access-blocked", "This account is not eligible for device binding.");
  }
  return { uid, employeeDocumentId, employeeId };
}

async function claimDeviceAccountBinding({ db, admin, actor, payload, now = new Date() }) {
  const identity = validateActor(actor);
  if (Number(payload?.schemaVersion) !== DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION) {
    throw new DeviceAccountBindingError("unsupported-device-binding-schema", "Unsupported device binding schema.");
  }

  const platform = normalizePlatform(payload?.platform);
  const applicationId = clean(payload?.applicationId, 220);
  if (applicationId !== EXPECTED_APPLICATION_IDS[platform]) {
    throw new DeviceAccountBindingError("invalid-application-id", "This DutySync application identifier is not allowed.");
  }

  const deviceIdentifier = normalizeDeviceIdentifier(platform, payload?.deviceIdentifier);
  const deviceKey = deviceBindingKey({ platform, applicationId, deviceIdentifier });
  const ref = db.collection(DEVICE_ACCOUNT_BINDINGS_COLLECTION).doc(deviceKey);
  const nowMs = now.getTime();
  let status = "verified";

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists) {
      const existing = snapshot.data() || {};
      const existingOwner = clean(existing.ownerAuthUid, 200);
      if (!existingOwner || existingOwner !== identity.uid || existing.status === "released") {
        throw new DeviceAccountBindingError(
          "device-account-conflict",
          "This device is already registered to another DutySync account.",
        );
      }

      const shouldRefresh = nowMs - timestampMillis(existing.lastVerifiedAtMs || existing.lastVerifiedAt) >= DEVICE_ACCOUNT_BINDING_VERIFY_WRITE_COOLDOWN_MS
        || clean(existing.employeeId, 120) !== identity.employeeId
        || clean(existing.employeeDocumentId, 240) !== identity.employeeDocumentId
        || clean(existing.appVersion, 80) !== clean(payload?.appVersion, 80)
        || clean(existing.buildNumber, 80) !== clean(payload?.buildNumber, 80);

      if (shouldRefresh) {
        transaction.set(ref, {
          employeeId: identity.employeeId,
          employeeDocumentId: identity.employeeDocumentId,
          appVersion: clean(payload?.appVersion, 80),
          buildNumber: clean(payload?.buildNumber, 80),
          lastVerifiedAt: admin.firestore.FieldValue.serverTimestamp(),
          lastVerifiedAtMs: nowMs,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return;
    }

    status = "bound";
    transaction.create(ref, {
      schemaVersion: DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION,
      status: "active",
      ownerAuthUid: identity.uid,
      employeeId: identity.employeeId,
      employeeDocumentId: identity.employeeDocumentId,
      platform,
      applicationId,
      appVersion: clean(payload?.appVersion, 80),
      buildNumber: clean(payload?.buildNumber, 80),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastVerifiedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastVerifiedAtMs: nowMs,
    });
  });

  return { status, deviceKey, schemaVersion: DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION };
}

async function releaseDeviceAccountBindingsForAuthUid({ db, authUid }) {
  const uid = clean(authUid, 200);
  if (!uid) return { released: 0 };

  let released = 0;
  for (let page = 0; page < 20; page += 1) {
    const snapshot = await db.collection(DEVICE_ACCOUNT_BINDINGS_COLLECTION)
      .where("ownerAuthUid", "==", uid)
      .limit(100)
      .get();
    if (snapshot.empty) break;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.delete(document.ref));
    await batch.commit();
    released += snapshot.size;
    if (snapshot.size < 100) break;
  }
  return { released };
}

module.exports = {
  DEVICE_ACCOUNT_BINDINGS_COLLECTION,
  DEVICE_ACCOUNT_BINDING_SCHEMA_VERSION,
  DEVICE_ACCOUNT_BINDING_VERIFY_WRITE_COOLDOWN_MS,
  EXPECTED_APPLICATION_IDS,
  DeviceAccountBindingError,
  claimDeviceAccountBinding,
  deviceBindingKey,
  releaseDeviceAccountBindingsForAuthUid,
};
