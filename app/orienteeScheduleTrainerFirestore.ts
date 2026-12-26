import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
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

async function readCoverageDocument(documentId: string) {
  const reads = await openScheduleReadForCurrentMode(db);
  if (reads.pin) {
    const snapshot = await reads.readDocument('rosterDailyCoverage', documentId);
    return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } as HomeCoverageDocument : null;
  }
  return readLegacyCoverageDocument(documentId);
}

async function readLegacyCoverageDocument(documentId: string) {
  const reference = doc(db, 'rosterDailyCoverage', documentId);
  try {
    const cached = await getDocFromCache(reference);
    if (cached.exists()) return { id: cached.id, ...(cached.data() as object) } as HomeCoverageDocument;
  } catch {
    // The web SDK may not have a local copy yet.
  }

  const snapshot = await getDoc(reference);
  return snapshot.exists()
    ? { id: snapshot.id, ...(snapshot.data() as object) } as HomeCoverageDocument
    : null;
}

export async function readOrienteeManualAssignmentDocument(documentId: string) {
  return readEducationTrainerManualAssignmentDocument<HomeOrienteeManualAssignment>(documentId);
}

export const orienteeScheduleTrainerCoordinator = createOrienteeScheduleTrainerCoordinator({
  readCoverageDocument,
  readManualAssignmentDocument: readOrienteeManualAssignmentDocument,
});

export function primeOrienteeScheduleTrainer(
  input: OrienteeScheduleTrainerInput,
  trainer: HomeOrienteeTrainerSummary,
) {
  return orienteeScheduleTrainerCoordinator.prime(input, trainer);
}
