"use strict";

const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { normalizeRole } = require("./roles");
const { buildNotificationDocument, notificationDocumentId } = require("./notificationReliability");
const {
  SWAP_WORKFLOW_VERSION,
  autoApprovalDecision,
  loadSwapValidationContext,
} = require("./swapAutoApproval");
const {
  DERIVED_SYNC_VERSION,
  prepareDerivedScheduleSyncPlan,
} = require("./swapDerivedScheduleSync");

const SWAP_OPEN_DEADLINES_COLLECTION = "swapOpenDeadlines";

const FINAL_DECISIONS = new Map([
  ["approved", "Approved"],
  ["rejected_by_supervisor", "Rejected"],
]);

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
  const swapDates = [swap.yourShiftDate, swap.colleagueShiftDate].map((value) => String(value || "").trim()).filter(Boolean);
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

function actorIdentity(actor) {
  const data = actor?.data || {};
  const id = canonicalSwapEmployeeId(data.employeeIdNormalized || data.employeeId || actor?.id, "decision maker employee ID");
  const role = normalizeRole(data.role);
  const displayName = String(data.fullName || data.employeeName || data.name || id).trim() || id;
  return { id, role, displayName };
}

function decisionNotificationSpecs({ swap, swapId, operationDecision, status, byOnCall }) {
  const source = byOnCall ? "On-call" : "Operation";
  const approved = status === "approved";
  const title = `Swap ${approved ? "Approved" : "Rejected"} by ${source}`;
  const participants = [
    {
      id: canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID"),
      otherName: String(swap.toUserName || swap.toUserId || "your colleague").trim(),
      prefix: "Your swap with",
    },
    {
      id: canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID"),
      otherName: String(swap.fromUserName || swap.fromUserId || "your colleague").trim(),
      prefix: "The swap with",
    },
  ];
  const unique = new Map();
  participants.forEach((participant) => {
    const eventKey = `swap:${swapId}:final:${operationDecision}:${participant.id}`;
    unique.set(participant.id, {
      recipientEmployeeId: participant.id,
      eventKey,
      title,
      body: `${participant.prefix} ${participant.otherName} was ${approved ? "approved" : "rejected"} by ${source}.`,
    });
  });
  return Array.from(unique.values());
}

function makeDecisionUpdate({ admin, status, operationDecision, actor, byOnCall, onCallName, nowIso }) {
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
    ...(byOnCall ? { onCallDecisionAt: decisionTimestamp, onCallName } : {}),
    updatedAt: decisionTimestamp,
    timeline: admin.firestore.FieldValue.arrayUnion({
      step: `${byOnCall ? "on_call" : "operation"}_${status === "approved" ? "approved" : "rejected"}`,
      label: `${source} ${action}`,
      by: actor.displayName,
      note: "",
      at: nowIso,
    }),
  };
}

function findRosterDocument(querySnapshot, date) {
  const match = querySnapshot.docs.find((docSnap) => Boolean((docSnap.data() || {}).shifts?.[date]));
  return match || null;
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
  const participants = [
    canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID"),
    canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID"),
  ];
  return Array.from(new Set(participants)).map((recipientEmployeeId) => ({
    recipientEmployeeId,
    eventKey: `swap:${swapId}:closed_shift_started:${recipientEmployeeId}`,
    title: "Swap Closed",
    body: "This swap was closed automatically because the earliest shift has started.",
    status: "closed_shift_started",
  }));
}

async function closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now, closedBy = "system:shift_start" }) {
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
  });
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
  minimum_lead_time_not_met: "This request is inside the 12-hour Auto Approval cutoff.",
  same_day_not_allowed: "Swaps between two shifts on the same date are not allowed.",
  coverage_documents_missing: "Schedule coverage data requires synchronization before approval.",
  availability_context_missing: "Smart Shifter availability data requires synchronization before approval.",
  smart_candidate_not_verified: "The selected Smart Match could not be re-verified and requires Operation review.",
  auto_approval_disabled: "Auto Approval is currently off, so this request requires Operation review.",
  manual_swap_requires_operation: "Manual Swap requests require Operation approval.",
  smart_swap_not_verified: "This Smart Swap could not be verified by DutySync and requires Operation review.",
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
  const participants = [
    {
      id: canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID"),
      otherName: String(swap.toUserName || swap.toUserId || "your colleague").trim(),
      prefix: "Your swap with",
    },
    {
      id: canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID"),
      otherName: String(swap.fromUserName || swap.fromUserId || "your colleague").trim(),
      prefix: "The swap with",
    },
  ];
  const unique = new Map();
  participants.forEach((participant) => {
    unique.set(participant.id, {
      recipientEmployeeId: participant.id,
      eventKey: `swap:${swapId}:auto_approved:${participant.id}`,
      title: "Swap Approved Automatically",
      body: `${participant.prefix} ${participant.otherName} was approved automatically and the schedule was updated.`,
      status: "approved",
      operationDecision: "Approved",
      targetRoute: "SwapInbox",
      autoApproved: true,
    });
  });
  const participantNames = `${String(swap.fromUserName || swap.fromUserId || "Employee A").trim()} and ${String(swap.toUserName || swap.toUserId || "Employee B").trim()}`;
  managementRecipients.forEach((recipient) => {
    unique.set(recipient.id, {
      recipientEmployeeId: recipient.id,
      eventKey: `swap:${swapId}:auto_approved_management:${recipient.id}`,
      title: "Swap Auto Approved",
      body: `${participantNames}'s swap was approved automatically.${orienteeReviewCount > 0 ? ` ${orienteeReviewCount} orientee assignment${orienteeReviewCount === 1 ? "" : "s"} require review.` : ""}`,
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
      title: "Trainer Assignment Needs Review",
      body: "A schedule swap affected your trainer assignment. Operation will review and update the assignment.",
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
  const participantNames = `${String(swap.fromUserName || swap.fromUserId || "Employee A").trim()} and ${String(swap.toUserName || swap.toUserId || "Employee B").trim()}`;
  const unique = new Map();
  recipients.forEach((recipient) => {
    unique.set(recipient.id, {
      recipientEmployeeId: recipient.id,
      eventKey: `swap:${swapId}:pending_operation:${recipient.id}`,
      title: "Swap Pending Operation Approval",
      body: `${participantNames} accepted a swap request that requires Operation review.`,
      status: "pending_supervisor",
    });
  });
  if (onCallRecipient?.id) {
    unique.set(onCallRecipient.id, {
      recipientEmployeeId: onCallRecipient.id,
      eventKey: `swap:${swapId}:pending_on_call:${onCallRecipient.id}`,
      title: "Swap Eligible for On-call Review",
      body: `${participantNames} accepted an urgent swap request eligible for On-call review.`,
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
  const refs = specs.map((item) => db.collection("notifications").doc(notificationDocumentId(item.eventKey)));
  const snaps = refs.length ? await tx.getAll(...refs) : [];
  return { refs, snaps };
}

function writeNotificationPlan({ tx, admin, swapId, specs, plan }) {
  specs.forEach((item, index) => {
    if (plan.snaps[index]?.exists) return;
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
      },
    }));
  });
}

async function createSwapRequestTransaction({ db, admin, actor: rawActor, payload = {}, now = new Date() }) {
  const actor = actorIdentity(rawActor);
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot create swap requests.");

  const toUserId = canonicalSwapEmployeeId(payload.toUserId, "receiver employee ID");
  const fromDate = requireText(payload.yourShiftDate, "requester date");
  const toDate = requireText(payload.colleagueShiftDate, "receiver date");
  const requestMode = String(payload.requestMode || "manual").trim().toLowerCase() === "smart" ? "smart" : "manual";
  const note = String(payload.note || "").trim().slice(0, 1000);
  if (actor.id === toUserId) throw new SwapDecisionError("failed-precondition", "Swap participants must be different employees.");

  const swapRef = db.collection("swaps").doc();
  const swapId = swapRef.id;
  const deadlineRef = db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId);
  const nowIso = now.toISOString();

  const result = await db.runTransaction(async (tx) => {
    const draft = {
      id: swapId,
      fromUserId: actor.id,
      toUserId,
      yourShiftDate: fromDate,
      colleagueShiftDate: toDate,
      requestMode,
    };
    const validation = await loadSwapValidationContext({ tx, db, swap: draft, now });
    if (!validation.hardEligible) {
      throw new SwapDecisionError("failed-precondition", validationFailureMessage(validation, "Swap validation failed.", true));
    }
    const fromUserName = employeeDisplayName(validation.fromEmployee, actor.displayName);
    const toUserName = employeeDisplayName(validation.toEmployee, toUserId);
    const fromUserIdStored = exactEmployeeId(validation.fromEmployee, actor.id);
    const toUserIdStored = exactEmployeeId(validation.toEmployee, payload.toUserId || toUserId);
    const serverValidatedSmartSwap = requestMode === "smart"
      && validation.checks?.smartSuggestionVerified === true
      && validation.checks?.smartShiftGroupMatch === true;
    const autoApprovalCandidate = serverValidatedSmartSwap && validation.eligible;
    const notificationSpecs = [{
      recipientEmployeeId: toUserId,
      eventKey: `swap:${swapId}:created:${toUserId}`,
      title: "New Shift Swap Request",
      body: `${fromUserName} wants to swap ${shiftTypeLabel(validation.fromShiftAnalysis, validation.fromShift)} on ${fromDate} with your ${shiftTypeLabel(validation.toShiftAnalysis, validation.toShift)} on ${toDate}.`,
      status: "pending_b",
    }];
    const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
    const timestamp = admin.firestore.FieldValue.serverTimestamp();

    tx.create(swapRef, {
      workflowVersion: SWAP_WORKFLOW_VERSION,
      requestType: "Shift Swap Request",
      requestMode,
      createdByAuthUid: String(rawActor?.callerUid || "").trim(),
      fromUserId: fromUserIdStored,
      fromUserIdNormalized: actor.id,
      fromUserName,
      toUserId: toUserIdStored,
      toUserIdNormalized: toUserId,
      toUserName,
      yourShiftDate: fromDate,
      yourShiftType: shiftTypeLabel(validation.fromShiftAnalysis, validation.fromShift),
      colleagueShiftDate: toDate,
      colleagueShiftType: shiftTypeLabel(validation.toShiftAnalysis, validation.toShift),
      note,
      status: "pending_b",
      employeeBResponse: "",
      serverValidatedSmartSwap,
      autoApprovalCandidate,
      autoApprovalEvaluationAtCreation: validationAudit(validation, nowIso, {
        stage: "creation",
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
    });
    tx.create(deadlineRef, {
      swapId,
      status: "open",
      fromUserId: fromUserIdStored,
      toUserId: toUserIdStored,
      earliestShiftStartAt: admin.firestore.Timestamp.fromDate(validation.earliestShiftStart),
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
    return { validation, serverValidatedSmartSwap, autoApprovalCandidate };
  });

  const latest = await swapRef.get();
  return {
    ok: true,
    swapId,
    serverValidatedSmartSwap: result.serverValidatedSmartSwap === true,
    autoApprovalCandidate: result.autoApprovalCandidate,
    swap: latest.exists ? serializeFirestoreValue({ id: latest.id, ...(latest.data() || {}) }) : { id: swapId },
  };
}

async function respondToSwapTransaction({ db, admin, actor: rawActor, swapId: rawSwapId, response, now = new Date() }) {
  const actor = actorIdentity(rawActor);
  const today = todayIsoRiyadh(now);
  const access = evaluateEmployeeAccess(rawActor?.data || {}, today);
  if (!access.allowed) throw new SwapDecisionError("permission-denied", "This account cannot respond to swap requests.");
  const swapId = requireText(rawSwapId, "ID");
  const normalizedResponse = String(response || "").trim().toLowerCase();
  if (normalizedResponse !== "accept" && normalizedResponse !== "reject") {
    throw new SwapDecisionError("invalid-argument", "Swap response must be accept or reject.");
  }
  const swapRef = db.collection("swaps").doc(swapId);
  const nowIso = now.toISOString();

  const transactionResult = await db.runTransaction(async (tx) => {
    const swapSnap = await tx.get(swapRef);
    if (!swapSnap.exists) throw new SwapDecisionError("not-found", "Swap request was not found.");
    const swap = { id: swapSnap.id, ...(swapSnap.data() || {}) };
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
      const notificationSpecs = [requesterResponseNotificationSpec({ swap, swapId, accepted: false })];
      const notificationPlan = await notificationReadPlan(tx, db, notificationSpecs);
      tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
      tx.update(swapRef, {
        status: "rejected_by_b",
        employeeBResponse: "Rejected",
        respondedByBAt: timestamp,
        updatedAt: timestamp,
        timeline: admin.firestore.FieldValue.arrayUnion(
          responseTimelineEvent("employee_rejected", "Employee Rejected", actor.displayName, nowIso)
        ),
      });
      writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
      return { idempotent: false, outcome: "rejected", notificationCount: notificationSpecs.length };
    }

    if (!validation) validation = await loadSwapValidationContext({ tx, db, swap, now });
    const automatic = autoApprovalDecision(swap, validation);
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
      tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
      rosterPlan.writes.forEach(({ ref, update }) => tx.update(ref, update));
      derivedPlan.apply();
      tx.update(swapRef, {
        ...rosterPlan.swapScheduleUpdate,
        status: "approved",
        employeeBResponse: "Accepted",
        respondedByBAt: timestamp,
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
        autoApprovalEvaluation: validationAudit(validation, nowIso, { stage: "employee_acceptance", decision: "approved" }),
        updatedAt: timestamp,
        timeline: admin.firestore.FieldValue.arrayUnion(
          responseTimelineEvent("employee_accepted", "Employee Accepted", actor.displayName, nowIso),
          responseTimelineEvent("auto_approved", "Automatically Approved", "DutySync", nowIso),
          responseTimelineEvent("derived_schedule_synced", "Dashboard and Orientee Sync Completed", "DutySync", nowIso,
            derivedPlan.orienteeReviewCount > 0 ? `${derivedPlan.orienteeReviewCount} orientee assignment(s) require review.` : "")
        ),
      });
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
    tx.update(swapRef, {
      status: "pending_supervisor",
      employeeBResponse: "Accepted",
      respondedByBAt: timestamp,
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
      }),
      updatedAt: timestamp,
      timeline: admin.firestore.FieldValue.arrayUnion(
        responseTimelineEvent("employee_accepted", "Employee Accepted", actor.displayName, nowIso),
        responseTimelineEvent("auto_approval_deferred", "Sent to Operation", "DutySync", nowIso, reviewMessage)
      ),
    });
    writeNotificationPlan({ tx, admin, swapId, specs: notificationSpecs, plan: notificationPlan });
    return { idempotent: false, outcome: "pending_operation", notificationCount: notificationSpecs.length, validation };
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

async function finalizeSwapDecisionTransaction({ db, admin, actor: rawActor, swapId: rawSwapId, decision, now = new Date() }) {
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
    const fromUserId = canonicalSwapEmployeeId(swap.fromUserId, "requester employee ID");
    const toUserId = canonicalSwapEmployeeId(swap.toUserId, "receiver employee ID");
    if (fromUserId === toUserId) throw new SwapDecisionError("failed-precondition", "Swap participants must be different employees.");
    const fromDate = requireText(swap.yourShiftDate, "requester date");
    const toDate = requireText(swap.colleagueShiftDate, "receiver date");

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

    let validation = null;
    if (!swapEarliestShiftStart(swap)) {
      validation = await loadSwapValidationContext({ tx, db, swap, now });
    }
    if (swapShiftHasStarted(swap, validation, now)) {
      return closeSwapForShiftStart({ tx, db, admin, swapRef, swap, swapId, now });
    }

    let rosterPlan = null;
    let derivedPlan = null;
    if (decision === "approved") {
      if (!validation) validation = await loadSwapValidationContext({ tx, db, swap, now });
      if (!validation.hardEligible) {
        throw new SwapDecisionError("failed-precondition", validationFailureMessage(validation, "This swap can no longer be applied safely.", true));
      }
      rosterPlan = approvedRosterWritePlan({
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
      ...decisionNotificationSpecs({ swap, swapId, operationDecision, status: decision, byOnCall }),
      ...(derivedPlan ? orienteeReviewNotificationSpecs({ swapId, summaries: derivedPlan.orienteeReviewSummaries }) : []),
    ];
    const notificationPlan = await notificationReadPlan(tx, db, notifications);

    tx.delete(db.collection(SWAP_OPEN_DEADLINES_COLLECTION).doc(swapId));
    if (rosterPlan) {
      rosterPlan.writes.forEach(({ ref, update }) => tx.update(ref, update));
      derivedPlan.apply();
    }
    const decisionUpdate = makeDecisionUpdate({ admin, status: decision, operationDecision, actor, byOnCall, onCallName, nowIso });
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
  SWAP_OPEN_DEADLINES_COLLECTION,
  SwapDecisionError,
  calculateApprovedRosterUpdates,
  closeStartedSwapRequests,
  createSwapRequestTransaction,
  decisionNotificationSpecs,
  finalizeSwapDecisionTransaction,
  fuzzyOnCallMatchesEmployee,
  isOnCallEligibleSwap,
  makeDecisionUpdate,
  respondToSwapTransaction,
  swapShiftHasStarted,
};
