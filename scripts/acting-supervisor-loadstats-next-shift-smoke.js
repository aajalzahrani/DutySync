const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const file = path.join(root, 'app', 'LoadStatsScreen.tsx');
const source = fs.readFileSync(file, 'utf8');

const checks = [
  ['premium MY SHIFT selector exists', /MY SHIFT/],
  ['premium NEXT SHIFT selector exists', /NEXT SHIFT/],
  ['next selector calls selectPeriod next', /onPress=\{\(\) => selectPeriod\('next'\)\}/],
  ['my shift selector calls selectPeriod this', /onPress=\{\(\) => selectPeriod\('this'\)\}/],
  ['acting mode uses assignment slot', /actingSupervisorAccess\.assignment/],
  ['acting mode uses immediate next slot', /actingSupervisorAccess\.nextSlot/],
  ['acting period chooses exact acting slot', /period === 'next' \? actingSupervisorAccess\.nextSlot : actingSupervisorAccess\.assignment/],
  ['acting effective area drives Load Stats group', /setGroup\(actingSupervisorAccess\.area\)/],
  ['acting route context is unlocked', /setRouteContextActive\(false\)/],
  ['premium segmented control style exists', /actingPeriodSwitch/],
  ['manual management shift picker remains isolated', /\{!actingSupervisorRequested && \(/],
];

for (const [label, pattern] of checks) {
  assert.match(source, pattern, label);
  console.log(`PASS: ${label}`);
}

console.log(`PASS: ${checks.length} Acting Supervisor Load Stats next-shift checks`);
