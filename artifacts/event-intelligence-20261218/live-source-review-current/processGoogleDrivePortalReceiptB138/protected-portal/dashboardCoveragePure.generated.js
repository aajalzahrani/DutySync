var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// functions/shared/domain/scheduleCodes.js
var require_scheduleCodes = __commonJS({
  "functions/shared/domain/scheduleCodes.js"(exports2, module2) {
    "use strict";
    var OUT_OF_SERVICE_CODES = /* @__PURE__ */ new Set(["PMAH", "GRADUATION"]);
    var EXACT_NON_ORIENTEE_O_CODES = /* @__PURE__ */ new Set(["OR", "OT", "OFF"]);
    var LEAVE_CODES = /* @__PURE__ */ new Set([
      "R",
      "EL",
      "V",
      "EF",
      "EA",
      "HL",
      "ND",
      "FD",
      "RD",
      "PB9",
      "PB12",
      "SL",
      "TO",
      "PL",
      "BL",
      "STL",
      "EXL",
      "UL",
      "DL",
      "ML",
      "PTL",
      "MTL",
      "MTEL",
      "ACL",
      "MX",
      "GSO",
      "BLS",
      "NRP",
      "ACLS",
      "PALS"
    ]);
    var NINE_DUTY_EXACT_CODES = /* @__PURE__ */ new Set(["ED", "P1", "P5", "P7", "P11", "P15", "RH1", "BR1", "C1", "OR"]);
    var EDUCATION_WEEKEND_MIN_9D_DAYS = 3;
    var SUPERVISOR_DAY_CODES = /* @__PURE__ */ new Set(["DS", "AD", "PD", "GDS"]);
    var SUPERVISOR_NIGHT_CODES = /* @__PURE__ */ new Set(["NS", "AN", "PN", "GNS"]);
    var GC_SUPERVISOR_CODES = /* @__PURE__ */ new Set(["GDS", "GNS"]);
    var SUPERVISOR_LABELS = {
      DS: "Day Shift Supervisor",
      AD: "Adult Day Supervisor",
      PD: "Pediatric Day Supervisor",
      GDS: "GC Day Shift Supervisor",
      NS: "Night Shift Supervisor",
      AN: "Adult Night Supervisor",
      PN: "Pediatric Night Supervisor",
      GNS: "GC Night Shift Supervisor"
    };
    var CLINIC_CODES = {
      P1: { category: "pft", label: "PFT Clinic" },
      P7: { category: "pft", label: "PFT Clinic" },
      P11: { category: "pft", label: "PFT Clinic" },
      P15: { category: "pft", label: "PFT Clinic" },
      RH1: { category: "pr", label: "PR Clinic" },
      BR1: { category: "bronchoscopy", label: "Bronchoscopy Clinic" },
      C1: { category: "racd", label: "RACD Coordinator" }
    };
    var AMBULATORY_ORIENTEE_EXACT_TARGETS = Object.freeze({
      OBR1: "BR1",
      OP1: "P1",
      OP7: "P7",
      OP11: "P11",
      OP15: "P15",
      ORH1: "RH1",
      OAC1: "C1"
    });
    var AMBULATORY_NINE_ORIENTEE_PREFIXES = Object.freeze(["9OL", "9OR", "9OS", "9OH"]);
    var AMBULATORY_NINE_ORIENTEE_TARGETS = Object.freeze({
      "9OL": "9P",
      "9OR": "9DA"
    });
    var LEAVE_LABELS = {
      R: "Request Off",
      EL: "Emergency Leave",
      V: "Vacation",
      EF: "Eid AlFitr",
      EA: "Eid AlAdha",
      HL: "Hajj Leave",
      ND: "National Day",
      FD: "Foundation Day",
      RD: "Respiratory Day",
      PB9: "Pay Back",
      PB12: "Pay Back",
      SL: "Sick Leave",
      TO: "Time Owing",
      PL: "Professional Leave",
      BL: "Business Leave",
      STL: "Study Leave",
      EXL: "Examination Leave",
      UL: "Unpaid Leave",
      DL: "Death Leave",
      ML: "Marriage Leave",
      PTL: "Paternity Leave",
      MTL: "Maternity Leave",
      MTEL: "Maternity Extend Leave",
      ACL: "Accompany Leave",
      MX: "Official Mission",
      GSO: "General Staff Orientation",
      BLS: "Life Support",
      NRP: "Life Support",
      ACLS: "Life Support",
      PALS: "Life Support"
    };
    function normalizeScheduleCode2(value) {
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
    function educationWeekendWorkweekDateKeys(dateKey) {
      const parsed = parseDateKeyUtc(dateKey);
      if (!parsed) return [];
      const weekday = parsed.getUTCDay();
      if (weekday !== 5 && weekday !== 6) return [];
      const sundayOffset = weekday === 5 ? -5 : -6;
      return Array.from({ length: 5 }, (_, index) => addDateKeyDays(dateKey, sundayOffset + index));
    }
    function weekendEducationBridgeDateKeys2(dateKey) {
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
    function normalizeShift2(value) {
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
    function isEducation9DCode2(value) {
      return /^9D\d+$/.test(normalizeScheduleCode2(value));
    }
    function isNineDutyCode2(value) {
      const code = normalizeScheduleCode2(value);
      if (!code || isOrienteeCode2(code) || code === "OT" || LEAVE_CODES.has(code)) return false;
      return code.startsWith("9") || NINE_DUTY_EXACT_CODES.has(code);
    }
    function ambulatoryNineOrienteePrefix(value) {
      const code = normalizeScheduleCode2(value).replace(/[^A-Z0-9]/g, "");
      return AMBULATORY_NINE_ORIENTEE_PREFIXES.find((prefix) => code.startsWith(prefix)) || "";
    }
    function isOrienteeCode2(value) {
      const code = normalizeScheduleCode2(value).replace(/[^A-Z0-9]/g, "");
      if (!code || EXACT_NON_ORIENTEE_O_CODES.has(code) || OUT_OF_SERVICE_CODES.has(code)) return false;
      return code === "O" || /^O[A-Z0-9]*$/.test(code) || !!ambulatoryNineOrienteePrefix(code);
    }
    function isOutOfServiceCode2(value) {
      return OUT_OF_SERVICE_CODES.has(normalizeScheduleCode2(value));
    }
    function resolveOrienteeTrainerTarget2(context = {}) {
      const value = context.orienteeCode != null ? context.orienteeCode : context.code;
      const code = normalizeScheduleCode2(value).replace(/[^A-Z0-9]/g, "");
      const sourceRosterType = normalizeRosterType(
        context.sourceRosterType || context.sourceRoster || context.sourceArea || context.rosterType
      );
      const sourceShift = normalizeShift2(context.sourceShift) || inferShiftFromSheetName(context.sourceSheetName || context.sheetName);
      const warnings = [];
      if (!isOrienteeCode2(code)) {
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
          warnings: ["not_orientee_code"]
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
          warnings: []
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
          warnings: []
        };
      }
      const specialSupervisorMatch = code.match(/^O(\d+)(AD|DS|PD)$/);
      const ambulatoryExactTargetCode = sourceRosterType === "ambulatory" ? AMBULATORY_ORIENTEE_EXACT_TARGETS[code] || null : null;
      const specialTargetCode = specialSupervisorMatch?.[2] || (code === "OBR" ? "BR1" : null) || ambulatoryExactTargetCode;
      if (specialTargetCode) {
        const target = classifyScheduleCode2(specialTargetCode, { rosterType: sourceRosterType });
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
          warnings: []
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
          warnings: ["unsupported_orientee_syntax"]
        };
      }
      const routeLetter = routedDayMatch?.[1] || routedNightPrefixMatch?.[1] || routedNightSuffixMatch?.[1] || "";
      const rawTrainerNumber = plainMatch?.[1] ?? routedDayMatch?.[2] ?? routedNightPrefixMatch?.[2] ?? routedNightSuffixMatch?.[2] ?? "";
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
      const derivedTargetTrainerCode = trainerNumber && (targetShift === "day" || targetShift === "night") && targetArea !== "unassigned" ? `${targetShift === "night" ? "N" : "D"}${trainerNumber}` : "";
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
        warnings
      };
    }
    function parseOrienteeCode2(value, context = {}) {
      const compatibilityShift = normalizeShift2(
        context.sourceShift || context.currentShift || context.selectedShift
      );
      const resolved = resolveOrienteeTrainerTarget2({
        orienteeCode: value,
        sourceRosterType: context.sourceRosterType || context.sourceArea || context.rosterType,
        sourceSheetName: context.sourceSheetName || context.sheetName,
        sourceShift: compatibilityShift
      });
      const targetShift = resolved.targetShift || (resolved.valid ? compatibilityShift || "current" : "");
      return {
        isOrientee: isOrienteeCode2(value),
        normalizedCode: resolved.normalizedOrienteeCode,
        trainerNumber: resolved.trainerNumber,
        targetArea: resolved.targetArea,
        targetShift,
        isCrossArea: resolved.targetArea === "cc" || resolved.targetArea === "gc",
        isUnassigned: !resolved.valid || !resolved.targetArea || resolved.targetArea === "unassigned" || !resolved.derivedTargetTrainerCode,
        valid: resolved.valid,
        canonical: resolved.canonical,
        derivedTargetTrainerCode: resolved.derivedTargetTrainerCode,
        targetResolutionType: resolved.targetResolutionType,
        specialTargetCode: resolved.specialTargetCode,
        orienteeMetadataNumber: resolved.orienteeMetadataNumber,
        targetCategory: resolved.targetCategory,
        targetDurationHours: resolved.targetDurationHours,
        selfAttendanceAllowed: resolved.selfAttendanceAllowed === true,
        warnings: resolved.warnings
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
        displayLabel: code || "Off Duty"
      };
    }
    function classified(code, values) {
      return { ...baseResult(code), recognized: true, ...values };
    }
    function standardArea(rosterType) {
      const type = normalizeRosterType(rosterType);
      return type === "cc" || type === "gc" ? type : null;
    }
    function classifyScheduleCode2(value, options = {}) {
      const code = normalizeScheduleCode2(value);
      const compact = code.replace(/[-_/]/g, "");
      const rosterType = normalizeRosterType(options.rosterType || options.sourceRosterType);
      if (!code) return baseResult(code);
      if (code === "MS") return classified(code, {
        classification: "mid_shift",
        category: "mid_shift",
        area: standardArea(rosterType),
        durationHours: 12,
        isWorking: true,
        displayLabel: "MidShift",
        timingPolicy: "variable"
      });
      if (code === "P5" || code === "P17") return classified(code, {
        classification: "clinic",
        category: "pft",
        area: "ambulatory",
        shift: "day",
        durationHours: code === "P5" ? 9 : 12,
        isWorking: true,
        isNineDuty: code === "P5",
        displayLabel: "PFT",
        timingPolicy: "fixed"
      });
      if (code === "GOODLUCK") return classified(code, {
        classification: "last_working_day",
        category: "last_working_day",
        displayLabel: "Last Working Day",
        timingPolicy: "marker"
      });
      if (OUT_OF_SERVICE_CODES.has(code)) {
        return classified(code, {
          classification: "out_of_service",
          category: "out_of_service",
          isOutOfService: true,
          displayLabel: code === "PMAH" ? "PMAH - Out of Service" : "Graduation - Out of Service"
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
          displayLabel: "Operation Room Rotation"
        });
      }
      if (code === "OT") {
        return classified(code, {
          classification: "overtime",
          category: "overtime",
          displayLabel: "Overtime"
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
          displayLabel: `${code} ${LEAVE_LABELS[code] || code}`
        });
      }
      if (isOrienteeCode2(code)) {
        const parsed = parseOrienteeCode2(code, options);
        const targetShift = parsed.targetShift === "day" || parsed.targetShift === "night" ? parsed.targetShift : null;
        const targetArea = parsed.targetArea && parsed.targetArea !== "unassigned" ? parsed.targetArea : standardArea(rosterType);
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
          orientee: parsed
        });
      }
      const composite = {
        DCC: { shift: "day", area: "cc", label: "CC Day" },
        NCC: { shift: "night", area: "cc", label: "CC Night" },
        DGC: { shift: "day", area: "gc", label: "GC Day" },
        NGC: { shift: "night", area: "gc", label: "GC Night" }
      }[compact];
      if (composite) {
        return classified(code, {
          classification: "composite_coverage",
          shift: composite.shift,
          area: composite.area,
          category: "coverage",
          durationHours: 12,
          isWorking: true,
          displayLabel: composite.label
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
          displayLabel: erMatch[2] === "50" ? `${code} CCTT + Bronch` : `${code} ER ${erMatch[1] === "D" ? "Day" : "Night"} Coverage`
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
          displayLabel: "Respiratory Assistance"
        });
      }
      if (isEducation9DCode2(code)) {
        return classified(code, {
          classification: "education_9d",
          shift: "day",
          area: "education",
          category: "education",
          durationHours: 9,
          isWorking: true,
          isNineDuty: true,
          isEducationDuty: true,
          displayLabel: `${code} Education Day`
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
          displayLabel: `${code} Admin Day`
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
          displayLabel: "ED Education Day Shift"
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
          displayLabel: `${code} ${CLINIC_CODES[code].label}`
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
          displayLabel: "Ambulatory Shift"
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
          displayLabel: `${code} ${code === "CC" ? "Critical" : "General"} Care Day Shift`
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
          displayLabel: SUPERVISOR_LABELS[code]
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
    function isCoverageCode2(code, options) {
      const result = classifyScheduleCode2(code, options);
      return result.isWorking && result.timingPolicy !== "variable" && !result.isOrientee && !result.isOutOfService;
    }
    function getShiftForCode2(code, options) {
      return classifyScheduleCode2(code, options).shift;
    }
    function getAreaForCode2(code, rosterType) {
      return classifyScheduleCode2(code, { rosterType }).area;
    }
    function getDutyDurationHours2(code, options) {
      return classifyScheduleCode2(code, options).durationHours;
    }
    function getDisplayLabelForCode2(code, options) {
      return classifyScheduleCode2(code, options).displayLabel;
    }
    function getAmbulatoryOperationalAssignments2() {
      return Object.freeze(Object.keys(CLINIC_CODES).map((code) => {
        const classified2 = classifyScheduleCode2(code, { rosterType: "ambulatory" });
        return Object.freeze({
          code,
          area: "ambulatory",
          category: classified2.category,
          shift: classified2.shift,
          durationHours: classified2.durationHours,
          label: CLINIC_CODES[code].label,
          displayLabel: classified2.displayLabel
        });
      }));
    }
    function findFirstOutOfServiceDate2(scheduleByDate) {
      if (!scheduleByDate || typeof scheduleByDate !== "object" || Array.isArray(scheduleByDate)) return null;
      const dates = Object.keys(scheduleByDate).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && isOutOfServiceCode2(scheduleByDate[date])).sort();
      if (!dates.length) return null;
      const effectiveDate = dates[0];
      return { effectiveDate, sourceCode: normalizeScheduleCode2(scheduleByDate[effectiveDate]) };
    }
    function isDateOnOrAfterCutoff2(date, cutoff) {
      const value = String(date || "").trim();
      const effectiveDate = String(cutoff && cutoff.effectiveDate || "").trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(value) && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && value >= effectiveDate;
    }
    module2.exports = {
      EDUCATION_WEEKEND_MIN_9D_DAYS,
      classifyScheduleCode: classifyScheduleCode2,
      educationWeekendWorkweekDateKeys,
      findFirstOutOfServiceDate: findFirstOutOfServiceDate2,
      getAreaForCode: getAreaForCode2,
      getDisplayLabelForCode: getDisplayLabelForCode2,
      getAmbulatoryOperationalAssignments: getAmbulatoryOperationalAssignments2,
      getDutyDurationHours: getDutyDurationHours2,
      getShiftForCode: getShiftForCode2,
      isCoverageCode: isCoverageCode2,
      isDateOnOrAfterCutoff: isDateOnOrAfterCutoff2,
      isEducation9DCode: isEducation9DCode2,
      isNineDutyCode: isNineDutyCode2,
      isOrienteeCode: isOrienteeCode2,
      isOutOfServiceCode: isOutOfServiceCode2,
      normalizeScheduleCode: normalizeScheduleCode2,
      parseOrienteeCode: parseOrienteeCode2,
      resolveOrienteeTrainerTarget: resolveOrienteeTrainerTarget2,
      weekendEducationBridgeDateKeys: weekendEducationBridgeDateKeys2
    };
  }
});

// dashboardCoveragePure.entry.ts
var dashboardCoveragePure_entry_exports = {};
__export(dashboardCoveragePure_entry_exports, {
  getPeriodForDate: () => getPeriodForDate,
  normalizeBookingLeaveImpacts: () => normalizeBookingLeaveImpacts,
  normalizeCoverageEmployeeId: () => normalizeCoverageEmployeeId,
  selectAvailableShiftCodeTargets: () => selectAvailableShiftCodeTargets,
  selectCoverageDayFromDocuments: () => selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts: () => selectCoverageDayWithEventImpacts
});
module.exports = __toCommonJS(dashboardCoveragePure_entry_exports);

// functions/shared/roleAliases.json
var roleAliases_default = {
  owner: ["owner", "own", "admin"],
  operation: ["operation", "operations", "ops", "operator"],
  line_manager: ["line_manager", "linemanager", "line_manger", "lm", "manager"],
  supervisor: ["supervisor", "sup", "shift_supervisor"],
  orientee: ["orientee", "orientees", "trainee", "trainees", "student"],
  employee: ["employee", "emp", "staff", "user"]
};

// app/roles.ts
var canonicalRoles = ["employee", "orientee", "supervisor", "line_manager", "operation", "owner"];
var aliasMap = /* @__PURE__ */ new Map();
canonicalRoles.forEach((role) => {
  (roleAliases_default[role] || []).forEach((alias) => aliasMap.set(normalizeRoleToken(alias), role));
});
function normalizeRoleToken(role) {
  return String(role || "employee").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// app/scheduleCodeContract.ts
var import_scheduleCodes = __toESM(require_scheduleCodes());

// app/orienteeUtils.ts
function isOrienteeShiftCode(value) {
  return (0, import_scheduleCodes.isOrienteeCode)(value);
}

// app/dashboard/educationCalendarContext.ts
function normalizeIdentityPart(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}
function employeeIdentity(value, fallback) {
  const employeeId = normalizeIdentityPart(value.employeeIdNormalized || value.employeeId);
  if (employeeId) return `id:${employeeId}`;
  const name = normalizeIdentityPart(value.employeeName);
  return name ? `name:${name}:${fallback}` : "";
}
function compareByNameAndId(a, b) {
  const nameResult = String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en");
  if (nameResult) return nameResult;
  return String(a.employeeIdNormalized || a.employeeId || "").localeCompare(String(b.employeeIdNormalized || b.employeeId || ""), "en", { numeric: true });
}
function selectUniqueEducationStaff(staff, dateKey) {
  const seen = /* @__PURE__ */ new Set();
  const selected = [];
  (Array.isArray(staff) ? staff : []).forEach((member) => {
    if (member?.isExcluded || !(0, import_scheduleCodes.isEducation9DCode)(member?.shiftCode)) return;
    const memberDate = String(member?.date || "").trim();
    if (dateKey && memberDate && memberDate !== dateKey) return;
    const identity = employeeIdentity(member, "education");
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    selected.push(member);
  });
  return Object.freeze(selected.sort(compareByNameAndId));
}

// app/dashboard/coverage/coverageSelectors.ts
var UNAVAILABLE_EVENT_TYPES = /* @__PURE__ */ new Set(["sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave", "absence", "booking_leave"]);
var SUPPORT_EVENT_TYPES = /* @__PURE__ */ new Set(["overtime", "time_owing"]);
var COVERAGE_ADJUSTMENT_LABELS = {
  cc: "CC",
  gc: "GC",
  er: "ER",
  pft: "PFT Clinic",
  pr: "PR Clinic",
  bronchoscopy: "Bronchoscopy Clinic",
  racd: "RACD Coordinator",
  ambulatory: "Ambulatory Clinic",
  education: "Education"
};
var ACTIVE_EVENT_IMPACT_STATUSES = [
  "pending_operation_review",
  "approved_schedule_pending_update",
  "pending_line_manager_approval",
  "line_manager_approved",
  "schedule_updated_pending_line_manager_followup",
  "schedule_updated_pending_operation_closure",
  "schedule_updated_pending_line_manager_closure",
  "line_manager_followup_completed",
  "operation_closed",
  "line_manager_closed"
];
function safeNumber(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}
function sumDocs(docs, keys) {
  return docs.reduce((total, item) => total + keys.reduce((sum, key) => sum + safeNumber(item?.[key]), 0), 0);
}
function normalizeCoverageEmployeeId(value) {
  const cleaned = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return "";
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, "") : cleaned;
}
function coverageStaffKey(member) {
  const id = normalizeCoverageEmployeeId(member?.employeeIdNormalized || member?.employeeId);
  const name = String(member?.employeeName || member?.name || "").trim().toLowerCase().replace(/\s+/g, "_");
  const code = String(member?.shiftCode || "").trim().toUpperCase();
  return [id || name || "staff", code || "code"].join("|");
}
function isErCode50(code, rosterType = "") {
  const normalizedCode = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
  if (normalizedCode !== "D50" && normalizedCode !== "N50") return false;
  return (0, import_scheduleCodes.classifyScheduleCode)(normalizedCode, { rosterType }).area === "er";
}
function collectOnDutyStaff(docs, shift) {
  const field = shift === "night" ? "onDutyStaffNight" : "onDutyStaffDay";
  const seen = /* @__PURE__ */ new Set();
  const staff = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.[field]) ? coverageDocument[field] : [];
    list.forEach((item) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || "").trim();
      const employeeName = String(item?.employeeName || "").trim();
      const storedArea = String(item?.area || "").trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || "").trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || "").trim();
      const code50 = isErCode50(shiftCode, rosterType || storedArea);
      const classifiedShift = code50 ? (0, import_scheduleCodes.classifyScheduleCode)(shiftCode, { rosterType: rosterType || storedArea }).shift : "";
      if (!employeeName || !storedArea || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      if (code50 && classifiedShift && classifiedShift !== shift) return;
      const area = code50 ? "er" : storedArea;
      const key = `${area}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || "").trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType,
        area,
        areaLabel: code50 ? "ER" : String(item?.areaLabel || area).trim().toUpperCase(),
        category: code50 ? "er" : String(item?.category || area).trim().toLowerCase(),
        categoryLabel: code50 ? "ER" : String(item?.categoryLabel || item?.areaLabel || area).trim(),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || "").trim(),
        date: String(item?.date || coverageDocument?.date || "").trim()
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}
function collectLegacyErCode50Staff(docs, shift, existing) {
  const seen = new Set(existing.map((member) => coverageStaffKey(member)));
  const added = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    list.forEach((item) => {
      const shiftCode = String(item?.shiftCode || "").trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || "").trim();
      if (!isErCode50(shiftCode, rosterType || String(item?.area || "").trim())) return;
      const classified = (0, import_scheduleCodes.classifyScheduleCode)(shiftCode, { rosterType: rosterType || String(item?.area || "").trim() });
      if (classified.shift !== shift) return;
      const employeeName = String(item?.employeeName || "").trim();
      if (!employeeName) return;
      const member = {
        employeeId: String(item?.employeeId || "").trim(),
        employeeIdNormalized: String(item?.employeeIdNormalized || item?.employeeId || "").trim(),
        employeeName,
        rosterType,
        area: "er",
        areaLabel: "ER",
        category: "er",
        categoryLabel: "ER",
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || "").trim(),
        date: String(item?.date || coverageDocument?.date || "").trim()
      };
      const key = coverageStaffKey(member);
      if (seen.has(key)) return;
      seen.add(key);
      added.push(member);
    });
  });
  return added.sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}
function collectCoverageStaff(docs) {
  const seen = /* @__PURE__ */ new Set();
  const staff = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    list.forEach((item) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || "").trim();
      const employeeName = String(item?.employeeName || "").trim();
      const category = String(item?.category || item?.area || "").trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || "").trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || "").trim();
      if (!employeeName || !category || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      if (isErCode50(shiftCode, rosterType || category)) return;
      const key = `${category}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || "").trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || coverageDocument?.rosterType || "").trim(),
        area: String(item?.area || category).trim().toLowerCase(),
        areaLabel: String(item?.areaLabel || item?.area || category).trim().toUpperCase(),
        category,
        categoryLabel: String(item?.categoryLabel || category).trim(),
        shift: String(item?.shift || "").trim(),
        shiftCode,
        shiftLabel: String(item?.shiftLabel || "").trim(),
        date: String(item?.date || coverageDocument?.date || "").trim()
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}
function collectOrienteeStaff(docs) {
  const seen = /* @__PURE__ */ new Set();
  const canonicalIdentityCodes = /* @__PURE__ */ new Set();
  const staff = [];
  function identityCodeKey(item, coverageDocument) {
    const employeeId = normalizeCoverageEmployeeId(item?.employeeIdNormalized || item?.employeeId);
    const employeeName = String(item?.employeeName || "").trim().toLowerCase().replace(/\s+/g, " ");
    const orienteeCode = String(item?.orienteeCode || item?.shiftCode || "").trim().toUpperCase();
    const sourceRoster = String(item?.sourceRosterType || item?.rosterType || coverageDocument?.rosterType || "").trim().toLowerCase();
    const identity = employeeId ? `id:${employeeId}` : employeeName ? `name:${employeeName}:${sourceRoster || "unknown"}` : "";
    return identity && orienteeCode ? `${identity}|${orienteeCode}` : "";
  }
  function addItem(item, coverageDocument, source) {
    const employeeId = String(item?.employeeIdNormalized || item?.employeeId || "").trim();
    const employeeName = String(item?.employeeName || "").trim();
    const orienteeCode = String(item?.orienteeCode || item?.shiftCode || "").trim().toUpperCase();
    if (!employeeName || !orienteeCode) return;
    if (source === "legacy" && !isOrienteeShiftCode(orienteeCode)) return;
    const identityCode = identityCodeKey(item, coverageDocument);
    if (source === "legacy" && identityCode && canonicalIdentityCodes.has(identityCode)) return;
    if (source === "canonical" && identityCode) canonicalIdentityCodes.add(identityCode);
    const key = [
      employeeId || employeeName,
      orienteeCode,
      String(item?.trainerRosterType || item?.targetArea || "").trim().toLowerCase(),
      String(item?.trainerShift || item?.targetShift || "").trim().toLowerCase()
    ].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    staff.push({
      employeeId: String(item?.employeeId || "").trim(),
      employeeIdNormalized: employeeId,
      employeeName,
      rosterType: String(item?.rosterType || "").trim().toLowerCase(),
      sourceRosterType: String(item?.sourceRosterType || item?.rosterType || coverageDocument?.rosterType || "").trim().toLowerCase(),
      sourceCoverageDocId: String(item?.sourceCoverageDocId || item?.coverageDocumentId || coverageDocument?.coverageDocumentId || coverageDocument?.id || "").trim(),
      coverageDocumentId: String(item?.coverageDocumentId || item?.sourceCoverageDocId || coverageDocument?.coverageDocumentId || coverageDocument?.id || "").trim(),
      orienteeCode,
      trainerNumber: String(item?.trainerNumber || "").trim(),
      trainerScope: String(item?.trainerScope || "").trim().toLowerCase(),
      trainerRosterType: String(item?.trainerRosterType || "").trim().toLowerCase(),
      trainerShift: String(item?.trainerShift || "").trim().toLowerCase(),
      targetArea: String(item?.targetArea || "").trim().toLowerCase(),
      targetShift: String(item?.targetShift || "").trim().toLowerCase(),
      sourceShift: String(item?.sourceShift || item?.shift || coverageDocument?.shift || "").trim().toLowerCase(),
      date: String(item?.date || coverageDocument?.date || "").trim(),
      sourceSheetName: String(item?.sourceSheetName || "").trim(),
      derivedTargetTrainerCode: String(item?.derivedTargetTrainerCode || "").trim().toUpperCase(),
      targetResolutionType: String(item?.targetResolutionType || "").trim(),
      specialTargetCode: String(item?.specialTargetCode || "").trim().toUpperCase(),
      orienteeMetadataNumber: String(item?.orienteeMetadataNumber || "").trim(),
      targetCategory: String(item?.targetCategory || "").trim(),
      targetDurationHours: item?.targetDurationHours == null || item?.targetDurationHours === "" ? null : Number.isFinite(Number(item.targetDurationHours)) ? Number(item.targetDurationHours) : null,
      orienteeUnassigned: item?.orienteeUnassigned === true,
      shiftCode: String(item?.shiftCode || "").trim(),
      shiftLabel: String(item?.shiftLabel || "").trim()
    });
  }
  docs.forEach((coverageDocument) => {
    const canonical = Array.isArray(coverageDocument?.orienteeStaff) ? coverageDocument.orienteeStaff : [];
    canonical.forEach((item) => addItem(item, coverageDocument, "canonical"));
  });
  docs.forEach((coverageDocument) => {
    const legacy = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    legacy.forEach((item) => addItem(item, coverageDocument, "legacy"));
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}
function selectCoverageDayFromDocuments(input) {
  const activeShift = input.forcedShift ? input.forcedShift.toLowerCase() : input.date === input.currentSlot.date ? input.currentSlot.shift === "NIGHT" ? "night" : "day" : "day";
  const onDutyStaffDayBase = collectOnDutyStaff(input.docs, "day");
  const onDutyStaffNightBase = collectOnDutyStaff(input.docs, "night");
  const legacyErCode50Day = collectLegacyErCode50Staff(input.docs, "day", onDutyStaffDayBase);
  const legacyErCode50Night = collectLegacyErCode50Staff(input.docs, "night", onDutyStaffNightBase);
  const onDutyStaffDay = [...onDutyStaffDayBase, ...legacyErCode50Day].sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
  const onDutyStaffNight = [...onDutyStaffNightBase, ...legacyErCode50Night].sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
  const ccDay = sumDocs(input.docs, ["ccDay"]);
  const ccNight = sumDocs(input.docs, ["ccNight"]);
  const gcDay = sumDocs(input.docs, ["gcDay"]);
  const gcNight = sumDocs(input.docs, ["gcNight"]);
  const erDay = sumDocs(input.docs, ["erDay"]) + legacyErCode50Day.length;
  const erNight = sumDocs(input.docs, ["erNight"]) + legacyErCode50Night.length;
  return {
    date: input.date,
    activeShift,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    activePftClinic: sumDocs(input.docs, ["activePftClinic"]),
    activePrClinic: sumDocs(input.docs, ["activePrClinic"]),
    activeBronchoscopyClinic: sumDocs(input.docs, ["activeBronchoscopyClinic"]),
    activeAmbulatoryClinic: sumDocs(input.docs, ["activeAmbulatoryClinic"]),
    racdCoordinator: sumDocs(input.docs, ["racdCoordinator"]),
    educator9D: sumDocs(input.docs, ["educator9D"]),
    ccStaff: activeShift === "night" ? ccNight : ccDay,
    gcStaff: activeShift === "night" ? gcNight : gcDay,
    erStaff: activeShift === "night" ? erNight : erDay,
    onDutyStaffDay,
    onDutyStaffNight,
    coverageStaff: collectCoverageStaff(input.docs),
    orienteeStaff: collectOrienteeStaff(input.docs)
  };
}
function countCoverageDutyArea(list, area) {
  return list.filter((member) => String(member.area || "").toLowerCase() === area && !member.isExcluded).length;
}
function countCoverageCategory(list, category) {
  const target = String(category || "").toLowerCase();
  return list.filter((member) => String(member.category || member.area || "").toLowerCase() === target && !member.isExcluded).length;
}
function countCoverageEducator9D(list) {
  return selectUniqueEducationStaff(list).length;
}
function recalculateCoverageDay(day) {
  const ccDay = countCoverageDutyArea(day.onDutyStaffDay, "cc");
  const ccNight = countCoverageDutyArea(day.onDutyStaffNight, "cc");
  const gcDay = countCoverageDutyArea(day.onDutyStaffDay, "gc");
  const gcNight = countCoverageDutyArea(day.onDutyStaffNight, "gc");
  const erDay = countCoverageDutyArea(day.onDutyStaffDay, "er");
  const erNight = countCoverageDutyArea(day.onDutyStaffNight, "er");
  return {
    ...day,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === "night" ? ccNight : ccDay,
    gcStaff: day.activeShift === "night" ? gcNight : gcDay,
    erStaff: day.activeShift === "night" ? erNight : erDay,
    activePftClinic: countCoverageCategory(day.coverageStaff, "pft"),
    activePrClinic: countCoverageCategory(day.coverageStaff, "pr"),
    activeBronchoscopyClinic: countCoverageCategory(day.coverageStaff, "bronchoscopy"),
    activeAmbulatoryClinic: countCoverageCategory(day.coverageStaff, "ambulatory"),
    educator9D: countCoverageEducator9D(day.coverageStaff)
  };
}
function normalizeCoverageShift(value) {
  const shift = String(value || "").trim().toLowerCase();
  if (shift === "night" || shift === "n") return "night";
  if (shift === "day" || shift === "d") return "day";
  return "";
}
function normalizeCoverageEventArea(value) {
  const area = String(value || "").trim().toLowerCase();
  if (area === "critical_care") return "cc";
  if (area === "general_care") return "gc";
  if (area === "clinic") return "ambulatory";
  if (area === "cctt_bronch" || area === "cctt bronch" || area === "cctt+bronch" || area === "cctt + bronch") return "er";
  return area;
}
function coverageEventAppliesOnDate(event, date) {
  if (!ACTIVE_EVENT_IMPACT_STATUSES.includes(event.status)) return false;
  if (event.affectedDates.includes(date)) return true;
  return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
}
function eventMatchesMember(member, event) {
  const eventId = event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId);
  const memberId = normalizeCoverageEmployeeId(member.employeeIdNormalized || member.employeeId);
  if (eventId && memberId && eventId === memberId) return true;
  if (eventId) return false;
  const eventCode = String(event.originalShiftCode || "").trim().toUpperCase();
  return !!eventCode && String(member.shiftCode || "").trim().toUpperCase() === eventCode;
}
function eventImpactPersonKey(event, date, shift) {
  const id = event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId);
  const code = String(event.originalShiftCode || event.code || "").trim().toUpperCase();
  return `${date}|${shift}|${id || code || event.id}`;
}
function removeEventEmployee(list, event) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index >= 0) list.splice(index, 1);
}
function takeEventEmployee(list, event) {
  const index = list.findIndex((member2) => eventMatchesMember(member2, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}
function inferAreaFromShiftCode(code, fallback) {
  const base = normalizeCoverageEventArea(fallback);
  const result = (0, import_scheduleCodes.classifyScheduleCode)(code, { rosterType: base });
  if (["cc", "gc", "er", "ambulatory", "education"].includes(String(result.area || ""))) return result.area || base || "";
  return base || "";
}
function isClinicArea(area) {
  return ["pft", "pr", "bronchoscopy", "racd", "ambulatory", "educator9d", "education"].includes(String(area || "").toLowerCase());
}
function usesCoverageStaff(area) {
  return isClinicArea(area) || String(area || "").toLowerCase() === "cctt_bronch";
}
function eventCodePlacement(code, area, shift, rosterType = "") {
  const normalizedArea = normalizeCoverageEventArea(area);
  const classified = (0, import_scheduleCodes.classifyScheduleCode)(code, { rosterType: normalizedArea || String(rosterType || "").trim().toLowerCase() });
  if (classified.classification === "supervisor") {
    const supervisorShift = classified.shift === "night" ? "night" : classified.shift === "day" ? "day" : shift;
    return {
      usesCoverageStaff: true,
      category: supervisorShift === "night" ? "supervisorNight" : "supervisorDay",
      categoryLabel: supervisorShift === "night" ? "Supervisor Night" : "Supervisor Day"
    };
  }
  if (classified.classification === "clinic" && classified.category) {
    return {
      usesCoverageStaff: true,
      category: classified.category,
      categoryLabel: COVERAGE_ADJUSTMENT_LABELS[classified.category] || classified.displayLabel || coverageStaffAreaLabel(classified.category)
    };
  }
  if (usesCoverageStaff(normalizedArea)) {
    return {
      usesCoverageStaff: true,
      category: normalizedArea,
      categoryLabel: coverageStaffAreaLabel(normalizedArea)
    };
  }
  return {
    usesCoverageStaff: false,
    category: void 0,
    categoryLabel: void 0
  };
}
function coverageStaffAreaLabel(area) {
  return String(area || "").toLowerCase() === "cctt_bronch" ? "CCTT + Bronch" : String(area || "").toUpperCase();
}
function deduplicateStaff(staff) {
  const seen = /* @__PURE__ */ new Set();
  return staff.filter((member) => {
    const key = coverageStaffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function sortStaffMembers(staff) {
  return [...staff].sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}
function readEventImpactMillis(value) {
  if (!value) return 0;
  const candidate = value;
  if (typeof candidate?.toMillis === "function") return Number(candidate.toMillis()) || 0;
  if (typeof candidate?.seconds === "number") return Number(candidate.seconds) * 1e3;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}
function eventImpactSequence(event) {
  const sequence = Number(event.codeChangeSequence);
  return Number.isInteger(sequence) && sequence > 0 ? sequence : 0;
}
function orderedCoverageEventImpacts(events) {
  return [...events].sort((left, right) => {
    const leftUnavailable = UNAVAILABLE_EVENT_TYPES.has(left.eventType) ? 1 : 0;
    const rightUnavailable = UNAVAILABLE_EVENT_TYPES.has(right.eventType) ? 1 : 0;
    if (leftUnavailable !== rightUnavailable) return leftUnavailable - rightUnavailable;
    if (left.eventType === "code_change" && right.eventType === "code_change") {
      const leftSequence = eventImpactSequence(left);
      const rightSequence = eventImpactSequence(right);
      if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      if (leftSequence && !rightSequence) return 1;
      if (!leftSequence && rightSequence) return -1;
    }
    return readEventImpactMillis(left.createdAt) - readEventImpactMillis(right.createdAt) || String(left.id || "").localeCompare(String(right.id || ""), "en");
  });
}
function selectCoverageDayWithEventImpacts(day, events) {
  if (!events.length) return { ...day };
  const dayStaff = [...day.onDutyStaffDay];
  const nightStaff = [...day.onDutyStaffNight];
  const coverageStaff = [...day.coverageStaff];
  const baseRacdCoverageCount = countCoverageCategory(day.coverageStaff, "racd");
  const consumedUnavailableEvents = /* @__PURE__ */ new Set();
  orderedCoverageEventImpacts(events).forEach((event) => {
    if (!coverageEventAppliesOnDate(event, day.date)) return;
    const shift = normalizeCoverageShift(event.shift);
    if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === "code_change")) return;
    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      const eventKey = eventImpactPersonKey(event, day.date, shift || "any");
      if (consumedUnavailableEvents.has(eventKey)) return;
      consumedUnavailableEvents.add(eventKey);
      if (shift === "night") removeEventEmployee(nightStaff, event);
      else if (shift === "day") removeEventEmployee(dayStaff, event);
      else {
        removeEventEmployee(dayStaff, event);
        removeEventEmployee(nightStaff, event);
      }
      removeEventEmployee(coverageStaff, event);
      return;
    }
    if (event.eventType === "code_change") {
      if (!shift) return;
      const sourceList = shift === "night" ? nightStaff : dayStaff;
      const dutyMember = takeEventEmployee(sourceList, event);
      const categoryMember = takeEventEmployee(coverageStaff, event);
      const member = dutyMember || categoryMember;
      if (!member) return;
      const nextCode = event.newShiftCode || event.code || member.shiftCode;
      const nextArea = inferAreaFromShiftCode(nextCode, event.area || member.area);
      const placement = eventCodePlacement(nextCode, nextArea, shift, member.rosterType);
      const updated = {
        ...member,
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: placement.category,
        categoryLabel: placement.categoryLabel,
        shift,
        shiftCode: nextCode,
        shiftLabel: `${nextCode} ${event.eventTypeLabel || "Code Change"}`.trim()
      };
      (placement.usesCoverageStaff ? coverageStaff : sourceList).push(updated);
      return;
    }
    if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
      const nextArea = normalizeCoverageEventArea(event.area || inferAreaFromShiftCode(event.code, ""));
      if (!nextArea) return;
      const member = {
        employeeId: event.employeeId || event.employeeIdNormalized,
        employeeIdNormalized: event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId),
        employeeName: event.employeeName || "Employee",
        rosterType: "event",
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: usesCoverageStaff(nextArea) ? nextArea : void 0,
        categoryLabel: usesCoverageStaff(nextArea) ? coverageStaffAreaLabel(nextArea) : void 0,
        shift,
        shiftCode: event.code || event.eventTypeLabel,
        shiftLabel: event.eventTypeLabel,
        adjustmentStatus: "manual"
      };
      (usesCoverageStaff(nextArea) ? coverageStaff : shift === "night" ? nightStaff : dayStaff).push(member);
    }
  });
  const projectedCoverageStaff = sortStaffMembers(deduplicateStaff(coverageStaff));
  const racdCoverageDelta = countCoverageCategory(projectedCoverageStaff, "racd") - baseRacdCoverageCount;
  return recalculateCoverageDay({
    ...day,
    racdCoordinator: Math.max(0, safeNumber(day.racdCoordinator) + racdCoverageDelta),
    onDutyStaffDay: sortStaffMembers(deduplicateStaff(dayStaff)),
    onDutyStaffNight: sortStaffMembers(deduplicateStaff(nightStaff)),
    coverageStaff: projectedCoverageStaff
  });
}

// app/usePeriodCalculation.ts
var PERIOD_DAYS = 42;
var MS_PER_DAY = 864e5;
var MS_PER_PERIOD = PERIOD_DAYS * MS_PER_DAY;
var ANCHOR_P1_START = new Date(2026, 0, 11);
function cleanDate(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function absIndex(date) {
  return Math.floor((cleanDate(date).getTime() - ANCHOR_P1_START.getTime()) / MS_PER_PERIOD);
}
function periodStartDate(idx) {
  return new Date(ANCHOR_P1_START.getTime() + idx * MS_PER_PERIOD);
}
function periodEndDate(idx) {
  return new Date(ANCHOR_P1_START.getTime() + idx * MS_PER_PERIOD + (PERIOD_DAYS - 1) * MS_PER_DAY);
}
function firstAbsIndexOfYear(year) {
  const jan1 = new Date(year, 0, 1);
  const jan1Idx = absIndex(jan1);
  const jan1Start = periodStartDate(jan1Idx);
  return jan1Start.getFullYear() === year ? jan1Idx : jan1Idx + 1;
}
function getPeriodForDate(input) {
  const date = typeof input === "string" ? /* @__PURE__ */ new Date(`${input}T00:00:00`) : input;
  const idx = absIndex(date);
  const start = periodStartDate(idx);
  const end = periodEndDate(idx);
  const year = start.getFullYear();
  const firstIdx = firstAbsIndexOfYear(year);
  const period = idx - firstIdx + 1;
  return { period, year, startDate: start, endDate: end, label: `Period ${period} ${year}` };
}

// app/leaveTypes.ts
var BOOKING_LEAVE_TYPES = [
  "Eid AlFitr",
  "Eid Aladha",
  "Annual Leave",
  "National Day",
  "Saudi Foundation Day",
  "Professional Leave",
  "Marriage Leave",
  "Paternity Leave",
  "Maternity Leave",
  "Maternity Extended Leave",
  "Study Examination Leave",
  "Business Leave",
  "Hajj Leave",
  "Unpaid Leave",
  "Deputation Leave"
];
var LEAVE_ABBREVIATIONS = {
  "Eid AlFitr": "EF",
  "Eid Aladha": "EA",
  "Annual Leave": "V",
  "National Day": "ND",
  "Saudi Foundation Day": "FD",
  "Professional Leave": "PL",
  "Marriage Leave": "ML",
  "Paternity Leave": "PTL",
  "Maternity Leave": "MTL",
  "Maternity Extended Leave": "MTEL",
  "Study Examination Leave": "EXL",
  "Business Leave": "BL",
  "Hajj Leave": "HL",
  "Unpaid Leave": "UL",
  "Deputation Leave": "DL"
};
var NORMALIZED_LEAVE_LOOKUP = /* @__PURE__ */ new Map();
BOOKING_LEAVE_TYPES.forEach((type) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(type), type);
});
[
  ["eid fitr", "Eid AlFitr"],
  ["eid al fitr", "Eid AlFitr"],
  ["eid alfitr", "Eid AlFitr"],
  ["eid holiday leave", "Eid AlFitr"],
  ["eid adha", "Eid Aladha"],
  ["eid al adha", "Eid Aladha"],
  ["eid aladha", "Eid Aladha"],
  ["annual", "Annual Leave"],
  ["annual vacation", "Annual Leave"],
  ["vacation", "Annual Leave"],
  ["national", "National Day"],
  ["founding day", "Saudi Foundation Day"],
  ["foundation day", "Saudi Foundation Day"],
  ["saudi founding day", "Saudi Foundation Day"],
  ["study leave", "Study Examination Leave"],
  ["exam leave", "Study Examination Leave"],
  ["examination leave", "Study Examination Leave"],
  ["educational day", "Study Examination Leave"],
  ["unpaid", "Unpaid Leave"],
  ["unpaid leave", "Unpaid Leave"],
  ["deputation", "Deputation Leave"],
  ["business", "Business Leave"],
  ["hajj", "Hajj Leave"]
].forEach(([alias, official]) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(alias), official);
});
Object.entries(LEAVE_ABBREVIATIONS).forEach(([type, code]) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(code), type);
});
NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey("STL"), "Study Examination Leave");
var MISSING_BOOKING_LEAVE_ABBREVIATIONS = BOOKING_LEAVE_TYPES.filter((type) => !LEAVE_ABBREVIATIONS[type]);
function normalizeLeaveTypeName(value) {
  const key = normalizeLeaveKey(value);
  return NORMALIZED_LEAVE_LOOKUP.get(key) || "";
}
function getLeaveAbbreviation(value) {
  const official = normalizeLeaveTypeName(value);
  return official ? LEAVE_ABBREVIATIONS[official] : "";
}
function normalizeLeaveKey(value) {
  return String(value || "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

// app/bookingScheduleImpact.ts
var APPROVED_BOOKING_STATUSES = /* @__PURE__ */ new Set(["approved", "confirmed", "accepted", "completed"]);
var BLOCKED_BOOKING_STATUSES = /* @__PURE__ */ new Set(["pending", "rejected", "cancelled", "canceled", "withdrawn", "draft", "deleted", "confirmationsent"]);
function normalizeImpactEmployeeId(value) {
  return String(value || "").replace(/[^\d]/g, "").replace(/^0+/, "").trim();
}
function isApprovedBookingStatus(status) {
  const key = normalizeStatusKey(status);
  if (!key || BLOCKED_BOOKING_STATUSES.has(key)) return false;
  return APPROVED_BOOKING_STATUSES.has(key) || key.includes("approved") || key.includes("confirmed");
}
function normalizeBookingLeaveImpacts(id, raw) {
  if (!isApprovedBookingStatus(raw?.status)) return [];
  const employeeId = String(raw?.employeeId || raw?.targetEmployeeId || "").trim();
  const employeeIdNormalized = normalizeImpactEmployeeId(raw?.employeeIdNormalized || employeeId);
  if (!employeeId && !employeeIdNormalized) return [];
  const segments = normalizeBookingSegments(raw);
  return segments.flatMap((segment, index) => {
    const leaveName = normalizeLeaveTypeName(segment.vacationType);
    const leaveCodeValue = getLeaveAbbreviation(leaveName);
    if (!leaveName || !leaveCodeValue) return [];
    if (!segment.from || !segment.to) return [];
    const affectedDates = enumerateDates(segment.from, segment.to);
    if (!affectedDates.length) return [];
    return [{
      id: `booking_${id}_${index}`,
      employeeId,
      employeeIdNormalized,
      employeeName: String(raw?.employeeName || raw?.employee || raw?.fullName || "Employee").trim(),
      eventType: "booking_leave",
      eventTypeLabel: leaveName,
      status: "operation_closed",
      startDate: segment.from,
      endDate: segment.to,
      affectedDates,
      shift: normalizeShift(raw?.shift || segment.shift || ""),
      area: normalizeArea(raw?.area || raw?.rosterType || raw?.scheduleArea || ""),
      originalShiftCode: "",
      newShiftCode: "",
      code: leaveCodeValue,
      hours: 0,
      notes: "Confirmed Booking Leave",
      createdByName: String(raw?.confirmedByName || raw?.createdByName || "").trim(),
      updatedAt: raw?.confirmedAt || raw?.updatedAt || raw?.createdAt || null
    }];
  });
}
function normalizeBookingSegments(raw) {
  const segments = Array.isArray(raw?.segments) ? raw.segments : Array.isArray(raw?.vacationDetails) ? raw.vacationDetails : [];
  return segments.map((segment) => ({
    vacationType: normalizeLeaveTypeName(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType) || String(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType || "").trim(),
    from: normalizeDate(segment?.from || segment?.startDate || raw?.startDate || raw?.from),
    to: normalizeDate(segment?.to || segment?.endDate || raw?.endDate || raw?.to || segment?.from || segment?.startDate),
    shift: normalizeShift(segment?.shift || segment?.shiftType || raw?.shift || "")
  }));
}
function normalizeDate(value) {
  if (!value) return "";
  if (typeof value === "string") return value.includes("T") ? value.slice(0, 10) : value.slice(0, 10);
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === "number") return new Date(value.seconds * 1e3).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}
function normalizeStatusKey(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}
function normalizeShift(value) {
  const shift = String(value || "").trim().toLowerCase();
  if (shift === "day" || shift === "d") return "day";
  if (shift === "night" || shift === "n") return "night";
  return "";
}
function normalizeArea(value) {
  const area = String(value || "").trim().toLowerCase();
  if (area === "critical_care" || area === "critical care") return "cc";
  if (area === "general_care" || area === "general care") return "gc";
  if (area === "clinic" || area === "clinics" || area === "amb") return "ambulatory";
  return area;
}
function enumerateDates(startIso, endIso) {
  if (!isIsoDate(startIso)) return [];
  const dates = [];
  const end = isIsoDate(endIso) ? endIso : startIso;
  let cursor = parseIsoDate(startIso);
  const last = parseIsoDate(end);
  for (; cursor <= last; cursor = addDays(cursor, 1)) dates.push(toIsoDate(cursor));
  return dates;
}
function parseIsoDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}
function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

// app/events/eventTypes.ts
var EVENT_TYPE_OPTIONS = [
  { key: "sick_leave", label: "Sick Leave", icon: "medkit-outline" },
  { key: "emergency_leave", label: "Emergency Leave", icon: "alert-circle-outline" },
  { key: "annual_leave", label: "Annual Leave", icon: "calendar-outline" },
  { key: "death_leave", label: "Death Leave", icon: "ribbon-outline" },
  { key: "accompany_leave", label: "Accompany Leave", icon: "people-outline" },
  { key: "absence", label: "Absence", icon: "person-remove-outline" },
  { key: "code_change", label: "Code Change", icon: "swap-horizontal-outline" },
  { key: "early_leave", label: "Early Leave", icon: "exit-outline" },
  { key: "late_coming", label: "Late Coming", icon: "time-outline" },
  { key: "overtime", label: "Overtime", icon: "add-circle-outline" },
  { key: "time_owing", label: "Time Owing", icon: "hourglass-outline" }
];
var RECOGNIZED_EVENT_TYPES = new Set(EVENT_TYPE_OPTIONS.map((item) => item.key));
function normalizeEmployeeId(value) {
  const raw = String(value || "").trim();
  const normalized = raw.replace(/^0+/, "");
  return normalized || (raw ? "0" : "");
}

// app/events/operationalCodeCatalog.ts
var SUPERVISOR_CODES_BY_GROUP = Object.freeze({
  cc: Object.freeze({
    day: Object.freeze(["AD", "PD", "DS"]),
    night: Object.freeze(["AN", "PN", "NS"])
  }),
  gc: Object.freeze({
    day: Object.freeze(["DS", "GDS"]),
    night: Object.freeze(["NS", "GNS"])
  })
});
function normalizeGroup(value) {
  const group = String(value || "").trim().toLowerCase();
  if (group === "cc" || group === "critical_care" || group === "critical care") return "cc";
  if (group === "gc" || group === "general_care" || group === "general care") return "gc";
  if (group === "er" || group === "cctt_bronch" || group === "cctt bronch" || group === "cctt+bronch" || group === "cctt + bronch") return "er";
  return "";
}
function specialtyForCode(code) {
  return code === "D50" || code === "N50" ? "cctt_bronch" : null;
}
function resolveOperationalCodeIdentity(value, context = {}) {
  const code = (0, import_scheduleCodes.normalizeScheduleCode)(value);
  const sourceGroup = normalizeGroup(context.sourceGroup || context.rosterType);
  const classified = (0, import_scheduleCodes.classifyScheduleCode)(code, { rosterType: sourceGroup || String(context.rosterType || "") });
  const group = normalizeGroup(classified.area || sourceGroup);
  const shift = classified.shift === "day" || classified.shift === "night" ? classified.shift : "";
  const specialty = specialtyForCode(code);
  const displayLabel = String(classified.displayLabel || code || "Off Duty").trim();
  return Object.freeze({
    code,
    shift,
    group,
    specialty,
    classification: String(classified.classification || "").trim(),
    displayLabel,
    isWorking: classified.isWorking === true,
    isSupervisor: classified.classification === "supervisor",
    occupancyKey: group && code ? `${group}|${code}` : ""
  });
}
function buildSupervisorAssignmentTargets(shift) {
  const groups = ["cc", "gc"];
  return groups.flatMap((group) => SUPERVISOR_CODES_BY_GROUP[group][shift].map((code) => {
    const identity = resolveOperationalCodeIdentity(code, { sourceGroup: group });
    if (!identity.isSupervisor || identity.shift !== shift || identity.group !== group) {
      throw new Error(`Supervisor code contract mismatch for ${group}|${code}`);
    }
    return Object.freeze({
      key: `${group}|${code}`,
      code,
      shift,
      group,
      groupLabel: group === "cc" ? "Critical Care" : "General Care",
      label: identity.displayLabel
    });
  }));
}

// app/events/shiftCodeAvailability.ts
var AREA_LABELS = {
  cc: "Critical Care",
  gc: "General Care",
  er: "ER",
  cctt_bronch: "CCTT + Bronch",
  ambulatory: "Ambulatory"
};
function codeRange(prefix, start, end) {
  return Array.from({ length: end - start + 1 }, (_, index) => `${prefix}${start + index}`);
}
function buildAssignableShiftCodeTargets(shift, options = {}) {
  const prefix = shift === "night" ? "N" : "D";
  const groups = [
    { area: "cc", codes: codeRange(prefix, 1, 39) },
    { area: "gc", codes: codeRange(prefix, 1, 30) },
    { area: "er", codes: [...codeRange(prefix, 40, 45), `${prefix}50`] }
  ];
  const numericTargets = groups.flatMap(({ area, codes }) => codes.map((code) => ({
    key: `${area}|${code}`,
    area,
    areaLabel: AREA_LABELS[area],
    code,
    shift,
    label: code === `${prefix}50` ? `${code} - CCTT + Bronch` : `${code} - ${AREA_LABELS[area]}`,
    kind: "coverage"
  })));
  const ambulatoryTargets = options.includeAmbulatoryCodeChange === true && shift === "day" ? (0, import_scheduleCodes.getAmbulatoryOperationalAssignments)().map((assignment) => ({
    key: `${assignment.area}|${assignment.code}`,
    area: assignment.area,
    areaLabel: AREA_LABELS.ambulatory,
    code: assignment.code,
    shift: "day",
    label: `${assignment.code} - ${assignment.label}`,
    kind: "coverage"
  })) : [];
  const baseTargets = [...numericTargets, ...ambulatoryTargets];
  if (options.includeSupervisor !== true) return baseTargets;
  const supervisorTargets = buildSupervisorAssignmentTargets(shift).map((target) => ({
    key: target.key,
    area: target.group,
    areaLabel: `${target.groupLabel} \xB7 Supervisor`,
    code: target.code,
    shift,
    label: `${target.code} \xB7 ${target.groupLabel}`,
    kind: "supervisor"
  }));
  return [...baseTargets, ...supervisorTargets];
}
function memberShift(member) {
  const explicit = String(member.shift || "").trim().toLowerCase();
  if (explicit === "day" || explicit === "night") return explicit;
  const classified = (0, import_scheduleCodes.classifyScheduleCode)(member.shiftCode, { rosterType: member.rosterType || member.area });
  return classified.shift === "night" ? "night" : classified.shift === "day" ? "day" : "";
}
function memberArea(member) {
  const code = (0, import_scheduleCodes.normalizeScheduleCode)(member.shiftCode);
  const classified = (0, import_scheduleCodes.classifyScheduleCode)(code, { rosterType: member.rosterType || member.area });
  if (classified.area === "cc" || classified.area === "gc" || classified.area === "er" || classified.area === "ambulatory") return classified.area;
  const explicit = String(member.area || member.category || "").trim().toLowerCase();
  if (explicit === "cctt_bronch" && (code === "D50" || code === "N50")) return "er";
  if (explicit === "cc" || explicit === "gc" || explicit === "er" || explicit === "cctt_bronch" || explicit === "ambulatory") return explicit;
  return "";
}
function usedTargetKeys(day, shift, excludedEmployeeId = "") {
  const excluded = normalizeEmployeeId(excludedEmployeeId);
  const list = [
    ...shift === "night" ? day.onDutyStaffNight || [] : day.onDutyStaffDay || [],
    ...day.coverageStaff || []
  ];
  const used = /* @__PURE__ */ new Set();
  list.forEach((member) => {
    if (member.isExcluded) return;
    const employeeId = normalizeEmployeeId(member.employeeIdNormalized || member.employeeId);
    if (excluded && employeeId === excluded) return;
    if (memberShift(member) !== shift) return;
    const area = memberArea(member);
    const code = (0, import_scheduleCodes.normalizeScheduleCode)(member.shiftCode);
    if (!area || !code) return;
    used.add(`${area}|${code}`);
  });
  return used;
}
function selectAvailableShiftCodeTargets(input) {
  const targets = buildAssignableShiftCodeTargets(input.shift, {
    includeSupervisor: input.includeSupervisor === true,
    includeAmbulatoryCodeChange: input.includeAmbulatoryCodeChange === true
  });
  if (!input.days.length) return [];
  const usedByDay = input.days.map((day) => usedTargetKeys(day, input.shift, input.excludedEmployeeId));
  return targets.filter((target) => usedByDay.every((used) => !used.has(target.key)) && input.days.every((day) => !day.projectionTotalsAuthoritative || !day.availableCodeKeys || day.availableCodeKeys[input.shift].includes(target.key)));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  getPeriodForDate,
  normalizeBookingLeaveImpacts,
  normalizeCoverageEmployeeId,
  selectAvailableShiftCodeTargets,
  selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts
});
