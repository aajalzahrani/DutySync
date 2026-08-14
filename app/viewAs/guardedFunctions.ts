import { httpsCallable as firebaseHttpsCallable } from 'firebase/functions';

import {
  assertViewAsMutationAllowed,
  educationalViewAsRequest,
  isViewAsActive,
} from './viewAsRuntime';

const VIEW_AS_READ_ONLY_CALLABLES = new Set([
  'loadOperationsPulseReadModel',
  'getSwapAutoApprovalSettings',
  'loadAppControl',
  'previewAppControlImpact',
  'previewBroadcastRecipients',
  'validateAppControlDraft',
  'loadAvailableEducationalSessions',
  'loadMyEducationalBookings',
  'loadEducationalActivityBundle',
  'loadManagedEducationalActivities',
  'loadSpeakerEducationalActivities',
  'loadEducationalOperationalOverview',
  'loadEducationalNotRegisteredEmployees',
  'loadEducationalSessionOperations',
  'loadEducationalActivityReport',
]);

const VIEW_AS_CONTEXT_CALLABLES = new Set([
  'loadOperationsPulseReadModel',
  'loadAvailableEducationalSessions',
  'loadMyEducationalBookings',
  'loadEducationalActivityBundle',
  'loadManagedEducationalActivities',
  'loadSpeakerEducationalActivities',
  'loadEducationalOperationalOverview',
  'loadEducationalNotRegisteredEmployees',
  'loadEducationalSessionOperations',
  'loadEducationalActivityReport',
]);

function assertCallableAllowed(name: unknown) {
  if (!isViewAsActive()) return;
  const callableName = String(name || '').trim();
  if (VIEW_AS_READ_ONLY_CALLABLES.has(callableName)) return;
  assertViewAsMutationAllowed(`Cloud Function ${callableName || 'call'}`);
}

function previewPayload(name: string, data: any) {
  if (!isViewAsActive() || !VIEW_AS_CONTEXT_CALLABLES.has(name)) return data;
  const preview = educationalViewAsRequest();
  if (!preview) return data;
  const base = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  return { ...base, viewAsPreview: preview };
}

export const httpsCallable: typeof firebaseHttpsCallable = ((functionsInstance: any, name: string, options?: any) => {
  const callable: any = (firebaseHttpsCallable as any)(functionsInstance, name, options);
  if (!isViewAsActive()) return callable;
  const guarded: any = (data?: any) => {
    assertCallableAllowed(name);
    return callable(previewPayload(name, data));
  };
  if (typeof callable.stream === 'function') {
    guarded.stream = (data?: any) => {
      assertCallableAllowed(name);
      return callable.stream(previewPayload(name, data));
    };
  }
  return guarded;
}) as typeof firebaseHttpsCallable;
