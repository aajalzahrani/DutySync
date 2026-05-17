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
import { Ionicons } from '@expo/vector-icons';
import { addDoc, collection, getDoc, getDocs, query, Timestamp, where, doc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, formatHumanDate, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';

function daysBetween(start: Date, end: Date) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86400000) + 1);
}
function isoDate(d: Date) { return d.toISOString().slice(0, 10); }
function requestLabel(type: string) { return type === 'days_off' ? 'Days OFF Request' : 'Vacation Request'; }

export default function NewRequestScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const requestType = route?.params?.requestType === 'days_off' ? 'days_off' : 'vacation';
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [showStart, setShowStart] = useState(false);
  const [showEnd, setShowEnd] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<any>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(true);

  useEffect(() => { loadPolicy(); }, []);

  async function loadPolicy() {
    try {
      setLoadingPolicy(true);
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
  const enabled = useMemo(() => {
    if (!periodInfo) return true;
    const key = `P${periodInfo.period}_${periodInfo.year}`;
    const periodPolicy = policy?.periods?.[key] || policy?.periods?.[`period${periodInfo.period}`] || null;
    if (!periodPolicy) return true;
    return requestType === 'days_off'
      ? periodPolicy.daysOffRequestsEnabled !== false
      : periodPolicy.vacationRequestsEnabled !== false;
  }, [periodInfo, policy, requestType]);
  const daysOffLimit = Number(policy?.daysOffDurationLimit || policy?.daysOffLimit || 0);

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

    try {
      setSaving(true);
      const ref = await addDoc(collection(db, 'requests'), {
        requestType: requestLabel(requestType),
        type: requestType === 'days_off' ? 'Days OFF Request' : 'Vacation Request',
        employeeId: user?.employeeId || '',
        employeeName: user?.fullName || user?.name || '',
        lineManagerId: user?.lineManagerId || '',
        startDate: isoDate(startDate),
        endDate: isoDate(endDate),
        from: isoDate(startDate),
        to: isoDate(endDate),
        totalDays,
        notes: notes.trim(),
        status: 'Pending',
        period: periodInfo?.period || null,
        periodYear: periodInfo?.year || null,
        periodLabel: periodInfo?.label || null,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      // Vacation Request submission does not trigger push or alert notification.
      // Operation will see it in the Requests list.

      Alert.alert('Request submitted', requestType === 'days_off' ? 'Days OFF request was submitted to Operation.' : 'Vacation request was sent to Operation.', [
        { text: 'OK', onPress: () => navigation.goBack() },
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
            <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
            <View style={{ flex: 1 }}><AppHeader title={requestLabel(requestType)} subtitle="" user={user} /></View>
          </View>

          <PremiumCard>
            <Text style={s.sectionTitle}>Vacation Request Dates</Text>
            <TouchableOpacity style={s.dateBtn} onPress={() => setShowStart(true)}>
              <View><Text style={s.dateLabel}>From</Text><Text style={s.dateValue}>{startDate ? formatHumanDate(startDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Select start date'}</Text></View>
              <Ionicons name="calendar-outline" size={22} color={colors.coral} />
            </TouchableOpacity>
            <TouchableOpacity style={s.dateBtn} onPress={() => setShowEnd(true)}>
              <View><Text style={s.dateLabel}>To</Text><Text style={s.dateValue}>{endDate ? formatHumanDate(endDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Select end date'}</Text></View>
              <Ionicons name="calendar-outline" size={22} color={colors.coral} />
            </TouchableOpacity>
            {showStart && <DateTimePicker value={startDate || new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, d) => { if (Platform.OS !== 'ios') setShowStart(false); if (d) { setStartDate(d); if (endDate && endDate < d) setEndDate(null); } }} />}
            {showEnd && <DateTimePicker value={endDate || startDate || new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, d) => { if (Platform.OS !== 'ios') setShowEnd(false); if (d) setEndDate(d); }} />}
            <View style={s.summaryBox}>
              <FieldRow label="Period" value={periodInfo?.label || 'Select start date'} />
              <FieldRow label="Total Days" value={totalDays || 'Not set'} />
              {requestType === 'days_off' && <FieldRow label="Days OFF Limit" value={daysOffLimit ? `${daysOffLimit} days` : 'Not configured'} />}
              <FieldRow label="Status" value={enabled ? 'Open for this period' : 'Closed for this period'} />
            </View>
          </PremiumCard>

          

          <TouchableOpacity style={[s.submitBtn, (saving || loadingPolicy) && { opacity: 0.65 }]} onPress={submit} disabled={saving || loadingPolicy}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Submit Request</Text>}
          </TouchableOpacity>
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
