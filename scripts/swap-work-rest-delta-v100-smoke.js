"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const {
  DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS,
  WORK_REST_DAY_TYPES,
  employeePassesMultiWorkRestRules,
  employeePassesWorkRestDeltaRules,
  employeePassesWorkRestRules,
  workRestDayType,
} = require(path.resolve(__dirname, "../functions/swapAutoApproval"));


const projectRoot = path.resolve(__dirname, "..");
function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").toUpperCase();
}

let pass = 0;
function check(label, fn) {
  try {
    fn();
    pass += 1;
    console.log(`PASS ${String(pass).padStart(2, "0")} ${label}`);
  } catch (error) {
    console.error(`FAIL ${String(pass + 1).padStart(2, "0")} ${label}`);
    throw error;
  }
}

const settings = {
  ...DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS,
  minConsecutiveWorkDays: 2,
  maxConsecutiveWorkDays: 4,
  minConsecutiveRestDays: 2,
  maxConsecutiveRestDays: 5,
};

function dateRange(from, to) {
  const rows = [];
  let date = from;
  while (date <= to) {
    rows.push(date);
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    date = d.toISOString().slice(0, 10);
  }
  return rows;
}

function row(type) {
  return { workRestType: type, isWorking: type === WORK_REST_DAY_TYPES.WORK };
}

function mapFromTypes(typesByDate) {
  return new Map(Object.entries(typesByDate).map(([date, type]) => [date, row(type)]));
}

function fill(map, from, to, type) {
  dateRange(from, to).forEach((date) => map.set(date, row(type)));
  return map;
}

check("blank roster cell is OFF", () => {
  assert.strictEqual(workRestDayType({ codeKey: "" }, {}), WORK_REST_DAY_TYPES.OFF);
});
check("explicit OFF is OFF", () => {
  assert.strictEqual(workRestDayType({ codeKey: "OFF" }, {}), WORK_REST_DAY_TYPES.OFF);
});
check("Vacation V is LEAVE, never OFF", () => {
  assert.strictEqual(workRestDayType({ codeKey: "V" }, {}), WORK_REST_DAY_TYPES.LEAVE);
});
check("Sick Leave SL is LEAVE, never OFF", () => {
  assert.strictEqual(workRestDayType({ codeKey: "SL" }, {}), WORK_REST_DAY_TYPES.LEAVE);
});
check("normal D13 is WORK", () => {
  assert.strictEqual(workRestDayType({ codeKey: "D13" }, { rosterType: "gc" }), WORK_REST_DAY_TYPES.WORK);
});

check("MS-261001-QIBF requester pattern passes after V/OFF separation", () => {
  const map = new Map();
  fill(map, "2026-10-18", "2026-10-22", WORK_REST_DAY_TYPES.LEAVE);
  fill(map, "2026-10-23", "2026-10-24", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-25", "2026-10-28", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-29", "2026-11-05", WORK_REST_DAY_TYPES.OFF);
  const dates = dateRange("2026-10-18", "2026-11-05");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-29", "2026-10-25", settings), true);
});

check("MS-261001-QIBF receiver passes because long OFF violation pre-existed", () => {
  const map = new Map();
  fill(map, "2026-10-18", "2026-10-20", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-21", "2026-10-22", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-23", "2026-10-25", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-26", "2026-10-29", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-30", "2026-11-05", WORK_REST_DAY_TYPES.OFF);
  const dates = dateRange("2026-10-18", "2026-11-05");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-25", "2026-10-29", settings), true);
});

check("new five-day WORK run is blocked", () => {
  const map = new Map();
  fill(map, "2026-10-20", "2026-10-23", WORK_REST_DAY_TYPES.WORK);
  map.set("2026-10-24", row(WORK_REST_DAY_TYPES.OFF));
  map.set("2026-10-25", row(WORK_REST_DAY_TYPES.OFF));
  const dates = dateRange("2026-10-20", "2026-10-25");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-24", "2026-10-25", settings), false);
});

check("two OFF days reduced to one is blocked", () => {
  const map = new Map();
  fill(map, "2026-10-20", "2026-10-23", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-24", "2026-10-25", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-26", "2026-10-27", WORK_REST_DAY_TYPES.WORK);
  const dates = dateRange("2026-10-20", "2026-10-27");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-25", "2026-10-27", settings), false);
});

check("new one-day WORK island is blocked", () => {
  const map = new Map();
  fill(map, "2026-10-20", "2026-10-24", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-25", "2026-10-26", WORK_REST_DAY_TYPES.WORK);
  const dates = dateRange("2026-10-20", "2026-10-26");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-22", "2026-10-25", settings), false);
});

check("leave breaks OFF run rather than extending it", () => {
  const map = mapFromTypes({
    "2026-10-20": WORK_REST_DAY_TYPES.LEAVE,
    "2026-10-21": WORK_REST_DAY_TYPES.LEAVE,
    "2026-10-22": WORK_REST_DAY_TYPES.OFF,
    "2026-10-23": WORK_REST_DAY_TYPES.OFF,
    "2026-10-24": WORK_REST_DAY_TYPES.WORK,
    "2026-10-25": WORK_REST_DAY_TYPES.WORK,
    "2026-10-26": WORK_REST_DAY_TYPES.WORK,
    "2026-10-27": WORK_REST_DAY_TYPES.WORK,
    "2026-10-28": WORK_REST_DAY_TYPES.OFF,
    "2026-10-29": WORK_REST_DAY_TYPES.OFF,
    "2026-10-30": WORK_REST_DAY_TYPES.OFF,
  });
  const dates = dateRange("2026-10-20", "2026-10-30");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-28", "2026-10-24", settings), true);
});

check("pre-existing long OFF run does not independently block a swap", () => {
  const map = new Map();
  fill(map, "2026-10-18", "2026-10-24", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-25", "2026-10-28", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-29", "2026-10-31", WORK_REST_DAY_TYPES.OFF);
  const dates = dateRange("2026-10-18", "2026-10-31");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-29", "2026-10-25", settings), true);
});

check("compliant baseline becoming long OFF is blocked", () => {
  const map = new Map();
  fill(map, "2026-10-20", "2026-10-23", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-24", "2026-10-28", WORK_REST_DAY_TYPES.OFF);
  map.set("2026-10-29", row(WORK_REST_DAY_TYPES.WORK));
  map.set("2026-10-30", row(WORK_REST_DAY_TYPES.OFF));
  const dates = dateRange("2026-10-20", "2026-10-30");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-30", "2026-10-29", settings), false);
});

check("missing calendar date is a boundary, never silently consecutive", () => {
  const map = mapFromTypes({
    "2026-10-20": WORK_REST_DAY_TYPES.WORK,
    "2026-10-21": WORK_REST_DAY_TYPES.WORK,
    "2026-10-23": WORK_REST_DAY_TYPES.WORK,
    "2026-10-24": WORK_REST_DAY_TYPES.WORK,
    "2026-10-25": WORK_REST_DAY_TYPES.OFF,
    "2026-10-26": WORK_REST_DAY_TYPES.OFF,
  });
  const dates = ["2026-10-20", "2026-10-21", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26"];
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-26", "2026-10-24", settings), false);
});

check("legacy boolean synthetic map remains supported", () => {
  const map = new Map([
    ["2026-10-19", { isWorking: false }],
    ["2026-10-20", { isWorking: true }],
    ["2026-10-21", { isWorking: true }],
    ["2026-10-22", { isWorking: true }],
    ["2026-10-23", { isWorking: true }],
    ["2026-10-24", { isWorking: false }],
    ["2026-10-25", { isWorking: false }],
    ["2026-10-26", { isWorking: false }],
  ]);
  const dates = dateRange("2026-10-19", "2026-10-26");
  assert.strictEqual(employeePassesWorkRestRules(map, dates, "2026-10-24", "2026-10-20", settings), true);
});

check("same-date single swap remains allowed by work/rest helper", () => {
  const map = new Map([["2026-10-20", row(WORK_REST_DAY_TYPES.WORK)]]);
  assert.strictEqual(employeePassesWorkRestRules(map, ["2026-10-20"], "2026-10-20", "2026-10-20", settings), true);
});

check("multi helper accepts valid A+B+C delta", () => {
  const map = new Map();
  fill(map, "2026-10-18", "2026-10-19", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-20", "2026-10-23", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-24", "2026-10-25", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-26", "2026-10-29", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-30", "2026-11-01", WORK_REST_DAY_TYPES.OFF);
  const dates = dateRange("2026-10-18", "2026-11-01");
  assert.strictEqual(employeePassesMultiWorkRestRules(
    map, dates, ["2026-10-24", "2026-10-30"], ["2026-10-20", "2026-10-26"], settings
  ), true);
});

check("multi helper blocks newly-created invalid WORK run", () => {
  const map = new Map();
  fill(map, "2026-10-20", "2026-10-23", WORK_REST_DAY_TYPES.WORK);
  fill(map, "2026-10-24", "2026-10-25", WORK_REST_DAY_TYPES.OFF);
  fill(map, "2026-10-26", "2026-10-27", WORK_REST_DAY_TYPES.WORK);
  const dates = dateRange("2026-10-20", "2026-10-27");
  assert.strictEqual(employeePassesMultiWorkRestRules(
    map, dates, ["2026-10-24"], ["2026-10-27"], settings
  ), false);
});

check("overlapping multi ON/OFF dates fail closed", () => {
  const map = new Map([["2026-10-20", row(WORK_REST_DAY_TYPES.WORK)]]);
  assert.strictEqual(employeePassesWorkRestDeltaRules(
    map, ["2026-10-20"], ["2026-10-20"], ["2026-10-20"], settings
  ), false);
});

check("empty multi ON list fails closed", () => {
  const map = new Map([["2026-10-20", row(WORK_REST_DAY_TYPES.OFF)]]);
  assert.strictEqual(employeePassesWorkRestDeltaRules(
    map, ["2026-10-20"], [], ["2026-10-20"], settings
  ), false);
});

check("empty multi OFF list fails closed", () => {
  const map = new Map([["2026-10-20", row(WORK_REST_DAY_TYPES.WORK)]]);
  assert.strictEqual(employeePassesWorkRestDeltaRules(
    map, ["2026-10-20"], ["2026-10-20"], [], settings
  ), false);
});

check("policy contract is LOCKED and defines OFF separately from LEAVE", () => {
  const policy = JSON.parse(fs.readFileSync(path.join(__dirname, "swap-work-rest-delta.contract.json"), "utf8"));
  assert.strictEqual(policy.status, "LOCKED");
  assert.match(policy.dayClassification.OFF, /empty roster schedule cell/i);
  assert.match(policy.dayClassification.LEAVE, /never extends OFF/i);
  assert.strictEqual(policy.validationMode, "baseline_to_simulated_delta");
  assert.strictEqual(policy.preExistingInvalidRun, "does_not_independently_block_swap");
  assert.strictEqual(policy.newInvalidRun, "blocks_swap");
  assert.strictEqual(policy.regressionEvidence.requestCode, "MS-261001-QIBF");
  assert.strictEqual(policy.regressionEvidence.expectedWorkRestDeltaResult, "PASS");
});

check("release gate permanently registers and protects Work/Rest delta contract", () => {
  const releasePath = path.join(__dirname, "firebase-production-release-gate.contract.json");
  const release = JSON.parse(fs.readFileSync(releasePath, "utf8"));
  const functionPath = path.join(projectRoot, "functions", "swapAutoApproval.js");
  const policyPath = path.join(__dirname, "swap-work-rest-delta.contract.json");
  assert.strictEqual(release.swapWorkRestPolicy?.status, "LOCKED");
  assert.strictEqual(release.swapWorkRestPolicy?.contractFile, "scripts/swap-work-rest-delta.contract.json");
  assert.strictEqual(release.swapWorkRestPolicy?.smokeFile, "scripts/swap-work-rest-delta-v100-smoke.js");
  assert.strictEqual(release.protectedFiles?.["functions/swapAutoApproval.js"], sha256(functionPath));
  assert.strictEqual(release.protectedFiles?.["scripts/swap-work-rest-delta.contract.json"], sha256(policyPath));
  assert.strictEqual(release.protectedFiles?.["scripts/swap-work-rest-delta-v100-smoke.js"], sha256(__filename));
  assert.ok((release.requiredSmokeChecks || []).some((item) => (
    item?.label === "Swap Work/Rest Delta v1.0.0"
    && item?.command === "node"
    && Array.isArray(item?.args)
    && item.args.length === 1
    && item.args[0] === "scripts/swap-work-rest-delta-v100-smoke.js"
  )));
  assert.strictEqual(release.smartSwapPermanentPolicy?.status, "LOCKED");
});

console.log("================================================================================");
console.log(`DUTYSYNC SWAP WORK/REST DELTA v1.0.0: ${pass}/${pass} PASS`);
console.log("OFF             : EMPTY CELL / EXPLICIT OFF ONLY");
console.log("LEAVE           : SEPARATE BOUNDARY / NEVER EXTENDS OFF");
console.log("VALIDATION      : BASELINE -> SIMULATED DELTA");
console.log("PRE-EXISTING    : DOES NOT INDEPENDENTLY BLOCK SWAP");
console.log("SINGLE + LINKED : SAME DELTA CONTRACT");
console.log("================================================================================");
