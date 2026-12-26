const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const gate = require('./firebase-production-release-gate');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const home = read('app/HomeScreen.tsx');
const entry = read('app/excellence/OwnerExcellenceEntry.tsx');
const card = read('app/excellence/ExcellenceHomeCard.tsx');
let passed = 0;

function pass(label) { passed += 1; console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`); }
function check(value, label) { assert.ok(value, label); pass(label); }
function match(source, regex, label) { assert.match(source, regex, label); pass(label); }
function sha256(value) { return crypto.createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase(); }

const normalizedHome = home.replace(/\r\n/g, '\n');
const contractStart = normalizedHome.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS');
const renderStart = normalizedHome.indexOf('  return (\n    <SafeAreaView', contractStart);
check(contractStart >= 0 && renderStart > contractStart, 'Home audited lifecycle block is present');
assert.equal(
  normalizedHome,
  execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:app/HomeScreen.tsx']).toString('utf8'),
  'paired-card work must preserve the active B138 Home source',
);
pass('paired-card work preserves the Home data/lifecycle contract byte-for-byte');

match(home, /<TodayShiftCard[\s\S]*?<AdaptiveGrid\s+minItemWidth=\{164\}\s+maxColumns=\{2\}\s+gap=\{10\}[\s\S]*?testID="home-engagement-grid"/, 'Education and RCA use the production AdaptiveGrid immediately after Today Shift');
const gridStart = home.indexOf('testID="home-engagement-grid"');
const educationIndex = home.indexOf('<EducationalHomeCard', gridStart);
const rcaIndex = home.indexOf('<OwnerExcellenceEntry', gridStart);
const gridEnd = home.indexOf('</AdaptiveGrid>', gridStart);
check(gridStart >= 0 && educationIndex > gridStart && rcaIndex > educationIndex && gridEnd > rcaIndex, 'Education is first and RCA Challenges is second in the same engagement grid');
match(home, /paired=\{\([\s\S]*?showcaseFeatures\?\.education === true[\s\S]*?isOwner && !showcase && !session\.isViewAsActive[\s\S]*?showcaseFeatures\?\.rcaChallenges === true[\s\S]*?\)\}/, 'Education uses the paired layout only when RCA Challenges is truly visible');
match(home, /homeCardVariant=\{\(!showcase \|\| showcaseFeatures\?\.education === true\) \? 'paired' : 'default'\}/, 'RCA Challenges uses the paired Home layout only when Education is also visible');
match(home, /isOwner && !showcase && !session\.isViewAsActive && session\.verificationStatus === 'verified'/, 'RCA Challenges preserves real verified Owner Home access');
match(home, /showcase && showcaseFeatures\?\.rcaChallenges === true/, 'RCA Challenges can join the paired grid in Executive Showcase');
const engagementGrid = home.slice(gridStart, gridEnd + '</AdaptiveGrid>'.length);
check(!/!showcase && session\.isViewAsActive && isViewAsEmployeePreview\(\)/.test(engagementGrid), 'employee View As never elevates RCA Challenges Home visibility');
check(!/session\.isViewAsActive && isViewAsEmployeePreview\(\)/.test(engagementGrid), 'RCA paired-card layout cannot be activated by View As');

match(home, /educationCardShell: \{ minHeight: 174, borderRadius: 25/, 'Education full-width base design remains intact for non-Owner sessions');
match(home, /educationCardShellPaired: \{ minHeight: 232, marginBottom: 12, borderRadius: 23 \}/, 'Education has a dedicated paired size without replacing its base design');
match(home, /educationCardShellPairedLargeText: \{ minHeight: 246 \}/, 'Education paired card grows vertically for larger text');
match(home, /educationGraphicWrapPaired:[^\n]*opacity: 0\.18[^\n]*scale: 0\.72/, 'Education retains its current learning graphic as a subtle paired-card accent');
match(home, /educationCardPrimaryAction: \{ flex: 1, minHeight: 44/, 'Education action preserves the 44pt touch target');
match(home, /\['#FFF8F4', '#FFF0EE', '#F8EEFF'\][\s\S]*?\['#FCFBFF', '#F1F2FF', '#EAF6FC'\]/, 'Education keeps the exact current urgent and normal gradients');

match(entry, /homeCardVariant\?: 'default' \| 'paired'/, 'Owner RCA entry supports a Home-only paired presentation');
match(card, /variant\?: 'default' \| 'paired'/, 'RCA Home card has a dedicated paired variant');
match(card, /shellPaired: \{ minHeight: 232, marginTop: 0, marginBottom: 12, borderRadius: 23/, 'RCA paired card matches Education vertical sizing');
match(card, /shellPairedLargeText: \{ minHeight: 246 \}/, 'RCA paired card grows vertically for larger text');
match(card, /graphicWrapPaired:[^\n]*opacity: 0\.38[^\n]*scale: 0\.78/, 'RCA keeps the current trophy graphic in the paired layout');
match(card, /colors=\{\['#071C38', '#0B2A52', '#112F58'\]\}/, 'RCA keeps the exact current gradient');
const educationSlice = home.slice(home.indexOf('function EducationalHomeCard'), home.indexOf('function inferHomeLoadGroup'));
check(!/adjustsFontSizeToFit|minimumFontScale/.test(educationSlice + card), 'paired cards never force-shrink system text');
check(!/DeviceInfo|deviceName|iPhone\s*\d|Pixel\s*\d|Galaxy\s*S\d/i.test(home + card), 'paired cards do not branch on phone model names');

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function pairedColumns(viewportWidth, fontScale) {
  const containerWidth = viewportWidth - 36;
  const gap = 10;
  const minItemWidth = 164;
  const scale = clamp(fontScale, 1, 1.3);
  const readable = minItemWidth * (1 + ((scale - 1) * 0.65));
  return clamp(Math.floor((containerWidth + gap) / (readable + gap)) || 1, 1, 2);
}
assert.equal(pairedColumns(375, 1), 2); pass('375px iPhone-width Home uses two columns at default text');
assert.equal(pairedColumns(390, 1), 2); pass('390px iPhone-width Home uses two columns at default text');
assert.equal(pairedColumns(414, 1.15), 2); pass('414px Home can retain two columns at moderately larger text');
assert.equal(pairedColumns(360, 1), 1); pass('360px narrow Home falls back to one readable column');
assert.equal(pairedColumns(390, 1.15), 1); pass('390px Home falls back to one column when text grows');
assert.equal(pairedColumns(430, 1.3), 1); pass('very large accessibility text falls back to one column even on a wide phone');


const responsiveSmoke = read('scripts/cross-device-responsive-layout-smoke.ts');
const personnelLookup = read('app/StaffPersonnelFileLookupScreen.tsx');
check(personnelLookup.includes('<AdaptiveGrid minItemWidth={100}'), 'current Personnel Control Center uses the reviewed 100px primary adaptive grid');
check(responsiveSmoke.includes("'app/StaffPersonnelFileLookupScreen.tsx': ['<AdaptiveGrid minItemWidth={100}']"), 'cross-device smoke is aligned to the current Personnel adaptive-grid contract');
check(!responsiveSmoke.includes("'app/StaffPersonnelFileLookupScreen.tsx': ['<AdaptiveGrid minItemWidth={92}']"), 'stale 92px Personnel responsive assertion is removed');

const surface = gate.computeQuerySurface();
assert.equal(surface.files['app/HomeScreen.tsx'], '4D34B1E2045670DC48C3862E1F2640F875D7C324CE10144FC26C23109094D22F');
pass('Home Firestore query fingerprint is unchanged by the layout work');
check(!surface.files['app/excellence/ExcellenceHomeCard.tsx'] && !surface.files['app/excellence/OwnerExcellenceEntry.tsx'], 'paired RCA Home presentation adds no query-bearing client surface');

console.log(`\nHome Education + RCA paired cards smoke: ${passed} PASS, 0 FAIL`);
