const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(process.cwd());
const calendarPath = path.join(ROOT, 'app', 'CalendarScreen.tsx');
const personnelPath = path.join(ROOT, 'app', 'PersonnelFileScreen.tsx');
const calendar = fs.readFileSync(calendarPath, 'utf8');
const personnel = fs.readFileSync(personnelPath, 'utf8');
let assertions = 0;

function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
  console.log(`PASS ${assertions}: ${message}`);
}

function count(source, text) {
  return source.split(text).length - 1;
}

function blockHash(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  check(start >= 0 && end > start, `Protected block ${startText.slice(0, 32)}… is present.`);
  return crypto.createHash('sha256').update(source.slice(start, end), 'utf8').digest('hex').toUpperCase();
}

// Calendar data, identity, navigation and trainer contracts.
check(count(calendar, 'useRosterCalendar(') === 1, 'Calendar uses the existing useRosterCalendar hook exactly once.');
check(calendar.includes('const user = session.viewerUser || session.currentUser || route?.params?.user || {};'), 'Calendar preserves Session viewer identity.');
check(calendar.includes('const employeeId = session.viewerEmployeeId || staffDisplayId(user);'), 'Calendar preserves canonical viewer employee ID.');
check(calendar.includes("const isOrientee = roleKey(user?.role) === 'orientee';"), 'Calendar preserves Orientee role detection.');
check(calendar.includes('trainerSelectionDate !== selectedDate'), 'Calendar trainer reads remain explicit-selection gated.');
check(calendar.includes('setTrainerSelectionDate(null)') && calendar.includes('function changeMonth'), 'Changing month still clears trainer selection.');
check(calendar.includes('setTrainerSelectionDate(date);'), 'Selecting a day still opts into trainer resolution.');
check(calendar.includes('orienteeScheduleTrainerCoordinator.peek(input)'), 'Trainer cache-first coordinator remains in use.');
check(calendar.includes('orienteeScheduleTrainerCoordinator.load(input)'), 'Trainer direct coordinator load remains in use.');
check(calendar.includes('shouldCommitOrienteeTrainerResult({'), 'Trainer stale-result protection remains in use.');
check(calendar.includes('goBackOrFallback(navigation, APP_HOME_FALLBACK)'), 'Calendar preserves stack/deep-link back fallback.');
check(!calendar.includes("from 'firebase/firestore'"), 'Calendar redesign introduces no direct Firestore API imports.');
check(!/\b(addDoc|setDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|getDocs|getDoc)\s*\(/.test(calendar), 'Calendar redesign introduces no Firestore read/write sites.');

check(require('./helpers/calendar-premium-contract.cjs')(calendar), 'Calendar lifecycle matches independently recovered baseline with exactly one reviewed diagnostic noun change.');

// Calendar Premium visual architecture.
check(calendar.includes("import { LinearGradient } from 'expo-linear-gradient';"), 'Calendar uses the existing React Native-safe gradient system.');
check(calendar.includes("import AdaptiveGrid from './components/AdaptiveGrid';"), 'Calendar reuses audited AdaptiveGrid instead of new layout infrastructure.');
check(calendar.includes('<CalendarHero'), 'Calendar has a dedicated Schedule Rhythm hero.');
check(calendar.includes('MY SCHEDULE') && calendar.includes('Schedule Calendar'), 'Calendar hero communicates personal schedule identity.');
check(calendar.includes('<CalendarRhythmArt'), 'Calendar hero includes purposeful schedule-rhythm graphics.');
check(calendar.includes('testID="calendar-month-signals"'), 'Calendar month signals have an explicit adaptive-grid surface.');
check(calendar.includes('maxColumns={3}') && calendar.includes('<HeroSignal label="Work days"') && calendar.includes('<HeroSignal label="Off days"') && calendar.includes('<HeroSignal label="Leave"'), 'Calendar uses real Work/Off/Leave monthly signals in a 3-column-capable grid.');
check(calendar.includes('days.forEach((day) =>') && calendar.includes('if (!day.inMonth) return;'), 'Calendar monthly signals derive from already-loaded visible-month data only.');
check(calendar.includes('MONTHLY RHYTHM'), 'Calendar month canvas has the approved premium identity.');
check(calendar.includes('accessibilityLabel="Previous month"') && calendar.includes('accessibilityLabel="Next month"'), 'Calendar month navigation is explicitly accessible.');
check(calendar.includes('accessibilityLabel="Go to today"'), 'Calendar exposes an accessible Today action.');
check(/monthBtn:\s*\{[^}]*width:\s*46[^}]*height:\s*46/.test(calendar), 'Calendar month controls meet the approximately 44pt touch target.');
check(/weekText:\s*\{[^}]*fontSize:\s*11\.5/.test(calendar), 'Calendar weekday labels meet the premium typography floor.');
check(/shiftCode:\s*\{[^}]*fontSize:\s*11\.5/.test(calendar), 'Calendar shift codes are no longer rendered at the old 10pt size.');
check(!/shiftMeta:\s*\{[^}]*fontSize:\s*8\b/.test(calendar), 'Calendar no longer hides Orientee context in 8pt metadata.');
check(calendar.includes('accessibilityState={{ selected }}'), 'Calendar selected day exposes accessibilityState.');
check(calendar.includes('testID="calendar-selected-day-signals"'), 'Selected Day uses an adaptive summary grid.');
check(calendar.includes('<DetailSignal label="Shift"') && calendar.includes('<DetailSignal label="Hours"'), 'Selected Day keeps shift code and hours decision-visible.');
check(calendar.includes("label={context ? 'Area' : 'Source'}"), 'Selected Day keeps roster/area context visible.');
check(/trainerResult\?\.status === 'not_found'[\s\S]*?Preceptor not found[\s\S]*?Preceptor not assigned/.test(calendar), 'Both distinct Preceptor empty states remain human-readable and correctly branched.');
check(!calendar.includes('<AppHeader'), 'Calendar removes the redundant legacy AppHeader and integrates Back into its hero.');

// Personnel File data/service/enforcement presentation contracts.
check(count(personnel, 'loadPersonnelFileForUser(user)') === 1, 'Personnel File calls the existing service exactly once per load cycle.');
check(personnel.includes("const user = session.viewerUser || session.currentUser || route?.params?.user || {};"), 'Personnel File preserves Session viewer identity.');
check(personnel.includes("const unsub = navigation?.addListener?.('focus', load);"), 'Personnel File preserves focus refresh behavior.');
check(personnel.includes("const hasAction = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0;"), 'Personnel File preserves action-needed summary semantics.');
check(personnel.includes("if (filter === 'action') return status === 'expired' || status === 'missing' || status === 'nearly_expired';"), 'Personnel action filter semantics are preserved.');
check(personnel.includes("if (filter === 'expired') return status === 'expired' || status === 'missing';"), 'Personnel expired filter continues to include missing required records.');
check(personnel.includes('personnelStatusLabel(item.status || item.employeeVisibleStatus)'), 'Personnel File preserves canonical employee-visible status labels.');
check(personnel.includes('goBackOrFallback(navigation, APP_HOME_FALLBACK)'), 'Personnel File preserves stack/deep-link back fallback.');
check(!personnel.includes("from 'firebase/firestore'"), 'Personnel redesign introduces no direct Firestore API imports.');
check(!/\b(addDoc|setDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot|getDocs|getDoc)\s*\(/.test(personnel), 'Personnel redesign introduces no Firestore read/write sites.');

const personnelLifecycleHash = blockHash(
  personnel,
  '  useEffect(() => {\n    let mounted = true;',
  '\n  const items = useMemo',
);
const personnelLifecycleContract = require('./fixtures/personnel-lifecycle-v2.contract.json');
check(personnelLifecycleHash === personnelLifecycleContract.lifecycleSha256, 'Personnel lifecycle matches the independently tested v2 error/retry/identity contract.');
require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, personnelLifecycleContract.requiredBehaviorSuite)], {
  cwd: ROOT, stdio: 'inherit', env: { ...process.env, DUTYSYNC_PERSONNEL_LIFECYCLE_CASE: '', DUTYSYNC_PERSONNEL_LIFECYCLE_SOURCE: '' },
});

// Personnel File Premium visual architecture.
check(personnel.includes('COMPLIANCE PASSPORT'), 'Personnel File has the approved Compliance Passport identity.');
check(personnel.includes('<PassportArt'), 'Personnel File includes purposeful credential-passport graphics.');
check(personnel.includes('state={hasAction ? \'action\' : \'healthy\'}'), 'Personnel hero visual state is derived from real summary state.');
check(personnel.includes('state="loading"') && personnel.includes('state="neutral"'), 'Personnel loading/unavailable states avoid false healthy-success presentation.');
check(personnel.includes('heroStatusNeutral'), 'Personnel has a neutral status treatment for loading/unavailable states.');
check(personnel.includes('testID="personnel-status-grid"'), 'Personnel status metrics have an explicit adaptive-grid surface.');
check(personnel.includes('statusGrid:') && personnel.includes("flexDirection: 'row'") && personnel.includes('label="Active"') && personnel.includes('label="Expiring"') && personnel.includes('label="Expired"') && personnel.includes('label="Missing"') && personnel.includes('label="Booked"'), 'Personnel status grid preserves all five production metrics and exposes Missing explicitly.');
check(personnel.includes('value={summary.missingRequired || 0}'), 'Missing metric is sourced from existing summary.missingRequired.');
check(personnel.includes('PRIORITY ATTENTION') && personnel.includes("onPress={() => setFilter('action')}"), 'Personnel action state offers a presentation-only priority review shortcut.');
check(personnel.includes('No expired or missing required items are flagged.'), 'Healthy state explains why the green success treatment is shown.');
check(/filterChip:\s*\{[^}]*minHeight:\s*44/.test(personnel), 'Personnel filter controls meet the approximately 44pt touch target.');
check(personnel.includes('accessibilityState={{ selected: filter === key }}'), 'Personnel selected filters expose accessibilityState.');
check(/statusText:\s*\{[^}]*fontSize:\s*9\.5/.test(personnel), 'Personnel status labels preserve the reviewed compact production typography.');
check(/itemType:\s*\{[^}]*fontSize:\s*9\.5/.test(personnel), 'Personnel record type metadata preserves the reviewed compact production typography.');
check(personnel.includes("'Expiry not on file'"), 'Missing expiry information is expressed in human language.');
check(!personnel.includes('<AppHeader'), 'Personnel File removes the redundant legacy AppHeader and integrates Back into its hero.');
check(!personnel.includes('collection(db') && !personnel.includes('httpsCallable('), 'Personnel graphics add no backend work.');

console.log(`PASS: Calendar + Personnel Premium Pack A smoke (${assertions}/${assertions}).`);
