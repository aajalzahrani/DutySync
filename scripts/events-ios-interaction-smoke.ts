import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const details = fs.readFileSync(path.join(ROOT, 'app/events/components/EventDetailsModal.tsx'), 'utf8');
const filters = fs.readFileSync(path.join(ROOT, 'app/events/components/EventsFilterModal.tsx'), 'utf8');
const events = fs.readFileSync(path.join(ROOT, 'app/EventsScreen.tsx'), 'utf8');

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('Event details constrains the modal and gives the ScrollView the remaining height', () => {
  assert.match(details, /sheet:\s*\{\s*height:\s*'92%'/);
  assert.match(details, /scroll:\s*\{\s*flex:\s*1,\s*minHeight:\s*0\s*\}/);
  assert.match(details, /style=\{styles\.scroll\}/);
});

test('Event action footer cannot shrink behind the iOS ScrollView', () => {
  assert.match(details, /actions:\s*\{\s*flexShrink:\s*0/);
  assert.match(details, /confirmation:\s*\{\s*flexShrink:\s*0/);
});

test('Approve, reject, and cancel expose stable native automation controls', () => {
  assert.match(details, /testID="event-action-approve"/);
  assert.match(details, /testID="event-action-reject"/);
  assert.match(details, /testID="event-action-cancel"/);
  assert.match(details, /testID=\{`event-action-confirm-\$\{pendingAction\}`\}/);
});

test('Event decisions confirm inside the visible sheet instead of opening a second native modal', () => {
  assert.match(details, /setPendingAction\('approve'\)/);
  assert.match(details, /setPendingAction\('reject'\)/);
  assert.match(details, /setPendingAction\('cancel'\)/);
  assert.match(details, /function confirmPendingAction\(\)/);
  assert.match(events, /onApprove=\{\(item\) => void performDecision\(item, 'approve'\)\}/);
  assert.match(events, /onReject=\{\(item\) => void performDecision\(item, 'reject'\)\}/);
  assert.match(events, /onCancel=\{\(item\) => void performDecision\(item, 'cancel'\)\}/);
  const decisionStart = events.indexOf('async function performDecision');
  const decisionEnd = events.indexOf('function handleCreatedEvent', decisionStart);
  assert.ok(decisionStart >= 0 && decisionEnd > decisionStart);
  const decisionHandler = events.slice(decisionStart, decisionEnd);
  assert.doesNotMatch(decisionHandler, /Alert\.alert/);
  assert.doesNotMatch(events, /function requestDecision/);
});

test('Event decision guard starts with the operation and always releases after success or failure', () => {
  const decisionStart = events.indexOf('async function performDecision');
  const decisionEnd = events.indexOf('function handleCreatedEvent', decisionStart);
  const decisionHandler = events.slice(decisionStart, decisionEnd);
  assert.match(decisionHandler, /const actionGuard = actionGuardRef\.current;\s*if \(!actionGuard\.acquire\(item\.id\)\) return;/);
  assert.match(decisionHandler, /setActionInProgress\(item\.id\);/);
  assert.match(decisionHandler, /try \{/);
  assert.match(decisionHandler, /\} catch \(err: any\) \{/);
  assert.match(decisionHandler, /\} finally \{\s*actionGuard\.release\(item\.id\);\s*if \(screenMountedRef\.current\) setActionInProgress\(''\);/);
});

test('Event decision errors stay inside the details sheet and do not leave a blocking overlay', () => {
  assert.match(events, /actionMessage=\{selectedEvent \? actionMessage : ''\}/);
  assert.match(details, /accessibilityLiveRegion="polite"/);
  assert.match(details, /\{!!actionMessage && \(/);
  assert.match(events, /setActionMessage\('Could not update this Event\. Please try again\.'\)/);
  assert.match(events, /setActionMessage\(''\);\s*\}\}/);
  assert.match(events, /setActionMessage\(''\);\s*setOpenedFromNotification\(false\);/);
});

test('A decision finishing after Events unmount releases its lock without committing UI state', () => {
  assert.match(events, /const screenMountedRef = useRef\(true\);/);
  assert.match(events, /return \(\) => \{\s*screenMountedRef\.current = false;\s*\};/);
  assert.match(events, /if \(!screenMountedRef\.current\) return;\s*const patchLocal/);
  assert.match(events, /catch \(err: any\) \{\s*if \(!screenMountedRef\.current\) return;/);
  assert.match(events, /actionGuard\.release\(item\.id\);\s*if \(screenMountedRef\.current\) setActionInProgress\(''\);/);
});

test('New Event keeps Back, Next, and Submit outside the bounded ScrollView', () => {
  assert.match(events, /style=\{s\.sheetScroll\}/);
  assert.match(events, /sheetScroll:\s*\{\s*flex:\s*1,\s*minHeight:\s*0\s*\}/);
  assert.match(events, /sheetActions:\s*\{\s*flexShrink:\s*0/);
});

test('Event filters keep Clear and Apply outside the bounded ScrollView', () => {
  assert.match(filters, /style=\{styles\.scroll\}/);
  assert.match(filters, /scroll:\s*\{\s*flex:\s*1,\s*minHeight:\s*0\s*\}/);
  assert.match(filters, /actions:\s*\{\s*flexShrink:\s*0/);
});

test('Events interaction path adds no listener, polling, timer, or global touch overlay', () => {
  const productionInteractionSource = `${events}\n${details}\n${filters}`;
  assert.doesNotMatch(productionInteractionSource, /onSnapshot|setInterval|setTimeout|BackHandler/);
  assert.doesNotMatch(productionInteractionSource, /pointerEvents=\{?['"]none['"]\}?/);
});

console.log(`Events iOS interaction smoke: ${passed}/${passed} passed`);
