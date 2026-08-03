import React from 'react';
import {
  ActivityIndicator,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, shadow } from '../theme';
import { EDUCATIONAL_ATTENDANCE_LABELS } from './educationalActivityDomain';
import { formatEducationalDateTime } from './educationalActivityService';
import {
  AvailableEducationalActivity,
  EducationalActivity,
  EducationalBooking,
  EducationalSession,
} from './educationalActivityTypes';

export function EducationalTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ key: string; label: string }>;
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <View style={styles.tabs}>
      {tabs.map((tab) => (
        <TouchableOpacity
          key={tab.key}
          style={[styles.tab, active === tab.key && styles.tabActive]}
          onPress={() => onChange(tab.key)}
          activeOpacity={0.85}
        >
          <Text style={[styles.tabText, active === tab.key && styles.tabTextActive]}>{tab.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function EducationalActivityCard({
  activity,
  availableActivity,
  session,
  booking,
  onPress,
  footer,
}: {
  activity?: EducationalActivity;
  availableActivity?: AvailableEducationalActivity;
  session?: EducationalSession;
  booking?: EducationalBooking;
  onPress: () => void;
  footer?: React.ReactNode;
}) {
  const title = activity?.title || availableActivity?.title || session?.activityTitle || booking?.activityTitle || 'Educational Activity';
  const type = activity?.activityType || availableActivity?.activityType || session?.activityType || booking?.activityType || 'optional';
  const startsAt = availableActivity?.nextSession.startsAt || session?.startsAt || booking?.startsAt;
  const delivery = activity?.deliveryMode || availableActivity?.deliveryMode || session?.deliveryMode;
  const capacity = session?.capacity;
  const booked = session?.bookedCount;
  const allSessionsFull = !!availableActivity && availableActivity.availableSeatCount <= 0;
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.88}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{title}</Text>
          {!!startsAt && <Text style={styles.cardMeta}>{formatEducationalDateTime(startsAt)}</Text>}
        </View>
        <View style={[styles.badge, type === 'mandatory' ? styles.mandatoryBadge : styles.optionalBadge]}>
          <Text style={[styles.badgeText, type === 'mandatory' ? styles.mandatoryText : styles.optionalText]}>
            {type === 'mandatory' ? 'Mandatory' : 'Optional'}
          </Text>
        </View>
      </View>
      <View style={styles.metaRow}>
        {!!delivery && (
          <View style={styles.metaItem}>
            <Ionicons name={delivery === 'online' ? 'videocam-outline' : delivery === 'blended' ? 'git-merge-outline' : 'location-outline'} size={16} color={colors.mutedText} />
            <Text style={styles.metaText}>{delivery === 'blended' ? 'Blended' : delivery === 'online' ? 'Online' : 'Physical'}</Text>
          </View>
        )}
        {typeof capacity === 'number' && typeof booked === 'number' && (
          <View style={styles.metaItem}>
            <Ionicons name="people-outline" size={16} color={colors.mutedText} />
            <Text style={styles.metaText}>{Math.max(capacity - booked, 0)} seats available</Text>
          </View>
        )}
        {!!availableActivity && (
          <>
            <View style={styles.metaItem}>
              <Ionicons name="calendar-outline" size={16} color={colors.mutedText} />
              <Text style={styles.metaText}>{availableActivity.startDateKey} to {availableActivity.endDateKey}</Text>
            </View>
            {!!availableActivity.speakers.length && (
              <View style={styles.metaItem}>
                <Ionicons name="person-outline" size={16} color={colors.mutedText} />
                <Text style={styles.metaText}>{availableActivity.speakers.join(', ')}</Text>
              </View>
            )}
            <View style={styles.metaItem}>
              <Ionicons name="layers-outline" size={16} color={colors.mutedText} />
              <Text style={styles.metaText}>
                {allSessionsFull
                  ? 'All Sessions Full'
                  : `${availableActivity.availableSeatCount} seats available`}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Ionicons
                name={availableActivity.deliveryMode === 'online' ? 'videocam-outline' : 'location-outline'}
                size={16}
                color={colors.mutedText}
              />
              <Text style={styles.metaText}>
                {availableActivity.deliveryMode === 'online'
                  ? 'Online'
                  : availableActivity.nextSession.location || 'Location pending'}
              </Text>
            </View>
            {!!availableActivity.nextSession.bookingDeadlineAt && (
              <View style={styles.metaItem}>
                <Ionicons name="time-outline" size={16} color={colors.mutedText} />
                <Text style={styles.metaText}>
                  Booking deadline {formatEducationalDateTime(availableActivity.nextSession.bookingDeadlineAt)}
                </Text>
              </View>
            )}
          </>
        )}
        {!!booking && (
          <View style={styles.metaItem}>
            <Ionicons name="checkmark-circle-outline" size={16} color={colors.sage} />
            <Text style={styles.metaText}>
              {booking.status === 'cancelled' ? 'Cancelled' : booking.bookingType === 'extra' ? 'Extra attendee' : 'Booked'}
            </Text>
          </View>
        )}
        {!!booking && (
          <View style={styles.metaItem}>
            <Ionicons name="clipboard-outline" size={16} color={colors.mutedText} />
            <Text style={styles.metaText}>{EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}</Text>
          </View>
        )}
      </View>
      {!!availableActivity && (
        <Text style={styles.cardAction}>{allSessionsFull ? 'Request Attendance' : 'View Sessions'}</Text>
      )}
      {footer}
    </TouchableOpacity>
  );
}

export function EducationalEmpty({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="school-outline" size={30} color={colors.coral} />
      <Text style={styles.emptyTitle}>{title}</Text>
      {!!action && !!onAction && (
        <TouchableOpacity style={styles.secondaryButton} onPress={onAction}>
          <Text style={styles.secondaryButtonText}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EducationalLoading() {
  return <View style={styles.loading}><ActivityIndicator color={colors.coral} /></View>;
}

export function EducationalErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.errorState}>
      <Ionicons name="alert-circle-outline" size={30} color={colors.red} />
      <Text style={styles.errorStateTitle}>{message}</Text>
      <EducationalButton title="Retry" icon="refresh-outline" onPress={onRetry} secondary />
    </View>
  );
}

export function EducationalAlertModal({
  visible,
  title,
  message,
  primaryLabel = 'OK',
  onPrimary,
  secondaryLabel,
  onSecondary,
}: {
  visible: boolean;
  title: string;
  message?: string;
  primaryLabel?: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onSecondary || onPrimary}
    >
      <SafeAreaView style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{title}</Text>
          {!!message && <Text style={styles.modalMessage}>{message}</Text>}
          <View style={styles.modalActions}>
            {!!secondaryLabel && !!onSecondary && (
              <EducationalButton
                title={secondaryLabel}
                onPress={onSecondary}
                secondary
                style={{ flex: 1 }}
              />
            )}
            <EducationalButton title={primaryLabel} onPress={onPrimary} style={{ flex: 1 }} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function EducationalButton({
  title,
  icon,
  onPress,
  disabled,
  secondary,
  destructive,
  style,
  accessibilityLabel,
}: {
  title: string;
  icon?: any;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  destructive?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  return (
    <TouchableOpacity
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        destructive && styles.destructiveButton,
        disabled && styles.buttonDisabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.86}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
    >
      {!!icon && <Ionicons name={icon} size={18} color={secondary ? colors.text : colors.white} />}
      <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{title}</Text>
    </TouchableOpacity>
  );
}

export const educationalStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 120 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 10, marginBottom: 12 },
  panel: { backgroundColor: colors.white, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 14 },
  label: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 7 },
  value: { color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  muted: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(16,33,61,0.16)', borderRadius: 8, minHeight: 48, paddingHorizontal: 13, color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 14 },
  multiline: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { minHeight: 40, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(16,33,61,0.14)', backgroundColor: colors.white, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  chipActive: { borderColor: colors.coral, backgroundColor: colors.coralSoft },
  chipText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  chipTextActive: { color: colors.coral },
  selectedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.lightBorder },
  selectedName: { color: colors.text, fontWeight: '900', fontSize: 14 },
  selectedId: { color: colors.mutedText, fontWeight: '700', fontSize: 12, marginTop: 2 },
  fieldPair: { flexDirection: 'row', gap: 10 },
  fieldHalf: { flex: 1 },
  stepper: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginBottom: 14 },
  stepperButton: { width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  stepperButtonDisabled: { opacity: 0.4 },
  stepperInput: { flex: 1, marginBottom: 0, textAlign: 'center' },
  error: { color: colors.red, fontSize: 13, fontWeight: '800', marginBottom: 8 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  statusBadge: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: colors.sageSoft },
  statusBadgeDanger: { backgroundColor: colors.coralSoft },
  statusBadgeText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  sessionStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  sessionStat: { minWidth: 62, flexGrow: 1, borderRadius: 6, backgroundColor: colors.cream, paddingHorizontal: 8, paddingVertical: 9 },
  sessionStatValue: { color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  sessionStatLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'center', marginTop: 2 },
  attendanceConfirmed: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 8, backgroundColor: colors.sageSoft, padding: 12, marginTop: 10 },
  attendanceConfirmedTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
});

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 5, padding: 4, borderRadius: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 16 },
  tab: { flex: 1, minHeight: 42, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: colors.navy },
  tabText: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  tabTextActive: { color: colors.white },
  card: { backgroundColor: colors.white, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 12, ...shadow.soft },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900', lineHeight: 22 },
  cardMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 5 },
  badge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6 },
  mandatoryBadge: { backgroundColor: colors.coralSoft },
  optionalBadge: { backgroundColor: colors.sageSoft },
  badgeText: { fontSize: 11, fontWeight: '900' },
  mandatoryText: { color: colors.coral },
  optionalText: { color: colors.sage },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 13 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  cardAction: { color: colors.coral, fontSize: 13, fontWeight: '900', marginTop: 13 },
  empty: { alignItems: 'center', justifyContent: 'center', minHeight: 190, backgroundColor: colors.white, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 20 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center', marginTop: 10 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  errorState: { alignItems: 'center', justifyContent: 'center', minHeight: 190, backgroundColor: colors.white, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 20 },
  errorStateTitle: { color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', lineHeight: 21, marginTop: 10 },
  modalBackdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(6,27,53,0.58)' },
  modalCard: { width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: colors.white, borderRadius: 8, padding: 20, ...shadow.soft },
  modalTitle: { color: colors.text, fontSize: 19, fontWeight: '900', lineHeight: 24 },
  modalMessage: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 21, marginTop: 10 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  button: { minHeight: 48, borderRadius: 8, backgroundColor: colors.navy, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: colors.white, fontSize: 14, fontWeight: '900' },
  secondaryButton: { minHeight: 44, borderRadius: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(16,33,61,0.14)', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  destructiveButton: { backgroundColor: colors.red },
});
