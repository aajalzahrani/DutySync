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

function toneFor(item: ShiftEvent, actionRequired: boolean) {
  if (actionRequired) return { bg: colors.amberSoft, fg: eventExperienceColors.amberText, iconBg: colors.amberSoft };
  const presentation = presentationStatusFor(item.status);
  if (presentation === 'rejected' || presentation === 'cancelled') return { bg: colors.redSoft, fg: eventExperienceColors.redText, iconBg: colors.redSoft };
  if (presentation === 'closed') return { bg: colors.sageSoft, fg: eventExperienceColors.sageText, iconBg: colors.sageSoft };
  if (String(item.eventType || '').toLowerCase() === 'code_change') return { bg: colors.purpleSoft, fg: colors.purple, iconBg: colors.purpleSoft };
  if (String(item.eventType || '').toLowerCase() === 'overtime' || String(item.eventType || '').toLowerCase() === 'time_owing') {
    return { bg: colors.blueSoft, fg: colors.blue, iconBg: colors.blueSoft };
  }
  return { bg: colors.sageSoft, fg: eventExperienceColors.sageText, iconBg: colors.sageSoft };
}

function footerMessage(item: ShiftEvent, actionRequired: boolean) {
  if (actionRequired) return { icon: 'alert-circle-outline', text: 'Action required from your role' } as const;
  if (item.eventType === 'code_change' && item.newShiftCode) {
    return { icon: 'swap-horizontal-outline', text: `${item.originalShiftCode || 'Current'} → ${item.newShiftCode}` } as const;
  }
  const presentation = presentationStatusFor(item.status);
  if (presentation === 'closed') return { icon: 'checkmark-circle-outline', text: 'Workflow closed' } as const;
  if (presentation === 'cancelled') return { icon: 'close-circle-outline', text: 'Event cancelled' } as const;
  if (presentation === 'rejected') return { icon: 'close-circle-outline', text: 'Event rejected' } as const;
  return { icon: 'pulse-outline', text: 'Active operational event' } as const;
}

export function EventCard({
  item,
  actionRequired,
  onPress,
}: {
  item: ShiftEvent;
  actionRequired: boolean;
  onPress: () => void;
}) {
  const endDate = resolveEventEndDate(item);
  const duration = resolveEventDurationDays(item);
  const statusLabel = eventWorkflowStatusLabelForEvent(item, actionRequired);
  const tone = toneFor(item, actionRequired);
  const footer = footerMessage(item, actionRequired);
  const dateLabel = item.startDate === endDate
    ? formatShortDate(item.startDate)
    : `${formatShortDate(item.startDate)}–${formatShortDate(endDate)}`;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      hitSlop={EVENT_TOUCH_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={`${item.eventTypeLabel || 'Shift Event'} for ${item.employeeName}, ${item.startDate} to ${endDate}, ${statusLabel}`}
      style={styles.touchable}
    >
      <View style={styles.card}>
        <View style={styles.head}>
          <View style={[styles.icon, { backgroundColor: tone.iconBg }]}>
            <Ionicons name={iconForEventType(item.eventType) as any} size={23} color={tone.fg} />
          </View>
          <View style={styles.textColumn}>
            <Text style={styles.title} numberOfLines={1}>{item.eventTypeLabel || 'Shift Event'}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>{item.employeeName}</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
            <Text numberOfLines={2} style={[styles.statusText, { color: tone.fg }]}>{statusLabel}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Meta icon="calendar-outline" text={dateLabel} />
          {String(item.eventType || '').toLowerCase() !== 'code_change' && <Meta icon="time-outline" text={`${duration} ${duration === 1 ? 'Day' : 'Days'}`} />}
          <Meta
            icon={String(item.shift || '').toLowerCase() === 'night' ? 'moon-outline' : 'sunny-outline'}
            text={item.shift ? capitalize(item.shift) : 'No Shift'}
            tone={String(item.shift || '').toLowerCase() === 'night' ? 'night' : 'day'}
          />
          <Meta icon="business-outline" text={formatArea(item.area)} />
        </View>

        <View style={[styles.footer, { backgroundColor: tone.bg }]}>
          <View style={styles.footerIcon}><Ionicons name={footer.icon as any} size={16} color={tone.fg} /></View>
          <Text numberOfLines={2} style={[styles.footerText, { color: tone.fg }]}>{footer.text}</Text>
          <Ionicons name="chevron-forward" size={16} color={tone.fg} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

function Meta({ icon, text, tone }: { icon: any; text: string; tone?: 'day' | 'night' }) {
  const day = tone === 'day';
  const night = tone === 'night';
  const iconColor = night ? eventShiftIdentityColors.night.icon : day ? eventShiftIdentityColors.day.icon : eventExperienceColors.mutedText;
  return (
    <View style={[styles.metaItem, day && styles.metaItemDay, night && styles.metaItemNight]}>
      <Ionicons name={icon} size={15} color={iconColor} />
      <Text style={[styles.metaText, day && styles.metaTextDay, night && styles.metaTextNight]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  touchable: { marginBottom: 10 },
  card: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, ...shadow.soft },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  textColumn: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', letterSpacing: -0.2 },
  subtitle: { color: eventExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  statusPill: { maxWidth: 132, minHeight: 31, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, alignSelf: 'flex-start', justifyContent: 'center' },
  statusText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', textAlign: 'center' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.cream, borderRadius: 999, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 8, paddingVertical: 5 },
  metaItemDay: { backgroundColor: eventShiftIdentityColors.day.background, borderColor: eventShiftIdentityColors.day.border },
  metaItemNight: { backgroundColor: eventShiftIdentityColors.night.background, borderColor: eventShiftIdentityColors.night.border },
  metaText: { color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '800' },
  metaTextDay: { color: eventShiftIdentityColors.day.text, fontWeight: '900' },
  metaTextNight: { color: eventShiftIdentityColors.night.text, fontWeight: '900' },
  footer: { minHeight: 40, borderRadius: 15, marginTop: 10, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 7 },
  footerIcon: { width: 24, height: 24, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' },
  footerText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
});
