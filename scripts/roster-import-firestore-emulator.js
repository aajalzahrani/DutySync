"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const admin = require(path.join(ROOT, "functions", "node_modules", "firebase-admin"));
const rosterSync = require(path.join(ROOT, "functions", "rosterSync"));

function findCcWorkbook() {
  const fileName = "Period 5-June 28th to August 8th (CC).xlsx";
  const candidates = [
    process.env.DUTYSYNC_ROSTER_AUDIT_DIR
      ? path.join(process.env.DUTYSYNC_ROSTER_AUDIT_DIR, fileName)
      : "",
    path.join(ROOT, "audit-input-period5", fileName),
    path.join(
      os.homedir(),
      "OneDrive - King Fahad Medical City",
      "New folder",
      "RCA Schedules",
      fileName
    ),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(found, "The controlled CC workbook fixture is required.");
  return found;
}

async function main() {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "Run this script through the Firestore emulator.");
  const app = admin.initializeApp({ projectId: "demo-dutysync-roster-import" }, "roster-import-emulator");
  const db = app.firestore();
  const progress = [];
  const filePath = findCcWorkbook();
  const result = await rosterSync.importScheduleFromBase64(
    { admin, db },
    {
      fileName: path.basename(filePath),
      fileContentBase64: fs.readFileSync(filePath).toString("base64"),
      rosterTypeHint: "cc",
      source: "firestore-emulator",
      importId: "cc_emulator_generation",
      onProgress: async (item) => progress.push(item),
    }
  );

  assert.ok(result.rowsCount > 5000);
  assert.ok(result.writeMetrics.schedules.batchesCommitted > 1);
  assert.ok(result.writeMetrics.schedules.maxOperationsInBatch <= 150);
  assert.ok(result.writeMetrics.schedules.maxEstimatedBytesInBatch <= 8 * 1024 * 1024);

  const activeSnapshot = await db.collection("rosterUploads").doc("cc").get();
  assert.equal(activeSnapshot.exists, true);
  assert.equal(activeSnapshot.data().latestUploadKey, result.uploadKey);
  assert.equal(activeSnapshot.data().importId, "cc_emulator_generation");

  const second = await rosterSync.importScheduleFromBase64(
    { admin, db },
    {
      fileName: path.basename(filePath),
      fileContentBase64: fs.readFileSync(filePath).toString("base64"),
      rosterTypeHint: "cc",
      source: "firestore-emulator",
      importId: "cc_emulator_generation",
    }
  );
  assert.equal(second.employeeResult.written, 0);
  assert.equal(second.coverageResult.written, 0);
  assert.equal(second.swapIndexResult.written, 0);
  assert.equal(progress.at(-1)?.currentPhase, "completed");

  await app.delete();
  console.log("Firestore emulator CC-scale roster import: PASS");
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
