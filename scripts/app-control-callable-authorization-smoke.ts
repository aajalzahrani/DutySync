import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const requireFromScript = createRequire(__filename);
const backend = requireFromScript(path.resolve(__dirname, '..', 'functions', 'appControl.js'));
let assertions = 0;

class HttpsError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

type Employee = { id: string; role: string; active?: boolean };

function fakeDb(employeesByUid: Record<string, Employee>) {
  const emptyQuery = { docs: [] as any[], empty: true, size: 0 };
  return {
    collection(name: string) {
      if (name === 'employees') {
        let uid = '';
        return {
          where(_field: string, _operator: string, value: string) { uid = value; return this; },
          limit() { return this; },
          async get() {
            const employee = employeesByUid[uid];
            if (!employee) return emptyQuery;
            const document = { id: employee.id, data: () => employee };
            return { docs: [document], empty: false, size: 1 };
          },
        };
      }
      const query: any = {
        orderBy() { return query; },
        limit() { return query; },
        async get() { return emptyQuery; },
        doc(id = 'generated') {
          return {
            id,
            async get() { return { id, exists: false, data: () => null }; },
          };
        },
      };
      return query;
    },
  };
}

const handlers = backend.createAppControlHandlers({
  functions: { https: { HttpsError } },
  admin: { firestore: { FieldValue: { serverTimestamp: () => 'server-time' } } },
  db: fakeDb({
    owner: { id: 'OWNER-1', role: 'owner' },
    operation: { id: 'OP-1', role: 'operation' },
    manager: { id: 'LM-1', role: 'line_manager' },
    disabledOwner: { id: 'OWNER-2', role: 'owner', active: false },
  }),
  normalizeRole: (role: unknown) => String(role || '').trim().toLowerCase(),
  evaluateEmployeeAccess: (employee: Employee) => ({ allowed: employee.active !== false }),
  todayIsoRiyadh: () => '2026-08-03',
});

async function denied(context: any, code: string) {
  await assert.rejects(() => handlers.load({}, context), (error: any) => error?.code === code);
  assertions += 1;
}

async function main() {
  await denied({}, 'unauthenticated');
  await denied({ auth: { uid: 'operation', token: { role: 'owner' } } }, 'permission-denied');
  await denied({ auth: { uid: 'manager', token: { role: 'owner' } } }, 'permission-denied');
  await denied({ auth: { uid: 'disabledOwner', token: { role: 'owner' } } }, 'permission-denied');
  const result = await handlers.load({}, { auth: { uid: 'owner', token: { role: 'employee' } } });
  check(result.ok === true, 'Verified active Owner is authorized from the employee record.');
  check(result.actor.employeeId === 'OWNER-1', 'Callable actor comes from authenticated employee data.');
  check(result.runtime === null && result.history.length === 0, 'Empty backend state resolves without hanging.');
  console.log(`App Control callable authorization smoke passed: ${assertions} assertions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
