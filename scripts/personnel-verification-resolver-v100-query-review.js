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
  assert.strictEqual(current.fileCount, Number(expected.fileCount || 0), "Verification Resolver query-bearing file count must match the authoritative gate contract");
  assert.strictEqual(current.overallSha256, expected.overallSha256, "Refreshed query surface must match gate computation");
  assert.deepStrictEqual(current.files, expected.files, "Refreshed query file map must exactly match gate computation");
  assert.strictEqual(gate.scanMultiRangeQueries().length, 3, "Verification Resolver v1.0.0 must retain the same three multi-range queries");
  console.log("PASS Verification Resolver v1.0.0 query surface after official refresh");
  console.log(`Files: ${current.fileCount}`);
  console.log(`SHA256: ${current.overallSha256}`);
  console.log("Composite index delta: ZERO");
  process.exit(0);
}

assert(Number(expected.fileCount || 0) > 0, "Verification Resolver must start from a non-empty authoritative query contract");
assert.deepStrictEqual(changed, [], "Verification Resolver v1.0.0 must preserve the reviewed Firestore query surface exactly");
assert.strictEqual(current.fileCount, Number(expected.fileCount || 0), "Verification Resolver query-bearing file count must match the authoritative gate contract");
assert.strictEqual(gate.scanMultiRangeQueries().length, 3, "Verification Resolver v1.0.0 must not add a multi-range query");

const source = fs.readFileSync(path.join(root, "functions", "personnelSubmission.js"), "utf8").replace(/\r\n/g, "\n");
const count = (needle) => source.split(needle).length - 1;
assert.strictEqual(count("db.collection("), 21, "Verification Resolver v1.0.0 must preserve the reviewed personnelSubmission Firestore collection callsite count");
assert.strictEqual(count(".where("), 9, "Verification Resolver v1.0.0 must preserve the personnelSubmission where-query callsite count");
assert.strictEqual(count(".limit("), 8, "Verification Resolver v1.0.0 must preserve the personnelSubmission bounded-limit callsite count");
assert(source.includes('.where("status", "==", "needs_review").limit(MAX_REVIEW_QUEUE)'), "Review queue queries must remain bounded equality queries");
assert(source.includes('.where("storageDeletionPending", "==", true).limit(MAX_LIFECYCLE_QUEUE)'), "Lifecycle cleanup queries must remain bounded equality queries");
assert(source.includes('db.collection(VERIFICATION_SOURCES).limit(100).get()'), "Verification source lookup must keep its existing bounded collection read");
assert(!source.includes('where("verification'), "Verification automation must not add a Firestore verification query");

console.log("PASS Verification Resolver v1.0.0 Firestore query review");
console.log("Changed query-bearing files: NONE");
console.log(`Query-bearing files: ${current.fileCount} (UNCHANGED)`);
console.log("Firestore collection/where/limit callsites: 21 / 9 / 8 (REVIEWED)");
console.log("Composite index delta: ZERO by reviewed query shape");
console.log(`Prospective query surface SHA256: ${current.overallSha256}`);
