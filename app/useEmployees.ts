// app/useEmployees.ts
import { useEffect, useState, useMemo } from 'react';
import {
  collection, onSnapshot, query, where,
  addDoc, updateDoc, deleteDoc, doc, Timestamp,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { UserRole } from './theme';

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
  lineManagerName?: string;
}

export function useEmployees(activeOnly = true) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = activeOnly
      ? query(collection(db, 'employees'), where('isActive', '==', true))
      : query(collection(db, 'employees'));

    const unsub = onSnapshot(q, snap => {
      setEmployees(
        snap.docs
          .map(d => ({ id: d.id, ...d.data() } as Employee))
          .sort((a, b) => String(a.fullName || a.employeeName || '').localeCompare(String(b.fullName || b.employeeName || ''), 'en'))
      );
      setLoading(false);
    }, () => setLoading(false));

    return () => unsub();
  }, [activeOnly]);

  return { employees, loading };
}

export async function addEmployee(data: Omit<Employee, 'id'> & { password?: string }) {
  await addDoc(collection(db, 'employees'), {
    ...data,
    fullNameKey: String(data.fullName || data.employeeName || '').trim().toLowerCase(),
    employeeName: data.employeeName || data.fullName,
    lineManagerId: data.lineManagerId || data.lineManagerEmployeeId || '',
    createdAt: Timestamp.now(),
  });
}

export async function updateEmployee(id: string, data: Partial<Employee>) {
  const fullName = data.fullName || data.employeeName;
  await updateDoc(doc(db, 'employees', id), {
    ...data,
    ...(fullName ? { fullNameKey: String(fullName).trim().toLowerCase(), employeeName: fullName } : {}),
    ...(data.lineManagerEmployeeId ? { lineManagerId: data.lineManagerEmployeeId } : {}),
    updatedAt: Timestamp.now(),
  });
}

export async function deactivateEmployee(id: string) {
  await updateDoc(doc(db, 'employees', id), {
    isActive: false,
    updatedAt: Timestamp.now(),
  });
}

export async function deleteEmployeePermanently(id: string) {
  await deleteDoc(doc(db, 'employees', id));
}

export function useEmployeeSearch(
  employees: Employee[],
  searchQuery: string,
  excludeId?: string,
) {
  return useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter(e => {
      if (excludeId && e.employeeId === excludeId) return false;
      if (!q) return true;
      return (
        String(e.fullName || e.employeeName || '').toLowerCase().includes(q) ||
        String(e.employeeId || '').toLowerCase().includes(q) ||
        String(e.email || '').toLowerCase().includes(q) ||
        String(e.department || '').toLowerCase().includes(q) ||
        String(e.lineManagerName || '').toLowerCase().includes(q)
      );
    });
  }, [employees, searchQuery, excludeId]);
}
