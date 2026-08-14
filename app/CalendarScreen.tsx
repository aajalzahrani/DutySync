import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, PremiumCard, StatusBadge, formatHumanDate, roleKey, ui } from './DutySyncUI';
import { RosterItem, toIsoDate } from './useRoster';
import { getMonthGridDays, useRosterCalendar } from './useRosterCalendar';
import { staffDisplayId } from './staffDirectoryService';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  buildOrienteeScheduleTrainerRequest,
  isOrienteeScheduleWorkItem,
  shouldCommitOrienteeTrainerResult,
  type OrienteeScheduleTrainerResult,
} from './orienteeScheduleTrainer';
import { orienteeScheduleTrainerCoordinator } from './orienteeScheduleTrainerFirestore';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 12, 0, 0, 0);
}

function monthLabel(date: Date) {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export default function CalendarScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const employeeId = session.viewerEmployeeId || staffDisplayId(user);
  const isOrientee = roleKey(user?.role) === 'orientee';
  const [visibleMonth, setVisibleMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12, 0, 0, 0));
  const [selectedDate, setSelectedDate] = useState(() => toIsoDate(new Date()));
  const [trainerSelectionDate, setTrainerSelectionDate] = useState<string | null>(null);
  const [trainerLoading, setTrainerLoading] = useState(false);
  const [trainerResult, setTrainerResult] = useState<OrienteeScheduleTrainerResult | null>(null);
  const trainerRequestRef = useRef(0);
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
  const selectedTrainerRequest = useMemo(() => (
    selectedMain
      ? buildOrienteeScheduleTrainerRequest({
        employeeId,
        isOrientee,
        item: selectedMain,
      })
      : null
  ), [employeeId, isOrientee, selectedMain]);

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

  useEffect(() => {
    const requestId = ++trainerRequestRef.current;
    if (
      !isOrientee
      || trainerSelectionDate !== selectedDate
      || !selectedMain
      || !isOrienteeScheduleWorkItem(selectedMain)
    ) {
      setTrainerLoading(false);
      setTrainerResult(null);
      return;
    }

    const input = {
      employeeId,
      isOrientee: true,
      item: selectedMain,
    };
    const cached = orienteeScheduleTrainerCoordinator.peek(input);
    if (cached) {
      setTrainerResult(cached);
      setTrainerLoading(false);
      return;
    }

    setTrainerLoading(true);
    setTrainerResult(null);
    orienteeScheduleTrainerCoordinator.load(input)
      .then((result) => {
        if (shouldCommitOrienteeTrainerResult({
          requestId,
          latestRequestId: trainerRequestRef.current,
          requestedDate: trainerSelectionDate,
          selectedDate,
        })) {
          setTrainerResult(result);
        }
      })
      .catch((error) => {
        if (shouldCommitOrienteeTrainerResult({
          requestId,
          latestRequestId: trainerRequestRef.current,
          requestedDate: trainerSelectionDate,
          selectedDate,
        })) {
          console.log('Orientee calendar trainer load error:', error);
          setTrainerResult({
            status: 'not_found',
            name: '',
            code: '',
            expectedCode: selectedTrainerRequest?.entry.derivedTargetTrainerCode || '',
            area: selectedTrainerRequest?.targetArea || '',
            shift: selectedTrainerRequest?.targetShift || '',
            cacheKey: selectedTrainerRequest?.cacheKey || '',
          });
        }
      })
      .finally(() => {
        if (requestId === trainerRequestRef.current) setTrainerLoading(false);
      });
  }, [
    employeeId,
    isOrientee,
    selectedDate,
    selectedMain,
    selectedTrainerRequest,
    trainerSelectionDate,
  ]);

  function changeMonth(months: number) {
    trainerRequestRef.current += 1;
    setTrainerSelectionDate(null);
    setTrainerLoading(false);
    setTrainerResult(null);
    setVisibleMonth((prev) => addMonths(prev, months));
  }

  function selectDay(date: string) {
    setSelectedDate(date);
    setTrainerSelectionDate(date);
  }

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
            <TouchableOpacity style={s.monthBtn} onPress={() => changeMonth(-1)}>
              <Ionicons name="chevron-back" size={20} color={colors.text} />
            </TouchableOpacity>
            <Text style={s.monthTitle}>{monthLabel(visibleMonth)}</Text>
            <TouchableOpacity style={s.monthBtn} onPress={() => changeMonth(1)}>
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
                  const orienteeContext = isOrientee && item
                    ? buildOrienteeScheduleTrainerRequest({
                      employeeId,
                      isOrientee: true,
                      item,
                    })
                    : null;
                  return (
                    <TouchableOpacity
                      key={day.iso}
                      style={[
                        s.dayCell,
                        !day.inMonth && s.dayCellMuted,
                        selected && s.dayCellSelected,
                      ]}
                      onPress={() => selectDay(day.iso)}
                      activeOpacity={0.82}
                    >
                      <Text style={[s.dayNumber, !day.inMonth && s.mutedText, selected && s.selectedText]}>{day.date.getDate()}</Text>
                      {item?.isSwapped ? (
                        <View style={[s.swapTag, selected && s.swapTagSelected]}>
                          <Text style={[s.swapTagText, selected && s.swapTagTextSelected]}>S</Text>
                        </View>
                      ) : null}
                      {isWorkingShift(item) ? <View style={s.shiftDot} /> : <View style={s.shiftDotSpacer} />}
                      {orienteeContext ? (
                        <Text numberOfLines={1} style={[s.shiftMeta, selected && s.selectedText]}>
                          {orienteeContext.targetShift === 'night' ? 'N' : 'D'} {areaLabel(orienteeContext.targetArea)}
                        </Text>
                      ) : null}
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
              selectedRows.map((item, index) => (
                <ShiftRow
                  key={`${item.id}_${index}`}
                  item={item}
                  employeeId={employeeId}
                  isOrientee={isOrientee}
                />
              ))
            ) : (
              <ShiftRow item={selectedMain} employeeId={employeeId} isOrientee={isOrientee} />
            )}

            {isOrientee
              && trainerSelectionDate === selectedDate
              && isOrienteeScheduleWorkItem(selectedMain) ? (
                <View style={s.trainerBox}>
                  <Text style={s.trainerLabel}>Trainer</Text>
                  {trainerLoading ? (
                    <ActivityIndicator size="small" color={colors.coral} />
                  ) : trainerResult?.status === 'matched' || trainerResult?.status === 'manual' ? (
                    <View style={s.trainerValueRow}>
                      <Text style={s.trainerName}>{trainerResult.name}</Text>
                      <Text style={s.trainerCode}>{trainerResult.code || trainerResult.expectedCode}</Text>
                    </View>
                  ) : trainerResult?.status === 'not_found' ? (
                    <Text style={s.trainerEmpty}>Trainer: Not found</Text>
                  ) : (
                    <Text style={s.trainerEmpty}>Trainer: Not assigned</Text>
                  )}
                </View>
              ) : null}
          </PremiumCard>
        ) : (
          <EmptyBox title="No schedule for this day" subtitle="Upload or refresh the schedule if this looks wrong." />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ShiftRow({
  item,
  employeeId,
  isOrientee,
}: {
  item: RosterItem;
  employeeId: string;
  isOrientee: boolean;
}) {
  const time = item.startTime && item.endTime ? `${item.startTime} - ${item.endTime}` : 'No time';
  const context = buildOrienteeScheduleTrainerRequest({ employeeId, isOrientee, item });
  const source = context
    ? `${areaLabel(context.targetArea)} | ${context.targetShift === 'night' ? 'Night' : 'Day'}`
    : item.rosterSource || item.rosterType;
  return (
    <View style={s.shiftRow}>
      {isWorkingShift(item) ? <View style={s.rowDot} /> : <View style={s.rowDotSpacer} />}
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{item.shiftLabel || item.shiftCode || 'Off Duty'}</Text>
        <Text style={s.rowSub}>
          {source} | {time}{item.isSwapped ? ' | Swapped' : ''}
        </Text>
      </View>
      <Text style={s.rowCode}>{item.shiftCode || 'OFF'}</Text>
    </View>
  );
}

function areaLabel(area: string) {
  const normalized = String(area || '').trim().toLowerCase();
  if (normalized === 'cc') return 'CC';
  if (normalized === 'gc') return 'GC';
  if (normalized === 'er') return 'ER';
  if (normalized === 'ambulatory') return 'AMB';
  if (normalized === 'education') return 'Education';
  if (normalized === 'admin') return 'Admin';
  return normalized ? normalized.toUpperCase() : 'Area';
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
  dayCell: { flex: 1, minHeight: 68, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 6, alignItems: 'center', justifyContent: 'space-between' },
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
  shiftMeta: { color: colors.mutedText, fontSize: 8, fontWeight: '800', maxWidth: '100%' },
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
  trainerBox: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(16,33,61,0.07)',
    paddingTop: 14,
    marginTop: 2,
    minHeight: 52,
    justifyContent: 'center',
  },
  trainerLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginBottom: 7 },
  trainerValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  trainerName: { color: colors.text, fontSize: 14, fontWeight: '900', flex: 1 },
  trainerCode: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  trainerEmpty: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
});
