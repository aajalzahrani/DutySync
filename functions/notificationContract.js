"use strict";

const CANONICAL_NOTIFICATION_TYPES = Object.freeze([
  "access_request",
  "request",
  "approval",
  "rejection",
  "day_off_request",
  "leave_request",
  "annual_leave",
  "booking",
  "swap",
  "event",
  "educational_activity",
  "educational_session_reminder",
  "attendance",
  "time_balance",
  "trainer_updated",
  "orientee_matching",
  "orientee_matching_review",
  "management",
  "daily_clinical_progress",
  "personnel",
  "broadcast",
  "load_stats_reminder",
  "manpower_needed",
  "technical_support",
  "schedule_sync",
]);

const TYPE_ALIASES = Object.freeze({
  access_request: "access_request",
  request: "request",
  request_approved: "approval",
  approved: "approval",
  approval: "approval",
  request_rejected: "rejection",
  rejected: "rejection",
  rejection: "rejection",
  day_off_request: "day_off_request",
  leave_request: "leave_request",
  annual_leave: "annual_leave",
  booking: "booking",
  swap: "swap",
  event: "event",
  educational_activity: "educational_activity",
  educational_course_enrollment: "educational_activity",
  educational_activity_updated: "educational_activity",
  educational_activity_cancelled: "educational_activity",
  educational_session_cancelled: "educational_activity",
  educational_session_reminder: "educational_session_reminder",
  educational_attendance_request: "attendance",
  attendance: "attendance",
  time_balance: "time_balance",
  coverage: "time_balance",
  time_back: "time_balance",
  trainer_updated: "trainer_updated",
  orientee_matching: "orientee_matching",
  orientee_matching_review: "orientee_matching_review",
  management: "management",
  daily_clinical_progress: "daily_clinical_progress",
  daily_progress: "daily_clinical_progress",
  personnel: "personnel",
  personnel_expiry: "personnel",
  personnel_queue: "personnel",
  broadcast: "broadcast",
  load_stats_reminder: "load_stats_reminder",
  load_stats: "load_stats_reminder",
  manpower_needed: "manpower_needed",
  technical_support: "technical_support",
  schedule_sync: "schedule_sync",
  schedule_sync_log: "schedule_sync",
  roster_sync: "schedule_sync",
  roster_upload: "schedule_sync",
});

const ALLOWED_ROUTES_BY_TYPE = Object.freeze({
  access_request: ["AccessRequests"],
  request: ["MainTabs"],
  approval: ["MainTabs"],
  rejection: ["MainTabs"],
  day_off_request: ["MainTabs"],
  leave_request: ["MainTabs"],
  annual_leave: ["MainTabs"],
  booking: ["Bookings"],
  swap: ["SwapInbox", "SwapApprovals"],
  event: ["Events"],
  educational_activity: ["EducationalActivityDetails"],
  educational_session_reminder: ["EducationalActivityDetails"],
  attendance: ["EducationalActivityDetails", "PreceptorChangeRequest"],
  time_balance: ["TimeBalance"],
  trainer_updated: ["Alerts"],
  orientee_matching: ["Alerts"],
  orientee_matching_review: ["Alerts"],
  management: ["EmployeeManagement", "Alerts"],
  daily_clinical_progress: ["DailyClinicalProgress", "MyEvaluationDetails", "EducatorHub", "Alerts"],
  personnel: ["PersonnelFile", "StaffPersonnelFileLookupScreen", "Alerts"],
  broadcast: ["Alerts"],
  load_stats_reminder: ["LoadStats"],
  manpower_needed: ["Alerts"],
  technical_support: ["ProfileGroupDetail"],
  schedule_sync: [],
});

const DEFAULT_ROUTES = Object.freeze(Object.fromEntries(
  Object.entries(ALLOWED_ROUTES_BY_TYPE).map(([type, routes]) => [type, routes[0] || ""]),
));

function text(value) {
  return String(value ?? "").trim();
}

function normalizeNotificationType(value) {
  const normalized = text(value).toLowerCase().replace(/[\s-]+/g, "_");
  return TYPE_ALIASES[normalized] || "broadcast";
}

function allowedTargetRoute(type, requestedRoute) {
  const canonicalType = normalizeNotificationType(type);
  const requested = text(requestedRoute);
  const allowed = ALLOWED_ROUTES_BY_TYPE[canonicalType] || [];
  return allowed.includes(requested) ? requested : DEFAULT_ROUTES[canonicalType];
}

function notificationEntityId(type, data = {}) {
  const canonicalType = normalizeNotificationType(type);
  if (canonicalType === "access_request" || ["request", "approval", "rejection", "day_off_request", "leave_request", "annual_leave"].includes(canonicalType)) {
    return text(data.requestId || data.entityId || data.targetId || data.relatedId);
  }
  if (canonicalType === "booking") return text(data.bookingId || data.entityId || data.targetId || data.relatedId);
  if (canonicalType === "swap") return text(data.swapId || data.entityId || data.targetId || data.relatedId);
  if (canonicalType === "event") return text(data.eventId || data.entityId || data.targetId || data.relatedId);
  if (["educational_activity", "educational_session_reminder", "attendance"].includes(canonicalType)) {
    return text(data.activityId || data.entityId || data.relatedId || data.targetId);
  }
  if (canonicalType === "time_balance") return text(data.entityId || data.targetId || data.relatedId || data.opportunityId || data.claimId || data.timeBackRequestId);
  return text(data.entityId || data.targetId || data.relatedId);
}

function buildCanonicalNotificationFields({
  type,
  recipientEmployeeId,
  recipientAuthUid,
  recipientEmployeeDocumentId,
  recipientEmployeeIdExact,
  entityType,
  entityId,
  targetRoute,
  data = {},
}) {
  const canonicalType = normalizeNotificationType(type);
  const exactId = text(recipientEmployeeIdExact || data.recipientEmployeeIdExact);
  const authUid = text(recipientAuthUid || data.recipientAuthUid);
  const documentId = text(recipientEmployeeDocumentId || data.recipientEmployeeDocumentId);
  const schemaVersion = authUid || documentId || exactId ? 2 : 1;
  const canonicalEntityId = notificationEntityId(canonicalType, {
    ...data,
    entityId,
  });
  const canonicalEntityType = text(entityType || data.entityType || data.targetType || canonicalType);
  const route = allowedTargetRoute(canonicalType, targetRoute || data.targetRoute);
  const hidden = canonicalType === "schedule_sync";
  const entityRequired = new Set([
    "access_request",
    "request",
    "approval",
    "rejection",
    "day_off_request",
    "leave_request",
    "annual_leave",
    "booking",
    "swap",
    "event",
    "educational_activity",
    "educational_session_reminder",
    "attendance",
    "time_balance",
    "manpower_needed",
    "technical_support",
    "personnel",
  ]);
  if (!text(recipientEmployeeId)) throw new Error("Notification recipient is required.");
  if (entityRequired.has(canonicalType) && !canonicalEntityId) {
    throw new Error(`Notification entity is required for ${canonicalType}.`);
  }
  return {
    type: canonicalType,
    recipientAuthUid: authUid || null,
    recipientEmployeeDocumentId: documentId || null,
    recipientEmployeeIdExact: exactId,
    recipientIdentitySchemaVersion: schemaVersion,
    entityType: canonicalEntityType,
    entityId: canonicalEntityId,
    targetType: canonicalEntityType,
    targetId: canonicalEntityId,
    relatedId: text(data.relatedId || canonicalEntityId),
    targetRoute: route,
    hiddenFromAlerts: hidden,
    shouldPush: hidden ? false : data.shouldPush,
  };
}

module.exports = {
  ALLOWED_ROUTES_BY_TYPE,
  CANONICAL_NOTIFICATION_TYPES,
  buildCanonicalNotificationFields,
  allowedTargetRoute,
  normalizeNotificationType,
  notificationEntityId,
};
