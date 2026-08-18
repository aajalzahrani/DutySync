import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBackOrFallback } from '../../navigation/navigationBackPolicy';
import { colors, shadow } from '../../theme';
import {
  getEventDetailsRouteSnapshot,
  runEventDetailsRouteAmend,
  runEventDetailsRouteDecision,
  subscribeEventDetailsRoute,
} from '../eventDetailsRouteStore';
import type { EventDecision } from '../eventTypes';
import { EventDetailHero, EventDetailSections, EventWorkflowJourney } from './EventDetailExperience';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };
const EVENTS_FALLBACK = { name: 'MainTabs', params: { screen: 'EventsTab' } };

export default function IosEventDetailsScreen({ navigation, route }: any) {
  const eventId = String(route?.params?.eventId || '').trim();
  const snapshot = useSyncExternalStore(
    (listener) => subscribeEventDetailsRoute(eventId, listener),
    () => getEventDetailsRouteSnapshot(eventId),
    () => getEventDetailsRouteSnapshot(eventId),
  );
  const [pendingAction, setPendingAction] = useState<EventDecision | null>(null);
  const [touchCount, setTouchCount] = useState(0);

  useEffect(() => {
    setPendingAction(null);
    setTouchCount(0);
  }, [eventId]);

  const item = snapshot?.event;
  const actionInProgress = snapshot?.actionInProgress === true;
  const approveLabel = snapshot?.reviewMode === 'line_manager' ? 'LM Approve' : 'Approve';
  const rejectLabel = snapshot?.reviewMode === 'line_manager' ? 'LM Reject' : 'Reject';
  const pendingLabel = pendingAction === 'approve'
    ? approveLabel
    : pendingAction === 'reject'
      ? rejectLabel
      : 'Cancel Event';

  function requestAction(action: EventDecision, allowed: boolean) {
    if (!allowed || actionInProgress) return;
    setPendingAction(action);
  }

  async function confirmAction() {
    const action = pendingAction;
    if (!action || actionInProgress) return;
    setPendingAction(null);
    const succeeded = await runEventDetailsRouteDecision(eventId, action);
    if (succeeded) goBackOrFallback(navigation, EVENTS_FALLBACK);
  }

  if (Platform.OS !== 'ios') {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.unavailable}>
          <Text style={styles.unavailableTitle}>Event Details</Text>
          <Pressable
            style={styles.backTextButton}
            onPress={() => goBackOrFallback(navigation, EVENTS_FALLBACK)}
            accessibilityRole="button"
            testID="ios-event-details-platform-back"
          >
            <Text style={styles.backText}>Go Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!item) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.unavailable}>
          <Text style={styles.unavailableTitle}>Event unavailable</Text>
          <Text style={styles.unavailableText}>Return to Events and open it again.</Text>
          <Pressable
            style={styles.backTextButton}
            onPress={() => goBackOrFallback(navigation, EVENTS_FALLBACK)}
            accessibilityRole="button"
            accessibilityLabel="Back to Events"
            testID="ios-event-details-unavailable-back"
          >
            <Text style={styles.backText}>Back to Events</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.container} testID="ios-event-details-screen">
        <View style={styles.header}>
          <Pressable
            style={({ pressed }) => [styles.backButton, pressed && styles.buttonPressed]}
            onPress={() => goBackOrFallback(navigation, EVENTS_FALLBACK)}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Back to Events"
            testID="ios-event-details-back"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.heading}>
            <Text style={styles.kicker}>SHIFT EVENT DETAILS</Text>
            <Text numberOfLines={1} style={styles.title}>Operational workflow</Text>
            {snapshot.openedFromNotification && <Text style={styles.deepLinkBadge}>Opened from notification</Text>}
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          testID="ios-event-details-scroll"
        >
          <EventDetailHero item={item} actionRequired={snapshot.canReview} />
          <EventWorkflowJourney item={item} />
          <EventDetailSections item={item} />
        </ScrollView>

        <View style={styles.footer} testID="ios-event-details-footer">
          {__DEV__ && (
            <Pressable
              style={({ pressed }) => [styles.touchTest, pressed && styles.buttonPressed]}
              onPress={() => setTouchCount((current) => current + 1)}
              accessibilityRole="button"
              accessibilityLabel="Test touch"
              testID="ios-event-details-test-touch"
            >
              <Text style={styles.touchTestText}>TEST TOUCH {touchCount}</Text>
            </Pressable>
          )}

          {!!snapshot.actionMessage && (
            <View
              style={[
                styles.message,
                snapshot.actionOutcome === 'success' ? styles.successMessage : styles.errorMessage,
              ]}
              accessibilityLiveRegion="polite"
              testID="ios-event-details-action-message"
            >
              <Text style={snapshot.actionOutcome === 'success' ? styles.successText : styles.errorText}>
                {snapshot.actionMessage}
              </Text>
            </View>
          )}

          {pendingAction ? (
            <View style={styles.confirmation} testID="ios-event-details-inline-confirmation">
              <Text style={styles.confirmationTitle}>{pendingLabel}?</Text>
              <Text style={styles.confirmationText}>Confirm this action for {item.employeeName}.</Text>
              <View style={styles.actionRow}>
                <Pressable
                  style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}
                  onPress={() => setPendingAction(null)}
                  disabled={actionInProgress}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: actionInProgress }}
                  testID="ios-event-action-back"
                >
                  <Text style={styles.secondaryText}>Back</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pendingAction !== 'approve' && styles.rejectButton,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={confirmAction}
                  disabled={actionInProgress}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: actionInProgress }}
                  testID={`ios-event-action-confirm-${pendingAction}`}
                >
                  {actionInProgress
                    ? <ActivityIndicator color={pendingAction === 'approve' ? colors.white : colors.red} />
                    : <Text style={pendingAction === 'approve' ? styles.primaryText : styles.rejectText}>Confirm</Text>}
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              {snapshot.canReview && (
                <View style={styles.actionRow}>
                  <Pressable
                    style={({ pressed }) => [styles.secondaryButton, styles.rejectButton, pressed && styles.buttonPressed]}
                    onPress={() => requestAction('reject', snapshot.canReview)}
                    disabled={actionInProgress}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel={rejectLabel}
                    testID="ios-event-action-reject"
                  >
                    <Text style={styles.rejectText}>{rejectLabel}</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}
                    onPress={() => requestAction('approve', snapshot.canReview)}
                    disabled={actionInProgress}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel={approveLabel}
                    testID="ios-event-action-approve"
                  >
                    {actionInProgress ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryText}>{approveLabel}</Text>}
                  </Pressable>
                </View>
              )}
              {snapshot.canAmend && (
                <Pressable
                  style={({ pressed }) => [styles.amendButton, pressed && styles.buttonPressed]}
                  onPress={() => {
                    if (actionInProgress) return;
                    const opened = runEventDetailsRouteAmend(eventId);
                    if (opened) goBackOrFallback(navigation, EVENTS_FALLBACK);
                  }}
                  disabled={actionInProgress}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: actionInProgress }}
                  accessibilityLabel="Amend Event"
                  testID="ios-event-action-amend"
                >
                  <View style={styles.amendIcon}><Ionicons name="create-outline" size={17} color={colors.purple} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.amendTitle}>Amend Event</Text>
                    <Text style={styles.amendSub}>Atomic update · Revision {Math.max(1, Number(item.operationalRevision) || 1)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.purple} />
                </Pressable>
              )}
              {snapshot.canCancel && (
                <Pressable
                  style={({ pressed }) => [styles.cancelLink, pressed && styles.buttonPressed]}
                  onPress={() => requestAction('cancel', snapshot.canCancel)}
                  disabled={actionInProgress}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: actionInProgress }}
                  accessibilityLabel="Cancel Event"
                  testID="ios-event-action-cancel"
                >
                  <Text style={styles.cancelText}>Cancel Event</Text>
                </Pressable>
              )}
            </>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 },
  backButton: { width: 46, height: 46, borderRadius: 17, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  heading: { flex: 1, minWidth: 0 },
  kicker: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 },
  deepLinkBadge: { alignSelf: 'flex-start', marginTop: 5, borderRadius: 999, backgroundColor: colors.coralSoft, color: colors.coral, paddingHorizontal: 9, paddingVertical: 4, fontSize: 10, fontWeight: '900' },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: 12 },
  footer: { flexShrink: 0, paddingTop: 8, paddingBottom: 2 },
  actionRow: { flexDirection: 'row', gap: 10 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  primaryText: { color: colors.white, fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { borderColor: 'rgba(228,82,74,0.4)' },
  rejectText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  amendButton: { minHeight: 58, borderRadius: 20, backgroundColor: '#F8F6FF', borderWidth: 1, borderColor: 'rgba(102,81,199,0.24)', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  amendIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  amendTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  amendSub: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 2 },
  cancelLink: { minHeight: 40, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  confirmation: { borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.white, padding: 12 },
  confirmationTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  confirmationText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3, marginBottom: 10 },
  message: { borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9, marginBottom: 8 },
  successMessage: { backgroundColor: colors.sageSoft },
  errorMessage: { backgroundColor: colors.redSoft },
  successText: { color: colors.sage, fontSize: 12, fontWeight: '900' },
  errorText: { color: colors.red, fontSize: 12, fontWeight: '900' },
  touchTest: { minHeight: 36, borderRadius: 12, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: colors.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  touchTestText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  buttonPressed: { opacity: 0.72 },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  unavailableTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  unavailableText: { color: colors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '800', textAlign: 'center', marginTop: 7 },
  backTextButton: { minHeight: 46, borderRadius: 18, backgroundColor: colors.navy, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  backText: { color: colors.white, fontSize: 14, fontWeight: '900' },
});
