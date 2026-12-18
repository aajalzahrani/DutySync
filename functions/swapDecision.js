"use strict";

const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { normalizeRole } = require("./roles");
const { buildNotificationDocument, notificationDocumentId } = require("./notificationReliability");
const {
  SWAP_WORKFLOW_VERSION,
  autoApprovalDecision,
  loadLinkedSwapValidationContext,
  loadSwapValidationContext,
  normalizeSwapAutoApprovalSettings,
  personnelFileAllowsSwap,
} = require("./swapAutoApproval");
const {
  DERIVED_SYNC_VERSION,
  prepareDerivedScheduleSyncPlan,
} = require("./swapDerivedScheduleSync");

const SWAP_OPEN_DEADLINES_COLLECTION = "swapOpenDeadlines";
const SWAP_ACCEPTANCE_GUARD_COLLECTION = "swapAcceptanceGuardStates";
const LEGACY_ACCEPTANCE_RECONCILIATION_VERSION = 1;
const SWAP_ACCEPTANCE_GUARD_VERSION = 1;
const LINKED_SWAP_VERSION = 1;
const OPERATION_REJECTION_NOTE_MAX_LENGTH = 280;
const OPERATION_REJECTION_REASON_CONTRACT_VERSION = 2;
const SMART_DISCOVERY_BATCH_LIMIT = 50;
const SMART_DISCOVERY_CONCURRENCY = 4;

const TERMINAL_SWAP_STATUSES = new Set([
  "approved",
  "rejected",
  "cancelled",
  "rejected_by_b",
  "rejected_by_supervisor",
  "closed_shift_started",
]);

const FINAL_DECISIONS = new Map([
  ["approved", "Approved"],
  ["rejected_by_supervisor", "Rejected"],
]);


const EMPLOYEE_DECLINE_REASONS = Object.freeze({
  not_available: "Not available",
  schedule_conflict: "Schedule conflict",
  personal_commitment: "Personal commitment",
  prefer_not_to_swap: "Prefer not to swap",
  other: "Other",
});

const OPERATION_REJECTION_REASONS = Object.freeze({
  personnel_file: "Personnel File",
  work_rest: "Work & Rest",
  coverage: "Coverage",
  schedule_conflict: "Schedule conflict",
  eligibility: "Eligibility",
  timing: "Timing / cutoff",
  staffing: "Staffing needs",
  policy: "Policy requirement",
  other: "Other",
});

const OPERATION_REJECTION_SUGGESTIONS = Object.freeze({
  personnel_file_blocked: "personnel_file",
  work_rest_pattern_invalid: "work_rest",
  coverage_documents_missing: "coverage",
  linked_schedule_conflict: "schedule_conflict",
  linked_counterpart_assignment_missing: "schedule_conflict",
  linked_receiver_already_working_requester_date: "schedule_conflict",
  linked_requester_already_working_target_date: "schedule_conflict",
  schedule_changed_after_request: "schedule_conflict",
  smart_candidate_not_verified: "schedule_conflict",
  smart_shift_group_mismatch: "schedule_conflict",
  smart_schedule_code_ineligible: "eligibility",
  availability_context_missing: "schedule_conflict",
  requester_shift_missing: "schedule_conflict",
  receiver_shift_missing: "schedule_conflict",
  requester_shift_not_working: "schedule_conflict",
  receiver_shift_not_working: "schedule_conflict",
  past_shift_date: "schedule_conflict",
  requester_inactive: "eligibility",
  receiver_inactive: "eligibility",
  linked_receiver_inactive: "eligibility",
  linked_participants_not_unique: "eligibility",
  supervisor_shift_ineligible: "eligibility",
  minimum_lead_time_not_met: "timing",
  unsupported_shift_code: "policy",
});

function isLinkedSwap(swap) {
  return String(swap?.requestShape || "").trim().toLowerCase() === "linked"
    || Number(swap?.linkedVersion || 0) >= LINKED_SWAP_VERSION;
}

function linkedLegRows(swap) {
  return (Array.isArray(swap?.linkedLegs) ? swap.linkedLegs : []).slice(0, 2);
}

function swapParticipantIds(swap) {
  const values = [swap?.fromUserIdNormalized || swap?.fromUserId];
  if (isLinkedSwap(swap)) {
    linkedLegRows(swap).forEach((leg) => values.push(leg?.toUserIdNormalized || leg?.toUserId));
  } else {
    values.push(swap?.toUserIdNormalized || swap?.toUserId);
  }
  const ids = [];
  values.forEach((value) => {
    try {
      const id = canonicalSwapEmployeeId(value, "participant employee ID");
      if (id && !ids.includes(id)) ids.push(id);
    } catch {
      // Invalid participant IDs are handled by authoritative validation.
    }
  });
  return ids;
}

function swapParticipantDisplayNames(swap) {
  if (!isLinkedSwap(swap)) {
    return [
      String(swap?.fromUserName || swap?.fromUserId || "Employee A").trim(),
      String(swap?.toUserName || swap?.toUserId || "Employee B").trim(),
    ];
  }
  return [
    String(swap?.fromUserName || swap?.fromUserId || "Employee A").trim(),
    ...linkedLegRows(swap).map((leg, index) => String(leg?.toUserName || leg?.toUserId || `Employee ${index === 0 ? "B" : "C"}`).trim()),
  ];
}

function swapRelevantDates(swap) {
  if (!isLinkedSwap(swap)) {
    return [swap?.yourShiftDate, swap?.colleagueShiftDate].map((value) => String(value || "").trim()).filter(Boolean);
  }
  return linkedLegRows(swap)
    .flatMap((leg) => [leg?.yourShiftDate, leg?.colleagueShiftDate])
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function requestCodeForSwap({ swapId, requestShape, requestMode, today }) {
  const compactDate = String(today || "").replace(/-/g, "").slice(2);
  const suffix = String(swapId || "").replace(/[^a-z0-9]/gi, "").slice(-4).toUpperCase().padStart(4, "0");
  const prefix = requestShape === "linked" ? "LS" : requestMode === "smart" ? "SS" : "MS";
  return `${prefix}-${compactDate}-${suffix}`;
}

function linkedResponseSummary(legs) {
  const rows = Array.isArray(legs) ? legs : [];
  const accepted = rows.filter((leg) => String(leg?.responseStatus || "").toLowerCase() === "accepted").length;
  const rejected = rows.filter((leg) => String(leg?.responseStatus || "").toLowerCase() === "rejected").length;
  return {
    required: rows.length,
    accepted,
    rejected,
    waiting: Math.max(0, rows.length - accepted - rejected),
  };
}

function normalizeEmployeeDeclineReason(value) {
  const code = String(value || "other").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(EMPLOYEE_DECLINE_REASONS, code) ? code : "other";
}

function normalizeOperationRejectionReason(value) {
  const code = String(value || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(OPERATION_REJECTION_REASONS, code) ? code : "";
}

function normalizeOperationRejectionNote(value) {
  const note = String(value || "").replace(/\r\n/g, "\n").trim();
  if (note.length > OPERATION_REJECTION_NOTE_MAX_LENGTH) {
    throw new SwapDecisionError("invalid-argument", `Decision note must be ${OPERATION_REJECTION_NOTE_MAX_LENGTH} characters or fewer.`);
  }
  return note;
}

function operationReviewReasonCode(swap) {
  const evaluation = swap?.autoApprovalEvaluation || {};
  const hardReasons = Array.isArray(swap?.operationReviewHardReasons)
    ? swap.operationReviewHardReasons
    : Array.isArray(evaluation?.hardReasons) ? evaluation.hardReasons : [];
  const reasons = Array.isArray(swap?.operationReviewReasons)
    ? swap.operationReviewReasons
    : Array.isArray(evaluation?.reasons) ? evaluation.reasons : [];
  return String(
    hardReasons[0]
      || reasons[0]
      || swap?.operationReviewReason
      || evaluation?.operationReviewReason
      || swap?.autoApprovalReason
      || evaluation?.autoApprovalReason
      || ""
  ).trim();
}

function suggestedOperationRejectionReasonCode(swap) {
  return OPERATION_REJECTION_SUGGESTIONS[operationReviewReasonCode(swap)] || "";
}

function resolveOperationRejectionReason({ swap, reasonCode, reasonNote, reasonContractVersion }) {
  const requestedCode = normalizeOperationRejectionReason(reasonCode);
  const note = normalizeOperationRejectionNote(reasonNote);
  const strict = Number(reasonContractVersion || 0) >= OPERATION_REJECTION_REASON_CONTRACT_VERSION;

  if (strict && !requestedCode) {
    throw new SwapDecisionError("invalid-argument", "Choose a rejection reason before completing this decision.");
  }
  if (strict && requestedCode === "other" && !note) {
    throw new SwapDecisionError("invalid-argument", "Add a short note when choosing Other.");
  }

  const code = requestedCode || suggestedOperationRejectionReasonCode(swap) || "other";
  return {
    code,
    label: OPERATION_REJECTION_REASONS[code] || OPERATION_REJECTION_REASONS.other,
    note,
    source: requestedCode ? "reviewer" : "compatibility_suggestion",
  };
}

async function validationForSwap({ tx, db, swap, now }) {
  return isLinkedSwap(swap)
    ? loadLinkedSwapValidationContext({ tx, db, swap, now })
    : loadSwapValidationContext({ tx, db, swap, now });
}

class SwapDecisionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SwapDecisionError";
    this.code = code;
  }
}

function requireText(value, field) {
  const text = String(value || "").trim();
  if (!text) throw new SwapDecisionError("failed-precondition", `Swap ${field} is missing.`);
  return text;
}

function canonicalSwapEmployeeId(value, field) {
  try {
    const id = canonicalEmployeeId(value);
    if (!id) throw new Error("empty");
    return String(id);
  } catch {
    throw new SwapDecisionError("failed-precondition", `Swap ${field} is invalid.`);
  }
}

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function nameTokens(value) {
  return normalizeName(value).split(" ").map((item) => item.trim()).filter((item) => item.length >= 2);
}

function compactName(value) {
  return nameTokens(value).join("");
}

function numericEmployeeId(value) {
  return String(value || "").replace(/[^\d]/g, "").replace(/^0+/, "").trim();
}

function fuzzyOnCallMatchesEmployee(onCallName, employee = {}, employeeDocId = "") {
  const onCallId = numericEmployeeId(onCallName);
  const employeeId = numericEmployeeId(employee.employeeIdNormalized || employee.employeeId || employeeDocId);
  if (onCallId && employeeId && onCallId === employeeId) return true;

  const employeeName = employee.fullName || employee.name || employee.employeeName || employee.displayName;
  const onCallTokens = nameTokens(onCallName);
  const employeeTokens = nameTokens(employeeName);
  if (!onCallTokens.length || !employeeTokens.length) return false;

  const onCallCompact = compactName(onCallName);
  const employeeCompact = compactName(employeeName);
  if (onCallCompact.length >= 5 && employeeCompact.includes(onCallCompact)) return true;
  if (employeeCompact.length >= 5 && onCallCompact.includes(employeeCompact)) return true;

  const matched = onCallTokens.filter((token) => employeeTokens.some((candidate) => candidate === token || candidate.startsWith(token) || token.startsWith(candidate)));
  return matched.length >= Math.min(2, onCallTokens.length);
}

function addDaysIso(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function isoWeekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function isWeekendOrSunday(date) {
  return [5, 6, 0].includes(isoWeekday(date));
}

function isOnCallEligibleSwap(swap, today) {
  const tomorrow = addDaysIso(today, 1);
  const swapDates = swapRelevantDates(swap);
  if (swapDates.some((date) => date === today || date === tomorrow)) return true;

  const todayDay = isoWeekday(today);
  if (![5, 6].includes(todayDay)) return false;
  const weekendDates = [today];
  if (todayDay === 5) weekendDates.push(addDaysIso(today, 1), addDaysIso(today, 2));
  if (todayDay === 6) weekendDates.push(addDaysIso(today, 1));
  return swapDates.some((date) => weekendDates.includes(date) && isWeekendOrSunday(date));
}

function withSwapTrace(shift, swapId, swappedWith, originalShift, updatedBy, updatedAtIso) {
  return {
    ...(shift || {}),
    originalShift: originalShift || null,
    swapId,
    swappedWith,
    scheduleUpdatedBy: updatedBy,
    scheduleUpdatedAt: updatedAtIso,
  };
}

function calculateApprovedRosterUpdates({
  swap,
  fromRoster,
  fromRosterOnOtherDate,
  toRosterOnOtherDate,
  toRoster,
  updatedBy,
  updatedAtIso,
}) {
  const swapId = requireText(swap.id, "ID");
  const fromUserId = requireText(swap.fromUserId, "requester employee ID");
  const toUserId = requireText(swap.toUserId, "receiver employee ID");
  const fromDate = requireText(swap.yourShiftDate, "requester date");
  const toDate = requireText(swap.colleagueShiftDate, "receiver date");
  const requesterOnRequesterDate = fromRoster?.shifts?.[fromDate];
  const requesterOnReceiverDate = (fromRosterOnOtherDate || fromRoster)?.shifts?.[toDate];
  const receiverOnRequesterDate = (toRosterOnOtherDate || toRoster)?.shifts?.[fromDate];
  const receiverOnReceiverDate = toRoster?.shifts?.[toDate];
  if (!requesterOnRequesterDate || !requesterOnReceiverDate || !receiverOnRequesterDate || !receiverOnReceiverDate) {
    throw new SwapDecisionError("failed-precondition", "Could not find all schedule assignments required for this swap.");
  }

  if (fromDate === toDate) {
    return {
      patches: {
        requesterOnRequesterDate: {
          [`shifts.${fromDate}`]: withSwapTrace(receiverOnRequesterDate, swapId, toUserId, requesterOnRequesterDate, updatedBy, updatedAtIso),
        },
        requesterOnReceiverDate: {},
        receiverOnRequesterDate: {
          [`shifts.${fromDate}`]: withSwapTrace(requesterOnRequesterDate, swapId, fromUserId, receiverOnRequesterDate, updatedBy, updatedAtIso),
        },
        receiverOnReceiverDate: {},
      },
      swapScheduleUpdate: {
        scheduleApplied: true,
        scheduleAppliedAt: updatedAtIso,
        scheduleAppliedBy: updatedBy,
        scheduleMutationVersion: 3,
      },
    };
  }

  return {
    patches: {
      // Exchange both employees' complete assignments on both dates. This moves
      // the working day and the corresponding rest/leave assignment together.
      requesterOnRequesterDate: {
        [`shifts.${fromDate}`]: withSwapTrace(receiverOnRequesterDate, swapId, toUserId, requesterOnRequesterDate, updatedBy, updatedAtIso),
      },
      requesterOnReceiverDate: {
        [`shifts.${toDate}`]: withSwapTrace(receiverOnReceiverDate, swapId, toUserId, requesterOnReceiverDate, updatedBy, updatedAtIso),
      },
      receiverOnRequesterDate: {
        [`shifts.${fromDate}`]: withSwapTrace(requesterOnRequesterDate, swapId, fromUserId, receiverOnRequesterDate, updatedBy, updatedAtIso),
      },
      receiverOnReceiverDate: {
        [`shifts.${toDate}`]: withSwapTrace(requesterOnReceiverDate, swapId, fromUserId, receiverOnReceiverDate, updatedBy, updatedAtIso),
      },
    },
    swapScheduleUpdate: {
      scheduleApplied: true,
      scheduleAppliedAt: updatedAtIso,
      scheduleAppliedBy: updatedBy,
      scheduleMutationVersion: 3,
    },
  };
}

function approvedRosterWritePlan({ admin, swap, validation, updatedBy, updatedAtIso }) {
  const calculation = calculateApprovedRosterUpdates({
    swap,
    fromRoster: validation.fromRosterDoc?.data || {},
    fromRosterOnOtherDate: validation.fromRosterDocOnOtherDate?.data || {},
    toRosterOnOtherDate: validation.toRosterDocOnOtherDate?.data || {},
    toRoster: validation.toRosterDoc?.data || {},
    updatedBy,
    updatedAtIso,
  });
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  const metadata = {
    updatedAt: timestamp,
    lastScheduleChangeAt: timestamp,
    lastScheduleChangeType: "swap",
    lastScheduleChangeId: String(swap.id || ""),
  };
  const targets = [
    [validation.fromRosterDoc?.ref, calculation.patches.requesterOnRequesterDate],
    [validation.fromRosterDocOnOtherDate?.ref, calculation.patches.requesterOnReceiverDate],
    [validation.toRosterDocOnOtherDate?.ref, calculation.patches.receiverOnRequesterDate],
    [validation.toRosterDoc?.ref, calculation.patches.receiverOnReceiverDate],
  ];
  const byPath = new Map();
  targets.forEach(([ref, patch]) => {
    if (!ref || !patch || Object.keys(patch).length === 0) return;
    const current = byPath.get(ref.path) || { ref, update: {} };
    Object.assign(current.update, patch, metadata);
    byPath.set(ref.path, current);
  });

  const fromUserId = canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID");
  const toUserId = canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID");
  const fromDate = requireText(swap.yourShiftDate, "requester date");
  const toDate = requireText(swap.colleagueShiftDate, "receiver date");
  const requesterOnRequesterDate = validation.fromRosterDoc?.data?.shifts?.[fromDate];
  const requesterOnReceiverDate = validation.fromRosterDocOnOtherDate?.data?.shifts?.[toDate];
  const receiverOnRequesterDate = validation.toRosterDocOnOtherDate?.data?.shifts?.[fromDate];
  const receiverOnReceiverDate = validation.toRosterDoc?.data?.shifts?.[toDate];
  const changes = [
    {
      employeeId: fromUserId,
      employeeName: employeeDisplayName(validation.fromEmployee, fromUserId),
      date: fromDate,
      rosterData: validation.fromRosterDoc?.data || {},
      oldShift: requesterOnRequesterDate,
      newShift: calculation.patches.requesterOnRequesterDate[`shifts.${fromDate}`],
    },
    {
      employeeId: fromUserId,
      employeeName: employeeDisplayName(validation.fromEmployee, fromUserId),
      date: toDate,
      rosterData: validation.fromRosterDocOnOtherDate?.data || {},
      oldShift: requesterOnReceiverDate,
      newShift: calculation.patches.requesterOnReceiverDate[`shifts.${toDate}`],
    },
    {
      employeeId: toUserId,
      employeeName: employeeDisplayName(validation.toEmployee, toUserId),
      date: fromDate,
      rosterData: validation.toRosterDocOnOtherDate?.data || {},
      oldShift: receiverOnRequesterDate,
      newShift: calculation.patches.receiverOnRequesterDate[`shifts.${fromDate}`],
    },
    {
      employeeId: toUserId,
      employeeName: employeeDisplayName(validation.toEmployee, toUserId),
      date: toDate,
      rosterData: validation.toRosterDoc?.data || {},
      oldShift: receiverOnReceiverDate,
      newShift: calculation.patches.receiverOnReceiverDate[`shifts.${toDate}`],
    },
  ].filter((change) => change.oldShift && change.newShift);

  return {
    writes: Array.from(byPath.values()),
    changes,
    swapScheduleUpdate: calculation.swapScheduleUpdate,
  };
}


function approvedLinkedRosterWritePlan({ admin, swap, validation, updatedBy, updatedAtIso }) {
  const fromUserId = canonicalSwapEmployeeId(swap.fromUserIdNormalized || swap.fromUserId, "requester employee ID");
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  const metadata = {
    updatedAt: timestamp,
    lastScheduleChangeAt: timestamp,
    lastScheduleChangeType: "swap",
    lastScheduleChangeId: String(swap.id || ""),
  };
  const byPath = new Map();
  const changes = [];

  (validation.legs || []).forEach((leg) => {
    const receiverId = canonicalSwapEmployeeId(leg.toUserId, "receiver employee ID");
    const legSwap = {
      id: swap.id,
      fromUserId,
      toUserId: receiverId,
      yourShiftDate: leg.yourShiftDate,
      colleagueShiftDate: leg.colleagueShiftDate,
    };
    const calculation = calculateApprovedRosterUpdates({
      swap: legSwap,
      fromRoster: leg.fromRosterDoc?.data || {},
      fromRosterOnOtherDate: leg.fromRosterDocOnOtherDate?.data || {},
      toRosterOnOtherDate: leg.toRosterDocOnOtherDate?.data || {},
      toRoster: leg.toRosterDoc?.data || {},
      updatedBy,
      updatedAtIso,
    });
    const targets = [
      [leg.fromRosterDoc?.ref, calculation.patches.requesterOnRequesterDate],
      [leg.fromRosterDocOnOtherDate?.ref, calculation.patches.requesterOnReceiverDate],
      [leg.toRosterDocOnOtherDate?.ref, calculation.patches.receiverOnRequesterDate],
      [leg.toRosterDoc?.ref, calculation.patches.receiverOnReceiverDate],
    ];
    targets.forEach(([ref, patch]) => {
      if (!ref || !patch || Object.keys(patch).length === 0) return;
      const current = byPath.get(ref.path) || { ref, update: {} };
      Object.assign(current.update, patch, metadata);
      byPath.set(ref.path, current);
    });

    const fromDate = leg.yourShiftDate;
    const toDate = leg.colleagueShiftDate;
    const requesterOnRequesterDate = leg.fromRosterDoc?.data?.shifts?.[fromDate];
    const requesterOnReceiverDate = leg.fromRosterDocOnOtherDate?.data?.shifts?.[toDate];
    const receiverOnRequesterDate = leg.toRosterDocOnOtherDate?.data?.shifts?.[fromDate];
    const receiverOnReceiverDate = leg.toRosterDoc?.data?.shifts?.[toDate];
    const receiverName = employeeDisplayName(leg.receiver?.employee, receiverId);
    const requesterName = employeeDisplayName(validation.fromEmployee, fromUserId);
    [
      {
        employeeId: fromUserId,
        employeeName: requesterName,
        date: fromDate,
        rosterData: leg.fromRosterDoc?.data || {},
        oldShift: requesterOnRequesterDate,
        newShift: calculation.patches.requesterOnRequesterDate[`shifts.${fromDate}`],
      },
      {
        employeeId: fromUserId,
        employeeName: requesterName,
        date: toDate,
        rosterData: leg.fromRosterDocOnOtherDate?.data || {},
        oldShift: requesterOnReceiverDate,
        newShift: calculation.patches.requesterOnReceiverDate[`shifts.${toDate}`],
      },
      {
        employeeId: receiverId,
        employeeName: receiverName,
        date: fromDate,
        rosterData: leg.toRosterDocOnOtherDate?.data || {},
        oldShift: receiverOnRequesterDate,
        newShift: calculation.patches.receiverOnRequesterDate[`shifts.${fromDate}`],
      },
      {
        employeeId: receiverId,
        employeeName: receiverName,
        date: toDate,
        rosterData: leg.toRosterDoc?.data || {},
        oldShift: receiverOnReceiverDate,
        newShift: calculation.patches.receiverOnReceiverDate[`shifts.${toDate}`],
      },
    ].filter((change) => change.oldShift && change.newShift).forEach((change) => changes.push(change));
  });

  return {
    writes: Array.from(byPath.values()),
    changes,
    swapScheduleUpdate: {
      scheduleApplied: true,
      scheduleAppliedAt: updatedAtIso,
      scheduleAppliedBy: updatedBy,
      scheduleMutationVersion: 4,
    },
  };
}

function approvedRosterWritePlanForSwap(args) {
  return isLinkedSwap(args.swap)
    ? approvedLinkedRosterWritePlan(args)
    : approvedRosterWritePlan(args);
}

function actorIdentity(actor) {
  const data = actor?.data || {};
  const id = canonicalSwapEmployeeId(data.employeeIdNormalized || data.employeeId || actor?.id, "decision maker employee ID");
  const role = normalizeRole(data.role);
  const displayName = String(data.fullName || data.employeeName || data.name || id).trim() || id;
  return { id, role, displayName };
}

function decisionNotificationSpecs({ swap, swapId, operationDecision, status, byOnCall, reasonLabel = "" }) {
  const source = byOnCall ? "On-call" : "Operation";
  const approved = status === "approved";
  const linked = isLinkedSwap(swap);
  const title = `${linked ? "Linked Swap" : "Swap"} ${approved ? "Approved" : "Rejected"} by ${source}`;
  const reasonSuffix = !approved && reasonLabel ? ` Reason: ${reasonLabel}.` : "";
  const unique = new Map();
  swapParticipantIds(swap).forEach((id) => {
    const eventKey = `swap:${swapId}:final:${operationDecision}:${id}`;
    unique.set(id, {
      recipientEmployeeId: id,
      eventKey,
      title,
      body: linked
        ? `Your linked swap was ${approved ? "approved" : "rejected"} by ${source}.${reasonSuffix}`
        : `Your swap was ${approved ? "approved" : "rejected"} by ${source}.${reasonSuffix}`,
    });
  });
  return Array.from(unique.values());
}

function makeDecisionUpdate({ admin, status, operationDecision, actor, byOnCall, onCallName, nowIso, reasonCode = "", reasonLabel = "", reasonNote = "", reasonSource = "" }) {
  const decisionTimestamp = admin.firestore.FieldValue.serverTimestamp();
  const source = byOnCall ? "On-call" : "Operation";
  const action = status === "approved" ? "Approved" : "Rejected";
  return {
    status,
    operationDecision,
    decisionBy: actor.id,
    decisionByRole: actor.role,
    supervisorDecisionAt: decisionTimestamp,
    // Temporary compatibility aliases for older readers.
    operationDecisionBy: actor.id,
    operationDecisionAt: decisionTimestamp,
    ...(status === "rejected_by_supervisor" ? {
      operationRejectionReasonCode: reasonCode,
      operationRejectionReasonLabel: reasonLabel,
      operationRejectionNote: reasonNote,
      operationRejectionReasonSource: reasonSource,
    } : {}),
    ...(byOnCall ? { onCallDecisionAt: decisionTimestamp, onCallName } : {}),
    updatedAt: decisionTimestamp,
    timeline: admin.firestore.FieldValue.arrayUnion({
      step: `${byOnCall ? "on_call" : "operation"}_${status === "approved" ? "approved" : "rejected"}`,
      label: `${source} ${action}`,
      by: actor.displayName,
      note: [reasonLabel, reasonNote].filter(Boolean).join(" · "),
      at: nowIso,
    }),
  };
}



function serializeFirestoreValue(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serializeFirestoreValue);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeFirestoreValue(item)]));
  return value;
}


function employeeDisplayName(employee, fallback) {
  const data = employee?.data || {};
  return String(data.fullName || data.employeeName || data.name || fallback || "Employee").trim() || "Employee";
}

function exactEmployeeId(employee, fallback) {
  const data = employee?.data || {};
  return String(data.employeeId || data.employeeIdNormalized || employee?.id || fallback || "").trim();
}

function shiftTypeLabel(analysis, shift) {
  const normalized = String(analysis?.shift || shift?.type || "").trim().toLowerCase();
  return normalized === "night" || normalized.includes("night") ? "Night" : "Day";
}

function validationAudit(validation, nowIso, extra = {}) {
  return {
    version: SWAP_WORKFLOW_VERSION,
    eligible: validation.eligible === true,
    hardEligible: validation.hardEligible === true,
    checks: validation.checks || {},
    reasons: Array.isArray(validation.reasons) ? validation.reasons : [],
    hardReasons: Array.isArray(validation.hardReasons) ? validation.hardReasons : [],
    evaluatedAt: nowIso,
    ...extra,
  };
}

function firestoreDate(value) {
  if (value && typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function swapEarliestShiftStart(swap, validation = null) {
  return firestoreDate(swap?.earliestShiftStartAt) || firestoreDate(validation?.earliestShiftStart);
}

function swapShiftHasStarted(swap, validation, now = new Date()) {
  const start = swapEarliestShiftStart(swap, validation);
  return Boolean(start && start.getTime() <= now.getTime());
}

function shiftStartedNotificationSpecs({ swap, swapId }) {
  const participants = swapParticipantIds(swap);
  return Array.from(new Set(participants)).map((recipientEmployeeId) => ({
    recipientEmployeeId,
    eventKey: `swap:${swapId}:closed_shift_started:${recipientEmployeeId}`,
    title: "Swap Closed",
    body: "This swap was closed automatically because the earliest shift has started.",
    status: "closed_shift_started",
  }));
}

async function closeSwapForShiftStart({
  tx,
  db,
  admin,
  swapRef,
  swap,
  swapId,
  now,
  closedBy = "system:shift_start",
  extraUpdate = null,
  acceptanceGuard = null,
}) {
  const nowIso = now.toISOString();
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  const notificationSpecs = shiftStartedNotificationSpecs({ swap, swapId });
  const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
  tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
  tx.update(swapRef, {
    status: "closed_shift_started",
    closedReason: "shift_started",
    closedAutomatically: true,
    closedBy,
    closedAt: timestamp,
    autoApproved: false,
    updatedAt: timestamp,
    timeline: admin.firestore.FieldValue.arrayUnion(
      responseTimelineEvent("closed_shift_started", "Closed - Shift Started", "DutySync", nowIso)
    ),
    ...(extraUpdate && typeof extraUpdate === "object" ? extraUpdate : {}),
  });
  tx.set(acceptanceGuardRef(db, swapId), acceptanceGuard || acceptanceGuardState({
    source: "shift_start_closure",
    outcome: "closed_shift_started",
    finalStatus: "closed_shift_started",
    nowIso,
  }));
  writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
  return { outcome: "closed_shift_started", notificationCount: notificationSpecs.length };
}

const SWAP_REVIEW_REASON_LABELS = Object.freeze({
  same_employee: "Swap participants must be different employees.",
  invalid_date: "One or both swap dates are invalid.",
  past_shift_date: "The earliest shift has already started.",
  requester_inactive: "The requester account is not active.",
  receiver_inactive: "The receiving employee account is not active.",
  requester_shift_missing: "The requester shift could not be found.",
  receiver_shift_missing: "The receiving employee shift could not be found.",
  requester_other_date_assignment_missing: "The requester schedule assignment on the receiving date could not be found.",
  receiver_other_date_assignment_missing: "The receiving employee schedule assignment on the requester date could not be found.",
  requester_shift_not_working: "The requester date is not a working shift.",
  receiver_shift_not_working: "The receiving employee date is not a working shift.",
  requester_already_working_receiver_date: "The requester already works on the receiving employee date.",
  receiver_already_working_requester_date: "The receiving employee already works on the requester date.",
  schedule_changed_after_request: "The schedule changed after this swap was created.",
  supervisor_shift_ineligible: "Supervisor-shift eligibility is not satisfied.",
  personnel_file_blocked: "Personnel File requirements must be resolved before this swap can be approved.",
  work_rest_pattern_invalid: "The resulting work/rest pattern requires Operation review.",
  unsupported_shift_code: "One of the shift codes requires Operation review.",
  smart_shift_group_mismatch: "Smart Shifter only matches employees in the same shift group.",
  smart_schedule_code_ineligible: "This shift code is not eligible for Smart Swap, or DA is not paired with DA.",
  minimum_lead_time_not_met: "This request is inside the 1-hour Auto Approval cutoff.",
  same_day_not_allowed: "Swaps between two shifts on the same date are not allowed.",
  coverage_documents_missing: "Schedule coverage data requires synchronization before approval.",
  availability_context_missing: "Smart Shifter availability data requires synchronization before approval.",
  smart_candidate_not_verified: "The selected Smart Match could not be re-verified and requires Operation review.",
  auto_approval_disabled: "Auto Approval is currently off, so this request requires Operation review.",
  manual_swap_requires_operation: "Manual Swap requests require Operation approval.",
  smart_swap_not_verified: "This Smart Swap could not be verified by DutySync and requires Operation review.",
  linked_leg_invalid: "The linked swap needs two complete swap selections.",
  linked_participants_not_unique: "Choose two different employees for the linked swap.",
  linked_schedule_conflict: "The linked selections overlap on the requester's schedule.",
  linked_receiver_inactive: "One of the receiving employees is not currently eligible.",
  linked_counterpart_assignment_missing: "One of the linked schedule assignments could not be verified.",
  linked_requester_already_working_target_date: "The requester already works on one of the selected target dates.",
  linked_receiver_already_working_requester_date: "One of the receiving employees already works on the corresponding requester date.",
  validation_failed: "DutySync requires Operation review before this swap can proceed.",
});

function swapReviewReasonMessage(reason, fallback = "Manual review is required for this swap.") {
  return SWAP_REVIEW_REASON_LABELS[String(reason || "").trim()] || fallback;
}

function operationReviewReason(validation, automaticReason) {
  const hardReason = Array.isArray(validation?.hardReasons) ? validation.hardReasons[0] : "";
  if (hardReason) return hardReason;
  const validationReason = Array.isArray(validation?.reasons) ? validation.reasons[0] : "";
  if (validationReason) return validationReason;
  return String(automaticReason || "validation_failed").trim() || "validation_failed";
}

function validationFailureMessage(validation, fallback = "Swap validation failed.", hardOnly = false) {
  const source = hardOnly ? validation?.hardReasons : validation?.reasons;
  const reason = Array.isArray(source) ? source[0] : "";
  return swapReviewReasonMessage(reason, fallback);
}

function responseTimelineEvent(step, label, by, nowIso, note = "") {
  return { step, label, by, note, at: nowIso };
}

function autoApprovalNotificationSpecs({ swap, swapId, managementRecipients = [], orienteeReviewCount = 0 }) {
  const linked = isLinkedSwap(swap);
  const unique = new Map();
  swapParticipantIds(swap).forEach((id) => {
    unique.set(id, {
      recipientEmployeeId: id,
      eventKey: `swap:${swapId}:auto_approved:${id}`,
      title: linked ? "Linked Swap Approved" : "Swap Approved Automatically",
      body: linked
        ? "Everyone accepted. DutySync completed the final checks and updated all linked schedules."
        : "Your swap was approved automatically and the schedule was updated.",
      status: "approved",
      operationDecision: "Approved",
      targetRoute: "SwapInbox",
      autoApproved: true,
    });
  });
  const participantNames = swapParticipantDisplayNames(swap).join(linked ? ", " : " and ");
  managementRecipients.forEach((recipient) => {
    unique.set(recipient.id, {
      recipientEmployeeId: recipient.id,
      eventKey: `swap:${swapId}:auto_approved_management:${recipient.id}`,
      title: linked ? "Linked Swap Auto Approved" : "Swap Auto Approved",
      body: `${participantNames}'s ${linked ? "linked swap" : "swap"} was approved automatically.${orienteeReviewCount > 0 ? ` ${orienteeReviewCount} orientee assignment${orienteeReviewCount === 1 ? "" : "s"} require review.` : ""}`,
      status: "approved",
      operationDecision: "Approved",
      targetRoute: "SwapApprovals",
      autoApproved: true,
      orienteeReviewCount,
    });
  });
  return Array.from(unique.values());
}

function orienteeReviewNotificationSpecs({ swapId, summaries = [] }) {
  const unique = new Map();
  summaries.forEach((summary) => {
    const recipientEmployeeId = String(summary?.orienteeEmployeeId || "").trim();
    if (!recipientEmployeeId) return;
    unique.set(recipientEmployeeId, {
      recipientEmployeeId,
      eventKey: `swap:${swapId}:orientee_assignment_review:${recipientEmployeeId}`,
      type: "trainer_updated",
      title: "Preceptor Assignment Needs Review",
      body: "A schedule swap affected your preceptor assignment. Operation will review and update the assignment.",
      status: "needs_review",
      targetRoute: "Alerts",
      orienteeReviewCount: 1,
      derivedScheduleSyncStatus: "completed",
    });
  });
  return Array.from(unique.values());
}

function requesterResponseNotificationSpec({ swap, swapId, accepted }) {
  return {
    recipientEmployeeId: canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID"),
    eventKey: `swap:${swapId}:employee_response:${accepted ? "accepted" : "rejected"}`,
    title: accepted ? "Swap Accepted by Employee" : "Swap Rejected by Employee",
    body: accepted
      ? `${String(swap.toUserName || swap.toUserId || "The employee").trim()} accepted your swap. It is pending final approval.`
      : `${String(swap.toUserName || swap.toUserId || "The employee").trim()} rejected your swap request.`,
    status: accepted ? "pending_supervisor" : "rejected_by_b",
  };
}

function managementNotificationSpecs({ swap, swapId, recipients, onCallRecipient }) {
  const linked = isLinkedSwap(swap);
  const participantNames = swapParticipantDisplayNames(swap).join(linked ? ", " : " and ");
  const unique = new Map();
  recipients.forEach((recipient) => {
    unique.set(recipient.id, {
      recipientEmployeeId: recipient.id,
      eventKey: `swap:${swapId}:pending_operation:${recipient.id}`,
      title: linked ? "Linked Swap Needs Review" : "Swap Pending Operation Approval",
      body: `${participantNames} accepted a ${linked ? "linked swap" : "swap request"} that requires Operation review.`,
      status: "pending_supervisor",
    });
  });
  if (onCallRecipient?.id) {
    unique.set(onCallRecipient.id, {
      recipientEmployeeId: onCallRecipient.id,
      eventKey: `swap:${swapId}:pending_on_call:${onCallRecipient.id}`,
      title: linked ? "Linked Swap Eligible for On-call Review" : "Swap Eligible for On-call Review",
      body: `${participantNames} accepted an urgent ${linked ? "linked swap" : "swap request"} eligible for On-call review.`,
      status: "pending_supervisor",
    });
  }
  return Array.from(unique.values());
}

async function managementRecipientsInTransaction(tx, db) {
  const [operations, owners] = await Promise.all([
    tx.get(db.collection("employees").where("role", "==", "operation").limit(30)),
    tx.get(db.collection("employees").where("role", "==", "owner").limit(15)),
  ]);
  const recipients = new Map();
  [operations, owners].forEach((snapshot) => {
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      if (data.isActive === false || data.accessApproved === false || data.manuallyDisabled === true) return;
      let id = "";
      try {
        id = canonicalSwapEmployeeId(data.employeeIdNormalized || data.employeeId || docSnap.id, "recipient employee ID");
      } catch {
        id = "";
      }
      if (id) recipients.set(id, { id, data });
    });
  });
  return Array.from(recipients.values());
}

async function onCallRecipientInTransaction(tx, db, onCallName) {
  const clean = String(onCallName || "").trim();
  if (!clean) return null;
  const numericId = numericEmployeeId(clean);
  if (numericId) {
    const direct = await tx.get(db.collection("employees").doc(numericId));
    if (direct.exists) return { id: numericId, data: direct.data() || {} };
    const normalized = await tx.get(db.collection("employees").where("employeeIdNormalized", "==", numericId).limit(2));
    if (!normalized.empty) {
      const docSnap = normalized.docs[0];
      const data = docSnap.data() || {};
      return { id: canonicalSwapEmployeeId(data.employeeIdNormalized || data.employeeId || docSnap.id, "on-call employee ID"), data };
    }
  }
  for (const field of ["fullName", "employeeName", "name"]) {
    const snapshot = await tx.get(db.collection("employees").where(field, "==", clean).limit(2));
    if (!snapshot.empty) {
      const docSnap = snapshot.docs[0];
      const data = docSnap.data() || {};
      return { id: canonicalSwapEmployeeId(data.employeeIdNormalized || data.employeeId || docSnap.id, "on-call employee ID"), data };
    }
  }
  return null;
}

async function notificationReadPlan(tx, db, specs) {
  const { resolveNotificationRecipientAuthority } = require('./notificationRecipientAuthority');
  const refs = specs.map((item) => db.collection("notifications").doc(notificationDocumentId(item.eventKey)));
  const snaps = refs.length ? await tx.getAll(...refs) : [];
  const bindings = [];
  // All authority reads complete before ANY writes in the enclosing swap tx.
  for (let i = 0; i < specs.length; i += 1) {
    if (snaps[i]?.exists) { bindings.push(null); continue; }
    try {
      bindings.push(await resolveNotificationRecipientAuthority({ db, tx,
        recipientEmployeeId: specs[i].recipientEmployeeId }));
    } catch (error) {
      if (error?.code !== 'notification-recipient-unverified') throw error;
      console.warn('R3_SWAP_NOTIFICATION_QUARANTINED', error.reasonCode || 'unknown');
      bindings.push(null);
    }
  }
  return { refs, snaps, bindings };
}

function writeNotificationPlan({ tx, admin, swapId, specs, plan }) {
  specs.forEach((item, index) => {
    if (plan.snaps[index]?.exists || !plan.bindings[index]) return;
    const ref = plan.refs[index];
    tx.create(ref, buildNotificationDocument({
      admin,
      notificationId: ref.id,
      eventKey: item.eventKey,
      recipientEmployeeId: item.recipientEmployeeId,
      type: item.type || "swap",
      title: item.title,
      body: item.body,
      pushTitle: item.title,
      pushBody: item.body,
      entityType: "swap",
      entityId: swapId,
      targetRoute: item.targetRoute || "SwapInbox",
      data: {
        swapId,
        relatedId: swapId,
        status: item.status || "",
        operationDecision: item.operationDecision || "",
        autoApproved: item.autoApproved === true,
        orienteeReviewCount: Number(item.orienteeReviewCount || 0),
        derivedScheduleSyncStatus: item.derivedScheduleSyncStatus || "",
        delivery: { inApp: true, push: true },
        shouldPush: true,
        ...plan.bindings[index],
      },
    }));
  });
}

async function validateSmartSwapDiscovery({ db, actor: rawActor, payload = {}, now = new Date() }) {
  const actor = actorIdentity(rawActor);
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot validate swap requests.");

  const requestShape = String(payload.requestShape || "single").trim().toLowerCase() === "linked" ? "linked" : "single";
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  if (!candidates.length) return { ok: true, requestShape, eligibleKeys: [] };
  if (candidates.length > SMART_DISCOVERY_BATCH_LIMIT) {
    throw new SwapDecisionError("invalid-argument", `Smart discovery accepts up to ${SMART_DISCOVERY_BATCH_LIMIT} candidates per check.`);
  }

  // Requester-only gate. Never reuse these snapshots for final validation.
  const restriction = await db.runTransaction(async (tx) => {
    const settingsSnap = await tx.get(db.collection("systemSettings").doc("swapAutoApproval"));
    const settings = normalizeSwapAutoApprovalSettings(settingsSnap.exists ? settingsSnap.data() || {} : {});
    if (!settings.requirePersonnelFileCompliance) return null;
    const [policy, file] = await Promise.all([
      tx.get(db.collection("settings").doc("personnelFile")),
      tx.get(db.collection("personnelFiles").doc(actor.id)),
    ]);
    const result = personnelFileAllowsSwap(file.exists ? file.data() || {} : null, policy.exists ? policy.data() || {} : {});
    return result.allowed ? null : { code: "requester_personnel_blocked", reasons: result.reasons };
  });
  if (restriction) return { ok: true, requestShape, eligibleKeys: [], requesterRestriction: restriction };

  const results = new Array(candidates.length).fill("");
  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length) {
      const index = cursor;
      cursor += 1;
      const candidate = candidates[index] || {};
      try {
        const key = requireText(candidate.key, "discovery candidate key");
        let draft;
        if (requestShape === "linked") {
          const linkedLegs = (Array.isArray(candidate.linkedLegs) ? candidate.linkedLegs : []).slice(0, 2).map((leg, legIndex) => ({
            legId: legIndex === 0 ? "B" : "C",
            toUserId: canonicalSwapEmployeeId(leg?.toUserId, `linked receiver ${legIndex + 1} employee ID`),
            yourShiftDate: requireText(leg?.yourShiftDate, `linked requester date ${legIndex + 1}`),
            colleagueShiftDate: requireText(leg?.colleagueShiftDate, `linked receiver date ${legIndex + 1}`),
          }));
          if (linkedLegs.length !== 2) throw new SwapDecisionError("failed-precondition", "Linked Swap requires two swap selections.");
          draft = {
            id: `smart-discovery-${index}`,
            fromUserId: actor.id,
            requestMode: "smart",
            requestShape: "linked",
            linkedVersion: LINKED_SWAP_VERSION,
            linkedLegs,
          };
        } else {
          const toUserId = canonicalSwapEmployeeId(candidate.toUserId, "receiver employee ID");
          draft = {
            id: `smart-discovery-${index}`,
            fromUserId: actor.id,
            toUserId,
            yourShiftDate: requireText(candidate.yourShiftDate, "requester date"),
            colleagueShiftDate: requireText(candidate.colleagueShiftDate, "receiver date"),
            requestMode: "smart",
            requestShape: "single",
          };
        }

        const validation = await db.runTransaction((tx) => validationForSwap({ tx, db, swap: draft, now }));
        if (validation.eligible === true) results[index] = key;
      } catch (error) {
        if (error instanceof SwapDecisionError) continue;
        throw error;
      }
    }
  };

  const workerCount = Math.min(SMART_DISCOVERY_CONCURRENCY, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return {
    ok: true,
    requestShape,
    eligibleKeys: results.filter(Boolean),
  };
}

async function createSwapRequestTransaction({ db, admin, actor: rawActor, payload = {}, now = new Date() }) {
  const actor = actorIdentity(rawActor);
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot create swap requests.");

  const requestShape = String(payload.requestShape || "single").trim().toLowerCase() === "linked" ? "linked" : "single";
  const requestMode = String(payload.requestMode || "manual").trim().toLowerCase() === "smart" ? "smart" : "manual";
  const note = String(payload.note || "").trim().slice(0, 1000);
  if (requestShape === "linked" && requestMode !== "smart") {
    throw new SwapDecisionError("failed-precondition", "Linked Swap is available through Smart Shifter.");
  }

  const swapRef = db.collection("swaps").doc();
  const swapId = swapRef.id;
  const deadlineRef = db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId);
  const nowIso = now.toISOString();
  const requestCode = requestCodeForSwap({ swapId, requestShape, requestMode, today });

  let draft;
  if (requestShape === "linked") {
    const linkedLegs = (Array.isArray(payload.linkedLegs) ? payload.linkedLegs : []).slice(0, 2).map((leg, index) => ({
      legId: index === 0 ? "B" : "C",
      toUserId: canonicalSwapEmployeeId(leg?.toUserId, `linked receiver ${index + 1} employee ID`),
      yourShiftDate: requireText(leg?.yourShiftDate, `linked requester date ${index + 1}`),
      colleagueShiftDate: requireText(leg?.colleagueShiftDate, `linked receiver date ${index + 1}`),
    }));
    if (linkedLegs.length !== 2) throw new SwapDecisionError("failed-precondition", "Linked Swap requires two swap selections.");
    draft = {
      id: swapId,
      fromUserId: actor.id,
      requestMode: "smart",
      requestShape: "linked",
      linkedVersion: LINKED_SWAP_VERSION,
      linkedLegs,
    };
  } else {
    const toUserId = canonicalSwapEmployeeId(payload.toUserId, "receiver employee ID");
    const fromDate = requireText(payload.yourShiftDate, "requester date");
    const toDate = requireText(payload.colleagueShiftDate, "receiver date");
    if (actor.id === toUserId) throw new SwapDecisionError("failed-precondition", "Swap participants must be different employees.");
    draft = {
      id: swapId,
      fromUserId: actor.id,
      toUserId,
      yourShiftDate: fromDate,
      colleagueShiftDate: toDate,
      requestMode,
      requestShape: "single",
    };
  }

  const result = await db.runTransaction(async (tx) => {
    const validation = await validationForSwap({ tx, db, swap: draft, now });
    if (!validation.hardEligible) {
      throw new SwapDecisionError("failed-precondition", validationFailureMessage(validation, "Swap validation failed.", true));
    }

    const fromUserName = employeeDisplayName(validation.fromEmployee, actor.displayName);
    const fromUserIdStored = exactEmployeeId(validation.fromEmployee, actor.id);
    const serverValidatedSmartSwap = requestMode === "smart"
      && validation.checks?.smartSuggestionVerified === true
      && validation.checks?.smartShiftGroupMatch === true;
    const autoApprovalCandidate = serverValidatedSmartSwap && validation.eligible;
    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    let createDocument;
    let notificationSpecs;
    let deadlineDocument;

    if (requestShape === "linked") {
      const storedLegs = (validation.legs || []).map((leg, index) => {
        const receiverId = canonicalSwapEmployeeId(leg.toUserId, "linked receiver employee ID");
        const receiverEmployee = leg.receiver?.employee || null;
        const toUserName = employeeDisplayName(receiverEmployee, receiverId);
        return {
          legId: index === 0 ? "B" : "C",
          toUserId: exactEmployeeId(receiverEmployee, receiverId),
          toUserIdNormalized: receiverId,
          toUserName,
          yourShiftDate: leg.yourShiftDate,
          yourShiftType: shiftTypeLabel(leg.fromShiftAnalysis, leg.fromShift),
          yourShiftCode: String(leg.fromShift?.codeKey || leg.fromShift?.code || "").trim(),
          colleagueShiftDate: leg.colleagueShiftDate,
          colleagueShiftType: shiftTypeLabel(leg.toShiftAnalysis, leg.toShift),
          colleagueShiftCode: String(leg.toShift?.codeKey || leg.toShift?.code || "").trim(),
          responseStatus: "waiting",
          respondedAt: null,
          declineReasonCode: "",
          declineReasonLabel: "",
        };
      });
      const firstLeg = storedLegs[0];
      const participantIds = [actor.id, ...storedLegs.map((leg) => leg.toUserIdNormalized)];
      notificationSpecs = storedLegs.map((leg) => ({
        recipientEmployeeId: leg.toUserIdNormalized,
        eventKey: `swap:${swapId}:created:${leg.legId}:${leg.toUserIdNormalized}`,
        title: "New Linked Swap Request",
        body: `${fromUserName} sent you a Smart Swap for ${leg.colleagueShiftCode || leg.colleagueShiftType} on ${leg.colleagueShiftDate}.`,
        status: "pending_b",
      }));
      createDocument = {
        workflowVersion: SWAP_WORKFLOW_VERSION,
        linkedVersion: LINKED_SWAP_VERSION,
        requestType: "Shift Swap Request",
        requestMode: "smart",
        requestShape: "linked",
        requestCode,
        createdByAuthUid: String(rawActor?.callerUid || "").trim(),
        fromUserId: fromUserIdStored,
        fromUserIdNormalized: actor.id,
        fromUserName,
        // Compatibility aliases point at the first leg only. Linked-aware readers use linkedLegs.
        toUserId: firstLeg.toUserId,
        toUserIdNormalized: firstLeg.toUserIdNormalized,
        toUserName: firstLeg.toUserName,
        yourShiftDate: firstLeg.yourShiftDate,
        yourShiftType: firstLeg.yourShiftType,
        colleagueShiftDate: firstLeg.colleagueShiftDate,
        colleagueShiftType: firstLeg.colleagueShiftType,
        linkedLegs: storedLegs,
        participantIds,
        responseSummary: { required: 2, accepted: 0, rejected: 0, waiting: 2 },
        note,
        status: "pending_b",
        employeeBResponse: "",
        serverValidatedSmartSwap,
        autoApprovalCandidate,
        autoApprovalEvaluationAtCreation: validationAudit(validation, nowIso, {
          stage: "creation",
          requestShape: "linked",
          linkedVersion: LINKED_SWAP_VERSION,
          serverValidatedSmartSwap,
        }),
        shiftSnapshot: validation.currentSnapshot,
        earliestShiftStartAt: admin.firestore.Timestamp.fromDate(validation.earliestShiftStart),
        autoApprovalCutoffAt: admin.firestore.Timestamp.fromDate(validation.autoApprovalCutoffAt),
        autoApprovalLeadHours: validation.settings.minimumLeadHours,
        closesAtShiftStart: validation.settings.closeAtShiftStart === true,
        createdAt: timestamp,
        updatedAt: timestamp,
        respondedByBAt: null,
        operationDecisionAt: null,
        timeline: [responseTimelineEvent("submitted", "Linked Swap Created", fromUserName, nowIso)],
      };
      deadlineDocument = {
        swapId,
        status: "open",
        fromUserId: fromUserIdStored,
        toUserId: firstLeg.toUserId,
        participantIds,
        earliestShiftStartAt: admin.firestore.Timestamp.fromDate(validation.earliestShiftStart),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    } else {
      const toUserId = canonicalSwapEmployeeId(draft.toUserId, "receiver employee ID");
      const toUserName = employeeDisplayName(validation.toEmployee, toUserId);
      const toUserIdStored = exactEmployeeId(validation.toEmployee, payload.toUserId || toUserId);
      notificationSpecs = [{
        recipientEmployeeId: toUserId,
        eventKey: `swap:${swapId}:created:${toUserId}`,
        title: "New Shift Swap Request",
        body: `${fromUserName} wants to swap ${shiftTypeLabel(validation.fromShiftAnalysis, validation.fromShift)} on ${draft.yourShiftDate} with your ${shiftTypeLabel(validation.toShiftAnalysis, validation.toShift)} on ${draft.colleagueShiftDate}.`,
        status: "pending_b",
      }];
      createDocument = {
        workflowVersion: SWAP_WORKFLOW_VERSION,
        requestType: "Shift Swap Request",
        requestMode,
        requestShape: "single",
        requestCode,
        createdByAuthUid: String(rawActor?.callerUid || "").trim(),
        fromUserId: fromUserIdStored,
        fromUserIdNormalized: actor.id,
        fromUserName,
        toUserId: toUserIdStored,
        toUserIdNormalized: toUserId,
        toUserName,
        participantIds: [actor.id, toUserId],
        yourShiftDate: draft.yourShiftDate,
        yourShiftType: shiftTypeLabel(validation.fromShiftAnalysis, validation.fromShift),
        colleagueShiftDate: draft.colleagueShiftDate,
        colleagueShiftType: shiftTypeLabel(validation.toShiftAnalysis, validation.toShift),
        note,
        status: "pending_b",
        employeeBResponse: "",
        serverValidatedSmartSwap,
        autoApprovalCandidate,
        autoApprovalEvaluationAtCreation: validationAudit(validation, nowIso, {
          stage: "creation",
          requestShape: "single",
          serverValidatedSmartSwap,
        }),
        shiftSnapshot: validation.currentSnapshot,
        earliestShiftStartAt: admin.firestore.Timestamp.fromDate(validation.earliestShiftStart),
        autoApprovalCutoffAt: admin.firestore.Timestamp.fromDate(validation.autoApprovalCutoffAt),
        autoApprovalLeadHours: validation.settings.minimumLeadHours,
        closesAtShiftStart: validation.settings.closeAtShiftStart === true,
        createdAt: timestamp,
        updatedAt: timestamp,
        respondedByBAt: null,
        operationDecisionAt: null,
        timeline: [responseTimelineEvent("submitted", "Submitted", fromUserName, nowIso)],
      };
      deadlineDocument = {
        swapId,
        status: "open",
        fromUserId: fromUserIdStored,
        toUserId: toUserIdStored,
        earliestShiftStartAt: admin.firestore.Timestamp.fromDate(validation.earliestShiftStart),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    }

    const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
    tx.create(swapRef, createDocument);
    tx.create(deadlineRef, deadlineDocument);
    writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
    return { validation, serverValidatedSmartSwap, autoApprovalCandidate };
  });

  const latest = await swapRef.get();
  return {
    ok: true,
    swapId,
    requestCode,
    requestShape,
    serverValidatedSmartSwap: result.serverValidatedSmartSwap === true,
    autoApprovalCandidate: result.autoApprovalCandidate,
    swap: latest.exists ? serializeFirestoreValue({ id: latest.id, ...(latest.data() || {}) }) : { id: swapId, requestCode },
  };
}


function isEmployeeAcceptedTimelineEvent(event) {
  const step = String(event?.step || "").trim().toLowerCase();
  const label = String(event?.label || "").trim().toLowerCase();
  return step === "employee_accepted" || label === "employee accepted";
}

function acceptedTimelineCount(swap) {
  return (Array.isArray(swap?.timeline) ? swap.timeline : []).filter(isEmployeeAcceptedTimelineEvent).length;
}

function canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso, extraEvents = []) {
  const source = Array.isArray(swap?.timeline) ? swap.timeline : [];
  const result = [];
  let keptAcceptance = false;
  let acceptanceCount = 0;

  source.forEach((event) => {
    if (!isEmployeeAcceptedTimelineEvent(event)) {
      result.push(event);
      return;
    }
    acceptanceCount += 1;
    if (keptAcceptance) return;
    keptAcceptance = true;
    result.push({
      ...event,
      step: "employee_accepted",
      label: "Employee Accepted",
      by: String(event?.by || acceptedBy || "Employee").trim() || "Employee",
      note: String(event?.note || ""),
      at: event?.at || swap?.respondedByBAt || nowIso,
    });
  });

  if (!keptAcceptance) {
    result.push(responseTimelineEvent("employee_accepted", "Employee Accepted", acceptedBy, nowIso));
    acceptanceCount = 1;
  }

  extraEvents.forEach((event) => {
    const step = String(event?.step || "").trim();
    if (step && result.some((existing) => String(existing?.step || "").trim() === step)) return;
    result.push(event);
  });

  return {
    timeline: result,
    acceptedTimelineCount: acceptanceCount,
    duplicateAcceptedTimelineCount: Math.max(0, acceptanceCount - 1),
  };
}

function legacyAcceptanceMarker({ outcome, finalStatus, nowIso, timelineInfo }) {
  return {
    version: LEGACY_ACCEPTANCE_RECONCILIATION_VERSION,
    state: "completed",
    source: "firestore_legacy_client_guard",
    outcome,
    finalStatus,
    processedAt: nowIso,
    observedEmployeeAcceptedCount: Number(timelineInfo?.acceptedTimelineCount || 0),
    suppressedDuplicateEmployeeAcceptedCount: Number(timelineInfo?.duplicateAcceptedTimelineCount || 0),
  };
}



function acceptanceGuardRef(db, swapId) {
  return db.collection(SWAP_ACCEPTANCE_GUARD_COLLECTION).doc(swapId);
}

function completedAcceptanceGuardState(value) {
  if (!value || typeof value !== "object") return null;
  if (Number(value.version || 0) !== SWAP_ACCEPTANCE_GUARD_VERSION) return null;
  if (String(value.state || "").trim() !== "completed") return null;
  return value;
}

function acceptanceGuardState({ source, outcome, finalStatus, nowIso, timelineInfo = null }) {
  return {
    version: SWAP_ACCEPTANCE_GUARD_VERSION,
    state: "completed",
    source,
    outcome,
    finalStatus,
    processedAt: nowIso,
    observedEmployeeAcceptedCount: Number(timelineInfo?.acceptedTimelineCount || 0),
    suppressedDuplicateEmployeeAcceptedCount: Number(timelineInfo?.duplicateAcceptedTimelineCount || 0),
  };
}

function shouldReconcileLegacyAcceptanceWrite(before, after) {
  if (!before || !after) return false;
  if (isLinkedSwap(after)) return false;
  if (Number(after.workflowVersion || 0) < SWAP_WORKFLOW_VERSION) return false;
  if (String(after.employeeBResponse || "").trim().toLowerCase() !== "accepted") return false;
  if (String(after.status || "").trim() !== "pending_supervisor") return false;

  const beforeStatus = String(before.status || "").trim();
  if (beforeStatus === "pending_b") return true;
  if (TERMINAL_SWAP_STATUSES.has(beforeStatus)) return true;
  if (beforeStatus !== "pending_supervisor") return false;
  return acceptedTimelineCount(after) > acceptedTimelineCount(before);
}

function acceptanceTimelineUpdate({ admin, swap, acceptedBy, nowIso, legacy, extraEvents }) {
  if (legacy) return canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso, extraEvents);
  return {
    timeline: admin.firestore.FieldValue.arrayUnion(
      responseTimelineEvent("employee_accepted", "Employee Accepted", acceptedBy, nowIso),
      ...extraEvents
    ),
    acceptedTimelineCount: acceptedTimelineCount(swap) + 1,
    duplicateAcceptedTimelineCount: 0,
  };
}


function linkedLegIndexForActor(swap, actorId) {
  return linkedLegRows(swap).findIndex((leg) => {
    try {
      return canonicalSwapEmployeeId(leg?.toUserIdNormalized || leg?.toUserId, "linked receiver employee ID") === actorId;
    } catch {
      return false;
    }
  });
}

function linkedProgressNotificationSpec({ swap, swapId, acceptedLeg, summary }) {
  const requesterId = canonicalSwapEmployeeId(swap.fromUserIdNormalized || swap.fromUserId, "requester employee ID");
  const employeeName = String(acceptedLeg?.toUserName || acceptedLeg?.toUserId || "An employee").trim();
  return {
    recipientEmployeeId: requesterId,
    eventKey: `swap:${swapId}:linked_progress:${acceptedLeg?.legId || "leg"}:accepted`,
    title: "Linked Swap Update",
    body: `${employeeName} accepted. ${summary.accepted} of ${summary.required} responses received.`,
    status: "pending_b",
  };
}

function linkedPendingOperationNotificationSpecs({ swap, swapId }) {
  return swapParticipantIds(swap).map((recipientEmployeeId) => ({
    recipientEmployeeId,
    eventKey: `swap:${swapId}:linked_pending_operation:${recipientEmployeeId}`,
    title: "Linked Swap Ready for Final Review",
    body: "Everyone accepted. The linked swap is ready for final Operation review.",
    status: "pending_supervisor",
  }));
}

function linkedRejectionNotificationSpecs({ swap, swapId, rejectedLeg, reasonLabel }) {
  const requesterId = canonicalSwapEmployeeId(swap.fromUserIdNormalized || swap.fromUserId, "requester employee ID");
  const rejectorId = canonicalSwapEmployeeId(rejectedLeg?.toUserIdNormalized || rejectedLeg?.toUserId, "receiver employee ID");
  const rejectorName = String(rejectedLeg?.toUserName || rejectedLeg?.toUserId || "The employee").trim();
  const specs = [{
    recipientEmployeeId: requesterId,
    eventKey: `swap:${swapId}:linked_rejected:requester`,
    title: "Linked Swap Not Completed",
    body: `${rejectorName} declined the request${reasonLabel ? ` — ${reasonLabel}` : ""}.`,
    status: "rejected_by_b",
  }];
  linkedLegRows(swap).forEach((leg) => {
    let id = "";
    try { id = canonicalSwapEmployeeId(leg?.toUserIdNormalized || leg?.toUserId, "receiver employee ID"); } catch { id = ""; }
    if (!id || id === rejectorId) return;
    if (String(leg?.responseStatus || "").toLowerCase() !== "accepted") return;
    specs.push({
      recipientEmployeeId: id,
      eventKey: `swap:${swapId}:linked_rejected:accepted_participant:${id}`,
      title: "Linked Swap Not Completed",
      body: "The linked request was not completed because another required response was declined.",
      status: "rejected_by_b",
    });
  });
  return specs;
}

async function processLinkedFinalAcceptanceInTransaction({
  tx,
  db,
  admin,
  swapRef,
  swap,
  swapId,
  now,
  acceptedBy,
  acceptedLegId,
}) {
  const nowIso = now.toISOString();
  const today = todayIsoRiyadh(now);
  const guardRef = acceptanceGuardRef(db, swapId);
  let validation = null;
  if (!swapEarliestShiftStart(swap)) validation = await loadLinkedSwapValidationContext({ tx, db, swap, now });
  if (swapShiftHasStarted(swap, validation, now)) {
    return closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now });
  }
  if (!validation) validation = await loadLinkedSwapValidationContext({ tx, db, swap, now });
  const automatic = autoApprovalDecision(swap, validation);
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  const acceptedEvent = responseTimelineEvent(
    `employee_${String(acceptedLegId || "linked").toLowerCase()}_accepted`,
    "Employee Accepted",
    acceptedBy,
    nowIso,
  );

  if (automatic.approve) {
    const rosterPlan = approvedRosterWritePlanForSwap({
      admin,
      swap,
      validation,
      updatedBy: "DutySync Auto Approval",
      updatedAtIso: nowIso,
    });
    const derivedPlan = await prepareDerivedScheduleSyncPlan({
      tx,
      db,
      admin,
      swapId,
      changes: rosterPlan.changes,
      validation,
      nowIso,
    });
    const managementRecipients = await managementRecipientsInTransaction(tx, db);
    const notificationSpecs = [
      ...autoApprovalNotificationSpecs({ swap, swapId, managementRecipients, orienteeReviewCount: derivedPlan.orienteeReviewCount }),
      ...orienteeReviewNotificationSpecs({ swapId, summaries: derivedPlan.orienteeReviewSummaries }),
    ];
    const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
    tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
    rosterPlan.writes.forEach(({ ref, update }) => tx.update(ref, update));
    derivedPlan.apply();
    tx.update(swapRef, {
      ...rosterPlan.swapScheduleUpdate,
      linkedLegs: swap.linkedLegs,
      responseSummary: linkedResponseSummary(swap.linkedLegs),
      status: "approved",
      employeeBResponse: "Accepted",
      operationDecision: "Approved",
      decisionBy: "system:auto_approval",
      decisionByRole: "system",
      supervisorDecisionAt: timestamp,
      operationDecisionBy: "system:auto_approval",
      operationDecisionAt: timestamp,
      autoApproved: true,
      autoApprovedAt: timestamp,
      derivedScheduleSyncStatus: "completed",
      derivedScheduleSyncVersion: DERIVED_SYNC_VERSION,
      coverageDocumentIds: derivedPlan.coverageDocumentIds,
      availabilityDocumentIds: derivedPlan.availabilityDocumentIds,
      availabilitySyncStatus: "completed",
      orienteeReviewCount: derivedPlan.orienteeReviewCount,
      orienteeReviewSummaries: derivedPlan.orienteeReviewSummaries,
      autoApprovalEvaluation: validationAudit(validation, nowIso, {
        stage: "linked_final_acceptance",
        decision: "approved",
        requestShape: "linked",
      }),
      updatedAt: timestamp,
      timeline: admin.firestore.FieldValue.arrayUnion(
        acceptedEvent,
        responseTimelineEvent("all_employees_accepted", "Everyone Accepted", "DutySync", nowIso),
        responseTimelineEvent("auto_approved", "Automatically Approved", "DutySync", nowIso),
        responseTimelineEvent("derived_schedule_synced", "Schedule Updated", "DutySync", nowIso),
      ),
    });
    tx.set(guardRef, acceptanceGuardState({
      source: "linked_final_acceptance",
      outcome: "auto_approved",
      finalStatus: "approved",
      nowIso,
    }));
    writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
    return { idempotent: false, outcome: "auto_approved", notificationCount: notificationSpecs.length, validation };
  }

  const managementRecipients = await managementRecipientsInTransaction(tx, db);
  let onCallRecipient = null;
  if (isOnCallEligibleSwap(swap, today)) {
    const onCallSnap = await tx.get(db.collection("onCallDaily").doc(today));
    const onCallName = onCallSnap.exists ? String((onCallSnap.data() || {}).onCallName || "") : "";
    onCallRecipient = await onCallRecipientInTransaction(tx, db, onCallName);
  }
  const notificationSpecs = [
    ...linkedPendingOperationNotificationSpecs({ swap, swapId }),
    ...managementNotificationSpecs({ swap, swapId, recipients: managementRecipients, onCallRecipient }),
  ];
  const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
  const reviewReason = operationReviewReason(validation, automatic.reason);
  const reviewMessage = swapReviewReasonMessage(reviewReason);
  tx.update(swapRef, {
    linkedLegs: swap.linkedLegs,
    responseSummary: linkedResponseSummary(swap.linkedLegs),
    status: "pending_supervisor",
    employeeBResponse: "Accepted",
    autoApproved: false,
    autoApprovalReason: automatic.reason,
    operationReviewReason: reviewReason,
    operationReviewReasons: Array.isArray(validation.reasons) ? validation.reasons : [],
    operationReviewHardReasons: Array.isArray(validation.hardReasons) ? validation.hardReasons : [],
    autoApprovalEvaluation: validationAudit(validation, nowIso, {
      stage: "linked_final_acceptance",
      decision: "pending_operation",
      requestShape: "linked",
      autoApprovalReason: automatic.reason,
      operationReviewReason: reviewReason,
    }),
    updatedAt: timestamp,
    timeline: admin.firestore.FieldValue.arrayUnion(
      acceptedEvent,
      responseTimelineEvent("all_employees_accepted", "Everyone Accepted", "DutySync", nowIso),
      responseTimelineEvent("auto_approval_deferred", "Ready for Final Review", "DutySync", nowIso, reviewMessage),
    ),
  });
  tx.set(guardRef, acceptanceGuardState({
    source: "linked_final_acceptance",
    outcome: "pending_operation",
    finalStatus: "pending_supervisor",
    nowIso,
  }));
  writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
  return { idempotent: false, outcome: "pending_operation", notificationCount: notificationSpecs.length, validation };
}

async function processAcceptedSwapInTransaction({
  tx,
  db,
  admin,
  swapRef,
  swap,
  swapId,
  now,
  acceptedBy,
  legacy = false,
  initialValidation = null,
}) {
  const nowIso = now.toISOString();
  const guardRef = acceptanceGuardRef(db, swapId);
  const guardSource = legacy ? "legacy_acceptance_reconciliation" : "respond_to_swap_callable";
  const today = todayIsoRiyadh(now);
  let validation = initialValidation;
  if (!swapEarliestShiftStart(swap)) {
    validation = await loadSwapValidationContext({ tx, db, swap, now });
  }

  if (swapShiftHasStarted(swap, validation, now)) {
    const timelineInfo = legacy
      ? canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso, [
        responseTimelineEvent("closed_shift_started", "Closed - Shift Started", "DutySync", nowIso),
      ])
      : null;
    const result = await closeSwapForShiftStart({
      tx,
      db,
      admin,
      swapRef,
      swap,
      swapId,
      now,
      extraUpdate: legacy ? {
        timeline: timelineInfo.timeline,
        legacyAcceptanceReconciliationVersion: LEGACY_ACCEPTANCE_RECONCILIATION_VERSION,
        legacyAcceptanceReconciliation: legacyAcceptanceMarker({
          outcome: "closed_shift_started",
          finalStatus: "closed_shift_started",
          nowIso,
          timelineInfo,
        }),
      } : null,
      acceptanceGuard: acceptanceGuardState({
        source: guardSource,
        outcome: "closed_shift_started",
        finalStatus: "closed_shift_started",
        nowIso,
        timelineInfo,
      }),
    });
    return result;
  }

  if (!validation) validation = await loadSwapValidationContext({ tx, db, swap, now });
  const automatic = autoApprovalDecision(swap, validation);
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  const responseTimestampUpdate = legacy ? {} : { respondedByBAt: timestamp };

  if (automatic.approve) {
    const rosterPlan = approvedRosterWritePlan({
      admin,
      swap,
      validation,
      updatedBy: "DutySync Auto Approval",
      updatedAtIso: nowIso,
    });
    const derivedPlan = await prepareDerivedScheduleSyncPlan({
      tx,
      db,
      admin,
      swapId,
      changes: rosterPlan.changes,
      validation,
      nowIso,
    });
    const managementRecipients = await managementRecipientsInTransaction(tx, db);
    const notificationSpecs = [
      ...autoApprovalNotificationSpecs({
        swap,
        swapId,
        managementRecipients,
        orienteeReviewCount: derivedPlan.orienteeReviewCount,
      }),
      ...orienteeReviewNotificationSpecs({ swapId, summaries: derivedPlan.orienteeReviewSummaries }),
    ];
    const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
    const timelineEvents = [
      responseTimelineEvent("auto_approved", "Automatically Approved", "DutySync", nowIso),
      responseTimelineEvent(
        "derived_schedule_synced",
        "Dashboard and Orientee Sync Completed",
        "DutySync",
        nowIso,
        derivedPlan.orienteeReviewCount > 0 ? `${derivedPlan.orienteeReviewCount} orientee assignment(s) require review.` : ""
      ),
    ];
    const timelineInfo = acceptanceTimelineUpdate({ admin, swap, acceptedBy, nowIso, legacy, extraEvents: timelineEvents });

    tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
    rosterPlan.writes.forEach(({ ref, update }) => tx.update(ref, update));
    derivedPlan.apply();
    tx.update(swapRef, {
      ...rosterPlan.swapScheduleUpdate,
      status: "approved",
      employeeBResponse: "Accepted",
      ...responseTimestampUpdate,
      operationDecision: "Approved",
      decisionBy: "system:auto_approval",
      decisionByRole: "system",
      supervisorDecisionAt: timestamp,
      operationDecisionBy: "system:auto_approval",
      operationDecisionAt: timestamp,
      autoApproved: true,
      autoApprovedAt: timestamp,
      derivedScheduleSyncStatus: "completed",
      derivedScheduleSyncVersion: DERIVED_SYNC_VERSION,
      coverageDocumentIds: derivedPlan.coverageDocumentIds,
      availabilityDocumentIds: derivedPlan.availabilityDocumentIds,
      availabilitySyncStatus: "completed",
      orienteeReviewCount: derivedPlan.orienteeReviewCount,
      orienteeReviewSummaries: derivedPlan.orienteeReviewSummaries,
      autoApprovalEvaluation: validationAudit(validation, nowIso, {
        stage: "employee_acceptance",
        decision: "approved",
        ...(legacy ? { source: "legacy_acceptance_reconciliation" } : {}),
      }),
      ...(legacy ? {
        legacyAcceptanceReconciliationVersion: LEGACY_ACCEPTANCE_RECONCILIATION_VERSION,
        legacyAcceptanceReconciliation: legacyAcceptanceMarker({
          outcome: "auto_approved",
          finalStatus: "approved",
          nowIso,
          timelineInfo,
        }),
      } : {}),
      updatedAt: timestamp,
      timeline: timelineInfo.timeline,
    });
    tx.set(guardRef, acceptanceGuardState({
      source: guardSource,
      outcome: "auto_approved",
      finalStatus: "approved",
      nowIso,
      timelineInfo,
    }));
    writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
    return {
      idempotent: false,
      outcome: "auto_approved",
      notificationCount: notificationSpecs.length,
      validation,
      orienteeReviewCount: derivedPlan.orienteeReviewCount,
    };
  }

  const managementRecipients = await managementRecipientsInTransaction(tx, db);
  let onCallRecipient = null;
  if (isOnCallEligibleSwap(swap, today)) {
    const onCallSnap = await tx.get(db.collection("onCallDaily").doc(today));
    const onCallName = onCallSnap.exists ? String((onCallSnap.data() || {}).onCallName || "") : "";
    onCallRecipient = await onCallRecipientInTransaction(tx, db, onCallName);
  }
  const notificationSpecs = [
    requesterResponseNotificationSpec({ swap, swapId, accepted: true }),
    ...managementNotificationSpecs({ swap, swapId, recipients: managementRecipients, onCallRecipient }),
  ];
  const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
  const reviewReason = operationReviewReason(validation, automatic.reason);
  const reviewMessage = swapReviewReasonMessage(reviewReason);
  const timelineInfo = acceptanceTimelineUpdate({
    admin,
    swap,
    acceptedBy,
    nowIso,
    legacy,
    extraEvents: [responseTimelineEvent("auto_approval_deferred", "Sent to Operation", "DutySync", nowIso, reviewMessage)],
  });

  tx.update(swapRef, {
    status: "pending_supervisor",
    employeeBResponse: "Accepted",
    ...responseTimestampUpdate,
    autoApproved: false,
    autoApprovalReason: automatic.reason,
    operationReviewReason: reviewReason,
    operationReviewReasons: Array.isArray(validation.reasons) ? validation.reasons : [],
    operationReviewHardReasons: Array.isArray(validation.hardReasons) ? validation.hardReasons : [],
    autoApprovalEvaluation: validationAudit(validation, nowIso, {
      stage: "employee_acceptance",
      decision: "pending_operation",
      autoApprovalReason: automatic.reason,
      operationReviewReason: reviewReason,
      ...(legacy ? { source: "legacy_acceptance_reconciliation" } : {}),
    }),
    ...(legacy ? {
      legacyAcceptanceReconciliationVersion: LEGACY_ACCEPTANCE_RECONCILIATION_VERSION,
      legacyAcceptanceReconciliation: legacyAcceptanceMarker({
        outcome: "pending_operation",
        finalStatus: "pending_supervisor",
        nowIso,
        timelineInfo,
      }),
    } : {}),
    updatedAt: timestamp,
    timeline: timelineInfo.timeline,
  });
  tx.set(guardRef, acceptanceGuardState({
    source: guardSource,
    outcome: "pending_operation",
    finalStatus: "pending_supervisor",
    nowIso,
    timelineInfo,
  }));
  writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
  return { idempotent: false, outcome: "pending_operation", notificationCount: notificationSpecs.length, validation };
}

async function respondToSwapTransaction({ db, admin, actor: rawActor, swapId: rawSwapId, response, declineReasonCode, now = new Date() }) {
  const actor = actorIdentity(rawActor);
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot respond to swap requests.");
  const swapId = requireText(rawSwapId, "ID");
  const normalizedResponse = String(response || "").trim().toLowerCase();
  if (normalizedResponse !== "accept" && normalizedResponse !== "reject") {
    throw new SwapDecisionError("invalid-argument", "Swap response must be accept or reject.");
  }
  const normalizedDeclineReason = normalizeEmployeeDeclineReason(declineReasonCode);
  const swapRef = db.collection("swaps").doc(swapId);
  const nowIso = now.toISOString();

  const transactionResult = await db.runTransaction(async (tx) => {
    const swapSnap = await tx.get(swapRef);
    if (!swapSnap.exists) throw new SwapDecisionError("not-found", "Swap request was not found.");
    const swap = { id: swapSnap.id, ...(swapSnap.data() || {}) };

    if (isLinkedSwap(swap)) {
      const legIndex = linkedLegIndexForActor(swap, actor.id);
      if (legIndex < 0) throw new SwapDecisionError("permission-denied", "This linked request is not assigned to you.");
      const currentStatus = String(swap.status || "").trim();
      const legs = linkedLegRows(swap).map((leg) => ({ ...leg }));
      const currentLeg = legs[legIndex];
      const currentLegStatus = String(currentLeg?.responseStatus || "waiting").trim().toLowerCase();
      if (currentLegStatus === "accepted" && normalizedResponse === "accept") {
        if (currentStatus === "approved") return { idempotent: true, outcome: "auto_approved" };
        if (currentStatus === "pending_supervisor") return { idempotent: true, outcome: "pending_operation" };
        return { idempotent: true, outcome: "waiting_for_linked_participant" };
      }
      if (currentLegStatus === "rejected" && normalizedResponse === "reject") return { idempotent: true, outcome: "rejected" };
      if (currentStatus !== "pending_b") {
        throw new SwapDecisionError("aborted", `Swap already has status ${currentStatus || "unknown"}.`);
      }

      if (swapShiftHasStarted(swap, null, now)) {
        return closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now });
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      if (normalizedResponse === "reject") {
        const reasonLabel = EMPLOYEE_DECLINE_REASONS[normalizedDeclineReason];
        legs[legIndex] = {
          ...currentLeg,
          responseStatus: "rejected",
          respondedAt: nowIso,
          declineReasonCode: normalizedDeclineReason,
          declineReasonLabel: reasonLabel,
        };
        const updatedSwap = { ...swap, linkedLegs: legs };
        const notificationSpecs = linkedRejectionNotificationSpecs({
          swap: updatedSwap,
          swapId,
          rejectedLeg: legs[legIndex],
          reasonLabel,
        });
        const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
        tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
        tx.update(swapRef, {
          linkedLegs: legs,
          responseSummary: linkedResponseSummary(legs),
          status: "rejected_by_b",
          employeeBResponse: "Rejected",
          rejectedByEmployeeId: actor.id,
          rejectedByEmployeeName: actor.displayName,
          rejectedLinkedLegId: String(currentLeg?.legId || ""),
          rejectionReasonCode: normalizedDeclineReason,
          rejectionReasonLabel: reasonLabel,
          updatedAt: timestamp,
          timeline: admin.firestore.FieldValue.arrayUnion(
            responseTimelineEvent(
              `employee_${String(currentLeg?.legId || "linked").toLowerCase()}_rejected`,
              "Employee Declined",
              actor.displayName,
              nowIso,
              reasonLabel,
            )
          ),
        });
        tx.set(acceptanceGuardRef(db, swapId), acceptanceGuardState({
          source: "respond_to_swap_callable",
          outcome: "employee_rejected",
          finalStatus: "rejected_by_b",
          nowIso,
        }));
        writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
        return { idempotent: false, outcome: "rejected", notificationCount: notificationSpecs.length };
      }

      legs[legIndex] = {
        ...currentLeg,
        responseStatus: "accepted",
        respondedAt: nowIso,
        declineReasonCode: "",
        declineReasonLabel: "",
      };
      const summary = linkedResponseSummary(legs);
      const updatedSwap = { ...swap, linkedLegs: legs, responseSummary: summary };

      if (summary.accepted < summary.required) {
        const notificationSpecs = [linkedProgressNotificationSpec({
          swap: updatedSwap,
          swapId,
          acceptedLeg: legs[legIndex],
          summary,
        })];
        const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
        tx.update(swapRef, {
          linkedLegs: legs,
          responseSummary: summary,
          employeeBResponse: "Partial",
          updatedAt: timestamp,
          timeline: admin.firestore.FieldValue.arrayUnion(
            responseTimelineEvent(
              `employee_${String(currentLeg?.legId || "linked").toLowerCase()}_accepted`,
              "Employee Accepted",
              actor.displayName,
              nowIso,
            )
          ),
        });
        writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
        return { idempotent: false, outcome: "waiting_for_linked_participant", notificationCount: notificationSpecs.length };
      }

      return processLinkedFinalAcceptanceInTransaction({
        tx,
        db,
        admin,
        swapRef,
        swap: updatedSwap,
        swapId,
        now,
        acceptedBy: actor.displayName,
        acceptedLegId: currentLeg?.legId,
      });
    }

    const receiverId = canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID");
    if (actor.id !== receiverId) throw new SwapDecisionError("permission-denied", "Only the receiving employee can respond to this swap.");

    const currentStatus = String(swap.status || "").trim();
    if (normalizedResponse === "reject" && currentStatus === "rejected_by_b") return { idempotent: true, outcome: "rejected" };
    if (normalizedResponse === "accept" && currentStatus === "approved") return { idempotent: true, outcome: "auto_approved" };
    if (normalizedResponse === "accept" && currentStatus === "pending_supervisor") return { idempotent: true, outcome: "pending_operation" };
    if (currentStatus !== "pending_b") {
      throw new SwapDecisionError("aborted", `Swap already has status ${currentStatus || "unknown"}.`);
    }

    let validation = null;
    if (!swapEarliestShiftStart(swap)) {
      validation = await loadSwapValidationContext({ tx, db, swap, now });
    }
    if (swapShiftHasStarted(swap, validation, now)) {
      return closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now });
    }

    const timestamp = admin.firestore.FieldValue.serverTimestamp();
    if (normalizedResponse === "reject") {
      const reasonLabel = EMPLOYEE_DECLINE_REASONS[normalizedDeclineReason];
      const notificationSpecs = [requesterResponseNotificationSpec({ swap, swapId, accepted: false })];
      const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
      tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
      tx.update(swapRef, {
        status: "rejected_by_b",
        employeeBResponse: "Rejected",
        respondedByBAt: timestamp,
        rejectionReasonCode: normalizedDeclineReason,
        rejectionReasonLabel: reasonLabel,
        rejectedByEmployeeId: actor.id,
        rejectedByEmployeeName: actor.displayName,
        updatedAt: timestamp,
        timeline: admin.firestore.FieldValue.arrayUnion(
          responseTimelineEvent("employee_rejected", "Employee Declined", actor.displayName, nowIso, reasonLabel)
        ),
      });
      tx.set(acceptanceGuardRef(db, swapId), acceptanceGuardState({
        source: "respond_to_swap_callable",
        outcome: "employee_rejected",
        finalStatus: "rejected_by_b",
        nowIso,
      }));
      writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
      return { idempotent: false, outcome: "rejected", notificationCount: notificationSpecs.length };
    }

    return processAcceptedSwapInTransaction({
      tx,
      db,
      admin,
      swapRef,
      swap,
      swapId,
      now,
      acceptedBy: actor.displayName,
      legacy: false,
      initialValidation: validation,
    });
  });

  const latest = await swapRef.get();
  return {
    ok: true,
    idempotent: transactionResult.idempotent === true,
    outcome: transactionResult.outcome,
    notificationCount: transactionResult.notificationCount || 0,
    validation: transactionResult.validation ? serializeFirestoreValue({
      eligible: transactionResult.validation.eligible,
      hardEligible: transactionResult.validation.hardEligible,
      checks: transactionResult.validation.checks,
      reasons: transactionResult.validation.reasons,
      hardReasons: transactionResult.validation.hardReasons,
    }) : null,
    swap: latest.exists ? serializeFirestoreValue({ id: latest.id, ...(latest.data() || {}) }) : { id: swapId },
  };
}


async function reconcileLegacySwapAcceptanceTransaction({
  db,
  admin,
  swapId: rawSwapId,
  now = new Date(),
  observedBeforeStatus: rawObservedBeforeStatus = "",
}) {
  const swapId = requireText(rawSwapId, "ID");
  const swapRef = db.collection("swaps").doc(swapId);
  const guardRef = acceptanceGuardRef(db, swapId);
  const nowIso = now.toISOString();
  const observedBeforeStatus = String(rawObservedBeforeStatus || "").trim();

  const transactionResult = await db.runTransaction(async (tx) => {
    const swapSnap = await tx.get(swapRef);
    const guardSnap = await tx.get(guardRef);
    if (!swapSnap.exists) return { idempotent: true, outcome: "missing" };
    const swap = { id: swapSnap.id, ...(swapSnap.data() || {}) };
    if (isLinkedSwap(swap)) return { idempotent: true, outcome: "linked_swap_not_legacy_reconciled" };
    const currentStatus = String(swap.status || "").trim();
    const response = String(swap.employeeBResponse || "").trim().toLowerCase();
    const guardState = completedAcceptanceGuardState(guardSnap.exists ? guardSnap.data() : null);
    const acceptedBy = String(swap.toUserName || swap.toUserId || "Employee").trim() || "Employee";

    if (guardState) {
      const finalStatus = String(guardState.finalStatus || "").trim();
      if (currentStatus === "pending_supervisor" && TERMINAL_SWAP_STATUSES.has(finalStatus)) {
        const timelineInfo = canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso);
        tx.update(swapRef, {
          status: finalStatus,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          timeline: timelineInfo.timeline,
        });
        tx.set(guardRef, {
          lastRepairAt: nowIso,
          lastRepairOutcome: "terminal_status_repaired",
          lastObservedEmployeeAcceptedCount: timelineInfo.acceptedTimelineCount,
        }, { merge: true });
        return { idempotent: true, outcome: "terminal_status_repaired", repairedStatus: finalStatus };
      }
      if (currentStatus === "pending_supervisor" && finalStatus === "pending_supervisor" && acceptedTimelineCount(swap) > 1) {
        const timelineInfo = canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso);
        tx.update(swapRef, { timeline: timelineInfo.timeline });
        tx.set(guardRef, {
          lastRepairAt: nowIso,
          lastRepairOutcome: "duplicate_acceptance_repaired",
          lastObservedEmployeeAcceptedCount: timelineInfo.acceptedTimelineCount,
        }, { merge: true });
        return { idempotent: true, outcome: "duplicate_acceptance_repaired", repairedStatus: finalStatus };
      }
      return { idempotent: true, outcome: String(guardState.outcome || "already_server_processed") };
    }

    if (currentStatus === "pending_supervisor" && TERMINAL_SWAP_STATUSES.has(observedBeforeStatus)) {
      const timelineInfo = canonicalLegacyAcceptanceTimeline(swap, acceptedBy, nowIso);
      tx.update(swapRef, {
        status: observedBeforeStatus,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        timeline: timelineInfo.timeline,
      });
      tx.set(guardRef, acceptanceGuardState({
        source: "legacy_guard_terminal_observation",
        outcome: "terminal_status_repaired",
        finalStatus: observedBeforeStatus,
        nowIso,
        timelineInfo,
      }));
      return { idempotent: true, outcome: "terminal_status_repaired", repairedStatus: observedBeforeStatus };
    }

    if (Number(swap.workflowVersion || 0) < SWAP_WORKFLOW_VERSION) {
      return { idempotent: true, outcome: "unsupported_workflow" };
    }
    if (currentStatus !== "pending_supervisor" || response !== "accepted") {
      return { idempotent: true, outcome: "not_legacy_acceptance" };
    }

    return processAcceptedSwapInTransaction({
      tx,
      db,
      admin,
      swapRef,
      swap,
      swapId,
      now,
      acceptedBy,
      legacy: true,
    });
  });

  const latest = await swapRef.get();
  return {
    ok: true,
    idempotent: transactionResult.idempotent === true,
    outcome: transactionResult.outcome,
    repairedStatus: transactionResult.repairedStatus || null,
    notificationCount: transactionResult.notificationCount || 0,
    validation: transactionResult.validation ? serializeFirestoreValue({
      eligible: transactionResult.validation.eligible,
      hardEligible: transactionResult.validation.hardEligible,
      checks: transactionResult.validation.checks,
      reasons: transactionResult.validation.reasons,
      hardReasons: transactionResult.validation.hardReasons,
    }) : null,
    swap: latest.exists ? serializeFirestoreValue({ id: latest.id, ...(latest.data() || {}) }) : { id: swapId },
  };
}

async function finalizeSwapDecisionTransaction({ db, admin, actor: rawActor, swapId: rawSwapId, decision, reasonCode, reasonNote, reasonContractVersion, now = new Date() }) {
  const swapId = requireText(rawSwapId, "ID");
  const operationDecision = FINAL_DECISIONS.get(decision);
  if (!operationDecision) throw new SwapDecisionError("invalid-argument", "Unsupported swap decision.");
  const actor = actorIdentity(rawActor);
  const nowIso = now.toISOString();
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot perform management actions.");
  const swapRef = db.collection("swaps").doc(swapId);

  const transactionResult = await db.runTransaction(async (tx) => {
    const swapSnap = await tx.get(swapRef);
    if (!swapSnap.exists) throw new SwapDecisionError("not-found", "Swap request was not found.");
    const swap = { id: swapSnap.id, ...(swapSnap.data() || {}) };

    let byOnCall = false;
    let onCallName = "";
    if (actor.role !== "owner" && actor.role !== "operation") {
      const onCallSnap = await tx.get(db.collection("onCallDaily").doc(today));
      onCallName = onCallSnap.exists ? String((onCallSnap.data() || {}).onCallName || "") : "";
      byOnCall = Boolean(onCallName) && fuzzyOnCallMatchesEmployee(onCallName, rawActor.data, rawActor.id) && isOnCallEligibleSwap(swap, today);
      if (!byOnCall) throw new SwapDecisionError("permission-denied", "You do not have permission to decide this swap.");
    }

    const currentStatus = String(swap.status || "").trim();
    if (currentStatus === decision) return { idempotent: true };
    if (currentStatus !== "pending_supervisor") {
      throw new SwapDecisionError("aborted", `Swap already has final status ${currentStatus || "unknown"}.`);
    }

    const rejection = decision === "rejected_by_supervisor"
      ? resolveOperationRejectionReason({ swap, reasonCode, reasonNote, reasonContractVersion })
      : { code: "", label: "", note: "", source: "" };

    let validation = null;
    if (!swapEarliestShiftStart(swap)) {
      validation = await validationForSwap({ tx, db, swap, now });
    }
    if (swapShiftHasStarted(swap, validation, now)) {
      return closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now });
    }

    let rosterPlan = null;
    let derivedPlan = null;
    if (decision === "approved") {
      if (!validation) validation = await validationForSwap({ tx, db, swap, now });
      if (!validation.hardEligible) {
        throw new SwapDecisionError("failed-precondition", validationFailureMessage(validation, "This swap can no longer be applied safely.", true));
      }
      rosterPlan = approvedRosterWritePlanForSwap({
        admin,
        swap,
        validation,
        updatedBy: actor.displayName,
        updatedAtIso: nowIso,
      });
      derivedPlan = await prepareDerivedScheduleSyncPlan({
        tx,
        db,
        admin,
        swapId,
        changes: rosterPlan.changes,
        validation,
        nowIso,
      });
    }

    const notifications = [
      ...decisionNotificationSpecs({ swap, swapId, operationDecision, status: decision, byOnCall, reasonLabel: rejection.label }),
      ...(derivedPlan ? orienteeReviewNotificationSpecs({ swapId, summaries: derivedPlan.orienteeReviewSummaries }) : []),
    ];
    const notificationPlan = await notificationReadPlan(tx, db, notifications);

    tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
    if (rosterPlan) {
      rosterPlan.writes.forEach(({ ref, update }) => tx.update(ref, update));
      derivedPlan.apply();
    }
    const decisionUpdate = makeDecisionUpdate({
      admin,
      status: decision,
      operationDecision,
      actor,
      byOnCall,
      onCallName,
      nowIso,
      reasonCode: rejection.code,
      reasonLabel: rejection.label,
      reasonNote: rejection.note,
      reasonSource: rejection.source,
    });
    tx.update(swapRef, {
      ...(rosterPlan?.swapScheduleUpdate || {}),
      ...(derivedPlan ? {
        derivedScheduleSyncStatus: "completed",
        derivedScheduleSyncVersion: DERIVED_SYNC_VERSION,
        coverageDocumentIds: derivedPlan.coverageDocumentIds,
        availabilityDocumentIds: derivedPlan.availabilityDocumentIds,
        availabilitySyncStatus: "completed",
        orienteeReviewCount: derivedPlan.orienteeReviewCount,
        orienteeReviewSummaries: derivedPlan.orienteeReviewSummaries,
      } : {}),
      ...decisionUpdate,
    });
    tx.set(acceptanceGuardRef(db, swapId), acceptanceGuardState({
      source: "operation_decision",
      outcome: decision === "approved" ? "operation_approved" : "operation_rejected",
      finalStatus: decision,
      nowIso,
    }), { merge: true });
    writeNotificationPlan({ tx, admin, swapId, specs: notifications, plan: notificationPlan });
    return { idempotent: false, byOnCall, notificationCount: notifications.length };
  });

  const latest = await swapRef.get();
  return {
    ok: true,
    idempotent: transactionResult.idempotent === true,
    notificationCount: transactionResult.notificationCount || 0,
    swap: latest.exists ? serializeFirestoreValue({ id: latest.id, ...(latest.data() || {}) }) : { id: swapId },
  };
}


async function closeStartedSwapRequests({ db, admin, now = new Date(), perRunLimit = 300 }) {
  const dueSnapshot = await db.collection(SWAP_OPEN_DEADLINES_COLLECTION)
    .where("earliestShiftStartAt", "<=", admin.firestore.Timestamp.fromDate(now))
    .limit(perRunLimit)
    .get();

  let closedCount = 0;
  let cleanedCount = 0;
  let skippedCount = 0;
  for (const deadlineSnap of dueSnapshot.docs) {
    const result = await db.runTransaction(async (tx) => {
      const latestDeadlineSnap = await tx.get(deadlineSnap.ref);
      if (!latestDeadlineSnap.exists) return "skipped";
      const swapRef = db.collection("swaps").doc(deadlineSnap.id);
      const swapSnap = await tx.get(swapRef);
      if (!swapSnap.exists) {
        tx.delete(latestDeadlineSnap.ref);
        return "cleaned";
      }
      const swap = { id: swapSnap.id, ...(swapSnap.data() || {}) };
      const currentStatus = String(swap.status || "").trim();
      if (!["pending_b", "pending_supervisor"].includes(currentStatus)) {
        tx.delete(latestDeadlineSnap.ref);
        return "cleaned";
      }
      if (swap.closesAtShiftStart !== true || !swapShiftHasStarted(swap, null, now)) return "skipped";
      await closeSwapForShiftStart({
        tx,
        db,
        admin,
        swapRef,
        swap,
        swapId: swapSnap.id,
        now,
      });
      return "closed";
    });
    if (result === "closed") closedCount += 1;
    else if (result === "cleaned") cleanedCount += 1;
    else skippedCount += 1;
  }
  return {
    ok: true,
    scannedCount: dueSnapshot.size,
    closedCount,
    cleanedCount,
    skippedCount,
  };
}

module.exports = {
  LEGACY_ACCEPTANCE_RECONCILIATION_VERSION,
  OPERATION_REJECTION_REASON_CONTRACT_VERSION,
  SWAP_ACCEPTANCE_GUARD_COLLECTION,
  SWAP_ACCEPTANCE_GUARD_VERSION,
  SWAP_OPEN_DEADLINES_COLLECTION,
  SwapDecisionError,
  calculateApprovedRosterUpdates,
  closeStartedSwapRequests,
  createSwapRequestTransaction,
  validateSmartSwapDiscovery,
  decisionNotificationSpecs,
  finalizeSwapDecisionTransaction,
  fuzzyOnCallMatchesEmployee,
  isOnCallEligibleSwap,
  makeDecisionUpdate,
  reconcileLegacySwapAcceptanceTransaction,
  resolveOperationRejectionReason,
  respondToSwapTransaction,
  suggestedOperationRejectionReasonCode,
  shouldReconcileLegacyAcceptanceWrite,
  swapShiftHasStarted,
};
