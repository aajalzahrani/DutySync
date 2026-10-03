import { httpsCallable as firebaseHttpsCallable } from 'firebase/functions';

import {
  assertViewAsMutationAllowed,
  educationalViewAsRequest,
  isViewAsActive,
  isViewAsEmployeePreview,
} from './viewAsRuntime';
import { assertExecutiveShowcaseProductionAllowed, isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';

const VIEW_AS_READ_ONLY_CALLABLES = new Set([
  'loadOperationsPulseReadModel',
  'readEmployeeDirectory',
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
  'loadMyTimeBalance',
  'loadTimeBalanceHomeSummary',
  'loadTimeBackOptions',
  'loadTimeBalanceManagement',
]);

const EDUCATOR_HUB_VIEW_AS_READ_ACTIONS = new Set([
  'access', 'home', 'recent', 'search_orientee', 'duty_context', 'trainee', 'history', 'details', 'my_spot_list', 'my_spot_details',
  'trainer_reviews_home', 'trainer_reviews_list', 'trainer_review_details', 'trainer_review_history',
  'trainee_event_home', 'trainee_event_list', 'trainee_event_day_status', 'trainee_event_form_context', 'trainee_event_report',
  'daily_progress_home', 'daily_progress_dashboard', 'daily_progress_search', 'daily_progress_profile', 'daily_progress_educator_record',
]);

const SUMMATIVE_VIEW_AS_READ_ACTIONS = new Set([
  'my_summary', 'my_list', 'my_details',
]);

const RCA_CHALLENGES_VIEW_AS_READ_ACTIONS = new Set([
  'hub', 'challenge',
]);

const TRAINEE_ATTENDANCE_VIEW_AS_READ_ACTIONS = new Set([
  'trainer_home', 'trainee_home',
]);

function educatorHubAction(data: any) {
  return String(data && typeof data === 'object' && !Array.isArray(data) ? data.action || '' : '').trim().toLowerCase();
}

function isEducatorHubViewAsRead(name: string, data: any) {
  return isViewAsEmployeePreview()
    && name === 'educatorHubApi'
    && EDUCATOR_HUB_VIEW_AS_READ_ACTIONS.has(educatorHubAction(data));
}

function isSummativeViewAsRead(name: string, data: any) {
  return isViewAsEmployeePreview()
    && name === 'educatorSummativeApi'
    && SUMMATIVE_VIEW_AS_READ_ACTIONS.has(educatorHubAction(data));
}

function isTraineeAttendanceViewAsRead(name: string, data: any) {
  return isViewAsEmployeePreview()
    && name === 'traineeAttendanceApi'
    && TRAINEE_ATTENDANCE_VIEW_AS_READ_ACTIONS.has(educatorHubAction(data));
}


function isSmartSwapDiscoveryViewAsRead(name: string, data: any) {
  return isViewAsEmployeePreview()
    && name === 'createSwapRequest'
    && data && typeof data === 'object' && !Array.isArray(data)
    && data.discoveryOnly === true
    && String(data.requestMode || '').trim().toLowerCase() === 'smart';
}

function isRcaChallengesViewAsRead(name: string, data: any) {
  return isViewAsEmployeePreview()
    && name === 'rcaChallengesApi'
    && RCA_CHALLENGES_VIEW_AS_READ_ACTIONS.has(educatorHubAction(data));
}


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
  'loadMyTimeBalance',
  'loadTimeBalanceHomeSummary',
  'loadTimeBackOptions',
  'loadTimeBalanceManagement',
]);

function assertCallableAllowed(name: unknown, data?: any) {
  const callableName = String(name || '').trim();
  if (isExecutiveShowcaseRuntimeActive()) {
    assertExecutiveShowcaseProductionAllowed(`Cloud Function ${callableName || 'call'}`);
  }
  if (!isViewAsActive()) return;
  if (VIEW_AS_READ_ONLY_CALLABLES.has(callableName)) return;
  if (isEducatorHubViewAsRead(callableName, data)) return;
  if (isSummativeViewAsRead(callableName, data)) return;
  if (isTraineeAttendanceViewAsRead(callableName, data)) return;
  if (isRcaChallengesViewAsRead(callableName, data)) return;
  if (isSmartSwapDiscoveryViewAsRead(callableName, data)) return;
  assertViewAsMutationAllowed(`Cloud Function ${callableName || 'call'}`);
}

function previewPayload(name: string, data: any) {
  const educatorRead = isEducatorHubViewAsRead(name, data);
  const summativeRead = isSummativeViewAsRead(name, data);
  const attendanceRead = isTraineeAttendanceViewAsRead(name, data);
  const rcaRead = isRcaChallengesViewAsRead(name, data);
  const smartSwapDiscoveryRead = isSmartSwapDiscoveryViewAsRead(name, data);
  if (!isViewAsActive() || (!VIEW_AS_CONTEXT_CALLABLES.has(name) && !educatorRead && !summativeRead && !attendanceRead && !rcaRead && !smartSwapDiscoveryRead)) return data;
  const preview = educationalViewAsRequest();
  if (!preview) return data;
  const base = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  return { ...base, viewAsPreview: preview };
}

export const httpsCallable: typeof firebaseHttpsCallable = ((functionsInstance: any, name: string, options?: any) => {
  const callable: any = (firebaseHttpsCallable as any)(functionsInstance, name, options);
  if (isExecutiveShowcaseRuntimeActive()) {
    const showcaseGuarded: any = (data?: any) => {
      assertCallableAllowed(name, data);
      return callable(data);
    };
    if (typeof callable.stream === 'function') {
      showcaseGuarded.stream = (data?: any) => {
        assertCallableAllowed(name, data);
        return callable.stream(data);
      };
    }
    return showcaseGuarded;
  }
  if (!isViewAsActive()) return callable;
  const guarded: any = (data?: any) => {
    assertCallableAllowed(name, data);
    return callable(previewPayload(name, data));
  };
  if (typeof callable.stream === 'function') {
    guarded.stream = (data?: any) => {
      assertCallableAllowed(name, data);
      return callable.stream(previewPayload(name, data));
    };
  }
  return guarded;
}) as typeof firebaseHttpsCallable;
