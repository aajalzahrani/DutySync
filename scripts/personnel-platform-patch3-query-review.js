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
  assert.strictEqual(current.fileCount, Number(expected.fileCount || 0), "Patch 3 query-bearing file count must match the authoritative gate contract");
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

assert(Number(expected.fileCount || 0) > 0, "Patch 3 must start from a non-empty authoritative query contract");
assert.deepStrictEqual(changed, [], "Patch 3 query surface must exactly match the authoritative gate contract");
assert.strictEqual(current.fileCount, Number(expected.fileCount || 0), "Patch 3 query-bearing file count must match the authoritative gate contract");
assert.strictEqual(current.overallSha256, expected.overallSha256, "Patch 3 query-surface aggregate SHA must match the authoritative gate contract");
const multiRange = gate.scanMultiRangeQueries();
assert.strictEqual(multiRange.length, 3, "Patch 3 must not add a multi-range query");

const submission = fs.readFileSync(path.join(root, "functions", "personnelSubmission.js"), "utf8").replace(/\r\n/g, "\n");
const platform = fs.readFileSync(path.join(root, "functions", "personnelFilePlatform.js"), "utf8").replace(/\r\n/g, "\n");
assert(submission.includes('.where("storageDeletionPending", "==", true).limit(MAX_LIFECYCLE_QUEUE)'), "Lifecycle cleanup queries must remain bounded single-field equality queries");
assert(/\.where\("status",\s*"==",\s*"needs_review"\)[\s\S]{0,120}\.limit\(MAX_REVIEW_QUEUE(?: \+ 1)?\)/.test(submission), "Review queue queries must remain bounded single-field equality queries");
assert(submission.includes('.where("filingStatus", "==", "pending").limit(MAX_FILING_QUEUE)'), "Filing queue must remain a bounded single-field equality query");
assert(platform.includes('.collection(PERSONNEL_FILES).limit(CONTROL_REPORT_LIMIT).get()'), "Compliance reporting must use one bounded collection read");
assert(platform.includes('.collection(AUDIT_EVENTS).orderBy("createdAt", "desc")'), "Audit reporting must use a single-field createdAt order query");
assert(platform.includes('.limit(CONTROL_AUDIT_LIMIT + 1)'), "Audit history pagination must keep a bounded lookahead");
assert(!platform.includes('where("createdAt"'), "Audit reporting must not combine a target equality with createdAt ordering");

console.log("PASS Patch 3 Firestore query review");
console.log(`Changed query-bearing files: ${changed.length ? changed.join(", ") : "NONE"}`);
console.log(`Query-bearing files: ${current.fileCount} (AUTHORITATIVE)`);
console.log(`Multi-range queries: ${multiRange.length} (UNCHANGED)`);
console.log("Composite index delta: ZERO by reviewed query shape");
console.log(`Prospective query surface SHA256: ${current.overallSha256}`);
