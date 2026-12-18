"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");

function read(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  assert(fs.existsSync(fullPath), `Missing required file: ${relativePath}`);
  return fs.readFileSync(fullPath, "utf8");
}

function assertIncludes(source, token, label) {
  assert(source.includes(token), `${label} is missing: ${token}`);
}

function parseTypeScript(relativePath) {
  const source = read(relativePath);
  const result = ts.transpileModule(source, {
    fileName: relativePath,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  });
  const errors = (result.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${relativePath} syntax diagnostics: ${errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, " ")).join(" | ")}`);
}

function run() {
  const tsFiles = [
    "app/OperationsDashboardScreen.tsx",
    "app/SwapApprovalsScreen.tsx",
    "app/SwapInboxScreen.tsx",
    "app/SwapRequestScreen.tsx",
    "app/swapDecisionService.ts",
    "app/useSwapSuggestions.ts",
    "app/useSwaps.ts",
    "app/swapReviewReason.ts",
  ];
  tsFiles.forEach(parseTypeScript);

  const request = read("app/SwapRequestScreen.tsx");
  const inbox = read("app/SwapInboxScreen.tsx");
  const approvals = read("app/SwapApprovalsScreen.tsx");
  const dashboard = read("app/OperationsDashboardScreen.tsx");
  const suggestions = read("app/useSwapSuggestions.ts");
  const service = read("app/swapDecisionService.ts");
  const portalContracts = read("app/portal/modules/portalOperationalContracts.tsx");
  const portalWeb = read("app/portal/modules/PortalOperationalModule.web.tsx");
  const functionsIndex = read("functions/index.js");
  const derived = read("functions/swapDerivedScheduleSync.js");
  const autoApproval = read("functions/swapAutoApproval.js");
  const decision = read("functions/swapDecision.js");
  const reviewReason = read("app/swapReviewReason.ts");

  assertIncludes(request, "await createSwapRequest(", "Swap request callable integration");
  assertIncludes(request, "requestShape: 'linked'", "Linked Smart Swap callable integration");
  assert(!request.includes("addDoc(collection(db, 'swaps'"), "SwapRequestScreen must not write swaps directly");
  assertIncludes(inbox, "respondToSwap(item.id, 'accept')", "Swap response callable integration");
  assert(!inbox.includes("updateDoc(doc(db, 'swaps'"), "SwapInboxScreen must not write swaps directly");
  assertIncludes(service, "getSwapAutoApprovalSettings", "Owner settings callable");
  assertIncludes(approvals, "Recent Swap History", "Operation history");
  assertIncludes(approvals, "Swap Auto Approval", "Owner Auto Approval control");
  assertIncludes(approvals, "presentation === 'web'", "Web presentation support");
  assertIncludes(approvals, "orderBy('updatedAt', 'desc')", "Recent operation history ordering");
  assertIncludes(approvals, "historyStatuses.includes(item.status)", "Operation history status filtering");
  assertIncludes(approvals, "OperationReviewSummary", "Operation review reason card");
  assertIncludes(approvals, "swapTimelineNoteLabel", "Operation timeline friendly reason mapping");
  assertIncludes(read("app/SwapInboxScreen.tsx"), "swapTimelineNoteLabel", "Employee timeline friendly reason mapping");
  assertIncludes(read("app/SwapRequestScreen.tsx"), "Checking eligibility", "Premium Smart Check UX");
  assert(!request.includes("checkPersonnelFileRequestAllowed"), "Swap request client must not duplicate authoritative Personnel reads");
  assertIncludes(reviewReason, "work_rest_pattern_invalid", "Work/rest review UX mapping");
  assertIncludes(reviewReason, "personnel_file_blocked", "Personnel File review UX mapping");
  assertIncludes(reviewReason, "not_server_validated_smart_swap", "Legacy technical reason compatibility mapping");
  assertIncludes(autoApproval, "serverValidatedSmartSwap", "Independent server Smart Swap verification marker");
  assertIncludes(autoApproval, "manual_swap_requires_operation", "Manual swap operation routing reason");
  assertIncludes(decision, "operationReviewReason", "Stored Operation review reason");
  assertIncludes(decision, "swapReviewReasonMessage", "Server-side friendly review timeline message");

  assertIncludes(portalContracts, "SwapApprovalsScreen", "Portal swaps screen mapping");
  assertIncludes(portalContracts, "swaps", "Portal swaps capability");
  assertIncludes(portalWeb, "presentation: 'web'", "Portal web presentation parameter");

  assertIncludes(dashboard, 'subscribeScheduleSignals(', 'Dashboard shared live refresh signal');
  assertIncludes(read('app/versionedScheduleReader.ts'), "onSnapshot(doc(db, 'systemSignals', 'scheduleChanges')", 'Shared root schedule signal');
  assertIncludes(dashboard, "loadDashboard(true, true)", "Dashboard forced refresh after swap");
  assertIncludes(dashboard, "scheduleChangeSignalInitializedRef", "Dashboard first schedule signal handling");
  assertIncludes(suggestions, "dutysync:swap-suggestions:v9", "Smart Suggestions cache version");
  assertIncludes(suggestions, 'subscribeScheduleSignals(', 'Smart Suggestions shared staleness signal');
  assertIncludes(suggestions, "scheduleChangeSignalInitializedRef", "Smart Suggestions first schedule signal handling");
  assertIncludes(suggestions, "`${date}_${type}_${option}`", "Smart Suggestions shift-specific candidate index");
  assertIncludes(suggestions, "`${day}_${type}_context`", "Smart browsing exact-date context prefilter");
  assert(!suggestions.includes("VALIDATION_RADIUS_DAYS"), "Smart browsing must not restore the old context radius fan-out");
  assertIncludes(suggestions, "validateSmartSwapCandidates", "Smart browsing authoritative server validation");
  assertIncludes(suggestions, "setStale(true)", "Schedule signal marks suggestions stale without automatic fan-out refresh");
  assertIncludes(suggestions, "loadRequestRef", "Smart Suggestions stale-query guard");
  assertIncludes(request, "smartShiftType", "Smart Shifter roster-derived shift group");
  assertIncludes(request, "primarySuggestions", "Smart Shifter query gating");
  assertIncludes(request, "linkedSuggestions", "Linked Smart Shifter query gating");
  assertIncludes(request, "linkedPrimaryLeg", "Linked Smart Shifter grouped candidate validation");
  assertIncludes(request, "validateSmartSwapCandidates", "Smart submit final authoritative revalidation");
  assertIncludes(service, "discoveryOnly: true", "Smart discovery read-only callable mode");
  assertIncludes(functionsIndex, "validateSmartSwapDiscovery", "Existing create callable read-only validator");
  assertIncludes(autoApproval, "smartShiftGroupMatch", "Server Smart Shifter same-shift guard");

  [
    "exports.createSwapRequest",
    "exports.respondToSwap",
    "exports.finalizeSwapDecision",
    "exports.getSwapAutoApprovalSettings",
    "exports.setSwapAutoApprovalEnabled",
    "exports.closeStartedSwapRequests",
  ].forEach((token) => assertIncludes(functionsIndex, token, "Functions export"));
  assertIncludes(functionsIndex, "every 5 minutes", "Started-shift closure schedule");
  assertIncludes(read("functions/swapDecision.js"), "swapOpenDeadlines", "Due-only scheduled closure queue");
  assertIncludes(read("functions/swapAutoApproval.js"), "SWAP_AUTO_APPROVAL_CONFIG_VERSION", "Explicit OFF-by-default settings version gate");

  assertIncludes(derived, "prepareSwapAvailabilityPlan", "Smart Suggestions derived synchronization");
  assertIncludes(derived, "prepareOrienteeReviewPlan", "Orientee reconciliation");
  assertIncludes(derived, "coverageDocumentIdsForValidation", "Dashboard coverage synchronization");
  assertIncludes(derived, "systemSignals", "Dashboard and Smart Suggestions signal");


  console.log("PASS: mobile and web swap auto approval platform smoke");
}

run();
