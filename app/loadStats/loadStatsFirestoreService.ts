import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db, cloudFunctions } from '../firebaseConfig';
import { createLoadStatsService } from './loadStatsService';
import { httpsCallable } from '../viewAs/guardedFunctions';

const firestoreLoadStatsService = createLoadStatsService({
  async readDocument(collectionName, documentId) {
    const snapshot = await getDoc(doc(db, collectionName, documentId));
    return snapshot.exists()
      ? { exists: true, data: snapshot.data() }
      : { exists: false };
  },
  async writeDocument(collectionName, documentId, payload, options) {
    if (collectionName !== 'loadStatsShifts') throw new Error('Invalid shift stats collection.');
    // FieldValue timestamps and actor claims are not transported as authority.
    // The backend recomputes workloads, stamps identity and validates revision.
    const { updatedAt, submittedAt, updatedBy, updatedByName, ...data } = payload;
    const save = httpsCallable(cloudFunctions, 'mutateLoadStatsShift');
    await save({ documentId, data, expectedRevision: options.expectedRevision ?? 0 });
  },
  serverTimestamp,
});

export const readLoadStats = firestoreLoadStatsService.readLoadStats;
export const saveLoadStats = firestoreLoadStatsService.saveLoadStats;
