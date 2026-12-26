"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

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
  assert.equal(errors.length, 0, `${relative}: ${errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, " ")).join(" | ")}`);
}

[
  "app/swapReviewReason.ts",
  "app/SwapApprovalsScreen.tsx",
  "app/SwapInboxScreen.tsx",
  "app/SwapRequestScreen.tsx",
].forEach(transpile);

const helper = read("app/swapReviewReason.ts");
const approvals = read("app/SwapApprovalsScreen.tsx");
const inbox = read("app/SwapInboxScreen.tsx");
const request = read("app/SwapRequestScreen.tsx");
const auto = read("functions/swapAutoApproval.js");
const decision = read("functions/swapDecision.js");

assert(helper.includes("operationReviewHardReasons"));
assert(helper.includes("operationReviewReasons"));
assert(helper.includes("autoApprovalEvaluation"));
assert(helper.includes("not_server_validated_smart_swap"));
assert(helper.includes("Personnel File action required"));
assert(helper.includes("Work/rest pattern needs review"));
assert(approvals.includes("WHY OPERATION REVIEW"));
assert(approvals.includes("SMART"));
assert(approvals.includes("MANUAL"));
assert(inbox.includes("swapTimelineNoteLabel(event.note)"));
assert(request.includes("Checking eligibility"));
assert(!request.includes("checkPersonnelFileRequestAllowed"));
assert(helper.includes("linked_schedule_conflict"));
assert(inbox.includes("DECLINE REASON"));
assert(auto.includes("creationChecks.smartSuggestionVerified === true"));
assert(auto.includes("manual_swap_requires_operation"));
assert(auto.includes("smart_swap_not_verified"));
assert(decision.includes("serverValidatedSmartSwap"));
assert(decision.includes("operationReviewHardReasons"));
assert(decision.includes(`responseTimelineEvent("auto_approval_deferred", "Sent to Operation", "DutySync", nowIso, reviewMessage)`));
assert(!decision.includes(`responseTimelineEvent("auto_approval_deferred", "Sent to Operation", "DutySync", nowIso, automatic.reason)`));

console.log("PASS: swap review reason UX smoke");
