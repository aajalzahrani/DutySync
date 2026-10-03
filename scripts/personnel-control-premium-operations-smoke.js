"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = process.argv[2] || process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8").replace(/\r\n/g, "\n");
const screen = read("app/StaffPersonnelFileLookupScreen.tsx");
const serviceSource = read("app/personnelControlCenterService.ts");
const viewer = read("app/PersonnelDocumentViewer.tsx");
const presentation = read("app/personnelPresentation.ts");
const backendSource = read("functions/personnelSubmission.js");
const platformSource = read("functions/personnelFilePlatform.js");
const intelligence = read("functions/personnelDocumentIntelligence.js");
const packageJson = JSON.parse(read("package.json"));
const appJson = JSON.parse(read("app.json"));
const submissionModule = require(path.join(root, "functions/personnelSubmission.js"));

let checks = 0;
function check(name, condition) {
  assert.ok(condition, name);
  checks += 1;
  console.log(`PASS ${name}`);
}

check("Control Center uses one operational four-area information architecture", screen.includes("type TabKey = 'action' | 'reports' | 'admin' | 'activity'") && screen.includes("['action', 'Action Center'") && screen.includes("['reports', 'Reports'") && screen.includes("['admin', 'Administration'") && screen.includes("['activity', 'History'") && !screen.includes("Activity Records"));
check("Action Center is the unified operational workspace", screen.includes("function ActionCenterTab(") && screen.includes("Review & Approval") && screen.includes("Booking decisions") && screen.includes("Approved certificates ready for filing") && screen.includes("Find a staff member") && !screen.includes("TODAY'S PRIORITIES") && !screen.includes("TEAM QUEUES"));
check("Reviewer-facing queue no longer exposes Precheck as a user filter", !screen.includes("['precheck'") && !screen.includes('label="Precheck"'));
check("Active bookings remain visible after approval", backendSource.includes("async function listBookingRegister") && backendSource.includes('activeStatuses = new Set(["needs_review", "approved"])') && screen.includes("AWAITING BOOKING REVIEW") && screen.includes("CONFIRMED BOOKING"));
check("Legacy global approved-record browser is retired", !backendSource.includes("listApprovedSubmissions") && !serviceSource.includes("list_approved_submissions") && !screen.includes("approvedFilter"));
check("Staff file search and upload-on-behalf live inside Action Center", serviceSource.includes("searchPersonnelEmployees") && screen.includes('placeholder="Employee name or KFMC ID"') && screen.includes("submitPersonnelCredentialForEmployee"));
check("Acknowledgement is explicit and separate from viewing or approval", screen.includes("This only confirms you have seen the item. It does not approve or reject it.") && screen.includes("Acknowledge this item") && screen.includes("onPress={onOpen}") && screen.includes("onAcknowledge"));
check("Acknowledgement is reviewer-specific and stored under a non-PII map key", backendSource.includes("function acknowledgementKey(employeeId)") && backendSource.includes('crypto.createHash("sha256")') && backendSource.includes("controlAcknowledgements") && backendSource.includes("acknowledgedByMe"));
check("Acknowledgement write and audit are committed in one Firestore transaction", backendSource.includes("await db.runTransaction(async (transaction) =>") && backendSource.includes("transaction.update(ref") && backendSource.includes('personnel_submission_acknowledged') && platformSource.includes("if (transaction)") && platformSource.includes("transaction.set(ref, event)"));
check("Acknowledgement transaction is idempotent for the same reviewer", backendSource.includes("if (existingAcknowledgements[key]) return;"));
check("Control capabilities explicitly cover approved records, acknowledgement, sharing, and filing", platformSource.includes("canViewApproved: true") && platformSource.includes("canAcknowledge: true") && platformSource.includes("canShareDocuments: true") && platformSource.includes("canFile: true"));
check("Filing is a bounded server-authoritative credential queue", backendSource.includes("const MAX_FILING_QUEUE = 100") && backendSource.includes('.where("filingStatus", "==", "pending").limit(MAX_FILING_QUEUE)') && backendSource.includes('action === "mark_submission_filed"'));
check("Approved credentials enter filing while bookings explicitly do not", backendSource.includes('filingStatus: submissionKind === "booking" ? "not_required" : "pending"'));
check("History copy includes acknowledgement, sharing, and filing events", presentation.includes("personnel_submission_acknowledged") && presentation.includes("Record acknowledged") && presentation.includes("personnel_document_shared") && presentation.includes("Document shared") && presentation.includes("personnel_submission_filed") && presentation.includes("Record filed"));
check("Document viewer supports Email and Share without adding a new dependency", viewer.includes("expo-mail-composer") && viewer.includes("MailComposer.composeAsync") && viewer.includes("Sharing.shareAsync") && packageJson.dependencies?.["expo-mail-composer"] && packageJson.dependencies?.["expo-sharing"] && packageJson.dependencies?.["expo-file-system"]);
check("Mail composer is already present in native app configuration", Array.isArray(appJson.expo?.plugins) && appJson.expo.plugins.some((entry) => Array.isArray(entry) ? entry[0] === "expo-mail-composer" : entry === "expo-mail-composer"));
check("Image documents have a viewer fallback instead of being treated as PDF-only", viewer.includes("contentType.startsWith('image/')") && viewer.includes("pageCount: 1") && viewer.includes("loadVisualPreview"));
check("Share activity records only operational metadata, not recipients, URLs or file bytes", backendSource.includes('personnel_document_shared') && backendSource.includes("safeDetails: { submissionId: ref.id, submissionKind, channel, status") && !/safeDetails:\s*\{[^}]*recipient/i.test(backendSource) && !/safeDetails:\s*\{[^}]*url/i.test(backendSource));
check("Reports reuse the current Personnel readiness model", screen.includes('eyebrow="REPORTS"') && screen.includes('title="Personnel readiness"') && screen.includes("loadPersonnelComplianceReport"));
check("Administration reuses requirement and verification-source controls with capability checks", screen.includes('eyebrow="ADMINISTRATION"') && screen.includes("canConfigureRequirements") && screen.includes("canConfigureVerificationSources") && screen.includes("Requirements & policies"));
check("Normal Control Center copy does not expose backend implementation jargon", !screen.includes("server-authoritative") && !screen.includes("canonical Personnel") && !screen.includes("secure-storage") && !screen.includes("Firestore") && !screen.includes("Punycode") && !screen.includes("HTML selector"));
check("Medical malpractice intelligence remains insurer-agnostic", intelligence.includes('medical_malpractice_insurance') && !/\bMALATH\b/i.test(intelligence));
check("Life Support requires authoritative official verification for auto approval", backendSource.includes("officialAutoApprovalEligibleForSubmission") && backendSource.includes("officialEvidence?.attempted !== true") && backendSource.includes("verification?.nameMatched !== true || verification?.courseMatched !== true") && backendSource.includes("if (DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key)) return false"));
check("SHA clean approval requires acceptable official credential status", backendSource.includes('verification?.provider === "sha" && verification?.officialCredentialStatusAcceptable !== true') && backendSource.includes("shaCredentialStatusDisposition") && backendSource.includes("credentialStatus"));
check("Duplicate Life Support submissions cannot enter official auto approval", backendSource.includes("if (duplicate === true) return false"));
check("No client polling/listener loop was introduced", !/onSnapshot\s*\(/.test(screen + serviceSource + viewer) && !/setInterval\s*\(/.test(screen + serviceSource + viewer));
check("Control Center continues to use the existing callable surface", serviceSource.includes("personnelFileControlApi") && !/addDoc\s*\(|setDoc\s*\(|updateDoc\s*\(|writeBatch\s*\(/.test(screen + serviceSource));

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function ts(seconds) { return { _seconds: seconds, _nanoseconds: 0 }; }
function makeDoc(id, data, store) {
  return {
    id,
    exists: true,
    data: () => store ? store[id] : data,
    ref: null,
  };
}

function buildHarness() {
  const stores = {
    personnelCredentialSubmissions: {},
    personnelBookingSubmissions: {},
    personnelControlAudit: {},
  };
  for (let i = 0; i < 205; i += 1) {
    const id = `c${String(i).padStart(3, "0")}`;
    stores.personnelCredentialSubmissions[id] = { id, submissionKind: "credential", status: "approved", employeeId: String(1000 + i), employeeName: `Employee ${i}`, requirementKey: "bls_certificate", requirementName: "BLS Certificate", reviewedAt: ts(5000 - i), storagePath: `personnel/${id}.pdf`, controlAcknowledgements: {} };
  }
  for (let i = 0; i < 2; i += 1) {
    const id = `b${String(i).padStart(3, "0")}`;
    stores.personnelBookingSubmissions[id] = { id, submissionKind: "booking", status: "approved", employeeId: String(2000 + i), employeeName: `Booking ${i}`, requirementKey: "fire_response_certificate", requirementName: "Fire Response", reviewedAt: ts(4000 - i), storagePath: "", controlAcknowledgements: {} };
  }
  stores.personnelCredentialSubmissions.ack001 = { id: "ack001", submissionKind: "credential", status: "needs_review", employeeId: "9001", employeeName: "Reviewer Target", requirementKey: "acls_certificate", requirementName: "ACLS Certificate", storagePath: "personnel/ack001.pdf", controlAcknowledgements: { existing: { employeeId: "OTHER", acknowledgedAt: ts(1) } } };

  let auditWrites = 0;
  const queryCounts = { credential: 0, booking: 0 };
  const refs = new Map();

  function applyPatch(target, patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (key.includes(".")) {
        const [head, child] = key.split(".", 2);
        target[head] = target[head] && typeof target[head] === "object" ? target[head] : {};
        target[head][child] = value;
      } else target[key] = value;
    }
  }

  function refFor(collectionName, id) {
    const mapKey = `${collectionName}:${id}`;
    if (refs.has(mapKey)) return refs.get(mapKey);
    const ref = {
      id,
      parent: { id: collectionName },
      async get() {
        const data = stores[collectionName]?.[id];
        if (!data) return { id, exists: false, data: () => undefined, ref };
        return { id, exists: true, data: () => data, ref };
      },
      async update(patch) { applyPatch(stores[collectionName][id], patch); },
      async set(value) { stores[collectionName][id] = { ...(stores[collectionName][id] || {}), ...value }; },
    };
    refs.set(mapKey, ref);
    return ref;
  }

  function collection(name) {
    return {
      doc(id) {
        const chosen = id || `audit-${Object.keys(stores[name] || {}).length + 1}`;
        return refFor(name, chosen);
      },
      where(field, op, value) {
        if (name === "personnelCredentialSubmissions") queryCounts.credential += 1;
        if (name === "personnelBookingSubmissions") queryCounts.booking += 1;
        let cursor = "";
        let limitValue = Infinity;
        const q = {
          startAfter(snap) { cursor = snap.id; return q; },
          limit(valueLimit) { limitValue = valueLimit; return q; },
          async get() {
            const entries = Object.entries(stores[name] || {})
              .filter(([, data]) => data?.[field] === value)
              .sort(([a], [b]) => a.localeCompare(b));
            const start = cursor ? Math.max(0, entries.findIndex(([id]) => id === cursor) + 1) : 0;
            const selected = entries.slice(start, start + limitValue).map(([id, data]) => {
              const ref = refFor(name, id);
              return { id, exists: true, data: () => data, ref };
            });
            return { docs: selected, size: selected.length };
          },
        };
        return q;
      },
    };
  }

  const db = {
    collection,
    async runTransaction(callback) {
      const transaction = {
        get: (ref) => ref.get(),
        update: (ref, patch) => applyPatch(stores[ref.parent.id][ref.id], patch),
        set: (ref, value) => { stores[ref.parent.id] = stores[ref.parent.id] || {}; stores[ref.parent.id][ref.id] = value; auditWrites += ref.parent.id === "personnelControlAudit" ? 1 : 0; },
      };
      return callback(transaction);
    },
  };
  const admin = { firestore: { FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) }, Timestamp: class Timestamp {} } };
  const audit = async (actor, action, details, transaction) => {
    const ref = collection("personnelControlAudit").doc();
    const value = { action, actor: { employeeId: actor.employeeId }, details: details.safeDetails || {} };
    if (transaction) transaction.set(ref, value); else { await ref.set(value); auditWrites += 1; }
  };
  const service = submissionModule.createPersonnelSubmissionService({
    admin, db, HttpsError,
    requirementKey: (value) => String(value || "").trim().toLowerCase(),
    isoDateKey: (value) => String(value || ""),
    resolvePersonnelCredentialStatus: () => ({}),
    builtinRequirements: {},
    loadSettings: async () => ({}),
    listRequirementCatalog: async () => [],
    audit,
  });
  return { service, stores, queryCounts, getAuditWrites: () => auditWrites };
}

(async () => {
  const h = buildHarness();
  const actor = { employeeId: "REVIEWER1", data: { fullName: "Reviewer One" } };
  const beforeAudit = h.getAuditWrites();
  const ack1 = await h.service.handleControl("acknowledge_submission", { submissionId: "ack001", submissionKind: "credential" }, actor);
  check("Acknowledgement marks only the current reviewer while preserving an existing reviewer", ack1.submission.acknowledgedByMe === true && ack1.submission.acknowledgementCount === 2 && Object.keys(h.stores.personnelCredentialSubmissions.ack001.controlAcknowledgements).length === 2);
  const auditAfterFirst = h.getAuditWrites();
  await h.service.handleControl("acknowledge_submission", { submissionId: "ack001", submissionKind: "credential" }, actor);
  check("Repeated acknowledgement is idempotent and does not create a duplicate audit event", auditAfterFirst === beforeAudit + 1 && h.getAuditWrites() === auditAfterFirst);

  const shareAuditBefore = h.getAuditWrites();
  const shared = await h.service.handleControl("record_submission_share", { submissionId: "ack001", submissionKind: "credential", channel: "email" }, actor);
  check("Email sharing activity is accepted for a stored document and recorded once", shared.recorded === true && shared.channel === "email" && h.getAuditWrites() === shareAuditBefore + 1);

  h.stores.personnelCredentialSubmissions.file001 = { id: "file001", submissionKind: "credential", status: "approved", filingStatus: "pending", employeeId: "9002", employeeName: "Filing Target", requirementKey: "bls_certificate", requirementName: "BLS Certificate", reviewedAt: ts(7000), storagePath: "personnel/file001.pdf", controlAcknowledgements: {} };
  const filingQueue = await h.service.handleControl("list_filing_queue", {}, actor);
  check("Filing queue returns only approved credentials waiting for filing", filingQueue.submissions.length === 1 && filingQueue.submissions[0].id === "file001");
  const filingAuditBefore = h.getAuditWrites();
  const filed = await h.service.handleControl("mark_submission_filed", { submissionId: "file001" }, actor);
  check("Filing completion is server-authoritative and persists the filing actor", filed.filed === true && h.stores.personnelCredentialSubmissions.file001.filingStatus === "filed" && h.stores.personnelCredentialSubmissions.file001.filedBy === actor.employeeId);
  const filingAuditAfter = h.getAuditWrites();
  check("Filing completion creates exactly one immutable audit event", filingAuditAfter === filingAuditBefore + 1);
  await h.service.handleControl("mark_submission_filed", { submissionId: "file001" }, actor);
  check("Repeated filing completion is idempotent and creates no duplicate audit", h.getAuditWrites() === filingAuditAfter);

  console.log(`PERSONNEL CONTROL PREMIUM OPERATIONS SMOKE: ${checks} PASS`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
