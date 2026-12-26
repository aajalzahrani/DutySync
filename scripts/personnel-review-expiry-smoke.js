"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createPersonnelSubmissionService } = require(path.join(process.cwd(), "functions", "personnelSubmission.js"));

class FakeHttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function buildHarness({
  expiryRequired = true,
  expiryDate = null,
  detectedExpiryDate = null,
  reviewReasonCodes = ["expiry_not_detected"],
  reviewReason = "Expiry date could not be confirmed automatically",
} = {}) {
  const submission = {
    submissionKind: "credential",
    employeeId: "20496",
    employeeName: "Example Employee",
    requirementKey: "fire_response_certificate",
    requirementName: "Fire Response Certificate",
    status: "needs_review",
    expiryRequired,
    expiryDate,
    detectedExpiryDate,
    expirySource: expiryDate ? "printed" : "",
    reviewReasonCodes: [...reviewReasonCodes],
    reviewReason,
    storagePath: "personnel-submissions/20496/credential/fire/sub-1.pdf",
    verification: { status: "needs_review" },
    documentDetails: {
      certificateType: "Fire Response Certificate",
      expiryDate: detectedExpiryDate || "",
      expirySource: detectedExpiryDate ? "printed" : "",
    },
  };
  const personnelFile = { employeeId: "20496", staffName: "Example Employee", items: [] };
  const audits = [];

  function snap(state, exists = true) {
    return { exists, data: () => ({ ...state }) };
  }

  function merge(target, update) {
    for (const [key, value] of Object.entries(update || {})) target[key] = value?.__serverTimestamp ? new Date("2026-09-22T12:00:00Z") : value;
  }

  const submissionRef = {
    id: "sub-1",
    async get() { return snap(submission); },
    async set(update) { merge(submission, update); },
  };
  const fileRef = {
    id: "20496",
    async get() { return snap(personnelFile, Object.keys(personnelFile).length > 0); },
    async set(update) { merge(personnelFile, update); },
  };

  const db = {
    collection(name) {
      return {
        doc(id) {
          if (name === "personnelCredentialSubmissions" && id === "sub-1") return submissionRef;
          if (name === "personnelFiles" && id === "20496") return fileRef;
          throw new Error(`Unexpected document path: ${name}/${id}`);
        },
      };
    },
    async runTransaction(callback) {
      const writes = [];
      const transaction = {
        get(ref) { return ref.get(); },
        set(ref, update, options) { writes.push({ ref, update, options }); },
      };
      const result = await callback(transaction);
      for (const write of writes) await write.ref.set(write.update, write.options);
      return result;
    },
  };

  const admin = {
    firestore: {
      FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) },
      Timestamp: { now: () => new Date("2026-09-22T12:00:00Z") },
    },
    app: () => ({ options: { projectId: "staff-request-app", storageBucket: "staff-request-app.firebasestorage.app" } }),
    storage: () => ({ bucket: () => ({ file: () => ({ exists: async () => [true] }) }) }),
  };

  const service = createPersonnelSubmissionService({
    admin,
    db,
    HttpsError: FakeHttpsError,
    requirementKey: (value) => String(value || "").trim().toLowerCase(),
    isoDateKey: (value) => String(value || "").trim() || null,
    resolvePersonnelCredentialStatus: ({ expiryRequired: required, expiryDate: applied }) => ({ status: required && !applied ? "Missing Required" : "Active" }),
    builtinRequirements: {},
    loadSettings: async () => ({}),
    listRequirementCatalog: async () => [{
      key: "fire_response_certificate",
      displayName: "Fire Response Certificate",
      expiryRequired,
      warningDays: 30,
    }],
    audit: async (actor, action, data) => audits.push({ actor, action, data }),
  });

  const actor = { employeeId: "9001", role: "owner", todayDateKey: "2026-09-22" };
  const review = (payload) => service.handleControl("review_submission", {
    submissionId: "sub-1",
    submissionKind: "credential",
    decision: "approve",
    reviewReason: "",
    ...payload,
  }, actor);
  return { submission, personnelFile, audits, review, service };
}

async function main() {
  let checks = 0;
  const check = (condition, message) => {
    assert.ok(condition, message);
    checks += 1;
    console.log(`PASS ${checks}: ${message}`);
  };

  {
    const h = buildHarness();
    await assert.rejects(() => h.review({}), (error) => error.code === "failed-precondition" && /expiry date/i.test(error.message));
    checks += 1;
    check(h.submission.status === "needs_review" && h.personnelFile.items.length === 0, "Required missing expiry cannot produce an approved Personnel record");
  }

  {
    const h = buildHarness();
    await assert.rejects(() => h.review({ reviewerExpiryDate: "2027-02-30" }), (error) => error.code === "invalid-argument");
    checks += 1;
    await assert.rejects(() => h.review({ reviewerExpiryDate: "2026-09-21" }), (error) => error.code === "invalid-argument" && /past/i.test(error.message));
    checks += 1;
    check(h.submission.status === "needs_review", "Invalid or expired reviewer dates do not change the submission");
  }

  {
    const h = buildHarness({ expiryDate: "2026-09-21", reviewReasonCodes: ["manual_review_required"], reviewReason: "Manual review is required" });
    await assert.rejects(() => h.review({ reviewReason: "Reviewed current evidence." }), (error) => error.code === "failed-precondition" && /already expired/i.test(error.message));
    checks += 1;
    check(h.submission.status === "needs_review" && h.personnelFile.items.length === 0, "A submission that expired while waiting for review cannot be promoted");
  }

  {
    const h = buildHarness({ detectedExpiryDate: null });
    const result = await h.review({ reviewerExpiryDate: "2027-09-21" });
    check(result.reviewed === true && result.decision === "approved", "Authorized review can complete a missing expiry");
    check(h.submission.status === "approved" && h.submission.expiryDate === "2027-09-21" && h.submission.expirySource === "reviewer_confirmed", "Submission stores the applied expiry with honest provenance");
    check(h.submission.filingStatus === "pending" && h.submission.approvalMode === "human_review", "Human-approved credentials route directly into Filing New");
    check(h.submission.reviewerConfirmedExpiryDate === "2027-09-21" && h.submission.expiryReviewEvidence.reviewerEmployeeId === "9001", "Submission records reviewer identity and confirmed date evidence");
    check(h.submission.expiryReviewEvidence.detectedExpiryDate === null && h.submission.expiryReviewEvidence.decision === "approve", "Review evidence preserves unresolved automatic detection and decision");
    const item = h.personnelFile.items[0];
    check(item.expiryDate === "2027-09-21" && item.expirySource === "reviewer_confirmed" && item.status === "Active", "Canonical Personnel item receives the reviewer-confirmed expiry and recalculated status");
    check(item.documentDetails.expiryDate === "" && item.documentDetails.appliedExpiryDate === "2027-09-21", "Detected document facts stay separate from the applied reviewer expiry");
    check(h.submission.reviewResolution.resolvedReasonCodes.includes("expiry_not_detected") && h.submission.reviewResolution.remainingReasonCodes.length === 0, "Only the resolved expiry reason is cleared");
    const audit = h.audits.at(-1);
    check(audit.action === "personnel_submission_approved" && audit.data.safeDetails.reviewerConfirmedExpiry === true, "Approval audit records reviewer expiry confirmation");
    check(audit.data.safeDetails.appliedExpiryDate === "2027-09-21" && audit.data.safeDetails.appliedExpirySource === "reviewer_confirmed", "Approval audit records applied expiry and source");
  }

  {
    const h = buildHarness({ reviewReasonCodes: ["expiry_not_detected", "employee_identity_ambiguous"] });
    await assert.rejects(() => h.review({ reviewerExpiryDate: "2027-09-21" }), (error) => error.code === "invalid-argument" && /reviewer note/i.test(error.message));
    checks += 1;
    check(h.submission.status === "needs_review", "Supplying expiry alone cannot silently clear another review blocker");
    check(h.personnelFile.items.length === 0 && h.audits.length === 0, "Rejected ambiguous-identity approval writes no canonical credential or success audit");
    await h.review({ reviewerExpiryDate: "2027-09-21", reviewReason: "Identity reviewed against the submitted document." });
    check(h.submission.reviewResolution.remainingReasonCodes.includes("employee_identity_ambiguous"), "Deliberate human approval preserves unresolved structured findings");
  }

  {
    const h = buildHarness({ expiryDate: "2027-09-21", reviewReasonCodes: [], reviewReason: "" });
    const result = await h.service.handleControl("review_submission", {
      submissionId: "sub-1",
      submissionKind: "credential",
      decision: "approve",
      reviewReason: "Approved automatically after document verification.",
      automated: true,
    }, { employeeId: "system:document_intelligence", role: "system", todayDateKey: "2026-09-22" });
    check(result.reviewed === true && result.decision === "approved", "Automated credential review completes through the same authoritative approval path");
    check(h.submission.status === "approved" && h.submission.filingStatus === "pending", "Auto-approved credentials route directly into Filing New");
    check(h.submission.approvalMode === "internal_auto_approval", "Auto-approved credential preserves its approval provenance");
  }

  {
    const h = buildHarness({ expiryRequired: false, reviewReasonCodes: [], reviewReason: "" });
    await h.review({});
    check(h.submission.status === "approved" && h.personnelFile.items[0].expiryDate === null, "Explicit no-expiry requirements may be approved without inventing a date");
  }

  const platformSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelFilePlatform.js"), "utf8");
  const appSource = fs.readFileSync(path.join(process.cwd(), "app", "StaffPersonnelFileLookupScreen.tsx"), "utf8");
  const serviceSource = fs.readFileSync(path.join(process.cwd(), "app", "personnelControlCenterService.ts"), "utf8");
  check(platformSource.includes("const actor = await resolveControlActor(payload, context);") && platformSource.includes("submissionService.handleControl(action, payload, actor)"), "Review callable resolves an authorized control actor before invoking review logic");
  check(appSource.includes("reviewerExpiryDate") && appSource.includes("DutySyncDateRangeCalendar") && appSource.includes("Approve & Send to Filing"), "Production review UI uses the existing calendar and submits the confirmed expiry");
  check(serviceSource.includes("reviewerExpiryDate?: string"), "Client callable contract includes the optional reviewer expiry field");

  console.log(`Personnel reviewer expiry smoke: PASS (${checks} assertions)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
