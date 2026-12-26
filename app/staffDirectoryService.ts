import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';

export type StaffDirectoryRecord = {
  id: string;
  employeeId?: string;
  employeeName?: string;
  fullName?: string;
  employeeIdNormalized?: string;
  employeeIdRaw?: string;
  staffActive?: boolean;
  staffProfile?: Record<string, any>;
  staffDataSyncedAt?: any;
  updatedAt?: any;
};

const SEARCH_LIMIT = 25;
const SCHEDULING_PREVIEW_LIMIT = 500;

export function normalizeDirectoryRole(role: any) {
  return String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function canViewStaffDirectory(role: any) {
  return ['owner', 'operation', 'line_manager', 'supervisor', 'admin', 'management'].includes(normalizeDirectoryRole(role));
}

export function normalizeEmployeeDirectoryId(value: any) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\s+/g, '');
  if (/^\d+$/.test(compact)) {
    return compact.replace(/^0+/, '') || '0';
  }
  return compact.toUpperCase();
}

function searchToken(value: any) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function dedupe(records: StaffDirectoryRecord[]) {
  const map = new Map<string, StaffDirectoryRecord>();
  records.forEach((record) => {
    if (record?.id) map.set(record.id, record);
  });
  return Array.from(map.values()).slice(0, SEARCH_LIMIT);
}

function fromDoc(snap: any): StaffDirectoryRecord | null {
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  if (!data.staffProfile) return null;
  return {
    id: snap.id,
    employeeId: data.employeeId,
    employeeName: data.employeeName,
    fullName: data.fullName,
    employeeIdNormalized: data.employeeIdNormalized || snap.id,
    employeeIdRaw: data.employeeIdRaw || data.staffProfile?.employeeId || data.employeeId,
    staffActive: data.staffActive !== false,
    staffProfile: data.staffProfile || {},
    staffDataSyncedAt: data.staffDataSyncedAt,
    updatedAt: data.updatedAt,
  };
}

export async function searchStaffDirectory(input: string, maxResults = SEARCH_LIMIT) {
  const text = searchToken(input);
  if (text.length < 2) return [];

  const rows: StaffDirectoryRecord[] = [];
  const id = normalizeEmployeeDirectoryId(input);
  if (id) {
    const exact = fromDoc(await getDoc(doc(db, 'employeeStaffDirectory', id)));
    if (exact) rows.push(exact);
  }

  const token = text.split(' ')[0];
  if (token.length >= 2) {
    const snap = await getDocs(query(collection(db, 'employeeStaffDirectory'), where('staffSearchTokens', 'array-contains', token), limit(Math.max(maxResults, SEARCH_LIMIT))));
    snap.docs.forEach((item) => {
      const record = fromDoc(item);
      if (record) rows.push(record);
    });
  }

  return dedupe(rows).slice(0, maxResults);
}

export async function loadStaffDirectoryForSchedulingPreview(maxResults = SCHEDULING_PREVIEW_LIMIT) {
  const cappedLimit = Math.max(1, Math.min(maxResults, SCHEDULING_PREVIEW_LIMIT));
  const snap = await getDocs(query(collection(db, 'employeeStaffDirectory'), where('staffActive', '==', true), limit(cappedLimit)));
  const rows: StaffDirectoryRecord[] = [];

  snap.docs.forEach((item) => {
    const record = fromDoc(item);
    if (record) rows.push(record);
  });

  return rows;
}

export function staffDisplayName(record: StaffDirectoryRecord) {
  return String(record.staffProfile?.displayName || record.fullName || record.employeeName || record.staffProfile?.staffName || record.staffProfile?.emailDisplayName || 'Unnamed staff');
}

export function staffDisplayId(record: StaffDirectoryRecord) {
  return String(record.staffProfile?.employeeId || record.employeeId || record.employeeIdRaw || record.employeeIdNormalized || record.id || '');
}
