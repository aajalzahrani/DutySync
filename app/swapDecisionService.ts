import { httpsCallable } from './viewAs/guardedFunctions';

import { auth, cloudFunctions } from './firebaseConfig';
import type { SessionVerificationStatus } from './session/AppSessionContext';

export type FinalSwapDecision = 'approved' | 'rejected_by_supervisor';
export type SwapEmployeeResponse = 'accept' | 'reject';
export type SwapRequestMode = 'smart' | 'manual';
export type SwapRequestShape = 'single' | 'linked';

export type LinkedSwapLegInput = {
  toUserId: string;
  yourShiftDate: string;
  colleagueShiftDate: string;
};

export type SwapDeclineReasonCode = 'not_available' | 'schedule_conflict' | 'personal_commitment' | 'prefer_not_to_swap' | 'other';
export type SwapOperationReasonCode = 'personnel_file' | 'work_rest' | 'coverage' | 'schedule_conflict' | 'eligibility' | 'timing' | 'staffing' | 'policy' | 'other';

export const SWAP_OPERATION_REASON_OPTIONS: Array<{ code: SwapOperationReasonCode; label: string; icon: string }> = [
  { code: 'personnel_file', label: 'Personnel File', icon: 'document-text-outline' },
  { code: 'work_rest', label: 'Work & Rest', icon: 'moon-outline' },
  { code: 'coverage', label: 'Coverage', icon: 'people-outline' },
  { code: 'schedule_conflict', label: 'Schedule conflict', icon: 'calendar-outline' },
  { code: 'eligibility', label: 'Eligibility', icon: 'shield-checkmark-outline' },
  { code: 'timing', label: 'Timing / cutoff', icon: 'time-outline' },
  { code: 'staffing', label: 'Staffing needs', icon: 'briefcase-outline' },
  { code: 'policy', label: 'Policy requirement', icon: 'shield-outline' },
  { code: 'other', label: 'Other', icon: 'ellipsis-horizontal' },
];

export type SwapAutoApprovalSettings = {
  configVersion: number;
  autoApprovalEnabled: boolean;
  smartSwapsOnly: true;
  allowSameDaySwap: false;
  minimumLeadHours: 1;
  closeAtShiftStart: true;
  updatedAt?: string | null;
  updatedByEmployeeId?: string;
  updatedByName?: string;
};

export type CreateSwapRequestInput = {
  toUserId?: string;
  yourShiftDate?: string;
  colleagueShiftDate?: string;
  requestMode: SwapRequestMode;
  requestShape?: SwapRequestShape;
  linkedLegs?: LinkedSwapLegInput[];
  note?: string;
};

export type SmartSwapDiscoveryCandidateInput = {
  key: string;
  toUserId?: string;
  yourShiftDate?: string;
  colleagueShiftDate?: string;
  linkedLegs?: LinkedSwapLegInput[];
};

export type ValidateSmartSwapCandidatesInput = {
  requestShape: SwapRequestShape;
  candidates: SmartSwapDiscoveryCandidateInput[];
};

function requireAuthenticatedUser() {
  if (!auth.currentUser) {
    throw new Error('Authentication is required. Please sign out and sign in again.');
  }
  return auth.currentUser;
}

function isRetryableAuthenticationError(error: any) {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || error || '').toLowerCase();
  return code.includes('unauthenticated')
    || code.includes('user-token-expired')
    || code.includes('id-token-expired')
    || message.includes('authentication context expired')
    || message.includes('auth context expired')
    || message.includes('user token expired')
    || message.includes('id token expired');
}

async function callOwnerSettings<T>(name: string, payload: Record<string, unknown>) {
  const callable = httpsCallable(cloudFunctions, name);

  const invoke = async (forceRefresh: boolean) => {
    const currentUser = requireAuthenticatedUser();
    const idToken = await currentUser.getIdToken(forceRefresh);
    const response = await callable({ ...payload, idToken });
    return response.data as T;
  };

  try {
    return await invoke(false);
  } catch (error) {
    if (!isRetryableAuthenticationError(error)) throw error;
    return invoke(true);
  }
}

export async function validateSmartSwapCandidates(input: ValidateSmartSwapCandidatesInput) {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'createSwapRequest');
  const requestShape: SwapRequestShape = input.requestShape === 'linked' ? 'linked' : 'single';
  const response = await callable({
    discoveryOnly: true,
    requestMode: 'smart',
    requestShape,
    candidates: (input.candidates || []).map((candidate) => ({
      key: String(candidate.key || '').trim(),
      toUserId: String(candidate.toUserId || '').trim(),
      yourShiftDate: String(candidate.yourShiftDate || '').trim(),
      colleagueShiftDate: String(candidate.colleagueShiftDate || '').trim(),
      linkedLegs: requestShape === 'linked'
        ? (candidate.linkedLegs || []).map((leg) => ({
          toUserId: String(leg.toUserId || '').trim(),
          yourShiftDate: String(leg.yourShiftDate || '').trim(),
          colleagueShiftDate: String(leg.colleagueShiftDate || '').trim(),
        }))
        : [],
    })),
  });
  const data: any = response.data || {};
  if (data.ok !== true || !Array.isArray(data.eligibleKeys) || data.eligibleKeys.some((key: unknown) => typeof key !== 'string' || !key.trim())) {
    throw new Error('Invalid Smart Swap discovery response');
  }
  if (data.requesterRestriction != null) {
    const restriction = data.requesterRestriction;
    if (restriction.code !== 'requester_personnel_blocked' || data.eligibleKeys.length ||
        !Array.isArray(restriction.reasons) || !restriction.reasons.length ||
        restriction.reasons.some((reason: unknown) => typeof reason !== 'string' || !/^personnel_(expired|missing|expiring):[a-z0-9_]+$/.test(reason))) {
      throw new Error('Invalid Smart Swap eligibility response');
    }
    throw Object.assign(new Error('Your Personnel File requires attention before Smart Swap.'), {
      requesterRestriction: restriction.reasons as string[],
    });
  }
  return data.eligibleKeys.map((key: string) => key.trim());
}

export async function createSwapRequest(input: CreateSwapRequestInput) {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'createSwapRequest');
  const requestShape: SwapRequestShape = input.requestShape === 'linked' ? 'linked' : 'single';
  const response = await callable({
    requestShape,
    toUserId: String(input.toUserId || '').trim(),
    yourShiftDate: String(input.yourShiftDate || '').trim(),
    colleagueShiftDate: String(input.colleagueShiftDate || '').trim(),
    linkedLegs: requestShape === 'linked'
      ? (input.linkedLegs || []).map((leg) => ({
        toUserId: String(leg.toUserId || '').trim(),
        yourShiftDate: String(leg.yourShiftDate || '').trim(),
        colleagueShiftDate: String(leg.colleagueShiftDate || '').trim(),
      }))
      : [],
    requestMode: input.requestMode === 'smart' ? 'smart' : 'manual',
    note: String(input.note || '').trim(),
  });
  return response.data as any;
}

export async function respondToSwap(
  swapId: string,
  response: SwapEmployeeResponse,
  declineReasonCode?: SwapDeclineReasonCode,
) {
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'respondToSwap');
  const result = await callable({
    swapId: String(swapId || '').trim(),
    response,
    declineReasonCode: response === 'reject' ? String(declineReasonCode || 'other') : '',
  });
  return result.data as any;
}

export async function finalizeSwapDecision(
  swapId: string,
  decision: FinalSwapDecision,
  verificationStatus: SessionVerificationStatus,
  reasonCode?: SwapOperationReasonCode,
  reasonNote?: string,
) {
  if (verificationStatus !== 'verified') {
    throw new Error('Your account must be revalidated online before performing this action.');
  }
  requireAuthenticatedUser();
  const callable = httpsCallable(cloudFunctions, 'finalizeSwapDecision');
  const response = await callable({
    swapId: String(swapId || '').trim(),
    decision,
    reasonContractVersion: decision === 'rejected_by_supervisor' ? 2 : 0,
    reasonCode: decision === 'rejected_by_supervisor' ? String(reasonCode || '').trim() : '',
    reasonNote: decision === 'rejected_by_supervisor' ? String(reasonNote || '').trim() : '',
  });
  return response.data as any;
}

export async function getSwapAutoApprovalSettings() {
  const response = await callOwnerSettings<any>('getSwapAutoApprovalSettings', {});
  return response?.settings as SwapAutoApprovalSettings;
}

export async function setSwapAutoApprovalEnabled(
  enabled: boolean,
  verificationStatus: SessionVerificationStatus,
) {
  if (verificationStatus !== 'verified') {
    throw new Error('Your account must be revalidated online before changing Auto Approval.');
  }
  const response = await callOwnerSettings<any>('setSwapAutoApprovalEnabled', { enabled });
  return response?.settings as SwapAutoApprovalSettings;
}
