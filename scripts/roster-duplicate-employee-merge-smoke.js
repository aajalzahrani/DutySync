"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const XLSX = require("../functions/node_modules/xlsx");
const rosterSync = require("../functions/rosterSync");

const { mergeDuplicateEmployeeDateRows, parseWorkbook, saveCoverageSummaries } = rosterSync.__debug;

function isoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fixtureWorkbook() {
  const start = new Date(2026, 7, 9);
  const matrix = Array.from({ length: 12 }, () => Array(43).fill(""));
  matrix[0][0] = "Period 6 August 9th 2026";
  matrix[6][0] = "WEEKDAYS";
  matrix[8][0] = "GREGORIAN";
  matrix[9][0] = "TEST EMPLOYEE (001306)";
  matrix[10][0] = "TEST EMPLOYEE (001306)";

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    matrix[6][index + 1] = date.toLocaleDateString("en-US", { weekday: "short" });
    matrix[8][index + 1] = date;
  }

  matrix[9][1] = "NIGHT";
  matrix[10][1] = "AN";
  matrix[9][2] = "D13";
  matrix[10][3] = "PN";
  matrix[9][4] = "D4";
  matrix[10][4] = "D4";
  matrix[9][5] = "DAY";
  matrix[10][5] = "9AD";
  matrix[9][6] = "AMB";
  matrix[9][7] = "V";
  matrix[10][7] = "DAY";
  matrix[9][8] = "GC";
  matrix[10][8] = "N2";
  matrix[9][9] = "CC";
  matrix[10][9] = "D2";
  matrix[9][10] = "GC";
  matrix[9][11] = "DGC";
  matrix[9][12] = "NGC";
  matrix[9][13] = "DCC";
  matrix[9][14] = "NCC";
  matrix[9][15] = "AMBULATORY";

  return {
    SheetNames: ["Fixture"],
    Sheets: { Fixture: XLSX.utils.aoa_to_sheet(matrix) },
  };
}

function fakeFirestore() {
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
        set(ref, data, options) { writes.push({ ref, data, options }); },
        commit: async () => {},
      };
    },
  };
  const admin = {
    firestore: {
      FieldPath: { documentId: () => "__name__" },
      FieldValue: { serverTimestamp: () => "__SERVER_TIMESTAMP__" },
    },
  };
  return { admin, db, writes };
}

async function main() {
  const parsed = parseWorkbook(fixtureWorkbook(), "cc", "fixture.xlsx");
  assert.equal(parsed.length, 39, "two physical rows must merge without materializing delegated dates");
  assert.equal(parsed.parseStats.employeeRows, 2, "raw employee-row count remains auditable");
  assert.equal(parsed.parseStats.generatedRows, 39, "generated rows report only locally resolved schedule dates");
  assert.equal(new Set(parsed.map((row) => `${row.employeeIdNormalized}|${row.date}`)).size, 39);

  const byDate = new Map(parsed.map((row) => [row.date, row]));
  const start = new Date(2026, 7, 9);
  const codeAt = (offset) => byDate.get(isoDate(new Date(2026, 7, 9 + offset)))?.shiftCode;
  assert.equal(codeAt(0), "AN", "a real assignment must beat a NIGHT row label");
  assert.equal(codeAt(1), "D13", "a later blank must not erase an earlier assignment");
  assert.equal(codeAt(2), "PN", "a later assignment must fill an earlier blank");
  assert.equal(codeAt(3), "D4", "identical duplicate assignments collapse once");
  assert.equal(codeAt(4), "9AD", "a real assignment must beat a DAY row label");
  assert.equal(codeAt(5), undefined, "an unresolved AMB continuation marker must defer to the other schedule table");
  assert.equal(codeAt(6), "V", "leave must beat a DAY row label without moving dates");
  assert.equal(codeAt(7), "N2", "a GC continuation marker must yield to the continued schedule");
  assert.equal(codeAt(8), "D2", "a CC continuation marker must yield to the continued schedule");
  assert.equal(codeAt(9), undefined, "an unresolved GC continuation marker must not become an Off row in the source table");
  assert.equal(codeAt(10), "DGC", "the approved DGC coverage code remains an assignment");
  assert.equal(codeAt(11), "NGC", "the approved NGC coverage code remains an assignment");
  assert.equal(codeAt(12), "DCC", "the approved DCC coverage code remains an assignment");
  assert.equal(codeAt(13), "NCC", "the approved NCC coverage code remains an assignment");
  assert.equal(codeAt(14), undefined, "the full AMBULATORY continuation label also delegates to the Ambulatory table");
  assert.equal(byDate.get(isoDate(start)).employeeId, "001306", "raw employee ID remains a string with leading zeros");
  assert.equal(byDate.get(isoDate(start)).employeeIdNormalized, "1306", "canonical employee ID remains the existing normalized string");

  const fake = fakeFirestore();
  await saveCoverageSummaries({ admin: fake.admin, db: fake.db }, parsed, "cc", "fixture.xlsx");
  const summaries = new Map(fake.writes.map((write) => [write.data.date, write.data]));
  assert.equal(summaries.get(codeAt(0) && "2026-08-09").supervisorNight, 1);
  assert.equal(summaries.get("2026-08-10").ccDay, 1);
  assert.equal(summaries.get("2026-08-11").supervisorNight, 1);
  assert.equal(summaries.get("2026-08-12").ccDay, 1);
  assert.equal(summaries.get("2026-08-13").adminDay, 1);
  assert.equal(summaries.has("2026-08-14"), false, "a delegated date must not create false Off coverage in its source table");
  assert.equal(summaries.get("2026-08-15").vacation, 1);
  assert.equal(summaries.get("2026-08-16").ccNight, 1);
  assert.equal(summaries.get("2026-08-17").ccDay, 1);
  assert.equal(summaries.get("2026-08-24").off, 1, "a genuinely blank date remains Off");

  const baseRow = { ...parsed[0], date: "2026-08-20", shiftCode: "D1" };
  const crossTable = mergeDuplicateEmployeeDateRows([
    { ...baseRow, rosterType: "cc", effectiveRosterType: "cc", shiftCode: "GC" },
    { ...baseRow, rosterType: "gc", effectiveRosterType: "gc", shiftCode: "D18" },
  ], "cross-table-fixture.xlsx");
  assert.deepEqual(
    crossTable.map((row) => `${row.rosterType}:${row.shiftCode}`),
    ["gc:D18"],
    "a GC marker delegates the date while the real GC-table assignment remains authoritative",
  );

  assert.throws(
    () => mergeDuplicateEmployeeDateRows([baseRow, { ...baseRow, shiftCode: "N1" }], "conflict-fixture.xlsx"),
    (error) => error instanceof rosterSync.ScheduleIssueError
      && error.issues.length === 1
      && error.issues[0].message.includes("Conflicting duplicate assignments"),
    "two different real assignments must block import instead of choosing one silently",
  );

  const source = fs.readFileSync(path.join(__dirname, "..", "functions", "rosterSync.js"), "utf8");
  assert.ok(source.includes("const mergedRows = mergeDuplicateEmployeeDateRows(rows, sourceFile);"));
  assert.ok(source.includes("saveEmployeeRosters(importCtx, parsedRows"));
  assert.ok(/saveCoverageSummaries\(\s*importCtx,\s*parsedRows/.test(source));
  assert.ok(/saveSwapAvailabilityIndex\(\s*importCtx,\s*parsedRows/.test(source));
  assert.ok(!source.includes("parseInt(row.employeeId"));
  assert.ok(!source.includes("Number(row.employeeId"));

  console.log("Roster duplicate employee merge smoke passed.");
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
