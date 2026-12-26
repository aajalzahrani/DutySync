import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import { resolveReviewedNoticeTone } from '../appearance/reviewedNoticeAppearance';
import React from 'react';
import {
  ActivityIndicator,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { LinearGradient } from 'expo-linear-gradient';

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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {tabs.map((tab) => (
        <TouchableOpacity
          key={tab.key}
          style={[styles.tab, active === tab.key && styles.tabActive]}
          onPress={() => onChange(tab.key)}
          activeOpacity={0.85}
          accessibilityRole="tab"
          accessibilityState={{ selected: active === tab.key }}
          accessibilityLabel={tab.label}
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  const title = activity?.title || availableActivity?.title || session?.activityTitle || booking?.activityTitle || 'Educational Activity';
  const type = activity?.activityType || availableActivity?.activityType || session?.activityType || booking?.activityType || 'optional';
  const startsAt = availableActivity?.nextSession.startsAt || session?.startsAt || booking?.startsAt;
  const delivery = activity?.deliveryMode || availableActivity?.deliveryMode || session?.deliveryMode;
  const capacity = session?.capacity;
  const booked = session?.bookedCount;
  const allSessionsFull = availableActivity?.availabilityState === 'all_full';
  const registrationMode = availableActivity?.registrationMode || 'self_booking';
  const capacityPolicy = availableActivity?.nextSession.capacityPolicy || 'approved_overbooking';
  const registrationPresentation = !availableActivity ? null
    : registrationMode === 'auto_enroll'
      ? {
        icon: 'flash-outline' as const,
        title: 'Automatic enrollment',
        detail: 'No booking action is required. Your enrollment is processed automatically.',
        tone: styles.registrationManaged,
        iconTone: styles.registrationManagedIcon,
      }
      : registrationMode === 'manager_assignment'
        ? {
          icon: 'people-outline' as const,
          title: 'Managed assignment',
          detail: 'The activity organizer manages participant assignment.',
          tone: styles.registrationManaged,
          iconTone: styles.registrationManagedIcon,
        }
        : allSessionsFull
          ? capacityPolicy === 'waitlist'
            ? {
              icon: 'hourglass-outline' as const,
              title: 'Waitlist available',
              detail: 'All regular seats are full. Open the activity to join the queue.',
              tone: styles.registrationWaitlist,
              iconTone: styles.registrationWaitlistIcon,
            }
            : capacityPolicy === 'approved_overbooking'
              ? {
                icon: 'person-add-outline' as const,
                title: 'Capacity request available',
                detail: 'Regular seats are full. You may request approved extra attendance.',
                tone: styles.registrationWaitlist,
                iconTone: styles.registrationWaitlistIcon,
              }
              : {
                icon: 'lock-closed-outline' as const,
                title: 'Capacity reached',
                detail: 'All sessions are currently full.',
                tone: styles.registrationClosed,
                iconTone: styles.registrationClosedIcon,
              }
          : {
            icon: availableActivity.structureMode === 'multi_session_course'
              ? 'layers-outline' as const
              : 'calendar-outline' as const,
            title: availableActivity.structureMode === 'multi_session_course'
              ? 'Full course registration'
              : 'Session booking available',
            detail: availableActivity.structureMode === 'multi_session_course'
              ? 'One registration reserves every required course session.'
              : 'Choose the session that fits your schedule.',
            tone: styles.registrationOpen,
            iconTone: styles.registrationOpenIcon,
          };
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.88}>
      <View style={[styles.cardAccent, type === 'mandatory' ? styles.cardAccentMandatory : styles.cardAccentOptional]} />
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
      {!!registrationPresentation && (
        <View style={[styles.registrationStrip, registrationPresentation.tone]}>
          <View style={[styles.registrationIcon, registrationPresentation.iconTone]}>
            <Ionicons name={registrationPresentation.icon} size={17} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.registrationTitle}>{registrationPresentation.title}</Text>
            <Text style={styles.registrationDetail}>{registrationPresentation.detail}</Text>
          </View>
        </View>
      )}
      <View style={styles.metaRow}>
        {!!delivery && (
          <View style={styles.metaItem}>
            <Ionicons name={delivery === 'online' ? 'videocam-outline' : delivery === 'blended' ? 'git-merge-outline' : 'location-outline'} size={16} color={appearance.color(colors.mutedText, 'secondary')} />
            <Text style={styles.metaText}>{delivery === 'blended' ? 'Blended' : delivery === 'online' ? 'Online' : 'Physical'}</Text>
          </View>
        )}
        {typeof capacity === 'number' && typeof booked === 'number' && (
          <View style={styles.metaItem}>
            <Ionicons name="people-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
            <Text style={styles.metaText}>{Math.max(capacity - booked, 0)} seats available</Text>
          </View>
        )}
        {!!availableActivity && (
          <>
            <View style={styles.metaItem}>
              <Ionicons name="calendar-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
              <Text style={styles.metaText}>{availableActivity.startDateKey} to {availableActivity.endDateKey}</Text>
            </View>
            {!!availableActivity.speakers.length && (
              <View style={styles.metaItem}>
                <Ionicons name="person-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
                <Text style={styles.metaText}>{availableActivity.speakers.join(', ')}</Text>
              </View>
            )}
            <View style={styles.metaItem}>
              <Ionicons name="school-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
              <Text style={styles.metaText}>
                {availableActivity.structureMode === 'multi_session_course'
                  ? `Multi-session Course · ${availableActivity.registrationMode === 'auto_enroll' ? 'Auto Enroll' : availableActivity.registrationMode === 'manager_assignment' ? 'Manager Assignment' : 'Self Booking'}`
                  : 'Repeated Offering · Choose one Session'}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Ionicons
                name={availableActivity.deliveryMode === 'online' ? 'videocam-outline' : 'location-outline'}
                size={16}
                color={appearance.color(colors.mutedText, 'secondary')}
              />
              <Text style={styles.metaText}>
                {availableActivity.deliveryMode === 'online'
                  ? 'Online'
                  : availableActivity.nextSession.location || 'Location pending'}
              </Text>
            </View>
            {!!availableActivity.nextSession.bookingDeadlineAt && (
              <View style={styles.metaItem}>
                <Ionicons name="time-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
                <Text style={styles.metaText}>
                  Booking deadline {formatEducationalDateTime(availableActivity.nextSession.bookingDeadlineAt)}
                </Text>
              </View>
            )}
          </>
        )}
        {!!booking && (
          <View style={styles.metaItem}>
            <Ionicons name="checkmark-circle-outline" size={16} color={appearance.color(colors.sage, 'success')} />
            <Text style={styles.metaText}>
              {booking.status === 'cancelled'
                ? 'Cancelled'
                : booking.structureMode === 'multi_session_course'
                  ? 'Course Registration'
                  : booking.bookingType === 'extra' ? 'Extra attendee' : 'Booked'}
            </Text>
          </View>
        )}
        {!!booking && (
          <View style={styles.metaItem}>
            <Ionicons name="clipboard-outline" size={16} color={appearance.color(colors.mutedText, 'secondary')} />
            <Text style={styles.metaText}>{EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}</Text>
          </View>
        )}
      </View>
      {!!availableActivity && (
        <Text style={styles.cardAction}>
          {registrationMode === 'auto_enroll'
            ? 'View Enrollment Details'
            : registrationMode === 'manager_assignment'
              ? 'View Assignment Details'
              : allSessionsFull
                ? 'View Capacity Options'
                : availableActivity.structureMode === 'multi_session_course' ? 'View Full Course' : 'View Sessions'}
        </Text>
      )}
      {footer}
    </TouchableOpacity>
  );
}

export function EducationalStudioEntryCard({ onPress }: { onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return (
    <TouchableOpacity activeOpacity={0.88} onPress={onPress} style={styles.studioShell}>
      <LinearGradient
        colors={['#071B38', '#173E74', '#5A4FC4']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View style={styles.studioOrb} />
      <View style={styles.studioIcon}>
        <Ionicons name="construct-outline" size={22} color={colors.white} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.studioKicker}>ACTIVITY STUDIO</Text>
        <Text style={styles.studioTitle}>Build, publish and operate</Text>
        <Text style={styles.studioDetail}>Manage activities, sessions, attendance and reports.</Text>
      </View>
      <View style={styles.studioArrow}>
        <Ionicons name="arrow-forward" size={18} color={colors.white} />
      </View>
    </TouchableOpacity>
  );
}

export function EducationalEmpty({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return (
    <View style={styles.empty}>
      <Ionicons name="school-outline" size={30} color={appearance.color(colors.coral, 'accent')} />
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return <View style={styles.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /></View>;
}

export function EducationalErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return (
    <View style={styles.errorState}>
      <Ionicons name="alert-circle-outline" size={30} color={appearance.color(colors.red, 'danger')} />
      <Text style={styles.errorStateTitle}>{message}</Text>
      <EducationalButton title="Retry" icon="refresh-outline" onPress={onRetry} secondary />
    </View>
  );
}

type EducationalNoticeTone = {
  label: string;
  icon: string;
  background: string;
  foreground: string;
  border: string;
};

function educationalNoticeTone(title: string, message = ''): EducationalNoticeTone {
  const content = `${title} ${message}`.toLowerCase();
  if (/\b(failed|could not|error)\b/.test(content)) {
    return { label: 'ACTION REQUIRED', icon: 'warning-outline', background: '#FFEAE7', foreground: '#B83A34', border: '#F5C8C3' };
  }
  if (/\b(unavailable|required|review|select|missing|invalid|already)\b/.test(content)) {
    return { label: 'CHECK DETAILS', icon: 'alert-circle-outline', background: '#FFF3DF', foreground: '#9B5500', border: '#F3D7AA' };
  }
  if (/\b(confirmed|reserved|saved|published|assigned|completed|updated|cancelled|withdrawn|removed|sent|refreshed|processed|added|created|deleted|replaced|reset|applied)\b/.test(content)) {
    return { label: 'LEARNING UPDATED', icon: 'checkmark-circle-outline', background: '#E8F6EE', foreground: '#2B7655', border: '#CBE8D8' };
  }
  return { label: 'LEARNING NOTICE', icon: 'school-outline', background: '#EEEAFE', foreground: '#6651C7', border: '#DCD5F7' };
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  const tone = resolveReviewedNoticeTone(educationalNoticeTone(title, message), appearance.palette, appearance.resolved);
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
        <View style={styles.modalCard} accessibilityViewIsModal importantForAccessibility="yes">
          <View style={styles.modalAccentRail}>
            <View style={[styles.modalAccentRailFill, { backgroundColor: tone.foreground }]} />
          </View>
          <ScrollView
            style={styles.modalBodyScroll}
            contentContainerStyle={styles.modalBodyContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalVisualStage, { backgroundColor: tone.background, borderColor: tone.border }]}>
                <View style={[styles.modalVisualOrb, { borderColor: tone.border }]} />
                <View style={[styles.modalVisualDot, { backgroundColor: tone.foreground }]} />
                <View style={[styles.modalIconWrap, { borderColor: tone.border }]}>
                  <Ionicons name={tone.icon as any} size={27} color={tone.foreground} />
                </View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.modalKicker, { color: tone.foreground }]}>{tone.label}</Text>
                <Text style={styles.modalTitle}>{title}</Text>
              </View>
            </View>
            {!!message && <Text style={styles.modalMessage}>{message}</Text>}
          </ScrollView>
          <View style={styles.modalActions}>
            {!!secondaryLabel && !!onSecondary && (
              <EducationalButton
                title={secondaryLabel}
                onPress={onSecondary}
                secondary
                style={styles.modalActionButton}
              />
            )}
            <EducationalButton title={primaryLabel} onPress={onPrimary} style={styles.modalActionButton} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function EducationalHubSkeleton({ count = 3 }: { count?: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
  return (
    <View accessibilityLabel="Loading Educational Activities">
      {Array.from({ length: Math.max(count, 1) }).map((_, index) => (
        <View key={`educational-skeleton-${index}`} style={styles.skeletonCard}>
          <View style={styles.skeletonAccent} />
          <View style={styles.skeletonTopRow}>
            <View style={styles.skeletonIcon} />
            <View style={styles.skeletonBadge} />
          </View>
          <View style={styles.skeletonTitle} />
          <View style={styles.skeletonLineWide} />
          <View style={styles.skeletonLineShort} />
        </View>
      ))}
    </View>
  );
}

export function EducationalButton({
  title,
  icon,
  onPress,
  disabled,
  loading,
  secondary,
  destructive,
  style,
  accessibilityLabel,
}: {
  title: string;
  icon?: any;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  secondary?: boolean;
  destructive?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationalUI);
  const styles = appearance.styles;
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
      disabled={disabled || loading}
      activeOpacity={0.86}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
    >
      {loading
        ? <ActivityIndicator size="small" color={secondary ? appearance.color(colors.text, 'text') : colors.white} />
        : !!icon && <Ionicons name={icon} size={18} color={secondary ? appearance.color(colors.text, 'text') : colors.white} />}
      <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{title}</Text>
    </TouchableOpacity>
  );
}

export function useEducationalStyles() {
  return useReviewedSurface(educationalStyles, reviewedSurfaceSpecs.educationalShared).styles;
}

export const educationalStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 120 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 10, marginBottom: 12 },
  panel: { backgroundColor: colors.white, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 14 },
  label: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 7 },
  value: { color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  muted: { color: '#5F6C80', fontSize: 13, fontWeight: '700', lineHeight: 18 },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(16,33,61,0.16)', borderRadius: 8, minHeight: 48, paddingHorizontal: 13, color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 14 },
  multiline: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(16,33,61,0.14)', backgroundColor: colors.white, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  chipActive: { borderColor: colors.coral, backgroundColor: colors.coralSoft },
  chipText: { color: '#5F6C80', fontSize: 13, fontWeight: '800' },
  chipTextActive: { color: colors.coral },
  selectedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.lightBorder },
  selectedName: { color: colors.text, fontWeight: '900', fontSize: 14 },
  selectedId: { color: '#5F6C80', fontWeight: '700', fontSize: 12.5, marginTop: 2 },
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
  sessionStatLabel: { color: '#5F6C80', fontSize: 11.5, fontWeight: '800', textAlign: 'center', marginTop: 2 },
  attendanceConfirmed: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 8, backgroundColor: colors.sageSoft, padding: 12, marginTop: 10 },
  attendanceConfirmedTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
});

const baseReviewedStyles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 5, padding: 4, borderRadius: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 16 },
  tab: { flex: 1, minHeight: 46, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabActive: { backgroundColor: colors.navy },
  tabText: { color: '#5F6C80', fontSize: 12.5, fontWeight: '900', textAlign: 'center' },
  tabTextActive: { color: colors.white },
  card: { position: 'relative', overflow: 'hidden', backgroundColor: colors.white, borderRadius: 20, padding: 16, paddingLeft: 19, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 12, ...shadow.soft },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  cardAccentMandatory: { backgroundColor: colors.coral },
  cardAccentOptional: { backgroundColor: colors.sage },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900', lineHeight: 22 },
  cardMeta: { color: '#5F6C80', fontSize: 13, fontWeight: '700', marginTop: 5 },
  badge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999 },
  mandatoryBadge: { backgroundColor: colors.coralSoft },
  optionalBadge: { backgroundColor: colors.sageSoft },
  badgeText: { fontSize: 11, fontWeight: '900' },
  mandatoryText: { color: colors.coral },
  optionalText: { color: colors.sage },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 13 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { color: '#5F6C80', fontSize: 12.5, fontWeight: '800' },
  cardAction: { color: colors.coral, fontSize: 13, fontWeight: '900', marginTop: 13 },
  registrationStrip: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 11, marginTop: 13, borderWidth: 1 },
  registrationOpen: { backgroundColor: '#F2F8FF', borderColor: '#D8E9FF' },
  registrationManaged: { backgroundColor: '#F4F1FF', borderColor: '#E3DCFF' },
  registrationWaitlist: { backgroundColor: '#FFF7E8', borderColor: '#FFE2AA' },
  registrationClosed: { backgroundColor: '#FFF0F0', borderColor: '#FFD1D1' },
  registrationIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  registrationOpenIcon: { backgroundColor: colors.blue },
  registrationManagedIcon: { backgroundColor: colors.purple },
  registrationWaitlistIcon: { backgroundColor: colors.amber },
  registrationClosedIcon: { backgroundColor: colors.red },
  registrationTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  registrationDetail: { color: '#5F6C80', fontSize: 12, fontWeight: '700', lineHeight: 16, marginTop: 2 },
  studioShell: { minHeight: 112, borderRadius: 22, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16, marginBottom: 14, ...shadow.soft },
  studioOrb: { position: 'absolute', width: 140, height: 140, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', right: -42, top: -68 },
  studioIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  studioKicker: { color: 'rgba(255,255,255,0.62)', fontSize: 10, fontWeight: '900', letterSpacing: 1.05 },
  studioTitle: { color: colors.white, fontSize: 17, fontWeight: '900', letterSpacing: -0.3, marginTop: 3 },
  studioDetail: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '700', lineHeight: 15, marginTop: 4 },
  studioArrow: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  empty: { alignItems: 'center', justifyContent: 'center', minHeight: 190, backgroundColor: colors.white, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 20 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center', marginTop: 10 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  errorState: { alignItems: 'center', justifyContent: 'center', minHeight: 190, backgroundColor: colors.white, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 20 },
  errorStateTitle: { color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', lineHeight: 21, marginTop: 10 },
  modalBackdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 24, backgroundColor: 'rgba(6,27,53,0.64)' },
  modalCard: { width: '100%', maxWidth: 460, maxHeight: '100%', alignSelf: 'center', backgroundColor: '#FFFDFC', borderRadius: 28, borderWidth: 1, borderColor: 'rgba(16,33,61,0.10)', padding: 18, overflow: 'hidden', ...shadow.soft },
  modalAccentRail: { position: 'absolute', left: 30, right: 30, top: 0, height: 3, borderBottomLeftRadius: 999, borderBottomRightRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(16,33,61,0.04)' },
  modalAccentRailFill: { flex: 1, opacity: 0.9 },
  modalBodyScroll: { flexShrink: 1 },
  modalBodyContent: { flexGrow: 0, paddingTop: 4 },
  modalHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 },
  modalVisualStage: { width: 72, height: 72, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
  modalVisualOrb: { position: 'absolute', width: 66, height: 66, borderRadius: 999, borderWidth: 1, right: -29, top: -25 },
  modalVisualDot: { position: 'absolute', width: 8, height: 8, borderRadius: 999, left: 11, top: 11, opacity: 0.82 },
  modalIconWrap: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1 },
  modalKicker: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.9, marginBottom: 4 },
  modalTitle: { color: colors.text, fontSize: 21, fontWeight: '900', lineHeight: 27, letterSpacing: -0.3 },
  modalMessage: { color: '#5F6B7C', fontSize: 15, fontWeight: '700', lineHeight: 22, marginTop: 16, paddingHorizontal: 2 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  modalActionButton: { minWidth: 112, minHeight: 48, borderRadius: 15, marginTop: 0 },
  button: { minHeight: 48, borderRadius: 8, backgroundColor: colors.navy, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonDisabled: { opacity: 0.45 },
  skeletonCard: { backgroundColor: colors.white, borderRadius: 14, padding: 17, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 14, overflow: 'hidden' },
  skeletonAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: 'rgba(90,79,196,0.24)' },
  skeletonTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  skeletonIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(16,33,61,0.08)' },
  skeletonBadge: { width: 76, height: 22, borderRadius: 11, backgroundColor: 'rgba(90,79,196,0.10)' },
  skeletonTitle: { width: '68%', height: 18, borderRadius: 9, backgroundColor: 'rgba(16,33,61,0.12)', marginBottom: 13 },
  skeletonLineWide: { width: '88%', height: 12, borderRadius: 6, backgroundColor: 'rgba(16,33,61,0.07)', marginBottom: 9 },
  skeletonLineShort: { width: '48%', height: 12, borderRadius: 6, backgroundColor: 'rgba(16,33,61,0.07)' },
  buttonText: { color: colors.white, fontSize: 14, fontWeight: '900' },
  secondaryButton: { minHeight: 44, borderRadius: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(16,33,61,0.14)', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  destructiveButton: { backgroundColor: colors.red },
});
