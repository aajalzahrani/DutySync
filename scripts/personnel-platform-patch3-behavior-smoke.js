"use strict";

const assert = require("assert");
const path = require("path");

const root = process.argv[2] || process.cwd();
const { createPersonnelSubmissionService } = require(path.join(root, "functions", "personnelSubmission.js"));

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function createHarness() {
  const data = new Map();
  const operations = [];
  const audits = [];
  let storageDeleteShouldFail = true;
  let evidenceExists = true;

  function key(collection, id) { return `${collection}/${id}`; }
  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function makeDoc(collection, id) {
    return {
      id,
      ref: null,
      get exists() { return data.has(key(collection, id)); },
      data() { return clone(data.get(key(collection, id))); },
    };
  }
  function makeRef(collection, id) {
    const ref = {
      id,
      async get() { const doc = makeDoc(collection, id); doc.ref = ref; return doc; },
      async set(value, options) {
        const k = key(collection, id);
        const current = data.get(k) || {};
        data.set(k, options?.merge ? { ...current, ...clone(value) } : clone(value));
        operations.push(`set:${k}`);
      },
    };
    return ref;
  }
  function collection(name) {
    return {
      doc(id) { return makeRef(name, id); },
      where(field, op, value) {
        assert.strictEqual(op, "==");
        const run = async () => {
          const docs = [];
          for (const [k, valueData] of data.entries()) {
            if (!k.startsWith(`${name}/`)) continue;
            if (valueData?.[field] !== value) continue;
            const id = k.slice(name.length + 1);
            const doc = makeDoc(name, id); doc.ref = makeRef(name, id); docs.push(doc);
          }
          return { docs, size: docs.length };
        };
        return { limit() { return { get: run }; }, get: run };
      },
    };
  }
  const db = {
    collection,
    async runTransaction(work) {
      const staged = [];
      const tx = {
        get: ref => ref.get(),
        set(ref, value, options) { staged.push(() => ref.set(value, options)); return tx; },
      };
      // Commit only after a successful callback. A failed notification or
      // revision check must not leak a partial Personnel review write.
      const result = await work(tx);
      for (const commit of staged) await commit();
      operations.push('transaction-commit');
      return result;
    },
    batch() {
      const refs = [];
      return {
        delete(ref) { refs.push(ref); operations.push(`batch-delete:${ref.id}`); },
        async commit() { operations.push("batch-commit"); for (const ref of refs) { for (const k of [...data.keys()]) if (k.endsWith(`/${ref.id}`)) data.delete(k); } },
      };
    },
  };
  const bucket = {
    file(storagePath) {
      return {
        async delete() { operations.push(`storage-delete:${storagePath}`); if (storageDeleteShouldFail) throw new Error("simulated_delete_failure"); },
        async exists() { operations.push(`storage-exists:${storagePath}`); return [evidenceExists]; },
        async download() { return [Buffer.from("mock")]; },
      };
    },
    async deleteFiles({ prefix }) { operations.push(`storage-prefix-delete:${prefix}`); if (storageDeleteShouldFail) throw new Error("simulated_prefix_failure"); },
  };
  const admin = {
    app() { return { options: { projectId: "staff-request-app", storageBucket: "staff-request-app.firebasestorage.app" } }; },
    storage() { return { bucket() { return bucket; } }; },
    firestore: {
      FieldValue: { serverTimestamp() { return "SERVER_TS"; } },
      Timestamp: { now() { return "NOW_TS"; } },
    },
  };
  const service = createPersonnelSubmissionService({
    admin,
    db,
    HttpsError,
    requirementKey(value) { return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); },
    isoDateKey(value) { const v = String(value || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; },
    resolvePersonnelCredentialStatus() { return { status: "Active" }; },
    builtinRequirements: {},
    async loadSettings() { return { enforcement: {}, rules: {}, blockingCertificateKeys: {} }; },
    async listRequirementCatalog() { return [
      { key: 'fire_response_certificate', displayName: 'Fire Response Certificate', bookingPolicy: 'bookable', bookable: true, expiryRequired: true },
      { key: 'bls_certificate', displayName: 'BLS Certificate', bookingPolicy: 'bookable', bookable: true, expiryRequired: true },
    ]; },
    async audit(actor, action, details) { audits.push({ actor, action, details }); },
  });
  return {
    service, data, operations, audits,
    set(collectionName, id, value) { data.set(key(collectionName, id), clone(value)); },
    get(collectionName, id) { return data.get(key(collectionName, id)); },
    setStorageDeleteFailure(value) { storageDeleteShouldFail = value; },
    setEvidenceExists(value) { evidenceExists = value; },
  };
}

(async () => {
  let checks = 0;
  function check(value, label) { assert.ok(value, label); checks += 1; console.log(`PASS ${checks}: ${label}`); }
  const actor = { employeeId: "7838", todayDateKey: "2026-09-14", role: "operation", accessReason: "operation" };

  const h = createHarness();
  h.set("personnelCredentialSubmissions", "sub1", {
    submissionKind: "credential", employeeId: "1001", requirementKey: "bls_certificate", requirementName: "BLS Certificate",
    status: "needs_review", storagePath: "personnel-submissions/1001/credential/bls_certificate/sub1.pdf", fileName: "bls.pdf", contentType: "application/pdf", byteSize: 100,
  });
  const result = await h.service.handleControl("review_submission", { submissionId: "sub1", submissionKind: "credential", decision: "request_new_document", reviewReason: "Upload a clearer certificate" }, actor);
  check(result.decision === "request_new_document", "Request New Document returns an explicit decision");
  check(h.get("personnelCredentialSubmissions", "sub1").status === "changes_requested", "Request New Document records changes_requested");
  check(h.get("personnelCredentialSubmissions", "sub1").storageDeletionPending === true, "Failed evidence deletion is tracked instead of hidden");
  check(!!h.get("personnelCredentialSubmissions", "sub1").storagePath, "Failed evidence deletion keeps the storage path referenced");
  check(h.audits.some((item) => item.action === "personnel_submission_changes_requested"), "Request New Document writes an audit event");

  h.setStorageDeleteFailure(false);
  const cleanup = await h.service.handleControl("retry_storage_cleanup", { submissionId: "sub1", submissionKind: "credential" }, actor);
  check(cleanup.cleaned === true, "Lifecycle retry completes tracked cleanup");
  check(h.get("personnelCredentialSubmissions", "sub1").storagePath === "", "Successful lifecycle retry clears the storage path only after delete succeeds");
  check(h.get("personnelCredentialSubmissions", "sub1").storageDeletionPending === false, "Successful lifecycle retry clears pending state");

  const missing = createHarness();
  missing.setStorageDeleteFailure(false);
  missing.setEvidenceExists(false);
  missing.set("personnelCredentialSubmissions", "sub2", {
    submissionKind: "credential", employeeId: "1002", requirementKey: "bls_certificate", requirementName: "BLS Certificate",
    status: "needs_review", storagePath: "personnel-submissions/1002/credential/bls_certificate/sub2.pdf", expiryDate: "2027-09-14",
  });
  let approveFailed = false;
  try { await missing.service.handleControl("review_submission", { submissionId: "sub2", submissionKind: "credential", decision: "approve", reviewReason: "" }, actor); }
  catch (error) { approveFailed = error.code === "failed-precondition"; }
  check(approveFailed, "Approval fails closed when secure evidence is missing");
  check(missing.get("personnelCredentialSubmissions", "sub2").status === "needs_review", "Failed approval leaves the submission reviewable and unchanged");

  let reasonFailed = false;
  try { await missing.service.handleControl("review_submission", { submissionId: "sub2", submissionKind: "credential", decision: "reject", reviewReason: "" }, actor); }
  catch (error) { reasonFailed = error.code === "invalid-argument"; }
  check(reasonFailed, "Reject requires a review reason");

  const purge = createHarness();
  purge.setStorageDeleteFailure(true);
  purge.set("personnelCredentialSubmissions", "old1", { employeeId: "1003", storagePath: "personnel-submissions/1003/credential/x/old1.pdf" });
  let purgeFailed = false;
  try { await purge.service.purgeEmployee("1003"); } catch { purgeFailed = true; }
  check(purgeFailed, "Inactive purge fails if secure storage prefix deletion fails");
  check(!!purge.get("personnelCredentialSubmissions", "old1"), "Failed inactive purge keeps Firestore metadata so storage is not orphaned");
  check(!purge.operations.includes("batch-commit"), "Inactive purge does not delete submission metadata after a storage cleanup failure");

  purge.setStorageDeleteFailure(false);
  await purge.service.purgeEmployee("1003");
  const prefixIndex = purge.operations.lastIndexOf("storage-prefix-delete:personnel-submissions/1003/");
  const commitIndex = purge.operations.lastIndexOf("batch-commit");
  check(prefixIndex >= 0 && commitIndex > prefixIndex, "Inactive purge deletes the storage prefix before committing metadata deletion");
  check(!purge.get("personnelCredentialSubmissions", "old1"), "Successful inactive purge removes submission metadata after storage cleanup");

  const booking = createHarness();
  booking.setStorageDeleteFailure(false);
  booking.set('personnelBookingSubmissions', 'date-only', {
    submissionKind: 'booking', employeeId: '1004', requirementKey: 'fire_response_certificate',
    requirementName: 'Fire Response Certificate', status: 'needs_review', bookingDate: '2027-01-01', storagePath: '',
  });
  await booking.service.handleControl('review_submission', { submissionId: 'date-only', submissionKind: 'booking', decision: 'approve' }, actor);
  check(booking.get('personnelBookingSubmissions', 'date-only').status === 'approved', 'Fire date-only booking is approved without a storage object');
  check(!booking.operations.some(op => op.startsWith('storage-exists:')), 'Date-only Fire booking does not probe nonexistent evidence');
  const lifeSupport = createHarness();
  lifeSupport.set('personnelBookingSubmissions', 'required-evidence', {
    submissionKind: 'booking', employeeId: '1005', requirementKey: 'bls_certificate', status: 'needs_review',
    bookingDate: '2027-01-01', storagePath: '', bookingPolicyContext: { attachmentRequired: true },
  });
  await assert.rejects(() => lifeSupport.service.handleControl('review_submission', { submissionId: 'required-evidence', submissionKind: 'booking', decision: 'approve' }, actor), error => error.code === 'failed-precondition');
  check(lifeSupport.get('personnelBookingSubmissions', 'required-evidence').status === 'needs_review', 'Life Support missing evidence fails closed with no approval write');

  console.log(`DUTYSYNC PERSONNEL PLATFORM PATCH 3 BEHAVIOR: ${checks} checks passed`);
})().catch((error) => { console.error(error); process.exit(1); });
