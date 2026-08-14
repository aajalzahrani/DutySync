import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db } from '../firebaseConfig';
import { createLoadStatsService } from './loadStatsService';
import { setDoc } from '../viewAs/guardedFirestore';

const firestoreLoadStatsService = createLoadStatsService({
  async readDocument(collectionName, documentId) {
    const snapshot = await getDoc(doc(db, collectionName, documentId));
    return snapshot.exists()
      ? { exists: true, data: snapshot.data() }
      : { exists: false };
  },
  async writeDocument(collectionName, documentId, payload, options) {
    await setDoc(doc(db, collectionName, documentId), payload, options);
  },
  serverTimestamp,
});

export const readLoadStats = firestoreLoadStatsService.readLoadStats;
export const saveLoadStats = firestoreLoadStatsService.saveLoadStats;
