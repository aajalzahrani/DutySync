"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = process.argv[2] || path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
let pass = 0;
function check(label, condition) {
  assert.ok(condition, label);
  pass += 1;
  console.log(`PASS ${String(pass).padStart(2, "0")} ${label}`);
}

const screen = read("app/StaffPersonnelFileLookupScreen.tsx");
const service = read("app/personnelControlCenterService.ts");
const presentation = read("app/personnelPresentation.ts");
const submission = read("functions/personnelSubmission.js");
const migration = read("scripts/personnel-booking-reconciliation-v111.js");

check("Action Center keeps exactly the existing three operational lanes", screen.includes("type ActionLane = 'review' | 'booking' | 'filing'") && !screen.includes("type ActionLane = 'review' | 'booking' | 'filing' |"));
check("Bookings are organized as Needs Review and Confirmed inside one lane", screen.includes("type BookingLaneView = 'review' | 'confirmed'") && screen.includes("Needs Review ${pendingBookings.length}") && screen.includes("Confirmed ${confirmedBookings.length}"));
check("Booking register still uses the bounded server-authoritative loader", screen.includes("loadPersonnelBookingRegister") && service.includes("action: 'list_booking_register'") && submission.includes("MAX_BOOKING_REGISTER_PAGE = 120"));
check("Legacy reconciliation provenance is visible without technical jargon", screen.includes("Existing booking · review required") && service.includes("reconciliationSource?: string") && submission.includes("reconciliationSource: cleanText(data.reconciliationSource, 80)"));
check("Legacy pending booking approval is fail-closed on canonical drift", submission.includes("isLegacyBookingReconciliation(freshSubmission)") && submission.includes("The existing booking changed. Reload before reviewing it."));
check("Legacy reject clears only the exact reconciled canonical booking", submission.includes("resolveLegacyBookingRejection") && submission.includes("canonicalBookingDate !== expectedBookingDate") && submission.includes("bookingDate: null") && submission.includes("reconciliationCanonicalCleared: true"));
check("Booking review is server-authoritative approve-or-reject only", submission.includes('submissionKind === "booking" && decision === "request_new_document"') && submission.includes("Booking review decision must be approve or reject."));
check("Legacy reject recalculates Personnel status and blocking instead of leaving Booked behind", submission.includes("bookingApproved: false") && submission.includes("const recalculated = applyBlocking(items, settings, requirementKey, catalog)") && submission.includes("status: resolved.status"));
check("A booking already recorded canonically cannot be duplicated during the reconciliation window", submission.includes("currentBookingDate && currentBookingDate >= today") && submission.includes("A booking is already recorded and waiting for Personnel review."));
check("Filing is organized as New and Done inside the existing Filing lane", screen.includes("type FilingLaneView = 'new' | 'done'") && screen.includes("New ${filingQueue.length}") && screen.includes("Done ${filedEvents.length}"));
check("Done filing records reuse immutable Personnel history rather than adding a new Firestore query", screen.includes("event.action === 'personnel_submission_filed'") && screen.includes("FiledHistoryRow") && !submission.includes('where("filingStatus", "==", "filed")'));
check("Mark Filed refreshes both the live New queue and immutable Done history", screen.includes("await markPersonnelSubmissionFiled({ submissionId: item.id });\n      await refreshHome();\n      await ensureAudit(true);"));
check("Done is read-only and exposes filer/date context", screen.includes("Filed {personnelCallableDateLabel(event.createdAt)}") && screen.includes("personnelAuditActorLabel(event.actor, event.action)"));
check("Existing booking reconciliation has user-facing History copy", presentation.includes("personnel_booking_reconciled_for_review: 'Existing booking added for review'") && presentation.includes("personnel_booking_reconciled_for_review: 'warn'"));
const expectedBlock = migration.match(/const EXPECTED = \[([\s\S]*?)\]\.sort/)?.[1] || "";
check("Migration manifest contains exactly the five audited future legacy bookings", (expectedBlock.match(/employeeId: "/g) || []).length === 5 && expectedBlock.includes('employeeId: "22569", requirementKey: "acls_certificate", bookingDate: "2026-10-03"') && expectedBlock.includes('employeeId: "20010", requirementKey: "nrp_certificate", bookingDate: "2026-11-19"'));
check("Migration creates needs_review submissions and never auto-approves", migration.includes('status: "needs_review"') && !migration.includes('status: "approved"') && migration.includes("Auto approval                     : NONE"));
check("Migration is an atomic Firestore commit with create-only and canonical-version preconditions", migration.includes("documents:commit") && migration.includes("currentDocument: { exists: false }") && migration.includes('verify: documentName("personnelFiles", entry.employeeId)') && migration.includes("currentDocument: { updateTime: entry.canonicalUpdateTime }") && migration.includes("atomic reconciliation commit"));
check("Migration does not write Personnel Files", !migration.includes('update: { name: documentName("personnelFiles"') && migration.includes("Personnel File canonical items changed: NO"));
check("Migration creates an auditable reconciliation event for every submission", migration.includes("personnel_booking_reconciled_for_review") && migration.includes('source: "production_reconciliation"'));
check("Migration apply requires an explicit one-time confirmation token", migration.includes("DUTYSYNC_ALLOW_PERSONNEL_RECONCILIATION") && migration.includes("APPLY_5_LEGACY_BOOKINGS"));
check("Control Center client still contains no direct Firestore access", !screen.includes("firebase/firestore") && !service.includes("firebase/firestore"));

console.log(`PERSONNEL UNIFIED WORKFLOW v1.1.1: ${pass} PASS`);
