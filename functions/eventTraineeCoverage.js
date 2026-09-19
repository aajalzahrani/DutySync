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

function memberForId(pool, employeeId, canonicalEmployeeId) {
  const wanted = canonicalId(employeeId, canonicalEmployeeId);
  if (!wanted) return null;
  return (pool || []).find((member) => trainerIdentity(member, canonicalEmployeeId) === wanted) || null;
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
  const layers = activeLayers(state, canonicalEmployeeId, excludeEventId);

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
  let currentTrainer = memberForId(trainerPool, currentId, canonicalEmployeeId);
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
    currentTrainer = memberForId(trainerPool, currentId, canonicalEmployeeId);
    chain.push(layer);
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
  nextCoverageState,
  resolveEventCoverageRelationship,
  trainerIdentity,
  trainerName,
};
