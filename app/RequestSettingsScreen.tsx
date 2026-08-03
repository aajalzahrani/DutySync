import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, ui } from './DutySyncUI';
import { fmtPeriodDate, getCurrentPeriod, getPeriodsForYear } from './usePeriodCalculation';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';

type PeriodPolicy = {
  vacationRequestsEnabled?: boolean;
  vacationEnabled?: boolean;
  vacationManualClosed?: boolean;
  vacationCloseDate?: string;
  daysOffRequestsEnabled?: boolean;
  daysOffEnabled?: boolean;
  daysOffManualClosed?: boolean;
  daysOffCloseDate?: string;
  daysOffDurationLimit?: number;
  daysOffLimit?: number;
  period?: number;
  year?: number;
  periodLabel?: string;
  periodStartDate?: string;
  periodEndDate?: string;
  updatedAt?: any;
  updatedBy?: string;
};

function normalizeRole(role: any) {
  return String(role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

function currentYear() {
  return new Date().getFullYear();
}

function periodLabel(period: number, year: number) {
  return `Period ${period} ${year}`;
}

function periodKeys(period: number, year: number) {
  const label = periodLabel(period, year);
  return [
    `P${period}_${year}`,
    `${year}_P${period}`,
    `period${period}_${year}`,
    `period${period}`,
    label,
  ];
}

function readPolicyForPeriod(policy: any, period: number, year: number): PeriodPolicy {
  const sources = [policy?.periods, policy?.periodSettings].filter(Boolean);
  for (const source of sources) {
    for (const key of periodKeys(period, year)) {
      if (source?.[key]) return source[key];
    }
  }
  return {};
}

function cleanDateText(value: string) {
  return String(value || '').replace(/[^0-9-]/g, '').slice(0, 10);
}

function isDateReached(value?: string) {
  if (!value) return false;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  const cleanToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return cleanToday.getTime() >= d.getTime();
}

function requestIsOpen(manualClosed: boolean, closeDate: string, legacyEnabled = true) {
  if (manualClosed) return false;
  if (closeDate && isDateReached(closeDate)) return false;
  return legacyEnabled !== false;
}

function Toggle({ label, subtitle, value, onPress, onText = 'Open', offText = 'Closed' }: any) {
  return (
    <TouchableOpacity style={s.toggle} onPress={onPress} activeOpacity={0.85}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={s.toggleLabel}>{label}</Text>
        {!!subtitle && <Text style={s.toggleSub}>{subtitle}</Text>}
      </View>
      <View style={[s.switch, value && s.switchOn]}>
        <Text style={[s.switchText, value && s.switchTextOn]}>{value ? onText : offText}</Text>
      </View>
    </TouchableOpacity>
  );
}

export default function RequestSettingsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const role = normalizeRole(user?.role);
  const canManage = role === 'owner' || role === 'operation';

  const currentPeriod = getCurrentPeriod();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<any>(null);

  const [selectedYear, setSelectedYear] = useState(String(currentPeriod.year));
  const [selectedPeriod, setSelectedPeriod] = useState(currentPeriod.period);
  const [daysLimit, setDaysLimit] = useState('2');
  const [vacationManualClosed, setVacationManualClosed] = useState(false);
  const [vacationCloseDate, setVacationCloseDate] = useState('');
  const [daysOffManualClosed, setDaysOffManualClosed] = useState(false);
  const [daysOffCloseDate, setDaysOffCloseDate] = useState('');
  const [datePickerTarget, setDatePickerTarget] = useState<null | 'vacation' | 'daysOff'>(null);

  const yearNumber = Number(selectedYear) || currentYear();
  const years = useMemo(() => {
    const y = currentYear();
    return [y - 1, y, y + 1];
  }, []);
  const periods = useMemo(() => getPeriodsForYear(yearNumber), [yearNumber]);
  const selectedInfo = useMemo(() => periods.find((p) => p.period === selectedPeriod) || periods[0] || currentPeriod, [periods, selectedPeriod]);

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!periods.some((p) => p.period === selectedPeriod) && periods[0]) {
      setSelectedPeriod(periods[0].period);
    }
  }, [periods, selectedPeriod]);

  useEffect(() => {
    const p = readPolicyForPeriod(policy, selectedPeriod, yearNumber);
    const vacationLegacyEnabled = p.vacationRequestsEnabled ?? p.vacationEnabled ?? policy?.defaultVacationRequestsEnabled ?? true;
    const daysOffLegacyEnabled = p.daysOffRequestsEnabled ?? p.daysOffEnabled ?? policy?.defaultDaysOffRequestsEnabled ?? true;

    setDaysLimit(String(p.daysOffDurationLimit ?? p.daysOffLimit ?? policy?.daysOffDurationLimit ?? 2));
    setVacationCloseDate(cleanDateText(p.vacationCloseDate || ''));
    setDaysOffCloseDate(cleanDateText(p.daysOffCloseDate || ''));
    setVacationManualClosed(Boolean(p.vacationManualClosed ?? (vacationLegacyEnabled === false && !p.vacationCloseDate)));
    setDaysOffManualClosed(Boolean(p.daysOffManualClosed ?? (daysOffLegacyEnabled === false && !p.daysOffCloseDate)));
  }, [policy, selectedPeriod, yearNumber]);

  async function load() {
    try {
      setLoading(true);
      const snap = await getDoc(doc(db, 'settings', 'requestPolicy'));
      const d = snap.exists() ? snap.data() : null;
      setPolicy(d);
      setDaysLimit(String(d?.daysOffDurationLimit ?? 2));
    } catch (error) {
      console.log('settings load', error);
      Alert.alert('Error', 'Could not load request settings.');
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!canManage) {
      Alert.alert('Not allowed', 'Only Owner and Operation can update request settings.');
      return;
    }

    const cleanLimit = Math.max(0, Number(daysLimit) || 0);
    const period = selectedInfo.period;
    const year = selectedInfo.year;
    const label = periodLabel(period, year);
    const updatedBy = user?.employeeId || user?.id || user?.email || '';
    const cleanVacationDate = cleanDateText(vacationCloseDate);
    const cleanDaysOffDate = cleanDateText(daysOffCloseDate);
    const vacationOpen = requestIsOpen(vacationManualClosed, cleanVacationDate);
    const daysOffOpen = requestIsOpen(daysOffManualClosed, cleanDaysOffDate);

    const periodPolicy: PeriodPolicy = {
      period,
      year,
      periodLabel: label,
      periodStartDate: toIsoDate(selectedInfo.startDate),
      periodEndDate: toIsoDate(selectedInfo.endDate),
      vacationManualClosed,
      vacationCloseDate: cleanVacationDate,
      vacationRequestsEnabled: vacationOpen,
      vacationEnabled: vacationOpen,
      daysOffManualClosed,
      daysOffCloseDate: cleanDaysOffDate,
      daysOffRequestsEnabled: daysOffOpen,
      daysOffEnabled: daysOffOpen,
      daysOffDurationLimit: cleanLimit,
      daysOffLimit: cleanLimit,
      updatedAt: serverTimestamp(),
      updatedBy,
    };

    const aliases: Record<string, PeriodPolicy> = {};
    for (const key of periodKeys(period, year)) aliases[key] = periodPolicy;

    try {
      setSaving(true);
      await setDoc(doc(db, 'settings', 'requestPolicy'), {
        daysOffDurationLimit: cleanLimit,
        defaultVacationRequestsEnabled: policy?.defaultVacationRequestsEnabled ?? true,
        defaultDaysOffRequestsEnabled: policy?.defaultDaysOffRequestsEnabled ?? true,
        periods: aliases,
        periodSettings: aliases,
        updatedAt: serverTimestamp(),
        updatedBy,
      }, { merge: true });

      setPolicy((prev: any) => ({
        ...(prev || {}),
        daysOffDurationLimit: cleanLimit,
        periods: { ...(prev?.periods || {}), ...aliases },
        periodSettings: { ...(prev?.periodSettings || {}), ...aliases },
      }));

      Alert.alert('Saved', `${label} request settings were updated.`);
    } catch (error) {
      console.log('settings save', error);
      Alert.alert('Error', 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  const selectedLabel = periodLabel(selectedInfo.period, selectedInfo.year);
  const vacationOpen = requestIsOpen(vacationManualClosed, vacationCloseDate);
  const daysOffOpen = requestIsOpen(daysOffManualClosed, daysOffCloseDate);
  const pickerDate = parseIsoDate(datePickerTarget === 'daysOff' ? daysOffCloseDate : vacationCloseDate) || new Date();
  const persistedPeriod = readPolicyForPeriod(policy, selectedPeriod, yearNumber);
  const persistedVacationLegacy = persistedPeriod.vacationRequestsEnabled
    ?? persistedPeriod.vacationEnabled
    ?? policy?.defaultVacationRequestsEnabled
    ?? true;
  const persistedDaysOffLegacy = persistedPeriod.daysOffRequestsEnabled
    ?? persistedPeriod.daysOffEnabled
    ?? policy?.defaultDaysOffRequestsEnabled
    ?? true;
  const persistedValues = JSON.stringify([
    Number(persistedPeriod.daysOffDurationLimit ?? persistedPeriod.daysOffLimit ?? policy?.daysOffDurationLimit ?? 2),
    cleanDateText(persistedPeriod.vacationCloseDate || ''),
    Boolean(persistedPeriod.vacationManualClosed ?? (persistedVacationLegacy === false && !persistedPeriod.vacationCloseDate)),
    cleanDateText(persistedPeriod.daysOffCloseDate || ''),
    Boolean(persistedPeriod.daysOffManualClosed ?? (persistedDaysOffLegacy === false && !persistedPeriod.daysOffCloseDate)),
  ]);
  const draftValues = JSON.stringify([
    Math.max(0, Number(daysLimit) || 0),
    cleanDateText(vacationCloseDate),
    vacationManualClosed,
    cleanDateText(daysOffCloseDate),
    daysOffManualClosed,
  ]);
  useUnsavedChangesGuard(navigation, !loading && canManage && persistedValues !== draftValues);

  function handlePickedDate(_: any, selected?: Date) {
    const target = datePickerTarget;
    setDatePickerTarget(null);
    if (!target || !selected) return;
    const iso = toIsoDate(selected);
    if (target === 'vacation') setVacationCloseDate(iso);
    else setDaysOffCloseDate(iso);
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.header}>
          <TouchableOpacity
            style={s.backBtn}
            onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <AppHeader title="Request Settings" subtitle="Period controls for vacation and Days OFF requests" user={user} />
          </View>
        </View>

        {loading ? (
          <View style={s.loadingBox}><ActivityIndicator color={colors.coral} /></View>
        ) : (
          <>
            <PremiumCard>
              <Text style={s.cardTitle}>Select Period</Text>
              <Text style={s.note}>Periods are 42 days. P1 resets at the first period start date inside each new year.</Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
                {years.map((y) => (
                  <TouchableOpacity key={y} style={[s.chip, yearNumber === y && s.chipActive]} onPress={() => setSelectedYear(String(y))}>
                    <Text style={[s.chipText, yearNumber === y && s.chipTextActive]}>{y}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
                {periods.map((p) => (
                  <TouchableOpacity key={`${p.year}_${p.period}`} style={[s.periodChip, selectedPeriod === p.period && s.periodChipActive]} onPress={() => setSelectedPeriod(p.period)}>
                    <Text style={[s.periodChipText, selectedPeriod === p.period && s.periodChipTextActive]}>P{p.period}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={s.selectedBox}>
                <FieldRow label="Selected Period" value={selectedLabel} />
                <FieldRow label="Period Dates" value={`${fmtPeriodDate(selectedInfo.startDate)} - ${fmtPeriodDate(selectedInfo.endDate)}`} />
              </View>
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Vacation Requests</Text>
              <Toggle
                label="Manual Close"
                subtitle="Manual Close is stronger than Close Date. When enabled, vacation requests close immediately."
                value={vacationManualClosed}
                onText="Closed"
                offText="Open"
                onPress={() => setVacationManualClosed(!vacationManualClosed)}
              />
              <DateField
                label="Close on Date"
                value={vacationCloseDate}
                disabled={!canManage}
                onOpen={() => setDatePickerTarget('vacation')}
                onClear={() => setVacationCloseDate('')}
              />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Days OFF Requests</Text>
              <Toggle
                label="Manual Close"
                subtitle="Manual Close is stronger than Close Date. When enabled, Days OFF requests close immediately."
                value={daysOffManualClosed}
                onText="Closed"
                offText="Open"
                onPress={() => setDaysOffManualClosed(!daysOffManualClosed)}
              />
              <DateField
                label="Close on Date"
                value={daysOffCloseDate}
                disabled={!canManage}
                onOpen={() => setDatePickerTarget('daysOff')}
                onClear={() => setDaysOffCloseDate('')}
              />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Days OFF Duration Limit</Text>
              <Text style={s.note}>Maximum allowed days per Days OFF request for {selectedLabel}.</Text>
              <NumberStepper value={daysLimit} onChange={setDaysLimit} disabled={!canManage} />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Current Result</Text>
              <FieldRow label="Vacation Requests" value={vacationOpen ? 'Open' : 'Closed'} />
              <FieldRow label="Vacation Close Date" value={vacationCloseDate || 'Not set'} />
              <FieldRow label="Days OFF Requests" value={daysOffOpen ? 'Open' : 'Closed'} />
              <FieldRow label="Days OFF Close Date" value={daysOffCloseDate || 'Not set'} />
              <FieldRow label="Days OFF Limit" value={`${Number(daysLimit) || 0} days`} />
            </PremiumCard>

            <TouchableOpacity style={[s.saveBtn, (!canManage || saving) && { opacity: 0.55 }]} onPress={save} disabled={!canManage || saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save {selectedLabel}</Text>}
            </TouchableOpacity>

            {!canManage && <Text style={s.permissionNote}>Only Owner and Operation can update these settings.</Text>}
            {datePickerTarget && (
              <DateTimePicker
                value={pickerDate}
                mode="date"
                display="calendar"
                onChange={handlePickedDate}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDate(value: string) {
  if (!value) return null;
  const date = new Date(`${cleanDateText(value)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function DateField({ label, value, onOpen, onClear, disabled }: any) {
  return (
    <View style={s.dateField}>
      <Text style={s.inputLabel}>{label}</Text>
      <View style={s.dateRow}>
        <TouchableOpacity style={[s.dateBtn, disabled && { opacity: 0.55 }]} onPress={onOpen} disabled={disabled} activeOpacity={0.85}>
          <Ionicons name="calendar-outline" size={18} color={colors.coral} />
          <Text style={s.dateText}>{value || 'Not set'}</Text>
        </TouchableOpacity>
        {!!value && (
          <TouchableOpacity style={s.clearDateBtn} onPress={onClear} disabled={disabled} activeOpacity={0.85}>
            <Ionicons name="close" size={18} color={colors.mutedText} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function NumberStepper({ value, onChange, disabled }: any) {
  const current = Math.max(0, Number(value) || 0);
  const setNext = (next: number) => onChange(String(Math.max(0, next)));
  return (
    <View style={[s.limitStepper, disabled && { opacity: 0.55 }]}>
      <TouchableOpacity style={s.limitBtn} onPress={() => setNext(current - 1)} disabled={disabled} activeOpacity={0.85}>
        <Ionicons name="remove" size={20} color={colors.text} />
      </TouchableOpacity>
      <View style={s.limitValueBox}>
        <Text style={s.limitValue}>{current}</Text>
        <Text style={s.limitUnit}>days</Text>
      </View>
      <TouchableOpacity style={[s.limitBtn, s.limitBtnOn]} onPress={() => setNext(current + 1)} disabled={disabled} activeOpacity={0.85}>
        <Ionicons name="add" size={20} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  loadingBox: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 10 },
  note: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 18, marginBottom: 12 },
  chipsRow: { gap: 8, paddingVertical: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontWeight: '900', fontSize: 13 },
  chipTextActive: { color: '#fff' },
  periodChip: { width: 52, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  periodChipActive: { backgroundColor: colors.coral, borderColor: colors.coral },
  periodChipText: { color: colors.text, fontWeight: '900', fontSize: 13 },
  periodChipTextActive: { color: '#fff' },
  selectedBox: { marginTop: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,.07)' },
  toggleLabel: { color: colors.text, fontSize: 15, fontWeight: '900' },
  toggleSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 },
  switch: { minWidth: 78, alignItems: 'center', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.sageSoft },
  switchOn: { backgroundColor: colors.redSoft },
  switchText: { color: colors.sage, fontWeight: '900', fontSize: 12 },
  switchTextOn: { color: colors.red },
  inputLabel: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 8, marginTop: 12 },
  input: { height: 54, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, color: colors.text, fontWeight: '900', fontSize: 15 },
  dateField: { marginTop: 2 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateBtn: { flex: 1, minHeight: 54, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 9 },
  dateText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  clearDateBtn: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  limitStepper: { minHeight: 58, borderRadius: 19, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  limitBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  limitBtnOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  limitValueBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  limitValue: { color: colors.text, fontSize: 20, fontWeight: '900', lineHeight: 24 },
  limitUnit: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 1 },
  saveBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  permissionNote: { color: colors.mutedText, textAlign: 'center', fontWeight: '800', fontSize: 12, marginTop: 10 },
});
