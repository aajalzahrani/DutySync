'use strict';

const EVENT_EMPLOYEE_RECIPIENT_TYPES = new Set([
  'sick_leave',
  'emergency_leave',
  'annual_leave',
  'death_leave',
  'accompany_leave',
  'overtime',
  'time_owing',
]);

function normalizeEventNotificationType(value) {
  return String(value || '').trim().toLowerCase();
}

function classifyEventNotificationRecipient(eventType) {
  const normalized = normalizeEventNotificationType(eventType);
  if (EVENT_EMPLOYEE_RECIPIENT_TYPES.has(normalized)) return 'employee';
  if (normalized === 'absence') return 'line_manager';
  return 'none';
}

function specializedEventPushContent(notification) {
  const type = normalizeEventNotificationType(notification?.type);
  const eventId = String(notification?.eventId || notification?.targetId || '').trim();
  const title = String(notification?.title || '').trim();
  const body = String(notification?.message || notification?.body || '').trim();
  if (type !== 'event' || !eventId || !title || !body) return null;
  return { title, body };
}

function pushContentForNotification(notification, title, body) {
  const type = String(notification?.type || '').trim().toLowerCase();
  if (notification?.pushTitle || notification?.pushBody) {
    return {
      title: String(notification.pushTitle || title || 'DutySync'),
      body: String(notification.pushBody || 'A DutySync update is available.'),
    };
  }
  if (type === 'request' || type === 'approval' || type === 'rejection' || type === 'access_request') {
    return {
      title: type === 'access_request' ? 'New Access Request' : 'Request Updated',
      body: type === 'access_request' ? 'A new access request is waiting for review.' : 'A request was updated.',
    };
  }
  if (type === 'booking') return { title: 'Booking Updated', body: 'A booking was updated.' };
  if (type === 'swap') return { title: 'Swap Updated', body: 'A swap request was updated.' };
  if (type === 'event') {
    return specializedEventPushContent(notification)
      || { title: 'Shift Event Updated', body: 'A shift event was updated.' };
  }
  if (type === 'trainer_updated') return { title: 'Preceptor Updated', body };
  return {
    title: String(title || 'DutySync'),
    body: String(body || 'A DutySync update is available.'),
  };
}

module.exports = {
  EVENT_EMPLOYEE_RECIPIENT_TYPES,
  classifyEventNotificationRecipient,
  normalizeEventNotificationType,
  pushContentForNotification,
  specializedEventPushContent,
};
