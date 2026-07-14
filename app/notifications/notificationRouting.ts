export type NotificationRouteTarget = {
  route: string;
  params: Record<string, any>;
  entityCollection?: string;
  entityId?: string;
  sensitive: boolean;
};

export type PendingNotificationResponse = {
  responseId: string;
  notificationId: string;
  recipientEmployeeId: string;
  type: string;
  requestId: string;
  bookingId: string;
  swapId: string;
  eventId: string;
  targetId: string;
  status: string;
  createdAt: number;
  expiresAt: number;
};

function text(value: any) {
  return String(value || '').trim();
}

export function responseIdentity(response: any) {
  const request = response?.notification?.request;
  return text(response?.actionIdentifier || '') + ':' + text(request?.identifier || request?.content?.data?.notificationId || response?.notification?.date || '');
}

export function minimalPendingResponse(response: any): PendingNotificationResponse {
  const request = response?.notification?.request;
  const data = request?.content?.data || {};
  const createdAt = Date.now();
  return {
    responseId: responseIdentity(response),
    notificationId: text(data.notificationId || request?.identifier),
    recipientEmployeeId: text(data.recipientEmployeeId),
    type: text(data.type || data.eventType).toLowerCase(),
    requestId: text(data.requestId),
    bookingId: text(data.bookingId),
    swapId: text(data.swapId),
    eventId: text(data.eventId),
    targetId: text(data.targetId),
    status: text(data.status).toLowerCase(),
    createdAt,
    expiresAt: createdAt + 24 * 60 * 60 * 1000,
  };
}

export function resolveNotificationRoute(data: PendingNotificationResponse, role: string, employeeId: string): NotificationRouteTarget {
  const type = text(data.type).toLowerCase();
  if (type === 'trainer_updated' || type === 'broadcast' || type === 'orientee_matching' || type === 'orientee_matching_review') {
    return { route: 'Alerts', params: { notificationId: data.notificationId }, entityCollection: 'notifications', entityId: data.notificationId, sensitive: false };
  }
  if (type === 'access_request') {
    return { route: 'AccessRequests', params: { requestId: data.requestId || data.targetId }, entityCollection: 'accessRequests', entityId: data.requestId || data.targetId, sensitive: true };
  }
  if (type === 'booking') {
    return { route: 'Bookings', params: { bookingId: data.bookingId || data.targetId }, entityCollection: 'bookings', entityId: data.bookingId || data.targetId, sensitive: true };
  }
  if (type === 'swap') {
    const operationReview = ['owner', 'operation'].includes(role) && (data.status.includes('pending_supervisor') || data.status.includes('operation'));
    return { route: operationReview ? 'SwapApprovals' : 'SwapInbox', params: { swapId: data.swapId || data.targetId }, entityCollection: 'swaps', entityId: data.swapId || data.targetId, sensitive: true };
  }
  if (type === 'event') {
    return { route: 'Events', params: { eventId: data.eventId || data.targetId }, entityCollection: 'shiftEvents', entityId: data.eventId || data.targetId, sensitive: true };
  }
  if (['request', 'approval', 'rejection', 'day_off_request', 'leave_request', 'annual_leave'].includes(type)) {
    const requestId = data.requestId || data.targetId;
    return { route: 'MainTabs', params: { screen: 'RequestsTab', params: { requestId } }, entityCollection: 'requests', entityId: requestId, sensitive: true };
  }
  return { route: 'Alerts', params: { notificationId: data.notificationId }, sensitive: false };
}

export function notificationMatchesCurrentEntity(data: any, currentRoute: string, currentEntityId: string) {
  const pending: PendingNotificationResponse = {
    responseId: '', notificationId: text(data?.notificationId), recipientEmployeeId: text(data?.recipientEmployeeId), type: text(data?.type).toLowerCase(),
    requestId: text(data?.requestId), bookingId: text(data?.bookingId), swapId: text(data?.swapId), eventId: text(data?.eventId), targetId: text(data?.targetId), status: text(data?.status), createdAt: 0, expiresAt: 0,
  };
  const route = resolveNotificationRoute(pending, '', '');
  const entityId = text(route.entityId || pending.notificationId);
  return !!entityId && route.route === currentRoute && entityId === text(currentEntityId);
}
