const assert = require('assert');
const fs = require('fs');
function read(path) { return fs.readFileSync(path, 'utf8'); }
function check(name, fn) { fn(); console.log(`PASS: ${name}`); }
const home = read('app/HomeScreen.tsx');
const visuals = read('app/home/HomePremiumVisuals.tsx');

check('Personnel action-needed contract includes expired records', () => {
  assert(home.includes('Number(summary.expired || 0) > 0'));
});
check('Personnel action-needed contract preserves missing/blocking conditions', () => {
  assert(home.includes('Number(summary.missingRequired || 0) > 0'));
  assert(home.includes('Number(summary.actionNeeded || 0) > 0'));
  assert(home.includes('Number(summary.blockingIssues || 0) > 0'));
});
check('Personnel action-needed semantic tone remains coral', () => {
  assert(home.includes("tone={actionNeeded ? 'coral' : 'lavender'}"));
});
check('Personnel graphic status distinguishes warning, neutral and healthy states', () => {
  assert(home.includes("graphicStatus={loading || !file ? 'neutral' : actionNeeded ? 'warning' : 'ok'}"));
});
check('Home instrument forwards graphic status without changing route behavior', () => {
  assert(home.includes("graphicStatus?: 'ok' | 'warning' | 'neutral';"));
  assert(home.includes('<HomeInstrumentGraphic kind={graphic} tone={tone} status={graphicStatus} />'));
});
check('Personnel warning uses a warning symbol and coral badge', () => {
  assert(visuals.includes("status === 'warning' && { backgroundColor: '#D87362', borderColor: '#FFF4F0' }"));
  assert(visuals.includes("status === 'warning' ? 'warning'"));
});
check('Personnel pending/loading state is neutral, not a false green success', () => {
  assert(visuals.includes("status === 'neutral' && { backgroundColor: '#8A96A8', borderColor: '#F7F5FF' }"));
  assert(visuals.includes("status === 'neutral' ? 'ellipsis-horizontal'"));
});
check('Personnel healthy state retains the green check', () => {
  assert(visuals.includes(": 'checkmark'}"));
  assert(visuals.includes("backgroundColor: '#4D8B60'"));
});
check('Equipment green device check is unchanged', () => {
  assert(visuals.includes('style={styles.deviceCheck}'));
  assert(visuals.includes('<Ionicons name="checkmark" size={11} color="#FFFFFF" />'));
});
console.log('PASS: 9 Home personnel status visual checks');
