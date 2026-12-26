"use strict";
const {FieldValue} = require('firebase-admin/firestore');
const {createHash} = require('node:crypto');
const {assertNoAdministrativeClosure} = require('./historicalAdministrativeClosure');
const {verifyCreateSelectionInTransaction} = require('./newEventSaveSelectionBridge');

const { classifyScheduleCode, getAmbulatoryOperationalAssignments, normalizeScheduleCode } = require("./shared/domain/scheduleCodes");
const { resolveActingSupervisorEffectiveAccess, resolveActingSupervisorInTransaction, slotAllowed } = require("./actingSupervisorAccess");
const { effectiveTrainerPool, resolveRelationships } = require("./traineeAttendance");
const { prepareEventActingMutation } = require("./shared/domain/manpowerEventActingMutation");
const {
  TRAINEE_EVENT_COVERAGE_COLLECTION,
  buildCoverageLayer,
  candidateRows,
  coverageDocumentId,
  coverageItemKey,
  eventNeedsTraineeCoverage,
  nextCoverageState,
  resolveEventCoverageRelationship,
} = require("./eventTraineeCoverage");

const ACTIVE_EVENT_STATUSES = new Set([
  "pending_operation_review",
  "approved_schedule_pending_update",
  "pending_line_manager_approval",
  "line_manager_approved",
  "schedule_updated_pending_line_manager_followup",
  "schedule_updated_pending_operation_closure",
  "schedule_updated_pending_line_manager_closure",
  "line_manager_followup_completed",
  "operation_closed",
  "line_manager_closed",
]);

const REMOVE_EVENT_TYPES = new Set([
  "sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave", "absence", "booking_leave",
  "eid_alfitr_leave", "eid_al_fitr_leave", "eid_fitr_leave", "eid_aladha_leave", "eid_al_adha_leave", "eid_adha_leave",
  "national_day_leave", "saudi_foundation_day_leave", "foundation_day_leave", "professional_leave", "marriage_leave",
  "paternity_leave", "maternity_leave", "maternity_extended_leave", "business_leave", "hajj_leave", "unpaid_leave",
]);
const ADD_EVENT_TYPES = new Set(["overtime", "time_owing"]);
const RECOGNIZED_CREATE_EVENT_TYPES = new Set([
  "sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave", "absence",
  "code_change", "early_leave", "late_coming", "overtime", "time_owing",
]);
const EVENT_TYPE_LABELS = Object.freeze({
  sick_leave: "Sick Leave",
  emergency_leave: "Emergency Leave",
  annual_leave: "Annual Leave",
  death_leave: "Death Leave",
  accompany_leave: "Accompany Leave",
  absence: "Absence",
  code_change: "Code Change",
  early_leave: "Early Leave",
  late_coming: "Late Coming",
  overtime: "Overtime",
  time_owing: "Time Owing",
});
const HR_FOLLOWUP_EVENT_TYPES = new Set([
  "sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave", "absence",
]);
const ATTENDANCE_CLOSURE_EVENT_TYPES = new Set(["early_leave", "late_coming"]);
const NON_AMENDABLE_STATUSES = new Set([
  "cancelled", "canceled", "rejected_schedule_pending_update", "line_manager_rejected", "rejected_by_operation",
]);
const AMBULATORY_CODE_CHANGE_TARGETS = new Set(getAmbulatoryOperationalAssignments().map((assignment) => assignment.code));
const SUPERVISOR_TARGETS_BY_GROUP = Object.freeze({
  cc: Object.freeze({ day: new Set(["AD", "PD", "DS"]), night: new Set(["AN", "PN", "NS"]) }),
  gc: Object.freeze({ day: new Set(["DS", "GDS"]), night: new Set(["NS", "GNS"]) }),
});
const CREATE_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);
const AMEND_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);
const EVENT_OPERATIONS_ROLES = new Set(["owner", "operation"]);
// Bulk remains a single authenticated callable request. Every selected Event
// receives its own server-authoritative transaction, revision and audit record.
const BULK_ACTIONS = new Set(["approve", "reject", "complete_follow_up", "close_early_late", "operation_close"]);
const BULK_MAX_EVENTS = 25;
const BULK_CONCURRENCY = 2;
const BULK_ACTOR_ROLES = new Set(["owner", "operation"]);
const MANAGER_REFERENCE_FIELDS = ["lineManagerId", "lineManagerEmployeeId", "lineManager"];
const LOCK_COLLECTION = "shiftEventOperationalLocks";
const COVERAGE_CLAIM_COLLECTION = "coverageClaims";
const COVERAGE_OPPORTUNITY_COLLECTION = "coverageOpportunities";
const TIME_BALANCE_COVERAGE_SOURCE = "time_balance_coverage";
const COVERAGE_LINK_MODE = "atomic_event";
const COVERAGE_LINK_SCHEDULE_STATUS = "confirmed_event";
const EVENT_LIFECYCLE_AUTOMATION_VERSION = "events_wave3_v1";
const SYSTEM_ACTOR_ID = "system";
const SYSTEM_ACTOR_NAME = "DutySync";
const MAX_TRANSACTION_WRITES = 450;
const TRAINEE_COVERAGE_ASSIGNMENT_LIMIT = 220;
const TRAINEE_COVERAGE_LOCK_LIMIT = 320;
const TRAINEE_EVENT_COVERAGE_STATE_LIMIT = 80;
const ROSTER_COVERAGE_TYPES = Object.freeze(["admin", "cc", "gc", "ambulatory"]);
const APPROVED_BOOKING_STATUSES = new Set(["approved", "confirmed", "accepted", "completed"]);
const BLOCKED_BOOKING_STATUSES = new Set(["pending", "rejected", "cancelled", "canceled", "withdrawn", "draft", "deleted", "confirmationsent"]);
const BOOKING_LEAVE_KEYS = new Set([
  "eidalfitr", "eidfitr", "eidaladha", "eidadha", "annualleave", "annual", "annualvacation", "vacation",
  "nationalday", "national", "saudifoundationday", "saudifoundingday", "foundationday", "foundingday",
  "professionalleave", "marriageleave", "paternityleave", "maternityleave", "maternityextendedleave",
  "studyexaminationleave", "studyleave", "examleave", "examinationleave", "educationalday",
  "businessleave", "business", "hajjleave", "hajj", "unpaidleave", "unpaid", "deputationleave", "deputation",
  "ef", "ea", "v", "nd", "fd", "pl", "ml", "ptl", "mtl", "mtel", "exl", "stl", "bl", "hl", "ul", "dl",
]);
const PERIOD_DAYS = 42;
const PERIOD_ANCHOR_UTC = Date.UTC(2026, 0, 11);

class ShiftEventMutationError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "ShiftEventMutationError";
    this.code = code;
    this.details = details;
  }
}

function cleanText(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeEventType(value) {
  return cleanText(value).toLowerCase();
}

function normalizeStatus(value) {
  return cleanText(value).toLowerCase();
}

function normalizeShift(value) {
  const text = cleanText(value).toLowerCase();
  if (text === "day" || text === "d") return "day";
  if (text === "night" || text === "n") return "night";
  return "";
}

function normalizeGroup(value) {
  const text = cleanText(value).toLowerCase();
  if (text === "critical_care" || text === "critical care") return "cc";
  if (text === "general_care" || text === "general care") return "gc";
  if (["cctt_bronch", "cctt bronch", "cctt+bronch", "cctt + bronch"].includes(text)) return "er";
  if (text === "cc" || text === "gc" || text === "er") return text;
  return text;
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(cleanText(value));
}

function addDaysIso(iso, amount) {
  if (!isIsoDate(iso)) return "";
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(amount || 0), 9, 0, 0));
  return date.toISOString().slice(0, 10);
}

function enumerateDates(startDate, endDate, explicitDates) {
  const explicit = Array.isArray(explicitDates)
    ? explicitDates.map(cleanText).filter(isIsoDate)
    : [];
  if (explicit.length) return Array.from(new Set(explicit));
  const start = cleanText(startDate);
  const end = cleanText(endDate) || start;
  if (!isIsoDate(start) || !isIsoDate(end) || end < start) return [];
  const dates = [];
  let cursor = start;
  while (cursor && cursor <= end) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

function eventAffectedDates(event) {
  return enumerateDates(event?.startDate, event?.endDate, event?.affectedDates);
}

function canonicalDraftDates(event, eventType) {
  const startDate = cleanText(event?.startDate);
  if (!isIsoDate(startDate)) {
    throw new ShiftEventMutationError("invalid_dates", "A valid operational start date is required.");
  }
  const normalizedType = normalizeEventType(eventType);
  const rawDuration = normalizedType === "code_change" ? 1 : Number(event?.durationDays);
  if (!Number.isInteger(rawDuration) || rawDuration <= 0) {
    throw new ShiftEventMutationError("invalid_duration", "Duration must be a positive whole number.");
  }
  const endDate = addDaysIso(startDate, rawDuration - 1);
  return { startDate, endDate, durationDays: rawDuration, affectedDates: enumerateDates(startDate, endDate) };
}

function eventKind(eventType) {
  const type = normalizeEventType(eventType);
  if (REMOVE_EVENT_TYPES.has(type)) return "remove";
  if (type === "code_change") return "move";
  if (ADD_EVENT_TYPES.has(type)) return "add";
  return "neutral";
}

function eventTypeLabel(eventType) {
  const type = normalizeEventType(eventType);
  return EVENT_TYPE_LABELS[type] || cleanText(eventType).replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()) || "Shift Event";
}

function eventClosureMetadata(eventType) {
  const type = normalizeEventType(eventType);
  if (HR_FOLLOWUP_EVENT_TYPES.has(type)) {
    return { requiresHrEntry: true, closurePath: "line_manager_rms_mawared_followup" };
  }
  if (type === "code_change") return { requiresHrEntry: false, closurePath: "operation_closure" };
  if (type === "early_leave" || type === "late_coming") return { requiresHrEntry: false, closurePath: "line_manager_closure" };
  if (type === "overtime" || type === "time_owing") {
    return { requiresHrEntry: false, closurePath: "operation_closed_or_completed_after_schedule_update" };
  }
  return { requiresHrEntry: false, closurePath: "operation_closure" };
}

function initialWorkflowMetadata(eventType) {
  const type = normalizeEventType(eventType);
  if (type === "code_change") {
    return { status: "approved_schedule_pending_update", requiresOperationApproval: false };
  }
  return { status: "pending_operation_review", requiresOperationApproval: true };
}

function isoDateTimeAtRiyadhHour(dateKey, hour) {
  if (!isIsoDate(dateKey)) return "";
  const hh = String(Math.max(0, Math.min(23, Number(hour) || 0))).padStart(2, "0");
  const parsed = new Date(`${dateKey}T${hh}:00:00+03:00`);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

function operationalShiftEndDueAt(event) {
  const endDate = cleanText(event?.endDate || event?.startDate);
  const shift = normalizeShift(event?.shift);
  if (!isIsoDate(endDate) || !shift) return "";
  if (shift === "night") return isoDateTimeAtRiyadhHour(addDaysIso(endDate, 1), 7);
  return isoDateTimeAtRiyadhHour(endDate, 19);
}

// Server-authoritative operation closure. Time Balance/Coverage uses its exact
// approved coverage endpoint; ordinary support Events use the Riyadh shift end.
function operationCloseDueAt(event) {
  if (!ADD_EVENT_TYPES.has(normalizeEventType(event?.eventType))) return null;
  const linkedCoverage = cleanText(event?.source).toLowerCase() === TIME_BALANCE_COVERAGE_SOURCE
    && cleanText(event?.coverageLinkMode).toLowerCase() === COVERAGE_LINK_MODE;
  const dueIso = linkedCoverage ? cleanText(event?.coverageEndAt) : operationalShiftEndDueAt(event);
  const due = Date.parse(dueIso);
  return dueIso && Number.isFinite(due) ? due : null;
}

function assertOperationCloseAllowed(event, role, nowMs) {
  const status = normalizeStatus(event?.status);
  if (!EVENT_OPERATIONS_ROLES.has(role) || !ADD_EVENT_TYPES.has(normalizeEventType(event?.eventType))
    || !['approved_schedule_pending_update', 'schedule_updated_pending_operation_closure'].includes(status)) {
    throw new ShiftEventMutationError('not_allowed', 'You cannot close this Event.');
  }
  const dueAt = operationCloseDueAt(event);
  if (dueAt === null || !Number.isFinite(nowMs) || nowMs < dueAt) {
    throw new ShiftEventMutationError('not_ready', 'This Event is not ready to close.');
  }
  return dueAt;
}

function codeChangeLifecycleDueAt(event) {
  const endDate = cleanText(event?.endDate || event?.startDate);
  const targetCode = normalizeScheduleCode(event?.newShiftCode || event?.code);
  const classified = classifyScheduleCode(targetCode, { rosterType: event?.area });
  if (isIsoDate(endDate) && classified.classification === "clinic" && classified.shift === "day" && classified.durationHours === 9) {
    return isoDateTimeAtRiyadhHour(endDate, 16);
  }
  return operationalShiftEndDueAt(event);
}

function followUpLifecycleDueDate(event) {
  const endDate = cleanText(event?.endDate || event?.startDate);
  return isIsoDate(endDate) ? addDaysIso(endDate, 14) : "";
}

function eventLifecycleSchedule(event) {
  const type = normalizeEventType(event?.eventType);
  const status = normalizeStatus(event?.status);
  if (["cancelled", "canceled", "rejected_schedule_pending_update", "line_manager_rejected", "rejected_by_operation", "operation_closed", "line_manager_closed", "line_manager_followup_completed", "completed", "closed"].includes(status)) {
    return { lifecycleDueAt: null, lifecycleStage: "complete", followUpDueDate: cleanText(event?.followUpDueDate) };
  }
  if (type === "code_change" && status === "approved_schedule_pending_update") {
    return {
      lifecycleDueAt: codeChangeLifecycleDueAt(event) || null,
      lifecycleStage: "auto_close_scheduled",
      followUpDueDate: "",
    };
  }
  if (ATTENDANCE_CLOSURE_EVENT_TYPES.has(type) && status === "approved_schedule_pending_update") {
    return {
      lifecycleDueAt: operationalShiftEndDueAt(event) || null,
      lifecycleStage: "line_manager_closure_scheduled",
      followUpDueDate: "",
    };
  }
  if (HR_FOLLOWUP_EVENT_TYPES.has(type) && ["approved_schedule_pending_update", "line_manager_approved"].includes(status)) {
    const dueDate = followUpLifecycleDueDate(event);
    return {
      lifecycleDueAt: dueDate ? isoDateTimeAtRiyadhHour(dueDate, 10) : null,
      lifecycleStage: "follow_up_scheduled",
      followUpDueDate: dueDate,
    };
  }
  if (status === "schedule_updated_pending_line_manager_followup") {
    return { lifecycleDueAt: null, lifecycleStage: "follow_up_due", followUpDueDate: cleanText(event?.followUpDueDate) };
  }
  if (ATTENDANCE_CLOSURE_EVENT_TYPES.has(type) && status === "schedule_updated_pending_line_manager_closure") {
    return { lifecycleDueAt: null, lifecycleStage: "line_manager_closure_due", followUpDueDate: "" };
  }
  return { lifecycleDueAt: null, lifecycleStage: "waiting", followUpDueDate: cleanText(event?.followUpDueDate) };
}

function applyEventLifecycleSchedule(event) {
  const schedule = eventLifecycleSchedule(event);
  return {
    ...event,
    lifecycleAutomationVersion: EVENT_LIFECYCLE_AUTOMATION_VERSION,
    lifecycleDueAt: schedule.lifecycleDueAt,
    lifecycleStage: schedule.lifecycleStage,
    followUpDueDate: schedule.followUpDueDate,
  };
}

function dueLifecycleTransition(event, nowIso) {
  const dueAt = cleanText(event?.lifecycleDueAt);
  if (!dueAt || !cleanText(nowIso) || dueAt > nowIso) return null;
  const type = normalizeEventType(event?.eventType);
  const status = normalizeStatus(event?.status);
  if (type === "code_change" && status === "approved_schedule_pending_update") {
    return {
      kind: "code_change_closed",
      patch: {
        status: "operation_closed",
        lifecycleDueAt: null,
        lifecycleStage: "complete",
        autoClosedAt: nowIso,
        lastAutomatedAction: "code_change_closed",
        lastAutomatedAt: nowIso,
        lastAutomatedBy: SYSTEM_ACTOR_ID,
        lastAutomatedByName: SYSTEM_ACTOR_NAME,
        lastAutomatedReason: "Operational shift ended",
      },
    };
  }
  if (HR_FOLLOWUP_EVENT_TYPES.has(type) && ["approved_schedule_pending_update", "line_manager_approved"].includes(status)) {
    return {
      kind: "follow_up_due",
      patch: {
        status: "schedule_updated_pending_line_manager_followup",
        followUpStatus: "due",
        followUpDueAt: dueAt,
        lifecycleDueAt: null,
        lifecycleStage: "follow_up_due",
        lastAutomatedAction: "follow_up_due",
        lastAutomatedAt: nowIso,
        lastAutomatedBy: SYSTEM_ACTOR_ID,
        lastAutomatedByName: SYSTEM_ACTOR_NAME,
        lastAutomatedReason: "Follow-up date reached",
      },
    };
  }
  if (ATTENDANCE_CLOSURE_EVENT_TYPES.has(type) && status === "approved_schedule_pending_update") {
    return {
      kind: "line_manager_closure_due",
      patch: {
        status: "schedule_updated_pending_line_manager_closure",
        lifecycleDueAt: null,
        lifecycleStage: "line_manager_closure_due",
        lastAutomatedAction: "line_manager_closure_due",
        lastAutomatedAt: nowIso,
        lastAutomatedBy: SYSTEM_ACTOR_ID,
        lastAutomatedByName: SYSTEM_ACTOR_NAME,
        lastAutomatedReason: "Operational shift ended",
      },
    };
  }
  return {
    kind: "stale_due",
    patch: { lifecycleDueAt: null, lifecycleStage: "waiting" },
  };
}

function isActiveEvent(event) {
  return ACTIVE_EVENT_STATUSES.has(normalizeStatus(event?.status)) && cleanText(event?.scheduleImpactStatus || "active").toLowerCase() !== "superseded";
}

function readMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
  if (typeof value.seconds === "number") return Number(value.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function coverageEventTypeForSettlement(value) {
  const settlement = cleanText(value).toLowerCase();
  if (settlement === "time_balance") return "time_owing";
  if (settlement === "overtime") return "overtime";
  return "";
}

function riyadhCoverageEventSlot(value) {
  const numeric = typeof value === "number" ? Number(value) : 0;
  const ms = Number.isFinite(numeric) && numeric > 0 ? numeric : readMillis(value);
  if (!ms) return { date: "", shift: "" };
  const local = new Date(ms + (3 * 60 * 60 * 1000));
  const date = [
    local.getUTCFullYear(),
    String(local.getUTCMonth() + 1).padStart(2, "0"),
    String(local.getUTCDate()).padStart(2, "0"),
  ].join("-");
  const hour = local.getUTCHours();
  return { date, shift: hour >= 19 || hour < 7 ? "night" : "day" };
}

function coverageLinkRequested(event) {
  return cleanText(event?.source).toLowerCase() === TIME_BALANCE_COVERAGE_SOURCE;
}

function canonicalCoverageEmployeeId(claim, canonicalEmployeeId) {
  const raw = cleanText(claim?.employeeIdNormalized || claim?.employeeId);
  return cleanText(canonicalEmployeeId ? canonicalEmployeeId(raw) : raw);
}

function assertCoverageEventMatchesClaim(event, claim, canonicalEmployeeId) {
  const expectedType = coverageEventTypeForSettlement(claim?.settlement);
  if (!expectedType || normalizeEventType(event?.eventType) !== expectedType) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This coverage request no longer matches the selected Event type. Reopen it from Time Balance.",
    );
  }

  const eventEmployeeId = cleanText(canonicalEmployeeId
    ? canonicalEmployeeId(event?.employeeIdNormalized || event?.employeeId)
    : (event?.employeeIdNormalized || event?.employeeId));
  const claimEmployeeId = canonicalCoverageEmployeeId(claim, canonicalEmployeeId);
  if (!eventEmployeeId || !claimEmployeeId || eventEmployeeId !== claimEmployeeId) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This coverage request belongs to a different employee. Reopen it from Time Balance.",
    );
  }

  const startMs = readMillis(claim?.startAt);
  const endMs = readMillis(claim?.endAt);
  const minutes = Math.round(Number(claim?.minutes || 0));
  if (!startMs || !endMs || endMs <= startMs || minutes <= 0) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This coverage request has invalid schedule details. Reopen it from Time Balance.",
    );
  }

  const slot = riyadhCoverageEventSlot(startMs);
  if (cleanText(event?.startDate) !== slot.date || normalizeShift(event?.shift) !== slot.shift) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "The approved coverage period changed. Reopen it from Time Balance.",
      { date: slot.date, shift: slot.shift },
    );
  }

  if (Math.abs((Number(event?.hours) * 60) - minutes) > 0.5) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "The approved coverage hours changed. Reopen it from Time Balance.",
    );
  }

  const eventOpportunityId = cleanText(event?.coverageOpportunityId);
  const claimOpportunityId = cleanText(claim?.opportunityId);
  if (eventOpportunityId && claimOpportunityId && eventOpportunityId !== claimOpportunityId) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This Event is linked to a different coverage request. Reopen it from Time Balance.",
    );
  }

  return { startMs, endMs, minutes, slot };
}

async function loadCoverageLinkContext({
  transaction,
  db,
  action,
  mutationType,
  eventRef,
  nextEvent,
  canonicalEmployeeId,
}) {
  if (!coverageLinkRequested(nextEvent)) return null;

  const claimId = cleanText(nextEvent?.coverageClaimId);
  if (!claimId) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This coverage Event is missing its approved request. Reopen it from Time Balance.",
    );
  }

  const claimRef = db.collection(COVERAGE_CLAIM_COLLECTION).doc(claimId);
  const claimSnap = await transaction.get(claimRef);
  if (!claimSnap.exists) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "The approved coverage request is no longer available. Reopen it from Time Balance.",
    );
  }
  const claim = claimSnap.data() || {};
  const claimStatus = cleanText(claim.status).toLowerCase();
  const scheduleStatus = cleanText(claim.scheduleStatus).toLowerCase();
  const linkedEventId = cleanText(claim.linkedEventId);
  const mode = action === "create" ? "create"
    : action === "amend" ? "amend"
      : mutationType === "cancel" ? "cancel"
        : "decision";

  if (mode === "create") {
    if (claimStatus !== "approved" || scheduleStatus !== "pending_event" || linkedEventId) {
      throw new ShiftEventMutationError(
        "coverage_link_conflict",
        "This coverage request was already changed or scheduled. Reopen it from Time Balance.",
      );
    }
  } else {
    if (claimStatus === "completed") {
      throw new ShiftEventMutationError(
        "coverage_link_conflict",
        "Completed coverage cannot be changed through the linked Shift Event.",
      );
    }
    if (claimStatus !== "confirmed" || scheduleStatus !== COVERAGE_LINK_SCHEDULE_STATUS || linkedEventId !== eventRef.id) {
      throw new ShiftEventMutationError(
        "coverage_link_conflict",
        "This Event is no longer linked to the active coverage request. Reopen Time Balance before changing it.",
      );
    }
  }

  const matching = mode === "cancel"
    ? {
      startMs: readMillis(claim.startAt),
      endMs: readMillis(claim.endAt),
      minutes: Math.round(Number(claim.minutes || 0)),
      slot: riyadhCoverageEventSlot(claim.startAt),
    }
    : assertCoverageEventMatchesClaim(nextEvent, claim, canonicalEmployeeId);

  const opportunityId = cleanText(claim.opportunityId);
  if (!opportunityId) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "The coverage opportunity is no longer available. Reopen it from Time Balance.",
    );
  }
  const opportunityRef = db.collection(COVERAGE_OPPORTUNITY_COLLECTION).doc(opportunityId);
  const opportunitySnap = await transaction.get(opportunityRef);
  const opportunityStatus = opportunitySnap.exists ? cleanText(opportunitySnap.data()?.status).toLowerCase() : "";
  if (!opportunitySnap.exists || ["cancelled", "canceled", "completed"].includes(opportunityStatus)) {
    throw new ShiftEventMutationError(
      "coverage_link_conflict",
      "This coverage opportunity is already closed. Reopen Time Balance before changing the Event.",
    );
  }

  return {
    mode,
    claimId,
    claimRef,
    claim,
    opportunityId,
    opportunityRef,
    ...matching,
  };
}

function eventSortTime(event) {
  return Math.max(readMillis(event?.updatedAt), readMillis(event?.createdAt));
}

function eventCreatedTime(event) {
  return readMillis(event?.createdAt) || readMillis(event?.updatedAt);
}

function codeChangeSequenceValue(event) {
  const value = Number(event?.codeChangeSequence);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function compareCodeChangeOrder(left, right) {
  const leftSequence = codeChangeSequenceValue(left);
  const rightSequence = codeChangeSequenceValue(right);
  if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
  if (leftSequence && !rightSequence) return 1;
  if (!leftSequence && rightSequence) return -1;
  return eventCreatedTime(left) - eventCreatedTime(right)
    || cleanText(left?.id).localeCompare(cleanText(right?.id), "en");
}

function normalizeBookingKey(value) {
  return cleanText(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

function isApprovedBookingStatus(value) {
  const key = normalizeBookingKey(value);
  if (!key || BLOCKED_BOOKING_STATUSES.has(key)) return false;
  // Exact approved states only: "unconfirmed" / "not approved" are not leave.
  return APPROVED_BOOKING_STATUSES.has(key);
}

function normalizeDateValue(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  if (typeof value.toDate === "function") return value.toDate().toISOString().slice(0, 10);
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function periodAbsoluteIndex(dateIso) {
  if (!isIsoDate(dateIso)) return 0;
  const [year, month, day] = dateIso.split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day);
  return Math.floor((utc - PERIOD_ANCHOR_UTC) / (PERIOD_DAYS * 86400000));
}

function periodStartUtc(index) {
  return PERIOD_ANCHOR_UTC + index * PERIOD_DAYS * 86400000;
}

function firstPeriodIndexOfYear(year) {
  const jan1Iso = `${year}-01-01`;
  const jan1Index = periodAbsoluteIndex(jan1Iso);
  const jan1StartYear = new Date(periodStartUtc(jan1Index)).getUTCFullYear();
  return jan1StartYear === year ? jan1Index : jan1Index + 1;
}

function periodLabelForDate(dateIso) {
  const index = periodAbsoluteIndex(dateIso);
  const start = new Date(periodStartUtc(index));
  const year = start.getUTCFullYear();
  const period = index - firstPeriodIndexOfYear(year) + 1;
  return `Period ${period} ${year}`;
}

function normalizeBookingSegments(raw) {
  const segments = Array.isArray(raw?.segments)
    ? raw.segments
    : Array.isArray(raw?.vacationDetails)
      ? raw.vacationDetails
      : [];
  return segments.map((segment) => ({
    leaveKey: normalizeBookingKey(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType),
    from: normalizeDateValue(segment?.from || segment?.startDate || raw?.startDate || raw?.from),
    to: normalizeDateValue(segment?.to || segment?.endDate || raw?.endDate || raw?.to || segment?.from || segment?.startDate),
    shift: normalizeShift(segment?.shift || segment?.shiftType || raw?.shift || ""),
  }));
}

function rosterPriority(value) {
  const type = normalizeGroup(value);
  if (type === "admin") return 1;
  if (type === "cc") return 2;
  if (type === "gc") return 3;
  if (type === "ambulatory") return 4;
  return 9;
}

function rosterAssignmentForDate(docs, date) {
  const candidates = docs.flatMap((entry) => {
    const shifts = entry?.shifts && typeof entry.shifts === "object" ? entry.shifts : {};
    const shift = shifts[date];
    if (!shift) return [];
    return [{
      code: normalizeScheduleCode(shift.code),
      rosterType: normalizeGroup(shift.rosterType || entry.rosterType),
      sortTime: Math.max(readMillis(entry.importedAt), readMillis(entry.uploadedAt), readMillis(entry.updatedAt), readMillis(entry.createdAt)),
      year: Number(shift.year || entry.year) || 0,
      period: Number(shift.period || entry.period) || 0,
    }];
  });
  candidates.sort((a, b) => b.sortTime - a.sortTime || b.year - a.year || b.period - a.period || rosterPriority(a.rosterType) - rosterPriority(b.rosterType));
  return candidates[0] || null;
}

function baseAssignmentForOperationalSlot(rosterDocs, date, shift) {
  const assignment = rosterAssignmentForDate(rosterDocs, date);
  if (!assignment) return codeIdentity("", "");
  const identity = codeIdentity(assignment.code, assignment.rosterType);
  if (!identity.code || identity.shift !== shift) return codeIdentity("", "");
  const classified = classifyScheduleCode(identity.code, { rosterType: identity.group || assignment.rosterType });
  return classified.isWorking === true ? identity : codeIdentity("", "");
}

function compareEvents(left, right) {
  return eventSortTime(right) - eventSortTime(left) || cleanText(right?.id).localeCompare(cleanText(left?.id), "en");
}

function codeIdentity(code, group) {
  const normalizedCode = normalizeScheduleCode(code);
  const normalizedGroup = normalizeGroup(group);
  const classified = classifyScheduleCode(normalizedCode, { rosterType: normalizedGroup });
  const resolvedGroup = normalizeGroup(classified.area || normalizedGroup);
  const shift = classified.shift === "night" ? "night" : classified.shift === "day" ? "day" : "";
  return {
    code: normalizedCode,
    group: resolvedGroup,
    shift,
    classification: cleanText(classified.classification),
    isSupervisor: classified.classification === "supervisor",
    displayLabel: cleanText(classified.displayLabel || normalizedCode),
  };
}

function eventTargetIdentity(event) {
  const kind = eventKind(event?.eventType);
  const code = kind === "move"
    ? normalizeScheduleCode(event?.newShiftCode || event?.code)
    : kind === "add"
      ? normalizeScheduleCode(event?.code || event?.newShiftCode)
      : "";
  return codeIdentity(code, event?.area);
}

function isAssignableOperationalTarget(target, kind) {
  if (!target?.code || !target?.group || !target?.shift) return false;
  if (target.isSupervisor) {
    if (kind !== "move" || (target.group !== "cc" && target.group !== "gc")) return false;
    return SUPERVISOR_TARGETS_BY_GROUP[target.group]?.[target.shift]?.has(target.code) === true;
  }
  if (kind === "move" && target.group === "ambulatory" && target.shift === "day") {
    return AMBULATORY_CODE_CHANGE_TARGETS.has(target.code);
  }
  const match = /^([DN])(\d+)$/.exec(target.code);
  if (!match) return false;
  const number = Number(match[2]);
  if (target.group === "cc") return number >= 1 && number <= 39;
  if (target.group === "gc") return number >= 1 && number <= 30;
  if (target.group === "er") return (number >= 40 && number <= 45) || number === 50;
  return false;
}

function eventAppliesToSlot(event, employeeIdNormalized, date, shift) {
  if (!isActiveEvent(event)) return false;
  if (cleanText(event?.employeeIdNormalized || event?.employeeId) !== employeeIdNormalized) return false;
  if (!eventAffectedDates(event).includes(date)) return false;
  const eventShift = normalizeShift(event?.shift);
  if (eventShift && eventShift !== shift) return false;
  return true;
}

function buildEmployeeSlotState(events, employeeIdNormalized, date, shift, baseAssignment = null) {
  const relevant = events.filter((event) => eventAppliesToSlot(event, employeeIdNormalized, date, shift));
  const moveEvents = relevant.filter((event) => eventKind(event.eventType) === "move").sort(compareCodeChangeOrder);
  const addEvents = relevant.filter((event) => eventKind(event.eventType) === "add").sort(compareEvents);
  const assignmentEvents = [...moveEvents, ...addEvents];
  const removeEvents = relevant.filter((event) => eventKind(event.eventType) === "remove").sort(compareEvents);
  const neutralEvents = relevant.filter((event) => eventKind(event.eventType) === "neutral").sort(compareEvents);
  const assignmentEvent = moveEvents.length ? moveEvents[moveEvents.length - 1] : addEvents[0] || null;
  const removeEvent = removeEvents[0] || null;
  const baseTarget = baseAssignment?.code && baseAssignment?.group && baseAssignment?.shift === shift
    ? codeIdentity(baseAssignment.code, baseAssignment.group)
    : codeIdentity("", "");
  const target = assignmentEvent ? eventTargetIdentity(assignmentEvent) : baseTarget;
  const effectiveReservedCode = removeEvent ? "" : target.code;
  const effectiveReservedGroup = removeEvent ? "" : target.group;
  return {
    relevant,
    moveEvents,
    addEvents,
    assignmentEvents,
    removeEvents,
    neutralEvents,
    assignmentEvent,
    removeEvent,
    baseTarget,
    underlyingReservedCode: target.code,
    underlyingReservedGroup: target.group,
    effectiveReservedCode,
    effectiveReservedGroup,
    hasConflict: addEvents.length > 1 || (addEvents.length > 0 && moveEvents.length > 0) || removeEvents.length > 1,
  };
}

function mutationConflictForCandidate(existingEvents, candidate, employeeIdNormalized, date, shift) {
  const sameSlot = existingEvents.filter((event) => eventAppliesToSlot(event, employeeIdNormalized, date, shift));
  const candidateType = normalizeEventType(candidate.eventType);
  const candidateKind = eventKind(candidateType);
  const exactDuplicate = candidateType === "code_change"
    ? null
    : sameSlot.find((event) => normalizeEventType(event.eventType) === candidateType);
  if (exactDuplicate) {
    return {
      code: "duplicate_event",
      message: "An active Event of this type already exists for the employee on this operational shift.",
      eventId: exactDuplicate.id,
      eventType: exactDuplicate.eventType,
      date,
      shift,
    };
  }
  const moves = sameSlot.filter((event) => eventKind(event.eventType) === "move");
  const adds = sameSlot.filter((event) => eventKind(event.eventType) === "add");
  const removes = sameSlot.filter((event) => eventKind(event.eventType) === "remove");
  if (candidateKind === "move") {
    if (removes.length) {
      return {
        code: "employee_unavailable",
        message: "The employee is unavailable on this operational shift. Resolve the active Leave/Absence first.",
        eventId: removes[0].id,
        eventType: removes[0].eventType,
        date,
        shift,
      };
    }
    if (adds.length) {
      return {
        code: "employee_assignment_conflict",
        message: "The employee already has an active added assignment on this operational shift.",
        eventId: adds[0].id,
        eventType: adds[0].eventType,
        date,
        shift,
      };
    }
  }
  if (candidateKind === "add") {
    if (removes.length) {
      return {
        code: "employee_unavailable",
        message: "The employee is unavailable on this operational shift. Resolve the active Leave/Absence first.",
        eventId: removes[0].id,
        eventType: removes[0].eventType,
        date,
        shift,
      };
    }
    const assignment = [...moves, ...adds];
    if (assignment.length) {
      return {
        code: "employee_assignment_conflict",
        message: "The employee already has an active assignment-changing Event on this operational shift.",
        eventId: assignment[0].id,
        eventType: assignment[0].eventType,
        date,
        shift,
      };
    }
  }
  if (candidateKind === "remove" && removes.length) {
    return {
      code: "employee_remove_conflict",
      message: "The employee already has an active Leave/Absence on this operational shift.",
      eventId: removes[0].id,
      eventType: removes[0].eventType,
      date,
      shift,
    };
  }
  return null;
}

function employeeLockId(employeeIdNormalized, date, shift) {
  return `employee__${employeeIdNormalized}__${date}__${shift}`;
}

function codeLockId(group, code, date, shift) {
  const safeGroup = normalizeGroup(group) || "unknown";
  const safeCode = normalizeScheduleCode(code).replace(/[^A-Z0-9]/g, "_") || "unknown";
  return `code__${safeGroup}__${safeCode}__${date}__${shift}`;
}

function revisionDocId(revision) {
  return String(Math.max(1, Number(revision) || 1)).padStart(6, "0");
}

function fieldChanged(before, after, field) {
  return JSON.stringify(before?.[field] ?? null) !== JSON.stringify(after?.[field] ?? null);
}

function changedEventFields(before, after) {
  const fields = [
    "eventType", "eventTypeLabel", "status", "requiresOperationApproval", "affectsCoverage",
    "requiresHrEntry", "hrEntryStatus", "closurePath", "followUpStatus", "scheduleImpactStatus",
    "startDate", "endDate", "affectedDates", "durationDays", "shift", "area", "originalArea",
    "originalShiftCode", "newShiftCode", "code", "hours", "reason", "notes", "scheduleAssignment",
    "codeChangeSequence", "source", "coverageClaimId", "coverageOpportunityId", "coverageLinkMode",
    "approvalSource", "scheduleLinkedAt", "scheduleLinkedBy", "scheduleLinkedByName",
    "traineeCoverageRequired", "traineeCoverageAssignments",
  ];
  return fields.filter((field) => fieldChanged(before, after, field));
}

function sanitizeCreateEvent(raw, actor, serverTimestamp, canonicalEmployeeId) {
  const event = { ...(raw && typeof raw === "object" ? raw : {}) };
  [
    "id", "operationalRevision", "amendmentCount",
    "createdAt", "createdBy", "createdByName",
    "updatedAt", "updatedBy", "updatedByName",
    "approvedAt", "approvedBy", "approvedByName",
    "rejectedAt", "rejectedBy", "rejectedByName",
    "cancelledAt", "cancelledBy", "cancelledByName",
    "lastAmendedAt", "lastAmendedBy", "lastAmendedByName",
    "coverageLinkMode", "approvalSource",
    "scheduleLinkedAt", "scheduleLinkedBy", "scheduleLinkedByName",
    "lifecycleAutomationVersion", "lifecycleDueAt", "lifecycleStage", "followUpDueDate", "followUpDueAt",
    "followUpCompletedAt", "followUpCompletedBy", "followUpCompletedByName",
    "autoClosedAt", "lastAutomatedAction", "lastAutomatedAt", "lastAutomatedBy", "lastAutomatedByName", "lastAutomatedReason",
    "lineManagerClosedAt", "lineManagerClosedBy", "lineManagerClosedByName",
    "traineeCoverageRequired", "traineeCoverageAssignments", "traineeCoveragePlan",
  ].forEach((field) => delete event[field]);
  const eventType = normalizeEventType(event.eventType);
  const employeeId = cleanText(event.employeeId);
  const employeeIdNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(employeeId) : (event.employeeIdNormalized || employeeId));
  const shift = normalizeShift(event.shift);
  const draftDates = canonicalDraftDates(event, eventType);
  const affectedDates = draftDates.affectedDates;
  if (!employeeId || !employeeIdNormalized) throw new ShiftEventMutationError("invalid_employee", "Employee ID is required.");
  if (!eventType || !RECOGNIZED_CREATE_EVENT_TYPES.has(eventType)) {
    throw new ShiftEventMutationError("invalid_event_type", "Select a recognized Shift Event type.");
  }
  if (!shift) throw new ShiftEventMutationError("invalid_shift", "Day or Night shift is required.");
  if (!affectedDates.length) throw new ShiftEventMutationError("invalid_dates", "A valid operational date is required.");
  const target = eventTargetIdentity(event);
  if (["move", "add"].includes(eventKind(eventType))) {
    const kind = eventKind(eventType);
    if (!target.code) throw new ShiftEventMutationError("target_code_missing", "Select an operational shift code.");
    if (target.shift && target.shift !== shift) {
      throw new ShiftEventMutationError("target_shift_mismatch", `The selected ${target.code} code belongs to the ${target.shift} shift.`);
    }
    if (!isAssignableOperationalTarget(target, kind)) {
      throw new ShiftEventMutationError("target_code_invalid", "Select an available operational shift code from the approved catalog.");
    }
  }
  if (eventKind(eventType) === "add") {
    const hours = Number(event.hours);
    if (!Number.isFinite(hours) || hours <= 0) {
      throw new ShiftEventMutationError("invalid_hours", "Hours must be greater than zero.");
    }
    event.hours = hours;
  }
  const now = serverTimestamp;
  const workflow = initialWorkflowMetadata(eventType);
  const closure = eventClosureMetadata(eventType);
  const kind = eventKind(eventType);
  return {
    ...event,
    employeeId,
    employeeIdNormalized,
    eventType,
    eventTypeLabel: eventTypeLabel(eventType),
    status: workflow.status,
    requiresOperationApproval: workflow.requiresOperationApproval,
    requiresHrEntry: closure.requiresHrEntry,
    hrEntryStatus: closure.requiresHrEntry ? "pending" : "not_required",
    closurePath: closure.closurePath,
    affectsCoverage: eventType !== "early_leave" && eventType !== "late_coming",
    followUpStatus: "not_started",
    codeChangeSequence: 0,
    startDate: draftDates.startDate,
    endDate: draftDates.endDate,
    affectedDates,
    durationDays: draftDates.durationDays,
    shift,
    area: ["move", "add"].includes(kind) ? target.group : cleanText(event.area).toLowerCase(),
    originalArea: cleanText(event.originalArea).toLowerCase(),
    originalShiftCode: normalizeScheduleCode(event.originalShiftCode),
    newShiftCode: kind === "move" ? normalizeScheduleCode(event.newShiftCode) : "",
    code: kind === "add" ? normalizeScheduleCode(event.code) : "",
    hours: kind === "add" ? Number(event.hours) : 0,
    traineeCoverageRequired: false,
    traineeCoverageAssignments: [],
    scheduleImpactStatus: "active",
    operationalRevision: 1,
    amendmentCount: 0,
    createdAt: now,
    createdBy: actor.employeeId,
    createdByName: actor.name,
    updatedAt: now,
    updatedBy: actor.employeeId,
    updatedByName: actor.name,
  };
}

function sanitizeAmendEvent(current, raw, actor, serverTimestamp, canonicalEmployeeId) {
  const event = { ...(raw && typeof raw === "object" ? raw : {}) };
  const currentType = normalizeEventType(current.eventType);
  const requestedType = normalizeEventType(event.eventType || currentType);
  const typeChanged = requestedType !== currentType;
  if (!requestedType || (typeChanged && !RECOGNIZED_CREATE_EVENT_TYPES.has(requestedType))) {
    throw new ShiftEventMutationError("invalid_event_type", "Select a recognized Shift Event type.");
  }

  const incomingEmployee = cleanText(event.employeeId || current.employeeId);
  const incomingNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(incomingEmployee) : (event.employeeIdNormalized || current.employeeIdNormalized || incomingEmployee));
  const currentEmployee = cleanText(current.employeeId);
  const currentNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(currentEmployee) : (current.employeeIdNormalized || currentEmployee));
  if (incomingNormalized !== currentNormalized) {
    throw new ShiftEventMutationError("employee_locked", "Employee cannot be changed during an amendment.");
  }

  const amendableFields = [
    "startDate", "endDate", "affectedDates", "durationDays", "shift", "area", "originalArea",
    "originalShiftCode", "newShiftCode", "code", "hours", "reason", "notes",
    "scheduleAssignment",
  ];
  const amendPatch = {};
  amendableFields.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(event, field)) amendPatch[field] = event[field];
  });

  const next = {
    ...current,
    ...amendPatch,
    employeeId: cleanText(current.employeeId),
    employeeIdNormalized: currentNormalized,
    eventType: requestedType,
    createdAt: current.createdAt,
    createdBy: current.createdBy,
    createdByName: current.createdByName,
  };
  // Document identity belongs to the reference, not an undefined Firestore field.
  delete next.id;
  const shift = normalizeShift(next.shift);
  const draftDates = canonicalDraftDates(next, requestedType);
  const affectedDates = draftDates.affectedDates;
  if (!shift) throw new ShiftEventMutationError("invalid_shift", "Day or Night shift is required.");
  if (!affectedDates.length) throw new ShiftEventMutationError("invalid_dates", "A valid operational date is required.");

  const kind = eventKind(requestedType);
  const target = eventTargetIdentity(next);
  if (["move", "add"].includes(kind)) {
    if (!target.code) throw new ShiftEventMutationError("target_code_missing", "Select an operational shift code.");
    if (target.shift && target.shift !== shift) {
      throw new ShiftEventMutationError("target_shift_mismatch", `The selected ${target.code} code belongs to the ${target.shift} shift.`);
    }
    if (!isAssignableOperationalTarget(target, kind)) {
      throw new ShiftEventMutationError("target_code_invalid", "Select an available operational shift code from the approved catalog.");
    }
  }

  let normalizedHours = 0;
  if (kind === "add") {
    normalizedHours = Number(next.hours);
    if (!Number.isFinite(normalizedHours) || normalizedHours <= 0) {
      throw new ShiftEventMutationError("invalid_hours", "Hours must be greater than zero.");
    }
  }

  const workflow = initialWorkflowMetadata(requestedType);
  const closure = eventClosureMetadata(requestedType);
  const nextRevision = Math.max(1, Number(current.operationalRevision) || 1) + 1;
  const resetDecisionMetadata = typeChanged ? {
    approvedAt: null,
    approvedBy: "",
    approvedByName: "",
    rejectedAt: null,
    rejectedBy: "",
    rejectedByName: "",
    lineManagerApprovedAt: null,
    lineManagerApprovedBy: "",
    lineManagerApprovedByName: "",
    lineManagerRejectedAt: null,
    lineManagerRejectedBy: "",
    lineManagerRejectedByName: "",
    cancelledAt: null,
    cancelledBy: "",
    cancelledByName: "",
  } : {};

  return {
    ...next,
    ...resetDecisionMetadata,
    eventType: requestedType,
    eventTypeLabel: eventTypeLabel(requestedType),
    status: typeChanged ? workflow.status : current.status,
    requiresOperationApproval: typeChanged ? workflow.requiresOperationApproval : current.requiresOperationApproval !== false,
    requiresHrEntry: closure.requiresHrEntry,
    hrEntryStatus: typeChanged ? (closure.requiresHrEntry ? "pending" : "not_required") : (current.hrEntryStatus || (closure.requiresHrEntry ? "pending" : "not_required")),
    closurePath: closure.closurePath,
    affectsCoverage: requestedType !== "early_leave" && requestedType !== "late_coming",
    followUpStatus: typeChanged ? "not_started" : (current.followUpStatus || "not_started"),
    scheduleImpactStatus: current.scheduleImpactStatus || "active",
    startDate: draftDates.startDate,
    endDate: draftDates.endDate,
    affectedDates,
    durationDays: draftDates.durationDays,
    shift,
    area: ["move", "add"].includes(kind) ? target.group : cleanText(next.area).toLowerCase(),
    originalArea: cleanText(next.originalArea).toLowerCase(),
    originalShiftCode: normalizeScheduleCode(next.originalShiftCode),
    newShiftCode: kind === "move" ? normalizeScheduleCode(next.newShiftCode) : "",
    code: kind === "add" ? normalizeScheduleCode(next.code) : "",
    hours: kind === "add" ? normalizedHours : 0,
    codeChangeSequence: requestedType === "code_change" && currentType === "code_change"
      ? codeChangeSequenceValue(current)
      : 0,
    operationalRevision: nextRevision,
    amendmentCount: Math.max(0, Number(current.amendmentCount) || 0) + 1,
    lastAmendedAt: serverTimestamp,
    lastAmendedBy: actor.employeeId,
    lastAmendedByName: actor.name,
    updatedAt: serverTimestamp,
    updatedBy: actor.employeeId,
    updatedByName: actor.name,
  };
}

function sameEventCreator(event, actor, canonicalEmployeeId) {
  const normalize = (value) => cleanText(canonicalEmployeeId ? canonicalEmployeeId(value) : value);
  const creator = normalize(event?.createdBy);
  const employee = normalize(actor?.employeeId);
  return !!creator && !!employee && creator === employee;
}

function decisionNextStatus(event, role, decision, actor, canonicalEmployeeId) {
  const status = normalizeStatus(event.status);
  const type = normalizeEventType(event.eventType);
  if (decision === "cancel") {
    if (!EVENT_OPERATIONS_ROLES.has(role) || ["cancelled", "canceled"].includes(status)) {
      throw new ShiftEventMutationError("not_allowed", "You do not have permission to cancel this Event.");
    }
    return "cancelled";
  }
  const operationsActionable = EVENT_OPERATIONS_ROLES.has(role);
  const managerLeaveTypes = ["sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave"];
  if (decision === "approve") {
    if (operationsActionable && status === "pending_operation_review") return "approved_schedule_pending_update";
    if (operationsActionable && status === "pending_line_manager_approval" && managerLeaveTypes.includes(type)) return "line_manager_approved";
  }
  if (decision === "reject") {
    if (operationsActionable && status === "pending_operation_review") return type === "absence" ? "line_manager_rejected" : "rejected_schedule_pending_update";
    if (operationsActionable && status === "pending_line_manager_approval" && managerLeaveTypes.includes(type)) return "line_manager_rejected";
  }
  throw new ShiftEventMutationError("not_allowed", "This Event is no longer actionable for your role.");
}

function decisionPatch(event, role, decision, actor, serverTimestamp, canonicalEmployeeId) {
  const status = decisionNextStatus(event, role, decision, actor, canonicalEmployeeId);
  const patch = {
    status,
    updatedAt: serverTimestamp,
    updatedBy: actor.employeeId,
    updatedByName: actor.name,
  };
  if (status === "approved_schedule_pending_update" || status === "pending_line_manager_approval") {
    patch.approvedAt = serverTimestamp;
    patch.approvedBy = actor.employeeId;
    patch.approvedByName = actor.name;
  }
  if (status === "rejected_schedule_pending_update") {
    patch.rejectedAt = serverTimestamp;
    patch.rejectedBy = actor.employeeId;
    patch.rejectedByName = actor.name;
  }
  if (status === "line_manager_approved") {
    patch.lineManagerApprovedAt = serverTimestamp;
    patch.lineManagerApprovedBy = actor.employeeId;
    patch.lineManagerApprovedByName = actor.name;
  }
  if (status === "line_manager_rejected") {
    patch.lineManagerRejectedAt = serverTimestamp;
    patch.lineManagerRejectedBy = actor.employeeId;
    patch.lineManagerRejectedByName = actor.name;
    patch.rejectedAt = serverTimestamp;
    patch.rejectedBy = actor.employeeId;
    patch.rejectedByName = actor.name;
  }
  if (status === "cancelled") {
    patch.cancelledAt = serverTimestamp;
    patch.cancelledBy = actor.employeeId;
    patch.cancelledByName = actor.name;
  }
  return patch;
}

function isImpactActiveAfterPatch(event) {
  return isActiveEvent(event);
}

function serializeEvent(id, data) {
  const output = { id, ...data };
  for (const [key, value] of Object.entries(output)) {
    if (value && typeof value.toDate === "function") output[key] = value.toDate().toISOString();
  }
  return output;
}

function mutationDetails(error) {
  if (error instanceof ShiftEventMutationError) return { mutationCode: error.code, ...error.details };
  return {};
}

async function resolveManagerScope(db, actorEmployeeId, canonicalEmployeeId) {
  const managerId = cleanText(actorEmployeeId);
  const maxScope = 2000;
  let returned = 0;
  async function bounded(query) {
    const remaining = 12000 - returned;
    const snapshot = await query.limit(Math.min(maxScope + 1, remaining + 1)).get();
    returned += snapshot.size;
    if (snapshot.size > maxScope || returned > 12000) {
      throw new ShiftEventMutationError("scope_denied", "Your managed staff scope could not be verified. Please contact support.");
    }
    return snapshot;
  }
  const directByDoc = new Map();
  for (const field of MANAGER_REFERENCE_FIELDS) {
    const snap = await bounded(db.collection("employees").where(field, "==", managerId));
    snap.docs.forEach((doc) => directByDoc.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
    if (directByDoc.size > maxScope) throw new ShiftEventMutationError("scope_denied", "Your managed staff scope could not be verified. Please contact support.");
  }

  const direct = Array.from(directByDoc.values()).filter((row) => row.isActive === true);
  const directIds = Array.from(new Set(direct
    .map((row) => cleanText(row.employeeId || row.id))
    .filter(Boolean)));
  const directIdSet = new Set(directIds);
  const directDocumentIds = new Set(direct.map((row) => row.id));
  const secondByDoc = new Map();

  for (let offset = 0; offset < directIds.length; offset += 30) {
    const chunk = directIds.slice(offset, offset + 30);
    for (const field of MANAGER_REFERENCE_FIELDS) {
      const snap = await bounded(db.collection("employees").where(field, "in", chunk));
      snap.docs.forEach((doc) => {
        if (!directDocumentIds.has(doc.id)) secondByDoc.set(doc.id, { id: doc.id, ...(doc.data() || {}) });
      });
      if (directByDoc.size + secondByDoc.size > maxScope) throw new ShiftEventMutationError("scope_denied", "Your managed staff scope could not be verified. Please contact support.");
    }
  }

  const second = Array.from(secondByDoc.values()).filter((row) => {
    if (row.isActive !== true) return false;
    const reference = cleanText(row.lineManagerEmployeeId || row.lineManager || row.lineManagerId);
    return directIdSet.has(reference);
  });

  const canonical = (value) => cleanText(canonicalEmployeeId ? canonicalEmployeeId(value) : value);
  return new Set([
    canonical(managerId),
    ...direct.map((row) => canonical(row.employeeId || row.id)),
    ...second.map((row) => canonical(row.employeeId || row.id)),
  ].filter(Boolean));
}


async function assertActorCanCreate({ db, actor, role, event, actingSupervisor }) {
  if (CREATE_ROLES.has(role)) {
    return null;
  }
  if (role !== "employee" || !actingSupervisor) {
    throw new ShiftEventMutationError("not_allowed", "You do not have permission to create this Event.");
  }
  const rosterSnap = await db.collection("employeeRosters")
    .where("employeeIdNormalized", "==", actor.employeeIdNormalized || actor.employeeId)
    .limit(60)
    .get();
  const access = await resolveActingSupervisorEffectiveAccess({
    db,
    employeeId: actor.employeeIdNormalized || actor.employeeId,
    employeeName: actor.name,
    docs: rosterSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) })),
    now: new Date(),
  });
  if (!access || !slotAllowed(access, {
    targetDate: event.startDate,
    targetShift: normalizeShift(event.shift).toUpperCase(),
    targetArea: normalizeGroup(event.area),
  })) {
    throw new ShiftEventMutationError("scope_denied", "Acting Supervisor access does not cover this operational shift.");
  }
  if (eventAffectedDates(event).some((date) => !slotAllowed(access, {
    targetDate: date,
    targetShift: normalizeShift(event.shift).toUpperCase(),
    targetArea: normalizeGroup(event.area),
  }))) {
    throw new ShiftEventMutationError("scope_denied", "This Event extends outside the Acting Supervisor access window.");
  }
  return access;
}

function assertActingSupervisorTargetEmployeeScope({ access, event, existingEvents, rosterDocs, employeeIdNormalized }) {
  if (!access) return;
  const expectedArea = normalizeGroup(access.area);
  const shift = normalizeShift(event?.shift);
  const dates = eventAffectedDates(event);
  if (!expectedArea || !shift || !dates.length || !employeeIdNormalized) {
    throw new ShiftEventMutationError("scope_denied", "The Acting Supervisor target scope could not be verified.");
  }
  for (const date of dates) {
    const baseAssignment = baseAssignmentForOperationalSlot(rosterDocs, date, shift);
    const state = buildEmployeeSlotState(existingEvents, employeeIdNormalized, date, shift, baseAssignment);
    const effectiveArea = normalizeGroup(state.effectiveReservedGroup);
    if (!state.effectiveReservedCode || effectiveArea !== expectedArea) {
      throw new ShiftEventMutationError("scope_denied", "This employee is outside the Acting Supervisor operational staff scope.", {
        employeeId: employeeIdNormalized,
        date,
        shift,
        expectedArea,
        effectiveArea,
      });
    }
  }
}

async function loadConfirmedBookingLeaveEvents(transaction, db, dates, canonicalEmployeeId) {
  const sortedDates = Array.from(new Set(dates.filter(isIsoDate))).sort();
  if (!sortedDates.length) return [];
  const labels = Array.from(new Set(sortedDates.map(periodLabelForDate)));
  const byId = new Map();
  for (const label of labels) {
    const query = db.collection("bookings").where("periodLabels", "array-contains", label);
    const snap = await transaction.get(query);
    snap.docs.forEach((doc) => byId.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  }
  const impacts = [];
  byId.forEach((raw) => {
    if (!isApprovedBookingStatus(raw.status)) return;
    const employeeIdRaw = cleanText(raw.employeeId || raw.targetEmployeeId);
    const employeeIdNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(raw.employeeIdNormalized || employeeIdRaw) : (raw.employeeIdNormalized || employeeIdRaw));
    if (!employeeIdNormalized) return;
    normalizeBookingSegments(raw).forEach((segment, index) => {
      if (!BOOKING_LEAVE_KEYS.has(segment.leaveKey) || !isIsoDate(segment.from) || !isIsoDate(segment.to) || segment.to < segment.from) return;
      const affectedDates = enumerateDates(segment.from, segment.to).filter((date) => sortedDates.includes(date));
      if (!affectedDates.length) return;
      impacts.push({
        id: `booking_${raw.id}_${index}`,
        employeeId: employeeIdRaw,
        employeeIdNormalized,
        employeeName: cleanText(raw.employeeName || raw.employee || raw.fullName || "Employee"),
        eventType: "booking_leave",
        eventTypeLabel: "Confirmed Booking Leave",
        status: "operation_closed",
        scheduleImpactStatus: "active",
        startDate: segment.from,
        endDate: segment.to,
        affectedDates,
        shift: segment.shift,
        area: normalizeGroup(raw.area || raw.rosterType || raw.scheduleArea),
        createdAt: raw.createdAt || null,
        updatedAt: raw.confirmedAt || raw.updatedAt || raw.createdAt || null,
      });
    });
  });
  return impacts;
}

async function loadCoverageDocumentsForDates(transaction, db, dates) {
  const result = new Map();
  for (const date of Array.from(new Set(dates.filter(isIsoDate)))) {
    const docs = [];
    for (const rosterType of ROSTER_COVERAGE_TYPES) {
      const ref = db.collection("rosterDailyCoverage").doc(`${date}_${rosterType}`);
      const snap = await transaction.get(ref);
      if (snap.exists) docs.push({ id: snap.id, rosterType, ...(snap.data() || {}) });
    }
    result.set(date, docs);
  }
  return result;
}

function coverageMemberIdentity(member, coverageDocument) {
  const fallbackGroup = member?.rosterType || member?.sourceRosterType || member?.area || coverageDocument?.rosterType || "";
  return codeIdentity(member?.shiftCode || member?.code, fallbackGroup);
}

function coverageMembersForShift(coverageDocuments, shift) {
  const seen = new Set();
  const members = [];
  (coverageDocuments || []).forEach((coverageDocument) => {
    const primary = shift === "night" ? coverageDocument?.onDutyStaffNight : coverageDocument?.onDutyStaffDay;
    const lists = [Array.isArray(primary) ? primary : [], Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : []];
    lists.flat().forEach((member) => {
      // The client, dashboard and trainer matching exclude non-duty members.
      // Keep this server-side occupancy check on the same effective base roster.
      if (member?.isExcluded === true) return;
      const identity = coverageMemberIdentity(member, coverageDocument);
      if (identity.shift !== shift || !identity.code || !identity.group) return;
      const employeeId = cleanText(member?.employeeIdNormalized || member?.employeeId);
      const key = `${employeeId}|${identity.group}|${identity.code}|${shift}`;
      if (seen.has(key)) return;
      seen.add(key);
      members.push({ employeeId, identity });
    });
  });
  return members;
}

function assertTargetNotUsedByBaseCoverage(coverageByDate, events, targetEmployeeId, date, shift, target, canonicalEmployeeId) {
  if (!target?.code || !target?.group) return;
  const members = coverageMembersForShift(coverageByDate.get(date) || [], shift);
  for (const member of members) {
    const memberEmployeeId = cleanText(canonicalEmployeeId ? canonicalEmployeeId(member.employeeId) : member.employeeId);
    if (!memberEmployeeId || memberEmployeeId === targetEmployeeId) continue;
    if (member.identity.code !== target.code || member.identity.group !== target.group) continue;
    const state = buildEmployeeSlotState(events, memberEmployeeId, date, shift);
    if (state.removeEvent) continue;
    if (state.assignmentEvent) {
      if (state.effectiveReservedCode !== target.code || state.effectiveReservedGroup !== target.group) continue;
    }
    throw new ShiftEventMutationError("code_slot_conflict", `${target.code} is already occupied in the base roster on this operational shift.`, {
      date,
      shift,
      code: target.code,
      group: target.group,
      employeeId: memberEmployeeId,
      source: "rosterDailyCoverage",
    });
  }
}

async function loadEmployeeRosterDocsForMutation(transaction, db, employeeIdRaw, employeeIdNormalized) {
  const byId = new Map();
  if (employeeIdNormalized) {
    const normalizedQuery = db.collection("employeeRosters").where("employeeIdNormalized", "==", employeeIdNormalized);
    const snap = await transaction.get(normalizedQuery);
    snap.docs.forEach((doc) => byId.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  }
  if (employeeIdRaw && employeeIdRaw !== employeeIdNormalized) {
    const rawQuery = db.collection("employeeRosters").where("employeeId", "==", employeeIdRaw);
    const snap = await transaction.get(rawQuery);
    snap.docs.forEach((doc) => byId.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  }
  return Array.from(byId.values());
}

function assertCodeChangeBaseEligibility(event, rosterDocs) {
  if (eventKind(event?.eventType) !== "move") return;
  const shift = normalizeShift(event.shift);
  for (const date of eventAffectedDates(event)) {
    const assignment = rosterAssignmentForDate(rosterDocs, date);
    if (!assignment) {
      throw new ShiftEventMutationError("employee_not_working", "The employee schedule could not be verified for this operational date.", { date, shift });
    }
    const classified = classifyScheduleCode(assignment.code, { rosterType: assignment.rosterType });
    const assignmentShift = classified.shift === "night" ? "night" : classified.shift === "day" ? "day" : "";
    if (classified.isWorking !== true) {
      throw new ShiftEventMutationError("employee_not_working", "Code Change is only available when the employee is working on the selected operational date.", { date, shift, code: assignment.code });
    }
    if (!assignmentShift || assignmentShift !== shift) {
      throw new ShiftEventMutationError("source_shift_mismatch", `The employee is scheduled on the ${assignmentShift === "night" ? "Night" : assignmentShift === "day" ? "Day" : "unresolved"} shift for this date.`, {
        date,
        requestedShift: shift,
        scheduledShift: assignmentShift,
        code: assignment.code,
      });
    }
  }
}

async function loadActiveEventsForDates(transaction, db, dates, canonicalEmployeeId) {
  const byId = new Map();
  const collect = (snap) => {
    snap.docs.forEach((doc) => {
      const rawEvent = { id: doc.id, ...(doc.data() || {}) };
      const employeeId = cleanText(rawEvent.employeeIdNormalized || rawEvent.employeeId);
      const normalizedEmployeeId = cleanText(canonicalEmployeeId ? canonicalEmployeeId(employeeId) : employeeId);
      const event = { ...rawEvent, employeeIdNormalized: normalizedEmployeeId || employeeId };
      if (isActiveEvent(event)) byId.set(doc.id, event);
    });
  };

  const sortedDates = Array.from(new Set(dates.filter(isIsoDate))).sort();
  for (let offset = 0; offset < sortedDates.length; offset += 30) {
    const chunk = sortedDates.slice(offset, offset + 30);
    if (!chunk.length) continue;
    const query = db.collection("shiftEvents")
      .where("affectedDates", "array-contains-any", chunk);
    collect(await transaction.get(query));
  }


  if (sortedDates.length) {
    const rangeStart = sortedDates[0];
    const rangeEnd = sortedDates[sortedDates.length - 1];
    const legacyOverlapQuery = db.collection("shiftEvents")
      .where("startDate", "<=", rangeEnd)
      .where("endDate", ">=", rangeStart);
    collect(await transaction.get(legacyOverlapQuery));

    const legacyStartQuery = db.collection("shiftEvents")
      .where("startDate", ">=", rangeStart)
      .where("startDate", "<=", rangeEnd);
    collect(await transaction.get(legacyStartQuery));
  }

  return Array.from(byId.values());
}

function activeCodeChangesForSlot(events, employeeIdNormalized, date, shift) {
  return events
    .filter((event) =>
      normalizeEventType(event?.eventType) === "code_change"
      && eventAppliesToSlot(event, employeeIdNormalized, date, shift))
    .sort(compareCodeChangeOrder);
}

function nextCodeChangeSequence(events, employeeIdNormalized, date, shift) {
  const moves = activeCodeChangesForSlot(events, employeeIdNormalized, date, shift);
  const explicitMax = moves.reduce((max, event) => Math.max(max, codeChangeSequenceValue(event)), 0);
  return Math.max(explicitMax, moves.length) + 1;
}

function codeChangeStructuralAmendment(current, nextEvent) {
  if (normalizeEventType(current?.eventType) !== "code_change") return false;
  if (normalizeEventType(nextEvent?.eventType) !== "code_change") return true;
  return cleanText(current?.startDate) !== cleanText(nextEvent?.startDate)
    || normalizeShift(current?.shift) !== normalizeShift(nextEvent?.shift)
    || normalizeGroup(current?.area) !== normalizeGroup(nextEvent?.area)
    || normalizeScheduleCode(current?.newShiftCode || current?.code) !== normalizeScheduleCode(nextEvent?.newShiftCode || nextEvent?.code);
}

function assertCodeChangeAmendmentIsLatest(current, nextEvent, activeEvents, employeeIdNormalized) {
  if (!current || !codeChangeStructuralAmendment(current, nextEvent)) return;
  const currentDate = eventAffectedDates(current)[0] || cleanText(current.startDate);
  const currentShift = normalizeShift(current.shift);
  if (!currentDate || !currentShift) return;
  const moves = activeCodeChangesForSlot(activeEvents, employeeIdNormalized, currentDate, currentShift);
  const latest = moves[moves.length - 1] || null;
  if (latest && cleanText(latest.id) !== cleanText(current.id)) {
    throw new ShiftEventMutationError(
      "code_change_history_locked",
      "This Code Change has a later movement on the same operational shift. Amend the latest movement instead.",
      {
        eventId: cleanText(current.id),
        latestEventId: cleanText(latest.id),
        date: currentDate,
        shift: currentShift,
      },
    );
  }
}

function eventsBeforeCodeChange(events, current, employeeIdNormalized, date, shift) {
  if (!current || normalizeEventType(current.eventType) !== "code_change") return events;
  return events.filter((event) => {
    if (eventKind(event.eventType) !== "move" || !eventAppliesToSlot(event, employeeIdNormalized, date, shift)) return true;
    return compareCodeChangeOrder(event, current) < 0;
  });
}

function canonicalizeCodeChangeMutation({
  nextEvent,
  current,
  withoutCurrent,
  rosterDocs,
  employeeIdNormalized,
}) {
  if (normalizeEventType(nextEvent?.eventType) !== "code_change") return nextEvent;
  const date = eventAffectedDates(nextEvent)[0] || cleanText(nextEvent.startDate);
  const shift = normalizeShift(nextEvent.shift);
  const currentType = normalizeEventType(current?.eventType);
  const sameExistingCodeChangeSlot = currentType === "code_change"
    && cleanText(current?.startDate) === cleanText(nextEvent.startDate)
    && normalizeShift(current?.shift) === shift;
  const sourceEvents = sameExistingCodeChangeSlot
    ? eventsBeforeCodeChange(withoutCurrent, current, employeeIdNormalized, date, shift)
    : withoutCurrent;
  const baseAssignment = baseAssignmentForOperationalSlot(rosterDocs, date, shift);
  const priorState = buildEmployeeSlotState(sourceEvents, employeeIdNormalized, date, shift, baseAssignment);
  const sourceCode = normalizeScheduleCode(priorState.effectiveReservedCode || baseAssignment.code);
  const sourceGroup = normalizeGroup(priorState.effectiveReservedGroup || baseAssignment.group);
  if (!sourceCode || !sourceGroup) {
    throw new ShiftEventMutationError("employee_not_working", "The employee has no active working assignment to move from on this operational shift.", {
      date,
      shift,
      employeeId: employeeIdNormalized,
    });
  }

  const submittedSource = normalizeScheduleCode(nextEvent.originalShiftCode);
  if (!sameExistingCodeChangeSlot && submittedSource && submittedSource !== sourceCode) {
    throw new ShiftEventMutationError(
      "code_change_source_changed",
      `The employee assignment changed from ${submittedSource} to ${sourceCode}. Refresh and create the Code Change from the current assignment.`,
      {
        date,
        shift,
        employeeId: employeeIdNormalized,
        submittedSource,
        currentSource: sourceCode,
      },
    );
  }

  const target = eventTargetIdentity(nextEvent);
  if (target.code === sourceCode && target.group === sourceGroup) {
    throw new ShiftEventMutationError("code_change_noop", "Choose a different assignment. The employee is already on this code.", {
      date,
      shift,
      employeeId: employeeIdNormalized,
      code: sourceCode,
      group: sourceGroup,
    });
  }

  const preservedSequence = sameExistingCodeChangeSlot ? codeChangeSequenceValue(current) : 0;
  const sequence = preservedSequence || nextCodeChangeSequence(withoutCurrent, employeeIdNormalized, date, shift);
  return {
    ...nextEvent,
    originalArea: sourceGroup,
    originalShiftCode: sourceCode,
    codeChangeSequence: sequence,
  };
}

function activeStateForOtherEmployees(events, targetEmployeeId, date, shift) {
  const ids = new Set();
  events.forEach((event) => {
    if (!isActiveEvent(event) || !eventAffectedDates(event).includes(date)) return;
    const eventShift = normalizeShift(event.shift);
    if (eventShift && eventShift !== shift) return;
    const employeeId = cleanText(event.employeeIdNormalized || event.employeeId);
    if (employeeId && employeeId !== targetEmployeeId) ids.add(employeeId);
  });
  const states = [];
  ids.forEach((employeeId) => states.push({ employeeId, state: buildEmployeeSlotState(events, employeeId, date, shift) }));
  return states;
}

function assertTargetNotUsedByLegacyEvents(events, targetEmployeeId, date, shift, target) {
  if (!target.code || !target.group) return;
  const conflict = activeStateForOtherEmployees(events, targetEmployeeId, date, shift).find(({ state }) =>
    state.effectiveReservedCode === target.code && state.effectiveReservedGroup === target.group);
  if (conflict) {
    throw new ShiftEventMutationError("code_slot_conflict", `${target.code} is already assigned on this operational shift.`, {
      date,
      shift,
      code: target.code,
      group: target.group,
      employeeId: conflict.employeeId,
      eventId: conflict.state.assignmentEvent?.id || "",
    });
  }
}

async function prepareEmployeeSlotLock({
  transaction,
  db,
  employeeIdNormalized,
  date,
  shift,
  events,
  coverageByDate,
  canonicalEmployeeId,
  baseAssignment = null,
  allowConflict = false,
}) {
  const employeeRef = db.collection(LOCK_COLLECTION).doc(employeeLockId(employeeIdNormalized, date, shift));
  const employeeSnap = await transaction.get(employeeRef);
  const previous = employeeSnap.exists ? employeeSnap.data() || {} : {};
  const state = buildEmployeeSlotState(events, employeeIdNormalized, date, shift, baseAssignment);
  if (state.hasConflict && !allowConflict) {
    throw new ShiftEventMutationError("employee_slot_conflict", "More than one active assignment/leave Event exists for this employee and operational shift.", {
      date,
      shift,
      employeeId: employeeIdNormalized,
      eventIds: state.relevant.map((event) => event.id),
    });
  }

  const previousCodeLockId = cleanText(previous.codeLockId);
  const desiredTarget = state.effectiveReservedCode
    ? codeIdentity(state.effectiveReservedCode, state.effectiveReservedGroup)
    : codeIdentity("", "");
  const targetCodeLockId = desiredTarget.code && desiredTarget.group
    ? codeLockId(desiredTarget.group, desiredTarget.code, date, shift)
    : "";
  const desiredCodeLockId = targetCodeLockId && state.assignmentEvent && !state.removeEvent
    ? targetCodeLockId
    : "";
  let codeRef = null;

  if (targetCodeLockId) {
    assertTargetNotUsedByLegacyEvents(events, employeeIdNormalized, date, shift, desiredTarget);
    assertTargetNotUsedByBaseCoverage(coverageByDate || new Map(), events, employeeIdNormalized, date, shift, desiredTarget, canonicalEmployeeId);
    codeRef = db.collection(LOCK_COLLECTION).doc(targetCodeLockId);
    const codeSnap = await transaction.get(codeRef);
    if (codeSnap.exists) {
      const lock = codeSnap.data() || {};
      const lockedEmployee = cleanText(lock.employeeIdNormalized || lock.employeeId);
      if (lockedEmployee && lockedEmployee !== employeeIdNormalized) {
        throw new ShiftEventMutationError("code_slot_conflict", `${desiredTarget.code} is already reserved on this operational shift.`, {
          date,
          shift,
          code: desiredTarget.code,
          group: desiredTarget.group,
          employeeId: lockedEmployee,
          eventId: cleanText(lock.eventId),
        });
      }
    }
  }

  return {
    employeeRef,
    employeeExists: employeeSnap.exists,
    previousCodeLockId,
    desiredTarget,
    desiredCodeLockId,
    codeRef,
    state,
    employeeIdNormalized,
    date,
    shift,
  };
}

function estimatedLockPlanWrites(plan) {
  let writes = 0;
  if (plan.desiredCodeLockId && plan.codeRef) writes += 2; // document write + server timestamp transform margin
  if (plan.previousCodeLockId && plan.previousCodeLockId !== plan.desiredCodeLockId) writes += 1;
  if (plan.state.relevant.length) writes += 2; // document write + server timestamp transform margin
  else if (plan.employeeExists) writes += 1;
  return writes;
}

function applyEmployeeSlotLockPlan({ transaction, db, plan, actor, serverTimestamp }) {
  const {
    employeeRef,
    employeeExists,
    previousCodeLockId,
    desiredTarget,
    desiredCodeLockId,
    codeRef,
    state,
    employeeIdNormalized,
    date,
    shift,
  } = plan;

  if (desiredCodeLockId && codeRef) {
    transaction.set(codeRef, {
      kind: "code",
      date,
      shift,
      group: desiredTarget.group,
      code: desiredTarget.code,
      employeeIdNormalized,
      eventId: cleanText(state.assignmentEvent?.id),
      updatedAt: serverTimestamp,
      updatedBy: actor.employeeId,
    }, { merge: true });
  }

  if (previousCodeLockId && previousCodeLockId !== desiredCodeLockId) {
    transaction.delete(db.collection(LOCK_COLLECTION).doc(previousCodeLockId));
  }

  if (!state.relevant.length) {
    if (employeeExists) transaction.delete(employeeRef);
    return;
  }

  transaction.set(employeeRef, {
    kind: "employee",
    employeeIdNormalized,
    date,
    shift,
    assignmentEventId: cleanText(state.assignmentEvent?.id),
    removeEventId: cleanText(state.removeEvent?.id),
    underlyingReservedCode: state.underlyingReservedCode,
    underlyingReservedGroup: state.underlyingReservedGroup,
    reservedCode: state.effectiveReservedCode,
    reservedGroup: state.effectiveReservedGroup,
    codeLockId: desiredCodeLockId,
    conflicted: state.hasConflict,
    traineeCoverageUnavailable: state.relevant.some((event) => eventNeedsTraineeCoverage(event?.eventType)),
    updatedAt: serverTimestamp,
    updatedBy: actor.employeeId,
  }, { merge: true });
}

async function processDueEventLifecycle({ admin, db, now = new Date(), limit = 200 }) {
  const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  const maxTransitions = Math.max(1, Math.min(Number(limit) || 200, 500));
  // Server-only checkpoint, denied to client roles by the existing rules.
  // Resume after the last processed query key, even if its document is gone.
  const checkpointRef = db.collection('shiftEventLifecycleControl').doc('dueSweepV1');
  const initialCheckpoint = await checkpointRef.get();
  const stored = initialCheckpoint.exists ? initialCheckpoint.data() : null;
  const validId = (id) => typeof id === 'string' && id.length > 0 && !id.includes('/') && id !== '.' && id !== '..' && Buffer.byteLength(id, 'utf8') <= 1500;
  const validDue = (due) => typeof due === 'string' && Buffer.byteLength(due, 'utf8') <= 1500;
  const validCutoff = (cutoff) => typeof cutoff === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cutoff) && cutoff <= nowIso && Number.isFinite(Date.parse(cutoff));
  const resume = stored && stored.schema === 1 && validCutoff(stored.cutoff) && validDue(stored.dueAt) && stored.dueAt <= stored.cutoff && validId(stored.eventId);
  const sweepCutoff = resume ? stored.cutoff : nowIso;
  // Sidecars do not modify canonical lifecycleDueAt. Paginate past sealed A
  // rather than repeatedly returning the same oldest 200 historical Events
  // and starving newer B follow-ups. Bound total scans per invocation.
  const maxScanned = 2500;
  const pageSize = Math.min(200, Math.max(20, maxTransitions));
  const transitions = [];
  let scanned = 0;
  let cursor = resume ? { dueAt: stored.dueAt, eventId: stored.eventId } : null;
  let complete = false;
  while (scanned < maxScanned && transitions.length < maxTransitions) {
    let query = db.collection('shiftEvents')
      .where('lifecycleDueAt', '<=', sweepCutoff)
      .orderBy('lifecycleDueAt', 'asc')
      .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
      .limit(Math.min(pageSize, maxScanned - scanned));
    if (cursor) query = query.startAfter(cursor.dueAt, cursor.eventId);
    const snapshot = await query.get();
    if (snapshot.empty) {complete = true; break;}
    let processedPage = 0;
    const requestedPageSize = Math.min(pageSize, maxScanned - scanned);
    for (const candidate of snapshot.docs) {
      scanned += 1;
      processedPage += 1;
      cursor = { dueAt: candidate.data().lifecycleDueAt, eventId: candidate.id };
    const result = await db.runTransaction(async (transaction) => {
      const latest = await transaction.get(candidate.ref);
      if (!latest.exists) return null;
      // Phase 4A: historical closure proof is a separate immutable server document.
      // Guard inside the SAME transaction. A sealed historical Event must never
      // re-enter lifecycle automation or generate a due notification.
      const administrativeProof = await transaction.get(db.collection('shiftEventAdministrativeClosures').doc(latest.id));
      if (administrativeProof.exists) return null;
      const current = { id: latest.id, ...(latest.data() || {}) };
      const transition = dueLifecycleTransition(current, nowIso);
      if (!transition) return null;
      if (transition.kind === "stale_due") {
        transaction.update(candidate.ref, transition.patch);
        return { eventId: latest.id, kind: transition.kind, event: { ...current, ...transition.patch } };
      }
      const revision = Math.max(1, Number(current.operationalRevision) || 1) + 1;
      const serverTimestamp = admin.firestore.FieldValue.serverTimestamp();
      const patch = {
        ...transition.patch,
        operationalRevision: revision,
        updatedAt: serverTimestamp,
        updatedBy: SYSTEM_ACTOR_ID,
        updatedByName: SYSTEM_ACTOR_NAME,
      };
      transaction.update(candidate.ref, patch);
      const revisionRef = candidate.ref.collection("revisions").doc(revisionDocId(revision));
      transaction.set(revisionRef, {
        revision,
        mutationType: `system_${transition.kind}`,
        eventId: latest.id,
        changedFields: Object.keys(transition.patch),
        before: {
          status: cleanText(current.status),
          followUpStatus: cleanText(current.followUpStatus),
          lifecycleStage: cleanText(current.lifecycleStage),
          lifecycleDueAt: cleanText(current.lifecycleDueAt),
        },
        after: {
          status: cleanText(patch.status || current.status),
          followUpStatus: cleanText(patch.followUpStatus || current.followUpStatus),
          lifecycleStage: cleanText(patch.lifecycleStage),
          lifecycleDueAt: cleanText(patch.lifecycleDueAt),
        },
        actorEmployeeId: SYSTEM_ACTOR_ID,
        actorName: SYSTEM_ACTOR_NAME,
        createdAt: serverTimestamp,
      }, { merge: false });
      if (transition.kind === "follow_up_due" || transition.kind === "line_manager_closure_due") {
        const intentId = createHash('sha256').update(JSON.stringify([latest.id, revision, transition.kind])).digest('hex');
        transaction.set(db.collection('shiftEventLifecycleNotificationOutbox').doc(intentId), {
          schema: 1, eventId: latest.id, revision, kind: transition.kind,
          eventCreateTime: latest.createTime, automatedAt: nowIso, nextAttemptAt: serverTimestamp,
        }, { merge: false });
      }
      return { eventId: latest.id, kind: transition.kind, event: { ...current, ...patch } };
    });
      if (result) transitions.push(result);
      if (transitions.length >= maxTransitions) break;
    }
    if (processedPage === snapshot.size && snapshot.size < requestedPageSize) {complete = true; break;}
  }
  // Compare-and-set protects another invocation's newer checkpoint. A failed
  // checkpoint write must not suppress already committed Event transitions.
  const next = !complete && cursor && validDue(cursor.dueAt) && cursor.dueAt <= sweepCutoff && validId(cursor.eventId)
    ? { schema: 1, cutoff: sweepCutoff, dueAt: cursor.dueAt, eventId: cursor.eventId }
    : null;
  if (!complete && !next) {
    console.error('Event lifecycle checkpoint unavailable: invalid query key.');
  } else if (next || initialCheckpoint.exists) {
    try {
      await db.runTransaction(async (transaction) => {
        const latest = await transaction.get(checkpointRef);
        const sameCheckpoint = latest.exists === initialCheckpoint.exists && (!latest.exists || latest.updateTime.isEqual(initialCheckpoint.updateTime));
        if (!sameCheckpoint) return;
        if (next) transaction.set(checkpointRef, next);
        else transaction.delete(checkpointRef);
      });
    } catch (error) {
      console.error('Event lifecycle checkpoint update failed; next invocation will retry scan.', {code: String(error?.code || 'unknown')});
    }
  }
  if (!complete && scanned >= maxScanned) {
    console.warn('Event lifecycle scan bound reached.', {scanned, maxScanned});
  }
  return transitions;
}


function coveragePreviewEvent(raw, canonicalEmployeeId) {
  const event = raw && typeof raw === "object" ? raw : {};
  const eventType = normalizeEventType(event.eventType);
  const employeeId = cleanText(event.employeeId);
  const employeeIdNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(employeeId) : (event.employeeIdNormalized || employeeId));
  const shift = normalizeShift(event.shift);
  if (!employeeId || !employeeIdNormalized) throw new ShiftEventMutationError("invalid_employee", "Choose an employee first.");
  if (!eventType || !RECOGNIZED_CREATE_EVENT_TYPES.has(eventType)) throw new ShiftEventMutationError("invalid_event_type", "Choose a recognized Shift Event type.");
  if (!shift) throw new ShiftEventMutationError("invalid_shift", "Choose Day or Night shift.");
  const dates = canonicalDraftDates(event, eventType);
  return {
    ...event,
    employeeId,
    employeeIdNormalized,
    eventType,
    shift,
    startDate: dates.startDate,
    endDate: dates.endDate,
    durationDays: dates.durationDays,
    affectedDates: dates.affectedDates,
    area: cleanText(event.area).toLowerCase(),
  };
}

function coverageLockBelongsToEvent(lock, eventId) {
  const wanted = cleanText(eventId);
  if (!wanted) return false;
  return cleanText(lock?.assignmentEventId) === wanted
    || cleanText(lock?.removeEventId) === wanted
    || cleanText(lock?.eventId) === wanted;
}

async function readAuthoritySnapshot(source, refOrQuery) {
  return source ? source.get(refOrQuery) : refOrQuery.get();
}

async function loadTraineeCoverageAuthorityForDate({ db, dateKey, canonicalEmployeeId, excludeEventId = "", transaction = null }) {
  const coverageRefs = ROSTER_COVERAGE_TYPES.map((area) => db.collection("rosterDailyCoverage").doc(`${dateKey}_${area}`));
  const assignmentQuery = db.collection("orienteeManualAssignments").where("date", "==", dateKey).limit(TRAINEE_COVERAGE_ASSIGNMENT_LIMIT + 1);
  const lockQuery = db.collection(LOCK_COLLECTION).where("date", "==", dateKey).limit(TRAINEE_COVERAGE_LOCK_LIMIT + 1);
  const eventCoverageQuery = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).where("date", "==", dateKey).limit(TRAINEE_EVENT_COVERAGE_STATE_LIMIT + 1);
  const [coverageSnapshots, assignmentSnapshot, lockSnapshot, eventCoverageSnapshot] = await Promise.all([
    Promise.all(coverageRefs.map((ref) => readAuthoritySnapshot(transaction, ref))),
    readAuthoritySnapshot(transaction, assignmentQuery),
    readAuthoritySnapshot(transaction, lockQuery),
    readAuthoritySnapshot(transaction, eventCoverageQuery),
  ]);
  if (assignmentSnapshot.size > TRAINEE_COVERAGE_ASSIGNMENT_LIMIT) {
    throw new ShiftEventMutationError("trainee_coverage_scope_too_large", "Orientee coverage could not be checked for this day.");
  }
  if (lockSnapshot.size > TRAINEE_COVERAGE_LOCK_LIMIT) {
    throw new ShiftEventMutationError("trainee_coverage_scope_too_large", "Preceptor availability could not be checked for this day.");
  }
  if (eventCoverageSnapshot.size > TRAINEE_EVENT_COVERAGE_STATE_LIMIT) {
    throw new ShiftEventMutationError("trainee_coverage_scope_too_large", "Orientee coverage could not be checked for this day.");
  }
  // Absence of a daily coverage document is unknown roster authority, NOT a
  // verified day with zero affected orientees. Preview and commit share this
  // reader, including transaction reads: never fail open on a missing day/type.
  const missingRosterTypes = ROSTER_COVERAGE_TYPES.filter((_, index) => !coverageSnapshots[index]?.exists);
  if (missingRosterTypes.length) {
    throw new ShiftEventMutationError(
      "trainee_coverage_roster_missing",
      "Orientee coverage cannot be verified because the roster is incomplete.",
      { date: dateKey, missingRosterTypes },
    );
  }
  const coverageDocs = coverageSnapshots.filter((item) => item.exists).map((item) => ({ id: item.id, ...(item.data() || {}) }));
  const manualAssignments = assignmentSnapshot.docs
    .map((item) => ({ id: item.id, ...(item.data() || {}) }))
    .filter((item) => cleanText(item.status).toLowerCase() !== "inactive");
  const locks = lockSnapshot.docs
    .map((item) => ({ id: item.id, ...(item.data() || {}) }))
    .filter((item) => !coverageLockBelongsToEvent(item, excludeEventId));
  const baseRelationships = resolveRelationships({ coverageDocs, manualAssignments, locks: [], dateKey, canonicalEmployeeId });
  const trainerPool = effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId);
  const coverageStateById = new Map(eventCoverageSnapshot.docs.map((item) => [item.id, { snapshot: item, state: item.data() || {} }]));
  const stateRows = baseRelationships.map((relationship) => {
    const documentId = coverageDocumentId(dateKey, relationship.orienteeKey);
    const ref = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).doc(documentId);
    const stored = coverageStateById.get(documentId);
    const state = stored?.state || null;
    const resolved = resolveEventCoverageRelationship({
      relationship,
      state,
      trainerPool,
      canonicalEmployeeId,
      excludeEventId,
    });
    return { documentId, ref, snapshot: stored?.snapshot || null, state, relationship: resolved };
  });
  return { dateKey, coverageDocs, manualAssignments, locks, trainerPool, stateRows };
}

function impactedTraineeCoverageRows(authority, event, canonicalEmployeeId) {
  if (!eventNeedsTraineeCoverage(event?.eventType)) return [];
  const targetEmployeeId = cleanText(canonicalEmployeeId ? canonicalEmployeeId(event?.employeeIdNormalized || event?.employeeId) : (event?.employeeIdNormalized || event?.employeeId));
  const targetShift = normalizeShift(event?.shift);
  if (!targetEmployeeId || !targetShift) return [];
  return authority.stateRows
    .filter((row) => normalizeShift(row.relationship?.context?.targetShift) === targetShift
      && cleanText(row.relationship?.trainerEmployeeId) === targetEmployeeId)
    .map((row) => ({
      ...row,
      itemKey: coverageItemKey(row.relationship),
      candidates: candidateRows({
        relationship: row.relationship,
        trainerPool: authority.trainerPool,
        canonicalEmployeeId,
        excludedEmployeeId: targetEmployeeId,
      }),
    }));
}

function publicTraineeCoverageItem(row) {
  const relationship = row.relationship;
  return {
    itemKey: row.itemKey,
    date: cleanText(relationship?.context?.date),
    orienteeKey: cleanText(relationship?.orienteeKey),
    traineeEmployeeId: cleanText(relationship?.traineeEmployeeId),
    traineeName: cleanText(relationship?.entry?.employeeName || relationship?.entry?.orienteeName || relationship?.entry?.traineeName || "Orientee"),
    shift: normalizeShift(relationship?.context?.targetShift),
    area: normalizeGroup(relationship?.context?.targetArea),
    currentTrainerEmployeeId: cleanText(relationship?.trainerEmployeeId),
    candidates: row.candidates.map((candidate) => ({
      employeeId: candidate.employeeId,
      employeeName: candidate.employeeName,
      shiftCode: candidate.shiftCode,
      area: candidate.area,
      recommended: candidate.recommended === true,
      sameArea: candidate.sameArea === true,
    })),
  };
}

async function buildTraineeCoveragePreview({ db, event, canonicalEmployeeId, excludeEventId = "", transaction = null }) {
  if (!eventNeedsTraineeCoverage(event?.eventType)) return { required: false, items: [], affectedDays: 0, traineeCount: 0 };
  const rows = [];
  for (const dateKey of eventAffectedDates(event)) {
    const authority = await loadTraineeCoverageAuthorityForDate({ db, dateKey, canonicalEmployeeId, excludeEventId, transaction });
    rows.push(...impactedTraineeCoverageRows(authority, event, canonicalEmployeeId));
  }
  const items = rows.map(publicTraineeCoverageItem);
  return {
    required: items.length > 0,
    items,
    affectedDays: new Set(items.map((item) => item.date)).size,
    traineeCount: new Set(items.map((item) => item.traineeEmployeeId || item.orienteeKey)).size,
    _rows: rows,
  };
}

function submittedCoverageSelectionMap(rawPlan, canonicalEmployeeId) {
  const map = new Map();
  for (const item of Array.isArray(rawPlan) ? rawPlan : []) {
    const itemKey = cleanText(item?.itemKey);
    const replacementTrainerEmployeeId = cleanText(canonicalEmployeeId
      ? canonicalEmployeeId(item?.replacementTrainerEmployeeId || item?.trainerEmployeeId)
      : (item?.replacementTrainerEmployeeId || item?.trainerEmployeeId));
    if (itemKey && replacementTrainerEmployeeId) map.set(itemKey, replacementTrainerEmployeeId);
  }
  return map;
}

function existingCoverageAssignments(event) {
  return (Array.isArray(event?.traineeCoverageAssignments) ? event.traineeCoverageAssignments : [])
    .map((item) => ({
      itemKey: cleanText(item?.itemKey),
      date: cleanText(item?.date),
      orienteeKey: cleanText(item?.orienteeKey),
      traineeEmployeeId: cleanText(item?.traineeEmployeeId),
      traineeName: cleanText(item?.traineeName),
      coverageDocumentId: cleanText(item?.coverageDocumentId),
      displacedTrainerEmployeeId: cleanText(item?.displacedTrainerEmployeeId),
      replacementTrainerEmployeeId: cleanText(item?.replacementTrainerEmployeeId),
      replacementTrainerName: cleanText(item?.replacementTrainerName),
    }))
    .filter((item) => item.coverageDocumentId);
}

async function prepareTraineeCoverageMutation({
  transaction,
  db,
  current,
  nextEvent,
  action,
  eventId,
  revision,
  rawPlan,
  actor,
  serverTimestamp,
  canonicalEmployeeId,
}) {
  const previousAssignments = existingCoverageAssignments(current);
  const shouldRebuild = action === "create" || action === "amend";
  const nextIsActive = isImpactActiveAfterPatch(nextEvent);
  let requiredRows = [];
  let canonicalAssignments = shouldRebuild ? [] : existingCoverageAssignments(nextEvent);

  if (shouldRebuild && nextIsActive && eventNeedsTraineeCoverage(nextEvent.eventType)) {
    const preview = await buildTraineeCoveragePreview({
      db,
      event: nextEvent,
      canonicalEmployeeId,
      excludeEventId: action === "amend" ? eventId : "",
      transaction,
    });
    requiredRows = preview._rows || [];
    const selections = submittedCoverageSelectionMap(rawPlan, canonicalEmployeeId);
    if (requiredRows.some((row) => !selections.get(row.itemKey))) {
      throw new ShiftEventMutationError("trainee_coverage_required", "Choose a preceptor for every affected orientee day before saving.", {
        requiredCount: requiredRows.length,
      });
    }
    canonicalAssignments = requiredRows.map((row) => {
      const replacementId = selections.get(row.itemKey);
      const selected = row.candidates.find((candidate) => candidate.employeeId === replacementId);
      if (!selected) {
        throw new ShiftEventMutationError("replacement_trainer_unavailable", "A selected preceptor is no longer available. Choose another preceptor and try again.", {
          itemKey: row.itemKey,
          date: cleanText(row.relationship?.context?.date),
          traineeEmployeeId: cleanText(row.relationship?.traineeEmployeeId),
        });
      }
      return {
        itemKey: row.itemKey,
        date: cleanText(row.relationship?.context?.date),
        orienteeKey: cleanText(row.relationship?.orienteeKey),
        traineeEmployeeId: cleanText(row.relationship?.traineeEmployeeId),
        traineeName: cleanText(row.relationship?.entry?.employeeName || row.relationship?.entry?.orienteeName || row.relationship?.entry?.traineeName || "Orientee"),
        coverageDocumentId: row.documentId,
        displacedTrainerEmployeeId: cleanText(row.relationship?.trainerEmployeeId),
        replacementTrainerEmployeeId: selected.employeeId,
        replacementTrainerName: selected.employeeName,
      };
    });
  }

  if (shouldRebuild) {
    nextEvent = {
      ...nextEvent,
      traineeCoverageRequired: canonicalAssignments.length > 0,
      traineeCoverageAssignments: canonicalAssignments,
    };
  }

  const shouldRemoveExisting = action === "amend"
    || (action === "decision" && !nextIsActive);
  const shouldWriteNew = shouldRebuild && nextIsActive && canonicalAssignments.length > 0;
  if (!shouldRemoveExisting && !shouldWriteNew) {
    return { nextEvent, writePlans: [], writeCount: 0 };
  }

  const documentIds = new Set();
  if (shouldRemoveExisting) previousAssignments.forEach((item) => item.coverageDocumentId && documentIds.add(item.coverageDocumentId));
  if (shouldWriteNew) canonicalAssignments.forEach((item) => item.coverageDocumentId && documentIds.add(item.coverageDocumentId));
  const rowByDocumentId = new Map(requiredRows.map((row) => [row.documentId, row]));
  const assignmentByDocumentId = new Map(canonicalAssignments.map((item) => [item.coverageDocumentId, item]));
  const writePlans = [];

  for (const documentId of documentIds) {
    const ref = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).doc(documentId);
    const snapshot = await transaction.get(ref);
    const existingState = snapshot.exists ? snapshot.data() || {} : null;
    const row = rowByDocumentId.get(documentId);
    const assignment = assignmentByDocumentId.get(documentId);
    let layer = null;
    let relationship = row?.relationship || null;
    if (assignment && row) {
      const candidate = row.candidates.find((item) => item.employeeId === assignment.replacementTrainerEmployeeId);
      const trainerShape = candidate ? {
        employeeId: candidate.employeeId,
        employeeIdNormalized: candidate.employeeId,
        employeeName: candidate.employeeName,
        shiftCode: candidate.shiftCode,
        rosterType: candidate.area,
        area: candidate.area,
      } : null;
      if (!trainerShape) {
        throw new ShiftEventMutationError(
          "replacement_trainer_unavailable",
          "A selected preceptor is no longer available. Choose another preceptor and try again.",
        );
      }
      layer = buildCoverageLayer({ eventId, eventRevision: revision, event: nextEvent, relationship, replacementTrainer: trainerShape, canonicalEmployeeId });
    }
    if (!relationship) {
      const previous = previousAssignments.find((item) => item.coverageDocumentId === documentId);
      relationship = previous ? {
        orienteeKey: previous.orienteeKey,
        traineeEmployeeId: previous.traineeEmployeeId,
        entry: { employeeName: previous.traineeName },
        context: { date: previous.date },
      } : null;
    }
    const nextState = nextCoverageState({
      existingState,
      date: cleanText(relationship?.context?.date || existingState?.date),
      relationship,
      eventId,
      layer,
      removeOnly: !assignment,
      actor,
      serverTimestamp,
    });
    writePlans.push({ ref, exists: snapshot.exists, nextState });
  }

  return { nextEvent, writePlans, writeCount: writePlans.length };
}

function applyTraineeCoverageWritePlans(transaction, plans) {
  for (const plan of plans || []) {
    if (plan.nextState) transaction.set(plan.ref, plan.nextState, { merge: false });
    else if (plan.exists) transaction.delete(plan.ref);
  }
}

function mapMutationError(functions, error) {
  if (error instanceof ShiftEventMutationError) {
    const failedPreconditionCodes = new Set([
      "stale_revision",
      "employee_unavailable",
      "duplicate_event",
      "code_change_source_changed",
      "code_change_noop",
      "code_change_history_locked",
      "trainee_coverage_required",
      "replacement_trainer_unavailable",
      "trainee_coverage_scope_too_large",
      "trainee_coverage_roster_missing",
      "selection_not_verified",
      "stale_selection",
      "not_ready",
      "historical_admin_closed",
    ]);
    const code = error.code === "not_allowed" || error.code === "scope_denied" ? "permission-denied"
      : error.code === "not_found" ? "not-found"
        : failedPreconditionCodes.has(error.code) || error.code.includes("conflict") ? "failed-precondition"
          : "invalid-argument";
    return new functions.https.HttpsError(code, error.message, mutationDetails(error));
  }
  return error;
}

// SECURITY CLOSURE: a valid employee profile is NOT sufficient authority.
// Read the UID principal and linked employee in the SAME Firestore transaction
// before *any* Event mutation writes, regardless of legacy selection mode.
async function assertCurrentEventPrincipal({db, transaction, employee, context, role, actor, normalizeRole, canonicalEmployeeId}) {
  const uidFromContext = cleanText(context?.auth?.uid);
  const uidFromResolver = cleanText(employee?.callerUid);
  const uid = uidFromContext || uidFromResolver;
  const docId = cleanText(employee?.id);
  const deny = () => { throw new ShiftEventMutationError("not_allowed", "Your Event access could not be verified."); };
  if (!uid || uid.includes("/") || !docId || docId.includes("/")
    || (uidFromContext && uidFromResolver && uidFromContext !== uidFromResolver)
    || context?.auth?.token?.firebase?.tenant != null
    || !transaction || typeof transaction.get !== "function") deny();
  const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
  const identity = require("./employeeIdentity");
  // A document read in a transaction participates in Firestore conflict detection:
  // if the principal is revoked/rebound concurrently, a commit cannot use stale authority.
  const principalSnap = await transaction.get(db.collection("employeeAccessPrincipals").doc(uid));
  const principal = principalSnap.exists ? principalSnap.data() : null;
  if (!principalHasCurrentAccess(principal, uid, Date.now())
    || cleanText(principal?.employeeDocumentId) !== docId
    || normalizeRole(principal?.role) !== role) deny();
  const actorSnap = await transaction.get(db.collection("employees").doc(docId));
  const latest = actorSnap.exists ? actorSnap.data() : null;
  if (!latest || cleanText(latest.authUid) !== uid || normalizeRole(latest.role) !== role
    || !identity.evaluateEmployeeAccess(latest, identity.todayIsoRiyadh(new Date())).allowed) deny();
  const normalizeId = value => {
    try { return cleanText(canonicalEmployeeId(value)); } catch { return ""; }
  };
  const expectedId = cleanText(actor?.employeeIdNormalized);
  const personId = normalizeId(latest.employeeIdNormalized || latest.employeeId);
  const principalId = normalizeId(principal.employeeId);
  const principalExact = principal.employeeIdExact == null ? principalId : normalizeId(principal.employeeIdExact);
  const principalNormalized = principal.employeeIdNormalized == null ? principalId : normalizeId(principal.employeeIdNormalized);
  if (!expectedId || !personId || personId !== expectedId
      || principalId !== expectedId || principalExact !== expectedId
      || principalNormalized !== expectedId) deny();
  return latest;
}

function createShiftEventMutationHandler({ functions, admin, db, resolveAuthenticatedEmployee, normalizeRole, canonicalEmployeeId, verifyNewEventSelection, requireVerifiedEventSelection = false }) {
  return async function mutateShiftEventOperational(payload = {}, context = {}) {
    try {
      const employee = await resolveAuthenticatedEmployee(context, payload);
      const role = normalizeRole(employee?.data?.role);
      const actorEmployeeIdRaw = cleanText(employee?.data?.employeeId || employee?.id);
      const actorEmployeeIdNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(actorEmployeeIdRaw) : actorEmployeeIdRaw);
      const actor = {
        employeeId: actorEmployeeIdRaw,
        employeeIdNormalized: actorEmployeeIdNormalized,
        name: cleanText(employee?.data?.fullName || employee?.data?.employeeName || employee?.data?.name || actorEmployeeIdRaw),
      };
      const action = cleanText(payload.action).toLowerCase();
      if (!["create", "amend", "decision", "follow_up_complete", "operation_close", "trainer_coverage_preview", "bulk"].includes(action)) {
        throw new ShiftEventMutationError("invalid_action", "Unsupported Shift Event mutation action.");
      }
      if (action === "bulk") {
        // Reject malformed/oversized/duplicate requests before the first write.
        // This is NOT a client-side loop of callable requests.
        if (!BULK_ACTOR_ROLES.has(role)) {
          throw new ShiftEventMutationError("not_allowed", "This action is not available.");
        }
        const batchId = cleanText(payload.batchId);
        const bulkAction = cleanText(payload.bulkAction).toLowerCase();
        const items = payload.items;
        if (!/^[a-zA-Z0-9_-]{16,96}$/.test(batchId) || !BULK_ACTIONS.has(bulkAction)
          || !Array.isArray(items) || items.length < 1 || items.length > BULK_MAX_EVENTS) {
          throw new ShiftEventMutationError("invalid_bulk_request", "Select up to 25 Events for one action.");
        }
        const ids = new Set();
        const validated = items.map((item) => {
          const id = cleanText(item?.eventId);
          const status = normalizeStatus(item?.expectedStatus);
          const revision = Number(item?.expectedRevision);
          if (!/^[a-zA-Z0-9_-]{1,180}$/.test(id) || ids.has(id)
            || !/^[a-z_]{3,90}$/.test(status)
            || !Number.isSafeInteger(revision) || revision < 1 || revision > 1000000000) {
            throw new ShiftEventMutationError("invalid_bulk_request", "Review your selection and try again.");
          }
          ids.add(id);
          return {eventId: id, expectedStatus: status, expectedRevision: revision};
        });
        // Preserve legacy signed-in token transport, if any. Authentication is
        // resolved and checked independently by the authoritative item handler.
        const singleAction = bulkAction === "approve" || bulkAction === "reject" ? "decision"
          : bulkAction === "operation_close" ? "operation_close" : "follow_up_complete";
        const outputs = new Array(validated.length);
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < validated.length) {
            const index = nextIndex++;
            const item = validated[index];
            try {
              const committed = await mutateShiftEventOperational({
                action: singleAction,
                ...(singleAction === "decision" ? { decision: bulkAction } : {}),
                ...item,
                bulkRequestId: batchId,
                bulkAction,
                ...(payload.idToken ? {idToken: payload.idToken} : {}),
                ...(payload.authToken ? {authToken: payload.authToken} : {}),
              }, context);
              outputs[index] = {
                eventId: item.eventId, ok: true, revision: committed.revision,
                replayed: committed.replayed === true, event: committed.event,
              };
            } catch (error) {
              const rawCode = cleanText(error?.details?.mutationCode || "needs_attention");
              const publicCode = ["not_found", "not_allowed", "scope_denied", "not_ready", "stale_revision"].includes(rawCode)
                ? rawCode : "needs_attention";
              outputs[index] = {eventId: item.eventId, ok: false, reason: publicCode};
            }
          }
        };
        await Promise.all(Array.from({length: Math.min(BULK_CONCURRENCY, validated.length)}, () => worker()));
        return {
          ok: true,
          completed: outputs.filter((entry) => entry.ok).length,
          needsAttention: outputs.filter((entry) => !entry.ok).length,
          results: outputs,
        };
      }
      if (action === "trainer_coverage_preview") {
        // Preview is read-only but must not return trainee information to a revoked principal.
        // Check before resolving any coverage; repeat immediately before returning.
        const recheckPreviewActor = () => db.runTransaction((transaction) => assertCurrentEventPrincipal({
          db, transaction, employee, context, role, actor, normalizeRole, canonicalEmployeeId,
        }));
        await recheckPreviewActor();
        const previewEvent = coveragePreviewEvent(payload.event || {}, canonicalEmployeeId);
        await assertActorCanCreate({
          db,
          actor,
          role,
          event: previewEvent,
          actingSupervisor: payload.actingSupervisor === true,
          canonicalEmployeeId,
        });
        const preview = await buildTraineeCoveragePreview({
          db,
          event: previewEvent,
          canonicalEmployeeId,
          excludeEventId: cleanText(payload.excludeEventId),
        });
        await recheckPreviewActor();
        return {
          ok: true,
          required: preview.required,
          affectedDays: preview.affectedDays,
          traineeCount: preview.traineeCount,
          items: preview.items,
        };
      }

      const eventId = cleanText(payload.eventId);
      const eventRef = action === "create" ? db.collection("shiftEvents").doc() : db.collection("shiftEvents").doc(eventId);
      if (action !== "create" && !eventId) throw new ShiftEventMutationError("invalid_event", "Event ID is required.");

      const actingCreateAccess = action === "create"
        ? await assertActorCanCreate({
            db,
            actor,
            role,
            event: payload.event || {},
            actingSupervisor: payload.actingSupervisor === true,
            canonicalEmployeeId,
            })
        : null;
      if (action === "amend" && !AMEND_ROLES.has(role)) {
        throw new ShiftEventMutationError("not_allowed", "This role cannot edit Events.");
      }

      // A bulk retry is proven against the immutable revision audit document,
      // not a separate receipt written after commit (which could be lost).
      const bulkRequestId = cleanText(payload.bulkRequestId);
      const bulkAction = cleanText(payload.bulkAction).toLowerCase();
      if (bulkRequestId && (!/^[a-zA-Z0-9_-]{16,96}$/.test(bulkRequestId)
        || !BULK_ACTIONS.has(bulkAction)
        || (action === "decision" && bulkAction !== cleanText(payload.decision).toLowerCase())
        || (action === "operation_close" && bulkAction !== "operation_close")
        || (action === "follow_up_complete" && !["complete_follow_up", "close_early_late"].includes(bulkAction))
        || !["decision", "follow_up_complete", "operation_close"].includes(action))) {
        throw new ShiftEventMutationError("invalid_bulk_request", "This action is not available.");
      }
      const bulkProof = bulkRequestId ? {
        bulkRequestId,
        bulkAction,
        bulkActorEmployeeId: actor.employeeIdNormalized,
        bulkActorRole: role,
        bulkActorKey: cleanText(employee.callerUid || context?.auth?.uid)
          ? createHash('sha256').update(cleanText(employee.callerUid || context?.auth?.uid)).digest('hex') : '', 
        bulkExpectedStatus: normalizeStatus(payload.expectedStatus),
        bulkExpectedRevision: Number(payload.expectedRevision),
      } : null;
      const serverTimestamp = (admin?.firestore?.FieldValue || FieldValue).serverTimestamp();
      const result = await db.runTransaction(async (transaction) => {
        // Every mutation, including supervisor-owned cancellation and creation, must
        // verify the same currently active authenticated actor INSIDE the transaction.
        // Concurrent role changes/revocations trigger a retry, rather than a stale write.
        await assertCurrentEventPrincipal({
          db, transaction, employee, context, role, actor, normalizeRole, canonicalEmployeeId,
        });
        // Explicit Acting compatibility: a scoped legacy client is permitted only
        // after the current assignment is re-read inside this transaction.
        let verifiedActingCreateAccess=actingCreateAccess;
        if(action==='create'&&actingCreateAccess) {
          const latest=await resolveActingSupervisorInTransaction({db,transaction,
            employeeId:actor.employeeIdNormalized,employeeName:actor.name,now:new Date()});
          if(!latest || latest.area!==actingCreateAccess.area
              ||latest.code!==actingCreateAccess.code
              ||latest.assignment.dateKey!==actingCreateAccess.assignment.dateKey
              ||latest.assignment.shift!==actingCreateAccess.assignment.shift
              ||!eventAffectedDates(payload.event||{}).every(date=>slotAllowed(latest,{
                targetDate:date,targetShift:normalizeShift(payload.event?.shift).toUpperCase(),
                targetArea:normalizeGroup(payload.event?.area),
              })))throw new ShiftEventMutationError('scope_denied','This Event is outside your current assignment.');
          verifiedActingCreateAccess=latest;
        }
        let current = null;
        let nextEvent = null;
        let revision = 1;
        let mutationType = action;
        let verifiedCreationSelection = null;

        if (action === "create") {
          nextEvent = sanitizeCreateEvent(payload.event || {}, actor, serverTimestamp, canonicalEmployeeId);
          // Search selection is re-authorized within the SAME Firestore transaction.
          // Default enforcement remains off for legacy clients until migration is proven.
          // Even with legacy mode, an explicitly supplied selection NEVER bypasses verification.
          verifiedCreationSelection = await verifyCreateSelectionInTransaction({
            transaction, selection: payload.newEventSelection,
            requireSelection: requireVerifiedEventSelection || payload.newEventClientContract === 'verified_search_v1', verifyNewEventSelection,
            event: nextEvent, actor, context, dates: eventAffectedDates(nextEvent),
            canonicalEmployeeId, errorType: ShiftEventMutationError,
          });
        } else {
          const snap = await transaction.get(eventRef);
          if (!snap.exists) throw new ShiftEventMutationError("not_found", "This Event is no longer available.");
          current = { id: snap.id, ...(snap.data() || {}) };
          // Owner and Operation may edit any Event. Line Manager and Supervisor
          // may edit only their own original entries. The creator is read from
          // the current document inside the same authoritative transaction.
          if (action === "amend" && role !== "owner" && role !== "operation"
              && !sameEventCreator(current, actor, canonicalEmployeeId)) {
            throw new ShiftEventMutationError("not_allowed", "You can edit only your own Event entries.");
          }
          // Guard all individual, bulk, retry and old-client mutations before
          // the revision replay path and before ANY write can be planned.
          // Any marker (even stale/corrupt) is a HOLD, never implicit reopening.
          await assertNoAdministrativeClosure(transaction, db, eventRef.id, ShiftEventMutationError);
          const currentRevision = Math.max(1, Number(current.operationalRevision) || 1);
          const expectedRevision = Math.max(1, Number(payload.expectedRevision) || currentRevision);
          if (bulkProof) {
            if (!bulkProof.bulkActorKey || !Number.isSafeInteger(bulkProof.bulkExpectedRevision)
              || bulkProof.bulkExpectedRevision < 1 || !bulkProof.bulkExpectedStatus) {
              throw new ShiftEventMutationError("invalid_bulk_request", "Review your selection and try again.");
            }
            if (expectedRevision !== currentRevision) {
              // Even if the Event has subsequently advanced, the immutable
              // revision at expected+1 proves that THIS item committed before.
              const auditSnapshot = await transaction.get(eventRef.collection("revisions").doc(revisionDocId(expectedRevision + 1)));
              const audit = auditSnapshot.exists ? auditSnapshot.data() : null;
              if (audit && Object.keys(bulkProof).every((key) => audit[key] === bulkProof[key])) {
                return {eventId: eventRef.id, event: current, revision: expectedRevision + 1,
                  mutationType: audit.mutationType, replayed: true};
              }
              throw new ShiftEventMutationError("stale_revision", "This Event has changed. Please refresh.");
            }
            // Follow-up and Early/Late closure share an internal action, but
            // must never be silently mixed under one user-visible bulk choice.
            if (action === "follow_up_complete") {
              const kind = normalizeEventType(current.eventType);
              const isAttendance = ATTENDANCE_CLOSURE_EVENT_TYPES.has(kind);
              if (isAttendance !== (bulkAction === "close_early_late")) {
                throw new ShiftEventMutationError("not_allowed", "This action is not available for the selected Event.");
              }
            }
            if (bulkProof.bulkExpectedStatus !== normalizeStatus(current.status)) {
              throw new ShiftEventMutationError("stale_revision", "This Event has changed. Please refresh.");
            }
          }
          if (expectedRevision !== currentRevision) {
            throw new ShiftEventMutationError("stale_revision", "This Event was updated by someone else. Reopen it before making changes.", {
              eventId: current.id,
              expectedRevision,
              currentRevision,
            });
          }

          if (action === "operation_close") {
            // Keep the closure strictly administrative: no roster/slot/claim/acting
            // recalculation. In particular, do NOT mutate updatedAt: eventSortTime
            // uses it to order overlapping operational Event effects.
            if (!Number.isSafeInteger(Number(payload.expectedRevision)) || Number(payload.expectedRevision) < 1) {
              throw new ShiftEventMutationError("stale_revision", "This Event has changed. Please refresh.");
            }
            if (normalizeStatus(payload.expectedStatus) !== normalizeStatus(current.status)) {
              throw new ShiftEventMutationError("stale_revision", "This Event has changed. Please refresh.");
            }
            assertOperationCloseAllowed(current, role, Date.now());
            revision = currentRevision + 1;
            const patch = {
              status: "operation_closed",
              operationClosedAt: serverTimestamp,
              operationClosedBy: actor.employeeId,
              operationClosedByName: actor.name,
              operationalRevision: revision,
              lifecycleStage: "complete",
              lifecycleDueAt: null,
            };
            transaction.update(eventRef, patch);
            transaction.set(eventRef.collection("revisions").doc(revisionDocId(revision)), {
              revision,
              mutationType: "operation_close",
              eventId: eventRef.id,
              ...(bulkProof || {}),
              changedFields: Object.keys(patch),
              before: {
                status: cleanText(current.status),
                operationalRevision: currentRevision,
                operationClosedAt: current.operationClosedAt || null,
              },
              after: {
                status: patch.status,
                operationalRevision: revision,
                operationClosedAt: serverTimestamp,
              },
              actorEmployeeId: actor.employeeId,
              actorName: actor.name,
              createdAt: serverTimestamp,
            }, { merge: false });
            return { eventId: eventRef.id, event: { ...current, ...patch }, revision, mutationType: "operation_close" };
          }
          if (action === "follow_up_complete") {
            const currentType = normalizeEventType(current.eventType);
            const currentStatus = normalizeStatus(current.status);
            const completingHrFollowUp = HR_FOLLOWUP_EVENT_TYPES.has(currentType)
              && currentStatus === "schedule_updated_pending_line_manager_followup";
            const completingAttendanceClosure = ATTENDANCE_CLOSURE_EVENT_TYPES.has(currentType)
              && currentStatus === "schedule_updated_pending_line_manager_closure";
            if (!EVENT_OPERATIONS_ROLES.has(role) || (!completingHrFollowUp && !completingAttendanceClosure)) {
              throw new ShiftEventMutationError("not_allowed", "This Event action is no longer available for your role.");
            }
            revision = currentRevision + 1;
            nextEvent = applyEventLifecycleSchedule(completingAttendanceClosure ? {
              ...current,
              status: "line_manager_closed",
              lineManagerClosedAt: serverTimestamp,
              lineManagerClosedBy: actor.employeeId,
              lineManagerClosedByName: actor.name,
              operationalRevision: revision,
              updatedAt: serverTimestamp,
              updatedBy: actor.employeeId,
              updatedByName: actor.name,
            } : {
              ...current,
              status: "line_manager_followup_completed",
              followUpStatus: "completed",
              hrEntryStatus: "completed",
              followUpCompletedAt: serverTimestamp,
              followUpCompletedBy: actor.employeeId,
              followUpCompletedByName: actor.name,
              operationalRevision: revision,
              updatedAt: serverTimestamp,
              updatedBy: actor.employeeId,
              updatedByName: actor.name,
            });
            mutationType = completingAttendanceClosure ? "complete_line_manager_closure" : "complete_follow_up";
          } else if (action === "amend") {
            if (NON_AMENDABLE_STATUSES.has(normalizeStatus(current.status))) {
              throw new ShiftEventMutationError("not_allowed", "Cancelled or rejected Events cannot be amended.");
            }
            nextEvent = sanitizeAmendEvent(current, payload.event || {}, actor, serverTimestamp, canonicalEmployeeId);
            revision = nextEvent.operationalRevision;
          } else if (action === "decision") {
            const decision = cleanText(payload.decision).toLowerCase();
            if (!["approve", "reject", "cancel"].includes(decision)) {
              throw new ShiftEventMutationError("invalid_decision", "Select a valid Event decision.");
            }
            const expectedStatus = normalizeStatus(payload.expectedStatus || current.status);
            if (expectedStatus !== normalizeStatus(current.status)) {
              throw new ShiftEventMutationError("stale_revision", "This Event was already updated. Reopen it before trying again.", {
                eventId: current.id,
                expectedStatus,
                currentStatus: normalizeStatus(current.status),
              });
            }
            const patch = decisionPatch(current, role, decision, actor, serverTimestamp, canonicalEmployeeId);
            revision = Math.max(1, Number(current.operationalRevision) || 1) + 1;
            nextEvent = { ...current, ...patch, operationalRevision: revision };
            mutationType = decision;
          }
        }

        const employeeIdNormalized = cleanText(canonicalEmployeeId ? canonicalEmployeeId(nextEvent.employeeId) : (nextEvent.employeeIdNormalized || nextEvent.employeeId));
        nextEvent = { ...nextEvent, employeeIdNormalized };
        const coverageLinkContext = await loadCoverageLinkContext({
          transaction,
          db,
          action,
          mutationType,
          eventRef,
          nextEvent,
          canonicalEmployeeId,
        });
        if (coverageLinkContext?.mode === "create") {
          const claim = coverageLinkContext.claim;
          nextEvent = {
            ...nextEvent,
            status: "schedule_updated_pending_operation_closure",
            requiresOperationApproval: false,
            approvedAt: claim.decidedAt || serverTimestamp,
            approvedBy: cleanText(claim.decidedByEmployeeId) || actor.employeeId,
            approvedByName: cleanText(claim.decidedByName) || actor.name,
            approvalSource: "coverage_claim",
            source: TIME_BALANCE_COVERAGE_SOURCE,
            coverageClaimId: coverageLinkContext.claimId,
            coverageOpportunityId: coverageLinkContext.opportunityId,
            coverageStartAt: new Date(coverageLinkContext.startMs).toISOString(),
            coverageEndAt: new Date(coverageLinkContext.endMs).toISOString(),
            timeBalanceCoverageType: cleanText(claim.coverageType || nextEvent.timeBalanceCoverageType || "shift").toLowerCase(),
            coverageLinkMode: COVERAGE_LINK_MODE,
            scheduleLinkedAt: serverTimestamp,
            scheduleLinkedBy: "system",
            scheduleLinkedByName: "DutySync",
          };
        }
        nextEvent = applyEventLifecycleSchedule(nextEvent);

        if (action === "follow_up_complete") {
          const attendanceClosure = ATTENDANCE_CLOSURE_EVENT_TYPES.has(normalizeEventType(current.eventType));
          transaction.update(eventRef, nextEvent);
          const revisionRef = eventRef.collection("revisions").doc(revisionDocId(revision));
          transaction.set(revisionRef, {
            revision,
            mutationType,
            eventId: eventRef.id,
            changedFields: attendanceClosure
              ? ["status", "lineManagerClosedAt", "lineManagerClosedBy", "lineManagerClosedByName"]
              : ["status", "followUpStatus", "hrEntryStatus", "followUpCompletedAt"],
            before: attendanceClosure ? {
              status: cleanText(current.status),
              lineManagerClosedAt: current.lineManagerClosedAt || null,
              lineManagerClosedBy: cleanText(current.lineManagerClosedBy),
              lineManagerClosedByName: cleanText(current.lineManagerClosedByName),
            } : {
              status: cleanText(current.status),
              followUpStatus: cleanText(current.followUpStatus),
              hrEntryStatus: cleanText(current.hrEntryStatus),
            },
            after: attendanceClosure ? {
              status: cleanText(nextEvent.status),
              lineManagerClosedAt: nextEvent.lineManagerClosedAt || null,
              lineManagerClosedBy: cleanText(nextEvent.lineManagerClosedBy),
              lineManagerClosedByName: cleanText(nextEvent.lineManagerClosedByName),
            } : {
              status: cleanText(nextEvent.status),
              followUpStatus: cleanText(nextEvent.followUpStatus),
              hrEntryStatus: cleanText(nextEvent.hrEntryStatus),
            },
            actorEmployeeId: actor.employeeId,
            actorName: actor.name,
            createdAt: serverTimestamp,
          }, { merge: false });
          return { eventId: eventRef.id, event: nextEvent, revision, mutationType };
        }

        const nextDates = eventAffectedDates(nextEvent);
        const previousDates = current ? eventAffectedDates(current) : [];
        const affectedDates = Array.from(new Set([...previousDates, ...nextDates]));
        if (!affectedDates.length) throw new ShiftEventMutationError("invalid_dates", "A valid operational date is required.");
        const shifts = Array.from(new Set([
          normalizeShift(current?.shift),
          normalizeShift(nextEvent.shift),
        ].filter(Boolean)));

        const shiftEvents = await loadActiveEventsForDates(transaction, db, affectedDates, canonicalEmployeeId);
        const bookingLeaveEvents = await loadConfirmedBookingLeaveEvents(transaction, db, affectedDates, canonicalEmployeeId);
        const activeEvents = [...shiftEvents, ...bookingLeaveEvents];
        const withoutCurrent = activeEvents.filter((event) => event.id !== eventRef.id);

        let currentKind = current ? eventKind(current.eventType) : "neutral";
        let nextKind = eventKind(nextEvent.eventType);
        // Notes-only amendments and lifecycle closure preserve the original Event.
        // Creating or moving an attendance record requires current working duty,
        // including legacy clients without a verified-search selection.
        const attendanceSlotChanged = action === "create" || (action === "amend" && [
          "employeeIdNormalized", "startDate", "endDate", "shift", "area", "eventType",
        ].some((key) => cleanText(current?.[key]) !== cleanText(nextEvent[key])));
        const requiresAttendanceDuty = attendanceSlotChanged
          && ATTENDANCE_CLOSURE_EVENT_TYPES.has(normalizeEventType(nextEvent.eventType));
        const needsBaseAssignment = currentKind !== "neutral" || nextKind !== "neutral"
          || !!verifiedActingCreateAccess || requiresAttendanceDuty;
        const rosterDocs = needsBaseAssignment
          ? await loadEmployeeRosterDocsForMutation(transaction, db, cleanText(nextEvent.employeeId || current?.employeeId), employeeIdNormalized)
          : [];

        if (requiresAttendanceDuty && verifiedCreationSelection?.verified !== true) {
          // Legacy clients use the current server roster in this transaction.
          // Verified search already checked certified duty in this SAME transaction.
          const dailyCoverage = await loadCoverageDocumentsForDates(transaction, db, nextDates);
          for (const date of nextDates) {
            const legacyBase = baseAssignmentForOperationalSlot(rosterDocs, date, normalizeShift(nextEvent.shift));
            const members = coverageMembersForShift(dailyCoverage.get(date) || [], normalizeShift(nextEvent.shift))
              .filter((member) => cleanText(canonicalEmployeeId(member.employeeId)) === employeeIdNormalized);
            // An ambiguous daily assignment is never resolved by choosing one.
            const base = members.length === 1 ? members[0].identity : members.length > 1
              ? codeIdentity("", "") : legacyBase;
            const duty = buildEmployeeSlotState(withoutCurrent, employeeIdNormalized,
              date, normalizeShift(nextEvent.shift), base);
            if (duty.hasConflict || duty.removeEvent || !duty.effectiveReservedCode
                || normalizeGroup(duty.effectiveReservedGroup) !== normalizeGroup(nextEvent.area)) {
              throw new ShiftEventMutationError("employee_unavailable",
                "This employee is unavailable for this attendance Event. Refresh and try again.");
            }
          }
        }

        if (action === "create" && verifiedActingCreateAccess) {
          assertActingSupervisorTargetEmployeeScope({
            access: verifiedActingCreateAccess,
            event: nextEvent,
            existingEvents: withoutCurrent,
            rosterDocs,
            employeeIdNormalized,
          });
        }

        if (action === "amend" && currentKind === "move") {
          assertCodeChangeAmendmentIsLatest(current, nextEvent, activeEvents, employeeIdNormalized);
        }

        if (action === "create" || action === "amend") {
          for (const date of nextDates) {
            const conflict = mutationConflictForCandidate(withoutCurrent, { id: eventRef.id, ...nextEvent }, employeeIdNormalized, date, normalizeShift(nextEvent.shift));
            if (conflict) throw new ShiftEventMutationError(conflict.code, conflict.message, conflict);
          }
          if (nextKind === "move") {
            assertCodeChangeBaseEligibility(nextEvent, rosterDocs);
            nextEvent = canonicalizeCodeChangeMutation({
              nextEvent,
              current,
              withoutCurrent,
              rosterDocs,
              employeeIdNormalized,
            });
            nextKind = eventKind(nextEvent.eventType);
          }
        }

        // Server-authorized Acting is embedded in the SAME Event transaction.
        // Ordinary Events with no Acting have zero extra Firestore reads/writes.
        const manpowerActingMutation = await prepareEventActingMutation({
          transaction, db, action, role, context, payload,
          current, nextEvent, eventId: eventRef.id, revision,
          fail: (code, message) => { throw new ShiftEventMutationError(code, message); },
        });
        nextEvent = manpowerActingMutation.nextEvent;

        const traineeCoverageMutation = await prepareTraineeCoverageMutation({
          transaction,
          db,
          current,
          nextEvent,
          action,
          eventId: eventRef.id,
          revision,
          rawPlan: payload.event?.traineeCoveragePlan,
          actor,
          serverTimestamp,
          canonicalEmployeeId,
        });
        nextEvent = traineeCoverageMutation.nextEvent;

        const proposedEvents = isImpactActiveAfterPatch(nextEvent)
          ? [...withoutCurrent, { id: eventRef.id, ...nextEvent }]
          : withoutCurrent;

        const targetCoverageDates = affectedDates.filter((date) => shifts.some((shift) => {
          const baseAssignment = baseAssignmentForOperationalSlot(rosterDocs, date, shift);
          const state = buildEmployeeSlotState(proposedEvents, employeeIdNormalized, date, shift, baseAssignment);
          return Boolean(state.effectiveReservedCode && state.effectiveReservedGroup);
        }));
        const coverageByDate = await loadCoverageDocumentsForDates(transaction, db, targetCoverageDates);

        const lockPlans = [];
        for (const date of affectedDates) {
          for (const shift of shifts) {
            lockPlans.push(await prepareEmployeeSlotLock({
              transaction,
              db,
              employeeIdNormalized,
              date,
              shift,
              events: proposedEvents,
              coverageByDate,
              canonicalEmployeeId,
              baseAssignment: baseAssignmentForOperationalSlot(rosterDocs, date, shift),
              allowConflict: action === "decision",
            }));
          }
        }

        const plannedTransactionWrites = lockPlans.reduce((total, plan) => total + estimatedLockPlanWrites(plan), 0)
          + traineeCoverageMutation.writeCount + (traineeCoverageMutation.writeCount ? 1 : 0)
          + manpowerActingMutation.writeCount + 6 + (coverageLinkContext ? 1 : 0);
        if (plannedTransactionWrites > MAX_TRANSACTION_WRITES) {
          throw new ShiftEventMutationError(
            "mutation_too_large",
            "This Event spans too many operational slots for one atomic save. Split it into smaller Events.",
            { affectedDates: affectedDates.length, plannedTransactionWrites },
          );
        }

        lockPlans.forEach((plan) => applyEmployeeSlotLockPlan({
          transaction,
          db,
          plan,
          actor,
          serverTimestamp,
        }));
        applyTraineeCoverageWritePlans(transaction, traineeCoverageMutation.writePlans);
        if (traineeCoverageMutation.writeCount > 0) {
          const coverageAffected = [...existingCoverageAssignments(current), ...existingCoverageAssignments(nextEvent)];
          const changedEmployees = [...new Set(coverageAffected.flatMap((row) => [
            row.traineeEmployeeId, row.displacedTrainerEmployeeId, row.replacementTrainerEmployeeId,
          ]).filter(Boolean).map((value) => cleanText(canonicalEmployeeId ? canonicalEmployeeId(value) : value)).filter(Boolean))];
          const changedDates = [...new Set(coverageAffected.map((row) => cleanText(row.date)).filter(Boolean))];
          transaction.set(db.collection("systemSignals").doc("scheduleChanges"), {
            type: "event_trainee_coverage",
            swapId: `event_trainee_coverage_${eventRef.id}_${revision}`,
            affectedDates: changedDates,
            affectedEmployeeIds: changedEmployees,
            orienteeReviewCount: 1,
            updatedAtIso: new Date().toISOString(),
            updatedAt: serverTimestamp,
          }, { merge: true });
        }
        manpowerActingMutation.apply(transaction);

        if (action === "create") {
          transaction.create(eventRef, nextEvent);
          revision = 1;
        } else if (action === "amend") {
          const changed = changedEventFields(current, nextEvent);
          if (!changed.length) throw new ShiftEventMutationError("no_changes", "No Event changes were detected.");
          transaction.update(eventRef, nextEvent);
        } else {
          const patch = {};
          Object.keys(nextEvent).forEach((key) => {
            if (!current || fieldChanged(current, nextEvent, key)) patch[key] = nextEvent[key];
          });
          transaction.update(eventRef, patch);
        }

        if (coverageLinkContext?.mode === "create") {
          transaction.update(coverageLinkContext.claimRef, {
            status: "confirmed",
            scheduleStatus: COVERAGE_LINK_SCHEDULE_STATUS,
            linkedEventId: eventRef.id,
            linkedEventRevision: revision,
            scheduleConfirmationSource: "shift_event",
            scheduledAt: serverTimestamp,
            scheduledByEmployeeId: actor.employeeId,
            scheduledByName: actor.name,
            updatedAt: serverTimestamp,
          });
        } else if (coverageLinkContext?.mode === "amend") {
          transaction.update(coverageLinkContext.claimRef, {
            linkedEventRevision: revision,
            linkedEventUpdatedAt: serverTimestamp,
            updatedAt: serverTimestamp,
          });
        } else if (coverageLinkContext?.mode === "cancel") {
          transaction.update(coverageLinkContext.claimRef, {
            status: "approved",
            scheduleStatus: "pending_event",
            linkedEventId: "",
            linkedEventRevision: null,
            scheduleConfirmationSource: "",
            scheduledAt: null,
            scheduledByEmployeeId: "",
            scheduledByName: "",
            scheduleUnlinkedAt: serverTimestamp,
            scheduleUnlinkedByEmployeeId: actor.employeeId,
            scheduleUnlinkedByName: actor.name,
            updatedAt: serverTimestamp,
          });
        }

        const revisionRef = eventRef.collection("revisions").doc(revisionDocId(revision));
        transaction.set(revisionRef, {
          revision,
          mutationType,
          eventId: eventRef.id,
          ...(bulkProof || {}),
          changedFields: current ? changedEventFields(current, nextEvent) : Object.keys(nextEvent),
          before: current ? {
            eventType: normalizeEventType(current.eventType),
            eventTypeLabel: cleanText(current.eventTypeLabel),
            startDate: current.startDate || "",
            endDate: current.endDate || "",
            affectedDates: eventAffectedDates(current),
            shift: normalizeShift(current.shift),
            area: cleanText(current.area),
            originalArea: cleanText(current.originalArea),
            originalShiftCode: normalizeScheduleCode(current.originalShiftCode),
            newShiftCode: normalizeScheduleCode(current.newShiftCode),
            code: normalizeScheduleCode(current.code),
            hours: Number(current.hours) || 0,
            reason: cleanText(current.reason),
            notes: cleanText(current.notes),
            status: cleanText(current.status),
            codeChangeSequence: codeChangeSequenceValue(current),
            source: cleanText(current.source),
            coverageClaimId: cleanText(current.coverageClaimId),
            coverageOpportunityId: cleanText(current.coverageOpportunityId),
            coverageLinkMode: cleanText(current.coverageLinkMode),
            approvalSource: cleanText(current.approvalSource),
            scheduleLinkedAt: current.scheduleLinkedAt || null,
            scheduleLinkedBy: cleanText(current.scheduleLinkedBy),
            scheduleLinkedByName: cleanText(current.scheduleLinkedByName),
            traineeCoverageRequired: current.traineeCoverageRequired === true,
            traineeCoverageCount: existingCoverageAssignments(current).length,
          } : null,
          after: {
            eventType: normalizeEventType(nextEvent.eventType),
            eventTypeLabel: cleanText(nextEvent.eventTypeLabel),
            startDate: nextEvent.startDate || "",
            endDate: nextEvent.endDate || "",
            affectedDates: eventAffectedDates(nextEvent),
            shift: normalizeShift(nextEvent.shift),
            area: cleanText(nextEvent.area),
            originalArea: cleanText(nextEvent.originalArea),
            originalShiftCode: normalizeScheduleCode(nextEvent.originalShiftCode),
            newShiftCode: normalizeScheduleCode(nextEvent.newShiftCode),
            code: normalizeScheduleCode(nextEvent.code),
            hours: Number(nextEvent.hours) || 0,
            reason: cleanText(nextEvent.reason),
            notes: cleanText(nextEvent.notes),
            status: cleanText(nextEvent.status),
            codeChangeSequence: codeChangeSequenceValue(nextEvent),
            source: cleanText(nextEvent.source),
            coverageClaimId: cleanText(nextEvent.coverageClaimId),
            coverageOpportunityId: cleanText(nextEvent.coverageOpportunityId),
            coverageLinkMode: cleanText(nextEvent.coverageLinkMode),
            approvalSource: cleanText(nextEvent.approvalSource),
            scheduleLinkedAt: nextEvent.scheduleLinkedAt || null,
            scheduleLinkedBy: cleanText(nextEvent.scheduleLinkedBy),
            scheduleLinkedByName: cleanText(nextEvent.scheduleLinkedByName),
            traineeCoverageRequired: nextEvent.traineeCoverageRequired === true,
            traineeCoverageCount: existingCoverageAssignments(nextEvent).length,
          },
          actorEmployeeId: actor.employeeId,
          actorName: actor.name,
          createdAt: serverTimestamp,
        }, { merge: false });

        return { eventId: eventRef.id, event: nextEvent, revision, mutationType };
      });

      const persistedSnap = await db.collection("shiftEvents").doc(result.eventId).get();
      const persistedEvent = persistedSnap.exists ? (persistedSnap.data() || {}) : result.event;
      return {
        ok: true,
        eventId: result.eventId,
        revision: result.revision,
        mutationType: result.mutationType,
        event: serializeEvent(result.eventId, persistedEvent),
        ...(result.replayed ? {replayed: true} : {}),
      };
    } catch (error) {
      throw mapMutationError(functions, error);
    }
  };
}

module.exports = {
  ACTIVE_EVENT_STATUSES,
  LOCK_COLLECTION,
  ShiftEventMutationError,
  buildEmployeeSlotState,
  assertActingSupervisorTargetEmployeeScope,
  codeLockId,
  createShiftEventMutationHandler,
  dueLifecycleTransition,
  operationCloseDueAt,
  assertOperationCloseAllowed,
  eventLifecycleSchedule,
  processDueEventLifecycle,
  employeeLockId,
  eventAffectedDates,
  eventKind,
  eventTargetIdentity,
  isAssignableOperationalTarget,
  mutationConflictForCandidate,
  periodLabelForDate,
  // Read-only business-domain helpers for the trusted Event/Booking duty adapter.
  loadActiveEventsForDates,
  loadConfirmedBookingLeaveEvents,
};
