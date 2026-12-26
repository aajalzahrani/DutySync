"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const QUERY_TOKEN_RE = /(\.where\s*\(|\bwhere\s*\(|\.orderBy\s*\(|\borderBy\s*\(|\bcollectionGroup\s*\(|\bstartAfter\s*\(|\bstartAt\s*\(|\bendBefore\s*\(|\bendAt\s*\()/;
const EXPECTED_PERSONNEL_QUERY_SHA = "D07D8E64A66BAE771E1561FACC7DCAE9246A7486E2E67028CA90DDA3D2141BFB";
const EXPECTED_QUERY_SURFACE_SHA = "C8B89ECEDBEDD8E5E8CE361DE99135A285DE4BE78786BD73C2408830C307A8ED";
const EXPECTED_QUERY_FILE_COUNT = 67;
const EXPECTED_INDEX_SHA = "EE26B4A2CBAA61998F9861112599C15EC5F4C9E87B4DEF54AC2D07EF22BCD939";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex").toUpperCase();
}

function queryFingerprint(source) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const selected = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    if (!QUERY_TOKEN_RE.test(lines[i])) continue;
    for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j += 1) selected.add(j);
  }
  const normalized = [...selected]
    .sort((a, b) => a - b)
    .map((index) => lines[index].replace(/\s+$/g, ""))
    .join("\n")
    .trim();
  return sha256(normalized);
}

const source = fs.readFileSync(path.join(ROOT, "functions", "personnelSubmission.js"), "utf8");
const contract = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "firebase-production-release-gate.contract.json"), "utf8"));
const indexes = fs.readFileSync(path.join(ROOT, "firestore.indexes.json"));
const count = (needle) => source.split(needle).length - 1;

assert.equal(queryFingerprint(source), EXPECTED_PERSONNEL_QUERY_SHA, "personnelSubmission query fingerprint matches the reviewed filing-aware contract");
assert.equal(contract.querySurface?.fileCount, EXPECTED_QUERY_FILE_COUNT, "reviewed query-bearing file count remains 67");
assert.equal(contract.querySurface?.overallSha256, EXPECTED_QUERY_SURFACE_SHA, "global Firestore query surface matches the reviewed Personnel operating-model contract");
assert.equal(contract.querySurface?.files?.["functions/personnelSubmission.js"], EXPECTED_PERSONNEL_QUERY_SHA, "contract keeps the reviewed filing-aware personnelSubmission query fingerprint");
assert.equal(count(".where("), 12, "personnelSubmission where callsites match the reviewed unified Action Center surface");
assert.equal(count(".limit("), 11, "personnelSubmission limit callsites match the reviewed unified Action Center surface");
assert.equal(count(".orderBy("), 1, "active booking register adds exactly one reviewed bookingDate order query");
assert.equal(count("collectionGroup("), 0, "lazy preview adds no collectionGroup query");
assert.equal(count(".startAfter("), 1, "Personnel Premium keeps exactly one reviewed approved-record cursor query");
assert.match(source, /\.where\("bookingDate",\s*">=",\s*todayDateKey\)/, "active booking register keeps a single-field bookingDate range query");
assert.match(source, /upcomingQuery\.limit\(MAX_BOOKING_REGISTER_PAGE \+ 1\)\.get\(\)/, "active booking register remains bounded");
assert.match(source, /\.where\("status",\s*"==",\s*"needs_review"\)/, "pending booking decisions remain visible through a bounded single-field equality query");
assert.equal(sha256(indexes), EXPECTED_INDEX_SHA, "firestore.indexes.json remains byte-for-byte unchanged");
const parsedIndexes = JSON.parse(indexes.toString("utf8").replace(/^\uFEFF/, ""));
assert.equal((parsedIndexes.indexes || []).length, 45, "composite index count remains 45");

console.log("PASS Personnel legacy PDF lazy preview Firestore query review");
console.log("Query surface: 67 files / REVIEWED PERSONNEL PREMIUM CONTRACT");
console.log("personnelSubmission query fingerprint: REVIEWED PERSONNEL PREMIUM CONTRACT");
console.log("Composite indexes: 45 / UNCHANGED");
