import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { PremiumCard, StatusBadge, formatHumanDate } from '../../DutySyncUI';
import { colors } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import { eventWorkflowStatusLabel } from '../eventStatus';
import { iconForEventType, type ShiftEvent } from '../eventTypes';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

function capitalize(value: any) {
  const text = String(value || '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function formatArea(value: any) {
  const raw = String(value || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    all: 'All',
    cc: 'Critical Care',
    gc: 'General Care',
    er: 'ER',
    ambulatory: 'Ambulatory / ED / Tech',
    amb: 'Ambulatory / ED / Tech',
    admin: 'Admin / On Call',
    education: 'Education',
    educator9d: 'Education',
    other: 'Other',
  };
  return labels[raw] || capitalize(raw) || 'Not available';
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
  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={`${item.eventTypeLabel || 'Shift Event'} for ${item.employeeName}, ${item.startDate} to ${endDate}, ${eventWorkflowStatusLabel(item.status, actionRequired)}`}
    >
      <PremiumCard>
        <View style={styles.head}>
          <View style={styles.icon}>
            <Ionicons name={iconForEventType(item.eventType) as any} size={22} color={colors.coral} />
          </View>
          <View style={styles.textColumn}>
            <Text style={styles.title} numberOfLines={2}>{item.eventTypeLabel || 'Shift Event'}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>{item.employeeName}</Text>
          </View>
          <View style={styles.badge}>
            <StatusBadge status={eventWorkflowStatusLabel(item.status, actionRequired)} />
          </View>
        </View>
        <View style={styles.meta}>
          <Text style={styles.metaText}>
            {item.startDate === endDate
              ? formatHumanDate(item.startDate)
              : `${formatHumanDate(item.startDate)} - ${formatHumanDate(endDate)}`}
          </Text>
          <Text style={styles.metaText}>{resolveEventDurationDays(item)} day(s)</Text>
          <Text style={styles.metaText}>{item.shift ? capitalize(item.shift) : 'No shift'}</Text>
          <Text style={styles.metaText}>{formatArea(item.area)}</Text>
        </View>
        <View style={styles.footer}>
          <Text style={styles.footerText}>ID {item.employeeId || 'Not available'}</Text>
          <Text style={styles.footerText}>Created by {item.createdByName || item.createdBy || 'Not available'}</Text>
          {actionRequired ? <Text style={styles.action}>Needs your review</Text> : null}
        </View>
      </PremiumCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  icon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  textColumn: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  title: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', flexShrink: 1, flexWrap: 'wrap' },
  subtitle: { color: colors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 2, flexShrink: 1, flexWrap: 'wrap' },
  badge: { flexShrink: 0, maxWidth: 132, alignItems: 'flex-end' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  metaText: { color: colors.mutedText, backgroundColor: colors.cream2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, fontSize: 12, fontWeight: '900' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.lightBorder },
  footerText: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '800' },
  action: { color: colors.coral, fontSize: 11, fontWeight: '900' },
});
