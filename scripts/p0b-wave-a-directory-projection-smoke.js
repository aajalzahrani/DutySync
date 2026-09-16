'use strict';
const assert = require('node:assert/strict');
const {
  DIRECTORY_COLLECTION,
  EMPLOYEE_DIRECTORY_FIELDS,
  buildEmployeeDirectoryProjection,
  buildEmployeeScope,
  syncEmployeeDirectoryProjection,
} = require('../functions/accessPrincipal');

let assertions = 0;
function check(condition, message) { assert.ok(condition, message); assertions += 1; }
function equal(actual, expected, message) { assert.equal(actual, expected, message); assertions += 1; }

function canonicalEmployeeId(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('invalid');
  if (/^\d+$/.test(raw)) return raw.replace(/^0+/, '') || '0';
  return raw.toUpperCase();
}
function normalizeRole(value) {
  const raw = String(value || 'employee').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (raw === 'manager') return 'line_manager';
  return raw;
}
const fakeAdmin = { firestore: { FieldValue: { serverTimestamp: () => ({ serverTimestamp: true }) } } };

async function main() {
  equal(DIRECTORY_COLLECTION, 'employeeDirectory', 'Directory collection name is fixed.');
  const source = {
    authUid: 'secret-uid',
    employeeId: '001306',
    employeeIdRaw: '001306',
    employeeIdNormalized: '1306',
    fullName: '  Example   Staff  ',
    role: 'employee',
    email: 'secret@example.test',
    phone: '0500000000',
    department: 'RCA',
    isActive: true,
    lineManagerEmployeeId: '000045',
    lineManagerName: 'Manager Person',
    effectivePersonType: 'staff',
    effectiveAccessStartDate: '2026-01-01',
    effectiveAccessEndDate: '2026-12-31',
    leaveBalances: { annual: 99 },
    manualOverrides: { email: 'override@example.test' },
    staffProfile: { displayName: 'Imported Name', email: 'private@example.test', status: 'Active' },
    orienteeProfileSummary: { startDate: '2026-01-01' },
    permissions: { manageEmployees: true },
    accessExperience: 'executive_showcase',
    executiveShowcase: { enabled: true },
    policyAcceptedVersion: 'secret-policy',
    mustChangePassword: true,
  };
  const before = JSON.stringify(source);
  const projection = buildEmployeeDirectoryProjection({
    employeeDocumentId: 'employee-doc-1306',
    employee: source,
    canonicalEmployeeId,
    normalizeRole,
  });
  check(projection && typeof projection === 'object', 'Projection is created.');
  equal(projection.employeeId, '1306', 'Canonical employee ID is preserved.');
  equal(projection.employeeIdNormalized, '1306', 'Normalized employee ID matches canonical ID.');
  equal(projection.employeeIdExact, '001306', 'Exact employee ID preserves leading zeros.');
  equal(projection.fullName, 'Example Staff', 'Name whitespace is normalized.');
  equal(projection.employeeName, 'Example Staff', 'Employee name is populated.');
  equal(projection.role, 'employee', 'Role is normalized.');
  equal(projection.department, 'RCA', 'Safe organizational department is projected.');
  equal(projection.lineManagerEmployeeId, '45', 'Manager ID is canonicalized.');
  equal(projection.lineManagerId, '45', 'Manager alias remains compatible.');
  equal(projection.personType, 'staff', 'Person type is safe and normalized.');
  check(projection.searchTokens.includes('1306'), 'Search tokens contain canonical employee ID.');
  check(projection.searchTokens.includes('example'), 'Search tokens contain name token.');
  check(!projection.searchTokens.some((value) => value.includes('secret') || value.includes('example.test')), 'Search tokens do not leak email/secret values.');
  equal(JSON.stringify(source), before, 'Projection builder does not mutate source employee data.');

  const inactiveScope = await buildEmployeeScope({
    db: {},
    employeeDocumentId: 'employee-doc-inactive',
    employee: { employeeId: '009999', isActive: false },
    canonicalEmployeeId,
  });
  equal(inactiveScope.isActive, false, 'Access scope projection carries inactive state for later manager-scope filtering.');
  const activeScope = await buildEmployeeScope({
    db: {},
    employeeDocumentId: 'employee-doc-active',
    employee: { employeeId: '008888', isActive: true },
    canonicalEmployeeId,
  });
  equal(activeScope.isActive, true, 'Access scope projection carries active state for later manager-scope filtering.');

  const arabicProjection = buildEmployeeDirectoryProjection({
    employeeDocumentId: 'employee-doc-arabic',
    employee: { employeeId: '7001', fullName: 'عبدالرحمن الزهراني', role: 'employee', isActive: true },
    canonicalEmployeeId,
    normalizeRole,
  });
  check(arabicProjection.searchTokens.includes('عبدالرحمن'), 'Unicode/Arabic directory names remain searchable.');

  const keys = Object.keys(projection).sort();
  equal(JSON.stringify(keys), JSON.stringify([...EMPLOYEE_DIRECTORY_FIELDS].sort()), 'Projection fields exactly match the reviewed safe allowlist.');

  const forbidden = [
    'authUid', 'email', 'phone', 'leaveBalances', 'manualOverrides', 'staffProfile',
    'orienteeProfileSummary', 'permissions', 'effectiveAccessStartDate',
    'effectiveAccessEndDate', 'accessApproved', 'manuallyDisabled', 'accountStatus',
    'accessExperience', 'executiveShowcase', 'policyAcceptedVersion',
    'privacyAcceptedVersion', 'mustChangePassword', 'passwordChangedAt',
  ];
  for (const field of forbidden) {
    check(!Object.prototype.hasOwnProperty.call(projection, field), `Forbidden field is absent: ${field}`);
  }

  let reads = 0;
  const writes = [];
  const fakeDb = {
    collection(name) {
      equal(name, DIRECTORY_COLLECTION, 'Projection sync writes only to employeeDirectory.');
      return {
        doc(id) {
          equal(id, 'employee-doc-1306', 'Projection document keeps source employee document ID.');
          return {
            async set(data, options) { writes.push({ op: 'set', data, options }); },
            async delete() { writes.push({ op: 'delete' }); },
            async get() { reads += 1; throw new Error('unexpected read'); },
          };
        },
        where() { reads += 1; throw new Error('unexpected query'); },
      };
    },
  };

  const wrote = await syncEmployeeDirectoryProjection({
    db: fakeDb,
    admin: fakeAdmin,
    employeeDocumentId: 'employee-doc-1306',
    employee: source,
    canonicalEmployeeId,
    normalizeRole,
  });
  equal(wrote, true, 'Projection sync reports a write.');
  equal(reads, 0, 'Projection sync adds zero Firestore reads.');
  equal(writes.length, 1, 'Projection sync performs exactly one Firestore write.');
  equal(writes[0].op, 'set', 'Projection sync performs a set for an existing employee.');
  equal(writes[0].options?.merge, false, 'Projection sync replaces the projection deterministically.');
  check(writes[0].data.updatedAt?.serverTimestamp === true, 'Projection write uses a server timestamp.');
  check(!Object.prototype.hasOwnProperty.call(writes[0].data, 'email'), 'Persisted projection does not contain email.');

  writes.length = 0;
  const deleted = await syncEmployeeDirectoryProjection({
    db: fakeDb,
    admin: fakeAdmin,
    employeeDocumentId: 'employee-doc-1306',
    employee: null,
    canonicalEmployeeId,
    normalizeRole,
  });
  equal(deleted, false, 'Delete sync reports no directory row retained.');
  equal(reads, 0, 'Delete sync also adds zero Firestore reads.');
  equal(writes.length, 1, 'Delete sync performs exactly one Firestore write.');
  equal(writes[0].op, 'delete', 'Deleted employees remove the safe projection.');

  console.log(`P0-B Wave A directory projection smoke passed: ${assertions} assertions.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
