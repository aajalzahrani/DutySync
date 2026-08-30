const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('typescript');

const root = process.cwd();
const servicePath = path.join(root, 'app', 'respiratoryEquipmentService.ts');
const screenPath = path.join(root, 'app', 'RespiratoryEquipmentScreen.tsx');
const service = fs.readFileSync(servicePath, 'utf8');
const screen = fs.readFileSync(screenPath, 'utf8');

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}

function bodyOf(source, signature, nextSignature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `Missing ${signature}`);
  const end = nextSignature ? source.indexOf(nextSignature, start + signature.length) : source.length;
  assert.ok(end > start, `Could not bound ${signature}`);
  return source.slice(start, end);
}

const readiness = bodyOf(
  service,
  'export async function loadRespiratoryReadiness(',
  'export async function exportRespiratoryReportExcel('
);

ok(readiness.includes("getDocs(query(colRef('deviceTypes'), orderBy('sortOrder'), limit(200)))"), 'Readiness must reuse Device Types lookup query');
ok((readiness.match(/getDocs\(query\(colRef\('deviceTypes'\)/g) || []).length === 1, 'Readiness must use exactly one Device Types lookup query');
ok(readiness.includes('const canonicalNameById = new Map<string, string>();'), 'Canonical Device Type names must be keyed by id');
ok(readiness.includes('const canonicalNameByLegacyName = new Map<string, string>();'), 'Legacy-name fallback map must exist');
ok(readiness.includes('canonicalNameById.set(lookupId, lookupLabel)'), 'Lookup label must become canonical name by deviceTypeId');
ok(readiness.includes('canonicalNameByLegacyName.set(lookupName, lookupLabel)'), 'Legacy-name fallback must preserve unmigrated records');
ok(readiness.includes('const readinessRows = Array.from(counts.values()).map((row) => {'), 'Readiness rows must be canonicalized before render');
ok(readiness.includes('canonicalNameById.get(row.deviceTypeId)'), 'deviceTypeId must be primary name resolution key');
ok(readiness.includes('?? canonicalNameByLegacyName.get(legacyNameKey)'), 'Stored deviceTypeName must be fallback only');
ok(readiness.includes('return readinessRows.sort((a, b) => {'), 'Sort must run on canonicalized rows');
ok(!/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(readiness), 'Readiness canonicalization must not write Firestore');

const openReadinessDevice = bodyOf(
  screen,
  '  function openReadinessDevice(item: RespiratoryDevice) {',
  '  async function loadMoreReadinessDevices()'
);
ok(openReadinessDevice.includes("const canonicalDeviceTypeName = readinessDetail?.row.deviceTypeName || item.deviceTypeName;"), 'Tapped readiness device must inherit canonical row label');
ok(openReadinessDevice.indexOf('const canonicalDeviceTypeName') < openReadinessDevice.indexOf('closeReadinessSheet();'), 'Canonical label must be captured before sheet state is cleared');
ok(openReadinessDevice.includes('void openLoadedDevice(canonicalItem, { syncIdentifier: true });'), 'Canonicalized device must open directly in Update');
ok(screen.includes("readinessDetail?.row.deviceTypeName || item.deviceTypeName || 'Device'"), 'Readiness sheet rows must render canonical Device Type label');

const serviceTranspile = ts.transpileModule(service, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  reportDiagnostics: true,
});
const screenTranspile = ts.transpileModule(screen, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  reportDiagnostics: true,
});
const syntaxDiagnostics = [...(serviceTranspile.diagnostics || []), ...(screenTranspile.diagnostics || [])]
  .filter((d) => d.category === ts.DiagnosticCategory.Error);
ok(syntaxDiagnostics.length === 0, `TypeScript syntax diagnostics: ${syntaxDiagnostics.map(d => d.messageText).join('; ')}`);

console.log(`Equipment Device Type canonical-name smoke: PASS (${checks}/${checks})`);
