export const CANONICAL_NOTIFICATION_TYPES = [
  'access_request',
  'request',
  'approval',
  'rejection',
  'day_off_request',
  'leave_request',
  'annual_leave',
  'booking',
  'swap',
  'event',
  'educational_activity',
  'educational_session_reminder',
  'attendance',
  'time_balance',
  'trainer_updated',
  'orientee_matching',
  'orientee_matching_review',
  'management',
  'daily_clinical_progress',
  'personnel',
  'broadcast',
  'load_stats_reminder',
  'manpower_needed',
  'technical_support',
  'schedule_sync',
] as const;

export type CanonicalNotificationType = typeof CANONICAL_NOTIFICATION_TYPES[number];

export const NOTIFICATION_ROUTE_ALLOWLIST = [
  'Alerts',
  'AccessRequests',
  'Bookings',
  'SwapInbox',
  'SwapApprovals',
  'Events',
  'EducationalActivityDetails',
  'TraineeAttendance',
  'PreceptorChangeRequest',
  'TimeBalance',
  'EmployeeManagement',
  'RequestDetails',
  'EducatorEvaluationDetails',
  'EducatorSpotCheckDetails',
  'DailyClinicalProgress',
  'MyEvaluationDetails',
  'EducatorHub',
  'PersonnelFile',
  'StaffPersonnelFileLookupScreen',
  'LoadStats',
  'ProfileGroupDetail',
  'MainTabs',
] as const;

const TYPE_ALIASES: Record<string, CanonicalNotificationType> = {
  access_request: 'access_request',
  request: 'request',
  request_approved: 'approval',
  approved: 'approval',
  approval: 'approval',
  request_rejected: 'rejection',
  rejected: 'rejection',
  rejection: 'rejection',
  day_off_request: 'day_off_request',
  leave_request: 'leave_request',
  annual_leave: 'annual_leave',
  booking: 'booking',
  swap: 'swap',
  event: 'event',
  educational_activity: 'educational_activity',
  educational_course_enrollment: 'educational_activity',
  educational_activity_updated: 'educational_activity',
  educational_activity_cancelled: 'educational_activity',
  educational_session_cancelled: 'educational_activity',
  educational_session_reminder: 'educational_session_reminder',
  educational_attendance_request: 'attendance',
  attendance: 'attendance',
  time_balance: 'time_balance',
  coverage: 'time_balance',
  time_back: 'time_balance',
  trainer_updated: 'trainer_updated',
  orientee_matching: 'orientee_matching',
  orientee_matching_review: 'orientee_matching_review',
  management: 'management',
  daily_clinical_progress: 'daily_clinical_progress',
  daily_progress: 'daily_clinical_progress',
  personnel: 'personnel',
  personnel_expiry: 'personnel',
  personnel_queue: 'personnel',
  broadcast: 'broadcast',
  load_stats_reminder: 'load_stats_reminder',
  load_stats: 'load_stats_reminder',
  manpower_needed: 'manpower_needed',
  technical_support: 'technical_support',
  schedule_sync: 'schedule_sync',
  schedule_sync_log: 'schedule_sync',
  roster_sync: 'schedule_sync',
  roster_upload: 'schedule_sync',
};

export type NotificationRouteTarget = {
  route: typeof NOTIFICATION_ROUTE_ALLOWLIST[number];
  params: Record<string, any>;
  entityCollection?: string;
  entityId?: string;
  sensitive: boolean;
  authorized: boolean;
  canonicalType: CanonicalNotificationType;
  safeMessage?: string;
};

export type PendingNotificationResponse = {
  responseId: string;
  notificationId: string;
  recipientEmployeeId: string;
  recipientAuthUid: string;
  recipientEmployeeDocumentId: string;
  recipientEmployeeIdExact: string;
  recipientIdentitySchemaVersion: number;
  userId: string;
  employeeId: string;
  type: string;
  eventType: string;
  entityType: string;
  entityId: string;
  targetType: string;
  targetId: string;
  targetRoute: string;
  relatedId: string;
  requestId: string;
  manpowerService: string;
  nativeActionIdentifier: string;
  nativeTextInput: string;
  bookingId: string;
  swapId: string;
  eventId: string;
  activityId: string;
  sessionId: string;
  recordId: string;
  dateKey: string;
  dailyClinicalAudience: string;
  directoryId: string;
  timeBalanceSubtype: string;
  timeBackRequestId: string;
  claimId: string;
  loadStatsDate: string;
  loadStatsShift: string;
  loadStatsGroup: string;
  loadStatsReminderStage: string;
  loadStatsReminderRun: string;
  personnelNotificationKind: string;
  personnelLane: string;
  personnelRequirementKey: string;
  personnelSubmissionId: string;
  personnelSubmissionKind: string;
  personnelFilter: string;
  expiryDate: string;
  queueCount: string;
  popupOnFirstAppEntry: boolean;
  status: string;
  hidden: boolean;
  createdAt: number;
  expiresAt: number;
};

function text(value: any) {
  return String(value ?? '').trim();
}

function roleText(value: any) {
  return text(value).toLowerCase().replace(/[\s-]+/g, '_');
}

export function normalizeNotificationType(value: any): CanonicalNotificationType {
  const normalized = text(value).toLowerCase().replace(/[\s-]+/g, '_');
  return TYPE_ALIASES[normalized] || 'broadcast';
}

export function isScheduleSyncNotification(data: any) {
  return normalizeNotificationType(data?.type || data?.eventType) === 'schedule_sync';
}

export function responseIdentity(response: any) {
  const request = response?.notification?.request;
  return text(response?.actionIdentifier) + ':' + text(
    request?.identifier
      || request?.content?.data?.notificationId
      || response?.notification?.date,
  );
}

export function normalizePendingNotification(
  data: any,
  metadata: Partial<Pick<PendingNotificationResponse, 'responseId' | 'createdAt' | 'expiresAt'>> = {},
): PendingNotificationResponse {
  const createdAt = Number(metadata.createdAt || Date.now());
  const rawType = text(data?.type || data?.eventType).toLowerCase();
  return {
    responseId: text(metadata.responseId || data?.responseId),
    notificationId: text(data?.notificationId || data?.id),
    recipientEmployeeId: text(data?.recipientEmployeeId),
    recipientAuthUid: text(data?.recipientAuthUid),
    recipientEmployeeDocumentId: text(data?.recipientEmployeeDocumentId),
    recipientEmployeeIdExact: text(data?.recipientEmployeeIdExact),
    recipientIdentitySchemaVersion: Number(data?.recipientIdentitySchemaVersion || 1),
    userId: text(data?.userId),
    employeeId: text(data?.employeeId),
    type: rawType,
    eventType: text(data?.eventType).toLowerCase(),
    entityType: text(data?.entityType),
    entityId: text(data?.entityId),
    targetType: text(data?.targetType),
    targetId: text(data?.targetId),
    targetRoute: text(data?.targetRoute),
    relatedId: text(data?.relatedId),
    requestId: text(data?.requestId),
    manpowerService: text(data?.manpowerService),
    nativeActionIdentifier: text(data?.nativeActionIdentifier),
    nativeTextInput: text(data?.nativeTextInput),
    bookingId: text(data?.bookingId),
    swapId: text(data?.swapId),
    eventId: text(data?.eventId),
    activityId: text(data?.activityId),
    sessionId: text(data?.sessionId),
    recordId: text(data?.recordId || data?.data?.recordId),
    dateKey: text(data?.dateKey || data?.data?.dateKey),
    dailyClinicalAudience: text(data?.dailyClinicalAudience || data?.data?.dailyClinicalAudience || data?.audience).toLowerCase(),
    directoryId: text(data?.directoryId || data?.data?.directoryId),
    timeBalanceSubtype: text(data?.timeBalanceSubtype || data?.data?.timeBalanceSubtype),
    timeBackRequestId: text(data?.timeBackRequestId || data?.data?.timeBackRequestId),
    claimId: text(data?.claimId || data?.data?.claimId),
    loadStatsDate: text(data?.loadStatsDate),
    loadStatsShift: text(data?.loadStatsShift).toUpperCase(),
    loadStatsGroup: text(data?.loadStatsGroup).toLowerCase(),
    loadStatsReminderStage: text(data?.loadStatsReminderStage).toLowerCase(),
    loadStatsReminderRun: text(data?.loadStatsReminderRun),
    personnelNotificationKind: text(data?.personnelNotificationKind).toLowerCase(),
    personnelLane: text(data?.personnelLane).toLowerCase(),
    personnelRequirementKey: text(data?.personnelRequirementKey).toLowerCase(),
    personnelSubmissionId: text(data?.personnelSubmissionId),
    personnelSubmissionKind: text(data?.personnelSubmissionKind).toLowerCase(),
    personnelFilter: text(data?.personnelFilter).toLowerCase(),
    expiryDate: text(data?.expiryDate),
    queueCount: text(data?.queueCount),
    popupOnFirstAppEntry: data?.popupOnFirstAppEntry === true || text(data?.popupOnFirstAppEntry).toLowerCase() === 'true',
    status: text(data?.status).toLowerCase(),
    hidden: data?.hidden === true,
    createdAt,
    expiresAt: Number(metadata.expiresAt || data?.expiresAt || (createdAt + 24 * 60 * 60 * 1000)),
  };
}

export function minimalPendingResponse(response: any): PendingNotificationResponse {
  const request = response?.notification?.request;
  const rawDate = response?.notification?.date;
  const parsedDate = typeof rawDate === 'number'
    ? rawDate
    : new Date(rawDate || 0).getTime();
  const createdAt = Number.isFinite(parsedDate) && parsedDate > 0
    ? parsedDate
    : Date.now();
  return normalizePendingNotification({...(request?.content?.data || {}),
    nativeActionIdentifier: response?.actionIdentifier,
    nativeTextInput: typeof response?.userText === 'string' ? response.userText : '',
  }, {
    responseId: responseIdentity(response),
    createdAt,
    expiresAt: createdAt + 24 * 60 * 60 * 1000,
  });
}

function alertFallback(
  data: PendingNotificationResponse,
  canonicalType: CanonicalNotificationType,
  safeMessage = '',
  authorized = true,
): NotificationRouteTarget {
  return {
    route: 'Alerts',
    params: {
      notificationId: data.notificationId,
      ...(safeMessage ? { safeMessage } : {}),
    },
    sensitive: false,
    authorized,
    canonicalType,
    safeMessage,
  };
}

function firstId(...values: any[]) {
  return values.map(text).find(Boolean) || '';
}

export function resolveNotificationRoute(raw: Partial<PendingNotificationResponse> | any, role: string, _employeeId = ''): NotificationRouteTarget {
  const data = normalizePendingNotification(raw, {
    responseId: raw?.responseId,
    createdAt: Number(raw?.createdAt || 0),
    expiresAt: Number(raw?.expiresAt || 0),
  });
  const canonicalType = normalizeNotificationType(data.type || data.eventType);
  const canonicalRole = roleText(role);
  const manager = ['owner', 'operation', 'line_manager', 'supervisor'].includes(canonicalRole);
  const ownerOperation = ['owner', 'operation'].includes(canonicalRole);

  if (canonicalType === 'schedule_sync' || data.hidden) {
    return alertFallback(data, canonicalType, 'This notification is not available.', false);
  }

  if (['trainer_updated', 'broadcast', 'orientee_matching', 'orientee_matching_review'].includes(canonicalType)) {
    if (canonicalType === 'orientee_matching_review' && !ownerOperation) {
      return alertFallback(data, canonicalType, 'This notification is not available for your account.', false);
    }
    return alertFallback(data, canonicalType);
  }

  if (canonicalType === 'technical_support') {
    const requestId = firstId(data.requestId, data.entityId, data.targetId, data.relatedId);
    if (!requestId) return alertFallback(data, canonicalType, 'This request is no longer available.');
    const ownerTarget = data.entityType === 'technical_support_owner';
    const currentEmployeeId = text(_employeeId).replace(/^0+(?=\d)/, '');
    if (ownerTarget && (canonicalRole !== 'owner' || currentEmployeeId !== '7838')) {
      return alertFallback(data, canonicalType, 'This notification is not available for your account.', false);
    }
    return {
      route: 'ProfileGroupDetail',
      params: { groupKey: ownerTarget ? 'technicalSupportAdmin' : 'contactUs', requestId },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'access_request') {
    // UI and Firestore rules both restrict accessRequests to Owner only.
    if (canonicalRole !== 'owner') {
      return alertFallback(data, canonicalType, 'This notification is not available for your account.', false);
    }
    const requestId = firstId(data.requestId, data.entityId, data.targetId, data.relatedId);
    if (!requestId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    return {
      route: 'AccessRequests',
      params: { requestId },
      entityCollection: 'accessRequests',
      entityId: requestId,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'booking') {
    const bookingId = firstId(data.bookingId, data.entityId, data.targetId, data.relatedId);
    if (!bookingId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    return {
      route: 'Bookings',
      params: { bookingId },
      entityCollection: 'bookings',
      entityId: bookingId,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'swap') {
    const swapId = firstId(data.swapId, data.entityId, data.targetId, data.relatedId);
    if (!swapId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    const operationReview = ownerOperation
      && (data.status.includes('pending_supervisor') || data.status.includes('operation'));
    return {
      route: operationReview ? 'SwapApprovals' : 'SwapInbox',
      params: { swapId },
      entityCollection: 'swaps',
      entityId: swapId,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'event') {
    const eventId = firstId(data.eventId, data.entityId, data.targetId, data.relatedId);
    if (!eventId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    return {
      route: 'Events',
      params: { eventId },
      entityCollection: 'shiftEvents',
      entityId: eventId,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'attendance' && data.entityType === 'preceptor_change_request') {
    const requestId = firstId(data.entityId, data.requestId, data.relatedId);
    if (!/^pcr_[a-f0-9]{40}$/.test(requestId)) return alertFallback(data, canonicalType, 'This request is no longer available.');
    // The callable rechecks both requester identity and the live Supervisor duty.
    return { route: 'PreceptorChangeRequest', params: { requestId }, sensitive: true, authorized: true, canonicalType };
  }

  if (canonicalType === 'attendance' && data.entityType === 'trainee_attendance') {
    return {
      route: 'TraineeAttendance',
      params: { mode: canonicalRole === 'orientee' ? 'trainee' : 'trainer' },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (['educational_activity', 'educational_session_reminder', 'attendance'].includes(canonicalType)) {
    const activityId = firstId(
      data.activityId,
      data.entityType === 'educational_activity' ? data.entityId : '',
      data.targetType === 'educational_activity' ? data.targetId : '',
      data.relatedId,
      data.entityId,
      data.targetId,
    );
    if (!activityId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    return {
      route: 'EducationalActivityDetails',
      params: {
        activityId,
        ...(data.sessionId ? { sessionId: data.sessionId } : {}),
      },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'time_balance') {
    const entityId = firstId(data.entityId, data.targetId, data.relatedId);
    return {
      route: 'TimeBalance',
      params: {
        ...(entityId ? { entityId } : {}),
        ...(data.timeBalanceSubtype ? { timeBalanceSubtype: data.timeBalanceSubtype } : {}),
        ...(data.timeBackRequestId ? { timeBackRequestId: data.timeBackRequestId } : {}),
        ...(data.claimId ? { claimId: data.claimId } : {}),
      },
      entityId: entityId || undefined,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'load_stats_reminder') {
    const date = text(data.loadStatsDate);
    const shift = text(data.loadStatsShift).toUpperCase();
    const group = text(data.loadStatsGroup).toLowerCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !['DAY', 'NIGHT'].includes(shift) || !['cc', 'gc'].includes(group)) {
      return alertFallback(data, canonicalType, 'Load Stats details are no longer available.');
    }
    return {
      route: 'LoadStats',
      params: {
        date,
        shift,
        group,
        initialGroup: group,
        loadStatsSelection: { dateKey: date, shift, group },
        displayLabel: `${group.toUpperCase()} ${shift === 'NIGHT' ? 'Night' : 'Day'} Shift`,
        reminderStage: data.loadStatsReminderStage,
      },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'personnel') {
    const lane = ['review', 'booking', 'filing'].includes(data.personnelLane)
      ? data.personnelLane
      : '';
    if (lane) {
      return {
        route: 'StaffPersonnelFileLookupScreen',
        params: { initialTab: 'action', initialActionLane: lane },
        sensitive: true,
        authorized: true,
        canonicalType,
      };
    }
    const allowedFilter = ['all', 'action', 'expired', 'expiring', 'active', 'booked'].includes(data.personnelFilter)
      ? data.personnelFilter
      : '';
    return {
      route: 'PersonnelFile',
      params: {
        ...(allowedFilter ? { initialFilter: allowedFilter } : {}),
        ...(data.personnelNotificationKind ? { initialPersonnelNotificationKind: data.personnelNotificationKind } : {}),
        ...(data.notificationId ? { initialPersonnelNotificationId: data.notificationId } : {}),
        ...(data.personnelRequirementKey ? { initialRequirementKey: data.personnelRequirementKey } : {}),
        ...(data.personnelSubmissionId ? { initialSubmissionId: data.personnelSubmissionId } : {}),
        ...(data.personnelSubmissionKind ? { initialSubmissionKind: data.personnelSubmissionKind } : {}),
      },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'daily_clinical_progress') {
    const audience = String(data.dailyClinicalAudience || '').trim().toLowerCase();
    const recordId = firstId(data.recordId, data.entityId, data.targetId, data.relatedId);
    const dateKey = String(data.dateKey || '').trim();
    if (audience === 'trainer' && recordId) {
      return {
        route: 'MyEvaluationDetails',
        params: { trainerReviewId: recordId },
        sensitive: true,
        authorized: true,
        canonicalType,
      };
    }
    if (audience === 'educator') {
      return {
        route: 'EducatorHub',
        params: { mode: 'clinicalProgress' },
        sensitive: true,
        authorized: true,
        canonicalType,
      };
    }
    return {
      route: 'DailyClinicalProgress',
      params: { ...(dateKey ? { dateKey } : {}), ...(recordId ? { recordId } : {}) },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  // Chairperson and Acting appointments are separate from DutySync's management
  // role. Route to Alerts; the protected reply callable independently verifies
  // current recipient, appointment, attendance and expiration at submission.
  if (canonicalType === 'manpower_needed') {
    const requestId = text(data.requestId);
    if (!/^\d{4}-\d{2}-\d{2}_(DAY|NIGHT|CLINIC)_(critical_care|general_care|ambulatory_er|ambulatory_clinics)$/.test(requestId)) {
      return alertFallback(data, canonicalType, 'This staffing request is no longer available.', false);
    }
    return {
      route: 'Alerts',
      params: { notificationId: data.notificationId, manpowerRequestId: requestId },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'management' && data.entityType === 'summative_evaluation') {
    const evaluationId = firstId(data.entityId, data.relatedId, data.targetId);
    if (!evaluationId) return alertFallback(data, canonicalType, 'This evaluation is no longer available.');
    // Both detail screens use server-authorized callables, not client role alone.
    return {
      route: canonicalRole === 'orientee' ? 'MyEvaluationDetails' : 'EducatorEvaluationDetails',
      params: { evaluationId },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'management' && data.entityType === 'spot_check') {
    const spotCheckId = firstId(data.entityId, data.relatedId, data.targetId);
    if (!spotCheckId) return alertFallback(data, canonicalType, 'This Spot Check is no longer available.');
    if (canonicalRole === 'orientee') {
      return {
        route: 'MyEvaluationDetails',
        params: { reviewType: 'spot_check', spotCheckId },
        sensitive: true,
        authorized: true,
        canonicalType,
      };
    }
    // Educator detail API requires BOTH directoryId and spotCheckId.
    if (!data.directoryId) return alertFallback(data, canonicalType, 'This Spot Check is no longer available.');
    return {
      route: 'EducatorSpotCheckDetails',
      params: { directoryId: data.directoryId, spotCheckId },
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (canonicalType === 'management') {
    if (!ownerOperation) {
      return alertFallback(data, canonicalType, 'This notification is not available for your account.', false);
    }
    const targetEmployeeId = firstId(data.entityId, data.targetId, data.relatedId);
    return {
      route: 'EmployeeManagement',
      params: targetEmployeeId ? { employeeId: targetEmployeeId } : {},
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (['request', 'approval', 'rejection', 'day_off_request', 'leave_request', 'annual_leave'].includes(canonicalType)) {
    const requestId = firstId(data.requestId, data.entityId, data.targetId, data.relatedId);
    if (!requestId) return alertFallback(data, canonicalType, 'This item is no longer available.');
    return {
      route: 'RequestDetails',
      params: { requestId },
      entityCollection: 'requests',
      entityId: requestId,
      sensitive: true,
      authorized: true,
      canonicalType,
    };
  }

  if (!manager && data.targetRoute === 'EmployeeManagement') {
    return alertFallback(data, canonicalType, 'This notification is not available for your account.', false);
  }
  return alertFallback(data, canonicalType);
}

export function notificationEntityId(data: any) {
  const normalized = normalizePendingNotification(data, { createdAt: 0, expiresAt: 0 });
  const target = resolveNotificationRoute(normalized, data?.role || 'owner', data?.employeeId || '');
  return firstId(
    target.entityId,
    target.params?.requestId,
    target.params?.evaluationId,
    target.params?.spotCheckId,
    target.params?.bookingId,
    target.params?.swapId,
    target.params?.eventId,
    target.params?.activityId,
    target.params?.sessionId,
    target.params?.entityId,
    target.params?.notificationId,
  );
}

export function routeContextEntityId(params?: Record<string, any>) {
  return firstId(
    params?.requestId,
    params?.evaluationId,
    params?.spotCheckId,
    params?.bookingId,
    params?.swapId,
    params?.eventId,
    params?.activityId,
    params?.sessionId,
    params?.notificationId,
    params?.targetId,
    params?.timeBackRequestId,
    params?.claimId,
    params?.entityId,
    params?.params?.requestId,
    params?.params?.bookingId,
    params?.params?.swapId,
    params?.params?.eventId,
    params?.params?.activityId,
    params?.params?.sessionId,
  );
}

export function notificationMatchesCurrentEntity(data: any, currentRoute: string, currentEntityId: string) {
  const inferredRole = ['AccessRequests', 'EmployeeManagement', 'SwapApprovals'].includes(text(currentRoute))
    ? 'owner'
    : (data?.role || 'employee');
  const target = resolveNotificationRoute(data, inferredRole, data?.employeeId || '');
  const targetId = notificationEntityId(data);
  const leafRoute = target.route === 'MainTabs'
    ? text(target.params?.screen)
    : target.route;
  return Boolean(
    targetId
      && leafRoute === text(currentRoute)
      && targetId === text(currentEntityId),
  );
}
