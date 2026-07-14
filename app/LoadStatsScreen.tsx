import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import { getOperationalShiftSlots } from './shiftTiming';
import {
  CC_AREA_ORDER,
  DEFAULT_IDEAL_HOURS,
  GC_AREA_ORDER,
  defaultCoverageSettings,
  normalizeCoverageSettings,
} from './coverageSettings';

const ACTIVE_SHIFT_SWITCH_HOUR = 19;
const ER_LOAD_AREAS = ['ER'];
const CC_LOAD_AREAS = CC_AREA_ORDER;
const GC_LOAD_AREAS = GC_AREA_ORDER;
const CLINIC_LOAD_AREAS = ['PFT', 'BRONCH', 'PR'];

type LoadGroup = 'cc' | 'gc' | 'er' | 'clinics';
type ShiftCode = 'DAY' | 'NIGHT';
type ShiftPeriod = 'this' | 'next';

export default function LoadStatsScreen({ route, navigation }: any) {
  const user = route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const canPickGroup = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const routeInitialGroup = normalizeLoadGroup(route?.params?.group || route?.params?.initialGroup);
  const routeInitialDate = normalizeLoadDate(route?.params?.date);
  const routeInitialShift = normalizeLoadShift(route?.params?.shift);
  const routeDisplayLabel = String(route?.params?.displayLabel || '').trim();
  const allowedGroup = routeInitialGroup || inferUserLoadGroup(user);
  const [group, setGroup] = useState<LoadGroup>(canPickGroup ? (routeInitialGroup || 'cc') : allowedGroup);
  const [period, setPeriod] = useState<ShiftPeriod>('this');
  const [shiftOverride, setShiftOverride] = useState<ShiftCode | null>(null);
  const [routeContextActive, setRouteContextActive] = useState(!!routeInitialDate && !!routeInitialShift);
  const [clockAnchor, setClockAnchor] = useState(() => new Date());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState<Record<string, string>>({});
  const [ideals, setIdeals] = useState<{
    cc: Record<string, number>;
    gc: Record<string, number>;
    er: Record<string, number>;
    clinics: Record<string, number>;
  }>({ cc: {}, gc: {}, er: {}, clinics: {} });
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('');

  const shiftInfo = useMemo(
    () => routeContextActive && routeInitialDate && routeInitialShift
      ? { date: routeInitialDate, shift: routeInitialShift }
      : group === 'clinics'
        ? getClinicShiftInfo(period, clockAnchor)
        : getShiftInfo(period, shiftOverride, clockAnchor),
    [clockAnchor, group, period, routeContextActive, routeInitialDate, routeInitialShift, shiftOverride],
  );
  const areas = group === 'cc' ? CC_LOAD_AREAS : group === 'gc' ? GC_LOAD_AREAS : group === 'clinics' ? CLINIC_LOAD_AREAS : ER_LOAD_AREAS;

  useEffect(() => {
    setHours(Object.fromEntries(areas.map((area) => [area, ''])));
  }, [group]);

  useEffect(() => {
    loadForSelection();
  }, [group, shiftInfo.date, shiftInfo.shift]);

  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => {
      if (!routeContextActive) setClockAnchor(new Date());
    });
    return unsubscribe;
  }, [navigation, routeContextActive]);

  function selectPeriod(nextPeriod: ShiftPeriod) {
    setClockAnchor(new Date());
    setRouteContextActive(false);
    setPeriod(nextPeriod);
    setShiftOverride(null);
  }

  function selectShift(nextShift: ShiftCode) {
    setClockAnchor(new Date());
    setRouteContextActive(false);
    setShiftOverride(nextShift);
  }

  async function loadForSelection() {
    try {
      setLoading(true);
      const [coverageSnap, statsSnap] = await Promise.all([
        getDoc(doc(db, 'settings', 'coverage')),
        getDoc(doc(db, 'loadStatsShifts', loadStatsDocId(shiftInfo.date, shiftInfo.shift, group))),
      ]);

      const nextIdeals = normalizeIdealData(coverageSnap.exists() ? coverageSnap.data() : null);
      setIdeals(nextIdeals);

      const nextHours = Object.fromEntries(areas.map((area) => [area, '']));
      if (statsSnap.exists()) {
        const data: any = statsSnap.data();
        const sourceAreas = data?.areas || {};
        areas.forEach((area) => {
          const raw = group === 'clinics'
            ? sourceAreas?.[area]?.patientCount ?? ''
            : sourceAreas?.[area]?.hours ?? sourceAreas?.[area]?.actualHours ?? '';
          nextHours[area] = raw === '' || raw === null || raw === undefined ? '' : String(raw);
        });
        setLastUpdatedLabel(formatUpdatedLine(data?.updatedAt, data?.updatedByName || data?.updatedBy));
      } else {
        setLastUpdatedLabel('No shift stats submitted yet.');
      }
      setHours(nextHours);
    } catch (error) {
      console.log('Load stats load error:', error);
      Alert.alert('Error', 'Could not load shift stats.');
    } finally {
      setLoading(false);
    }
  }

  function updateHour(area: string, value: string) {
    const clean = value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
    setHours((prev) => ({ ...prev, [area]: clean }));
  }

  function calculateRequired(area: string) {
    if (group === 'clinics') return 0;
    const actual = Number(hours[area] || 0);
    const ideal = Number(ideals[group]?.[area] || 0);
    if (!Number.isFinite(actual) || !Number.isFinite(ideal) || ideal <= 0) return 0;
    return actual / ideal;
  }

  async function save() {
    const rows = areas.map((area) => {
      const actual = Number(hours[area] || 0);
      const ideal = Number(ideals[group]?.[area] || 0);
      return { area, actual, ideal, required: group === 'clinics' ? 0 : ideal > 0 ? actual / ideal : 0 };
    });

    if (rows.some((row) => !Number.isFinite(row.actual) || row.actual < 0)) {
      Alert.alert('Invalid value', group === 'clinics' ? 'Staffing needs must be valid numbers.' : 'Working hours must be valid numbers.');
      return;
    }

    try {
      setSaving(true);
      await setDoc(doc(db, 'loadStatsShifts', loadStatsDocId(shiftInfo.date, shiftInfo.shift, group)), {
        date: shiftInfo.date,
        shift: shiftInfo.shift,
        group,
        areas: Object.fromEntries(rows.map((row) => [
          row.area,
          group === 'clinics'
            ? { patientCount: row.actual }
            : { hours: row.actual, requiredStaff: row.required },
        ])),
        totalHours: group === 'clinics' ? 0 : rows.reduce((sum, row) => sum + row.actual, 0),
        totalRequiredStaff: group === 'clinics' ? 0 : rows.reduce((sum, row) => sum + row.required, 0),
        totalPatients: group === 'clinics' ? rows.reduce((sum, row) => sum + row.actual, 0) : 0,
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
        updatedByName: user?.fullName || user?.name || '',
      }, { merge: true });
      Alert.alert('Saved', group === 'clinics' ? 'Clinic staffing needs saved.' : 'Shift load stats saved.');
      await loadForSelection();
    } catch (error) {
      console.log('Load stats save error:', error);
      Alert.alert('Error', 'Could not save shift stats.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <AppHeader
          title={`Load Stats · ${group.toUpperCase()}`}
          subtitle={routeContextActive && routeDisplayLabel ? routeDisplayLabel : group === 'clinics' ? 'Enter clinic staffing needs' : 'Enter shift working hours'}
          user={user}
        />

        <PremiumCard style={s.card}>
          <Text style={s.sectionTitle}>{group === 'clinics' ? 'Clinic Period' : 'Shift Period'}</Text>
          <View style={s.chipRow}>
            <ChoiceChip label="This Shift" active={period === 'this' && !routeContextActive} onPress={() => selectPeriod('this')} />
            <ChoiceChip label="Next Shift" active={period === 'next' && !routeContextActive} onPress={() => selectPeriod('next')} />
          </View>
          {group !== 'clinics' && (
            <>
              <Text style={s.sectionTitle}>Shift</Text>
              <View style={s.chipRow}>
                <ChoiceChip label="Day" active={shiftInfo.shift === 'DAY'} onPress={() => selectShift('DAY')} />
                <ChoiceChip label="Night" active={shiftInfo.shift === 'NIGHT'} onPress={() => selectShift('NIGHT')} />
              </View>
            </>
          )}
          <View style={s.shiftSummary}>
            <Ionicons name="calendar-outline" size={16} color={colors.coral} />
            <Text style={s.shiftSummaryText}>
              {formatShortDate(shiftInfo.date)} · {group === 'clinics' ? 'Clinic Period' : shiftInfo.shift === 'DAY' ? 'Day Shift' : 'Night Shift'}
            </Text>
          </View>
          {!!lastUpdatedLabel && <Text style={s.lastUpdated}>{lastUpdatedLabel}</Text>}
        </PremiumCard>

        {canPickGroup && (
          <PremiumCard style={s.card}>
            <Text style={s.sectionTitle}>Area</Text>
            <View style={s.chipRow}>
              <ChoiceChip label="CC" active={group === 'cc'} onPress={() => setGroup('cc')} />
              <ChoiceChip label="GC" active={group === 'gc'} onPress={() => setGroup('gc')} />
              <ChoiceChip label="ER" active={group === 'er'} onPress={() => setGroup('er')} />
              <ChoiceChip label="Clinics" active={group === 'clinics'} onPress={() => setGroup('clinics')} />
            </View>
          </PremiumCard>
        )}

        <PremiumCard style={s.card}>
          <Text style={s.sectionTitle}>{group === 'clinics' ? 'Clinic Staffing Needs' : 'Actual Working Hours'}</Text>
          {loading ? (
            <ActivityIndicator color={colors.coral} style={{ marginVertical: 24 }} />
          ) : (
            <View style={s.areaInputGrid}>
              {areas.map((area) => (
                <View key={area} style={s.inputTile}>
                  <Text style={s.areaName}>{group === 'clinics' ? clinicAreaLabel(area) : area}</Text>
                  <TextInput
                    value={hours[area] || ''}
                    onChangeText={(v) => updateHour(area, v)}
                    keyboardType="decimal-pad"
                    placeholder={group === 'clinics' ? 'Needed' : 'Hours'}
                    placeholderTextColor={colors.mutedText}
                    style={s.input}
                  />
                  <Text style={s.requiredText}>
                    {group === 'clinics'
                      ? `Needed: ${Number(hours[area] || 0).toFixed(0)}`
                      : `Required: ${calculateRequired(area).toFixed(2)} staff`}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </PremiumCard>

        <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving || loading} activeOpacity={0.88}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>{group === 'clinics' ? 'Save Clinic Needs' : 'Save Shift Stats'}</Text>}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function ChoiceChip({ label, active, onPress }: any) {
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.88}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function normalizeLoadGroup(value: any): LoadGroup | null {
  const text = String(value || '').toLowerCase();
  if (text === 'cc' || text === 'gc' || text === 'er' || text === 'clinics') return text;
  return null;
}

function normalizeLoadDate(value: any) {
  const text = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function normalizeLoadShift(value: any): ShiftCode | null {
  const text = String(value || '').trim().toUpperCase();
  return text === 'DAY' || text === 'NIGHT' ? text : null;
}

function inferUserLoadGroup(user: any): LoadGroup {
  const raw = [user?.loadStatsArea, user?.coverageArea, user?.area, user?.rosterType, user?.department, user?.unit, user?.roleScope]
    .map((v) => String(v || '').toLowerCase())
    .join(' ');
  if (/\ber\b|emergency/.test(raw)) return 'er';
  if (/\bgc\b|general/.test(raw)) return 'gc';
  return 'cc';
}

function getShiftInfo(period: ShiftPeriod, override: ShiftCode | null, now = new Date()) {
  const slots = getOperationalShiftSlots(now);
  const baseSlot = period === 'next' ? slots.next : slots.current;

  if (!override || override === baseSlot.shift) {
    return { date: baseSlot.date, shift: baseSlot.shift };
  }

  const visibleSlotMatch = [slots.current, slots.next].find((slot) => slot.shift === override);
  if (visibleSlotMatch) {
    return { date: visibleSlotMatch.date, shift: visibleSlotMatch.shift };
  }

  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (override === 'NIGHT' && now.getHours() < 7) {
    date.setDate(date.getDate() - 1);
  }
  if (override === 'DAY' && now.getHours() >= ACTIVE_SHIFT_SWITCH_HOUR) {
    date.setDate(date.getDate() + 1);
  }

  return { date: toIsoDate(date), shift: override };
}

function getClinicShiftInfo(period: ShiftPeriod, now = new Date()) {
  const today = now;
  const thisClinicDate = nextClinicBusinessDate(today);
  const nextClinicDate = nextClinicBusinessDate(addDays(thisClinicDate, 1));
  const target = period === 'next' ? nextClinicDate : thisClinicDate;
  return { date: toIsoDate(target), shift: 'CLINIC' };
}

function loadStatsDocId(date: string, shift: string, group: string) {
  return `${date}_${shift}_${group.toUpperCase()}`;
}

function normalizeIdealData(rawCoverageDoc: any) {
  const normalized = normalizeCoverageSettings(rawCoverageDoc, null);
  const fallback = defaultCoverageSettings();
  return {
    cc: Object.fromEntries(CC_LOAD_AREAS.map((area) => [area, Number(normalized.ccAreas?.[area]?.idealHours ?? fallback.ccAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    gc: Object.fromEntries(GC_LOAD_AREAS.map((area) => [area, Number(normalized.gcAreas?.[area]?.idealHours ?? fallback.gcAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    er: Object.fromEntries(ER_LOAD_AREAS.map((area) => [area, Number(normalized.erArea?.idealHours ?? fallback.erArea.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    clinics: Object.fromEntries(CLINIC_LOAD_AREAS.map((area) => [area, 0])),
  };
}

function clinicAreaLabel(area: string) {
  if (area === 'PFT') return 'PFT Clinics Needed';
  if (area === 'BRONCH') return 'Bronch Staff Needed';
  if (area === 'PR') return 'PR Staff Needed';
  return area;
}

function nextClinicBusinessDate(start: Date) {
  const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (date.getDay() === 5 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
  }
  return date;
}

function addDays(date: Date, amount: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + amount);
  return next;
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function toDate(value: any) {
  if (!value) return null;
  if (value?.toDate) return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatUpdatedLine(updatedAt: any, by: any) {
  const date = toDate(updatedAt);
  const time = date ? date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const name = String(by || '').trim();
  if (time && name) return `Last updated ${time} by ${name}`;
  if (time) return `Last updated ${time}`;
  return name ? `Last updated by ${name}` : '';
}

const s = StyleSheet.create({
  card: { marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 10 },
  chipRow: { flexDirection: 'row', gap: 10, marginBottom: 14, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  shiftSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  shiftSummaryText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  lastUpdated: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 8 },
  areaInputGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  inputTile: { width: '48%', borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, minHeight: 128 },
  areaName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  requiredText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  input: { width: '100%', minHeight: 44, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', paddingHorizontal: 10, marginTop: 8 },
  saveBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 24, ...shadow.soft },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
