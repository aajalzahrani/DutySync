import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
// app/useEmployees.ts
import { useEffect, useState, useMemo } from 'react';
import {
  collection, getDocs, limit, onSnapshot, query, where,
  doc,
  getDoc,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { UserRole } from './theme';
import { getCurrentRosterUploadKeys, loadCurrentRosterUploads } from './currentRosterUploads';
import { getPeriodForDate } from './usePeriodCalculation';
import { normalizeManagerReferenceFieldsForStorage } from './managerScopeCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { deleteEmployeeAuthorityRecord, upsertEmployeeAuthorityRecords } from './employeeAuthorityService';

export interface Employee {
  id: string;
  employeeId: string;
  fullName: string;
  employeeName?: string;
  fullNameKey?: string;
  role: UserRole;
  email?: string;
  department?: string;
  phone?: string;
  isActive: boolean;
  lineManagerEmployeeId?: string;
  lineManagerId?: string;
  lineManager?: string;
  lineManagerName?: string;
}

type RosterEmployeeCandidate = {
  id?: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  fullName?: string;
  department?: string;
  rosterType?: string;
};

function sortEmployees(rows: Employee[]) {
  return [...rows].sort((a, b) =>
    String(a.fullName || a.employeeName || '').localeCompare(String(b.fullName || b.employeeName || ''), 'en')
  );
}

function normalizeEmployeeSearchId(value: any) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.replace(/^0+/, '') || digits;
}

function normalizeEmployeeName(value: any) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function mergeEmployeeCandidates(rows: Array<Partial<Employee>>) {
  const byKey = new Map<string, Employee>();

  rows.forEach((row, index) => {
    const employeeId = String(row.employeeId || '').trim();
    const normalizedId = normalizeEmployeeSearchId(employeeId);
    const fullName = String(row.fullName || row.employeeName || '').trim();
    const nameKey = normalizeEmployeeName(fullName);
    const dedupeKey = normalizedId ? `id:${normalizedId}` : (nameKey ? `name:${nameKey}` : `row:${index}`);
    const existing = byKey.get(dedupeKey);
    const candidate: Employee = {
      id: String(row.id || normalizedId || nameKey || `candidate_${index}`),
      employeeId,
      fullName,
      employeeName: String(row.employeeName || fullName || '').trim(),
      fullNameKey: nameKey,
      role: (row.role as UserRole) || 'employee',
      email: row.email,
      department: row.department,
      phone: row.phone,
      isActive: typeof row.isActive === 'boolean' ? row.isActive : true,
      lineManagerEmployeeId: row.lineManagerEmployeeId,
      lineManagerId: row.lineManagerId,
      lineManagerName: row.lineManagerName,
    };

    if (!existing) {
      byKey.set(dedupeKey, candidate);
      return;
    }

    byKey.set(dedupeKey, {
      ...existing,
      ...candidate,
      id: existing.id || candidate.id,
      employeeId: existing.employeeId || candidate.employeeId,
      fullName: existing.fullName || candidate.fullName,
      employeeName: existing.employeeName || candidate.employeeName,
      department: existing.department || candidate.department,
      email: existing.email || candidate.email,
      isActive: existing.isActive || candidate.isActive,
    });
  });

  return sortEmployees(Array.from(byKey.values()));
}

export async function loadEmployeesOnce(activeOnly = true, maxResults = 500) {
  const performance = startPerformancePhase('employees', 'one-time-load');
  const safeLimit = Math.min(Math.max(Number(maxResults) || 500, 1), 500);
  const q = activeOnly
    ? query(collection(db, 'employeeDirectory'), where('isActive', '==', true), limit(safeLimit))
    : query(collection(db, 'employeeDirectory'), limit(safeLimit));
  try {
    const snap = await getDocs(q);
    const rows = sortEmployees(snap.docs.map(d => ({ id: d.id, ...d.data() } as Employee)));
    performance.success({ rows: rows.length });
    return rows;
  } catch (error) {
    performance.failure(error);
    throw error;
  }
}

export async function loadScheduleLookupEmployeesOnce(maxEmployeeResults = 500, maxRosterResultsPerYear = 1200) {
  const safeEmployeeLimit = Math.min(Math.max(Number(maxEmployeeResults) || 500, 1), 500);
  const safeRosterLimit = Math.min(Math.max(Number(maxRosterResultsPerYear) || 1200, 200), 2000);
  const employeePromise = loadEmployeesOnce(true, safeEmployeeLimit).catch(() => [] as Employee[]);
  const reads = await openScheduleReadForCurrentMode(db);
  const currentUploads = await loadCurrentRosterUploads(new Date(), false, reads);
  const currentUploadKeys = getCurrentRosterUploadKeys(currentUploads);
  const today = new Date();
  const currentPeriod = getPeriodForDate(today);
  const nextPeriod = getPeriodForDate(new Date(currentPeriod.endDate.getTime() + 24 * 60 * 60 * 1000));
  const nextUploadDocs = await Promise.all(
    ['admin', 'cc', 'gc', 'ambulatory'].map((rosterType) =>
      reads.readDocument('rosterUploads', `${rosterType}_${nextPeriod.year}_p${nextPeriod.period}`),
    ),
  );
  const relevantUploadKeys = Array.from(new Set([
    ...currentUploadKeys,
    ...nextUploadDocs
      .filter((snap) => snap.exists())
      .map((snap) => String(snap.data()?.uploadKey || snap.id || '').trim())
      .filter(Boolean),
  ]));
  const rosterPromise = relevantUploadKeys.length
    ? reads.readQuery('employeeRosters', where('uploadKey', 'in', relevantUploadKeys), limit(safeRosterLimit))
    : Promise.resolve({ docs: [] } as any);

  const [employeeRows, rosterSnap] = await Promise.all([employeePromise, rosterPromise]);
  const rosterRows: Partial<Employee>[] = rosterSnap.docs.map((docSnap: any) => {
      const data = docSnap.data() as RosterEmployeeCandidate;
      const employeeId = String(data.employeeId || data.employeeIdNormalized || '').trim();
      const fullName = String(data.employeeName || data.fullName || '').trim();
      return {
        id: String(data.id || docSnap.id),
        employeeId,
        fullName,
        employeeName: fullName,
        department: data.department || String(data.rosterType || '').toUpperCase(),
        role: 'employee' as UserRole,
        isActive: true,
      };
    });

  return mergeEmployeeCandidates([...(employeeRows || []), ...rosterRows]);
}

export function useEmployees(activeOnly = true, localRows?: Employee[]) {
  const [employees, setEmployees] = useState<Employee[]>(() => localRows ? sortEmployees(localRows) : []);
  const [loading, setLoading] = useState(!localRows);

  useEffect(() => {
    if (localRows) {
      setEmployees(sortEmployees(localRows));
      setLoading(false);
      return undefined;
    }
    const q = activeOnly
      ? query(collection(db, 'employeeDirectory'), where('isActive', '==', true), limit(300))
      : query(collection(db, 'employeeDirectory'), limit(300));
    const performance = startPerformancePhase('employees', 'listener-initial');
    let initialSettled = false;

    const unsub = onSnapshot(q, snap => {
      setEmployees(sortEmployees(snap.docs.map(d => ({ id: d.id, ...d.data() } as Employee))));
      setLoading(false);
      if (!initialSettled) {
        initialSettled = true;
        performance.success({ rows: snap.size });
      }
    }, (error) => {
      setLoading(false);
      if (!initialSettled) {
        initialSettled = true;
        performance.failure(error);
      }
    });

    return () => unsub();
  }, [activeOnly, localRows]);

  return { employees, loading };
}

export async function addEmployee(data: Omit<Employee, 'id'> & { password?: string }) {
  const managerReferences = normalizeManagerReferenceFieldsForStorage(data);
  const documentId = doc(collection(db, 'employees')).id;
  const { password: _password, ...employeeData } = data;
  await upsertEmployeeAuthorityRecords([{ documentId, create: true, fields: {
    ...employeeData,
    ...managerReferences,
    fullNameKey: String(data.fullName || data.employeeName || '').trim().toLowerCase(),
    employeeName: data.employeeName || data.fullName,
    lineManagerId: String(data.lineManagerId || data.lineManagerEmployeeId || ''),
  } }]);
}

export async function updateEmployee(id: string, data: Partial<Employee>) {
  const fullName = data.fullName || data.employeeName;
  const managerReferences = normalizeManagerReferenceFieldsForStorage(data);
  await upsertEmployeeAuthorityRecords([{ documentId: id, create: false, fields: {
    ...data,
    ...managerReferences,
    ...(fullName ? { fullNameKey: String(fullName).trim().toLowerCase(), employeeName: fullName } : {}),
    ...(data.lineManagerEmployeeId ? { lineManagerId: String(data.lineManagerEmployeeId) } : {}),
  } }]);
}

export async function deactivateEmployee(id: string) {
  await upsertEmployeeAuthorityRecords([{ documentId: id, create: false, fields: {
    isActive: false,
  } }]);
}

export async function deleteEmployeePermanently(id: string) {
  await deleteEmployeeAuthorityRecord(id);
}

export function useEmployeeSearch(
  employees: Employee[],
  searchQuery: string,
  excludeId?: string,
) {
  return useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qId = normalizeEmployeeSearchId(searchQuery);
    return employees.filter(e => {
      if (excludeId && e.employeeId === excludeId) return false;
      if (!q) return true;
      const employeeIdText = String(e.employeeId || '').toLowerCase();
      const employeeIdNormalized = normalizeEmployeeSearchId(e.employeeId);
      return (
        String(e.fullName || e.employeeName || '').toLowerCase().includes(q) ||
        employeeIdText.includes(q) ||
        (!!qId && employeeIdNormalized.includes(qId)) ||
        String(e.email || '').toLowerCase().includes(q) ||
        String(e.department || '').toLowerCase().includes(q) ||
        String(e.lineManagerName || '').toLowerCase().includes(q)
      );
    });
  }, [employees, searchQuery, excludeId]);
}
