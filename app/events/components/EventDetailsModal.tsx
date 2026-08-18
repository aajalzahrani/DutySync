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

import { colors, shadow } from '../../theme';
import { eventExperienceColors } from '../eventExperienceTokens';
import type {
  EventDiagnosticAction,
  EventDiagnosticRecorder,
  EventDiagnosticTraceEntry,
} from '../eventDiagnostics';
import type { ShiftEvent } from '../eventTypes';
import { EventDetailHero, EventDetailSections, EventWorkflowJourney } from './EventDetailExperience';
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

export function EventDetailsModal({
  visible,
  item,
  canReview,
  canCancel,
  canAmend,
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
  onAmend,
  onDiagnosticsEnabledChange,
  onDiagnosticTrace,
  reviewMode,
}: {
  visible: boolean;
  item: ShiftEvent | null;
  canReview: boolean;
  canCancel: boolean;
  canAmend: boolean;
  actionInProgress: boolean;
  actionMessage: string;
  diagnosticsEnabled: boolean;
  diagnosticTrace: EventDiagnosticTraceEntry[];
  currentAction: EventDiagnosticAction;
  actionGuardActive: boolean;
  screenMounted: boolean;
  openedFromNotification: boolean;
  onClose: () => void;
  onApprove: (item: ShiftEvent) => Promise<boolean>;
  onReject: (item: ShiftEvent) => Promise<boolean>;
  onCancel: (item: ShiftEvent) => Promise<boolean>;
  onAmend: (item: ShiftEvent) => void;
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
        previous
        && previous.x === next.x
        && previous.y === next.y
        && previous.width === next.width
        && previous.height === next.height
      ) return current;
      return { ...current, [key]: next };
    });
  }

  function openPendingAction(action: Exclude<PendingAction, null>, allowed: boolean) {
    onDiagnosticTrace(`${action} onPress`, '', action);
    onDiagnosticTrace('precondition evaluation', `allowed=${allowed} disabled=${actionInProgress} visible=${visible}`, action);
    if (!allowed || actionInProgress) return;
    setPendingAction(action);
    onDiagnosticTrace('confirmation opened', '', action);
  }

  async function confirmPendingAction() {
    const action = pendingAction;
    onDiagnosticTrace('confirmation button onPress', '', action || '');
    onDiagnosticTrace('confirmation accepted', '', action || '');
    setPendingAction(null);
    const succeeded = action === 'approve'
      ? await onApprove(item)
      : action === 'reject'
        ? await onReject(item)
        : action === 'cancel'
          ? await onCancel(item)
          : false;
    if (succeeded) onClose();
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
            { paddingTop: Math.max(14, insets.top + 4), paddingBottom: Math.max(14, insets.bottom + 8) },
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
              <Text style={styles.kicker}>SHIFT EVENT DETAILS</Text>
              <Text style={styles.headerTitle}>Operational workflow</Text>
              {openedFromNotification && <Text style={styles.deepLinkBadge}>Opened from notification</Text>}
            </Pressable>
            <TouchableOpacity style={styles.closeButton} onPress={onClose} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close Event details">
              <Ionicons name="close" size={23} color={colors.text} />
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
            contentContainerStyle={styles.scrollContent}
            onTouchStart={() => onDiagnosticTrace('ScrollView touchStart')}
            onLayout={(event) => recordLayout('scrollView', event)}
          >
            <DiagnosticLayoutContainer enabled={diagnosticsEnabled} onLayout={(event) => recordLayout('scrollContent', event)}>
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
              <EventDetailHero item={item} actionRequired={canReview} />
              <EventWorkflowJourney item={item} />
              <EventDetailSections item={item} />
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
              <View style={styles.confirmation} testID="event-action-confirmation" onLayout={(event) => recordLayout('confirmationOverlay', event)}>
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
                      ? <ActivityIndicator color={pendingAction === 'approve' ? colors.white : colors.red} />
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
                      {actionInProgress ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryText}>{approveLabel}</Text>}
                    </TouchableOpacity>
                  </View>
                )}
                {canAmend && (
                  <TouchableOpacity
                    style={styles.amendButton}
                    onPress={() => onAmend(item)}
                    disabled={actionInProgress}
                    activeOpacity={0.86}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: actionInProgress }}
                    accessibilityLabel="Amend Event"
                    testID="event-action-amend"
                  >
                    <View style={styles.amendIcon}><Ionicons name="create-outline" size={17} color={colors.purple} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.amendTitle}>Amend Event</Text>
                      <Text style={styles.amendSub}>Atomic update · Revision {Math.max(1, Number(item.operationalRevision) || 1)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.purple} />
                  </TouchableOpacity>
                )}
                {canCancel && (
                  <TouchableOpacity
                    style={styles.cancelLink}
                    onPressIn={() => onDiagnosticTrace('cancel onPressIn', '', 'cancel')}
                    onPress={() => openPendingAction('cancel', canCancel)}
                    onPressOut={() => onDiagnosticTrace('cancel onPressOut', '', 'cancel')}
                    disabled={actionInProgress}
                    activeOpacity={0.75}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel Event"
                    testID="event-action-cancel"
                    onLayout={(event) => recordLayout('cancelButton', event)}
                  >
                    <Text style={styles.cancelLinkText}>Cancel Event</Text>
                  </TouchableOpacity>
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
  overlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.5)', justifyContent: 'flex-end' },
  overlayWeb: { justifyContent: 'center', padding: 24 },
  sheet: { height: '94%', backgroundColor: colors.cream, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.lightBorder },
  sheetWeb: { width: '100%', maxWidth: 920, height: '90%', alignSelf: 'center', borderRadius: 24 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: 12 },
  kicker: { color: eventExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  headerTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  closeButton: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  deepLinkBadge: { alignSelf: 'flex-start', marginTop: 6, borderRadius: 999, backgroundColor: colors.coralSoft, color: colors.coral, paddingHorizontal: 10, paddingVertical: 5, fontSize: 10, fontWeight: '900' },
  confirmation: { flexShrink: 0, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 12 },
  confirmationTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  confirmationText: { color: eventExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  actionMessage: { flexShrink: 0, borderRadius: 14, backgroundColor: colors.redSoft, paddingHorizontal: 12, paddingVertical: 10, marginTop: 8 },
  actionMessageText: { color: colors.red, fontSize: 12, lineHeight: 17, fontWeight: '800' },
  footer: { flexShrink: 0, paddingTop: 8 },
  actions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 8 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  primaryText: { color: colors.white, fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.white, borderColor: 'rgba(228,82,74,0.38)' },
  rejectText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  amendButton: { minHeight: 58, borderRadius: 20, backgroundColor: '#F8F6FF', borderWidth: 1, borderColor: 'rgba(102,81,199,0.24)', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  amendIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  amendTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  amendSub: { color: eventExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 2 },
  cancelLink: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelLinkText: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '900' },
  touchProbe: { minHeight: 40, borderRadius: 12, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: colors.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  touchProbeText: { color: colors.text, fontSize: 12, fontWeight: '900' },
});
