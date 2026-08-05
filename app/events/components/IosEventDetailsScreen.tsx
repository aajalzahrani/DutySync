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

import { FieldRow, PremiumCard, StatusBadge, formatDateTime, formatHumanDate } from '../../DutySyncUI';
import { goBackOrFallback } from '../../navigation/navigationBackPolicy';
import { colors } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import {
  getEventDetailsRouteSnapshot,
  runEventDetailsRouteDecision,
  subscribeEventDetailsRoute,
} from '../eventDetailsRouteStore';
import { eventWorkflowStatusLabel } from '../eventStatus';
import type { EventDecision } from '../eventTypes';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };
const EVENTS_FALLBACK = { name: 'MainTabs', params: { screen: 'EventsTab' } };

function capitalize(value: unknown) {
  const text = String(value || '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function formatArea(value: unknown) {
  const raw = String(value || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    cc: 'Critical Care',
    gc: 'General Care',
    er: 'ER',
    ambulatory: 'Ambulatory / ED / Tech',
    admin: 'Admin / On Call',
    education: 'Education',
    other: 'Other',
  };
  return labels[raw] || capitalize(raw) || 'Not available';
}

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
    await runEventDetailsRouteDecision(eventId, action);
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
            <Ionicons name="arrow-back" size={23} color={colors.text} />
          </Pressable>
          <View style={styles.heading}>
            <Text numberOfLines={1} style={styles.title}>{item.eventTypeLabel || 'Shift Event'}</Text>
            <Text numberOfLines={1} style={styles.subtitle}>{item.employeeName}</Text>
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
          <PremiumCard>
            <View style={styles.status}>
              <StatusBadge status={eventWorkflowStatusLabel(item.status, snapshot.canReview)} />
            </View>
            <FieldRow label="Employee" value={`${item.employeeName} (${item.employeeId})`} />
            <FieldRow label="Period" value={`${formatHumanDate(item.startDate)} - ${formatHumanDate(resolveEventEndDate(item))}`} />
            <FieldRow label="Duration" value={`${resolveEventDurationDays(item)} day(s)`} />
            <FieldRow label="Shift" value={item.shift ? capitalize(item.shift) : 'Not required'} />
            <FieldRow label="Area" value={formatArea(item.area)} />
            <FieldRow label="Schedule impact" value={item.affectsCoverage === false ? 'No coverage adjustment' : 'Active from creation'} />
            <FieldRow label="Current shift" value={item.originalShiftCode || 'Not available'} />
            <FieldRow label="New code" value={item.newShiftCode || 'Not available'} />
            <FieldRow label="Hours" value={item.hours ? String(item.hours) : 'Not required'} />
            <FieldRow label="Reason" value={item.reason || 'Not available'} />
            <FieldRow label="Notes" value={item.notes || 'Not available'} />
          </PremiumCard>

          <PremiumCard>
            <Text style={styles.cardTitle}>Timeline</Text>
            <FieldRow label="Created" value={`${formatDateTime(item.createdAt)}${item.createdByName ? ` by ${item.createdByName}` : ''}`} />
            {!!item.updatedAt && <FieldRow label="Last updated" value={`${formatDateTime(item.updatedAt)}${item.updatedByName ? ` by ${item.updatedByName}` : ''}`} />}
            {!!item.approvedAt && <FieldRow label="Approved" value={`${formatDateTime(item.approvedAt)}${item.approvedByName ? ` by ${item.approvedByName}` : ''}`} />}
            {!!item.lineManagerApprovedAt && <FieldRow label="Line Manager approved" value={`${formatDateTime(item.lineManagerApprovedAt)}${item.lineManagerApprovedByName ? ` by ${item.lineManagerApprovedByName}` : ''}`} />}
            {!!item.rejectedAt && <FieldRow label="Rejected" value={`${formatDateTime(item.rejectedAt)}${item.rejectedByName ? ` by ${item.rejectedByName}` : ''}`} />}
            {!!item.cancelledAt && <FieldRow label="Cancelled" value={`${formatDateTime(item.cancelledAt)}${item.cancelledByName ? ` by ${item.cancelledByName}` : ''}`} />}
          </PremiumCard>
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
                    actionInProgress && styles.buttonDisabled,
                    pressed && !actionInProgress && styles.buttonPressed,
                  ]}
                  onPress={() => void confirmAction()}
                  disabled={actionInProgress}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: actionInProgress }}
                  testID={`ios-event-action-confirm-${pendingAction}`}
                >
                  {actionInProgress
                    ? <ActivityIndicator color={pendingAction === 'approve' ? '#fff' : colors.red} />
                    : <Text style={pendingAction === 'approve' ? styles.primaryText : styles.rejectText}>Confirm</Text>}
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              {snapshot.canReview && (
                <View style={styles.actionRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      styles.rejectButton,
                      actionInProgress && styles.buttonDisabled,
                      pressed && !actionInProgress && styles.buttonPressed,
                    ]}
                    onPress={() => requestAction('reject', snapshot.canReview)}
                    disabled={actionInProgress}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel={rejectLabel}
                    testID="ios-event-action-reject"
                  >
                    {actionInProgress
                      ? <ActivityIndicator color={colors.red} />
                      : <Text style={styles.rejectText}>{rejectLabel}</Text>}
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.primaryButton,
                      actionInProgress && styles.buttonDisabled,
                      pressed && !actionInProgress && styles.buttonPressed,
                    ]}
                    onPress={() => requestAction('approve', snapshot.canReview)}
                    disabled={actionInProgress}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel={approveLabel}
                    testID="ios-event-action-approve"
                  >
                    {actionInProgress
                      ? <ActivityIndicator color="#fff" />
                      : <Text style={styles.primaryText}>{approveLabel}</Text>}
                  </Pressable>
                </View>
              )}
              {snapshot.canCancel && (
                <View style={styles.actionRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      styles.rejectButton,
                      actionInProgress && styles.buttonDisabled,
                      pressed && !actionInProgress && styles.buttonPressed,
                    ]}
                    onPress={() => requestAction('cancel', snapshot.canCancel)}
                    disabled={actionInProgress}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel="Cancel Event"
                    testID="ios-event-action-cancel"
                  >
                    {actionInProgress
                      ? <ActivityIndicator color={colors.red} />
                      : <Text style={styles.rejectText}>Cancel Event</Text>}
                  </Pressable>
                </View>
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
  container: { flex: 1, paddingHorizontal: 18, paddingTop: 10 },
  header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 },
  backButton: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  deepLinkBadge: { alignSelf: 'flex-start', marginTop: 5, borderRadius: 8, backgroundColor: colors.coralSoft, color: colors.coral, paddingHorizontal: 8, paddingVertical: 4, fontSize: 11, fontWeight: '900' },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { paddingTop: 4, paddingBottom: 12 },
  status: { marginBottom: 8 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  footer: { flexShrink: 0, borderTopWidth: 1, borderTopColor: colors.lightBorder, backgroundColor: colors.cream, paddingTop: 10, paddingBottom: 4 },
  actionRow: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 8 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 8, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  buttonDisabled: { opacity: 0.45 },
  buttonPressed: { opacity: 0.72 },
  confirmation: { flexShrink: 0 },
  confirmationTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  confirmationText: { color: colors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 3 },
  message: { flexShrink: 0, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 4 },
  successMessage: { backgroundColor: colors.sageSoft },
  errorMessage: { backgroundColor: colors.redSoft },
  successText: { color: colors.sage, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  errorText: { color: colors.red, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  touchTest: { minHeight: 42, borderRadius: 8, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: colors.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  touchTestText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  unavailableTitle: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  unavailableText: { color: colors.mutedText, fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: 8 },
  backTextButton: { minHeight: 50, borderRadius: 8, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 18 },
  backText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
