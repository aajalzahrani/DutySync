import React, { useMemo, useState } from 'react';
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
import DateTimePicker from '@react-native-community/datetimepicker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, PremiumCard, FieldRow, formatHumanDate, ui } from './DutySyncUI';
import { useEmployees } from './useEmployees';
import EmployeeSearchPicker from './components/EmployeeSearchPicker';
import type { Employee } from './useEmployees';

type ShiftType = 'Day' | 'Night';

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function SwapRequestScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const { employees } = useEmployees(true);

  const [colleague, setColleague] = useState<Employee | null>(null);
  const [yourShiftDate, setYourShiftDate] = useState(new Date());
  const [colleagueShiftDate, setColleagueShiftDate] = useState(new Date());
  const [yourShiftType, setYourShiftType] = useState<ShiftType>('Day');
  const [colleagueShiftType, setColleagueShiftType] = useState<ShiftType>('Day');
  const [showYourPicker, setShowYourPicker] = useState(false);
  const [showColPicker, setShowColPicker] = useState(false);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  const yourDateTxt = useMemo(() => formatDate(yourShiftDate), [yourShiftDate]);
  const colDateTxt = useMemo(() => formatDate(colleagueShiftDate), [colleagueShiftDate]);

  async function notifyUser(userId: string, title: string, message: string, relatedId: string, status: string) {
    await addDoc(collection(db, 'notifications'), {
      userId,
      type: 'swap',
      relatedId,
      title,
      message,
      status,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  }

  async function handleSubmit() {
    if (!user?.employeeId) {
      Alert.alert('Missing user', 'User information is missing.');
      return;
    }
    if (!colleague) {
      Alert.alert('Select employee', 'Please select the employee you want to swap with.');
      return;
    }

    setLoading(true);
    try {
      const docRef = await addDoc(collection(db, 'swaps'), {
        requestType: 'Shift Swap Request',
        fromUserId: user.employeeId,
        fromUserName: user.fullName || user.name || '',
        toUserId: colleague.employeeId,
        toUserName: colleague.fullName,
        yourShiftDate: yourDateTxt,
        yourShiftType,
        colleagueShiftDate: colDateTxt,
        colleagueShiftType,
        note: note.trim(),
        status: 'pending_b',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        respondedByBAt: null,
        operationDecisionAt: null,
      });

      await notifyUser(
        colleague.employeeId,
        'New Shift Swap Request',
        `${user.fullName || 'A colleague'} wants to swap ${yourShiftType} on ${yourDateTxt} with your ${colleagueShiftType} on ${colDateTxt}.`,
        docRef.id,
        'pending_b'
      );

      await notifyUser(
        user.employeeId,
        'Shift Swap Request Sent',
        `Your request was sent to ${colleague.fullName}.`,
        docRef.id,
        'pending_b'
      );

      Alert.alert('Request sent', 'The employee will be notified first. If accepted, the request will go to Operation.', [
        { text: 'OK', onPress: () => navigation?.goBack?.() },
      ]);
    } catch (error) {
      console.log('Submit swap error:', error);
      Alert.alert('Error', 'Could not submit the shift swap request.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 54 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.topRow}>
            <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.85}>
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <AppHeader title="Shift Swap" subtitle="" user={user} />
            </View>
          </View>

          <PremiumCard style={s.infoCard}>
            <Text style={s.infoTitle}>Workflow</Text>
            <Text style={s.infoText}>The request goes to the selected employee first. Operation is notified only if the employee accepts.</Text>
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>Swap With</Text>
            <EmployeeSearchPicker
              employees={employees}
              selected={colleague}
              onSelect={setColleague}
              excludeId={user?.employeeId}
              placeholder="Search by employee name"
            />
            {!!colleague && (
              <View style={s.selectedBox}>
                <Ionicons name="checkmark-circle" size={19} color={colors.sage} />
                <Text style={s.selectedText}>{colleague.fullName}  {colleague.employeeId}</Text>
              </View>
            )}
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>My Shift</Text>
            <DateField label="Date" date={yourShiftDate} onPress={() => setShowYourPicker(true)} />
            {showYourPicker && (
              <DateTimePicker
                value={yourShiftDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                onChange={(_, d) => {
                  if (Platform.OS !== 'ios') setShowYourPicker(false);
                  if (d) setYourShiftDate(d);
                }}
              />
            )}
            {Platform.OS === 'ios' && showYourPicker && <DoneButton onPress={() => setShowYourPicker(false)} />}
            <ShiftToggle value={yourShiftType} onChange={setYourShiftType} />
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>Selected Employee Shift</Text>
            <DateField label="Date" date={colleagueShiftDate} onPress={() => setShowColPicker(true)} />
            {showColPicker && (
              <DateTimePicker
                value={colleagueShiftDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                onChange={(_, d) => {
                  if (Platform.OS !== 'ios') setShowColPicker(false);
                  if (d) setColleagueShiftDate(d);
                }}
              />
            )}
            {Platform.OS === 'ios' && showColPicker && <DoneButton onPress={() => setShowColPicker(false)} />}
            <ShiftToggle value={colleagueShiftType} onChange={setColleagueShiftType} />
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>Notes / Reason</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add notes if needed"
              placeholderTextColor={colors.mutedText}
              multiline
              textAlignVertical="top"
              style={s.notesInput}
            />
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>Summary</Text>
            <FieldRow label="My Shift" value={`${yourShiftType}  ${formatHumanDate(yourDateTxt)}`} />
            <FieldRow label="Their Shift" value={`${colleagueShiftType}  ${formatHumanDate(colDateTxt)}`} />
            <FieldRow label="Next Step" value="Employee response" />
          </PremiumCard>

          <TouchableOpacity style={[s.submitBtn, loading && { opacity: 0.65 }]} onPress={handleSubmit} disabled={loading} activeOpacity={0.85}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Submit Shift Swap</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function DateField({ label, date, onPress }: { label: string; date: Date; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.dateBtn} onPress={onPress} activeOpacity={0.85}>
      <View>
        <Text style={s.dateLabel}>{label}</Text>
        <Text style={s.dateValue}>{formatHumanDate(formatDate(date), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
      </View>
      <Ionicons name="calendar-outline" size={22} color={colors.coral} />
    </TouchableOpacity>
  );
}

function ShiftToggle({ value, onChange }: { value: ShiftType; onChange: (v: ShiftType) => void }) {
  return (
    <View style={s.toggleRow}>
      {(['Day', 'Night'] as ShiftType[]).map((type) => (
        <TouchableOpacity key={type} style={[s.toggleBtn, value === type && s.toggleOn]} onPress={() => onChange(type)} activeOpacity={0.85}>
          <Ionicons name={type === 'Day' ? 'sunny-outline' : 'moon-outline'} size={17} color={value === type ? '#fff' : colors.mutedText} />
          <Text style={[s.toggleText, value === type && s.toggleTextOn]}>{type} Shift</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function DoneButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity style={s.doneBtn} onPress={onPress}>
      <Text style={s.doneText}>Done</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  infoCard: { backgroundColor: colors.navy },
  infoTitle: { color: '#fff', fontSize: 17, fontWeight: '900' },
  infoText: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 7 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 12 },
  selectedBox: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.sageSoft, borderRadius: 16, padding: 12 },
  selectedText: { color: colors.sage, fontSize: 13, fontWeight: '900', flex: 1 },
  dateBtn: { minHeight: 64, borderRadius: 20, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  dateLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  dateValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  doneBtn: { alignSelf: 'flex-end', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.coralSoft, marginBottom: 10 },
  doneText: { color: colors.coral, fontWeight: '900' },
  toggleRow: { flexDirection: 'row', gap: 10 },
  toggleBtn: { flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  toggleOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  toggleText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  toggleTextOn: { color: '#fff' },
  notesInput: { minHeight: 118, borderRadius: 20, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, color: colors.text, fontWeight: '800' },
  submitBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
