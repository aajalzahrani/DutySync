import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  clearEventDetailsRoute,
  getEventDetailsRouteSnapshot,
  registerEventDetailsRoute,
  runEventDetailsRouteDecision,
  runEventDetailsRouteFollowUp,
  subscribeEventDetailsRoute,
  updateEventDetailsRoute,
} from '../app/events/eventDetailsRouteStore';
import {
  canCancelEvent,
  createEventActionGuard,
  isActionableEvent,
  nextDecisionStatus,
} from '../app/events/eventWorkflow';
import type { ShiftEvent } from '../app/events/eventTypes';

const ROOT = path.resolve(__dirname, '..');
const read = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const app = read('App.tsx');
const events = read('app/EventsScreen.tsx');
const iosDetails = read('app/events/components/IosEventDetailsScreen.tsx');
const androidDetails = read('app/events/components/EventDetailsModal.tsx');
const routeStore = read('app/events/eventDetailsRouteStore.ts');

let passed = 0;

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function event(overrides: Partial<ShiftEvent> = {}): ShiftEvent {
  return {
    id: 'event-1',
    employeeId: '001306',
    employeeIdNormalized: '1306',
    employeeName: 'Employee One',
    eventType: 'code_change',
    eventTypeLabel: 'Code Change',
    status: 'pending_operation_review',
    startDate: '2026-07-30',
    endDate: '2026-07-30',
    durationDays: 1,
    ...overrides,
  };
}

async function main() {
  await test('iOS opens the dedicated full-screen Event Details route with only Event ID', () => {
    assert.match(app, /import IosEventDetailsScreenBase\s+from '\.\/app\/events\/components\/IosEventDetailsScreen';/);
    assert.match(app, /const IosEventDetailsScreen = withExecutiveShowcaseFeature\(IosEventDetailsScreenBase, 'events', 'Shift Events'\);/);
    assert.match(app, /<Stack\.Screen name="IosEventDetails" component=\{IosEventDetailsScreen\} \/>/);
    assert.match(events, /if \(Platform\.OS === 'ios'\)[\s\S]*?navigation\?\.navigate\?\.\('IosEventDetails', \{ eventId: item\.id \}\)/);
    assert.doesNotMatch(events, /navigate\?\.\('IosEventDetails', \{[^}]*\bitem\b\s*:/);
  });

  await test('Android retains the existing Event Details modal', () => {
    assert.match(events, /\{Platform\.OS !== 'ios' && <EventDetailsModal/);
    assert.match(androidDetails, /<Modal visible=\{visible\} transparent animationType="slide" onRequestClose=\{onClose\}>/);
    assert.match(androidDetails, /onApprove\(item\)/);
    assert.match(androidDetails, /onReject\(item\)/);
    assert.match(androidDetails, /onCancel\(item\)/);
  });

  await test('iOS never mounts the Android Event Details modal', () => {
    assert.match(events, /if \(Platform\.OS === 'ios'\) \{\s*setSelectedEvent\(null\);/);
    assert.match(events, /\{Platform\.OS !== 'ios' && <EventDetailsModal/);
    assert.doesNotMatch(iosDetails, /\bModal\b|EventDetailsModal|presentationStyle|pageSheet|formSheet|Portal/);
  });

  await test('iOS footer is a sibling after the bounded ScrollView', () => {
    const scrollOpen = iosDetails.indexOf('<ScrollView');
    const scrollClose = iosDetails.indexOf('</ScrollView>', scrollOpen);
    const footer = iosDetails.indexOf('<View style={styles.footer}', scrollClose);
    assert.ok(scrollOpen >= 0);
    assert.ok(scrollClose > scrollOpen);
    assert.ok(footer > scrollClose);
    assert.match(iosDetails, /scroll:\s*\{\s*flex:\s*1,\s*minHeight:\s*0\s*\}/);
    assert.match(iosDetails, /footer:\s*\{\s*flexShrink:\s*0/);
  });

  await test('iOS footer has no geometric overlap workaround', () => {
    const styles = iosDetails.slice(iosDetails.indexOf('const styles = StyleSheet.create'));
    const footerStart = styles.indexOf('footer:');
    const footerEnd = styles.indexOf('actionRow:', footerStart);
    const footerStyle = styles.slice(footerStart, footerEnd);
    assert.doesNotMatch(footerStyle, /position|zIndex|elevation|transform|marginTop:\s*-/);
  });

  await test('iOS decision actions use direct Pressables with stable accessibility controls', () => {
    for (const testId of [
      'ios-event-action-approve',
      'ios-event-action-reject',
      'ios-event-action-cancel',
      'ios-event-action-follow-up',
      'ios-event-action-back',
    ]) {
      assert.match(iosDetails, new RegExp(`testID="${testId}"`));
    }
    assert.match(iosDetails, /testID=\{`ios-event-action-confirm-\$\{pendingAction\}`\}/);
    assert.match(iosDetails, /accessibilityRole="button"/);
    assert.match(iosDetails, /accessibilityState=\{\{ disabled: actionInProgress \}\}/);
    assert.doesNotMatch(iosDetails, /TouchableWithoutFeedback|TouchableOpacity|GestureDetector|PanResponder|onStartShouldSetResponder|pointerEvents/);
  });

  await test('iOS uses inline confirmation and never native Alert for Event decisions', () => {
    assert.match(iosDetails, /setPendingAction\(action\)/);
    assert.match(iosDetails, /testID="ios-event-details-inline-confirmation"/);
    assert.match(iosDetails, /async function confirmAction\(\)/);
    assert.match(iosDetails, /setPendingAction\(null\);[\s\S]*action === 'follow_up'[\s\S]*runEventDetailsRouteFollowUp\(eventId\)[\s\S]*runEventDetailsRouteDecision\(eventId, action\)[\s\S]*if \(succeeded\) goBackOrFallback\(navigation, EVENTS_FALLBACK\);/);
    assert.doesNotMatch(iosDetails, /Alert\.alert|\bAlert\b/);
  });

  await test('duplicate-action guard begins after inline confirmation', () => {
    const confirmation = iosDetails.slice(
      iosDetails.indexOf('async function confirmAction'),
      iosDetails.indexOf("if (Platform.OS !== 'ios')"),
    );
    const decision = events.slice(
      events.indexOf('async function performDecision'),
      events.indexOf('function handleCreatedEvent'),
    );
    assert.match(confirmation, /runEventDetailsRouteDecision\(eventId, action\)/);
    assert.doesNotMatch(confirmation, /actionGuard|acquire/);
    assert.match(decision, /!actionGuard\.acquire\(item\.id\)/);
    assert.ok(events.indexOf('actionGuard.acquire(item.id)') < events.indexOf('setActionInProgress(item.id)'));
    const guard = createEventActionGuard();
    assert.equal(guard.acquire('same-event'), true);
    assert.equal(guard.acquire('same-event'), false, 'concurrent tap cannot acquire the same Event');
    guard.release('same-event');
    assert.equal(guard.acquire('same-event'), true, 'a completed or failed action can be retried');
  });

  await test('guard and loading reset on both success and failure through finally', () => {
    const decision = events.slice(
      events.indexOf('async function performDecision'),
      events.indexOf('function handleCreatedEvent'),
    );
    assert.match(decision, /\} catch \(err: any\) \{/);
    assert.match(decision, /\} finally \{\s*actionGuard\.release\(item\.id\);/);
    assert.match(decision, /setActionInProgress\(''\);/);
    assert.match(decision, /updateEventDetailsRoute\(item\.id, \{ actionInProgress: false \}\);/);
  });

  await test('route store invokes the existing action once and publishes success state', async () => {
    const item = event();
    let calls = 0;
    registerEventDetailsRoute({
      event: item,
      canReview: true,
      canCancel: true,
      reviewMode: 'operation',
      openedFromNotification: false,
      runDecision: async (current, decision) => {
        calls += 1;
        assert.equal(current.id, item.id);
        assert.equal(decision, 'approve');
        updateEventDetailsRoute(item.id, {
          event: { ...current, status: 'approved_schedule_pending_update' },
          actionMessage: 'Event updated.',
          actionOutcome: 'success',
        });
        return true;
      },
    });
    assert.equal(await runEventDetailsRouteDecision(item.id, 'approve'), true);
    assert.equal(calls, 1);
    assert.equal(getEventDetailsRouteSnapshot(item.id)?.actionOutcome, 'success');
    assert.equal(getEventDetailsRouteSnapshot(item.id)?.event.status, 'approved_schedule_pending_update');
    clearEventDetailsRoute(item.id);
  });

  await test('route store invokes the Wave 2 follow-up action once and publishes success state', async () => {
    const item = event({
      id: 'follow-up-route',
      eventType: 'sick_leave',
      status: 'schedule_updated_pending_line_manager_followup',
    });
    let calls = 0;
    registerEventDetailsRoute({
      event: item,
      canReview: false,
      canCancel: false,
      canCompleteFollowUp: true,
      reviewMode: 'line_manager',
      openedFromNotification: true,
      runDecision: async () => false,
      runFollowUp: async (current) => {
        calls += 1;
        assert.equal(current.id, item.id);
        updateEventDetailsRoute(item.id, {
          event: { ...current, status: 'line_manager_followup_completed' },
          canCompleteFollowUp: false,
          actionMessage: 'Follow-up complete.',
          actionOutcome: 'success',
        });
        return true;
      },
    });
    assert.equal(await runEventDetailsRouteFollowUp(item.id), true);
    assert.equal(calls, 1);
    assert.equal(getEventDetailsRouteSnapshot(item.id)?.canCompleteFollowUp, false);
    assert.equal(getEventDetailsRouteSnapshot(item.id)?.event.status, 'line_manager_followup_completed');
    clearEventDetailsRoute(item.id);
  });

  await test('failed decisions stay open while successful iOS decisions navigate back', async () => {
    const item = event({ id: 'decision-result' });
    registerEventDetailsRoute({
      event: item,
      canReview: true,
      canCancel: true,
      reviewMode: 'operation',
      openedFromNotification: false,
      runDecision: async () => false,
    });
    assert.equal(await runEventDetailsRouteDecision(item.id, 'approve'), false);
    assert.match(iosDetails, /if \(succeeded\) goBackOrFallback\(navigation, EVENTS_FALLBACK\);/);
    assert.doesNotMatch(iosDetails, /finally\s*\{[^}]*goBackOrFallback/s);
    clearEventDetailsRoute(item.id);
  });

  await test('opening another Event clears stale confirmation and action feedback state', () => {
    const first = event({ id: 'first' });
    const second = event({ id: 'second' });
    const noOp = async () => true;
    registerEventDetailsRoute({
      event: first,
      canReview: true,
      canCancel: true,
      reviewMode: 'operation',
      openedFromNotification: false,
      runDecision: noOp,
    });
    updateEventDetailsRoute(first.id, { actionMessage: 'Old error', actionOutcome: 'error' });
    registerEventDetailsRoute({
      event: second,
      canReview: true,
      canCancel: true,
      reviewMode: 'operation',
      openedFromNotification: false,
      runDecision: noOp,
    });
    assert.equal(getEventDetailsRouteSnapshot(first.id), null);
    assert.equal(getEventDetailsRouteSnapshot(second.id)?.actionMessage, '');
    assert.equal(getEventDetailsRouteSnapshot(second.id)?.actionOutcome, 'idle');
    assert.match(iosDetails, /useEffect\(\(\) => \{\s*setPendingAction\(null\);\s*setTouchCount\(0\);\s*\}, \[eventId\]\);/);
    clearEventDetailsRoute(first.id);
    clearEventDetailsRoute(second.id);
  });

  await test('route subscriptions are in-memory and cleanly removable', () => {
    const item = event({ id: 'subscription' });
    let notifications = 0;
    registerEventDetailsRoute({
      event: item,
      canReview: true,
      canCancel: true,
      reviewMode: 'operation',
      openedFromNotification: false,
      runDecision: async () => true,
    });
    const unsubscribe = subscribeEventDetailsRoute(item.id, () => { notifications += 1; });
    updateEventDetailsRoute(item.id, { actionInProgress: true });
    assert.equal(notifications, 1);
    unsubscribe();
    updateEventDetailsRoute(item.id, { actionInProgress: false });
    assert.equal(notifications, 1);
    clearEventDetailsRoute(item.id);
    assert.doesNotMatch(routeStore, /firebase|firestore|onSnapshot|getDoc|getDocs|collection\(|query\(/i);
  });

  await test('iOS Back uses the approved navigation fallback helper', () => {
    assert.match(iosDetails, /goBackOrFallback\(navigation, EVENTS_FALLBACK\)/);
    assert.match(iosDetails, /const EVENTS_FALLBACK = \{ name: 'MainTabs', params: \{ screen: 'EventsTab' \} \};/);
    assert.match(iosDetails, /testID="ios-event-details-back"/);
  });

  await test('no duplicate Firestore listener or Event read was added', () => {
    assert.doesNotMatch(`${iosDetails}\n${routeStore}`, /onSnapshot|getDoc|getDocs|collection\(|query\(|where\(/);
    assert.match(events, /registerEventDetailsRoute\(/);
    assert.match(events, /event:\s*item/);
  });

  await test('existing Event permissions and status transitions remain canonical', () => {
    const pending = event();
    assert.equal(isActionableEvent(pending, 'operation'), true);
    assert.equal(isActionableEvent(pending, 'supervisor'), false);
    assert.equal(canCancelEvent(pending, 'operation'), true);
    assert.equal(canCancelEvent(pending, 'line_manager'), false);
    assert.equal(nextDecisionStatus(pending, 'operation', 'approve'), 'approved_schedule_pending_update');
    assert.equal(nextDecisionStatus(pending, 'operation', 'reject'), 'rejected_schedule_pending_update');
    assert.equal(nextDecisionStatus(pending, 'operation', 'cancel'), 'cancelled');
  });

  await test('keyboard behavior keeps taps handled without a whole-screen touch wrapper', () => {
    assert.match(iosDetails, /keyboardDismissMode="on-drag"/);
    assert.match(iosDetails, /keyboardShouldPersistTaps="handled"/);
    assert.doesNotMatch(iosDetails, /KeyboardAvoidingView|TouchableWithoutFeedback/);
  });

  await test('temporary touch control is development-only and has no side effect', () => {
    const start = iosDetails.indexOf('{__DEV__ && (');
    const end = iosDetails.indexOf('{!!snapshot.actionMessage', start);
    const control = iosDetails.slice(start, end);
    assert.ok(start >= 0);
    assert.match(control, /setTouchCount\(\(current\) => current \+ 1\)/);
    assert.doesNotMatch(control, /Firebase|firestore|navigation|Alert|async|await/);
  });

  console.log(`Events iOS interaction smoke: ${passed}/${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
