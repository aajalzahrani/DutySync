"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");

function read(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  assert.ok(fs.existsSync(fullPath), `Missing required file: ${relativePath}`);
  return fs.readFileSync(fullPath, "utf8");
}

function transpile(relativePath) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    fileName: relativePath,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  });
  const errors = (output.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${relativePath}: ${errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, " ")).join(" | ")}`);
}

function includes(source, token, label) {
  assert.ok(source.includes(token), `${label} missing token: ${token}`);
}

function run() {
  [
    "app/scheduleChangeSignal.ts",
    "app/HomeScreen.tsx",
    "app/educatorHub/EducatorHubEducationWorkspace.tsx",
    "app/SwapApprovalsScreen.tsx",
  ].forEach(transpile);

  const signal = read("app/scheduleChangeSignal.ts");
  const home = read("app/HomeScreen.tsx");
  const education = read("app/educatorHub/EducatorHubEducationWorkspace.tsx");
  const approvals = read("app/SwapApprovalsScreen.tsx");
  const derived = read("functions/swapDerivedScheduleSync.js");
  const autoApproval = read("functions/swapAutoApproval.js");
  const exportSource = read("app/officialScheduleExport.ts");
  const roster = read("app/useRoster.ts");
  const suggestions = read("app/useSwapSuggestions.ts");
  const dashboard = read("app/OperationsDashboardScreen.tsx");

  includes(signal, "doc(db, 'systemSignals', 'scheduleChanges')", "Shared schedule-change signal source");
  includes(signal, "normalizeRosterEmployeeId", "Shared canonical employee matching");
  includes(signal, "orienteeReviewCount", "Orientee review fallback signal");
  assert.equal((signal.match(/onSnapshot\s*\(/g) || []).length, 1, "Shared signal service must own exactly one listener implementation.");
  assert.doesNotMatch(signal, /setInterval\s*\(|AppState\s*\./, "Schedule signal must not add polling.");

  includes(home, "subscribeToScheduleChanges", "Home live schedule reflection");
  includes(home, "includeOrienteeReviewFallback: homeRosterOrienteeMode", "Home indirect Orientee refresh");
  includes(home, "void loadHomeRosterLink(true)", "Home forced trainer/orientee refresh");
  includes(home, "function loadHomeRosterLink(force = false)", "Home explicit cache bypass contract");
  includes(home, "!force && current?.key === requestKey", "Home normal cooldown remains intact");

  includes(education, "subscribeToScheduleChanges", "Educator Hub live schedule reflection");
  includes(education, "scheduleChangeAffectsDates(signal, watchedDates)", "Educator Hub affected-date gate");
  includes(education, "void refreshWorkspace(true)", "Educator Hub forced fresh coverage reload");
  assert.doesNotMatch(education, /onSnapshot\s*\(/, "Educator Hub presentation must delegate listener ownership to shared service.");
  assert.doesNotMatch(education, /setInterval\s*\(|AppState\s*\./, "Educator Hub live refresh must not poll.");

  includes(approvals, "AUTO APPROVED", "Auto Approval audit flag");
  includes(approvals, "ORIENTEE REVIEW", "Orientee review audit flag");
  includes(approvals, "orienteeReviewSummaries", "Orientee review detail projection");
  includes(approvals, "'auto', 'Auto Approved'", "Auto Approved history filter");
  includes(approvals, "'manual', 'Manual'", "Manual history filter");
  includes(approvals, "'closed', 'Closed / Rejected'", "Closed and rejected history filter");

  includes(autoApproval, "db.collection(\"rosterDailyCoverage\")", "Dashboard coverage validation/read path");
  includes(derived, "coverageDocumentIdsForValidation", "Derived dashboard coverage write plan");
  includes(derived, "swapAvailabilityIndex", "Derived Smart Suggestions/export index write path");
  includes(derived, "orienteeAssignmentReviewQueue", "Derived Orientee review queue write path");
  includes(derived, "systemSignals", "Derived schedule-change signal write path");
  includes(derived, "orienteeReviewCount", "Derived schedule-change review count");

  includes(roster, "onSnapshot", "Home roster realtime source");
  includes(exportSource, "swapAvailabilityIndex", "Official Schedule export reads synchronized index");
  includes(suggestions, "doc(db, 'systemSignals', 'scheduleChanges')", "Smart Suggestions live signal");
  includes(dashboard, "doc(db, 'systemSignals', 'scheduleChanges')", "Operations Dashboard live signal");

  assert.ok(!signal.includes("firestore.rules") && !home.includes("firestore.rules") && !education.includes("firestore.rules") && !approvals.includes("firestore.rules"), "Client reflection patch must not depend on Firestore Rules changes.");

  console.log("PASS: swap auto approval end-to-end reflection smoke");
}

run();
