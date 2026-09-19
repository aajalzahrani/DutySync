import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
import DateTimePicker from './components/SemanticDateTimePicker';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors, shadow } from './theme';
import { formatHumanDate, ui } from './DutySyncUI';
import { useEmployees } from './useEmployees';
import EmployeeSearchPicker from './components/EmployeeSearchPicker';
import type { Employee } from './useEmployees';
import { SwapCandidate, useSwapSuggestions } from './useSwapSuggestions';
import { normalizeEmployeeId } from './useRoster';
import { classifyScheduleCode } from './scheduleCodeContract';
import { getDemoEmployees, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { checkPersonnelFileRequestAllowed } from './personnelFileService';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { createSwapRequest } from './swapDecisionService';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';

type ShiftType = 'Day' | 'Night';
type SwapMode = 'manual' | 'smart';
type ScheduleSnapshot = {
  codeOnDate: string;
  shiftType: ShiftType | null;
  isWorking: boolean;
  hasSupervisorShift: boolean;
};

const SUPERVISOR_SHIFT_CODES = new Set(['NS', 'PN', 'AN', 'GNS', 'DS', 'AD', 'PD', 'GDS']);
const EMPTY_SNAPSHOT: ScheduleSnapshot = {
  codeOnDate: '',
  shiftType: null,
  isWorking: false,
  hasSupervisorShift: false,
};

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSupervisorShiftCode(value: any) {
  return SUPERVISOR_SHIFT_CODES.has(String(value || '').replace(/\s+/g, '').trim().toUpperCase());
}

function readableArea(value?: string) {
  const clean = String(value || '').trim();
  if (!clean) return '';
  if (/^[a-z]{2,4}$/i.test(clean)) return clean.toUpperCase();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

async function loadEmployeeScheduleSnapshot(employeeId: string, date: string): Promise<ScheduleSnapshot> {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized || !date) return EMPTY_SNAPSHOT;

  const snap = await getDocs(query(collection(db, 'employeeRosters'), where('employeeIdNormalized', '==', normalized), limit(10)));
  let selected: ScheduleSnapshot = { ...EMPTY_SNAPSHOT };
  let hasSupervisorShift = false;

  snap.docs.forEach((docSnap) => {
    const data: any = docSnap.data() || {};
    const shifts = data.shifts || {};

    Object.values(shifts).forEach((shift: any) => {
      if (isSupervisorShiftCode(shift?.codeKey || shift?.code)) hasSupervisorShift = true;
    });

    const dayShift = shifts[date];
    if (!dayShift) return;

    const code = String(dayShift.codeKey || dayShift.code || '').trim();
    const analysis = classifyScheduleCode(code, {
      rosterType: dayShift?.rosterType || data.rosterType || '',
      sourceRosterType: dayShift?.sourceRosterType || data.rosterType || '',
      sourceSheetName: dayShift?.sourceSheetName || '',
      sourceShift: dayShift?.sourceShift || '',
    });

    if (analysis.isWorking && analysis.shift) {
      selected = {
        codeOnDate: code,
        shiftType: analysis.shift === 'night' ? 'Night' : 'Day',
        isWorking: true,
        hasSupervisorShift,
      };
    } else if (!selected.isWorking) {
      selected = {
        codeOnDate: code,
        shiftType: null,
        isWorking: false,
        hasSupervisorShift,
      };
    }
  });

  return { ...selected, hasSupervisorShift };
}

export default function SwapRequestScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const demoEmployees = useMemo(() => demo ? getDemoEmployees() as Employee[] : undefined, [demo]);
  const [mode, setMode] = useState<SwapMode>('smart');
  const employeeRowsOverride = useMemo<Employee[] | undefined>(
    () => demo ? demoEmployees : (mode === 'smart' ? [] : undefined),
    [demo, demoEmployees, mode],
  );
  const { employees } = useEmployees(true, employeeRowsOverride);

  const [colleague, setColleague] = useState<Employee | null>(null);
  const [yourShiftDate, setYourShiftDate] = useState(new Date());
  const [colleagueShiftDate, setColleagueShiftDate] = useState(new Date());
  const [yourShiftType, setYourShiftType] = useState<ShiftType>('Day');
  const [colleagueShiftType, setColleagueShiftType] = useState<ShiftType>('Day');
  const [showYourPicker, setShowYourPicker] = useState(false);
  const [showColPicker, setShowColPicker] = useState(false);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [mySchedule, setMySchedule] = useState<ScheduleSnapshot>(EMPTY_SNAPSHOT);
  const [theirSchedule, setTheirSchedule] = useState<ScheduleSnapshot>(EMPTY_SNAPSHOT);
  const [loadingMySchedule, setLoadingMySchedule] = useState(false);
  const [loadingTheirSchedule, setLoadingTheirSchedule] = useState(false);
  const myScheduleRequestRef = useRef(0);
  const theirScheduleRequestRef = useRef(0);
  const [initialDates] = useState(() => {
    const today = formatDate(new Date());
    return { your: today, colleague: today };
  });

  const yourDateTxt = useMemo(() => formatDate(yourShiftDate), [yourShiftDate]);
  const colDateTxt = useMemo(() => formatDate(colleagueShiftDate), [colleagueShiftDate]);
  const smartShiftType = demo ? yourShiftType : mySchedule.shiftType;
  const suggestionDate = mode === 'smart' && smartShiftType && (demo || mySchedule.isWorking) ? colDateTxt : '';
  const suggestionShift = smartShiftType || 'Day';
  const { candidates, loading: loadingSuggestions, fromCache: suggestionsFromCache } = useSwapSuggestions(
    suggestionDate,
    suggestionShift,
    mode === 'smart' ? (user?.employeeId || '') : '',
    mode === 'smart' ? yourDateTxt : '',
  );

  const swapIsDirty = !!colleague
    || mode !== 'smart'
    || yourDateTxt !== initialDates.your
    || colDateTxt !== initialDates.colleague
    || !!note.trim();
  const { allowNextExit } = useUnsavedChangesGuard(navigation, swapIsDirty);

  useEffect(() => {
    setColleague(null);
  }, [yourDateTxt, colDateTxt, mode]);

  useEffect(() => {
    if (demo || !user?.employeeId) return;
    const requestId = ++myScheduleRequestRef.current;
    setLoadingMySchedule(true);
    setMySchedule(EMPTY_SNAPSHOT);

    loadEmployeeScheduleSnapshot(user.employeeId, yourDateTxt)
      .then((snapshot) => {
        if (myScheduleRequestRef.current !== requestId) return;
        setMySchedule(snapshot);
        if (snapshot.shiftType) {
          setYourShiftType(snapshot.shiftType);
          if (mode === 'smart') setColleagueShiftType(snapshot.shiftType);
        }
      })
      .catch((error) => {
        console.log('My swap shift lookup error:', error);
        if (myScheduleRequestRef.current === requestId) setMySchedule(EMPTY_SNAPSHOT);
      })
      .finally(() => {
        if (myScheduleRequestRef.current === requestId) setLoadingMySchedule(false);
      });
  }, [demo, mode, user?.employeeId, yourDateTxt]);

  useEffect(() => {
    if (demo || mode !== 'manual' || !colleague?.employeeId) {
      setTheirSchedule(EMPTY_SNAPSHOT);
      setLoadingTheirSchedule(false);
      return;
    }

    const requestId = ++theirScheduleRequestRef.current;
    setLoadingTheirSchedule(true);
    setTheirSchedule(EMPTY_SNAPSHOT);

    loadEmployeeScheduleSnapshot(colleague.employeeId, colDateTxt)
      .then((snapshot) => {
        if (theirScheduleRequestRef.current !== requestId) return;
        setTheirSchedule(snapshot);
        if (snapshot.shiftType) setColleagueShiftType(snapshot.shiftType);
      })
      .catch((error) => {
        console.log('Colleague swap shift lookup error:', error);
        if (theirScheduleRequestRef.current === requestId) setTheirSchedule(EMPTY_SNAPSHOT);
      })
      .finally(() => {
        if (theirScheduleRequestRef.current === requestId) setLoadingTheirSchedule(false);
      });
  }, [colDateTxt, colleague?.employeeId, demo, mode]);

  useEffect(() => {
    if (mode !== 'smart' || !colleague) return;
    const stillValid = candidates.some((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(colleague.employeeId));
    if (!stillValid) setColleague(null);
  }, [candidates, colleague, mode]);

  function openSmartMode() {
    setMode('smart');
    setColleague(null);
    const next = demo ? yourShiftType : mySchedule.shiftType;
    if (next) setColleagueShiftType(next);
  }

  function openManualMode() {
    setMode('manual');
    setColleague(null);
    setTheirSchedule(EMPTY_SNAPSHOT);
  }

  function updateDemoShiftType(nextType: ShiftType) {
    setYourShiftType(nextType);
    if (mode === 'smart') setColleagueShiftType(nextType);
    setColleague(null);
  }

  function applySuggestion(candidate: SwapCandidate) {
    const candidateType: ShiftType = candidate.shift === 'night' ? 'Night' : 'Day';
    if (smartShiftType && candidateType !== smartShiftType) return;

    const fullName = candidate.employeeName || candidate.fullName || candidate.employeeId;
    setColleague({
      id: candidate.employeeId,
      employeeId: candidate.employeeId,
      fullName,
      employeeName: fullName,
      role: 'employee' as any,
      isActive: true,
    });
    setColleagueShiftType(candidateType);
    setMode('smart');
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
      Alert.alert('Supervisor Swap Only', 'This supervisor shift can only be swapped with an employee who has worked a supervisor shift in the current schedule.');
      return false;
    }

    if (theirShiftIsSupervisor && !mine.hasSupervisorShift) {
      Alert.alert('Supervisor Swap Only', 'You can receive a supervisor shift only if you have worked a supervisor shift in the current schedule.');
      return false;
    }

    return true;
  }

  async function handleSubmit() {
    if (!user?.employeeId) {
      Alert.alert('Missing User', 'User information is missing.');
      return;
    }
    if (!colleague) {
      Alert.alert(mode === 'smart' ? 'Select a Match' : 'Select Employee', mode === 'smart' ? 'Select one of the current Smart Matches first.' : 'Select the employee you want to swap with.');
      return;
    }

    if (!demo && !mySchedule.isWorking) {
      Alert.alert('No Working Shift', 'No working shift was found for your selected date.');
      return;
    }

    if (mode === 'smart') {
      const selectedCandidate = candidates.find((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(colleague.employeeId));
      const selectedType: ShiftType | null = selectedCandidate ? (selectedCandidate.shift === 'night' ? 'Night' : 'Day') : null;
      if (!selectedCandidate || !smartShiftType || selectedType !== smartShiftType) {
        Alert.alert('Match Changed', 'Select a current Smart Match before sending this swap.');
        setColleague(null);
        return;
      }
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
      Alert.alert('Request Sent', 'Your swap request was sent. Track it in Swap Inbox.', [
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
        Alert.alert('Personnel File', 'This swap cannot be submitted because Personnel File requirements need attention for one of the involved employees. Expired or missing required items must be resolved first.');
        return;
      }

      const colleaguePersonnelAllowed = await checkPersonnelFileRequestAllowed({
        ...colleague,
        id: colleague.employeeId,
        employeeId: colleague.employeeId,
        employeeIdNormalized: colleague.employeeId,
      }, 'swap');
      if (!colleaguePersonnelAllowed.allowed) {
        Alert.alert('Personnel File', 'This swap cannot be submitted because Personnel File requirements need attention for one of the involved employees. Expired or missing required items must be resolved first.');
        return;
      }

      const allowed = await supervisorSwapAllowed();
      if (!allowed) return;

      const result = await createSwapRequest({
        toUserId: colleague.employeeId,
        yourShiftDate: yourDateTxt,
        colleagueShiftDate: colDateTxt,
        requestMode: mode,
        note: note.trim(),
      });
      const swapId = String(result?.swapId || result?.swap?.id || '').trim();

      Alert.alert('Request Sent', 'Your swap request was sent. Track it in Swap Inbox.', [
        { text: 'Open Inbox', onPress: () => {
          allowNextExit();
          navigation?.replace?.('SwapInbox', { user, swapId });
        } },
      ]);
    } catch (error: any) {
      console.log('Submit swap error:', error);
      const message = String(error?.message || '');
      if (message.toLowerCase().includes('same shift group')) {
        Alert.alert('Smart Match Changed', 'Smart Shifter only matches the same shift group. Refresh the matches and try again.');
      } else {
        Alert.alert('Error', 'Could not submit the shift swap request.');
      }
    } finally {
      setLoading(false);
    }
  }

  const myShiftDisplay = demo
    ? `${yourShiftType} Shift`
    : loadingMySchedule
      ? 'Checking...'
      : mySchedule.isWorking
        ? (mySchedule.codeOnDate || `${mySchedule.shiftType} Shift`)
        : 'Off Duty';

  const selectedSmartCandidate = mode === 'smart' && colleague
    ? candidates.find((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(colleague.employeeId))
    : null;

  const targetShiftDisplay = mode === 'smart'
    ? selectedSmartCandidate?.shiftCode || (smartShiftType ? `${smartShiftType} Match` : 'Waiting')
    : loadingTheirSchedule
      ? 'Checking...'
      : theirSchedule.isWorking
        ? (theirSchedule.codeOnDate || `${theirSchedule.shiftType} Shift`)
        : colleague
          ? 'Off Duty'
          : 'Select Colleague';

  const targetName = mode === 'smart'
    ? (colleague?.fullName || 'Smart Match')
    : (colleague?.fullName || 'Colleague');

  const canSubmit = !loading
    && !!colleague
    && (demo || mySchedule.isWorking)
    && (mode === 'manual' || !!selectedSmartCandidate);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.headerRow}>
            <TouchableOpacity
              style={s.backBtn}
              hitSlop={REQUEST_TOUCH_HIT_SLOP}
              onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={21} color={colors.text} />
            </TouchableOpacity>
            <View style={s.headerTextWrap}>
              <Text style={s.kicker}>DutySync</Text>
              <Text style={s.headerTitle}>Shift Swap</Text>
            </View>
            <View style={s.headerMark}>
              <Ionicons name="swap-horizontal" size={20} color={colors.coral} />
            </View>
          </View>

          <LinearGradient colors={[colors.navy, colors.navy2]} style={s.exchangeHero}>
            <View style={s.heroGlowOne} />
            <View style={s.heroGlowTwo} />
            <View style={s.heroShiftMini}>
              <Ionicons name="calendar-outline" size={15} color="#fff" />
              <Text style={s.heroMiniText}>MY SHIFT</Text>
            </View>
            <View style={s.heroOrbit}>
              <View style={s.heroOrbitLine} />
              <View style={s.heroCore}>
                <Ionicons name="swap-horizontal" size={20} color="#fff" />
              </View>
            </View>
            <View style={[s.heroShiftMini, s.heroShiftMiniRight]}>
              <Ionicons name={mode === 'smart' ? 'sparkles-outline' : 'person-outline'} size={15} color="#fff" />
              <Text style={s.heroMiniText}>{mode === 'smart' ? 'MATCH' : 'COLLEAGUE'}</Text>
            </View>
          </LinearGradient>

          <View style={s.modeTabs}>
            <ModeTab label="Smart Shifter" icon="sparkles-outline" active={mode === 'smart'} onPress={openSmartMode} />
            <ModeTab label="Manual Swap" icon="person-outline" active={mode === 'manual'} onPress={openManualMode} />
          </View>

          <View style={s.exchangeBoard}>
            <ShiftToken
              eyebrow="MY SHIFT"
              name={user?.fullName || user?.employeeName || 'My Shift'}
              date={yourDateTxt}
              shift={myShiftDisplay}
              shiftType={demo ? yourShiftType : mySchedule.shiftType}
              onPress={() => setShowYourPicker(true)}
              loading={loadingMySchedule && !demo}
            />

            <View style={s.exchangeConnector}>
              <View style={s.connectorLine} />
              <View style={s.exchangeButton}>
                <Ionicons name="swap-horizontal" size={18} color="#fff" />
              </View>
              <View style={s.connectorLine} />
            </View>

            <ShiftToken
              eyebrow={mode === 'smart' ? 'TARGET' : 'THEIR SHIFT'}
              name={targetName}
              date={colDateTxt}
              shift={targetShiftDisplay}
              shiftType={mode === 'smart' ? smartShiftType : theirSchedule.shiftType}
              onPress={() => setShowColPicker(true)}
              loading={mode === 'manual' && loadingTheirSchedule}
            />
          </View>

          {showYourPicker && (
            <View style={s.pickerShell}>
              <DateTimePicker
                value={yourShiftDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                onChange={(_, d) => {
                  if (Platform.OS !== 'ios') setShowYourPicker(false);
                  if (d) setYourShiftDate(d);
                }}
              />
              {Platform.OS === 'ios' && <DoneButton onPress={() => setShowYourPicker(false)} />}
            </View>
          )}

          {showColPicker && (
            <View style={s.pickerShell}>
              <DateTimePicker
                value={colleagueShiftDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                onChange={(_, d) => {
                  if (Platform.OS !== 'ios') setShowColPicker(false);
                  if (d) setColleagueShiftDate(d);
                }}
              />
              {Platform.OS === 'ios' && <DoneButton onPress={() => setShowColPicker(false)} />}
            </View>
          )}

          {demo && (
            <View style={s.demoToggleWrap}>
              <ShiftToggle value={yourShiftType} onChange={updateDemoShiftType} />
            </View>
          )}

          {!demo && !loadingMySchedule && !mySchedule.isWorking && (
            <View style={s.inlineAlert}>
              <Ionicons name="calendar-outline" size={18} color={colors.coral} />
              <Text style={s.inlineAlertText}>No working shift on {formatHumanDate(yourDateTxt)}.</Text>
            </View>
          )}

          {mode === 'smart' ? (
            <View style={s.compactSection}>
              <View style={s.sectionHead}>
                <View style={s.sectionTitleRow}>
                  <View style={s.sparkDot}><Ionicons name="sparkles-outline" size={14} color={colors.purple} /></View>
                  <Text style={s.sectionTitle}>Smart Matches</Text>
                </View>
                <View style={s.sectionMetaRow}>
                  {suggestionsFromCache && <Text style={s.cacheLabel}>Saved</Text>}
                  {!!smartShiftType && <Text style={s.shiftGuardLabel}>{smartShiftType}</Text>}
                  {loadingSuggestions && <ActivityIndicator color={colors.coral} size="small" />}
                </View>
              </View>

              {candidates.length ? (
                <View style={s.smartList}>
                  {candidates.map((candidate) => {
                    const selected = normalizeEmployeeId(colleague?.employeeId) === normalizeEmployeeId(candidate.employeeId);
                    const area = readableArea(candidate.area || candidate.rosterType);
                    return (
                      <TouchableOpacity
                        key={`${candidate.employeeId}_${candidate.date}_${candidate.shiftCode}`}
                        style={[s.smartRow, selected && s.smartRowOn]}
                        onPress={() => applySuggestion(candidate)}
                        activeOpacity={0.86}
                        disabled={loadingSuggestions}
                      >
                        <View style={s.avatarDot}>
                          <Text style={s.avatarText}>{String(candidate.employeeName || candidate.employeeId).trim().charAt(0).toUpperCase()}</Text>
                        </View>
                        <View style={s.smartIdentity}>
                          <Text numberOfLines={1} style={s.smartName}>{candidate.employeeName || candidate.employeeId}</Text>
                          <Text numberOfLines={1} style={s.smartMeta}>{candidate.employeeId}{area ? `  •  ${area}` : ''}</Text>
                        </View>
                        <View style={s.smartShiftBlock}>
                          <Text style={s.smartShiftCode}>{candidate.shiftCode || candidate.shiftLabel || smartShiftType}</Text>
                          <Text style={s.smartShiftDate}>{formatHumanDate(candidate.date || colDateTxt, { month: 'short', day: 'numeric' })}</Text>
                        </View>
                        <Ionicons name={selected ? 'checkmark-circle' : 'chevron-forward'} size={19} color={selected ? colors.sage : colors.mutedText} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : (
                <View style={s.emptySmart}>
                  <Ionicons name={loadingSuggestions ? 'hourglass-outline' : 'sparkles-outline'} size={18} color={colors.mutedText} />
                  <Text style={s.emptySmartText}>{loadingSuggestions ? 'Checking current matches...' : 'No matches for this shift and date.'}</Text>
                </View>
              )}
            </View>
          ) : (
            <View style={s.compactSection}>
              <View style={s.sectionHead}>
                <View style={s.sectionTitleRow}>
                  <View style={[s.sparkDot, { backgroundColor: colors.sageSoft }]}><Ionicons name="person-outline" size={14} color={colors.sage} /></View>
                  <Text style={s.sectionTitle}>Swap With</Text>
                </View>
              </View>
              <EmployeeSearchPicker
                employees={employees}
                selected={colleague}
                onSelect={setColleague}
                excludeId={user?.employeeId}
                placeholder="Search employee"
              />
              {!!colleague && (
                <View style={s.manualSelected}>
                  <Ionicons name="checkmark-circle" size={18} color={colors.sage} />
                  <Text numberOfLines={1} style={s.manualSelectedName}>{colleague.fullName}</Text>
                  <Text style={s.manualSelectedId}>{colleague.employeeId}</Text>
                </View>
              )}
            </View>
          )}

          <View style={s.noteCard}>
            <Ionicons name="create-outline" size={17} color={colors.mutedText} />
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Note (optional)"
              placeholderTextColor={requestExperienceColors.mutedText}
              multiline
              textAlignVertical="top"
              style={s.notesInput}
            />
          </View>

          <TouchableOpacity style={[s.submitBtn, !canSubmit && s.submitBtnDisabled]} onPress={handleSubmit} disabled={!canSubmit} activeOpacity={0.86}>
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={s.submitText}>Send Swap Request</Text>
                <Ionicons name="arrow-forward" size={18} color="#fff" />
              </>
            )}
          </TouchableOpacity>

          <DutySyncAdBanner placement="default" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ModeTab({ label, icon, active, onPress }: { label: string; icon: any; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.modeTab, active && s.modeTabOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} activeOpacity={0.86}>
      <Ionicons name={icon} size={16} color={active ? '#fff' : colors.mutedText} />
      <Text style={[s.modeText, active && s.modeTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ShiftToken({
  eyebrow,
  name,
  date,
  shift,
  shiftType,
  onPress,
  loading,
}: {
  eyebrow: string;
  name: string;
  date: string;
  shift: string;
  shiftType: ShiftType | null;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <TouchableOpacity style={s.shiftToken} onPress={onPress} activeOpacity={0.88}>
      <View style={s.tokenTopRow}>
        <Text style={s.tokenEyebrow}>{eyebrow}</Text>
        <Ionicons name="calendar-outline" size={14} color={colors.coral} />
      </View>
      <Text numberOfLines={1} style={s.tokenName}>{name}</Text>
      <View style={s.tokenShiftRow}>
        {loading ? <ActivityIndicator color={colors.coral} size="small" /> : (
          <Ionicons name={shiftType === 'Night' ? 'moon-outline' : 'sunny-outline'} size={16} color={shiftType === 'Night' ? colors.purple : colors.amber} />
        )}
        <Text numberOfLines={1} style={s.tokenShift}>{shift}</Text>
      </View>
      <Text style={s.tokenDate}>{formatHumanDate(date, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
    </TouchableOpacity>
  );
}

function ShiftToggle({ value, onChange }: { value: ShiftType; onChange: (v: ShiftType) => void }) {
  return (
    <View style={s.toggleRow}>
      {(['Day', 'Night'] as ShiftType[]).map((type) => (
        <TouchableOpacity key={type} style={[s.toggleBtn, value === type && s.toggleOn]} accessibilityRole="button" accessibilityState={{ selected: value === type }} onPress={() => onChange(type)} activeOpacity={0.85}>
          <Ionicons name={type === 'Day' ? 'sunny-outline' : 'moon-outline'} size={16} color={value === type ? '#fff' : colors.mutedText} />
          <Text style={[s.toggleText, value === type && s.toggleTextOn]}>{type}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function DoneButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity style={s.doneBtn} onPress={onPress} hitSlop={REQUEST_TOUCH_HIT_SLOP}>
      <Text style={s.doneText}>Done</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 10 : 14, paddingBottom: 54 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  headerTextWrap: { flex: 1 },
  kicker: { color: requestExperienceColors.coralText, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.65 },
  headerTitle: { color: colors.text, fontSize: 25, fontWeight: '900', letterSpacing: -0.6, marginTop: 1 },
  backBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  headerMark: { width: 38, height: 38, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },

  exchangeHero: { height: 104, borderRadius: 24, marginBottom: 10, overflow: 'hidden', position: 'relative', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  heroGlowOne: { position: 'absolute', width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(255,111,97,0.22)', left: -22, top: -30 },
  heroGlowTwo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(102,81,199,0.23)', right: -34, bottom: -58 },
  heroShiftMini: { position: 'absolute', left: 20, top: 33, minWidth: 86, height: 38, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  heroShiftMiniRight: { left: undefined, right: 20 },
  heroMiniText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  heroOrbit: { width: 92, height: 58, alignItems: 'center', justifyContent: 'center' },
  heroOrbitLine: { position: 'absolute', width: 82, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.26)' },
  heroCore: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 4, borderColor: 'rgba(255,255,255,0.16)' },

  modeTabs: { flexDirection: 'row', backgroundColor: 'rgba(16,33,61,0.055)', borderRadius: 17, padding: 4, gap: 4, marginBottom: 10 },
  modeTab: { flex: 1, minHeight: 44, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  modeTabOn: { backgroundColor: colors.navy, ...shadow.soft },
  modeText: { color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900' },
  modeTextOn: { color: '#fff' },

  exchangeBoard: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginBottom: 10, ...shadow.soft },
  shiftToken: { flex: 1, minHeight: 118, borderRadius: 17, backgroundColor: colors.cream2, padding: 11, justifyContent: 'space-between' },
  tokenTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  tokenEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.6 },
  tokenName: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 7 },
  tokenShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, minHeight: 20 },
  tokenShift: { color: colors.text, fontSize: 15, fontWeight: '900', flex: 1 },
  tokenDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 5 },
  exchangeConnector: { width: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  connectorLine: { width: 1, flex: 1, backgroundColor: 'rgba(16,33,61,0.09)' },
  exchangeButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', marginVertical: 5, ...shadow.soft },

  pickerShell: { backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginBottom: 10, ...shadow.soft },
  doneBtn: { alignSelf: 'flex-end', minHeight: 40, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 11, backgroundColor: colors.coralSoft, marginTop: 4 },
  doneText: { color: requestExperienceColors.coralText, fontWeight: '900', fontSize: 13 },

  demoToggleWrap: { marginBottom: 10 },
  toggleRow: { flexDirection: 'row', gap: 7 },
  toggleBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  toggleOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  toggleText: { color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900' },
  toggleTextOn: { color: '#fff' },

  inlineAlert: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.coralSoft, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 },
  inlineAlertText: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '800', flex: 1 },

  compactSection: { backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, ...shadow.soft },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 9 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  sparkDot: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  sectionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cacheLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', backgroundColor: colors.cream2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  shiftGuardLabel: { color: colors.purple, fontSize: 11.5, fontWeight: '900', backgroundColor: colors.purpleSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  smartList: { gap: 6 },
  smartRow: { minHeight: 58, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
  smartRowOn: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.34)' },
  avatarDot: { width: 34, height: 34, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  avatarText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  smartIdentity: { flex: 1, minWidth: 0 },
  smartName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  smartMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  smartShiftBlock: { minWidth: 50, alignItems: 'flex-end' },
  smartShiftCode: { color: colors.purple, fontSize: 13, fontWeight: '900' },
  smartShiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  emptySmart: { minHeight: 52, borderRadius: 15, backgroundColor: colors.cream2, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 },
  emptySmartText: { color: requestExperienceColors.mutedText, fontSize: 13.5, lineHeight: 18, fontWeight: '800', flex: 1 },

  manualSelected: { marginTop: 8, minHeight: 42, borderRadius: 14, backgroundColor: colors.sageSoft, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  manualSelectedName: { color: colors.text, fontSize: 13.5, fontWeight: '900', flex: 1 },
  manualSelectedId: { color: requestExperienceColors.sageText, fontSize: 12.5, fontWeight: '900' },

  noteCard: { minHeight: 64, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 10 },
  notesInput: { flex: 1, minHeight: 42, maxHeight: 90, color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '800', padding: 0 },
  submitBtn: { minHeight: 52, borderRadius: 18, backgroundColor: colors.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8, ...shadow.soft },
  submitBtnDisabled: { opacity: 0.42 },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
