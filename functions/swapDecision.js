"use strict";

const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { normalizeRole } = require("./roles");
const { buildNotificationDocument, notificationDocumentId } = require("./notificationReliability");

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

function calculateApprovedRosterUpdates({ swap, fromRoster, toRoster, updatedBy, updatedAtIso }) {
  const swapId = requireText(swap.id, "ID");
  const fromUserId = requireText(swap.fromUserId, "requester employee ID");
  const toUserId = requireText(swap.toUserId, "receiver employee ID");
  const fromDate = requireText(swap.yourShiftDate, "requester date");
  const toDate = requireText(swap.colleagueShiftDate, "receiver date");
  const fromShift = fromRoster?.shifts?.[fromDate];
  const toShift = toRoster?.shifts?.[toDate];
  if (!fromShift || !toShift) throw new SwapDecisionError("failed-precondition", "Could not find both shift dates for this swap.");
  return {
    fromUpdate: {
      [`shifts.${fromDate}`]: withSwapTrace(toShift, swapId, toUserId, fromShift, updatedBy, updatedAtIso),
    },
    toUpdate: {
      [`shifts.${toDate}`]: withSwapTrace(fromShift, swapId, fromUserId, toShift, updatedBy, updatedAtIso),
    },
    swapScheduleUpdate: {
      scheduleApplied: true,
      scheduleAppliedAt: updatedAtIso,
      scheduleAppliedBy: updatedBy,
    },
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

    let rosterPlan = null;
    let fromRosterDoc = null;
    let toRosterDoc = null;
    if (decision === "approved") {
      const fromQuery = db.collection("employeeRosters").where("employeeIdNormalized", "==", fromUserId).limit(80);
      const toQuery = db.collection("employeeRosters").where("employeeIdNormalized", "==", toUserId).limit(80);
      const [fromRows, toRows] = await Promise.all([tx.get(fromQuery), tx.get(toQuery)]);
      fromRosterDoc = findRosterDocument(fromRows, fromDate);
      toRosterDoc = findRosterDocument(toRows, toDate);
      if (!fromRosterDoc || !toRosterDoc) throw new SwapDecisionError("failed-precondition", "Could not find both schedule rows for this swap.");
      rosterPlan = calculateApprovedRosterUpdates({
        swap,
        fromRoster: fromRosterDoc.data() || {},
        toRoster: toRosterDoc.data() || {},
        updatedBy: actor.displayName,
        updatedAtIso: nowIso,
      });
    }

    const notifications = decisionNotificationSpecs({ swap, swapId, operationDecision, status: decision, byOnCall });
    const notificationRefs = notifications.map((item) => db.collection("notifications").doc(notificationDocumentId(item.eventKey)));
    const notificationSnaps = notificationRefs.length ? await tx.getAll(...notificationRefs) : [];

    if (rosterPlan) {
      tx.update(fromRosterDoc.ref, rosterPlan.fromUpdate);
      tx.update(toRosterDoc.ref, rosterPlan.toUpdate);
    }
    const decisionUpdate = makeDecisionUpdate({ admin, status: decision, operationDecision, actor, byOnCall, onCallName, nowIso });
    tx.update(swapRef, { ...(rosterPlan?.swapScheduleUpdate || {}), ...decisionUpdate });
    notifications.forEach((item, index) => {
      if (notificationSnaps[index]?.exists) return;
      tx.create(notificationRefs[index], buildNotificationDocument({
        admin,
        notificationId: notificationRefs[index].id,
        eventKey: item.eventKey,
        recipientEmployeeId: item.recipientEmployeeId,
        type: "swap",
        title: item.title,
        body: item.body,
        pushTitle: item.title,
        pushBody: item.body,
        entityType: "swap",
        entityId: swapId,
        targetRoute: "SwapInbox",
        data: {
          swapId,
          relatedId: swapId,
          status: decision,
          operationDecision,
          delivery: { inApp: true, push: true },
          shouldPush: true,
        },
      }));
    });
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

module.exports = {
  SwapDecisionError,
  calculateApprovedRosterUpdates,
  decisionNotificationSpecs,
  finalizeSwapDecisionTransaction,
  fuzzyOnCallMatchesEmployee,
  isOnCallEligibleSwap,
  makeDecisionUpdate,
};
