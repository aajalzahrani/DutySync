const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');
const visuals = fs.readFileSync(path.join(root, 'app', 'home', 'HomePremiumVisuals.tsx'), 'utf8');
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

check(!home.includes('<HomePremiumTopBar'), 'redundant Home brand header is removed');
check(!home.includes('function HomePremiumTopBar'), 'removed header implementation does not linger');
match(home, /<TodayShiftCard[\s\S]*?unreadCount=\{unreadCount\}[\s\S]*?onAlerts=\{\(\) => navigation\.navigate\('Alerts', \{ user \}\)\}/, 'Alerts navigation is preserved inside the hero after header removal');
match(home, /heroAlertButton: \{ width: 44, height: 44/, 'hero Alerts control preserves an approximately 44pt touch target');
match(home, /accessibilityLabel=\{unreadCount > 0 \? `Open alerts, \$\{unreadCount\} unread` : 'Open alerts'\}/, 'hero Alerts control retains explicit accessibility text');

match(home, /ownerControlCard: \{ minHeight: 72,[^\n]*paddingHorizontal: 12, paddingVertical: 10/, 'Owner Control is converted to a compact premium ribbon');
match(home, /ownerControlSub\} numberOfLines=\{1\}/, 'Owner Control supporting copy stays compact without changing its value');

match(home, /heroCard: \{ borderRadius: 28, padding: 15, marginBottom: 12/, 'hero shell is vertically compacted');
match(home, /heroCode: \{[^\n]*fontSize: 44, lineHeight: 47/, 'hero shift code keeps strong hierarchy at reduced height');
match(home, /heroMainRow: \{[^\n]*marginTop: 8/, 'hero internal dead space is reduced');
match(home, /heroChipCoral: \{ minHeight: 30/, 'hero chips are compacted without becoming micro text');
match(home, /heroFooterMeta: \{ marginTop: 8/, 'hero footer is pulled closer to primary content');
match(visuals, /shiftGraphic: \{[\s\S]*?minHeight: 108/, 'day-night shift illustration is compacted');
match(visuals, /hospitalScene: \{[\s\S]*?height: 36/, 'hospital silhouette remains present at reduced height');

match(home, /educationCardShell: \{ minHeight: 174/, 'Education remains full width with tighter vertical density');
match(home, /educationCardBody: \{ minHeight: 120/, 'Education body is compacted');
match(visuals, /educationGraphic: \{[\s\S]*?width: 132,[\s\S]*?height: 108/, 'Education lung-monitor graphic is retained at a tighter scale');
match(home, /educationCardPrimaryAction: \{ flex: 1, minHeight: 44/, 'Education primary action keeps a 44pt target');

match(home, /instrumentCard: \{ width: '100%', minHeight: 154,[^\n]*padding: 10/, 'three-column instruments preserve touch depth while gaining content width');
match(home, /instrumentIcon: \{ width: 30, height: 30/, 'instrument icons are tightened for narrow three-column cards');
match(home, /title === 'Equipment'[\s\S]*?numberOfLines=\{title === 'Equipment' \? 1 : 2\}[\s\S]*?minimumFontScale=\{0\.92\}/, 'Equipment title has a protected single-line fit strategy');
match(home, /instrumentTitleSingle: \{ fontSize: 12, lineHeight: 15/, 'Equipment title typography stays at the readability floor');
match(home, /\{!showcase && \([\s\S]*?testID="home-action-grid"/, 'Showcase keeps the production action grid hidden');
match(home, /\{!isOrientee && personnelFileCardEnabled && \(/, 'Personnel File render guard remains explicit for Orientee sessions inside the production-only grid');

match(home, /requestRow: \{ minHeight: 66/, 'Recent Request rows are compacted');
match(home, /requestIcon: \{ width: 38, height: 38/, 'Recent Request icon treatment is compacted consistently');
match(home, /requestStatusPill: \{ maxWidth: 108, minHeight: 28/, 'request status pill density is improved');

check(!home.includes('5 Shifts'), 'no unsupported schedule count is introduced');
check(!home.includes('Balanced'), 'no synthetic Load Stats balance metric is introduced');
check(!home.includes('All checked'), 'no synthetic equipment health metric is introduced');
check(!home.includes('Flu vaccination due'), 'no concept-only alert content is introduced');
check(!/from ['"]firebase\//.test(visuals) && !/getDoc|onSnapshot|collection\(/.test(visuals), 'visual graphics still add no Firebase reads or listeners');
check(!/<Image\b|ImageBackground\b|require\s*\(/.test(visuals), 'visual graphics still use React Native-safe primitives only');
check(!home.includes('firestore.rules') && !visuals.includes('firestore.rules'), 'forbidden firestore.rules is not referenced');

const heroIndex = home.indexOf('<TodayShiftCard');
const educationIndex = home.indexOf('<EducationalHomeCard', heroIndex);
const gridIndex = home.indexOf('testID="home-shift-grid"', educationIndex);
check(heroIndex >= 0 && educationIndex > heroIndex && gridIndex > educationIndex, 'approved hierarchy remains Hero then Education then adaptive instruments');

console.log(`\nHome Premium Micro Polish v1.2 smoke passed: ${passed}/${passed}.`);
