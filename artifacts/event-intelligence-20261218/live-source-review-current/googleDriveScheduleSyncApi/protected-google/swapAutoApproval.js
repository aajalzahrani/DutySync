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
const SMART_SWAP_EXCLUDED_SHIFT_CODES = new Set(["DS", "NS", "AD", "PD", "AN", "PN", "GNS", "GDS"]);
const SUPERVISOR_SHIFT_CODES = SMART_SWAP_EXCLUDED_SHIFT_CODES;

const DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS = Object.freeze({
  configVersion: SWAP_AUTO_APPROVAL_CONFIG_VERSION,
  autoApprovalEnabled: false,
  smartSwapsOnly: true,
  allowSameDaySwap: false,
  minimumLeadHours: 1,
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
    minimumLeadHours: 1,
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
  return Boolean(analysis.isWorking && analysis.timingPolicy !== "variable" && !analysis.isOff && !analysis.isLeave && !analysis.isOutOfService);
}

function isDaSmartSwapCode(value) {
  return normalizeScheduleCode(value).startsWith("DA");
}

function smartSwapPairScheduleEligible(fromShift, fromRosterData, toShift, toRosterData) {
  const fromCode = shiftCode(fromShift);
  const toCode = shiftCode(toShift);
  const fromAnalysis = shiftAnalysis(fromShift, fromRosterData || {});
  const toAnalysis = shiftAnalysis(toShift, toRosterData || {});
  const codeEligible = (code, analysis) => Boolean(
    analysis.recognized
    && analysis.isWorking
    && !analysis.isOrientee
    && !analysis.isNineDuty
    && analysis.durationHours === 12
    && analysis.classification !== "clinic"
    && (analysis.shift === "day" || analysis.shift === "night")
    && !SMART_SWAP_EXCLUDED_SHIFT_CODES.has(normalizeScheduleCode(code))
  );
  if (!codeEligible(fromCode, fromAnalysis) || !codeEligible(toCode, toAnalysis)) return false;
  return isDaSmartSwapCode(fromCode) === isDaSmartSwapCode(toCode);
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

const WORK_REST_DAY_TYPES = Object.freeze({
  WORK: "WORK",
  OFF: "OFF",
  LEAVE: "LEAVE",
  NEUTRAL: "NEUTRAL",
});

function workRestDayType(shift, rosterData = {}) {
  const code = shiftCode(shift);
  const analysis = shiftAnalysis(shift, rosterData);
  if (analysis.isWorking && !analysis.isLeave && !analysis.isOutOfService) return WORK_REST_DAY_TYPES.WORK;
  // DutySync roster OFF is canonically an empty schedule cell. Explicit OFF is
  // accepted for compatibility, but leave codes must never extend an OFF run.
  if (!code || analysis.classification === "off" || analysis.category === "off") return WORK_REST_DAY_TYPES.OFF;
  if (analysis.isLeave) return WORK_REST_DAY_TYPES.LEAVE;
  return WORK_REST_DAY_TYPES.NEUTRAL;
}

function buildDailyWorkMap(documents, dates) {
  const result = new Map();
  dates.forEach((date) => {
    const rosterDoc = findRosterDocument(documents, date);
    if (!rosterDoc) return;
    const shift = rosterDoc.data?.shifts?.[date] || null;
    const workRestType = workRestDayType(shift, rosterDoc.data || {});
    result.set(date, {
      date,
      isWorking: workRestType === WORK_REST_DAY_TYPES.WORK,
      workRestType,
      shift,
      rosterDoc,
    });
  });
  return result;
}

function mapWorkRestType(row) {
  const explicit = String(row?.workRestType || "").trim().toUpperCase();
  if (Object.values(WORK_REST_DAY_TYPES).includes(explicit)) return explicit;
  // Compatibility for existing synthetic tests/maps that only supplied isWorking.
  if (row?.isWorking === true) return WORK_REST_DAY_TYPES.WORK;
  if (row?.isWorking === false) return WORK_REST_DAY_TYPES.OFF;
  return WORK_REST_DAY_TYPES.NEUTRAL;
}



function simulatedWorkRestType(map, date, onDates, offDates) {
  const on = onDates instanceof Set ? onDates : new Set(onDates || []);
  const off = offDates instanceof Set ? offDates : new Set(offDates || []);
  if (on.has(date)) return WORK_REST_DAY_TYPES.WORK;
  if (off.has(date)) return WORK_REST_DAY_TYPES.OFF;
  return mapWorkRestType(map.get(date));
}





function datesAreConsecutive(previousDate, nextDate) {
  return Boolean(previousDate && nextDate && addDaysIso(previousDate, 1) === nextDate);
}

function buildWorkRestRuns(flags) {
  const sorted = [...flags].sort((a, b) => a.date.localeCompare(b.date));
  const runs = [];
  let current = null;
  sorted.forEach((row) => {
    const type = String(row.type || "").trim().toUpperCase();
    const eligible = type === WORK_REST_DAY_TYPES.WORK || type === WORK_REST_DAY_TYPES.OFF;
    if (!eligible) {
      if (current) runs.push(current);
      current = null;
      return;
    }
    if (!current || current.type !== type || !datesAreConsecutive(current.to, row.date)) {
      if (current) runs.push(current);
      current = { type, from: row.date, to: row.date, length: 1, dates: [row.date] };
      return;
    }
    current.to = row.date;
    current.length += 1;
    current.dates.push(row.date);
  });
  if (current) runs.push(current);
  return runs;
}

function validTypedRun(run, settings) {
  if (!run || !run.length) return false;
  if (run.type === WORK_REST_DAY_TYPES.WORK) {
    return run.length >= settings.minConsecutiveWorkDays && run.length <= settings.maxConsecutiveWorkDays;
  }
  if (run.type === WORK_REST_DAY_TYPES.OFF) {
    return run.length >= settings.minConsecutiveRestDays && run.length <= settings.maxConsecutiveRestDays;
  }
  return true;
}

function runsOverlap(left, right) {
  return Boolean(left && right && left.from <= right.to && right.from <= left.to);
}

function employeePassesWorkRestDeltaRules(map, dates, onDates, offDates, settings) {
  if (!map) return false;
  const on = new Set((onDates || []).filter(Boolean));
  const off = new Set((offDates || []).filter(Boolean));
  if (!on.size || !off.size) return false;
  if (Array.from(on).some((date) => off.has(date))) return false;

  const relevantDates = Array.from(new Set((dates || [])
    .filter((date) => map.has(date) || on.has(date) || off.has(date))))
    .sort();
  const baselineFlags = relevantDates.map((date) => ({ date, type: mapWorkRestType(map.get(date)) }));
  const simulatedFlags = relevantDates.map((date) => ({ date, type: simulatedWorkRestType(map, date, on, off) }));
  const baselineInvalidRuns = buildWorkRestRuns(baselineFlags).filter((run) => !validTypedRun(run, settings));
  const simulatedInvalidRuns = buildWorkRestRuns(simulatedFlags).filter((run) => !validTypedRun(run, settings));

  // Delta contract: a swap is blocked only when it INTRODUCES a new invalid
  // WORK/OFF run. An already-invalid baseline run does not independently block
  // the swap. This prevents legacy/pre-existing roster patterns from creating a
  // false negative while still stopping a compliant run from becoming invalid.
  return simulatedInvalidRuns.every((simulatedRun) => baselineInvalidRuns.some((baselineRun) => (
    baselineRun.type === simulatedRun.type && runsOverlap(baselineRun, simulatedRun)
  )));
}

function employeePassesWorkRestRules(map, dates, onDate, offDate, settings) {
  if (!map || !onDate || !offDate) return false;
  if (onDate === offDate) return true;
  return employeePassesWorkRestDeltaRules(map, dates, [onDate], [offDate], settings);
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
  const owner=shiftAnalysis(shift,rosterData);
  if(owner.timingPolicy==="variable"||owner.timingPolicy==="marker")return "";
  if(owner.timingPolicy==="fixed")return "07:00";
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


function normalizeLinkedLegs(swap) {
  const source = Array.isArray(swap?.linkedLegs) ? swap.linkedLegs : [];
  return source.slice(0, 2).map((leg, index) => ({
    legId: String(leg?.legId || (index === 0 ? "B" : "C")).trim().toUpperCase(),
    toUserId: canonicalSwapEmployeeId(leg?.toUserIdNormalized || leg?.toUserId),
    yourShiftDate: String(leg?.yourShiftDate || "").trim(),
    colleagueShiftDate: String(leg?.colleagueShiftDate || "").trim(),
  }));
}

function employeePassesMultiWorkRestRules(map, dates, onDates, offDates, settings) {
  return employeePassesWorkRestDeltaRules(map, dates, onDates, offDates, settings);
}

function linkedSnapshotMatches(expected, current) {
  if (!expected || !Array.isArray(expected.legs) || !expected.legs.length) return true;
  if (!current || !Array.isArray(current.legs)) return false;
  return expected.legs.every((expectedLeg) => {
    const currentLeg = current.legs.find((leg) => String(leg.legId || "") === String(expectedLeg.legId || ""));
    if (!currentLeg) return false;
    return shiftSnapshotMatches(expectedLeg.from, currentLeg.from)
      && shiftSnapshotMatches(expectedLeg.to, currentLeg.to);
  });
}

async function loadLinkedSwapValidationContext({ tx, db, swap, now = new Date() }) {
  const fromUserId = canonicalSwapEmployeeId(swap.fromUserId);
  const legs = normalizeLinkedLegs(swap);
  const linkedLegCountValid = legs.length === 2 && legs.every((leg) => leg.toUserId);
  const participantIds = [fromUserId, ...legs.map((leg) => leg.toUserId)].filter(Boolean);
  const participantsDifferent = participantIds.length === 3 && new Set(participantIds).size === 3;
  const affectedDates = legs.flatMap((leg) => [leg.yourShiftDate, leg.colleagueShiftDate]).filter(Boolean);
  const datesValid = linkedLegCountValid && affectedDates.length === 4 && affectedDates.every(isIsoDate);
  const requesterDates = legs.map((leg) => leg.yourShiftDate);
  const incomingDates = legs.map((leg) => leg.colleagueShiftDate);
  // A Linked Swap may not mutate the requester's same schedule slot twice.
  const linkedScheduleDistinct = datesValid && new Set([...requesterDates, ...incomingDates]).size === 4;

  const settingsRef = db.collection("systemSettings").doc("swapAutoApproval");
  const personnelSettingsRef = db.collection("settings").doc("personnelFile");
  const [settingsSnap, personnelSettingsSnap] = await Promise.all([
    tx.get(settingsRef),
    tx.get(personnelSettingsRef),
  ]);
  const settings = normalizeSwapAutoApprovalSettings(settingsSnap.exists ? settingsSnap.data() || {} : {});
  const personnelSettings = personnelSettingsSnap.exists ? personnelSettingsSnap.data() || {} : {};

  const uniqueParticipantIds = Array.from(new Set(participantIds));
  const rosterRows = await Promise.all(uniqueParticipantIds.map((employeeId) => (
    tx.get(db.collection("employeeRosters").where("employeeIdNormalized", "==", employeeId).limit(80))
  )));
  const employeeRows = await Promise.all(uniqueParticipantIds.map((employeeId) => findEmployeeInTransaction(tx, db, employeeId)));
  const personnelRows = await Promise.all(uniqueParticipantIds.map((employeeId) => tx.get(db.collection("personnelFiles").doc(employeeId))));

  const participantById = new Map();
  uniqueParticipantIds.forEach((employeeId, index) => {
    participantById.set(employeeId, {
      employeeId,
      employee: employeeRows[index],
      rosterDocs: rosterDocuments(rosterRows[index]),
      personnelSnap: personnelRows[index],
    });
  });

  const allValidationDates = validationDates(affectedDates);
  const today = todayIsoRiyadh(now);
  const pairContexts = legs.map((leg) => {
    const requester = participantById.get(fromUserId) || { rosterDocs: [] };
    const receiver = participantById.get(leg.toUserId) || { rosterDocs: [] };
    const fromRosterDoc = datesValid ? findRosterDocument(requester.rosterDocs, leg.yourShiftDate) : null;
    const fromRosterDocOnOtherDate = datesValid ? findRosterDocument(requester.rosterDocs, leg.colleagueShiftDate) : null;
    const toRosterDocOnOtherDate = datesValid ? findRosterDocument(receiver.rosterDocs, leg.yourShiftDate) : null;
    const toRosterDoc = datesValid ? findRosterDocument(receiver.rosterDocs, leg.colleagueShiftDate) : null;
    const fromShift = fromRosterDoc?.data?.shifts?.[leg.yourShiftDate] || null;
    const fromShiftOnOtherDate = fromRosterDocOnOtherDate?.data?.shifts?.[leg.colleagueShiftDate] || null;
    const toShiftOnOtherDate = toRosterDocOnOtherDate?.data?.shifts?.[leg.yourShiftDate] || null;
    const toShift = toRosterDoc?.data?.shifts?.[leg.colleagueShiftDate] || null;
    const fromShiftAnalysis = shiftAnalysis(fromShift, fromRosterDoc?.data || {});
    const toShiftAnalysis = shiftAnalysis(toShift, toRosterDoc?.data || {});
    const fromMap = buildDailyWorkMap(requester.rosterDocs, allValidationDates);
    const toMap = buildDailyWorkMap(receiver.rosterDocs, allValidationDates);
    return {
      ...leg,
      requester,
      receiver,
      fromRosterDoc,
      fromRosterDocOnOtherDate,
      toRosterDocOnOtherDate,
      toRosterDoc,
      fromShift,
      fromShiftOnOtherDate,
      toShiftOnOtherDate,
      toShift,
      fromShiftAnalysis,
      toShiftAnalysis,
      fromMap,
      toMap,
      currentSnapshot: {
        legId: leg.legId,
        from: compactShiftSnapshot(fromRosterDoc, leg.yourShiftDate),
        to: compactShiftSnapshot(toRosterDoc, leg.colleagueShiftDate),
      },
    };
  });

  const coverageIds = new Set();
  const availabilityContextIds = new Set();
  pairContexts.forEach((leg) => {
    coverageDocumentIdsForValidation({
      fromDate: leg.yourShiftDate,
      toDate: leg.colleagueShiftDate,
      fromRosterDoc: leg.fromRosterDoc,
      fromRosterDocOnOtherDate: leg.fromRosterDocOnOtherDate,
      toRosterDocOnOtherDate: leg.toRosterDocOnOtherDate,
      toRosterDoc: leg.toRosterDoc,
    }).forEach((id) => coverageIds.add(id));
    availabilityContextIdsForValidation({
      fromDate: leg.yourShiftDate,
      toDate: leg.colleagueShiftDate,
      fromRosterDocs: leg.requester.rosterDocs,
      toRosterDocs: leg.receiver.rosterDocs,
    }).forEach((id) => availabilityContextIds.add(id));
  });

  const coverageDocumentIds = Array.from(coverageIds).sort();
  const coverageRefs = coverageDocumentIds.map((id) => db.collection("rosterDailyCoverage").doc(id));
  const coverageSnaps = coverageRefs.length ? await tx.getAll(...coverageRefs) : [];
  const coverageDocuments = coverageSnaps.map((docSnap, index) => ({
    id: coverageDocumentIds[index],
    ref: coverageRefs[index],
    exists: docSnap.exists,
    data: docSnap.exists ? docSnap.data() || {} : {},
  }));
  const coverageDocumentsPresent = coverageDocumentIds.length > 0
    && coverageDocuments.length === coverageDocumentIds.length
    && coverageDocuments.every((item) => item.exists);

  const availabilityIds = Array.from(availabilityContextIds).sort();
  const availabilityRefs = availabilityIds.map((id) => db.collection("swapAvailabilityIndex").doc(id));
  const availabilitySnaps = availabilityRefs.length ? await tx.getAll(...availabilityRefs) : [];
  const availabilityContextDocuments = availabilitySnaps.map((docSnap, index) => ({
    id: availabilityIds[index],
    ref: availabilityRefs[index],
    exists: docSnap.exists,
    data: docSnap.exists ? docSnap.data() || {} : {},
  }));
  const availabilityContextDocumentsPresent = availabilityIds.length > 0
    && availabilityContextDocuments.length === availabilityIds.length
    && availabilityContextDocuments.every((item) => item.exists);

  const smartCandidateDescriptors = pairContexts.map((leg) => {
    const rosterType = String(leg.toRosterDoc?.data?.rosterType || "").trim().toLowerCase();
    const shift = leg.toShiftAnalysis?.shift;
    const id = shift && rosterType ? `${leg.colleagueShiftDate}_${rosterType}_${shift}` : "";
    return { legId: leg.legId, id, toUserId: leg.toUserId };
  });
  const smartCandidateRefs = smartCandidateDescriptors.map((item) => item.id ? db.collection("swapAvailabilityIndex").doc(item.id) : null);
  const smartCandidateSnaps = await Promise.all(smartCandidateRefs.map((ref) => ref ? tx.get(ref) : Promise.resolve(null)));
  const smartSuggestionVerified = smartCandidateDescriptors.every((descriptor, index) => {
    const snap = smartCandidateSnaps[index];
    if (!descriptor.id || !snap?.exists) return false;
    const candidates = Array.isArray(snap.data()?.candidates) ? snap.data().candidates : [];
    return candidates.some((candidate) => canonicalSwapEmployeeId(candidate?.employeeIdNormalized || candidate?.employeeId) === descriptor.toUserId);
  });

  const currentSnapshot = {
    linkedVersion: 1,
    legs: pairContexts.map((leg) => leg.currentSnapshot),
  };
  const snapshotMatches = linkedSnapshotMatches(swap?.shiftSnapshot, currentSnapshot);

  const participantAccess = uniqueParticipantIds.map((employeeId) => {
    const participant = participantById.get(employeeId);
    return evaluateEmployeeAccess(participant?.employee?.data || {}, today);
  });
  const participantPersonnel = uniqueParticipantIds.map((employeeId) => {
    const participant = participantById.get(employeeId);
    return personnelFileAllowsSwap(participant?.personnelSnap?.exists ? participant.personnelSnap.data() || {} : null, personnelSettings);
  });
  const personnelValid = !settings.requirePersonnelFileCompliance || participantPersonnel.every((item) => item.allowed);

  const requesterParticipant = participantById.get(fromUserId) || { rosterDocs: [] };
  const requesterMap = buildDailyWorkMap(requesterParticipant.rosterDocs, allValidationDates);
  const requesterWorkRestValid = linkedScheduleDistinct
    && employeePassesMultiWorkRestRules(requesterMap, allValidationDates, incomingDates, requesterDates, settings);
  const receiverWorkRestValid = pairContexts.every((leg) => (
    employeePassesMultiWorkRestRules(leg.toMap, allValidationDates, [leg.yourShiftDate], [leg.colleagueShiftDate], settings)
  ));
  const workRestValid = requesterWorkRestValid && receiverWorkRestValid;

  const sameDayAllowed = pairContexts.every((leg) => leg.yourShiftDate !== leg.colleagueShiftDate || settings.allowSameDaySwap);
  const requesterShiftExists = pairContexts.every((leg) => Boolean(leg.fromShift));
  const receiverShiftExists = pairContexts.every((leg) => Boolean(leg.toShift));
  const counterpartAssignmentsExist = pairContexts.every((leg) => Boolean(leg.fromShiftOnOtherDate && leg.toShiftOnOtherDate));
  const requesterShiftWorking = pairContexts.every((leg) => Boolean(leg.fromShift && isWorkingShift(leg.fromShift, leg.fromRosterDoc?.data || {})));
  const receiverShiftWorking = pairContexts.every((leg) => Boolean(leg.toShift && isWorkingShift(leg.toShift, leg.toRosterDoc?.data || {})));
  const letterShiftCodes = pairContexts.every((leg) => isLetterShiftCode(shiftCode(leg.fromShift)) && isLetterShiftCode(shiftCode(leg.toShift)));
  const smartShiftGroupMatch = pairContexts.every((leg) => Boolean(
    leg.fromShiftAnalysis?.shift && leg.toShiftAnalysis?.shift && leg.fromShiftAnalysis.shift === leg.toShiftAnalysis.shift
  ));
  const smartScheduleCodeEligible = pairContexts.every((leg) => smartSwapPairScheduleEligible(
    leg.fromShift, leg.fromRosterDoc?.data || {}, leg.toShift, leg.toRosterDoc?.data || {}
  ));
  const requesterFreeOnReceiverDates = pairContexts.every((leg) => !leg.fromMap.get(leg.colleagueShiftDate)?.isWorking && shiftCode(leg.fromMap.get(leg.colleagueShiftDate)?.shift)!=="GOODLUCK");
  const receiversFreeOnRequesterDates = pairContexts.every((leg) => !leg.toMap.get(leg.yourShiftDate)?.isWorking && shiftCode(leg.toMap.get(leg.yourShiftDate)?.shift)!=="GOODLUCK");
  const supervisorEligibilityValid = pairContexts.every((leg) => !(
    (isSupervisorShiftCode(shiftCode(leg.fromShift)) && !rosterHasSupervisorShift(leg.receiver.rosterDocs))
    || (isSupervisorShiftCode(shiftCode(leg.toShift)) && !rosterHasSupervisorShift(leg.requester.rosterDocs))
  ));

  const shiftStarts = pairContexts.flatMap((leg) => [
    shiftStartDate(leg.yourShiftDate, leg.fromShift, leg.fromRosterDoc?.data || {}),
    shiftStartDate(leg.colleagueShiftDate, leg.toShift, leg.toRosterDoc?.data || {}),
  ]);
  const earliestShiftStart = earliestDate(shiftStarts);
  const datesNotPast = datesValid
    && affectedDates.every((date) => date >= today)
    && Boolean(earliestShiftStart)
    && earliestShiftStart.getTime() > now.getTime();
  const leadTimeValid = datesValid && hoursUntilDate(earliestShiftStart, now) > settings.minimumLeadHours;

  const checks = {
    linkedLegCountValid,
    participantsDifferent,
    datesValid,
    linkedScheduleDistinct,
    sameDayAllowed,
    datesNotPast,
    leadTimeValid,
    requesterActive: Boolean(participantAccess[0]?.allowed),
    receiversActive: participantAccess.slice(1).every((item) => Boolean(item?.allowed)),
    requesterShiftExists,
    receiverShiftExists,
    counterpartAssignmentsExist,
    requesterShiftWorking,
    receiverShiftWorking,
    letterShiftCodes,
    smartShiftGroupMatch,
    smartScheduleCodeEligible,
    requesterFreeOnReceiverDates,
    receiversFreeOnRequesterDates,
    snapshotMatches,
    supervisorEligibilityValid,
    personnelFileValid: personnelValid,
    workRestPatternValid: workRestValid,
    coverageDocumentsPresent,
    availabilityContextDocumentsPresent,
    smartSuggestionVerified,
  };
  const reasonByCheck = {
    linkedLegCountValid: "linked_leg_invalid",
    participantsDifferent: "linked_participants_not_unique",
    datesValid: "invalid_date",
    linkedScheduleDistinct: "linked_schedule_conflict",
    sameDayAllowed: "same_day_not_allowed",
    datesNotPast: "past_shift_date",
    leadTimeValid: "minimum_lead_time_not_met",
    requesterActive: "requester_inactive",
    receiversActive: "linked_receiver_inactive",
    requesterShiftExists: "requester_shift_missing",
    receiverShiftExists: "receiver_shift_missing",
    counterpartAssignmentsExist: "linked_counterpart_assignment_missing",
    requesterShiftWorking: "requester_shift_not_working",
    receiverShiftWorking: "receiver_shift_not_working",
    letterShiftCodes: "unsupported_shift_code",
    smartScheduleCodeEligible: "smart_schedule_code_ineligible",
    smartShiftGroupMatch: "smart_shift_group_mismatch",
    requesterFreeOnReceiverDates: "linked_requester_already_working_target_date",
    receiversFreeOnRequesterDates: "linked_receiver_already_working_requester_date",
    snapshotMatches: "schedule_changed_after_request",
    supervisorEligibilityValid: "supervisor_shift_ineligible",
    personnelFileValid: "personnel_file_blocked",
    workRestPatternValid: "work_rest_pattern_invalid",
    coverageDocumentsPresent: "coverage_documents_missing",
    availabilityContextDocumentsPresent: "availability_context_missing",
    smartSuggestionVerified: "smart_candidate_not_verified",
  };
  const reasons = Object.entries(checks).filter(([, passed]) => !passed).map(([key]) => reasonByCheck[key]);
  participantPersonnel.forEach((result, index) => {
    if (result.allowed) return;
    const prefix = index === 0 ? "requester" : `receiver_${index}`;
    reasons.push(...result.reasons.map((reason) => `${prefix}_${reason}`));
  });
  const hardCheckNames = [
    "linkedLegCountValid",
    "participantsDifferent",
    "datesValid",
    "linkedScheduleDistinct",
    "sameDayAllowed",
    "datesNotPast",
    "requesterActive",
    "receiversActive",
    "requesterShiftExists",
    "receiverShiftExists",
    "counterpartAssignmentsExist",
    "requesterShiftWorking",
    "receiverShiftWorking",
    "smartShiftGroupMatch",
    "smartScheduleCodeEligible",
    "requesterFreeOnReceiverDates",
    "receiversFreeOnRequesterDates",
    "snapshotMatches",
    "supervisorEligibilityValid",
    "personnelFileValid",
  ];
  const hardReasons = hardCheckNames.filter((key) => checks[key] !== true).map((key) => reasonByCheck[key]).filter(Boolean);

  const availabilityParticipants = uniqueParticipantIds.map((employeeId) => {
    const participant = participantById.get(employeeId) || {};
    return {
      employeeId,
      employeeName: String(participant.employee?.data?.fullName || participant.employee?.data?.employeeName || employeeId),
      rosterDocuments: participant.rosterDocs || [],
    };
  });
  const firstLeg = pairContexts[0] || {};
  return {
    settings,
    checks,
    reasons: Array.from(new Set(reasons)),
    hardReasons: Array.from(new Set(hardReasons)),
    hardEligible: hardCheckNames.every((key) => checks[key] === true),
    eligible: Object.values(checks).every(Boolean),
    requestShape: "linked",
    fromUserId,
    toUserId: firstLeg.toUserId || "",
    fromDate: firstLeg.yourShiftDate || "",
    toDate: firstLeg.colleagueShiftDate || "",
    fromEmployee: requesterParticipant.employee || null,
    toEmployee: firstLeg.receiver?.employee || null,
    fromRosterDocs: requesterParticipant.rosterDocs || [],
    toRosterDocs: firstLeg.receiver?.rosterDocs || [],
    fromRosterDoc: firstLeg.fromRosterDoc || null,
    fromRosterDocOnOtherDate: firstLeg.fromRosterDocOnOtherDate || null,
    toRosterDocOnOtherDate: firstLeg.toRosterDocOnOtherDate || null,
    toRosterDoc: firstLeg.toRosterDoc || null,
    fromShift: firstLeg.fromShift || null,
    toShift: firstLeg.toShift || null,
    fromShiftAnalysis: firstLeg.fromShiftAnalysis || null,
    toShiftAnalysis: firstLeg.toShiftAnalysis || null,
    legs: pairContexts,
    participants: uniqueParticipantIds.map((employeeId) => participantById.get(employeeId)),
    availabilityParticipants,
    affectedDates: Array.from(new Set(affectedDates)).sort(),
    currentSnapshot,
    coverageDocumentIds,
    coverageDocuments,
    availabilityContextIds: availabilityIds,
    availabilityContextDocuments,
    smartSuggestionVerified,
    earliestShiftStart,
    autoApprovalCutoffAt: earliestShiftStart
      ? new Date(earliestShiftStart.getTime() - settings.minimumLeadHours * 60 * 60 * 1000)
      : null,
  };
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
  const smartScheduleCodeEligible = requestMode !== "smart" || smartSwapPairScheduleEligible(
    fromShift, fromRosterDoc?.data || {}, toShift, toRosterDoc?.data || {}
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
  const fromFreeOnOtherDate = sameDate ? true : !fromMap.get(toDate)?.isWorking && shiftCode(fromMap.get(toDate)?.shift)!=="GOODLUCK";
  const toFreeOnOtherDate = sameDate ? true : !toMap.get(fromDate)?.isWorking && shiftCode(toMap.get(fromDate)?.shift)!=="GOODLUCK";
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
    smartScheduleCodeEligible,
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
    smartScheduleCodeEligible: "smart_schedule_code_ineligible",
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
    "smartScheduleCodeEligible",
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
  employeePassesMultiWorkRestRules,
  employeePassesWorkRestDeltaRules,
  employeePassesWorkRestRules,
  earliestDate,
  hoursUntilDate,
  hoursUntilRiyadhDateStart,
  isIsoDate,
  isServerCreatedSmartSwap,
  loadLinkedSwapValidationContext,
  loadSwapValidationContext,
  normalizeSwapAutoApprovalSettings,
  personnelFileAllowsSwap,
  shiftCode,
  shiftStartDate,
  shiftStartTime,
  validationDates,
  WORK_REST_DAY_TYPES,
  workRestDayType,
};
