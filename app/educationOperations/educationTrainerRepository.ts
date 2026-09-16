import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';

import { db } from '../firebaseConfig';
import { setDoc } from '../viewAs/guardedFirestore';
import {
  educationOrienteeKeyForEntry,
  educationOrienteeManualDocId,
  getEducationTileMatchingShift,
  getRelevantEducationOrienteesForTile,
} from './educationTrainerDomain';
import { normalizeOrienteeAreaKey, normalizeOrienteeShiftKey } from '../orienteeUtils';
import type {
  OrienteeManualAssignment,
  SelectedCoverageTile,
} from '../dashboard/coverage/coverageTypes';

export async function readOrienteeManualAssignmentDocument<T = OrienteeManualAssignment>(documentId: string): Promise<T | null> {
  const normalizedDocumentId = String(documentId || '').trim();
  if (!normalizedDocumentId) return null;
  const reference = doc(db, 'orienteeManualAssignments', normalizedDocumentId);
  try {
    const cached = await getDocFromCache(reference);
    if (cached.exists()) return cached.data() as T;
  } catch {
    // Cache miss is expected on first access.
  }
  const snapshot = await getDoc(reference);
  return snapshot.exists() ? snapshot.data() as T : null;
}

export function manualAssignmentMayApplyToTile(
  item: OrienteeManualAssignment,
  tile: SelectedCoverageTile | null,
) {
  if (!tile || String(item.date || '') !== String(tile.date || '')) return false;
  const rawArea = String(tile.area || '').toLowerCase();
  const tileArea = normalizeOrienteeAreaKey(rawArea);
  if (rawArea === 'educator9d' || tileArea === 'education') return true;

  const storedKeyParts = String(item.orienteeKey || '').split('|');
  const assignmentArea = normalizeOrienteeAreaKey(item.targetArea || item.sourceArea || storedKeyParts[1]);
  if (!assignmentArea || assignmentArea !== tileArea) return false;
  const storedShift = normalizeOrienteeShiftKey(item.targetShift || storedKeyParts[2]);
  const assignmentShift = storedShift === 'current' ? getEducationTileMatchingShift(tile) : storedShift;
  return !!assignmentShift && assignmentShift === getEducationTileMatchingShift(tile);
}

export async function loadOrienteeManualAssignmentsForDate(
  date: string,
  tile: SelectedCoverageTile | null,
): Promise<OrienteeManualAssignment[]> {
  const q = query(collection(db, 'orienteeManualAssignments'), where('date', '==', date), limit(200));
  const snap = await getDocs(q);
  const assignments = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as any) } as OrienteeManualAssignment))
    .filter((item) => item.status !== 'inactive' && manualAssignmentMayApplyToTile(item, tile));

  if (!tile || snap.size < 200) return assignments;

  const existingIds = new Set(assignments.map((item) => String(item.id || '')));
  const expectedDocs = getRelevantEducationOrienteesForTile(tile)
    .map((entry) => {
      const orienteeKey = educationOrienteeKeyForEntry(entry, tile);
      return {
        orienteeKey,
        docId: educationOrienteeManualDocId(date, orienteeKey),
      };
    })
    .filter((item, index, all) => item.docId && all.findIndex((candidate) => candidate.docId === item.docId) === index)
    .filter((item) => !existingIds.has(item.docId));

  if (!expectedDocs.length) return assignments;

  const exactSnaps = await Promise.all(
    expectedDocs.map((item) => getDoc(doc(db, 'orienteeManualAssignments', item.docId))),
  );
  const merged = new Map(assignments.map((item) => [String(item.id || ''), item]));
  exactSnaps.forEach((item) => {
    if (!item.exists()) return;
    const assignment = { id: item.id, ...(item.data() as any) } as OrienteeManualAssignment;
    if (assignment.status === 'inactive' || !manualAssignmentMayApplyToTile(assignment, tile)) return;
    merged.set(item.id, assignment);
  });
  return Array.from(merged.values());
}

export async function saveOrienteeManualAssignmentVerified(
  documentId: string,
  assignment: OrienteeManualAssignment,
): Promise<OrienteeManualAssignment> {
  const assignmentRef = doc(db, 'orienteeManualAssignments', documentId);
  await setDoc(assignmentRef, assignment, { merge: true });

  const persistedAssignmentSnap = await getDoc(assignmentRef);
  if (!persistedAssignmentSnap.exists()) {
    const verificationError: any = new Error('Trainer assignment could not be verified after save.');
    verificationError.code = 'trainer-assignment/readback-missing';
    throw verificationError;
  }

  return {
    id: persistedAssignmentSnap.id,
    ...(persistedAssignmentSnap.data() as any),
  } as OrienteeManualAssignment;
}

export function educationManualAssignmentServerTimestamp() {
  return serverTimestamp();
}
