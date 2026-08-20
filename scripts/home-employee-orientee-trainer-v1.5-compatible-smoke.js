const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');

const checks = [
  ['Home derives orientee mode from role OR the live Home-visible duty', /const homeRosterOrienteeMode = isOrientee \|\| !!homeTodayShift\?\.isOrientee;/],
  ['employee with orientee duty enters reverse trainer resolver', /isOrientee: homeRosterOrienteeMode/],
  ['orientee-duty refresh key remains distinct from normal staff', /homeRosterOrienteeMode \? 'orientee-duty' : 'staff'/],
  ['Home roster request key follows the live visible duty', /homeTodayShift\?\.shiftCode[\s\S]{0,220}homeTodayShift\?\.scheduleSortTime/],
  ['Home roster coverage slot follows the live visible Home slot', /const shiftInfo = homeTodaySnapshot\.rosterSlot;/],
  ['Home roster resolver receives the live visible duty', /todayShift: homeTodayShift/],
  ['manual assignment lookup still runs for orientee duty', /homeRosterOrienteeMode && preliminary\.displayShift && preliminary\.orienteeEntry/],
  ['resolved trainer still primes orientee schedule cache', /homeRosterOrienteeMode && resolved\.displayShift && resolved\.trainer/],
  ['loading state still covers runtime orientee duty', /homeRosterOrienteeMode && loadingHomeRosterLink/],
  ['permanent Orientee role check remains separate', /const isOrientee = currentRole === 'orientee';/],
  ['Personnel File still keys off permanent Orientee role only', /async function loadPersonnelFileCard\(\) \{\s*if \(isOrientee\)/s],
  ['stale trainer link is gated by date and Day/Night slot before rendering', /linkedDisplaySlot\.date === homeTodaySnapshot\.rosterSlot\.date[\s\S]{0,160}linkedDisplaySlot\.shift === homeTodaySnapshot\.rosterSlot\.shift/],
];

for (const [label, pattern] of checks) {
  assert.match(source, pattern, label);
  console.log(`PASS: ${label}`);
}

console.log(`PASS: ${checks.length} Home v1.5 trainer/orientee compatibility checks`);
