import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type LayoutRectangle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FieldRow, PremiumCard, StatusBadge, formatDateTime, formatHumanDate } from '../../DutySyncUI';
import { colors } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import type {
  EventDiagnosticAction,
  EventDiagnosticRecorder,
  EventDiagnosticTraceEntry,
} from '../eventDiagnostics';
import { eventWorkflowStatusLabel } from '../eventStatus';
import type { ShiftEvent } from '../eventTypes';
import { EventDetailsDiagnosticsPanel } from './EventDetailsDiagnosticsPanel';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };
type PendingAction = 'approve' | 'reject' | 'cancel' | null;

function DiagnosticLayoutContainer({
  enabled,
  children,
  style,
  onTouchStart,
  onLayout,
}: {
  enabled: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onTouchStart?: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  if (!enabled) return <>{children}</>;
  return <View style={style} onTouchStart={onTouchStart} onLayout={onLayout}>{children}</View>;
}

function capitalize(value: any) {
  const text = String(value || '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function formatArea(value: any) {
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

export function EventDetailsModal({
  visible,
  item,
  canReview,
  canCancel,
  actionInProgress,
  actionMessage,
  diagnosticsEnabled,
  diagnosticTrace,
  currentAction,
  actionGuardActive,
  screenMounted,
  openedFromNotification,
  onClose,
  onApprove,
  onReject,
  onCancel,
  onDiagnosticsEnabledChange,
  onDiagnosticTrace,
  reviewMode,
}: {
  visible: boolean;
  item: ShiftEvent | null;
  canReview: boolean;
  canCancel: boolean;
  actionInProgress: boolean;
  actionMessage: string;
  diagnosticsEnabled: boolean;
  diagnosticTrace: EventDiagnosticTraceEntry[];
  currentAction: EventDiagnosticAction;
  actionGuardActive: boolean;
  screenMounted: boolean;
  openedFromNotification: boolean;
  onClose: () => void;
  onApprove: (item: ShiftEvent) => void;
  onReject: (item: ShiftEvent) => void;
  onCancel: (item: ShiftEvent) => void;
  onDiagnosticsEnabledChange: (enabled: boolean) => void;
  onDiagnosticTrace: EventDiagnosticRecorder;
  reviewMode: 'line_manager' | 'operation';
}) {
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [probeCount, setProbeCount] = useState(0);
  const [diagnosticLayouts, setDiagnosticLayouts] = useState<Record<string, LayoutRectangle>>({});
  const diagnosticLayoutRef = useRef<Record<string, LayoutRectangle>>({});

  useEffect(() => {
    setPendingAction(null);
    setProbeCount(0);
  }, [visible, item?.id]);

  useEffect(() => {
    if (diagnosticsEnabled) setDiagnosticLayouts({ ...diagnosticLayoutRef.current });
  }, [diagnosticsEnabled]);

  if (!item) return null;
  const approveLabel = reviewMode === 'line_manager' ? 'LM Approve' : 'Approve';
  const rejectLabel = reviewMode === 'line_manager' ? 'LM Reject' : 'Reject';
  const pendingLabel = pendingAction === 'approve'
    ? approveLabel
    : pendingAction === 'reject'
      ? rejectLabel
      : 'Cancel Event';

  function recordLayout(key: string, event: LayoutChangeEvent) {
    const next = event.nativeEvent.layout;
    diagnosticLayoutRef.current[key] = next;
    if (!diagnosticsEnabled) return;
    setDiagnosticLayouts((current) => {
      const previous = current[key];
      if (
        previous &&
        previous.x === next.x &&
        previous.y === next.y &&
        previous.width === next.width &&
        previous.height === next.height
      ) return current;
      return { ...current, [key]: next };
    });
  }

  function openPendingAction(action: Exclude<PendingAction, null>, allowed: boolean) {
    onDiagnosticTrace(`${action} onPress`, '', action);
    onDiagnosticTrace(
      'precondition evaluation',
      `allowed=${allowed} disabled=${actionInProgress} visible=${visible}`,
      action,
    );
    if (!allowed || actionInProgress) return;
    setPendingAction(action);
    onDiagnosticTrace('confirmation opened', '', action);
  }

  function confirmPendingAction() {
    const action = pendingAction;
    onDiagnosticTrace('confirmation button onPress', '', action || '');
    onDiagnosticTrace('confirmation accepted', '', action || '');
    setPendingAction(null);
    if (action === 'approve') onApprove(item);
    if (action === 'reject') onReject(item);
    if (action === 'cancel') onCancel(item);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View
        style={[styles.overlay, Platform.OS === 'web' && styles.overlayWeb]}
        onTouchStart={() => onDiagnosticTrace('Event Details root touchStart')}
        onLayout={(event) => recordLayout('modalContainer', event)}
      >
        <View
          style={[
            styles.sheet,
            Platform.OS === 'web' && styles.sheetWeb,
            { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(18, insets.bottom + 12) },
          ]}
          onTouchStart={() => onDiagnosticTrace('Modal sheet touchStart')}
          onLayout={(event) => recordLayout('sheet', event)}
        >
          <View style={styles.header}>
            <Pressable
              style={{ flex: 1, minWidth: 0 }}
              delayLongPress={3000}
              onLongPress={() => {
                onDiagnosticsEnabledChange(true);
                onDiagnosticTrace('diagnostics activated');
              }}
              testID="event-diagnostics-activation"
            >
              <Text style={styles.title}>{item.eventTypeLabel || 'Shift Event'}</Text>
              <Text style={styles.subtitle}>{item.employeeName}</Text>
              {openedFromNotification && <Text style={styles.deepLinkBadge}>Opened from notification</Text>}
            </Pressable>
            <TouchableOpacity style={styles.closeButton} onPress={onClose} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close Event details">
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          {diagnosticsEnabled && (
            <Pressable
              style={styles.touchProbe}
              onPress={() => {
                setProbeCount((current) => current + 1);
                onDiagnosticTrace('Touch Probe onPress');
              }}
              testID="event-diagnostics-touch-probe"
            >
              <Text style={styles.touchProbeText}>Touch Probe {probeCount}</Text>
            </Pressable>
          )}

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 12 }}
            onTouchStart={() => onDiagnosticTrace('ScrollView touchStart')}
            onLayout={(event) => recordLayout('scrollView', event)}
          >
            <DiagnosticLayoutContainer
              enabled={diagnosticsEnabled}
              onLayout={(event) => recordLayout('scrollContent', event)}
            >
              <EventDetailsDiagnosticsPanel
                enabled={diagnosticsEnabled}
                visible={visible}
                selectedEventId={item.id}
                eventStatus={String(item.status || '')}
                canReview={canReview}
                canCancel={canCancel}
                actionInProgress={actionInProgress}
                currentAction={currentAction}
                actionGuardActive={actionGuardActive}
                pendingAction={pendingAction || ''}
                screenMounted={screenMounted}
                probeCount={probeCount}
                screen={screen}
                insets={insets}
                layouts={diagnosticLayouts}
                trace={diagnosticTrace}
                onTrace={onDiagnosticTrace}
                onDisable={() => onDiagnosticsEnabledChange(false)}
              />

              <PremiumCard>
                <View style={{ marginBottom: 8 }}>
                  <StatusBadge status={eventWorkflowStatusLabel(item.status, canReview)} />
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
            </DiagnosticLayoutContainer>
          </ScrollView>

          <DiagnosticLayoutContainer
            enabled={diagnosticsEnabled}
            style={styles.footer}
            onTouchStart={() => onDiagnosticTrace('Footer touchStart')}
            onLayout={(event) => recordLayout('footer', event)}
          >
            {!!actionMessage && (
              <View style={styles.actionMessage} accessibilityLiveRegion="polite">
                <Text style={styles.actionMessageText}>{actionMessage}</Text>
              </View>
            )}

            {!!pendingAction ? (
              <View
                style={styles.confirmation}
                testID="event-action-confirmation"
                onLayout={(event) => recordLayout('confirmationOverlay', event)}
              >
                <Text style={styles.confirmationTitle}>{pendingLabel}?</Text>
                <Text style={styles.confirmationText}>Confirm this action for {item.employeeName}.</Text>
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={styles.secondaryButton}
                    onPress={() => {
                      onDiagnosticTrace('cancel confirmation button onPress', '', pendingAction);
                      setPendingAction(null);
                    }}
                    disabled={actionInProgress}
                    activeOpacity={0.88}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel="Back from Event confirmation"
                    testID="event-action-back"
                    onLayout={(event) => recordLayout('confirmationCancelButton', event)}
                  >
                    <Text style={styles.secondaryText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryButton, pendingAction !== 'approve' && styles.rejectButton]}
                    onPressIn={() => onDiagnosticTrace('confirmation button onPressIn', '', pendingAction)}
                    onPress={confirmPendingAction}
                    onPressOut={() => onDiagnosticTrace('confirmation button onPressOut', '', pendingAction)}
                    disabled={actionInProgress}
                    activeOpacity={0.88}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel={`Confirm ${pendingLabel}`}
                    testID={`event-action-confirm-${pendingAction}`}
                    onLayout={(event) => recordLayout('confirmationButton', event)}
                  >
                    {actionInProgress
                      ? <ActivityIndicator color={pendingAction === 'approve' ? '#fff' : colors.red} />
                      : <Text style={pendingAction === 'approve' ? styles.primaryText : styles.rejectText}>Confirm</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                {canReview && (
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.secondaryButton, styles.rejectButton]}
                      onPressIn={() => onDiagnosticTrace('reject onPressIn', '', 'reject')}
                      onPress={() => openPendingAction('reject', canReview)}
                      onPressOut={() => onDiagnosticTrace('reject onPressOut', '', 'reject')}
                      disabled={actionInProgress}
                      activeOpacity={0.88}
                      hitSlop={HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel={rejectLabel}
                      testID="event-action-reject"
                      onLayout={(event) => recordLayout('rejectButton', event)}
                    >
                      {actionInProgress ? <ActivityIndicator color={colors.red} /> : <Text style={styles.rejectText}>{rejectLabel}</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.primaryButton}
                      onPressIn={() => onDiagnosticTrace('approve onPressIn', '', 'approve')}
                      onPress={() => openPendingAction('approve', canReview)}
                      onPressOut={() => onDiagnosticTrace('approve onPressOut', '', 'approve')}
                      disabled={actionInProgress}
                      activeOpacity={0.88}
                      hitSlop={HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel={approveLabel}
                      testID="event-action-approve"
                      onLayout={(event) => recordLayout('approveButton', event)}
                    >
                      {actionInProgress ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{approveLabel}</Text>}
                    </TouchableOpacity>
                  </View>
                )}
                {canCancel && (
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.secondaryButton, styles.rejectButton]}
                      onPressIn={() => onDiagnosticTrace('cancel onPressIn', '', 'cancel')}
                      onPress={() => openPendingAction('cancel', canCancel)}
                      onPressOut={() => onDiagnosticTrace('cancel onPressOut', '', 'cancel')}
                      disabled={actionInProgress}
                      activeOpacity={0.88}
                      hitSlop={HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel Event"
                      testID="event-action-cancel"
                      onLayout={(event) => recordLayout('cancelButton', event)}
                    >
                      {actionInProgress ? <ActivityIndicator color={colors.red} /> : <Text style={styles.rejectText}>Cancel Event</Text>}
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </DiagnosticLayoutContainer>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  overlayWeb: { justifyContent: 'center', padding: 24 },
  sheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  sheetWeb: { width: '100%', maxWidth: 920, height: '88%', alignSelf: 'center', borderRadius: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  scroll: { flex: 1, minHeight: 0 },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  closeButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  deepLinkBadge: { alignSelf: 'flex-start', marginTop: 7, borderRadius: 999, backgroundColor: colors.coralSoft, color: colors.coral, paddingHorizontal: 10, paddingVertical: 5, fontSize: 11, fontWeight: '900' },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  confirmation: { flexShrink: 0, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 12 },
  confirmationTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  confirmationText: { color: colors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 3 },
  actionMessage: { flexShrink: 0, borderRadius: 8, backgroundColor: colors.redSoft, paddingHorizontal: 12, paddingVertical: 10, marginTop: 10 },
  actionMessageText: { color: colors.red, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  footer: { flexShrink: 0 },
  actions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  touchProbe: { minHeight: 40, borderRadius: 8, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: colors.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  touchProbeText: { color: colors.text, fontSize: 12, fontWeight: '900' },
});
