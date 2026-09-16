'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = process.argv[2] || path.resolve(__dirname, '..');
const useEmployeesPath = path.join(root, 'app', 'useEmployees.ts');
const managerScopePath = path.join(root, 'app', 'managerScope.ts');
const managerScopeCorePath = path.join(root, 'app', 'managerScopeCore.ts');

const useEmployees = fs.readFileSync(useEmployeesPath, 'utf8').replace(/\r\n/g, '\n');
const managerScope = fs.readFileSync(managerScopePath, 'utf8').replace(/\r\n/g, '\n');
const managerScopeCore = fs.readFileSync(managerScopeCorePath, 'utf8').replace(/\r\n/g, '\n');

let assertions = 0;
function check(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
}
function equal(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  assertions += 1;
}

function between(source, start, end) {
  const i = source.indexOf(start);
  if (i < 0) throw new Error(`missing start anchor: ${start}`);
  const j = source.indexOf(end, i + start.length);
  if (j < 0) throw new Error(`missing end anchor: ${end}`);
  return source.slice(i, j);
}

const oneTime = between(useEmployees, 'export async function loadEmployeesOnce', 'export async function loadScheduleLookupEmployeesOnce');
const listener = between(useEmployees, 'export function useEmployees', 'export async function addEmployee');
const scheduleLookup = between(useEmployees, 'export async function loadScheduleLookupEmployeesOnce', 'export function useEmployees');

check(oneTime.includes("collection(db, 'employeeDirectory')"), 'one-time employee selector reads employeeDirectory');
check(!oneTime.includes("collection(db, 'employees')"), 'one-time employee selector no longer reads employees');
check(listener.includes("collection(db, 'employeeDirectory')"), 'employee listener reads employeeDirectory');
check(!listener.includes("collection(db, 'employees')"), 'employee listener no longer reads employees');
check(scheduleLookup.includes('loadEmployeesOnce(true, safeEmployeeLimit)'), 'schedule lookup reuses the migrated safe-directory loader');
check(!scheduleLookup.includes("collection(db, 'employees')"), 'schedule lookup has no direct employees collection read');
equal((useEmployees.match(/onSnapshot\s*\(/g) || []).length, 1, 'listener count remains exactly one');
check(!/setInterval\s*\(|AppState\.addEventListener/.test(useEmployees), 'employee directory migration adds no polling or AppState refresh');

check(managerScope.includes("httpsCallable(cloudFunctions, 'readEmployeeDirectory')"), 'manager scope uses the existing server-authoritative read callable');
check(managerScope.includes("action: 'manager_scope'"), 'manager scope requests the dedicated server-authoritative manager_scope action');
check(!managerScope.includes('employeeAccessScopes'), 'manager scope no longer reads employeeAccessScopes directly from the client');
check(!managerScope.includes("collection(db, 'employees')"), 'manager scope has no direct employees collection read');
equal((managerScope.match(/getDocs\s*\(/g) || []).length, 0, 'manager scope performs zero direct Firestore queries after server-boundary migration');
check(!/onSnapshot|setInterval|setTimeout|AppState|addDoc|setDoc|updateDoc|deleteDoc|writeBatch/.test(managerScope), 'manager scope adds no listener polling or write API');

check(managerScopeCore.includes('resolveManagedEmployeeIdsFromProjection'), 'projected manager-scope resolver exists');
check(managerScopeCore.includes('createProjectedManagedEmployeeScopeCoordinator'), 'projected manager-scope cache coordinator exists');
check(managerScopeCore.includes('raw.isActive === true'), 'projected manager scope fail-closes inactive or unbackfilled scope rows');
check(managerScopeCore.includes('employee.managerIds.includes(id)'), 'projected resolver defensively verifies manager membership');
check(managerScopeCore.includes('export async function resolveManagedEmployeeIds('), 'legacy tested manager-scope resolver remains available');
check(managerScopeCore.includes('export function createManagedEmployeeScopeCoordinator('), 'legacy tested manager-scope coordinator remains available');

console.log(`P0-B Wave B1 client directory migration smoke passed: ${assertions} assertions.`);
