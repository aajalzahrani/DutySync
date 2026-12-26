const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');

const checks = [
  ['Home derives orientee mode from role OR the resolved Home calendar duty', /const homeRosterOrienteeMode = isOrientee \|\| !!homeTodayShift\?\.isOrientee;/],
  ['employee with orientee duty enters reverse trainer resolver', /isOrientee: homeRosterOrienteeMode/],
  ['orientee-duty request key is distinct from normal staff', /homeRosterOrienteeMode \? 'orientee-duty' : 'staff'/],
  ['manual assignment lookup runs for orientee duty', /homeRosterOrienteeMode && preliminary\.displayShift && preliminary\.orienteeEntry/],
  ['resolved trainer primes orientee schedule cache for orientee duty', /homeRosterOrienteeMode && resolved\.displayShift && resolved\.trainer/],
  ['loading state covers runtime orientee duty', /homeRosterOrienteeMode && loadingHomeRosterLink/],
  ['permanent Employee role check is preserved separately', /const isOrientee = currentRole === 'orientee';/],
  ['Personnel File still keys off permanent orientee role only', /async function loadPersonnelFileCard\(\) \{\s*if \(isOrientee\)/s],
];

for (const [label, pattern] of checks) {
  assert.match(source, pattern, label);
  console.log(`PASS: ${label}`);
}

console.log(`PASS: ${checks.length} employee-orientee Home trainer checks`);
