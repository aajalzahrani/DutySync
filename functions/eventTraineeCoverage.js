"use strict";

const crypto = require("crypto");
const {
  normalizeArea,
  normalizeShift,
  orienteeMatchesTrainer,
  trainerMatchesShift,
} = require("./orienteeMatching");

const TRAINEE_EVENT_COVERAGE_COLLECTION = "traineeEventTrainerCoverage";
const TRAINEE_EVENT_COVERAGE_SCHEMA_VERSION = 1;
const MAX_EVENT_COVERAGE_CHAIN = 12;
const COVERAGE_REQUIRED_EVENT_TYPES = new Set([
  "sick_leave",
  "emergency_leave",
  "annual_leave",
  "death_leave",
  "accompany_leave",
  "absence",
  "booking_leave",
  "eid_alfitr_leave",
  "eid_al_fitr_leave",
  "eid_fitr_leave",
  "eid_aladha_leave",
  "eid_al_adha_leave",
  "eid_adha_leave",
  "national_day_leave",
  "saudi_foundation_day_leave",
  "foundation_day_leave",
  "professional_leave",
  "marriage_leave",
  "paternity_leave",
  "maternity_leave",
  "maternity_extended_leave",
  "business_leave",
  "hajj_leave",
  "unpaid_leave",
  "code_change",
  "early_leave",
  "late_coming",
]);

function clean(value, max = 500) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function canonicalId(value, canonicalEmployeeId) {
  try {
    const normalized = canonicalEmployeeId ? canonicalEmployeeId(value) : value;
    return clean(normalized, 120);
  } catch {
    return "";
  }
}

function trainerIdentity(trainer, canonicalEmployeeId) {
  return canonicalId(trainer?.employeeIdNormalized || trainer?.employeeId || trainer?.staffId || trainer?.id, canonicalEmployeeId);
}

function trainerName(trainer) {
  return clean(trainer?.employeeName || trainer?.fullName || trainer?.displayName || trainer?.name || trainer?.employeeId, 250);
}

function eventNeedsTraineeCoverage(eventType) {
  return COVERAGE_REQUIRED_EVENT_TYPES.has(clean(eventType, 80).toLowerCase());
}

function coverageDocumentId(date, orienteeKey) {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(clean(date, 20)) ? clean(date, 20) : "date";
  const digest = crypto.createHash("sha256").update(`${safeDate}|${clean(orienteeKey, 1000)}`, "utf8").digest("hex").slice(0, 40);
  return `${safeDate}_${digest}`;
}

function normalizeLayer(raw, canonicalEmployeeId) {
  if (!raw || typeof raw !== "object") return null;
  const sourceEventId = clean(raw.sourceEventId, 180);
  const displacedTrainerEmployeeId = canonicalId(raw.displacedTrainerEmployeeId, canonicalEmployeeId);
  const replacementTrainerEmployeeId = canonicalId(raw.replacementTrainerEmployeeId, canonicalEmployeeId);
  if (!sourceEventId || !displacedTrainerEmployeeId || !replacementTrainerEmployeeId) return null;
  return {
    sourceEventId,
    sourceEventRevision: Math.max(1, Number(raw.sourceEventRevision) || 1),
    educatorAssignmentRevision: Number.isSafeInteger(raw.educatorAssignmentRevision) && raw.educatorAssignmentRevision > 0
      ? raw.educatorAssignmentRevision : 0,
    displacedTrainerEmployeeId,
    replacementTrainerEmployeeId,
    replacementTrainerName: clean(raw.replacementTrainerName, 250),
    replacementTrainerShiftCode: clean(raw.replacementTrainerShiftCode, 80).toUpperCase(),
    replacementTrainerArea: normalizeArea(raw.replacementTrainerArea),
    eventEmployeeId: canonicalId(raw.eventEmployeeId, canonicalEmployeeId),
    eventType: clean(raw.eventType, 80).toLowerCase(),
    targetShift: normalizeShift(raw.targetShift),
    targetArea: normalizeArea(raw.targetArea),
  };
}

function activeLayers(state, canonicalEmployeeId, excludeEventId = "") {
  const excluded = clean(excludeEventId, 180);
  return (Array.isArray(state?.layers) ? state.layers : [])
    .map((layer) => normalizeLayer(layer, canonicalEmployeeId))
    .filter(Boolean)
    .filter((layer) => !excluded || layer.sourceEventId !== excluded);
}

function memberForId(pool, employeeId, canonicalEmployeeId, targetShift) {
  const wanted = canonicalId(employeeId, canonicalEmployeeId);
  if (!wanted) return null;
  const matches = (pool || []).filter((member) => trainerIdentity(member, canonicalEmployeeId) === wanted
    && trainerMatchesShift(member, targetShift));
  return matches.length === 1 ? matches[0] : null;
}

function baseTrainerStillEligible(relationship, member) {
  if (!relationship || !member) return false;
  if (relationship.manual) return trainerMatchesShift(member, relationship.context?.targetShift);
  return orienteeMatchesTrainer(
    member,
    relationship.entry,
    relationship.context?.targetArea,
    relationship.context?.targetShift,
  );
}

// Only the callable writes this versioned marker. Historic manual assignments
// do not supersede Event coverage; unknown/malformed markers confer no authority.
function educatorSupersededCoverageEventIds(manual) {
  const ids = manual?.supersededCoverageEventIds;
  if (manual?.educatorPriorityVersion !== 1 || !Array.isArray(ids)
    || ids.length > MAX_EVENT_COVERAGE_CHAIN
    || ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(id))
    || new Set(ids).size !== ids.length) return null;
  return new Set(ids);
}

function resolveEventCoverageRelationship({
  relationship,
  state,
  trainerPool,
  canonicalEmployeeId,
  excludeEventId = "",
}) {
  if (!relationship) return relationship;
  const baseTrainerEmployeeId = canonicalId(relationship.trainerEmployeeId, canonicalEmployeeId);
  const documentId = coverageDocumentId(relationship.context?.date, relationship.orienteeKey);
  const revision = Math.max(0, Number(state?.revision) || 0);
  const manual = relationship.manual;
  const manualScopeVerified = manual && manual.status === "active" && manual.date === relationship.context?.date
    && manual.orienteeKey === relationship.orienteeKey
    && canonicalId(manual.orienteeEmployeeIdNormalized || manual.orienteeEmployeeId, canonicalEmployeeId)
      === canonicalId(relationship.traineeEmployeeId, canonicalEmployeeId);
  const suppressed = manualScopeVerified ? educatorSupersededCoverageEventIds(manual) : null;
  const normalizedLayers = activeLayers(state, canonicalEmployeeId);
  const effectiveLayers = normalizedLayers
    .filter((layer) => !suppressed?.has(layer.sourceEventId)
      || (layer.educatorAssignmentRevision > 0 && layer.educatorAssignmentRevision === relationship.authorityRevision));
  const excluded = clean(excludeEventId, 180);
  let layers = effectiveLayers.filter((layer) => !excluded || layer.sourceEventId !== excluded);
  // The amendment preview intentionally removes the Event being amended.
  // If this cuts a structurally unambiguous linear chain at its root, the downstream
  // replacements are no longer reachable in this hypothetical preview.
  // Do not relax live resolution, unrelated layers, ambiguous paths, or locks.
  if (excluded && baseTrainerEmployeeId && Array.isArray(state?.layers)
    && normalizedLayers.length === state.layers.length
    && effectiveLayers.length <= MAX_EVENT_COVERAGE_CHAIN
    && new Set(effectiveLayers.map((layer) => layer.sourceEventId)).size === effectiveLayers.length) {
    const chain = [];
    const visitedTrainers = new Set([baseTrainerEmployeeId]);
    let trainerId = baseTrainerEmployeeId;
    while (chain.length < effectiveLayers.length) {
      const next = effectiveLayers.filter((layer) => layer.displacedTrainerEmployeeId === trainerId);
      if (next.length !== 1 || visitedTrainers.has(next[0].replacementTrainerEmployeeId)) break;
      const layer = next[0];
      chain.push(layer);
      trainerId = layer.replacementTrainerEmployeeId;
      visitedTrainers.add(trainerId);
    }
    const cut = chain.findIndex((layer) => layer.sourceEventId === excluded);
    if (cut === 0 && chain.length === effectiveLayers.length) layers = [];
  }
  // A verified Educator decision supersedes only the Event IDs present at save.
  // A later Event can still cover an actually affected, newly chosen trainer.
  // Keep the real Event revision so attendance tokens remain revision-guarded.

  if (!baseTrainerEmployeeId) {
    return {
      ...relationship,
      baseTrainerEmployeeId: "",
      eventCoverageApplied: false,
      eventCoverageDocumentId: documentId,
      eventCoverageRevision: revision,
    };
  }

  let currentId = baseTrainerEmployeeId;
  let currentTrainer = memberForId(trainerPool, currentId, canonicalEmployeeId, relationship.context?.targetShift);
  let applied = false;
  const usedEventIds = new Set();
  const chain = [];

  for (let depth = 0; depth < MAX_EVENT_COVERAGE_CHAIN; depth += 1) {
    const matches = layers.filter((layer) => layer.displacedTrainerEmployeeId === currentId && !usedEventIds.has(layer.sourceEventId));
    if (matches.length > 1) {
      return {
        ...relationship,
        trainer: null,
        trainerEmployeeId: "",
        status: "TRAINER_REASSIGNMENT_REQUIRED",
        baseTrainerEmployeeId,
        eventCoverageApplied: applied,
        eventCoverageChain: chain,
        eventCoverageDocumentId: documentId,
        eventCoverageRevision: revision,
      };
    }
    const layer = matches[0];
    if (!layer) break;
    usedEventIds.add(layer.sourceEventId);
    applied = true;
    currentId = layer.replacementTrainerEmployeeId;
    currentTrainer = memberForId(trainerPool, currentId, canonicalEmployeeId, relationship.context?.targetShift);
    chain.push(layer);
  }

  // Preserve the fail-closed behavior for legacy conflicting assignments and
  // unexpected new layers; only explicitly superseded layers were filtered.
  if (layers.length > 0 && !applied) {
    return {
      ...relationship,
      trainer: null,
      trainerEmployeeId: "",
      status: "TRAINER_REASSIGNMENT_REQUIRED",
      baseTrainerEmployeeId,
      eventCoverageApplied: false,
      eventCoverageChain: [],
      eventCoverageDocumentId: documentId,
      eventCoverageRevision: revision,
    };
  }

  if (!applied && !baseTrainerStillEligible(relationship, currentTrainer)) {
    return {
      ...relationship,
      trainer: null,
      trainerEmployeeId: "",
      status: "TRAINER_REASSIGNMENT_REQUIRED",
      baseTrainerEmployeeId,
      eventCoverageApplied: false,
      eventCoverageChain: [],
      eventCoverageDocumentId: documentId,
      eventCoverageRevision: revision,
    };
  }

  if (!currentTrainer || !trainerMatchesShift(currentTrainer, relationship.context?.targetShift)) {
    return {
      ...relationship,
      trainer: null,
      trainerEmployeeId: "",
      status: "TRAINER_REASSIGNMENT_REQUIRED",
      baseTrainerEmployeeId,
      eventCoverageApplied: applied,
      eventCoverageChain: chain,
      eventCoverageDocumentId: documentId,
      eventCoverageRevision: revision,
    };
  }

  return {
    ...relationship,
    trainer: currentTrainer,
    trainerEmployeeId: currentId,
    status: applied ? "event_coverage" : relationship.status,
    baseTrainerEmployeeId,
    eventCoverageApplied: applied,
    eventCoverageChain: chain,
    eventCoverageDocumentId: documentId,
    eventCoverageRevision: revision,
  };
}


// Strict, bounded recovery for an active Event whose displaced trainer is no
// longer resolvable in the current roster. A stored layer alone is NOT proof:
// source Event status, revision, exact coverage assignment and dates must agree.
// Fail closed without changing Firestore data on any disagreement.
const ACTIVE_COVERAGE_EVENT_STATUSES = new Set([
  "pending_operation_review", "approved_schedule_pending_update", "pending_line_manager_approval",
  "line_manager_approved", "schedule_updated_pending_line_manager_followup",
  "schedule_updated_pending_operation_closure", "schedule_updated_pending_line_manager_closure",
  "line_manager_followup_completed", "operation_closed", "line_manager_closed",
]);

function verifiedSourceEventForLayer(source, layer, relationship, documentId, canonicalEmployeeId) {
  if (!source || !ACTIVE_COVERAGE_EVENT_STATUSES.has(clean(source.status, 80).toLowerCase())
    || clean(source.scheduleImpactStatus || "active", 40).toLowerCase() === "superseded"
    || Math.max(0, Number(source.revision) || 0) !== layer.sourceEventRevision
    || canonicalId(source.employeeIdNormalized || source.employeeId, canonicalEmployeeId) !== layer.eventEmployeeId
    || layer.eventEmployeeId !== layer.displacedTrainerEmployeeId
    || clean(source.eventType, 80).toLowerCase() !== layer.eventType) return false;
  const date = clean(relationship.context?.date, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Array.isArray(source.affectedDates) || !source.affectedDates.includes(date)
    || normalizeShift(source.shift) !== normalizeShift(relationship.context?.targetShift)) return false;
  const assignments = Array.isArray(source.traineeCoverageAssignments) ? source.traineeCoverageAssignments : [];
  return assignments.filter((assignment) => clean(assignment.coverageDocumentId, 180) === documentId
    && clean(assignment.date, 20) === date
    && clean(assignment.orienteeKey, 1000) === relationship.orienteeKey
    && canonicalId(assignment.traineeEmployeeId, canonicalEmployeeId) === canonicalId(relationship.traineeEmployeeId, canonicalEmployeeId)
    && canonicalId(assignment.displacedTrainerEmployeeId, canonicalEmployeeId) === layer.displacedTrainerEmployeeId
    && canonicalId(assignment.replacementTrainerEmployeeId, canonicalEmployeeId) === layer.replacementTrainerEmployeeId).length === 1;
}

function resolveSourceVerifiedOrphanCoverage({ relationship, state, trainerPool, sourceEventsById, canonicalEmployeeId }) {
  const unresolved = resolveEventCoverageRelationship({ relationship, state, trainerPool, canonicalEmployeeId });
  if (!relationship || relationship.trainerEmployeeId || relationship.manual
    || relationship.selfAttendanceAllowed || relationship.attendanceExpected === false) return unresolved;
  const date = clean(relationship.context?.date, 20);
  if (!state || state.date !== date || state.orienteeKey !== relationship.orienteeKey
    || !canonicalId(relationship.traineeEmployeeId, canonicalEmployeeId)
    || canonicalId(state.traineeEmployeeId, canonicalEmployeeId) !== canonicalId(relationship.traineeEmployeeId, canonicalEmployeeId)
    || normalizeShift(state.targetShift) !== normalizeShift(relationship.context?.targetShift)
    || normalizeArea(state.targetArea) !== normalizeArea(relationship.context?.targetArea)) return unresolved;
  const layers = activeLayers(state, canonicalEmployeeId);
  if (!Array.isArray(state.layers) || !layers.length || layers.length !== state.layers.length
    || layers.length > MAX_EVENT_COVERAGE_CHAIN || !sourceEventsById) return unresolved;
  const replacementIds = new Set(layers.map((layer) => layer.replacementTrainerEmployeeId));
  const roots = layers.filter((layer) => !replacementIds.has(layer.displacedTrainerEmployeeId));
  if (roots.length !== 1 || new Set(layers.map((layer) => layer.sourceEventId)).size !== layers.length) return unresolved;
  const ordered = [];
  const used = new Set();
  let currentId = roots[0].displacedTrainerEmployeeId;
  for (let i = 0; i < layers.length; i += 1) {
    const options = layers.filter((layer) => layer.displacedTrainerEmployeeId === currentId && !used.has(layer.sourceEventId));
    if (options.length !== 1) return unresolved;
    const layer = options[0];
    if (normalizeShift(layer.targetShift) !== normalizeShift(relationship.context?.targetShift)
      || normalizeArea(layer.targetArea) !== normalizeArea(relationship.context?.targetArea)
      || !verifiedSourceEventForLayer(sourceEventsById.get(layer.sourceEventId), layer, relationship,
        coverageDocumentId(date, relationship.orienteeKey), canonicalEmployeeId)) return unresolved;
    ordered.push(layer);
    used.add(layer.sourceEventId);
    currentId = layer.replacementTrainerEmployeeId;
  }
  if (used.size !== layers.length) return unresolved;
  // An Event may outlive the displaced employee's duty, not its replacement.
  const replacement = memberForId(trainerPool, currentId, canonicalEmployeeId, relationship.context?.targetShift);
  if (!replacement) return unresolved;
  const recovered = resolveEventCoverageRelationship({
    relationship: { ...relationship, trainerEmployeeId: roots[0].displacedTrainerEmployeeId },
    state, trainerPool, canonicalEmployeeId,
  });
  if (!recovered?.eventCoverageApplied || recovered.trainerEmployeeId !== currentId
    || (recovered.eventCoverageChain || []).length !== layers.length) return unresolved;
  return { ...recovered, eventCoverageSourceVerified: true };
}

function candidateRows({ relationship, trainerPool, canonicalEmployeeId, excludedEmployeeId = "" }) {
  const excluded = canonicalId(excludedEmployeeId, canonicalEmployeeId);
  const traineeId = canonicalId(relationship?.traineeEmployeeId, canonicalEmployeeId);
  const targetShift = normalizeShift(relationship?.context?.targetShift);
  const targetArea = normalizeArea(relationship?.context?.targetArea);
  const rows = [];
  const seen = new Set();

  for (const member of trainerPool || []) {
    const employeeId = trainerIdentity(member, canonicalEmployeeId);
    if (!employeeId || employeeId === excluded || employeeId === traineeId || seen.has(employeeId)) continue;
    if (!trainerMatchesShift(member, targetShift)) continue;
    seen.add(employeeId);
    const memberArea = normalizeArea(member?.rosterType || member?.category || member?.area);
    const exact = orienteeMatchesTrainer(member, relationship.entry, targetArea, targetShift);
    const sameArea = !!targetArea && memberArea === targetArea;
    rows.push({
      employeeId,
      employeeName: trainerName(member) || employeeId,
      shiftCode: clean(member?.shiftCode, 80).toUpperCase(),
      area: memberArea,
      recommended: exact,
      sameArea,
      rank: exact ? 0 : sameArea ? 1 : 2,
    });
  }

  return rows.sort((left, right) => left.rank - right.rank
    || left.employeeName.localeCompare(right.employeeName, "en")
    || left.employeeId.localeCompare(right.employeeId, "en"));
}

function coverageItemKey(relationship) {
  return crypto.createHash("sha256").update([
    clean(relationship?.context?.date, 20),
    clean(relationship?.orienteeKey, 1000),
    canonicalId(relationship?.traineeEmployeeId),
  ].join("|"), "utf8").digest("hex").slice(0, 32);
}

function buildCoverageLayer({ eventId, eventRevision, event, relationship, replacementTrainer, canonicalEmployeeId }) {
  return {
    sourceEventId: clean(eventId, 180),
    sourceEventRevision: Math.max(1, Number(eventRevision) || 1),
    ...(educatorSupersededCoverageEventIds(relationship?.manual)?.size && Number.isSafeInteger(relationship.authorityRevision)
      && relationship.authorityRevision > 0 ? { educatorAssignmentRevision: relationship.authorityRevision } : {}),
    displacedTrainerEmployeeId: canonicalId(relationship?.trainerEmployeeId, canonicalEmployeeId),
    replacementTrainerEmployeeId: trainerIdentity(replacementTrainer, canonicalEmployeeId),
    replacementTrainerName: trainerName(replacementTrainer),
    replacementTrainerShiftCode: clean(replacementTrainer?.shiftCode, 80).toUpperCase(),
    replacementTrainerArea: normalizeArea(replacementTrainer?.rosterType || replacementTrainer?.category || replacementTrainer?.area),
    eventEmployeeId: canonicalId(event?.employeeIdNormalized || event?.employeeId, canonicalEmployeeId),
    eventType: clean(event?.eventType, 80).toLowerCase(),
    targetShift: normalizeShift(relationship?.context?.targetShift),
    targetArea: normalizeArea(relationship?.context?.targetArea),
  };
}

function nextCoverageState({ existingState, date, relationship, eventId, layer, removeOnly = false, actor, serverTimestamp }) {
  const existingLayers = Array.isArray(existingState?.layers) ? existingState.layers : [];
  const withoutEvent = existingLayers.filter((item) => clean(item?.sourceEventId, 180) !== clean(eventId, 180));
  const layers = removeOnly || !layer ? withoutEvent : [...withoutEvent, layer];
  if (!layers.length) return null;
  return {
    schemaVersion: TRAINEE_EVENT_COVERAGE_SCHEMA_VERSION,
    date: clean(date, 20),
    orienteeKey: clean(relationship?.orienteeKey, 1000),
    traineeEmployeeId: clean(relationship?.traineeEmployeeId, 120),
    traineeName: clean(relationship?.entry?.employeeName || relationship?.entry?.orienteeName || relationship?.entry?.traineeName, 250),
    targetArea: normalizeArea(relationship?.context?.targetArea),
    targetShift: normalizeShift(relationship?.context?.targetShift),
    revision: Math.max(0, Number(existingState?.revision) || 0) + 1,
    layers,
    ...((educatorSupersededCoverageEventIds(relationship?.manual)?.size
      && typeof relationship.assignmentDocumentId === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(relationship.assignmentDocumentId))
      ? { educatorPriorityAssignmentId: relationship.assignmentDocumentId }
      : typeof existingState?.educatorPriorityAssignmentId === "string"
        && /^[A-Za-z0-9_-]{1,180}$/.test(existingState.educatorPriorityAssignmentId)
        ? { educatorPriorityAssignmentId: existingState.educatorPriorityAssignmentId } : {}),
    updatedBy: clean(actor?.employeeId, 120),
    updatedByName: clean(actor?.name, 250),
    updatedAt: serverTimestamp,
  };
}

module.exports = {
  COVERAGE_REQUIRED_EVENT_TYPES,
  MAX_EVENT_COVERAGE_CHAIN,
  TRAINEE_EVENT_COVERAGE_COLLECTION,
  TRAINEE_EVENT_COVERAGE_SCHEMA_VERSION,
  activeLayers,
  buildCoverageLayer,
  candidateRows,
  coverageDocumentId,
  coverageItemKey,
  eventNeedsTraineeCoverage,
  educatorSupersededCoverageEventIds,
  nextCoverageState,
  resolveEventCoverageRelationship,
  resolveSourceVerifiedOrphanCoverage,
  trainerIdentity,
  trainerName,
};
