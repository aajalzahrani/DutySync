import assert from 'node:assert/strict';

const {
  buildAccessPrincipal,
  buildEmployeeScope,
  managerDependencyChanged,
} = require('../functions/accessPrincipal');
const { canonicalEmployeeId, normalizedRole } = require('../functions/employeeIdentity');

let assertions = 0;
const check = (condition: unknown, message: string) => {
  assert.ok(condition, message);
  assertions += 1;
};

const fakeAdmin = {
  firestore: {
    Timestamp: { fromMillis: (millis: number) => ({ millis }) },
    FieldValue: { serverTimestamp: () => ({ serverTimestamp: true }) },
  },
};

async function main() {
const principal = buildAccessPrincipal({
  admin: fakeAdmin,
  employeeDocumentId: '001306',
  employee: {
    authUid: 'uid-1306',
    employeeId: '001306',
    employeeIdRaw: '001306',
    employeeIdNormalized: '1306',
    role: 'employee',
    isActive: true,
    accessApproved: true,
    identitySyncVersion: 1,
    staffProfile: { status: 'Active', lastWorkingDate: '2026-08-31' },
  },
  canonicalEmployeeId,
  normalizeRole: normalizedRole,
});

check(principal.employeeId === '1306', 'Authorization identity uses the established canonical employee ID.');
check(typeof principal.employeeId === 'string', 'Canonical employee ID remains a string.');
check(principal.employeeIdExact === '001306', 'Exact employee ID preserves leading zeros.');
check(typeof principal.employeeIdExact === 'string', 'Exact employee ID remains a string.');
check(principal.accessEndsAt.millis === Date.parse('2026-09-01T00:00:00+03:00'), 'Riyadh end date is stored as an exclusive next-midnight boundary.');

const managerDocuments: Record<string, Record<string, unknown>> = {
  '000045': { employeeId: '000045', employeeIdNormalized: '45', lineManagerId: '000007' },
};
const fakeDb = {
  collection: () => ({
    doc: (id: string) => ({
      get: async () => ({ exists: Boolean(managerDocuments[id]), id, data: () => managerDocuments[id] }),
    }),
    where: (field: string, _operator: string, value: string) => ({
      limit: () => ({
        get: async () => {
          const rows = Object.entries(managerDocuments)
            .filter(([, data]) => data[field] === value)
            .map(([id, data]) => ({ id, data: () => data }));
          return { size: rows.length, docs: rows };
        },
      }),
    }),
  }),
};

const scope = await buildEmployeeScope({
  db: fakeDb,
  employeeDocumentId: '001306',
  employee: {
    employeeId: '001306',
    employeeIdRaw: '001306',
    employeeIdNormalized: '1306',
    lineManagerEmployeeId: '000045',
  },
  canonicalEmployeeId,
});

check(scope.employeeId === '1306', 'Scope document uses the canonical employee key.');
check(scope.employeeIdExact === '001306', 'Scope metadata preserves the exact employee ID.');
check(scope.directManagerId === '45', 'Direct manager authorization key is canonical.');
check(scope.directManagerIdRaw === '000045', 'Direct manager reference preserves leading zeros.');
check(scope.secondLevelManagerId === '7', 'Second-level manager authorization key is canonical.');
check(scope.secondLevelManagerIdRaw === '000007', 'Second-level manager reference preserves leading zeros.');
check(scope.managerIds.every((value: unknown) => typeof value === 'string'), 'Every manager authorization reference remains a string.');
check(!managerDependencyChanged(
  { role: 'line_manager', employeeId: '45', lineManagerId: '7', fullName: 'Before' },
  { role: 'line_manager', employeeId: '45', lineManagerId: '7', fullName: 'After' },
  normalizedRole,
), 'Unrelated manager profile edits do not fan out report-scope queries.');
check(managerDependencyChanged(
  { role: 'line_manager', employeeId: '45', lineManagerId: '7' },
  { role: 'line_manager', employeeId: '45', lineManagerId: '8' },
  normalizedRole,
), 'Manager hierarchy changes refresh dependent report scopes.');

console.log(`Access principal smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
