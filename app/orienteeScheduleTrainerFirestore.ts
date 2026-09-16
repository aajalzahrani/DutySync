import { doc, getDoc, getDocFromCache } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { readOrienteeManualAssignmentDocument as readEducationTrainerManualAssignmentDocument } from './educationOperations/educationTrainerRepository';
import {
  createOrienteeScheduleTrainerCoordinator,
  type OrienteeScheduleTrainerInput,
} from './orienteeScheduleTrainer';
import type {
  HomeCoverageDocument,
  HomeOrienteeManualAssignment,
  HomeOrienteeTrainerSummary,
} from './homeRosterLink';

async function readDocumentCacheFirst<T>(collectionName: string, documentId: string) {
  const reference = doc(db, collectionName, documentId);
  try {
    const cached = await getDocFromCache(reference);
    if (cached.exists()) return { id: cached.id, ...(cached.data() as object) } as T;
  } catch {
    // The web SDK may not have a local copy yet.
  }

  const snapshot = await getDoc(reference);
  return snapshot.exists()
    ? { id: snapshot.id, ...(snapshot.data() as object) } as T
    : null;
}

export async function readOrienteeManualAssignmentDocument(documentId: string) {
  return readEducationTrainerManualAssignmentDocument<HomeOrienteeManualAssignment>(documentId);
}

export const orienteeScheduleTrainerCoordinator = createOrienteeScheduleTrainerCoordinator({
  readCoverageDocument: (documentId) =>
    readDocumentCacheFirst<HomeCoverageDocument>('rosterDailyCoverage', documentId),
  readManualAssignmentDocument: readOrienteeManualAssignmentDocument,
});

export function primeOrienteeScheduleTrainer(
  input: OrienteeScheduleTrainerInput,
  trainer: HomeOrienteeTrainerSummary,
) {
  return orienteeScheduleTrainerCoordinator.prime(input, trainer);
}
