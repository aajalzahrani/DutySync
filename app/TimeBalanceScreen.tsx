import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import DateTimePicker from './components/SemanticDateTimePicker';
import { consumeCoverageEventLinkResult } from './timeBalance/coverageEventLinkSession';
import {
  adjustTimeBalance,
  cancelTimeBackRequest,
  completeCoverageClaim,
  completeTimeBackRequest,
  commitLegacyTimeBalanceMigration,
  createCoverageOpportunity,
  decideCoverageClaim,
  decideTimeBackRequest,
  loadMyTimeBalance,
  loadTimeBackOptions,
  loadTimeBalanceManagement,
  markTimeBackScheduled,
  previewLegacyTimeBalanceMigration,
  requestCoverageClaim,
  requestTimeBack,
  saveTimeBalancePolicy,
  searchTimeBalanceEmployees,
  updateCoverageOpportunity,
} from './timeBalance/timeBalanceService';
import type {
  CoverageClaim,
  CoverageDurationMode,
  CoverageOpportunity,
  CoverageType,
  CoverageWindow,
  LegacyTimeBalanceMigrationPreview,
  TimeBackGuidance,
  TimeBackOption,
  TimeBackRequest,
  TimeBalanceEmployeeSearchRow,
  TimeBalanceManagementSnapshot,
  TimeBalancePolicy,
  TimeBalanceSnapshot,
} from './timeBalance/timeBalanceTypes';

const HIT = { top: 8, bottom: 8, left: 8, right: 8 } as const;
const CARD_BORDER = '#E9E0D9';

const COVERAGE_DURATION_OPTIONS: Array<{ key: CoverageDurationMode; label: string }> = [
  { key: '6h', label: '6h' },
  { key: '12h', label: '12h' },
  { key: 'other', label: 'Others' },
];
const COVERAGE_TYPE_OPTIONS: Array<{ key: CoverageType; label: string }> = [
  { key: 'shift', label: 'Shift' },
  { key: 'cctt', label: 'CCTT' },
  { key: 'admin', label: 'Admin' },
];

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function formatLocalDateKey(value: Date) {
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

function formatLocalTimeKey(value: Date) {
  return `${pad2(value.getHours())}:${pad2(value.getMinutes())}`;
}

function dateForDateKey(value?: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) {
    const parsed = new Date(`${value}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function dateForTimeKey(value?: string) {
  const now = new Date();
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
  if (!match) {
    now.setMinutes(0, 0, 0);
    return now;
  }
  now.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return now;
}

function addDaysDateKey(dateIso: string, days: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ''));
  if (!match) return '';
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days, 9, 0, 0)).toISOString().slice(0, 10);
}

function coverageEndFromStart(dateIso: string, startTime: string, durationHours: number) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(startTime || ''));
  if (!match || !dateIso) return { endDate: '', endTime: '', crossesMidnight: false };
  const startMinutes = Number(match[1]) * 60 + Number(match[2]);
  const total = startMinutes + durationHours * 60;
  const dayOffset = Math.floor(total / (24 * 60));
  const end = total % (24 * 60);
  return {
    endDate: addDaysDateKey(dateIso, dayOffset),
    endTime: `${pad2(Math.floor(end / 60))}:${pad2(end % 60)}`,
    crossesMidnight: dayOffset > 0,
  };
}

function coverageIntervalMinutes(dateIso: string, startTime: string, endDateIso: string, endTime: string) {
  const start = Date.parse(`${dateIso}T${startTime}:00+03:00`);
  const end = Date.parse(`${endDateIso}T${endTime}:00+03:00`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 60000);
}

function coverageIntervalFitsCalendarDayCap(dateIso: string, startTime: string, endDateIso: string, endTime: string) {
  let cursor = Date.parse(`${dateIso}T${startTime}:00+03:00`);
  const end = Date.parse(`${endDateIso}T${endTime}:00+03:00`);
  if (!Number.isFinite(cursor) || !Number.isFinite(end) || end <= cursor) return false;
  while (cursor < end) {
    const currentDate = new Date(cursor).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
    const nextDate = addDaysDateKey(currentDate, 1);
    const dayEnd = Date.parse(`${nextDate}T00:00:00+03:00`);
    const segmentEnd = Math.min(end, dayEnd);
    if ((segmentEnd - cursor) / 60000 > 720) return false;
    cursor = segmentEnd;
  }
  return true;
}

function normalizedNumber(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function hours(minutes?: number) {
  const value = Number(minutes || 0) / 60;
  if (!Number.isFinite(value)) return '0h';
  const rounded = Number(value.toFixed(2));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}h`;
}

function signedHours(minutes?: number) {
  const value = Number(minutes || 0);
  if (!value) return '0h';
  return `${value > 0 ? '+' : '−'}${hours(Math.abs(value))}`;
}

function dateLabel(dateIso?: string) {
  if (!dateIso) return 'Date unavailable';
  const parsed = new Date(`${dateIso}T12:00:00+03:00`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function timestampLabel(value?: string | null) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function timeLabel(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function requestTimestampLabel(value?: string | null) {
  if (!value) return 'Time unavailable';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Time unavailable';
  const date = parsed.toLocaleDateString('en-US', { timeZone: 'Asia/Riyadh', month: 'short', day: 'numeric', year: 'numeric' });
  const time = parsed.toLocaleTimeString('en-US', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  return `${date} · ${time}`;
}

function coverageTypeLabel(value?: CoverageType | string) {
  if (value === 'cctt') return 'CCTT';
  if (value === 'admin') return 'Admin';
  return 'Shift';
}

function coverageOpportunityRange(opportunity: CoverageOpportunity) {
  if (!opportunity.endDate || opportunity.endDate === opportunity.date) return `${opportunity.startTime}–${opportunity.endTime}`;
  return `${opportunity.startTime} → ${dateLabel(opportunity.endDate)} ${opportunity.endTime}`;
}

function riyadhDateKeyFromTimestamp(value?: string) {
  if (!value) return '';
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  const local = new Date(ms + (3 * 60 * 60 * 1000));
  return `${local.getUTCFullYear()}-${pad2(local.getUTCMonth() + 1)}-${pad2(local.getUTCDate())}`;
}

function riyadhTimeLabel(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('en-US', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hour12: false });
}

function coverageClaimRange(startAt?: string, endAt?: string) {
  const startDate = riyadhDateKeyFromTimestamp(startAt);
  const endDate = riyadhDateKeyFromTimestamp(endAt);
  if (!startDate || !endDate) return `${riyadhTimeLabel(startAt)}–${riyadhTimeLabel(endAt)}`;
  if (startDate === endDate) return `${dateLabel(startDate)} · ${riyadhTimeLabel(startAt)}–${riyadhTimeLabel(endAt)}`;
  return `${dateLabel(startDate)} ${riyadhTimeLabel(startAt)} → ${dateLabel(endDate)} ${riyadhTimeLabel(endAt)}`;
}

function cleanStatus(value?: string) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function coverageScheduleLabel(claim: CoverageClaim) {
  if (claim.status === 'approved') {
    return `${claim.settlement === 'time_balance' ? 'Time Owing' : 'Overtime'} Event required`;
  }
  if (claim.linkedEventId && claim.scheduleConfirmationSource === 'shift_event') return 'Scheduled · Event linked';
  return 'Scheduled';
}

function riyadhEventPrefillParts(value?: string) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return { date: '', shift: 'day' as const };
  const local = new Date(ms + (3 * 60 * 60 * 1000));
  const date = `${local.getUTCFullYear()}-${pad2(local.getUTCMonth() + 1)}-${pad2(local.getUTCDate())}`;
  const hour = local.getUTCHours();
  return { date, shift: (hour >= 19 || hour < 7 ? 'night' : 'day') as 'day' | 'night' };
}

function completedCoverageRecency(claims: CoverageClaim[], employeeDocumentId: string) {
  const completed = claims
    .filter((row) => row.employeeDocumentId === employeeDocumentId && row.status === 'completed' && row.completedAt)
    .map((row) => Date.parse(String(row.completedAt)))
    .filter(Number.isFinite)
    .sort((a, b) => b - a);
  const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
  return {
    count30d: completed.filter((ms) => ms >= cutoff).length,
    lastAt: completed[0] ? new Date(completed[0]).toISOString() : null,
  };
}

function statusTone(status?: string) {
  const key = String(status || '').toLowerCase();
  if (['approved', 'confirmed', 'completed', 'filled'].includes(key)) return { bg: '#E8F6EE', fg: '#2B7655', border: '#CDE7D6' };
  if (['declined', 'cancelled', 'canceled'].includes(key)) return { bg: '#FFF0ED', fg: '#B44F44', border: '#F0D1CA' };
  if (['pending', 'filling'].includes(key)) return { bg: '#FFF6DF', fg: '#93600D', border: '#EAD9AE' };
  return { bg: '#EEF5FC', fg: '#3E648E', border: '#D7E4F1' };
}

function StatusPill({ status }: { status?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  const tone = statusTone(status);
  return (
    <View style={[s.statusPill, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <Text style={[s.statusText, { color: tone.fg }]}>{cleanStatus(status || 'Open')}</Text>
    </View>
  );
}

function HeroGraphic() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <View pointerEvents="none" style={s.heroGraphic}>
      <View style={[s.heroStrip, s.heroStripA]}>
        <View style={s.heroStripDotPurple} /><View style={s.heroStripLine} />
      </View>
      <View style={[s.heroStrip, s.heroStripB]}>
        <View style={s.heroStripDotSage} /><View style={[s.heroStripLine, { width: 52 }]} />
      </View>
      <View style={[s.heroStrip, s.heroStripC]}>
        <View style={s.heroStripDotBlue} /><View style={[s.heroStripLine, { width: 38 }]} />
      </View>
      <View style={s.heroBalanceChip}><Text style={s.heroBalanceChipText}>TIME</Text></View>
      <View style={s.heroClock}><Ionicons name="time-outline" size={20} color={colors.white} /></View>
    </View>
  );
}

function SectionHeader({ title, subtitle, action, onAction }: { title: string; subtitle?: string; action?: string; onAction?: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <View style={s.sectionHeader}>
      <View style={{ flex: 1 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        {!!subtitle && <Text style={s.sectionSubtitle}>{subtitle}</Text>}
      </View>
      {!!action && !!onAction && (
        <TouchableOpacity onPress={onAction} hitSlop={HIT} style={s.headerAction} accessibilityRole="button">
          <Text style={s.headerActionText}>{action}</Text><Ionicons name="chevron-forward" size={15} color={appearanceColor(colors.navy, 'text')} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function BalanceMetric({ icon, label, value, tone }: { icon: any; label: string; value: string; tone: 'sage' | 'lavender' | 'coral' | 'blue' | 'purple' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  const map = {
    sage: { bg: '#E8F6EE', fg: '#2B7655' },
    lavender: { bg: '#EEEAFE', fg: '#6651C7' },
    coral: { bg: '#FFF0EB', fg: '#C55B4F' },
    blue: { bg: '#EAF3FA', fg: '#3A679B' },
    purple: { bg: '#EEEAFE', fg: '#6651C7' },
  } as const;
  const t = map[tone];
  return (
    <View style={s.metric}>
      <View style={[s.metricIcon, { backgroundColor: appearance.color(t.bg, tone === 'sage' ? 'successSoft' : tone === 'blue' ? 'infoSoft' : tone === 'coral' ? 'accentSoft' : 'violetSoft') }]}><Ionicons name={icon} size={18} color={appearance.color(t.fg, tone === 'sage' ? 'success' : tone === 'blue' ? 'info' : tone === 'coral' ? 'accent' : 'violet')} /></View>
      <Text style={s.metricLabel}>{label}</Text>
      <Text style={[s.metricValue, { color: appearance.color(t.fg, tone === 'sage' ? 'success' : tone === 'blue' ? 'info' : tone === 'coral' ? 'accent' : 'violet') }]}>{value}</Text>
    </View>
  );
}

function EmptyState({ icon, title, subtitle }: { icon: any; title: string; subtitle: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <View style={s.emptyCard}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={23} color={appearanceColor(colors.navy, 'text')} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptySubtitle}>{subtitle}</Text>
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled = false, loading = false, icon = 'arrow-forward' }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean; icon?: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={onPress}
      disabled={disabled || loading}
      style={[s.primaryButton, (disabled || loading) && s.buttonDisabled]}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name={icon} size={18} color={colors.white} />}
      <Text style={s.primaryButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

function SecondaryButton({ label, onPress, disabled = false, icon = 'chevron-forward' }: { label: string; onPress: () => void; disabled?: boolean; icon?: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <TouchableOpacity activeOpacity={0.86} onPress={onPress} disabled={disabled} style={[s.secondaryButton, disabled && s.buttonDisabled]} accessibilityRole="button" accessibilityState={{ disabled }}>
      <Ionicons name={icon} size={17} color={appearanceColor(colors.navy, 'text')} /><Text style={s.secondaryButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

function InputField({ label, value, onChangeText, placeholder, keyboardType = 'default', multiline = false, returnKeyType = 'done' }: { label: string; value: string; onChangeText: (value: string) => void; placeholder?: string; keyboardType?: any; multiline?: boolean; returnKeyType?: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <View style={s.inputWrap}>
      <Text style={s.inputLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={appearanceColor("#9AA5B4", 'placeholder')}
        keyboardType={keyboardType}
        multiline={multiline}
        returnKeyType={multiline ? undefined : returnKeyType}
        blurOnSubmit={!multiline}
        onSubmitEditing={() => { if (!multiline) Keyboard.dismiss(); }}
        style={[s.input, multiline && s.inputMultiline]}
        selectionColor={colors.coral}
      />
    </View>
  );
}

function NumericStepper({ label, value, onChange, step, min, max, suffix = '', hint, allowUnset = false }: { label: string; value: number | null; onChange: (value: number | null) => void; step: number; min: number; max: number; suffix?: string; hint?: string; allowUnset?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  const numeric = value == null ? null : Number(value);
  const decreaseDisabled = numeric == null || numeric <= min;
  const increaseDisabled = numeric != null && numeric >= max;
  const formatted = numeric == null ? 'Not set' : `${Number.isInteger(numeric) ? numeric.toFixed(0) : String(normalizedNumber(numeric))}${suffix}`;
  return (
    <View style={s.stepperWrap}>
      <View style={s.stepperLabelRow}>
        <Text style={s.inputLabel}>{label}</Text>
        {allowUnset && numeric != null ? <TouchableOpacity onPress={() => onChange(null)} hitSlop={HIT} accessibilityRole="button"><Text style={s.stepperClear}>Clear</Text></TouchableOpacity> : null}
      </View>
      <View style={s.stepper}>
        <TouchableOpacity
          onPress={() => numeric != null && onChange(normalizedNumber(Math.max(min, numeric - step)))}
          disabled={decreaseDisabled}
          style={[s.stepperButton, decreaseDisabled && s.stepperButtonDisabled]}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          accessibilityState={{ disabled: decreaseDisabled }}
        >
          <Ionicons name="remove" size={20} color={appearanceColor(colors.navy, 'text')} />
        </TouchableOpacity>
        <View style={s.stepperValueWrap}>
          <Text style={s.stepperValue}>{formatted}</Text>
          {!!hint && <Text style={s.stepperHint}>{hint}</Text>}
        </View>
        <TouchableOpacity
          onPress={() => onChange(numeric == null ? min : normalizedNumber(Math.min(max, numeric + step)))}
          disabled={increaseDisabled}
          style={[s.stepperButton, s.stepperButtonPlus, increaseDisabled && s.stepperButtonDisabled]}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          accessibilityState={{ disabled: increaseDisabled }}
        >
          <Ionicons name="add" size={20} color={appearanceColor("#2B7655", 'success')} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function PickerField({ label, value, placeholder, icon, onPress }: { label: string; value?: string; placeholder: string; icon: any; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <View style={s.inputWrap}>
      <Text style={s.inputLabel}>{label}</Text>
      <TouchableOpacity onPress={onPress} activeOpacity={0.86} style={s.pickerButton} accessibilityRole="button" accessibilityLabel={`${label}: ${value || placeholder}`}>
        <Ionicons name={icon} size={18} color={appearanceColor(colors.coral, 'accent')} />
        <Text style={[s.pickerText, !value && s.pickerPlaceholder]}>{value || placeholder}</Text>
        <Ionicons name="chevron-down" size={17} color={appearanceColor("#6F7C8E", 'secondary')} />
      </TouchableOpacity>
    </View>
  );
}

function Choice({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={onPress}
      style={[s.choice, selected && s.choiceSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {!!icon && <Ionicons name={icon} size={17} color={selected ? appearanceColor(colors.navy, 'text') : appearanceColor('#6C788B', 'secondary')} />}
      <Text style={[s.choiceText, selected && s.choiceTextSelected]}>{label}</Text>
      {selected && <Ionicons name="checkmark-circle" size={17} color={appearanceColor("#2B7655", 'success')} />}
    </TouchableOpacity>
  );
}

function Sheet({ visible, title, subtitle, onClose, children }: { visible: boolean; title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={s.modalRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? Math.max(insets.top, 0) : 0}
      >
        <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => { Keyboard.dismiss(); onClose(); }} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={s.sheet}>
          <View style={s.sheetGrabber} />
          <View style={s.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.sheetTitle}>{title}</Text>
              {!!subtitle && <Text style={s.sheetSubtitle}>{subtitle}</Text>}
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={HIT} style={s.sheetClose} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={appearanceColor(colors.navy, 'text')} />
            </TouchableOpacity>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.sheetContent, { paddingBottom: Math.max(34, insets.bottom + 24) }]}
          >{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function TimeBalanceScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalance);
  const s = appearance.styles;
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const linkedEntityId = String(route?.params?.entityId || '').trim();
  const linkedTimeBackRequestId = String(route?.params?.timeBackRequestId || '').trim();
  const linkedClaimId = String(route?.params?.claimId || '').trim();
  const linkedSubtype = String(route?.params?.timeBalanceSubtype || '').trim();
  const linkedRequestId = linkedTimeBackRequestId || linkedClaimId || linkedEntityId;
  const scrollRef = useRef<ScrollView>(null);
  const linkedScrollDoneRef = useRef('');
  const [snapshot, setSnapshot] = useState<TimeBalanceSnapshot | null>(null);
  const [management, setManagement] = useState<TimeBalanceManagementSnapshot | null>(null);
  const balanceFlightRef = useRef<Promise<TimeBalanceSnapshot> | null>(null);
  const managementFlightRef = useRef<Promise<TimeBalanceManagementSnapshot> | null>(null);
  const mountedRef = useRef(true);
  const lastBalanceLoadAtRef = useRef(0);
  const [mode, setMode] = useState<'balance' | 'management'>('balance');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const [coverageSheet, setCoverageSheet] = useState<CoverageOpportunity | null>(null);
  const [selectedCoverageWindow, setSelectedCoverageWindow] = useState<CoverageWindow | null>(null);
  const [coverageSettlement, setCoverageSettlement] = useState<'overtime' | 'time_balance'>('time_balance');
  const [timeBackSheet, setTimeBackSheet] = useState(false);
  const [timeBackOptions, setTimeBackOptions] = useState<TimeBackOption[]>([]);
  const [timeBackGuidance, setTimeBackGuidance] = useState<TimeBackGuidance | null>(null);
  const [timeBackLoading, setTimeBackLoading] = useState(false);
  const [claimReview, setClaimReview] = useState<CoverageClaim | null>(null);
  const [completionClaim, setCompletionClaim] = useState<CoverageClaim | null>(null);
  const [completionHours, setCompletionHours] = useState(0);

  const [createCoverageOpen, setCreateCoverageOpen] = useState(false);
  const [editingCoverage, setEditingCoverage] = useState<CoverageOpportunity | null>(null);
  const [coverageDate, setCoverageDate] = useState('');
  const [coverageStart, setCoverageStart] = useState('');
  const [coverageEndDate, setCoverageEndDate] = useState('');
  const [coverageEnd, setCoverageEnd] = useState('');
  const [coverageDurationMode, setCoverageDurationMode] = useState<CoverageDurationMode>('6h');
  const [coverageType, setCoverageType] = useState<CoverageType>('shift');
  const [coverageNeed, setCoverageNeed] = useState(1);
  const [coveragePicker, setCoveragePicker] = useState<'date' | 'start' | 'endDate' | 'end' | ''>('');
  const [coverageOvertime, setCoverageOvertime] = useState(true);
  const [coverageTimeBalance, setCoverageTimeBalance] = useState(true);

  const [policyOpen, setPolicyOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [legacyPreview, setLegacyPreview] = useState<LegacyTimeBalanceMigrationPreview | null>(null);
  const [policyDraft, setPolicyDraft] = useState<{ multiplier: number; thresholdHours: number; educationMarginHours: number; minimumOnDutyStaff: number | null; lineManagerManual: boolean; enabled: boolean }>({ multiplier: 1.5, thresholdHours: 12, educationMarginHours: 0, minimumOnDutyStaff: null, lineManagerManual: true, enabled: true });

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustSearch, setAdjustSearch] = useState('');
  const [adjustResults, setAdjustResults] = useState<TimeBalanceEmployeeSearchRow[]>([]);
  const [adjustEmployee, setAdjustEmployee] = useState<TimeBalanceEmployeeSearchRow | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'deduct'>('add');
  const [adjustHours, setAdjustHours] = useState(1);
  const [adjustReason, setAdjustReason] = useState('schedule_correction');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustEffectiveDate, setAdjustEffectiveDate] = useState('');
  const [adjustDatePicker, setAdjustDatePicker] = useState(false);

  const readOnly = session.isViewAsActive;

  const requestBalanceSnapshot = useCallback(() => {
    if (balanceFlightRef.current) return balanceFlightRef.current;
    const flight = loadMyTimeBalance()
      .then((next) => {
        if (mountedRef.current) {
          setSnapshot(next);
          setError('');
          lastBalanceLoadAtRef.current = Date.now();
        }
        return next;
      })
      .catch((e: any) => {
        if (mountedRef.current) setError(String(e?.message || 'Time Balance is temporarily unavailable.'));
        throw e;
      })
      .finally(() => {
        if (balanceFlightRef.current === flight) balanceFlightRef.current = null;
        if (mountedRef.current) setLoading(false);
      });
    balanceFlightRef.current = flight;
    return flight;
  }, []);

  const loadBalance = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try { await requestBalanceSnapshot(); } catch { /* error state is rendered inline */ }
  }, [requestBalanceSnapshot]);

  const requestManagementSnapshot = useCallback(() => {
    if (managementFlightRef.current) return managementFlightRef.current;
    const flight = loadTimeBalanceManagement()
      .then((next) => {
        if (mountedRef.current) setManagement(next);
        return next;
      })
      .finally(() => {
        if (managementFlightRef.current === flight) managementFlightRef.current = null;
      });
    managementFlightRef.current = flight;
    return flight;
  }, []);

  const loadManagement = useCallback(async () => {
    setMode('management');
    if (!management) setBusyKey('management-load');
    try {
      const next = await requestManagementSnapshot();
      if (!next.canManage) {
        setMode('balance');
        Alert.alert('Management unavailable', 'Management access is not available.');
      }
    } catch (e: any) {
      setMode('balance');
      Alert.alert('Could not load management', String(e?.message || 'Please try again.'));
    } finally {
      setBusyKey((current) => current === 'management-load' ? '' : current);
    }
  }, [management, requestManagementSnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    void requestBalanceSnapshot().catch(() => undefined);
    const unsubscribe = navigation?.addListener?.('focus', () => {
      const linked = consumeCoverageEventLinkResult();
      if (linked) {
        const scheduledAt = new Date().toISOString();
        setManagement((current) => current ? {
          ...current,
          coverageClaims: current.coverageClaims.map((claim) => claim.id === linked.claimId ? {
            ...claim,
            status: 'confirmed',
            scheduleStatus: 'confirmed_event',
            linkedEventId: linked.eventId,
            linkedEventRevision: linked.eventRevision,
            scheduleConfirmationSource: 'shift_event',
            scheduledAt,
          } : claim),
        } : current);
        setSnapshot((current) => current ? {
          ...current,
          myCoverageClaims: (current.myCoverageClaims || []).map((claim) => claim.id === linked.claimId ? {
            ...claim,
            status: 'confirmed',
            scheduleStatus: 'confirmed_event',
            linkedEventId: linked.eventId,
            linkedEventRevision: linked.eventRevision,
            scheduleConfirmationSource: 'shift_event',
            scheduledAt,
          } : claim),
        } : current);
      }
      if (!mountedRef.current || Date.now() - lastBalanceLoadAtRef.current < 15_000) return;
      void requestBalanceSnapshot().catch(() => undefined);
    });
    return () => { mountedRef.current = false; unsubscribe?.(); };
  }, [navigation, requestBalanceSnapshot]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (mode === 'management') {
        const [nextManagement] = await Promise.all([
          requestManagementSnapshot(),
          requestBalanceSnapshot().catch(() => null),
        ]);
        if (mountedRef.current) setManagement(nextManagement);
      } else {
        await requestBalanceSnapshot().catch(() => null);
      }
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [mode, requestBalanceSnapshot, requestManagementSnapshot]);

  const openCoverage = (opportunity: CoverageOpportunity) => {
    const first = opportunity.eligibleWindows?.[0] || null;
    if (!first) return;
    setCoverageSheet(opportunity);
    setSelectedCoverageWindow(first);
    setCoverageSettlement(opportunity.allowTimeBalance ? 'time_balance' : 'overtime');
  };

  const submitCoverage = async (oneTapWindow?: CoverageWindow) => {
    const window = oneTapWindow || selectedCoverageWindow;
    if (!coverageSheet || !window || readOnly) return;
    const key = `claim-${coverageSheet.id}`;
    setBusyKey(key);
    try {
      await requestCoverageClaim({
        opportunityId: coverageSheet.id,
        startAt: window.startAt,
        endAt: window.endAt,
        settlement: coverageSettlement,
      });
      setCoverageSheet(null);
      await loadBalance(false);
      Alert.alert('Request submitted', 'Your coverage request is waiting for approval.');
    } catch (e: any) {
      Alert.alert('Coverage request', String(e?.message || 'This request could not be submitted.'));
    } finally {
      setBusyKey('');
    }
  };

  const openTimeBack = async () => {
    if (readOnly) return;
    setTimeBackSheet(true);
    setTimeBackLoading(true);
    try {
      const result = await loadTimeBackOptions();
      const ranked = [...(result.options || [])].sort((a, b) => {
        const marginA = Number(a.onDutyStaff || 0) - Number(a.minimumOnDutyStaff || 0);
        const marginB = Number(b.onDutyStaff || 0) - Number(b.minimumOnDutyStaff || 0);
        if (marginA !== marginB) return marginB - marginA;
        return Date.parse(a.startAt) - Date.parse(b.startAt);
      });
      setTimeBackOptions(ranked);
      setTimeBackGuidance(result.guidance || null);
    } catch (e: any) {
      setTimeBackOptions([]);
      setTimeBackGuidance(null);
      Alert.alert('Time Back options', String(e?.message || 'Could not check eligible shifts.'));
    } finally {
      setTimeBackLoading(false);
    }
  };

  const submitTimeBack = async (option: TimeBackOption) => {
    setBusyKey(`timeback-${option.startAt}`);
    try {
      await requestTimeBack(option.startAt, option.endAt);
      setTimeBackSheet(false);
      await loadBalance(false);
      Alert.alert('Request submitted', `${hours(option.minutes)} reserved until a decision is made.`);
    } catch (e: any) {
      Alert.alert('Time Back request', String(e?.message || 'This request could not be submitted.'));
    } finally {
      setBusyKey('');
    }
  };

  const cancelMyTimeBack = (request: TimeBackRequest) => {
    if (readOnly) return;
    Alert.alert('Cancel Time Back request?', `${hours(request.minutes)} will return to your available balance.`, [
      { text: 'Keep request', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => void (async () => {
        setBusyKey(`cancel-${request.id}`);
        try { await cancelTimeBackRequest(request.id); await loadBalance(false); } catch (e: any) { Alert.alert('Could not cancel', String(e?.message || 'Please try again.')); } finally { setBusyKey(''); }
      })() },
    ]);
  };

  const resetCoverageForm = () => {
    setCoverageDate(''); setCoverageStart(''); setCoverageEndDate(''); setCoverageEnd(''); setCoverageDurationMode('6h'); setCoverageType('shift'); setCoverageNeed(1); setCoveragePicker('');
    setCoverageOvertime(true); setCoverageTimeBalance(true); setEditingCoverage(null);
  };

  const openCreateCoverage = () => {
    resetCoverageForm();
    setCreateCoverageOpen(true);
  };

  const openEditCoverage = (opportunity: CoverageOpportunity) => {
    setEditingCoverage(opportunity);
    setCoverageDate(opportunity.date);
    setCoverageStart(opportunity.startTime);
    setCoverageEndDate(opportunity.endDate || opportunity.date);
    setCoverageEnd(opportunity.endTime);
    setCoverageDurationMode(opportunity.durationMode || (opportunity.durationMinutes === 12 * 60 ? '12h' : opportunity.durationMinutes === 6 * 60 ? '6h' : 'other'));
    setCoverageType(opportunity.coverageType || 'shift');
    setCoverageNeed(Math.max(Number(opportunity.employeesNeeded || 1), 1));
    setCoverageOvertime(opportunity.allowOvertime);
    setCoverageTimeBalance(opportunity.allowTimeBalance);
    setCreateCoverageOpen(true);
  };

  const createCoverage = async (publish: boolean) => {
    if (readOnly) return;
    setBusyKey('create-coverage');
    const standardDurationHours = coverageDurationMode === '12h' ? 12 : 6;
    const standardEnd = coverageDurationMode === 'other' ? null : coverageEndFromStart(coverageDate, coverageStart, standardDurationHours);
    const effectiveEndDate = coverageDurationMode === 'other' ? coverageEndDate : standardEnd?.endDate || '';
    const effectiveEndTime = coverageDurationMode === 'other' ? coverageEnd : standardEnd?.endTime || '';
    const changes = {
      date: coverageDate.trim(),
      endDate: effectiveEndDate.trim(),
      startTime: coverageStart.trim(),
      endTime: effectiveEndTime.trim(),
      durationMode: coverageDurationMode,
      coverageType,
      employeesNeeded: coverageNeed,
      allowOvertime: coverageOvertime,
      allowTimeBalance: coverageTimeBalance,
    };
    try {
      if (editingCoverage) {
        await updateCoverageOpportunity(editingCoverage.id, 'edit', changes);
      } else {
        await createCoverageOpportunity({ ...changes, publish });
      }
      setCreateCoverageOpen(false);
      resetCoverageForm();
      setManagement(await requestManagementSnapshot());
      Alert.alert(
        editingCoverage ? 'Coverage updated' : publish ? 'Coverage published' : 'Draft saved',
        editingCoverage ? 'Coverage updated.' : publish ? 'Coverage published.' : 'Draft saved.',
      );
    } catch (e: any) {
      Alert.alert('Coverage', String(e?.message || 'Coverage could not be saved.'));
    } finally { setBusyKey(''); }
  };

  const coverageAction = async (opportunity: CoverageOpportunity, action: 'publish' | 'cancel') => {
    setBusyKey(`${action}-${opportunity.id}`);
    try {
      await updateCoverageOpportunity(opportunity.id, action);
      setManagement(await requestManagementSnapshot());
    } catch (e: any) { Alert.alert('Coverage', String(e?.message || 'Coverage could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const openCoverageEvent = useCallback((claim: CoverageClaim) => {
    const parts = riyadhEventPrefillParts(claim.startAt);
    navigation.navigate('Events', {
      eventPrefill: {
        source: 'time_balance_coverage',
        coverageClaimId: claim.id,
        coverageOpportunityId: claim.opportunityId,
        coverageStartAt: claim.startAt,
        coverageEndAt: claim.endAt,
        timeBalanceCoverageType: claim.coverageType || 'shift',
        employeeId: claim.employeeId,
        employeeName: claim.employeeName,
        date: parts.date,
        shift: parts.shift,
        area: 'all',
        code: '',
        eventType: claim.settlement === 'time_balance' ? 'time_owing' : 'overtime',
        hours: String(Number(claim.minutes || 0) / 60),
        reason: `Open Coverage · ${coverageTypeLabel(claim.coverageType)}`,
        notes: '',
      },
    });
  }, [navigation]);

  const decideClaim = async (claim: CoverageClaim, decision: 'approve' | 'decline') => {
    setBusyKey(`claim-decision-${claim.id}`);
    try {
      const result = await decideCoverageClaim(claim.id, decision);
      setManagement(await requestManagementSnapshot());
      setClaimReview(null);
      if (decision === 'approve' && result?.claim) openCoverageEvent(result.claim);
    } catch (e: any) { Alert.alert('Coverage request', String(e?.message || 'Request could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const completeClaim = (claim: CoverageClaim) => {
    if (readOnly) return;
    setCompletionClaim(claim);
    setCompletionHours(Number((Number(claim.minutes || 0) / 60).toFixed(2)));
  };

  const submitCoverageCompletion = async () => {
    if (!completionClaim) return;
    setBusyKey(`complete-claim-${completionClaim.id}`);
    try {
      await completeCoverageClaim(completionClaim.id, Math.round(completionHours * 60));
      setCompletionClaim(null);
      setManagement(await requestManagementSnapshot());
      await loadBalance(false);
    } catch (e: any) {
      Alert.alert('Coverage completion', String(e?.message || 'Could not record completion.'));
    } finally {
      setBusyKey('');
    }
  };

  const decideTimeBack = async (request: TimeBackRequest, decision: 'approve' | 'decline') => {
    setBusyKey(`tb-decision-${request.id}`);
    try { await decideTimeBackRequest(request.id, decision); setManagement(await requestManagementSnapshot()); }
    catch (e: any) { Alert.alert('Time Back request', String(e?.message || 'Request could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const markTimeBackSchedule = (request: TimeBackRequest) => {
    if (readOnly) return;
    Alert.alert('Confirm schedule update', 'Confirm after this Time Back has been applied to the schedule.', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Mark Scheduled', onPress: () => void (async () => {
        setBusyKey(`tb-schedule-${request.id}`);
        try { await markTimeBackScheduled(request.id); setManagement(await requestManagementSnapshot()); await loadBalance(false); }
        catch (e: any) { Alert.alert('Time Back schedule', String(e?.message || 'Could not confirm schedule placement.')); }
        finally { setBusyKey(''); }
      })() },
    ]);
  };

  const completeTimeBack = async (request: TimeBackRequest) => {
    setBusyKey(`tb-complete-${request.id}`);
    try { await completeTimeBackRequest(request.id); setManagement(await requestManagementSnapshot()); await loadBalance(false); }
    catch (e: any) { Alert.alert('Time Back completion', String(e?.message || 'Could not record completion.')); }
    finally { setBusyKey(''); }
  };

  const openLegacyMigration = async () => {
    setBusyKey('legacy-preview');
    try {
      const preview = await previewLegacyTimeBalanceMigration();
      setLegacyPreview(preview);
      setLegacyOpen(true);
    } catch (e: any) {
      Alert.alert('Legacy Balance', String(e?.message || 'Legacy Time Balance preview is unavailable.'));
    } finally {
      setBusyKey('');
    }
  };

  const commitLegacyMigration = async () => {
    if (!legacyPreview?.importable || !legacyPreview.sourceFileSha256) return;
    Alert.alert(
      'Import legacy balances?',
      `Import ${legacyPreview.rowCount} historical entries for ${legacyPreview.employeeTotals.length} employees?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Import',
          onPress: async () => {
            setBusyKey('legacy-commit');
            try {
              await commitLegacyTimeBalanceMigration(legacyPreview.sourceFileSha256);
              const next = await previewLegacyTimeBalanceMigration();
              setLegacyPreview(next);
              await onRefresh();
            } catch (e: any) {
              Alert.alert('Legacy Balance', String(e?.message || 'Legacy balances could not be imported.'));
            } finally {
              setBusyKey('');
            }
          },
        },
      ],
    );
  };

  const openPolicy = (policy: TimeBalancePolicy) => {
    setPolicyDraft({
      multiplier: Number(policy.coverageMultiplier || 1.5),
      thresholdHours: Math.max(Number(policy.timeBackRequestThresholdMinutes || 720) / 60, 6),
      educationMarginHours: Math.max(Number(policy.educationMarginMinutes || 0) / 60, 0),
      minimumOnDutyStaff: policy.minimumOnDutyStaff == null ? null : Number(policy.minimumOnDutyStaff),
      lineManagerManual: policy.lineManagerManualAdjustmentsEnabled,
      enabled: policy.enabled,
    });
    setPolicyOpen(true);
  };

  const savePolicy = async () => {
    setBusyKey('save-policy');
    try {
      await saveTimeBalancePolicy({
        enabled: policyDraft.enabled,
        coverageMultiplier: policyDraft.multiplier,
        timeBackRequestThresholdMinutes: Math.round(policyDraft.thresholdHours * 60),
        educationMarginMinutes: Math.round(policyDraft.educationMarginHours * 60),
        minimumOnDutyStaff: policyDraft.minimumOnDutyStaff,
        lineManagerManualAdjustmentsEnabled: policyDraft.lineManagerManual,
      });
      setPolicyOpen(false);
      const next = await requestManagementSnapshot();
      setManagement(next);
      await loadBalance(false);
    } catch (e: any) { Alert.alert('Policy', String(e?.message || 'Time Balance policy could not be saved.')); }
    finally { setBusyKey(''); }
  };

  const searchEmployees = async () => {
    setBusyKey('employee-search');
    try { const result = await searchTimeBalanceEmployees(adjustSearch.trim()); setAdjustResults(result.employees || []); }
    catch (e: any) { Alert.alert('Employee search', String(e?.message || 'Search is unavailable.')); }
    finally { setBusyKey(''); }
  };

  const submitAdjustment = async () => {
    if (!adjustEmployee) return;
    setBusyKey('adjust-balance');
    try {
      await adjustTimeBalance({
        employeeDocumentId: adjustEmployee.employeeDocumentId,
        direction: adjustDirection,
        hours: adjustHours,
        reasonKey: adjustReason,
        note: adjustNote.trim(),
        effectiveDate: adjustEffectiveDate,
      });
      setAdjustOpen(false); setAdjustEmployee(null); setAdjustHours(1); setAdjustNote(''); setAdjustEffectiveDate(''); setAdjustDatePicker(false); setAdjustResults([]); setAdjustSearch('');
      await loadBalance(false);
      Alert.alert('Balance updated', 'Adjustment saved.');
    } catch (e: any) { Alert.alert('Manual adjustment', String(e?.message || 'Adjustment could not be posted.')); }
    finally { setBusyKey(''); }
  };

  const account = snapshot?.account;
  const currentPosted = Number(account?.postedMinutes || 0);
  const positiveAvailable = Math.max(Number(account?.availableMinutes || 0), 0);
  const toMakeUp = Math.max(-Number(account?.availableMinutes || 0), 0);
  const reserved = Math.max(Number(account?.reservedMinutes || 0), 0);
  const pendingCredit = (snapshot?.myCoverageClaims || []).reduce((sum, row) => {
    if (row.settlement !== 'time_balance' || !['pending', 'approved', 'confirmed'].includes(row.status)) return sum;
    return sum + Math.max(Number(row.expectedBalanceMinutes || 0), 0);
  }, 0);
  const projectedBalance = currentPosted - reserved + pendingCredit;
  const canManage = snapshot?.management?.canManage === true || snapshot?.management?.allowed === true;
  const canRequestTimeBack = !!snapshot && positiveAvailable >= Number(snapshot.policy.timeBackRequestThresholdMinutes || 0) && positiveAvailable >= 240;
  const coverageStandardEnd = coverageDurationMode === 'other' ? null : coverageEndFromStart(coverageDate, coverageStart, coverageDurationMode === '12h' ? 12 : 6);
  const coverageEffectiveEndDate = coverageDurationMode === 'other' ? coverageEndDate : coverageStandardEnd?.endDate || '';
  const coverageEffectiveEndTime = coverageDurationMode === 'other' ? coverageEnd : coverageStandardEnd?.endTime || '';
  const coverageDraftMinutes = coverageIntervalMinutes(coverageDate, coverageStart, coverageEffectiveEndDate, coverageEffectiveEndTime);
  const coverageDraftWithinDailyLimit = coverageDraftMinutes > 0 && coverageIntervalFitsCalendarDayCap(coverageDate, coverageStart, coverageEffectiveEndDate, coverageEffectiveEndTime);
  const coverageFormReady = !!coverageDate && !!coverageStart && !!coverageEffectiveEndDate && !!coverageEffectiveEndTime && coverageDraftMinutes > 0 && coverageDraftWithinDailyLimit && (coverageOvertime || coverageTimeBalance);
  const managementView = useMemo<TimeBalanceManagementSnapshot | null>(() => {
    if (management) return management;
    if (!snapshot || !canManage) return null;
    const source = String(snapshot.management?.source || '');
    return {
      canManage: true,
      source,
      canManageCoverage: ['owner', 'operation', 'on_call'].includes(source),
      canApproveTimeBack: ['owner', 'operation', 'on_call'].includes(source),
      canEditPolicy: source === 'owner',
      canManualAdjust: source === 'owner' || source === 'operation',
      policy: snapshot.policy,
      opportunities: [],
      coverageClaims: [],
      timeBackRequests: [],
    };
  }, [canManage, management, snapshot]);

  const pendingCoverage = useMemo(() => (management?.coverageClaims || [])
    .filter((row) => row.status === 'pending')
    .sort((a, b) => (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0)), [management]);
  const activeCoverage = useMemo(() => (management?.coverageClaims || []).filter((row) => ['approved', 'confirmed'].includes(row.status)), [management]);
  const activeTimeBack = useMemo(() => (management?.timeBackRequests || []).filter((row) => ['pending', 'approved', 'scheduled'].includes(row.status)), [management]);
  const needsActionCount = pendingCoverage.length + activeCoverage.length + activeTimeBack.length;

  const claimReviewInsight = useMemo(() => {
    if (!claimReview || !management) return null;
    const opportunity = management.opportunities.find((row) => row.id === claimReview.opportunityId);
    const occupiedSeats = new Set(
      management.coverageClaims
        .filter((row) => row.id !== claimReview.id && row.opportunityId === claimReview.opportunityId && ['approved', 'confirmed', 'completed'].includes(row.status) && row.seatIndex != null)
        .map((row) => Number(row.seatIndex)),
    );
    const fairness = completedCoverageRecency(management.coverageClaims, claimReview.employeeDocumentId);
    return {
      beforeFilled: occupiedSeats.size,
      afterFilled: Math.min(occupiedSeats.size + 1, Number(opportunity?.employeesNeeded || occupiedSeats.size + 1)),
      needed: Number(opportunity?.employeesNeeded || 0),
      fairness,
    };
  }, [claimReview, management]);

  const myRequests = useMemo(() => [
    ...(snapshot?.timeBackRequests || []).map((row) => ({ type: 'time_back' as const, row, sort: Date.parse(row.requestedAt || '') || 0 })),
    ...(snapshot?.myCoverageClaims || []).map((row) => ({ type: 'coverage' as const, row, sort: Date.parse(row.createdAt || '') || 0 })),
  ].sort((a, b) => b.sort - a.sort), [snapshot]);
  const linkedMyRequest = myRequests.find((entry) =>
    [linkedRequestId, linkedEntityId].filter(Boolean).includes(entry.row.id));
  const visibleMyRequests = linkedMyRequest
    ? [linkedMyRequest, ...myRequests.filter((entry) => entry !== linkedMyRequest)] : myRequests;
  const ledger = snapshot?.ledger || [];
  const linkedLedgerRow = ledger.find((row) =>
    [linkedEntityId, linkedTimeBackRequestId].filter(Boolean).includes(row.id)
    || (linkedTimeBackRequestId && row.sourceId === linkedTimeBackRequestId));
  const visibleLedger = linkedLedgerRow
    ? [linkedLedgerRow, ...ledger.filter((row) => row !== linkedLedgerRow)] : ledger;
  const focusLedger = Boolean(linkedLedgerRow
    && (linkedSubtype.includes('completed') || !linkedMyRequest));
  const focusIdentity = [session.authUid || '', linkedEntityId, linkedTimeBackRequestId, linkedClaimId, linkedSubtype].join('|');
  const linkedRecordUnavailable = Boolean(
    (linkedEntityId || linkedTimeBackRequestId || linkedClaimId)
    && snapshot && !loading && !linkedMyRequest && !linkedLedgerRow,
  );
  const focusSection = (section: 'requests' | 'ledger', y: number) => {
    if (!focusIdentity || linkedScrollDoneRef.current === focusIdentity) return;
    if (section !== (focusLedger ? 'ledger' : 'requests')) return;
    if (section === 'ledger' ? !linkedLedgerRow : !linkedMyRequest) return;
    linkedScrollDoneRef.current = focusIdentity;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 50), animated: true });
  };

  if (error && !snapshot) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.centerState}>
          <View style={s.errorIcon}><Ionicons name="cloud-offline-outline" size={28} color={appearanceColor("#B65349", 'danger')} /></View>
          <Text style={s.centerStateTitle}>Time Balance is unavailable</Text>
          <Text style={s.centerStateText}>{error}</Text>
          <PrimaryButton label="Retry" icon="refresh-outline" onPress={() => void loadBalance(true)} />
        </View>
      </SafeAreaView>
    );
  }

  if (snapshot?.excludedReason === 'orientee') {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.topBar}><TouchableOpacity onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} hitSlop={HIT} style={s.backButton}><Ionicons name="arrow-back" size={22} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><Text style={s.topBarTitle}>Time Balance</Text><View style={{ width: 44 }} /></View>
        <View style={s.centerState}><EmptyState icon="shield-outline" title="Time Balance is not available" subtitle="Time Balance is not available for this profile." /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} hitSlop={HIT} style={s.backButton} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={22} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
        <Text style={s.topBarTitle}>{mode === 'management' ? 'Coverage & Time Balance' : 'Time Balance'}</Text>
        <TouchableOpacity onPress={() => void onRefresh()} hitSlop={HIT} style={s.backButton} accessibilityRole="button" accessibilityLabel="Refresh"><Ionicons name="refresh-outline" size={21} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[s.content, { paddingBottom: Math.max(insets.bottom, 12) + 28 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={appearanceColor(colors.coral, 'accent')} />}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient colors={['#071C38', '#0B2347', '#092A4C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, compact && s.heroCompact]}>
          <View style={s.heroOrbA} /><View style={s.heroOrbB} />
          <View style={s.heroCopy}>
            <Text style={s.heroKicker}>{mode === 'management' ? 'WORKFORCE CONTROL' : 'YOUR TIME ACCOUNT'}</Text>
            <Text style={s.heroTitle}>{mode === 'management' ? 'Coverage &\nTime Balance' : 'Time Balance'}</Text>
            <Text style={s.heroSubtitle}>{mode === 'management' ? 'Coverage, approvals and balance controls.' : 'Balance, Coverage and Time Back.'}</Text>
          </View>
          <HeroGraphic />
          {readOnly && <View style={s.previewNotice}><Ionicons name="lock-closed-outline" size={14} color="#D8D2FF" /><Text style={s.previewNoticeText}>View As · actions disabled</Text></View>}
        </LinearGradient>

        {loading && !snapshot ? <View style={s.inlineLoader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineLoaderText}>Loading…</Text></View> : null}

        {linkedRecordUnavailable ? (
          <EmptyState icon="information-circle-outline" title="Record unavailable" subtitle="This Time Balance record is no longer available to your account." />
        ) : null}

        {canManage && (
          <View style={s.segment} accessibilityRole="tablist">
            <TouchableOpacity onPress={() => setMode('balance')} style={[s.segmentItem, mode === 'balance' && s.segmentItemActive]} accessibilityRole="tab" accessibilityState={{ selected: mode === 'balance' }}><Ionicons name="time-outline" size={17} color={mode === 'balance' ? colors.white : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, mode === 'balance' && s.segmentTextActive]}>My Balance</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { setMode('management'); if (!management) void loadManagement(); }} style={[s.segmentItem, mode === 'management' && s.segmentItemActive]} accessibilityRole="tab" accessibilityState={{ selected: mode === 'management' }}><Ionicons name="layers-outline" size={17} color={mode === 'management' ? colors.white : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, mode === 'management' && s.segmentTextActive]}>Manage</Text></TouchableOpacity>
          </View>
        )}

        {mode === 'balance' ? (
          <>
            <View style={s.balanceCard}>
              <BalanceMetric icon="wallet-outline" label="Current" value={snapshot ? signedHours(currentPosted) : '—'} tone={currentPosted < 0 ? 'coral' : 'sage'} />
              <View style={s.metricDivider} />
              <BalanceMetric icon="calendar-outline" label="Reserved" value={snapshot ? hours(reserved) : '—'} tone="lavender" />
              <View style={s.metricDivider} />
              <BalanceMetric icon="trending-up-outline" label="Pending" value={snapshot ? signedHours(pendingCredit) : '—'} tone="blue" />
              <View style={s.metricDivider} />
              <BalanceMetric icon="analytics-outline" label="Projected" value={snapshot ? signedHours(projectedBalance) : '—'} tone={projectedBalance < 0 ? 'coral' : 'purple'} />
            </View>

            <View style={s.actionStack}>
              <PrimaryButton label="Request Time Back" icon="calendar-clear-outline" onPress={() => void openTimeBack()} disabled={!canRequestTimeBack || readOnly} />
              {!canRequestTimeBack && positiveAvailable > 0 && <Text style={s.actionHint}>Available when your usable balance reaches {hours(snapshot?.policy.timeBackRequestThresholdMinutes)}.</Text>}
            </View>

            <SectionHeader title="Open Coverage" />
            {!snapshot ? (
              <View style={s.inlineLoader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineLoaderText}>Checking coverage…</Text></View>
            ) : (snapshot.opportunities || []).length ? (
              <View style={s.cardStack}>
                {(snapshot.opportunities || []).map((opportunity) => (
                  <View key={opportunity.id} style={s.coverageCard}>
                    <View style={s.cardTopRow}>
                      <View style={s.dateIcon}><Ionicons name="calendar-outline" size={20} color={appearanceColor("#3A679B", 'info')} /></View>
                      <View style={{ flex: 1 }}><Text style={s.cardTitle}>{dateLabel(opportunity.date)}</Text><Text style={s.cardMeta}>{coverageOpportunityRange(opportunity)} · {hours(opportunity.durationMinutes)}</Text></View>
                      <StatusPill status={opportunity.status} />
                    </View>
                    <View style={s.coverageMetaRow}>
                      <View style={s.infoChipBlue}><Text style={s.infoChipBlueText}>{coverageTypeLabel(opportunity.coverageType)}</Text></View>
                      <View style={s.smallMetric}><Text style={s.smallMetricValue}>{opportunity.employeesNeeded}</Text><Text style={s.smallMetricLabel}>needed</Text></View>
                      {!!opportunity.allowOvertime && <View style={s.infoChipBlue}><Text style={s.infoChipBlueText}>Overtime</Text></View>}
                      {!!opportunity.allowTimeBalance && <View style={s.infoChipSage}><Text style={s.infoChipSageText}>Time Balance</Text></View>}
                    </View>
                    {!!opportunity.eligibleWindows?.length && (
                      <Text style={s.windowSummary}>{opportunity.eligibleWindows.length === 1 ? `${hours(opportunity.eligibleWindows[0].minutes)} available for you` : `${opportunity.eligibleWindows.length} eligible time windows`}</Text>
                    )}
                    {opportunity.durationMode === 'other' ? (() => {
                      const available = !!opportunity.eligibleWindows?.length;
                      const reason = opportunity.eligibilityGuidance?.unavailableByMinutes?.[String(opportunity.durationMinutes)] || opportunity.eligibilityGuidance?.reason;
                      return <View style={s.whyRow}><Ionicons name={available ? 'checkmark-circle-outline' : 'information-circle-outline'} size={15} color={available ? appearanceColor('#2B7655', 'success') : appearanceColor('#8B6B35', 'warning')} /><Text style={[s.whyText, available && s.whyTextSafe]}>{available ? `${hours(opportunity.durationMinutes)} available` : `Unavailable${reason ? ` · ${reason}` : ''}`}</Text></View>;
                    })() : [6, 12].map((durationHours) => {
                      const minutes = durationHours * 60;
                      const available = (opportunity.eligibleWindows || []).some((window) => window.minutes === minutes);
                      const reason = opportunity.eligibilityGuidance?.unavailableByMinutes?.[String(minutes)];
                      return <View key={`${opportunity.id}-${minutes}`} style={s.whyRow}><Ionicons name={available ? 'checkmark-circle-outline' : 'information-circle-outline'} size={15} color={available ? appearanceColor('#2B7655', 'success') : appearanceColor('#8B6B35', 'warning')} /><Text style={[s.whyText, available && s.whyTextSafe]}>{available ? `${durationHours}h available` : `${durationHours}h unavailable${reason ? ` · ${reason}` : ''}`}</Text></View>;
                    })}
                    <SecondaryButton label="Choose Coverage" icon="add-circle-outline" onPress={() => openCoverage(opportunity)} disabled={readOnly || !opportunity.eligibleWindows?.length} />
                  </View>
                ))}
              </View>
            ) : <EmptyState icon="checkmark-done-outline" title="No open coverage right now" subtitle="" />}

            <View onLayout={(event) => focusSection('requests', event.nativeEvent.layout.y)}>
            <SectionHeader title="My Requests" />
            {myRequests.length ? (
              <View style={s.listCard}>
                {visibleMyRequests.slice(0, 10).map((entry, index) => {
                  if (entry.type === 'coverage') {
                    const row = entry.row as CoverageClaim;
                    return <View key={`c-${row.id}`} style={[s.requestRow, index < Math.min(myRequests.length, 10) - 1 && s.rowDivider]}><View style={s.requestIconBlue}><Ionicons name="add-circle-outline" size={18} color={appearanceColor("#3C6799", 'info')} /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>Coverage · {coverageTypeLabel(row.coverageType)} · {hours(row.minutes)}</Text><Text style={s.requestMeta}>{coverageClaimRange(row.startAt, row.endAt)} · {row.settlement === 'time_balance' ? `Expected ${signedHours(row.expectedBalanceMinutes)}` : 'Overtime'}</Text></View><StatusPill status={row.status} /></View>;
                  }
                  const row = entry.row as TimeBackRequest;
                  return <View key={`t-${row.id}`} style={[s.requestRow, index < Math.min(myRequests.length, 10) - 1 && s.rowDivider]}><View style={s.requestIconPurple}><Ionicons name="calendar-clear-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>Time Back · {hours(row.minutes)}</Text><Text style={s.requestMeta}>{dateLabel(row.date)} · {timeLabel(row.startAt)}–{timeLabel(row.endAt)}</Text>{row.status === 'pending' && <TouchableOpacity onPress={() => cancelMyTimeBack(row)} hitSlop={HIT} disabled={readOnly || busyKey === `cancel-${row.id}`} style={readOnly ? s.buttonDisabled : undefined}><Text style={s.cancelLink}>Cancel request</Text></TouchableOpacity>}</View><StatusPill status={row.status} /></View>;
                })}
              </View>
            ) : <EmptyState icon="document-text-outline" title="No requests yet" subtitle="" />}
            </View>

            <View onLayout={(event) => focusSection('ledger', event.nativeEvent.layout.y)}>
            <SectionHeader title="Recent Activity" />
            {ledger.length ? (
              <View style={s.listCard}>
                {visibleLedger.slice(0, 12).map((row, index) => {
                  const positive = Number(row.minutes || 0) > 0;
                  return <View key={row.id} style={[s.ledgerRow, index < Math.min(snapshot?.ledger.length || 0, 12) - 1 && s.rowDivider]}><View style={positive ? s.ledgerIconPositive : s.ledgerIconNegative}><Ionicons name={positive ? 'arrow-up' : 'arrow-down'} size={17} color={positive ? appearanceColor('#2B7655', 'success') : appearanceColor('#B44F44', 'danger')} /></View><View style={{ flex: 1 }}><Text style={s.ledgerTitle}>{row.reason || cleanStatus(row.source)}</Text><Text style={s.ledgerMeta}>{timestampLabel(row.effectiveAt || row.createdAt)}{row.createdByName ? ` · ${row.createdByName}` : ''}</Text></View><Text style={[s.ledgerAmount, { color: positive ? appearanceColor('#2B7655', 'success') : appearanceColor('#B44F44', 'danger') }]}>{signedHours(row.minutes)}</Text></View>;
                })}
              </View>
            ) : <EmptyState icon="receipt-outline" title="No activity yet" subtitle="" />}
            </View>
          </>
        ) : (
          <>
            {!!managementView && (
              <View style={s.managementToolbar}>
                {managementView.canManageCoverage && <TouchableOpacity onPress={openCreateCoverage} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconCoral}><Ionicons name="add-outline" size={19} color={appearanceColor("#B84F43", 'danger')} /></View><Text style={s.toolText}>Create Coverage</Text></TouchableOpacity>}
                {managementView.canManualAdjust && <TouchableOpacity onPress={() => setAdjustOpen(true)} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconSage}><Ionicons name="options-outline" size={19} color={appearanceColor("#2B7655", 'success')} /></View><Text style={s.toolText}>Adjust Balance</Text></TouchableOpacity>}
                {managementView.canEditPolicy && <TouchableOpacity onPress={() => openPolicy(managementView.policy)} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconPurple}><Ionicons name="settings-outline" size={19} color={appearanceColor("#6651C7", 'violet')} /></View><Text style={s.toolText}>Policy</Text></TouchableOpacity>}
                {managementView.canEditPolicy && <TouchableOpacity onPress={() => void openLegacyMigration()} disabled={readOnly || busyKey === 'legacy-preview'} style={[s.toolButton, (readOnly || busyKey === 'legacy-preview') && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconBlue}><Ionicons name="archive-outline" size={19} color={appearanceColor("#3C6799", 'info')} /></View><Text style={s.toolText}>Legacy Balance</Text></TouchableOpacity>}
              </View>
            )}
            {busyKey === 'management-load' && !management ? <View style={s.inlineLoader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineLoaderText}>Loading…</Text></View> : null}
            {!!management && (
              <>
                <SectionHeader title="Needs Action" />
                {needsActionCount ? <View style={s.inboxCard}>
                  <View style={s.inboxMetric}><Text style={s.inboxValue}>{pendingCoverage.length}</Text><Text style={s.inboxLabel}>Coverage review</Text></View>
                  <View style={s.metricDivider} />
                  <View style={s.inboxMetric}><Text style={s.inboxValue}>{activeCoverage.length}</Text><Text style={s.inboxLabel}>Approved Coverage</Text></View>
                  <View style={s.metricDivider} />
                  <View style={s.inboxMetric}><Text style={s.inboxValue}>{activeTimeBack.length}</Text><Text style={s.inboxLabel}>Time Back</Text></View>
                </View> : <EmptyState icon="checkmark-done-outline" title="Nothing needs action" subtitle="" />}

                {management.canManageCoverage && <>
                <SectionHeader title="Coverage" />
                {management.opportunities.length ? <View style={s.cardStack}>{management.opportunities.slice(0, 30).map((opportunity) => (
                  <View key={opportunity.id} style={s.coverageCard}>
                    <View style={s.cardTopRow}><View style={s.dateIcon}><Ionicons name="calendar-outline" size={20} color={appearanceColor("#3A679B", 'info')} /></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>{coverageTypeLabel(opportunity.coverageType)} · {dateLabel(opportunity.date)}</Text><Text style={s.cardMeta}>{coverageOpportunityRange(opportunity)} · {hours(opportunity.durationMinutes)} · Need {opportunity.employeesNeeded}</Text></View><StatusPill status={opportunity.status} /></View>
                    <View style={s.managementActionRow}>
                      {['draft', 'open', 'filling'].includes(opportunity.status) && <SecondaryButton label="Edit" icon="create-outline" onPress={() => openEditCoverage(opportunity)} disabled={readOnly || !!busyKey} />}
                      {opportunity.status === 'draft' && <SecondaryButton label="Publish" icon="paper-plane-outline" onPress={() => void coverageAction(opportunity, 'publish')} disabled={readOnly || !!busyKey} />}
                      {!['cancelled', 'completed'].includes(opportunity.status) && <SecondaryButton label="Cancel" icon="close-circle-outline" onPress={() => Alert.alert('Cancel coverage?', 'Pending and approved requests for this opportunity will be cancelled.', [{ text: 'Keep', style: 'cancel' }, { text: 'Cancel coverage', style: 'destructive', onPress: () => void coverageAction(opportunity, 'cancel') }])} disabled={readOnly || !!busyKey} />}
                    </View>
                  </View>
                ))}</View> : <EmptyState icon="calendar-outline" title="No coverage created" subtitle="" />}

                <SectionHeader title="Pending Coverage Requests" />
                {pendingCoverage.length ? <View style={s.listCard}>{pendingCoverage.map((claim, index, rows) => (
                  <View key={claim.id} style={[s.approvalRow, index < rows.length - 1 && s.rowDivider]}><View style={s.avatar}><Text style={s.avatarText}>{claim.employeeName?.trim()?.charAt(0)?.toUpperCase() || '?'}</Text></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{claim.employeeName}</Text><Text style={s.requestMeta}>{coverageTypeLabel(claim.coverageType)} · {hours(claim.minutes)} · {claim.settlement === 'time_balance' ? `${signedHours(claim.expectedBalanceMinutes)} Time Balance` : 'Overtime'}</Text><Text style={s.requestMeta}>{coverageClaimRange(claim.startAt, claim.endAt)}</Text><Text style={s.requestMeta}>Requested {requestTimestampLabel(claim.createdAt)}</Text></View><TouchableOpacity style={s.compactAction} onPress={() => setClaimReview(claim)} disabled={readOnly || !!busyKey} accessibilityRole="button" accessibilityLabel="Review coverage request"><Text style={s.compactActionText}>Review</Text></TouchableOpacity></View>
                ))}</View> : <EmptyState icon="checkmark-circle-outline" title="No pending coverage approvals" subtitle="" />}

                {!!activeCoverage.length && <><SectionHeader title="Approved Coverage" /><View style={s.listCard}>{activeCoverage.map((claim, index, rows) => <View key={claim.id} style={[s.requestRow, index < rows.length - 1 && s.rowDivider]}><View style={s.requestIconBlue}><Ionicons name="checkmark-done-outline" size={18} color={appearanceColor("#3C6799", 'info')} /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{claim.employeeName} · {coverageTypeLabel(claim.coverageType)} · {hours(claim.minutes)}</Text><Text style={s.requestMeta}>{coverageClaimRange(claim.startAt, claim.endAt)}</Text><Text style={s.requestMeta}>{coverageScheduleLabel(claim)} · {claim.settlement === 'time_balance' ? `Expected ${signedHours(claim.expectedBalanceMinutes)}` : 'Overtime'}</Text></View>{claim.status === 'approved' ? <TouchableOpacity style={s.compactAction} onPress={() => openCoverageEvent(claim)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Open Events</Text></TouchableOpacity> : <TouchableOpacity style={s.compactAction} onPress={() => completeClaim(claim)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Complete</Text></TouchableOpacity>}</View>)}</View></>}

                </>}

                {management.canApproveTimeBack && <>
                <SectionHeader title="Time Back Approvals" />
                {activeTimeBack.length ? <View style={s.listCard}>{activeTimeBack.map((request, index, rows) => (
                  <View key={request.id} style={[s.approvalRow, index < rows.length - 1 && s.rowDivider]}><View style={s.avatarPurple}><Text style={s.avatarTextPurple}>{request.employeeName?.trim()?.charAt(0)?.toUpperCase() || '?'}</Text></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{request.employeeName} · {hours(request.minutes)}</Text><Text style={s.requestMeta}>{dateLabel(request.date)} · {timeLabel(request.startAt)}–{timeLabel(request.endAt)}{request.status === 'approved' ? ' · Schedule update required' : request.status === 'scheduled' ? ' · Scheduled' : ''}</Text></View>{request.status === 'pending' ? <><TouchableOpacity style={s.approveButton} onPress={() => void decideTimeBack(request, 'approve')} disabled={readOnly || !!busyKey}><Ionicons name="checkmark" size={20} color={appearanceColor("#2B7655", 'success')} /></TouchableOpacity><TouchableOpacity style={s.declineButton} onPress={() => void decideTimeBack(request, 'decline')} disabled={readOnly || !!busyKey}><Ionicons name="close" size={20} color={appearanceColor("#B44F44", 'danger')} /></TouchableOpacity></> : request.status === 'approved' ? <TouchableOpacity style={s.compactAction} onPress={() => markTimeBackSchedule(request)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Scheduled</Text></TouchableOpacity> : <TouchableOpacity style={s.compactAction} onPress={() => void completeTimeBack(request)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Complete</Text></TouchableOpacity>}</View>
                ))}</View> : <EmptyState icon="calendar-clear-outline" title="No Time Back approvals" subtitle="" />}
                </>}
              </>
            )}
          </>
        )}
      </ScrollView>

      <Sheet visible={!!coverageSheet} title="Request Coverage" subtitle={coverageSheet ? `${coverageTypeLabel(coverageSheet.coverageType)} · ${dateLabel(coverageSheet.date)} · ${coverageOpportunityRange(coverageSheet)}` : ''} onClose={() => setCoverageSheet(null)}>
        {!!coverageSheet && (
          <>
            <Text style={s.formSectionLabel}>SETTLEMENT</Text>
            <View style={s.choiceStack}>{coverageSheet.allowTimeBalance && <Choice label="Time Balance" selected={coverageSettlement === 'time_balance'} onPress={() => setCoverageSettlement('time_balance')} icon="hourglass-outline" />}{coverageSheet.allowOvertime && <Choice label="Overtime Pay" selected={coverageSettlement === 'overtime'} onPress={() => setCoverageSettlement('overtime')} icon="cash-outline" />}</View>
            <Text style={s.formSectionLabel}>OPTIONS</Text>
            <View style={s.choiceStack}>{(coverageSheet.eligibleWindows || []).map((window) => <TouchableOpacity key={`${window.startAt}-${window.endAt}`} onPress={() => void submitCoverage(window)} disabled={readOnly || !!busyKey} style={s.oneTapCoverage}><View style={{ flex: 1 }}><Text style={s.oneTapTitle}>Request {hours(window.minutes)}</Text><Text style={s.oneTapMeta}>{coverageClaimRange(window.startAt, window.endAt)} · {coverageSettlement === 'time_balance' ? `Estimated ${signedHours(Math.round(window.minutes * Number(snapshot?.policy.coverageMultiplier || 0)))}` : 'Overtime Pay'}</Text></View>{busyKey === `claim-${coverageSheet.id}` ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : <Ionicons name="arrow-forward-circle-outline" size={22} color={appearanceColor("#3A679B", 'info')} />}</TouchableOpacity>)}</View>
            {coverageSheet.durationMode === 'other' ? (() => {
              if ((coverageSheet.eligibleWindows || []).length) return null;
              const reason = coverageSheet.eligibilityGuidance?.unavailableByMinutes?.[String(coverageSheet.durationMinutes)] || coverageSheet.eligibilityGuidance?.reason || 'Not available with your schedule.';
              return <View style={s.whyBox}><Ionicons name="information-circle-outline" size={17} color={appearanceColor("#8B6B35", 'warning')} /><Text style={s.whyBoxText}>Unavailable · {reason}</Text></View>;
            })() : [6, 12].map((durationHours) => {
              const minutes = durationHours * 60;
              if ((coverageSheet.eligibleWindows || []).some((window) => window.minutes === minutes)) return null;
              const reason = coverageSheet.eligibilityGuidance?.unavailableByMinutes?.[String(minutes)] || 'Not available with your schedule.';
              return <View key={`why-${minutes}`} style={s.whyBox}><Ionicons name="information-circle-outline" size={17} color={appearanceColor("#8B6B35", 'warning')} /><Text style={s.whyBoxText}>{durationHours}h unavailable · {reason}</Text></View>;
            })}
          </>
        )}
      </Sheet>

      <Sheet visible={!!claimReview} title="Review Coverage" subtitle={claimReview ? `${claimReview.employeeName} · ${coverageTypeLabel(claimReview.coverageType)} · ${hours(claimReview.minutes)} · ${claimReview.settlement === 'time_balance' ? 'Time Balance' : 'Overtime'}` : ''} onClose={() => setClaimReview(null)}>
        {!!claimReview && <>
          <View style={s.impactGrid}>
            <View style={s.impactCard}><Text style={s.impactLabel}>Coverage fill</Text><Text style={s.impactValue}>{claimReviewInsight?.beforeFilled ?? 0}/{claimReviewInsight?.needed || '—'} → {claimReviewInsight?.afterFilled ?? 0}/{claimReviewInsight?.needed || '—'}</Text></View>
            <View style={s.impactCard}><Text style={s.impactLabel}>Daily work</Text><Text style={s.impactValue}>{hours(claimReview.requestDailyWorkBeforeMinutes || 0)} → {hours(claimReview.requestDailyWorkAfterMinutes || 0)}</Text></View>
          </View>
          <View style={s.decisionInfo}><Ionicons name="calendar-outline" size={18} color={appearanceColor("#3A679B", 'info')} /><View style={{ flex: 1 }}><Text style={s.decisionInfoTitle}>Coverage period</Text><Text style={s.decisionInfoText}>{coverageClaimRange(claimReview.startAt, claimReview.endAt)}</Text></View></View>
          <View style={s.decisionInfo}><Ionicons name="timer-outline" size={18} color={appearanceColor("#3A679B", 'info')} /><View style={{ flex: 1 }}><Text style={s.decisionInfoTitle}>Requested</Text><Text style={s.decisionInfoText}>{requestTimestampLabel(claimReview.createdAt)}</Text></View></View>
          <View style={s.decisionInfo}><Ionicons name="time-outline" size={18} color={appearanceColor("#3A679B", 'info')} /><View style={{ flex: 1 }}><Text style={s.decisionInfoTitle}>Next scheduled shift</Text><Text style={s.decisionInfoText}>{claimReview.requestNextShiftStartAt ? `${timestampLabel(claimReview.requestNextShiftStartAt)} · ${timeLabel(claimReview.requestNextShiftStartAt)}` : 'None found.'}</Text></View></View>
          <View style={s.decisionInfo}><Ionicons name="git-compare-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /><View style={{ flex: 1 }}><Text style={s.decisionInfoTitle}>Recent Coverage</Text><Text style={s.decisionInfoText}>{claimReviewInsight?.fairness.count30d || 0} in the last 30 days{claimReviewInsight?.fairness.lastAt ? ` · Last ${timestampLabel(claimReviewInsight.fairness.lastAt)}` : ''}</Text></View></View>
          <View style={s.formRow}><View style={{ flex: 1 }}><SecondaryButton label="Decline" icon="close-circle-outline" onPress={() => void decideClaim(claimReview, 'decline')} disabled={readOnly || !!busyKey} /></View><View style={{ flex: 1 }}><PrimaryButton label="Approve & Open Events" icon="checkmark-circle-outline" onPress={() => void decideClaim(claimReview, 'approve')} loading={busyKey === `claim-decision-${claimReview.id}`} disabled={readOnly || !!busyKey} /></View></View>
        </>}
      </Sheet>

      <Sheet visible={!!completionClaim} title="Complete Coverage" subtitle={completionClaim ? `${completionClaim.employeeName} · approved ${hours(completionClaim.minutes)}` : ''} onClose={() => setCompletionClaim(null)}>
        <NumericStepper label="Actual hours worked" value={completionHours} onChange={(value) => setCompletionHours(Number(value == null ? 0 : value))} step={0.5} min={0} max={Math.max(Number(completionClaim?.minutes || 0) / 60, 0)} suffix="h" />
        <PrimaryButton label="Complete Coverage" icon="checkmark-done-outline" onPress={() => void submitCoverageCompletion()} loading={!!completionClaim && busyKey === `complete-claim-${completionClaim.id}`} disabled={readOnly || !completionClaim} />
      </Sheet>

      <Sheet visible={timeBackSheet} title="Request Time Back" subtitle="Next 60 days" onClose={() => setTimeBackSheet(false)}>
        {timeBackLoading ? <View style={s.inlineLoader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineLoaderText}>Checking the next 60 days…</Text></View> : timeBackOptions.length ? <View style={s.choiceStack}>{timeBackOptions.map((option, index) => <TouchableOpacity key={`${option.startAt}-${option.endAt}`} onPress={() => void submitTimeBack(option)} disabled={!!busyKey} activeOpacity={0.86} style={s.timeBackOption}><View style={s.cardTopRow}><View style={s.requestIconPurple}><Ionicons name="calendar-clear-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1 }}><View style={s.recommendationTitleRow}><Text style={s.cardTitle}>{dateLabel(option.date)} · {hours(option.minutes)}</Text>{index === 0 && <View style={s.recommendedChip}><Text style={s.recommendedChipText}>Recommended</Text></View>}</View><Text style={s.cardMeta}>{timeLabel(option.startAt)}–{timeLabel(option.endAt)}</Text></View><Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.navy, 'text')} /></View></TouchableOpacity>)}</View> : <EmptyState icon="calendar-outline" title="No suitable Time Back right now" subtitle={timeBackGuidance?.unavailableReason || 'No 6h or 12h option is available in the next 60 days.'} />}
      </Sheet>

      <Sheet visible={createCoverageOpen} title={editingCoverage ? 'Edit Coverage' : 'Create Coverage'} onClose={() => { setCreateCoverageOpen(false); resetCoverageForm(); }}>
        <Text style={s.formSectionLabel}>COVERAGE TYPE</Text>
        <View style={s.formRow}>{COVERAGE_TYPE_OPTIONS.map((option) => <View key={option.key} style={{ flex: 1 }}><Choice label={option.label} selected={coverageType === option.key} onPress={() => setCoverageType(option.key)} icon={option.key === 'cctt' ? 'medkit-outline' : option.key === 'admin' ? 'briefcase-outline' : 'time-outline'} /></View>)}</View>

        <PickerField label="Coverage date" value={coverageDate ? dateLabel(coverageDate) : ''} placeholder="Select date" icon="calendar-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('date'); }} />
        {coveragePicker === 'date' ? <DateTimePicker
          value={dateForDateKey(coverageDate)}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(_, selected) => {
            setCoveragePicker('');
            if (selected) {
              const next = formatLocalDateKey(selected);
              setCoverageDate(next);
              if (coverageDurationMode === 'other' && (!coverageEndDate || coverageEndDate < next)) setCoverageEndDate(next);
            }
          }}
        /> : null}
        <PickerField label="From" value={coverageStart} placeholder="Select start time" icon="time-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('start'); }} />
        {coveragePicker === 'start' ? <DateTimePicker
          value={dateForTimeKey(coverageStart)}
          mode="time"
          is24Hour
          display={Platform.OS === 'ios' ? 'compact' : 'default'}
          onChange={(_, selected) => {
            setCoveragePicker('');
            if (selected) {
              const normalized = new Date(selected);
              normalized.setMinutes(0, 0, 0);
              setCoverageStart(formatLocalTimeKey(normalized));
            }
          }}
        /> : null}

        <Text style={s.formSectionLabel}>DURATION</Text>
        <View style={s.formRow}>{COVERAGE_DURATION_OPTIONS.map((option) => <View key={option.key} style={{ flex: 1 }}><Choice label={option.label} selected={coverageDurationMode === option.key} onPress={() => { setCoverageDurationMode(option.key); if (option.key === 'other' && !coverageEndDate) setCoverageEndDate(coverageDate); }} icon="time-outline" /></View>)}</View>

        {coverageDurationMode === 'other' ? <>
          <PickerField label="End date" value={coverageEndDate ? dateLabel(coverageEndDate) : ''} placeholder="Select end date" icon="calendar-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('endDate'); }} />
          {coveragePicker === 'endDate' ? <DateTimePicker
            value={dateForDateKey(coverageEndDate || coverageDate)}
            mode="date"
            minimumDate={coverageDate ? dateForDateKey(coverageDate) : undefined}
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            onChange={(_, selected) => {
              setCoveragePicker('');
              if (selected) setCoverageEndDate(formatLocalDateKey(selected));
            }}
          /> : null}
          <PickerField label="To" value={coverageEnd} placeholder="Select end time" icon="time-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('end'); }} />
          {coveragePicker === 'end' ? <DateTimePicker
            value={dateForTimeKey(coverageEnd)}
            mode="time"
            is24Hour
            display={Platform.OS === 'ios' ? 'compact' : 'default'}
            onChange={(_, selected) => {
              setCoveragePicker('');
              if (selected) {
                const normalized = new Date(selected);
                normalized.setMinutes(0, 0, 0);
                setCoverageEnd(formatLocalTimeKey(normalized));
              }
            }}
          /> : null}
        </> : null}

        <View style={s.derivedTimeCard}><Ionicons name="arrow-forward-circle-outline" size={18} color={appearanceColor("#3A679B", 'info')} /><View style={{ flex: 1 }}><Text style={s.derivedTimeLabel}>Coverage ends</Text><Text style={s.derivedTimeValue}>{coverageDraftMinutes > 0 ? coverageDraftWithinDailyLimit ? `${hours(coverageDraftMinutes)} · ${coverageEffectiveEndDate !== coverageDate ? `${dateLabel(coverageEffectiveEndDate)} · ` : ''}${coverageEffectiveEndTime}` : 'Max 12h per day.' : coverageDurationMode === 'other' ? 'Select end date and time' : 'Select a start time'}</Text></View></View>
        <NumericStepper label="Employees needed" value={coverageNeed} onChange={(value) => setCoverageNeed(Math.max(Number(value || 1), 1))} step={1} min={1} max={100} />
        <Text style={s.formSectionLabel}>ALLOWED SETTLEMENT</Text>
        <View style={s.choiceStack}><Choice label="Overtime Pay" selected={coverageOvertime} onPress={() => setCoverageOvertime((v) => !v)} icon="cash-outline" /><Choice label="Time Balance" selected={coverageTimeBalance} onPress={() => setCoverageTimeBalance((v) => !v)} icon="hourglass-outline" /></View>
        {editingCoverage ? (
          <PrimaryButton label="Save Changes" icon="checkmark-circle-outline" onPress={() => void createCoverage(false)} disabled={!!busyKey || readOnly || !coverageFormReady} loading={busyKey === 'create-coverage'} />
        ) : (
          <View style={s.formRow}><View style={{ flex: 1 }}><SecondaryButton label="Save Draft" icon="save-outline" onPress={() => void createCoverage(false)} disabled={!!busyKey || readOnly || !coverageFormReady} /></View><View style={{ flex: 1 }}><PrimaryButton label="Publish" icon="paper-plane-outline" onPress={() => void createCoverage(true)} disabled={!!busyKey || readOnly || !coverageFormReady} loading={busyKey === 'create-coverage'} /></View></View>
        )}
      </Sheet>

      <Sheet visible={policyOpen} title="Time Balance Policy" onClose={() => setPolicyOpen(false)}>
        <Choice label="Time Balance enabled" selected={policyDraft.enabled} onPress={() => setPolicyDraft((p) => ({ ...p, enabled: !p.enabled }))} icon="power-outline" />
        <NumericStepper label="Coverage earning multiplier" value={policyDraft.multiplier} onChange={(value) => setPolicyDraft((p) => ({ ...p, multiplier: Number(value || 0.25) }))} step={0.25} min={0.25} max={5} suffix="×" />
        <NumericStepper label="Time Back request threshold" value={policyDraft.thresholdHours} onChange={(value) => setPolicyDraft((p) => ({ ...p, thresholdHours: Number(value || 6) }))} step={6} min={6} max={168} suffix="h" />
        <NumericStepper label="Education margin" value={policyDraft.educationMarginHours} onChange={(value) => setPolicyDraft((p) => ({ ...p, educationMarginHours: Number(value || 0) }))} step={0.25} min={0} max={24} suffix="h" />
        <NumericStepper label="Minimum on-duty staff per shift" value={policyDraft.minimumOnDutyStaff} onChange={(value) => setPolicyDraft((p) => ({ ...p, minimumOnDutyStaff: value == null ? null : Math.max(Math.round(value), 0) }))} step={1} min={0} max={500} allowUnset />
        <Choice label="Line Manager manual adjustments" selected={policyDraft.lineManagerManual} onPress={() => setPolicyDraft((p) => ({ ...p, lineManagerManual: !p.lineManagerManual }))} icon="people-outline" />
        <PrimaryButton label="Save Policy" icon="checkmark-circle-outline" onPress={() => void savePolicy()} loading={busyKey === 'save-policy'} disabled={readOnly} />
      </Sheet>

      <Sheet visible={legacyOpen} title="Legacy Balance Import" onClose={() => setLegacyOpen(false)}>
        {!legacyPreview ? (
          <View style={s.inlineLoader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineLoaderText}>Loading preview…</Text></View>
        ) : (
          <>
            <View style={s.legacyHero}>
              <View style={s.legacyHeroIcon}><Ionicons name={legacyPreview.migrationStatus === 'completed' ? 'checkmark-done-outline' : 'archive-outline'} size={23} color={legacyPreview.migrationStatus === 'completed' ? appearanceColor('#2B7655', 'success') : appearanceColor('#3C6799', 'info')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.legacyHeroTitle}>{legacyPreview.migrationStatus === 'completed' ? 'Legacy balance imported' : `${legacyPreview.rowCount} historical entries ready`}</Text>
                <Text style={s.legacyHeroMeta}>{legacyPreview.employeeTotals.length} employees · Net {signedHours(legacyPreview.totalMinutes)}</Text>
              </View>
            </View>
            <View style={s.balanceMetrics}>
              <BalanceMetric label="Matched" value={String(legacyPreview.matchedRows)} tone="sage" icon="checkmark-circle-outline" />
              <BalanceMetric label="Unmatched" value={String(legacyPreview.unmatched.length)} tone={legacyPreview.unmatched.length ? 'coral' : 'blue'} icon="help-circle-outline" />
              <BalanceMetric label="Ambiguous" value={String(legacyPreview.ambiguous.length)} tone={legacyPreview.ambiguous.length ? 'coral' : 'purple'} icon="git-compare-outline" />
            </View>
            {!!legacyPreview.unmatched.length && <View style={s.errorBox}><Text style={s.errorBoxTitle}>Unmatched employees</Text>{legacyPreview.unmatched.slice(0, 6).map((row: any) => <Text key={`u-${row.sourceRow}`} style={s.errorBoxText}>Row {row.sourceRow}: {row.staffName} · ID {row.kfmcIdRaw}</Text>)}</View>}
            {!!legacyPreview.ambiguous.length && <View style={s.errorBox}><Text style={s.errorBoxTitle}>Ambiguous Employee IDs</Text>{legacyPreview.ambiguous.slice(0, 6).map((row: any) => <Text key={`a-${row.sourceRow}`} style={s.errorBoxText}>Row {row.sourceRow}: {row.staffName} · ID {row.kfmcIdRaw}</Text>)}</View>}
            {legacyPreview.migrationStatus === 'completed' ? (
              <View style={s.successBox}><Ionicons name="checkmark-circle-outline" size={20} color={appearanceColor("#2B7655", 'success')} /><Text style={s.successText}>Import completed.</Text></View>
            ) : (
              <PrimaryButton label={`Import ${legacyPreview.rowCount} Entries`} icon="cloud-upload-outline" onPress={() => void commitLegacyMigration()} loading={busyKey === 'legacy-commit'} disabled={readOnly || !legacyPreview.importable || busyKey === 'legacy-commit'} />
            )}
          </>
        )}
      </Sheet>

      <Sheet visible={adjustOpen} title="Manual Balance Adjustment" onClose={() => { setAdjustOpen(false); setAdjustDatePicker(false); }}>
        {!adjustEmployee ? <><InputField label="Employee" value={adjustSearch} onChangeText={setAdjustSearch} placeholder="Name or Employee ID" returnKeyType="search" /><SecondaryButton label="Search Employee" icon="search-outline" onPress={() => void searchEmployees()} disabled={busyKey === 'employee-search'} />{adjustResults.length ? <View style={s.searchResults}>{adjustResults.map((row) => <TouchableOpacity key={row.employeeDocumentId} style={s.searchRow} onPress={() => setAdjustEmployee(row)}><View style={{ flex: 1 }}><Text style={s.requestTitle}>{row.employeeName}</Text><Text style={s.requestMeta}>ID {row.employeeId} · {row.availableMinutes >= 0 ? `${hours(row.availableMinutes)} available` : `${hours(Math.abs(row.availableMinutes))} to make up`}</Text></View><Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>)}</View> : null}</> : <><TouchableOpacity onPress={() => setAdjustEmployee(null)} style={s.selectedEmployee}><View style={{ flex: 1 }}><Text style={s.requestTitle}>{adjustEmployee.employeeName}</Text><Text style={s.requestMeta}>Current available balance: {signedHours(adjustEmployee.availableMinutes)}</Text></View><Ionicons name="close-circle-outline" size={20} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity><PickerField label="Effective date" value={adjustEffectiveDate ? dateLabel(adjustEffectiveDate) : ''} placeholder="Select effective date" icon="calendar-outline" onPress={() => { Keyboard.dismiss(); setAdjustDatePicker(true); }} />{adjustDatePicker ? <DateTimePicker value={dateForDateKey(adjustEffectiveDate)} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, selected) => { setAdjustDatePicker(false); if (selected) setAdjustEffectiveDate(formatLocalDateKey(selected)); }} /> : null}<View style={s.formRow}><View style={{ flex: 1 }}><Choice label="Add" selected={adjustDirection === 'add'} onPress={() => setAdjustDirection('add')} icon="add-circle-outline" /></View><View style={{ flex: 1 }}><Choice label="Deduct" selected={adjustDirection === 'deduct'} onPress={() => setAdjustDirection('deduct')} icon="remove-circle-outline" /></View></View><NumericStepper label="Adjustment hours" value={adjustHours} onChange={(value) => setAdjustHours(Number(value || 0.5))} step={0.5} min={0.5} max={240} suffix="h" /><Text style={s.formSectionLabel}>REASON</Text><View style={s.reasonWrap}>{[
          ['schedule_correction', 'Schedule Correction'], ['meeting_education', 'Meeting / Education'], ['administrative_credit', 'Administrative Credit'], ['administrative_deduction', 'Administrative Deduction'], ['historical_balance_correction', 'Historical Correction'], ['other', 'Other'],
        ].map(([key, label]) => <TouchableOpacity key={key} onPress={() => setAdjustReason(key)} style={[s.reasonChip, adjustReason === key && s.reasonChipSelected]}><Text style={[s.reasonChipText, adjustReason === key && s.reasonChipTextSelected]}>{label}</Text></TouchableOpacity>)}</View><InputField label="Note" value={adjustNote} onChangeText={setAdjustNote} placeholder={adjustReason === 'other' ? 'Required for Other' : 'Optional context'} multiline /><PrimaryButton label="Post Adjustment" icon="checkmark-circle-outline" onPress={() => void submitAdjustment()} loading={busyKey === 'adjust-balance'} disabled={readOnly || adjustHours <= 0 || !adjustEffectiveDate} /></>}
      </Sheet>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { paddingHorizontal: 16, paddingTop: 4 },
  topBar: { minHeight: 54, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { flex: 1, textAlign: 'center', color: colors.navy, fontSize: 17, fontWeight: '900' },
  hero: { minHeight: 220, borderRadius: 30, overflow: 'hidden', padding: 23, marginTop: 4, ...shadow.soft },
  heroCompact: { minHeight: 232, padding: 20 },
  heroOrbA: { position: 'absolute', width: 210, height: 210, borderRadius: 120, right: -92, top: -105, backgroundColor: 'rgba(244,116,99,0.12)' },
  heroOrbB: { position: 'absolute', width: 150, height: 150, borderRadius: 90, left: -80, bottom: -94, backgroundColor: 'rgba(111,203,159,0.08)' },
  heroCopy: { maxWidth: '61%', zIndex: 2 },
  heroKicker: { color: '#AFCBEA', fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  heroTitle: { color: colors.white, fontSize: 31, lineHeight: 34, fontWeight: '900', marginTop: 8 },
  heroSubtitle: { color: '#D6E4F3', fontSize: 13.5, lineHeight: 19, fontWeight: '600', marginTop: 8 },
  heroGraphic: { position: 'absolute', right: 15, top: 31, width: 136, height: 138 },
  heroStrip: { position: 'absolute', right: 0, height: 31, borderRadius: 11, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, borderWidth: 1 },
  heroStripA: { top: 0, width: 113, backgroundColor: '#EEEAFE', borderColor: '#D8D1FA' },
  heroStripB: { top: 40, width: 126, backgroundColor: '#E8F6EE', borderColor: '#CAE6D5' },
  heroStripC: { top: 80, width: 96, backgroundColor: '#E7F6FD', borderColor: '#C8E6F4' },
  heroStripLine: { height: 5, width: 62, borderRadius: 3, marginLeft: 7, backgroundColor: 'rgba(11,35,71,0.15)' },
  heroStripDotPurple: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#7663CF' },
  heroStripDotSage: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#5BA87E' },
  heroStripDotBlue: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#5B91C7' },
  heroBalanceChip: { position: 'absolute', right: 2, bottom: 0, paddingHorizontal: 12, height: 29, borderRadius: 10, backgroundColor: '#122E50', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroBalanceChipText: { color: '#EAF3FF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  heroClock: { position: 'absolute', left: 0, bottom: 3, width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#183553' },
  previewNotice: { position: 'absolute', left: 21, bottom: 17, right: 21, height: 34, borderRadius: 12, backgroundColor: 'rgba(115,93,210,0.18)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, gap: 7 },
  previewNoticeText: { color: '#DED8FF', fontSize: 11.5, fontWeight: '700' },
  segment: { marginTop: 12, backgroundColor: '#F0EAE5', borderRadius: 18, padding: 4, flexDirection: 'row' },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  segmentItemActive: { backgroundColor: colors.navy },
  segmentText: { color: colors.navy, fontSize: 13.5, fontWeight: '800' },
  segmentTextActive: { color: colors.white },
  balanceCard: { marginTop: 13, backgroundColor: '#FFFDF9', borderRadius: 24, borderWidth: 1, borderColor: CARD_BORDER, paddingVertical: 17, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'stretch', ...shadow.soft, shadowOpacity: 0.07, shadowRadius: 10 },
  balanceMetrics: { marginBottom: 12, backgroundColor: '#FFFDF9', borderRadius: 20, borderWidth: 1, borderColor: CARD_BORDER, paddingVertical: 14, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'stretch' },
  metric: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 3 },
  metricIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  metricLabel: { color: '#6E7A8A', fontSize: 11.5, fontWeight: '700', marginTop: 7 },
  metricValue: { fontSize: 22, lineHeight: 27, fontWeight: '900', marginTop: 2 },
  metricDivider: { width: 1, marginVertical: 5, backgroundColor: '#EEE7E0' },
  actionStack: { marginTop: 12 },
  actionHint: { color: '#788495', fontSize: 12.5, fontWeight: '600', lineHeight: 18, marginTop: 7, textAlign: 'center' },
  primaryButton: { minHeight: 48, borderRadius: 17, backgroundColor: colors.coral, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15 },
  primaryButtonText: { color: colors.navy, fontSize: 14.5, fontWeight: '900' },
  secondaryButton: { minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: '#DDD5CE', backgroundColor: '#FFFDF9', flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  secondaryButtonText: { color: colors.navy, fontSize: 13.5, fontWeight: '800' },
  buttonDisabled: { opacity: 0.48 },
  sectionHeader: { marginTop: 24, marginBottom: 9, flexDirection: 'row', alignItems: 'center' },
  sectionTitle: { color: colors.navy, fontSize: 19, lineHeight: 24, fontWeight: '900' },
  sectionSubtitle: { color: '#748092', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 2, paddingRight: 8 },
  headerAction: { minHeight: 44, flexDirection: 'row', gap: 3, alignItems: 'center', paddingHorizontal: 5 },
  headerActionText: { color: colors.navy, fontSize: 12.5, fontWeight: '800' },
  cardStack: { gap: 9 },
  coverageCard: { backgroundColor: '#FFFDF9', borderRadius: 21, borderWidth: 1, borderColor: CARD_BORDER, padding: 15 },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dateIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#EDF5FD', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.navy, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  cardMeta: { color: '#6E7A8A', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 2 },
  statusPill: { minHeight: 29, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  statusText: { fontSize: 10.5, fontWeight: '900' },
  coverageMetaRow: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  smallMetric: { flexDirection: 'row', alignItems: 'baseline', gap: 4, marginRight: 3 },
  smallMetricValue: { color: colors.navy, fontSize: 16, fontWeight: '900' },
  smallMetricLabel: { color: '#7A8596', fontSize: 11.5, fontWeight: '700' },
  infoChipBlue: { minHeight: 28, borderRadius: 999, backgroundColor: '#EAF4FD', paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  infoChipBlueText: { color: '#3A679B', fontSize: 10.5, fontWeight: '800' },
  infoChipSage: { minHeight: 28, borderRadius: 999, backgroundColor: '#E8F6EE', paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  infoChipSageText: { color: '#2B7655', fontSize: 10.5, fontWeight: '800' },
  windowSummary: { color: '#667386', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 10, marginBottom: 10 },
  listCard: { backgroundColor: '#FFFDF9', borderRadius: 21, borderWidth: 1, borderColor: CARD_BORDER, overflow: 'hidden' },
  requestRow: { minHeight: 69, paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  approvalRow: { minHeight: 72, paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#EAE3DD' },
  requestIconBlue: { width: 39, height: 39, borderRadius: 13, backgroundColor: '#ECF4FC', alignItems: 'center', justifyContent: 'center' },
  requestIconPurple: { width: 39, height: 39, borderRadius: 13, backgroundColor: '#F0ECFF', alignItems: 'center', justifyContent: 'center' },
  requestTitle: { color: colors.navy, fontSize: 14, lineHeight: 19, fontWeight: '800' },
  requestMeta: { color: '#748092', fontSize: 11.8, lineHeight: 17, fontWeight: '600', marginTop: 2 },
  cancelLink: { color: '#B44F44', fontSize: 11.5, fontWeight: '800', marginTop: 4 },
  ledgerRow: { minHeight: 66, paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  ledgerIconPositive: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#E8F6EE', alignItems: 'center', justifyContent: 'center' },
  ledgerIconNegative: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#FFF0ED', alignItems: 'center', justifyContent: 'center' },
  ledgerTitle: { color: colors.navy, fontSize: 13.5, fontWeight: '800' },
  ledgerMeta: { color: '#7C8797', fontSize: 11.5, lineHeight: 16, fontWeight: '600', marginTop: 2 },
  ledgerAmount: { fontSize: 15, fontWeight: '900' },
  emptyCard: { backgroundColor: '#FFFDF9', borderRadius: 21, borderWidth: 1, borderColor: CARD_BORDER, minHeight: 150, alignItems: 'center', justifyContent: 'center', padding: 22 },
  emptyIcon: { width: 47, height: 47, borderRadius: 17, backgroundColor: '#F1ECE7', alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  emptyTitle: { color: colors.navy, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  emptySubtitle: { color: '#778394', fontSize: 12.5, lineHeight: 18, fontWeight: '600', textAlign: 'center', marginTop: 4, maxWidth: 300 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  centerStateTitle: { color: colors.navy, fontSize: 21, fontWeight: '900', textAlign: 'center' },
  centerStateText: { color: '#738092', fontSize: 13.5, lineHeight: 20, fontWeight: '600', textAlign: 'center', maxWidth: 320 },
  errorIcon: { width: 58, height: 58, borderRadius: 21, backgroundColor: '#FFF0ED', alignItems: 'center', justifyContent: 'center' },
  inlineLoader: { minHeight: 92, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  inlineLoaderText: { color: '#68768A', fontSize: 13, fontWeight: '700' },
  managementToolbar: { marginTop: 14, flexDirection: 'row', gap: 8 },
  toolButton: { flex: 1, minHeight: 78, borderRadius: 19, backgroundColor: '#FFFDF9', borderWidth: 1, borderColor: CARD_BORDER, padding: 10, alignItems: 'center', justifyContent: 'center' },
  toolIconCoral: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#FFF0EB', alignItems: 'center', justifyContent: 'center' },
  toolIconSage: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#E8F6EE', alignItems: 'center', justifyContent: 'center' },
  toolIconPurple: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center' },
  toolIconBlue: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#EAF3FA', alignItems: 'center', justifyContent: 'center' },
  toolText: { color: colors.navy, fontSize: 11.5, lineHeight: 15, fontWeight: '800', textAlign: 'center', marginTop: 5 },
  managementActionRow: { flexDirection: 'row', gap: 8, marginTop: 11 },
  avatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#E8F6EE', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#2B7655', fontSize: 15, fontWeight: '900' },
  avatarPurple: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center' },
  avatarTextPurple: { color: '#6651C7', fontSize: 15, fontWeight: '900' },
  approveButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#E8F6EE', borderWidth: 1, borderColor: '#CDE7D6', alignItems: 'center', justifyContent: 'center' },
  declineButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#FFF0ED', borderWidth: 1, borderColor: '#F0D1CA', alignItems: 'center', justifyContent: 'center' },
  compactAction: { minHeight: 40, borderRadius: 14, backgroundColor: '#EEF5FC', paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  compactActionText: { color: '#365F8A', fontSize: 11.5, fontWeight: '900' },
  compactActionQuiet: { minHeight: 36, borderRadius: 12, borderWidth: 1, borderColor: '#DED6CF', backgroundColor: '#FFFDF9', paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  compactActionQuietText: { color: '#68768A', fontSize: 10.5, fontWeight: '900' },
  rowActionStack: { gap: 5, alignItems: 'stretch' },
  projectedHint: { color: '#748092', fontSize: 11, lineHeight: 16, fontWeight: '600', textAlign: 'center', marginTop: 6, paddingHorizontal: 12 },
  whyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 7 },
  whyText: { flex: 1, color: '#80683D', fontSize: 11, lineHeight: 16, fontWeight: '700' },
  whyTextSafe: { color: '#2B7655' },
  whyBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 15, backgroundColor: '#FFF7E5', borderWidth: 1, borderColor: '#EBD9A8', padding: 11 },
  whyBoxText: { flex: 1, color: '#72551D', fontSize: 11.5, lineHeight: 17, fontWeight: '700' },
  oneTapCoverage: { minHeight: 64, borderRadius: 17, borderWidth: 1, borderColor: '#D5E4F2', backgroundColor: '#F3F8FD', paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  oneTapTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  oneTapMeta: { color: '#61738A', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  oneTapHint: { color: '#718095', fontSize: 10.5, lineHeight: 15, fontWeight: '700', paddingLeft: 50, marginTop: 5 },
  recommendationTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  recommendedChip: { borderRadius: 999, backgroundColor: '#E8F6EE', borderWidth: 1, borderColor: '#CDE7D6', paddingHorizontal: 7, paddingVertical: 3 },
  recommendedChipText: { color: '#2B7655', fontSize: 9.5, fontWeight: '900' },
  inboxCard: { backgroundColor: '#FFFDF9', borderRadius: 21, borderWidth: 1, borderColor: CARD_BORDER, paddingVertical: 15, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'stretch' },
  inboxMetric: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  inboxValue: { color: colors.navy, fontSize: 22, lineHeight: 26, fontWeight: '900' },
  inboxLabel: { color: '#748092', fontSize: 10.5, lineHeight: 14, fontWeight: '800', textAlign: 'center', marginTop: 2 },
  impactGrid: { flexDirection: 'row', gap: 9 },
  impactCard: { flex: 1, minHeight: 96, borderRadius: 18, backgroundColor: '#FFFDF9', borderWidth: 1, borderColor: '#E3DBD4', padding: 12, justifyContent: 'center' },
  impactLabel: { color: '#758296', fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  impactValue: { color: colors.navy, fontSize: 18, lineHeight: 23, fontWeight: '900', marginTop: 4 },
  impactMeta: { color: '#7A8696', fontSize: 10.5, lineHeight: 14, fontWeight: '600', marginTop: 3 },
  decisionInfo: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: 17, backgroundColor: '#FFFDF9', borderWidth: 1, borderColor: '#E3DBD4', padding: 12 },
  decisionInfoTitle: { color: colors.navy, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  decisionInfoText: { color: '#667386', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 3 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(7,28,56,0.38)' },
  sheet: { maxHeight: '88%', minHeight: 260, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.cream, paddingTop: 8 },
  sheetGrabber: { width: 42, height: 5, borderRadius: 3, backgroundColor: '#D9D1CA', alignSelf: 'center', marginTop: 3, marginBottom: 8 },
  sheetHeader: { minHeight: 70, paddingHorizontal: 18, paddingBottom: 11, flexDirection: 'row', alignItems: 'center' },
  sheetTitle: { color: colors.navy, fontSize: 22, lineHeight: 27, fontWeight: '900' },
  sheetSubtitle: { color: '#748092', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 2, paddingRight: 8 },
  sheetClose: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#EFE9E4', alignItems: 'center', justifyContent: 'center' },
  sheetContent: { paddingHorizontal: 18, paddingBottom: 34, gap: 12 },
  formSectionLabel: { color: '#667386', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8, marginTop: 3 },
  choiceStack: { gap: 8 },
  choice: { minHeight: 48, borderRadius: 16, backgroundColor: '#FFFDF9', borderWidth: 1, borderColor: '#E3DBD4', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  choiceSelected: { borderColor: '#BFD3EA', backgroundColor: '#F3F8FD' },
  choiceText: { flex: 1, color: '#667386', fontSize: 13.5, fontWeight: '700' },
  choiceTextSelected: { color: colors.navy, fontWeight: '900' },
  inputWrap: { gap: 6 },
  inputLabel: { color: colors.navy, fontSize: 12.5, fontWeight: '800' },
  input: { minHeight: 49, borderRadius: 15, borderWidth: 1, borderColor: '#DED6CF', backgroundColor: '#FFFDF9', paddingHorizontal: 13, color: colors.navy, fontSize: 14, fontWeight: '700' },
  inputMultiline: { minHeight: 88, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' },
  pickerButton: { minHeight: 50, borderRadius: 15, borderWidth: 1, borderColor: '#DED6CF', backgroundColor: '#FFFDF9', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  pickerText: { flex: 1, color: colors.navy, fontSize: 14, fontWeight: '800' },
  pickerPlaceholder: { color: '#8C98A8', fontWeight: '700' },
  stepperWrap: { gap: 6 },
  stepperLabelRow: { minHeight: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stepperClear: { color: '#B44F44', fontSize: 11.5, fontWeight: '800' },
  stepper: { minHeight: 54, borderRadius: 16, borderWidth: 1, borderColor: '#DED6CF', backgroundColor: '#FFFDF9', paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#F1ECE7', alignItems: 'center', justifyContent: 'center' },
  stepperButtonPlus: { backgroundColor: '#E8F6EE' },
  stepperButtonDisabled: { opacity: 0.36 },
  stepperValueWrap: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { color: colors.navy, fontSize: 17, lineHeight: 21, fontWeight: '900' },
  stepperHint: { color: '#7A8696', fontSize: 10.5, lineHeight: 13, fontWeight: '700', marginTop: 1 },
  derivedTimeCard: { minHeight: 58, borderRadius: 16, borderWidth: 1, borderColor: '#D5E4F2', backgroundColor: '#EEF5FC', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  derivedTimeLabel: { color: '#607188', fontSize: 10.5, lineHeight: 13, fontWeight: '800' },
  derivedTimeValue: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 1 },
  formRow: { flexDirection: 'row', gap: 9 },
  timeBackOption: { minHeight: 92, borderRadius: 19, borderWidth: 1, borderColor: '#E3DBD4', backgroundColor: '#FFFDF9', padding: 13 },
  safeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9, paddingLeft: 50 },
  safeText: { color: '#2B7655', fontSize: 11.5, fontWeight: '800' },
  legacyHero: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: '#F7F2EA', borderWidth: 1, borderColor: '#E5DACE', marginBottom: 12 },
  legacyHeroIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF3FA' },
  legacyHeroTitle: { color: colors.navy, fontSize: 15.5, fontWeight: '900' },
  legacyHeroMeta: { color: '#607188', fontSize: 12.5, lineHeight: 18, marginTop: 2, fontWeight: '600' },
  warningBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', borderRadius: 16, backgroundColor: '#FFF7E5', borderWidth: 1, borderColor: '#EBD9A8', padding: 12, marginTop: 10 },
  warningText: { flex: 1, color: '#72551D', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  errorBox: { borderRadius: 16, backgroundColor: '#FFF0ED', borderWidth: 1, borderColor: '#F0C7C0', padding: 12, marginTop: 10 },
  errorBoxTitle: { color: '#8F4037', fontSize: 13, fontWeight: '900', marginBottom: 5 },
  errorBoxText: { color: '#704C47', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  successBox: { flexDirection: 'row', gap: 9, alignItems: 'center', borderRadius: 16, backgroundColor: '#EAF6EF', borderWidth: 1, borderColor: '#CBE5D5', padding: 13, marginTop: 12 },
  successText: { flex: 1, color: '#2B7655', fontSize: 12.5, lineHeight: 18, fontWeight: '700' },
  policyFixed: { borderRadius: 17, backgroundColor: '#EEF5FC', borderWidth: 1, borderColor: '#D5E4F2', padding: 13 },
  policyFixedTitle: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  policyFixedText: { color: '#607188', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 4 },
  searchResults: { borderRadius: 18, borderWidth: 1, borderColor: '#E2DAD3', backgroundColor: '#FFFDF9', overflow: 'hidden' },
  searchRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E7DFD8' },
  selectedEmployee: { minHeight: 66, borderRadius: 17, backgroundColor: '#EEF5FC', borderWidth: 1, borderColor: '#D3E2F1', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  reasonChip: { minHeight: 39, borderRadius: 999, borderWidth: 1, borderColor: '#DDD4CD', backgroundColor: '#FFFDF9', paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  reasonChipSelected: { borderColor: '#BFD3EA', backgroundColor: '#EAF4FD' },
  reasonChipText: { color: '#697588', fontSize: 11.5, fontWeight: '800' },
  reasonChipTextSelected: { color: colors.navy },
});
