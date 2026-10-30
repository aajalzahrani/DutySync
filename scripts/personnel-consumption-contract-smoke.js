'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}

const employeeScreen = read('app/PersonnelFileScreen.tsx');
const controlScreen = read('app/StaffPersonnelFileLookupScreen.tsx');
const employeeService = read('app/personnelSubmissionService.ts');
const controlService = read('app/personnelControlCenterService.ts');
const submissionBackend = read('functions/personnelSubmission.js');
const platformBackend = read('functions/personnelFilePlatform.js');

test('Personnel screens do not add direct Firestore listeners or collection scans', () => {
  for (const source of [employeeScreen, controlScreen]) {
    assert.doesNotMatch(source, /from ['"]firebase\/firestore['"]/);
    assert.doesNotMatch(source, /\bonSnapshot\s*\(/);
    assert.doesNotMatch(source, /\bgetDocs\s*\(/);
    assert.doesNotMatch(source, /\bcollectionGroup\s*\(/);
  }
});

test('employee Personnel refresh deduplicates mount and focus requests', () => {
  // Effect-local single flight is intentional: a pending previous identity
  // must not block the newly mounted identity. Execute the actual effect too.
  const env={...process.env};delete env.DUTYSYNC_PERSONNEL_LIFECYCLE_SOURCE;delete env.DUTYSYNC_PERSONNEL_LIFECYCLE_CASE;
  const result=require('node:child_process').spawnSync(process.execPath,['scripts/personnel-lifecycle-behavior-smoke.cjs'],{cwd:ROOT,env,encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(employeeScreen, /let inFlight = false;[\s\S]*?if \(!mounted \|\| inFlight\) return/);
  assert.match(employeeScreen, /portalLoadInFlightRef\s*=\s*useRef\(''\)/);
  assert.match(employeeScreen, /if \(portalLoadInFlightRef\.current === requestedViewerKey\) return/);
  assert.match(employeeScreen, /activePortalViewerKeyRef\.current !== requestedViewerKey/);
});

test('Control Center deduplicates concurrent home and tab loads', () => {
  assert.match(controlScreen, /requestInFlightRef\s*=\s*useRef\(\{ home: false, compliance: false, requirements: false, audit: false, employeeSearch: false \}\)/);
  for (const key of ['home', 'compliance', 'requirements', 'audit', 'employeeSearch']) {
    assert.ok(controlScreen.includes(`requestInFlightRef.current.${key}`), `missing ${key} in-flight guard`);
  }
});

test('employee Personnel state uses one bounded callable surface', () => {
  assert.match(employeeService, /httpsCallable\(cloudFunctions, 'personnelFileControlApi'\)/);
  assert.match(employeeService, /action: 'portal_state'/);
});

test('Control Center uses callable service rather than client Firestore scans', () => {
  assert.match(controlService, /action: 'control_center_home'/);
  assert.match(controlService, /action: 'load_compliance_report'/);
  assert.match(controlService, /action: 'list_requirement_catalog'/);
  assert.match(controlService, /action: 'list_recent_audit'/);
  assert.doesNotMatch(controlService, /firebase\/firestore/);
});

test('portal submission history remains bounded at 100 per collection', () => {
  assert.match(submissionBackend, /const MAX_EMPLOYEE_SUBMISSIONS = 100;/);
  assert.match(submissionBackend, /limit\(MAX_EMPLOYEE_SUBMISSIONS\)/);
});

test('review, booking register, filing and lifecycle reads remain bounded', () => {
  assert.match(submissionBackend, /const MAX_REVIEW_QUEUE = 100;/);
  assert.match(submissionBackend, /const MAX_BOOKING_REGISTER_PAGE = 120;/);
  assert.match(submissionBackend, /const MAX_FILING_QUEUE = 100;/);
  assert.match(submissionBackend, /const MAX_LIFECYCLE_QUEUE = 100;/);
  assert.match(submissionBackend, /limit\(MAX_REVIEW_QUEUE \+ 1\)/);
  assert.match(submissionBackend, /limit\(MAX_BOOKING_REGISTER_PAGE \+ 1\)/);
  assert.match(submissionBackend, /limit\(MAX_FILING_QUEUE\)/);
  assert.match(submissionBackend, /limit\(MAX_LIFECYCLE_QUEUE\)/);
});

test('staff search remains bounded and server-authoritative', () => {
  assert.match(platformBackend, /const CONTROL_EMPLOYEE_SEARCH_LIMIT = 16;/);
  assert.match(platformBackend, /directory\.orderBy\("fullNameKey"\)[\s\S]*limit\(CONTROL_EMPLOYEE_SEARCH_LIMIT\)/);
  assert.match(platformBackend, /directory\.orderBy\("employeeIdNormalized"\)[\s\S]*limit\(CONTROL_EMPLOYEE_SEARCH_LIMIT\)/);
  assert.match(platformBackend, /directory\.where\("searchTokens", "array-contains"[\s\S]*limit\(CONTROL_EMPLOYEE_SEARCH_LIMIT\)/);
  assert.match(controlService, /action: 'search_employees'/);
});

test('compliance report remains explicitly bounded at 500 Personnel files', () => {
  assert.match(platformBackend, /const CONTROL_REPORT_LIMIT = 500;/);
  assert.match(platformBackend, /db\.collection\(PERSONNEL_FILES\)\.limit\(CONTROL_REPORT_LIMIT\)\.get\(\)/);
});

test('requirement catalog and audit reads remain bounded', () => {
  assert.match(platformBackend, /db\.collection\(REQUIREMENT_CATALOG\)\.limit\(200\)\.get\(\)/);
  assert.match(platformBackend, /const CONTROL_AUDIT_LIMIT = 80;/);
  assert.match(platformBackend, /limit\(CONTROL_AUDIT_LIMIT \+ 1\)\.get\(\)/);
  assert.match(platformBackend, /startAfter\(cursorSnap\)/);
});

test('employee Control Center detail stays point-read based', () => {
  assert.match(platformBackend, /db\.collection\(PERSONNEL_FILES\)\.doc\(employeeId\)\.get\(\)/);
  assert.match(platformBackend, /db\.collection\(REQUIREMENT_ASSIGNMENTS\)\.doc\(employeeId\)\.get\(\)/);
});


test('History enrichment stays batch-bounded without per-card listeners', () => {
  assert.match(platformBackend, /const CONTROL_AUDIT_LIMIT = 80;/);
  assert.match(platformBackend, /employeeIds[\s\S]*\.slice\(0, CONTROL_AUDIT_LIMIT \* 2\)/);
  assert.match(platformBackend, /customRequirementKeys[\s\S]*\.slice\(0, CONTROL_AUDIT_LIMIT\)/);
  assert.match(platformBackend, /await db\.getAll\(\.\.\.hydrationRefs\)/);
  assert.doesNotMatch(controlScreen, /onSnapshot\s*\(/);
});

console.log(`PERSONNEL CONSUMPTION CONTRACT SMOKE: ${passed} PASS`);
