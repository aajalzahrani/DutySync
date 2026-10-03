"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  MAX_FILE_BYTES,
  detectSubmissionFileType,
  estimatePdfPageCount,
  decodeSubmissionBase64,
  safeHttpsUrl,
  buildSubmissionPrecheck,
  submissionAllowedForStatus,
  createPersonnelSubmissionService,
} = require("../functions/personnelSubmission");

let checks = 0;
function check(value, message) {
  assert.ok(value, message);
  checks += 1;
}

check(MAX_FILE_BYTES === 5 * 1024 * 1024, "Personnel upload remains capped at 5 MB");
check(detectSubmissionFileType(Buffer.from("%PDF-1.7\n"))?.contentType === "application/pdf", "PDF signature is detected server-side");
check(detectSubmissionFileType(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))?.contentType === "image/jpeg", "JPEG signature is detected server-side");
check(detectSubmissionFileType(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))?.contentType === "image/png", "PNG signature is detected server-side");
check(detectSubmissionFileType(Buffer.from("not-a-document")) === null, "Unknown file signatures are rejected");
check(estimatePdfPageCount(Buffer.from("%PDF-1.7 /Type /Page /Type /Page")) === 2, "PDF page-count precheck recognizes ordinary page objects");
check(decodeSubmissionBase64(Buffer.from("%PDF-1.7\n").toString("base64")).length > 0, "Base64 document payload decodes");
check(safeHttpsUrl("https://verify.example.org/item/123")?.host === "verify.example.org", "HTTPS verification references are accepted");
check(safeHttpsUrl("http://verify.example.org/item/123") === null, "Non-HTTPS verification references are rejected");
check(submissionAllowedForStatus("Nearly Expired", true) === true, "Nearly expired credentials can be replaced");
check(submissionAllowedForStatus("Expired", true) === true, "Expired credentials can be replaced");
check(submissionAllowedForStatus("Missing Required", true) === true, "Missing required credentials can be supplied");
check(submissionAllowedForStatus("Active", true) === false, "Current active credentials are not silently replaced early");
check(submissionAllowedForStatus("Missing Required", false) === true, "Assigned missing requirements can receive their first document");

const precheck = buildSubmissionPrecheck({
  requirement: { key: "bls_certificate" },
  documentAnalysis: {
    extractionMethod: "ocr_fallback",
    internalAutoApprovalEligible: false,
    facts: { certificateTypeMatched: true, employeeIdMatched: true, nameMatched: true },
  },
  verificationUrl: null,
  verificationSource: null,
  fileFamily: "image",
});
check(precheck.outcome === "needs_review", "Image OCR can support official review without bypassing verification");
check(precheck.autoApproval === false, "Official credentials do not auto-approve from OCR evidence alone");


let eagerStorageCalls = 0;
const probeAdmin = {
  app: () => ({ options: { projectId: "staff-request-app" } }),
  firestore: {
    FieldValue: { serverTimestamp: () => null },
    Timestamp: { now: () => null },
  },
  storage: () => { eagerStorageCalls += 1; throw new Error("Storage must stay lazy during service construction"); },
};
class ProbeHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const probeService = createPersonnelSubmissionService({
  admin: probeAdmin,
  db: {},
  HttpsError: ProbeHttpsError,
  requirementKey: (value) => String(value || "").trim().toLowerCase(),
  isoDateKey: (value) => String(value || ""),
  resolvePersonnelCredentialStatus: () => ({}),
  builtinRequirements: {},
  loadSettings: async () => ({}),
  listRequirementCatalog: async () => [],
  audit: async () => null,
});
check(!!probeService && eagerStorageCalls === 0, "Personnel submission service can be discovered without resolving Storage");

const root = process.cwd();
const platform = fs.readFileSync(path.join(root, "functions", "personnelFilePlatform.js"), "utf8");
const submission = fs.readFileSync(path.join(root, "functions", "personnelSubmission.js"), "utf8");
const client = fs.readFileSync(path.join(root, "app", "personnelSubmissionService.ts"), "utf8");
const screen = fs.readFileSync(path.join(root, "app", "PersonnelFileScreen.tsx"), "utf8");
const firestoreRules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");
const storageRules = fs.readFileSync(path.join(root, "storage.rules"), "utf8");

check(platform.includes('const imageOrPdf = kfmcId || HEART_IMAGE_REQUIREMENT_KEYS.has(key)') && platform.includes('documentType: imageOrPdf ? "image_or_pdf" : "pdf"'), "KFMC ID uses image/PDF upload instead of camera capture");
check(!screen.includes("expo-camera"), "Personnel File screen still has no camera capture UI");
check(client.includes("expo-camera") && client.includes("Camera.scanFromURLAsync"), "Existing expo-camera is used only for static uploaded-image QR/barcode inspection");
check(!client.includes("CameraView") && !client.includes("requestCameraPermissions") && !client.includes("requestCameraPermissionsAsync"), "Personnel evidence flow introduces no live camera capture or camera permission path");
check(client.includes("expo-document-picker"), "Client uses the existing document picker");
check(client.includes("@react-native-ml-kit/text-recognition"), "Image OCR reuses the existing native ML Kit dependency");
check(client.includes("expo-file-system/legacy"), "Selected documents are read locally with the existing FileSystem dependency");
check(submission.includes('function personnelStorageBucket()'), "Storage bucket resolution is lazy and request-scoped");
check(!submission.includes('const bucket = admin.storage().bucket();'), "Module load does not resolve Storage before Firebase configuration is available");
check(submission.includes('admin.storage().bucket(bucketName)'), "Storage writes remain server-authoritative with an explicit resolved bucket");
check(submission.includes('staff-request-app.firebasestorage.app'), "Production Storage bucket fallback matches the reviewed Firebase project configuration");
check(submission.split('.orderBy(').length - 1 === 1 && submission.includes('.orderBy("bookingDate", "asc")'), "Unified booking register adds only the reviewed single-field bookingDate order query");
const personnelWhereQueries = [...submission.matchAll(/\.where\(\s*["'](?:employeeId|status)["']\s*,\s*["']==["']/g)];
check(personnelWhereQueries.length === 8, "Personnel employee/status query sites match the reviewed Personnel Premium surface");
check(submission.includes('.where("status", "==", "needs_review")'), "Pending Personnel work remains a reviewed status equality query");
check(submission.includes("upcomingQuery = upcomingQuery.startAfter(cursorSnap)"), "Active booking pagination uses the reviewed document cursor");
check(submission.includes("upcomingQuery.limit(MAX_BOOKING_REGISTER_PAGE + 1).get()"), "Active booking register pagination remains bounded");
check(submission.includes('status: "needs_review"'), "New submissions stay reviewable until server processing completes");
check(submission.includes('autoApprovalEligible') && submission.includes('reviewSubmission({'), "Only the server can promote a clean submission after document processing");
check(submission.includes('`${STORAGE_ROOT}/${actor.employeeId}/${submissionKind}/${key}/${ref.id}.${detected.extension}`'), "Server storage paths are employee-scoped");
check(platform.includes('submissionService.selfActions.has(action)'), "Existing Personnel callable accepts authenticated employee self-service actions");
check(platform.includes('submissionService.controlActions.has(action)'), "Existing Personnel callable keeps control actions role-gated");
check(platform.includes('await submissionService.purgeEmployee(employeeId)'), "Inactive employee purge includes Personnel submission artifacts");
check(firestoreRules.includes('match /personnelCredentialSubmissions/{document=**}') && firestoreRules.includes('allow read, write: if false;'), "Credential submission Firestore documents stay client-denied");
check(firestoreRules.includes('match /personnelBookingSubmissions/{document=**}') && firestoreRules.includes('allow read, write: if false;'), "Booking submission Firestore documents stay client-denied");
check(storageRules.includes('match /personnel-submissions/{document=**}') && storageRules.includes('allow read, write: if false;'), "Personnel Storage remains fail-closed to clients");
check(screen.includes('Your current Personnel File remains unchanged.'), "UI preserves the trusted current record during review or processing failure");
check(screen.includes("PDF, JPG, JPEG or PNG"), "KFMC image/PDF UX is present");
check(!platform.includes('documentType: kfmcId ? "camera"'), "Legacy camera-only KFMC configuration is removed");

console.log(`DUTYSYNC PERSONNEL PLATFORM PATCH 2 SMOKE: ${checks} checks passed`);
