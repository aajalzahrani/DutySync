const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');
let passed = 0;
function pass(label) { passed += 1; console.log(`PASS: ${label}`); }
function check(condition, label) { assert.ok(condition, label); pass(label); }
function match(source, pattern, label) { assert.match(source, pattern, label); pass(label); }
function sha256(value) { return crypto.createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase(); }

const contractStart = home.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS');
const renderStart = home.indexOf('  return (\n    <SafeAreaView', contractStart);
check(contractStart >= 0 && renderStart > contractStart, 'audited Home data/lifecycle section is present');
assert.equal(sha256(home.slice(contractStart, renderStart)), '5100AD8979C098C08C3BBF38EAD47852E02DB4D02CC2407D6A03CCE3373FBC50');
pass('Home data/lifecycle contract remains byte-for-byte preserved');

match(home, /title="Load Stats"[\s\S]*?value="Working Hours"[\s\S]*?graphic="load"/, 'Load Stats card shows the approved Working Hours value');
check((home.match(/value="Working Hours"/g) || []).length === 1, 'Working Hours value is introduced only once on Home');
check(!/value=\{loadStatsContext[\s\S]*?loadStatsContext\.shift === 'NIGHT'/.test(home), 'CC Day/Night group is no longer used as the visible Load Stats card value');

match(home, /showLoadStatsCard && \(/, 'Load Stats keeps its existing role gate');
match(home, /subtitle=\{loadStatsContext\?\.isTransferred \? 'Transferred area' : 'Record shift load'\}/, 'Load Stats keeps its real transfer-state subtitle');
match(home, /navigation\.navigate\('LoadStats', \{[\s\S]*?group: loadStatsContext\?\.group,[\s\S]*?initialGroup: loadStatsContext\?\.group,[\s\S]*?rosterUploadId: loadStatsContext\?\.rosterUploadId,[\s\S]*?date: loadStatsContext\?\.date,[\s\S]*?shift: loadStatsContext\?\.shift/, 'Load Stats navigation keeps group, roster upload, date and shift context');
match(home, /displayLabel: loadStatsContext \? `\$\{String\(loadStatsContext\.group \|\| ''\)\.toUpperCase\(\)\} \$\{loadStatsContext\.shift === 'NIGHT' \? 'Night' : 'Day'\} Shift` : ''/, 'downstream Load Stats displayLabel still uses the real group and shift');

check(!home.includes('5 Shifts'), 'no unsupported schedule metric is introduced');
check(!home.includes('Balanced'), 'no synthetic Load Stats balance metric is introduced');
check(!home.includes('All checked'), 'no synthetic equipment health metric is introduced');
check(!home.includes('Flu vaccination due'), 'no concept-only alert is introduced');
check(!home.includes('firestore.rules'), 'forbidden firestore.rules is not referenced by Home');

console.log(`\nHome Load Stats Working Hours v1.3 smoke passed: ${passed}/${passed}.`);
