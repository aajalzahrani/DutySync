import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';
import { adaptPremiumCalendarStyles } from '../appearance/premiumCalendarAppearance';
import {
  addCalendarMonths,
  buildCalendarMonth,
  calendarMonthContainsSelectableDate,
  calendarRangeDays,
  cleanCalendarDate,
  compareCalendarDates,
  createDateRangeCalendarSelection,
  isCalendarDateDisabled,
  isCalendarDateInRange,
  sameCalendarDate,
  selectDateRangeCalendarDay,
  startOfCalendarMonth,
  type DateRangeCalendarField,
} from '../dateRange/dateRangeCalendarCore';

type Props = {
  mode?: 'range' | 'single';
  title: string;
  subtitle?: string;
  startDate?: Date | null;
  endDate?: Date | null;
  singleDate?: Date | null;
  fallbackDate?: Date | null;
  minimumDate?: Date | null;
  maximumDate?: Date | null;
  initialField?: DateRangeCalendarField;
  startLabel?: string;
  endLabel?: string;
  singleLabel?: string;
  applyLabel?: string;
  onApplyRange?: (startDate: Date, endDate: Date) => void;
  onApplyDate?: (date: Date) => void;
  onClose: () => void;
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const RANGE_TINT = '#EAF2FF';
const DISABLED_TEXT = '#C0C6D0';

export default function DutySyncDateRangeCalendar({
  mode = 'range',
  title,
  subtitle,
  startDate,
  endDate,
  singleDate,
  fallbackDate,
  minimumDate,
  maximumDate,
  initialField = 'start',
  startLabel = 'From',
  endLabel = 'To',
  singleLabel = 'Date',
  applyLabel,
  onApplyRange,
  onApplyDate,
  onClose,
}: Props) {
  const { palette, resolved } = usePremiumAppearance();
  const styles = useMemo(() => adaptPremiumCalendarStyles(baseStyles, palette, resolved), [palette, resolved]);
  const initialRange = useMemo(
    () => createDateRangeCalendarSelection(startDate, endDate, initialField),
    [startDate, endDate, initialField],
  );
  const initialSingle = cleanCalendarDate(singleDate);
  const minimum = cleanCalendarDate(minimumDate);
  const maximum = cleanCalendarDate(maximumDate);
  const requestedAnchor = initialRange.startDate
    || initialRange.endDate
    || initialSingle
    || cleanCalendarDate(fallbackDate)
    || minimum
    || new Date();
  const anchorDate = minimum && compareCalendarDates(requestedAnchor, minimum) < 0
    ? minimum
    : maximum && compareCalendarDates(requestedAnchor, maximum) > 0
      ? maximum
      : requestedAnchor;

  const [range, setRange] = useState(initialRange);
  const [selectedDate, setSelectedDate] = useState<Date | null>(initialSingle);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfCalendarMonth(anchorDate));

  const days = useMemo(
    () => buildCalendarMonth(visibleMonth, minimumDate, maximumDate),
    [visibleMonth, minimumDate, maximumDate],
  );

  const today = cleanCalendarDate(new Date());
  const previousMonth = addCalendarMonths(visibleMonth, -1);
  const nextMonth = addCalendarMonths(visibleMonth, 1);
  const canGoPrevious = calendarMonthContainsSelectableDate(previousMonth, minimumDate, maximumDate);
  const canGoNext = calendarMonthContainsSelectableDate(nextMonth, minimumDate, maximumDate);
  const rangeDays = calendarRangeDays(range.startDate, range.endDate);
  const rangeReady = !!range.startDate
    && !!range.endDate
    && !isCalendarDateDisabled(range.startDate, minimumDate, maximumDate)
    && !isCalendarDateDisabled(range.endDate, minimumDate, maximumDate);
  const singleReady = !!selectedDate && !isCalendarDateDisabled(selectedDate, minimumDate, maximumDate);
  const canApply = mode === 'range' ? rangeReady : singleReady;
  const instruction = mode === 'single'
    ? 'Choose the date, then apply.'
    : range.nextField === 'start'
      ? (rangeReady ? 'Range ready. Tap a day to start a new range or apply below.' : `Choose ${startLabel.toLowerCase()} date.`)
      : `Choose ${endLabel.toLowerCase()} date.`;

  function moveMonth(offset: number) {
    const candidate = addCalendarMonths(visibleMonth, offset);
    if (!calendarMonthContainsSelectableDate(candidate, minimumDate, maximumDate)) return;
    setVisibleMonth(candidate);
  }

  function selectDay(date: Date) {
    if (isCalendarDateDisabled(date, minimumDate, maximumDate)) return;
    if (mode === 'single') {
      setSelectedDate(cleanCalendarDate(date));
      if (date.getMonth() !== visibleMonth.getMonth() || date.getFullYear() !== visibleMonth.getFullYear()) {
        setVisibleMonth(startOfCalendarMonth(date));
      }
      return;
    }

    setRange((current) => selectDateRangeCalendarDay(current, date, minimumDate, maximumDate));
    if (date.getMonth() !== visibleMonth.getMonth() || date.getFullYear() !== visibleMonth.getFullYear()) {
      setVisibleMonth(startOfCalendarMonth(date));
    }
  }

  function applySelection() {
    if (mode === 'single') {
      if (selectedDate && onApplyDate) onApplyDate(selectedDate);
      return;
    }
    if (range.startDate && range.endDate && onApplyRange) onApplyRange(range.startDate, range.endDate);
  }

  return (
    <View style={styles.shell} accessibilityLabel={`${title} calendar`}>
      <LinearGradient colors={[colors.navy, colors.navy2]} style={styles.hero}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroIcon}>
            <Ionicons name="calendar-outline" size={19} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>{mode === 'range' ? 'DATE RANGE' : 'DATE'}</Text>
            <Text style={styles.title}>{title}</Text>
            {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
          </View>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close calendar"
          >
            <Ionicons name="close" size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        {mode === 'range' ? (
          <View style={styles.rangeHeader}>
            <RangeHeaderCell label={startLabel} date={range.startDate} active={range.nextField === 'start'} />
            <View style={styles.rangeArrow}>
              <Ionicons name="arrow-forward" size={15} color="rgba(255,255,255,0.78)" />
            </View>
            <RangeHeaderCell label={endLabel} date={range.endDate} active={range.nextField === 'end'} />
          </View>
        ) : (
          <View style={styles.singleHeader}>
            <Text style={styles.headerLabel}>{singleLabel.toUpperCase()}</Text>
            <Text style={styles.headerDate}>{selectedDate ? formatCalendarDate(selectedDate) : 'Select date'}</Text>
          </View>
        )}
      </LinearGradient>

      <View style={styles.body}>
        <View style={styles.monthNavigation}>
          <TouchableOpacity
            style={[styles.monthButton, !canGoPrevious && styles.monthButtonDisabled]}
            onPress={() => moveMonth(-1)}
            disabled={!canGoPrevious}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Ionicons name="chevron-back" size={19} color={canGoPrevious ? (resolved === 'dark' ? palette.text : colors.text) : DISABLED_TEXT} />
          </TouchableOpacity>
          <View style={styles.monthTitleWrap}>
            <Text style={styles.monthTitle}>{MONTH_NAMES[visibleMonth.getMonth()]}</Text>
            <Text style={styles.monthYear}>{visibleMonth.getFullYear()}</Text>
          </View>
          <TouchableOpacity
            style={[styles.monthButton, !canGoNext && styles.monthButtonDisabled]}
            onPress={() => moveMonth(1)}
            disabled={!canGoNext}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Ionicons name="chevron-forward" size={19} color={canGoNext ? (resolved === 'dark' ? palette.text : colors.text) : DISABLED_TEXT} />
          </TouchableOpacity>
        </View>

        <View style={styles.weekHeader}>
          {WEEKDAYS.map((weekday) => <Text key={weekday} style={styles.weekday}>{weekday}</Text>)}
        </View>

        <View style={styles.calendarGrid}>
          {days.map((day) => {
            const isStart = mode === 'range' && sameCalendarDate(day.date, range.startDate);
            const isEnd = mode === 'range' && sameCalendarDate(day.date, range.endDate);
            const isSingleSelected = mode === 'single' && sameCalendarDate(day.date, selectedDate);
            const selected = isStart || isEnd || isSingleSelected;
            const insideRange = mode === 'range' && isCalendarDateInRange(day.date, range.startDate, range.endDate);
            const isToday = sameCalendarDate(day.date, today);
            return (
              <View key={day.key} style={[styles.daySlot, insideRange && styles.daySlotInRange]}>
                <TouchableOpacity
                  style={[
                    styles.dayButton,
                    selected && styles.dayButtonSelected,
                    isToday && !selected && styles.dayButtonToday,
                    day.disabled && styles.dayButtonDisabled,
                  ]}
                  onPress={() => selectDay(day.date)}
                  disabled={day.disabled}
                  activeOpacity={0.78}
                  accessibilityRole="button"
                  accessibilityLabel={formatCalendarDate(day.date)}
                  accessibilityState={{ selected, disabled: day.disabled }}
                >
                  <Text
                    style={[
                      styles.dayText,
                      !day.inCurrentMonth && styles.dayTextOutside,
                      day.disabled && styles.dayTextDisabled,
                      selected && styles.dayTextSelected,
                    ]}
                  >
                    {day.date.getDate()}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        <View style={styles.selectionHint}>
          <View style={styles.hintIcon}>
            <Ionicons name={canApply ? 'checkmark' : 'sparkles-outline'} size={15} color={resolved === 'dark' ? (canApply ? palette.success : palette.accent) : (canApply ? colors.sage : colors.coral)} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.hintText}>{instruction}</Text>
            {mode === 'range' && rangeDays > 0 && (
              <Text style={styles.hintMeta}>{rangeDays} {rangeDays === 1 ? 'day' : 'days'} selected</Text>
            )}
          </View>
          {today && !isCalendarDateDisabled(today, minimumDate, maximumDate) && (
            <TouchableOpacity style={styles.todayButton} onPress={() => selectDay(today)} accessibilityRole="button">
              <Text style={styles.todayButtonText}>Today</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.cancelButton} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.applyButton, !canApply && styles.applyButtonDisabled]}
            onPress={applySelection}
            disabled={!canApply}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canApply }}
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={resolved === 'dark' ? palette.background : '#fff'} />
            <Text style={styles.applyText}>{applyLabel || (mode === 'range' ? 'Apply Period' : 'Set Date')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function RangeHeaderCell({ label, date, active }: { label: string; date: Date | null; active: boolean }) {
  // This cell belongs to the unchanged dark-blue Hero in both appearances.
  const styles = baseStyles;
  return (
    <View style={[styles.rangeHeaderCell, active && styles.rangeHeaderCellActive]}>
      <Text style={styles.headerLabel}>{label.toUpperCase()}</Text>
      <Text style={styles.headerDate}>{date ? formatCalendarDate(date) : 'Select date'}</Text>
    </View>
  );
}

function formatCalendarDate(date: Date) {
  return `${MONTH_NAMES[date.getMonth()].slice(0, 3)} ${date.getDate()}, ${date.getFullYear()}`;
}

const baseStyles = StyleSheet.create({
  shell: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: 'rgba(16,33,61,0.10)',
    marginTop: 12,
    marginBottom: 2,
    ...shadow.soft,
  },
  hero: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 13 },
  heroTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  heroIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: '#FFB2AA', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.8 },
  title: { color: '#fff', fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 1 },
  subtitle: { color: 'rgba(255,255,255,0.70)', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  closeButton: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  rangeHeader: { flexDirection: 'row', alignItems: 'center', marginTop: 13, gap: 7 },
  rangeHeaderCell: { flex: 1, minHeight: 58, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  rangeHeaderCellActive: { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,178,170,0.55)' },
  rangeArrow: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  singleHeader: { marginTop: 13, minHeight: 58, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  headerLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.75 },
  headerDate: { color: '#fff', fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 3 },
  body: { paddingHorizontal: 11, paddingTop: 11, paddingBottom: 12 },
  monthNavigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  monthButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  monthButtonDisabled: { opacity: 0.42 },
  monthTitleWrap: { alignItems: 'center' },
  monthTitle: { color: colors.text, fontSize: 16, lineHeight: 19, fontWeight: '900' },
  monthYear: { color: colors.mutedText, fontSize: 11, lineHeight: 14, fontWeight: '800', marginTop: 1 },
  weekHeader: { flexDirection: 'row', marginBottom: 3 },
  weekday: { width: '14.2857%', textAlign: 'center', color: colors.mutedText, fontSize: 9, lineHeight: 14, fontWeight: '900', letterSpacing: 0.25 },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  daySlot: { width: '14.2857%', height: 42, alignItems: 'center', justifyContent: 'center' },
  daySlotInRange: { backgroundColor: RANGE_TINT },
  dayButton: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dayButtonSelected: { backgroundColor: colors.navy },
  dayButtonToday: { borderWidth: 1.5, borderColor: colors.coral },
  dayButtonDisabled: { opacity: 0.5 },
  dayText: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  dayTextOutside: { color: '#A7AFBC' },
  dayTextDisabled: { color: DISABLED_TEXT },
  dayTextSelected: { color: '#fff', fontWeight: '900' },
  selectionHint: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9, backgroundColor: '#F8FAFD', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', paddingHorizontal: 10, paddingVertical: 8 },
  hintIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  hintText: { color: colors.text, fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  hintMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 },
  todayButton: { minHeight: 36, borderRadius: 12, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  todayButtonText: { color: '#B54539', fontSize: 11, fontWeight: '900' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  cancelButton: { minHeight: 47, minWidth: 92, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.12)', paddingHorizontal: 13 },
  cancelText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  applyButton: { flex: 1, minHeight: 47, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, paddingHorizontal: 13 },
  applyButtonDisabled: { opacity: 0.38 },
  applyText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
});
