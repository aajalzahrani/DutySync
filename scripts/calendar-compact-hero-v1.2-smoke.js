const fs = require('fs');
const assert = require('assert');

const calendar = fs.readFileSync('app/CalendarScreen.tsx', 'utf8');
let checks = 0;
function check(condition, message) {
  assert.ok(condition, message);
  checks += 1;
  console.log(`PASS ${checks}: ${message}`);
}

check(calendar.includes('heroStack: { gap: 9 }'), 'Calendar hero uses a compact stacked composition.');
check(calendar.includes('heroBody: { minHeight: 90'), 'Calendar hero body is materially reduced from the Pack A baseline.');
check(calendar.includes('rhythmArt: { flex: 1, height: 88'), 'Schedule rhythm graphic is compacted without removal.');
check(calendar.includes('heroBack: { width: 44, height: 44'), 'Back control preserves the approximately 44pt touch target.');
check(calendar.includes('testID="calendar-month-signals"'), 'Real month signals remain on their protected adaptive grid surface.');

const gradientClose = calendar.indexOf('</LinearGradient>', calendar.indexOf('function CalendarHero'));
const signals = calendar.indexOf('testID="calendar-month-signals"', calendar.indexOf('function CalendarHero'));
check(gradientClose >= 0 && signals > gradientClose, 'Work / Off / Leave signals sit below the navy hero instead of inside it.');

check(calendar.includes("background: '#FFF1EE'") && calendar.includes("background: '#F1F8F3'") && calendar.includes("background: '#F4F1FC'"), 'Signal cards use premium coral, sage, and lavender surface identities.');
check(calendar.includes('heroSignalValue: { color: colors.text'), 'External signal values use readable dark text.');
check(calendar.includes('<HeroSignal label="Work days" value={monthSignals.working}'), 'Work days still use the real monthSignals.working value.');
check(calendar.includes('<HeroSignal label="Off days" value={monthSignals.off}'), 'Off days still use the real monthSignals.off value.');
check(calendar.includes('<HeroSignal label="Leave" value={monthSignals.leave}'), 'Leave still uses the real monthSignals.leave value.');
check(calendar.includes("goBackOrFallback(navigation, APP_HOME_FALLBACK)"), 'Calendar Back contract remains preserved.');
check((calendar.match(/useRosterCalendar\(/g) || []).length === 1, 'Calendar still uses useRosterCalendar exactly once.');
check(!/from ['\"]firebase\/firestore['\"]/.test(calendar), 'Compact hero adds no direct Firestore dependency.');
check(!calendar.includes('getDoc(') && !calendar.includes('getDocs(') && !calendar.includes('onSnapshot('), 'Compact hero adds no Firestore read sites.');
check(calendar.includes('See the month. Understand the day.'), 'Approved Schedule Rhythm identity remains intact.');

console.log(`PASS: Calendar Compact Hero v1.2 smoke (${checks}/${checks}).`);
