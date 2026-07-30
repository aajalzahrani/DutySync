import {
  normalizeNotificationType,
  resolveNotificationRoute,
  type CanonicalNotificationType,
} from './notificationRouting';

type ClientNotificationDocumentInput = {
  recipientEmployeeId: string;
  recipientAuthUid?: string;
  recipientEmployeeDocumentId?: string;
  recipientEmployeeIdExact?: string;
  type: string;
  title: string;
  body: string;
  createdAt: any;
  status?: string;
  entityType?: string;
  entityId?: string;
  requestId?: string;
  bookingId?: string;
  swapId?: string;
  eventId?: string;
  activityId?: string;
  sessionId?: string;
  relatedId?: string;
  shouldPush?: boolean;
  delivery?: { inApp: boolean; push: boolean };
  extra?: Record<string, any>;
};

function text(value: any) {
  return String(value ?? '').trim();
}

function exactEmployeeId(value: any) {
  return text(value).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

function specializedIds(type: CanonicalNotificationType, entityId: string) {
  if (type === 'access_request' || ['request', 'approval', 'rejection', 'day_off_request', 'leave_request', 'annual_leave'].includes(type)) {
    return { requestId: entityId };
  }
  if (type === 'booking') return { bookingId: entityId };
  if (type === 'swap') return { swapId: entityId };
  if (type === 'event') return { eventId: entityId };
  if (['educational_activity', 'educational_session_reminder', 'attendance'].includes(type)) {
    return { activityId: entityId };
  }
  return {};
}

export function buildClientNotificationDocument(input: ClientNotificationDocumentInput) {
  const recipientEmployeeId = text(input.recipientEmployeeId);
  if (!recipientEmployeeId) throw new Error('Notification recipient is required.');
  if (!text(input.title) || !text(input.body)) throw new Error('Notification title and body are required.');
  if (input.createdAt === null || input.createdAt === undefined) throw new Error('Notification createdAt is required.');
  const type = normalizeNotificationType(input.type);
  const explicitIds = {
    requestId: text(input.requestId),
    bookingId: text(input.bookingId),
    swapId: text(input.swapId),
    eventId: text(input.eventId),
    activityId: text(input.activityId),
    sessionId: text(input.sessionId),
  };
  const entityId = text(
    input.entityId
      || explicitIds.requestId
      || explicitIds.bookingId
      || explicitIds.swapId
      || explicitIds.eventId
      || explicitIds.activityId
      || input.relatedId,
  );
  const entityType = text(input.entityType || type);
  if ([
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
  ].includes(type) && !entityId) {
    throw new Error(`Notification entity is required for ${type}.`);
  }
  const contractRole = ['access_request', 'management', 'orientee_matching_review'].includes(type)
    ? 'owner'
    : 'employee';
  const route = resolveNotificationRoute({
    type,
    entityType,
    entityId,
    ...explicitIds,
    relatedId: text(input.relatedId || entityId),
    status: text(input.status),
  }, contractRole, recipientEmployeeId);
  const hidden = type === 'schedule_sync';
  const recipientAuthUid = text(input.recipientAuthUid);
  const recipientEmployeeDocumentId = text(input.recipientEmployeeDocumentId);
  const recipientEmployeeIdExact = exactEmployeeId(input.recipientEmployeeIdExact);
  const identitySchemaVersion = recipientAuthUid || recipientEmployeeDocumentId || recipientEmployeeIdExact
    ? 2
    : 1;
  return {
    ...(input.extra || {}),
    userId: recipientEmployeeId,
    employeeId: recipientEmployeeId,
    recipientEmployeeId,
    recipientAuthUid: recipientAuthUid || null,
    recipientEmployeeDocumentId: recipientEmployeeDocumentId || null,
    recipientEmployeeIdExact,
    recipientIdentitySchemaVersion: identitySchemaVersion,
    type,
    title: text(input.title || 'DutySync'),
    message: text(input.body),
    body: text(input.body),
    status: text(input.status).toLowerCase(),
    entityType,
    entityId,
    targetType: entityType,
    targetId: entityId,
    targetRoute: hidden ? '' : route.route,
    relatedId: text(input.relatedId || entityId),
    ...explicitIds,
    ...specializedIds(type, entityId),
    read: false,
    isRead: false,
    hiddenFromAlerts: hidden,
    ...(hidden
      ? { shouldPush: false, delivery: { inApp: false, push: false } }
      : {
        ...(typeof input.shouldPush === 'boolean' ? { shouldPush: input.shouldPush } : {}),
        ...(input.delivery ? { delivery: input.delivery } : {}),
      }),
    createdAt: input.createdAt,
  };
}
