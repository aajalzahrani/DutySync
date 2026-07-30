import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID,
  appendEventDiagnosticTrace,
} from '../app/events/eventDiagnostics';

const ROOT = path.resolve(__dirname, '..');
const details = fs.readFileSync(path.join(ROOT, 'app/events/components/EventDetailsModal.tsx'), 'utf8');
const filters = fs.readFileSync(path.join(ROOT, 'app/events/components/EventsFilterModal.tsx'), 'utf8');
const events = fs.readFileSync(path.join(ROOT, 'app/EventsScreen.tsx'), 'utf8');
const diagnostics = fs.readFileSync(path.join(ROOT, 'app/events/eventDiagnostics.ts'), 'utf8');
const diagnosticPanel = fs.readFileSync(path.join(ROOT, 'app/events/components/EventDetailsDiagnosticsPanel.tsx'), 'utf8');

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
  assert.match(details, /openPendingAction\('approve', canReview\)/);
  assert.match(details, /openPendingAction\('reject', canReview\)/);
  assert.match(details, /openPendingAction\('cancel', canCancel\)/);
  assert.match(details, /setPendingAction\(action\)/);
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
  assert.match(decisionHandler, /const actionGuard = actionGuardRef\.current;\s*if \(!actionGuard\.acquire\(item\.id\)\) \{[\s\S]*?return;\s*\}/);
  assert.match(decisionHandler, /setActionInProgress\(item\.id\);/);
  assert.match(decisionHandler, /try \{/);
  assert.match(decisionHandler, /\} catch \(err: any\) \{/);
  assert.match(decisionHandler, /\} finally \{\s*actionGuard\.release\(item\.id\);[\s\S]*?if \(screenMountedRef\.current\) \{\s*setActionInProgress\(''\);/);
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
  assert.match(events, /if \(!screenMountedRef\.current\) \{[\s\S]*?UI state skipped because unmounted[\s\S]*?return;\s*\}\s*const patchLocal/);
  assert.match(events, /catch \(err: any\) \{[\s\S]*?if \(!screenMountedRef\.current\) \{[\s\S]*?return;/);
  assert.match(events, /actionGuard\.release\(item\.id\);[\s\S]*?if \(screenMountedRef\.current\) \{\s*setActionInProgress\(''\);/);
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

test('diagnostics are disabled by default and leave normal Event behavior unchanged', () => {
  assert.match(events, /useState\(false\).*eventDiagnosticsEnabled|eventDiagnosticsEnabled[\s\S]*useState\(false\)/);
  assert.match(events, /if \(!eventDiagnosticsEnabledRef\.current \|\| !screenMountedRef\.current\) return;/);
  assert.match(diagnosticPanel, /if \(!props\.enabled\) return null;/);
  assert.match(details, /if \(!enabled\) return <>\{children\}<\/>;/);
  assert.match(details, /onApprove\(item\)/);
  assert.match(details, /onReject\(item\)/);
  assert.match(details, /onCancel\(item\)/);
});

test('diagnostic text cannot intercept touches and explicit controls remain separate', () => {
  assert.match(diagnosticPanel, /<View pointerEvents="none" testID="event-diagnostics-text-layer">/);
  assert.match(diagnosticPanel, /testID="event-diagnostics-read-update-logs"/);
  assert.match(diagnosticPanel, /testID="event-diagnostics-disable"/);
  assert.doesNotMatch(diagnosticPanel, /onStartShouldSetResponder|onStartShouldSetResponderCapture|PanResponder/);
  assert.doesNotMatch(details, /onStartShouldSetResponder|onStartShouldSetResponderCapture|PanResponder/);
});

test('Touch Probe increments local state without Firebase navigation Alert or async work', () => {
  const start = details.indexOf('testID="event-diagnostics-touch-probe"');
  const probe = details.slice(Math.max(0, start - 300), start + 200);
  assert.ok(start >= 0);
  assert.match(probe, /setProbeCount\(\(current\) => current \+ 1\)/);
  assert.doesNotMatch(probe, /Firebase|firestore|navigation|Alert|async|await/);
});

test('diagnostic heartbeat keyboard and AppState subscriptions are bounded and cleaned up', () => {
  assert.match(diagnosticPanel, /if \(!props\.enabled \|\| !props\.visible\) return;/);
  assert.match(diagnosticPanel, /const interval = setInterval\(/);
  assert.match(diagnosticPanel, /clearInterval\(interval\)/);
  assert.match(diagnosticPanel, /Keyboard\.addListener\('keyboardDidShow'/);
  assert.match(diagnosticPanel, /Keyboard\.addListener\('keyboardDidHide'/);
  assert.match(diagnosticPanel, /shown\.remove\(\);\s*hidden\.remove\(\);/);
  assert.match(diagnosticPanel, /AppState\.addEventListener\('change'/);
  assert.match(diagnosticPanel, /return \(\) => subscription\.remove\(\)/);
});

test('update identity and expected OTA comparison render after activation', () => {
  assert.equal(EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID, '019fb245-f4c0-7c33-ad6c-fad5fe603743');
  assert.match(diagnosticPanel, /Updates\.updateId/);
  assert.match(diagnosticPanel, /Updates\.runtimeVersion/);
  assert.match(diagnosticPanel, /Updates\.channel/);
  assert.match(diagnosticPanel, /Updates\.isEmbeddedLaunch/);
  assert.match(diagnosticPanel, /Updates\.isEnabled/);
  assert.match(diagnosticPanel, /Application\.nativeBuildVersion/);
  assert.match(diagnosticPanel, /Constants\.expoConfig\?\.version/);
  assert.match(diagnosticPanel, /Updates\.readLogEntriesAsync/);
});

test('touch counters button state layouts and handler trace use the production modal path', () => {
  for (const event of [
    'Event Details root touchStart',
    'Modal sheet touchStart',
    'ScrollView touchStart',
    'Footer touchStart',
    'approve onPressIn',
    'approve onPress',
    'approve onPressOut',
    'confirmation button onPressIn',
    'confirmation accepted',
    'guard acquired',
    'operation started',
    'Firebase call started',
    'guard released',
    'loading reset',
    'UI state committed',
  ]) {
    assert.match(`${events}\n${details}`, new RegExp(event.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(diagnosticPanel, /Approve disabled:/);
  assert.match(diagnosticPanel, /Guard:/);
  assert.match(diagnosticPanel, /Confirmation:/);
  assert.match(diagnosticPanel, /modalContainer.*sheet.*scrollView.*scrollContent.*footer/s);
});

test('diagnostic trace remains bounded and contains no sensitive diagnostic output path', () => {
  let trace: any[] = [];
  for (let index = 1; index <= 140; index += 1) {
    trace = appendEventDiagnosticTrace(trace, {
      sequence: index,
      at: '2026-07-30T00:00:00.000Z',
      event: 'probe',
      action: '',
      detail: '',
    });
  }
  assert.equal(trace.length, 120);
  assert.equal(trace[0].sequence, 21);
  assert.doesNotMatch(`${diagnostics}\n${diagnosticPanel}`, /Alert\.alert|authUid|employeeName|employeeEmail/);
});

console.log(`Events iOS interaction smoke: ${passed}/${passed} passed`);
