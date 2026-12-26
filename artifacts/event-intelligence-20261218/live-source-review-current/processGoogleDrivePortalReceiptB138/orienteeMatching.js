"use strict";

const {
  classifyScheduleCode,
  isEducation9DCode,
  isOrienteeCode,
  normalizeScheduleCode,
  parseOrienteeCode: parseCanonicalOrienteeCode,
  resolveOrienteeTrainerTarget,
} = require("./shared/domain/scheduleCodes");

function normalizeArea(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text || text === "same") return "";
  if (text === "educator9d" || text === "edu") return "education";
  if (text === "amb" || text === "ambulatoryclinic" || text === "ambulatory_clinic") return "ambulatory";
  if (text === "critical care" || text === "criticalcare") return "cc";
  if (text === "general care" || text === "generalcare") return "gc";
  return text;
}

function normalizeShift(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "day" || text === "d" || text === "day_shift") return "day";
  if (text === "night" || text === "n" || text === "night_shift") return "night";
  if (text === "current") return "current";
  return "";
}

function normalizeCode(value) {
  return normalizeScheduleCode(value).replace(/[^A-Z0-9]/g, "");
}

function educationReminderDedupeKey(date, employeeId) {
  return `education_orientee_matching:${String(date || "").trim()}:${String(employeeId || "").trim()}`;
}

function parseOrienteeCode(value, sourceArea, selectedShift) {
  return parseCanonicalOrienteeCode(value, {
    sourceArea: normalizeArea(sourceArea),
    currentShift: normalizeShift(selectedShift),
  });
}

function resolveTargetContext(entry, selectedDate, selectedShift, selectedArea) {
  const cardShift = normalizeShift(selectedShift);
  const cardArea = normalizeArea(selectedArea);
  const sourceArea = normalizeArea(entry?.sourceRosterType || entry?.rosterType || cardArea);
  const sourceShift = normalizeShift(entry?.sourceShift || entry?.targetShift || entry?.trainerShift || cardShift);
  const resolved = resolveOrienteeTrainerTarget({
    orienteeCode: entry?.orienteeCode || entry?.shiftCode,
    sourceRosterType: sourceArea || cardArea,
    sourceSheetName: entry?.sourceSheetName,
    sourceShift,
  });
  const parsed = parseOrienteeCode(entry?.orienteeCode || entry?.shiftCode, sourceArea || cardArea, sourceShift || cardShift);
  const storedArea = normalizeArea(entry?.targetArea);
  const trainerArea = normalizeArea(entry?.trainerRosterType || entry?.trainerScope);
  const resolvedArea = normalizeArea(resolved.targetArea);
  const targetArea = resolved.valid && resolvedArea && resolvedArea !== "unassigned"
    ? resolvedArea
    : storedArea && storedArea !== "unassigned"
      ? storedArea
    : parsed.targetArea && parsed.targetArea !== "unassigned"
      ? parsed.targetArea
      : trainerArea && trainerArea !== "unassigned"
        ? trainerArea
        : sourceArea || cardArea;
  const explicitShift = [resolved.targetShift, entry?.targetShift, entry?.trainerShift, parsed.targetShift, sourceShift]
    .map(normalizeShift)
    .find((shift) => shift === "day" || shift === "night");
  const targetShift = explicitShift || (cardShift === "day" || cardShift === "night" ? cardShift : "");
  const specialTarget = resolved.targetResolutionType === "special_schedule_code";
  const trainerNumber = specialTarget
    ? ""
    : String(resolved.trainerNumber || entry?.trainerNumber || parsed.trainerNumber || "").replace(/^0+/, "");
  const derivedTargetTrainerCode = resolved.derivedTargetTrainerCode
    || String(entry?.derivedTargetTrainerCode || "")
    || (trainerNumber && (targetShift === "day" || targetShift === "night")
      ? `${targetShift === "night" ? "N" : "D"}${trainerNumber}`
      : "");
  return {
    date: String(selectedDate || "").trim(),
    sourceArea,
    sourceShift,
    targetArea,
    targetShift,
    trainerNumber,
    derivedTargetTrainerCode,
    targetResolutionType: resolved.targetResolutionType,
    specialTargetCode: resolved.specialTargetCode,
    orienteeMetadataNumber: resolved.orienteeMetadataNumber
      || (specialTarget ? String(entry?.orienteeMetadataNumber || "") : ""),
    targetCategory: resolved.targetCategory,
    targetDurationHours: resolved.targetDurationHours,
    parsed,
  };
}

function trainerMatchesShift(trainer, targetShift) {
  const shift = normalizeShift(trainer?.shift);
  if (!targetShift || targetShift === "current") return true;
  if (shift) return shift === targetShift;
  const code = normalizeCode(trainer?.shiftCode);
  if (!code) return targetShift === "day";
  if (targetShift === "night") return /^N/.test(code) || code.includes("NIGHT");
  return !/^N/.test(code) && !code.includes("NIGHT");
}

function orienteeMatchesTrainer(trainer, entry, selectedArea, selectedShift) {
  if (trainer?.isExcluded || isOrienteeCode(trainer?.shiftCode)) return false;
  const context = resolveTargetContext(entry, "", selectedShift, selectedArea);
  const trainerCode = normalizeCode(trainer?.shiftCode);
  const derivedTargetTrainerCode = normalizeCode(
    context.derivedTargetTrainerCode || entry?.derivedTargetTrainerCode
  );
  if (!derivedTargetTrainerCode || trainerCode !== derivedTargetTrainerCode) return false;

  const specialTrainerClassification = context.targetResolutionType === "special_schedule_code"
    ? classifyScheduleCode(trainer?.shiftCode, { rosterType: trainer?.rosterType || trainer?.category })
    : null;
  const trainerArea = normalizeArea(
    specialTrainerClassification?.area || trainer?.rosterType || trainer?.category || trainer?.area
  );
  const selected = normalizeArea(selectedArea);
  if (selected && trainerArea && selected !== trainerArea) return false;
  if (!trainerArea || (context.targetArea && context.targetArea !== (selected || trainerArea))) return false;
  return trainerMatchesShift(trainer, context.targetShift);
}

function trainerIdentityKey(trainer) {
  return personKey(trainer?.employeeIdNormalized || trainer?.employeeId || trainer?.employeeName);
}

function findUniqueTrainerMatch(trainerPool, entry, selectedArea, selectedShift) {
  const matches = (trainerPool || []).filter((trainer) => orienteeMatchesTrainer(trainer, entry, selectedArea, selectedShift));
  const identities = new Map();
  for (const trainer of matches) {
    const identity = trainerIdentityKey(trainer);
    if (!identity) continue;
    if (!identities.has(identity)) identities.set(identity, trainer);
  }
  return identities.size === 1 ? Array.from(identities.values())[0] : null;
}

function personKey(value) {
  return String(value || "").trim().toLowerCase();
}

function orienteeKey(entry, context) {
  const code = normalizeCode(entry?.orienteeCode || entry?.shiftCode || "O");
  const person = personKey(entry?.employeeIdNormalized || entry?.employeeId || entry?.employeeName);
  return [context.date, context.targetArea || "unknown", context.targetShift || "unknown", code || "O", person || "unknown"].join("|");
}

function collectEducationOrientees(coverageDocs, date) {
  const seen = new Set();
  const result = [];
  const requestedDate = String(date || "").trim();
  for (const coverage of coverageDocs || []) {
    const coverageDate = String(coverage?.date || "").trim();
    if (requestedDate && coverageDate && coverageDate !== requestedDate) continue;
    const sourceRosterType = normalizeArea(coverage?.rosterType);
    const canonicalOrientees = Array.isArray(coverage?.orienteeStaff) ? coverage.orienteeStaff : [];
    const legacyCoverageOrientees = (Array.isArray(coverage?.coverageStaff) ? coverage.coverageStaff : [])
      .filter((item) => isOrienteeCode(item?.orienteeCode || item?.shiftCode));
    for (const item of [...canonicalOrientees, ...legacyCoverageOrientees]) {
      const itemDate = String(item?.date || "").trim();
      if (requestedDate && itemDate && itemDate !== requestedDate) continue;
      const code = normalizeCode(item?.orienteeCode || item?.shiftCode);
      if (!isOrienteeCode(code)) continue;
      const employeeId = personKey(item?.employeeIdNormalized || item?.employeeId);
      const name = personKey(item?.employeeName);
      const sourceRoster = normalizeArea(item?.sourceRosterType || item?.rosterType || sourceRosterType);
      const key = employeeId ? `${date}|${employeeId}|${code}` : `${date}|${name}|${code}|${sourceRoster || "unknown"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...item, orienteeCode: code, sourceRosterType: sourceRoster });
    }
  }
  return result;
}

function collectTrainerPool(coverageDocs, date) {
  const seen = new Set();
  const result = [];
  const requestedDate = String(date || "").trim();
  for (const coverage of coverageDocs || []) {
    const coverageDate = String(coverage?.date || "").trim();
    if (requestedDate && coverageDate && coverageDate !== requestedDate) continue;
    const lists = [
      ...(Array.isArray(coverage?.onDutyStaffDay) ? coverage.onDutyStaffDay : []),
      ...(Array.isArray(coverage?.onDutyStaffNight) ? coverage.onDutyStaffNight : []),
      ...(Array.isArray(coverage?.coverageStaff) ? coverage.coverageStaff : []),
    ];
    for (const member of lists) {
      const memberDate = String(member?.date || "").trim();
      if (requestedDate && memberDate && memberDate !== requestedDate) continue;
      if (!member || member.isExcluded || isOrienteeCode(member.shiftCode)) continue;
      const area = normalizeArea(member.rosterType || member.category || member.area);
      if (area === "admin") continue;
      const identity = personKey(member.employeeIdNormalized || member.employeeId || member.employeeName);
      if (!identity) continue;
      const shift = normalizeShift(member.shift || member.sourceShift)
        || (trainerMatchesShift(member, "night") ? "night" : "day");
      const key = `${identity}|${shift}|${normalizeCode(member.shiftCode)}|${area}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(member);
    }
  }
  return result;
}

function findManualAssignment(entry, context, assignments) {
  const active = (assignments || []).filter((item) => String(item?.status || "active").toLowerCase() !== "inactive" && String(item?.date || "") === context.date);
  const exactKey = orienteeKey(entry, context);
  const exact = active.find((item) => item.orienteeKey === exactKey);
  if (exact) return exact;

  const entryId = personKey(entry?.employeeIdNormalized || entry?.employeeId);
  const entryCode = normalizeCode(entry?.orienteeCode || entry?.shiftCode);
  const entryName = personKey(String(entry?.employeeName || "").replace(/\s+/g, " "));
  return active.find((item) => {
    const storedKeyParts = String(item?.orienteeKey || "").split("|");
    const area = normalizeArea(item?.targetArea || item?.sourceArea || storedKeyParts[1]);
    if (!area || area !== context.targetArea) return false;
    const storedShift = normalizeShift(item?.targetShift || storedKeyParts[2]);
    const shift = storedShift === "current" ? context.targetShift : storedShift;
    if (!shift || shift !== context.targetShift) return false;
    const assignmentId = personKey(item?.orienteeEmployeeIdNormalized || item?.orienteeEmployeeId);
    if (entryId && assignmentId) return entryId === assignmentId;
    return normalizeCode(item?.orienteeCode) === entryCode
      && personKey(String(item?.orienteeName || "").replace(/\s+/g, " ")) === entryName;
  });
}

function findTrainerForManualAssignment(assignment, trainerPool, targetShift) {
  if (!assignment) return null;
  const assignmentKey = personKey(assignment.trainerEmployeeIdNormalized || assignment.trainerEmployeeId || assignment.trainerName);
  return trainerPool.find((member) => {
    const memberKey = personKey(member.employeeIdNormalized || member.employeeId || member.employeeName);
    return !!assignmentKey && assignmentKey === memberKey && trainerMatchesShift(member, targetShift);
  }) || null;
}

function evaluateEducationMatches({ coverageDocs = [], manualAssignments = [], date, selectedShift = "day" }) {
  const orientees = collectEducationOrientees(coverageDocs, date);
  const trainerPool = collectTrainerPool(coverageDocs, date);
  const rows = orientees.map((entry) => {
    const context = resolveTargetContext(entry, date, selectedShift, "education");
    const selfAttendanceAllowed = context.targetResolutionType === "self_attendance";
    const manual = selfAttendanceAllowed ? null : findManualAssignment(entry, context, manualAssignments);
    const manualTrainer = selfAttendanceAllowed ? null : findTrainerForManualAssignment(manual, trainerPool, context.targetShift);
    const automaticTrainer = selfAttendanceAllowed || manual ? null : findUniqueTrainerMatch(trainerPool, entry, context.targetArea, context.targetShift);
    const resolvedTrainer = selfAttendanceAllowed ? null : manualTrainer || automaticTrainer;
    const hasManualReference = !!String(manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId || manual?.trainerName || "").trim();
    const status = selfAttendanceAllowed
      ? "unassigned"
      : manualTrainer
        ? "manual"
        : automaticTrainer
          ? "matched"
          : context.derivedTargetTrainerCode || context.trainerNumber || hasManualReference
            ? "unmatched"
            : "unassigned";
    return { entry, context, manual, trainer: resolvedTrainer, status };
  });
  return {
    rows,
    total: rows.length,
    matched: rows.filter((row) => row.status === "matched" || row.status === "manual").length,
    unmatched: rows.filter((row) => row.status === "unmatched").length,
    unassigned: rows.filter((row) => row.status === "unassigned").length,
  };
}

module.exports = {
  collectEducationOrientees,
  collectTrainerPool,
  educationReminderDedupeKey,
  evaluateEducationMatches,
  findManualAssignment,
  findTrainerForManualAssignment,
  findUniqueTrainerMatch,
  isEducation9DCode,
  isOrienteeCode,
  normalizeArea,
  normalizeCode,
  normalizeShift,
  orienteeKey,
  orienteeMatchesTrainer,
  resolveTargetContext,
  trainerIdentityKey,
  trainerMatchesShift,
};
