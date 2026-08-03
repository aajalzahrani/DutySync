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
import Ionicons from '@expo/vector-icons/Ionicons';
import { addDoc, collection, getDocs, limit, query, serverTimestamp, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors, shadow } from './theme';
import { AppHeader, PremiumCard, FieldRow, formatHumanDate, ui } from './DutySyncUI';
import { useEmployees } from './useEmployees';
import EmployeeSearchPicker from './components/EmployeeSearchPicker';
import type { Employee } from './useEmployees';
import { SwapCandidate, useSwapSuggestions } from './useSwapSuggestions';
import { makeTimelineEvent } from './requestTimeline';
import { normalizeEmployeeId } from './useRoster';
import { getDemoEmployees, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { checkPersonnelFileRequestAllowed } from './personnelFileService';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { buildClientNotificationDocument } from './notifications/notificationDocument';

type ShiftType = 'Day' | 'Night';
type SwapMode = 'manual' | 'smart';
const SUPERVISOR_SHIFT_CODES = new Set(['NS', 'PN', 'AN', 'DS', 'AD', 'PD']);

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function SwapRequestScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const demo = isDemoUser(user);
  const demoEmployees = useMemo(() => demo ? getDemoEmployees() as Employee[] : undefined, [demo]);
  const { employees } = useEmployees(true, demoEmployees);

  const [colleague, setColleague] = useState<Employee | null>(null);
  const [yourShiftDate, setYourShiftDate] = useState(new Date());
  const [colleagueShiftDate, setColleagueShiftDate] = useState(new Date());
  const [yourShiftType, setYourShiftType] = useState<ShiftType>('Day');
  const [colleagueShiftType, setColleagueShiftType] = useState<ShiftType>('Day');
  const [mode, setMode] = useState<SwapMode>('smart');
  const [showYourPicker, setShowYourPicker] = useState(false);
  const [showColPicker, setShowColPicker] = useState(false);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [initialDates] = useState(() => {
    const today = formatDate(new Date());
    return { your: today, colleague: today };
  });

  const yourDateTxt = useMemo(() => formatDate(yourShiftDate), [yourShiftDate]);
  const colDateTxt = useMemo(() => formatDate(colleagueShiftDate), [colleagueShiftDate]);
  const swapIsDirty = !!colleague
    || mode !== 'smart'
    || yourDateTxt !== initialDates.your
    || colDateTxt !== initialDates.colleague
    || yourShiftType !== 'Day'
    || colleagueShiftType !== 'Day'
    || !!note.trim();
  const { allowNextExit } = useUnsavedChangesGuard(navigation, swapIsDirty);
  const { candidates, loading: loadingSuggestions, fromCache: suggestionsFromCache } = useSwapSuggestions(colDateTxt, colleagueShiftType, user?.employeeId || '', yourDateTxt);

  function openSmartMode() {
    setMode('smart');
    setColleague(null);
    setColleagueShiftType(yourShiftType);
  }

  function updateYourShiftType(nextType: ShiftType) {
    setYourShiftType(nextType);
    if (mode === 'smart') setColleagueShiftType(nextType);
  }

  function applySuggestion(candidate: SwapCandidate) {
    const fullName = candidate.employeeName || candidate.fullName || candidate.employeeId;
    setColleague({
      id: candidate.employeeId,
      employeeId: candidate.employeeId,
      fullName,
      employeeName: fullName,
      role: 'employee' as any,
      isActive: true,
    });
    setColleagueShiftType(candidate.shift === 'night' ? 'Night' : 'Day');
    setMode('smart');
  }

  async function notifyUser(userId: string, title: string, message: string, relatedId: string, status: string) {
    await addDoc(collection(db, 'notifications'), buildClientNotificationDocument({
      recipientEmployeeId: userId,
      type: 'swap',
      swapId: relatedId,
      title,
      body: message,
      status,
      createdAt: serverTimestamp(),
    }));
  }

  function isSupervisorShiftCode(value: any) {
    return SUPERVISOR_SHIFT_CODES.has(String(value || '').replace(/\s+/g, '').trim().toUpperCase());
  }

  async function loadEmployeeScheduleSnapshot(employeeId: string, date: string) {
    const normalized = normalizeEmployeeId(employeeId);
    if (!normalized) return { codeOnDate: '', hasSupervisorShift: false };

    const snap = await getDocs(query(collection(db, 'employeeRosters'), where('employeeIdNormalized', '==', normalized), limit(10)));
    let codeOnDate = '';
    let hasSupervisorShift = false;

    snap.docs.forEach((docSnap) => {
      const data: any = docSnap.data() || {};
      const shifts = data.shifts || {};
      Object.values(shifts).forEach((shift: any) => {
        if (isSupervisorShiftCode(shift?.codeKey || shift?.code)) hasSupervisorShift = true;
      });
      const dayShift = shifts[date];
      if (dayShift?.code || dayShift?.codeKey) codeOnDate = String(dayShift.codeKey || dayShift.code || '');
    });

    return { codeOnDate, hasSupervisorShift };
  }

  async function supervisorSwapAllowed() {
    if (!colleague?.employeeId) return true;

    const [mine, theirs] = await Promise.all([
      loadEmployeeScheduleSnapshot(user.employeeId, yourDateTxt),
      loadEmployeeScheduleSnapshot(colleague.employeeId, colDateTxt),
    ]);

    const myShiftIsSupervisor = isSupervisorShiftCode(mine.codeOnDate);
    const theirShiftIsSupervisor = isSupervisorShiftCode(theirs.codeOnDate);

    if (myShiftIsSupervisor && !theirs.hasSupervisorShift) {
      Alert.alert('Supervisor swap only', 'This supervisor shift can only be swapped with an employee who has worked a supervisor shift in the current schedule.');
      return false;
    }

    if (theirShiftIsSupervisor && !mine.hasSupervisorShift) {
      Alert.alert('Supervisor swap only', 'You can receive a supervisor shift only if you have worked a supervisor shift in the current schedule.');
      return false;
    }

    return true;
  }

  async function handleSubmit() {
    if (!user?.employeeId) {
      Alert.alert('Missing user', 'User information is missing.');
      return;
    }
    if (!colleague) {
      Alert.alert(mode === 'smart' ? 'Select a match' : 'Select employee', mode === 'smart' ? 'Please select one of the smart suggestions first.' : 'Please select the employee you want to swap with.');
      return;
    }
    if (demo) {
      dispatchDemoAction({
        type: 'create_swap',
        toUserId: colleague.employeeId,
        toUserName: colleague.fullName,
        yourShiftDate: yourDateTxt,
        yourShiftType,
        colleagueShiftDate: colDateTxt,
        colleagueShiftType,
        note: note.trim(),
      });
      Alert.alert('Request sent', 'The employee will be notified first. You can track this request from Shift Swap Inbox.', [
        {
          text: 'Open Inbox',
          onPress: () => {
            allowNextExit();
            navigation?.replace?.('SwapInbox', { user });
          },
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const requesterPersonnelAllowed = await checkPersonnelFileRequestAllowed(user, 'swap');
      if (!requesterPersonnelAllowed.allowed) {
        Alert.alert('Personnel File', 'This swap request cannot be submitted because one of the involved employees has expired Personnel File requirements.');
        return;
      }

      const colleaguePersonnelAllowed = await checkPersonnelFileRequestAllowed({
        ...colleague,
        id: colleague.employeeId,
        employeeId: colleague.employeeId,
        employeeIdNormalized: colleague.employeeId,
      }, 'swap');
      if (!colleaguePersonnelAllowed.allowed) {
        Alert.alert('Personnel File', 'This swap request cannot be submitted because one of the involved employees has expired Personnel File requirements.');
        return;
      }

      const allowed = await supervisorSwapAllowed();
      if (!allowed) return;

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
        timeline: [makeTimelineEvent('submitted', 'Submitted', user.fullName || user.employeeId || '')],
      });

      await notifyUser(
        colleague.employeeId,
        'New Shift Swap Request',
        `${user.fullName || 'A colleague'} wants to swap ${yourShiftType} on ${yourDateTxt} with your ${colleagueShiftType} on ${colDateTxt}.`,
        docRef.id,
        'pending_b'
      );

      Alert.alert('Request sent', 'The employee will be notified first. You can track this request from Shift Swap Inbox.', [
        { text: 'Open Inbox', onPress: () => {
          allowNextExit();
          navigation?.replace?.('SwapInbox', { user, swapId: docRef.id });
        } },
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
            <TouchableOpacity
              style={s.backBtn}
              onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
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

          <View style={s.modeTabs}>
            <ModeTab label="Manual" icon="person-outline" active={mode === 'manual'} onPress={() => setMode('manual')} />
            <ModeTab label="Smart Shifter" icon="sparkles-outline" active={mode === 'smart'} onPress={openSmartMode} />
          </View>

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
            <ShiftToggle value={yourShiftType} onChange={updateYourShiftType} />
          </PremiumCard>

          <PremiumCard>
            <Text style={s.sectionTitle}>{mode === 'manual' ? 'Selected Employee Shift' : 'Target Shift'}</Text>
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

          {mode === 'manual' ? (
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
          ) : (
            <PremiumCard>
              <View style={s.suggestHead}>
                <View style={{ flex: 1 }}>
                  <Text style={s.sectionTitleNoMargin}>Smart Shifter</Text>
                  <Text style={s.suggestSub}>{suggestionsFromCache ? 'Saved suggestions while updating' : ''}</Text>
                </View>
                {loadingSuggestions && <ActivityIndicator color={colors.coral} size="small" />}
              </View>
              {candidates.length ? (
                <View style={s.smartList}>
                  {candidates.map((candidate) => {
                    const selected = colleague?.employeeId === candidate.employeeId;
                    return (
                      <TouchableOpacity
                        key={`${candidate.employeeId}_${candidate.date}_${candidate.shiftCode}`}
                        style={[s.smartCard, selected && s.smartCardOn]}
                        onPress={() => applySuggestion(candidate)}
                        activeOpacity={0.85}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.suggestName}>{candidate.employeeName || candidate.employeeId}</Text>
                          <Text style={s.suggestMeta}>{candidate.employeeId}</Text>
                        </View>
                        <View style={s.smartShiftPill}>
                          <Text style={s.suggestShift}>{candidate.shiftCode || candidate.shiftLabel || colleagueShiftType}</Text>
                        </View>
                        {selected && <Ionicons name="checkmark-circle" size={20} color={colors.sage} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : (
                <View style={s.noSuggestBox}>
                  <Ionicons name="information-circle-outline" size={18} color={colors.mutedText} />
                  <Text style={s.noSuggestText}>No smart matches for this date and shift yet.</Text>
                </View>
              )}
            </PremiumCard>
          )}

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
            <FieldRow label="Swap With" value={colleague?.fullName || (mode === 'smart' ? 'Select a smart match' : 'Not selected')} />
            <FieldRow label="Next Step" value="Employee response" />
          </PremiumCard>

          <TouchableOpacity style={[s.submitBtn, loading && { opacity: 0.65 }]} onPress={handleSubmit} disabled={loading} activeOpacity={0.85}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Submit Shift Swap</Text>}
          </TouchableOpacity>

          <DutySyncAdBanner placement="default" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ModeTab({ label, icon, active, onPress }: { label: string; icon: any; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.modeTab, active && s.modeTabOn]} onPress={onPress} activeOpacity={0.86}>
      <Ionicons name={icon} size={17} color={active ? '#fff' : colors.mutedText} />
      <Text style={[s.modeText, active && s.modeTextOn]}>{label}</Text>
    </TouchableOpacity>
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
  sectionTitleNoMargin: { color: colors.text, fontSize: 17, fontWeight: '900' },
  modeTabs: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  modeTab: { flex: 1, minHeight: 48, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, ...shadow.soft },
  modeTabOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  modeText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  modeTextOn: { color: '#fff' },
  suggestHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  suggestSub: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  suggestList: { gap: 10, paddingRight: 4 },
  suggestCard: { width: 138, minHeight: 92, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, justifyContent: 'space-between' },
  smartList: { gap: 9 },
  smartCard: { minHeight: 64, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  smartCardOn: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
  smartShiftPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  suggestName: { color: colors.text, fontSize: 13, fontWeight: '900', lineHeight: 18, flexWrap: 'wrap' },
  suggestMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  suggestShift: { color: colors.purple, fontSize: 12, fontWeight: '900', marginTop: 8 },
  noSuggestBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.cream2, borderRadius: 16, padding: 12 },
  noSuggestText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', flex: 1 },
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
