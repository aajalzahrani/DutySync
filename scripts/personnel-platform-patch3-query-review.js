"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = process.argv[2] || process.cwd();
const afterRefresh = process.argv.includes("--after-refresh");
const gatePath = path.join(root, "scripts", "firebase-production-release-gate.js");
const contractPath = path.join(root, "scripts", "firebase-production-release-gate.contract.json");
const gate = require(gatePath);
const contract = JSON.parse(fs.readFileSync(contractPath, "utf8"));
const current = gate.computeQuerySurface();
const expected = contract.querySurface || {};
const expectedFiles = expected.files || {};
const changed = [...new Set([...Object.keys(current.files), ...Object.keys(expectedFiles)])]
  .filter((name) => current.files[name] !== expectedFiles[name])
  .sort();

if (afterRefresh) {
  assert.strictEqual(current.fileCount, 64, "Patch 3 must retain 64 reviewed query-bearing files");
  assert.strictEqual(current.overallSha256, expected.overallSha256, "Refreshed query surface must exactly match gate computation");
  assert.deepStrictEqual(current.files, expected.files, "Refreshed query file map must exactly match gate computation");
  const multiRange = gate.scanMultiRangeQueries();
  assert.strictEqual(multiRange.length, 3, "Patch 3 must not add a multi-range query");
  console.log("PASS Patch 3 query surface after official refresh");
  console.log(`Files: ${current.fileCount}`);
  console.log(`SHA256: ${current.overallSha256}`);
  console.log(`Multi-range queries: ${multiRange.length} UNCHANGED`);
  process.exit(0);
}

assert.strictEqual(Number(expected.fileCount || 0), 64, "Patch 3 expected baseline must start from the reviewed Patch 2 query surface (64 files)");
assert.deepStrictEqual(changed, ["functions/personnelFilePlatform.js", "functions/personnelSubmission.js"], "Only the two reviewed Personnel backend files may change the Firestore query surface");
assert.strictEqual(current.fileCount, 64, "Patch 3 must not add another query-bearing source file");
const multiRange = gate.scanMultiRangeQueries();
assert.strictEqual(multiRange.length, 3, "Patch 3 must not add a multi-range query");

const submission = fs.readFileSync(path.join(root, "functions", "personnelSubmission.js"), "utf8").replace(/\r\n/g, "\n");
const platform = fs.readFileSync(path.join(root, "functions", "personnelFilePlatform.js"), "utf8").replace(/\r\n/g, "\n");
assert(submission.includes('.where("storageDeletionPending", "==", true).limit(MAX_LIFECYCLE_QUEUE)'), "Lifecycle cleanup queries must remain bounded single-field equality queries");
assert(submission.includes('.where("status", "==", "needs_review").limit(MAX_REVIEW_QUEUE)'), "Review queue queries must remain bounded single-field equality queries");
assert(platform.includes('.collection(PERSONNEL_FILES).limit(CONTROL_REPORT_LIMIT).get()'), "Compliance reporting must use one bounded collection read");
assert(platform.includes('.collection(AUDIT_EVENTS).orderBy("createdAt", "desc").limit(CONTROL_AUDIT_LIMIT).get()'), "Audit reporting must use a bounded single-field order query");
assert(!platform.includes('where("createdAt"'), "Audit reporting must not combine a target equality with createdAt ordering");

console.log("PASS Patch 3 Firestore query review");
console.log(`Changed query-bearing files: ${changed.join(", ")}`);
console.log(`Query-bearing files: ${current.fileCount} (UNCHANGED)`);
console.log(`Multi-range queries: ${multiRange.length} (UNCHANGED)`);
console.log("Composite index delta: ZERO by reviewed query shape");
console.log(`Prospective query surface SHA256: ${current.overallSha256}`);
