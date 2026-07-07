import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from './firebaseConfig';

type EmployeeScopeRow = {
  id: string;
  employeeId: string;
  lineManagerId: string;
  lineManagerEmployeeId: string;
};

function managerKey(user: any) {
  return String(user?.employeeId || user?.id || '').trim();
}

function normalizeEmployee(id: string, raw: any): EmployeeScopeRow {
  return {
    id,
    employeeId: String(raw?.employeeId || id || '').trim(),
    lineManagerId: String(raw?.lineManagerId || '').trim(),
    lineManagerEmployeeId: String(raw?.lineManagerEmployeeId || raw?.lineManager || '').trim(),
  };
}

function reportsTo(employee: EmployeeScopeRow, managerId: string) {
  return Boolean(managerId) && (employee.lineManagerId === managerId || employee.lineManagerEmployeeId === managerId);
}

export async function loadManagedEmployeeIds(user: any, includeSelf = true) {
  const id = managerKey(user);
  if (!id) return [];

  const snap = await getDocs(query(collection(db, 'employees'), where('isActive', '==', true), limit(700)));
  const employees = snap.docs.map((d) => normalizeEmployee(d.id, d.data()));
  const direct = employees.filter((employee) => reportsTo(employee, id));
  const directIds = new Set(direct.map((employee) => employee.employeeId || employee.id).filter(Boolean));
  const secondLevel = employees.filter((employee) => {
    const managerId = employee.lineManagerEmployeeId || employee.lineManagerId;
    return directIds.has(managerId);
  });

  const allowed = new Set<string>();
  if (includeSelf) allowed.add(id);
  direct.forEach((employee) => allowed.add(employee.employeeId || employee.id));
  secondLevel.forEach((employee) => allowed.add(employee.employeeId || employee.id));
  return Array.from(allowed).filter(Boolean);
}

export function chunkIds(ids: string[], size = 30) {
  const clean = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < clean.length; i += size) chunks.push(clean.slice(i, i + size));
  return chunks;
}
