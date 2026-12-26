const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const homePath = path.join(root, 'app', 'HomeScreen.tsx');
const visualsPath = path.join(root, 'app', 'home', 'HomePremiumVisuals.tsx');
const home = fs.readFileSync(homePath, 'utf8');
const visuals = fs.readFileSync(visualsPath, 'utf8');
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



// Protect the audited data/lifecycle section. This section contains Home's
// Firestore loaders, cache policy, focus/AppState refresh behavior, roster link,
// orientee/trainer resolution, owner control status, request reads and education reads.
const contractStart = home.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS');
const renderStart = home.indexOf('  return (\n    <SafeAreaView', contractStart);
check(contractStart >= 0 && renderStart > contractStart, 'audited Home data/lifecycle contract section is present');
check(require('./helpers/home-current-contract.cjs')(home), 'Reviewed current Home lifecycle is frozen and all actual loader behavior tests pass');

match(
  home,
  /import \{ collection, doc, getDoc, getDocs, limit, orderBy, query, where \} from 'firebase\/firestore';/,
  'Home Firestore API surface is unchanged',
);
check(!/firebase\//.test(visuals), 'premium graphics add no Firebase dependency or read path');
check(!/<Image\b|ImageBackground\b|require\s*\(/.test(visuals), 'premium graphics use React Native-safe primitives without heavy image assets');

match(home, /<TodayShiftCard[\s\S]*?onAlerts=\{\(\) => navigation\.navigate\('Alerts', \{ user \}\)\}/, 'current compact hero preserves Alerts navigation after the reviewed header removal');
match(home, /accessibilityLabel=\{unreadCount > 0 \? `Open alerts, \$\{unreadCount\} unread` : 'Open alerts'\}/, 'Alerts control has an explicit accessibility label');

const todayIndex = home.indexOf('<TodayShiftCard');
const educationIndex = home.indexOf('<EducationalHomeCard', todayIndex);
const shiftGridIndex = home.indexOf('testID="home-shift-grid"', educationIndex);
check(todayIndex >= 0 && educationIndex > todayIndex && shiftGridIndex > educationIndex, 'Education is full-width directly in the primary Home flow after the hero and before shift cards');

const actionGridStart = home.indexOf('testID="home-action-grid"');
const actionGridEnd = home.indexOf('</AdaptiveGrid>', actionGridStart);
check(actionGridStart >= 0 && actionGridEnd > actionGridStart, 'Home action grid remains present');
check(!home.slice(actionGridStart, actionGridEnd).includes('<EducationalHomeCard'), 'Education is no longer compressed inside the action grid');

match(home, /<HomeShiftRhythmGraphic[\s\S]*?startTime=\{item\?\.startTime\}[\s\S]*?endTime=\{item\?\.endTime\}/, 'hero rhythm graphic uses the real roster start/end times');
match(home, /item\?\.shiftCode\?\.trim\(\) \|\| 'OFF'/, 'hero retains its real roster shift fallback alongside event overrides');
match(home, /item\?\.rosterSource \|\|/, 'hero schedule source remains visible alongside canonical event source');
match(home, /Preceptor: \$\{orienteeTrainer\.name\}/, 'Orientee preceptor identity remains in the hero');
match(home, /Orientees: \$\{trainerNames\.map/, 'employee orientee identities remain in the hero');

match(home, /<HomeEducationLearningGraphic \/>/, 'Education uses the approved premium medical-learning illustration');
match(home, /minHeight: 44, borderRadius: 15,[\s\S]*backgroundColor: colors\.navy/, 'Education primary action keeps an approximately 44pt touch target');
match(home, /accessibilityLabel="Open Education learning hub"/, 'Education primary action has an accessibility label');
match(fs.readFileSync(path.join(root, 'app/EducatorHubScreen.tsx'), 'utf8'), /accessibilityLabel=\{viewAsPreview \? 'Education Activities\. View learning activities\.' : 'Education Activities\. Plan, publish and run learning activities\.'\}/, 'Authorized Hub management action has an explicit accessibility label in both preview and operational modes');

const requiredRoutes = [
  "navigation.navigate('Dashboard', { user, actingSupervisor: true })",
  "navigation.navigate('SwapApprovals', { user })",
  "navigation.navigate('PersonnelFile', { user })",
  "navigation.navigate('Calendar', { user })",
  "navigation.navigate('LoadStats', {",
  "navigation.navigate('RespiratoryEquipment', { user })",
  "navigation.navigate('EducationalActivities', {",
  "navigation.navigate('EducationalActivityManagement', { user })",
  "navigation.navigate('RequestsTab', { user })",
  "navigation.navigate('Alerts', { user })",
];
for (const route of requiredRoutes) {
  if(route === "navigation.navigate('EducationalActivityManagement', { user })") {
    const hub=fs.readFileSync(path.join(root,'app/EducatorHubScreen.tsx'),'utf8');
    check(home.includes("navigation.navigate('EducatorHub', { user })")
      && home.includes('canUseEducatorHubFromHomeContext')
      && hub.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })"), 'Education management journey remains available through the authorized Hub destination');
    continue;
  }
  check(home.includes(route), `existing Home route preserved: ${route.replace(/navigation\.navigate\(|\)$/g, '')}`);
}

match(home, /const homeRosterOrienteeMode = isOrientee \|\| !!homeTodayShift\?\.isOrientee;/, 'runtime orientee-duty mode uses the effective current-slot roster');
match(home, /const actingSupervisorAccess = useActingSupervisorAccess\(/, 'Acting Supervisor Home access remains wired');
match(home, /\{!showcase && \([\s\S]*?testID="home-action-grid"[\s\S]*?\{!isOrientee && personnelFileCardEnabled && \(/, 'Personnel File remains inside production-only grid and excluded for Orientee contexts');
match(home, /showLoadStatsCard && \(/, 'role-gated Load Stats entry remains conditional');

check(!home.includes('firestore.rules') && !visuals.includes('firestore.rules'), 'phase 1 source does not reference or modify firestore.rules');
check(!home.includes('OperationsDashboardScreen') && !visuals.includes('OperationsDashboardScreen'), 'Home premium visual layer does not couple to Dashboard implementation');

match(visuals, /function HomeShiftRhythmGraphic/, 'approved shift-rhythm illustration component exists');
match(visuals, /hospitalScene/, 'hero includes a healthcare/hospital silhouette motif');
match(visuals, /function HomeEducationLearningGraphic/, 'approved Education illustration component exists');
match(visuals, /lungLobeLeft[\s\S]*lungLobeRight/, 'Education illustration includes the paired lung abstraction');
match(visuals, /monitorScreen[\s\S]*pulse-outline/, 'Education illustration includes a ventilator/monitor pulse abstraction');

console.log(`\nHome Premium Phase 1 smoke passed: ${passed}/${passed}.`);
