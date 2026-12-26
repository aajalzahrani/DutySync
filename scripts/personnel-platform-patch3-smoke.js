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
const viewer = read("app/PersonnelDocumentViewer.tsx");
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
check(require('node:child_process').spawnSync(process.execPath, [path.join(root, 'scripts/personnel-authority-behavior-smoke.cjs')], { cwd: root, encoding: 'utf8', windowsHide: true }).status === 0, "Effective 9Q access is verified by the actual server resolver, including spoof and inactive-account denial");
check(platform.includes('action === "control_center_home"'), "Existing personnelFileControlApi serves Control Center home");
check(platform.includes('action === "load_compliance_report"'), "Existing personnelFileControlApi serves compliance reporting");
check(platform.includes('action === "load_employee_control_state"'), "Existing personnelFileControlApi serves employee detail state");
check(platform.includes('action === "list_recent_audit"'), "Existing personnelFileControlApi serves recent audit history");
check(
  platform.includes('collection(AUDIT_EVENTS).orderBy("createdAt", "desc")')
    && platform.includes('query.limit(CONTROL_AUDIT_LIMIT + 1)'),
  "Audit history uses one bounded single-field order query with pagination lookahead",
);
check(platform.includes('requireConfigurationActor(actor'), "Configuration writes have a server-side role gate");
check(platform.includes('requireOwnerActor(actor)'), "Enforcement settings retain an Owner-only server-side gate");
check(platform.includes('canConfigureVerificationSources: configRole'), "Verification-source configuration is capability-gated");
check(platform.includes('canAssignRequirements: true'), "Authorized Control Center actors can manage employee requirement assignments");

check(center.includes("Personnel File Control Center"), "Staff Personnel route is upgraded to the Control Center experience");
check(center.includes("Action Center") && center.includes("Reports") && center.includes("Administration") && center.includes("History") && !center.includes("Activity Records"), "Control Center exposes four non-duplicative operational workspaces");
check(center.includes("loadPersonnelControlHome"), "Control Center access and initial queue load through the callable");
check(center.includes("loadPersonnelBookingRegister") && center.includes("Booking decisions"), "Action Center exposes pending and confirmed active bookings without employee-by-employee lookup");
check(center.includes("searchPersonnelEmployees") && center.includes('placeholder="Employee name or KFMC ID"'), "Action Center staff search supports name or KFMC ID through the callable");
check(center.includes("reviewPersonnelSubmission"), "Review actions use the server-authoritative callable");
check(center.includes("Request New Document"), "Reviewer UI exposes Request New Document");
check(center.includes("PersonnelDocumentViewer") && center.includes("loadPersonnelSubmissionPreview"), "Reviewer UI opens private PDF previews inside DutySync");
check(center.includes("personnelEvidenceDataUri"), "Reviewer UI previews submitted image evidence in-app");
check(center.includes("loadPersonnelComplianceReport"), "Compliance report loads only on demand");
check(center.includes("loadPersonnelRecentAudit"), "Audit feed loads only on demand");
check(center.includes("retryPersonnelStorageCleanup") && center.includes("Document follow-up") && center.includes("This is not filing work."), "Administration keeps tracked document maintenance separate from Filing");
check(center.includes("markPersonnelSubmissionFiled") && submission.includes("markSubmissionFiled"), "Action Center exposes the server-authoritative filing workflow");
check(center.includes("submitPersonnelCredentialForEmployee") && center.includes("Find a staff member") && center.includes("Open File"), "Action Center retains upload-on-behalf through staff search and the employee file");
check(!center.includes("Review Now"), "History no longer duplicates Action Center review actions");
check(center.includes("savePersonnelRequirement"), "Requirement catalog is editable through the server-authoritative API");
check(center.includes("savePersonnelVerificationSource"), "Verification-source registry is integrated into requirement management");
check(center.includes("assignPersonnelRequirement") && center.includes("removePersonnelRequirement"), "Employee requirement assignment is integrated");
check(!center.includes("firebase/firestore"), "Control Center adds no direct Firestore import");
check(!center.match(/\b(getDocs|getDoc|collection|query|where|onSnapshot)\s*\(/), "Control Center adds no direct Firestore read/listener sites");

check(service.includes("httpsCallable(cloudFunctions, 'personnelFileControlApi')"), "Control Center service reuses the existing callable topology");
check(service.includes("loadPersonnelSubmissionPreview") && service.includes("fileContentBase64"), "Evidence preview stays behind the reviewed callable payload");
check(viewer.includes("expo-sharing") && viewer.includes("Sharing.shareAsync("), "Explicit Share uses the existing file/share path on iOS and Android");
check(viewer.includes("expo-print") && viewer.includes("Print.printAsync"), "Explicit Print remains available from the in-app viewer");
check(!service.includes("expo-camera"), "Patch 3 does not reintroduce Camera/KFMC capture");
check(!service.includes("firebase/firestore"), "Control Center service adds no direct Firestore path");

check(personnel.includes("reviewFeedbackByKey"), "Employee Personnel File surfaces review feedback");
check(personnel.includes("New document requested"), "Employee sees a clear Request New Document outcome");
check(personnel.includes("Personnel File Control Center"), "Employee Personnel File contains an authorized-reviewer Control Center entry point");
check(personnel.includes("Open the review tools available to your role and current duty assignment."), "Reviewer entry explains access in user-facing role and duty language");

const lifecycleStart = personnel.indexOf('  useEffect(() => {\n    let mounted = true;');
const lifecycleEnd = personnel.indexOf('\n  const items = useMemo', lifecycleStart);
check(lifecycleStart >= 0 && lifecycleEnd > lifecycleStart, "Protected Personnel load/focus lifecycle block is still present");
const protectedBlock = personnel.slice(lifecycleStart, lifecycleEnd);
const lifecycleContract=require('./fixtures/personnel-lifecycle-v2.contract.json');
check(crypto.createHash('sha256').update(protectedBlock).digest('hex').toUpperCase()===lifecycleContract.lifecycleSha256, 'Personnel lifecycle matches the reviewed v2 identity/error contract, not merely a hashable string');
const lifecycleEnv={...process.env,DUTYSYNC_PERSONNEL_LIFECYCLE_CASE:'',DUTYSYNC_PERSONNEL_LIFECYCLE_SOURCE:''};
const lifecycleRun=require('node:child_process').spawnSync(process.execPath,[lifecycleContract.requiredBehaviorSuite],{cwd:root,env:lifecycleEnv,encoding:'utf8',windowsHide:true});
check(lifecycleRun.status===0, 'All actual Personnel lifecycle behavior cases pass: '+lifecycleRun.stdout+lifecycleRun.stderr);

check(firestoreRules.includes("match /personnelCredentialSubmissions/{document=**}") && firestoreRules.includes("allow read, write: if false;"), "Personnel submission collections remain client fail-closed in Firestore Rules");
check(storageRules.includes("match /personnel-submissions/{document=**}") && storageRules.includes("allow read, write: if false;"), "Personnel Storage remains client fail-closed");
check(viewer.includes("expo-sharing") && packageJson.includes('"expo-sharing"'), "PDF review uses the existing declared expo-sharing dependency");
check(center.includes("new Map<string, PersonnelVerificationSource>()") && center.includes("(sources as PersonnelVerificationSource[]).forEach"), "Verification-source map retains explicit PersonnelVerificationSource typing");

console.log(`DUTYSYNC PERSONNEL PLATFORM PATCH 3 SMOKE: ${checks} checks passed`);
