"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { renderPdfPreviewPages } = require(path.join(process.cwd(), "functions", "personnelDocumentIntelligence.js"));
const REAL_REGRESSION_FIXTURE = process.env.DUTYSYNC_PERSONNEL_REGRESSION_PDF
  || "C:\\Users\\abdul\\Downloads\\DutySync-ISBAR-Regression-14978-ORIGINAL.pdf";

function buildPdf(pageLines) {
  const pages = pageLines.map((lines) => Array.isArray(lines) ? lines : [lines]);
  const objects = new Map();
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((lines, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const text = lines.map((line, lineIndex) => `BT /F1 12 Tf 72 ${720 - lineIndex * 18} Td (${String(line).replace(/[()\\]/g, "")}) Tj ET`).join("\n");
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.set(contentId, `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
  });
  const maxId = Math.max(...objects.keys());
  let output = "%PDF-1.4\n%DutySync\n";
  const offsets = [0];
  for (let id = 1; id <= maxId; id += 1) {
    offsets[id] = Buffer.byteLength(output);
    output += `${id} 0 obj\n${objects.get(id)}\nendobj\n`;
  }
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id += 1) output += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

async function main() {
  assert.equal(typeof renderPdfPreviewPages, "function");
  assert.ok(fs.existsSync(REAL_REGRESSION_FIXTURE), "real regression fixture must exist");
  const real = await renderPdfPreviewPages({ buffer: fs.readFileSync(REAL_REGRESSION_FIXTURE), maxPages: 5 });
  assert.equal(real.pageCount, 1);
  assert.equal(real.previewPages.length, 1);
  assert.equal(real.previewPages[0].buffer.subarray(0, 2).toString("hex"), "ffd8");
  assert.ok(real.previewPages[0].width > 0 && real.previewPages[0].height > 0);

  const one = await renderPdfPreviewPages({ buffer: buildPdf([["DutySync legacy preview"]]), maxPages: 5 });
  assert.equal(one.pageCount, 1);
  assert.equal(one.previewPages.length, 1);
  assert.equal(one.previewPages[0].buffer.subarray(0, 2).toString("hex"), "ffd8");
  assert.ok(one.previewPages[0].width > 0 && one.previewPages[0].height > 0);

  const five = await renderPdfPreviewPages({ buffer: buildPdf(Array.from({ length: 5 }, (_, i) => [`Page ${i + 1}`])), maxPages: 5 });
  assert.equal(five.pageCount, 5);
  assert.equal(five.previewPages.length, 5);

  await assert.rejects(
    () => renderPdfPreviewPages({ buffer: buildPdf([["1"], ["2"], ["3"], ["4"], ["5"], ["6"]]), maxPages: 5 }),
    (error) => error?.code === "pdf_page_limit_exceeded",
  );
  await assert.rejects(
    () => renderPdfPreviewPages({ buffer: Buffer.from("%PDF-1.4\n/Encrypt 9 0 R\n%%EOF"), maxPages: 5 }),
    (error) => error?.code === "pdf_password_protected",
  );
  await assert.rejects(() => renderPdfPreviewPages({ buffer: Buffer.from("%PDF-1.4\nnot-a-pdf"), maxPages: 5 }));

  console.log("PASS Personnel legacy PDF render runtime: real fixture, 1-page, 5-page, page-limit, encrypted, malformed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
