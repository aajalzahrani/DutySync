"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(process.argv[2] || path.resolve(__dirname, ".."));
const modulePath = path.join(root, "functions", "personnelSubmission.js");

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "./personnelDocumentIntelligence") {
    return {
      LIFE_SUPPORT_KEYS: new Set(["bls_certificate", "acls_certificate", "pals_certificate", "nrp_certificate"]),
      analyzePersonnelDocument: async () => ({}),
      normalizeEmployeeReference: (value) => String(value || ""),
      renderPdfPreviewPages: async () => [],
      structuredReviewReason: (code) => ({ code, message: String(code || "") }),
    };
  }
  if (request === "./personnelQrDecoder") {
    return { decodeSubmissionQrValues: () => [] };
  }
  return originalLoad.call(this, request, parent, isMain);
};

let submissionModule;
try {
  delete require.cache[require.resolve(modulePath)];
  submissionModule = require(modulePath);
} finally {
  Module._load = originalLoad;
}

class HttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function mergeDeep(target, patch) {
  const next = { ...(target || {}) };
  for (const [key, value] of Object.entries(patch || {})) {
    if (value && typeof value === "object" && !Array.isArray(value) && value.__serverTimestamp !== true) {
      next[key] = mergeDeep(next[key] && typeof next[key] === "object" ? next[key] : {}, value);
    } else {
      next[key] = value;
    }
  }
  return next;
}

function makeHarness() {
  const stores = {
    personnelBookingSubmissions: {},
    personnelCredentialSubmissions: {},
    personnelFiles: {},
    personnelRequirementAssignments: {},
    personnelVerificationSources: {},
  };
  const audits = [];
  let timestampCounter = 1000;

  function makeSnapshot(collectionName, id) {
    const value = stores[collectionName] && stores[collectionName][id];
    return {
      id,
      exists: value != null,
      data: () => (value == null ? undefined : clone(value)),
      ref: { parent: { id: collectionName } },
    };
  }

  function makeDocRef(collectionName, id) {
    return {
      id,
      parent: { id: collectionName },
      async get() {
        return makeSnapshot(collectionName, id);
      },
      async set(patch, options = {}) {
        if (!stores[collectionName]) stores[collectionName] = {};
        stores[collectionName][id] = options.merge
          ? mergeDeep(stores[collectionName][id] || {}, clone(patch))
          : clone(patch);
      },
      async update(patch) {
        stores[collectionName][id] = mergeDeep(stores[collectionName][id] || {}, clone(patch));
      },
    };
  }

  const db = {
    collection(name) {
      return {
        id: name,
        doc(id = `auto_${Math.random().toString(16).slice(2)}`) {
          return makeDocRef(name, id);
        },
        where(field, op, expected) {
          const query = {
            _limit: Infinity,
            limit(value) { this._limit = value; return this; },
            async get() {
              const docs = Object.entries(stores[name] || {})
                .filter(([, value]) => op === "==" && value[field] === expected)
                .slice(0, this._limit)
                .map(([id]) => makeSnapshot(name, id));
              return { docs, size: docs.length };
            },
          };
          return query;
        },
        limit(value) {
          return {
            async get() {
              const docs = Object.keys(stores[name] || {}).slice(0, value).map((id) => makeSnapshot(name, id));
              return { docs, size: docs.length };
            },
          };
        },
      };
    },
    doc(fullPath) {
      const [collectionName, id] = String(fullPath).split("/");
      return makeDocRef(collectionName, id);
    },
    async runTransaction(callback) {
      const transaction = {
        async get(ref) { return ref.get(); },
        set(ref, patch, options = {}) {
          if (!stores[ref.parent.id]) stores[ref.parent.id] = {};
          stores[ref.parent.id][ref.id] = options.merge
            ? mergeDeep(stores[ref.parent.id][ref.id] || {}, clone(patch))
            : clone(patch);
        },
        update(ref, patch) {
          stores[ref.parent.id][ref.id] = mergeDeep(stores[ref.parent.id][ref.id] || {}, clone(patch));
        },
      };
      return callback(transaction);
    },
  };

  const admin = {
    firestore: {
      FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true, n: ++timestampCounter }) },
      Timestamp: { now: () => ({ _seconds: ++timestampCounter, _nanoseconds: 0 }) },
    },
    app: () => ({ options: { projectId: "staff-request-app", storageBucket: "unused" } }),
    storage: () => ({ bucket: () => ({ file: () => ({ exists: async () => [true] }) }) }),
  };

  function resolvePersonnelCredentialStatus(input) {
    if (input.bookingApproved === true && input.bookingDate) {
      return { status: input.bookingDate >= input.asOfDate ? "Booked" : "Expired" };
    }
    if (input.expiryRequired !== false && input.expiryDate && input.expiryDate < input.asOfDate) return { status: "Expired" };
    if (input.expiryRequired !== false && !input.expiryDate) return { status: input.required !== false ? "Missing Required" : "Missing" };
    return { status: "Active" };
  }

  const service = submissionModule.createPersonnelSubmissionService({
    admin,
    db,
    HttpsError,
    requirementKey: (value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""),
    isoDateKey: (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "",
    resolvePersonnelCredentialStatus,
    builtinRequirements: {
      acls_certificate: { key: "acls_certificate", displayName: "ACLS Certificate", warningDays: 60, expiryRequired: true, bookingPolicy: "bookable", bookable: true },
    },
    loadSettings: async () => ({
      blockingCertificateKeys: { acls_certificate: true },
      rules: { expiredBlocks: true, missingRequiredBlocks: true, nearlyExpiredBlocks: false, bookedDoesNotBlock: true },
      enforcement: { blockBooking: false },
    }),
    listRequirementCatalog: async () => ([{ key: "acls_certificate", displayName: "ACLS Certificate", warningDays: 60, expiryRequired: true, bookingPolicy: "bookable", bookable: true, blockingBehavior: "blocking" }]),
    audit: async (actor, action, details, transaction) => {
      audits.push({ actor: actor.employeeId, action, details: clone(details), inTransaction: !!transaction });
    },
  });

  const actor = { employeeId: "9001", todayDateKey: "2026-09-26", role: "operation", data: { fullName: "Reviewer" } };
  return { stores, audits, service, actor };
}

let pass = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    pass += 1;
    console.log(`PASS ${String(pass).padStart(2, "0")} ${name}`);
  });
}

(async () => {
  await test("legacy booking rejection clears the exact canonical booking and recalculates status", async () => {
    const h = makeHarness();
    h.stores.personnelFiles["22569"] = {
      employeeIdNormalized: "22569",
      staffName: "Mutlaq Eid Aleid",
      items: [{ certificateKey: "acls_certificate", certificateName: "ACLS Certificate", required: true, expiryDate: "2026-09-01", bookingDate: "2026-10-03", status: "Booked", employeeVisibleStatus: "Booked", bookingEvidenceSubmissionId: null, bookingVerificationStatus: "" }],
    };
    h.stores.personnelBookingSubmissions.legacy1 = {
      submissionKind: "booking", employeeId: "22569", employeeName: "Mutlaq Eid Aleid", requirementKey: "acls_certificate", requirementName: "ACLS Certificate", status: "needs_review", bookingDate: "2026-10-03", reconciliationSource: "legacy_personnel_file", reconciliationVersion: 1,
    };
    const result = await h.service.handleControl("review_submission", { submissionId: "legacy1", submissionKind: "booking", decision: "reject", reviewReason: "Booking is not valid" }, h.actor);
    assert.equal(result.reconciliationCanonicalCleared, true);
    const item = h.stores.personnelFiles["22569"].items[0];
    assert.equal(item.bookingDate, null);
    assert.equal(item.status, "Expired");
    assert.equal(h.stores.personnelBookingSubmissions.legacy1.status, "rejected");
    assert.equal(h.audits.length, 1);
    assert.equal(h.audits[0].action, "personnel_submission_rejected");
    assert.equal(h.audits[0].details.safeDetails.canonicalBookingCleared, true);
    assert.equal(h.audits[0].inTransaction, true);
  });

  await test("booking correction requests are rejected server-side; booking decisions are approve or reject only", async () => {
    const h = makeHarness();
    h.stores.personnelFiles["22569"] = {
      items: [{ certificateKey: "acls_certificate", required: true, expiryDate: "2026-12-31", bookingDate: "2026-10-03", status: "Booked", employeeVisibleStatus: "Booked" }],
    };
    h.stores.personnelBookingSubmissions.legacy2 = {
      submissionKind: "booking", employeeId: "22569", requirementKey: "acls_certificate", status: "needs_review", bookingDate: "2026-10-03", reconciliationSource: "legacy_personnel_file",
    };
    await assert.rejects(
      () => h.service.handleControl("review_submission", { submissionId: "legacy2", submissionKind: "booking", decision: "request_new_document", reviewReason: "Use the corrected booking date" }, h.actor),
      (error) => error && error.code === "invalid-argument" && /approve or reject/i.test(error.message),
    );
    assert.equal(h.stores.personnelFiles["22569"].items[0].bookingDate, "2026-10-03");
    assert.equal(h.stores.personnelFiles["22569"].items[0].status, "Booked");
    assert.equal(h.stores.personnelBookingSubmissions.legacy2.status, "needs_review");
  });

  await test("legacy booking approval links the reconciled submission and becomes confirmed", async () => {
    const h = makeHarness();
    h.stores.personnelFiles["22569"] = {
      employeeIdNormalized: "22569",
      staffName: "Mutlaq Eid Aleid",
      items: [{ certificateKey: "acls_certificate", certificateName: "ACLS Certificate", required: true, expiryDate: "2026-09-01", bookingDate: "2026-10-03", status: "Booked", employeeVisibleStatus: "Booked", bookingEvidenceSubmissionId: null, bookingVerificationStatus: "" }],
    };
    h.stores.personnelBookingSubmissions.legacyApprove = {
      submissionKind: "booking", employeeId: "22569", employeeName: "Mutlaq Eid Aleid", requirementKey: "acls_certificate", requirementName: "ACLS Certificate", status: "needs_review", bookingDate: "2026-10-03", reconciliationSource: "legacy_personnel_file", reconciliationVersion: 1, reviewReasonCodes: [],
    };
    const result = await h.service.handleControl("review_submission", { submissionId: "legacyApprove", submissionKind: "booking", decision: "approve", reviewReason: "" }, h.actor);
    assert.equal(result.decision, "approved");
    const item = h.stores.personnelFiles["22569"].items[0];
    assert.equal(item.bookingDate, "2026-10-03");
    assert.equal(item.status, "Booked");
    assert.equal(item.bookingEvidenceSubmissionId, "legacyApprove");
    assert.equal(item.bookingVerificationStatus, "verified");
    assert.equal(item.bookingVerifiedBy, h.actor.employeeId);
    assert.equal(h.stores.personnelBookingSubmissions.legacyApprove.status, "approved");
    assert.equal(h.stores.personnelBookingSubmissions.legacyApprove.filingStatus, "not_required");
  });

  await test("legacy booking review fails closed if the canonical date changed", async () => {
    const h = makeHarness();
    h.stores.personnelFiles["22569"] = {
      items: [{ certificateKey: "acls_certificate", required: true, expiryDate: "2026-12-31", bookingDate: "2026-10-15", status: "Booked", employeeVisibleStatus: "Booked" }],
    };
    h.stores.personnelBookingSubmissions.legacy3 = {
      submissionKind: "booking", employeeId: "22569", requirementKey: "acls_certificate", status: "needs_review", bookingDate: "2026-10-03", reconciliationSource: "legacy_personnel_file",
    };
    await assert.rejects(
      () => h.service.handleControl("review_submission", { submissionId: "legacy3", submissionKind: "booking", decision: "reject", reviewReason: "No longer correct" }, h.actor),
      (error) => error && error.code === "failed-precondition" && /booking date changed/i.test(error.message),
    );
    assert.equal(h.stores.personnelFiles["22569"].items[0].bookingDate, "2026-10-15");
    assert.equal(h.stores.personnelBookingSubmissions.legacy3.status, "needs_review");
  });

  await test("normal booking rejection preserves the current canonical Personnel record", async () => {
    const h = makeHarness();
    h.stores.personnelFiles["22569"] = {
      items: [{ certificateKey: "acls_certificate", required: true, expiryDate: "2026-12-31", bookingDate: "2026-10-03", status: "Booked", employeeVisibleStatus: "Booked" }],
    };
    h.stores.personnelBookingSubmissions.normal1 = {
      submissionKind: "booking", employeeId: "22569", requirementKey: "acls_certificate", status: "needs_review", bookingDate: "2026-10-20",
    };
    const result = await h.service.handleControl("review_submission", { submissionId: "normal1", submissionKind: "booking", decision: "reject", reviewReason: "Not confirmed" }, h.actor);
    assert.equal(result.decision, "reject");
    assert.equal(h.stores.personnelFiles["22569"].items[0].bookingDate, "2026-10-03");
    assert.equal(h.stores.personnelBookingSubmissions.normal1.status, "rejected");
  });

  console.log(`PERSONNEL UNIFIED WORKFLOW v1.1.1 BEHAVIOR: ${pass} PASS`);
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
