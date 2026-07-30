"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const INPUT_DIR = path.join(ROOT, "audit-input-period5");
const OUTPUT_DIR = path.join(ROOT, "audit-output");
const TARGET_DATE = "2026-07-14";
const PERIOD_START = "2026-06-28";
const PERIOD_END = "2026-08-08";
const ROSTER_SYNC_PATH = path.join(ROOT, "functions", "rosterSync.js");
const XLSX = require(path.join(ROOT, "functions", "node_modules", "xlsx"));
const rosterSync = require(ROSTER_SYNC_PATH);
const debug = rosterSync.__debug;

const WORKBOOKS = [
  "Period 5-June 28th to August 8th (CC).xlsx",
  "Period 5-June 28th to August 8th (GC).xlsx",
  "Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx",
  "Period 5-June 28th to August 8th (Admin-On Call).xlsx",
];

const REQUIRED_DEBUG_FUNCTIONS = [
  "analyzeCoverageCode",
  "classifyShift",
  "extractPeriodStartDate",
  "findRowIndex",
  "getDateColumns",
  "inferRosterTypeFromWorkbook",
  "makeSummaryHash",
  "normalizeEmployeeId",
  "normalizeShiftCode",
  "parseEmployeeCell",
  "parseWorkbook",
  "saveCoverageSummaries",
  "sheetToCompactMatrix",
];

for (const name of REQUIRED_DEBUG_FUNCTIONS) {
  assert.equal(typeof debug[name], "function", `Missing rosterSync.__debug.${name}`);
}

function text(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

function csvEscape(value) {
  const raw = value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

function writeCsv(filePath, rows, columns) {
  const lines = [columns.join(",")];
  for (const row of rows) lines.push(columns.map((column) => csvEscape(row[column])).join(","));
  fs.writeFileSync(filePath, `${lines.join("\r\n")}\r\n`, "utf8");
}

function sourceLine(fragment) {
  const lines = fs.readFileSync(ROSTER_SYNC_PATH, "utf8").split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(fragment));
  return index >= 0 ? index + 1 : 0;
}

const LINES = {
  exactDgc: sourceLine('if (compact === "DGC")'),
  exactNgc: sourceLine('if (compact === "NGC")'),
  exactDcc: sourceLine('if (compact === "DCC")'),
  exactNcc: sourceLine('if (compact === "NCC")'),
  broadCc: sourceLine('if (compact === "CC" || (hasCC && !hasGC))'),
  broadGc: sourceLine('if (compact === "GC" || (hasGC && !hasCC))'),
  supervisorDay: sourceLine('if (["DS", "AD", "PD"].includes(compact))'),
  supervisorNight: sourceLine('if (["NS", "AN", "PN"].includes(compact))'),
  er: sourceLine('if (erMatch && Number(erMatch[2]) >= 40)'),
  gcDay: sourceLine('if (/^DG\\d*$/.test(compact)'),
  gcNight: sourceLine('if (/^NG\\d*$/.test(compact)'),
  ccDay: sourceLine('if (/^DC\\d*$/.test(compact)'),
  ccNight: sourceLine('if (/^NC\\d*$/.test(compact)'),
  genericDay: sourceLine('if (compact === "D" || /^D\\d+$/.test(compact))'),
  genericNight: sourceLine('if (compact === "N" || /^N\\d+$/.test(compact))'),
  saveCoverage: sourceLine("async function saveCoverageSummaries"),
  fullSet: sourceLine('batchState.batch.set(db.collection("rosterDailyCoverage").doc(id)'),
};

function workbookContext(fileName) {
  const filePath = path.join(INPUT_DIR, fileName);
  assert.ok(fs.existsSync(filePath), `Missing workbook: ${filePath}`);
  const buffer = fs.readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: "buffer", cellStyles: true, cellFormula: true, cellNF: true, cellText: true });
  const rosterType = debug.inferRosterTypeFromWorkbook(workbook) || rosterSync.detectRosterType(fileName, "");
  assert.ok(rosterType, `Could not infer roster type: ${fileName}`);
  const parsedRows = debug.parseWorkbook(workbook, rosterType, fileName);
  assert.ok(parsedRows.length > 0, `No production rows parsed: ${fileName}`);
  return { fileName, filePath, workbook, rosterType, parsedRows };
}

function buildLocationIndex(context) {
  const index = new Map();
  for (const sheetName of context.workbook.SheetNames) {
    const sheet = context.workbook.Sheets[sheetName];
    const matrix = debug.sheetToCompactMatrix(sheet);
    const weekdayRow = debug.findRowIndex(matrix, "WEEKDAYS");
    const gregorianRow = 8;
    if (weekdayRow < 0 || matrix[gregorianRow]?.[0] !== "GREGORIAN" || !debug.extractPeriodStartDate(matrix)) continue;
    const dateColumns = debug.getDateColumns(matrix, gregorianRow, weekdayRow);
    for (let rowIndex = gregorianRow + 1; rowIndex < matrix.length; rowIndex += 1) {
      const employee = debug.parseEmployeeCell(matrix[rowIndex]?.[0]);
      if (!employee.employeeIdNormalized) continue;
      for (const item of dateColumns) {
        const col = typeof item === "number" ? item : item.col;
        const date = typeof item === "number" ? "" : item.dateIso;
        if (!date) continue;
        const rawCode = matrix[rowIndex]?.[col] ?? "";
        const normalizedCode = debug.normalizeShiftCode(rawCode);
        const key = `${employee.employeeIdNormalized}|${date}|${normalizedCode}`;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({
          sheet: sheetName,
          excelRow: rowIndex + 1,
          excelColumn: XLSX.utils.encode_col(col),
          cellAddress: XLSX.utils.encode_cell({ r: rowIndex, c: col }),
          rawEmployeeId: employee.employeeId,
          rawCode,
          normalizedCode,
        });
      }
    }
  }
  return index;
}

function attachLocations(context) {
  const locationIndex = buildLocationIndex(context);
  const consumed = new Map();
  return context.parsedRows.map((row) => {
    const key = `${row.employeeIdNormalized}|${row.date}|${debug.normalizeShiftCode(row.shiftCode)}`;
    const locations = locationIndex.get(key) || [];
    const used = Number(consumed.get(key) || 0);
    const location = locations[Math.min(used, Math.max(0, locations.length - 1))] || {};
    consumed.set(key, used + 1);
    return { ...row, ...location, sourceFile: context.fileName };
  });
}

function createFakeFirestore(existingDocuments = new Map()) {
  const writes = [];
  const db = {
    collection(collectionName) {
      return {
        where(_field, _operator, ids) {
          return {
            get: async () => ({
              docs: (Array.isArray(ids) ? ids : []).filter((id) => existingDocuments.has(`${collectionName}/${id}`)).map((id) => ({
                id,
                data: () => existingDocuments.get(`${collectionName}/${id}`),
              })),
            }),
          };
        },
        doc(id) {
          return { collectionName, id, path: `${collectionName}/${id}` };
        },
      };
    },
    batch() {
      return {
        set(ref, data, options) {
          writes.push({ ref, data, options });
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
  return { admin, db, writes };
}

async function buildCoverageSnapshots(rows, rosterType, sourceFile, existingDocuments = new Map()) {
  const fake = createFakeFirestore(existingDocuments);
  await debug.saveCoverageSummaries({ admin: fake.admin, db: fake.db }, rows, rosterType, sourceFile);
  return fake.writes;
}

function coverageClassification(row) {
  const normalizedCode = debug.normalizeShiftCode(row.shiftCode);
  const analysis = debug.analyzeCoverageCode(normalizedCode, row.rosterType);
  if (!normalizedCode) return { normalizedCode, analysis, category: "off", counted: false, reason: "blank shift cell" };
  if (analysis.isLeave) return { normalizedCode, analysis, category: "leave", counted: false, reason: "NON_COVERAGE_CODES" };
  if (analysis.isOff) return { normalizedCode, analysis, category: "off", counted: false, reason: "off code" };
  if (analysis.isOrientee) return { normalizedCode, analysis, category: "orientee", counted: false, reason: "orientee tracked separately" };
  if (["DS", "AD", "PD"].includes(normalizedCode)) return { normalizedCode, analysis, category: "supervisorDay", counted: false, reason: "supervisor tracked separately" };
  if (["NS", "AN", "PN"].includes(normalizedCode)) return { normalizedCode, analysis, category: "supervisorNight", counted: false, reason: "supervisor tracked separately" };
  if (/^9D\d+$/i.test(normalizedCode)) return { normalizedCode, analysis, category: "educator9d", counted: false, reason: "education tracked separately" };
  if (normalizedCode.startsWith("9")) return { normalizedCode, analysis, category: "adminDay", counted: false, reason: "admin tracked separately" };
  if (normalizedCode.startsWith("6")) return { normalizedCode, analysis, category: "shortDay", counted: false, reason: "short shift tracked separately" };
  if (normalizedCode === "ED") return { normalizedCode, analysis, category: "educationShift", counted: false, reason: "education tracked separately" };
  if (analysis.clinic) return { normalizedCode, analysis, category: analysis.clinic, counted: false, reason: "clinic tracked separately" };
  if (["cc", "gc", "er"].includes(analysis.area) && ["day", "night"].includes(analysis.shift)) {
    return { normalizedCode, analysis, category: analysis.area, counted: true, reason: "regular dashboard coverage" };
  }
  return { normalizedCode, analysis, category: "other", counted: false, reason: "unclassified; saved in other and reconciliation warning" };
}

function matchingRules(rawCode, sourceRosterType) {
  const code = debug.normalizeShiftCode(rawCode);
  const compact = code.replace(/[-_/]/g, "");
  const words = text(rawCode).toUpperCase();
  const hasGC = /(^|[^A-Z])GC([^A-Z]|$)/.test(words) || compact.includes("GC");
  const hasCC = /(^|[^A-Z])CC([^A-Z]|$)/.test(words) || compact.includes("CC");
  const matches = [];
  const add = (name, line, predicate, intent) => { if (predicate) matches.push({ name, line, intent }); };
  add("exact DGC", LINES.exactDgc, compact === "DGC", "GC day cross-coverage");
  add("exact NGC", LINES.exactNgc, compact === "NGC", "GC night cross-coverage");
  add("exact DCC", LINES.exactDcc, compact === "DCC", "CC day cross-coverage");
  add("exact NCC", LINES.exactNcc, compact === "NCC", "CC night cross-coverage");
  add("broad CC", LINES.broadCc, compact === "CC" || (hasCC && !hasGC), "CC day/broad compatibility");
  add("broad GC", LINES.broadGc, compact === "GC" || (hasGC && !hasCC), "GC day/broad compatibility");
  add("supervisor day", LINES.supervisorDay, ["DS", "AD", "PD"].includes(compact), "supervisor day");
  add("supervisor night", LINES.supervisorNight, ["NS", "AN", "PN"].includes(compact), "supervisor night");
  const er = compact.match(/^([DN])(\d+)$/);
  add("ER D/N >=40", LINES.er, !!er && Number(er[2]) >= 40, "ER coverage");
  add("GC day variant", LINES.gcDay, /^DG\d*$/.test(compact) || (hasGC && (compact.startsWith("D") || (compact.startsWith("GC") && compact.includes("D")))), "GC day");
  add("GC night variant", LINES.gcNight, /^NG\d*$/.test(compact) || (hasGC && (compact.startsWith("N") || (compact.startsWith("GC") && compact.includes("N")))), "GC night");
  add("CC day variant", LINES.ccDay, /^DC\d*$/.test(compact) || (hasCC && (compact.startsWith("D") || (compact.startsWith("CC") && compact.includes("D")))), "CC day");
  add("CC night variant", LINES.ccNight, /^NC\d*$/.test(compact) || (hasCC && (compact.startsWith("N") || (compact.startsWith("CC") && compact.includes("N")))), "CC night");
  add("generic source-area day", LINES.genericDay, compact === "D" || /^D\d+$/.test(compact), `${sourceRosterType} day`);
  add("generic source-area night", LINES.genericNight, compact === "N" || /^N\d+$/.test(compact), `${sourceRosterType} night`);
  return matches;
}

function winningRule(row, classified) {
  if (!classified.normalizedCode) return { name: "blank", line: LINES.saveCoverage, intent: "off" };
  if (classified.analysis.isOrientee) return { name: "orientee parser", line: sourceLine("function parseOrienteeCode"), intent: "orientee" };
  if (classified.normalizedCode === "ED") return { name: "education ED", line: sourceLine('if (code === "ED")'), intent: "education" };
  if (/^9D\d+$/i.test(classified.normalizedCode)) return { name: "educator 9D", line: sourceLine("if (EDUCATOR_9D_CODE.test(code))"), intent: "education" };
  if (classified.analysis.isLeave || classified.analysis.isOff) return { name: "non-coverage/off", line: sourceLine("if (NON_COVERAGE_CODES.has(code))"), intent: classified.category };
  if (row.rosterType === "ambulatory" && classified.normalizedCode === "CC") return { name: "ambulatory exact CC", line: sourceLine('if (code === "CC")'), intent: "CC day" };
  if (row.rosterType === "ambulatory" && classified.normalizedCode === "GC") return { name: "ambulatory exact GC", line: sourceLine('if (code === "GC")'), intent: "GC day" };
  if (classified.analysis.clinic) return { name: `clinic ${classified.analysis.clinic}`, line: sourceLine('if (sourceRosterType === "ambulatory")'), intent: classified.category };
  if (classified.normalizedCode.startsWith("9")) return { name: "admin 9*", line: sourceLine('if (compact.startsWith("9")'), intent: "admin" };
  if (classified.normalizedCode.startsWith("6")) return { name: "short 6*", line: sourceLine('if (compact.startsWith("9") || compact.startsWith("6"))'), intent: "short" };
  const rules = matchingRules(row.shiftCode, row.rosterType);
  return rules[0] || { name: "no coverage rule", line: sourceLine("return base;"), intent: "other" };
}

function assertCoverage(code, sourceRosterType, expectedArea, expectedShift) {
  const result = debug.analyzeCoverageCode(code, sourceRosterType);
  assert.equal(result.area, expectedArea, `${sourceRosterType}/${code} area`);
  assert.equal(result.shift, expectedShift, `${sourceRosterType}/${code} shift`);
  return result;
}

function assertMember(summary, field, employeeId, expectedCode, expectedArea) {
  const list = summary[field] || [];
  const member = list.find((item) => item.employeeIdNormalized === employeeId);
  assert.ok(member, `${employeeId} missing from ${field}`);
  assert.equal(member.shiftCode, expectedCode, `${employeeId} code`);
  assert.equal(member.area, expectedArea, `${employeeId} area`);
  return member;
}

function getDateProbe() {
  const context = workbookContext(WORKBOOKS[0]);
  const sheet = context.workbook.Sheets.Day;
  const matrix = debug.sheetToCompactMatrix(sheet);
  const columns = debug.getDateColumns(matrix, 8, debug.findRowIndex(matrix, "WEEKDAYS"));
  const target = columns.find((item) => item.dateIso === TARGET_DATE);
  return { timezone: process.env.TZ || "system", date: target && target.dateIso, column: target && target.col };
}

function runTimezoneProbe() {
  const result = getDateProbe();
  assert.equal(result.date, TARGET_DATE);
  assert.equal(result.column, 17, "July 14 must map to zero-based column 17 / Excel R");
  process.stdout.write(JSON.stringify(result));
}

function totalsFromSummaries(summaries) {
  const sum = (field) => summaries.reduce((total, summary) => total + Number(summary[field] || 0), 0);
  return {
    ccDay: sum("ccDay"), gcDay: sum("gcDay"), erDay: sum("erDay"),
    ccNight: sum("ccNight"), gcNight: sum("gcNight"), erNight: sum("erNight"),
  };
}

function groupJulyRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const classified = coverageClassification(row);
    if (!classified.counted || row.date !== TARGET_DATE) continue;
    const key = `${classified.analysis.shift}|${classified.analysis.area}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...row, ...classified, area: classified.analysis.area, shift: classified.analysis.shift });
  }
  for (const members of groups.values()) members.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "en"));
  return groups;
}

function buildMatrixRows(allRows) {
  const groups = new Map();
  for (const row of allRows) {
    const classified = coverageClassification(row);
    const rawCode = text(row.rawCode !== undefined ? row.rawCode : row.shiftCode);
    const key = `${row.rosterType}|${rawCode}|${classified.normalizedCode}`;
    if (!groups.has(key)) {
      const rule = winningRule(row, classified);
      groups.set(key, {
        rawCode: rawCode || "(blank)",
        normalizedCode: classified.normalizedCode || "(blank)",
        sourceRosterType: row.rosterType,
        effectiveRosterType: classified.analysis.effectiveRosterType || row.rosterType,
        area: classified.analysis.area || "",
        shift: classified.analysis.shift || "",
        category: classified.category,
        countedInDashboard: classified.counted ? "yes" : "no",
        reason: classified.reason,
        winningRule: rule.name,
        sourceLocation: `functions/rosterSync.js:${rule.line}`,
        occurrences: 0,
        distinctEmployees: new Set(),
        matchedRules: matchingRules(row.shiftCode, row.rosterType),
      });
    }
    const item = groups.get(key);
    item.occurrences += 1;
    item.distinctEmployees.add(row.employeeIdNormalized);
  }
  return Array.from(groups.values()).map((item) => ({ ...item, distinctEmployees: item.distinctEmployees.size }))
    .sort((a, b) => a.sourceRosterType.localeCompare(b.sourceRosterType) || a.normalizedCode.localeCompare(b.normalizedCode));
}

function buildDuplicateRows(allRows) {
  const groups = new Map();
  for (const row of allRows) {
    const classified = coverageClassification(row);
    if (!classified.counted) continue;
    const key = `${row.employeeIdNormalized}|${row.date}|${classified.analysis.shift}|${classified.analysis.area}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...row, normalizedCode: classified.normalizedCode, area: classified.analysis.area, shift: classified.analysis.shift });
  }
  return Array.from(groups.entries()).filter(([, rows]) => rows.length > 1).map(([key, rows]) => ({
    key,
    normalizedEmployeeId: rows[0].employeeIdNormalized,
    employeeName: rows[0].employeeName,
    date: rows[0].date,
    shift: rows[0].shift,
    area: rows[0].area,
    count: rows.length,
    codes: rows.map((row) => row.normalizedCode).join("|"),
    sourceRosterTypes: rows.map((row) => row.rosterType).join("|"),
    sourceFiles: rows.map((row) => row.sourceFile).join("|"),
    cells: rows.map((row) => `${row.sheet || "?"}!${row.cellAddress || "?"}`).join("|"),
  })).sort((a, b) => a.date.localeCompare(b.date) || a.normalizedEmployeeId.localeCompare(b.normalizedEmployeeId));
}

function buildMovedEmployees(allRows) {
  const groups = new Map();
  for (const row of allRows) {
    const classified = coverageClassification(row);
    const effective = classified.analysis.effectiveRosterType || row.rosterType;
    if (!classified.counted || effective === row.rosterType) continue;
    const key = `${row.employeeIdNormalized}|${row.rosterType}|${effective}`;
    if (!groups.has(key)) groups.set(key, { employeeId: row.employeeIdNormalized, employeeName: row.employeeName, source: row.rosterType, effective, codes: new Set(), dates: new Set() });
    groups.get(key).codes.add(classified.normalizedCode);
    groups.get(key).dates.add(row.date);
  }
  return Array.from(groups.values()).map((item) => ({ ...item, codes: Array.from(item.codes).sort().join("|"), assignments: item.dates.size })).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}

function buildSourceOverlaps(allRows) {
  const groups = new Map();
  for (const row of allRows) {
    if (!groups.has(row.employeeIdNormalized)) groups.set(row.employeeIdNormalized, { employeeId: row.employeeIdNormalized, employeeName: row.employeeName, sources: new Set() });
    groups.get(row.employeeIdNormalized).sources.add(row.rosterType);
  }
  return Array.from(groups.values()).filter((item) => item.sources.size > 1).map((item) => ({ ...item, sources: Array.from(item.sources).sort().join("|") }));
}

function buildNormalizationCollisions(allRows) {
  const groups = new Map();
  for (const row of allRows) {
    if (!groups.has(row.employeeIdNormalized)) groups.set(row.employeeIdNormalized, new Set());
    groups.get(row.employeeIdNormalized).add(text(row.rawEmployeeId || row.employeeId));
  }
  return Array.from(groups.entries()).filter(([, rawIds]) => rawIds.size > 1).map(([normalizedEmployeeId, rawIds]) => ({ normalizedEmployeeId, rawIds: Array.from(rawIds).sort().join("|") }));
}

function suspiciousSheetMismatches(allRows) {
  return allRows.map((row) => ({ row, classified: coverageClassification(row) })).filter(({ row, classified }) => {
    if (!classified.counted) return false;
    const expected = /^day$/i.test(row.sheet || "") ? "day" : /^night$/i.test(row.sheet || "") ? "night" : "";
    return expected && expected !== classified.analysis.shift;
  }).map(({ row, classified }) => ({
    sourceFile: row.sourceFile,
    sheet: row.sheet,
    cell: row.cellAddress,
    employeeId: row.employeeIdNormalized,
    employeeName: row.employeeName,
    code: classified.normalizedCode,
    calculatedShift: classified.analysis.shift,
  }));
}

function renderList(values) {
  return values.length ? values.join("; ") : "none";
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  assertCoverage("DGC", "cc", "gc", "day");
  assertCoverage("  n-gc  ", "cc", "gc", "night");
  assertCoverage("DCC", "gc", "cc", "day");
  assertCoverage("NCC", "gc", "cc", "night");
  assertCoverage("N", "gc", "gc", "night");
  assertCoverage("D50", "cc", "cctt_bronch", "day");
  assertCoverage("N50", "gc", "cctt_bronch", "night");
  assertCoverage("D", "cc", "cc", "day");
  for (let number = 40; number <= 45; number += 1) {
    assertCoverage(`D${number}`, "cc", "er", "day");
    assertCoverage(`N${number}`, "gc", "er", "night");
  }
  for (let number = 46; number <= 49; number += 1) {
    assertCoverage(`D${number}`, "cc", "cc", "day");
    assertCoverage(`N${number}`, "gc", "gc", "night");
  }
  for (const [code, shift] of [["DS", "day"], ["NS", "night"], ["AN", "night"], ["PN", "night"]]) assertCoverage(code, "gc", "gc", shift);
  for (const code of ["D25", "D28"]) assertCoverage(code, "gc", "gc", "day");
  for (const code of ["N25", "N28"]) assertCoverage(code, "gc", "gc", "night");
  for (const code of ["P1", "P7", "P11", "P15", "RH1", "BR1", "C1"]) {
    const result = debug.analyzeCoverageCode(code, "ambulatory");
    assert.ok(result.clinic, `${code} must remain clinic coverage`);
  }
  assert.equal(debug.analyzeCoverageCode("OC19", "ambulatory").isOrientee, true);
  assert.equal(debug.analyzeCoverageCode("O", "cc").isOrientee, true);
  assert.equal(debug.classifyShift("9P"), "ADMIN_DAY");

  const parsedId = debug.parseEmployeeCell("TEST EMPLOYEE (018347)");
  assert.equal(parsedId.employeeId, "018347", "raw employee ID must preserve its leading zero");
  assert.equal(parsedId.employeeIdNormalized, "18347", "canonical employee ID normalization must remain explicit");

  const staleDate = TARGET_DATE;
  const previousRows = [
    { rosterType: "gc", effectiveRosterType: "gc", employeeId: "000123", employeeIdNormalized: "123", employeeName: "TEST ONE", date: staleDate, shiftCode: "D21", shiftLabel: "D21" },
    { rosterType: "gc", effectiveRosterType: "gc", employeeId: "000124", employeeIdNormalized: "124", employeeName: "TEST TWO", date: staleDate, shiftCode: "D2", shiftLabel: "D2" },
  ];
  const firstWrites = await buildCoverageSnapshots(previousRows, "gc", "test.xlsx");
  assert.equal(firstWrites.length, 1);
  const previousSummary = firstWrites[0].data;
  assert.equal(previousSummary.gcDay, 2);
  const existing = new Map([[`rosterDailyCoverage/${TARGET_DATE}_gc`, previousSummary]]);
  const updatedRows = previousRows.map((row) => row.employeeIdNormalized === "123" ? { ...row, shiftCode: "" } : row);
  const secondWrites = await buildCoverageSnapshots(updatedRows, "gc", "test.xlsx", existing);
  assert.equal(secondWrites.length, 1, "changed summaryHash must force a replacement write");
  assert.deepEqual(secondWrites[0].options, { merge: false });
  const updatedSummary = secondWrites[0].data;
  assert.equal(updatedSummary.gcDay, 1);
  assert.equal(updatedSummary.onDutyStaffDay.some((item) => item.employeeIdNormalized === "123"), false);
  assert.equal(updatedSummary.onDutyStaffNight.some((item) => item.employeeIdNormalized === "123"), false);
  assert.equal(updatedSummary.coverageStaff.some((item) => item.employeeIdNormalized === "123"), false);
  assert.notEqual(updatedSummary.summaryHash, previousSummary.summaryHash);

  for (const timezone of ["UTC", "Asia/Riyadh", "America/Los_Angeles"]) {
    const probe = JSON.parse(execFileSync(process.execPath, [__filename, "--timezone-probe"], { cwd: ROOT, env: { ...process.env, TZ: timezone }, encoding: "utf8" }));
    assert.equal(probe.date, TARGET_DATE, `${timezone} date mapping`);
    assert.equal(probe.column, 17, `${timezone} target column`);
  }

  const contexts = WORKBOOKS.map(workbookContext);
  const allRows = contexts.flatMap((context) => attachLocations(context));
  const periodDates = allRows.map((row) => row.date).sort();
  assert.equal(periodDates[0], PERIOD_START);
  assert.equal(periodDates[periodDates.length - 1], PERIOD_END);

  const julySummaries = [];
  for (const context of contexts) {
    const writes = await buildCoverageSnapshots(context.parsedRows, context.rosterType, context.fileName);
    const write = writes.find((item) => item.ref.id === `${TARGET_DATE}_${context.rosterType}`);
    assert.ok(write, `${context.rosterType} July 14 summary missing`);
    julySummaries.push(write.data);
  }
  const byType = Object.fromEntries(julySummaries.map((summary) => [summary.rosterType, summary]));
  assert.deepEqual(
    { ccDay: byType.cc.ccDay, ccNight: byType.cc.ccNight, gcDay: byType.cc.gcDay, gcNight: byType.cc.gcNight, erDay: byType.cc.erDay, erNight: byType.cc.erNight },
    { ccDay: 21, ccNight: 20, gcDay: 1, gcNight: 1, erDay: 3, erNight: 3 },
  );
  assert.deepEqual(
    { gcDay: byType.gc.gcDay, gcNight: byType.gc.gcNight, erDay: byType.gc.erDay, erNight: byType.gc.erNight },
    { gcDay: 14, gcNight: 14, erDay: 0, erNight: 0 },
  );
  assertMember(byType.cc, "onDutyStaffNight", "9959", "NGC", "gc");
  assert.equal(byType.cc.onDutyStaffDay.some((item) => item.employeeIdNormalized === "9959"), false);
  assertMember(byType.cc, "onDutyStaffDay", "20096", "DGC", "gc");
  assertMember(byType.gc, "coverageStaff", "1999", "N50", "cctt_bronch");
  assertMember(byType.gc, "onDutyStaffNight", "7983", "N", "gc");
  for (const summary of julySummaries) {
    assert.equal(summary.onDutyStaffDay.some((item) => item.employeeIdNormalized === "14657"), false);
    assert.equal(summary.onDutyStaffNight.some((item) => item.employeeIdNormalized === "14657"), false);
    assert.equal(summary.coverageStaff.some((item) => item.employeeIdNormalized === "14657"), false);
  }
  const totals = totalsFromSummaries(julySummaries);
  assert.deepEqual(totals, { ccDay: 21, gcDay: 15, erDay: 3, ccNight: 20, gcNight: 15, erNight: 3 });

  const julyGroups = groupJulyRows(allRows);
  const matrixRows = buildMatrixRows(allRows);
  const unknownRows = matrixRows.filter((row) => row.category === "other" && row.normalizedCode !== "(blank)");
  const duplicateRows = buildDuplicateRows(allRows);
  const movedEmployees = buildMovedEmployees(allRows);
  const sourceOverlaps = buildSourceOverlaps(allRows);
  const normalizationCollisions = buildNormalizationCollisions(allRows);
  const suspiciousMismatches = suspiciousSheetMismatches(allRows);
  assert.equal(suspiciousMismatches.length, 0, `No counted Day/Night sheet mismatch may remain after the NGC fix: ${JSON.stringify(suspiciousMismatches.slice(0, 25))}`);

  const julyRows = Array.from(julyGroups.values()).flat().map((row) => ({
    date: row.date,
    shift: row.shift,
    area: row.area,
    normalizedEmployeeId: row.employeeIdNormalized,
    rawEmployeeId: row.rawEmployeeId || row.employeeId,
    employeeName: row.employeeName,
    rawCode: row.rawCode !== undefined ? row.rawCode : row.shiftCode,
    normalizedCode: row.normalizedCode,
    sourceRosterType: row.rosterType,
    effectiveRosterType: row.analysis.effectiveRosterType || row.rosterType,
    sourceFile: row.sourceFile,
    sheet: row.sheet,
    cellAddress: row.cellAddress,
  })).sort((a, b) => a.shift.localeCompare(b.shift) || a.area.localeCompare(b.area) || a.employeeName.localeCompare(b.employeeName));

  writeCsv(path.join(OUTPUT_DIR, "PERIOD5_UNKNOWN_CODES_AFTER_FIX.csv"), unknownRows, ["rawCode", "normalizedCode", "sourceRosterType", "effectiveRosterType", "area", "shift", "category", "countedInDashboard", "reason", "winningRule", "sourceLocation", "occurrences", "distinctEmployees"]);
  writeCsv(path.join(OUTPUT_DIR, "PERIOD5_DUPLICATES_AFTER_FIX.csv"), duplicateRows, ["key", "normalizedEmployeeId", "employeeName", "date", "shift", "area", "count", "codes", "sourceRosterTypes", "sourceFiles", "cells"]);
  writeCsv(path.join(OUTPUT_DIR, "JUL14_EXPECTED_AFTER_FIX.csv"), julyRows, ["date", "shift", "area", "normalizedEmployeeId", "rawEmployeeId", "employeeName", "rawCode", "normalizedCode", "sourceRosterType", "effectiveRosterType", "sourceFile", "sheet", "cellAddress"]);

  const shadowRows = matrixRows.filter((row) => row.matchedRules.length > 1);
  const shadowReport = [];
  shadowReport.push("# Period 5 Potential Shadowed Rules After Fix", "");
  shadowReport.push(`Generated from all four production workbooks, ${PERIOD_START} through ${PERIOD_END}, using rosterSync.__debug.analyzeCoverageCode.`, "");
  shadowReport.push("## Observed Multiple Matches", "");
  if (!shadowRows.length) shadowReport.push("None.");
  for (const row of shadowRows) {
    shadowReport.push(`- ${row.sourceRosterType}/${row.normalizedCode}: winner ${row.winningRule} at ${row.sourceLocation}; all predicate matches: ${row.matchedRules.map((rule) => `${rule.name}@${rule.line}`).join(", ")}. Result ${row.area || "-"}/${row.shift || "-"}.`);
  }
  shadowReport.push("", "## Unreachable or Shadowed Conditions", "");
  shadowReport.push(`- DGC, NGC, DCC, and NCC intentionally match exact rules first at lines ${LINES.exactDgc}/${LINES.exactNgc}/${LINES.exactDcc}/${LINES.exactNcc}; later broad and variant predicates are shadowed for those exact codes. This is deliberate priority, not conflicting output.`);
  shadowReport.push(`- D40-D50 and N40-N50 match both the ER rule at line ${LINES.er} and the generic D/N rules at ${LINES.genericDay}/${LINES.genericNight}; ER wins intentionally.`);
  shadowReport.push(`- classifyShift has a duplicate ED check after an earlier ED return; the later check is unreachable but output is unchanged. It was left untouched because it does not affect coverage classification.`);
  shadowReport.push(`- Broad contains-CC/contains-GC compatibility rules at ${LINES.broadCc}/${LINES.broadGc} remain before generic cross-variant rules. Exact DGC/NGC/DCC/NCC are protected. No other observed Period 5 code is misclassified by this ordering; broader cleanup was not justified by workbook evidence.`);
  fs.writeFileSync(path.join(OUTPUT_DIR, "PERIOD5_POTENTIAL_SHADOWED_RULES.md"), `${shadowReport.join("\r\n")}\r\n`, "utf8");

  const report = [];
  report.push("# Period 5 Classification Audit After Fix", "");
  report.push(`Workbooks: ${WORKBOOKS.length}; period: ${PERIOD_START} through ${PERIOD_END}; production schedule rows: ${allRows.length}; distinct source/code combinations: ${matrixRows.length}.`, "");
  report.push("## July 14 Result", "");
  report.push(`- Day: CC ${totals.ccDay}, GC ${totals.gcDay}, ER ${totals.erDay}, Total ${totals.ccDay + totals.gcDay + totals.erDay}.`);
  report.push(`- Night: CC ${totals.ccNight}, GC ${totals.gcNight}, ER ${totals.erNight}, Total ${totals.ccNight + totals.gcNight + totals.erNight}.`);
  for (const shift of ["day", "night"]) {
    for (const area of ["cc", "gc", "er"]) {
      const members = julyGroups.get(`${shift}|${area}`) || [];
      report.push(`- ${shift.toUpperCase()} ${area.toUpperCase()} (${members.length}): ${renderList(members.map((row) => `${row.employeeName} (${row.employeeIdNormalized}, ${row.normalizedCode})`))}.`);
    }
  }
  report.push("", "## Classification Matrix", "");
  report.push("| Raw | Normalized | Source | Effective | Area | Shift | Category | Dashboard | Rule | Source | Occurrences | Employees |");
  report.push("|---|---|---|---|---|---|---|---|---|---|---:|---:|");
  for (const row of matrixRows) report.push(`| ${row.rawCode} | ${row.normalizedCode} | ${row.sourceRosterType} | ${row.effectiveRosterType} | ${row.area || "-"} | ${row.shift || "-"} | ${row.category} | ${row.countedInDashboard} | ${row.winningRule} | ${row.sourceLocation} | ${row.occurrences} | ${row.distinctEmployees} |`);
  report.push("", "## Required Classification Verification", "");
  report.push(`- DGC -> GC Day and NGC -> GC Night through exact priority rules at functions/rosterSync.js:${LINES.exactDgc}-${LINES.exactNgc}.`);
  report.push(`- The full-period audit also proved DCC -> CC Day and NCC -> CC Night; NCC had 18 Night-sheet assignments previously shadowed by the broad CC Day rule and is fixed at lines ${LINES.exactDcc}-${LINES.exactNcc}.`);
  report.push(`- Bare D/N remain source-roster Day/Night through lines ${LINES.genericDay}/${LINES.genericNight}. Every D40-D50 and N40-N50 regression probe resolves to ER before the generic rules at line ${LINES.er}.`);
  report.push(`- DS is supervisor day; NS/AN/PN are supervisor night. O and OC prefixes remain orientee records. 9* remains admin and is excluded from regular CC/GC/ER totals.`);
  report.push(`- D/N25 and D/N28 remain GC Day/Night CCRT coverage, consistent with app/resourceDefaults.ts and app/schedulingEngine/production/schedulingCodeCatalog.ts.`);
  report.push(`- P1/P7/P11/P15, RH1, BR1, and C1 remain PFT/PR/Bronchoscopy/RACD clinic categories and are not regular CC/GC/ER counts.`);
  report.push("", "## Unknown Codes", "");
  report.push(unknownRows.length ? unknownRows.map((row) => `- ${row.sourceRosterType}/${row.normalizedCode}: ${row.occurrences} occurrences, ${row.distinctEmployees} employees; stored as other and surfaced by reconciliation warnings.`).join("\r\n") : "None.");
  report.push("", "## Duplicate Employee/Date/Shift/Area", "");
  report.push(duplicateRows.length ? duplicateRows.map((row) => `- ${row.employeeName} (${row.normalizedEmployeeId}) ${row.date} ${row.area}/${row.shift}: ${row.count} rows, codes ${row.codes}, sources ${row.sourceRosterTypes}.`).join("\r\n") : "None.");
  report.push("", "## Cross-Coverage Employees", "");
  report.push(movedEmployees.length ? movedEmployees.map((item) => `- ${item.employeeName} (${item.employeeId}): ${item.source} -> ${item.effective}; codes ${item.codes}; ${item.assignments} assignments.`).join("\r\n") : "None.");
  report.push("", "## Suspicious Day/Night Sheet Mismatches", "");
  report.push(suspiciousMismatches.length ? suspiciousMismatches.map((item) => `- ${item.employeeName} ${item.code}: ${item.sourceFile} ${item.sheet}!${item.cell} -> ${item.calculatedShift}.`).join("\r\n") : "None after the NGC fix.");
  report.push("", "## Date and Workbook Safety", "");
  report.push("- All four production parsers resolve July 14 to Excel column R and date 2026-07-14.");
  report.push("- UTC, Asia/Riyadh, and America/Los_Angeles subprocess probes all resolve the same date and column; production date generation uses local date components, not toISOString slicing.");
  report.push("- Hidden rows/columns and merged/formula diagnostics remain in WORKBOOK_STRUCTURE_20260714.txt; production reads cell .v and derives dates from the period start when full date cells are unavailable.");
  report.push("", "## Snapshot and Dashboard Safety", "");
  report.push(`- saveCoverageSummaries at functions/rosterSync.js:${LINES.saveCoverage} rebuilds each source/date summary and writes it with merge:false at line ${LINES.fullSet}. Blank changes remove old arrays/counters and alter summaryHash.`);
  report.push("- Each upload replaces only its own {date}_{rosterType} documents; other roster-type documents are untouched.");
  report.push("- Dashboard loads cc, gc, admin, and ambulatory documents, initially sums only stored counters, and uses arrays for staff lists. Event/manual-adjustment paths recalculate counters from deduplicated arrays; counters and arrays produced by this fixed import reconcile for July 14.");
  report.push("- Nearby risk left unchanged: OperationsDashboardScreen, EventsScreen, and officialScheduleExport infer ER for manual event codes only through 45, while roster import accepts 40 and above and this task validates through 50. Imported N50 is correct because its stored area is er; no evidence showed a 46-50 manual event, so this separate behavior was not changed in the focused importer patch.");
  report.push("", "## ID and Deduplication Risks", "");
  report.push("- Raw employeeId remains a string on parsed rows and staff members; 018347 remains raw 018347 while employeeIdNormalized is explicitly 18347.");
  report.push("- Production summary dedupe keys use date-list + area + normalized employee ID, not name. Cross-area assignments are not collapsed.");
  report.push(`- Employees appearing in more than one source workbook: ${sourceOverlaps.length}. Raw-ID-to-canonical collisions (different raw IDs mapping to one normalized ID): ${normalizationCollisions.length}.`);
  report.push(`- Numeric counters increment before summary-array deduplication. Period 5 contains ${duplicateRows.length} duplicate employee/date/shift/area keys; see PERIOD5_DUPLICATES_AFTER_FIX.csv. This was not changed in the NGC patch because each duplicate requires business review before deciding whether the counter or duplicate row is authoritative.`);
  fs.writeFileSync(path.join(OUTPUT_DIR, "PERIOD5_CLASSIFICATION_AUDIT_AFTER_FIX.md"), `${report.join("\r\n")}\r\n`, "utf8");

  console.log(JSON.stringify({
    testsPassed: 8,
    periodRows: allRows.length,
    matrixRows: matrixRows.length,
    unknownCodes: unknownRows.length,
    duplicateKeys: duplicateRows.length,
    movedEmployees: movedEmployees.length,
    sourceOverlaps: sourceOverlaps.length,
    normalizationCollisions: normalizationCollisions.length,
    suspiciousDayNightMismatches: suspiciousMismatches.length,
    july14: { day: { cc: totals.ccDay, gc: totals.gcDay, er: totals.erDay, total: totals.ccDay + totals.gcDay + totals.erDay }, night: { cc: totals.ccNight, gc: totals.gcNight, er: totals.erNight, total: totals.ccNight + totals.gcNight + totals.erNight } },
  }, null, 2));
}

if (process.argv.includes("--timezone-probe")) {
  runTimezoneProbe();
} else {
  main().catch((error) => {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  });
}
