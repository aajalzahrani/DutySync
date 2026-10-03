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

function pdfBytes(label = "legacy") {
  return Buffer.from(`%PDF-1.7\n% DutySync ${label}\n`);
}

function missingObjectError() {
  const error = new Error("No such object");
  error.code = 404;
  return error;
}

function buildHarness({
  requirementKey = "isbar_certificate",
  previewMetadata = null,
  originalExists = true,
  originalBuffer = pdfBytes(),
  missingStoredPreview = false,
  renderDelayMs = 0,
  renderedPageCount = 1,
  renderFailure = "",
} = {}) {
  const originalVerification = { status: "trusted_legacy", marker: "must_survive" };
  const state = {
    employeeId: "14978",
    submissionKind: "credential",
    requirementKey,
    requirementName: requirementKey,
    fileName: `${requirementKey}.pdf`,
    contentType: "application/pdf",
    storagePath: `personnel-submissions/14978/credential/${requirementKey}/sub-1.pdf`,
    status: "approved",
    verification: originalVerification,
    expiryDate: "2027-09-21",
    ...(previewMetadata || {}),
  };

  const objects = new Map();
  if (originalExists) objects.set(state.storagePath, Buffer.from(originalBuffer));
  if (previewMetadata?.previewPages?.length && !missingStoredPreview) {
    for (const entry of previewMetadata.previewPages) objects.set(entry.path, Buffer.from("jpeg-existing"));
  }

  let renderCount = 0;
  let auditCount = 0;
  let transactionQueue = Promise.resolve();

  function applyUpdate(update) {
    for (const [key, value] of Object.entries(update || {})) {
      if (value && value.__increment != null) state[key] = Number(state[key] || 0) + Number(value.__increment);
      else if (value && value.__serverTimestamp) state[key] = new Date();
      else state[key] = value;
    }
  }

  const ref = {
    id: "sub-1",
    parent: { id: "personnelCredentialSubmissions" },
    async get() { return { exists: true, data: () => ({ ...state }) }; },
    async set(update, options) {
      assert.ok(options?.merge, "preview updates must merge with the submission");
      applyUpdate(update);
    },
  };

  const bucket = {
    file(objectPath) {
      return {
        async download() {
          if (!objects.has(objectPath)) throw missingObjectError();
          return [objects.get(objectPath)];
        },
        async save(buffer) { objects.set(objectPath, Buffer.from(buffer)); },
        async delete() { objects.delete(objectPath); },
      };
    },
    async deleteFiles({ prefix }) {
      for (const key of Array.from(objects.keys())) if (key.startsWith(prefix)) objects.delete(key);
    },
  };

  const db = {
    collection() {
      return { doc() { return ref; } };
    },
    runTransaction(callback) {
      const run = transactionQueue.then(async () => {
        const writes = [];
        const transaction = {
          async get(targetRef) { return targetRef.get(); },
          set(targetRef, update, options) { writes.push({ targetRef, update, options }); },
        };
        const result = await callback(transaction);
        for (const write of writes) await write.targetRef.set(write.update, write.options);
        return result;
      });
      transactionQueue = run.catch(() => undefined);
      return run;
    },
  };

  const admin = {
    firestore: {
      FieldValue: {
        serverTimestamp: () => ({ __serverTimestamp: true }),
        increment: (value) => ({ __increment: value }),
      },
      Timestamp: { now: () => new Date() },
    },
    app: () => ({ options: { projectId: "staff-request-app", storageBucket: "staff-request-app.firebasestorage.app" } }),
    storage: () => ({ bucket: () => bucket }),
  };

  const service = createPersonnelSubmissionService({
    admin,
    db,
    HttpsError: FakeHttpsError,
    requirementKey: (value) => String(value || "").trim().toLowerCase(),
    isoDateKey: (value) => value || null,
    resolvePersonnelCredentialStatus: () => ({ status: "Active" }),
    builtinRequirements: {},
    loadSettings: async () => ({}),
    listRequirementCatalog: async () => [],
    audit: async () => { auditCount += 1; },
    analyzeDocument: async () => { throw new Error("lazy_preview_must_not_run_document_intelligence"); },
    renderPreviewPages: async ({ buffer, maxPages }) => {
      renderCount += 1;
      assert.ok(Buffer.isBuffer(buffer), "renderer receives the original PDF bytes");
      assert.equal(maxPages, 5, "lazy viewer has a hard five-page safety ceiling");
      if (renderDelayMs) await new Promise((resolve) => setTimeout(resolve, renderDelayMs));
      if (renderFailure) throw new Error(renderFailure);
      return {
        pageCount: renderedPageCount,
        previewPages: Array.from({ length: renderedPageCount }, (_, index) => ({
          buffer: Buffer.from(`jpeg-generated-${index + 1}`),
          width: 900,
          height: 1273,
          contentType: "image/jpeg",
        })),
      };
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 10))),
  });

  return { service, state, objects, getRenderCount: () => renderCount, getAuditCount: () => auditCount };
}

async function load(harness) {
  return harness.service.handleSelf(
    "get_my_submission_preview",
    { submissionId: "sub-1", submissionKind: "credential" },
    { employeeId: "14978" },
  );
}

async function main() {
  let assertions = 0;
  const check = (condition, message) => {
    assert.ok(condition, message);
    assertions += 1;
    console.log(`PASS ${message}`);
  };

  const genericKeys = [
    "bls_certificate",
    "acls_certificate",
    "pals_certificate",
    "nrp_certificate",
    "scfhs_license",
    "medical_malpractice_insurance",
    "fire_response_certificate",
    "disaster_management_certificate",
    "basic_infection_control_skills_license_bicsl",
    "cyber_security_certificate",
    "isbar_certificate",
    "basic_radiation_safety_certificate",
    "bg_machine_certificate",
    "kfmc_id",
    "custom_dynamic_requirement",
  ];

  for (const requirementKey of genericKeys) {
    const h = buildHarness({ requirementKey });
    const first = await load(h);
    check(first.pageCount === 1 && first.pages.length === 1, `${requirementKey}: first view generates a private preview`);
    check(h.getRenderCount() === 1, `${requirementKey}: first view renders exactly once`);
    check(h.state.previewStatus === "ready" && h.state.previewGenerationReason === "legacy_lazy_backfill", `${requirementKey}: lazy preview metadata is persisted`);
    check(h.state.status === "approved" && h.state.verification?.marker === "must_survive", `${requirementKey}: Personnel approval and verification are untouched`);
    check(h.getAuditCount() === 0, `${requirementKey}: viewing does not run approval, verification, or audit workflow`);
    const second = await load(h);
    check(second.pages.length === 1 && h.getRenderCount() === 1, `${requirementKey}: second view reuses the cached preview`);
  }

  {
    const h = buildHarness({ requirementKey: "medical_malpractice_insurance", renderedPageCount: 5 });
    const result = await load(h);
    check(result.pageCount === 5 && result.pages.length === 5, "Medical malpractice PDF can render all five supported pages");
    check(h.getRenderCount() === 1, "Five-page preview still renders only once");
  }

  {
    const h = buildHarness({ requirementKey: "custom_dynamic_requirement", renderDelayMs: 35 });
    const [a, b] = await Promise.all([load(h), load(h)]);
    check(a.pages.length === 1 && b.pages.length === 1, "Concurrent viewers both receive the preview");
    check(h.getRenderCount() === 1, "Cross-request preview lease prevents duplicate rendering");
    check(Number(h.state.previewGenerationAttempts || 0) === 1, "Concurrent first-open attempts record a single generation claim");
  }

  {
    const pagePath = "personnel-submissions/14978/credential/isbar_certificate/sub-1/preview/page-01.jpg";
    const h = buildHarness({
      previewMetadata: {
        previewRoot: "personnel-submissions/14978/credential/isbar_certificate/sub-1/preview",
        previewStatus: "ready",
        previewPages: [{ path: pagePath, pageNumber: 1, width: 900, height: 1273, byteSize: 20, contentType: "image/jpeg" }],
      },
      missingStoredPreview: true,
    });
    const result = await load(h);
    check(result.pages.length === 1 && h.getRenderCount() === 1, "Missing preview object self-repairs from the original PDF");
    check(h.state.previewGenerationReason === "preview_self_repair", "Self-repair is explicitly recorded");
  }

  {
    const h = buildHarness({
      previewMetadata: {
        previewStatus: "failed",
        previewLastError: "storage_download_failed",
        previewGenerationFailedAt: new Date(Date.now() - 60000),
      },
    });
    const result = await load(h);
    check(result.pages.length === 1 && h.state.previewStatus === "ready", "Retry recovers a previously failed preview when the original PDF is available");
    check(h.getRenderCount() === 1, "Retry performs one render after a persisted failure");
  }

  {
    const h = buildHarness({
      previewMetadata: {
        previewStatus: "generating",
        previewGenerationToken: "stale-token",
        previewGenerationStartedAt: new Date(Date.now() - 5 * 60 * 1000),
      },
    });
    const result = await load(h);
    check(result.pages.length === 1 && h.state.previewStatus === "ready", "A stale generation lease self-recovers on the next view");
    check(h.getRenderCount() === 1, "Stale lease recovery renders exactly once");
  }

  {
    const h = buildHarness({ originalExists: false });
    await assert.rejects(load(h), (error) => error?.code === "not-found" && /original pdf/i.test(error.message));
    assertions += 1;
    console.log("PASS Missing original PDF returns a distinct not-found error");
    check(h.state.previewStatus === "source_missing" && h.getRenderCount() === 0, "Missing original does not invoke the renderer");
  }

  {
    const h = buildHarness({ originalBuffer: Buffer.from("not a pdf") });
    await assert.rejects(load(h), (error) => error?.code === "failed-precondition" && /pdf documents only/i.test(error.message));
    assertions += 1;
    console.log("PASS Non-PDF legacy object is rejected without document re-verification");
    check(h.getRenderCount() === 0, "Non-PDF legacy object never reaches the PDF renderer");
  }

  for (const [failure, fragment] of [
    ["pdf_password_protected", "password-protected"],
    ["pdf_page_limit_exceeded", "more than 5 pages"],
    ["pdf_corrupt", "damaged"],
  ]) {
    const h = buildHarness({ renderFailure: failure });
    await assert.rejects(load(h), (error) => error?.code === "failed-precondition" && error.message.toLowerCase().includes(fragment));
    assertions += 1;
    console.log(`PASS ${failure} is surfaced as a stable viewer-safe error`);
    check(h.state.previewStatus === "failed", `${failure}: failed generation is persisted for diagnostics`);
    check(h.state.status === "approved" && h.state.verification?.marker === "must_survive" && h.state.expiryDate === "2027-09-21", `${failure}: preview failure cannot change Personnel status, verification, or expiry`);
  }

  {
    const h = buildHarness({ renderFailure: "renderer_crashed" });
    await assert.rejects(load(h), (error) => error?.code === "unavailable" && /renderer stopped unexpectedly/i.test(error.message));
    assertions += 1;
    console.log("PASS Renderer crash is surfaced as a retryable unavailable state");
    check(h.state.previewStatus === "failed" && h.state.previewLastError === "renderer_crashed", "Renderer crash state remains distinct and retryable");
    check(h.state.status === "approved" && h.state.verification?.marker === "must_survive", "Renderer crash cannot change canonical Personnel approval");
  }

  const submissionSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelSubmission.js"), "utf8");
  const intelligenceSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelDocumentIntelligence.js"), "utf8");
  const count = (needle) => submissionSource.split(needle).length - 1;
  check(count(".where(") === 12, "Lazy preview matches the reviewed unified Action Center where-query surface");
  check(count(".limit(") === 11, "Lazy preview matches the reviewed unified Action Center bounded query limits");
  check(count(".startAfter(") === 1, "Lazy preview preserves the single reviewed active-booking cursor query");
  check(submissionSource.includes('.where("bookingDate", ">=", todayDateKey)'), "Active booking register remains a single-field bookingDate range query");
  check(count("collectionGroup(") === 0, "Lazy preview adds no collectionGroup query");
  check(submissionSource.includes("renderPreviewPages = renderPersonnelPdfPreviewPages"), "Lazy preview uses the render-only PDF path");
  check(!submissionSource.slice(submissionSource.indexOf("async function ensureSubmissionPreview"), submissionSource.indexOf("async function readStoredPreview")).includes("analyzeDocument("), "Opening a legacy PDF does not rerun Document Intelligence/OCR");
  check(intelligenceSource.includes("async function renderPdfPreviewPages"), "Render-only PDF preview API is exported by Document Intelligence");
  check(submissionSource.includes('const failure = cleanText(error?.code || error?.message'), "Preview generation persists stable renderer failure codes");

  console.log(`PERSONNEL LEGACY PDF LAZY PREVIEW: ${assertions} PASS`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
