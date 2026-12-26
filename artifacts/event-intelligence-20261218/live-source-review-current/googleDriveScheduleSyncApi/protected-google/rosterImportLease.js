"use strict";

const DEFAULT_LEASE_MS = 12 * 60 * 1000;

function leaseExpiryDate(value) {
  if (typeof value?.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function isImportLeaseActive(settings, nowMs = Date.now()) {
  const expiry = leaseExpiryDate(settings?.importLockUntil);
  return Boolean(expiry && expiry.getTime() > nowMs);
}

async function acquireOneDriveImportLease({
  db,
  admin,
  settingsRef,
  jobId,
  fileName,
  rosterType,
  eventId,
  nowMs = Date.now(),
  leaseMs = DEFAULT_LEASE_MS,
  statusNeutral = false,
  automatic = false,
  protectedReleaseId = null,
}) {
  const cleanJobId = String(jobId || "").trim();
  if (!cleanJobId) return { acquired: false, settings: null };

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsRef);
    const settings = snapshot.exists ? snapshot.data() || {} : {};
    const protectedGate = (await transaction.get(db.collection('googleDriveScheduleSync').doc('legacyProtectedRelease'))).data();
    if (protectedGate?.enabled === true && (protectedGate.releaseId !== 'google-legacy-protected-b138-v1' || protectedReleaseId !== protectedGate.releaseId || !cleanJobId.startsWith('google_'))) {
      return { acquired: false, settings, reason: 'protected_google_only' };
    }
    if (automatic && settings.enabled === true) return { acquired: false, settings, reason: "one_drive_auto_active" };
    const lockOwner = String(settings.importLockJobId || "").trim();

    if (isImportLeaseActive(settings, nowMs) && lockOwner && lockOwner !== cleanJobId) {
      return { acquired: false, settings };
    }
    if (automatic) {
      const pending = await transaction.get(db.collection("oneDriveScheduleSyncQueue").where("status", "in", ["queued", "importing"]).limit(1));
      if (!pending.empty) return { acquired: false, settings, reason: "one_drive_auto_active" };
    }

    transaction.set(settingsRef, {
      ...(statusNeutral ? {} : {
      lastStatus: "Importing",
      lastMessage: "Parsing workbook and writing schedule data.",
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      lastWebhookEventId: String(eventId || ""),
      currentFileName: String(fileName || ""),
      currentRosterType: String(rosterType || "").trim().toLowerCase(),
      }),
      importLockJobId: cleanJobId,
      importLockUntil: admin.firestore.Timestamp.fromMillis(nowMs + leaseMs),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { acquired: true, settings };
  });
}

async function releaseOneDriveImportLease({ db, admin, settingsRef, jobId }) {
  const cleanJobId = String(jobId || "").trim();
  if (!cleanJobId) return;

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsRef);
    const settings = snapshot.exists ? snapshot.data() || {} : {};
    const lockOwner = String(settings.importLockJobId || "").trim();
    if (lockOwner && lockOwner !== cleanJobId) return;

    transaction.set(settingsRef, {
      importLockJobId: "",
      importLockUntil: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

module.exports = {
  DEFAULT_LEASE_MS,
  acquireOneDriveImportLease,
  isImportLeaseActive,
  releaseOneDriveImportLease,
};
