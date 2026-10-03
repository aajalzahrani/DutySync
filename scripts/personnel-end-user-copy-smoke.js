'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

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

const personnelFile = read('app/PersonnelFileScreen.tsx');
const viewer = read('app/PersonnelDocumentViewer.tsx');
const control = read('app/StaffPersonnelFileLookupScreen.tsx');
const presentation = read('app/personnelPresentation.ts');

function loadPresentationRuntime() {
  const transpiled = ts.transpileModule(presentation, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
    fileName: 'personnelPresentation.ts',
  });
  const errors = (transpiled.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  const execute = new Function('module', 'exports', 'require', transpiled.outputText);
  execute(module, module.exports, require);
  return module.exports;
}

const requiredReasonCodes = [
  'expiry_not_detected',
  'expiry_ambiguous',
  'employee_identity_ambiguous',
  'employee_id_missing',
  'employee_name_approximate_only',
  'credential_type_ambiguous',
  'issuer_unconfirmed',
  'duplicate_possible',
  'official_source_unavailable',
  'official_source_requires_manual_confirmation',
  'conflicting_dates',
  'document_unreadable',
  'ocr_low_confidence',
  'unsupported_document_structure',
];

test('central Personnel presentation layer exists', () => {
  assert.match(presentation, /export function personnelErrorMessage/);
  assert.match(presentation, /export function personnelReviewReasonMessage/);
  assert.match(presentation, /export function personnelAuditActionLabel/);
});

test('presentation runtime hides technical diagnostics and preserves human reviewer feedback', () => {
  const runtime = loadPresentationRuntime();
  assert.equal(
    runtime.personnelErrorMessage({ message: 'Firebase: native_pdf_text exception' }, 'Unable to load your Personnel File.'),
    'Unable to load your Personnel File.',
  );
  assert.equal(
    runtime.personnelReviewerFeedbackMessage('Please upload the full certificate page.', 'changes_requested'),
    'Please upload the full certificate page.',
  );
  assert.equal(
    runtime.personnelReviewerFeedbackMessage('native_pdf_text OCR exception', 'changes_requested'),
    'Please upload a new document for review.',
  );
  assert.equal(runtime.personnelAuditActionLabel('unknown_internal_action'), 'Personnel record updated');
});

test('all structured review reasons have end-user copy', () => {
  for (const code of requiredReasonCodes) assert.ok(presentation.includes(`${code}:`), `missing copy for ${code}`);
});

test('employee Personnel screen never renders raw error.message', () => {
  assert.doesNotMatch(personnelFile, /error\?\.message|error\.message/);
  assert.match(personnelFile, /personnelErrorMessage\(/);
  assert.match(personnelFile, /personnelUploadErrorMessage\(/);
});

test('employee review feedback passes through presentation filtering', () => {
  assert.doesNotMatch(personnelFile, /\{feedback\.reviewReason\s*\|\|/);
  assert.match(personnelFile, /personnelReviewerFeedbackMessage\(feedback\.reviewReason, feedback\.status\)/);
});

test('document viewer never renders backend exception text directly', () => {
  assert.doesNotMatch(viewer, /String\(error\?\.message/);
  assert.doesNotMatch(viewer, /replace\(\/\^Firebase/);
  assert.match(viewer, /personnelErrorMessage\(/);
});

test('review queue maps reason codes instead of rendering server reason messages', () => {
  assert.match(control, /personnelReviewFindings\(reviewReasonCodes\)/);
  assert.doesNotMatch(control, /structuredReviewFindings/);
  assert.doesNotMatch(control, /verification\?\.summary\s*\|\|/);
});

test('reviewer document details hide normalized internal identity value', () => {
  assert.doesNotMatch(control, /Matched to \$\{normalizedReference\}/);
  assert.doesNotMatch(control, /const normalizedReference = clean\(details\.employeeReferenceNormalized\)/);
});

test('audit actions use curated labels rather than internal action keys', () => {
  assert.doesNotMatch(control, /pretty\(event\.action\)/);
  assert.match(control, /personnelAuditActionLabel\(event\.action\)/);
});

test('requirement editor hides internal reference code from normal UI', () => {
  assert.doesNotMatch(control, />Reference code</);
  assert.match(control, />Requirement name</);
  assert.match(control, /generatedPersonnelRequirementKey\(displayName\)/);
  assert.doesNotMatch(control, /disabled=\{busy \|\| !key\.trim\(\)/);
});

test('requirement option keys are presented with curated labels', () => {
  assert.match(control, /personnelDocumentTypeLabel\(item\)/);
  assert.match(control, /personnelBookingPolicyLabel\(item\)/);
  assert.match(control, /personnelBlockingBehaviorLabel\(item\)/);
  assert.doesNotMatch(control, /label=\{pretty\(item\)\}/);
});

test('technical diagnostic terms are not introduced as visible copy in target screens', () => {
  const combined = [personnelFile, viewer, control].join('\n');
  const visibleTechnicalPatterns = [
    />[^<]*(?:native_pdf_text|ocrConfidence|sha256|Firestore|Cloud Run|PDF\.js)[^<]*</i,
    /showAlert\([^\n]*(?:native_pdf_text|ocrConfidence|sha256|Firestore|Cloud Run|PDF\.js)/i,
  ];
  for (const pattern of visibleTechnicalPatterns) assert.doesNotMatch(combined, pattern);
});

console.log(`PERSONNEL END-USER COPY SMOKE: ${passed} PASS`);
