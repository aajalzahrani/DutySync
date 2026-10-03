import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { canViewStaffDirectory } from './staffDirectoryService';

export type OrienteeDirectoryRecord = {
  id: string;
  displayName?: string;
  orienteeId?: string;
  gender?: string;
  level?: string;
  phoneNumber?: string;
  kfmcEmail?: string;
  startDate?: string;
  finishDate?: string;
  orienteeActive?: boolean;
  assignedEducatorEmployeeId?: string;
  assignedEducatorName?: string;
  assignedEducatorAssignedAtMs?: number;
  syncedAt?: any;
  orienteeProfile?: Record<string, any>;
  updatedAt?: any;
};

const SEARCH_LIMIT = 25;

function searchToken(value: any) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeOrienteeId(value: any) {
  return String(value || '').trim();
}

function fromDoc(snap: any): OrienteeDirectoryRecord | null {
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  const profile = data.orienteeProfile || {};
  return {
    id: snap.id,
    displayName: data.displayName || profile.displayName || profile.emailDisplayName || '',
    orienteeId: data.orienteeId || profile.orienteeId || snap.id,
    gender: data.gender || profile.gender || '',
    level: data.level || profile.level || '',
    phoneNumber: data.phoneNumber || profile.phoneNumber || '',
    kfmcEmail: data.kfmcEmail || profile.kfmcEmail || profile.email || '',
    startDate: data.startDate || profile.startDate || '',
    finishDate: data.finishDate || profile.finishDate || '',
    orienteeActive: data.orienteeActive !== false,
    assignedEducatorEmployeeId: String(data.assignedEducatorEmployeeId || ''),
    assignedEducatorName: String(data.assignedEducatorName || ''),
    assignedEducatorAssignedAtMs: Number(data.assignedEducatorAssignedAtMs || 0),
    syncedAt: data.syncedAt || data.updatedAt,
    orienteeProfile: profile,
    updatedAt: data.updatedAt,
  };
}

function dedupe(records: OrienteeDirectoryRecord[]) {
  const map = new Map<string, OrienteeDirectoryRecord>();
  records.forEach((record) => {
    if (record?.id) map.set(record.id, record);
  });
  return Array.from(map.values()).slice(0, SEARCH_LIMIT);
}

export const canViewOrienteeDirectory = canViewStaffDirectory;

export async function searchOrienteeDirectory(input: string, maxResults = SEARCH_LIMIT) {
  const text = searchToken(input);
  if (text.length < 2) return [];

  const rows: OrienteeDirectoryRecord[] = [];
  const id = normalizeOrienteeId(input);
  if (id) {
    const exact = fromDoc(await getDoc(doc(db, 'orienteeDirectory', id)));
    if (exact) rows.push(exact);
  }

  const token = text.split(' ')[0];
  if (token.length >= 2) {
    const snap = await getDocs(query(collection(db, 'orienteeDirectory'), where('searchTokens', 'array-contains', token), limit(Math.max(maxResults, SEARCH_LIMIT))));
    snap.docs.forEach((item) => {
      const record = fromDoc(item);
      if (record) rows.push(record);
    });
  }

  return dedupe(rows).slice(0, maxResults);
}

export function orienteeDisplayName(record: OrienteeDirectoryRecord) {
  return String(record.displayName || record.orienteeProfile?.displayName || record.orienteeProfile?.emailDisplayName || 'Unnamed orientee');
}

export function orienteeDisplayId(record: OrienteeDirectoryRecord) {
  return String(record.orienteeId || record.orienteeProfile?.orienteeId || record.id || '');
}
