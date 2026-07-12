import fs from 'node:fs';
import path from 'node:path';

import { canonicalEmployeeId as clientCanonicalEmployeeId, evaluateEffectiveEmployeeAccess } from '../app/employeeAccess';

const identity = require('../functions/employeeIdentity');

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Employee identity Phase 1 smoke failed: ${message}`);
}

const idCases: Array<[unknown, string]> = [['001306', '1306'], ['1306', '1306'], ['000001', '1'], ['0', '0'], ['A250972', 'A250972'], ['a250972', 'A250972']];
idCases.forEach(([input, expected]) => {
  assert(identity.canonicalEmployeeId(input) === expected, `${String(input)} server canonical ID`);
  assert(clientCanonicalEmployeeId(input) === expected, `${String(input)} client canonical ID`);
});

function assertInvalidEmployeeId(value: string, label: string): void {
  let serverRejected = false;
  let clientRejected = false;
  try { identity.canonicalEmployeeId(value); } catch { serverRejected = true; }
  try { clientCanonicalEmployeeId(value); } catch { clientRejected = true; }
  assert(serverRejected && clientRejected, `${label} must be rejected by server and client canonicalization`);
}

assert(identity.canonicalEmployeeId('\u0041250979') === 'A250979', 'Latin A U+0041 must be accepted');
assertInvalidEmployeeId('\u0410250979', 'Cyrillic A U+0410');
assertInvalidEmployeeId(`A25\u0410079`, 'mixed Latin/Cyrillic ID');
assertInvalidEmployeeId('\u0661\u0662\u0663', 'Arabic-Indic digits');

const today = '2026-07-12';
assert(identity.isEndDateActive(today, today), 'end date today must remain active');
assert(!identity.isEndDateActive('2026-07-11', today), 'end date yesterday must expire');
assert(identity.isEndDateActive('2026-07-13', today), 'end date tomorrow must remain active');
assert(identity.isEndDateActive(null, today), 'missing end date must remain active');

const legacyManual = identity.resolveImportedField({ field: 'email', existingValue: 'manual@kfmc.med.sa', previousImportedValues: ['old@kfmc.med.sa'], incomingValue: 'new@kfmc.med.sa', preferredImportedValue: 'new@kfmc.med.sa', manualOverrides: {}, normalize: identity.normalizeEmail });
assert(legacyManual.value === 'manual@kfmc.med.sa' && legacyManual.manualOverrides.email === 'manual@kfmc.med.sa', 'legacy top-level email must become an override');
const sourceUpdate = identity.resolveImportedField({ field: 'email', existingValue: 'old@kfmc.med.sa', previousImportedValues: ['old@kfmc.med.sa'], incomingValue: 'new@kfmc.med.sa', preferredImportedValue: 'new@kfmc.med.sa', manualOverrides: {}, normalize: identity.normalizeEmail });
assert(sourceUpdate.value === 'new@kfmc.med.sa', 'source-owned top-level email must update');
const explicitOverride = identity.resolveImportedField({ field: 'fullName', existingValue: 'Old Name', previousImportedValues: ['Old Name'], incomingValue: 'New Name', preferredImportedValue: 'New Name', manualOverrides: { fullName: 'Owner Name' } });
assert(explicitOverride.value === 'Owner Name', 'explicit manual override must always win');
const firstMatchingEmail = identity.resolveImportedField({ field: 'email', existingValue: 'first@kfmc.med.sa', previousImportedValues: [], incomingValue: 'FIRST@kfmc.med.sa', preferredImportedValue: 'FIRST@kfmc.med.sa', manualOverrides: {}, normalize: identity.normalizeEmail });
assert(!Object.prototype.hasOwnProperty.call(firstMatchingEmail.manualOverrides, 'email') && firstMatchingEmail.value === 'FIRST@kfmc.med.sa', 'matching first-source email must remain source-owned');
const laterEmailUpdate = identity.resolveImportedField({ field: 'email', existingValue: firstMatchingEmail.value, previousImportedValues: ['FIRST@kfmc.med.sa'], incomingValue: 'later@kfmc.med.sa', preferredImportedValue: 'later@kfmc.med.sa', manualOverrides: firstMatchingEmail.manualOverrides, normalize: identity.normalizeEmail });
assert(laterEmailUpdate.value === 'later@kfmc.med.sa' && !Object.prototype.hasOwnProperty.call(laterEmailUpdate.manualOverrides, 'email'), 'source-owned first email must accept a later source update');
const firstDifferentEmail = identity.resolveImportedField({ field: 'email', existingValue: 'manual@kfmc.med.sa', previousImportedValues: [], incomingValue: 'source@kfmc.med.sa', preferredImportedValue: 'source@kfmc.med.sa', manualOverrides: {}, normalize: identity.normalizeEmail });
assert(firstDifferentEmail.value === 'manual@kfmc.med.sa' && firstDifferentEmail.manualOverrides.email === 'manual@kfmc.med.sa', 'different first-source email must be captured as a legacy override');
const whitespaceName = identity.resolveImportedField({ field: 'fullName', existingValue: 'First   Last', previousImportedValues: [], incomingValue: 'First Last', preferredImportedValue: 'First Last', manualOverrides: {} });
assert(whitespaceName.value === 'First Last' && !Object.prototype.hasOwnProperty.call(whitespaceName.manualOverrides, 'fullName'), 'whitespace-only first-source name differences must remain source-owned');
const emptyFirstSource = identity.resolveImportedField({ field: 'email', existingValue: 'existing@kfmc.med.sa', previousImportedValues: [], incomingValue: '', preferredImportedValue: '', manualOverrides: {}, normalize: identity.normalizeEmail });
assert(emptyFirstSource.value === 'existing@kfmc.med.sa' && emptyFirstSource.manualOverrides.email === 'existing@kfmc.med.sa', 'empty first source must preserve an existing top-level value as a legacy override');

assert(identity.resolveImportedRole('', 'staff', true) === 'employee', 'new staff role');
assert(identity.resolveImportedRole('', 'orientee', false) === 'orientee', 'new orientee role');
assert(identity.resolveImportedRole('orientee', 'staff', true) === 'employee', 'active staff upgrades orientee');
assert(identity.resolveImportedRole('employee', 'orientee', false) === 'employee', 'orientee sync cannot downgrade employee');
['owner', 'operation', 'line_manager', 'supervisor'].forEach((role) => assert(identity.resolveImportedRole(role, 'orientee', false) === role, `${role} must be preserved`));

const activeStaffExpiredOrientee = { staffProfile: { status: 'Active', lastWorkingDate: '2026-07-12' }, orienteeProfileSummary: { finishDate: '2026-07-11' }, manualOverrides: {}, todayIso: today };
assert(identity.resolveSourceAccess(activeStaffExpiredOrientee).effectivePersonType === 'staff', 'active staff must outrank expired orientee');
const expiredStaffActiveOrientee = { staffProfile: { status: 'Active', lastWorkingDate: '2026-07-11' }, orienteeProfileSummary: { finishDate: '2026-07-12' }, manualOverrides: {}, todayIso: today };
assert(identity.resolveSourceAccess(expiredStaffActiveOrientee).effectivePersonType === 'orientee', 'active orientee must allow access after staff expiry');
const bothExpired = { staffProfile: { status: 'Active', lastWorkingDate: '2026-07-11' }, orienteeProfileSummary: { finishDate: '2026-07-11' }, identitySyncVersion: 1 };
assert(!identity.evaluateEmployeeAccess(bothExpired, today).allowed, 'both expired must block');
assert(!identity.evaluateEmployeeAccess({ ...activeStaffExpiredOrientee, isActive: false }, today).allowed, 'manual disable must override active source');
assert(evaluateEffectiveEmployeeAccess({ ...expiredStaffActiveOrientee, identitySyncVersion: 1 }, today).allowed, 'client source coexistence must match server');
assert(evaluateEffectiveEmployeeAccess({ employeeId: 'legacy', staffActive: true }, today).allowed, 'legacy document without source metadata must remain compatible');
assert(evaluateEffectiveEmployeeAccess({ employeeId: 'legacy-profile', staffActive: true, staffProfile: { displayName: 'Legacy' } }, today).allowed, 'pre-migration source objects must retain legacy access behavior');

const paddedPlan = identity.employeeIdLookupPlan('001306');
const canonicalPlan = identity.employeeIdLookupPlan('1306');
assert(paddedPlan.canonicalId === canonicalPlan.canonicalId && paddedPlan.directDocumentIds[0] === '1306', 'padded and canonical activation must prefer one canonical document');
assert(JSON.stringify(canonicalPlan.directDocumentIds) === JSON.stringify(['1306']), 'canonical activation must not add duplicate direct lookups');
assert(identity.selectExistingIdentityDocument(new Map([['001306', { employeeId: '001306' }], ['1306', null]]), '1306', '001306').docId === '001306', 'raw-only legacy document must remain selected');
assert(identity.selectExistingIdentityDocument(new Map([['001306', null], ['1306', { employeeId: '1306' }]]), '1306', '001306').docId === '1306', 'canonical-only document must remain selected');
assert(identity.selectExistingIdentityDocument(new Map([['001306', null], ['1306', null]]), '1306', '001306').docId === '1306', 'new identity must use the canonical document ID');
let duplicateRejected = false;
try {
  identity.selectExistingIdentityDocument(new Map([['001306', { employeeId: '001306' }], ['1306', { employeeId: '1306' }]]), '1306', '001306');
} catch {
  duplicateRejected = true;
}
assert(duplicateRejected, 'raw and canonical duplicate documents must block import before writes');

const currentPayload = { employeeId: '1306', employeeIdNormalized: '1306', email: 'x@kfmc.med.sa', fullName: 'X', employeeName: 'X', role: 'employee', staffActive: true, staffSourceActive: true, orienteeSourceActive: false, effectivePersonType: 'staff', effectiveAccessEndDate: null, effectiveAccessActive: true, manualOverrides: {} };
assert(!identity.identityRecordIsCurrent(currentPayload, currentPayload), 'pre-migration record must require one upgrade');
assert(identity.identityRecordIsCurrent({ ...currentPayload, identitySyncVersion: 1 }, currentPayload), 'current unchanged record must skip later imports');

const functionsIndex = fs.readFileSync(path.resolve(__dirname, '..', 'functions', 'index.js'), 'utf8');
assert(functionsIndex.includes("userRecord = await auth.getUserByEmail(email)") && functionsIndex.includes('userRecord = await auth.createUser({'), 'activation must link an existing Auth user before creating one');
assert(functionsIndex.indexOf('employeeIdLookupPlan(employeeId)') < functionsIndex.indexOf("where('employeeIdNormalized', '==', canonicalId)"), 'activation lookup must begin with the canonical lookup plan');
assert(functionsIndex.includes('getEmployeeByEmployeeId(employeeIdInput)'), 'activation must retain the raw ID for legacy direct-document fallback');

console.log(JSON.stringify({ accepted: true, canonicalIdCases: idCases.length, unicodeIdCases: 4, inclusiveDateCases: 4, manualOverrideCases: 7, roleCases: 8, sourceCoexistenceCases: 5, documentSelectionCases: 4, activationLookupCases: 3, migrationSkipCases: 2 }, null, 2));
