import { httpsCallable } from 'firebase/functions';

import { auth, cloudFunctions } from './firebaseConfig';
import type { SessionVerificationStatus } from './session/AppSessionContext';

export type FinalSwapDecision = 'approved' | 'rejected_by_supervisor';

export async function finalizeSwapDecision(
  swapId: string,
  decision: FinalSwapDecision,
  verificationStatus: SessionVerificationStatus,
) {
  if (verificationStatus !== 'verified') {
    throw new Error('Your account must be revalidated online before performing this action.');
  }
  if (!auth.currentUser) {
    throw new Error('Authentication is required. Please sign out and sign in again.');
  }
  const callable = httpsCallable(cloudFunctions, 'finalizeSwapDecision');
  const response = await callable({ swapId: String(swapId || '').trim(), decision });
  return response.data as any;
}
