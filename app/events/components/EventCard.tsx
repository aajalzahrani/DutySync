import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { resolvePremiumWorkflowTone } from '../../appearance/premiumWorkflowTones';
import type { ResolvedAppearance } from '../../appearance/premiumAppearancePolicy';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import Ionicons from '../../icons/DutySyncIonicons';
import { colors, shadow } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import { eventWorkflowStatusLabelForEvent, presentationStatusFor } from '../eventStatus';
import { iconForEventType, type ShiftEvent } from '../eventTypes';
import { eventExperienceColors, eventShiftIdentityColors, EVENT_TOUCH_HIT_SLOP } from '../eventExperienceTokens';

function capitalize(value: unknown) {
  const text = String(value || '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function formatShortDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatArea(value: unknown) {
  const raw = String(value || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    all: 'All',
    cc: 'CC',
    gc: 'GC',
    er: 'ER',
    cctt_bronch: 'CCTT + Bronch',
    ambulatory: 'AMB',
    admin: 'Admin',
    education: 'Education',
    educator9d: 'Education',
    other: 'Other',
  };
  return labels[raw] || capitalize(raw) || '—';
}

function toneFor(item: ShiftEvent, actionRequired: boolean, mode: ResolvedAppearance) {
  if (actionRequired) return resolvePremiumWorkflowTone(mode, 'warning', { bg: colors.amberSoft, fg: eventExperienceColors.amberText, iconBg: '#FFF8E8' });
  const presentation = item.administrativeClosureState === 'closed'
    ? 'closed' : presentationStatusFor(item.status);
  if (presentation === 'rejected' || presentation === 'cancelled') return resolvePremiumWorkflowTone(mode, 'danger', { bg: colors.redSoft, fg: eventExperienceColors.redText, iconBg: '#FFF1F0' });
  if (presentation === 'closed') return resolvePremiumWorkflowTone(mode, 'success', { bg: colors.sageSoft, fg: eventExperienceColors.sageText, iconBg: '#F0F8F3' });
  if (String(item.eventType || '').toLowerCase() === 'code_change') return resolvePremiumWorkflowTone(mode, 'violet', { bg: colors.purpleSoft, fg: colors.purple, iconBg: '#F5F2FF' });
  if (String(item.eventType || '').toLowerCase() === 'overtime' || String(item.eventType || '').toLowerCase() === 'time_owing') {
    return resolvePremiumWorkflowTone(mode, 'info', { bg: colors.blueSoft, fg: colors.blue, iconBg: '#F0F8FD' });
  }
  return resolvePremiumWorkflowTone(mode, 'success', { bg: colors.sageSoft, fg: eventExperienceColors.sageText, iconBg: '#F0F8F3' });
}

function supportingMessage(item: ShiftEvent, actionRequired: boolean) {
  if (actionRequired) {
    const status = String(item.status || '').trim().toLowerCase();
    const nextStep = status === 'schedule_updated_pending_line_manager_followup'
      ? 'Complete follow-up'
      : status === 'schedule_updated_pending_line_manager_closure' || eventWorkflowStatusLabelForEvent(item) === 'Ready to close'
        ? 'Close Event'
        : 'Review and decide';
    return { icon: 'flash-outline', text: nextStep, kind: 'action' as const };
  }
  if (['pending_operation_review', 'pending_line_manager_approval'].includes(String(item.status || '').trim().toLowerCase())) {
    return { icon: 'time-outline', text: 'Waiting for review', kind: 'waiting' as const };
  }
  if (item.eventType === 'code_change' && item.newShiftCode) {
    return { icon: 'swap-horizontal-outline', text: `${item.originalShiftCode || 'Current'} → ${item.newShiftCode}`, kind: 'code' as const };
  }
  return null;
}

export function EventCard({
  item,
  actionRequired,
  onPress,
  onLongPress,
  selectionMode = false,
  selected = false,
  featured = false,
  inTimeline = false,
}: {
  item: ShiftEvent;
  actionRequired: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  featured?: boolean;
  inTimeline?: boolean;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventCard);
  const styles = appearance.styles;
  const endDate = resolveEventEndDate(item);
  const duration = resolveEventDurationDays(item);
  const statusLabel = eventWorkflowStatusLabelForEvent(item, actionRequired);
  const tone = toneFor(item, actionRequired, appearance.resolved);
  const supporting = supportingMessage(item, actionRequired);
  const dateLabel = item.startDate === endDate
    ? formatShortDate(item.startDate)
    : `${formatShortDate(item.startDate)}–${formatShortDate(endDate)}`;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityState={selectionMode ? {selected} : undefined}
      hitSlop={EVENT_TOUCH_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={`${selectionMode ? (selected ? 'Selected, ' : 'Select, ') : ''}${item.eventTypeLabel || 'Shift Event'} for ${item.employeeName}, ${item.startDate} to ${endDate}, ${statusLabel}`}
      style={[styles.touchable, featured && styles.featuredTouchable]}
    >
      <View style={[styles.card, featured && styles.featuredCard, selected && { borderWidth: 2, borderColor: appearance.color(colors.coral, 'accent') }]}>
        <View style={[styles.accentRail, { backgroundColor: tone.fg }]} />
        <View style={styles.content}>
          {featured && (
            <View style={styles.featuredHeading}>
              <View style={styles.featuredHeadingDot} />
              <Text style={styles.featuredHeadingText}>YOUR NEXT STEP</Text>
              <Text style={styles.featuredHeadingHint}>Priority review</Text>
            </View>
          )}
          <View style={styles.head}>
            <View style={[styles.icon, { backgroundColor: tone.iconBg }]}>
              <Ionicons name={iconForEventType(item.eventType) as any} size={20} color={tone.fg} />
            </View>
            <View style={styles.textColumn}>
              <Text style={styles.title}>{item.eventTypeLabel || 'Shift Event'}</Text>
              <Text style={styles.subtitle}>{item.employeeName}{item.employeeId ? ` · ${item.employeeId}` : ''}</Text>
            </View>
            {selectionMode
              ? <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={23} color={selected ? appearance.color(colors.coral, 'accent') : appearance.color(eventExperienceColors.mutedText, 'secondary')} />
              : <Ionicons name="chevron-forward" size={18} color={appearance.color(eventExperienceColors.mutedText, 'secondary')} />}
          </View>

          <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
            <View style={[styles.statusDot, { backgroundColor: tone.fg }]} />
            <Text style={[styles.statusText, { color: tone.fg }]}>{statusLabel}</Text>
          </View>

          <View style={styles.metaRow}>
            {(!inTimeline || item.startDate !== endDate) && <Meta icon="calendar-outline" text={dateLabel} />}
            {String(item.eventType || '').toLowerCase() !== 'code_change' && <Meta icon="time-outline" text={`${duration} ${duration === 1 ? 'day' : 'days'}`} />}
            {!inTimeline && <Meta
              icon={String(item.shift || '').toLowerCase() === 'night' ? 'moon-outline' : 'sunny-outline'}
              text={item.shift ? capitalize(item.shift) : 'No shift'}
              tone={String(item.shift || '').toLowerCase() === 'night' ? 'night' : 'day'}
            />}
            <Meta icon="business-outline" text={formatArea(item.area)} />
          </View>

          {supporting && (supporting.kind !== 'waiting' || !/review/i.test(statusLabel)) && !(featured && !selectionMode && supporting.kind === 'action') && (
            <View style={[styles.supporting, supporting.kind === 'action' ? styles.supportingAction
              : supporting.kind === 'waiting' ? styles.supportingWaiting : styles.supportingCode]}>
              <Ionicons name={supporting.icon as any} size={15} color={supporting.kind === 'waiting' ? appearance.color(eventExperienceColors.mutedText, 'secondary') : tone.fg} />
              <Text style={[styles.supportingText, { color: supporting.kind === 'waiting' ? appearance.color(eventExperienceColors.mutedText, 'secondary') : tone.fg }]}>{supporting.text}</Text>
            </View>
          )}
          {featured && !selectionMode && (
            <View style={styles.featuredAction}>
              <Text style={styles.featuredActionText}>{supporting?.text || 'Open Event'}</Text>
              <Ionicons name="arrow-forward" size={17} color={appearance.color(colors.white, 'onAction')} />
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

function Meta({ icon, text, tone }: { icon: any; text: string; tone?: 'day' | 'night' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventCard);
  const styles = appearance.styles;
  const day = tone === 'day';
  const night = tone === 'night';
  const iconColor = night ? eventShiftIdentityColors.night.icon : day ? eventShiftIdentityColors.day.icon : eventExperienceColors.mutedText;
  return (
    <View style={[styles.metaItem, day && styles.metaItemDay, night && styles.metaItemNight]}>
      <Ionicons name={icon} size={14} color={iconColor} />
      <Text style={[styles.metaText, day && styles.metaTextDay, night && styles.metaTextNight]}>{text}</Text>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  touchable: { marginBottom: 9 },
  featuredTouchable: { marginBottom: 15 },
  card: { backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, overflow: 'hidden', flexDirection: 'row', ...shadow.soft },
  featuredCard: { borderColor: colors.coral, borderRadius: 22, backgroundColor: colors.white },
  accentRail: { width: 4, alignSelf: 'stretch', opacity: 0.72 },
  content: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 9 },
  featuredHeading: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },
  featuredHeadingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.coral },
  featuredHeadingText: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  featuredHeadingHint: { color: eventExperienceColors.mutedText, fontSize: 11, fontWeight: '700', marginLeft: 'auto' },
  featuredAction: { alignSelf: 'flex-start', minHeight: 37, borderRadius: 12, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, marginTop: 11 },
  featuredActionText: { color: colors.white, fontSize: 12, fontWeight: '900' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  icon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  textColumn: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', letterSpacing: -0.2, flexShrink: 1 },
  subtitle: { color: eventExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 1, flexShrink: 1 },
  statusPill: { alignSelf: 'flex-start', minHeight: 27, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  statusDot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  statusText: { fontSize: 11.5, lineHeight: 15, fontWeight: '900', flexShrink: 1 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 5, marginTop: 7 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 23 },
  metaItemDay: { borderRadius: 999, backgroundColor: eventShiftIdentityColors.day.background, paddingHorizontal: 7 },
  metaItemNight: { borderRadius: 999, backgroundColor: eventShiftIdentityColors.night.background, paddingHorizontal: 7 },
  metaText: { color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  metaTextDay: { color: eventShiftIdentityColors.day.text, fontWeight: '900' },
  metaTextNight: { color: eventShiftIdentityColors.night.text, fontWeight: '900' },
  supporting: { minHeight: 32, borderRadius: 12, marginTop: 9, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  supportingAction: { backgroundColor: '#FFF8E8' },
  supportingWaiting: { backgroundColor: colors.cream2 },
  supportingCode: { backgroundColor: '#F7F5FF' },
  supportingText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '900' },
});
