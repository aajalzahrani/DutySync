"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");

const PROJECT_ID = process.env.DUTYSYNC_FIREBASE_PROJECT || "staff-request-app";
const DATABASE_ID = "(default)";
const RELEASE = "PersonnelUnifiedWorkflow-v1.1.1";
const RECONCILIATION_SOURCE = "legacy_personnel_file";
const APPLY_CONFIRMATION = "APPLY_5_LEGACY_BOOKINGS";

const EXPECTED = [
  { employeeId: "20010", requirementKey: "nrp_certificate", bookingDate: "2026-11-19" },
  { employeeId: "20010", requirementKey: "pals_certificate", bookingDate: "2026-11-06" },
  { employeeId: "20226", requirementKey: "bls_certificate", bookingDate: "2026-11-12" },
  { employeeId: "22542", requirementKey: "acls_certificate", bookingDate: "2026-10-23" },
  { employeeId: "22569", requirementKey: "acls_certificate", bookingDate: "2026-10-03" },
].sort((a, b) => `${a.employeeId}|${a.requirementKey}|${a.bookingDate}`.localeCompare(`${b.employeeId}|${b.requirementKey}|${b.bookingDate}`));

const MANIFEST_SHA256 = crypto.createHash("sha256").update(JSON.stringify(EXPECTED)).digest("hex").toUpperCase();
const APPLY = process.argv.includes("--apply");

function clean(value) {
  return String(value == null ? "" : value).trim();
}
function riyadhDateKey() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}


function normalizeRequirement(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeStatus(value) {
  return clean(value).toLowerCase().replace(/[\s_-]+/g, "");
}

function sha(value, length = 24) {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, length);
}

function submissionId(row) {
  return `legacy_v1_${sha(`${row.employeeId}|${row.requirementKey}|${row.bookingDate}`)}`;
}

function auditId(row) {
  return `legacy_booking_reconcile_${sha(`${row.employeeId}|${row.requirementKey}|${row.bookingDate}|audit`)}`;
}

function firestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (Number.isInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === "object") {
    const fields = {};
    for (const [key, child] of Object.entries(value)) fields[key] = firestoreValue(child);
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function firestoreFields(object) {
  const fields = {};
  for (const [key, value] of Object.entries(object)) fields[key] = firestoreValue(value);
  return fields;
}

function decodeValue(value) {
  if (!value || typeof value !== "object") return null;
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return String(value.stringValue);
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return String(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue === true;
  if (Object.prototype.hasOwnProperty.call(value, "timestampValue")) return String(value.timestampValue);
  if (Object.prototype.hasOwnProperty.call(value, "nullValue")) return null;
  if (value.arrayValue) return Array.isArray(value.arrayValue.values) ? value.arrayValue.values.map(decodeValue) : [];
  if (value.mapValue) {
    const out = {};
    for (const [key, child] of Object.entries(value.mapValue.fields || {})) out[key] = decodeValue(child);
    return out;
  }
  return null;
}

function decodeDocument(document) {
  if (!document) return null;
  const out = { id: clean(document.name).split("/").pop() };
  for (const [key, value] of Object.entries(document.fields || {})) out[key] = decodeValue(value);
  out.createTime = document.createTime || null;
  out.updateTime = document.updateTime || null;
  return out;
}

function gcloudToken() {
  const envToken = clean(process.env.DUTYSYNC_GCLOUD_ACCESS_TOKEN);
  if (envToken) return envToken;
  const exe = process.platform === "win32" ? "gcloud.cmd" : "gcloud";
  const result = spawnSync(exe, ["auth", "print-access-token"], { encoding: "utf8", windowsHide: true, shell: false });
  if (result.error) throw new Error(`Could not run gcloud: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`Could not obtain Google Cloud access token: ${clean(result.stderr)}`);
  const token = clean(result.stdout);
  if (!token) throw new Error("Google Cloud access token is empty.");
  return token;
}

const TOKEN = gcloudToken();
const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson(url, options = {}, label = "Firestore request") {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      const text = await response.text();
      if (response.ok) return text.trim() ? JSON.parse(text) : {};
      const transient = [429, 500, 502, 503, 504].includes(response.status);
      if (!transient || attempt === maxAttempts) {
        const error = new Error(`${label}: HTTP ${response.status} ${text.slice(0, 1000)}`);
        error.status = response.status;
        throw error;
      }
      await sleep(Math.min(10000, 800 * Math.pow(2, attempt - 1)));
    } catch (error) {
      if (attempt === maxAttempts || (error && error.status && ![429, 500, 502, 503, 504].includes(error.status))) throw error;
      await sleep(Math.min(10000, 800 * Math.pow(2, attempt - 1)));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(`${label}: retry loop exhausted`);
}

async function getDocument(collection, id, allowMissing = false) {
  const url = `${base}/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`;
  try {
    return decodeDocument(await requestJson(url, {}, `${collection}/${id}`));
  } catch (error) {
    if (allowMissing && error.status === 404) return null;
    throw error;
  }
}

async function bookingSubmissionsForEmployee(employeeId) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE_ID)}/documents:runQuery`;
  const body = {
    structuredQuery: {
      from: [{ collectionId: "personnelBookingSubmissions" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "employeeId" },
          op: "EQUAL",
          value: { stringValue: employeeId },
        },
      },
      limit: 100,
    },
  };
  const rows = await requestJson(url, { method: "POST", body: JSON.stringify(body) }, `booking query ${employeeId}`);
  return (Array.isArray(rows) ? rows : []).map((entry) => decodeDocument(entry.document)).filter(Boolean);
}

function currentBookingItem(file, row) {
  const items = Array.isArray(file && file.items) ? file.items : [];
  return items.find((item) => normalizeRequirement(item && (item.certificateKey || item.requirementKey || item.certificateName || item.certificate)) === row.requirementKey) || null;
}

function validateCanonical(file, row) {
  if (!file) throw new Error(`Personnel file ${row.employeeId} is missing.`);
  const item = currentBookingItem(file, row);
  if (!item) throw new Error(`${row.employeeId} ${row.requirementKey}: canonical requirement item is missing.`);
  if (clean(item.bookingDate) !== row.bookingDate) throw new Error(`${row.employeeId} ${row.requirementKey}: bookingDate drifted from ${row.bookingDate} to ${clean(item.bookingDate) || "<empty>"}.`);
  if (normalizeStatus(item.status || item.employeeVisibleStatus) !== "booked") throw new Error(`${row.employeeId} ${row.requirementKey}: canonical status is no longer Booked.`);
  if (clean(item.bookingEvidenceSubmissionId)) throw new Error(`${row.employeeId} ${row.requirementKey}: bookingEvidenceSubmissionId already exists.`);
  if (clean(item.bookingVerificationStatus).toLowerCase() === "verified") throw new Error(`${row.employeeId} ${row.requirementKey}: booking is already verified.`);
  return item;
}

function verifyExistingReconciliation(doc, row) {
  if (!doc) return false;
  return clean(doc.submissionKind) === "booking"
    && clean(doc.employeeId) === row.employeeId
    && normalizeRequirement(doc.requirementKey) === row.requirementKey
    && clean(doc.bookingDate) === row.bookingDate
    && clean(doc.reconciliationSource) === RECONCILIATION_SOURCE
    && Number(doc.reconciliationVersion || 0) === 1
    && clean(doc.reconciliationManifestSha256).toUpperCase() === MANIFEST_SHA256;
}

function documentName(collection, id) {
  return `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${collection}/${id}`;
}

async function buildPlan() {
  const plan = [];
  const today = riyadhDateKey();
  for (const row of EXPECTED) {
    if (row.bookingDate < today) throw new Error(`${row.employeeId} ${row.requirementKey}: audited booking date ${row.bookingDate} is now in the past (${today}). Re-audit before any mutation.`);
    const file = await getDocument("personnelFiles", row.employeeId);
    const item = validateCanonical(file, row);
    const canonicalUpdateTime = clean(file.updateTime);
    if (!canonicalUpdateTime) throw new Error(`${row.employeeId}: canonical Personnel File updateTime is unavailable. Re-audit before any mutation.`);
    const currentName = clean(file.staffName || file.employeeName || row.employeeId);
    const requirementName = clean(item.certificateName || item.certificate || item.requirementName || row.requirementKey.replace(/_/g, " "));
    const sid = submissionId(row);
    const aid = auditId(row);
    const [existingDoc, existingAudit, employeeSubmissions] = await Promise.all([
      getDocument("personnelBookingSubmissions", sid, true),
      getDocument("personnelAuditEvents", aid, true),
      bookingSubmissionsForEmployee(row.employeeId),
    ]);
    const matching = employeeSubmissions.filter((doc) => normalizeRequirement(doc.requirementKey) === row.requirementKey && clean(doc.bookingDate) === row.bookingDate && !["rejected", "changes_requested", "cancelled", "superseded"].includes(clean(doc.status).toLowerCase()));
    if (matching.some((doc) => clean(doc.id) !== sid)) throw new Error(`${row.employeeId} ${row.requirementKey}: a different live booking submission already exists for ${row.bookingDate}.`);
    if (existingDoc && !verifyExistingReconciliation(existingDoc, row)) throw new Error(`${sid}: existing reconciliation document does not match the expected contract.`);
    if (!!existingDoc !== !!existingAudit) throw new Error(`${row.employeeId} ${row.requirementKey}: partial reconciliation state detected (submission/audit mismatch).`);
    plan.push({ ...row, employeeName: currentName, requirementName, submissionId: sid, auditId: aid, canonicalUpdateTime, existing: !!existingDoc });
  }
  const existingCount = plan.filter((entry) => entry.existing).length;
  if (existingCount !== 0 && existingCount !== plan.length) throw new Error(`Partial reconciliation state detected: ${existingCount}/${plan.length} expected submissions exist.`);
  return plan;
}

function writeForSubmission(entry) {
  const fields = firestoreFields({
    schemaVersion: 1,
    submissionKind: "booking",
    employeeId: entry.employeeId,
    employeeDocumentId: entry.employeeId,
    employeeName: entry.employeeName,
    requirementKey: entry.requirementKey,
    requirementName: entry.requirementName,
    status: "needs_review",
    expiryDate: null,
    expiryRequired: false,
    expirySource: "",
    bookingDate: entry.bookingDate,
    fileName: "",
    contentType: "",
    byteSize: 0,
    sha256: "",
    storagePath: "",
    storageDeletionPending: false,
    ocrText: "",
    ocrMode: "not_applicable",
    barcodeValues: [],
    barcodeMode: "not_applicable",
    verificationUrl: "",
    verificationHost: "",
    verification: null,
    precheck: null,
    reviewReasonCodes: [],
    reviewReasonDetails: [],
    submittedByUid: "system:personnel_booking_reconciliation",
    submittedByEmployeeId: "system:personnel_booking_reconciliation",
    submittedOnBehalf: true,
    reconciliationSource: RECONCILIATION_SOURCE,
    reconciliationVersion: 1,
    reconciliationRelease: RELEASE,
    reconciliationManifestSha256: MANIFEST_SHA256,
    reconciliationCanonicalStatus: "Booked",
    reconciliationCanonicalBookingDate: entry.bookingDate,
  });
  return {
    update: { name: documentName("personnelBookingSubmissions", entry.submissionId), fields },
    currentDocument: { exists: false },
    updateTransforms: [
      { fieldPath: "submittedAt", setToServerValue: "REQUEST_TIME" },
      { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
    ],
  };
}

function writeForAudit(entry) {
  const fields = firestoreFields({
    schemaVersion: 2,
    action: "personnel_booking_reconciled_for_review",
    actor: {
      uid: "",
      employeeId: "system:personnel_booking_reconciliation",
      employeeDocumentId: "",
      displayName: "DutySync",
      role: "system",
      accessReason: "production_reconciliation",
    },
    targetEmployeeId: entry.employeeId,
    requirementKey: entry.requirementKey,
    source: "production_reconciliation",
    details: {
      submissionId: entry.submissionId,
      submissionKind: "booking",
      bookingDate: entry.bookingDate,
      reconciliationSource: RECONCILIATION_SOURCE,
      reconciliationRelease: RELEASE,
      reconciliationManifestSha256: MANIFEST_SHA256,
    },
  });
  return {
    update: { name: documentName("personnelAuditEvents", entry.auditId), fields },
    currentDocument: { exists: false },
    updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
  };
}

async function commitPlan(plan) {
  const writes = [];
  const verifiedEmployees = new Set();
  for (const entry of plan) {
    if (!verifiedEmployees.has(entry.employeeId)) {
      writes.push({
        verify: documentName("personnelFiles", entry.employeeId),
        currentDocument: { updateTime: entry.canonicalUpdateTime },
      });
      verifiedEmployees.add(entry.employeeId);
    }
  }
  for (const entry of plan) {
    writes.push(writeForSubmission(entry));
    writes.push(writeForAudit(entry));
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE_ID)}/documents:commit`;
  return requestJson(url, { method: "POST", body: JSON.stringify({ writes }) }, "atomic reconciliation commit");
}

async function verifyApplied(plan) {
  for (const entry of plan) {
    const [doc, audit] = await Promise.all([
      getDocument("personnelBookingSubmissions", entry.submissionId),
      getDocument("personnelAuditEvents", entry.auditId),
    ]);
    if (!verifyExistingReconciliation(doc, entry)) throw new Error(`${entry.submissionId}: post-apply verification failed.`);
    if (clean(doc.status) !== "needs_review") throw new Error(`${entry.submissionId}: status is not needs_review after reconciliation.`);
    if (clean(audit.action) !== "personnel_booking_reconciled_for_review") throw new Error(`${entry.auditId}: audit event verification failed.`);
    const file = await getDocument("personnelFiles", entry.employeeId);
    validateCanonical(file, entry);
  }
}

async function main() {
  console.log("====================================================================================================");
  console.log(" DUTYSYNC LEGACY BOOKING RECONCILIATION v1.1.1");
  console.log("====================================================================================================");
  console.log(`Project       : ${PROJECT_ID}`);
  console.log(`Mode          : ${APPLY ? "APPLY" : "AUDIT ONLY"}`);
  console.log(`Expected rows : ${EXPECTED.length}`);
  console.log(`Manifest SHA  : ${MANIFEST_SHA256}`);
  console.log(`Riyadh today  : ${riyadhDateKey()}`);
  console.log("Canonical mutation before review : NONE");
  console.log("Auto approval                     : NONE");
  console.log("====================================================================================================");

  const plan = await buildPlan();
  for (const entry of plan) console.log(`${entry.existing ? "EXISTS" : "READY "} ${entry.employeeId} | ${entry.requirementKey} | ${entry.bookingDate} | ${entry.submissionId}`);

  if (plan.every((entry) => entry.existing)) {
    await verifyApplied(plan);
    console.log("RESULT: ALREADY APPLIED / VERIFIED / NO NEW MUTATION");
    return;
  }

  if (!APPLY) {
    console.log("RESULT: AUDIT PASS / 5 LEGACY FUTURE BOOKINGS READY FOR NEEDS_REVIEW RECONCILIATION");
    return;
  }

  if (clean(process.env.DUTYSYNC_ALLOW_PERSONNEL_RECONCILIATION) !== APPLY_CONFIRMATION) {
    throw new Error(`Apply requires DUTYSYNC_ALLOW_PERSONNEL_RECONCILIATION=${APPLY_CONFIRMATION}`);
  }

  await commitPlan(plan);
  await verifyApplied(plan);
  console.log("RESULT: APPLY PASS / 5 NEEDS_REVIEW BOOKING SUBMISSIONS + 5 AUDIT EVENTS CREATED ATOMICALLY");
  console.log("Personnel File canonical items changed: NO");
  console.log("Booking approvals created          : NO");
}

main().catch((error) => {
  console.error("RECONCILIATION FAILED:", error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
