"use strict";

const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { classifyScheduleCode, normalizeScheduleCode } = require("./shared/domain/scheduleCodes");
const {
  availabilityContextIdsForValidation,
  coverageDocumentIdsForValidation,
} = require("./swapDerivedScheduleSync");

const SWAP_WORKFLOW_VERSION = 4;
const SWAP_AUTO_APPROVAL_CONFIG_VERSION = 2;
const VALIDATION_RADIUS_DAYS = 6;
const SUPERVISOR_SHIFT_CODES = new Set(["NS", "PN", "AN", "GNS", "DS", "AD", "PD", "GDS"]);

const DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS = Object.freeze({
  configVersion: SWAP_AUTO_APPROVAL_CONFIG_VERSION,
  autoApprovalEnabled: false,
  smartSwapsOnly: true,
  allowSameDaySwap: false,
  minimumLeadHours: 12,
  closeAtShiftStart: true,
  minConsecutiveWorkDays: 2,
  maxConsecutiveWorkDays: 4,
  minConsecutiveRestDays: 2,
  maxConsecutiveRestDays: 5,
  requirePersonnelFileCompliance: true,
});

const PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS = Object.freeze({
  bls_certificate: true,
  acls_certificate: true,
  pals_certificate: true,
  nrp_certificate: true,
  scfhs_license: true,
  medical_malpractice_insurance: true,
  fire_response_certificate: true,
  disaster_management_certificate: true,
  basic_infection_control_skills_license_bicsl: true,
  cyber_security_certificate: false,
  isbar_certificate: false,
  basic_radiation_safety_certificate: false,
  bg_machine_certificate: false,
  kfmc_id: false,
});

function toBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function boundedInteger(value, fallback, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(Math.trunc(number), minimum), maximum);
}

function normalizeSwapAutoApprovalSettings(raw = {}) {
  const configVersion = boundedInteger(raw.configVersion, 0, 0, 999);
  return {
    configVersion: SWAP_AUTO_APPROVAL_CONFIG_VERSION,
    autoApprovalEnabled: configVersion === SWAP_AUTO_APPROVAL_CONFIG_VERSION && raw.autoApprovalEnabled === true,
    smartSwapsOnly: true,
    allowSameDaySwap: false,
    minimumLeadHours: 12,
    closeAtShiftStart: true,
    minConsecutiveWorkDays: boundedInteger(raw.minConsecutiveWorkDays, DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS.minConsecutiveWorkDays, 1, 7),
    maxConsecutiveWorkDays: boundedInteger(raw.maxConsecutiveWorkDays, DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS.maxConsecutiveWorkDays, 1, 14),
    minConsecutiveRestDays: boundedInteger(raw.minConsecutiveRestDays, DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS.minConsecutiveRestDays, 1, 7),
    maxConsecutiveRestDays: boundedInteger(raw.maxConsecutiveRestDays, DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS.maxConsecutiveRestDays, 1, 14),
    requirePersonnelFileCompliance: toBoolean(
      raw.requirePersonnelFileCompliance,
      DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS.requirePersonnelFileCompliance
    ),
  };
}

function canonicalSwapEmployeeId(value) {
  const id = canonicalEmployeeId(value);
  return String(id || "").trim();
}

function isIsoDate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

function addDaysIso(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function validationDates(dates) {
  const set = new Set();
  dates.filter(isIsoDate).forEach((date) => {
    for (let offset = -VALIDATION_RADIUS_DAYS; offset <= VALIDATION_RADIUS_DAYS; offset += 1) {
      set.add(addDaysIso(date, offset));
    }
  });
  return Array.from(set).sort();
}

function shiftCode(shift) {
  return normalizeScheduleCode(shift?.codeKey || shift?.code || "");
}

function shiftAnalysis(shift, rosterData = {}) {
  return classifyScheduleCode(shiftCode(shift), {
    rosterType: shift?.sourceRosterType || shift?.rosterType || rosterData.rosterType || "",
    sourceRosterType: shift?.sourceRosterType || rosterData.rosterType || "",
    sourceSheetName: shift?.sourceSheetName || "",
    sourceShift: shift?.sourceShift || "",
  });
}

function isWorkingShift(shift, rosterData = {}) {
  const analysis = shiftAnalysis(shift, rosterData);
  return Boolean(analysis.isWorking && !analysis.isOff && !analysis.isLeave && !analysis.isOutOfService);
}

function isLetterShiftCode(value) {
  return /^[A-Z]/.test(normalizeScheduleCode(value));
}

function isSupervisorShiftCode(value) {
  return SUPERVISOR_SHIFT_CODES.has(normalizeScheduleCode(value));
}

function rosterDocuments(snapshot) {
  return (snapshot?.docs || []).map((docSnap) => ({
    id: docSnap.id,
    ref: docSnap.ref,
    data: docSnap.data() || {},
  }));
}

function findRosterDocument(documents, date) {
  return documents.find((item) => Boolean(item.data?.shifts?.[date])) || null;
}

function rosterHasSupervisorShift(documents) {
  return documents.some((item) => Object.values(item.data?.shifts || {}).some((shift) => isSupervisorShiftCode(shiftCode(shift))));
}

function buildDailyWorkMap(documents, dates) {
  const result = new Map();
  dates.forEach((date) => {
    const rosterDoc = findRosterDocument(documents, date);
    if (!rosterDoc) return;
    const shift = rosterDoc.data?.shifts?.[date] || null;
    result.set(date, {
      date,
      isWorking: Boolean(shift && isWorkingShift(shift, rosterDoc.data || {})),
      shift,
      rosterDoc,
    });
  });
  return result;
}

function simulatedWorking(map, date, onDate, offDate) {
  if (onDate === offDate) return Boolean(map.get(date)?.isWorking);
  if (date === onDate) return true;
  if (date === offDate) return false;
  return Boolean(map.get(date)?.isWorking);
}

function runLengthAt(flags, date) {
  const index = flags.findIndex((row) => row.date === date);
  if (index < 0) return { isWorking: false, length: 0 };
  const target = flags[index].isWorking;
  let start = index;
  let end = index;
  while (start > 0 && flags[start - 1].isWorking === target) start -= 1;
  while (end < flags.length - 1 && flags[end + 1].isWorking === target) end += 1;
  return { isWorking: target, length: end - start + 1 };
}

function validRun(run, settings) {
  if (!run.length) return false;
  if (run.isWorking) {
    return run.length >= settings.minConsecutiveWorkDays && run.length <= settings.maxConsecutiveWorkDays;
  }
  return run.length >= settings.minConsecutiveRestDays && run.length <= settings.maxConsecutiveRestDays;
}

function employeePassesWorkRestRules(map, dates, onDate, offDate, settings) {
  if (!map || !onDate || !offDate) return false;
  if (onDate === offDate) return true;
  const flags = dates
    .filter((date) => map.has(date) || date === onDate || date === offDate)
    .map((date) => ({ date, isWorking: simulatedWorking(map, date, onDate, offDate) }));
  const touchedDates = Array.from(new Set([
    onDate,
    offDate,
    addDaysIso(onDate, -1),
    addDaysIso(onDate, 1),
    addDaysIso(offDate, -1),
    addDaysIso(offDate, 1),
  ]));
  return touchedDates.every((date) => {
    if (!flags.some((row) => row.date === date)) return true;
    return validRun(runLengthAt(flags, date), settings);
  });
}

function normalizeTimeKey(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return "";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function shiftStartTime(shift, rosterData = {}) {
  const explicit = normalizeTimeKey(shift?.startTime || shift?.start || shift?.startsAt || rosterData?.startTime);
  if (explicit) return explicit;
  const analysis = shiftAnalysis(shift, rosterData);
  if (!analysis.isWorking) return "";
  if (analysis.shift === "night") return "19:00";
  if (analysis.durationHours === 6) return "10:00";
  return "07:00";
}

function shiftStartDate(date, shift, rosterData = {}) {
  if (!isIsoDate(date)) return null;
  const time = shiftStartTime(shift, rosterData);
  if (!time) return null;
  const parsed = new Date(`${date}T${time}:00+03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function earliestDate(values) {
  const valid = values.filter((value) => value instanceof Date && !Number.isNaN(value.getTime()));
  if (!valid.length) return null;
  return new Date(Math.min(...valid.map((value) => value.getTime())));
}

function hoursUntilDate(target, now = new Date()) {
  if (!(target instanceof Date) || Number.isNaN(target.getTime())) return Number.NEGATIVE_INFINITY;
  return (target.getTime() - now.getTime()) / (60 * 60 * 1000);
}

function hoursUntilRiyadhDateStart(date, now = new Date()) {
  if (!isIsoDate(date)) return Number.NEGATIVE_INFINITY;
  return hoursUntilDate(new Date(`${date}T00:00:00+03:00`), now);
}

function normalizePersonnelStatus(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "unknown";
  if (raw.includes("book")) return "booked";
  if (raw.includes("nearly") || raw.includes("soon") || raw.includes("expiring")) return "nearly_expired";
  if (raw.includes("expir")) return "expired";
  if (raw.includes("miss")) return "missing";
  if (raw.includes("active") || raw.includes("valid")) return "active";
  return raw.replace(/[^a-z0-9]+/g, "_");
}

function normalizePersonnelKey(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const aliases = {
    bls: "bls_certificate",
    acls: "acls_certificate",
    pals: "pals_certificate",
    nrp: "nrp_certificate",
    scfhs: "scfhs_license",
    medical_malpractice: "medical_malpractice_insurance",
    fire_response: "fire_response_certificate",
    disaster_management: "disaster_management_certificate",
    basic_infection_control_skills_license: "basic_infection_control_skills_license_bicsl",
    bicsl: "basic_infection_control_skills_license_bicsl",
    cyber_security: "cyber_security_certificate",
    isbar: "isbar_certificate",
    basic_radiation_safety: "basic_radiation_safety_certificate",
    bg_machine: "bg_machine_certificate",
  };
  return aliases[raw] || raw;
}

function normalizePersonnelSettings(raw = {}) {
  const blockingCertificateKeys = {
    ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
    ...(raw.blockingCertificateKeys || {}),
  };
  return {
    enabled: toBoolean(raw.enabled, false),
    enforcement: {
      enabled: toBoolean(raw?.enforcement?.enabled, false),
      blockSwap: toBoolean(raw?.enforcement?.blockSwap, false),
    },
    rules: {
      expiredBlocks: toBoolean(raw?.rules?.expiredBlocks, true),
      missingRequiredBlocks: toBoolean(raw?.rules?.missingRequiredBlocks, true),
      nearlyExpiredBlocks: toBoolean(raw?.rules?.nearlyExpiredBlocks, false),
      bookedDoesNotBlock: toBoolean(raw?.rules?.bookedDoesNotBlock, true),
    },
    blockingCertificateKeys,
  };
}

function personnelFileAllowsSwap(file, rawSettings) {
  const settings = normalizePersonnelSettings(rawSettings);
  if (!settings.enabled || !settings.enforcement.enabled || !settings.enforcement.blockSwap) {
    return { allowed: true, reasons: [] };
  }
  if (!file) return { allowed: true, reasons: [] };
  const reasons = [];
  const items = Array.isArray(file.items) ? file.items : [];
  items.forEach((item) => {
    if (item?.waived) return;
    const key = normalizePersonnelKey(item?.certificateKey || item?.certificate || item?.certificateName || item?.displayName);
    if (!key || settings.blockingCertificateKeys[key] !== true) return;
    if (item?.blocksSwap === false) return;
    const status = normalizePersonnelStatus(item?.status || item?.employeeVisibleStatus);
    const hasBooking = Boolean(item?.bookingDate);
    if (settings.rules.bookedDoesNotBlock && hasBooking) return;
    if (settings.rules.expiredBlocks && status === "expired") reasons.push(`personnel_expired:${key}`);
    if (settings.rules.missingRequiredBlocks && status === "missing") reasons.push(`personnel_missing:${key}`);
    if (settings.rules.nearlyExpiredBlocks && status === "nearly_expired") reasons.push(`personnel_expiring:${key}`);
  });
  return { allowed: reasons.length === 0, reasons: Array.from(new Set(reasons)) };
}

function compactShiftSnapshot(rosterDoc, date) {
  const shift = rosterDoc?.data?.shifts?.[date] || null;
  return {
    rosterDocumentId: String(rosterDoc?.id || ""),
    date,
    codeKey: shiftCode(shift),
    rosterType: String(shift?.rosterType || rosterDoc?.data?.rosterType || ""),
    period: Number(shift?.period ?? rosterDoc?.data?.period ?? 0) || 0,
    year: Number(shift?.year ?? rosterDoc?.data?.year ?? 0) || 0,
  };
}

function shiftSnapshotMatches(expected, current) {
  if (!expected || !expected.codeKey) return true;
  if (normalizeScheduleCode(expected.codeKey) !== normalizeScheduleCode(current.codeKey)) return false;
  if (expected.date && expected.date !== current.date) return false;
  if (expected.rosterDocumentId && expected.rosterDocumentId !== current.rosterDocumentId) return false;
  return true;
}

async function findEmployeeInTransaction(tx, db, employeeId) {
  const canonicalId = canonicalSwapEmployeeId(employeeId);
  if (!canonicalId) return null;
  const directRef = db.collection("employees").doc(canonicalId);
  const direct = await tx.get(directRef);
  if (direct.exists) return { id: direct.id, ref: direct.ref, data: direct.data() || {} };
  const normalizedQuery = db.collection("employees").where("employeeIdNormalized", "==", canonicalId).limit(2);
  const normalized = await tx.get(normalizedQuery);
  if (!normalized.empty) {
    const docSnap = normalized.docs[0];
    return { id: docSnap.id, ref: docSnap.ref, data: docSnap.data() || {} };
  }
  const rawQuery = db.collection("employees").where("employeeId", "==", String(employeeId || "").trim()).limit(2);
  const raw = await tx.get(rawQuery);
  if (!raw.empty) {
    const docSnap = raw.docs[0];
    return { id: docSnap.id, ref: docSnap.ref, data: docSnap.data() || {} };
  }
  return null;
}

async function loadSwapValidationContext({ tx, db, swap, now = new Date() }) {
  const fromUserId = canonicalSwapEmployeeId(swap.fromUserId);
  const toUserId = canonicalSwapEmployeeId(swap.toUserId);
  const fromDate = String(swap.yourShiftDate || "").trim();
  const toDate = String(swap.colleagueShiftDate || "").trim();
  const datesValid = isIsoDate(fromDate) && isIsoDate(toDate);

  const settingsRef = db.collection("systemSettings").doc("swapAutoApproval");
  const personnelSettingsRef = db.collection("settings").doc("personnelFile");
  const [settingsSnap, personnelSettingsSnap] = await Promise.all([
    tx.get(settingsRef),
    tx.get(personnelSettingsRef),
  ]);
  const settings = normalizeSwapAutoApprovalSettings(settingsSnap.exists ? settingsSnap.data() || {} : {});
  const personnelSettings = personnelSettingsSnap.exists ? personnelSettingsSnap.data() || {} : {};

  const fromRosterQuery = db.collection("employeeRosters").where("employeeIdNormalized", "==", fromUserId).limit(80);
  const toRosterQuery = db.collection("employeeRosters").where("employeeIdNormalized", "==", toUserId).limit(80);
  const [fromRows, toRows, fromEmployee, toEmployee, fromPersonnelSnap, toPersonnelSnap] = await Promise.all([
    tx.get(fromRosterQuery),
    tx.get(toRosterQuery),
    findEmployeeInTransaction(tx, db, fromUserId),
    findEmployeeInTransaction(tx, db, toUserId),
    tx.get(db.collection("personnelFiles").doc(fromUserId)),
    tx.get(db.collection("personnelFiles").doc(toUserId)),
  ]);

  const fromRosterDocs = rosterDocuments(fromRows);
  const toRosterDocs = rosterDocuments(toRows);
  const fromRosterDoc = datesValid ? findRosterDocument(fromRosterDocs, fromDate) : null;
  const fromRosterDocOnOtherDate = datesValid ? findRosterDocument(fromRosterDocs, toDate) : null;
  const toRosterDocOnOtherDate = datesValid ? findRosterDocument(toRosterDocs, fromDate) : null;
  const toRosterDoc = datesValid ? findRosterDocument(toRosterDocs, toDate) : null;
  const fromShift = fromRosterDoc?.data?.shifts?.[fromDate] || null;
  const fromShiftOnOtherDate = fromRosterDocOnOtherDate?.data?.shifts?.[toDate] || null;
  const toShiftOnOtherDate = toRosterDocOnOtherDate?.data?.shifts?.[fromDate] || null;
  const toShift = toRosterDoc?.data?.shifts?.[toDate] || null;
  const coverageIds = datesValid ? coverageDocumentIdsForValidation({
    fromDate,
    toDate,
    fromRosterDoc,
    fromRosterDocOnOtherDate,
    toRosterDocOnOtherDate,
    toRosterDoc,
  }) : [];
  const coverageRefs = coverageIds.map((id) => db.collection("rosterDailyCoverage").doc(id));
  const coverageSnaps = coverageRefs.length ? await tx.getAll(...coverageRefs) : [];
  const coverageDocuments = coverageSnaps.map((docSnap, index) => ({
    id: coverageIds[index],
    ref: coverageRefs[index],
    exists: docSnap.exists,
    data: docSnap.exists ? docSnap.data() || {} : {},
  }));
  const coverageDocumentsPresent = coverageIds.length > 0
    && coverageDocuments.length === coverageIds.length
    && coverageDocuments.every((item) => item.exists);
  const availabilityContextIds = datesValid ? availabilityContextIdsForValidation({
    fromDate,
    toDate,
    fromRosterDocs,
    toRosterDocs,
  }) : [];
  const availabilityContextRefs = availabilityContextIds.map((id) => db.collection("swapAvailabilityIndex").doc(id));
  const availabilityContextSnaps = availabilityContextRefs.length ? await tx.getAll(...availabilityContextRefs) : [];
  const availabilityContextDocuments = availabilityContextSnaps.map((docSnap, index) => ({
    id: availabilityContextIds[index],
    ref: availabilityContextRefs[index],
    exists: docSnap.exists,
    data: docSnap.exists ? docSnap.data() || {} : {},
  }));
  const availabilityContextDocumentsPresent = availabilityContextIds.length > 0
    && availabilityContextDocuments.length === availabilityContextIds.length
    && availabilityContextDocuments.every((item) => item.exists);
  const requestMode = String(swap.requestMode || "manual").trim().toLowerCase() === "smart" ? "smart" : "manual";
  const fromShiftAnalysisForValidation = shiftAnalysis(fromShift, fromRosterDoc?.data || {});
  const toShiftAnalysisForValidation = shiftAnalysis(toShift, toRosterDoc?.data || {});
  const smartShiftGroupMatch = requestMode !== "smart" || Boolean(
    fromShiftAnalysisForValidation.shift
    && toShiftAnalysisForValidation.shift
    && fromShiftAnalysisForValidation.shift === toShiftAnalysisForValidation.shift
  );
  const toShiftAnalysisForIndex = toShiftAnalysisForValidation;
  const toRosterTypeForIndex = String(toRosterDoc?.data?.rosterType || "").trim().toLowerCase();
  const smartCandidateIndexId = requestMode === "smart" && toShiftAnalysisForIndex.shift && toRosterTypeForIndex
    ? `${toDate}_${toRosterTypeForIndex}_${toShiftAnalysisForIndex.shift}`
    : "";
  const smartCandidateRef = smartCandidateIndexId ? db.collection("swapAvailabilityIndex").doc(smartCandidateIndexId) : null;
  const smartCandidateSnap = smartCandidateRef ? await tx.get(smartCandidateRef) : null;
  const smartCandidates = smartCandidateSnap?.exists && Array.isArray(smartCandidateSnap.data()?.candidates)
    ? smartCandidateSnap.data().candidates
    : [];
  const smartSuggestionVerified = requestMode !== "smart" || smartCandidates.some((candidate) => (
    canonicalSwapEmployeeId(candidate?.employeeIdNormalized || candidate?.employeeId) === toUserId
  ));
  const currentSnapshot = {
    // Compatibility aliases retained for existing swap readers.
    from: compactShiftSnapshot(fromRosterDoc, fromDate),
    to: compactShiftSnapshot(toRosterDoc, toDate),
    requesterOnReceiverDate: compactShiftSnapshot(fromRosterDocOnOtherDate, toDate),
    receiverOnRequesterDate: compactShiftSnapshot(toRosterDocOnOtherDate, fromDate),
  };
  const expectedSnapshot = swap.shiftSnapshot || {};
  const snapshotMatches = shiftSnapshotMatches(expectedSnapshot.from, currentSnapshot.from)
    && shiftSnapshotMatches(expectedSnapshot.to, currentSnapshot.to)
    && shiftSnapshotMatches(expectedSnapshot.requesterOnReceiverDate, currentSnapshot.requesterOnReceiverDate)
    && shiftSnapshotMatches(expectedSnapshot.receiverOnRequesterDate, currentSnapshot.receiverOnRequesterDate);

  const dates = datesValid ? validationDates([fromDate, toDate]) : [];
  const fromMap = buildDailyWorkMap(fromRosterDocs, dates);
  const toMap = buildDailyWorkMap(toRosterDocs, dates);
  const sameDate = datesValid && fromDate === toDate;
  const fromWorkingOnOwnDate = Boolean(fromShift && isWorkingShift(fromShift, fromRosterDoc?.data || {}));
  const toWorkingOnOwnDate = Boolean(toShift && isWorkingShift(toShift, toRosterDoc?.data || {}));
  const fromFreeOnOtherDate = sameDate ? true : !Boolean(fromMap.get(toDate)?.isWorking);
  const toFreeOnOtherDate = sameDate ? true : !Boolean(toMap.get(fromDate)?.isWorking);
  const fromCode = shiftCode(fromShift);
  const toCode = shiftCode(toShift);
  const supervisorValid = !(
    (isSupervisorShiftCode(fromCode) && !rosterHasSupervisorShift(toRosterDocs))
    || (isSupervisorShiftCode(toCode) && !rosterHasSupervisorShift(fromRosterDocs))
  );
  const workRestValid = datesValid
    && employeePassesWorkRestRules(fromMap, dates, toDate, fromDate, settings)
    && employeePassesWorkRestRules(toMap, dates, fromDate, toDate, settings);
  const today = todayIsoRiyadh(now);
  const fromShiftStart = datesValid ? shiftStartDate(fromDate, fromShift, fromRosterDoc?.data || {}) : null;
  const toShiftStart = datesValid ? shiftStartDate(toDate, toShift, toRosterDoc?.data || {}) : null;
  const earliestShiftStart = earliestDate([fromShiftStart, toShiftStart]);
  const datesNotPast = datesValid
    && fromDate >= today
    && toDate >= today
    && Boolean(earliestShiftStart)
    && earliestShiftStart.getTime() > now.getTime();
  const leadTimeValid = datesValid
    && hoursUntilDate(earliestShiftStart, now) > settings.minimumLeadHours;
  const fromAccess = fromEmployee ? evaluateEmployeeAccess(fromEmployee.data || {}, today) : { allowed: false };
  const toAccess = toEmployee ? evaluateEmployeeAccess(toEmployee.data || {}, today) : { allowed: false };
  const fromPersonnel = personnelFileAllowsSwap(fromPersonnelSnap.exists ? fromPersonnelSnap.data() || {} : null, personnelSettings);
  const toPersonnel = personnelFileAllowsSwap(toPersonnelSnap.exists ? toPersonnelSnap.data() || {} : null, personnelSettings);
  const personnelValid = !settings.requirePersonnelFileCompliance || (fromPersonnel.allowed && toPersonnel.allowed);

  const checks = {
    participantsDifferent: Boolean(fromUserId && toUserId && fromUserId !== toUserId),
    datesValid,
    sameDayAllowed: !sameDate || settings.allowSameDaySwap,
    datesNotPast,
    leadTimeValid,
    requesterActive: Boolean(fromAccess.allowed),
    receiverActive: Boolean(toAccess.allowed),
    requesterShiftExists: Boolean(fromShift),
    receiverShiftExists: Boolean(toShift),
    requesterOtherDateAssignmentExists: Boolean(fromShiftOnOtherDate),
    receiverOtherDateAssignmentExists: Boolean(toShiftOnOtherDate),
    requesterShiftWorking: fromWorkingOnOwnDate,
    receiverShiftWorking: toWorkingOnOwnDate,
    letterShiftCodes: isLetterShiftCode(fromCode) && isLetterShiftCode(toCode),
    smartShiftGroupMatch,
    requesterFreeOnReceiverDate: fromFreeOnOtherDate,
    receiverFreeOnRequesterDate: toFreeOnOtherDate,
    snapshotMatches,
    supervisorEligibilityValid: supervisorValid,
    personnelFileValid: personnelValid,
    workRestPatternValid: workRestValid,
    coverageDocumentsPresent,
    availabilityContextDocumentsPresent,
    smartSuggestionVerified,
  };

  const reasonByCheck = {
    participantsDifferent: "same_employee",
    datesValid: "invalid_date",
    sameDayAllowed: "same_day_not_allowed",
    datesNotPast: "past_shift_date",
    leadTimeValid: "minimum_lead_time_not_met",
    requesterActive: "requester_inactive",
    receiverActive: "receiver_inactive",
    requesterShiftExists: "requester_shift_missing",
    receiverShiftExists: "receiver_shift_missing",
    requesterOtherDateAssignmentExists: "requester_other_date_assignment_missing",
    receiverOtherDateAssignmentExists: "receiver_other_date_assignment_missing",
    requesterShiftWorking: "requester_shift_not_working",
    receiverShiftWorking: "receiver_shift_not_working",
    letterShiftCodes: "unsupported_shift_code",
    smartShiftGroupMatch: "smart_shift_group_mismatch",
    requesterFreeOnReceiverDate: "requester_already_working_receiver_date",
    receiverFreeOnRequesterDate: "receiver_already_working_requester_date",
    snapshotMatches: "schedule_changed_after_request",
    supervisorEligibilityValid: "supervisor_shift_ineligible",
    personnelFileValid: "personnel_file_blocked",
    workRestPatternValid: "work_rest_pattern_invalid",
    coverageDocumentsPresent: "coverage_documents_missing",
    availabilityContextDocumentsPresent: "availability_context_missing",
    smartSuggestionVerified: "smart_candidate_not_verified",
  };
  const reasons = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([key]) => reasonByCheck[key]);
  if (!fromPersonnel.allowed) reasons.push(...fromPersonnel.reasons.map((reason) => `requester_${reason}`));
  if (!toPersonnel.allowed) reasons.push(...toPersonnel.reasons.map((reason) => `receiver_${reason}`));

  const hardCheckNames = [
    "participantsDifferent",
    "datesValid",
    "sameDayAllowed",
    "datesNotPast",
    "requesterActive",
    "receiverActive",
    "requesterShiftExists",
    "receiverShiftExists",
    "requesterOtherDateAssignmentExists",
    "receiverOtherDateAssignmentExists",
    "requesterShiftWorking",
    "receiverShiftWorking",
    "smartShiftGroupMatch",
    "requesterFreeOnReceiverDate",
    "receiverFreeOnRequesterDate",
    "snapshotMatches",
    "supervisorEligibilityValid",
    "personnelFileValid",
  ];

  const hardReasons = hardCheckNames
    .filter((key) => checks[key] !== true)
    .map((key) => reasonByCheck[key])
    .filter(Boolean);

  return {
    settings,
    checks,
    reasons: Array.from(new Set(reasons)),
    hardReasons: Array.from(new Set(hardReasons)),
    hardEligible: hardCheckNames.every((key) => checks[key] === true),
    eligible: Object.values(checks).every(Boolean),
    fromUserId,
    toUserId,
    fromDate,
    toDate,
    fromEmployee,
    toEmployee,
    fromRosterDocs,
    toRosterDocs,
    fromRosterDoc,
    fromRosterDocOnOtherDate,
    toRosterDocOnOtherDate,
    toRosterDoc,
    fromShift,
    fromShiftOnOtherDate,
    toShiftOnOtherDate,
    toShift,
    currentSnapshot,
    coverageDocumentIds: coverageIds,
    coverageDocuments,
    availabilityContextIds,
    availabilityContextDocuments,
    smartCandidateIndexId,
    smartSuggestionVerified,
    fromShiftStart,
    toShiftStart,
    earliestShiftStart,
    autoApprovalCutoffAt: earliestShiftStart
      ? new Date(earliestShiftStart.getTime() - settings.minimumLeadHours * 60 * 60 * 1000)
      : null,
    fromShiftAnalysis: fromShiftAnalysisForValidation,
    toShiftAnalysis: toShiftAnalysisForValidation,
  };
}

function isServerCreatedSmartSwap(swap) {
  const requestMode = String(swap?.requestMode || "").trim().toLowerCase();
  const creationChecks = swap?.autoApprovalEvaluationAtCreation?.checks || {};
  const explicitVerification = swap?.serverValidatedSmartSwap === true;
  const legacyVerification = swap?.serverValidatedSmartSwap == null && (
    (creationChecks.smartSuggestionVerified === true && creationChecks.smartShiftGroupMatch !== false)
    || (!swap?.autoApprovalEvaluationAtCreation && swap?.autoApprovalCandidate === true)
  );

  return Number(swap?.workflowVersion || 0) >= SWAP_WORKFLOW_VERSION
    && requestMode === "smart"
    && Boolean(String(swap?.createdByAuthUid || "").trim())
    && (explicitVerification || legacyVerification);
}

function autoApprovalDecision(swap, validation) {
  const settings = validation.settings;
  const requestMode = String(swap?.requestMode || "manual").trim().toLowerCase() === "smart" ? "smart" : "manual";
  if (!settings.autoApprovalEnabled) return { approve: false, reason: "auto_approval_disabled" };
  if (settings.smartSwapsOnly && requestMode !== "smart") {
    return { approve: false, reason: "manual_swap_requires_operation" };
  }
  if (settings.smartSwapsOnly && !isServerCreatedSmartSwap(swap)) {
    return { approve: false, reason: "smart_swap_not_verified" };
  }
  if (!validation.eligible) return { approve: false, reason: validation.reasons[0] || "validation_failed" };
  return { approve: true, reason: "eligible" };
}

module.exports = {
  DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS,
  SWAP_AUTO_APPROVAL_CONFIG_VERSION,
  SWAP_WORKFLOW_VERSION,
  addDaysIso,
  autoApprovalDecision,
  compactShiftSnapshot,
  employeePassesWorkRestRules,
  earliestDate,
  hoursUntilDate,
  hoursUntilRiyadhDateStart,
  isIsoDate,
  isServerCreatedSmartSwap,
  loadSwapValidationContext,
  normalizeSwapAutoApprovalSettings,
  personnelFileAllowsSwap,
  shiftCode,
  shiftStartDate,
  shiftStartTime,
  validationDates,
};
