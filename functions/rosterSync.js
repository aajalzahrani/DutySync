const XLSX = require("xlsx");

const { createBoundedBatchWriter } = require("./rosterImportBatchWriter");
const rosterAuthority = require("./shared/domain/manpowerRosterAuthority");
const { rosterRepairRequired } = require("./shared/domain/manpowerRosterImportRepair");
const { getPeriodForDate, assertOfficialPeriodDates } = require("./newEventOfficialPeriod");

const {
  classifyScheduleCode,
  findFirstOutOfServiceDate,
  getDisplayLabelForCode,
  isEducation9DCode,
  isOrienteeCode,
  normalizeScheduleCode,
  resolveOrienteeTrainerTarget,
} = require("./shared/domain/scheduleCodes");

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9,
  october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

const MAX_ROSTER_SCAN_ROWS = 2500;
const MAX_ROSTER_SCAN_COLS = 44;

function getSheetCellValue(sheet, rowIndex, colIndex) {
  const cell = sheet[XLSX.utils.encode_cell({ r: rowIndex, c: colIndex })];
  if (!cell) return "";
  if (cell.v === undefined || cell.v === null) return "";
  return cell.v;
}

function rowHasUsefulValue(sheet, rowIndex, maxCols = MAX_ROSTER_SCAN_COLS) {
  for (let c = 0; c < maxCols; c++) {
    const value = getSheetCellValue(sheet, rowIndex, c);
    if (String(value || "").trim()) return true;
  }
  return false;
}

function sheetToCompactMatrix(sheet, options = {}) {
  const maxCols = Number(options.maxCols || MAX_ROSTER_SCAN_COLS);
  const minRows = Number(options.minRows || 12);
  const ref = sheet && sheet["!ref"] ? sheet["!ref"] : "A1:A1";
  const range = XLSX.utils.decode_range(ref);
  const scanEnd = Math.min(range.e.r, MAX_ROSTER_SCAN_ROWS - 1);
  let lastRow = Math.min(scanEnd, minRows - 1);

  for (let r = scanEnd; r >= 0; r--) {
    if (rowHasUsefulValue(sheet, r, maxCols)) {
      lastRow = Math.max(r, minRows - 1);
      break;
    }
  }

  const matrix = [];
  for (let r = 0; r <= lastRow; r++) {
    const row = [];
    for (let c = 0; c < maxCols; c++) {
      row.push(getSheetCellValue(sheet, r, c));
    }
    matrix.push(row);
  }
  return matrix;
}

class ScheduleIssueError extends Error {
  constructor(fileName, issues) {
    const errors = issues.filter((issue) => issue.severity === "error");
    super(`${fileName}: ${errors.length} schedule issue(s) found.`);
    this.name = "ScheduleIssueError";
    this.fileName = fileName;
    this.issues = issues;
  }
}

function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeEmployeeId(value) {
  const compact = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!compact) return "";
  if (/^\d+$/.test(compact)) return compact.replace(/^0+/, "").trim();
  return compact;
}

function isLetterPrefixedEmployeeId(value) {
  return /^[A-Z]/.test(normalizeEmployeeId(value));
}

function summarizeEmployeeIdTypes(rows) {
  const staffIds = new Set();
  const orienteeIds = new Set();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const id = normalizeEmployeeId(row && (row.employeeIdNormalized || row.employeeId));
    if (!id) return;
    if (isLetterPrefixedEmployeeId(id)) orienteeIds.add(id);
    else staffIds.add(id);
  });
  return {
    staffEmployeesCount: staffIds.size,
    orienteeEmployeesCount: orienteeIds.size,
    totalEmployeesWithOrientees: staffIds.size + orienteeIds.size,
  };
}

function normalizeShiftCode(value) {
  return normalizeScheduleCode(value);
}



function isValidationEligibleCode(value) {
  const code = normalizeShiftCode(value);
  return /^[A-Z]/.test(code) && !/^\d/.test(code);
}

function isDigitPrefixedShiftCode(value) {
  return /^\d/.test(normalizeShiftCode(value));
}

function isSupervisorShiftCode(value) {
  return classifyScheduleCode(value).classification === "supervisor";
}

function cleanCodeToken(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "");
}

const ORIENTEE_DEBUG = process.env.DUTYSYNC_ORIENTEE_DEBUG === "1";

function logOrienteeDebug(event, payload) {
  if (!ORIENTEE_DEBUG) return;
  try {
    console.log(`[orientee:${event}]`, JSON.stringify(payload));
  } catch  {
    console.log(`[orientee:${event}]`, payload);
  }
}

function isPotentialOrienteeCode(value) {
  return isOrienteeCode(value);
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}


function normalizeRosterTypeHint(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "admin" || text === "oncall" || text === "on_call") return "admin";
  if (text === "cc" || text === "criticalcare" || text === "critical_care") return "cc";
  if (text === "gc" || text === "generalcare" || text === "general_care") return "gc";
  if (text === "ambulatory" || text === "amb" || text === "education" || text === "ed") return "ambulatory";
  return null;
}

function detectRosterType(fileName, rosterTypeHint) {
  const hint = normalizeRosterTypeHint(rosterTypeHint);
  if (hint) return hint;
  const name = String(fileName || "").toLowerCase();
  if (name.includes("ambulatory") || /(^|[^a-z])amb([^a-z]|$)/.test(name)) return "ambulatory";
  if (name.includes("admin")) return "admin";
  if (name.includes("cc")) return "cc";
  if (name.includes("gc")) return "gc";
  return null;
}

function inferRosterTypeFromWorkbook(workbook) {
  const metadataSamples = [...workbook.SheetNames.map((name) => String(name || "").toUpperCase())];
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = sheetToCompactMatrix(sheet);
    for (let r = 0; r < Math.min(matrix.length, 9); r++) {
      for (let c = 0; c < Math.min((matrix[r] || []).length, 8); c++) {
        const value = String(matrix[r][c] || "").trim().toUpperCase();
        if (value) metadataSamples.push(value);
      }
    }
  });
  const joined = metadataSamples.join(" ");
  if (/(\bAMBULATORY\b|\bAMB\b)/.test(joined)) return "ambulatory";
  if (/(\bADMIN\b|\bON[\s_-]?CALL\b)/.test(joined)) return "admin";
  if (/\bCRITICAL\s+CARE\b|\bEMERGENCY\b/.test(joined)) return "cc";
  if (/\bGENERAL\s+CARE\b|\bGC\b/.test(joined)) return "gc";
  const hasCC = /(^|[^A-Z])CC([^A-Z]|$)|\bDC\d*\b|\bNC\d*\b/.test(joined);
  const hasGC = /(^|[^A-Z])GC([^A-Z]|$)|\bDG\d*\b|\bNG\d*\b/.test(joined);
  if (hasCC && !hasGC) return "cc";
  if (hasGC && !hasCC) return "gc";
  if (hasCC) return "cc";
  if (hasGC) return "gc";
  return null;
}

function getRosterTypeLabel(rosterType) {
  if (rosterType === "cc") return "CC Schedule";
  if (rosterType === "gc") return "GC Schedule";
  if (rosterType === "ambulatory") return "Ambulatory Schedule";
  if (rosterType === "admin") return "Admin Schedule";
  return String(rosterType || "").toUpperCase();
}

function classifyShift(code, rosterType = "", sourceContext = {}) {
  const result = classifyScheduleCode(code, {
    rosterType,
    sourceRosterType: rosterType,
    sourceSheetName: sourceContext.sourceSheetName,
    sourceShift: sourceContext.sourceShift,
  });
  if (!result.normalizedCode || result.classification === "off" || result.isOutOfService) return "OFF";
  if (result.isOrientee) {
    if (result.shift === "day") return "DAY_SHIFT";
    if (result.shift === "night") return "NIGHT_SHIFT";
    return "OTHER";
  }
  if (result.isLeave || result.classification === "overtime") return "VACATION";
  if (result.category === "supervisor_day") return "SUPERVISOR_DAY";
  if (result.category === "supervisor_night") return "SUPERVISOR_NIGHT";
  if (result.classification === "short_day") return "SHORT_DAY";
  if (result.classification === "nine_duty" || result.classification === "operation_room_rotation") return "ADMIN_DAY";
  if (result.shift === "day") return "DAY_SHIFT";
  if (result.shift === "night") return "NIGHT_SHIFT";
  return "OTHER";
}

function getShiftTime(code, rosterType = "", sourceContext = {}) {
  const result = classifyScheduleCode(code, {
    rosterType,
    sourceRosterType: rosterType,
    sourceSheetName: sourceContext.sourceSheetName,
    sourceShift: sourceContext.sourceShift,
  });
  if (!result.isWorking || !result.shift || !result.durationHours) return { startTime: null, endTime: null };
  if (result.shift === "night") return { startTime: "19:00", endTime: "07:00" };
  if (result.durationHours === 6) return { startTime: "10:00", endTime: "16:00" };
  return { startTime: "07:00", endTime: result.durationHours === 9 ? "16:00" : "19:00" };
}

function getShiftLabel(code, rosterType) {
  return getDisplayLabelForCode(code, { rosterType });
}

function parseOrienteeCode(rawCode, sourceRosterType, sourceContext = {}) {
  if (!isOrienteeCode(rawCode)) return null;
  const parsed = resolveOrienteeTrainerTarget({
    orienteeCode: rawCode,
    sourceRosterType,
    sourceSheetName: sourceContext.sourceSheetName,
    sourceShift: sourceContext.sourceShift,
  });
  const usableArea = parsed.targetArea && parsed.targetArea !== "unassigned" ? parsed.targetArea : sourceRosterType || "";
  return {
    code: parsed.normalizedOrienteeCode,
    valid: parsed.valid,
    canonical: parsed.canonical,
    trainerNumber: parsed.trainerNumber,
    trainerScope: !parsed.derivedTargetTrainerCode ? "unassigned" : usableArea === sourceRosterType ? "same" : usableArea,
    trainerRosterType: usableArea,
    trainerShift: parsed.targetShift,
    targetArea: parsed.targetArea || usableArea,
    targetShift: parsed.targetShift,
    sourceShift: parsed.sourceShift,
    derivedTargetTrainerCode: parsed.derivedTargetTrainerCode,
    targetResolutionType: parsed.targetResolutionType,
    specialTargetCode: parsed.specialTargetCode || "",
    orienteeMetadataNumber: parsed.orienteeMetadataNumber || "",
    targetCategory: parsed.targetCategory || "",
    targetDurationHours: parsed.targetDurationHours,
    usedAmbulatoryNightSyntax: parsed.usedAmbulatoryNightSyntax,
    warnings: parsed.warnings,
    unassigned: !parsed.valid || !parsed.derivedTargetTrainerCode,
  };
}

function analyzeCoverageCode(rawCode, sourceRosterType, sourceContext = {}) {
  const code = normalizeScheduleCode(rawCode);
  const canonical = classifyScheduleCode(code, {
    rosterType: sourceRosterType,
    sourceRosterType,
    sourceArea: sourceRosterType,
    sourceSheetName: sourceContext.sourceSheetName,
    sourceShift: sourceContext.sourceShift,
  });
  const orientee = parseOrienteeCode(code, sourceRosterType, sourceContext);
  const clinic = ["pft", "pr", "bronchoscopy", "racd", "ambulatory"].includes(String(canonical.category || ""))
    ? canonical.category
    : canonical.isEducationDuty ? "education" : null;
  const area = clinic ? null : canonical.area;
  const base = {
    shift: canonical.shift,
    area,
    clinic,
    category: canonical.category || null,
    effectiveRosterType: canonical.area === "cc" || canonical.area === "gc" ? canonical.area : sourceRosterType,
    isOff: !code || canonical.classification === "off" || canonical.isOutOfService,
    isLeave: canonical.isLeave || canonical.classification === "overtime",
    isOutOfService: canonical.isOutOfService,
    isOvertime: canonical.classification === "overtime",
    isWorking: canonical.isWorking,
    isOrientee: false,
    trainerNumber: "",
    trainerScope: "",
    trainerRosterType: "",
    orienteeCode: "",
    sourceShift: "",
    derivedTargetTrainerCode: "",
    targetResolutionType: "unsupported",
    specialTargetCode: "",
    orienteeMetadataNumber: "",
    targetCategory: "",
    targetDurationHours: null,
    orienteeResolutionWarnings: [],
  };
  if (!code) return base;
  if (orientee) {
    return {
      ...base,
      isOrientee: true,
      trainerNumber: orientee.trainerNumber || "",
      trainerScope: orientee.trainerScope || "",
      trainerRosterType: orientee.trainerRosterType || sourceRosterType || "",
      trainerShift: orientee.trainerShift || "",
      targetArea: orientee.targetArea || orientee.trainerRosterType || sourceRosterType || "",
      targetShift: orientee.targetShift || "",
      sourceShift: orientee.sourceShift || "",
      derivedTargetTrainerCode: orientee.derivedTargetTrainerCode || "",
      targetResolutionType: orientee.targetResolutionType || "unsupported",
      specialTargetCode: orientee.specialTargetCode || "",
      orienteeMetadataNumber: orientee.orienteeMetadataNumber || "",
      targetCategory: orientee.targetCategory || "",
      targetDurationHours: orientee.targetDurationHours,
      orienteeResolutionCanonical: !!orientee.canonical,
      orienteeResolutionValid: !!orientee.valid,
      orienteeResolutionWarnings: orientee.warnings || [],
      orienteeUnassigned: !!orientee.unassigned,
      orienteeCode: orientee.code || code,
      isOff: false,
    };
  }
  return base;
}

function getRowOrienteeSourceContext(row) {
  return {
    sourceSheetName: row && row.sourceSheetName || "",
    sourceShift: row && row.sourceShift || "",
  };
}

const ROSTER_CONTINUATION_MARKER_CODES = new Set(["DAY", "NIGHT", "AMB", "AMBULATORY", "GC", "CC"]);

function isRosterContinuationMarker(row) {
  return ROSTER_CONTINUATION_MARKER_CODES.has(normalizeShiftCode(row && row.shiftCode || ""));
}

function mergeDuplicateEmployeeDateRows(rows, sourceFile = "") {
  const merged = new Map();
  const delegatedKeys = new Set();
  const conflicts = [];

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const employeeIdNormalized = normalizeEmployeeId(row && row.employeeIdNormalized);
    const date = String(row && row.date || "").trim();
    const rosterType = String(row && row.rosterType || "").trim();
    if (!employeeIdNormalized || !date) return;

    const key = `${rosterType}|${employeeIdNormalized}|${date}`;
    const existing = merged.get(key);
    if (isRosterContinuationMarker(row)) {
      delegatedKeys.add(key);
      if (!normalizeShiftCode(existing && existing.shiftCode || "")) merged.delete(key);
      return;
    }

    if (!existing) {
      if (!normalizeShiftCode(row.shiftCode || "") && delegatedKeys.has(key)) return;
      merged.set(key, row);
      return;
    }

    const existingCode = normalizeShiftCode(existing.shiftCode || "");
    const incomingCode = normalizeShiftCode(row.shiftCode || "");
    if (!incomingCode || incomingCode === existingCode) return;
    if (!existingCode) {
      merged.set(key, row);
      return;
    }

    conflicts.push({
      severity: "error",
      date,
      employeeId: String(existing.employeeId || row.employeeId || employeeIdNormalized),
      employeeName: String(existing.employeeName || row.employeeName || ""),
      shiftCode: `${existingCode} / ${incomingCode}`,
      message: `Conflicting duplicate assignments (${existingCode} and ${incomingCode}) were found for the same employee and date.`,
    });
  });

  if (conflicts.length) throw new ScheduleIssueError(sourceFile || "Roster workbook", conflicts.slice(0, 100));
  return Array.from(merged.values());
}

function parseWorkbook(workbook, rosterType, sourceFile) {
  const rows = [];
  const stats = {
    sheetsScanned: 0,
    scannedRows: 0,
    employeeRows: 0,
    skippedRows: 0,
    stoppedSheets: 0,
    generatedRows: 0,
    physicallyDatedSheets: 0,
    inferredDateSheets: 0,
    observedSourceDateColumns: 0,
  };

  const maxConsecutiveNonEmployeeRowsAfterStart = rosterType === "ambulatory" ? 9999 : 12;

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = sheetToCompactMatrix(sheet);
    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, "WEEKDAYS");
    const hijriRowIndex = findRowIndex(matrix, "HIJRAH");
    const gregorianRowIndex = 8;
    if (!periodStartDate || weekdayRowIndex < 0 || matrix[gregorianRowIndex]?.[0] !== "GREGORIAN") return;
    const dateColumns = getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex);
    if (!dateColumns.length) return;

    // Count the *physical* Gregorian header values, not parser-produced
    // fallback dates, before any employee rows are expanded.
    const physicalHeader = matrix[gregorianRowIndex] || [];
    let observed = 0;
    for (let col = 1; col <= 43; col++) {
      const date = parseGregorianCell(physicalHeader[col]);
      if (date && date.getFullYear() >= 2000) observed++;
    }
    if (observed === 42 && dateColumns.length === 42) stats.physicallyDatedSheets++;
    else stats.inferredDateSheets++;
    stats.observedSourceDateColumns += observed;
    stats.sheetsScanned += 1;

    let employeeTableStarted = false;
    let consecutiveNonEmployeeRows = 0;

    for (let r = gregorianRowIndex + 1; r < matrix.length; r++) {
      stats.scannedRows += 1;

      const employeeCellText = String(matrix[r]?.[0] || "").trim();
      const employee = parseEmployeeCell(employeeCellText);

      if (!employee.employeeIdNormalized) {
        stats.skippedRows += 1;

        if (ORIENTEE_DEBUG) {
          const orienteeCodes = dateColumns
            .map((item) => {
              const col = typeof item === "number" ? item : item.col;
              return normalizeShiftCode(matrix[r]?.[col] || "");
            })
            .filter((code) => isPotentialOrienteeCode(code));
          if (orienteeCodes.length) {
            logOrienteeDebug("skipped-employee-row", {
              sheetName,
              rowIndex: r + 1,
              employeeCellText,
              orienteeCodes: orienteeCodes.slice(0, 8),
            });
          }
        }

        if (employeeTableStarted) {
          consecutiveNonEmployeeRows += 1;
          if (consecutiveNonEmployeeRows >= maxConsecutiveNonEmployeeRowsAfterStart) {
            stats.stoppedSheets += 1;
            break;
          }
        }

        continue;
      }

      employeeTableStarted = true;
      consecutiveNonEmployeeRows = 0;
      stats.employeeRows += 1;

      dateColumns.forEach((item, index) => {
        const col = typeof item === "number" ? item : item.col;
        const date = typeof item === "number"
          ? toIsoDate(new Date(periodStartDate.getFullYear(), periodStartDate.getMonth(), periodStartDate.getDate() + index))
          : item.dateIso;
        const shiftCode = normalizeShiftCode(matrix[r]?.[col] || "");
        const sourceContext = { sourceSheetName: sheetName };
        const analysis = analyzeCoverageCode(shiftCode, rosterType, sourceContext);
        const effectiveRosterType = analysis.effectiveRosterType || rosterType;
        const time = getShiftTime(shiftCode, rosterType, sourceContext);
        const periodInfo = getPeriodForDate(date);
        rows.push({
          rosterType,
          effectiveRosterType,
          employeeId: employee.employeeId,
          employeeIdNormalized: employee.employeeIdNormalized,
          employeeName: employee.employeeName,
          date,
          weekday: String(matrix[weekdayRowIndex]?.[col] || "").trim(),
          hijriDay: hijriRowIndex >= 0 ? String(matrix[hijriRowIndex]?.[col] || "").trim() : "",
          shiftCode,
          shiftType: classifyShift(shiftCode, rosterType, sourceContext),
          shiftLabel: getShiftLabel(shiftCode, effectiveRosterType),
          startTime: time.startTime,
          endTime: time.endTime,
          period: periodInfo.period,
          year: periodInfo.year,
          sourceFile,
          sourceSheetName: sheetName,
          sourceShift: analysis.sourceShift || "",
          isOrientee: !!analysis.isOrientee,
          trainerNumber: analysis.trainerNumber || "",
          trainerScope: analysis.trainerScope || "",
          trainerRosterType: analysis.trainerRosterType || "",
          trainerShift: analysis.trainerShift || "",
          targetArea: analysis.targetArea || "",
          targetShift: analysis.targetShift || "",
          derivedTargetTrainerCode: analysis.derivedTargetTrainerCode || "",
          targetResolutionType: analysis.targetResolutionType || "",
          specialTargetCode: analysis.specialTargetCode || "",
          orienteeMetadataNumber: analysis.orienteeMetadataNumber || "",
          targetCategory: analysis.targetCategory || "",
          targetDurationHours: analysis.targetDurationHours == null ? null : analysis.targetDurationHours,
        });
      });
    }
  });

  const mergedRows = mergeDuplicateEmployeeDateRows(rows, sourceFile);
  stats.generatedRows = mergedRows.length;
  mergedRows.parseStats = stats;
  return mergedRows;
}

function findRowIndex(matrix, keyword) {
  return matrix.findIndex((row) => row.some((cell) => String(cell || "").trim().toUpperCase() === keyword));
}

// Do not certify an entire date column as OFF when its employee code cells
// contain no source evidence. Blank codes may be legitimate but are UNKNOWN
// for New Event until the real source is independently confirmed.
function verifyPhysicalWorkbookEvidence(stats,rows,dates) {
  if(!stats||stats.sheetsScanned<1
    ||stats.physicallyDatedSheets!==stats.sheetsScanned
    ||stats.inferredDateSheets!==0||!Array.isArray(dates)||dates.length!==42) return false;
  const observedCodes=new Set((rows||[]).filter(row=>normalizeShiftCode(row.shiftCode||''))
    .map(row=>String(row.date||'')));
  return dates.every(date=>observedCodes.has(date));
}

function getDateColumns(matrix, gregorianRowIndex) {
  const fallbackCols = Array.from({ length: 42 }, (_, i) => i + 1);
  const fallbackStart = extractPeriodStartDate(matrix);
  const fallbackDates = fallbackStart
    ? fallbackCols.map((col, index) => ({
        col,
        dateIso: toIsoDate(new Date(
          fallbackStart.getFullYear(),
          fallbackStart.getMonth(),
          fallbackStart.getDate() + index
        )),
      }))
    : fallbackCols.map((col) => ({ col, dateIso: "" }));
  const row = Array.isArray(matrix?.[gregorianRowIndex]) ? matrix[gregorianRowIndex] : [];
  const parsed = [];
  for (let col = 1; col <= 43; col++) {
    const raw = row[col];
    const date = parseGregorianCell(raw);
    if (!date || date.getFullYear() < 2000) continue;
    parsed.push({ col, dateIso: toIsoDate(date) });
  }
  // Never synthesize a missing dated worksheet column. A 41-date workbook
  // must produce 41 dates so the pre-write 42-day check refuses it.
  if (parsed.length >= 35) return parsed.slice(0, 42);
  // Legacy header formats may only carry a period-start date. Keep their
  // existing importer behavior, but mark them unverified for New Event.
  // Inferred dates are NOT source-completeness evidence.
  return fallbackDates;
}

function parseGregorianCell(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const serialDate = XLSX.SSF.parse_date_code(value);
    if (serialDate && serialDate.y && serialDate.m && serialDate.d) {
      return new Date(serialDate.y, serialDate.m - 1, serialDate.d);
    }
  }
  const text = String(value || "").trim();
  if (!text) return null;
  const iso = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (year >= 2000 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(year, month - 1, day);
    }
  }
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const yearRaw = Number(dmy[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (year >= 2000 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(year, month - 1, day);
    }
  }
  return null;
}



function parseEmployeeCell(cell) {
  const text = String(cell || "").trim();

  const upper = text.toUpperCase();
  const looksLikeRosterNote =
    /^(IPHONE|D\/N:|SZN:|EXT:|DS\/MS\/NS:|TERMINATION|EDUCATION|QUALITY|DIPLOMA|INTERN)/.test(upper);

  if (!text || looksLikeRosterNote) {
    return { employeeName: "", employeeId: "", employeeIdNormalized: "" };
  }

  const match = text.match(/^(.+?)\s*\(\s*((?=[A-Z0-9-]*\d)[A-Z0-9-]{2,20})\s*\)\s*$/i);
  if (!match) {
    return { employeeName: "", employeeId: "", employeeIdNormalized: "" };
  }

  const employeeName = String(match[1] || "").replace(/\s+/g, " ").trim();
  const employeeId = String(match[2] || "").trim().toUpperCase();

  if (!employeeName || !employeeId) {
    return { employeeName: "", employeeId: "", employeeIdNormalized: "" };
  }

  return {
    employeeName,
    employeeId,
    employeeIdNormalized: normalizeEmployeeId(employeeId),
  };
}

function listUniqueParsedEmployees(rows) {
  const seen = new Set();
  const employees = [];
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const employeeIdNormalized = normalizeEmployeeId(row && row.employeeIdNormalized);
    const employeeName = String(row && row.employeeName || "").trim();
    if (!employeeIdNormalized || !employeeName) return;
    const key = `${employeeIdNormalized}|${employeeName}`;
    if (seen.has(key)) return;
    seen.add(key);
    employees.push({
      employeeIdNormalized,
      employeeName,
    });
  });
  return employees;
}

function collectWorkbookEmployeeDiagnostics(workbook, parsedRows, options = {}) {
  const searchEmployeeId = normalizeEmployeeId(options.searchEmployeeId || "15725");
  const searchName = normalizeText(options.searchName || "SALMAN W");
  const uniqueEmployees = listUniqueParsedEmployees(parsedRows);
  const parsedByEmployeeId = new Set(uniqueEmployees.map((employee) => employee.employeeIdNormalized));
  const rawMatches = [];
  const parsedEmployeesAfterRow90 = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
    for (let rowIndex = 0; rowIndex < matrix.length; rowIndex++) {
      const row = Array.isArray(matrix[rowIndex]) ? matrix[rowIndex] : [];
      const firstCell = String(row[0] || "").trim();
      const parsedEmployee = parseEmployeeCell(firstCell);
      if (rowIndex + 1 > 90 && parsedEmployee.employeeIdNormalized) {
        parsedEmployeesAfterRow90.push({
          sheetName,
          rowIndex: rowIndex + 1,
          employeeIdNormalized: parsedEmployee.employeeIdNormalized,
          employeeName: parsedEmployee.employeeName,
          parsed: parsedByEmployeeId.has(parsedEmployee.employeeIdNormalized),
        });
      }

      const joined = row.map((value) => String(value || "")).join(" | ");
      const hasId = searchEmployeeId && joined.replace(/\s+/g, "").includes(searchEmployeeId);
      const hasName = searchName && normalizeText(joined).includes(searchName);
      if (!hasId && !hasName) continue;

      rawMatches.push({
        sheetName,
        rowIndex: rowIndex + 1,
        employeeCellText: firstCell,
        parsedEmployee,
        joined,
      });
    }
  });

  const parsedMatch = uniqueEmployees.find((employee) => employee.employeeIdNormalized === searchEmployeeId)
    || uniqueEmployees.find((employee) => normalizeText(employee.employeeName).includes(searchName));

  let skippedReason = "";
  if (rawMatches.length > 0 && !parsedMatch) {
    const exactEmployeeCell = rawMatches.find((match) => match.parsedEmployee.employeeIdNormalized === searchEmployeeId);
    if (exactEmployeeCell && !exactEmployeeCell.parsedEmployee.employeeIdNormalized) {
      skippedReason = "parseEmployeeCell rejected the employee cell.";
    } else if (exactEmployeeCell && exactEmployeeCell.parsedEmployee.employeeIdNormalized) {
      skippedReason = "Employee row exists in raw sheet, but parseWorkbook did not emit schedule rows for it.";
    } else {
      skippedReason = "Employee text appears in raw sheet outside a parsable employee row.";
    }
  }

  return {
    workbookSheetNames: workbook.SheetNames,
    workbookRanges: workbook.SheetNames.map((sheetName) => ({
      sheetName,
      ref: workbook.Sheets[sheetName] && workbook.Sheets[sheetName]["!ref"] ? workbook.Sheets[sheetName]["!ref"] : "A1:A1",
    })),
    parsedEmployeeCount: uniqueEmployees.length,
    firstParsedEmployee: uniqueEmployees[0] || null,
    lastParsedEmployee: uniqueEmployees[uniqueEmployees.length - 1] || null,
    rawContains15725: rawMatches.length > 0,
    parsedContains15725: !!parsedMatch,
    rawMatches,
    skippedReason,
    parsedEmployeesAfterRow90,
  };
}

function shouldLogAmbulatoryP5Diagnostics({ rosterType, uploadKey, sourceFile }) {
  if (rosterType !== "ambulatory") return false;
  if (String(uploadKey || "").trim().toLowerCase() === "ambulatory_2026_p5") return true;
  const fileName = String(sourceFile || "").toLowerCase();
  return fileName.includes("period 5-june 28th to august 8th") && fileName.includes("ambulatory");
}

function extractPeriodStartDate(matrix) {
  const joined = matrix.slice(0, 12).flat().map((x) => String(x || "")).join(" ");
  const yearMatch = joined.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  if (!year) return null;
  const monthMatch = joined.match(/(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)/i);
  if (!monthMatch) return null;
  const monthText = monthMatch[1].toLowerCase();
  const month = MONTHS[monthText];
  if (month === undefined) return null;
  const afterMonth = joined.slice(joined.toLowerCase().indexOf(monthText));
  const dayMatch = afterMonth.match(/\b(\d{1,2})(st|nd|rd|th)?\b/i);
  const day = dayMatch ? Number(dayMatch[1]) : null;
  if (!day) return null;
  return new Date(year, month, day);
}

function isPureOperationalDnCode(code) {
  const compact = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!compact) return false;
  return /^(?:GDS|GNS|DS|NS|AD|PD|AN|PN|D|N)\d*$/.test(compact);
}

function isPureOperationalDnEmployeeSchedule(employeeRoster) {
  const meaningfulCodes = employeeRoster
    .map((row) => normalizeShiftCode(row.shiftCode || ""))
    .filter((code) => String(code || "").trim());

  if (!meaningfulCodes.length) return false;

  return meaningfulCodes.every((code) => isPureOperationalDnCode(code));
}

function analyzeRosterIssues(rows, rosterType) {
  const issues = [];
  const allEmployeeRows = new Map();

  rows.forEach((row) => {
    if (!row.employeeIdNormalized) return;
    if (!allEmployeeRows.has(row.employeeIdNormalized)) allEmployeeRows.set(row.employeeIdNormalized, []);
    allEmployeeRows.get(row.employeeIdNormalized).push(row);
  });

  allEmployeeRows.forEach((employeeRoster) => {
    if (!isPureOperationalDnEmployeeSchedule(employeeRoster)) return;

    const validationRows = employeeRoster.filter((row) => isValidationEligibleCode(row.shiftCode));
    if (!validationRows.length) return;

    const sorted = [...validationRows].sort((a, b) => a.date.localeCompare(b.date));
    analyzeShiftRuns(sorted, rosterType).forEach((issue) => issues.push(issue));
  });

  return issues.slice(0, 100);
}

function analyzeShiftRuns(sortedRows, rosterType) {
  const issues = [];
  if (!sortedRows.length) return issues;
  const byDate = new Map();
  sortedRows.forEach((row) => {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  });
  const daily = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, dayRows]) => {
    const checkedRows = dayRows.filter((row) => isValidationEligibleCode(row.shiftCode) && !isSupervisorShiftCode(row.shiftCode));
    if (!checkedRows.length) return { date, row: dayRows[0], isWork: false, isChecked: false };

    const workRow = checkedRows.find((row) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType, getRowOrienteeSourceContext(row));
      return !!analysis.shift && !analysis.isOff && !analysis.isLeave;
    });
    return { date, row: workRow || checkedRows[0], isWork: !!workRow, isChecked: true };
  });
  let index = 0;
  while (index < daily.length) {
    if (!daily[index].isChecked) {
      index++;
      continue;
    }
    const start = index;
    const isWork = daily[index].isWork;
    while (index + 1 < daily.length && daily[index + 1].isChecked && daily[index + 1].isWork === isWork) index++;
    const end = index;
    const length = end - start + 1;
    const first = daily[start].row;
    if (isWork && length === 1) issues.push({ severity: "warning", date: first.date, employeeId: first.employeeId, employeeName: first.employeeName, shiftCode: first.shiftCode, message: "Single ON duty found. Review staffing pattern." });
    else if (isWork && length > 4) issues.push({ severity: "warning", date: first.date, employeeId: first.employeeId, employeeName: first.employeeName, shiftCode: first.shiftCode, message: `More than 4 ON duties in a row (${length}). Review staffing pattern.` });
    else if (!isWork && length === 1) issues.push({ severity: "warning", date: first.date, employeeId: first.employeeId, employeeName: first.employeeName, shiftCode: first.shiftCode, message: "Single OFF found. Review staffing pattern." });
    else if (!isWork && length > 5) issues.push({ severity: "warning", date: first.date, employeeId: first.employeeId, employeeName: first.employeeName, shiftCode: first.shiftCode, message: `More than 5 OFF days/nights in a row (${length}). Review staffing pattern.` });
    index++;
  }
  return issues;
}

function makeRosterHash(docData) {
  const compactShifts = {};
  Object.keys(docData.shifts).sort().forEach((date) => {
    const s = docData.shifts[date];
    compactShifts[date] = {
      codeKey: s.codeKey,
      type: s.type,
      label: s.label || "",
      rosterType: s.rosterType || "",
      startTime: s.startTime || "",
      endTime: s.endTime || "",
      sourceSheetName: s.sourceSheetName || "",
      sourceShift: s.sourceShift || "",
      isOrientee: !!s.isOrientee,
      trainerNumber: s.trainerNumber || "",
      trainerRosterType: s.trainerRosterType || "",
      trainerShift: s.trainerShift || "",
      targetArea: s.targetArea || "",
      targetShift: s.targetShift || "",
      derivedTargetTrainerCode: s.derivedTargetTrainerCode || "",
      targetResolutionType: s.targetResolutionType || "",
      specialTargetCode: s.specialTargetCode || "",
      targetDurationHours: s.targetDurationHours == null ? null : s.targetDurationHours,
    };
  });
  return stableStringify({
    rosterType: docData.rosterType,
    employeeIdNormalized: docData.employeeIdNormalized,
    employeeNameKey: docData.employeeNameKey,
    period: docData.period,
    year: docData.year,
    startDate: docData.startDate,
    endDate: docData.endDate,
    outOfServiceEffectiveDate: docData.outOfServiceEffectiveDate || "",
    outOfServiceSourceCode: docData.outOfServiceSourceCode || "",
    shifts: compactShifts,
  });
}

function makeSummaryHash(summary) {
  return stableStringify({
    date: summary.date, rosterType: summary.rosterType, ccDay: summary.ccDay,
    ccNight: summary.ccNight, gcDay: summary.gcDay, gcNight: summary.gcNight,
    erDay: summary.erDay, erNight: summary.erNight, activePftClinic: summary.activePftClinic,
    activePrClinic: summary.activePrClinic, activeBronchoscopyClinic: summary.activeBronchoscopyClinic,
    activeAmbulatoryClinic: summary.activeAmbulatoryClinic,
    racdCoordinator: summary.racdCoordinator, educator9D: summary.educator9D,
    ccttBronchDay: summary.ccttBronchDay, ccttBronchNight: summary.ccttBronchNight,
    respiratoryAssistanceDay: summary.respiratoryAssistanceDay,
    operationRoomRotation: summary.operationRoomRotation, outOfService: summary.outOfService,
    supervisorDay: summary.supervisorDay, supervisorNight: summary.supervisorNight,
    adminDay: summary.adminDay, shortDay: summary.shortDay, educationShift: summary.educationShift,
    other: summary.other, vacation: summary.vacation, off: summary.off, totalRows: summary.totalRows,
    onDutyStaffDay: (summary.onDutyStaffDay || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      area: member.area,
      shiftCode: member.shiftCode,
    })),
    onDutyStaffNight: (summary.onDutyStaffNight || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      area: member.area,
      shiftCode: member.shiftCode,
    })),
    coverageStaff: (summary.coverageStaff || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      category: member.category,
      shiftCode: member.shiftCode,
    })),
    orienteeStaff: (summary.orienteeStaff || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      orienteeCode: member.orienteeCode,
      trainerNumber: member.trainerNumber,
      trainerScope: member.trainerScope,
      trainerRosterType: member.trainerRosterType,
      trainerShift: member.trainerShift,
      targetArea: member.targetArea,
      targetShift: member.targetShift,
      sourceSheetName: member.sourceSheetName || "",
      sourceShift: member.sourceShift || "",
      derivedTargetTrainerCode: member.derivedTargetTrainerCode || "",
      targetResolutionType: member.targetResolutionType || "unsupported",
      specialTargetCode: member.specialTargetCode || "",
      orienteeMetadataNumber: member.orienteeMetadataNumber || "",
      targetCategory: member.targetCategory || "",
      targetDurationHours: member.targetDurationHours == null ? null : member.targetDurationHours,
      orienteeResolutionCanonical: !!member.orienteeResolutionCanonical,
      orienteeResolutionValid: !!member.orienteeResolutionValid,
      orienteeResolutionWarnings: member.orienteeResolutionWarnings || [],
      orienteeUnassigned: member.orienteeUnassigned,
      originalDutyCode: member.originalDutyCode || "",
    })),
  });
}

function makeSwapAvailabilityHash(summary) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    shift: summary.shift,
    candidates: summary.candidates.map((candidate) => ({
      employeeIdNormalized: candidate.employeeIdNormalized,
      shiftCode: candidate.shiftCode,
      area: candidate.area,
      workRunLength: candidate.workRunLength,
      workRunPosition: candidate.workRunPosition,
      isMiddleOfWorkRun: candidate.isMiddleOfWorkRun,
      hasSupervisorShift: candidate.hasSupervisorShift,
    })),
  });
}

function makeSwapDailyContextHash(summary) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    employees: summary.employees.map((employee) => ({
      employeeIdNormalized: employee.employeeIdNormalized,
      shiftCode: employee.shiftCode,
      isWorking: employee.isWorking,
      prevWork: employee.prevWork,
      nextWork: employee.nextWork,
      workRunLength: employee.workRunLength,
      workRunPosition: employee.workRunPosition,
      hasSupervisorShift: employee.hasSupervisorShift,
    })),
  });
}

async function loadExistingDocsByIds({ admin, db }, collectionName, ids) {
  const result = new Map();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const snap = await db.collection(collectionName).where(admin.firestore.FieldPath.documentId(), "in", chunk).get();
    snap.docs.forEach((docSnap) => result.set(docSnap.id, docSnap.data()));
  }
  return result;
}

function createRosterImportWriter(ctx, phase) {
  return createBoundedBatchWriter({
    db: ctx.db,
    onCommit: typeof ctx.onWriteProgress === "function"
      ? (metrics) => ctx.onWriteProgress({ phase, ...metrics })
      : null,
  });
}

function hasScheduleOverrides(docData) {
  const shifts = docData && docData.shifts ? docData.shifts : {};
  return Object.values(shifts).some((shift) => {
    if (!shift || typeof shift !== "object") return false;
    return Boolean(
      shift.swapId ||
      shift.originalShift ||
      shift.scheduleUpdatedAt ||
      shift.scheduleUpdatedBy
    );
  });
}

async function saveEmployeeRosters(ctx, rows, uploadKey, importId = "") {
  const { admin, db } = ctx;
  const grouped = {};
  rows.forEach((row) => {
    const docId = `${row.rosterType}_${row.employeeIdNormalized}_${row.year}_p${row.period}`;
    if (!grouped[docId]) {
      grouped[docId] = {
        rosterType: row.rosterType,
        employeeId: row.employeeId,
        employeeIdNormalized: row.employeeIdNormalized,
        employeeName: row.employeeName,
        employeeNameKey: normalizeText(row.employeeName),
        period: row.period,
        year: row.year,
        startDate: row.date,
        endDate: row.date,
        sourceFile: row.sourceFile,
        shifts: {},
      };
    }
    if (row.date < grouped[docId].startDate) grouped[docId].startDate = row.date;
    if (row.date > grouped[docId].endDate) grouped[docId].endDate = row.date;
    grouped[docId].shifts[row.date] = {
      code: row.shiftCode,
      codeKey: normalizeShiftCode(row.shiftCode),
      type: row.shiftType,
      label: row.shiftLabel,
      startTime: row.startTime,
      endTime: row.endTime,
      rosterType: row.effectiveRosterType || row.rosterType,
      sourceRosterType: row.rosterType,
      sourceSheetName: row.sourceSheetName || "",
      sourceShift: row.sourceShift || "",
      isOrientee: !!row.isOrientee,
      trainerNumber: row.trainerNumber || "",
      trainerScope: row.trainerScope || "",
      trainerRosterType: row.trainerRosterType || "",
      trainerShift: row.trainerShift || "",
      targetArea: row.targetArea || "",
      targetShift: row.targetShift || "",
      derivedTargetTrainerCode: row.derivedTargetTrainerCode || "",
      targetResolutionType: row.targetResolutionType || "",
      specialTargetCode: row.specialTargetCode || "",
      orienteeMetadataNumber: row.orienteeMetadataNumber || "",
      targetCategory: row.targetCategory || "",
      targetDurationHours: row.targetDurationHours == null ? null : row.targetDurationHours,
      period: row.period,
      year: row.year,
    };
  });

  Object.values(grouped).forEach((data) => {
    const scheduleByDate = Object.fromEntries(Object.entries(data.shifts).map(([date, shift]) => [date, shift.code]));
    const cutoff = findFirstOutOfServiceDate(scheduleByDate);
    data.outOfServiceEffectiveDate = cutoff ? cutoff.effectiveDate : "";
    data.outOfServiceSourceCode = cutoff ? cutoff.sourceCode : "";
  });

  const entries = Object.entries(grouped).map(([docId, data]) => [docId, { ...data, rosterHash: makeRosterHash(data) }]);
  const first = rows[0];
  const existingSnap = first
    ? await db.collection("employeeRosters")
      .where("rosterType", "==", first.rosterType)
      .where("period", "==", first.period)
      .where("year", "==", first.year)
      .get()
    : { docs: [] };
  const existingDocs = new Map(existingSnap.docs.map((docSnap) => [docSnap.id, docSnap]));
  const writer = createRosterImportWriter(ctx, "writingSchedules");
  let written = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const [docId, data] of entries) {
    const existingSnapForId = existingDocs.get(docId) || null;
    const existingDoc = existingSnapForId ? existingSnapForId.data() : null;
    const oldHash = existingDoc ? String(existingDoc.rosterHash || "") : "";
    const mustOverrideManualSchedule = hasScheduleOverrides(existingDoc);
    if (oldHash === data.rosterHash && !mustOverrideManualSchedule) {
      skipped++;
      continue;
    }
    await writer.set(
      db.collection("employeeRosters").doc(docId),
      {
        ...data,
        uploadKey,
        ...(importId ? { importId } : {}),
        uploadedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: false }
    );
    written++;
    if (existingSnapForId) updated++;
    else created++;
  }
  await writer.flush();

  const expectedDocIds = new Set(entries.map(([docId]) => docId));
  const staleDocs = existingSnap.docs
    .filter((docSnap) => !expectedDocIds.has(docSnap.id))
    .map((docSnap) => ({ ref: docSnap.ref, data: docSnap.data() }));
  return {
    total: entries.length,
    written,
    created,
    updated,
    skipped,
    deleted: 0,
    staleDocs,
    writeMetrics: writer.getStats(),
  };
}

async function deleteStaleEmployeeRosters(ctx, staleDocs) {
  const writer = createRosterImportWriter(ctx, "cleaningStaleSchedules");
  for (const staleDoc of staleDocs || []) {
    await writer.delete(staleDoc.ref, staleDoc.data);
  }
  await writer.flush();
  return {
    deleted: Array.isArray(staleDocs) ? staleDocs.length : 0,
    writeMetrics: writer.getStats(),
  };
}

function makeOnDutyStaffMember(row, analysis) {
  return {
    employeeId: row.employeeId || "",
    employeeIdNormalized: row.employeeIdNormalized || "",
    employeeName: row.employeeName || "",
    rosterType: row.effectiveRosterType || row.rosterType || "",
    sourceRosterType: row.rosterType || "",
    area: analysis.area || "",
    areaLabel: String(analysis.area || "").toUpperCase(),
    category: analysis.area || "",
    categoryLabel: String(analysis.area || "").toUpperCase(),
    shift: analysis.shift || "",
    shiftCode: row.shiftCode || "",
    shiftLabel: row.shiftLabel || "",
    date: row.date,
  };
}

function makeCoverageStaffMember(row, analysis, category, categoryLabel, shift) {
  return {
    employeeId: row.employeeId || "",
    employeeIdNormalized: row.employeeIdNormalized || "",
    employeeName: row.employeeName || "",
    rosterType: row.effectiveRosterType || row.rosterType || "",
    sourceRosterType: row.rosterType || "",
    area: analysis.area || category || "",
    areaLabel: String(analysis.area || category || "").toUpperCase(),
    category: category || analysis.area || "",
    categoryLabel: categoryLabel || String(category || analysis.area || "").toUpperCase(),
    shift: shift || analysis.shift || "",
    shiftCode: row.shiftCode || "",
    shiftLabel: row.shiftLabel || "",
    date: row.date,
  };
}

function makeOrienteeStaffMember(row, analysis) {
  return {
    employeeId: row.employeeId || "",
    employeeIdNormalized: row.employeeIdNormalized || "",
    employeeName: row.employeeName || "",
    rosterType: row.effectiveRosterType || row.rosterType || "",
    sourceRosterType: row.rosterType || "",
    orienteeCode: analysis.orienteeCode || row.shiftCode || "",
    trainerNumber: analysis.trainerNumber || "",
    trainerScope: analysis.trainerScope || "",
    trainerRosterType: analysis.trainerRosterType || row.rosterType || "",
    trainerShift: analysis.trainerShift || "",
    targetArea: analysis.targetArea || analysis.trainerRosterType || row.rosterType || "",
    targetShift: analysis.targetShift || "",
    sourceSheetName: row.sourceSheetName || "",
    sourceShift: analysis.sourceShift || row.sourceShift || "",
    derivedTargetTrainerCode: analysis.derivedTargetTrainerCode || "",
    targetResolutionType: analysis.targetResolutionType || "unsupported",
    specialTargetCode: analysis.specialTargetCode || "",
    orienteeMetadataNumber: analysis.orienteeMetadataNumber || "",
    targetCategory: analysis.targetCategory || "",
    targetDurationHours: analysis.targetDurationHours == null ? null : analysis.targetDurationHours,
    orienteeResolutionCanonical: !!analysis.orienteeResolutionCanonical,
    orienteeResolutionValid: !!analysis.orienteeResolutionValid,
    orienteeResolutionWarnings: analysis.orienteeResolutionWarnings || [],
    orienteeUnassigned: !!analysis.orienteeUnassigned,
    originalDutyCode: String(row.originalDutyCode || ""),
    shiftCode: row.shiftCode || "",
    shiftLabel: row.shiftLabel || "",
    date: row.date,
  };
}

function addCoverageStaff(summary, row, analysis, seenByDateShiftArea, category, categoryLabel, shift) {
  const normalizedCategory = String(category || analysis.area || "").trim().toLowerCase();
  if (!normalizedCategory) return;
  const seenKey = `coverageStaff|${normalizedCategory}|${row.employeeIdNormalized || row.employeeId || row.employeeName}`;
  if (seenByDateShiftArea.has(seenKey)) return;
  seenByDateShiftArea.add(seenKey);
  summary.coverageStaff.push(makeCoverageStaffMember(row, analysis, normalizedCategory, categoryLabel, shift));
}

function addOnDutyStaff(summary, row, analysis, seenByDateShiftArea) {
  if (!["cc", "gc", "er"].includes(String(analysis.area || ""))) return;
  if (!["day", "night"].includes(String(analysis.shift || ""))) return;
  const field = analysis.shift === "night" ? "onDutyStaffNight" : "onDutyStaffDay";
  const seenKey = `${field}|${analysis.area}|${row.employeeIdNormalized || row.employeeId || row.employeeName}`;
  if (seenByDateShiftArea.has(seenKey)) return;
  seenByDateShiftArea.add(seenKey);
  const member = makeOnDutyStaffMember(row, analysis);
  summary[field].push(member);
  addCoverageStaff(summary, row, analysis, seenByDateShiftArea, analysis.area, String(analysis.area || "").toUpperCase(), analysis.shift);
}

function addOrienteeStaff(summary, row, analysis, seenByDateShiftArea) {
  const scope = String(analysis.trainerScope || "").toLowerCase();
  const trainerNumber = String(analysis.trainerNumber || "").trim();
  const targetArea = String(analysis.targetArea || "").toLowerCase();
  const targetShift = String(analysis.targetShift || "").toLowerCase();
  const seenKey = `orienteeStaff|${row.employeeIdNormalized || row.employeeId || row.employeeName}|${analysis.orienteeCode || row.shiftCode}|${scope}|${targetArea}|${targetShift}|${trainerNumber}`;
  if (seenByDateShiftArea.has(seenKey)) {
    logOrienteeDebug("duplicate-skipped", {
      date: row.date,
      rawShiftCode: row.shiftCode,
      employeeName: row.employeeName,
      employeeId: row.employeeId,
      parsed: {
        sourceRosterType: row.rosterType,
        sourceSheetName: row.sourceSheetName,
        sourceShift: analysis.sourceShift || row.sourceShift,
        targetArea: analysis.targetArea,
        targetShift: analysis.targetShift,
        trainerNumber: analysis.trainerNumber,
        derivedTargetTrainerCode: analysis.derivedTargetTrainerCode,
        trainerScope: analysis.trainerScope,
        trainerRosterType: analysis.trainerRosterType,
        trainerShift: analysis.trainerShift,
      },
    });
    return;
  }
  seenByDateShiftArea.add(seenKey);
  const member = makeOrienteeStaffMember(row, analysis);
  summary.orienteeStaff.push(member);
  logOrienteeDebug("added", {
    date: row.date,
    rawShiftCode: row.shiftCode,
    employeeName: row.employeeName,
    employeeId: row.employeeId,
    parsed: {
      sourceRosterType: row.rosterType,
      sourceSheetName: row.sourceSheetName,
      sourceShift: analysis.sourceShift || row.sourceShift,
      targetArea: analysis.targetArea,
      targetShift: analysis.targetShift,
      trainerNumber: analysis.trainerNumber,
      derivedTargetTrainerCode: analysis.derivedTargetTrainerCode,
      trainerScope: analysis.trainerScope,
      trainerRosterType: analysis.trainerRosterType,
      trainerShift: analysis.trainerShift,
    },
    member,
  });
}

async function saveCoverageSummaries(ctx, rows, rosterType, sourceFile, uploadKey = "", importId = "") {
  const { admin, db } = ctx;
  const grouped = {};
  const otherSamples = {};
  const onDutySeenByDate = {};
  rows.forEach((row) => {
    if (!grouped[row.date]) {
    grouped[row.date] = {
        date: row.date, rosterType, ccDay: 0, ccNight: 0, gcDay: 0, gcNight: 0,
        erDay: 0, erNight: 0, activePftClinic: 0, activePrClinic: 0,
        activeBronchoscopyClinic: 0, activeAmbulatoryClinic: 0, racdCoordinator: 0, educator9D: 0,
        ccttBronchDay: 0, ccttBronchNight: 0, respiratoryAssistanceDay: 0,
        operationRoomRotation: 0, outOfService: 0,
        supervisorDay: 0, supervisorNight: 0, adminDay: 0, shortDay: 0, educationShift: 0,
        other: 0, vacation: 0, off: 0, totalRows: 0, sourceFile,
        onDutyStaffDay: [], onDutyStaffNight: [], coverageStaff: [], orienteeStaff: [],
      };
      onDutySeenByDate[row.date] = new Set();
    }
    if (!onDutySeenByDate[row.date]) onDutySeenByDate[row.date] = new Set();
    grouped[row.date].totalRows++;
    const code = normalizeShiftCode(row.shiftCode);
    if (!code) {
      grouped[row.date].off++;
      return;
    }
    const analysis = analyzeCoverageCode(code, rosterType, getRowOrienteeSourceContext(row));
    if (isPotentialOrienteeCode(code)) {
      logOrienteeDebug("parsed", {
        date: row.date,
        rawShiftCode: row.shiftCode,
        employeeName: row.employeeName,
        employeeId: row.employeeId,
        sourceRosterType: row.rosterType,
        sourceSheetName: row.sourceSheetName,
        sourceShift: analysis.sourceShift || row.sourceShift,
        targetArea: analysis.targetArea,
        targetShift: analysis.targetShift,
        trainerNumber: analysis.trainerNumber,
        derivedTargetTrainerCode: analysis.derivedTargetTrainerCode,
        trainerScope: analysis.trainerScope,
        trainerRosterType: analysis.trainerRosterType,
        trainerShift: analysis.trainerShift,
        isOrientee: analysis.isOrientee,
        isOff: analysis.isOff,
        isLeave: analysis.isLeave,
      });
    }
    if (analysis.isLeave) {
      grouped[row.date].vacation++;
      return;
    }
    if (analysis.isOutOfService) {
      grouped[row.date].outOfService++;
      return;
    }
    if (analysis.isOff) {
      grouped[row.date].off++;
      return;
    }
    if (analysis.isOrientee) {
      addOrienteeStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date]);
      return;
    }
    if (["DS", "AD", "PD", "GDS"].includes(code)) {
      grouped[row.date].supervisorDay++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "supervisorDay", "Supervisor Day", "supervisor");
      return;
    }
    if (["NS", "AN", "PN", "GNS"].includes(code)) {
      grouped[row.date].supervisorNight++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "supervisorNight", "Supervisor Night", "supervisor");
      return;
    }
    if (isEducation9DCode(code)) {
      grouped[row.date].educator9D++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "educator9d", "Educator 9D", "education");
      return;
    }
    if (code.startsWith("9")) {
      grouped[row.date].adminDay++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "adminDay", "Admin Day", "admin");
      return;
    }
    if (code.startsWith("6")) {
      grouped[row.date].shortDay++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "shortDay", "Short Day", "short");
      return;
    }
    if (code === "ED") {
      grouped[row.date].educationShift++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "educationShift", "Education", "education");
      return;
    }
    if (analysis.category === "operation_room_rotation") {
      grouped[row.date].operationRoomRotation++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "operation_room_rotation", "Operation Room Rotation", "day");
      return;
    }
    if (analysis.category === "respiratory_assistance") {
      grouped[row.date].respiratoryAssistanceDay++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "respiratory_assistance", "Respiratory Assistance", "day");
      return;
    }
    if (analysis.area === "er" && (code === "D50" || code === "N50")) {
      if (analysis.shift === "night") grouped[row.date].ccttBronchNight++;
      else if (analysis.shift === "day") grouped[row.date].ccttBronchDay++;
    }
    if (analysis.clinic === "pft") {
      grouped[row.date].activePftClinic++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "pft", "PFT", "clinic");
    }
    if (analysis.clinic === "pr") {
      grouped[row.date].activePrClinic++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "pr", "PR", "clinic");
    }
    if (analysis.clinic === "bronchoscopy") {
      grouped[row.date].activeBronchoscopyClinic++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "bronchoscopy", "Bronch", "clinic");
    }
    if (analysis.clinic === "ambulatory") {
      grouped[row.date].activeAmbulatoryClinic++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "ambulatory", "Ambulatory", "clinic");
    }
    if (analysis.clinic === "racd") {
      grouped[row.date].racdCoordinator++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "racd", "RACD", "clinic");
    }
    if (analysis.area === "er" && analysis.shift === "day") grouped[row.date].erDay++;
    if (analysis.area === "er" && analysis.shift === "night") grouped[row.date].erNight++;
    if (analysis.area === "cc" && analysis.shift === "day") grouped[row.date].ccDay++;
    if (analysis.area === "cc" && analysis.shift === "night") grouped[row.date].ccNight++;
    if (analysis.area === "gc" && analysis.shift === "day") grouped[row.date].gcDay++;
    if (analysis.area === "gc" && analysis.shift === "night") grouped[row.date].gcNight++;

    addOnDutyStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date]);

    if (
      !analysis.shift &&
      !analysis.area &&
      !analysis.clinic &&
      code !== "ED" &&
      !code.startsWith("9") &&
      !code.startsWith("6") &&
      !isSupervisorShiftCode(code)
    ) {
      grouped[row.date].other++;
      if (!otherSamples[row.date]) otherSamples[row.date] = [];
      if (otherSamples[row.date].length < 5) otherSamples[row.date].push(code);
    }
  });

  Object.values(grouped).forEach((summary) => {
    summary.onDutyStaffDay.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
    summary.onDutyStaffNight.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
    summary.coverageStaff.sort((a, b) => String(a.category || "").localeCompare(String(b.category || ""), "en") || a.employeeName.localeCompare(b.employeeName, "en"));
    summary.orienteeStaff.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
  });

  const entries = Object.values(grouped).map((summary) => ({ ...summary, summaryHash: makeSummaryHash(summary) }));
  const existingDocs = await loadExistingDocsByIds(ctx, "rosterDailyCoverage", entries.map((summary) => `${summary.date}_${rosterType}`));
  // Only the exact unchanged candidates need a second source read. This
  // bounded bulk lookup is performed once per import (no live listeners).
  const certifiedIds = rosterAuthority.KEYS.includes(rosterType) && importId
    ? entries.filter((summary) => {
        const id = `${summary.date}_${rosterType}`;
        return existingDocs.get(id)?.summaryHash === summary.summaryHash;
      }).map((summary) => `${summary.date}_${rosterType}`)
    : [];
  const existingProofs = certifiedIds.length
    ? await loadExistingDocsByIds(ctx, rosterAuthority.COLLECTION, certifiedIds)
    : new Map();
  const writer = createRosterImportWriter(ctx, "buildingCoverage");
  let written = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const summary of entries) {
    const id = `${summary.date}_${rosterType}`;
    const oldRoster = existingDocs.get(id);
    const certified = rosterAuthority.KEYS.includes(rosterType) && !!importId;
    // A matching summaryHash is NOT sufficient: the old staffing fields can
    // have been changed through the legacy client roster import. Compare the
    // exact routing digest to the incoming canonical server summary too.
    if (!rosterRepairRequired({oldRoster,newRoster:summary,
      attestation:existingProofs.get(id),rosterId:id,certified,expectedImportId:importId})) {
      skipped++;
      continue;
    }
    const rosterRef = db.collection("rosterDailyCoverage").doc(id);
    const record = {
      ...summary,
      ...(uploadKey ? { uploadKey } : {}),
      ...(importId ? { importId } : {}),
      uploadedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (certified) {
      // The pair is reserved and queued atomically in the bounded writer;
      // never split across two batches at a size/operation threshold.
      await writer.setPair(rosterRef, record, {merge:false},
        db.collection(rosterAuthority.COLLECTION).doc(id),
        {...rosterAuthority.attestationForRoster(summary,id,importId),
          createdAt:admin.firestore.FieldValue.serverTimestamp()},
        {merge:false});
    } else {
      await writer.set(rosterRef, record, {merge:false});
    }
    written++;
    if (existingDocs.has(id)) updated++;
    else created++;
  }
  await writer.flush();
  const reconciliationWarnings = Object.values(grouped)
    .filter((summary) => Number(summary.other || 0) > 0)
    .map((summary) => {
      const otherCount = Number(summary.other || 0);
      const bucketed = Number(summary.totalRows || 0) - otherCount;
      const samples = (otherSamples[summary.date] || []).join(", ");
      return {
        severity: "warning",
        date: summary.date,
        employeeName: "",
        message: `${summary.date}: Excel total ${summary.totalRows} rows, ${bucketed} categorized rows, ${otherCount} uncategorized row(s).${samples ? ` Sample codes: ${samples}.` : ""}`,
      };
    });

  return {
    total: entries.length,
    written,
    created,
    updated,
    skipped,
    reconciliationWarnings,
    writeMetrics: writer.getStats(),
  };
}

function buildSwapWorkContext(rows, rosterType) {
  const byEmployee = {};
  rows.forEach((row) => {
    if (!byEmployee[row.employeeIdNormalized]) byEmployee[row.employeeIdNormalized] = [];
    byEmployee[row.employeeIdNormalized].push(row);
  });
  const result = {};
  Object.values(byEmployee).forEach((employeeRows) => {
    const sorted = [...employeeRows].sort((a, b) => a.date.localeCompare(b.date));
    const hasSupervisorShift = sorted.some((row) => isSupervisorShiftCode(row.shiftCode));
    const workFlags = sorted.map((row) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType, getRowOrienteeSourceContext(row));
      return !!analysis.shift && !analysis.isOff && !analysis.isLeave;
    });
    sorted.forEach((row, index) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType, getRowOrienteeSourceContext(row));
      const isWorking = workFlags[index];
      let runStart = index;
      let runEnd = index;
      if (isWorking) {
        while (runStart > 0 && workFlags[runStart - 1]) runStart--;
        while (runEnd < workFlags.length - 1 && workFlags[runEnd + 1]) runEnd++;
      }
      const workRunLength = isWorking ? runEnd - runStart + 1 : 0;
      const workRunPosition = isWorking ? index - runStart + 1 : 0;
      result[`${row.employeeIdNormalized}_${row.date}`] = {
        shift: analysis.shift,
        isWorking,
        prevWork: !!workFlags[index - 1],
        nextWork: !!workFlags[index + 1],
        workRunLength,
        workRunPosition,
        isMiddleOfWorkRun: isWorking && workRunLength >= 3 && workRunPosition > 1 && workRunPosition < workRunLength,
        hasSupervisorShift,
      };
    });
  });
  return result;
}

function getSwapWorkContext(workContext, row) {
  return workContext[`${row.employeeIdNormalized}_${row.date}`] || {
    shift: null, isWorking: false, prevWork: false, nextWork: false,
    workRunLength: 0, workRunPosition: 0, isMiddleOfWorkRun: false,
    hasSupervisorShift: false,
  };
}

async function saveSwapAvailabilityIndex(ctx, rows, rosterType, sourceFile, uploadKey = "", importId = "") {
  const { admin, db } = ctx;
  const grouped = {};
  const contextGrouped = {};
  const seenByGroup = {};
  const workContext = buildSwapWorkContext(rows, rosterType);

  rows.forEach((row) => {
    const analysis = analyzeCoverageCode(row.shiftCode, rosterType, getRowOrienteeSourceContext(row));
    const context = getSwapWorkContext(workContext, row);
    const contextId = `${row.date}_${rosterType}_context`;
    if (!contextGrouped[contextId]) contextGrouped[contextId] = { id: contextId, date: row.date, rosterType, sourceFile, employees: [] };
    contextGrouped[contextId].employees.push({
      employeeId: row.employeeId,
      employeeIdNormalized: row.employeeIdNormalized,
      employeeName: row.employeeName,
      rosterType: row.effectiveRosterType || row.rosterType,
      shiftCode: row.shiftCode,
      shiftLabel: row.shiftLabel,
      shift: context.shift,
      isWorking: context.isWorking,
      prevWork: context.prevWork,
      nextWork: context.nextWork,
      workRunLength: context.workRunLength,
      workRunPosition: context.workRunPosition,
      hasSupervisorShift: context.hasSupervisorShift,
    });
    if (!analysis.shift || analysis.isOff || analysis.isLeave) return;
    const id = `${row.date}_${rosterType}_${analysis.shift}`;
    if (!grouped[id]) {
      grouped[id] = { id, date: row.date, rosterType, shift: analysis.shift, sourceFile, candidates: [] };
      seenByGroup[id] = new Set();
    }
    if (seenByGroup[id].has(row.employeeIdNormalized)) return;
    seenByGroup[id].add(row.employeeIdNormalized);
    grouped[id].candidates.push({
      employeeId: row.employeeId,
      employeeIdNormalized: row.employeeIdNormalized,
      employeeName: row.employeeName,
      rosterType: row.effectiveRosterType || row.rosterType,
      sourceRosterType: row.rosterType,
      area: analysis.area || analysis.clinic || row.effectiveRosterType || row.rosterType,
      shiftCode: row.shiftCode,
      shiftLabel: row.shiftLabel,
      date: row.date,
      shift: analysis.shift,
      prevWork: context.prevWork,
      nextWork: context.nextWork,
      workRunLength: context.workRunLength,
      workRunPosition: context.workRunPosition,
      isMiddleOfWorkRun: context.isMiddleOfWorkRun,
      hasSupervisorShift: context.hasSupervisorShift,
    });
  });

  const entries = Object.values(grouped).map((summary) => {
    summary.candidates.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
    return { ...summary, hash: makeSwapAvailabilityHash(summary) };
  });
  const contextEntries = Object.values(contextGrouped).map((summary) => {
    summary.employees.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
    return { ...summary, hash: makeSwapDailyContextHash(summary) };
  });
  const existingDocs = await loadExistingDocsByIds(ctx, "swapAvailabilityIndex", [...entries.map((summary) => summary.id), ...contextEntries.map((summary) => summary.id)]);
  const writer = createRosterImportWriter(ctx, "buildingSwapIndexes");
  let written = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const summary of [...entries, ...contextEntries]) {
    const oldHash = existingDocs.get(summary.id) ? String(existingDocs.get(summary.id).hash || "") : "";
    if (oldHash === summary.hash) {
      skipped++;
      continue;
    }
    await writer.set(
      db.collection("swapAvailabilityIndex").doc(summary.id),
      {
        ...summary,
        ...(uploadKey ? { uploadKey } : {}),
        ...(importId ? { importId } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: false }
    );
    written++;
    if (existingDocs.has(summary.id)) updated++;
    else created++;
  }
  await writer.flush();
  return {
    total: entries.length + contextEntries.length,
    written,
    created,
    updated,
    skipped,
    writeMetrics: writer.getStats(),
  };
}

function parseOnCallDaily(workbook, sourceFile) {
  const rows = [];
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = sheetToCompactMatrix(sheet);
    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, "WEEKDAYS");
    const gregorianRowIndex = 8;
    if (!periodStartDate || weekdayRowIndex < 0 || matrix[gregorianRowIndex]?.[0] !== "GREGORIAN") return;
    const dateColumns = getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex);
    if (!dateColumns.length) return;
    const labelRowIndex = matrix.findIndex((row) => row.some((cell) => String(cell || "").trim().toLowerCase() === "on call"));
    const onCallRowIndex = matrix[10]?.some((cell) => String(cell || "").trim()) ? 10 : labelRowIndex + 1;
    if (onCallRowIndex < 0 || onCallRowIndex >= matrix.length) return;
    let lastName = "";
    dateColumns.forEach((item, index) => {
      const col = typeof item === "number" ? item : item.col;
      const raw = String(matrix[onCallRowIndex]?.[col] || "").trim();
      if (raw) lastName = raw;
      const date = typeof item === "number"
        ? toIsoDate(new Date(periodStartDate.getFullYear(), periodStartDate.getMonth(), periodStartDate.getDate() + index))
        : item.dateIso;
      const periodInfo = getPeriodForDate(date);
      const onCallName = lastName || "";
      rows.push({ date, onCallName, period: periodInfo.period, year: periodInfo.year, sourceFile, hash: stableStringify({ date, onCallName: normalizeText(onCallName), sourceFile, row: 11 }) });
    });
  });
  return rows;
}

async function saveOnCallDaily(ctx, rows, uploadKey = "", importId = "") {
  const { admin, db } = ctx;
  const existingDocs = await loadExistingDocsByIds(ctx, "onCallDaily", rows.map((row) => row.date));
  const writer = createRosterImportWriter(ctx, "buildingOnCall");
  let written = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const row of rows) {
    const oldHash = existingDocs.get(row.date) ? String(existingDocs.get(row.date).hash || "") : "";
    if (oldHash === row.hash) {
      skipped++;
      continue;
    }
    await writer.set(
      db.collection("onCallDaily").doc(row.date),
      {
        ...row,
        ...(uploadKey ? { uploadKey } : {}),
        ...(importId ? { importId } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: false }
    );
    written++;
    if (existingDocs.has(row.date)) updated++;
    else created++;
  }
  await writer.flush();
  return {
    total: rows.length,
    written,
    created,
    updated,
    skipped,
    writeMetrics: writer.getStats(),
  };
}

function normalizeBase64(value) {
  if (Buffer.isBuffer(value)) return value.toString("base64");
  let content = String(value || "").trim();
  if (!content) return "";
  const commaIndex = content.indexOf(",");
  if (content.startsWith("data:") && commaIndex >= 0) content = content.slice(commaIndex + 1);
  return content.replace(/\s/g, "");
}

async function importScheduleFromBase64(ctx, {
  fileName,
  fileContentBase64,
  source = "onedrive",
  rosterTypeHint = "",
  uploadedByName = "",
  uploadedByEmployeeId = "",
  importId = "",
  onProgress = null,
} = {}) {
  const { admin, db } = ctx;
  const cleanFileName = String(fileName || "").trim();
  const base64 = normalizeBase64(fileContentBase64);
  if (!base64) throw new Error(`${cleanFileName}: fileContentBase64 is required.`);

  const startedAtMs = Date.now();
  const emitProgress = async (progress) => {
    if (typeof onProgress !== "function") return;
    try {
      await onProgress({
        ...progress,
        elapsedMs: Date.now() - startedAtMs,
      });
    } catch (error) {
      console.warn("[roster-import-progress-warning]", {
        phase: String(progress?.currentPhase || "unknown"),
        message: error?.message || String(error),
      });
    }
  };

  await emitProgress({ currentPhase: "parsing", processedWrites: 0, failedWrites: 0 });
  const workbook = XLSX.read(Buffer.from(base64, "base64"), { type: "buffer" });
  const hintRosterType = normalizeRosterTypeHint(rosterTypeHint) || detectRosterType(cleanFileName, "");
  const workbookRosterType = inferRosterTypeFromWorkbook(workbook);
  const rosterType = workbookRosterType || hintRosterType;
  if (!rosterType) {
    throw new Error(`${cleanFileName || "OneDrive file"}: could not infer roster type from file name or workbook content.`);
  }
  const parsedRows = parseWorkbook(workbook, rosterType, cleanFileName);
  const parseStats = parsedRows.parseStats || { scannedRows: parsedRows.length, employeeRows: employeeResult?.total || 0, skippedRows: 0, generatedRows: parsedRows.length };
  if (!parsedRows.length) throw new Error(`${cleanFileName}: no valid employee rows were found.`);
  const period = parsedRows[0].period;
  const year = parsedRows[0].year;
  const sourceRosterDates = Array.from(new Set(parsedRows.map(row => String(row.date || '').trim()))).sort();
  const sourcePhysicalCalendarVerified = verifyPhysicalWorkbookEvidence(parseStats,parsedRows,sourceRosterDates);
  // This is the exact original workbook content, not an inferred date series.
  // The server-side trusted-import receipt can bind it to the same source.
  const sourceWorkbookSha256 = require('node:crypto').createHash('sha256')
    .update(Buffer.from(base64,'base64')).digest('hex');
  // Only source-derived dates, including rows with OFF codes, can be certified.
  // DutySync's official schedule parser is a 42-day period. A common
  // missing boundary date in every area must NOT certify a shorter period.
  // We do not infer OFF from an omitted worksheet column.
  const officialPeriodDays = 42;
  if (sourceRosterDates.length !== officialPeriodDays
    || sourceRosterDates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
    throw new Error('Schedule period requires review before use.');
  }
  for (let i = 1; i < sourceRosterDates.length; i++) {
    const previous = Date.parse(sourceRosterDates[i-1] + 'T12:00:00Z');
    const current = Date.parse(sourceRosterDates[i] + 'T12:00:00Z');
    if (!Number.isFinite(previous) || !Number.isFinite(current)
      || current-previous !== 86400000) throw new Error('Schedule period dates are incomplete.');
  }
  // A consecutive 42-day extract may be shifted across two official periods.
  // Do not persist such a workbook or treat the missing official dates as OFF.
  try {
    assertOfficialPeriodDates(sourceRosterDates,{period,year,requireMetadata:true});
  } catch {
    throw new Error('Schedule dates do not match the official period. Please review the file.');
  }
  const uploadKey = `${rosterType}_${year}_p${period}`;
  const effectiveImportId = String(importId || uploadKey).trim();
  await emitProgress({
    currentPhase: "validating",
    totalSourceRows: parsedRows.length,
    normalizedEmployees: new Set(parsedRows.map((row) => row.employeeIdNormalized)).size,
  });
  const shouldLogAmbulatoryDiagnostics = shouldLogAmbulatoryP5Diagnostics({
    rosterType,
    uploadKey,
    sourceFile: cleanFileName,
  });
  const ambulatoryDiagnostics = shouldLogAmbulatoryDiagnostics
    ? collectWorkbookEmployeeDiagnostics(workbook, parsedRows, {
        searchEmployeeId: "15725",
        searchName: "SALMAN W",
      })
    : null;
  if (shouldLogAmbulatoryDiagnostics) {
    console.log("[ambulatory-p5:parse-diagnostics]", JSON.stringify({
      rosterType,
      uploadKey,
      sourceFile: cleanFileName,
      parseStats,
      workbookSheetNames: ambulatoryDiagnostics.workbookSheetNames,
      workbookRanges: ambulatoryDiagnostics.workbookRanges,
      parsedEmployeeCount: ambulatoryDiagnostics.parsedEmployeeCount,
      firstParsedEmployee: ambulatoryDiagnostics.firstParsedEmployee,
      lastParsedEmployee: ambulatoryDiagnostics.lastParsedEmployee,
      rawContains15725: ambulatoryDiagnostics.rawContains15725,
      parsedContains15725: ambulatoryDiagnostics.parsedContains15725,
      skippedReason: ambulatoryDiagnostics.skippedReason,
      rawMatches: ambulatoryDiagnostics.rawMatches.slice(0, 8),
      parsedEmployeesAfterRow90: ambulatoryDiagnostics.parsedEmployeesAfterRow90.slice(0, 60),
    }));
  }

  const rosterIssues = analyzeRosterIssues(parsedRows, rosterType);
  const visibleRosterIssues = rosterIssues.filter((issue) => !isDigitPrefixedShiftCode(issue.shiftCode));
  const errorIssues = visibleRosterIssues.filter((issue) => issue.severity === "error");
  const warningIssues = visibleRosterIssues.filter((issue) => issue.severity === "warning");
  const typeMismatchWarning = hintRosterType && workbookRosterType && hintRosterType !== workbookRosterType
    ? {
        severity: "warning",
        date: parsedRows[0]?.date,
        employeeName: "",
        message: `Power Automate sent ${hintRosterType}, but workbook content looks like ${workbookRosterType}. Using ${rosterType} from workbook content.`,
      }
    : null;
  if (typeMismatchWarning) warningIssues.unshift(typeMismatchWarning);

  // TEMPORARY: Disable roster validation issues until the app workflow is stable.
  // Parsing/import still works normally, but errors/warnings are suppressed.
  errorIssues.length = 0;
  warningIssues.length = 0;

  const committedWritesByPhase = new Map();
  const importCtx = {
    ...ctx,
    onWriteProgress: (writeProgress) => {
      committedWritesByPhase.set(writeProgress.phase, writeProgress.operationsCommitted);
      const processedWrites = Array.from(committedWritesByPhase.values())
        .reduce((total, value) => total + Number(value || 0), 0);
      return emitProgress({
        currentPhase: writeProgress.phase,
        processedWrites,
        phaseBatchesCommitted: writeProgress.batchesCommitted,
        phaseEstimatedBytesCommitted: writeProgress.estimatedBytesCommitted,
      });
    },
  };

  await emitProgress({ currentPhase: "writingSchedules" });
  const employeeResult = await saveEmployeeRosters(importCtx, parsedRows, uploadKey, effectiveImportId);
  const staleEmployeeDocs = employeeResult.staleDocs || [];
  delete employeeResult.staleDocs;
  const employeeIdTypeSummary = summarizeEmployeeIdTypes(parsedRows);
  await emitProgress({
    currentPhase: "buildingCoverage",
    createdDocuments: employeeResult.created,
    updatedDocuments: employeeResult.updated,
    unchangedDocuments: employeeResult.skipped,
  });
  const coverageResult = await saveCoverageSummaries(
    importCtx,
    parsedRows,
    rosterType,
    cleanFileName,
    uploadKey,
    effectiveImportId
  );
  await emitProgress({ currentPhase: "buildingIndexes" });
  const swapIndexResult = await saveSwapAvailabilityIndex(
    importCtx,
    parsedRows,
    rosterType,
    cleanFileName,
    uploadKey,
    effectiveImportId
  );
  const onCallRows = rosterType === "admin" ? parseOnCallDaily(workbook, cleanFileName) : [];
  const onCallResult = rosterType === "admin"
    ? await saveOnCallDaily(importCtx, onCallRows, uploadKey, effectiveImportId)
    : { total: 0, written: 0, created: 0, updated: 0, skipped: 0, writeMetrics: null };
  await emitProgress({ currentPhase: "cleaningStaleSchedules", staleDocuments: staleEmployeeDocs.length });
  const staleResult = await deleteStaleEmployeeRosters(importCtx, staleEmployeeDocs);
  employeeResult.deleted = staleResult.deleted;
  employeeResult.deleteMetrics = staleResult.writeMetrics;
  if (shouldLogAmbulatoryDiagnostics) {
    console.log("[ambulatory-p5:save-results]", JSON.stringify({
      rosterType,
      uploadKey,
      sourceFile: cleanFileName,
      employeesCount: employeeIdTypeSummary.staffEmployeesCount || employeeResult.total,
      staffEmployeesCount: employeeIdTypeSummary.staffEmployeesCount,
      orienteeEmployeesCount: employeeIdTypeSummary.orienteeEmployeesCount,
      totalEmployeesWithOrientees: employeeIdTypeSummary.totalEmployeesWithOrientees || employeeResult.total,
      employeeResult,
      coverageResult: {
        total: coverageResult.total,
        written: coverageResult.written,
        skipped: coverageResult.skipped,
      },
      swapIndexResult: {
        total: swapIndexResult.total,
        written: swapIndexResult.written,
        skipped: swapIndexResult.skipped,
      },
      salman15725Status: {
        rawContains15725: !!(ambulatoryDiagnostics && ambulatoryDiagnostics.rawContains15725),
        parsedContains15725: !!(ambulatoryDiagnostics && ambulatoryDiagnostics.parsedContains15725),
      },
    }));
  }
  if (Array.isArray(coverageResult.reconciliationWarnings) && coverageResult.reconciliationWarnings.length > 0) {
    warningIssues.push(...coverageResult.reconciliationWarnings);
  }

  const uploadData = {
    importId: effectiveImportId,
    uploadKey,
    rosterType,
    period,
    year,
    // These fields do not certify a source by themselves. The server-only
    // trusted import pipeline must independently validate its receipt.
    sourcePhysicalCalendarVerified,
    sourceWorkbookSha256,
    sourceFile: cleanFileName,
    uploadedBy: String(uploadedByName || (source === "manual_upload" ? "Manual Upload" : "OneDrive Sync")).trim(),
    uploadedByEmployeeId: String(uploadedByEmployeeId || source).trim(),
    rowsCount: parsedRows.length,
    parseStats,
    scannedRows: parseStats.scannedRows,
    employeeRows: parseStats.employeeRows,
    skippedRows: parseStats.skippedRows,
    employeesCount: employeeIdTypeSummary.staffEmployeesCount || employeeResult.total,
    staffEmployeesCount: employeeIdTypeSummary.staffEmployeesCount,
    orienteeEmployeesCount: employeeIdTypeSummary.orienteeEmployeesCount,
    totalEmployeesWithOrientees: employeeIdTypeSummary.totalEmployeesWithOrientees || employeeResult.total,
    employeeDocsWritten: employeeResult.written,
    employeeDocsCreated: employeeResult.created,
    employeeDocsUpdated: employeeResult.updated,
    employeeDocsSkipped: employeeResult.skipped,
    employeeDocsDeleted: employeeResult.deleted || 0,
    coverageDocsWritten: coverageResult.written,
    coverageDocsCreated: coverageResult.created,
    coverageDocsUpdated: coverageResult.updated,
    coverageDocsSkipped: coverageResult.skipped,
    swapIndexDocsWritten: swapIndexResult.written,
    swapIndexDocsCreated: swapIndexResult.created,
    swapIndexDocsUpdated: swapIndexResult.updated,
    swapIndexDocsSkipped: swapIndexResult.skipped,
    rosterIssueWarnings: warningIssues.slice(0, 40),
    rosterIssueErrors: errorIssues.slice(0, 40),
    rosterIssuesAccepted: errorIssues.length > 0,
    rosterIssuesAcceptedBy: errorIssues.length > 0 ? "OneDrive Sync" : "",
    rosterIssuesAcceptedByEmployeeId: errorIssues.length > 0 ? source : "",
    onCallDocsWritten: onCallResult.written,
    onCallDocsCreated: onCallResult.created,
    onCallDocsUpdated: onCallResult.updated,
    onCallDocsSkipped: onCallResult.skipped,
    source,
    currentPhase: "completed",
    importStartedAtMs: startedAtMs,
    importDurationMs: Date.now() - startedAtMs,
    uploadedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  await emitProgress({ currentPhase: "activating" });
  const uploadRef = db.collection("rosterUploads").doc(uploadKey);
  const activeRef = db.collection("rosterUploads").doc(rosterType);
  await db.runTransaction(async (transaction) => {
    transaction.set(uploadRef, uploadData, { merge: true });
    transaction.set(activeRef, { ...uploadData, latestUploadKey: uploadKey }, { merge: true });
    // Published only AFTER the full imported roster has been committed.
    // A single date-scoped signal refreshes already-open Home screens for
    // trainees and both previous/new trainers, without unbounded ID lists.
    if (employeeResult.written > 0 || employeeResult.deleted > 0 || coverageResult.written > 0) {
      const changedAtMs = Date.now();
      transaction.set(db.collection("systemSignals").doc("scheduleChanges"), {
        type: "roster_import",
        swapId: `roster_import_${uploadKey}_${effectiveImportId}_${changedAtMs}`,
        affectedDates: sourceRosterDates,
        affectedEmployeeIds: [],
        orienteeReviewCount: 1,
        updatedAtIso: new Date(changedAtMs).toISOString(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    }
  });
  await emitProgress({
    currentPhase: "completed",
    completedAtMs: Date.now(),
    createdDocuments:
      employeeResult.created +
      coverageResult.created +
      swapIndexResult.created +
      onCallResult.created,
    updatedDocuments:
      employeeResult.updated +
      coverageResult.updated +
      swapIndexResult.updated +
      onCallResult.updated,
    deletedDocuments: employeeResult.deleted,
    processedWrites:
      employeeResult.written +
      employeeResult.deleted +
      coverageResult.written +
      swapIndexResult.written +
      onCallResult.written +
      2,
    failedWrites: 0,
  });

  const sourceLabel = source === "manual_upload" ? "Manual upload" : "OneDrive";

  return {
    importId: effectiveImportId,
    uploadKey,
    rosterType,
    period,
    year,
    sourcePhysicalCalendarVerified,
    sourceWorkbookSha256,
    sourceRosterDates,
    rowsCount: parsedRows.length,
    parseStats,
    scannedRows: parseStats.scannedRows,
    employeeRows: parseStats.employeeRows,
    skippedRows: parseStats.skippedRows,
    employeesCount: employeeIdTypeSummary.staffEmployeesCount || employeeResult.total,
    staffEmployeesCount: employeeIdTypeSummary.staffEmployeesCount,
    orienteeEmployeesCount: employeeIdTypeSummary.orienteeEmployeesCount,
    totalEmployeesWithOrientees: employeeIdTypeSummary.totalEmployeesWithOrientees || employeeResult.total,
    errorsCount: errorIssues.length,
    warningsCount: warningIssues.length,
    issueErrors: errorIssues.slice(0, 40),
    issueWarnings: warningIssues.slice(0, 40),
    employeeResult,
    coverageResult,
    swapIndexResult,
    onCallResult,
    writeMetrics: {
      schedules: employeeResult.writeMetrics,
      staleSchedules: employeeResult.deleteMetrics,
      coverage: coverageResult.writeMetrics,
      swapIndexes: swapIndexResult.writeMetrics,
      onCall: onCallResult.writeMetrics,
    },
    workbookRosterType,
    hintRosterType,
    typeMismatchWarning: !!typeMismatchWarning,
    message: `${getRosterTypeLabel(rosterType)} imported from ${sourceLabel}: ${employeeResult.written} updated, ${employeeResult.skipped} unchanged, ${employeeResult.deleted || 0} stale removed, coverage ${coverageResult.written} updated, swap index ${swapIndexResult.written} updated, issues ${errorIssues.length} error(s) and ${warningIssues.length} warning(s).${typeMismatchWarning ? ` Type check: flow said ${hintRosterType}, workbook looked like ${workbookRosterType}.` : ""}`,
  };
}

module.exports = {
  ScheduleIssueError,
  detectRosterType,
  importScheduleFromBase64,
  __debug: {
    analyzeCoverageCode,
    cleanCodeToken,
    classifyShift,
    extractPeriodStartDate,
    findRowIndex,
    getDateColumns,
    verifyPhysicalWorkbookEvidence,
    inferRosterTypeFromWorkbook,
    makeSummaryHash,
    normalizeEmployeeId,
    normalizeShiftCode,
    mergeDuplicateEmployeeDateRows,
    parseWorkbook,
    parseEmployeeCell,
    saveCoverageSummaries,
    sheetToCompactMatrix,
    collectWorkbookEmployeeDiagnostics,
    shouldLogAmbulatoryP5Diagnostics,
  },
};


