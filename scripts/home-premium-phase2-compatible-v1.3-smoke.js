const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');
const visuals = fs.readFileSync(path.join(root, 'app', 'home', 'HomePremiumVisuals.tsx'), 'utf8');
let passed = 0;

function pass(label) {
  passed += 1;
  console.log(`PASS: ${label}`);
}

function check(condition, label) {
  assert.ok(condition, label);
  pass(label);
}

function match(source, pattern, label) {
  assert.match(source, pattern, label);
  pass(label);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase();
}

// Phase 2 is still presentation-only. Protect the same audited Home data/lifecycle
// block used by Phase 1 so Firestore reads, cache behavior, focus/AppState refresh,
// roster linking, trainer/orientee resolution and education/request loaders do not drift.
const contractStart = home.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS');
const renderStart = home.indexOf('  return (\n    <SafeAreaView', contractStart);
check(contractStart >= 0 && renderStart > contractStart, 'audited Home data/lifecycle section is present');
assert.equal(
  sha256(home.slice(contractStart, renderStart)),
  '6750F09CAB591DEDC304D85EBE5D8D08BFA1A58B8635FDC3A346CA5B4BDE05C4',
  'Home data/lifecycle contract changed during Phase 2',
);
pass('Home data/lifecycle contract remains byte-for-byte preserved');

match(home, /<AdaptiveGrid minItemWidth=\{104\} maxColumns=\{3\} gap=\{10\}[\s\S]*?testID="home-shift-grid"/, 'primary Home instruments support adaptive three-column layout');
match(home, /<AdaptiveGrid minItemWidth=\{104\} maxColumns=\{3\} gap=\{10\}[\s\S]*?testID="home-action-grid"/, 'secondary Home instruments support adaptive three-column layout');
match(home, /<MiniShiftCard title="Next Duty"[\s\S]*?graphic="next"/, 'Next Duty keeps roster data and gains a dedicated mini graphic');
match(home, /<MiniShiftCard title="Off \/ Leave"[\s\S]*?graphic="off"/, 'Off / Leave keeps the nearest off-or-leave roster contract and gains a dedicated mini graphic');
match(home, /title="Schedule"[\s\S]*?value="Calendar"[\s\S]*?graphic="schedule"[\s\S]*?navigation\.navigate\('Calendar', \{ user \}\)/, 'Schedule tile preserves Calendar navigation without fake shift counts');
match(home, /title="Personnel File"[\s\S]*?graphic="personnel"/, 'Personnel File uses the premium instrument treatment');
match(home, /title="Load Stats"[\s\S]*?graphic="load"[\s\S]*?navigation\.navigate\('LoadStats', \{/, 'Load Stats keeps its existing route and context payload');
match(home, /title="Equipment"[\s\S]*?graphic="equipment"[\s\S]*?navigation\.navigate\('RespiratoryEquipment', \{ user \}\)/, 'Equipment keeps Respiratory Equipment navigation');

check(!home.includes('5 Shifts'), 'Home does not invent an unsupported schedule-count metric');
check(!home.includes('All checked'), 'Home does not invent unsupported equipment health state');
check(!home.includes('Flu vaccination due'), 'Alerts do not use concept-only fake alert content');
check(!home.includes('Balanced'), 'Load Stats does not invent a synthetic balance metric');

match(home, /title="Load Stats"[\s\S]*?value="Working Hours"[\s\S]*?subtitle=\{loadStatsContext\?\.isTransferred \? 'Transferred area' : 'Record shift load'\}/, 'Load Stats uses approved Working Hours display label while preserving real transfer context');
match(home, /navigation\.navigate\('LoadStats', \{[\s\S]*?group: loadStatsContext\?\.group,[\s\S]*?rosterUploadId: loadStatsContext\?\.rosterUploadId,[\s\S]*?shift: loadStatsContext\?\.shift,[\s\S]*?displayLabel: loadStatsContext \? `\$\{String\(loadStatsContext\.group \|\| ''\)\.toUpperCase\(\)\} \$\{loadStatsContext\.shift === 'NIGHT' \? 'Night' : 'Day'\} Shift` : ''/, 'Load Stats route keeps real group, roster, shift and downstream display context');
match(home, /\{!isOrientee && personnelFileCardEnabled && \(/, 'Personnel File remains excluded for Orientee contexts inside the production-only action grid');
match(home, /showLoadStatsCard && \(/, 'Load Stats remains role-gated by the existing contract');
match(home, /\{!showcase && \([\s\S]*?<AdaptiveGrid[\s\S]*?testID="home-action-grid"/, 'production-only action instruments remain hidden in Showcase');

match(home, /function HomeInstrumentTile[\s\S]*?accessibilityRole="button"[\s\S]*?accessibilityLabel=\{`\$\{title\}\. \$\{value\}\. \$\{subtitle\}`\}/, 'interactive instrument cards expose readable accessibility labels');
match(home, /instrumentCard: \{ width: '100%', minHeight: 154/, 'instrument cards provide a large touch surface');
match(home, /instrumentTitle: \{[\s\S]*?fontSize: 13/, 'instrument titles remain readable');
match(home, /instrumentValue: \{[\s\S]*?fontSize: 18/, 'instrument primary values have strong hierarchy');
match(home, /instrumentSub: \{[\s\S]*?fontSize: 11\.5/, 'instrument secondary text respects the typography floor');
check(!/instrumentCard: \{[^\n]*\.\.\.shadow/.test(home), 'compact three-column instruments avoid Android elevation walls');

match(home, /<HomeSectionHeader[\s\S]*?title="Alerts"[\s\S]*?navigation\.navigate\('Alerts', \{ user \}\)/, 'Alerts section preserves View All navigation');
match(home, /accessibilityLabel=\{`Open alerts\. \$\{unreadCount\} unread alert/, 'Alerts attention row has explicit unread-count accessibility text');
match(home, /<Text style=\{s\.attentionSub\}>\{unreadCount\} unread alert/, 'Alerts content is driven by the real notification unread count');
match(home, /homeSectionAction: \{ minHeight: 44/, 'section View All actions keep an approximately 44pt touch target');

match(home, /<HomeSectionHeader[\s\S]*?title="Recent Requests"[\s\S]*?navigation\.navigate\('RequestsTab', \{ user \}\)/, 'Recent Requests preserves RequestsTab navigation');
match(home, /recentRequests\.map\(\(item, index\) => \([\s\S]*?<RequestRow key=\{item\.id\} item=\{item\}/, 'Recent Requests remains driven by the existing request result set');
match(home, /const period = \[item\.from, item\.to\]\.filter\(Boolean\)\.join/, 'request rows preserve real request date-period content');
match(home, /function RequestStatusPill[\s\S]*?approved[\s\S]*?rejected[\s\S]*?sent/, 'request statuses retain distinct semantic presentations');
match(home, /requestStatusText: \{ fontSize: 11\.5/, 'request status text respects the typography floor');

match(visuals, /export function HomeInstrumentGraphic/, 'shared premium mini-graphic component exists');
for (const kind of ['next', 'off', 'schedule', 'personnel', 'load']) {
  check(visuals.includes(`kind === '${kind}'`), `premium mini graphic exists for ${kind}`);
}
check(visuals.includes('deviceBody') && visuals.includes('pulse-outline'), 'equipment mini graphic uses a monitor/pulse abstraction');
check(!/from ['"]firebase\//.test(visuals) && !/getDoc|onSnapshot|collection\(/.test(visuals), 'graphics add no Firebase reads or listeners');
check(!/<Image\b|ImageBackground\b|require\s*\(/.test(visuals), 'graphics use React Native-safe primitives without heavy image assets');
check(!home.includes('firestore.rules') && !visuals.includes('firestore.rules'), 'Phase 2 source does not reference the forbidden firestore.rules');
check(!home.includes('OperationsDashboardScreen') && !visuals.includes('OperationsDashboardScreen'), 'Home remains visually related but implementation-independent from Dashboard');

// The approved Phase 1 hero and full-width Education identity must survive Phase 2.
match(home, /<HomeShiftRhythmGraphic[\s\S]*?startTime=\{item\?\.startTime\}[\s\S]*?endTime=\{item\?\.endTime\}/, 'approved shift rhythm hero remains intact');
match(home, /<HomeEducationLearningGraphic \/>/, 'approved Education medical-learning illustration remains intact');
const heroIndex = home.indexOf('<TodayShiftCard');
const educationIndex = home.indexOf('<EducationalHomeCard', heroIndex);
const gridIndex = home.indexOf('testID="home-shift-grid"', educationIndex);
check(heroIndex >= 0 && educationIndex > heroIndex && gridIndex > educationIndex, 'Home hierarchy remains Hero then full-width Education then compact instruments');

console.log(`\nHome Premium Phase 2 compatible regression smoke passed: ${passed}/${passed}.`);
