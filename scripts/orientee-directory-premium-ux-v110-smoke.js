"use strict";

const fs = require("fs");
const path = require("path");

const root = process.cwd();
const screenPath = path.join(root, "app", "OrienteeDirectoryScreen.tsx");
const cutoverPath = path.join(root, "scripts", "orientee-source-of-truth-cutover-v110.js");
const rosterImportPath = path.join(root, "app", "components", "RosterImport.tsx");
const staffSyncPath = path.join(root, "functions", "staffDirectorySync.js");

function read(file) {
  if (!fs.existsSync(file)) throw new Error(`Missing file: ${file}`);
  return fs.readFileSync(file, "utf8");
}

const screen = read(screenPath);
const cutover = read(cutoverPath);
const rosterImport = read(rosterImportPath);
const staffSync = read(staffSyncPath);
const results = [];

function check(name, condition) {
  const ok = !!condition;
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${String(results.length).padStart(2, "0")} ${name}`);
}

function has(text, value) {
  return text.includes(value);
}

function lacks(text, value) {
  return !text.toLowerCase().includes(String(value).toLowerCase());
}

check("Directory hero uses concise end-user subtitle", has(screen, 'subtitle="Find, add and manage Orientees."'));
check("Rebase preserves object-safe Firebase error extraction", has(screen, "const rawMessage = error && typeof error === 'object'"));
check("Profile save errors use end-user copy", has(screen, "That Orientee ID or email is already in use.") && has(screen, "This email cannot be changed on this profile."));
check("Oversized management hero removed", !has(screen, "style={s.manageHero}"));
check("Search card owns Add New action", has(screen, ">ADD NEW</Text>"));
check("Search title is end-user focused", has(screen, ">Find an Orientee</Text>"));
check("Results expose only Active or Inactive status", has(screen, "record.orienteeActive ? 'ACTIVE' : 'INACTIVE'"));
check("No legacy source badge is rendered", !has(screen, "s.sourceBadge") && !has(screen, "LEGACY SOURCE"));
check("No app-authority badge is rendered", !has(screen, "MANAGED IN DUTYSYNC") && !has(screen, "SOURCE OF TRUTH"));
check("Details use concise Edit Profile action", has(screen, ">Edit Profile</Text>"));
check("Assigned Educator copy is end-user focused", has(screen, "Assigned Educator can be changed from the profile after saving."));
check("Editor title is concise", has(screen, "mode === 'create' ? 'Add Orientee' : 'Edit Orientee'"));
check("Editor header has no server-validation badge", !has(screen, "SERVER VALIDATED"));
check("Editor header has no canonical-profile copy", lacks(screen, "canonical profile"));
check("Identity step contains no architecture explanation", has(screen, "Enter the Orientee ID, full name and KFMC email."));
check("Training step contains no derived-state implementation explanation", has(screen, "Choose the training level and dates."));
check("Contact step uses end-user title", has(screen, ">Contact Details</Text>"));
check("Mobile confirmation hides storage representation", has(screen, ">Mobile number looks good.</Text>"));
check("Review step contains no server/Auth/revision explanation", has(screen, "Check everything before saving."));
check("Technical protected-save box removed", !has(screen, "Protected save"));
check("iOS and Android use SafeAreaView", has(screen, "<SafeAreaView style={s.editorSafe} edges={['top']}>"));
check("Editor uses KeyboardAvoidingView", has(screen, "<KeyboardAvoidingView style={s.editorKeyboard}"));
check("iOS keyboard uses padding behavior", has(screen, "Platform.OS === 'ios' ? 'padding' : undefined"));
check("Scroll keyboard dismiss behavior is platform aware", has(screen, "keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}"));
check("Bottom CTA uses device safe-area inset", has(screen, "paddingBottom: Math.max(10, insets.bottom)"));
check("Editor content adds bottom inset breathing room", has(screen, "paddingBottom: 28 + Math.max(insets.bottom, 8)"));
check("Result selected state no longer uses coral card", has(screen, "backgroundColor: '#F0F5FA'"));
check("Information cards use compact 58px minimum height", has(screen, "infoItem: { width: '48.5%', minHeight: 58"));
check("Form inputs use compact 50px minimum height", has(screen, "editorInput: { minHeight: 50"));
check("Footer CTAs use compact 48px minimum height", has(screen, "editorNextButton: { minHeight: 48"));

for (const forbidden of [
  "source of truth",
  "server validated",
  "canonical profile",
  "dutySync ownership",
  "adopt in dutySync",
  "legacy source",
  "managed in dutysync",
  "audited workflow",
  "future orientee excel",
  "historical daily progress",
]) {
  check(`End-user copy excludes '${forbidden}'`, lacks(screen, forbidden));
}


check("Roster import UI removes Orientee Data from active upload types", has(rosterImport, "const DIRECTORY_UPLOAD_TYPES: DirectoryUploadKind[] = ['personnel_file', 'staff_data'];"));
check("Roster import filename detection no longer accepts Orientee Data", !has(rosterImport, "return 'orientee_data';"));
check("Manual upload help no longer advertises Orientee Data", !has(rosterImport, "Staff Data, Orientee Data, Admin"));
check("Server importer checks cutover completion before parsing Excel", has(staffSync, 'retirement.appAuthorityCutoverComplete === true'));
check("Server importer returns clear retirement message", has(staffSync, 'Orientee Data import is no longer available. Add or edit Orientees from Orientee Directory.'));
check("Retirement gate is data-driven, not active before cutover", has(staffSync, 'db.collection("settings").doc("orienteeDataDirectory").get()'));
check("Cutover is dry-run by default", has(cutover, 'const dryRun = hasFlag("--dry-run") || (!apply && !finalizeRetirement);'));
check("Cutover apply requires explicit confirmation phrase", has(cutover, 'CUTOVER_EXISTING_ORIENTEES_TO_DUTYSYNC'));
check("Cutover refuses wrong Firebase project", has(cutover, "Credential project mismatch"));
check("Cutover expects A+digits Orientee IDs", has(cutover, '/^A\\d+$/.test(id)'));
check("Cutover requires exactly one employee mirror", has(cutover, "expected exactly one employee mirror"));
check("Cutover writes no roster collection", !/collection\(["']employeeRosters["']\)\.(?:doc|add|set|update|delete)/.test(cutover));
check("Cutover writes no schedule collection", !/collection\(["'][^"']*schedule[^"']*["']\)\.(?:doc|add|set|update|delete)/i.test(cutover));
check("Cutover performs no Auth mutation", !/(createUser|updateUser|deleteUser|setCustomUserClaims|revokeRefreshTokens)\s*\(/.test(cutover));
check("Cutover never strips A to write numeric counterpart", !has(cutover, ".slice(1)"));
check("Cutover creates immutable ID and email claims", has(cutover, 'claimRef("id", item.id)') && has(cutover, 'claimRef("email", item.profile.kfmcEmail)'));
check("Cutover creates per-profile audit evidence", has(cutover, 'action: "source_of_truth_cutover"'));
check("Cutover verifies final managed count", has(cutover, "Post-cutover count mismatch"));
check("Cutover marks Excel retirement as pending parity only", has(cutover, 'excelRetirement: "pending_final_parity"'));
check("Final Excel retirement requires a separate explicit confirmation", has(cutover, 'FINALIZE_ORIENTEE_EXCEL_RETIREMENT') && has(cutover, 'excelRetirement: "complete"'));

const failed = results.filter((item) => !item.ok);
console.log("\n============================================================");
console.log(`ORIENTEE PREMIUM UX + CUTOVER v1.1.2: ${results.length - failed.length}/${results.length} PASS`);
console.log("============================================================");

if (failed.length) {
  console.error(`Failed checks: ${failed.map((item) => item.name).join(" | ")}`);
  process.exit(1);
}
