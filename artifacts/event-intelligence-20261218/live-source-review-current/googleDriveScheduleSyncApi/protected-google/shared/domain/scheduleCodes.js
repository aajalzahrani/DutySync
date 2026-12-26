"use strict";

const OUT_OF_SERVICE_CODES = new Set(["PMAH", "GRADUATION"]);
const EXACT_NON_ORIENTEE_O_CODES = new Set(["OR", "OT", "OFF"]);
const LEAVE_CODES = new Set([
  "R", "EL", "V", "EF", "EA", "HL", "ND", "FD", "RD", "PB9", "PB12",
  "SL", "TO", "PL", "BL", "STL", "EXL", "UL", "DL", "ML", "PTL",
  "MTL", "MTEL", "ACL", "MX", "GSO", "BLS", "NRP", "ACLS", "PALS",
]);
const NINE_DUTY_EXACT_CODES = new Set(["ED", "P1", "P5", "P7", "P11", "P15", "RH1", "BR1", "C1", "OR"]);
const EDUCATION_WEEKEND_MIN_9D_DAYS = 3;
const SUPERVISOR_DAY_CODES = new Set(["DS", "AD", "PD", "GDS"]);
const SUPERVISOR_NIGHT_CODES = new Set(["NS", "AN", "PN", "GNS"]);
const GC_SUPERVISOR_CODES = new Set(["GDS", "GNS"]);
const SUPERVISOR_LABELS = {
  DS: "Day Shift Supervisor", AD: "Adult Day Supervisor", PD: "Pediatric Day Supervisor", GDS: "GC Day Shift Supervisor",
  NS: "Night Shift Supervisor", AN: "Adult Night Supervisor", PN: "Pediatric Night Supervisor", GNS: "GC Night Shift Supervisor",
};
const CLINIC_CODES = {
  P1: { category: "pft", label: "PFT Clinic" },
  P7: { category: "pft", label: "PFT Clinic" },
  P11: { category: "pft", label: "PFT Clinic" },
  P15: { category: "pft", label: "PFT Clinic" },
  RH1: { category: "pr", label: "PR Clinic" },
  BR1: { category: "bronchoscopy", label: "Bronchoscopy Clinic" },
  C1: { category: "racd", label: "RACD Coordinator" },
};
const AMBULATORY_ORIENTEE_EXACT_TARGETS = Object.freeze({
  OBR1: "BR1",
  OP1: "P1",
  OP7: "P7",
  OP11: "P11",
  OP15: "P15",
  ORH1: "RH1",
  OAC1: "C1",
});
const AMBULATORY_NINE_ORIENTEE_PREFIXES = Object.freeze(["9OL", "9OR", "9OS", "9OH"]);
const AMBULATORY_NINE_ORIENTEE_TARGETS = Object.freeze({
  "9OL": "9P",
  "9OR": "9DA",
});
const LEAVE_LABELS = {
  R: "Request Off", EL: "Emergency Leave", V: "Vacation", EF: "Eid AlFitr",
  EA: "Eid AlAdha", HL: "Hajj Leave", ND: "National Day", FD: "Foundation Day",
  RD: "Respiratory Day", PB9: "Pay Back", PB12: "Pay Back", SL: "Sick Leave",
  TO: "Time Owing", PL: "Professional Leave", BL: "Business Leave", STL: "Study Leave",
  EXL: "Examination Leave", UL: "Unpaid Leave", DL: "Death Leave", ML: "Marriage Leave",
  PTL: "Paternity Leave", MTL: "Maternity Leave", MTEL: "Maternity Extend Leave",
  ACL: "Accompany Leave", MX: "Official Mission", GSO: "General Staff Orientation",
  BLS: "Life Support", NRP: "Life Support", ACLS: "Life Support", PALS: "Life Support",
};

function normalizeScheduleCode(value) {
  return String(value == null ? "" : value).trim().toUpperCase().replace(/\s+/g, "");
}

function parseDateKeyUtc(dateKey) {
  const match = String(dateKey || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;
  return parsed;
}

function formatDateKeyUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function addDateKeyDays(dateKey, days) {
  const parsed = parseDateKeyUtc(dateKey);
  if (!parsed) return "";
  parsed.setUTCDate(parsed.getUTCDate() + Number(days || 0));
  return formatDateKeyUtc(parsed);
}

/**
 * Education weekend access is tied to the same roster week as the Friday/Saturday
 * being opened. The qualifying workweek is always the preceding Sunday-Thursday.
 * Each calendar day can contribute at most once to the 3-day 9D threshold.
 */
function educationWeekendWorkweekDateKeys(dateKey) {
  const parsed = parseDateKeyUtc(dateKey);
  if (!parsed) return [];
  const weekday = parsed.getUTCDay();
  if (weekday !== 5 && weekday !== 6) return [];
  const sundayOffset = weekday === 5 ? -5 : -6;
  return Array.from({ length: 5 }, (_, index) => addDateKeyDays(dateKey, sundayOffset + index));
}

/**
 * Legacy Thursday/Sunday bridge helper retained for compatibility with older
 * non-authority callers. Educator Hub and Attendance Control access MUST use
 * educationWeekendWorkweekDateKeys() plus EDUCATION_WEEKEND_MIN_9D_DAYS.
 */
function weekendEducationBridgeDateKeys(dateKey) {
  const parsed = parseDateKeyUtc(dateKey);
  if (!parsed) return null;
  const weekday = parsed.getUTCDay();
  if (weekday === 5) {
    return { thursdayDateKey: addDateKeyDays(dateKey, -1), sundayDateKey: addDateKeyDays(dateKey, 2) };
  }
  if (weekday === 6) {
    return { thursdayDateKey: addDateKeyDays(dateKey, -2), sundayDateKey: addDateKeyDays(dateKey, 1) };
  }
  return null;
}

function normalizeRosterType(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "criticalcare" || text === "critical_care") return "cc";
  if (text === "generalcare" || text === "general_care") return "gc";
  if (text === "amb") return "ambulatory";
  return text;
}

function normalizeShift(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "day" || text === "d" || text === "day_shift") return "day";
  if (text === "night" || text === "n" || text === "night_shift") return "night";
  if (text === "current") return "current";
  return "";
}

function inferShiftFromSheetName(value) {
  const text = String(value || "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (!text) return "";
  if (/(^|\s)night($|\s)/.test(text)) return "night";
  if (/(^|\s)day($|\s)/.test(text)) return "day";
  return "";
}

function isEducation9DCode(value) {
  return /^9D\d+$/.test(normalizeScheduleCode(value));
}

function isNineDutyCode(value) {
  const code = normalizeScheduleCode(value);
  if (!code || isOrienteeCode(code) || code === "OT" || LEAVE_CODES.has(code)) return false;
  return code.startsWith("9") || NINE_DUTY_EXACT_CODES.has(code);
}

function ambulatoryNineOrienteePrefix(value) {
  const code = normalizeScheduleCode(value).replace(/[^A-Z0-9]/g, "");
  return AMBULATORY_NINE_ORIENTEE_PREFIXES.find((prefix) => code.startsWith(prefix)) || "";
}

function isOrienteeCode(value) {
  const code = normalizeScheduleCode(value).replace(/[^A-Z0-9]/g, "");
  if (!code || EXACT_NON_ORIENTEE_O_CODES.has(code) || OUT_OF_SERVICE_CODES.has(code)) return false;
  return code === "O" || /^O[A-Z0-9]*$/.test(code) || !!ambulatoryNineOrienteePrefix(code);
}

function isOutOfServiceCode(value) {
  return OUT_OF_SERVICE_CODES.has(normalizeScheduleCode(value));
}

function resolveOrienteeTrainerTarget(context = {}) {
  const value = context.orienteeCode != null ? context.orienteeCode : context.code;
  const code = normalizeScheduleCode(value).replace(/[^A-Z0-9]/g, "");
  const sourceRosterType = normalizeRosterType(
    context.sourceRosterType || context.sourceRoster || context.sourceArea || context.rosterType
  );
  const sourceShift = normalizeShift(context.sourceShift)
    || inferShiftFromSheetName(context.sourceSheetName || context.sheetName);
  const warnings = [];

  if (!isOrienteeCode(code)) {
    return {
      normalizedOrienteeCode: code,
      valid: false,
      canonical: false,
      sourceRosterType,
      sourceShift,
      targetArea: "",
      targetShift: "",
      trainerNumber: "",
      derivedTargetTrainerCode: "",
      targetResolutionType: "unsupported",
      specialTargetCode: null,
      orienteeMetadataNumber: "",
      targetCategory: null,
      targetDurationHours: null,
      usedAmbulatoryNightSyntax: false,
      selfAttendanceAllowed: false,
      warnings: ["not_orientee_code"],
    };
  }

  const nineOrienteePrefix = ambulatoryNineOrienteePrefix(code);
  if (nineOrienteePrefix === "9OS" || nineOrienteePrefix === "9OH") {
    return {
      normalizedOrienteeCode: code,
      valid: true,
      canonical: true,
      sourceRosterType,
      sourceShift,
      targetArea: "ambulatory",
      targetShift: "day",
      trainerNumber: "",
      derivedTargetTrainerCode: "",
      targetResolutionType: "self_attendance",
      specialTargetCode: null,
      orienteeMetadataNumber: "",
      targetCategory: "ambulatory",
      targetDurationHours: 9,
      usedAmbulatoryNightSyntax: false,
      selfAttendanceAllowed: true,
      warnings: [],
    };
  }

  const nineOrienteeTargetCode = nineOrienteePrefix ? AMBULATORY_NINE_ORIENTEE_TARGETS[nineOrienteePrefix] || null : null;
  if (nineOrienteeTargetCode) {
    return {
      normalizedOrienteeCode: code,
      valid: true,
      canonical: true,
      sourceRosterType,
      sourceShift,
      targetArea: "ambulatory",
      targetShift: "day",
      trainerNumber: "",
      derivedTargetTrainerCode: nineOrienteeTargetCode,
      targetResolutionType: "special_schedule_code",
      specialTargetCode: nineOrienteeTargetCode,
      orienteeMetadataNumber: "",
      targetCategory: "ambulatory",
      targetDurationHours: 9,
      usedAmbulatoryNightSyntax: false,
      selfAttendanceAllowed: false,
      warnings: [],
    };
  }

  const specialSupervisorMatch = code.match(/^O(\d+)(AD|DS|PD)$/);
  const ambulatoryExactTargetCode = sourceRosterType === "ambulatory"
    ? AMBULATORY_ORIENTEE_EXACT_TARGETS[code] || null
    : null;
  const specialTargetCode = specialSupervisorMatch?.[2]
    || (code === "OBR" ? "BR1" : null)
    || ambulatoryExactTargetCode;
  if (specialTargetCode) {
    const target = classifyScheduleCode(specialTargetCode, { rosterType: sourceRosterType });
    return {
      normalizedOrienteeCode: code,
      valid: true,
      canonical: true,
      sourceRosterType,
      sourceShift,
      targetArea: target.area || "unassigned",
      targetShift: target.shift || "",
      trainerNumber: "",
      derivedTargetTrainerCode: specialTargetCode,
      targetResolutionType: "special_schedule_code",
      specialTargetCode,
      orienteeMetadataNumber: specialSupervisorMatch?.[1] || "",
      targetCategory: target.category,
      targetDurationHours: target.durationHours,
      usedAmbulatoryNightSyntax: false,
      selfAttendanceAllowed: false,
      warnings: [],
    };
  }

  const plainMatch = code.match(/^O(\d*)$/);
  const routedDayMatch = code.match(/^O([CG])(\d*)$/);
  const routedNightPrefixMatch = code.match(/^ON([CG])(\d*)$/);
  const routedNightSuffixMatch = code.match(/^O([CG])N(\d*)$/);
  const syntaxMatch = plainMatch || routedDayMatch || routedNightPrefixMatch || routedNightSuffixMatch;

  if (!syntaxMatch) {
    return {
      normalizedOrienteeCode: code || "O",
      valid: false,
      canonical: false,
      sourceRosterType,
      sourceShift,
      targetArea: "",
      targetShift: "",
      trainerNumber: "",
      derivedTargetTrainerCode: "",
      targetResolutionType: "unsupported",
      specialTargetCode: null,
      orienteeMetadataNumber: "",
      targetCategory: null,
      targetDurationHours: null,
      usedAmbulatoryNightSyntax: false,
      selfAttendanceAllowed: false,
      warnings: ["unsupported_orientee_syntax"],
    };
  }

  const routeLetter = routedDayMatch?.[1]
    || routedNightPrefixMatch?.[1]
    || routedNightSuffixMatch?.[1]
    || "";
  const rawTrainerNumber = plainMatch?.[1]
    ?? routedDayMatch?.[2]
    ?? routedNightPrefixMatch?.[2]
    ?? routedNightSuffixMatch?.[2]
    ?? "";
  const trainerNumber = String(rawTrainerNumber).replace(/^0+/, "") || (rawTrainerNumber ? "0" : "");
  const hasNightSyntax = !!(routedNightPrefixMatch || routedNightSuffixMatch);
  const usedAmbulatoryNightSyntax = sourceRosterType === "ambulatory" && hasNightSyntax;
  let canonical = true;
  let targetArea = routeLetter === "C" ? "cc" : routeLetter === "G" ? "gc" : "";
  let targetShift = "";

  if (sourceRosterType === "cc" || sourceRosterType === "gc") {
    if (!targetArea) targetArea = sourceRosterType;
    targetShift = sourceShift;
    if (hasNightSyntax) {
      canonical = false;
      warnings.push("legacy_n_syntax_outside_ambulatory");
    }
    if (!targetShift) warnings.push("source_shift_unresolved");
  } else if (sourceRosterType === "ambulatory") {
    targetArea = targetArea || "unassigned";
    targetShift = hasNightSyntax ? "night" : "day";
    if (targetArea === "unassigned") warnings.push("target_area_unresolved");
  } else {
    targetArea = targetArea || "unassigned";
    targetShift = sourceShift;
    if (hasNightSyntax) {
      canonical = false;
      warnings.push("legacy_n_syntax_outside_ambulatory");
    }
    if (targetArea === "unassigned") warnings.push("target_area_unresolved");
    if (!targetShift) warnings.push("source_shift_unresolved");
  }

  if (!trainerNumber) warnings.push("trainer_number_missing");
  const derivedTargetTrainerCode = trainerNumber && (targetShift === "day" || targetShift === "night")
    && targetArea !== "unassigned"
    ? `${targetShift === "night" ? "N" : "D"}${trainerNumber}`
    : "";

  return {
    normalizedOrienteeCode: code || "O",
    valid: true,
    canonical,
    sourceRosterType,
    sourceShift,
    targetArea,
    targetShift,
    trainerNumber,
    derivedTargetTrainerCode,
    targetResolutionType: trainerNumber ? "numeric_trainer" : "unassigned",
    specialTargetCode: null,
    orienteeMetadataNumber: "",
    targetCategory: null,
    targetDurationHours: null,
    usedAmbulatoryNightSyntax,
    selfAttendanceAllowed: false,
    warnings,
  };
}

function parseOrienteeCode(value, context = {}) {
  const compatibilityShift = normalizeShift(
    context.sourceShift || context.currentShift || context.selectedShift
  );
  const resolved = resolveOrienteeTrainerTarget({
    orienteeCode: value,
    sourceRosterType: context.sourceRosterType || context.sourceArea || context.rosterType,
    sourceSheetName: context.sourceSheetName || context.sheetName,
    sourceShift: compatibilityShift,
  });
  const targetShift = resolved.targetShift || (resolved.valid ? compatibilityShift || "current" : "");
  return {
    isOrientee: isOrienteeCode(value),
    normalizedCode: resolved.normalizedOrienteeCode,
    trainerNumber: resolved.trainerNumber,
    targetArea: resolved.targetArea,
    targetShift,
    isCrossArea: resolved.targetArea === "cc" || resolved.targetArea === "gc",
    isUnassigned: !resolved.valid || !resolved.targetArea
      || resolved.targetArea === "unassigned" || !resolved.derivedTargetTrainerCode,
    valid: resolved.valid,
    canonical: resolved.canonical,
    derivedTargetTrainerCode: resolved.derivedTargetTrainerCode,
    targetResolutionType: resolved.targetResolutionType,
    specialTargetCode: resolved.specialTargetCode,
    orienteeMetadataNumber: resolved.orienteeMetadataNumber,
    targetCategory: resolved.targetCategory,
    targetDurationHours: resolved.targetDurationHours,
    selfAttendanceAllowed: resolved.selfAttendanceAllowed === true,
    warnings: resolved.warnings,
  };
}

function baseResult(code) {
  return {
    normalizedCode: code,
    recognized: false,
    classification: code ? "unknown" : "empty",
    shift: null,
    area: null,
    category: null,
    durationHours: null,
    isWorking: false,
    isOrientee: false,
    isLeave: false,
    isOutOfService: false,
    isNineDuty: false,
    isEducationDuty: false,
    displayLabel: code || "Off Duty",
  };
}

function classified(code, values) {
  return { ...baseResult(code), recognized: true, ...values };
}

function standardArea(rosterType) {
  const type = normalizeRosterType(rosterType);
  return type === "cc" || type === "gc" ? type : null;
}

function classifyScheduleCode(value, options = {}) {
  const code = normalizeScheduleCode(value);
  const compact = code.replace(/[-_/]/g, "");
  const rosterType = normalizeRosterType(options.rosterType || options.sourceRosterType);
  if (!code) return baseResult(code);

  // Owner-confirmed roster semantics. Recognition is not a timed assignment.
  if (code === "MS") return classified(code, {
    classification: "mid_shift", category: "mid_shift", area: standardArea(rosterType),
    durationHours: 12, isWorking: true, displayLabel: "MidShift", timingPolicy: "variable",
  });
  if (code === "P5" || code === "P17") return classified(code, {
    classification: "clinic", category: "pft", area: "ambulatory", shift: "day",
    durationHours: code === "P5" ? 9 : 12, isWorking: true, isNineDuty: code === "P5",
    displayLabel: "PFT", timingPolicy: "fixed",
  });
  if (code === "GOODLUCK") return classified(code, {
    classification: "last_working_day", category: "last_working_day",
    displayLabel: "Last Working Day", timingPolicy: "marker",
  });

  if (OUT_OF_SERVICE_CODES.has(code)) {
    return classified(code, {
      classification: "out_of_service",
      category: "out_of_service",
      isOutOfService: true,
      displayLabel: code === "PMAH" ? "PMAH - Out of Service" : "Graduation - Out of Service",
    });
  }

  if (code === "OR") {
    return classified(code, {
      classification: "operation_room_rotation",
      shift: "day",
      category: "operation_room_rotation",
      durationHours: 9,
      isWorking: true,
      isNineDuty: true,
      displayLabel: "Operation Room Rotation",
    });
  }
  if (code === "OT") {
    return classified(code, {
      classification: "overtime",
      category: "overtime",
      displayLabel: "Overtime",
    });
  }
  if (code === "OFF") {
    return classified(code, { classification: "off", category: "off", displayLabel: "Off Duty" });
  }

  if (LEAVE_CODES.has(code)) {
    return classified(code, {
      classification: "leave",
      category: "leave",
      isLeave: true,
      displayLabel: `${code} ${LEAVE_LABELS[code] || code}`,
    });
  }

  if (isOrienteeCode(code)) {
    const parsed = parseOrienteeCode(code, options);
    const targetShift = parsed.targetShift === "day" || parsed.targetShift === "night"
      ? parsed.targetShift
      : null;
    const targetArea = parsed.targetArea && parsed.targetArea !== "unassigned"
      ? parsed.targetArea
      : standardArea(rosterType);
    const durationHours = parsed.targetDurationHours || (targetShift ? 12 : null);
    return classified(code, {
      classification: "orientee",
      shift: targetShift,
      area: targetArea,
      category: "orientee",
      durationHours,
      isWorking: !!targetShift,
      isOrientee: true,
      displayLabel: code === "O" ? "Orientee" : `Orientee ${code}`,
      orientee: parsed,
    });
  }

  const composite = {
    DCC: { shift: "day", area: "cc", label: "CC Day" },
    NCC: { shift: "night", area: "cc", label: "CC Night" },
    DGC: { shift: "day", area: "gc", label: "GC Day" },
    NGC: { shift: "night", area: "gc", label: "GC Night" },
  }[compact];
  if (composite) {
    return classified(code, {
      classification: "composite_coverage",
      shift: composite.shift,
      area: composite.area,
      category: "coverage",
      durationHours: 12,
      isWorking: true,
      displayLabel: composite.label,
    });
  }

  const erMatch = compact.match(/^([DN])(4[0-5]|50)$/);
  if (erMatch) {
    return classified(code, {
      classification: "er_coverage",
      shift: erMatch[1] === "D" ? "day" : "night",
      area: "er",
      category: "coverage",
      durationHours: 12,
      isWorking: true,
      displayLabel: erMatch[2] === "50"
        ? `${code} CCTT + Bronch`
        : `${code} ER ${erMatch[1] === "D" ? "Day" : "Night"} Coverage`,
    });
  }

  if (/^DA\d*$/.test(compact)) {
    return classified(code, {
      classification: "respiratory_assistance",
      shift: "day",
      area: "respiratory_assistance",
      category: "respiratory_assistance",
      durationHours: 12,
      isWorking: true,
      displayLabel: "Respiratory Assistance",
    });
  }

  if (isEducation9DCode(code)) {
    return classified(code, {
      classification: "education_9d",
      shift: "day",
      area: "education",
      category: "education",
      durationHours: 9,
      isWorking: true,
      isNineDuty: true,
      isEducationDuty: true,
      displayLabel: `${code} Education Day`,
    });
  }

  if (code.startsWith("9")) {
    return classified(code, {
      classification: "nine_duty",
      shift: "day",
      category: "admin_day",
      durationHours: 9,
      isWorking: true,
      isNineDuty: true,
      displayLabel: `${code} Admin Day`,
    });
  }

  if (code === "ED") {
    return classified(code, {
      classification: "nine_duty_equivalent",
      shift: "day",
      category: "education_shift",
      durationHours: 9,
      isWorking: true,
      isNineDuty: true,
      displayLabel: "ED Education Day Shift",
    });
  }

  if (CLINIC_CODES[code]) {
    return classified(code, {
      classification: "clinic",
      shift: "day",
      area: "ambulatory",
      category: CLINIC_CODES[code].category,
      durationHours: 9,
      isWorking: true,
      isNineDuty: true,
      displayLabel: `${code} ${CLINIC_CODES[code].label}`,
    });
  }

  if (code === "AMB" || code === "AMBULATORY" || code.includes("AMBULATORY")) {
    return classified(code, {
      classification: "ambulatory",
      shift: "day",
      area: "ambulatory",
      category: "ambulatory",
      durationHours: 9,
      isWorking: true,
      displayLabel: "Ambulatory Shift",
    });
  }

  if (code === "CC" || code === "GC") {
    const area = code.toLowerCase();
    return classified(code, {
      classification: "area_day",
      shift: "day",
      area,
      category: "coverage",
      durationHours: 9,
      isWorking: true,
      displayLabel: `${code} ${code === "CC" ? "Critical" : "General"} Care Day Shift`,
    });
  }

  if (SUPERVISOR_DAY_CODES.has(code) || SUPERVISOR_NIGHT_CODES.has(code)) {
    const night = SUPERVISOR_NIGHT_CODES.has(code);
    return classified(code, {
      classification: "supervisor",
      shift: night ? "night" : "day",
      area: GC_SUPERVISOR_CODES.has(code) ? "gc" : standardArea(rosterType),
      category: night ? "supervisor_night" : "supervisor_day",
      durationHours: 12,
      isWorking: true,
      displayLabel: SUPERVISOR_LABELS[code],
    });
  }

  if (/^DC\d*$/.test(compact) || compact === "DC") {
    return classified(code, { classification: "coverage", shift: "day", area: "cc", category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} Critical Care Day Shift` });
  }
  if (/^NC\d*$/.test(compact) || compact === "NC") {
    return classified(code, { classification: "coverage", shift: "night", area: "cc", category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} Critical Care Night Shift` });
  }
  if (/^DG\d*$/.test(compact) || compact === "DG") {
    return classified(code, { classification: "coverage", shift: "day", area: "gc", category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} General Care Day Shift` });
  }
  if (/^NG\d*$/.test(compact) || compact === "NG") {
    return classified(code, { classification: "coverage", shift: "night", area: "gc", category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} General Care Night Shift` });
  }

  if (compact === "D" || /^D\d+$/.test(compact)) {
    const area = standardArea(rosterType);
    const areaLabel = area === "cc" ? "Critical Care " : area === "gc" ? "General Care " : rosterType === "ambulatory" ? "Ambulatory " : "";
    return classified(code, { classification: "standard_shift", shift: "day", area, category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} ${areaLabel}Day Shift` });
  }
  if (compact === "N" || /^N\d+$/.test(compact)) {
    const area = standardArea(rosterType);
    const areaLabel = area === "cc" ? "Critical Care " : area === "gc" ? "General Care " : rosterType === "ambulatory" ? "Ambulatory " : "";
    return classified(code, { classification: "standard_shift", shift: "night", area, category: "coverage", durationHours: 12, isWorking: true, displayLabel: `${code} ${areaLabel}Night Shift` });
  }

  if (code.startsWith("6")) {
    return classified(code, { classification: "short_day", shift: "day", category: "short_day", durationHours: 6, isWorking: true, displayLabel: `${code} Short Day` });
  }

  return baseResult(code);
}

function isCoverageCode(code, options) {
  const result = classifyScheduleCode(code, options);
  return result.isWorking && result.timingPolicy !== "variable" && !result.isOrientee && !result.isOutOfService;
}

function getShiftForCode(code, options) {
  return classifyScheduleCode(code, options).shift;
}

function getAreaForCode(code, rosterType) {
  return classifyScheduleCode(code, { rosterType }).area;
}

function getDutyDurationHours(code, options) {
  return classifyScheduleCode(code, options).durationHours;
}

function getDisplayLabelForCode(code, options) {
  return classifyScheduleCode(code, options).displayLabel;
}

function getAmbulatoryOperationalAssignments() {
  return Object.freeze(Object.keys(CLINIC_CODES).map((code) => {
    const classified = classifyScheduleCode(code, { rosterType: "ambulatory" });
    return Object.freeze({
      code,
      area: "ambulatory",
      category: classified.category,
      shift: classified.shift,
      durationHours: classified.durationHours,
      label: CLINIC_CODES[code].label,
      displayLabel: classified.displayLabel,
    });
  }));
}

function findFirstOutOfServiceDate(scheduleByDate) {
  if (!scheduleByDate || typeof scheduleByDate !== "object" || Array.isArray(scheduleByDate)) return null;
  const dates = Object.keys(scheduleByDate)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && isOutOfServiceCode(scheduleByDate[date]))
    .sort();
  if (!dates.length) return null;
  const effectiveDate = dates[0];
  return { effectiveDate, sourceCode: normalizeScheduleCode(scheduleByDate[effectiveDate]) };
}

function isDateOnOrAfterCutoff(date, cutoff) {
  const value = String(date || "").trim();
  const effectiveDate = String(cutoff && cutoff.effectiveDate || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && value >= effectiveDate;
}

module.exports = {
  EDUCATION_WEEKEND_MIN_9D_DAYS,
  classifyScheduleCode,
  educationWeekendWorkweekDateKeys,
  findFirstOutOfServiceDate,
  getAreaForCode,
  getDisplayLabelForCode,
  getAmbulatoryOperationalAssignments,
  getDutyDurationHours,
  getShiftForCode,
  isCoverageCode,
  isDateOnOrAfterCutoff,
  isEducation9DCode,
  isNineDutyCode,
  isOrienteeCode,
  isOutOfServiceCode,
  normalizeScheduleCode,
  parseOrienteeCode,
  resolveOrienteeTrainerTarget,
  weekendEducationBridgeDateKeys,
};
