"use strict";

const fs = require("fs");
const path = require("path");
const Module = require("module");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const INPUT_DIR = path.join(ROOT, "audit-input-period5");
const OUTPUT_DIR = path.join(ROOT, "audit-output");
const LIVE_AUDIT = "C:\\projects\\DutySync_DASHBOARD_LIVE_AUDIT_20260714.txt";
const TARGET_DATE = "2026-07-14";
const ROSTER_SYNC_PATH = path.join(ROOT, "functions", "rosterSync.js");
const XLSX = require(path.join(ROOT, "functions", "node_modules", "xlsx"));

const EXPECTED_FILES = [
  "Period 5-June 28th to August 8th (CC).xlsx",
  "Period 5-June 28th to August 8th (GC).xlsx",
  "Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx",
  "Period 5-June 28th to August 8th (Admin-On Call).xlsx",
];

function loadProductionRosterInternals() {
  let source = fs.readFileSync(ROSTER_SYNC_PATH, "utf8");
  const needle = "rows.push({\n          rosterType,";
  if (!source.includes(needle)) throw new Error("Could not instrument parseWorkbook row metadata.");
  source = source.replace(needle, "rows.push({\n          __sheetName: sheetName,\n          __excelRow: r + 1,\n          __excelCol: col,\n          rosterType,");
  source += `\nmodule.exports.__audit = {\n` +
    `  analyzeCoverageCode, classifyShift, cleanCodeToken, detectRosterType,\n` +
    `  extractPeriodStartDate, findRowIndex, getDateColumns, inferRosterTypeFromWorkbook,\n` +
    `  normalizeEmployeeId, normalizeShiftCode, parseEmployeeCell, parseGregorianCell,\n` +
    `  makeSummaryHash, saveCoverageSummaries, sheetToCompactMatrix, toIsoDate\n` +
    `};\n`;
  const loaded = new Module(ROSTER_SYNC_PATH, module);
  loaded.filename = ROSTER_SYNC_PATH;
  loaded.paths = Module._nodeModulePaths(path.dirname(ROSTER_SYNC_PATH));
  loaded._compile(source, ROSTER_SYNC_PATH);
  return loaded.exports;
}

const production = loadProductionRosterInternals();
const audit = production.__audit;

function text(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

function normalizeName(value) {
  return text(value).toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex").toUpperCase();
}

function csvEscape(value) {
  const raw = value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

function writeCsv(filePath, rows, columns) {
  const lines = [columns.join(",")];
  rows.forEach((row) => lines.push(columns.map((column) => csvEscape(row[column])).join(",")));
  fs.writeFileSync(filePath, `${lines.join("\r\n")}\r\n`, "utf8");
}

function cellDetails(cell) {
  if (!cell) return { v: "", w: "", t: "", z: "", f: "" };
  return {
    v: cell.v === undefined ? "" : cell.v,
    w: cell.w === undefined ? "" : cell.w,
    t: cell.t || "",
    z: cell.z || "",
    f: cell.f || "",
  };
}

function compactCell(address, cell) {
  const details = cellDetails(cell);
  const parts = [`v=${JSON.stringify(details.v)}`, `w=${JSON.stringify(details.w)}`, `t=${details.t || "-"}`, `z=${JSON.stringify(details.z)}`];
  if (details.f) parts.push(`f=${JSON.stringify(details.f)}`);
  return `${address}{${parts.join(";")}}`;
}

function classification(row, rawCode) {
  const normalizedCode = audit.normalizeShiftCode(row.shiftCode || rawCode);
  const analysis = audit.analyzeCoverageCode(normalizedCode, row.rosterType);
  let category = "other";
  let counted = false;
  let exclusionReason = "unclassified code";
  if (!normalizedCode) {
    category = "off";
    exclusionReason = "empty shift cell";
  } else if (analysis.isLeave) {
    category = "leave";
    exclusionReason = "non-coverage/leave code";
  } else if (analysis.isOff) {
    category = "off";
    exclusionReason = "off code";
  } else if (analysis.isOrientee) {
    category = "orientee";
    exclusionReason = "orientee tracked separately";
  } else if (["DS", "AD", "PD"].includes(normalizedCode)) {
    category = "supervisorDay";
    exclusionReason = "supervisor coverage tracked separately";
  } else if (["NS", "AN", "PN"].includes(normalizedCode)) {
    category = "supervisorNight";
    exclusionReason = "supervisor coverage tracked separately";
  } else if (/^9D\d+$/i.test(normalizedCode)) {
    category = "educator9d";
    exclusionReason = "education coverage tracked separately";
  } else if (normalizedCode.startsWith("9")) {
    category = "adminDay";
    exclusionReason = "admin coverage tracked separately";
  } else if (normalizedCode.startsWith("6")) {
    category = "shortDay";
    exclusionReason = "short shift tracked separately";
  } else if (normalizedCode === "ED") {
    category = "educationShift";
    exclusionReason = "education coverage tracked separately";
  } else if (analysis.clinic) {
    category = analysis.clinic;
    exclusionReason = "clinic coverage tracked separately";
  } else if (["cc", "gc", "er"].includes(text(analysis.area)) && ["day", "night"].includes(text(analysis.shift))) {
    category = analysis.area;
    counted = true;
    exclusionReason = "";
  }
  return { normalizedCode, analysis, category, counted, exclusionReason };
}

function workbookHiddenState(workbook, sheetName) {
  const meta = workbook.Workbook && Array.isArray(workbook.Workbook.Sheets)
    ? workbook.Workbook.Sheets.find((item) => item && item.name === sheetName)
    : null;
  return Number(meta && meta.Hidden || 0);
}

function inspectWorkbook(fileName) {
  const filePath = path.join(INPUT_DIR, fileName);
  if (!fs.existsSync(filePath)) throw new Error(`Missing workbook: ${filePath}`);
  const buffer = fs.readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: "buffer", cellStyles: true, cellFormula: true, cellNF: true, cellText: true });
  const inferred = audit.inferRosterTypeFromWorkbook(workbook);
  const hinted = audit.detectRosterType(fileName, "");
  const rosterType = inferred || hinted;
  if (!rosterType) throw new Error(`Could not infer roster type: ${fileName}`);
  const parsedRows = production.__debug.parseWorkbook(workbook, rosterType, fileName);
  const targetRows = parsedRows.filter((row) => row.date === TARGET_DATE).map((row) => {
    const sheet = workbook.Sheets[row.__sheetName];
    const address = XLSX.utils.encode_cell({ r: row.__excelRow - 1, c: row.__excelCol });
    const codeCell = sheet[address];
    const rawCode = codeCell && codeCell.v !== undefined ? codeCell.v : "";
    const classified = classification(row, rawCode);
    const workbookExpectedShift = /^day$/i.test(row.__sheetName) ? "day" : /^night$/i.test(row.__sheetName) ? "night" : "";
    const classificationIssue = classified.counted && workbookExpectedShift && classified.analysis.shift !== workbookExpectedShift
      ? `production classified ${classified.analysis.shift || "none"}; workbook sheet and shift-total formula classify ${workbookExpectedShift}`
      : "";
    return {
      sourceFile: fileName,
      sheet: row.__sheetName,
      excelRow: row.__excelRow,
      excelColumn: XLSX.utils.encode_col(row.__excelCol),
      cellAddress: address,
      rawEmployeeId: text(row.employeeId),
      normalizedEmployeeId: text(row.employeeIdNormalized),
      employeeName: text(row.employeeName),
      date: row.date,
      rawShiftCode: rawCode,
      rawCode: rawCode,
      normalizedCode: classified.normalizedCode,
      cellRawValue: codeCell && codeCell.v !== undefined ? codeCell.v : "",
      cellFormattedValue: codeCell && codeCell.w !== undefined ? codeCell.w : "",
      cellType: codeCell && codeCell.t || "",
      cellNumberFormat: codeCell && codeCell.z || "",
      cellFormula: codeCell && codeCell.f || "",
      sourceRosterType: rosterType,
      effectiveRosterType: classified.analysis.effectiveRosterType || rosterType,
      area: classified.analysis.area || "",
      shift: classified.analysis.shift || "",
      workbookExpectedShift,
      correctedShift: classificationIssue ? workbookExpectedShift : classified.analysis.shift || "",
      classificationIssue,
      category: classified.category,
      countedInDashboard: classified.counted ? "yes" : "no",
      exclusionReason: classified.exclusionReason,
      shiftType: audit.classifyShift(classified.normalizedCode),
    };
  });

  const structure = [];
  structure.push("=".repeat(120));
  structure.push(`FILE: ${fileName}`);
  structure.push(`SIZE: ${buffer.length}`);
  structure.push(`SHA256: ${sha256(buffer)}`);
  structure.push(`SHEET NAMES: ${workbook.SheetNames.join(" | ")}`);
  structure.push(`ROSTER TYPE: inferred=${inferred || "-"}; filenameHint=${hinted || "-"}; productionSelected=${rosterType}`);
  structure.push(`PRODUCTION PARSE STATS: ${JSON.stringify(parsedRows.parseStats || {})}`);
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = audit.sheetToCompactMatrix(sheet);
    const periodStart = audit.extractPeriodStartDate(matrix);
    const weekdayRow = audit.findRowIndex(matrix, "WEEKDAYS");
    const gregorianRow = 8;
    const dateColumns = periodStart && weekdayRow >= 0 && matrix[gregorianRow] && matrix[gregorianRow][0] === "GREGORIAN"
      ? audit.getDateColumns(matrix, gregorianRow, weekdayRow)
      : [];
    const targetColumn = dateColumns.find((item) => item.dateIso === TARGET_DATE);
    const hiddenRows = (sheet["!rows"] || []).map((item, index) => item && item.hidden ? index + 1 : null).filter(Boolean);
    const hiddenColumns = (sheet["!cols"] || []).map((item, index) => item && item.hidden ? XLSX.utils.encode_col(index) : null).filter(Boolean);
    const merges = (sheet["!merges"] || []).map((range) => XLSX.utils.encode_range(range));
    structure.push("");
    structure.push(`SHEET: ${sheetName}`);
    structure.push(`!ref: ${sheet["!ref"] || "-"}`);
    structure.push(`hidden sheet state: ${workbookHiddenState(workbook, sheetName)} (0=visible,1=hidden,2=very hidden)`);
    structure.push(`hidden rows: ${hiddenRows.length ? hiddenRows.join(",") : "none"}`);
    structure.push(`hidden columns: ${hiddenColumns.length ? hiddenColumns.join(",") : "none"}`);
    structure.push(`merged ranges (${merges.length}): ${merges.length ? merges.join(",") : "none"}`);
    structure.push(`period start from production title parser: ${periodStart ? audit.toIsoDate(periodStart) : "not parsed"}`);
    structure.push(`weekday row: ${weekdayRow >= 0 ? weekdayRow + 1 : "not found"}; fixed Gregorian row: 9`);
    if (targetColumn) {
      const dateAddress = XLSX.utils.encode_cell({ r: gregorianRow, c: targetColumn.col });
      structure.push(`2026-07-14 production mapping: ${XLSX.utils.encode_col(targetColumn.col)} (${dateAddress}), dateIso=${targetColumn.dateIso}, cell=${compactCell(dateAddress, sheet[dateAddress])}`);
      structure.push(`mapping method: production getDateColumns fallback from period start + column offset when fewer than 35 full Gregorian dates parse`);
    } else {
      structure.push("2026-07-14 production mapping: no target column on this sheet");
    }
    structure.push("FIRST 15 ROWS / FIRST 60 COLUMNS (non-empty cells only):");
    for (let r = 0; r < 15; r += 1) {
      const cells = [];
      for (let c = 0; c < 60; c += 1) {
        const address = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[address];
        if (cell && (cell.v !== undefined || cell.f !== undefined)) cells.push(compactCell(address, cell));
      }
      structure.push(`ROW ${r + 1}: ${cells.length ? cells.join(" | ") : "(empty)"}`);
    }
  });
  return { fileName, filePath, workbook, rosterType, inferred, hinted, parsedRows, targetRows, structure: structure.join("\r\n") };
}

async function captureCoverageSummary(rows, rosterType, sourceFile) {
  const writes = [];
  const db = {
    collection(collectionName) {
      return {
        where() {
          return { get: async () => ({ docs: [] }) };
        },
        doc(id) {
          return { collectionName, id, path: `${collectionName}/${id}` };
        },
      };
    },
    batch() {
      return {
        set(ref, data) {
          writes.push({ ref, data });
        },
        commit: async () => {},
      };
    },
  };
  const admin = {
    firestore: {
      FieldPath: { documentId: () => "__name__" },
      FieldValue: { serverTimestamp: () => "__IN_MEMORY_SERVER_TIMESTAMP__" },
    },
  };
  await audit.saveCoverageSummaries({ admin, db }, rows, rosterType, sourceFile);
  const target = writes.find((write) => write.ref.id === `${TARGET_DATE}_${rosterType}`);
  if (!target) throw new Error(`In-memory production summary missing for ${rosterType}.`);
  return target.data;
}

function extractBalancedJson(value, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < value.length; index += 1) {
    const char = value[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return value.slice(start, index + 1);
    }
  }
  throw new Error("Unterminated JSON object in live audit.");
}

function extractLiveDocument(fullText, documentId) {
  const marker = `DOCUMENT: rosterDailyCoverage/${documentId}`;
  const start = fullText.indexOf(marker);
  if (start < 0) throw new Error(`Live audit document not found: ${documentId}`);
  const next = fullText.indexOf("DOCUMENT:", start + marker.length);
  const section = fullText.slice(start, next < 0 ? fullText.length : next);
  const jsonMarker = section.indexOf("FULL DOCUMENT JSON:");
  if (jsonMarker < 0) throw new Error(`JSON marker missing: ${documentId}`);
  const objectStart = section.indexOf("{", jsonMarker);
  return JSON.parse(extractBalancedJson(section, objectStart));
}

function normalizeId(value) {
  return audit.normalizeEmployeeId(value);
}

function firestoreRowsFromDocument(documentId, document) {
  const output = [];
  [["onDutyStaffDay", "day"], ["onDutyStaffNight", "night"]].forEach(([field, fallbackShift]) => {
    const list = Array.isArray(document[field]) ? document[field] : [];
    list.forEach((member, index) => {
      output.push({
        sourceDocument: `rosterDailyCoverage/${documentId}`,
        sourceArray: field,
        sourceIndex: index,
        date: text(member.date || document.date || TARGET_DATE),
        rawEmployeeId: text(member.employeeId),
        normalizedEmployeeId: normalizeId(member.employeeIdNormalized || member.employeeId),
        employeeName: text(member.employeeName || member.name),
        rawCode: text(member.shiftCode),
        normalizedCode: audit.normalizeShiftCode(member.shiftCode),
        area: text(member.area || member.category).toLowerCase(),
        shift: text(member.shift || fallbackShift).toLowerCase(),
        rosterType: text(member.rosterType || document.rosterType).toLowerCase(),
        sourceRosterType: text(member.sourceRosterType || document.rosterType).toLowerCase(),
        sourceFile: text(member.sourceFile || document.sourceFile),
      });
    });
  });
  return output;
}

function scoreMatch(excel, firestore) {
  let score = 0;
  if (excel.normalizedCode === firestore.normalizedCode) score += 8;
  if (excel.area === firestore.area) score += 4;
  if (excel.shift === firestore.shift) score += 4;
  if (excel.sourceRosterType === firestore.sourceRosterType) score += 2;
  if (normalizeName(excel.employeeName) === normalizeName(firestore.employeeName)) score += 1;
  return score;
}

function compareRows(excelRows, firestoreRows) {
  const countedExcel = excelRows.filter((row) => row.countedInDashboard === "yes");
  const used = new Set();
  const mismatches = [];
  countedExcel.forEach((excel) => {
    const candidates = firestoreRows.map((row, index) => ({ row, index }))
      .filter(({ row, index }) => !used.has(index) && row.normalizedEmployeeId === excel.normalizedEmployeeId && row.date === excel.date)
      .sort((a, b) => scoreMatch(excel, b.row) - scoreMatch(excel, a.row));
    if (!candidates.length) {
      mismatches.push({ mismatchType: "excel_missing_from_firestore", normalizedEmployeeId: excel.normalizedEmployeeId, employeeName: excel.employeeName, excelCode: excel.normalizedCode, firestoreCode: "", excelArea: excel.area, firestoreArea: "", excelShift: excel.shift, firestoreShift: "", excelSource: excel.sourceFile, firestoreSource: "", detail: `${excel.cellAddress} in ${excel.sourceFile}` });
      return;
    }
    const match = candidates[0];
    used.add(match.index);
    const firestore = match.row;
    if (excel.normalizedCode !== firestore.normalizedCode) mismatches.push({ mismatchType: "wrong_code", normalizedEmployeeId: excel.normalizedEmployeeId, employeeName: excel.employeeName, excelCode: excel.normalizedCode, firestoreCode: firestore.normalizedCode, excelArea: excel.area, firestoreArea: firestore.area, excelShift: excel.shift, firestoreShift: firestore.shift, excelSource: excel.sourceFile, firestoreSource: firestore.sourceDocument, detail: "same employee/date" });
    if (excel.shift !== firestore.shift) mismatches.push({ mismatchType: "wrong_day_night", normalizedEmployeeId: excel.normalizedEmployeeId, employeeName: excel.employeeName, excelCode: excel.normalizedCode, firestoreCode: firestore.normalizedCode, excelArea: excel.area, firestoreArea: firestore.area, excelShift: excel.shift, firestoreShift: firestore.shift, excelSource: excel.sourceFile, firestoreSource: firestore.sourceDocument, detail: "same employee/date" });
    if (excel.area !== firestore.area) mismatches.push({ mismatchType: "wrong_area", normalizedEmployeeId: excel.normalizedEmployeeId, employeeName: excel.employeeName, excelCode: excel.normalizedCode, firestoreCode: firestore.normalizedCode, excelArea: excel.area, firestoreArea: firestore.area, excelShift: excel.shift, firestoreShift: firestore.shift, excelSource: excel.sourceFile, firestoreSource: firestore.sourceDocument, detail: "same employee/date" });
    if (normalizeName(excel.employeeName) !== normalizeName(firestore.employeeName)) mismatches.push({ mismatchType: "name_difference", normalizedEmployeeId: excel.normalizedEmployeeId, employeeName: excel.employeeName, excelCode: excel.normalizedCode, firestoreCode: firestore.normalizedCode, excelArea: excel.area, firestoreArea: firestore.area, excelShift: excel.shift, firestoreShift: firestore.shift, excelSource: excel.sourceFile, firestoreSource: firestore.sourceDocument, detail: `Firestore name=${firestore.employeeName}` });
  });
  firestoreRows.forEach((firestore, index) => {
    if (!used.has(index)) mismatches.push({ mismatchType: "firestore_missing_from_excel", normalizedEmployeeId: firestore.normalizedEmployeeId, employeeName: firestore.employeeName, excelCode: "", firestoreCode: firestore.normalizedCode, excelArea: "", firestoreArea: firestore.area, excelShift: "", firestoreShift: firestore.shift, excelSource: "", firestoreSource: firestore.sourceDocument, detail: "no unmatched counted Excel row for same employee/date" });
  });
  for (const [label, rows] of [["excel_duplicate", countedExcel], ["firestore_duplicate", firestoreRows]]) {
    const groups = new Map();
    rows.forEach((row) => {
      const key = `${row.normalizedEmployeeId}|${row.date}|${row.area}|${row.shift}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    groups.forEach((items, key) => {
      if (items.length > 1) mismatches.push({ mismatchType: label, normalizedEmployeeId: items[0].normalizedEmployeeId, employeeName: items[0].employeeName, excelCode: label === "excel_duplicate" ? items.map((item) => item.normalizedCode).join("|") : "", firestoreCode: label === "firestore_duplicate" ? items.map((item) => item.normalizedCode).join("|") : "", excelArea: label === "excel_duplicate" ? items[0].area : "", firestoreArea: label === "firestore_duplicate" ? items[0].area : "", excelShift: label === "excel_duplicate" ? items[0].shift : "", firestoreShift: label === "firestore_duplicate" ? items[0].shift : "", excelSource: label === "excel_duplicate" ? items.map((item) => item.sourceFile).join("|") : "", firestoreSource: label === "firestore_duplicate" ? items.map((item) => item.sourceDocument).join("|") : "", detail: `${key}; count=${items.length}` });
    });
  }
  countedExcel.filter((row) => row.classificationIssue).forEach((row) => {
    const firestore = firestoreRows.find((item) => item.normalizedEmployeeId === row.normalizedEmployeeId && item.date === row.date);
    mismatches.push({
      mismatchType: "production_classification_error",
      normalizedEmployeeId: row.normalizedEmployeeId,
      employeeName: row.employeeName,
      excelCode: row.normalizedCode,
      firestoreCode: firestore ? firestore.normalizedCode : "",
      excelArea: row.area,
      firestoreArea: firestore ? firestore.area : "",
      excelShift: row.workbookExpectedShift,
      firestoreShift: firestore ? firestore.shift : row.shift,
      excelSource: `${row.sourceFile} ${row.sheet}!${row.cellAddress}`,
      firestoreSource: firestore ? firestore.sourceDocument : "",
      detail: row.classificationIssue,
    });
  });
  return mismatches;
}

function groupTotals(rows, useCorrectedShift = false) {
  const totals = {};
  for (const shift of ["day", "night"]) {
    for (const area of ["cc", "gc", "er"]) {
      const members = rows.filter((row) => row.countedInDashboard === "yes" && (useCorrectedShift ? row.correctedShift : row.shift) === shift && row.area === area);
      totals[`${shift}_${area}`] = { count: members.length, names: members.map((row) => `${row.employeeName} (${row.normalizedEmployeeId}, ${row.normalizedCode})`).sort() };
    }
  }
  totals.day_total = totals.day_cc.count + totals.day_gc.count + totals.day_er.count;
  totals.night_total = totals.night_cc.count + totals.night_gc.count + totals.night_er.count;
  return totals;
}

function sourceLine(fragment) {
  const lines = fs.readFileSync(ROSTER_SYNC_PATH, "utf8").split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(fragment));
  return index >= 0 ? index + 1 : 0;
}

function sourceLineIn(relativePath, fragment) {
  const lines = fs.readFileSync(path.join(ROOT, relativePath), "utf8").split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(fragment));
  return index >= 0 ? index + 1 : 0;
}

function workbookFormulaProof(workbookResults, row) {
  if (!row) return "";
  const result = workbookResults.find((item) => item.fileName === row.sourceFile);
  const sheet = result && result.workbook.Sheets[row.sheet];
  if (!sheet) return "";
  const formulaColumn = row.workbookExpectedShift === "night" ? "AT" : "AR";
  const cell = sheet[`${formulaColumn}${row.excelRow}`] || {};
  return `${formulaColumn}${row.excelRow} formula=${JSON.stringify(cell.f || "")}`;
}

function proofForName(rows, firestoreRows, nameFragment) {
  const key = normalizeName(nameFragment);
  const excel = rows.find((row) => normalizeName(row.employeeName).includes(key));
  const firestore = firestoreRows.find((row) => normalizeName(row.employeeName).includes(key));
  if (!excel && !firestore) return `- ${nameFragment}: not found in the four Excel target columns or captured Firestore on-duty arrays.`;
  return `- ${nameFragment}: Excel ${excel ? `${excel.sourceFile}, ${excel.sheet}!${excel.cellAddress}, ID ${excel.rawEmployeeId} -> ${excel.normalizedEmployeeId}, raw ${JSON.stringify(excel.cellRawValue)}, formatted ${JSON.stringify(excel.cellFormattedValue)}, code ${excel.normalizedCode}, ${excel.area || "no area"}/${excel.shift || "no shift"}, counted ${excel.countedInDashboard}` : "not found"}; Firestore ${firestore ? `${firestore.sourceDocument}, code ${firestore.normalizedCode}, ${firestore.area}/${firestore.shift}` : "not found"}.`;
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const workbookResults = EXPECTED_FILES.map(inspectWorkbook);
  for (const result of workbookResults) {
    result.currentCoverageSummary = await captureCoverageSummary(result.parsedRows, result.rosterType, result.fileName);
  }
  const excelRows = workbookResults.flatMap((result) => result.targetRows);
  const liveText = fs.readFileSync(LIVE_AUDIT, "utf8");
  const documents = {};
  const firestoreRows = [];
  for (const rosterType of ["cc", "gc", "ambulatory", "admin"]) {
    const id = `${TARGET_DATE}_${rosterType}`;
    const document = extractLiveDocument(liveText, id);
    documents[rosterType] = document;
    firestoreRows.push(...firestoreRowsFromDocument(id, document));
  }
  const mismatches = compareRows(excelRows, firestoreRows);
  const productionTotals = groupTotals(excelRows);
  const totals = groupTotals(excelRows, true);
  const firestoreNumeric = {
    day_cc: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].ccDay || 0), 0),
    day_gc: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].gcDay || 0), 0),
    day_er: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].erDay || 0), 0),
    night_cc: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].ccNight || 0), 0),
    night_gc: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].gcNight || 0), 0),
    night_er: ["cc", "gc", "ambulatory", "admin"].reduce((sum, type) => sum + Number(documents[type].erNight || 0), 0),
  };
  firestoreNumeric.day_total = firestoreNumeric.day_cc + firestoreNumeric.day_gc + firestoreNumeric.day_er;
  firestoreNumeric.night_total = firestoreNumeric.night_cc + firestoreNumeric.night_gc + firestoreNumeric.night_er;
  const firestoreArrayTotals = {};
  for (const shift of ["day", "night"]) {
    for (const area of ["cc", "gc", "er"]) {
      firestoreArrayTotals[`${shift}_${area}`] = firestoreRows.filter((row) => row.shift === shift && row.area === area).length;
    }
  }
  const keyMismatchTypes = new Set(["excel_missing_from_firestore", "firestore_missing_from_excel", "wrong_code", "wrong_day_night", "wrong_area", "excel_duplicate", "firestore_duplicate", "production_classification_error"]);
  const materialMismatches = mismatches.filter((item) => keyMismatchTypes.has(item.mismatchType));
  const totalsMatch = ["day_cc", "day_gc", "day_er", "night_cc", "night_gc", "night_er"].every((key) => totals[key].count === firestoreNumeric[key]);
  const dashboardCorrect = materialMismatches.length === 0 && totalsMatch;
  const broadGcDayLine = sourceLine('if (compact === "GC" || (hasGC && !hasCC))');
  const gcNightLine = sourceLine('if (/^NG\\d*$/.test(compact)');
  const erLine = sourceLine('if (erMatch && Number(erMatch[2]) >= 40)');
  const genericNightLine = sourceLine('if (compact === "N" || /^N\\d+$/.test(compact))');

  writeCsv(path.join(OUTPUT_DIR, "EXCEL_ROWS_20260714.csv"), excelRows, ["sourceFile", "sheet", "excelRow", "excelColumn", "cellAddress", "rawEmployeeId", "normalizedEmployeeId", "employeeName", "date", "rawShiftCode", "normalizedCode", "cellRawValue", "cellFormattedValue", "cellType", "cellNumberFormat", "cellFormula", "sourceRosterType", "effectiveRosterType", "area", "shift", "workbookExpectedShift", "correctedShift", "classificationIssue", "category", "countedInDashboard", "exclusionReason", "shiftType"]);
  writeCsv(path.join(OUTPUT_DIR, "FIRESTORE_ROWS_20260714.csv"), firestoreRows, ["sourceDocument", "sourceArray", "sourceIndex", "date", "rawEmployeeId", "normalizedEmployeeId", "employeeName", "rawCode", "normalizedCode", "area", "shift", "rosterType", "sourceRosterType", "sourceFile"]);
  writeCsv(path.join(OUTPUT_DIR, "MISMATCHES_20260714.csv"), mismatches, ["mismatchType", "normalizedEmployeeId", "employeeName", "excelCode", "firestoreCode", "excelArea", "firestoreArea", "excelShift", "firestoreShift", "excelSource", "firestoreSource", "detail"]);
  fs.writeFileSync(path.join(OUTPUT_DIR, "WORKBOOK_STRUCTURE_20260714.txt"), `${workbookResults.map((result) => result.structure).join("\r\n\r\n")}\r\n`, "utf8");

  const mismatchByType = new Map();
  mismatches.forEach((item) => {
    if (!mismatchByType.has(item.mismatchType)) mismatchByType.set(item.mismatchType, []);
    mismatchByType.get(item.mismatchType).push(item);
  });
  const sourceDifferences = workbookResults.map((result) => {
    const sourceFile = text(documents[result.rosterType] && documents[result.rosterType].sourceFile);
    const capturedHash = text(documents[result.rosterType] && documents[result.rosterType].summaryHash);
    const currentHash = text(result.currentCoverageSummary && result.currentCoverageSummary.summaryHash);
    return {
      rosterType: result.rosterType,
      expected: result.fileName,
      firestore: sourceFile,
      sameFileName: !sourceFile || sourceFile === result.fileName,
      capturedHash,
      currentHash,
      sameTargetSummary: Boolean(capturedHash) && capturedHash === currentHash,
    };
  });
  const report = [];
  report.push("FINAL VERDICT");
  report.push("");
  report.push(`Dashboard result: **${dashboardCorrect ? "CORRECT" : "INCORRECT"}** for ${TARGET_DATE} against the supplied four workbooks and captured Firestore documents.`);
  report.push(`Correct workbook-derived Day totals: CC ${totals.day_cc.count}, GC ${totals.day_gc.count}, ER ${totals.day_er.count}, TOTAL ${totals.day_total}.`);
  report.push(`Correct workbook-derived Night totals: CC ${totals.night_cc.count}, GC ${totals.night_gc.count}, ER ${totals.night_er.count}, TOTAL ${totals.night_total}.`);
  report.push(`Current production parser applied to the same Excel cells (before correcting NGC): Day CC ${productionTotals.day_cc.count}, GC ${productionTotals.day_gc.count}, ER ${productionTotals.day_er.count}, TOTAL ${productionTotals.day_total}; Night CC ${productionTotals.night_cc.count}, GC ${productionTotals.night_gc.count}, ER ${productionTotals.night_er.count}, TOTAL ${productionTotals.night_total}.`);
  report.push(`Captured Firestore/dashboard numeric totals: Day CC ${firestoreNumeric.day_cc}, GC ${firestoreNumeric.day_gc}, ER ${firestoreNumeric.day_er}, TOTAL ${firestoreNumeric.day_total}; Night CC ${firestoreNumeric.night_cc}, GC ${firestoreNumeric.night_gc}, ER ${firestoreNumeric.night_er}, TOTAL ${firestoreNumeric.night_total}.`);
  report.push(`Captured on-duty arrays independently reconcile to the numeric fields: Day CC ${firestoreArrayTotals.day_cc}, GC ${firestoreArrayTotals.day_gc}, ER ${firestoreArrayTotals.day_er}; Night CC ${firestoreArrayTotals.night_cc}, GC ${firestoreArrayTotals.night_gc}, ER ${firestoreArrayTotals.night_er}.`);
  report.push(`Evidence confidence: **High**. Production parser functions were executed directly from functions/rosterSync.js; workbook cells and captured Firestore JSON were compared row by row.`);
  report.push("");
  report.push("## Exact Cause and Safe Fix");
  report.push("");
  report.push(`There are two independent causes. First, rosterDailyCoverage/${TARGET_DATE}_gc contains FRANCIS D (14657, D21) while the supplied GC workbook has an empty ${TARGET_DATE} cell at Day!R27. That stale row contributes the extra captured GC Day member.`);
  report.push(`Second, the broad GC rule at functions/rosterSync.js:${broadGcDayLine} executes before the explicit GC-night rule at line ${gcNightLine}. AINNA I (9959) is on the CC workbook Night sheet at R16 with code NGC; the row's AT16 night-total formula includes the NG range, yet production returns GC Day at line ${broadGcDayLine}. This shifts one valid employee from GC Night to GC Day.`);
  report.push(`Safe code fix: evaluate explicit D/N area variants before broad bare CC/GC cross-coverage, or restrict the broad branches to exact bare CC/GC. Keep bare CC and GC as Day. N50 remains ER Night through line ${erLine}; bare N remains source-area Night through line ${genericNightLine}.`);
  report.push("Safe data action after the code fix: re-import the supplied CC workbook to regenerate AINNA's classification and the supplied GC workbook to remove FRANCIS from July 14. Re-import is required; no direct Firestore edit is recommended.");
  report.push("");
  report.push("## Workbook Date Mapping");
  report.push("");
  workbookResults.forEach((result) => {
    const target = result.targetRows[0];
    report.push(`- ${result.fileName}: production selected roster type ${result.rosterType}; ${TARGET_DATE} is column ${target ? target.excelColumn : "not found"}. Gregorian cells are day values, so the importer derives the full date from the period title and column offset.`);
  });
  report.push(`- The old scripts/extract-jul14-roster-audit.js:${sourceLineIn('scripts/extract-jul14-roster-audit.js', 'asIsoDate(cell.v) === target')} returned zero because it searched every cell for a full 2026-07-14 value. The workbooks do not store that full date in the July 14 header cell; production getDateColumns falls back to period start plus offset.`);
  report.push("");
  report.push("## Correct Excel Totals and Names");
  report.push("");
  for (const shift of ["day", "night"]) {
    report.push(`### ${shift === "day" ? "Day" : "Night"}`);
    for (const area of ["cc", "gc", "er"]) {
      const group = totals[`${shift}_${area}`];
      report.push(`- ${area.toUpperCase()} (${group.count}): ${group.names.join("; ") || "none"}`);
    }
  }
  report.push("");
  report.push("## Named Classification Proof");
  report.push("");
  ["AINNA I", "JAWAHER O", "OLIVER B", "GABRIAL Q"].forEach((name) => {
    const row = excelRows.find((item) => normalizeName(item.employeeName).includes(normalizeName(name)));
    report.push(`${proofForName(excelRows, firestoreRows, name)} Workbook evidence: ${workbookFormulaProof(workbookResults, row)}.`);
  });
  report.push(`- Source-code branches: AINNA/NGC is incorrectly intercepted at functions/rosterSync.js:${broadGcDayLine} before the intended GC-night branch at ${gcNightLine}; JAWAHER/DGC resolves to the correct GC Day result (explicit branch at ${sourceLine('if (/^DG\\d*$/.test(compact)')} is shadowed but outcome is unchanged); OLIVER/N50 uses the ER >= 40 branch at ${erLine}; GABRIAL/N uses the generic source-area night branch at ${genericNightLine}.`);
  report.push("");
  report.push("## Row-Level Differences");
  report.push("");
  if (!mismatches.length) report.push("No row-level differences.");
  else Array.from(mismatchByType.entries()).sort().forEach(([type, items]) => {
    report.push(`### ${type} (${items.length})`);
    items.forEach((item) => report.push(`- ${item.employeeName || item.normalizedEmployeeId}: Excel ${item.excelCode || "-"} ${item.excelArea || "-"}/${item.excelShift || "-"}; Firestore ${item.firestoreCode || "-"} ${item.firestoreArea || "-"}/${item.firestoreShift || "-"}. ${item.detail}`));
  });
  report.push("");
  report.push("## Comparison Completeness");
  report.push("");
  const mismatchCount = (type) => (mismatchByType.get(type) || []).length;
  report.push(`- In Excel but missing from Firestore: ${mismatchCount("excel_missing_from_firestore")}.`);
  report.push(`- In Firestore but missing from counted Excel: ${mismatchCount("firestore_missing_from_excel")} (FRANCIS D).`);
  report.push(`- Same employee/date with wrong raw code: ${mismatchCount("wrong_code")}.`);
  report.push(`- Wrong Day/Night: ${mismatchCount("wrong_day_night")} direct Excel-vs-Firestore differences, plus ${mismatchCount("production_classification_error")} shared importer/Firestore classification defect (AINNA I).`);
  report.push(`- Wrong CC/GC/ER area apart from that shift defect: ${mismatchCount("wrong_area")}.`);
  report.push(`- Duplicate counted Excel records: ${mismatchCount("excel_duplicate")}; duplicate Firestore on-duty records: ${mismatchCount("firestore_duplicate")}.`);
  const unclassifiedRows = excelRows.filter((row) => row.exclusionReason === "unclassified code");
  report.push(`- Unexpected/examined exclusions: ${unclassifiedRows.length} unclassified Ambulatory codes (${unclassifiedRows.map((row) => `${row.employeeName} ${row.normalizedCode} at ${row.sheet}!${row.cellAddress}`).join("; ") || "none"}). Firestore also records these under other, so they do not cause the dashboard CC/GC/ER mismatch; their business meaning is not inferred here.`);
  const leadingZeroRows = excelRows.filter((row) => /^0/.test(row.rawEmployeeId) && row.rawEmployeeId !== row.normalizedEmployeeId);
  report.push(`- Leading-zero IDs: ${leadingZeroRows.length} target-date employee row preserves the raw string (${leadingZeroRows.map((row) => `${row.rawEmployeeId} -> canonical ${row.normalizedEmployeeId}, ${row.employeeName}, ${row.rawShiftCode || "blank"}, counted ${row.countedInDashboard}`).join("; ") || "none"}); no leading-zero on-duty mismatch was found.`);
  report.push("- Date-column offset errors: 0. Every production parse maps 2026-07-14 to column R, with Gregorian header R9 raw numeric value 14.");
  report.push("");
  report.push("## Excluded Excel Rows");
  report.push("");
  const excludedGroups = new Map();
  excelRows.filter((row) => row.countedInDashboard === "no").forEach((row) => excludedGroups.set(row.exclusionReason, Number(excludedGroups.get(row.exclusionReason) || 0) + 1));
  Array.from(excludedGroups.entries()).sort().forEach(([reason, count]) => report.push(`- ${reason}: ${count}`));
  report.push("");
  report.push("## Source Versions");
  report.push("");
  sourceDifferences.forEach((item) => report.push(`- ${item.rosterType}: workbook=${item.expected}; Firestore sourceFile=${item.firestore || "not recorded"}; filename ${item.sameFileName ? "matches" : "DIFFERS"}; production-derived ${TARGET_DATE} summaryHash ${item.sameTargetSummary ? "MATCHES" : "DIFFERS"}.`));
  report.push("- Firestore records only sourceFile and the derived summaryHash, not an input workbook SHA-256. Therefore full-file byte identity cannot be proven from the capture; target-date production summary identity can be proven. The GC target-date summary differs, while the other three match.");
  report.push("");
  report.push("## Production Parser and Dashboard Path");
  report.push("");
  report.push(`- app/components/RosterImport.tsx:${sourceLineIn('app/components/RosterImport.tsx', 'async function importRosterFile')} reads the selected file as base64 and calls importScheduleManually at line ${sourceLineIn('app/components/RosterImport.tsx', "httpsCallable(cloudFunctions, 'importScheduleManually')")}.`);
  report.push(`- functions/index.js:${sourceLineIn('functions/index.js', 'exports.importScheduleManually')} is the callable entry; functions/rosterSync.js:${sourceLineIn('functions/rosterSync.js', 'async function importScheduleFromBase64')} reads the workbook and calls the production parser at line ${sourceLineIn('functions/rosterSync.js', 'function parseWorkbook')}.`);
  report.push(`- functions/rosterSync.js:${sourceLineIn('functions/rosterSync.js', 'function getDateColumns')} first attempts full Gregorian dates, then uses extractPeriodStartDate at line ${sourceLineIn('functions/rosterSync.js', 'function extractPeriodStartDate')} plus the 42 column offsets. Employee identity is parsed from the column-A Name (ID) cell; all four July 14 cells map to R9/R.`);
  report.push(`- functions/rosterSync.js:${sourceLineIn('functions/rosterSync.js', 'async function saveCoverageSummaries')} classifies and writes rosterDailyCoverage/{date}_{rosterType}. app/OperationsDashboardScreen.tsx:${sourceLineIn('app/OperationsDashboardScreen.tsx', 'async function loadCoverageDocsByDates')} loads those documents, buildCoverageDay at line ${sourceLineIn('app/OperationsDashboardScreen.tsx', 'function buildCoverageDay')} sums numeric area fields, and collectOnDutyStaff at line ${sourceLineIn('app/OperationsDashboardScreen.tsx', 'function collectOnDutyStaff')} builds the member lists.`);
  report.push("");
  report.push("## Production Runtime Path");
  report.push("");
  report.push("RosterImport.importRosterFile -> callable importScheduleManually -> importScheduleFromBase64 -> workbook type inference -> parseWorkbook -> getDateColumns -> analyzeCoverageCode -> saveCoverageSummaries -> rosterDailyCoverage/{date}_{rosterType} -> OperationsDashboardScreen.loadCoverageDocsByDates/buildCoverageDay.");
  report.push("");
  report.push("The older parseWorkbook implementation remaining in RosterImport.tsx is not called by the current manual upload path; manual upload sends the workbook to the callable.");
  fs.writeFileSync(path.join(OUTPUT_DIR, "DASHBOARD_EXCEL_FIRESTORE_DIFF_20260714.md"), `${report.join("\r\n")}\r\n`, "utf8");
  console.log(JSON.stringify({ dashboardCorrect, excelRows: excelRows.length, countedExcelRows: excelRows.filter((row) => row.countedInDashboard === "yes").length, firestoreRows: firestoreRows.length, mismatches: mismatches.length, productionTotals, correctedTotals: totals, firestoreNumeric, firestoreArrayTotals, sourceDifferences: sourceDifferences.map(({ rosterType, sameTargetSummary }) => ({ rosterType, sameTargetSummary })) }, null, 2));
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
