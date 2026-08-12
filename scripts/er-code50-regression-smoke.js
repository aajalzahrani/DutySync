const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const contract = require(path.join(ROOT, "functions", "shared", "domain", "scheduleCodes.js"));

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}
function source(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}
function classification(code, expected) {
  const actual = contract.classifyScheduleCode(code, { rosterType: "gc" });
  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(actual[key], value, `${code}.${key}`);
  }
}

check("D50 is native ER Day", () => classification("D50", {
  classification: "er_coverage",
  area: "er",
  category: "coverage",
  shift: "day",
  displayLabel: "D50 CCTT + Bronch",
}));
check("N50 is native ER Night", () => classification("N50", {
  classification: "er_coverage",
  area: "er",
  category: "coverage",
  shift: "night",
  displayLabel: "N50 CCTT + Bronch",
}));

for (const [code, shift] of [["D40", "day"], ["D41", "day"], ["D44", "day"], ["N40", "night"], ["N41", "night"], ["N44", "night"]]) {
  check(`${code} remains ER ${shift}`, () => classification(code, { classification: "er_coverage", area: "er", shift }));
}
for (const [code, area, shift] of [["DGC", "gc", "day"], ["NGC", "gc", "night"], ["DCC", "cc", "day"], ["NCC", "cc", "night"]]) {
  check(`${code} regression preserved`, () => classification(code, { area, shift }));
}
for (const code of ["D46", "N46"]) {
  check(`${code} is still outside ER`, () => assert.notEqual(contract.classifyScheduleCode(code, { rosterType: "gc" }).area, "er"));
}

const dashboard = source("app/OperationsDashboardScreen.tsx");
const availability = source("app/events/shiftCodeAvailability.ts");
const selectors = source("app/dashboard/coverage/coverageSelectors.ts");
const coverageSettings = source("app/coverageSettings.ts");
const idealSettings = source("app/IdealSettingsScreen.tsx");
const rosterSync = source("functions/rosterSync.js");

check("D50/N50 staff card uses the native ER card and shows the specialty label", () => {
  assert.match(dashboard, /ER · CCTT \+ BRONCH/);
  assert.match(dashboard, /onPress=\{\(\) => showMemberActions\(member\)\}/);
});
check("Dashboard ER add/change-code list includes 50", () => {
  assert.match(dashboard, /if \(area === 'er'\) return \[\.\.\.makeShiftCodeRange\(prefix, 40, 45\), `\$\{prefix\}50`\];/);
});
check("Dashboard event area uses canonical classifier", () => {
  assert.match(dashboard, /const classified = classifyScheduleCode\(code,/);
  assert.match(dashboard, /\['cc', 'gc', 'er'\]\.includes\(String\(classified\.area \|\| ''\)\)/);
});
check("D50/N50 stay inside ER availability group", () => {
  assert.match(availability, /\{ area: 'er', codes: \[\.\.\.codeRange\(prefix, 40, 45\), `\$\{prefix\}50`\] \}/);
  assert.doesNotMatch(availability, /\{ area: 'cctt_bronch', codes: \[`?\$\{prefix\}50/);
});
check("Legacy CCTT event area normalizes to ER", () => {
  assert.match(selectors, /area === 'cctt_bronch'.*return 'er'/s);
});
check("Legacy coverageStaff D50/N50 is promoted to ER duty", () => {
  assert.match(selectors, /function collectLegacyErCode50Staff/);
  assert.match(selectors, /area: 'er'/);
  assert.match(selectors, /legacyErCode50Night\.length/);
});
check("Legacy D50/N50 is excluded from generic coverageStaff after promotion", () => {
  assert.match(selectors, /if \(isErCode50\(shiftCode, rosterType \|\| category\)\) return;/);
});
check("Coverage Settings persists CCTT + Bronch config", () => {
  assert.match(coverageSettings, /ccttBronchArea: AreaConfig/);
  assert.match(coverageSettings, /ccttBronchArea: normalized\.ccttBronchArea/);
});
check("Profile ER settings renders CCTT + Bronch", () => {
  assert.match(idealSettings, /title="CCTT \+ Bronch · D50 \/ N50"/);
});
check("Roster import counts D50/N50 inside ER and retains CCTT sub-counter", () => {
  assert.match(rosterSync, /analysis\.area === "er" && \(code === "D50" \|\| code === "N50"\)/);
  assert.match(rosterSync, /analysis\.area === "er" && analysis\.shift === "night"\) grouped\[row\.date\]\.erNight\+\+/);
});

console.log(`\nSUCCESS: ER Code 50 regression smoke passed (${passed} checks).`);
