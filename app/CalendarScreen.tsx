import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, PremiumCard, StatusBadge, formatHumanDate, ui } from './DutySyncUI';
import { RosterItem, toIsoDate } from './useRoster';
import { getMonthGridDays, useRosterCalendar } from './useRosterCalendar';
import { staffDisplayId } from './staffDirectoryService';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 12, 0, 0, 0);
}

function monthLabel(date: Date) {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export default function CalendarScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const employeeId = staffDisplayId(user);
  const [visibleMonth, setVisibleMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12, 0, 0, 0));
  const [selectedDate, setSelectedDate] = useState(() => toIsoDate(new Date()));
  const { daily, byDate, loading, fromCache, refresh, refreshOnFocus } = useRosterCalendar(employeeId, visibleMonth);

  const days = useMemo(() => getMonthGridDays(visibleMonth), [visibleMonth]);
  const weeks = useMemo(() => {
    const rows = [];
    for (let index = 0; index < days.length; index += 7) rows.push(days.slice(index, index + 7));
    return rows;
  }, [days]);
  const selectedRows = useMemo(() => {
    const rows = byDate[selectedDate] || [];
    return [...rows].sort((a, b) => {
      const aKey = `${a.rosterType || ''}_${a.shiftType || ''}_${a.shiftCode || ''}`;
      const bKey = `${b.rosterType || ''}_${b.shiftType || ''}_${b.shiftCode || ''}`;
      return aKey.localeCompare(bKey);
    });
  }, [byDate, selectedDate]);
  const selectedMain = daily[selectedDate] || selectedRows[0] || null;

  useEffect(() => {
    const currentMonth = new Date(`${selectedDate}T12:00:00`);
    if (currentMonth.getMonth() !== visibleMonth.getMonth() || currentMonth.getFullYear() !== visibleMonth.getFullYear()) {
      setSelectedDate(toIsoDate(visibleMonth));
    }
  }, [selectedDate, visibleMonth]);

  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => refreshOnFocus());
    return unsubscribe;
  }, [navigation, refreshOnFocus]);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.topRow}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <AppHeader title="Schedule Calendar" subtitle={fromCache ? 'Showing saved schedule while updating' : 'Monthly shift view'} user={user} />
          </View>
        </View>

        <PremiumCard style={s.monthCard}>
          <View style={s.monthHead}>
            <TouchableOpacity style={s.monthBtn} onPress={() => setVisibleMonth((prev) => addMonths(prev, -1))}>
              <Ionicons name="chevron-back" size={20} color={colors.text} />
            </TouchableOpacity>
            <Text style={s.monthTitle}>{monthLabel(visibleMonth)}</Text>
            <TouchableOpacity style={s.monthBtn} onPress={() => setVisibleMonth((prev) => addMonths(prev, 1))}>
              <Ionicons name="chevron-forward" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={s.weekRow}>
            {WEEKDAYS.map((day) => (
              <Text key={day} style={s.weekText}>{day}</Text>
            ))}
          </View>

          <View style={s.grid}>
            {weeks.map((week, weekIndex) => (
              <View key={`week_${weekIndex}`} style={s.dateRow}>
                {week.map((day) => {
                  const item = daily[day.iso];
                  const selected = selectedDate === day.iso;
                  return (
                    <TouchableOpacity
                      key={day.iso}
                      style={[
                        s.dayCell,
                        !day.inMonth && s.dayCellMuted,
                        selected && s.dayCellSelected,
                      ]}
                      onPress={() => setSelectedDate(day.iso)}
                      activeOpacity={0.82}
                    >
                      <Text style={[s.dayNumber, !day.inMonth && s.mutedText, selected && s.selectedText]}>{day.date.getDate()}</Text>
                      {item?.isSwapped ? (
                        <View style={[s.swapTag, selected && s.swapTagSelected]}>
                          <Text style={[s.swapTagText, selected && s.swapTagTextSelected]}>S</Text>
                        </View>
                      ) : null}
                      {isWorkingShift(item) ? <View style={s.shiftDot} /> : <View style={s.shiftDotSpacer} />}
                      <Text numberOfLines={1} style={[s.shiftCode, selected && s.selectedText]}>{item?.shiftCode || '-'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>
        </PremiumCard>

        {loading && !selectedMain ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 20 }} />
        ) : selectedMain ? (
          <PremiumCard>
            <View style={s.detailHead}>
              <View style={s.detailIcon}>
                <Ionicons name={selectedMain?.shiftType === 'NIGHT_SHIFT' ? 'moon-outline' : 'calendar-outline'} size={21} color={colors.coral} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.detailTitle}>{formatHumanDate(selectedDate, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
                <Text style={s.detailSub}>{selectedRows.length || 1} schedule row{(selectedRows.length || 1) > 1 ? 's' : ''}</Text>
              </View>
              <StatusBadge status={statusLabel(selectedMain)} />
            </View>

            {selectedRows.length ? (
              selectedRows.map((item, index) => <ShiftRow key={`${item.id}_${index}`} item={item} />)
            ) : (
              <ShiftRow item={selectedMain} />
            )}
          </PremiumCard>
        ) : (
          <EmptyBox title="No schedule for this day" subtitle="Upload or refresh the schedule if this looks wrong." />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ShiftRow({ item }: { item: RosterItem }) {
  const time = item.startTime && item.endTime ? `${item.startTime} - ${item.endTime}` : 'No time';
  return (
    <View style={s.shiftRow}>
      {isWorkingShift(item) ? <View style={s.rowDot} /> : <View style={s.rowDotSpacer} />}
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{item.shiftLabel || item.shiftCode || 'Off Duty'}</Text>
        <Text style={s.rowSub}>
          {item.rosterSource || item.rosterType}  {time}{item.isSwapped ? '  • swapped' : ''}
        </Text>
      </View>
      <Text style={s.rowCode}>{item.shiftCode || 'OFF'}</Text>
    </View>
  );
}

function isWorkingShift(item?: RosterItem | null) {
  return !!item && ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);
}

function statusLabel(item?: RosterItem | null) {
  if (!item) return 'No shift';
  if (item.shiftType === 'OFF') return 'Off';
  if (item.shiftType === 'VACATION') return 'Leave';
  return 'Working';
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  monthCard: { padding: 12 },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  monthBtn: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekText: { flex: 1, textAlign: 'center', color: colors.mutedText, fontSize: 11, fontWeight: '900' },
  grid: { gap: 5 },
  dateRow: { flexDirection: 'row', gap: 5 },
  dayCell: { flex: 1, minHeight: 58, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 6, alignItems: 'center', justifyContent: 'space-between' },
  dayCellMuted: { opacity: 0.45 },
  dayCellSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
  dayNumber: { color: colors.text, fontSize: 12, fontWeight: '900' },
  mutedText: { color: colors.mutedText },
  selectedText: { color: '#fff' },
  shiftDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.blue },
  shiftDotSpacer: { width: 7, height: 7 },
  swapTag: {
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
    borderWidth: 1,
    borderColor: colors.coral,
  },
  swapTagSelected: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderColor: '#fff',
  },
  swapTagText: {
    color: colors.coral,
    fontSize: 9,
    fontWeight: '900',
    lineHeight: 10,
  },
  swapTagTextSelected: {
    color: '#fff',
  },
  shiftCode: { color: colors.text, fontSize: 10, fontWeight: '900', maxWidth: '100%' },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  detailIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  detailTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  detailSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)' },
  rowDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.blue },
  rowDotSpacer: { width: 10, height: 10 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '900', lineHeight: 19, flexShrink: 1 },
  rowSub: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3, lineHeight: 16, flexShrink: 1 },
  rowCode: { color: colors.coral, fontSize: 12, fontWeight: '900' },
});
