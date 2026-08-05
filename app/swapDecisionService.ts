import { httpsCallable } from 'firebase/functions';

import { auth, cloudFunctions } from './firebaseConfig';
import type { SessionVerificationStatus } from './session/AppSessionContext';

export type FinalSwapDecision = 'approved' | 'rejected_by_supervisor';
export type SwapEmployeeResponse = 'accept' | 'reject';
export type SwapRequestMode = 'smart' | 'manual';

export type SwapAutoApprovalSettings = {
  configVersion: number;
  autoApprovalEnabled: boolean;
  smartSwapsOnly: true;
  allowSameDaySwap: false;
  minimumLeadHours: 12;
  closeAtShiftStart: true;
  updatedAt?: string | null;
  updatedByEmployeeId?: string;
  updatedByName?: string;
};

export type CreateSwapRequestInput = {
  toUserId: string;
  yourShiftDate: string;
  colleagueShiftDate: string;
  requestMode: SwapRequestMode;
  note?: string;
};

function requireAuthenticatedUser() {
  if (!auth.currentUser) {
    throw new Error('Authentication is required. Please sign out and sign in again.');
  }
}

export async function createSwapRequest(input: CreateSwapRequestInput) {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'createSwapRequest');
  const response = await callable({
    toUserId: String(input.toUserId || '').trim(),
    yourShiftDate: String(input.yourShiftDate || '').trim(),
    colleagueShiftDate: String(input.colleagueShiftDate || '').trim(),
    requestMode: input.requestMode === 'smart' ? 'smart' : 'manual',
    note: String(input.note || '').trim(),
  });
  return response.data as any;
}

export async function respondToSwap(swapId: string, response: SwapEmployeeResponse) {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'respondToSwap');
  const result = await callable({
    swapId: String(swapId || '').trim(),
    response,
  });
  return result.data as any;
}

export async function finalizeSwapDecision(
  swapId: string,
  decision: FinalSwapDecision,
  verificationStatus: SessionVerificationStatus,
) {
  if (verificationStatus !== 'verified') {
    throw new Error('Your account must be revalidated online before performing this action.');
  }
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'finalizeSwapDecision');
  const response = await callable({ swapId: String(swapId || '').trim(), decision });
  return response.data as any;
}

export async function getSwapAutoApprovalSettings() {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'getSwapAutoApprovalSettings');
  const response = await callable({});
  return (response.data as any)?.settings as SwapAutoApprovalSettings;
}

export async function setSwapAutoApprovalEnabled(
  enabled: boolean,
  verificationStatus: SessionVerificationStatus,
) {
  if (verificationStatus !== 'verified') {
    throw new Error('Your account must be revalidated online before changing Auto Approval.');
  }
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'setSwapAutoApprovalEnabled');
  const response = await callable({ enabled });
  return (response.data as any)?.settings as SwapAutoApprovalSettings;
}
