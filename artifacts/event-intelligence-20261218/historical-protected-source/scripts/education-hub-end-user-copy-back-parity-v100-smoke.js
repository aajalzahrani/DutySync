#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert");

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

let passed = 0;
function check(name, run) {
  run();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, "0")} ${name}`);
}

const files = {
  hub: read("app/EducatorHubScreen.tsx"),
  center: read("app/EducatorEvaluationCenterScreen.tsx"),
  dashboard: read("app/EducatorTrainingDashboardScreen.tsx"),
  traineeProfile: read("app/EducatorTraineeProfileScreen.tsx"),
  spotDetails: read("app/EducatorSpotCheckDetailsScreen.tsx"),
  evaluationDetails: read("app/EducatorEvaluationDetailsScreen.tsx"),
  summative: read("app/EducatorSummativeScreen.tsx"),
  attendanceControl: read("app/TraineeAttendanceControlPanelScreen.tsx"),
  educationWorkspace: read("app/educatorHub/EducatorHubEducationWorkspace.tsx"),
  trainerWorkspace: read("app/educatorHub/EducationTrainerWorkspace.tsx"),
  traineeReviews: read("app/educatorHub/TraineeReviewsWorkspace.tsx"),
  preceptorPicker: read("app/educatorHub/SummativePreceptorPicker.tsx"),
  summativeUi: read("app/educatorHub/SummativeUI.tsx"),
  clinicalWorkspace: read("app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx"),
  clinicalScreen: read("app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx"),
  clinicalTimeline: read("app/dailyClinicalProgress/DailyClinicalProgressTimeline.tsx"),
  activityPolicies: read("app/educationalActivities/educationalActivityPolicies.ts"),
  policyEditor: read("app/educationalActivities/EducationalActivityPolicyEditor.tsx"),
  managementUi: read("app/educationalActivities/EducationalManagementUI.tsx"),
  managementDetails: read("app/EducationalActivityManagementDetailsScreen.tsx"),
  management: read("app/EducationalActivityManagementScreen.tsx"),
  editor: read("app/EducationalActivityEditorScreen.tsx"),
  activityDetails: read("app/EducationalActivityDetailsScreen.tsx"),
  qrDisplay: read("app/EducationalActivityQrDisplayScreen.tsx"),
  activities: read("app/EducationalActivitiesScreen.tsx"),
  home: read("app/HomeScreen.tsx"),
  traineeAttendance: read("app/TraineeAttendanceScreen.tsx"),
  activityReportWorkbook: read("app/educationalActivities/educationalActivityReportWorkbook.ts"),
};

const allPatched = Object.values(files).join("\n");

check("Educator Hub opening state uses end-user copy", () => {
  assert(files.hub.includes("Opening Educator Hub"));
  assert(files.hub.includes("Getting things ready..."));
  assert(!files.hub.includes("Checking your access..."));
});

check("Spot Check Center talks about progress rather than workflow internals", () => {
  assert(files.hub.includes("follow each orientee's progress"));
  assert(files.hub.includes('subtitle="Progress by orientee"'));
  assert(files.hub.includes("New Spot Checks will appear here."));
  assert(!files.hub.includes("Workflow by orientee"));
  assert(!files.hub.includes("New workflow activity will appear here."));
});

check("View As Education Activities accessibility copy is not implementation copy", () => {
  assert(files.hub.includes("Education Activities. View learning activities."));
  assert(!files.hub.includes("Education Activities. Read-only preview."));
});

check("Evaluation Center uses end-user review language", () => {
  assert(files.center.includes("Evaluations to Review"));
  assert(files.center.includes("Nothing to review"));
  assert(!files.center.includes("Evaluation Queue"));
  assert(!files.center.includes("Queue clear"));
});

check("Training Dashboard uses evaluation progress language", () => {
  assert(files.dashboard.includes("Evaluation progress"));
  assert(files.dashboard.includes("Active evaluations will appear here."));
  assert(files.dashboard.includes("evaluation{pending === 1 ? '' : 's'} still in progress."));
  assert(!files.dashboard.includes("Evaluation workflow"));
  assert(!files.dashboard.includes("Active evaluation workflows will appear here."));
});

check("Spot Check history does not explain record mutability", () => {
  assert(files.traineeProfile.includes("Completed Spot Checks appear here"));
  assert(!files.traineeProfile.includes("Submitted records are read-only"));
});

check("Spot Check delete surface hides permission and audit implementation", () => {
  assert(files.spotDetails.includes("Enter a reason before deleting this Spot Check."));
  assert(!files.spotDetails.includes("Available only to Owner and employee 8994"));
  assert(!files.spotDetails.includes("The deletion is audited"));
  assert(!files.spotDetails.includes("ADMINISTRATIVE DELETE"));
});

check("Education coverage errors use current information wording", () => {
  assert(files.educationWorkspace.includes("Education coverage is unavailable right now."));
  assert(files.educationWorkspace.includes("Couldn't refresh. Showing the latest available information."));
  assert(!files.educationWorkspace.includes("operational Education snapshot"));
  assert(!files.educationWorkspace.includes("last available Education snapshot"));
});

check("Education trainer workspace hides implementation references", () => {
  assert(files.trainerWorkspace.includes("Changes aren't available in Demo mode."));
  assert(files.trainerWorkspace.includes("accessibilityHint={canUseStaffActions?'Open staff actions':undefined}"));
  assert(files.trainerWorkspace.includes("Schedule conflict"));
  assert(files.trainerWorkspace.includes("codeChangeConflictMessage(quickCodeChangeConflict)"));
  assert(!files.trainerWorkspace.includes("Demo data is read-only."));
  assert(!files.trainerWorkspace.includes("Opens the same Event actions used by the Operations Dashboard"));
  assert(!files.trainerWorkspace.includes("{quickCodeChangeConflict.message}"));
});

check("Attendance Control avoids technical incident labels", () => {
  assert(files.attendanceControl.includes("Check-in issue"));
  assert(files.attendanceControl.includes('label="Check-in issues"'));
  assert(!files.attendanceControl.includes("Technical check-in issue"));
  assert(!files.attendanceControl.includes('label="Tech issues"'));
});

check("Trainee Reviews use summary language", () => {
  assert(files.traineeReviews.includes("Summative summary"));
  assert(!files.traineeReviews.includes("Summative snapshot"));
});

check("Summative version history explains the user outcome only", () => {
  assert(files.summativeUi.includes("Review earlier versions of this evaluation"));
  assert(!files.summativeUi.includes("Preserved separately from the current evaluation"));
});

check("Daily Clinical review uses summary and review language", () => {
  assert(files.clinicalWorkspace.includes("Clinical Summary"));
  assert(files.clinicalWorkspace.includes("LIVE REVIEWS"));
  assert(files.clinicalWorkspace.includes("No Daily Statistics match this filter."));
  assert(!files.clinicalWorkspace.includes("LIVE WORKFLOW"));
  assert(!files.clinicalWorkspace.includes("workflow filter"));
  assert(files.clinicalScreen.includes("CLINICAL SUMMARY"));
  assert(!files.clinicalScreen.includes("CLINICAL SNAPSHOT"));
});

check("Daily Clinical timeline describes status without explaining automation", () => {
  assert(files.clinicalTimeline.includes("Status update"));
  assert(files.clinicalTimeline.includes("Returned to Preceptor review after 48 hours."));
  assert(files.clinicalTimeline.includes("Moved to Educator review after 48 hours."));
  assert(!files.clinicalTimeline.includes("DutySync returned the entry"));
  assert(!files.clinicalTimeline.includes("DutySync moved the entry"));
});

check("Educational Activity audience choices are user-facing", () => {
  assert(files.activityPolicies.includes("Fix Audience at Publish"));
  assert(files.activityPolicies.includes("Keep Audience Updated"));
  assert(files.activityPolicies.includes("Use employees who are eligible when the activity is published."));
  assert(files.activityPolicies.includes("Include eligibility changes until registration closes."));
  assert(files.activityPolicies.includes("Eligible employees are enrolled when the activity is published."));
  assert(!files.activityPolicies.includes("The target audience is frozen"));
  assert(!files.activityPolicies.includes("are versioned"));
  assert(!files.activityPolicies.includes("audience snapshot after publication"));
  assert(files.policyEditor.includes('title="Audience Updates"'));
  assert(files.policyEditor.includes('subtitle="Choose when the participant list should stop changing."'));
  assert(files.policyEditor.includes("'Fixed at Publish'"));
});

check("Educational Activity progress and settings avoid workflow/operational labels", () => {
  assert(files.managementUi.includes('accessibilityLabel="Activity progress"'));
  assert(files.managementUi.includes("'Activity settings'"));
  assert(!files.managementUi.includes('accessibilityLabel="Activity workflow"'));
  assert(!files.managementUi.includes("'Operational activity settings'"));
});

check("Activity Management removes delivery internals from visible guidance", () => {
  assert(files.managementDetails.includes("Send missed notifications?"));
  assert(files.managementDetails.includes("Only employees who haven't received this notification will be contacted."));
  assert(files.managementDetails.includes('subtitle="Available after publication"'));
  assert(files.managementDetails.includes("ACTIVITY STATUS"));
  assert(files.managementDetails.includes("Current status"));
  assert(files.managementDetails.includes("Checking registration coverage..."));
  assert(!files.managementDetails.includes("Automatic delivery runs"));
  assert(!files.managementDetails.includes("Operational tools unlock"));
  assert(!files.managementDetails.includes("DELIVERY HEALTH"));
  assert(!files.managementDetails.includes(">Operational status<"));
});

check("Activity deletion and attendance guidance are user-facing", () => {
  assert(files.managementDetails.includes("Published Activities cannot be deleted here."));
  assert(files.management.includes("Published Activities cannot be deleted here."));
  assert(files.managementDetails.includes("Attendance changes will no longer be available."));
  assert(!files.managementDetails.includes("Published or operational Activities"));
  assert(!files.management.includes("Published or operational Activities"));
  assert(!files.managementDetails.includes("Attendance will become read-only."));
});

check("Published Activity editor avoids policy/operational implementation language", () => {
  assert(files.editor.includes("Core activity details can't be changed after publication."));
  assert(files.editor.includes("You can update the available settings below."));
  assert(!files.editor.includes("Activity design policies are locked after publication."));
  assert(!files.editor.includes("Operational fields remain editable below."));
});

const rawUserErrorPatterns = [
  /set(?:AccessError|ProgressError|LoadError|Error|ModalError)\([^;\n]*(?:\?\.message|\.message)/,
  /setNotice\(\{[^}\n]*message\s*:\s*[^,}\n]*\.message/,
  /Alert\.alert\([^;\n]*(?:\?\.message|\.message)/,
];

check("Reviewed Education surfaces do not expose raw backend error messages", () => {
  for (const [name, source] of Object.entries(files)) {
    for (const pattern of rawUserErrorPatterns) {
      assert(!pattern.test(source), `${name} still exposes a raw error message`);
    }
  }
});

check("Key Education actions retain concise retry guidance", () => {
  assert(files.evaluationDetails.includes("Could not load this evaluation. Please try again."));
  assert(files.summative.includes("Could not save this evaluation. Please try again."));
  assert(files.activities.includes("Unable to load Educational Activities. Please try again."));
  assert(files.activityDetails.includes("This session could not be booked. Please try again."));
  assert(files.qrDisplay.includes("Could not open this QR code. Please try again."));
  assert(files.preceptorPicker.includes("Search is unavailable right now. Please try again."));
});

const app = read("App.tsx");
const index = read("index.tsx");
const backCore = read("app/navigation/navigationBackCore.ts");
const backPolicy = read("app/navigation/navigationBackPolicy.ts");
const routeMatrix = read("docs/navigation-route-back-matrix.csv");

function sha256(source) {
  return crypto.createHash("sha256").update(source, "utf8").digest("hex").toUpperCase();
}



check("Education entry and attendance loading copy avoids sync implementation language", () => {
  assert(files.home.includes("Loading upcoming activities and registrations."));
  assert(files.home.includes("badge = 'LOADING';"));
  assert(!files.home.includes("Syncing upcoming activities and registrations."));
  assert(files.traineeAttendance.includes("Loading today&apos;s attendance"));
  assert(!files.traineeAttendance.includes("Syncing today&apos;s attendance"));
});

check("Education report avoids snapshot implementation labels", () => {
  assert(files.activityReportWorkbook.includes("Audience at Publish"));
  assert(!files.activityReportWorkbook.includes("Audience Snapshot"));
});

check("Gesture Handler remains initialized before the app entry", () => {
  assert(index.startsWith("import 'react-native-gesture-handler';"));
});

check("Root Stack still owns the audited gesture policy", () => {
  assert(app.includes("...buildRootStackGestureOptions(route.name, route.params as Record<string, unknown> | undefined)"));
  assert((app.match(/useAndroidAppBackCoordinator\(navigationRef\);/g) || []).length === 1);
});

check("iOS remains edge-gesture enabled and Android card gestures remain disabled", () => {
  assert(backCore.includes("gestureEnabled: platform === 'ios' && !intentionallyLocked"));
  assert(backCore.includes("gestureResponseDistance: 90"));
});

check("Android system back remains centrally coordinated", () => {
  assert(backPolicy.includes("BackHandler.addEventListener('hardwareBackPress'"));
  assert(backPolicy.includes("resolveAndroidBackPlan"));
  assert(backPolicy.includes("return () => subscription.remove()"));
});

const educationRoutes = [
  "EducationalActivities",
  "EducationalActivityDetails",
  "EducationalActivityManagement",
  "EducationalActivityEditor",
  "EducationalActivityManagementDetails",
  "EducationalActivityQrScanner",
  "EducationalActivityQrDisplay",
  "EducatorHub",
  "EducatorAttendanceControl",
  "EducatorTraineeEvents",
  "EducatorSpotCheckCenter",
  "EducatorTraineeProfile",
  "EducatorSpotCheck",
  "EducatorSpotCheckDetails",
  "EducatorEvaluationCenter",
  "EducatorSummative",
  "EducatorEvaluationDetails",
  "EducatorTrainingDashboard",
  "MyEvaluations",
  "MyEvaluationDetails",
  "DailyClinicalProgress",
];

check("Every Education route remains in the shared back-gesture matrix", () => {
  for (const route of educationRoutes) {
    assert(routeMatrix.includes(`\n${route},`) || routeMatrix.startsWith(`${route},`), `missing ${route}`);
  }
});

check("Education forms retain unsaved-change protection", () => {
  assert(read("app/EducationalActivityEditorScreen.tsx").includes("useUnsavedChangesGuard(navigation, draftIsDirty)"));
  assert(read("app/EducatorSpotCheckScreen.tsx").includes("useUnsavedChangesGuard"));
  assert(read("app/EducatorSummativeScreen.tsx").includes("useUnsavedChangesGuard"));
  assert(read("app/MyEvaluationDetailsScreen.tsx").includes("useUnsavedChangesGuard"));
});

check("root wiring permits only appearance wrapping and native notification registration; navigation remains byte-identical", () => {
  function withoutApprovedLines(source, lines) {
    const rows = source.split('\n');
    for (const line of lines) assert.equal(rows.filter(row => row === line).length, 1, `Expected exactly one approved wiring line: ${line}`);
    return rows.filter(row => !lines.includes(row)).join('\n');
  }
  const originalApp = withoutApprovedLines(require('./helpers/appearance-root-contract.cjs')(app), [
    "import { PremiumAppearanceProvider } from './app/appearance/PremiumAppearanceContext';",
    '    <PremiumAppearanceProvider>', '    </PremiumAppearanceProvider>',
  ]);
  const originalIndex = withoutApprovedLines(index, [
    "import './app/notifications/manpowerNativeBackgroundTask';",
    "import { registerManpowerNativeActions } from './app/notifications/manpowerNativeActions';",
    "import { registerManpowerBackgroundTask } from './app/notifications/manpowerNativeBackgroundTask';",
    'void registerManpowerNativeActions();',
    'void registerManpowerBackgroundTask().catch(() => undefined);',
  ]);
  assert.strictEqual(sha256(originalApp), "237598C32B6807154E320B0F4053811AA771661F3383C28EE02A366BD270DA9B");
  assert.strictEqual(sha256(originalIndex.replace(/\r?\n/g, '\r\n')), "1E665634B4EA72DAB8FA19444C67AD632F96157A12C34D10E1D5A78C053F65D1");
  assert.strictEqual(sha256(backCore), "E350DB44C619F7F3A936EB382B8A872F9C2EC07576906A01ECABD16B874D7B71");
  assert.strictEqual(sha256(backPolicy), "FAB0954C970644D1A4340BBC6279EB65D379150E46E21A5A40935DF4D957C1CF");
});

check("No forbidden implementation explanation returned to reviewed Education copy", () => {
  const forbiddenVisiblePhrases = [
    "Checking your access...",
    "Workflow by orientee",
    "New workflow activity will appear here.",
    "Submitted records are read-only",
    "Available only to Owner and employee 8994",
    "The deletion is audited",
    "No operational Education snapshot could be loaded.",
    "last available Education snapshot",
    "Demo data is read-only.",
    "Opens the same Event actions used by the Operations Dashboard",
    "Summative snapshot",
    "LIVE WORKFLOW",
    "CLINICAL SNAPSHOT",
    "workflow filter",
    "DutySync returned the entry",
    "DutySync moved the entry",
    "The target audience is frozen",
    "are versioned",
    "Activity workflow",
    "Operational activity settings",
    "Automatic delivery runs",
    "Operational tools unlock",
    "DELIVERY HEALTH",
    "Activity design policies are locked after publication",
    "Operational fields remain editable below",
  ];

  for (const phrase of forbiddenVisiblePhrases) {
    assert(!allPatched.includes(phrase), `forbidden copy remains: ${phrase}`);
  }
});

console.log("============================================================");
console.log(`EDUCATION HUB END-USER UX + BACK PARITY v1.0.0: ${passed}/${passed} PASS`);
console.log("============================================================");
