"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { renderPdfPagesIsolated } = require(path.join(process.cwd(), "functions", "personnelPdfRasterizer.js"));

const REAL_REGRESSION_FIXTURE = process.env.DUTYSYNC_PERSONNEL_REGRESSION_PDF
  || "C:\\Users\\abdul\\Downloads\\DutySync-ISBAR-Regression-14978-ORIGINAL.pdf";

async function main() {
  assert.ok(fs.existsSync(REAL_REGRESSION_FIXTURE), "real regression fixture must exist");
  const buffer = fs.readFileSync(REAL_REGRESSION_FIXTURE);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dutysync-crash-worker-"));
  const crashWorker = path.join(tempRoot, "crash-worker.js");
  try {
    fs.writeFileSync(crashWorker, '"use strict"; process.exit(139);\n', { flag: "wx" });
    await assert.rejects(
      () => renderPdfPagesIsolated({ buffer, workerPath: crashWorker, timeoutMs: 10000 }),
      (error) => error?.code === "renderer_crashed",
      "a renderer process crash must become a recoverable error",
    );

    const recovered = await renderPdfPagesIsolated({ buffer, maxPages: 5 });
    assert.equal(recovered.pageCount, 1, "the API process remains healthy after the child renderer crash");
    assert.equal(recovered.previewPages[0].buffer.subarray(0, 2).toString("hex"), "ffd8");

    const intelligenceSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelDocumentIntelligence.js"), "utf8");
    const submissionSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelSubmission.js"), "utf8");
    const coordinatorSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelPdfRasterizer.js"), "utf8");
    const workerSource = fs.readFileSync(path.join(process.cwd(), "functions", "personnelPdfRenderWorker.js"), "utf8");
    assert.ok(!intelligenceSource.includes('require("@napi-rs/canvas")'));
    assert.ok(!submissionSource.includes('require("@napi-rs/canvas")'));
    assert.ok(!coordinatorSource.includes('require("@napi-rs/canvas")'));
    assert.ok(workerSource.includes('require("@napi-rs/canvas")'));
    assert.ok(workerSource.includes('DUTYSYNC_PDF_RENDER_WORKER'));

    console.log("PASS Personnel preview crash containment: child crash isolated, parent recovered, native renderer worker-only");
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
