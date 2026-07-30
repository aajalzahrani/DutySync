import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FieldRow, PremiumCard, StatusBadge, formatDateTime, formatHumanDate } from '../../DutySyncUI';
import { colors } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import { presentationStatusLabel } from '../eventStatus';
import type { ShiftEvent } from '../eventTypes';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };
type PendingAction = 'approve' | 'reject' | 'cancel' | null;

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
  openedFromNotification,
  onClose,
  onApprove,
  onReject,
  onCancel,
  reviewMode,
}: {
  visible: boolean;
  item: ShiftEvent | null;
  canReview: boolean;
  canCancel: boolean;
  actionInProgress: boolean;
  actionMessage: string;
  openedFromNotification: boolean;
  onClose: () => void;
  onApprove: (item: ShiftEvent) => void;
  onReject: (item: ShiftEvent) => void;
  onCancel: (item: ShiftEvent) => void;
  reviewMode: 'line_manager' | 'operation';
}) {
  const insets = useSafeAreaInsets();
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  useEffect(() => {
    setPendingAction(null);
  }, [visible, item?.id]);

  if (!item) return null;
  const approveLabel = reviewMode === 'line_manager' ? 'LM Approve' : 'Approve';
  const rejectLabel = reviewMode === 'line_manager' ? 'LM Reject' : 'Reject';
  const pendingLabel = pendingAction === 'approve'
    ? approveLabel
    : pendingAction === 'reject'
      ? rejectLabel
      : 'Cancel Event';

  function confirmPendingAction() {
    const action = pendingAction;
    setPendingAction(null);
    if (action === 'approve') onApprove(item);
    if (action === 'reject') onReject(item);
    if (action === 'cancel') onCancel(item);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(18, insets.bottom + 12) }]}>
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>{item.eventTypeLabel || 'Shift Event'}</Text>
              <Text style={styles.subtitle}>{item.employeeName}</Text>
              {openedFromNotification && <Text style={styles.deepLinkBadge}>Opened from notification</Text>}
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={onClose} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close Event details">
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 12 }}
          >
            <PremiumCard>
              <View style={{ marginBottom: 8 }}>
                <StatusBadge status={presentationStatusLabel(item.status)} />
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

          {!!actionMessage && (
            <View style={styles.actionMessage} accessibilityLiveRegion="polite">
              <Text style={styles.actionMessageText}>{actionMessage}</Text>
            </View>
          )}

          {!!pendingAction ? (
            <View style={styles.confirmation} testID="event-action-confirmation">
              <Text style={styles.confirmationTitle}>{pendingLabel}?</Text>
              <Text style={styles.confirmationText}>Confirm this action for {item.employeeName}.</Text>
              <View style={styles.actions}>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => setPendingAction(null)}
                  disabled={actionInProgress}
                  activeOpacity={0.88}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Back from Event confirmation"
                  testID="event-action-back"
                >
                  <Text style={styles.secondaryText}>Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryButton, pendingAction !== 'approve' && styles.rejectButton]}
                  onPress={confirmPendingAction}
                  disabled={actionInProgress}
                  activeOpacity={0.88}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm ${pendingLabel}`}
                  testID={`event-action-confirm-${pendingAction}`}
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
                    onPress={() => setPendingAction('reject')}
                    disabled={actionInProgress}
                    activeOpacity={0.88}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel={rejectLabel}
                    testID="event-action-reject"
                  >
                    {actionInProgress ? <ActivityIndicator color={colors.red} /> : <Text style={styles.rejectText}>{rejectLabel}</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={() => setPendingAction('approve')}
                    disabled={actionInProgress}
                    activeOpacity={0.88}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel={approveLabel}
                    testID="event-action-approve"
                  >
                    {actionInProgress ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{approveLabel}</Text>}
                  </TouchableOpacity>
                </View>
              )}
              {canCancel && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.secondaryButton, styles.rejectButton]}
                    onPress={() => setPendingAction('cancel')}
                    disabled={actionInProgress}
                    activeOpacity={0.88}
                    hitSlop={HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel Event"
                    testID="event-action-cancel"
                  >
                    {actionInProgress ? <ActivityIndicator color={colors.red} /> : <Text style={styles.rejectText}>Cancel Event</Text>}
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  sheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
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
  actions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectText: { color: colors.red, fontSize: 15, fontWeight: '900' },
});
