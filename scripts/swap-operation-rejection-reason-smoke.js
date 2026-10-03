"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const {
  OPERATION_REJECTION_REASON_CONTRACT_VERSION,
  resolveOperationRejectionReason,
  suggestedOperationRejectionReasonCode,
} = require("../functions/swapDecision");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
let assertions = 0;
function ok(value, message) { assertions += 1; assert(value, message); }
function equal(actual, expected, message) { assertions += 1; assert.equal(actual, expected, message); }
function throws(fn, message) { assertions += 1; assert.throws(fn, message); }

function transpile(relative) {
  const result = ts.transpileModule(read(relative), {
    fileName: relative,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  equal(errors.length, 0, `${relative}: ${errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, " ")).join(" | ")}`);
}

[
  "app/SwapRejectionReasonPanel.tsx",
  "app/RequestsScreen.tsx",
  "app/SwapApprovalsScreen.tsx",
  "app/OperationsPortalScreen.tsx",
  "app/SwapInboxScreen.tsx",
  "app/swapDecisionService.ts",
  "app/swapReviewReason.ts",
].forEach(transpile);

const panel = read("app/SwapRejectionReasonPanel.tsx");
const requests = read("app/RequestsScreen.tsx");
const approvals = read("app/SwapApprovalsScreen.tsx");
const portal = read("app/OperationsPortalScreen.tsx");
const inbox = read("app/SwapInboxScreen.tsx");
const service = read("app/swapDecisionService.ts");
const index = read("functions/index.js");
const decision = read("functions/swapDecision.js");

ok(panel.includes("SUGGESTED"), "Premium rejection panel highlights the app-suggested reason.");
ok(panel.includes("Shared with the request participants"), "Decision maker is told the note is shared with participants.");
ok(panel.includes("maxLength={280}"), "Decision note is visibly bounded.");
ok(panel.includes("selectedCode === 'other'"), "Other requires a dedicated note path.");
ok(service.includes("Personnel File"), "Personnel File is a customer-facing reason.");
ok(service.includes("Work & Rest"), "Work & Rest is a customer-facing reason.");
ok(service.includes("Timing / cutoff"), "Timing/cutoff is a customer-facing reason.");
ok(panel.includes("Reject Request"), "Panel has an explicit final rejection action.");
ok(!panel.includes("firebase/firestore"), "Premium reason selection adds no Firestore read/write surface.");
ok(!panel.includes("onSnapshot("), "Premium reason selection adds no listener.");
ok(!panel.includes("setInterval("), "Premium reason selection adds no polling.");
ok(requests.includes("SwapRejectionReasonPanel"), "Requests Command Center uses the shared rejection panel.");
ok(approvals.includes("SwapRejectionReasonPanel"), "Swap Approvals uses the shared rejection panel.");
ok(portal.includes("SwapRejectionReasonPanel"), "Operations Portal uses the shared rejection panel.");
ok(requests.includes("reasonCode, reasonNote"), "Requests forwards reason and note to canonical decision service.");
ok(approvals.includes("reasonCode, reasonNote"), "Swap Approvals forwards reason and note to canonical decision service.");
ok(portal.includes("reasonCode, reasonNote"), "Operations Portal forwards reason and note to canonical decision service.");
ok(inbox.includes("operationRejectionNote"), "Request participants can see the decision note in Swap Inbox.");
ok(requests.includes("operationRejectionNote"), "Operation/Owner can see the decision note in Requests.");
ok(service.includes("reasonContractVersion: decision === 'rejected_by_supervisor' ? 2 : 0"), "New client declares mandatory-reason contract v2.");
ok(service.includes("reasonNote"), "Client sends decision note to server.");
ok(index.includes("reasonContractVersion: Number(payload.reasonContractVersion || 0)"), "Callable forwards reason contract version.");
ok(index.includes("reasonNote: String(payload.reasonNote || '').trim()"), "Callable forwards decision note.");
ok(decision.includes("operationRejectionNote: reasonNote"), "Server persists decision note on the swap.");
ok(decision.includes("operationRejectionReasonSource: reasonSource"), "Server keeps audit source without exposing technical copy in UI.");
ok(decision.includes("Reason: ${reasonLabel}."), "Final rejection notification includes the friendly reason label.");
ok(!panel.includes("personnel_file_blocked"), "Technical reason codes are not displayed in premium picker copy.");

equal(OPERATION_REJECTION_REASON_CONTRACT_VERSION, 2, "Mandatory rejection reason contract is v2.");
equal(suggestedOperationRejectionReasonCode({ operationReviewHardReasons: ["personnel_file_blocked"] }), "personnel_file", "Personnel blocker suggests Personnel File.");
equal(suggestedOperationRejectionReasonCode({ operationReviewReasons: ["work_rest_pattern_invalid"] }), "work_rest", "Work/rest blocker suggests Work & Rest.");
equal(suggestedOperationRejectionReasonCode({ operationReviewReason: "minimum_lead_time_not_met" }), "timing", "Cutoff blocker suggests Timing / cutoff.");
equal(suggestedOperationRejectionReasonCode({ operationReviewReason: "linked_schedule_conflict" }), "schedule_conflict", "Linked conflict suggests Schedule conflict.");

throws(
  () => resolveOperationRejectionReason({ swap: {}, reasonCode: "", reasonNote: "", reasonContractVersion: 2 }),
  /Choose a rejection reason/,
);
throws(
  () => resolveOperationRejectionReason({ swap: {}, reasonCode: "other", reasonNote: "", reasonContractVersion: 2 }),
  /Add a short note/,
);
const other = resolveOperationRejectionReason({ swap: {}, reasonCode: "other", reasonNote: "Clear human reason", reasonContractVersion: 2 });
equal(other.code, "other", "Other remains an explicit reason code.");
equal(other.note, "Clear human reason", "Other preserves the reviewer note.");
throws(
  () => resolveOperationRejectionReason({ swap: {}, reasonCode: "policy", reasonNote: "x".repeat(281), reasonContractVersion: 2 }),
  /280 characters or fewer/,
);
const legacy = resolveOperationRejectionReason({
  swap: { operationReviewReason: "personnel_file_blocked" },
  reasonCode: "",
  reasonNote: "",
  reasonContractVersion: 0,
});
equal(legacy.code, "personnel_file", "Older clients fall back to the stored safe suggestion instead of losing the reason entirely.");
equal(legacy.source, "compatibility_suggestion", "Compatibility fallback remains auditable.");

console.log(`PASS: Swap operation rejection reason (${assertions} assertions)`);
