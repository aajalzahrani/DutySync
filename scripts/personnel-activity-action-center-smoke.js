'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}

const screen = read('app/StaffPersonnelFileLookupScreen.tsx');
const service = read('app/personnelControlCenterService.ts');
const presentation = read('app/personnelPresentation.ts');
const platform = read('functions/personnelFilePlatform.js');

test('History response exposes display-ready employee, certificate, and submission fields', () => {
  for (const field of ['targetEmployeeName', 'requirementName', 'submissionId', 'submissionKind', 'documentAvailable']) {
    assert.ok(service.includes(field), `missing ${field} from PersonnelAuditEvent`);
    assert.ok(platform.includes(field), `missing ${field} from list_recent_audit response`);
  }
  assert.match(service, /displayName\?: string/);
  assert.match(platform, /displayName: actorName/);
});

test('History pagination and legacy hydration stay bounded and batch-based', () => {
  assert.match(platform, /const CONTROL_AUDIT_LIMIT = 80;/);
  assert.match(platform, /\.limit\(CONTROL_AUDIT_LIMIT \+ 1\)\.get\(\)/);
  assert.match(platform, /startAfter\(cursorSnap\)/);
  assert.match(platform, /employeeIds[\s\S]*\.slice\(0, CONTROL_AUDIT_LIMIT \* 2\)/);
  assert.match(platform, /customRequirementKeys[\s\S]*\.slice\(0, CONTROL_AUDIT_LIMIT\)/);
  assert.match(platform, /await db\.getAll\(\.\.\.hydrationRefs\)/);
  const listBody = platform.match(/async function listRecentAudit\(payload = \{\}\) \{([\s\S]*?)\n {2}\}\n\n {2}async function upsertRequirement/)?.[1] || '';
  assert.doesNotMatch(listBody, /forEach\([\s\S]{0,300}\.get\(\)/, 'must not issue per-event reads');
});

test('History cards never render raw employee identifiers as the primary identity', () => {
  assert.doesNotMatch(screen, /`By \$\{actor\.employeeId\}`/);
  assert.doesNotMatch(screen, /`Employee \$\{event\.targetEmployeeId\}/);
  assert.match(screen, /const employeeLabel = clean\(event\.targetEmployeeName\)/);
  assert.match(screen, /personnelAuditActorLabel\(event\.actor, event\.action\)/);
});

test('system intelligence identity is presented as DutySync', () => {
  assert.match(presentation, /return 'DutySync'/);
  assert.match(presentation, /employeeId\.startsWith\('system:'\)/);
  assert.doesNotMatch(screen, /system:document_intelligence/);
});

test('History card shows certificate context and human-readable status', () => {
  assert.match(screen, /personnelAuditActionLabel\(event\.action\)/);
  assert.match(screen, /personnelAuditRequirementLabel\(event\.requirementName, event\.requirementKey\)/);
  assert.match(screen, /auditEmployeeName/);
  assert.match(screen, /auditRequirementName/);
  assert.match(screen, /auditStatusPill/);
});

test('Quick Preview opens the established Personnel document viewer on demand', () => {
  assert.match(screen, /Quick Preview/);
  assert.match(screen, /setAuditViewer\(/);
  assert.match(screen, /loadPersonnelSubmissionPreview\(auditViewer!\.submissionId, auditViewer!\.submissionKind\)/);
  assert.match(screen, /loadPersonnelSubmissionEvidence\(auditViewer!\.submissionId, auditViewer!\.submissionKind\)/);
});

test('Action Center owns review decisions while History stays read-only', () => {
  const actionBlock = screen.match(/function ActionCenterTab\([\s\S]*?\nfunction ActionLaneCard/)?.[0] || '';
  const historyBlock = screen.match(/function AuditTab\([\s\S]*?\nfunction DocumentDetails/)?.[0] || '';
  assert.match(screen, /function ActionCenterTab/);
  assert.match(actionBlock, /ReviewQueueRow/);
  assert.match(actionBlock, /Booking decisions/);
  assert.doesNotMatch(historyBlock, /Review Now|onReview\(/);
});

test('History does not preload document preview bytes', () => {
  const auditBlock = screen.match(/function AuditTab\([\s\S]*?\nfunction DocumentDetails/)?.[0] || '';
  assert.doesNotMatch(auditBlock, /useEffect[\s\S]*loadPersonnelSubmissionPreview/);
  assert.doesNotMatch(auditBlock, /fileContentBase64/);
});

test('History refresh keeps the existing in-flight guard and cursor state', () => {
  assert.match(screen, /requestInFlightRef\.current\.audit/);
  assert.match(screen, /if \(\(!force && !append && audit\.length\) \|\| auditLoading \|\| requestInFlightRef\.current\.audit\) return/);
  assert.match(screen, /loadPersonnelRecentAudit\(append \? auditCursor : ''\)/);
  assert.match(screen, /Load More History/);
});

test('review completion refreshes History when History is open or already loaded', () => {
  assert.match(screen, /if \(tab === 'activity' \|\| audit\.length\) await ensureAudit\(true\)/);
});

test('History presentation uses user-facing copy only', () => {
  const activityBlock = screen.match(/function AuditTab\([\s\S]*?\nfunction DocumentDetails/)?.[0] || '';
  for (const forbidden of ['native_pdf_text', 'ocrConfidence', 'reviewReasonCodes', 'sha256', 'Firestore', 'Cloud Run', 'system:document_intelligence']) {
    assert.ok(!activityBlock.includes(forbidden), `technical text leaked: ${forbidden}`);
  }
});

console.log(`PERSONNEL HISTORY + ACTION CENTER SMOKE: ${passed} PASS`);
