import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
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
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { EmptyBox, formatHumanDate, roleKey, useDutySyncUI } from './DutySyncUI';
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
import AdaptiveGrid from './components/AdaptiveGrid';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TAP_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 12, 0, 0, 0);
}

function monthLabel(date: Date) {
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export default function CalendarScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const ui = useDutySyncUI();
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
  const todayIso = toIsoDate(new Date());
  const monthSignals = useMemo(() => {
    let working = 0;
    let off = 0;
    let leave = 0;
    days.forEach((day) => {
      if (!day.inMonth) return;
      const item = daily[day.iso];
      if (!item) return;
      if (isWorkingShift(item)) working += 1;
      else if (item.shiftType === 'VACATION') leave += 1;
      else if (item.shiftType === 'OFF') off += 1;
    });
    return { working, off, leave };
  }, [daily, days]);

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
          console.log('Orientee calendar preceptor load error:', error);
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

  function selectToday() {
    const now = new Date();
    const today = toIsoDate(now);
    trainerRequestRef.current += 1;
    setVisibleMonth(new Date(now.getFullYear(), now.getMonth(), 1, 12, 0, 0, 0));
    setSelectedDate(today);
    setTrainerSelectionDate(today);
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[ui.scroll, s.scrollContent]}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}
        showsVerticalScrollIndicator={false}
      >
        <CalendarHero
          navigation={navigation}
          selectedDate={selectedDate}
          selectedMain={selectedMain}
          fromCache={fromCache}
          monthSignals={monthSignals}
        />

        <View style={s.monthCanvas}>
          <View style={s.monthHead}>
            <TouchableOpacity
              style={s.monthBtn}
              onPress={() => changeMonth(-1)}
              activeOpacity={0.82}
              hitSlop={TAP_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
            >
              <Ionicons name="chevron-back" size={21} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>

            <View style={s.monthHeading}>
              <Text style={s.monthKicker}>MONTHLY RHYTHM</Text>
              <Text style={s.monthTitle}>{monthLabel(visibleMonth)}</Text>
            </View>

            <View style={s.monthActions}>
              <TouchableOpacity
                style={s.todayBtn}
                onPress={selectToday}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel="Go to today"
              >
                <Text style={s.todayText}>Today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.monthBtn}
                onPress={() => changeMonth(1)}
                activeOpacity={0.82}
                hitSlop={TAP_HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel="Next month"
              >
                <Ionicons name="chevron-forward" size={21} color={appearanceColor(colors.text, 'text')} />
              </TouchableOpacity>
            </View>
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
                  const today = day.iso === todayIso;
                  const tone = calendarDayTone(item);
                  return (
                    <TouchableOpacity
                      key={day.iso}
                      style={[
                        s.dayCell,
                        tone === 'work' && s.dayCellWork,
                        tone === 'off' && s.dayCellOff,
                        tone === 'leave' && s.dayCellLeave,
                        !day.inMonth && s.dayCellMuted,
                        today && !selected && s.dayCellToday,
                        selected && s.dayCellSelected,
                      ]}
                      onPress={() => selectDay(day.iso)}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${formatHumanDate(day.iso, { weekday: 'long', month: 'long', day: 'numeric' })}. ${item?.shiftLabel || item?.shiftCode || 'No schedule'}`}
                    >
                      <View style={s.dayTopLine}>
                        <Text style={[s.dayNumber, !day.inMonth && s.mutedText, selected && s.selectedText]}>{day.date.getDate()}</Text>
                        {item?.isSwapped ? (
                          <View style={[s.swapTag, selected && s.swapTagSelected]}>
                            <Ionicons name="swap-horizontal-outline" size={10} color={selected ? '#fff' : appearanceColor(colors.coral, 'accent')} />
                          </View>
                        ) : null}
                      </View>
                      <View style={s.daySignalRow}>
                        <View style={[s.shiftDot, daySignalStyle(tone), selected && s.shiftDotSelected]} />
                        {orienteeContext ? (
                          <Text numberOfLines={1} style={[s.shiftMeta, selected && s.selectedText]}>
                            {areaLabel(orienteeContext.targetArea)}
                          </Text>
                        ) : <View style={s.shiftMetaSpacer} />}
                      </View>
                      <Text numberOfLines={1} style={[s.shiftCode, selected && s.selectedText]}>{item?.shiftCode || '-'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>
        </View>

        {loading && !selectedMain ? (
          <View style={s.detailLoading}>
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
            <Text style={s.detailLoadingText}>Updating your schedule…</Text>
          </View>
        ) : selectedMain ? (
          <SelectedDayPanel
            selectedDate={selectedDate}
            selectedMain={selectedMain}
            selectedRows={selectedRows}
            employeeId={employeeId}
            isOrientee={isOrientee}
            trainerSelectionDate={trainerSelectionDate}
            trainerLoading={trainerLoading}
            trainerResult={trainerResult}
          />
        ) : (
          <View style={s.emptyWrap}>
            <EmptyBox title="No schedule for this day" subtitle="Upload or refresh the schedule if this looks wrong." />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function CalendarHero({
  navigation,
  selectedDate,
  selectedMain,
  fromCache,
  monthSignals,
}: {
  navigation: any;
  selectedDate: string;
  selectedMain: RosterItem | null;
  fromCache: boolean;
  monthSignals: { working: number; off: number; leave: number };
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const working = isWorkingShift(selectedMain);
  const night = selectedMain?.shiftType === 'NIGHT_SHIFT' || selectedMain?.shiftType === 'SUPERVISOR_NIGHT';
  return (
    <View style={s.heroStack}>
      <LinearGradient colors={[colors.navy, '#0A2A52']} style={s.hero}>
        <View style={s.heroTop}>
          <TouchableOpacity
            style={s.heroBack}
            onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            activeOpacity={0.82}
            hitSlop={TAP_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={21} color="#fff" />
          </TouchableOpacity>
          <View style={s.heroHeading}>
            <Text style={s.heroKicker}>MY SCHEDULE</Text>
            <Text style={s.heroTitle}>Schedule Calendar</Text>
            <Text style={s.heroSubtitle}>{fromCache ? 'Saved schedule • refreshing' : 'See the month. Understand the day.'}</Text>
          </View>
          <View style={[s.heroState, working ? s.heroStateWork : s.heroStateRest]}>
            <Ionicons name={night ? 'moon-outline' : working ? 'sunny-outline' : 'leaf-outline'} size={17} color={working ? '#DFF8E9' : '#F3EEFF'} />
            <Text style={s.heroStateText}>{statusLabel(selectedMain)}</Text>
          </View>
        </View>

        <View style={s.heroBody}>
          <View style={s.heroDateBlock}>
            <Text style={s.heroDateDay}>{formatHumanDate(selectedDate, { weekday: 'long' })}</Text>
            <Text style={s.heroDateMain}>{formatHumanDate(selectedDate, { month: 'short', day: 'numeric' })}</Text>
            <Text style={s.heroShift}>{selectedMain?.shiftCode || 'No shift'}</Text>
          </View>
          <CalendarRhythmArt selectedMain={selectedMain} />
        </View>
      </LinearGradient>

      <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.heroSignals} testID="calendar-month-signals">
        <HeroSignal label="Work days" value={monthSignals.working} icon="pulse-outline" tone="work" />
        <HeroSignal label="Off days" value={monthSignals.off} icon="sunny-outline" tone="off" />
        <HeroSignal label="Leave" value={monthSignals.leave} icon="leaf-outline" tone="leave" />
      </AdaptiveGrid>
    </View>
  );
}

function CalendarRhythmArt({ selectedMain }: { selectedMain: RosterItem | null }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const working = isWorkingShift(selectedMain);
  const night = selectedMain?.shiftType === 'NIGHT_SHIFT' || selectedMain?.shiftType === 'SUPERVISOR_NIGHT';
  return (
    <View style={s.rhythmArt} pointerEvents="none">
      <View style={s.rhythmTrack} />
      {Array.from({ length: 7 }).map((_, index) => (
        <View key={index} style={[s.rhythmDot, { left: `${7 + (index * 14.2)}%` as `${number}%` }, index === 3 && s.rhythmDotActive]} />
      ))}
      <View style={s.rhythmSun}>
        <Ionicons name={night ? 'moon-outline' : 'sunny-outline'} size={23} color={night ? '#B7A9FF' : '#FFD66B'} />
      </View>
      <View style={[s.rhythmBand, working ? s.rhythmBandWork : s.rhythmBandRest]}>
        <Text style={s.rhythmBandText}>{working ? 'YOUR WORK RHYTHM' : statusLabel(selectedMain).toUpperCase()}</Text>
      </View>
      <View style={s.rhythmHorizon}>
        <View style={s.rhythmBuilding}><Ionicons name="medical-outline" size={20} color="rgba(255,255,255,0.28)" /></View>
        <View style={s.rhythmLine} />
      </View>
    </View>
  );
}

function HeroSignal({ label, value, icon, tone }: { label: string; value: number; icon: any; tone: 'work' | 'off' | 'leave' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const palette = tone === 'work'
    ? { background: '#FFF1EE', border: 'rgba(255,111,97,0.22)', icon: colors.coral, iconBackground: '#FFE0DA' }
    : tone === 'off'
      ? { background: '#F1F8F3', border: 'rgba(60,155,115,0.20)', icon: colors.sage, iconBackground: '#DFF1E5' }
      : { background: '#F4F1FC', border: 'rgba(102,81,199,0.18)', icon: colors.purple, iconBackground: '#E7E1FA' };
  return (
    <View style={[s.heroSignal, { backgroundColor: palette.background, borderColor: palette.border }]}>
      <View style={[s.heroSignalIcon, { backgroundColor: palette.iconBackground }]}>
        <Ionicons name={icon} size={15} color={palette.icon} />
      </View>
      <Text style={s.heroSignalValue}>{value}</Text>
      <Text style={s.heroSignalLabel}>{label}</Text>
    </View>
  );
}

function SelectedDayPanel({
  selectedDate,
  selectedMain,
  selectedRows,
  employeeId,
  isOrientee,
  trainerSelectionDate,
  trainerLoading,
  trainerResult,
}: {
  selectedDate: string;
  selectedMain: RosterItem;
  selectedRows: RosterItem[];
  employeeId: string;
  isOrientee: boolean;
  trainerSelectionDate: string | null;
  trainerLoading: boolean;
  trainerResult: OrienteeScheduleTrainerResult | null;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const time = selectedMain.startTime && selectedMain.endTime ? `${selectedMain.startTime} – ${selectedMain.endTime}` : 'No time';
  const context = buildOrienteeScheduleTrainerRequest({ employeeId, isOrientee, item: selectedMain });
  const source = context
    ? areaLabel(context.targetArea)
    : selectedMain.rosterSource || selectedMain.rosterType || 'Schedule';
  return (
    <View style={s.detailCard}>
      <View style={s.detailHead}>
        <View style={[s.detailIcon, selectedMain.shiftType === 'VACATION' ? s.detailIconLeave : null]}>
          <Ionicons name={selectedMain.shiftType === 'NIGHT_SHIFT' ? 'moon-outline' : selectedMain.shiftType === 'VACATION' ? 'leaf-outline' : 'calendar-outline'} size={21} color={selectedMain.shiftType === 'VACATION' ? appearanceColor(colors.purple, 'violet') : appearanceColor(colors.coral, 'accent')} />
        </View>
        <View style={s.detailHeading}>
          <Text style={s.detailKicker}>SELECTED DAY</Text>
          <Text style={s.detailTitle}>{formatHumanDate(selectedDate, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
          <Text style={s.detailSub}>{selectedRows.length || 1} schedule row{(selectedRows.length || 1) > 1 ? 's' : ''}</Text>
        </View>
        <DayStatusBadge item={selectedMain} />
      </View>

      <AdaptiveGrid minItemWidth={96} maxColumns={3} gap={9} style={s.detailSignals} testID="calendar-selected-day-signals">
        <DetailSignal label="Shift" value={selectedMain.shiftCode || 'OFF'} icon="time-outline" />
        <DetailSignal label="Hours" value={time} icon="hourglass-outline" />
        <DetailSignal label={context ? 'Area' : 'Source'} value={source} icon="layers-outline" />
      </AdaptiveGrid>

      <View style={s.shiftList}>
        {(selectedRows.length ? selectedRows : [selectedMain]).map((item, index) => (
          <ShiftRow
            key={`${item.id}_${index}`}
            item={item}
            employeeId={employeeId}
            isOrientee={isOrientee}
          />
        ))}
      </View>

      {isOrientee
        && trainerSelectionDate === selectedDate
        && isOrienteeScheduleWorkItem(selectedMain) ? (
          <View style={s.trainerBox}>
            <View style={s.trainerIcon}>
              <Ionicons name="people-outline" size={19} color={appearanceColor(colors.purple, 'violet')} />
            </View>
            <View style={s.trainerContent}>
              <Text style={s.trainerLabel}>PRECEPTOR</Text>
              {trainerLoading ? (
                <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} style={{ alignSelf: 'flex-start', marginTop: 3 }} />
              ) : trainerResult?.status === 'matched' || trainerResult?.status === 'manual' ? (
                <View style={s.trainerValueRow}>
                  <Text style={s.trainerName}>{trainerResult.name}</Text>
                  <View style={s.trainerCodePill}><Text style={s.trainerCode}>{trainerResult.code || trainerResult.expectedCode}</Text></View>
                </View>
              ) : trainerResult?.status === 'not_found' ? (
                <Text style={s.trainerEmpty}>Preceptor not found</Text>
              ) : (
                <Text style={s.trainerEmpty}>Preceptor not assigned</Text>
              )}
            </View>
          </View>
        ) : null}
    </View>
  );
}

function DayStatusBadge({ item }: { item: RosterItem }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const label = statusLabel(item);
  const working = isWorkingShift(item);
  const leave = item.shiftType === 'VACATION';
  const background = working ? colors.sageSoft : leave ? colors.purpleSoft : colors.blueSoft;
  const foreground = working ? '#2B7655' : leave ? colors.purple : colors.blue;
  const icon = working ? 'pulse-outline' : leave ? 'leaf-outline' : 'sunny-outline';
  return (
    <View style={[s.dayStatusBadge, { backgroundColor: background }]}>
      <Ionicons name={icon as any} size={14} color={foreground} />
      <Text style={[s.dayStatusText, { color: foreground }]}>{label}</Text>
    </View>
  );
}

function DetailSignal({ label, value, icon }: { label: string; value: string; icon: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  return (
    <View style={s.detailSignal}>
      <View style={s.detailSignalIcon}><Ionicons name={icon} size={16} color={appearanceColor(colors.blue, 'info')} /></View>
      <Text style={s.detailSignalLabel}>{label}</Text>
      <Text style={s.detailSignalValue} numberOfLines={2}>{value}</Text>
    </View>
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.calendar);
  const s = appearance.styles;
  const time = item.startTime && item.endTime ? `${item.startTime} – ${item.endTime}` : 'No time';
  const context = buildOrienteeScheduleTrainerRequest({ employeeId, isOrientee, item });
  const source = context
    ? `${areaLabel(context.targetArea)} • ${context.targetShift === 'night' ? 'Night' : 'Day'}`
    : item.rosterSource || item.rosterType;
  return (
    <View style={s.shiftRow}>
      <View style={[s.rowSignal, isWorkingShift(item) ? s.rowSignalWork : item.shiftType === 'VACATION' ? s.rowSignalLeave : s.rowSignalOff]} />
      <View style={s.rowBody}>
        <Text style={s.rowTitle}>{item.shiftLabel || item.shiftCode || 'Off Duty'}</Text>
        <Text style={s.rowSub}>{source} • {time}{item.isSwapped ? ' • Swapped' : ''}</Text>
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

function calendarDayTone(item?: RosterItem | null): 'none' | 'work' | 'off' | 'leave' {
  if (!item) return 'none';
  if (isWorkingShift(item)) return 'work';
  if (item.shiftType === 'VACATION') return 'leave';
  if (item.shiftType === 'OFF') return 'off';
  return 'none';
}

function daySignalStyle(tone: 'none' | 'work' | 'off' | 'leave') {
  if (tone === 'work') return baseReviewedStyles.shiftDotWork;
  if (tone === 'off') return baseReviewedStyles.shiftDotOff;
  if (tone === 'leave') return baseReviewedStyles.shiftDotLeave;
  return baseReviewedStyles.shiftDotNone;
}

const baseReviewedStyles = StyleSheet.create({
  scrollContent: { paddingBottom: 44, gap: 14 },

  heroStack: { gap: 9 },
  hero: { borderRadius: 28, padding: 16, overflow: 'hidden', ...shadow.soft },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroBack: { width: 44, height: 44, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroHeading: { flex: 1, minWidth: 0, paddingTop: 1 },
  heroKicker: { color: '#9DB4CF', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3 },
  heroTitle: { color: '#fff', fontSize: 22.5, fontWeight: '900', marginTop: 2, letterSpacing: -0.35 },
  heroSubtitle: { color: '#B9C8DB', fontSize: 12, fontWeight: '700', marginTop: 3, lineHeight: 16 },
  heroState: { minHeight: 36, borderRadius: 15, paddingHorizontal: 10, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  heroStateWork: { backgroundColor: 'rgba(60,155,115,0.14)', borderColor: 'rgba(126,217,170,0.25)' },
  heroStateRest: { backgroundColor: 'rgba(102,81,199,0.18)', borderColor: 'rgba(183,169,255,0.24)' },
  heroStateText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  heroBody: { minHeight: 90, marginTop: 8, flexDirection: 'row', alignItems: 'center' },
  heroDateBlock: { width: '36%', zIndex: 2 },
  heroDateDay: { color: '#B9C8DB', fontSize: 12.5, fontWeight: '800' },
  heroDateMain: { color: '#fff', fontSize: 28, fontWeight: '900', letterSpacing: -0.7, marginTop: 1 },
  heroShift: { color: '#FF8C80', fontSize: 16, fontWeight: '900', marginTop: 4 },
  rhythmArt: { flex: 1, height: 88, position: 'relative', marginLeft: 3 },
  rhythmTrack: { position: 'absolute', left: '5%', right: '5%', top: 28, height: 2, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.17)' },
  rhythmDot: { position: 'absolute', top: 23, width: 10, height: 10, borderRadius: 5, backgroundColor: '#607894', borderWidth: 2, borderColor: colors.navy },
  rhythmDotActive: { backgroundColor: '#fff', width: 12, height: 12, borderRadius: 6, top: 22, borderColor: colors.coral },
  rhythmSun: { position: 'absolute', right: '9%', top: 0, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  rhythmBand: { position: 'absolute', left: '18%', right: '4%', top: 41, minHeight: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rhythmBandWork: { backgroundColor: colors.coral },
  rhythmBandRest: { backgroundColor: '#6859BD' },
  rhythmBandText: { color: '#fff', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.65 },
  rhythmHorizon: { position: 'absolute', left: '8%', right: '2%', bottom: 0, height: 24, alignItems: 'center', justifyContent: 'flex-end' },
  rhythmBuilding: { width: 44, height: 24, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  rhythmLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.17)' },
  heroSignals: { marginTop: 0 },
  heroSignal: { minHeight: 52, borderRadius: 17, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1 },
  heroSignalIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  heroSignalValue: { color: colors.text, fontSize: 16, fontWeight: '900' },
  heroSignalLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },

  monthCanvas: { backgroundColor: '#fff', borderRadius: 28, padding: 10, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  monthHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 8 },
  monthBtn: { width: 46, height: 46, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  monthHeading: { flex: 1, minWidth: 0 },
  monthKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.1 },
  monthTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 2, letterSpacing: -0.2 },
  monthActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  todayBtn: { minHeight: 44, borderRadius: 16, backgroundColor: colors.navy, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' },
  todayText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekText: { flex: 1, textAlign: 'center', color: colors.mutedText, fontSize: 11.5, fontWeight: '900' },
  grid: { gap: 4 },
  dateRow: { flexDirection: 'row', gap: 3 },
  dayCell: { flex: 1, minHeight: 66, borderRadius: 15, backgroundColor: '#FBFCFE', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 3, paddingVertical: 6, justifyContent: 'space-between', minWidth: 0 },
  dayCellWork: { backgroundColor: '#F4F8FE' },
  dayCellOff: { backgroundColor: '#F2FAF5' },
  dayCellLeave: { backgroundColor: '#F8F5FE' },
  dayCellMuted: { opacity: 0.38 },
  dayCellToday: { borderColor: 'rgba(255,111,97,0.58)', borderWidth: 1.5 },
  dayCellSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
  dayTopLine: { minHeight: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dayNumber: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  mutedText: { color: colors.mutedText },
  selectedText: { color: '#fff' },
  swapTag: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: 'rgba(255,111,97,0.35)' },
  swapTagSelected: { backgroundColor: 'rgba(255,255,255,0.15)', borderColor: 'rgba(255,255,255,0.45)' },
  daySignalRow: { minHeight: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3 },
  shiftDot: { width: 7, height: 7, borderRadius: 4 },
  shiftDotWork: { backgroundColor: colors.blue },
  shiftDotOff: { backgroundColor: colors.sage },
  shiftDotLeave: { backgroundColor: colors.purple },
  shiftDotNone: { backgroundColor: 'rgba(125,135,152,0.28)' },
  shiftDotSelected: { backgroundColor: '#fff' },
  shiftMeta: { flexShrink: 1, color: colors.mutedText, fontSize: 10.5, fontWeight: '900', maxWidth: '75%' },
  shiftMetaSpacer: { height: 10 },
  shiftCode: { color: colors.text, fontSize: 11.5, fontWeight: '900', maxWidth: '100%', letterSpacing: -0.1 },

  detailLoading: { minHeight: 90, borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 9 },
  detailLoadingText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  detailCard: { backgroundColor: '#fff', borderRadius: 28, padding: 16, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  detailIcon: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  detailIconLeave: { backgroundColor: colors.purpleSoft },
  detailHeading: { flex: 1, minWidth: 0 },
  detailKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  detailTitle: { color: colors.text, fontSize: 16.5, fontWeight: '900', marginTop: 2 },
  detailSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 3 },
  dayStatusBadge: { minHeight: 32, borderRadius: 999, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  dayStatusText: { fontSize: 12, fontWeight: '900' },
  detailSignals: { marginTop: 14 },
  detailSignal: { minHeight: 86, borderRadius: 20, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  detailSignalIcon: { width: 30, height: 30, borderRadius: 11, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  detailSignalLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '900' },
  detailSignalValue: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 3, lineHeight: 17 },
  shiftList: { marginTop: 14, borderTopWidth: 1, borderTopColor: colors.lightBorder },
  shiftRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.lightBorder },
  rowSignal: { width: 10, height: 38, borderRadius: 5 },
  rowSignalWork: { backgroundColor: colors.coral },
  rowSignalOff: { backgroundColor: colors.sage },
  rowSignalLeave: { backgroundColor: colors.purple },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900', lineHeight: 19 },
  rowSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 3, lineHeight: 17 },
  rowCode: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  trainerBox: { minHeight: 68, marginTop: 14, borderRadius: 20, backgroundColor: colors.purpleSoft, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: 'rgba(102,81,199,0.13)' },
  trainerIcon: { width: 40, height: 40, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  trainerContent: { flex: 1, minWidth: 0 },
  trainerLabel: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  trainerValueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3 },
  trainerName: { color: colors.text, fontSize: 14, fontWeight: '900', flex: 1 },
  trainerCodePill: { borderRadius: 999, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 6 },
  trainerCode: { color: colors.purple, fontSize: 12, fontWeight: '900' },
  trainerEmpty: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  emptyWrap: { borderRadius: 24, overflow: 'hidden' },
});
