'use strict';
const {detectRosterType}=require('./rosterSync');
const {isPersonnelFileName}=require('./personnelFileSync');
const {STAFF_DATA_ROSTER_TYPE,ORIENTEE_DATA_ROSTER_TYPE,isStaffDataFileName,isOrienteeDataFileName}=require('./staffDirectorySync');
const PERSONNEL_FILE_ROSTER_TYPE='personnel_file';
function normalizeRosterTypeKey(value) {
  const v = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "personnel_file" || v === "personnel_files" || v === "personal_file" || v === "personal_files" || v === "pf" || v === "files") return "personnel_file";
  if (v === "staff_data" || v === "staff" || v === "staff_directory" || v === "staffdata") return STAFF_DATA_ROSTER_TYPE;
  if (v === "orientee_data" || v === "orientee" || v === "orientee_directory" || v === "orienteedata") return ORIENTEE_DATA_ROSTER_TYPE;
  if (v === "cc" || v === "critical_care" || v === "criticalcare") return "cc";
  if (v === "gc" || v === "general_care" || v === "generalcare") return "gc";
  if (v === "ambulatory" || v === "amb" || v === "ambulatory_ed_tech" || v === "ed" || v === "education") return "ambulatory";
  if (v === "admin" || v === "oncall" || v === "on_call" || v === "admin_on_call") return "admin";
  return "";
}

function decodeOneDriveFileName(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch  {
    return raw;
  }
}

function getBaseFileName(value) {
  const decoded = decodeOneDriveFileName(value);
  return decoded.split(/[\\/]/).pop().trim();
}

function normalizeClassificationFileName(value) {
  const base = getBaseFileName(value).replace(/\.[^.]+$/, "");
  const lower = base.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]+/g, "");
  const words = lower.replace(/[^a-z0-9]+/g, " ").trim();
  return { base, lower, compact, words };
}

function classifyScheduleRosterTypeFromFileName(fileName) {
  const { lower, compact, words } = normalizeClassificationFileName(fileName);
  if (!compact) return "";

  if (compact.includes("criticalcare") || /(^|\s)cc(\s|$)/.test(words)) return "cc";
  if (compact.includes("generalcare") || /(^|\s)gc(\s|$)/.test(words)) return "gc";
  if (compact.includes("ambulatory") || /(^|\s)amb(\s|$)/.test(words) || compact.includes("education") || /(^|\s)ed(\s|$)/.test(words) || compact.includes("edtech")) return "ambulatory";
  if (compact.includes("admin") || compact.includes("oncall") || compact.includes("oncall".replace(/[^a-z0-9]+/g, "")) || lower.includes("on call")) return "admin";

  return normalizeRosterTypeKey(detectRosterType(fileName, ""));
}

function classifyOneDriveFile(input = {}) {
  const rawFileName = String(input.fileName || input.name || "").trim();
  const fileName = getBaseFileName(rawFileName);
  const hintedRosterType = normalizeRosterTypeKey(input.rosterTypeHint || input.rosterType || input.scheduleType || input.type || "");
  const normalized = normalizeClassificationFileName(fileName);

  let rosterType = "";
  let reason = "unsupported_file";
  let confidence = "unsupported";

  if (isStaffDataFileName(fileName) || normalized.compact.includes("staffdata") || normalized.compact.includes("staffdirectory")) {
    rosterType = STAFF_DATA_ROSTER_TYPE;
    reason = "filename_staff_data";
    confidence = "filename";
  } else if (isOrienteeDataFileName(fileName) || normalized.compact.includes("orienteedata") || normalized.compact.includes("orienteedirectory")) {
    rosterType = ORIENTEE_DATA_ROSTER_TYPE;
    reason = "filename_orientee_data";
    confidence = "filename";
  } else if (isPersonnelFileName(fileName) || normalized.compact.includes("personnelfile") || normalized.compact.includes("personnelfiles") || normalized.compact.includes("personalfile") || normalized.compact.includes("personalfiles")) {
    rosterType = PERSONNEL_FILE_ROSTER_TYPE;
    reason = "filename_personnel_file";
    confidence = "filename";
  } else {
    const scheduleRosterType = classifyScheduleRosterTypeFromFileName(fileName);
    if (scheduleRosterType) {
      rosterType = scheduleRosterType;
      reason = `filename_schedule_${scheduleRosterType}`;
      confidence = "filename";
    } else if (hintedRosterType) {
      rosterType = hintedRosterType;
      reason = `hint_${hintedRosterType}`;
      confidence = "hint";
    }
  }

  return {
    rosterType,
    fileName,
    rawFileName,
    hintedRosterType,
    reason,
    confidence,
    isDirectoryData: rosterType === STAFF_DATA_ROSTER_TYPE || rosterType === ORIENTEE_DATA_ROSTER_TYPE,
    isPersonnelFile: rosterType === PERSONNEL_FILE_ROSTER_TYPE,
    isSchedule: ["cc", "gc", "ambulatory", "admin"].includes(rosterType),
  };
}


module.exports={classifyOneDriveFile};
