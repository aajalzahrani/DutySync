"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(process.argv[2] || process.cwd());
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8").replace(/\r\n/g, "\n");

const control = read("app/StaffPersonnelFileLookupScreen.tsx");
const employee = read("app/PersonnelFileScreen.tsx");
const service = read("app/personnelControlCenterService.ts");
const backend = read("functions/personnelSubmission.js");

let pass = 0;
function check(label, condition) {
  assert.ok(condition, label);
  pass += 1;
  console.log(`PASS ${String(pass).padStart(2, "0")} ${label}`);
}

const actionBlock = control.match(/function ActionCenterTab\([\s\S]*?\nfunction ActionLaneCard/)?.[0] || "";
const adminBlock = control.match(/function RequirementsTab\([\s\S]*?\nfunction AuditTab/)?.[0] || "";
const reviewBlock = control.match(/function ReviewModal\([\s\S]*?\nfunction RequirementEditor/)?.[0] || "";

check("Action Center keeps exactly Review, Bookings, and Filing operational lanes",
  control.includes("type ActionLane = 'review' | 'booking' | 'filing'")
  && !control.includes("type ActionLane = 'review' | 'booking' | 'filing' |"));

check("Review lane is explicitly certificate-only and approval hands off to Filing",
  actionBlock.includes("Certificate reviews only. Approve sends the certificate to Filing")
  && actionBlock.includes("Review & Approval"));

check("Credential approval remains server-authoritative and routes every approved credential to Filing pending",
  backend.includes('filingStatus: submissionKind === "booking" ? "not_required" : "pending"')
  && backend.includes('status: "approved"'));

check("Automated certificate approval reuses the same reviewSubmission approval path",
  backend.includes("} else if (autoApprovalEligible) {")
  && backend.includes('decision: "approve"')
  && backend.includes("automated: true"));

check("Approval provenance distinguishes official auto, internal auto, and human review without changing Filing routing",
  backend.includes('"official_auto_approval"')
  && backend.includes('"internal_auto_approval"')
  && backend.includes('"human_review"'));

check("Filing queue is credential-only, bounded, pending-only, and approved-only",
  backend.includes('db.collection(CREDENTIAL_SUBMISSIONS).where("filingStatus", "==", "pending").limit(MAX_FILING_QUEUE)')
  && backend.includes('.filter((entry) => entry.status === "approved")'));

check("Mark Filed can only mutate an approved credential that is actually pending filing",
  backend.includes("const ref = db.collection(CREDENTIAL_SUBMISSIONS).doc(submissionId)")
  && backend.includes('if (cleanText(data.status, 40) !== "approved")')
  && backend.includes('if (filingStatus !== "pending")'));

check("Mark Filed records filer identity and immutable filing audit",
  backend.includes('filingStatus: "filed"')
  && backend.includes("filedBy: cleanText(actor.employeeId, 100)")
  && backend.includes('"personnel_submission_filed"'));

check("Filing New count contains approved certificate filing work only",
  actionBlock.includes("const filingCount = filingQueue.length;")
  && !actionBlock.includes("const filingCount = filingQueue.length + lifecycle.length"));

check("Filing New excludes storage-cleanup maintenance work",
  !actionBlock.includes("FilingFollowupRow")
  && !actionBlock.includes("lifecycle.map")
  && actionBlock.includes("approved certificates waiting for physical filing"));

check("Document cleanup remains available under Administration and is explicitly not Filing",
  adminBlock.includes("Document follow-up")
  && adminBlock.includes("DocumentMaintenanceRow")
  && control.includes("This is not filing work."));

check("Administration maintenance remains visible even when requirement loading fails",
  adminBlock.indexOf('title="Requirements unavailable"') >= 0
  && adminBlock.indexOf("Array.isArray(lifecycleIssues)") > adminBlock.indexOf('title="Requirements unavailable"'));

check("Filing UI explains that auto-approved and human-approved certificates converge in New",
  actionBlock.includes("Auto-approved and reviewer-approved certificates enter New"));

check("Filing Done is read-only history and can reopen the filed document when available",
  actionBlock.includes("filedEvents")
  && actionBlock.includes("FiledHistoryRow")
  && control.includes("Open Document")
  && control.includes("personnel_submission_filed"));

check("Booking lane has Needs Review and Confirmed only",
  control.includes("type BookingLaneView = 'review' | 'confirmed'")
  && actionBlock.includes("Needs Review ${pendingBookings.length}")
  && actionBlock.includes("Confirmed ${confirmedBookings.length}"));

check("Booking approval is terminal and explicitly never routes to Filing",
  reviewBlock.includes("Approve Booking")
  && reviewBlock.includes("The booking workflow ends here and does not go to Filing."));

check("Booking approval updates canonical Personnel booking state and marks filing not required",
  backend.includes("bookingApproved: true")
  && backend.includes("bookingDate: freshSubmission.bookingDate")
  && backend.includes('bookingVerificationStatus: "verified"')
  && backend.includes('filingStatus: submissionKind === "booking" ? "not_required" : "pending"'));

check("Booking reviewer UI exposes Approve and Reject only",
  reviewBlock.includes("Approve Booking")
  && reviewBlock.includes("Reject Booking")
  && !/submission\.submissionKind === 'booking'\s*\?\s*'Request Correction'/.test(reviewBlock));

check("Booking request-new-document is denied server-side, not only hidden in the client",
  backend.includes('submissionKind === "booking" && decision === "request_new_document"')
  && backend.includes("Booking review decision must be approve or reject."));

check("Normal booking rejection closes only the booking submission without a canonical Personnel write",
  backend.includes('const status = decision === "request_new_document" ? "changes_requested" : "rejected"')
  && backend.indexOf('if (submissionKind === "booking" && decision === "request_new_document")') < backend.indexOf('const status = decision === "request_new_document" ? "changes_requested" : "rejected"'));

check("Legacy booking rejection clears the stale canonical booking and recalculates the underlying credential state",
  backend.includes("async function resolveLegacyBookingRejection")
  && backend.includes("bookingApproved: false")
  && backend.includes("bookingDate: null")
  && backend.includes("status: resolved.status")
  && backend.includes("reconciliationCanonicalCleared: true"));

check("Legacy rejection fails closed if the canonical booking changed before review",
  backend.includes("canonicalBookingDate !== expectedBookingDate")
  && backend.includes("The existing booking date changed. Reload before reviewing it."));

check("Employee sees booking-pending language that asks for approval or rejection, not document review",
  employee.includes("Booking date · Awaiting approval or rejection"));

check("Employee sees an explicit Booking rejected outcome",
  employee.includes("'Booking rejected'"));

check("Auto-approved employee feedback confirms the certificate is ready for Personnel filing",
  employee.includes("The approved certificate is now ready for Personnel filing."));

check("Certificate Request New Document remains available and distinct from booking decisions",
  reviewBlock.includes("Request New Document")
  && backend.includes('["approve", "reject", "request_new_document"].includes(decision)'));

check("Current approved Personnel credential remains separate from rejected replacement submission",
  reviewBlock.includes("Reject Personnel evidence?")
  && actionBlock.includes("leaves the current approved record unchanged"));

check("Client workflow remains callable-only with no direct Firestore access",
  !control.includes("firebase/firestore")
  && !employee.includes("firebase/firestore")
  && !service.includes("firebase/firestore")
  && !/\b(onSnapshot|getDocs|setDoc|updateDoc|addDoc|writeBatch)\s*\(/.test(control + employee + service));

check("Workflow introduces no polling loop",
  !/setInterval\s*\(/.test(control + employee + service));

console.log(`PERSONNEL WORKFLOW ROUTING v1.2.0: ${pass} PASS, 0 FAIL`);
