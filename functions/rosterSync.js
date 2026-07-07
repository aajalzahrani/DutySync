const XLSX = require("xlsx");

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9,
  october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

const NON_COVERAGE_CODES = new Set([
  "R", "EL", "V", "EF", "EA", "HL", "ND", "FD", "RD", "PB9", "PB12",
  "SL", "TO", "OT", "OR", "PL", "BL", "STL", "EXL", "UL", "DL",
  "ML", "PTL", "MTL", "MTEL", "ACL", "MX", "GSO", "BLS", "NRP", "ACLS",
  "PALS", "O", "OFF",
]);

const NON_COVERAGE_LABELS = {
  R: "Request Off", EL: "Emergency Leave", V: "Vacation", EF: "Eid AlFitr",
  EA: "Eid AlAdha", HL: "Hajj Leave", ND: "National Day",
  FD: "Foundation Day", RD: "Respiratory Day", PB9: "Pay Back",
  PB12: "Pay Back", SL: "Sick Leave", TO: "Time Owing", OT: "Overtime",
  OR: "Operating Room", ED: "Education Day", PL: "Professional Leave",
  BL: "Business Leave", STL: "Study Leave", EXL: "Examination Leave",
  UL: "Unpaid Leave", DL: "Death Leave", ML: "Marriage Leave",
  PTL: "Paternity Leave", MTL: "Maternity Leave", MTEL: "Maternity Extend Leave",
  ACL: "Accompany Leave", MX: "Official Mission", GSO: "General Staff Orientation",
  BLS: "Life Support", NRP: "Life Support", ACLS: "Life Support", PALS: "Life Support",
};

const AMBULATORY_LABELS = {
  P1: "PFT Clinic",
  P7: "PFT Clinic",
  P11: "PFT Clinic",
  P15: "PFT Clinic",
  RH1: "PR Clinic",
  BR1: "Bronchoscopy Clinic",
  C1: "RACD Coordinator",
};

const SUPERVISOR_SHIFT_CODES = new Set(["NS", "PN", "AN", "DS", "AD", "PD"]);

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
  return String(value || "").replace(/\s+/g, "").trim().toUpperCase();
}

function startsWithLetterCode(value) {
  return /^[A-Z]/.test(normalizeShiftCode(value));
}

function isValidationEligibleCode(value) {
  const code = normalizeShiftCode(value);
  return /^[A-Z]/.test(code) && !/^\d/.test(code);
}

function isDigitPrefixedShiftCode(value) {
  return /^\d/.test(normalizeShiftCode(value));
}

function isSupervisorShiftCode(value) {
  return SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(value));
}

function cleanCodeToken(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "");
}

const ORIENTEE_DEBUG = process.env.DUTYSYNC_ORIENTEE_DEBUG === "1";

function logOrienteeDebug(event, payload) {
  if (!ORIENTEE_DEBUG) return;
  try {
    console.log(`[orientee:${event}]`, JSON.stringify(payload));
  } catch (error) {
    console.log(`[orientee:${event}]`, payload);
  }
}

function isPotentialOrienteeCode(value) {
  const code = cleanCodeToken(value).replace(/[^A-Z0-9]/g, "");
  return !!code && code.startsWith("O") && code !== "OFF" && !code.startsWith("OFF");
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function getPeriodForDate(dateInput) {
  const date = typeof dateInput === "string" ? new Date(`${dateInput}T00:00:00`) : dateInput;
  const periodLengthDays = 42;
  const msPerPeriod = periodLengthDays * 86400000;
  const anchorP1Start = new Date(2026, 0, 11);
  const cleanDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const index = Math.floor((cleanDate.getTime() - anchorP1Start.getTime()) / msPerPeriod);
  const periodStart = new Date(anchorP1Start.getTime() + index * msPerPeriod);
  const year = periodStart.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const jan1Index = Math.floor((jan1.getTime() - anchorP1Start.getTime()) / msPerPeriod);
  const jan1PeriodStart = new Date(anchorP1Start.getTime() + jan1Index * msPerPeriod);
  const firstIndexOfYear = jan1PeriodStart.getFullYear() === year ? jan1Index : jan1Index + 1;
  return { period: index - firstIndexOfYear + 1, year, label: `Period ${index - firstIndexOfYear + 1} ${year}` };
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

const EDUCATOR_9D_CODE = /^9D\d+$/i;

function classifyShift(code) {
  const value = normalizeShiftCode(code);
  if (!value || value === "O" || value === "OFF") return "OFF";
  if (value === "ED") return "DAY_SHIFT";
  if (EDUCATOR_9D_CODE.test(value)) return "DAY_SHIFT";
  if (NON_COVERAGE_LABELS[value]) return "VACATION";
  if (["DS", "AD", "PD"].includes(value)) return "SUPERVISOR_DAY";
  if (["NS", "AN", "PN"].includes(value)) return "SUPERVISOR_NIGHT";
  if (value.includes("AMBULATORY") || value.includes("AMB")) return "DAY_SHIFT";
  if (AMBULATORY_LABELS[value] || value === "CC" || value === "GC" || value === "DC" || value === "DG" || /^D[CG]\d*$/.test(value)) return "DAY_SHIFT";
  if (value === "NC" || value === "NG" || /^N[CG]\d*$/.test(value)) return "NIGHT_SHIFT";
  if (value === "D" || /^D\d+$/i.test(value)) return "DAY_SHIFT";
  if (value === "N" || /^N\d+$/i.test(value)) return "NIGHT_SHIFT";
  if (value === "ED") return "DAY_SHIFT";
  if (value.startsWith("9")) return "ADMIN_DAY";
  if (value.startsWith("6")) return "SHORT_DAY";
  return "OTHER";
}

function getShiftTime(code) {
  const value = normalizeShiftCode(code);
  if (!value || value === "O" || value === "OFF") return { startTime: null, endTime: null };
  if (["DS", "AD", "PD"].includes(value)) return { startTime: "07:00", endTime: "19:00" };
  if (["NS", "AN", "PN"].includes(value)) return { startTime: "19:00", endTime: "07:00" };
  if (value === "ED") return { startTime: "07:00", endTime: "16:00" };
  if (EDUCATOR_9D_CODE.test(value)) return { startTime: "07:00", endTime: "16:00" };
  if (AMBULATORY_LABELS[value] || value === "CC" || value === "GC") return { startTime: "07:00", endTime: "16:00" };
  if (value === "DC" || value === "DG" || /^D[CG]\d*$/.test(value)) return { startTime: "07:00", endTime: "19:00" };
  if (value === "NC" || value === "NG" || /^N[CG]\d*$/.test(value)) return { startTime: "19:00", endTime: "07:00" };
  if (value === "D" || /^D\d+$/i.test(value)) return { startTime: "07:00", endTime: "19:00" };
  if (value === "N" || /^N\d+$/i.test(value)) return { startTime: "19:00", endTime: "07:00" };
  if (value.startsWith("9")) return { startTime: "07:00", endTime: "16:00" };
  if (value.startsWith("6")) return { startTime: "10:00", endTime: "16:00" };
  return { startTime: null, endTime: null };
}

function getShiftLabel(code, rosterType) {
  const value = normalizeShiftCode(code);
  if (!value || value === "O" || value === "OFF") return "Off Duty";
  if (value === "ED") return "ED Education Day Shift";
  if (EDUCATOR_9D_CODE.test(value)) return `${value} Education Day`;
  if (value.includes("AMBULATORY") || value.includes("AMB")) return `${value} Ambulatory Shift`;
  if (AMBULATORY_LABELS[value]) return `${value} ${AMBULATORY_LABELS[value]}`;
  if (value === "CC") return "CC Critical Care Day Shift";
  if (value === "GC") return "GC General Care Day Shift";
  if (value === "DC" || /^DC\d+$/.test(value)) return `${value} Critical Care Day Shift`;
  if (value === "NC" || /^NC\d+$/.test(value)) return `${value} Critical Care Night Shift`;
  if (value === "DG" || /^DG\d+$/.test(value)) return `${value} General Care Day Shift`;
  if (value === "NG" || /^NG\d+$/.test(value)) return `${value} General Care Night Shift`;
  const supervisorMap = {
    DS: "Day Shift Supervisor", AD: "Adult Day Supervisor", PD: "Pediatric Day Supervisor",
    NS: "Night Shift Supervisor", AN: "Adult Night Supervisor", PN: "Pediatric Night Supervisor",
  };
  if (supervisorMap[value]) return supervisorMap[value];
  if (NON_COVERAGE_LABELS[value]) return `${value} ${NON_COVERAGE_LABELS[value]}`;
  const match = value.match(/^([DN])(\d+)$/);
  if (match) {
    const number = Number(match[2]);
    const shiftName = match[1] === "D" ? "Day" : "Night";
    if (number >= 40) return `${value} ER ${shiftName} Coverage`;
    if (rosterType === "cc") return `${value} Critical Care ${shiftName} Shift`;
    if (rosterType === "gc") return `${value} General Care ${shiftName} Shift`;
    if (rosterType === "ambulatory") return `${value} Ambulatory ${shiftName} Shift`;
    return `${value} ${shiftName} Shift`;
  }
  if (value === "D") return rosterType === "cc" ? "D Critical Care Day Shift" : rosterType === "gc" ? "D General Care Day Shift" : "D Day Shift";
  if (value === "N") return rosterType === "cc" ? "N Critical Care Night Shift" : rosterType === "gc" ? "N General Care Night Shift" : "N Night Shift";
  if (value.startsWith("9")) return `${value} Admin Day`;
  if (value.startsWith("6")) return `${value} Admin Day`;
  return value;
}

function parseOrienteeCode(rawCode, sourceRosterType) {
  const code = cleanCodeToken(rawCode).replace(/[^A-Z0-9]/g, "");
  if (!code || code === "OFF" || code.startsWith("OFF")) return null;
  if (!code.startsWith("O")) return null;

  const trainerNumber = (code.match(/\d+/g) || []).join("").replace(/^0+/, "");
  const hasC = code.includes("C");
  const hasG = code.includes("G");
  const hasN = code.includes("N");

  if (hasC || hasG) {
    const trainerRosterType = hasC ? "cc" : "gc";
    return {
      code,
      trainerNumber,
      trainerScope: trainerRosterType,
      trainerRosterType,
      trainerShift: hasN ? "night" : "day",
      targetArea: trainerRosterType,
      targetShift: hasN ? "night" : "day",
      unassigned: !trainerNumber,
    };
  }

  return {
    code,
    trainerNumber,
    trainerScope: trainerNumber ? "same" : "unassigned",
    trainerRosterType: trainerNumber ? (sourceRosterType || "") : (sourceRosterType || ""),
    trainerShift: "current",
    targetArea: sourceRosterType || "",
    targetShift: "current",
    unassigned: !trainerNumber,
  };
}

function analyzeCoverageCode(rawCode, sourceRosterType) {
  const code = cleanCodeToken(rawCode);
  const words = String(rawCode || "").toUpperCase();
  const orientee = parseOrienteeCode(code, sourceRosterType);
  const base = {
    shift: null,
    area: null,
    clinic: null,
    effectiveRosterType: sourceRosterType,
    isOff: !code || code === "OFF",
    isLeave: false,
    isOrientee: false,
    trainerNumber: "",
    trainerScope: "",
    trainerRosterType: "",
    orienteeCode: "",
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
      orienteeUnassigned: !!orientee.unassigned,
      orienteeCode: orientee.code || code,
      isOff: false,
    };
  }
  if (code === "ED") return { ...base, shift: "day" };
  if (EDUCATOR_9D_CODE.test(code)) return { ...base, shift: "day", clinic: "education" };
  if (NON_COVERAGE_CODES.has(code)) return { ...base, isLeave: !base.isOff };
  if (sourceRosterType === "ambulatory") {
    if (code.includes("AMBULATORY") || code.includes("AMB")) return { ...base, shift: "day", clinic: "ambulatory" };
    if (["P1", "P7", "P11", "P15"].includes(code)) return { ...base, shift: "day", clinic: "pft" };
    if (code === "RH1") return { ...base, shift: "day", clinic: "pr" };
    if (code === "BR1") return { ...base, shift: "day", clinic: "bronchoscopy" };
    if (code === "C1") return { ...base, shift: "day", clinic: "racd" };
    if (code === "CC") return { ...base, shift: "day", area: "cc", effectiveRosterType: "cc" };
    if (code === "GC") return { ...base, shift: "day", area: "gc", effectiveRosterType: "gc" };
  }
  const compact = code.replace(/[-_/]/g, "");
  const hasAmbulatory = compact.includes("AMBULATORY") || compact.includes("AMB");
  const hasGC = /(^|[^A-Z])GC([^A-Z]|$)/.test(words) || compact.includes("GC");
  const hasCC = /(^|[^A-Z])CC([^A-Z]|$)/.test(words) || compact.includes("CC");
  const defaultArea = sourceRosterType === "cc" || sourceRosterType === "gc" ? sourceRosterType : null;
  if (hasAmbulatory) return { ...base, shift: "day", clinic: "ambulatory" };
  if (compact === "CC" || (hasCC && !hasGC)) return { ...base, shift: "day", area: "cc", effectiveRosterType: "cc" };
  if (compact === "GC" || (hasGC && !hasCC)) return { ...base, shift: "day", area: "gc", effectiveRosterType: "gc" };
  if (["DS", "AD", "PD"].includes(compact)) return { ...base, shift: "day", area: defaultArea };
  if (["NS", "AN", "PN"].includes(compact)) return { ...base, shift: "night", area: defaultArea };
  const erMatch = compact.match(/^([DN])(\d+)$/);
  if (erMatch && Number(erMatch[2]) >= 40) return { ...base, shift: erMatch[1] === "D" ? "day" : "night", area: "er" };
  if (/^DG\d*$/.test(compact) || (hasGC && (compact.startsWith("D") || (compact.startsWith("GC") && compact.includes("D"))))) return { ...base, shift: "day", area: "gc", effectiveRosterType: "gc" };
  if (/^NG\d*$/.test(compact) || (hasGC && (compact.startsWith("N") || (compact.startsWith("GC") && compact.includes("N"))))) return { ...base, shift: "night", area: "gc", effectiveRosterType: "gc" };
  if (/^DC\d*$/.test(compact) || (hasCC && (compact.startsWith("D") || (compact.startsWith("CC") && compact.includes("D"))))) return { ...base, shift: "day", area: "cc", effectiveRosterType: "cc" };
  if (/^NC\d*$/.test(compact) || (hasCC && (compact.startsWith("N") || (compact.startsWith("CC") && compact.includes("N"))))) return { ...base, shift: "night", area: "cc", effectiveRosterType: "cc" };
  if (compact === "D" || /^D\d+$/.test(compact)) return { ...base, shift: "day", area: defaultArea };
  if (compact === "N" || /^N\d+$/.test(compact)) return { ...base, shift: "night", area: defaultArea };
  if (["DAY", "DAYS"].includes(compact)) return { ...base, shift: "day", area: defaultArea };
  if (["NIGHT", "NIGHTS"].includes(compact)) return { ...base, shift: "night", area: defaultArea };
    if (compact.startsWith("9") || compact.startsWith("6")) return { ...base, shift: "day", area: null };
    return base;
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
        const analysis = analyzeCoverageCode(shiftCode, rosterType);
        const effectiveRosterType = analysis.effectiveRosterType || rosterType;
        const time = getShiftTime(shiftCode);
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
          shiftType: classifyShift(shiftCode),
          shiftLabel: getShiftLabel(shiftCode, effectiveRosterType),
          startTime: time.startTime,
          endTime: time.endTime,
          period: periodInfo.period,
          year: periodInfo.year,
          sourceFile,
        });
      });
    }
  });

  stats.generatedRows = rows.length;
  rows.parseStats = stats;
  return rows;
}

function findRowIndex(matrix, keyword) {
  return matrix.findIndex((row) => row.some((cell) => String(cell || "").trim().toUpperCase() === keyword));
}

function getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex) {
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
  if (parsed.length >= 42) return parsed.slice(0, 42);
  if (parsed.length >= 35) {
    const seen = new Set(parsed.map((item) => item.col));
    const filled = [...parsed];
    let seedDate = parsed.length ? new Date(`${parsed[parsed.length - 1].dateIso}T00:00:00`) : fallbackStart;
    for (let col = 1; col <= 43 && filled.length < 42; col++) {
      if (seen.has(col)) continue;
      if (!seedDate || Number.isNaN(seedDate.getTime())) break;
      seedDate = new Date(seedDate.getFullYear(), seedDate.getMonth(), seedDate.getDate() + 1);
      filled.push({ col, dateIso: toIsoDate(seedDate) });
    }
    return filled.slice(0, 42);
  }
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
  const iso = text.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (year >= 2000 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(year, month - 1, day);
    }
  }
  const dmy = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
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

function ensureSixWeekDateColumns(columns) {
  const clean = [...new Set(columns)].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (clean.length >= 42) return clean.slice(0, 42);
  return Array.from({ length: 42 }, (_, i) => i + 1);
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
  return /^(?:DS|NS|AD|PD|AN|PN|D|N)\d*$/.test(compact);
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
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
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
    compactShifts[date] = { codeKey: s.codeKey, type: s.type, label: s.label || "", rosterType: s.rosterType || "", startTime: s.startTime || "", endTime: s.endTime || "" };
  });
  return stableStringify({
    rosterType: docData.rosterType,
    employeeIdNormalized: docData.employeeIdNormalized,
    employeeNameKey: docData.employeeNameKey,
    period: docData.period,
    year: docData.year,
    startDate: docData.startDate,
    endDate: docData.endDate,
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
      orienteeUnassigned: member.orienteeUnassigned,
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

async function commitWhenFull(batchState) {
  if (batchState.pending >= 400) {
    await batchState.batch.commit();
    batchState.batch = batchState.db.batch();
    batchState.pending = 0;
  }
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

async function saveEmployeeRosters(ctx, rows, uploadKey) {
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
      period: row.period,
      year: row.year,
    };
  });

  const entries = Object.entries(grouped).map(([docId, data]) => [docId, { ...data, rosterHash: makeRosterHash(data) }]);
  const existingDocs = await loadExistingDocsByIds(ctx, "employeeRosters", entries.map(([docId]) => docId));
  const batchState = { db, batch: db.batch(), pending: 0 };
  let written = 0;
  let skipped = 0;
  for (const [docId, data] of entries) {
    const existingDoc = existingDocs.get(docId) || null;
    const oldHash = existingDoc ? String(existingDoc.rosterHash || "") : "";
    const mustOverrideManualSchedule = hasScheduleOverrides(existingDoc);
    if (oldHash === data.rosterHash && !mustOverrideManualSchedule) {
      skipped++;
      continue;
    }
    batchState.batch.set(db.collection("employeeRosters").doc(docId), { ...data, uploadKey, uploadedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
    written++;
    batchState.pending++;
    await commitWhenFull(batchState);
  }
  if (batchState.pending > 0) await batchState.batch.commit();

  let deleted = 0;
  const expectedDocIds = new Set(entries.map(([docId]) => docId));
  const first = rows[0];
  if (first) {
    const existingSnap = await db.collection("employeeRosters")
      .where("rosterType", "==", first.rosterType)
      .where("period", "==", first.period)
      .where("year", "==", first.year)
      .get();
    const deleteState = { db, batch: db.batch(), pending: 0 };
    for (const existingDoc of existingSnap.docs) {
      if (expectedDocIds.has(existingDoc.id)) continue;
      deleteState.batch.delete(existingDoc.ref);
      deleted++;
      deleteState.pending++;
      await commitWhenFull(deleteState);
    }
    if (deleteState.pending > 0) await deleteState.batch.commit();
  }
  return { total: entries.length, written, skipped, deleted };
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
    orienteeUnassigned: !!analysis.orienteeUnassigned,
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
  const seenKey = `orienteeStaff|${row.employeeIdNormalized || row.employeeId || row.employeeName}|${analysis.orienteeCode || row.shiftCode}|${scope}|${trainerNumber}`;
  if (seenByDateShiftArea.has(seenKey)) {
    logOrienteeDebug("duplicate-skipped", {
      date: row.date,
      rawShiftCode: row.shiftCode,
      employeeName: row.employeeName,
      employeeId: row.employeeId,
      parsed: {
        sourceRosterType: row.rosterType,
        targetArea: analysis.targetArea,
        targetShift: analysis.targetShift,
        trainerNumber: analysis.trainerNumber,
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
      targetArea: analysis.targetArea,
      targetShift: analysis.targetShift,
      trainerNumber: analysis.trainerNumber,
      trainerScope: analysis.trainerScope,
      trainerRosterType: analysis.trainerRosterType,
      trainerShift: analysis.trainerShift,
    },
    member,
  });
}

async function saveCoverageSummaries(ctx, rows, rosterType, sourceFile) {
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
    const analysis = analyzeCoverageCode(code, rosterType);
    if (isPotentialOrienteeCode(code)) {
      logOrienteeDebug("parsed", {
        date: row.date,
        rawShiftCode: row.shiftCode,
        employeeName: row.employeeName,
        employeeId: row.employeeId,
        sourceRosterType: row.rosterType,
        targetArea: analysis.targetArea,
        targetShift: analysis.targetShift,
        trainerNumber: analysis.trainerNumber,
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
    if (analysis.isOff) {
      grouped[row.date].off++;
      return;
    }
    if (analysis.isOrientee) {
      addOrienteeStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date]);
      return;
    }
    if (["DS", "AD", "PD"].includes(code)) {
      grouped[row.date].supervisorDay++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "supervisorDay", "Supervisor Day", "supervisor");
      return;
    }
    if (["NS", "AN", "PN"].includes(code)) {
      grouped[row.date].supervisorNight++;
      addCoverageStaff(grouped[row.date], row, analysis, onDutySeenByDate[row.date], "supervisorNight", "Supervisor Night", "supervisor");
      return;
    }
    if (EDUCATOR_9D_CODE.test(code)) {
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
      !SUPERVISOR_SHIFT_CODES.has(code)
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
  const batchState = { db, batch: db.batch(), pending: 0 };
  let written = 0;
  let skipped = 0;
  for (const summary of entries) {
    const id = `${summary.date}_${rosterType}`;
    const oldHash = existingDocs.get(id) ? String(existingDocs.get(id).summaryHash || "") : "";
    if (oldHash === summary.summaryHash) {
      skipped++;
      continue;
    }
    batchState.batch.set(db.collection("rosterDailyCoverage").doc(id), { ...summary, uploadedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
    written++;
    batchState.pending++;
    await commitWhenFull(batchState);
  }
  if (batchState.pending > 0) await batchState.batch.commit();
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

  return { total: entries.length, written, skipped, reconciliationWarnings };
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
    const hasSupervisorShift = sorted.some((row) => SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(row.shiftCode)));
    const workFlags = sorted.map((row) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
      return !!analysis.shift && !analysis.isOff && !analysis.isLeave;
    });
    sorted.forEach((row, index) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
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

async function saveSwapAvailabilityIndex(ctx, rows, rosterType, sourceFile) {
  const { admin, db } = ctx;
  const grouped = {};
  const contextGrouped = {};
  const seenByGroup = {};
  const workContext = buildSwapWorkContext(rows, rosterType);

  rows.forEach((row) => {
    const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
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
  const batchState = { db, batch: db.batch(), pending: 0 };
  let written = 0;
  let skipped = 0;
  for (const summary of [...entries, ...contextEntries]) {
    const oldHash = existingDocs.get(summary.id) ? String(existingDocs.get(summary.id).hash || "") : "";
    if (oldHash === summary.hash) {
      skipped++;
      continue;
    }
    batchState.batch.set(db.collection("swapAvailabilityIndex").doc(summary.id), { ...summary, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
    written++;
    batchState.pending++;
    await commitWhenFull(batchState);
  }
  if (batchState.pending > 0) await batchState.batch.commit();
  return { total: entries.length + contextEntries.length, written, skipped };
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

async function saveOnCallDaily(ctx, rows) {
  const { admin, db } = ctx;
  const existingDocs = await loadExistingDocsByIds(ctx, "onCallDaily", rows.map((row) => row.date));
  const batchState = { db, batch: db.batch(), pending: 0 };
  let written = 0;
  let skipped = 0;
  for (const row of rows) {
    const oldHash = existingDocs.get(row.date) ? String(existingDocs.get(row.date).hash || "") : "";
    if (oldHash === row.hash) {
      skipped++;
      continue;
    }
    batchState.batch.set(db.collection("onCallDaily").doc(row.date), { ...row, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
    written++;
    batchState.pending++;
    await commitWhenFull(batchState);
  }
  if (batchState.pending > 0) await batchState.batch.commit();
  return { total: rows.length, written, skipped };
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
} = {}) {
  const { admin, db } = ctx;
  const cleanFileName = String(fileName || "").trim();
  const base64 = normalizeBase64(fileContentBase64);
  if (!base64) throw new Error(`${cleanFileName}: fileContentBase64 is required.`);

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
  const uploadKey = `${rosterType}_${year}_p${period}`;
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

  const employeeResult = await saveEmployeeRosters(ctx, parsedRows, uploadKey);
  const employeeIdTypeSummary = summarizeEmployeeIdTypes(parsedRows);
  const coverageResult = await saveCoverageSummaries(ctx, parsedRows, rosterType, cleanFileName);
  const swapIndexResult = await saveSwapAvailabilityIndex(ctx, parsedRows, rosterType, cleanFileName);
  const onCallRows = rosterType === "admin" ? parseOnCallDaily(workbook, cleanFileName) : [];
  const onCallResult = rosterType === "admin" ? await saveOnCallDaily(ctx, onCallRows) : { total: 0, written: 0, skipped: 0 };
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
    uploadKey,
    rosterType,
    period,
    year,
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
    employeeDocsSkipped: employeeResult.skipped,
    employeeDocsDeleted: employeeResult.deleted || 0,
    coverageDocsWritten: coverageResult.written,
    coverageDocsSkipped: coverageResult.skipped,
    swapIndexDocsWritten: swapIndexResult.written,
    swapIndexDocsSkipped: swapIndexResult.skipped,
    rosterIssueWarnings: warningIssues.slice(0, 40),
    rosterIssueErrors: errorIssues.slice(0, 40),
    rosterIssuesAccepted: errorIssues.length > 0,
    rosterIssuesAcceptedBy: errorIssues.length > 0 ? "OneDrive Sync" : "",
    rosterIssuesAcceptedByEmployeeId: errorIssues.length > 0 ? source : "",
    onCallDocsWritten: onCallResult.written,
    onCallDocsSkipped: onCallResult.skipped,
    source,
    uploadedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  await db.collection("rosterUploads").doc(uploadKey).set(uploadData, { merge: true });
  await db.collection("rosterUploads").doc(rosterType).set({ ...uploadData, latestUploadKey: uploadKey }, { merge: true });

  const sourceLabel = source === "manual_upload" ? "Manual upload" : "OneDrive";

  return {
    rosterType,
    period,
    year,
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
    parseWorkbook,
    parseEmployeeCell,
    collectWorkbookEmployeeDiagnostics,
    shouldLogAmbulatoryP5Diagnostics,
  },
};


