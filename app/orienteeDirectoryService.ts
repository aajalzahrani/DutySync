import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { cloudFunctions, db } from './firebaseConfig';
import { canViewStaffDirectory } from './staffDirectoryService';
import { httpsCallable } from './viewAs/guardedFunctions';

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
  profileAuthority?: string;
  profileAuthorityVersion?: number;
  profileRevision?: number;
  profileUpdatedAtMs?: number;
  syncedAt?: any;
  orienteeProfile?: Record<string, any>;
  updatedAt?: any;
};

export type OrienteeProfileInput = {
  displayName: string;
  gender: 'Male' | 'Female';
  level: 'Beginner' | 'Intermediate' | 'Advance';
  phoneNumber: string;
  kfmcEmail: string;
  startDate: string;
  finishDate: string;
};

export type CreateOrienteeProfileInput = OrienteeProfileInput & {
  orienteeId: string;
  assignedEducatorEmployeeId?: string;
};

export type UpdateOrienteeProfileInput = OrienteeProfileInput & {
  directoryId: string;
  expectedRevision: number;
};

export type OrienteeDirectoryManageAccess = {
  canManageProfile: boolean;
  canAssignEducator: boolean;
  reason: string;
};

const SEARCH_LIMIT = 25;
const API_NAME = 'educatorHubApi';

function searchToken(value: any) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeOrienteeId(value: any) {
  return String(value || '').trim();
}

function fromData(id: string, data: any): OrienteeDirectoryRecord {
  const profile = data?.orienteeProfile || {};
  return {
    id,
    displayName: data?.displayName || profile.displayName || profile.emailDisplayName || '',
    orienteeId: data?.orienteeId || profile.orienteeId || id,
    gender: data?.gender || profile.gender || '',
    level: data?.level || profile.level || '',
    phoneNumber: data?.phoneNumber || profile.phoneNumber || '',
    kfmcEmail: data?.kfmcEmail || profile.kfmcEmail || profile.email || '',
    startDate: data?.startDate || profile.startDate || '',
    finishDate: data?.finishDate || profile.finishDate || '',
    orienteeActive: data?.orienteeActive !== false,
    assignedEducatorEmployeeId: String(data?.assignedEducatorEmployeeId || ''),
    assignedEducatorName: String(data?.assignedEducatorName || ''),
    assignedEducatorAssignedAtMs: Number(data?.assignedEducatorAssignedAtMs || 0),
    profileAuthority: String(data?.profileAuthority || ''),
    profileAuthorityVersion: Number(data?.profileAuthorityVersion || 0),
    profileRevision: Number(data?.profileRevision || 0),
    profileUpdatedAtMs: Number(data?.profileUpdatedAtMs || 0),
    syncedAt: data?.syncedAt || data?.updatedAt,
    orienteeProfile: profile,
    updatedAt: data?.updatedAt,
  };
}

function fromDoc(snap: any): OrienteeDirectoryRecord | null {
  if (!snap.exists()) return null;
  return fromData(snap.id, snap.data() || {});
}

function fromCallableOrientee(value: any): OrienteeDirectoryRecord {
  const directoryId = String(value?.directoryId || value?.id || value?.orienteeId || '').trim();
  return fromData(directoryId, value || {});
}

function dedupe(records: OrienteeDirectoryRecord[]) {
  const map = new Map<string, OrienteeDirectoryRecord>();
  records.forEach((record) => {
    if (record?.id) map.set(record.id, record);
  });
  return Array.from(map.values()).slice(0, SEARCH_LIMIT);
}

async function callOrienteeDirectory<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const callable = httpsCallable(cloudFunctions, API_NAME);
  const result: any = await callable({ action, ...payload });
  return result?.data as T;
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

export async function loadOrienteeDirectoryManageAccess() {
  return callOrienteeDirectory<OrienteeDirectoryManageAccess>('orientee_directory_access');
}

export async function createOrienteeDirectoryProfile(input: CreateOrienteeProfileInput) {
  const result = await callOrienteeDirectory<{ ok: true; orientee: any }>('orientee_directory_create', input as any);
  return {
    ...result,
    orientee: fromCallableOrientee(result.orientee),
  };
}

export async function updateOrienteeDirectoryProfile(input: UpdateOrienteeProfileInput) {
  const result = await callOrienteeDirectory<{ ok: true; orientee: any }>('orientee_directory_update', input as any);
  return {
    ...result,
    orientee: fromCallableOrientee(result.orientee),
  };
}

export function orienteeDisplayName(record: OrienteeDirectoryRecord) {
  return String(record.displayName || record.orienteeProfile?.displayName || record.orienteeProfile?.emailDisplayName || 'Unnamed orientee');
}

export function orienteeDisplayId(record: OrienteeDirectoryRecord) {
  return String(record.orienteeId || record.orienteeProfile?.orienteeId || record.id || '');
}
