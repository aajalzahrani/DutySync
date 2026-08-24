import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import { useAppSession } from './session/AppSessionContext';
import DateTimePicker from './components/SemanticDateTimePicker';
import {
  adjustTimeBalance,
  cancelTimeBackRequest,
  completeCoverageClaim,
  completeTimeBackRequest,
  confirmCoverageSchedulePlacement,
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
  CoverageOpportunity,
  CoverageWindow,
  LegacyTimeBalanceMigrationPreview,
  TimeBackOption,
  TimeBackRequest,
  TimeBalanceEmployeeSearchRow,
  TimeBalanceManagementSnapshot,
  TimeBalancePolicy,
  TimeBalanceSnapshot,
} from './timeBalance/timeBalanceTypes';

const HIT = { top: 8, bottom: 8, left: 8, right: 8 } as const;
const CARD_BORDER = '#E9E0D9';

const COVERAGE_DURATION_OPTIONS = [6, 12] as const;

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

function coverageEndFromStart(startTime: string, durationHours: number) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(startTime || ''));
  if (!match) return { endTime: '', crossesMidnight: false };
  const startMinutes = Number(match[1]) * 60 + Number(match[2]);
  const total = startMinutes + durationHours * 60;
  const end = total % (24 * 60);
  return {
    endTime: `${pad2(Math.floor(end / 60))}:${pad2(end % 60)}`,
    crossesMidnight: total >= 24 * 60,
  };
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

function cleanStatus(value?: string) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function statusTone(status?: string) {
  const key = String(status || '').toLowerCase();
  if (['approved', 'confirmed', 'completed', 'filled'].includes(key)) return { bg: '#E8F6EE', fg: '#2B7655', border: '#CDE7D6' };
  if (['declined', 'cancelled', 'canceled'].includes(key)) return { bg: '#FFF0ED', fg: '#B44F44', border: '#F0D1CA' };
  if (['pending', 'filling'].includes(key)) return { bg: '#FFF6DF', fg: '#93600D', border: '#EAD9AE' };
  return { bg: '#EEF5FC', fg: '#3E648E', border: '#D7E4F1' };
}

function StatusPill({ status }: { status?: string }) {
  const tone = statusTone(status);
  return (
    <View style={[s.statusPill, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <Text style={[s.statusText, { color: tone.fg }]}>{cleanStatus(status || 'Open')}</Text>
    </View>
  );
}

function HeroGraphic() {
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
  return (
    <View style={s.sectionHeader}>
      <View style={{ flex: 1 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        {!!subtitle && <Text style={s.sectionSubtitle}>{subtitle}</Text>}
      </View>
      {!!action && !!onAction && (
        <TouchableOpacity onPress={onAction} hitSlop={HIT} style={s.headerAction} accessibilityRole="button">
          <Text style={s.headerActionText}>{action}</Text><Ionicons name="chevron-forward" size={15} color={colors.navy} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function BalanceMetric({ icon, label, value, tone }: { icon: any; label: string; value: string; tone: 'sage' | 'lavender' | 'coral' | 'blue' | 'purple' }) {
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
      <View style={[s.metricIcon, { backgroundColor: t.bg }]}><Ionicons name={icon} size={18} color={t.fg} /></View>
      <Text style={s.metricLabel}>{label}</Text>
      <Text style={[s.metricValue, { color: t.fg }]}>{value}</Text>
    </View>
  );
}

function EmptyState({ icon, title, subtitle }: { icon: any; title: string; subtitle: string }) {
  return (
    <View style={s.emptyCard}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={23} color={colors.navy} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptySubtitle}>{subtitle}</Text>
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled = false, loading = false, icon = 'arrow-forward' }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean; icon?: any }) {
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
  return (
    <TouchableOpacity activeOpacity={0.86} onPress={onPress} disabled={disabled} style={[s.secondaryButton, disabled && s.buttonDisabled]} accessibilityRole="button" accessibilityState={{ disabled }}>
      <Ionicons name={icon} size={17} color={colors.navy} /><Text style={s.secondaryButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

function InputField({ label, value, onChangeText, placeholder, keyboardType = 'default', multiline = false, returnKeyType = 'done' }: { label: string; value: string; onChangeText: (value: string) => void; placeholder?: string; keyboardType?: any; multiline?: boolean; returnKeyType?: any }) {
  return (
    <View style={s.inputWrap}>
      <Text style={s.inputLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#9AA5B4"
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
          <Ionicons name="remove" size={20} color={colors.navy} />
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
          <Ionicons name="add" size={20} color="#2B7655" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function PickerField({ label, value, placeholder, icon, onPress }: { label: string; value?: string; placeholder: string; icon: any; onPress: () => void }) {
  return (
    <View style={s.inputWrap}>
      <Text style={s.inputLabel}>{label}</Text>
      <TouchableOpacity onPress={onPress} activeOpacity={0.86} style={s.pickerButton} accessibilityRole="button" accessibilityLabel={`${label}: ${value || placeholder}`}>
        <Ionicons name={icon} size={18} color={colors.coral} />
        <Text style={[s.pickerText, !value && s.pickerPlaceholder]}>{value || placeholder}</Text>
        <Ionicons name="chevron-down" size={17} color="#6F7C8E" />
      </TouchableOpacity>
    </View>
  );
}

function Choice({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: any }) {
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={onPress}
      style={[s.choice, selected && s.choiceSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {!!icon && <Ionicons name={icon} size={17} color={selected ? colors.navy : '#6C788B'} />}
      <Text style={[s.choiceText, selected && s.choiceTextSelected]}>{label}</Text>
      {selected && <Ionicons name="checkmark-circle" size={17} color="#2B7655" />}
    </TouchableOpacity>
  );
}

function Sheet({ visible, title, subtitle, onClose, children }: { visible: boolean; title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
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
              <Ionicons name="close" size={22} color={colors.navy} />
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

export default function TimeBalanceScreen({ navigation }: any) {
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 380;
  const [snapshot, setSnapshot] = useState<TimeBalanceSnapshot | null>(null);
  const [management, setManagement] = useState<TimeBalanceManagementSnapshot | null>(null);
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
  const [timeBackLoading, setTimeBackLoading] = useState(false);
  const [completionClaim, setCompletionClaim] = useState<CoverageClaim | null>(null);
  const [completionHours, setCompletionHours] = useState(0);

  const [createCoverageOpen, setCreateCoverageOpen] = useState(false);
  const [editingCoverage, setEditingCoverage] = useState<CoverageOpportunity | null>(null);
  const [coverageDate, setCoverageDate] = useState('');
  const [coverageStart, setCoverageStart] = useState('');
  const [coverageDurationHours, setCoverageDurationHours] = useState<6 | 12>(6);
  const [coverageNeed, setCoverageNeed] = useState(1);
  const [coveragePicker, setCoveragePicker] = useState<'date' | 'start' | ''>('');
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

  const loadBalance = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    setError('');
    try {
      const next = await loadMyTimeBalance();
      setSnapshot(next);
      if ((next?.management?.canManage === true || next?.management?.allowed === true) && mode === 'management') {
        const nextManagement = await loadTimeBalanceManagement();
        setManagement(nextManagement);
      }
    } catch (e: any) {
      setError(String(e?.message || 'Time Balance is temporarily unavailable.'));
    } finally {
      if (showLoader) setLoading(false);
    }
  }, [mode]);

  const loadManagement = useCallback(async () => {
    setBusyKey('management-load');
    try {
      const next = await loadTimeBalanceManagement();
      setManagement(next);
      if (next.canManage) setMode('management');
      else Alert.alert('Management unavailable', 'You do not have Time Balance management access right now.');
    } catch (e: any) {
      Alert.alert('Could not load management', String(e?.message || 'Please try again.'));
    } finally {
      setBusyKey('');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const next = await loadMyTimeBalance();
        if (alive) setSnapshot(next);
      } catch (e: any) {
        if (alive) setError(String(e?.message || 'Time Balance is temporarily unavailable.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    const unsubscribe = navigation?.addListener?.('focus', () => { if (alive) void loadBalance(false); });
    return () => { alive = false; unsubscribe?.(); };
  }, [navigation]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadBalance(false);
    if (mode === 'management') {
      try { setManagement(await loadTimeBalanceManagement()); } catch { /* employee view remains usable */ }
    }
    setRefreshing(false);
  }, [loadBalance, mode]);

  const openCoverage = (opportunity: CoverageOpportunity) => {
    const first = opportunity.eligibleWindows?.[0] || null;
    if (!first) return;
    setCoverageSheet(opportunity);
    setSelectedCoverageWindow(first);
    setCoverageSettlement(opportunity.allowTimeBalance ? 'time_balance' : 'overtime');
  };

  const submitCoverage = async () => {
    if (!coverageSheet || !selectedCoverageWindow || readOnly) return;
    const key = `claim-${coverageSheet.id}`;
    setBusyKey(key);
    try {
      await requestCoverageClaim({
        opportunityId: coverageSheet.id,
        startAt: selectedCoverageWindow.startAt,
        endAt: selectedCoverageWindow.endAt,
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
      setTimeBackOptions(result.options || []);
    } catch (e: any) {
      setTimeBackOptions([]);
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
      Alert.alert('Request submitted', `${hours(option.minutes)} is reserved while Operation reviews your request.`);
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
    setCoverageDate(''); setCoverageStart(''); setCoverageDurationHours(6); setCoverageNeed(1); setCoveragePicker('');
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
    setCoverageDurationHours(opportunity.durationMinutes >= 12 * 60 ? 12 : 6);
    setCoverageNeed(Math.max(Number(opportunity.employeesNeeded || 1), 1));
    setCoverageOvertime(opportunity.allowOvertime);
    setCoverageTimeBalance(opportunity.allowTimeBalance);
    setCreateCoverageOpen(true);
  };

  const createCoverage = async (publish: boolean) => {
    if (readOnly) return;
    setBusyKey('create-coverage');
    const coverageEnd = coverageEndFromStart(coverageStart, coverageDurationHours).endTime;
    const changes = {
      date: coverageDate.trim(),
      startTime: coverageStart.trim(),
      endTime: coverageEnd,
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
      setManagement(await loadTimeBalanceManagement());
      Alert.alert(
        editingCoverage ? 'Coverage updated' : publish ? 'Coverage published' : 'Draft saved',
        editingCoverage ? 'The coverage details were updated.' : publish ? 'Eligible employees will receive the opportunity.' : 'The coverage draft is ready for review.',
      );
    } catch (e: any) {
      Alert.alert('Coverage', String(e?.message || 'Coverage could not be saved.'));
    } finally { setBusyKey(''); }
  };

  const coverageAction = async (opportunity: CoverageOpportunity, action: 'publish' | 'cancel') => {
    setBusyKey(`${action}-${opportunity.id}`);
    try {
      await updateCoverageOpportunity(opportunity.id, action);
      setManagement(await loadTimeBalanceManagement());
    } catch (e: any) { Alert.alert('Coverage', String(e?.message || 'Coverage could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const decideClaim = async (claim: CoverageClaim, decision: 'approve' | 'decline') => {
    setBusyKey(`claim-decision-${claim.id}`);
    try {
      await decideCoverageClaim(claim.id, decision);
      setManagement(await loadTimeBalanceManagement());
    } catch (e: any) { Alert.alert('Coverage request', String(e?.message || 'Request could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const markCoverageScheduled = (claim: CoverageClaim) => {
    if (readOnly) return;
    Alert.alert('Confirm schedule placement', 'Use this only after the approved coverage period has been placed in the operational schedule.', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Mark Scheduled', onPress: () => void (async () => {
        setBusyKey(`schedule-claim-${claim.id}`);
        try { await confirmCoverageSchedulePlacement(claim.id); setManagement(await loadTimeBalanceManagement()); await loadBalance(false); }
        catch (e: any) { Alert.alert('Coverage schedule', String(e?.message || 'Could not confirm schedule placement.')); }
        finally { setBusyKey(''); }
      })() },
    ]);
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
      setManagement(await loadTimeBalanceManagement());
      await loadBalance(false);
    } catch (e: any) {
      Alert.alert('Coverage completion', String(e?.message || 'Could not record completion.'));
    } finally {
      setBusyKey('');
    }
  };

  const decideTimeBack = async (request: TimeBackRequest, decision: 'approve' | 'decline') => {
    setBusyKey(`tb-decision-${request.id}`);
    try { await decideTimeBackRequest(request.id, decision); setManagement(await loadTimeBalanceManagement()); }
    catch (e: any) { Alert.alert('Time Back request', String(e?.message || 'Request could not be updated.')); }
    finally { setBusyKey(''); }
  };

  const markTimeBackSchedule = (request: TimeBackRequest) => {
    if (readOnly) return;
    Alert.alert('Confirm schedule update', 'Use this only after the approved Time Back period has been applied to the operational schedule.', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Mark Scheduled', onPress: () => void (async () => {
        setBusyKey(`tb-schedule-${request.id}`);
        try { await markTimeBackScheduled(request.id); setManagement(await loadTimeBalanceManagement()); await loadBalance(false); }
        catch (e: any) { Alert.alert('Time Back schedule', String(e?.message || 'Could not confirm schedule placement.')); }
        finally { setBusyKey(''); }
      })() },
    ]);
  };

  const completeTimeBack = async (request: TimeBackRequest) => {
    setBusyKey(`tb-complete-${request.id}`);
    try { await completeTimeBackRequest(request.id); setManagement(await loadTimeBalanceManagement()); await loadBalance(false); }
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
      `This will post ${legacyPreview.rowCount} audited historical movements across ${legacyPreview.employeeTotals.length} employees. The operation is idempotent and does not recalculate historical values.`,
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
      const next = await loadTimeBalanceManagement();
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
      Alert.alert('Balance updated', 'The adjustment was posted to the employee ledger.');
    } catch (e: any) { Alert.alert('Manual adjustment', String(e?.message || 'Adjustment could not be posted.')); }
    finally { setBusyKey(''); }
  };

  const account = snapshot?.account;
  const positiveAvailable = Math.max(Number(account?.availableMinutes || 0), 0);
  const toMakeUp = Math.max(-Number(account?.availableMinutes || 0), 0);
  const reserved = Math.max(Number(account?.reservedMinutes || 0), 0);
  const canManage = snapshot?.management?.canManage === true || snapshot?.management?.allowed === true;
  const canRequestTimeBack = !!snapshot && positiveAvailable >= Number(snapshot.policy.timeBackRequestThresholdMinutes || 0) && positiveAvailable >= 240;

  const myRequests = useMemo(() => [
    ...(snapshot?.timeBackRequests || []).map((row) => ({ type: 'time_back' as const, row, sort: Date.parse(row.requestedAt || '') || 0 })),
    ...(snapshot?.myCoverageClaims || []).map((row) => ({ type: 'coverage' as const, row, sort: Date.parse(row.createdAt || '') || 0 })),
  ].sort((a, b) => b.sort - a.sort), [snapshot]);

  if (loading) {
    return <SafeAreaView style={s.screen}><View style={s.centerState}><ActivityIndicator color={colors.coral} size="large" /><Text style={s.centerStateText}>Loading Time Balance…</Text></View></SafeAreaView>;
  }

  if (error && !snapshot) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.centerState}>
          <View style={s.errorIcon}><Ionicons name="cloud-offline-outline" size={28} color="#B65349" /></View>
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
        <View style={s.topBar}><TouchableOpacity onPress={() => navigation.goBack()} hitSlop={HIT} style={s.backButton}><Ionicons name="arrow-back" size={22} color={colors.navy} /></TouchableOpacity><Text style={s.topBarTitle}>Time Balance</Text><View style={{ width: 44 }} /></View>
        <View style={s.centerState}><EmptyState icon="shield-outline" title="Time Balance is not available" subtitle="Orientees remain outside this workforce balance program." /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={HIT} style={s.backButton} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={22} color={colors.navy} /></TouchableOpacity>
        <Text style={s.topBarTitle}>{mode === 'management' ? 'Coverage & Time Balance' : 'Time Balance'}</Text>
        <TouchableOpacity onPress={() => void onRefresh()} hitSlop={HIT} style={s.backButton} accessibilityRole="button" accessibilityLabel="Refresh"><Ionicons name="refresh-outline" size={21} color={colors.navy} /></TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: Math.max(insets.bottom, 12) + 28 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.coral} />}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient colors={['#071C38', '#0B2347', '#092A4C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, compact && s.heroCompact]}>
          <View style={s.heroOrbA} /><View style={s.heroOrbB} />
          <View style={s.heroCopy}>
            <Text style={s.heroKicker}>{mode === 'management' ? 'WORKFORCE CONTROL' : 'YOUR TIME ACCOUNT'}</Text>
            <Text style={s.heroTitle}>{mode === 'management' ? 'Coverage &\nTime Balance' : 'Time Balance'}</Text>
            <Text style={s.heroSubtitle}>{mode === 'management' ? 'Manage coverage, approvals and balance controls.' : 'Track earned hours, open coverage and Time Back requests.'}</Text>
          </View>
          <HeroGraphic />
          {readOnly && <View style={s.previewNotice}><Ionicons name="lock-closed-outline" size={14} color="#D8D2FF" /><Text style={s.previewNoticeText}>View As preview · actions are protected</Text></View>}
        </LinearGradient>

        {canManage && (
          <View style={s.segment} accessibilityRole="tablist">
            <TouchableOpacity onPress={() => setMode('balance')} style={[s.segmentItem, mode === 'balance' && s.segmentItemActive]} accessibilityRole="tab" accessibilityState={{ selected: mode === 'balance' }}><Ionicons name="time-outline" size={17} color={mode === 'balance' ? colors.white : colors.navy} /><Text style={[s.segmentText, mode === 'balance' && s.segmentTextActive]}>My Balance</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { if (management) setMode('management'); else void loadManagement(); }} style={[s.segmentItem, mode === 'management' && s.segmentItemActive]} accessibilityRole="tab" accessibilityState={{ selected: mode === 'management' }}><Ionicons name="layers-outline" size={17} color={mode === 'management' ? colors.white : colors.navy} /><Text style={[s.segmentText, mode === 'management' && s.segmentTextActive]}>Manage</Text></TouchableOpacity>
          </View>
        )}

        {mode === 'balance' ? (
          <>
            <View style={s.balanceCard}>
              <BalanceMetric icon="wallet-outline" label="Available" value={hours(positiveAvailable)} tone="sage" />
              <View style={s.metricDivider} />
              <BalanceMetric icon="calendar-outline" label="Reserved" value={hours(reserved)} tone="lavender" />
              <View style={s.metricDivider} />
              <BalanceMetric icon="arrow-up-circle-outline" label="To make up" value={hours(toMakeUp)} tone="coral" />
            </View>

            <View style={s.actionStack}>
              <PrimaryButton label="Request Time Back" icon="calendar-clear-outline" onPress={() => void openTimeBack()} disabled={!canRequestTimeBack || readOnly} />
              {!canRequestTimeBack && positiveAvailable > 0 && <Text style={s.actionHint}>Available when your usable balance reaches {hours(snapshot?.policy.timeBackRequestThresholdMinutes)}.</Text>}
            </View>

            <SectionHeader title="Open Coverage" subtitle="Only opportunities compatible with your effective schedule appear here." />
            {(snapshot?.opportunities || []).length ? (
              <View style={s.cardStack}>
                {(snapshot?.opportunities || []).map((opportunity) => (
                  <View key={opportunity.id} style={s.coverageCard}>
                    <View style={s.cardTopRow}>
                      <View style={s.dateIcon}><Ionicons name="calendar-outline" size={20} color="#3A679B" /></View>
                      <View style={{ flex: 1 }}><Text style={s.cardTitle}>{dateLabel(opportunity.date)}</Text><Text style={s.cardMeta}>{opportunity.startTime}–{opportunity.endTime} · {hours(opportunity.durationMinutes)}</Text></View>
                      <StatusPill status={opportunity.status} />
                    </View>
                    <View style={s.coverageMetaRow}>
                      <View style={s.smallMetric}><Text style={s.smallMetricValue}>{opportunity.employeesNeeded}</Text><Text style={s.smallMetricLabel}>needed</Text></View>
                      {!!opportunity.allowOvertime && <View style={s.infoChipBlue}><Text style={s.infoChipBlueText}>Overtime</Text></View>}
                      {!!opportunity.allowTimeBalance && <View style={s.infoChipSage}><Text style={s.infoChipSageText}>Time Balance</Text></View>}
                    </View>
                    {!!opportunity.eligibleWindows?.length && (
                      <Text style={s.windowSummary}>{opportunity.eligibleWindows.length === 1 ? `${hours(opportunity.eligibleWindows[0].minutes)} available for you` : `${opportunity.eligibleWindows.length} eligible time windows`}</Text>
                    )}
                    <SecondaryButton label="Request Coverage" icon="add-circle-outline" onPress={() => openCoverage(opportunity)} disabled={readOnly || !opportunity.eligibleWindows?.length} />
                  </View>
                ))}
              </View>
            ) : <EmptyState icon="checkmark-done-outline" title="No open coverage right now" subtitle="Eligible opportunities will appear here automatically when published." />}

            <SectionHeader title="My Requests" subtitle="Coverage and Time Back activity in one place." />
            {myRequests.length ? (
              <View style={s.listCard}>
                {myRequests.slice(0, 10).map((entry, index) => {
                  if (entry.type === 'coverage') {
                    const row = entry.row as CoverageClaim;
                    return <View key={`c-${row.id}`} style={[s.requestRow, index < Math.min(myRequests.length, 10) - 1 && s.rowDivider]}><View style={s.requestIconBlue}><Ionicons name="add-circle-outline" size={18} color="#3C6799" /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>Coverage · {hours(row.minutes)}</Text><Text style={s.requestMeta}>{timeLabel(row.startAt)}–{timeLabel(row.endAt)} · {row.settlement === 'time_balance' ? `Expected ${signedHours(row.expectedBalanceMinutes)}` : 'Overtime'}</Text></View><StatusPill status={row.status} /></View>;
                  }
                  const row = entry.row as TimeBackRequest;
                  return <View key={`t-${row.id}`} style={[s.requestRow, index < Math.min(myRequests.length, 10) - 1 && s.rowDivider]}><View style={s.requestIconPurple}><Ionicons name="calendar-clear-outline" size={18} color="#6651C7" /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>Time Back · {hours(row.minutes)}</Text><Text style={s.requestMeta}>{dateLabel(row.date)} · {timeLabel(row.startAt)}–{timeLabel(row.endAt)}</Text>{row.status === 'pending' && !readOnly && <TouchableOpacity onPress={() => cancelMyTimeBack(row)} hitSlop={HIT} disabled={busyKey === `cancel-${row.id}`}><Text style={s.cancelLink}>Cancel request</Text></TouchableOpacity>}</View><StatusPill status={row.status} /></View>;
                })}
              </View>
            ) : <EmptyState icon="document-text-outline" title="No balance requests yet" subtitle="Your coverage and Time Back requests will appear here." />}

            <SectionHeader title="Recent Balance Activity" subtitle="Every posted movement remains traceable in your ledger." />
            {(snapshot?.ledger || []).length ? (
              <View style={s.listCard}>
                {(snapshot?.ledger || []).slice(0, 12).map((row, index) => {
                  const positive = Number(row.minutes || 0) > 0;
                  return <View key={row.id} style={[s.ledgerRow, index < Math.min(snapshot?.ledger.length || 0, 12) - 1 && s.rowDivider]}><View style={positive ? s.ledgerIconPositive : s.ledgerIconNegative}><Ionicons name={positive ? 'arrow-up' : 'arrow-down'} size={17} color={positive ? '#2B7655' : '#B44F44'} /></View><View style={{ flex: 1 }}><Text style={s.ledgerTitle}>{row.reason || cleanStatus(row.source)}</Text><Text style={s.ledgerMeta}>{timestampLabel(row.effectiveAt || row.createdAt)}{row.createdByName ? ` · ${row.createdByName}` : ''}</Text></View><Text style={[s.ledgerAmount, { color: positive ? '#2B7655' : '#B44F44' }]}>{signedHours(row.minutes)}</Text></View>;
                })}
              </View>
            ) : <EmptyState icon="receipt-outline" title="No posted movements yet" subtitle="Legacy balances and future activity will appear here after migration or posting." />}
          </>
        ) : (
          <>
            {busyKey === 'management-load' && !management ? <View style={s.inlineLoader}><ActivityIndicator color={colors.coral} /><Text style={s.inlineLoaderText}>Loading management workspace…</Text></View> : null}
            {!!management && (
              <>
                <View style={s.managementToolbar}>
                  {management.canManageCoverage && <TouchableOpacity onPress={openCreateCoverage} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconCoral}><Ionicons name="add-outline" size={19} color="#B84F43" /></View><Text style={s.toolText}>Create Coverage</Text></TouchableOpacity>}
                  {management.canManualAdjust && <TouchableOpacity onPress={() => setAdjustOpen(true)} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconSage}><Ionicons name="options-outline" size={19} color="#2B7655" /></View><Text style={s.toolText}>Adjust Balance</Text></TouchableOpacity>}
                  {management.canEditPolicy && <TouchableOpacity onPress={() => openPolicy(management.policy)} disabled={readOnly} style={[s.toolButton, readOnly && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconPurple}><Ionicons name="settings-outline" size={19} color="#6651C7" /></View><Text style={s.toolText}>Policy</Text></TouchableOpacity>}
                  {management.canEditPolicy && <TouchableOpacity onPress={() => void openLegacyMigration()} disabled={readOnly || busyKey === 'legacy-preview'} style={[s.toolButton, (readOnly || busyKey === 'legacy-preview') && s.buttonDisabled]} accessibilityRole="button"><View style={s.toolIconBlue}><Ionicons name="archive-outline" size={19} color="#3C6799" /></View><Text style={s.toolText}>Legacy Balance</Text></TouchableOpacity>}
                </View>

                {management.canManageCoverage && <>
                <SectionHeader title="Coverage" subtitle="General workforce needs by date and time — no area assignment in the opportunity." />
                {management.opportunities.length ? <View style={s.cardStack}>{management.opportunities.slice(0, 30).map((opportunity) => (
                  <View key={opportunity.id} style={s.coverageCard}>
                    <View style={s.cardTopRow}><View style={s.dateIcon}><Ionicons name="calendar-outline" size={20} color="#3A679B" /></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>{dateLabel(opportunity.date)}</Text><Text style={s.cardMeta}>{opportunity.startTime}–{opportunity.endTime} · {hours(opportunity.durationMinutes)} · Need {opportunity.employeesNeeded}</Text></View><StatusPill status={opportunity.status} /></View>
                    <View style={s.managementActionRow}>
                      {['draft', 'open', 'filling'].includes(opportunity.status) && <SecondaryButton label="Edit" icon="create-outline" onPress={() => openEditCoverage(opportunity)} disabled={readOnly || !!busyKey} />}
                      {opportunity.status === 'draft' && <SecondaryButton label="Publish" icon="paper-plane-outline" onPress={() => void coverageAction(opportunity, 'publish')} disabled={readOnly || !!busyKey} />}
                      {!['cancelled', 'completed'].includes(opportunity.status) && <SecondaryButton label="Cancel" icon="close-circle-outline" onPress={() => Alert.alert('Cancel coverage?', 'Pending and approved requests for this opportunity will be cancelled.', [{ text: 'Keep', style: 'cancel' }, { text: 'Cancel coverage', style: 'destructive', onPress: () => void coverageAction(opportunity, 'cancel') }])} disabled={readOnly || !!busyKey} />}
                    </View>
                  </View>
                ))}</View> : <EmptyState icon="calendar-outline" title="No coverage created" subtitle="Create a date, time period and number of employees needed." />}

                <SectionHeader title="Pending Coverage Requests" subtitle="Eligibility is revalidated again when you approve." />
                {management.coverageClaims.filter((row) => row.status === 'pending').length ? <View style={s.listCard}>{management.coverageClaims.filter((row) => row.status === 'pending').map((claim, index, rows) => (
                  <View key={claim.id} style={[s.approvalRow, index < rows.length - 1 && s.rowDivider]}><View style={s.avatar}><Text style={s.avatarText}>{claim.employeeName?.trim()?.charAt(0)?.toUpperCase() || '?'}</Text></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{claim.employeeName}</Text><Text style={s.requestMeta}>{hours(claim.minutes)} · {claim.settlement === 'time_balance' ? `${signedHours(claim.expectedBalanceMinutes)} Time Balance` : 'Overtime'}</Text></View><TouchableOpacity style={s.approveButton} onPress={() => void decideClaim(claim, 'approve')} disabled={readOnly || !!busyKey} accessibilityRole="button" accessibilityLabel="Approve coverage request"><Ionicons name="checkmark" size={20} color="#2B7655" /></TouchableOpacity><TouchableOpacity style={s.declineButton} onPress={() => void decideClaim(claim, 'decline')} disabled={readOnly || !!busyKey} accessibilityRole="button" accessibilityLabel="Decline coverage request"><Ionicons name="close" size={20} color="#B44F44" /></TouchableOpacity></View>
                ))}</View> : <EmptyState icon="checkmark-circle-outline" title="No pending coverage approvals" subtitle="New employee requests will appear here." />}

                {!!management.coverageClaims.filter((row) => ['approved', 'confirmed'].includes(row.status)).length && <><SectionHeader title="Approved Coverage" subtitle="Apply the approved period to the operational schedule before completion." /><View style={s.listCard}>{management.coverageClaims.filter((row) => ['approved', 'confirmed'].includes(row.status)).map((claim, index, rows) => <View key={claim.id} style={[s.requestRow, index < rows.length - 1 && s.rowDivider]}><View style={s.requestIconBlue}><Ionicons name="checkmark-done-outline" size={18} color="#3C6799" /></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{claim.employeeName} · {hours(claim.minutes)}</Text><Text style={s.requestMeta}>{claim.status === 'approved' ? 'Schedule update required' : 'Scheduled'} · {claim.settlement === 'time_balance' ? `Expected ${signedHours(claim.expectedBalanceMinutes)}` : 'Overtime settlement'}</Text></View>{claim.status === 'approved' ? <TouchableOpacity style={s.compactAction} onPress={() => markCoverageScheduled(claim)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Scheduled</Text></TouchableOpacity> : <TouchableOpacity style={s.compactAction} onPress={() => completeClaim(claim)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Complete</Text></TouchableOpacity>}</View>)}</View></>}

                </>}

                {management.canApproveTimeBack && <>
                <SectionHeader title="Time Back Approvals" subtitle="Coverage is recalculated against the minimum on-duty staff before approval." />
                {management.timeBackRequests.filter((row) => ['pending', 'approved', 'scheduled'].includes(row.status)).length ? <View style={s.listCard}>{management.timeBackRequests.filter((row) => ['pending', 'approved', 'scheduled'].includes(row.status)).map((request, index, rows) => (
                  <View key={request.id} style={[s.approvalRow, index < rows.length - 1 && s.rowDivider]}><View style={s.avatarPurple}><Text style={s.avatarTextPurple}>{request.employeeName?.trim()?.charAt(0)?.toUpperCase() || '?'}</Text></View><View style={{ flex: 1 }}><Text style={s.requestTitle}>{request.employeeName} · {hours(request.minutes)}</Text><Text style={s.requestMeta}>{dateLabel(request.date)} · {timeLabel(request.startAt)}–{timeLabel(request.endAt)}{request.status === 'approved' ? ' · Schedule update required' : request.status === 'scheduled' ? ' · Scheduled' : ''}</Text></View>{request.status === 'pending' ? <><TouchableOpacity style={s.approveButton} onPress={() => void decideTimeBack(request, 'approve')} disabled={readOnly || !!busyKey}><Ionicons name="checkmark" size={20} color="#2B7655" /></TouchableOpacity><TouchableOpacity style={s.declineButton} onPress={() => void decideTimeBack(request, 'decline')} disabled={readOnly || !!busyKey}><Ionicons name="close" size={20} color="#B44F44" /></TouchableOpacity></> : request.status === 'approved' ? <TouchableOpacity style={s.compactAction} onPress={() => markTimeBackSchedule(request)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Scheduled</Text></TouchableOpacity> : <TouchableOpacity style={s.compactAction} onPress={() => void completeTimeBack(request)} disabled={readOnly || !!busyKey}><Text style={s.compactActionText}>Complete</Text></TouchableOpacity>}</View>
                ))}</View> : <EmptyState icon="calendar-clear-outline" title="No Time Back approvals" subtitle="Employee requests that pass the 12h threshold and coverage check will appear here." />}
                </>}
              </>
            )}
          </>
        )}
      </ScrollView>

      <Sheet visible={!!coverageSheet} title="Request Coverage" subtitle={coverageSheet ? `${dateLabel(coverageSheet.date)} · ${coverageSheet.startTime}–${coverageSheet.endTime}` : ''} onClose={() => setCoverageSheet(null)}>
        {!!coverageSheet && (
          <>
            <Text style={s.formSectionLabel}>AVAILABLE PERIOD</Text>
            <View style={s.choiceStack}>{(coverageSheet.eligibleWindows || []).map((window) => <Choice key={`${window.startAt}-${window.endAt}`} label={`${timeLabel(window.startAt)}–${timeLabel(window.endAt)} · ${hours(window.minutes)}`} selected={selectedCoverageWindow?.startAt === window.startAt && selectedCoverageWindow?.endAt === window.endAt} onPress={() => setSelectedCoverageWindow(window)} icon="time-outline" />)}</View>
            <Text style={s.formSectionLabel}>SETTLEMENT</Text>
            <View style={s.choiceStack}>{coverageSheet.allowTimeBalance && <Choice label={`Time Balance${selectedCoverageWindow ? ` · Expected +${hours(Math.round(selectedCoverageWindow.minutes * Number(snapshot?.policy.coverageMultiplier || 0)))}` : ''}`} selected={coverageSettlement === 'time_balance'} onPress={() => setCoverageSettlement('time_balance')} icon="hourglass-outline" />}{coverageSheet.allowOvertime && <Choice label="Overtime Pay" selected={coverageSettlement === 'overtime'} onPress={() => setCoverageSettlement('overtime')} icon="cash-outline" />}</View>
            <PrimaryButton label="Submit Coverage Request" icon="paper-plane-outline" onPress={() => void submitCoverage()} loading={busyKey.startsWith('claim-')} disabled={readOnly || !selectedCoverageWindow} />
          </>
        )}
      </Sheet>

      <Sheet visible={!!completionClaim} title="Complete Coverage" subtitle={completionClaim ? `${completionClaim.employeeName} · approved ${hours(completionClaim.minutes)}` : ''} onClose={() => setCompletionClaim(null)}>
        <View style={s.policyFixed}><Text style={s.policyFixedTitle}>Actual time worked</Text><Text style={s.policyFixedText}>Use the approved block as the maximum. Time Balance credit is calculated from the actual value recorded here.</Text></View>
        <NumericStepper label="Actual hours worked" value={completionHours} onChange={(value) => setCompletionHours(Number(value == null ? 0 : value))} step={0.5} min={0} max={Math.max(Number(completionClaim?.minutes || 0) / 60, 0)} suffix="h" hint="0.5-hour steps" />
        <PrimaryButton label="Complete Coverage" icon="checkmark-done-outline" onPress={() => void submitCoverageCompletion()} loading={!!completionClaim && busyKey === `complete-claim-${completionClaim.id}`} disabled={readOnly || !completionClaim} />
      </Sheet>

      <Sheet visible={timeBackSheet} title="Request Time Back" subtitle="Only eligible 6h or 12h blocks are shown across your next 60 scheduled shifts." onClose={() => setTimeBackSheet(false)}>
        {timeBackLoading ? <View style={s.inlineLoader}><ActivityIndicator color={colors.coral} /><Text style={s.inlineLoaderText}>Checking eligible shifts…</Text></View> : timeBackOptions.length ? <View style={s.choiceStack}>{timeBackOptions.map((option) => <TouchableOpacity key={`${option.startAt}-${option.endAt}`} onPress={() => void submitTimeBack(option)} disabled={!!busyKey} activeOpacity={0.86} style={s.timeBackOption}><View style={s.cardTopRow}><View style={s.requestIconPurple}><Ionicons name="calendar-clear-outline" size={18} color="#6651C7" /></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>{dateLabel(option.date)} · {hours(option.minutes)}</Text><Text style={s.cardMeta}>{timeLabel(option.startAt)}–{timeLabel(option.endAt)}</Text></View><Ionicons name="chevron-forward" size={19} color={colors.navy} /></View><View style={s.safeRow}><Ionicons name="shield-checkmark-outline" size={16} color="#2B7655" /><Text style={s.safeText}>On duty {option.onDutyStaff} · Minimum {option.minimumOnDutyStaff}</Text></View></TouchableOpacity>)}</View> : <EmptyState icon="calendar-outline" title="No suitable shifts right now" subtitle="Your balance stays available. Options will change as future schedules and coverage change." />}
      </Sheet>

      <Sheet visible={createCoverageOpen} title={editingCoverage ? 'Edit Coverage' : 'Create Coverage'} subtitle="General coverage need — no area assignment." onClose={() => { setCreateCoverageOpen(false); resetCoverageForm(); }}>
        <PickerField label="Date" value={coverageDate ? dateLabel(coverageDate) : ''} placeholder="Select date" icon="calendar-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('date'); }} />
        {coveragePicker === 'date' ? <DateTimePicker
          value={dateForDateKey(coverageDate)}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(_, selected) => {
            setCoveragePicker('');
            if (selected) setCoverageDate(formatLocalDateKey(selected));
          }}
        /> : null}
        <PickerField label="Start time" value={coverageStart} placeholder="Select start time" icon="time-outline" onPress={() => { Keyboard.dismiss(); setCoveragePicker('start'); }} />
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
        <View style={s.formRow}>{COVERAGE_DURATION_OPTIONS.map((duration) => <View key={duration} style={{ flex: 1 }}><Choice label={`${duration} hours`} selected={coverageDurationHours === duration} onPress={() => setCoverageDurationHours(duration)} icon="time-outline" /></View>)}</View>
        <View style={s.derivedTimeCard}><Ionicons name="arrow-forward-circle-outline" size={18} color="#3A679B" /><View style={{ flex: 1 }}><Text style={s.derivedTimeLabel}>Coverage ends</Text><Text style={s.derivedTimeValue}>{coverageStart ? `${coverageEndFromStart(coverageStart, coverageDurationHours).endTime}${coverageEndFromStart(coverageStart, coverageDurationHours).crossesMidnight ? ' · next day' : ''}` : 'Select a start time'}</Text></View></View>
        <NumericStepper label="Employees needed" value={coverageNeed} onChange={(value) => setCoverageNeed(Math.max(Number(value || 1), 1))} step={1} min={1} max={100} hint="people" />
        <Text style={s.formSectionLabel}>ALLOWED SETTLEMENT</Text>
        <View style={s.choiceStack}><Choice label="Overtime Pay" selected={coverageOvertime} onPress={() => setCoverageOvertime((v) => !v)} icon="cash-outline" /><Choice label="Time Balance" selected={coverageTimeBalance} onPress={() => setCoverageTimeBalance((v) => !v)} icon="hourglass-outline" /></View>
        {editingCoverage ? (
          <PrimaryButton label="Save Changes" icon="checkmark-circle-outline" onPress={() => void createCoverage(false)} disabled={!!busyKey || readOnly || !coverageDate || !coverageStart || (!coverageOvertime && !coverageTimeBalance)} loading={busyKey === 'create-coverage'} />
        ) : (
          <View style={s.formRow}><View style={{ flex: 1 }}><SecondaryButton label="Save Draft" icon="save-outline" onPress={() => void createCoverage(false)} disabled={!!busyKey || readOnly || !coverageDate || !coverageStart || (!coverageOvertime && !coverageTimeBalance)} /></View><View style={{ flex: 1 }}><PrimaryButton label="Publish" icon="paper-plane-outline" onPress={() => void createCoverage(true)} disabled={!!busyKey || readOnly || !coverageDate || !coverageStart || (!coverageOvertime && !coverageTimeBalance)} loading={busyKey === 'create-coverage'} /></View></View>
        )}
      </Sheet>

      <Sheet visible={policyOpen} title="Time Balance Policy" subtitle="Owner controls affect future activity only; posted ledger history remains unchanged." onClose={() => setPolicyOpen(false)}>
        <Choice label="Time Balance enabled" selected={policyDraft.enabled} onPress={() => setPolicyDraft((p) => ({ ...p, enabled: !p.enabled }))} icon="power-outline" />
        <NumericStepper label="Coverage earning multiplier" value={policyDraft.multiplier} onChange={(value) => setPolicyDraft((p) => ({ ...p, multiplier: Number(value || 0.25) }))} step={0.25} min={0.25} max={5} suffix="×" hint="0.25 steps" />
        <NumericStepper label="Time Back request threshold" value={policyDraft.thresholdHours} onChange={(value) => setPolicyDraft((p) => ({ ...p, thresholdHours: Number(value || 6) }))} step={6} min={6} max={168} suffix="h" hint="6-hour steps" />
        <NumericStepper label="Education margin" value={policyDraft.educationMarginHours} onChange={(value) => setPolicyDraft((p) => ({ ...p, educationMarginHours: Number(value || 0) }))} step={0.25} min={0} max={24} suffix="h" hint="15-minute steps" />
        <NumericStepper label="Minimum on-duty staff per shift" value={policyDraft.minimumOnDutyStaff} onChange={(value) => setPolicyDraft((p) => ({ ...p, minimumOnDutyStaff: value == null ? null : Math.max(Math.round(value), 0) }))} step={1} min={0} max={500} hint="staff" allowUnset />
        <Choice label="Line Manager manual adjustments" selected={policyDraft.lineManagerManual} onPress={() => setPolicyDraft((p) => ({ ...p, lineManagerManual: !p.lineManagerManual }))} icon="people-outline" />
        <View style={s.policyFixed}><Text style={s.policyFixedTitle}>Protected fixed rules</Text><Text style={s.policyFixedText}>Maximum work: 12h per calendar day · Coverage/Time Back options: 6h or 12h only · Coverage must end before the next scheduled shift · Up to 60 future shifts · Orientees excluded.</Text></View>
        <PrimaryButton label="Save Policy" icon="checkmark-circle-outline" onPress={() => void savePolicy()} loading={busyKey === 'save-policy'} disabled={readOnly} />
      </Sheet>

      <Sheet visible={legacyOpen} title="Legacy Balance Import" subtitle="Owner-only audited cutover from the supplied Staff Balance workbook. Historical values are imported exactly as final movements." onClose={() => setLegacyOpen(false)}>
        {!legacyPreview ? (
          <View style={s.inlineLoader}><ActivityIndicator color={colors.coral} /><Text style={s.inlineLoaderText}>Preparing audited preview…</Text></View>
        ) : (
          <>
            <View style={s.legacyHero}>
              <View style={s.legacyHeroIcon}><Ionicons name={legacyPreview.migrationStatus === 'completed' ? 'checkmark-done-outline' : 'archive-outline'} size={23} color={legacyPreview.migrationStatus === 'completed' ? '#2B7655' : '#3C6799'} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.legacyHeroTitle}>{legacyPreview.migrationStatus === 'completed' ? 'Legacy balance imported' : `${legacyPreview.rowCount} historical movements ready`}</Text>
                <Text style={s.legacyHeroMeta}>{legacyPreview.employeeTotals.length} employees · Net {signedHours(legacyPreview.totalMinutes)}</Text>
              </View>
            </View>
            <View style={s.balanceMetrics}>
              <BalanceMetric label="Matched" value={String(legacyPreview.matchedRows)} tone="sage" icon="checkmark-circle-outline" />
              <BalanceMetric label="Unmatched" value={String(legacyPreview.unmatched.length)} tone={legacyPreview.unmatched.length ? 'coral' : 'blue'} icon="help-circle-outline" />
              <BalanceMetric label="Ambiguous" value={String(legacyPreview.ambiguous.length)} tone={legacyPreview.ambiguous.length ? 'coral' : 'purple'} icon="git-compare-outline" />
            </View>
            <View style={s.policyFixed}>
              <Text style={s.policyFixedTitle}>Audited source lock</Text>
              <Text style={s.policyFixedText}>{legacyPreview.sourceFileName} · SHA256 {legacyPreview.sourceFileSha256.slice(0, 12)}…{legacyPreview.sourceFileSha256.slice(-8)}</Text>
              <Text style={s.policyFixedText}>Exact-looking duplicate rows remain separate ledger movements. Historical values are not multiplied or recalculated.</Text>
            </View>
            {!!legacyPreview.nameWarnings.length && <View style={s.warningBox}><Ionicons name="information-circle-outline" size={18} color="#88631F" /><Text style={s.warningText}>{legacyPreview.nameWarnings.length} name formatting differences were found, but their canonical Employee IDs resolve uniquely. They do not block import.</Text></View>}
            {!!legacyPreview.unmatched.length && <View style={s.errorBox}><Text style={s.errorBoxTitle}>Unmatched employees</Text>{legacyPreview.unmatched.slice(0, 6).map((row: any) => <Text key={`u-${row.sourceRow}`} style={s.errorBoxText}>Row {row.sourceRow}: {row.staffName} · ID {row.kfmcIdRaw}</Text>)}</View>}
            {!!legacyPreview.ambiguous.length && <View style={s.errorBox}><Text style={s.errorBoxTitle}>Ambiguous Employee IDs</Text>{legacyPreview.ambiguous.slice(0, 6).map((row: any) => <Text key={`a-${row.sourceRow}`} style={s.errorBoxText}>Row {row.sourceRow}: {row.staffName} · ID {row.kfmcIdRaw}</Text>)}</View>}
            {legacyPreview.migrationStatus === 'completed' ? (
              <View style={s.successBox}><Ionicons name="shield-checkmark-outline" size={20} color="#2B7655" /><Text style={s.successText}>Migration completed. Re-running it is safe and will not duplicate ledger movements.</Text></View>
            ) : (
              <PrimaryButton label={`Import ${legacyPreview.rowCount} Movements`} icon="cloud-upload-outline" onPress={() => void commitLegacyMigration()} loading={busyKey === 'legacy-commit'} disabled={readOnly || !legacyPreview.importable || busyKey === 'legacy-commit'} />
            )}
          </>
        )}
      </Sheet>

      <Sheet visible={adjustOpen} title="Manual Balance Adjustment" subtitle="Posts a traceable ledger movement; it never edits the balance number directly." onClose={() => { setAdjustOpen(false); setAdjustDatePicker(false); }}>
        {!adjustEmployee ? <><InputField label="Employee" value={adjustSearch} onChangeText={setAdjustSearch} placeholder="Name or Employee ID" returnKeyType="search" /><SecondaryButton label="Search Employee" icon="search-outline" onPress={() => void searchEmployees()} disabled={busyKey === 'employee-search'} />{adjustResults.length ? <View style={s.searchResults}>{adjustResults.map((row) => <TouchableOpacity key={row.employeeDocumentId} style={s.searchRow} onPress={() => setAdjustEmployee(row)}><View style={{ flex: 1 }}><Text style={s.requestTitle}>{row.employeeName}</Text><Text style={s.requestMeta}>ID {row.employeeId} · {row.availableMinutes >= 0 ? `${hours(row.availableMinutes)} available` : `${hours(Math.abs(row.availableMinutes))} to make up`}</Text></View><Ionicons name="chevron-forward" size={18} color={colors.navy} /></TouchableOpacity>)}</View> : null}</> : <><TouchableOpacity onPress={() => setAdjustEmployee(null)} style={s.selectedEmployee}><View style={{ flex: 1 }}><Text style={s.requestTitle}>{adjustEmployee.employeeName}</Text><Text style={s.requestMeta}>Current available balance: {signedHours(adjustEmployee.availableMinutes)}</Text></View><Ionicons name="close-circle-outline" size={20} color={colors.mutedText} /></TouchableOpacity><PickerField label="Effective date" value={adjustEffectiveDate ? dateLabel(adjustEffectiveDate) : ''} placeholder="Select effective date" icon="calendar-outline" onPress={() => { Keyboard.dismiss(); setAdjustDatePicker(true); }} />{adjustDatePicker ? <DateTimePicker value={dateForDateKey(adjustEffectiveDate)} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, selected) => { setAdjustDatePicker(false); if (selected) setAdjustEffectiveDate(formatLocalDateKey(selected)); }} /> : null}<View style={s.formRow}><View style={{ flex: 1 }}><Choice label="Add" selected={adjustDirection === 'add'} onPress={() => setAdjustDirection('add')} icon="add-circle-outline" /></View><View style={{ flex: 1 }}><Choice label="Deduct" selected={adjustDirection === 'deduct'} onPress={() => setAdjustDirection('deduct')} icon="remove-circle-outline" /></View></View><NumericStepper label="Adjustment hours" value={adjustHours} onChange={(value) => setAdjustHours(Number(value || 0.5))} step={0.5} min={0.5} max={240} suffix="h" hint="0.5-hour steps" /><Text style={s.formSectionLabel}>REASON</Text><View style={s.reasonWrap}>{[
          ['schedule_correction', 'Schedule Correction'], ['meeting_education', 'Meeting / Education'], ['administrative_credit', 'Administrative Credit'], ['administrative_deduction', 'Administrative Deduction'], ['historical_balance_correction', 'Historical Correction'], ['other', 'Other'],
        ].map(([key, label]) => <TouchableOpacity key={key} onPress={() => setAdjustReason(key)} style={[s.reasonChip, adjustReason === key && s.reasonChipSelected]}><Text style={[s.reasonChipText, adjustReason === key && s.reasonChipTextSelected]}>{label}</Text></TouchableOpacity>)}</View><InputField label="Note" value={adjustNote} onChangeText={setAdjustNote} placeholder={adjustReason === 'other' ? 'Required for Other' : 'Optional context'} multiline /><PrimaryButton label="Post Adjustment" icon="checkmark-circle-outline" onPress={() => void submitAdjustment()} loading={busyKey === 'adjust-balance'} disabled={readOnly || adjustHours <= 0 || !adjustEffectiveDate} /></>}
      </Sheet>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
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
  primaryButtonText: { color: colors.white, fontSize: 14.5, fontWeight: '900' },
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
