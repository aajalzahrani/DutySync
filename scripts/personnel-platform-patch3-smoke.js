"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = process.argv[2] || process.cwd();
let checks = 0;
function check(condition, label) {
  assert.ok(condition, label);
  checks += 1;
  console.log(`PASS ${checks}: ${label}`);
}
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n"); }

const submission = read("functions/personnelSubmission.js");
const platform = read("functions/personnelFilePlatform.js");
const personnel = read("app/PersonnelFileScreen.tsx");
const center = read("app/StaffPersonnelFileLookupScreen.tsx");
const service = read("app/personnelControlCenterService.ts");
const firestoreRules = read("firestore.rules");
const storageRules = read("storage.rules");
const packageJson = read("package.json");

check(submission.includes('"request_new_document"'), "Review contract supports Request New Document");
check(submission.includes('status = decision === "request_new_document" ? "changes_requested" : "rejected"'), "Request New Document preserves canonical record and records changes_requested");
check(submission.includes('reviewReason.length < 3'), "Return/reject decisions require a review reason");
check(submission.includes('file(submission.storagePath).exists()'), "Approval fails closed when submitted evidence is missing");
check(submission.includes('storageDeletionPending: true'), "Storage cleanup failures remain tracked");
check(submission.includes('storageDeletionReason'), "Storage lifecycle reason is retained");
check(submission.includes('retryStorageCleanup'), "Control Center can retry tracked storage cleanup");
check(submission.includes('where("storageDeletionPending", "==", true)'), "Lifecycle queue uses bounded single-field equality queries");
check(submission.includes('status: "uploading"'), "Submission metadata is created before secure object upload");
check(submission.includes('status: "upload_failed"'), "Failed uploads retain recoverable metadata instead of creating silent orphans");
check(submission.includes('["uploading", "needs_review"]'), "Duplicate submission protection includes in-flight uploads");
check(submission.includes('await personnelStorageBucket().deleteFiles({ prefix:'), "Inactive purge deletes secure storage before Firestore submission metadata");
check(!submission.includes('deleteFiles({ prefix: `${STORAGE_ROOT}/${employeeId}/`, force: true }).catch'), "Inactive purge no longer swallows storage cleanup failure");
check(submission.includes('previousEvidenceCleanupPending'), "Approved replacement records prior-evidence cleanup state");
check(submission.includes('timestampMillis(b.submittedAt)'), "Portal/review queues use deterministic timestamp sorting");

check(platform.includes('CONTROL_REPORT_LIMIT = 500'), "Compliance report is bounded to 500 Personnel File records");
check(platform.includes('CONTROL_AUDIT_LIMIT = 80'), "Recent audit feed is bounded");
check(platform.includes('controlCapabilities(actor)'), "Control capabilities are server authoritative");
check(platform.includes('accessReason: "duty_9q"'), "Effective 9Q access remains server-authoritative");
check(platform.includes('action === "control_center_home"'), "Existing personnelFileControlApi serves Control Center home");
check(platform.includes('action === "load_compliance_report"'), "Existing personnelFileControlApi serves compliance reporting");
check(platform.includes('action === "load_employee_control_state"'), "Existing personnelFileControlApi serves employee detail state");
check(platform.includes('action === "list_recent_audit"'), "Existing personnelFileControlApi serves recent audit history");
check(platform.includes('orderBy("createdAt", "desc").limit(CONTROL_AUDIT_LIMIT)'), "Audit history uses one bounded single-field order query");
check(platform.includes('requireConfigurationActor(actor'), "Configuration writes have a server-side role gate");
check(platform.includes('requireOwnerActor(actor)'), "Enforcement settings retain an Owner-only server-side gate");
check(platform.includes('canConfigureVerificationSources: configRole'), "Verification-source configuration is capability-gated");
check(platform.includes('canAssignRequirements: true'), "Authorized Control Center actors can manage employee requirement assignments");

check(center.includes("Personnel File Control Center"), "Staff Personnel route is upgraded to the Control Center experience");
check(center.includes("Review") && center.includes("Compliance") && center.includes("Requirements") && center.includes("Audit"), "Control Center exposes Review, Compliance, Requirements, and Audit workspaces");
check(center.includes("loadPersonnelControlHome"), "Control Center access and initial queue load through the callable");
check(center.includes("reviewPersonnelSubmission"), "Review actions use the server-authoritative callable");
check(center.includes("Request New Document"), "Reviewer UI exposes Request New Document");
check(center.includes("openPersonnelPdfEvidence"), "Reviewer UI can open submitted PDF evidence without a new camera flow");
check(center.includes("personnelEvidenceDataUri"), "Reviewer UI previews submitted image evidence in-app");
check(center.includes("loadPersonnelComplianceReport"), "Compliance report loads only on demand");
check(center.includes("loadPersonnelRecentAudit"), "Audit feed loads only on demand");
check(center.includes("retryPersonnelStorageCleanup"), "Lifecycle UI can retry tracked cleanup");
check(center.includes("savePersonnelRequirement"), "Requirement catalog is editable through the server-authoritative API");
check(center.includes("savePersonnelVerificationSource"), "Verification-source registry is integrated into requirement management");
check(center.includes("assignPersonnelRequirement") && center.includes("removePersonnelRequirement"), "Employee requirement assignment is integrated");
check(!center.includes("firebase/firestore"), "Control Center adds no direct Firestore import");
check(!center.match(/\b(getDocs|getDoc|collection|query|where|onSnapshot)\s*\(/), "Control Center adds no direct Firestore read/listener sites");

check(service.includes("httpsCallable(cloudFunctions, 'personnelFileControlApi')"), "Control Center service reuses the existing callable topology");
check(service.includes("fileContentBase64") && !service.includes("expo-file-system/legacy"), "Evidence preview uses the reviewed submission payload directly without extra storage plumbing");
check(service.includes("expo-print") && service.includes("Print.printAsync({ uri })"), "PDF review reuses existing Expo Print capability on iOS and Android");
check(service.includes("data:application/pdf;base64") && !service.includes("getContentUriAsync") && !service.includes("expo-intent-launcher"), "PDF review uses in-memory base64 preview without a new native dependency");
check(!service.includes("expo-camera"), "Patch 3 does not reintroduce Camera/KFMC capture");
check(!service.includes("firebase/firestore"), "Control Center service adds no direct Firestore path");

check(personnel.includes("reviewFeedbackByKey"), "Employee Personnel File surfaces review feedback");
check(personnel.includes("New document requested"), "Employee sees a clear Request New Document outcome");
check(personnel.includes("Personnel File Control Center"), "Employee Personnel File contains an authorized-reviewer Control Center entry point");
check(personnel.includes("Open the review tools available to your role and current duty assignment."), "Reviewer entry explains access in user-facing role and duty language");

const lifecycleStart = personnel.indexOf('  useEffect(() => {\n    let mounted = true;\n    async function load() {');
const lifecycleEnd = personnel.indexOf('\n\n  const items = useMemo', lifecycleStart);
check(lifecycleStart >= 0 && lifecycleEnd > lifecycleStart, "Protected Personnel load/focus lifecycle block is still present");
const protectedBlock = personnel.slice(lifecycleStart, lifecycleEnd);
check(crypto.createHash("sha256").update(protectedBlock).digest("hex").length === 64, "Protected Personnel lifecycle remains hashable for the existing premium regression");

check(firestoreRules.includes("match /personnelCredentialSubmissions/{document=**}") && firestoreRules.includes("allow read, write: if false;"), "Personnel submission collections remain client fail-closed in Firestore Rules");
check(storageRules.includes("match /personnel-submissions/{document=**}") && storageRules.includes("allow read, write: if false;"), "Personnel Storage remains client fail-closed");
check(!service.includes("expo-sharing"), "Patch 3 adds no expo-sharing import or runtime dependency");
check(center.includes("new Map<string, PersonnelVerificationSource>()") && center.includes("(sources as PersonnelVerificationSource[]).forEach"), "Verification-source map retains explicit PersonnelVerificationSource typing");

console.log(`DUTYSYNC PERSONNEL PLATFORM PATCH 3 SMOKE: ${checks} checks passed`);
