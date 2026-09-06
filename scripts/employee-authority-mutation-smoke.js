"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("../functions/employeeIdentity");
const { normalizeRole } = require("../functions/roles");
const { createEmployeeAuthorityMutationHandler, sanitizeProfileFields } = require("../functions/employeeAuthorityMutation");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function snapshot(id, data) {
  return { id, exists: Boolean(data), data: () => data || undefined };
}

function createDb(initial) {
  const records = new Map(Object.entries(initial));
  const reference = (id) => ({
    id,
    async get() { return snapshot(id, records.get(id)); },
    async set(data, options) { records.set(id, options?.merge ? { ...(records.get(id) || {}), ...data } : data); },
  });
  return {
    records,
    collection(name) {
      assert.equal(name, "employees");
      return {
        doc: reference,
        where(field, operator, value) {
          assert.equal(field, "authUid"); assert.equal(operator, "==");
          return { limit() { return { async get() {
            const docs = [...records.entries()].filter(([, data]) => data.authUid === value).map(([id, data]) => snapshot(id, data));
            return { size: docs.length, docs };
          } }; } };
        },
      };
    },
    async runTransaction(callback) {
      const pending = [];
      await callback({
        get: async (ref) => snapshot(ref.id, records.get(ref.id)),
        set: (ref, data, options) => pending.push(() => records.set(ref.id, options?.merge ? { ...(records.get(ref.id) || {}), ...data } : data)),
      });
      pending.forEach((apply) => apply());
    },
  };
}

const timestamp = { __serverTimestamp: true };
const admin = { firestore: { FieldValue: { serverTimestamp: () => timestamp } } };
let assertions = 0;
async function rejectsCode(promise, code, message) {
  await assert.rejects(promise, (error) => error?.code === code, message);
  assertions += 1;
}

async function main() {
  assert.throws(() => sanitizeProfileFields({ authUid: "forged" }, { canonicalEmployeeId, normalizeRole, HttpsError }), /Unsupported employee field/);
  assertions += 1;
  const normalized = sanitizeProfileFields({ employeeId: "001306", employeeIdNormalized: "001306", lineManagerEmployeeId: "0007", role: "employee", fullName: " Test " }, { canonicalEmployeeId, normalizeRole, HttpsError });
  assert.equal(normalized.employeeId, "1306");
  assert.equal(normalized.employeeIdNormalized, "1306");
  assert.equal(normalized.lineManagerEmployeeId, "7");
  assertions += 3;

  const db = createDb({
    primary: { authUid: "uid-primary", employeeId: "7838", role: "owner", isActive: true, accessApproved: true },
    owner2: { authUid: "uid-owner2", employeeId: "9000", role: "owner", isActive: true, accessApproved: true },
    operation: { authUid: "uid-operation", employeeId: "8000", role: "operation", isActive: true, accessApproved: true },
    employee: { authUid: "uid-employee", employeeId: "1001", role: "employee", isActive: true, accessApproved: true, email: "employee@example.test" },
    inactiveOwner: { authUid: "uid-inactive", employeeId: "7000", role: "owner", isActive: false, accessApproved: true },
  });
  const handler = createEmployeeAuthorityMutationHandler({ admin, db, canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh, HttpsError });

  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { fullName: "Changed" } }] }, {}), "unauthenticated", "missing auth must fail");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { fullName: "Changed" } }] }, { auth: { uid: "uid-employee" } }), "permission-denied", "employee role cannot call authority endpoint");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { fullName: "Changed" } }] }, { auth: { uid: "uid-inactive" } }), "permission-denied", "inactive owner cannot call authority endpoint");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { role: "supervisor" } }] }, { auth: { uid: "uid-operation" } }), "permission-denied", "operation cannot change employee role");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "primary", create: false, fields: { fullName: "Changed" } }] }, { auth: { uid: "uid-owner2" } }), "permission-denied", "non-primary owner cannot modify primary owner");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { role: "owner" } }] }, { auth: { uid: "uid-owner2" } }), "permission-denied", "non-primary owner cannot grant protected role");
  await rejectsCode(handler({ action: "upsert_records", records: [{ documentId: "new-owner", create: true, fields: { employeeId: "3003", employeeIdNormalized: "3003", role: "owner", fullName: "New" } }] }, { auth: { uid: "uid-operation" } }), "permission-denied", "operation cannot create owner");

  await handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { fullName: "Updated", employeeName: "Updated", role: "employee" } }] }, { auth: { uid: "uid-operation" } });
  assert.equal(db.records.get("employee").fullName, "Updated");
  assert.equal(db.records.get("employee").updatedBy, "8000");
  assert.equal(db.records.get("employee").updatedByAuthUid, "uid-operation");
  assert.deepEqual(db.records.get("employee").updatedAt, timestamp);
  assertions += 4;

  await handler({ action: "upsert_records", records: [{ documentId: "employee", create: false, fields: { role: "supervisor" } }] }, { auth: { uid: "uid-primary" } });
  assert.equal(db.records.get("employee").role, "supervisor");
  assertions += 1;

  const root = path.resolve(__dirname, "..");
  const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");
  const screen = fs.readFileSync(path.join(root, "app", "EmployeeManagementScreen.tsx"), "utf8");
  const hook = fs.readFileSync(path.join(root, "app", "useEmployees.ts"), "utf8");
  const clientService = fs.readFileSync(path.join(root, "app", "employeeAuthorityService.ts"), "utf8");
  const index = fs.readFileSync(path.join(root, "functions", "index.js"), "utf8");
  assert.match(rules, /collectionId != 'employees'/);
  assert.match(rules, /collectionId != 'employeeAccessPrincipals'/);
  assert.match(rules, /collectionId != 'employeeAccessScopes'/);
  assert.match(rules, /collectionId != 'shiftEventOperationalLocks'/);
  assert.doesNotMatch(screen, /from '\.\/viewAs\/guardedFirestore'/);
  assert.doesNotMatch(hook, /from '\.\/viewAs\/guardedFirestore'/);
  assert.match(clientService, /EMPLOYEE_AUTHORITY_RECORD_LIMIT = 250/);
  assert.match(clientService, /records\.slice\(index, index \+ EMPLOYEE_AUTHORITY_RECORD_LIMIT\)/);
  assert.match(index, /exports\.mutateEmployeeDirectory/);
  assertions += 9;

  console.log(`P0-A employee authority mutation smoke passed: ${assertions} assertions.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
