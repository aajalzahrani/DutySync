import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDoc, collection, getDoc, getDocs, query, Timestamp, where, doc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, formatHumanDate, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import { makeTimelineEvent } from './requestTimeline';
import { isDemoUser } from './demoData';
import { checkPersonnelFileRequestAllowed } from './personnelFileService';
import DutySyncAdBanner from './DutySyncAdBanner';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { dispatchDemoAction } from './demo/demoStore';

function daysBetween(start: Date, end: Date) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86400000) + 1);
}
function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}
function adjustVacationStartToSunday(date: Date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  return day <= 2 ? addDays(d, -day) : addDays(d, 7 - day);
}
function adjustVacationEndToThursday(date: Date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  return day <= 2 ? addDays(d, -(day + 3)) : addDays(d, 4 - day);
}
function endOfOperationalWeek(start: Date) {
  return addDays(adjustVacationStartToSunday(start), 4);
}
function sameDate(a: Date | null, b: Date | null) {
  if (!a || !b) return false;
  return isoDate(a) === isoDate(b);
}
function isCloseDateReached(value?: string | null) {
  if (!value) return false;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return today.getTime() >= d.getTime();
}

function isRequestTypeOpen(manualClosed: any, closeDate: any, legacyEnabled: boolean) {
  if (manualClosed === true) return false;
  if (isCloseDateReached(closeDate)) return false;
  return legacyEnabled !== false;
}

function requestLabel(type: string) { return type === 'days_off' ? 'Days OFF Request' : 'Vacation Request'; }

export default function NewRequestScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const requestType = route?.params?.requestType === 'days_off' ? 'days_off' : 'vacation';
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [requestedStartDate, setRequestedStartDate] = useState<Date | null>(null);
  const [requestedEndDate, setRequestedEndDate] = useState<Date | null>(null);
  const [showStart, setShowStart] = useState(false);
  const [showEnd, setShowEnd] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<any>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(true);
  const requestIsDirty = !!startDate || !!endDate || !!requestedStartDate || !!requestedEndDate || !!notes.trim();
  const { allowNextExit } = useUnsavedChangesGuard(navigation, requestIsDirty);

  useEffect(() => { loadPolicy(); }, []);

  async function loadPolicy() {
    try {
      setLoadingPolicy(true);
      if (isDemoUser(user)) {
        setPolicy(null);
        return;
      }
      const snap = await getDoc(doc(db, 'settings', 'requestPolicy'));
      setPolicy(snap.exists() ? snap.data() : null);
    } catch (error) {
      console.log('Policy load error:', error);
      setPolicy(null);
    } finally {
      setLoadingPolicy(false);
    }
  }

  const totalDays = useMemo(() => (startDate && endDate ? daysBetween(startDate, endDate) : 0), [startDate, endDate]);
  const periodInfo = useMemo(() => (startDate ? getPeriodForDate(startDate) : null), [startDate]);
  const activePeriodPolicy = useMemo(() => {
    if (!periodInfo) return null;
    const keys = [
      `P${periodInfo.period}_${periodInfo.year}`,
      `${periodInfo.year}_P${periodInfo.period}`,
      `period${periodInfo.period}_${periodInfo.year}`,
      `period${periodInfo.period}`,
      periodInfo.label,
    ];
    for (const key of keys) {
      const value = policy?.periods?.[key] || policy?.periodSettings?.[key];
      if (value) return value;
    }
    return null;
  }, [periodInfo, policy]);

  const enabled = useMemo(() => {
    if (!activePeriodPolicy) return true;
    return requestType === 'days_off'
      ? isRequestTypeOpen(
          activePeriodPolicy.daysOffManualClosed,
          activePeriodPolicy.daysOffCloseDate,
          activePeriodPolicy.daysOffRequestsEnabled !== false && activePeriodPolicy.daysOffEnabled !== false,
        )
      : isRequestTypeOpen(
          activePeriodPolicy.vacationManualClosed,
          activePeriodPolicy.vacationCloseDate,
          activePeriodPolicy.vacationRequestsEnabled !== false && activePeriodPolicy.vacationEnabled !== false,
        );
  }, [activePeriodPolicy, requestType]);
  const daysOffLimit = Number(activePeriodPolicy?.daysOffDurationLimit || activePeriodPolicy?.daysOffLimit || policy?.daysOffDurationLimit || policy?.daysOffLimit || 0);

  function applyStartDate(date: Date) {
    const requested = new Date(date);
    requested.setHours(12, 0, 0, 0);
    setRequestedStartDate(requested);

    const adjusted = requestType === 'vacation' ? adjustVacationStartToSunday(requested) : requested;
    setStartDate(adjusted);

    if (requestType === 'vacation') {
      setEndDate((prev) => {
        if (!prev || prev < adjusted) return endOfOperationalWeek(adjusted);
        return prev;
      });
    } else if (endDate && endDate < adjusted) {
      setEndDate(null);
    }
  }

  function applyEndDate(date: Date) {
    const requested = new Date(date);
    requested.setHours(12, 0, 0, 0);
    setRequestedEndDate(requested);

    const adjusted = requestType === 'vacation' ? adjustVacationEndToThursday(requested) : requested;
    if (requestType === 'vacation' && startDate && adjusted < startDate) {
      setEndDate(endOfOperationalWeek(startDate));
      return;
    }
    setEndDate(adjusted);
  }

  async function submit() {
    if (!startDate || !endDate) {
      Alert.alert('Missing dates', 'Please select From and To dates.');
      return;
    }
    if (endDate < startDate) {
      Alert.alert('Invalid dates', 'To date cannot be before From date.');
      return;
    }
    if (!enabled) {
      Alert.alert('Requests closed', `${requestLabel(requestType)} is currently closed for this period.`);
      return;
    }
    if (requestType === 'days_off' && daysOffLimit > 0 && totalDays > daysOffLimit) {
      Alert.alert('Duration limit', `Days OFF requests are limited to ${daysOffLimit} day${daysOffLimit > 1 ? 's' : ''}.`);
      return;
    }
    if (isDemoUser(user)) {
      dispatchDemoAction({
        type: 'create_request',
        requestType: requestLabel(requestType),
        startDate: isoDate(startDate),
        endDate: isoDate(endDate),
        totalDays,
        notes: notes.trim(),
      });
      Alert.alert('Request submitted', requestType === 'days_off' ? 'Days OFF request was submitted to Operation.' : 'Vacation request was sent to Operation.', [
        {
          text: 'OK',
          onPress: () => {
            allowNextExit();
            goBackOrFallback(navigation, APP_HOME_FALLBACK);
          },
        },
      ]);
      return;
    }
    if (requestType === 'days_off') {
      const personnelAllowed = await checkPersonnelFileRequestAllowed(user, 'days_off');
      if (!personnelAllowed.allowed) {
        Alert.alert('Personnel File', personnelAllowed.message);
        return;
      }
    }

    try {
      setSaving(true);
      const now = Timestamp.now();
      const submittedBy = user?.fullName || user?.name || user?.employeeId || '';
      const ref = await addDoc(collection(db, 'requests'), {
        requestType: requestLabel(requestType),
        type: requestType === 'days_off' ? 'Days OFF Request' : 'Vacation Request',
        employeeId: user?.employeeId || '',
        employeeName: user?.fullName || user?.name || '',
        lineManagerId: String(user?.lineManagerId || ''),
        startDate: isoDate(startDate),
        endDate: isoDate(endDate),
        requestedStartDate: requestedStartDate ? isoDate(requestedStartDate) : isoDate(startDate),
        requestedEndDate: requestedEndDate ? isoDate(requestedEndDate) : isoDate(endDate),
        adjustedToOperationalWeek: requestType === 'vacation',
        from: isoDate(startDate),
        to: isoDate(endDate),
        totalDays,
        notes: notes.trim(),
        status: 'Pending',
        period: periodInfo?.period || null,
        periodYear: periodInfo?.year || null,
        periodLabel: periodInfo?.label || null,
        createdAt: now,
        updatedAt: now,
        timeline: [makeTimelineEvent('submitted', 'Submitted', submittedBy)],
      });

      // Vacation Request submission does not trigger push or alert notification.
      // Operation will see it in the Requests list.

      Alert.alert('Request submitted', requestType === 'days_off' ? 'Days OFF request was submitted to Operation.' : 'Vacation request was sent to Operation.', [
        { text: 'OK', onPress: () => {
          allowNextExit();
          goBackOrFallback(navigation, APP_HOME_FALLBACK);
        } },
      ]);
    } catch (error) {
      console.log('Submit request error:', error);
      Alert.alert('Error', 'Could not submit request.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={ui.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.topRow}>
            <TouchableOpacity
              style={s.backBtn}
              onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            ><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
            <View style={{ flex: 1 }}><AppHeader title={requestLabel(requestType)} subtitle="" user={user} /></View>
          </View>

          <PremiumCard>
            <Text style={s.sectionTitle}>{requestLabel(requestType)} Dates</Text>
            <TouchableOpacity style={s.dateBtn} onPress={() => setShowStart(true)}>
              <View><Text style={s.dateLabel}>From</Text><Text style={s.dateValue}>{startDate ? formatHumanDate(startDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Select start date'}</Text></View>
              <Ionicons name="calendar-outline" size={22} color={colors.coral} />
            </TouchableOpacity>
            <TouchableOpacity style={s.dateBtn} onPress={() => setShowEnd(true)}>
              <View><Text style={s.dateLabel}>To</Text><Text style={s.dateValue}>{endDate ? formatHumanDate(endDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Select end date'}</Text></View>
              <Ionicons name="calendar-outline" size={22} color={colors.coral} />
            </TouchableOpacity>
            {showStart && <DateTimePicker value={requestedStartDate || startDate || new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, d) => { if (Platform.OS !== 'ios') setShowStart(false); if (d) applyStartDate(d); }} />}
            {showEnd && <DateTimePicker value={requestedEndDate || endDate || startDate || new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, d) => { if (Platform.OS !== 'ios') setShowEnd(false); if (d) applyEndDate(d); }} />}
            <View style={s.summaryBox}>
              <FieldRow label="Period" value={periodInfo?.label || 'Select start date'} />
              <FieldRow label="Total Days" value={totalDays || 'Not set'} />
              {requestType === 'vacation' && requestedStartDate && startDate && !sameDate(requestedStartDate, startDate) && <FieldRow label="Requested From" value={formatHumanDate(requestedStartDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} />}
              {requestType === 'vacation' && requestedEndDate && endDate && !sameDate(requestedEndDate, endDate) && <FieldRow label="Requested To" value={formatHumanDate(requestedEndDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} />}
              {requestType === 'vacation' && <FieldRow label="Operational Week" value="Vacation requests are adjusted to Sunday - Thursday" />}
              {requestType === 'days_off' && <FieldRow label="Days OFF Limit" value={daysOffLimit ? `${daysOffLimit} days` : 'Not configured'} />}
              <FieldRow label="Status" value={enabled ? 'Open for this period' : 'Closed for this period'} />
            </View>
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>Reason / Notes</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Add a short reason or note"
              placeholderTextColor={colors.mutedText}
              style={s.notesInput}
              multiline
              textAlignVertical="top"
              returnKeyType="done"
            />
          </PremiumCard>

          <TouchableOpacity style={[s.submitBtn, (saving || loadingPolicy) && { opacity: 0.65 }]} onPress={submit} disabled={saving || loadingPolicy}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Submit Request</Text>}
          </TouchableOpacity>

          <DutySyncAdBanner placement="requestForm" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  noteTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  noteText: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 12 },
  dateBtn: { minHeight: 64, borderRadius: 20, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  dateLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  dateValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  summaryBox: { marginTop: 8 },
  notesInput: { minHeight: 120, borderRadius: 20, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, color: colors.text, fontWeight: '800' },
  submitBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
