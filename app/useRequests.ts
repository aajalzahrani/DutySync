// app/useRequests.ts
import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';

export type RequestStatus = 'Pending' | 'Approved' | 'Rejected';
export type RequestType = 'Off' | 'Annual' | 'Eid Al-Fitr' | 'Eid Al-Adha';
export type Role = 'employee' | 'supervisor' | 'manager';

export interface RequestItem {
  id: string;
  type: RequestType;
  from: string;
  to: string;
  totalDays: number;
  status: RequestStatus;
  employeeId?: string;
  employeeName?: string;
  updatedAt?: any;
  createdAt?: any;
  role?: Role;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateObject(date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

function normalizeDateValue(value: any): string {
  if (!value) return '';

  if (typeof value === 'string') {
    return value.trim();
  }

  if (value?.toDate && typeof value.toDate === 'function') {
    return formatDateObject(value.toDate());
  }

  if (
    typeof value === 'object' &&
    typeof value.seconds === 'number'
  ) {
    return formatDateObject(new Date(value.seconds * 1000));
  }

  return String(value);
}

function normalizeTotalDays(value: any, from: string, to: string): number {
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  const fromDate = new Date(from);
  const toDate = new Date(to);

  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return 0;
  }

  const diffMs = toDate.getTime() - fromDate.getTime();
  if (diffMs < 0) return 0;

  return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

function normalizeStatus(value: any): RequestStatus {
  if (value === 'Approved') return 'Approved';
  if (value === 'Rejected') return 'Rejected';
  return 'Pending';
}

function normalizeType(value: any): RequestType {
  if (value === 'Annual') return 'Annual';
  if (value === 'Eid Al-Fitr') return 'Eid Al-Fitr';
  if (value === 'Eid Al-Adha') return 'Eid Al-Adha';
  return 'Off';
}

export function useUserRequests(
  employeeId: string,
  role: Role = 'employee'
) {
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!employeeId && role === 'employee') {
      setRequests([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const requestsQuery =
      role === 'employee'
        ? query(
            collection(db, 'requests'),
            where('employeeId', '==', employeeId),
            orderBy('createdAt', 'desc'),
            limit(100)
          )
        : query(collection(db, 'requests'), orderBy('createdAt', 'desc'), limit(200));

    const unsubscribe = onSnapshot(
      requestsQuery,
      snapshot => {
        const normalizedRequests: RequestItem[] = snapshot.docs.map(docSnap => {
          const raw = docSnap.data() as any;

          const from = normalizeDateValue(raw.from);
          const to = normalizeDateValue(raw.to);

          return {
            id: docSnap.id,
            type: normalizeType(raw.type),
            from,
            to,
            totalDays: normalizeTotalDays(raw.totalDays, from, to),
            status: normalizeStatus(raw.status),
            employeeId: raw.employeeId ? String(raw.employeeId) : '',
            employeeName: raw.employeeName ? String(raw.employeeName) : '',
            updatedAt: raw.updatedAt || null,
            createdAt: raw.createdAt || null,
            role:
              raw.role === 'supervisor' || raw.role === 'manager'
                ? raw.role
                : 'employee',
          };
        });

        setRequests(normalizedRequests);
        setLoading(false);
      },
      error => {
        console.log('Requests snapshot error:', error);
        setRequests([]);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [employeeId, role]);

  const newUpdates = useMemo(() => {
    return requests.filter(
      req => req.status === 'Approved' || req.status === 'Rejected'
    ).length;
  }, [requests]);

  return {
    requests,
    loading,
    newUpdates,
  };
}