"use strict";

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
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9]/g, "");
}

function isOrienteeCode(value) {
  const code = normalizeCode(value);
  return !!code && code !== "OFF" && !code.startsWith("OFF") && (code === "O" || /^O[A-Z0-9]*$/.test(code));
}

function isEducation9DCode(value) {
  return normalizeCode(value).startsWith("9D");
}

function educationReminderDedupeKey(date, employeeId) {
  return `education_orientee_matching:${String(date || "").trim()}:${String(employeeId || "").trim()}`;
}

function extractTrainerNumber(value) {
  const match = String(value || "").trim().toUpperCase().match(/(\d+)(?!.*\d)/);
  return match ? match[1].replace(/^0+/, "") || "0" : "";
}

function parseOrienteeCode(value, sourceArea, selectedShift) {
  const code = normalizeCode(value);
  const source = normalizeArea(sourceArea);
  const fallbackShift = normalizeShift(selectedShift) || "current";
  if (!isOrienteeCode(code)) return { normalizedCode: code, trainerNumber: "", targetArea: "", targetShift: "", isUnassigned: false };

  const trainerNumber = (code.match(/\d+/g) || []).join("").replace(/^0+/, "");
  const suffix = code.replace(/^O+/, "");
  const hasC = suffix.includes("C");
  const hasG = suffix.includes("G");
  const hasN = suffix.includes("N");
  if (source === "ambulatory") {
    const ambiguousArea = hasC && hasG;
    const routedArea = ambiguousArea ? "unassigned" : hasC ? "cc" : hasG ? "gc" : "";
    const trainerCodeSuffix = suffix.replace(/[CGN]/g, "");
    const specificAmbulatoryCode = !routedArea && /[A-Z]/.test(trainerCodeSuffix) && /\d/.test(trainerCodeSuffix);
    const targetArea = routedArea || (specificAmbulatoryCode ? "ambulatory" : "unassigned");
    return {
      normalizedCode: code || "O",
      trainerNumber,
      targetArea,
      targetShift: hasN ? "night" : "day",
      isUnassigned: !trainerNumber || !targetArea || targetArea === "unassigned" || ambiguousArea,
    };
  }

  return {
    normalizedCode: code || "O",
    trainerNumber,
    targetArea: source,
    targetShift: hasN ? "night" : fallbackShift,
    isUnassigned: !trainerNumber,
  };
}

function resolveTargetContext(entry, selectedDate, selectedShift, selectedArea) {
  const cardShift = normalizeShift(selectedShift);
  const cardArea = normalizeArea(selectedArea);
  const sourceArea = normalizeArea(entry?.sourceRosterType || entry?.rosterType || cardArea);
  const sourceShift = normalizeShift(entry?.sourceShift || entry?.targetShift || entry?.trainerShift);
  const parsed = parseOrienteeCode(entry?.orienteeCode || entry?.shiftCode, sourceArea || cardArea, sourceShift || cardShift);
  const storedArea = normalizeArea(entry?.targetArea);
  const trainerArea = normalizeArea(entry?.trainerRosterType || entry?.trainerScope);
  const targetArea = storedArea && storedArea !== "unassigned"
    ? storedArea
    : parsed.targetArea && parsed.targetArea !== "unassigned"
      ? parsed.targetArea
      : trainerArea && trainerArea !== "unassigned"
        ? trainerArea
        : sourceArea || cardArea;
  const explicitShift = [entry?.targetShift, entry?.trainerShift, parsed.targetShift, sourceShift]
    .map(normalizeShift)
    .find((shift) => shift === "day" || shift === "night");
  const targetShift = explicitShift || (cardShift === "day" || cardShift === "night" ? cardShift : "");
  return {
    date: String(selectedDate || "").trim(),
    sourceArea,
    sourceShift,
    targetArea,
    targetShift,
    trainerNumber: String(entry?.trainerNumber || parsed.trainerNumber || "").replace(/^0+/, ""),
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

function orienteeTargetsSpecificTrainerCode(value) {
  const code = normalizeCode(value);
  if (!isOrienteeCode(code)) return false;
  return /[A-Z]/.test(code.replace(/^O+/, "").replace(/[CGN]/g, ""));
}

function trainerCodeCandidates(value, targetShift) {
  const code = normalizeCode(value);
  if (!isOrienteeCode(code)) return [];
  const suffix = code.replace(/^O+/, "");
  if (!suffix) return [];
  const shift = normalizeShift(targetShift);
  const number = (code.match(/\d+/g) || []).join("").replace(/^0+/, "");
  const candidates = new Set();
  const add = (candidate) => {
    const normalized = normalizeCode(candidate);
    if (normalized) candidates.add(normalized);
  };
  add(suffix);
  add(suffix.replace(/N/g, ""));
  if (number) add(number);
  if (number && shift) add(`${shift === "night" ? "N" : "D"}${number}`);
  return Array.from(candidates);
}

function orienteeMatchesTrainer(trainer, entry, selectedArea, selectedShift) {
  if (trainer?.isExcluded || isOrienteeCode(trainer?.shiftCode)) return false;
  const context = resolveTargetContext(entry, "", selectedShift, selectedArea);
  const orienteeCode = entry?.orienteeCode || entry?.shiftCode;
  const trainerCode = normalizeCode(trainer?.shiftCode);
  if (orienteeTargetsSpecificTrainerCode(orienteeCode)) {
    if (!trainerCodeCandidates(orienteeCode, context.targetShift).includes(trainerCode)) return false;
  } else {
    const trainerNumber = extractTrainerNumber(trainer?.shiftCode);
    if (!trainerNumber || !context.trainerNumber || trainerNumber !== context.trainerNumber) return false;
  }

  const trainerArea = normalizeArea(trainer?.rosterType || trainer?.category || trainer?.area);
  const selected = normalizeArea(selectedArea);
  if (selected && trainerArea && selected !== trainerArea) return false;
  if (!trainerArea || (context.targetArea && context.targetArea !== (selected || trainerArea))) return false;
  return trainerMatchesShift(trainer, context.targetShift);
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
  for (const coverage of coverageDocs || []) {
    const sourceRosterType = normalizeArea(coverage?.rosterType);
    for (const item of Array.isArray(coverage?.orienteeStaff) ? coverage.orienteeStaff : []) {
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

function collectTrainerPool(coverageDocs) {
  const seen = new Set();
  const result = [];
  for (const coverage of coverageDocs || []) {
    const lists = [
      ...(Array.isArray(coverage?.onDutyStaffDay) ? coverage.onDutyStaffDay : []),
      ...(Array.isArray(coverage?.onDutyStaffNight) ? coverage.onDutyStaffNight : []),
      ...(Array.isArray(coverage?.coverageStaff) ? coverage.coverageStaff : []),
    ];
    for (const member of lists) {
      if (!member || member.isExcluded || isOrienteeCode(member.shiftCode)) continue;
      const area = normalizeArea(member.rosterType || member.category || member.area);
      if (area === "admin") continue;
      const key = personKey(member.employeeIdNormalized || member.employeeId || member.employeeName) + `|${normalizeCode(member.shiftCode)}`;
      if (!key || seen.has(key)) continue;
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
  const trainerPool = collectTrainerPool(coverageDocs);
  const rows = orientees.map((entry) => {
    const context = resolveTargetContext(entry, date, selectedShift, "education");
    const manual = findManualAssignment(entry, context, manualAssignments);
    const manualTrainer = findTrainerForManualAssignment(manual, trainerPool, context.targetShift);
    const automaticTrainer = manual ? null : trainerPool.find((trainer) => orienteeMatchesTrainer(trainer, entry, context.targetArea, context.targetShift)) || null;
    const resolvedTrainer = manualTrainer || automaticTrainer;
    const hasManualReference = !!String(manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId || manual?.trainerName || "").trim();
    const status = manualTrainer
      ? "manual"
      : automaticTrainer
        ? "matched"
        : context.trainerNumber || hasManualReference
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
  educationReminderDedupeKey,
  evaluateEducationMatches,
  isEducation9DCode,
  isOrienteeCode,
  normalizeArea,
  normalizeCode,
  normalizeShift,
  orienteeMatchesTrainer,
  resolveTargetContext,
  trainerMatchesShift,
};
