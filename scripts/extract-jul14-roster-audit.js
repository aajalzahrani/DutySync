const fs = require("fs");
const path = require("path");

let XLSX;
try {
  XLSX = require("xlsx");
} catch {
  XLSX = require(path.join(process.cwd(), "functions", "node_modules", "xlsx"));
}

const folder = process.argv[2];
const output = process.argv[3];
const target = "2026-07-14";

function asIsoDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }

  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) {
      return [
        parsed.y,
        String(parsed.m).padStart(2, "0"),
        String(parsed.d).padStart(2, "0"),
      ].join("-");
    }
  }

  const text = String(value ?? "").trim();
  if (!text) return "";

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toISOString().slice(0, 10);
}

const files = fs.readdirSync(folder)
  .filter(name => /^Period 5-.*\.xlsx$/i.test(name))
  .sort();

if (!files.length) {
  throw new Error(`No Period 5 XLSX files found in ${folder}`);
}

const lines = [];

for (const fileName of files) {
  const filePath = path.join(folder, fileName);
  const workbook = XLSX.readFile(filePath, {
    cellDates: true,
    raw: true,
  });

  lines.push("");
  lines.push("=".repeat(100));
  lines.push(`FILE: ${fileName}`);

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet["!ref"]) continue;

    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const matches = [];

    for (let row = range.s.r; row <= range.e.r; row++) {
      for (let col = range.s.c; col <= range.e.c; col++) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = sheet[address];

        if (cell && asIsoDate(cell.v) === target) {
          matches.push({ row, col, address });
        }
      }
    }

    for (const match of matches) {
      lines.push("");
      lines.push(`SHEET: ${sheetName}`);
      lines.push(`DATE CELL: ${match.address}`);
      lines.push(`DATE COLUMN: ${XLSX.utils.encode_col(match.col)}`);

      const frequencies = new Map();

      for (let row = match.row + 1; row <= range.e.r; row++) {
        const codeAddress = XLSX.utils.encode_cell({
          r: row,
          c: match.col,
        });

        const value = sheet[codeAddress]?.v;
        const text = String(value ?? "").trim();
        if (!text) continue;

        frequencies.set(text, (frequencies.get(text) || 0) + 1);

        const context = [];
        for (let col = range.s.c; col < Math.min(range.s.c + 8, match.col); col++) {
          const address = XLSX.utils.encode_cell({ r: row, c: col });
          const contextValue = String(sheet[address]?.v ?? "").trim();
          if (contextValue) context.push(contextValue);
        }

        lines.push(
          `ROW ${row + 1} | CODE=${text} | CONTEXT=${context.join(" | ")}`
        );
      }

      lines.push("");
      lines.push("CODE FREQUENCIES:");
      for (const [code, count] of [...frequencies.entries()].sort()) {
        lines.push(`${code}: ${count}`);
      }
    }
  }
}

fs.writeFileSync(output, lines.join("\r\n"), "utf8");
console.log(`Created: ${output}`);
