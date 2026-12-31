import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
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
import { formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { useEmployees } from './useEmployees';
import EmployeeSearchPicker from './components/EmployeeSearchPicker';
import type { Employee } from './useEmployees';
import { SwapCandidate, useSwapSuggestions } from './useSwapSuggestions';
import { useFeatureGates } from './ownerFeatureGates';
import { normalizeEmployeeId } from './useRoster';
import { classifyScheduleCode } from './scheduleCodeContract';
import { getDemoEmployees, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { createSwapRequest, validateSmartSwapCandidates } from './swapDecisionService';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';

type ShiftType = 'Day' | 'Night';
type SwapMode = 'manual' | 'smart';
type SmartShape = 'single' | 'linked';
type ScheduleSnapshot = {
  codeOnDate: string;
  shiftType: ShiftType | null;
  isWorking: boolean;
  hasSupervisorShift: boolean;
  smartEligible: boolean;
  rosterType: string;
  sourceRosterType: string;
};
type RosterBundleRow = { id: string; data: any };
type SmartReceipt = { requestCode: string; swapId: string; shape: SmartShape };

const EMPTY_SNAPSHOT: ScheduleSnapshot = {
  codeOnDate: '',
  shiftType: null,
  isWorking: false,
  hasSupervisorShift: false,
  smartEligible: false,
  rosterType: '',
  sourceRosterType: '',
};
const SUPERVISOR_SHIFT_CODES = new Set(['NS', 'PN', 'AN', 'GNS', 'DS', 'AD', 'PD', 'GDS']);
const SMART_CHECK_STEPS = [
  { icon: 'people-outline', label: 'Checking eligibility' },
  { icon: 'calendar-outline', label: 'Reviewing schedules' },
  { icon: 'moon-outline', label: 'Checking work & rest' },
  { icon: 'shield-checkmark-outline', label: 'Reviewing coverage' },
] as const;
const LINKED_MATCH_PREVIEW_LIMIT = 6;
const LINKED_TARGET_DAY_COUNT = 21;
const LINKED_OWN_DAY_LIMIT = 18;

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateFromKey(dateKey: string) {
  const [year, month, day] = String(dateKey || '').split('-').map(Number);
  return new Date(year || 1970, Math.max(0, (month || 1) - 1), day || 1, 12, 0, 0, 0);
}

function addDays(date: Date, amount: number) {
  const value = new Date(date);
  value.setDate(value.getDate() + amount);
  return value;
}

function calendarDateOptions(count = LINKED_TARGET_DAY_COUNT) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, index) => formatDate(addDays(today, index)));
}

const SMART_SWAP_EXCLUDED_SHIFT_CODES = new Set(['DS', 'NS', 'AD', 'PD', 'AN', 'PN', 'GNS', 'GDS']);

function normalizedSmartSwapCode(value: unknown) {
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function smartSwapEligibleAnalysis(code: string, options: any = {}) {
  const analysis = classifyScheduleCode(code, options);
  return {
    analysis,
    eligible: Boolean(
      analysis.recognized
      && analysis.isWorking
      && !analysis.isOrientee
      && !analysis.isNineDuty
      && !SMART_SWAP_EXCLUDED_SHIFT_CODES.has(normalizedSmartSwapCode(code))
      && analysis.durationHours === 12
    && analysis.classification !== "clinic"
      && (analysis.shift === 'day' || analysis.shift === 'night')
    ),
  };
}

function smartWorkingDateOptions(rows: RosterBundleRow[], limitCount = LINKED_OWN_DAY_LIMIT) {
  const today = formatDate(new Date());
  const dates = new Set<string>();
  rows.forEach((row) => {
    const shifts = row.data?.shifts || {};
    Object.entries(shifts).forEach(([date, rawShift]: [string, any]) => {
      if (date < today) return;
      const code = String(rawShift?.codeKey || rawShift?.code || '').trim();
      const { eligible } = smartSwapEligibleAnalysis(code, {
        rosterType: rawShift?.rosterType || row.data?.rosterType || '',
        sourceRosterType: rawShift?.sourceRosterType || row.data?.rosterType || '',
        sourceSheetName: rawShift?.sourceSheetName || '',
        sourceShift: rawShift?.sourceShift || '',
      });
      if (eligible) dates.add(date);
    });
  });
  return Array.from(dates).sort().slice(0, limitCount);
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

async function loadEmployeeRosterBundle(employeeId: string): Promise<RosterBundleRow[]> {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized) return [];
  const snap = await (await openScheduleReadForCurrentMode(db)).readQuery('employeeRosters', where('employeeIdNormalized', '==', normalized), limit(20));
  return snap.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() || {} }));
}

function snapshotFromRosterBundle(rows: RosterBundleRow[], date: string): ScheduleSnapshot {
  let selected: ScheduleSnapshot = { ...EMPTY_SNAPSHOT };
  let hasSupervisorShift = false;
  rows.forEach((row) => {
    const shifts = row.data?.shifts || {};
    Object.values(shifts).forEach((shift: any) => {
      if (isSupervisorShiftCode(shift?.codeKey || shift?.code)) hasSupervisorShift = true;
    });
    const dayShift = shifts[date];
    if (!dayShift) return;
    const code = String(dayShift.codeKey || dayShift.code || '').trim();
    const rosterType = String(dayShift?.rosterType || row.data?.rosterType || '');
    const sourceRosterType = String(dayShift?.sourceRosterType || row.data?.rosterType || '');
    const { analysis, eligible } = smartSwapEligibleAnalysis(code, {
      rosterType,
      sourceRosterType,
      sourceSheetName: dayShift?.sourceSheetName || '',
      sourceShift: dayShift?.sourceShift || '',
    });
    selected = analysis.isWorking && analysis.shift
      ? {
        codeOnDate: code,
        shiftType: analysis.shift === 'night' ? 'Night' : 'Day',
        isWorking: true,
        hasSupervisorShift,
        smartEligible: eligible,
        rosterType,
        sourceRosterType,
      }
      : selected.isWorking ? selected : {
        codeOnDate: code,
        shiftType: null,
        isWorking: false,
        hasSupervisorShift,
        smartEligible: false,
        rosterType,
        sourceRosterType,
      };
  });
  return { ...selected, hasSupervisorShift };
}

async function loadEmployeeScheduleSnapshot(employeeId: string, date: string): Promise<ScheduleSnapshot> {
  return snapshotFromRosterBundle(await loadEmployeeRosterBundle(employeeId), date);
}

function employeeFromCandidate(candidate: SwapCandidate): Employee {
  const fullName = candidate.employeeName || candidate.fullName || candidate.employeeId;
  return {
    id: candidate.employeeId,
    employeeId: candidate.employeeId,
    fullName,
    employeeName: fullName,
    role: 'employee' as any,
    isActive: true,
  };
}

function friendlySubmitError(error: any, linked: boolean) {
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('personnel')) return 'A Personnel File requirement needs attention before this request can continue.';
  if (message.includes('same shift group')) return 'One of the selected Smart Matches changed. Refresh the matches and try again.';
  if (message.includes('different employees') || message.includes('two different')) return 'Choose two different employees for this linked swap.';
  if (message.includes('overlap') || message.includes('schedule')) return linked
    ? 'These linked selections overlap. Choose two separate shift exchanges.'
    : 'The schedule changed. Refresh and try again.';
  if (message.includes('shift has started') || message.includes('past')) return 'One of the selected shifts can no longer be swapped.';
  return linked ? 'The linked swap could not be sent. Refresh the matches and try again.' : 'The swap request could not be sent. Refresh and try again.';
}

export default function SwapRequestScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const demoEmployees = useMemo(() => demo ? getDemoEmployees() as Employee[] : undefined, [demo]);
  const featureGates = useFeatureGates();
  const [mode, setMode] = useState<SwapMode>(featureGates.smartSwapEnabled ? 'smart' : 'manual');
  const [smartShape, setSmartShape] = useState<SmartShape>('single');
  const employeeRowsOverride = useMemo<Employee[] | undefined>(() => demo ? demoEmployees : (mode === 'smart' ? [] : undefined), [demo, demoEmployees, mode]);
  const { employees } = useEmployees(true, employeeRowsOverride);

  const [colleague, setColleague] = useState<Employee | null>(null);
  const [linkedColleague, setLinkedColleague] = useState<Employee | null>(null);
  const [yourShiftDate, setYourShiftDate] = useState(new Date());
  const [colleagueShiftDate, setColleagueShiftDate] = useState(new Date());
  const [linkedYourShiftDate, setLinkedYourShiftDate] = useState(new Date(Date.now() + 24 * 60 * 60 * 1000));
  const [linkedColleagueShiftDate, setLinkedColleagueShiftDate] = useState(new Date(Date.now() + 24 * 60 * 60 * 1000));
  const [yourShiftType, setYourShiftType] = useState<ShiftType>('Day');
  const [colleagueShiftType, setColleagueShiftType] = useState<ShiftType>('Day');
  const [showYourPicker, setShowYourPicker] = useState(false);
  const [showColPicker, setShowColPicker] = useState(false);
  const [showLinkedYourPicker, setShowLinkedYourPicker] = useState(false);
  const [showLinkedColPicker, setShowLinkedColPicker] = useState(false);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkStage, setCheckStage] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [receipt, setReceipt] = useState<SmartReceipt | null>(null);
  const [linkedEditingLeg, setLinkedEditingLeg] = useState<'primary' | 'linked' | null>(null);

  const [myRosterBundle, setMyRosterBundle] = useState<RosterBundleRow[]>([]);
  const [loadingMyRoster, setLoadingMyRoster] = useState(false);
  const [theirSchedule, setTheirSchedule] = useState<ScheduleSnapshot>(EMPTY_SNAPSHOT);
  const [loadingTheirSchedule, setLoadingTheirSchedule] = useState(false);
  const theirScheduleRequestRef = useRef(0);
  const [initialDates] = useState(() => {
    const today = formatDate(new Date());
    return { your: today, colleague: today };
  });

  const yourDateTxt = useMemo(() => formatDate(yourShiftDate), [yourShiftDate]);
  const colDateTxt = useMemo(() => formatDate(colleagueShiftDate), [colleagueShiftDate]);
  const linkedYourDateTxt = useMemo(() => formatDate(linkedYourShiftDate), [linkedYourShiftDate]);
  const linkedColDateTxt = useMemo(() => formatDate(linkedColleagueShiftDate), [linkedColleagueShiftDate]);
  const mySchedule = useMemo(() => demo ? { ...EMPTY_SNAPSHOT, isWorking: true, smartEligible: true, shiftType: yourShiftType, codeOnDate: yourShiftType === 'Night' ? 'N14' : 'D14' } : snapshotFromRosterBundle(myRosterBundle, yourDateTxt), [demo, myRosterBundle, yourDateTxt, yourShiftType]);
  const linkedMySchedule = useMemo(() => demo ? { ...EMPTY_SNAPSHOT, isWorking: true, smartEligible: true, shiftType: yourShiftType, codeOnDate: yourShiftType === 'Night' ? 'N14' : 'D14' } : snapshotFromRosterBundle(myRosterBundle, linkedYourDateTxt), [demo, myRosterBundle, linkedYourDateTxt, yourShiftType]);
  const smartShiftType = demo ? yourShiftType : mySchedule.shiftType;
  const linkedSmartShiftType = demo ? yourShiftType : linkedMySchedule.shiftType;
  const linkedOwnDayOptions = useMemo(() => demo ? calendarDateOptions(14) : smartWorkingDateOptions(myRosterBundle), [demo, myRosterBundle]);
  const linkedTargetDayOptions = useMemo(() => calendarDateOptions(), []);
  const linkedActiveLeg: 'primary' | 'linked' | null = smartShape !== 'linked'
    ? null
    : linkedEditingLeg || (!colleague ? 'primary' : !linkedColleague ? 'linked' : null);
  const linkedCompletedCount = Number(!!colleague) + Number(!!linkedColleague);
  const linkedPrimaryLeg = useMemo(() => (
    mode === 'smart' && smartShape === 'linked' && colleague
      ? { toUserId: colleague.employeeId, yourShiftDate: yourDateTxt, colleagueShiftDate: colDateTxt }
      : undefined
  ), [colDateTxt, colleague?.employeeId, mode, smartShape, yourDateTxt]);

  const primarySuggestions = useSwapSuggestions(
    mode === 'smart' && smartShiftType && mySchedule.smartEligible ? colDateTxt : '',
    smartShiftType || 'Day',
    mode === 'smart' ? (user?.employeeId || '') : '',
    yourDateTxt,
  );
  const linkedSuggestions = useSwapSuggestions(
    mode === 'smart' && smartShape === 'linked' && !!colleague && linkedSmartShiftType && linkedMySchedule.smartEligible ? linkedColDateTxt : '',
    linkedSmartShiftType || 'Day',
    mode === 'smart' ? (user?.employeeId || '') : '',
    linkedYourDateTxt,
    linkedPrimaryLeg,
  );

  const selectedPrimaryCandidate = mode === 'smart' && colleague
    ? primarySuggestions.candidates.find((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(colleague.employeeId))
    : null;
  const selectedLinkedCandidate = mode === 'smart' && smartShape === 'linked' && linkedColleague
    ? linkedSuggestions.candidates.find((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(linkedColleague.employeeId))
    : null;

  const swapIsDirty = !!colleague
    || !!linkedColleague
    || mode !== 'smart'
    || smartShape !== 'single'
    || yourDateTxt !== initialDates.your
    || colDateTxt !== initialDates.colleague
    || !!note.trim();
  const { allowNextExit } = useUnsavedChangesGuard(navigation, swapIsDirty && !receipt);

  useEffect(() => {
    if (demo || !user?.employeeId) return;
    let active = true;
    setLoadingMyRoster(true);
    loadEmployeeRosterBundle(user.employeeId)
      .then((rows) => { if (active) setMyRosterBundle(rows); })
      .catch((error) => console.log('My swap roster lookup error:', error))
      .finally(() => { if (active) setLoadingMyRoster(false); });
    return () => { active = false; };
  }, [demo, user?.employeeId]);

  useEffect(() => {
    setColleague(null);
    setSubmitError('');
  }, [yourDateTxt, colDateTxt, mode]);

  useEffect(() => {
    setLinkedColleague(null);
    setSubmitError('');
  }, [linkedYourDateTxt, linkedColDateTxt, smartShape, mode]);

  useEffect(() => {
    if (mode !== 'smart' || !colleague) return;
    const valid = primarySuggestions.candidates.some((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(colleague.employeeId));
    if (!valid) setColleague(null);
  }, [primarySuggestions.candidates, colleague, mode]);

  useEffect(() => {
    if (mode !== 'smart' || smartShape !== 'linked' || !linkedColleague) return;
    const valid = linkedSuggestions.candidates.some((candidate) => normalizeEmployeeId(candidate.employeeId) === normalizeEmployeeId(linkedColleague.employeeId));
    if (!valid) setLinkedColleague(null);
  }, [linkedSuggestions.candidates, linkedColleague, mode, smartShape]);

  useEffect(() => {
    if (!loading || mode !== 'smart') {
      setCheckStage(0);
      return undefined;
    }
    setCheckStage(0);
    const timer = setInterval(() => setCheckStage((stage) => Math.min(stage + 1, SMART_CHECK_STEPS.length - 1)), 720);
    return () => clearInterval(timer);
  }, [loading, mode]);

  useEffect(() => {
    if (demo || mode !== 'manual' || !colleague?.employeeId) {
      setTheirSchedule(EMPTY_SNAPSHOT);
      setLoadingTheirSchedule(false);
      return;
    }
    const requestId = ++theirScheduleRequestRef.current;
    setLoadingTheirSchedule(true);
    loadEmployeeScheduleSnapshot(colleague.employeeId, colDateTxt)
      .then((snapshot) => {
        if (theirScheduleRequestRef.current !== requestId) return;
        setTheirSchedule(snapshot);
        if (snapshot.shiftType) setColleagueShiftType(snapshot.shiftType);
      })
      .catch((error) => console.log('Colleague swap shift lookup error:', error))
      .finally(() => { if (theirScheduleRequestRef.current === requestId) setLoadingTheirSchedule(false); });
  }, [colDateTxt, colleague?.employeeId, demo, mode]);

  function openSmartMode() {
    setMode('smart');
    setColleague(null);
    setLinkedColleague(null);
    setSubmitError('');
  }

  function openManualMode() {
    setMode('manual');
    setSmartShape('single');
    setColleague(null);
    setLinkedColleague(null);
    setTheirSchedule(EMPTY_SNAPSHOT);
    setSubmitError('');
  }

  function chooseShape(shape: SmartShape) {
    setSmartShape(shape);
    setColleague(null);
    setLinkedColleague(null);
    setLinkedEditingLeg(shape === 'linked' ? 'primary' : null);
    if (shape === 'linked') {
      const base = new Date(yourShiftDate);
      setColleagueShiftDate(addDays(base, 1));
      setLinkedYourShiftDate(addDays(base, 2));
      setLinkedColleagueShiftDate(addDays(base, 3));
    }
    setSubmitError('');
  }

  function applySuggestion(candidate: SwapCandidate, leg: 'primary' | 'linked') {
    const employee = employeeFromCandidate(candidate);
    if (leg === 'primary') {
      setColleague(employee);
      setColleagueShiftType(candidate.shift === 'night' ? 'Night' : 'Day');
      if (smartShape === 'linked') setLinkedEditingLeg(null);
    } else {
      setLinkedColleague(employee);
      setLinkedEditingLeg(null);
    }
    setSubmitError('');
  }

  function openInbox(swapId?: string) {
    allowNextExit();
    navigation?.replace?.('SwapInbox', { user, swapId });
  }

  async function handleSubmit() {
    if (!user?.employeeId) return;
    if (!colleague) {
      setSubmitError(mode === 'smart' ? 'Choose a Smart Match first.' : 'Choose an employee first.');
      return;
    }
    if (!demo && mode === 'smart' && !mySchedule.smartEligible) {
      setSubmitError('Choose an eligible Smart Swap shift.');
      return;
    }
    if (!demo && mode === 'manual' && !mySchedule.isWorking) {
      setSubmitError('Choose one of your working shifts.');
      return;
    }

    if (mode === 'smart') {
      if (!selectedPrimaryCandidate || !smartShiftType) {
        setSubmitError('Your Smart Match changed. Refresh and choose a current match.');
        return;
      }
      if (smartShape === 'linked') {
        if (!linkedColleague || !selectedLinkedCandidate || !linkedSmartShiftType) {
          setSubmitError('Complete both Smart Swap selections before sending.');
          return;
        }
        if (!demo && !linkedMySchedule.smartEligible) {
          setSubmitError('Choose an eligible shift for the second swap.');
          return;
        }
        if (normalizeEmployeeId(colleague.employeeId) === normalizeEmployeeId(linkedColleague.employeeId)) {
          setSubmitError('Choose two different employees for a Linked Swap.');
          return;
        }
        const linkedDates = [yourDateTxt, colDateTxt, linkedYourDateTxt, linkedColDateTxt];
        if (new Set(linkedDates).size !== linkedDates.length) {
          setSubmitError('Use separate dates for each linked exchange.');
          return;
        }
      }
    }

    if (demo) {
      if (mode === 'manual' || smartShape === 'single') {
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
      }
      if (mode === 'smart') {
        setReceipt({ requestCode: `${smartShape === 'linked' ? 'LS' : 'SS'}-DEMO`, swapId: 'demo', shape: smartShape });
      } else {
        Alert.alert('Request Sent', 'Your swap request was sent.', [{ text: 'Open Inbox', onPress: () => openInbox() }]);
      }
      return;
    }

    setLoading(true);
    setSubmitError('');
    try {
      if (mode === 'smart') {
        const submitValidationKey = 'selected-smart-swap';
        const eligibleKeys = await validateSmartSwapCandidates(smartShape === 'linked' ? {
          requestShape: 'linked',
          candidates: [{
            key: submitValidationKey,
            linkedLegs: [
              { toUserId: colleague.employeeId, yourShiftDate: yourDateTxt, colleagueShiftDate: colDateTxt },
              { toUserId: linkedColleague!.employeeId, yourShiftDate: linkedYourDateTxt, colleagueShiftDate: linkedColDateTxt },
            ],
          }],
        } : {
          requestShape: 'single',
          candidates: [{
            key: submitValidationKey,
            toUserId: colleague.employeeId,
            yourShiftDate: yourDateTxt,
            colleagueShiftDate: colDateTxt,
          }],
        });
        if (!eligibleKeys.includes(submitValidationKey)) {
          setSubmitError('The selected Smart Match no longer meets the current swap rules. Refresh the matches and choose again.');
          return;
        }
      }

      const result = await createSwapRequest(mode === 'smart' && smartShape === 'linked' ? {
        requestMode: 'smart',
        requestShape: 'linked',
        linkedLegs: [
          { toUserId: colleague.employeeId, yourShiftDate: yourDateTxt, colleagueShiftDate: colDateTxt },
          { toUserId: linkedColleague!.employeeId, yourShiftDate: linkedYourDateTxt, colleagueShiftDate: linkedColDateTxt },
        ],
        note: note.trim(),
      } : {
        requestMode: mode,
        requestShape: 'single',
        toUserId: colleague.employeeId,
        yourShiftDate: yourDateTxt,
        colleagueShiftDate: colDateTxt,
        note: note.trim(),
      });
      const swapId = String(result?.swapId || result?.swap?.id || '').trim();
      const requestCode = String(result?.requestCode || result?.swap?.requestCode || '').trim() || (mode === 'smart' ? 'Smart Swap' : 'Swap Request');
      if (mode === 'smart') {
        setReceipt({ requestCode, swapId, shape: smartShape });
      } else {
        Alert.alert('Request Sent', `${requestCode} was sent.`, [{ text: 'Open Inbox', onPress: () => openInbox(swapId) }]);
      }
    } catch (error: any) {
      console.log('Submit swap error:', error);
      setSubmitError(friendlySubmitError(error, mode === 'smart' && smartShape === 'linked'));
    } finally {
      setLoading(false);
    }
  }

  const canSubmit = !loading
    && !!colleague
    && (demo || (mode === 'smart' ? mySchedule.smartEligible : mySchedule.isWorking))
    && (mode === 'manual' || !!selectedPrimaryCandidate)
    && (mode !== 'smart' || smartShape !== 'linked' || (!!linkedColleague && !!selectedLinkedCandidate && (demo || linkedMySchedule.smartEligible)));

  if (receipt) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={s.receiptScreen} showsVerticalScrollIndicator={false}>
          <LinearGradient colors={[colors.navy, colors.navy2]} style={s.receiptHero}>
            <View style={s.receiptHaloOne} />
            <View style={s.receiptHaloTwo} />
            <View style={s.receiptCheck}><Ionicons name="checkmark" size={34} color="#fff" /></View>
            <Text style={s.receiptKicker}>{receipt.shape === 'linked' ? 'LINKED SWAP' : 'SMART SWAP'}</Text>
            <Text style={s.receiptTitle}>Ready and sent</Text>
            <Text style={s.receiptCode}>{receipt.requestCode}</Text>
            <Text style={s.receiptSubtitle}>{receipt.shape === 'linked' ? 'Both employees received the part that belongs to them.' : 'Your Smart Match received the request.'}</Text>
          </LinearGradient>
          <View style={s.journeyCard}>
            <JourneyRow icon="shield-checkmark-outline" title="Smart Check" subtitle="All send-time checks passed" done />
            <JourneyLine />
            <JourneyRow icon="paper-plane-outline" title="Sent" subtitle={receipt.shape === 'linked' ? 'Waiting for 2 responses' : 'Waiting for employee response'} active />
            <JourneyLine muted />
            <JourneyRow icon="sparkles-outline" title="Final Check" subtitle="Runs automatically after acceptance" />
            <JourneyLine muted />
            <JourneyRow icon="checkmark-circle-outline" title="Decision" subtitle="Auto approval or final review" />
          </View>
          <TouchableOpacity style={s.receiptPrimary} onPress={() => openInbox(receipt.swapId)} activeOpacity={0.88}>
            <Text style={s.receiptPrimaryText}>Track Request</Text>
            <Ionicons name="arrow-forward" size={19} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity style={s.receiptSecondary} onPress={() => { setReceipt(null); setColleague(null); setLinkedColleague(null); setNote(''); }} activeOpacity={0.85}>
            <Text style={s.receiptSecondaryText}>Create Another Swap</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.headerRow}>
            <TouchableOpacity style={s.backBtn} hitSlop={REQUEST_TOUCH_HIT_SLOP} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={21} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>
            <View style={s.headerTextWrap}>
              <Text style={s.kicker}>DutySync</Text>
              <Text style={s.headerTitle}>Shift Swap</Text>
            </View>
            <View style={s.headerMark}><Ionicons name="swap-horizontal" size={20} color={appearanceColor(colors.coral, 'accent')} /></View>
          </View>

          <LinearGradient colors={[colors.navy, colors.navy2]} style={s.exchangeHero}>
            <View style={s.heroGlowOne} /><View style={s.heroGlowTwo} />
            <View style={s.heroShiftMini}><Ionicons name="calendar-outline" size={15} color="#fff" /><Text style={s.heroMiniText}>MY SHIFT</Text></View>
            <View style={s.heroOrbit}><View style={s.heroOrbitLine} /><View style={s.heroCore}><Ionicons name={smartShape === 'linked' && mode === 'smart' ? 'git-branch-outline' : 'swap-horizontal'} size={20} color="#fff" /></View></View>
            <View style={[s.heroShiftMini, s.heroShiftMiniRight]}><Ionicons name={mode === 'smart' ? 'sparkles-outline' : 'person-outline'} size={15} color="#fff" /><Text style={s.heroMiniText}>{mode === 'smart' ? 'SMART' : 'COLLEAGUE'}</Text></View>
          </LinearGradient>

          <View style={s.modeTabs}>
            {featureGates.smartSwapEnabled && <ModeTab label="Smart Shifter" icon="sparkles-outline" active={mode === 'smart'} onPress={openSmartMode} />}
            <ModeTab label="Manual Swap" icon="person-outline" active={mode === 'manual'} onPress={openManualMode} />
          </View>

          {!featureGates.smartSwapEnabled && (
            <View style={{ alignItems: 'center', padding: 16, marginTop: 4, backgroundColor: '#FFF5F3', borderRadius: 14, borderWidth: 1, borderColor: '#FFE0DA' }}>
              <Ionicons name="pause-circle-outline" size={28} color="#B9443A" />
              <Text style={{ color: '#B9443A', fontSize: 13, fontWeight: '800', marginTop: 6, textAlign: 'center' }}>Smart Swap معلّق مؤقتاً</Text>
            </View>
          )}

          {mode === 'smart' && <ShapeSelector value={smartShape} onChange={chooseShape} />}

          {mode === 'smart' && smartShape === 'linked' ? (
            <>
              <LinkedFlowHeader completed={linkedCompletedCount} activeLeg={linkedActiveLeg} />

              {linkedActiveLeg !== 'primary' && colleague ? (
                <LinkedLegSummaryCard
                  label="SWAP 1"
                  myDate={yourDateTxt}
                  targetDate={colDateTxt}
                  myShift={mySchedule.codeOnDate || `${smartShiftType || 'Day'} Shift`}
                  targetShift={selectedPrimaryCandidate?.shiftCode || `${smartShiftType || 'Day'} Shift`}
                  targetName={colleague.fullName || 'Smart Match'}
                  onEdit={() => setLinkedEditingLeg('primary')}
                />
              ) : (
                <LinkedLegBuilder
                  label="SWAP 1"
                  step="1 of 2"
                  ownDates={linkedOwnDayOptions}
                  targetDates={linkedTargetDayOptions}
                  myDate={yourDateTxt}
                  targetDate={colDateTxt}
                  myShift={loadingMyRoster ? 'Checking...' : mySchedule.smartEligible ? (mySchedule.codeOnDate || `${mySchedule.shiftType} Shift`) : 'Choose a shift day'}
                  onMyDate={(date: string) => { setYourShiftDate(dateFromKey(date)); if (colDateTxt === date) setColleagueShiftDate(addDays(dateFromKey(date), 1)); setLinkedEditingLeg('primary'); }}
                  onTargetDate={(date: string) => { setColleagueShiftDate(dateFromKey(date)); setLinkedEditingLeg('primary'); }}
                  onMoreMyDate={() => setShowYourPicker(true)}
                  onMoreTargetDate={() => setShowColPicker(true)}
                  disabledOwnDates={new Set([colDateTxt, ...(linkedColleague ? [linkedYourDateTxt, linkedColDateTxt] : [])])}
                  disabledTargetDates={new Set([yourDateTxt, ...(linkedColleague ? [linkedYourDateTxt, linkedColDateTxt] : [])])}
                  scheduleEligible={demo || mySchedule.smartEligible}
                >
                  {showYourPicker && <DatePickerShell value={yourShiftDate} onChange={(date) => { setYourShiftDate(date); if (formatDate(date) === colDateTxt) setColleagueShiftDate(addDays(date, 1)); setLinkedEditingLeg('primary'); }} onDone={() => setShowYourPicker(false)} />}
                  {showColPicker && <DatePickerShell value={colleagueShiftDate} onChange={(date) => { setColleagueShiftDate(date); setLinkedEditingLeg('primary'); }} onDone={() => setShowColPicker(false)} />}
                  <SmartMatchSection title="Eligible Matches" candidates={primarySuggestions.candidates} loading={primarySuggestions.loading} fromCache={primarySuggestions.fromCache} stale={primarySuggestions.stale} loadError={primarySuggestions.loadError} onPersonnelFile={() => navigation.navigate('PersonnelFile', { user })} selectedId={colleague?.employeeId} excludeId={linkedColleague?.employeeId} shiftType={smartShiftType} date={colDateTxt} onSelect={(candidate) => applySuggestion(candidate, 'primary')} onRefresh={primarySuggestions.refresh} previewLimit={LINKED_MATCH_PREVIEW_LIMIT} />
                </LinkedLegBuilder>
              )}

              {colleague && linkedActiveLeg !== 'primary' && (linkedActiveLeg !== 'linked' && linkedColleague ? (
                <LinkedLegSummaryCard
                  label="SWAP 2"
                  myDate={linkedYourDateTxt}
                  targetDate={linkedColDateTxt}
                  myShift={linkedMySchedule.codeOnDate || `${linkedSmartShiftType || 'Day'} Shift`}
                  targetShift={selectedLinkedCandidate?.shiftCode || `${linkedSmartShiftType || 'Day'} Shift`}
                  targetName={linkedColleague.fullName || 'Smart Match'}
                  onEdit={() => setLinkedEditingLeg('linked')}
                />
              ) : (
                <LinkedLegBuilder
                  label="SWAP 2"
                  step="2 of 2"
                  ownDates={linkedOwnDayOptions}
                  targetDates={linkedTargetDayOptions}
                  myDate={linkedYourDateTxt}
                  targetDate={linkedColDateTxt}
                  myShift={loadingMyRoster ? 'Checking...' : linkedMySchedule.smartEligible ? (linkedMySchedule.codeOnDate || `${linkedMySchedule.shiftType} Shift`) : 'Choose a shift day'}
                  onMyDate={(date: string) => {
                    setLinkedYourShiftDate(dateFromKey(date));
                    if (linkedColDateTxt === date) setLinkedColleagueShiftDate(addDays(dateFromKey(date), 1));
                    setLinkedEditingLeg('linked');
                  }}
                  onTargetDate={(date: string) => { setLinkedColleagueShiftDate(dateFromKey(date)); setLinkedEditingLeg('linked'); }}
                  onMoreMyDate={() => setShowLinkedYourPicker(true)}
                  onMoreTargetDate={() => setShowLinkedColPicker(true)}
                  disabledOwnDates={new Set([linkedColDateTxt, yourDateTxt, colDateTxt])}
                  disabledTargetDates={new Set([linkedYourDateTxt, yourDateTxt, colDateTxt])}
                  scheduleEligible={demo || linkedMySchedule.smartEligible}
                >
                  {showLinkedYourPicker && <DatePickerShell value={linkedYourShiftDate} onChange={(date) => { setLinkedYourShiftDate(date); if (formatDate(date) === linkedColDateTxt) setLinkedColleagueShiftDate(addDays(date, 1)); setLinkedEditingLeg('linked'); }} onDone={() => setShowLinkedYourPicker(false)} />}
                  {showLinkedColPicker && <DatePickerShell value={linkedColleagueShiftDate} onChange={(date) => { setLinkedColleagueShiftDate(date); setLinkedEditingLeg('linked'); }} onDone={() => setShowLinkedColPicker(false)} />}
                  <SmartMatchSection title="Eligible Matches" candidates={linkedSuggestions.candidates} loading={linkedSuggestions.loading} fromCache={linkedSuggestions.fromCache} stale={linkedSuggestions.stale} loadError={linkedSuggestions.loadError} onPersonnelFile={() => navigation.navigate('PersonnelFile', { user })} selectedId={linkedColleague?.employeeId} excludeId={colleague?.employeeId} shiftType={linkedSmartShiftType} date={linkedColDateTxt} onSelect={(candidate) => applySuggestion(candidate, 'linked')} onRefresh={linkedSuggestions.refresh} previewLimit={LINKED_MATCH_PREVIEW_LIMIT} />
                </LinkedLegBuilder>
              ))}
            </>
          ) : (
            <>
              <View style={s.exchangeBoard}>
                <ShiftToken eyebrow="MY SHIFT" name={user?.fullName || user?.employeeName || 'My Shift'} date={yourDateTxt} shift={loadingMyRoster ? 'Checking...' : mySchedule.isWorking ? (mySchedule.codeOnDate || `${mySchedule.shiftType} Shift`) : 'Off Duty'} shiftType={demo ? yourShiftType : mySchedule.shiftType} onPress={() => setShowYourPicker(true)} loading={loadingMyRoster && !demo} />
                <View style={s.exchangeConnector}><View style={s.connectorLine} /><View style={s.exchangeButton}><Ionicons name="swap-horizontal" size={18} color="#fff" /></View><View style={s.connectorLine} /></View>
                <ShiftToken eyebrow={mode === 'smart' ? 'TARGET' : 'THEIR SHIFT'} name={mode === 'smart' ? (colleague?.fullName || 'Smart Match') : (colleague?.fullName || 'Colleague')} date={colDateTxt} shift={mode === 'smart' ? (selectedPrimaryCandidate?.shiftCode || (smartShiftType ? `${smartShiftType} Match` : 'Waiting')) : loadingTheirSchedule ? 'Checking...' : theirSchedule.isWorking ? (theirSchedule.codeOnDate || `${theirSchedule.shiftType} Shift`) : colleague ? 'Off Duty' : 'Select Colleague'} shiftType={mode === 'smart' ? smartShiftType : theirSchedule.shiftType} onPress={() => setShowColPicker(true)} loading={mode === 'manual' && loadingTheirSchedule} />
              </View>
              {showYourPicker && <DatePickerShell value={yourShiftDate} onChange={setYourShiftDate} onDone={() => setShowYourPicker(false)} />}
              {showColPicker && <DatePickerShell value={colleagueShiftDate} onChange={setColleagueShiftDate} onDone={() => setShowColPicker(false)} />}
              {demo && <View style={s.demoToggleWrap}><ShiftToggle value={yourShiftType} onChange={(next) => { setYourShiftType(next); setColleagueShiftType(next); setColleague(null); }} /></View>}
              {mode === 'smart' ? (
                <SmartMatchSection title="Smart Matches" candidates={primarySuggestions.candidates} loading={primarySuggestions.loading} fromCache={primarySuggestions.fromCache} stale={primarySuggestions.stale} loadError={primarySuggestions.loadError} onPersonnelFile={() => navigation.navigate('PersonnelFile', { user })} selectedId={colleague?.employeeId} shiftType={smartShiftType} date={colDateTxt} onSelect={(candidate) => applySuggestion(candidate, 'primary')} onRefresh={primarySuggestions.refresh} />
              ) : (
                <View style={s.compactSection}>
                  <View style={s.sectionHead}><View style={s.sectionTitleRow}><View style={[s.sparkDot, { backgroundColor: appearanceColor(colors.sageSoft, "successSoft") }]}><Ionicons name="person-outline" size={14} color={appearanceColor(colors.sage, 'success')} /></View><Text style={s.sectionTitle}>Swap With</Text></View></View>
                  <EmployeeSearchPicker employees={employees} selected={colleague} onSelect={setColleague} excludeId={user?.employeeId} placeholder="Search employee" />
                  {!!colleague && <View style={s.manualSelected}><Ionicons name="checkmark-circle" size={18} color={appearanceColor(colors.sage, 'success')} /><Text numberOfLines={1} style={s.manualSelectedName}>{colleague.fullName}</Text><Text style={s.manualSelectedId}>{colleague.employeeId}</Text></View>}
                </View>
              )}
            </>
          )}

          {!demo && mode === 'smart' && smartShape === 'single' && !loadingMyRoster && !mySchedule.smartEligible && <InlineNotice text={`Choose an eligible Smart Swap shift for ${formatHumanDate(yourDateTxt)}.`} />}
          {!!submitError && <InlineNotice text={submitError} />}

          <View style={s.noteCard}><Ionicons name="create-outline" size={17} color={appearanceColor(colors.mutedText, 'secondary')} /><TextInput value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={appearanceColor(requestExperienceColors.mutedText, 'secondary')} multiline textAlignVertical="top" style={s.notesInput} /></View>

          {loading && mode === 'smart' ? (
            <SmartCheckPanel stage={checkStage} linked={smartShape === 'linked'} />
          ) : (
            <TouchableOpacity style={[s.submitBtn, !canSubmit && s.submitBtnDisabled]} onPress={handleSubmit} disabled={!canSubmit} activeOpacity={0.86}>
              {loading ? <ActivityIndicator color="#fff" /> : <><Ionicons name={mode === 'smart' ? 'sparkles-outline' : 'paper-plane-outline'} size={18} color="#fff" /><Text style={s.submitText}>{mode === 'smart' ? (smartShape === 'linked' ? 'Check 3 Employees & Send' : 'Check & Send') : 'Send Swap Request'}</Text><Ionicons name="arrow-forward" size={18} color="#fff" /></>}
            </TouchableOpacity>
          )}

          <DutySyncAdBanner placement="default" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ModeTab({ label, icon, active, onPress }: { label: string; icon: any; active: boolean; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <TouchableOpacity style={[s.modeTab, active && s.modeTabOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} activeOpacity={0.86}><Ionicons name={icon} size={16} color={active ? '#fff' : appearanceColor(colors.mutedText, 'secondary')} /><Text style={[s.modeText, active && s.modeTextOn]}>{label}</Text></TouchableOpacity>;
}

function ShapeSelector({ value, onChange }: { value: SmartShape; onChange: (value: SmartShape) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return (
    <View style={s.shapeShell}>
      <View style={s.shapeIntro}><View><Text style={s.shapeKicker}>SMART FORMAT</Text><Text style={s.shapeTitle}>Choose your swap flow</Text></View><View style={s.shapeSpark}><Ionicons name="sparkles" size={15} color={appearanceColor(colors.purple, 'violet')} /></View></View>
      <View style={s.shapeTabs}>
        <ShapeButton icon="swap-horizontal" label="Single" detail="1 match" active={value === 'single'} onPress={() => onChange('single')} />
        <ShapeButton icon="git-branch-outline" label="Linked" detail="2 matches · 1 request" active={value === 'linked'} onPress={() => onChange('linked')} />
      </View>
    </View>
  );
}

function ShapeButton({ icon, label, detail, active, onPress }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <TouchableOpacity style={[s.shapeButton, active && s.shapeButtonOn]} onPress={onPress} activeOpacity={0.87}><View style={[s.shapeIcon, active && s.shapeIconOn]}><Ionicons name={icon} size={17} color={active ? '#fff' : appearanceColor(colors.purple, 'violet')} /></View><View style={{ flex: 1 }}><Text style={[s.shapeButtonTitle, active && s.shapeButtonTitleOn]}>{label}</Text><Text style={[s.shapeButtonDetail, active && s.shapeButtonDetailOn]}>{detail}</Text></View>{active && <Ionicons name="checkmark-circle" size={19} color={appearanceColor(colors.sage, 'success')} />}</TouchableOpacity>;
}

function LinkedFlowHeader({ completed, activeLeg }: { completed: number; activeLeg: 'primary' | 'linked' | null }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return (
    <LinearGradient colors={[appearance.color('#FFFFFF', 'surface'), appearance.color('#F7F6FF', 'violetSoft')]} style={s.linkedFlowHeader}>
      <View style={s.linkedFlowHeaderTop}>
        <View><Text style={s.linkedMapKicker}>LINKED SWAP</Text><Text style={s.linkedFlowTitle}>Build it one swap at a time</Text></View>
        <View style={s.linkedProgressPill}><Text style={s.linkedProgressPillText}>{completed}/2 ready</Text></View>
      </View>
      <View style={s.linkedStepTrack}>
        <LinkedStepChip number="1" label="First swap" done={completed >= 1} active={activeLeg === 'primary'} />
        <View style={[s.linkedStepLine, completed >= 1 && s.linkedStepLineOn]} />
        <LinkedStepChip number="2" label="Second swap" done={completed >= 2} active={activeLeg === 'linked'} />
      </View>
    </LinearGradient>
  );
}

function LinkedStepChip({ number, label, done, active }: { number: string; label: string; done: boolean; active: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <View style={[s.linkedStepChip, (done || active) && s.linkedStepChipOn]}><View style={[s.linkedStepNumber, done && s.linkedStepNumberDone, active && s.linkedStepNumberActive]}>{done ? <Ionicons name="checkmark" size={13} color="#fff" /> : <Text style={[s.linkedStepNumberText, active && { color: '#fff' }]}>{number}</Text>}</View><Text style={[s.linkedStepText, (done || active) && s.linkedStepTextOn]}>{label}</Text></View>;
}

function LinkedLegBuilder({ label, step, ownDates, targetDates, myDate, targetDate, myShift, onMyDate, onTargetDate, onMoreMyDate, onMoreTargetDate, disabledOwnDates, disabledTargetDates, scheduleEligible, children }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return (
    <View style={s.linkedBuilder}>
      <View style={s.linkedBuilderHead}>
        <View><Text style={s.linkedBuilderKicker}>{label}</Text><Text style={s.linkedBuilderTitle}>Choose the days first</Text><Text style={s.linkedBuilderSubtitle}>Then pick one matching colleague.</Text></View>
        <View style={s.linkedBuilderStep}><Text style={s.linkedBuilderStepText}>{step}</Text></View>
      </View>
      <DayRail label="YOUR SHIFT" dates={ownDates} selectedDate={myDate} disabledDates={disabledOwnDates} onSelect={onMyDate} onMore={onMoreMyDate} />
      <View style={[s.linkedSelectedShift, !scheduleEligible && s.linkedSelectedShiftWarn]}>
        <Ionicons name={scheduleEligible ? 'checkmark-circle' : 'calendar-outline'} size={17} color={scheduleEligible ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.coral, 'accent')} />
        <Text numberOfLines={1} style={s.linkedSelectedShiftText}>{myShift}</Text>
      </View>
      <DayRail label="THEIR SHIFT" dates={targetDates} selectedDate={targetDate} disabledDates={disabledTargetDates} onSelect={onTargetDate} onMore={onMoreTargetDate} />
      {children}
    </View>
  );
}

function DayRail({ label, dates, selectedDate, disabledDates, onSelect, onMore }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  const disabled: Set<string> = disabledDates instanceof Set ? disabledDates : new Set();
  const baseDates: string[] = Array.isArray(dates) ? dates : [];
  const railDates = selectedDate && !baseDates.includes(selectedDate) ? [selectedDate, ...baseDates] : baseDates;
  return (
    <View style={s.dayRailSection}>
      <View style={s.dayRailHead}><Text style={s.dayRailLabel}>{label}</Text><Text style={s.dayRailHint}>Choose a day</Text></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dayRailContent}>
        {railDates.map((dateKey: string) => {
          const date = dateFromKey(dateKey);
          const selected = dateKey === selectedDate;
          const blocked = disabled.has(dateKey) && !selected;
          const today = dateKey === formatDate(new Date());
          return (
            <TouchableOpacity key={`${label}_${dateKey}`} style={[s.dayChip, selected && s.dayChipOn, blocked && s.dayChipDisabled]} onPress={() => !blocked && onSelect(dateKey)} activeOpacity={0.86} disabled={blocked} accessibilityRole="button" accessibilityState={{ selected, disabled: blocked }}>
              <Text style={[s.dayChipWeek, selected && s.dayChipTextOn]}>{today ? 'TODAY' : date.toLocaleDateString('en', { weekday: 'short' }).toUpperCase()}</Text>
              <Text style={[s.dayChipNumber, selected && s.dayChipTextOn]}>{date.getDate()}</Text>
              <Text style={[s.dayChipMonth, selected && s.dayChipTextOn]}>{date.toLocaleDateString('en', { month: 'short' }).toUpperCase()}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity style={s.dayMoreChip} onPress={onMore} activeOpacity={0.86}><Ionicons name="calendar-outline" size={17} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.dayMoreText}>More</Text></TouchableOpacity>
      </ScrollView>
    </View>
  );
}

function LinkedLegSummaryCard({ label, myDate, targetDate, myShift, targetShift, targetName, onEdit }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return (
    <View style={s.linkedSummaryCard}>
      <View style={s.linkedSummaryIcon}><Ionicons name="checkmark" size={17} color="#fff" /></View>
      <View style={s.linkedSummaryBody}>
        <View style={s.linkedSummaryTop}><Text style={s.linkedSummaryLabel}>{label}</Text><TouchableOpacity onPress={onEdit} hitSlop={REQUEST_TOUCH_HIT_SLOP} activeOpacity={0.82}><Text style={s.linkedSummaryEdit}>Edit</Text></TouchableOpacity></View>
        <Text numberOfLines={1} style={s.linkedSummaryName}>{targetName}</Text>
        <View style={s.linkedSummaryRoute}><Text style={s.linkedSummaryRouteText}>{formatHumanDate(myDate, { month: 'short', day: 'numeric' })} · {myShift}</Text><Ionicons name="arrow-forward" size={14} color={appearanceColor(colors.coral, 'accent')} /><Text style={s.linkedSummaryRouteText}>{formatHumanDate(targetDate, { month: 'short', day: 'numeric' })} · {targetShift}</Text></View>
      </View>
    </View>
  );
}

function SmartMatchSection({ title, candidates, loading, fromCache, stale, loadError, selectedId, excludeId, shiftType, date, onSelect, onRefresh, onPersonnelFile, previewLimit = 8 }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  const [showAll, setShowAll] = useState(false);
  const visible = (candidates || []).filter((candidate: SwapCandidate) => normalizeEmployeeId(candidate.employeeId) !== normalizeEmployeeId(excludeId));
  const shown = showAll ? visible : visible.slice(0, previewLimit);
  const restricted = Array.isArray(loadError) && loadError.length > 0;

  useEffect(() => {
    setShowAll(false);
  }, [date, visible.length, previewLimit]);

  return (
    <View style={s.compactSection}>
      <View style={s.sectionHead}>
        <View style={s.sectionTitleRow}><View style={s.sparkDot}><Ionicons name="sparkles-outline" size={14} color={appearanceColor(colors.purple, 'violet')} /></View><View><Text style={s.sectionTitle}>{title}</Text><Text style={s.sectionSubtitle}>{visible.length ? `${visible.length} eligible` : 'Only relevant matches appear here'}</Text></View></View>
        <View style={s.sectionMetaRow}>{fromCache && <Text style={s.cacheLabel}>Saved</Text>}{!!shiftType && <Text style={s.shiftGuardLabel}>{shiftType}</Text>}{loading && <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" />}</View>
      </View>
      {restricted && !loading && <View style={s.compactSection}>
        <View style={s.sectionTitleRow}><Ionicons name="shield-outline" size={22} color={appearanceColor(colors.coral, 'accent')} /><View style={{ flex: 1 }}><Text style={s.sectionTitle}>Swap eligibility restricted</Text><Text style={s.sectionSubtitle}>Your Personnel File requires attention.</Text></View></View>
        {loadError.map((reason: string) => { const [kind, key] = reason.split(':'); return <View key={reason} style={s.refreshHint}><Text style={s.refreshHintText}>{key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} · {kind === 'personnel_expired' ? 'Expired' : kind === 'personnel_missing' ? 'Missing' : 'Expiring'}</Text></View>; })}
        <TouchableOpacity style={s.refreshHint} onPress={onPersonnelFile} accessibilityRole="button"><Text style={s.refreshHintText}>View Personnel File</Text><Ionicons name="chevron-forward" size={16} color={appearanceColor(colors.purple, 'violet')} /></TouchableOpacity>
        <TouchableOpacity style={s.refreshHint} onPress={onRefresh} accessibilityRole="button"><Text style={s.refreshHintText}>Recheck eligibility</Text></TouchableOpacity>
      </View>}
      {!restricted && (stale || loadError) && !loading && <TouchableOpacity style={s.refreshHint} onPress={onRefresh} activeOpacity={0.85}><Ionicons name="refresh" size={15} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.refreshHintText}>{loadError ? 'Unable to load current matches · Retry' : 'Schedule changed · Refresh matches'}</Text></TouchableOpacity>}
      {!restricted && (shown.length ? <View style={s.smartList}>{shown.map((candidate: SwapCandidate) => {
        const selected = normalizeEmployeeId(selectedId) === normalizeEmployeeId(candidate.employeeId);
        const area = readableArea(candidate.area || candidate.rosterType);
        const shiftLabel = candidate.shift === 'night' ? 'NIGHT' : 'DAY';
        return <TouchableOpacity key={`${candidate.employeeId}_${candidate.date}_${candidate.shiftCode}`} style={[s.smartRow, selected && s.smartRowOn]} onPress={() => onSelect(candidate)} activeOpacity={0.86} disabled={loading}><View style={s.avatarDot}><Text style={s.avatarText}>{String(candidate.employeeName || 'E').trim().charAt(0).toUpperCase()}</Text></View><View style={s.smartIdentity}><Text numberOfLines={1} style={s.smartName}>{candidate.employeeName || 'Employee'}</Text><Text numberOfLines={1} style={s.smartMeta}>{area || `${shiftType || 'Shift'} match`}</Text></View><View style={s.smartShiftBlock}><Text style={s.smartShiftBadge}>{shiftLabel}</Text><Text style={s.smartShiftDate}>{formatHumanDate(candidate.date || date, { month: 'short', day: 'numeric' })}</Text></View><Ionicons name={selected ? 'checkmark-circle' : 'chevron-forward'} size={19} color={selected ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>;
      })}</View> : <View style={s.emptySmart}><Ionicons name={loading ? 'hourglass-outline' : 'sparkles-outline'} size={18} color={appearanceColor(colors.mutedText, 'secondary')} /><Text style={s.emptySmartText}>{loading ? 'Finding current matches...' : loadError ? 'Could not verify current matches. Please retry.' : 'No eligible matches for this day.'}</Text></View>)}
      {!restricted && visible.length > previewLimit && <TouchableOpacity style={s.showMoreMatches} onPress={() => setShowAll((value) => !value)} activeOpacity={0.86}><Text style={s.showMoreMatchesText}>{showAll ? 'Show fewer' : `Show ${visible.length - previewLimit} more matches`}</Text><Ionicons name={showAll ? 'chevron-up' : 'chevron-down'} size={16} color={appearanceColor(colors.purple, 'violet')} /></TouchableOpacity>}
    </View>
  );
}

function SmartCheckPanel({ stage, linked }: { stage: number; linked: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return (
    <LinearGradient colors={['#152B4E', '#251E55']} style={s.checkPanel}>
      <View style={s.checkPanelTop}><View style={s.checkSpinner}><ActivityIndicator color="#fff" /></View><View style={{ flex: 1 }}><Text style={s.checkKicker}>SMART CHECK</Text><Text style={s.checkTitle}>{linked ? 'Checking all 3 employees' : 'Checking both employees'}</Text></View><Text style={s.checkCount}>{stage + 1}/{SMART_CHECK_STEPS.length}</Text></View>
      <View style={s.checkSteps}>{SMART_CHECK_STEPS.map((item, index) => <View key={item.label} style={[s.checkStep, index <= stage && s.checkStepOn]}><View style={[s.checkStepIcon, index <= stage && s.checkStepIconOn]}><Ionicons name={item.icon as any} size={15} color={index <= stage ? '#fff' : 'rgba(255,255,255,0.48)'} /></View><Text style={[s.checkStepText, index <= stage && s.checkStepTextOn]}>{item.label}</Text>{index < stage && <Ionicons name="checkmark-circle" size={17} color="#83D9B2" />}</View>)}</View>
      <Text style={s.checkFoot}>Your request will move forward automatically when the checks finish.</Text>
    </LinearGradient>
  );
}

function InlineNotice({ text }: { text: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <View style={s.inlineAlert}><Ionicons name="information-circle-outline" size={18} color={appearanceColor(colors.coral, 'accent')} /><Text style={s.inlineAlertText}>{text}</Text></View>;
}

function DatePickerShell({ value, onChange, onDone }: { value: Date; onChange: (date: Date) => void; onDone: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <View style={s.pickerShell}><DateTimePicker value={value} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, date) => { if (Platform.OS !== 'ios') onDone(); if (date) onChange(date); }} />{Platform.OS === 'ios' && <DoneButton onPress={onDone} />}</View>;
}

function ShiftToken({ eyebrow, name, date, shift, shiftType, onPress, loading }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <TouchableOpacity style={s.shiftToken} onPress={onPress} activeOpacity={0.86}><View style={s.tokenTopRow}><Text style={s.tokenEyebrow}>{eyebrow}</Text><Ionicons name="calendar-outline" size={15} color={appearanceColor(colors.coral, 'accent')} /></View><Text numberOfLines={1} style={s.tokenName}>{name}</Text><View style={s.tokenShiftRow}>{loading ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" /> : <Ionicons name={shiftType === 'Night' ? 'moon-outline' : 'sunny-outline'} size={16} color={shiftType === 'Night' ? appearanceColor(colors.purple, 'violet') : appearanceColor(colors.amber, 'warning')} />}<Text numberOfLines={1} style={s.tokenShift}>{shift}</Text></View><Text style={s.tokenDate}>{formatHumanDate(date, { month: 'short', day: 'numeric', year: 'numeric' })}</Text></TouchableOpacity>;
}

function ShiftToggle({ value, onChange }: { value: ShiftType; onChange: (v: ShiftType) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <View style={s.toggleRow}>{(['Day', 'Night'] as ShiftType[]).map((type) => <TouchableOpacity key={type} style={[s.toggleBtn, value === type && s.toggleOn]} accessibilityRole="button" accessibilityState={{ selected: value === type }} onPress={() => onChange(type)} activeOpacity={0.85}><Ionicons name={type === 'Day' ? 'sunny-outline' : 'moon-outline'} size={16} color={value === type ? '#fff' : appearanceColor(colors.mutedText, 'secondary')} /><Text style={[s.toggleText, value === type && s.toggleTextOn]}>{type}</Text></TouchableOpacity>)}</View>;
}

function DoneButton({ onPress }: { onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <TouchableOpacity style={s.doneBtn} onPress={onPress} hitSlop={REQUEST_TOUCH_HIT_SLOP}><Text style={s.doneText}>Done</Text></TouchableOpacity>;
}

function JourneyRow({ icon, title, subtitle, done, active }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles;
  return <View style={s.journeyRow}><View style={[s.journeyIcon, (done || active) && s.journeyIconOn]}><Ionicons name={done ? 'checkmark' : icon} size={18} color={done || active ? '#fff' : appearanceColor(requestExperienceColors.mutedText, 'secondary')} /></View><View style={{ flex: 1 }}><Text style={s.journeyTitle}>{title}</Text><Text style={s.journeySubtitle}>{subtitle}</Text></View>{active && <View style={s.livePill}><Text style={s.livePillText}>NOW</Text></View>}</View>;
}
function JourneyLine({ muted = false }: { muted?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapRequest);
  const s = appearance.styles; return <View style={[s.journeyLine, muted && { opacity: 0.4 }]} />; }

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 10 : 14, paddingBottom: 54 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }, headerTextWrap: { flex: 1 }, kicker: { color: requestExperienceColors.coralText, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.65 }, headerTitle: { color: colors.text, fontSize: 25, fontWeight: '900', letterSpacing: -0.6, marginTop: 1 }, backBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, headerMark: { width: 38, height: 38, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  exchangeHero: { height: 104, borderRadius: 24, marginBottom: 10, overflow: 'hidden', position: 'relative', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, heroGlowOne: { position: 'absolute', width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(255,111,97,0.22)', left: -22, top: -30 }, heroGlowTwo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(102,81,199,0.23)', right: -34, bottom: -58 }, heroShiftMini: { position: 'absolute', left: 20, top: 33, minWidth: 86, height: 38, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 }, heroShiftMiniRight: { left: undefined, right: 20 }, heroMiniText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 }, heroOrbit: { width: 92, height: 58, alignItems: 'center', justifyContent: 'center' }, heroOrbitLine: { position: 'absolute', width: 82, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.26)' }, heroCore: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 4, borderColor: 'rgba(255,255,255,0.16)' },
  modeTabs: { flexDirection: 'row', backgroundColor: 'rgba(16,33,61,0.055)', borderRadius: 17, padding: 4, gap: 4, marginBottom: 10 }, modeTab: { flex: 1, minHeight: 44, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, modeTabOn: { backgroundColor: colors.navy, ...shadow.soft }, modeText: { color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900' }, modeTextOn: { color: '#fff' },
  shapeShell: { backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, ...shadow.soft }, shapeIntro: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }, shapeKicker: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 }, shapeTitle: { color: colors.text, fontSize: 15.5, fontWeight: '900', marginTop: 2 }, shapeSpark: { width: 32, height: 32, borderRadius: 12, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }, shapeTabs: { flexDirection: 'row', gap: 8 }, shapeButton: { flex: 1, minHeight: 64, borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 9, flexDirection: 'row', alignItems: 'center', gap: 8 }, shapeButtonOn: { backgroundColor: '#F6F4FF', borderColor: 'rgba(102,81,199,0.34)' }, shapeIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, shapeIconOn: { backgroundColor: colors.purple }, shapeButtonTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900' }, shapeButtonTitleOn: { color: colors.purple }, shapeButtonDetail: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 2 }, shapeButtonDetailOn: { color: requestExperienceColors.mutedText },
  linkedFlowHeader: { borderRadius: 24, borderWidth: 1, borderColor: 'rgba(102,81,199,0.16)', padding: 14, marginBottom: 10, overflow: 'hidden', ...shadow.soft },
  linkedFlowHeaderTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  linkedFlowTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 2 },
  linkedProgressPill: { minHeight: 30, borderRadius: 999, backgroundColor: colors.sageSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  linkedProgressPillText: { color: requestExperienceColors.sageText, fontSize: 11, fontWeight: '900' },
  linkedStepTrack: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  linkedStepChip: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  linkedStepChipOn: { opacity: 1 },
  linkedStepNumber: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  linkedStepNumberActive: { backgroundColor: colors.purple, borderColor: colors.purple },
  linkedStepNumberDone: { backgroundColor: colors.sage, borderColor: colors.sage },
  linkedStepNumberText: { color: requestExperienceColors.mutedText, fontSize: 11, fontWeight: '900' },
  linkedStepText: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900' },
  linkedStepTextOn: { color: colors.text },
  linkedStepLine: { flex: 1, height: 2, marginHorizontal: 10, backgroundColor: colors.lightBorder, borderRadius: 2 },
  linkedStepLineOn: { backgroundColor: colors.sage },
  linkedBuilder: { backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 13, marginBottom: 10, ...shadow.soft },
  linkedBuilderHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 11 },
  linkedBuilderKicker: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.85 },
  linkedBuilderTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 2 },
  linkedBuilderSubtitle: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  linkedBuilderStep: { minHeight: 30, borderRadius: 999, backgroundColor: colors.purpleSoft, justifyContent: 'center', paddingHorizontal: 10 },
  linkedBuilderStepText: { color: colors.purple, fontSize: 11, fontWeight: '900' },
  dayRailSection: { marginBottom: 10 },
  dayRailHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  dayRailLabel: { color: colors.text, fontSize: 11, fontWeight: '900', letterSpacing: 0.75 },
  dayRailHint: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800' },
  dayRailContent: { gap: 7, paddingRight: 2 },
  dayChip: { width: 64, minHeight: 72, borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingVertical: 7 },
  dayChipOn: { backgroundColor: colors.navy, borderColor: colors.navy, transform: [{ translateY: -1 }] },
  dayChipDisabled: { opacity: 0.28 },
  dayChipWeek: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  dayChipNumber: { color: colors.text, fontSize: 22, lineHeight: 25, fontWeight: '900', marginTop: 1 },
  dayChipMonth: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.5, marginTop: 1 },
  dayChipTextOn: { color: '#fff' },
  dayMoreChip: { width: 64, minHeight: 72, borderRadius: 17, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', gap: 4 },
  dayMoreText: { color: colors.purple, fontSize: 10.5, fontWeight: '900' },
  linkedSelectedShift: { minHeight: 42, borderRadius: 14, backgroundColor: colors.sageSoft, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, marginTop: -2, marginBottom: 12 },
  linkedSelectedShiftWarn: { backgroundColor: colors.coralSoft },
  linkedSelectedShiftText: { color: colors.text, fontSize: 12.5, fontWeight: '900', flex: 1 },
  linkedSummaryCard: { minHeight: 92, backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: 'rgba(60,155,115,0.24)', padding: 11, marginBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10, ...shadow.soft },
  linkedSummaryIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' },
  linkedSummaryBody: { flex: 1, minWidth: 0 },
  linkedSummaryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  linkedSummaryLabel: { color: requestExperienceColors.sageText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  linkedSummaryEdit: { color: colors.purple, fontSize: 11.5, fontWeight: '900' },
  linkedSummaryName: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 3 },
  linkedSummaryRoute: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5, flexWrap: 'wrap' },
  linkedSummaryRouteText: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800' },
  linkedMap: { minHeight: 205, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(102,81,199,0.16)', padding: 14, marginBottom: 10, overflow: 'hidden', ...shadow.soft }, linkedMapHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }, linkedMapKicker: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 }, linkedMapTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 2 }, linkedMapPill: { backgroundColor: colors.sageSoft, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 }, linkedMapPillText: { color: requestExperienceColors.sageText, fontSize: 10.5, fontWeight: '900' }, branchStage: { flex: 1, paddingTop: 13, alignItems: 'center', position: 'relative' }, branchLineLeft: { position: 'absolute', width: 86, height: 2, backgroundColor: 'rgba(102,81,199,0.20)', top: 82, left: '25%', transform: [{ rotate: '-24deg' }] }, branchLineRight: { position: 'absolute', width: 86, height: 2, backgroundColor: 'rgba(102,81,199,0.20)', top: 82, right: '25%', transform: [{ rotate: '24deg' }] }, branchBottom: { width: '100%', flexDirection: 'row', justifyContent: 'space-around', marginTop: 16 }, personOrbWrap: { width: 120, alignItems: 'center' }, personOrbMain: { width: 150 }, personOrb: { width: 42, height: 42, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' }, personOrbOn: { backgroundColor: colors.navy, borderColor: colors.navy }, personOrbInitial: { color: colors.navy, fontSize: 15, fontWeight: '900' }, personOrbLabel: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.65, marginTop: 4 }, personOrbName: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 1, maxWidth: 115 },
  linkedLegCard: { backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 11, marginBottom: 8, ...shadow.soft }, linkedLegHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }, linkedLegLabel: { color: colors.purple, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 }, linkedLegDot: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }, linkedLegFlow: { flexDirection: 'row', alignItems: 'center', gap: 7 }, miniShift: { flex: 1, minHeight: 90, backgroundColor: colors.cream2, borderRadius: 16, padding: 9, justifyContent: 'space-between' }, miniConnector: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' }, miniShiftLabel: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.6 }, miniShiftName: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 3 }, miniShiftCode: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 4 }, miniShiftDate: { color: requestExperienceColors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  exchangeBoard: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginBottom: 10, ...shadow.soft }, shiftToken: { flex: 1, minHeight: 118, borderRadius: 17, backgroundColor: colors.cream2, padding: 11, justifyContent: 'space-between' }, tokenTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 }, tokenEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.6 }, tokenName: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 7 }, tokenShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, minHeight: 20 }, tokenShift: { color: colors.text, fontSize: 15, fontWeight: '900', flex: 1 }, tokenDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 5 }, exchangeConnector: { width: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }, connectorLine: { width: 1, flex: 1, backgroundColor: 'rgba(16,33,61,0.09)' }, exchangeButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', marginVertical: 5, ...shadow.soft },
  pickerShell: { backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginBottom: 10, ...shadow.soft }, doneBtn: { alignSelf: 'flex-end', minHeight: 40, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 11, backgroundColor: colors.coralSoft, marginTop: 4 }, doneText: { color: requestExperienceColors.coralText, fontWeight: '900', fontSize: 13 }, demoToggleWrap: { marginBottom: 10 }, toggleRow: { flexDirection: 'row', gap: 7 }, toggleBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }, toggleOn: { backgroundColor: colors.navy, borderColor: colors.navy }, toggleText: { color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900' }, toggleTextOn: { color: '#fff' },
  inlineAlert: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.coralSoft, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 }, inlineAlertText: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '800', flex: 1 },
  compactSection: { backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, ...shadow.soft }, sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 9 }, sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }, sparkDot: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900' }, sectionSubtitle: { color: requestExperienceColors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 }, sectionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, cacheLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', backgroundColor: colors.cream2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }, shiftGuardLabel: { color: colors.purple, fontSize: 11.5, fontWeight: '900', backgroundColor: colors.purpleSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }, refreshHint: { minHeight: 38, borderRadius: 13, backgroundColor: colors.purpleSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 8 }, refreshHintText: { color: colors.purple, fontSize: 12, fontWeight: '900' }, smartList: { gap: 6 }, smartRow: { minHeight: 58, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 }, smartRowOn: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.34)' }, avatarDot: { width: 34, height: 34, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder }, avatarText: { color: colors.navy, fontSize: 13, fontWeight: '900' }, smartIdentity: { flex: 1, minWidth: 0 }, smartName: { color: colors.text, fontSize: 14, fontWeight: '900' }, smartMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 2 }, smartShiftBlock: { minWidth: 50, alignItems: 'flex-end' }, smartShiftCode: { color: colors.purple, fontSize: 13, fontWeight: '900' }, smartShiftBadge: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.6, backgroundColor: colors.purpleSoft, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 4, overflow: 'hidden' }, smartShiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 2 }, emptySmart: { minHeight: 52, borderRadius: 15, backgroundColor: colors.cream2, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 }, emptySmartText: { color: requestExperienceColors.mutedText, fontSize: 13.5, lineHeight: 18, fontWeight: '800', flex: 1 }, showMoreMatches: { minHeight: 42, marginTop: 7, borderRadius: 13, backgroundColor: colors.purpleSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, showMoreMatchesText: { color: colors.purple, fontSize: 12.5, fontWeight: '900' },
  manualSelected: { marginTop: 8, minHeight: 42, borderRadius: 14, backgroundColor: colors.sageSoft, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, manualSelectedName: { color: colors.text, fontSize: 13.5, fontWeight: '900', flex: 1 }, manualSelectedId: { color: requestExperienceColors.sageText, fontSize: 12.5, fontWeight: '900' }, noteCard: { minHeight: 64, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 10 }, notesInput: { flex: 1, minHeight: 42, maxHeight: 90, color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '800', padding: 0 }, submitBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8, ...shadow.soft }, submitBtnDisabled: { opacity: 0.42 }, submitText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  checkPanel: { borderRadius: 22, padding: 14, marginBottom: 10, overflow: 'hidden', ...shadow.soft }, checkPanelTop: { flexDirection: 'row', alignItems: 'center', gap: 10 }, checkSpinner: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' }, checkKicker: { color: '#BDB5FF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }, checkTitle: { color: '#fff', fontSize: 15.5, fontWeight: '900', marginTop: 2 }, checkCount: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '900' }, checkSteps: { marginTop: 12, gap: 6 }, checkStep: { minHeight: 38, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.055)', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9, opacity: 0.58 }, checkStepOn: { opacity: 1, backgroundColor: 'rgba(255,255,255,0.09)' }, checkStepIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, checkStepIconOn: { backgroundColor: 'rgba(255,255,255,0.12)' }, checkStepText: { color: 'rgba(255,255,255,0.58)', fontSize: 12.5, fontWeight: '800', flex: 1 }, checkStepTextOn: { color: '#fff' }, checkFoot: { color: 'rgba(255,255,255,0.58)', fontSize: 10.5, fontWeight: '700', lineHeight: 15, marginTop: 10, textAlign: 'center' },
  receiptScreen: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 48 }, receiptHero: { minHeight: 285, borderRadius: 30, padding: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow.soft }, receiptHaloOne: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,111,97,0.18)', top: -75, left: -50 }, receiptHaloTwo: { position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(102,81,199,0.28)', bottom: -110, right: -55 }, receiptCheck: { width: 70, height: 70, borderRadius: 25, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center', borderWidth: 5, borderColor: 'rgba(255,255,255,0.12)' }, receiptKicker: { color: '#BDB5FF', fontSize: 11, fontWeight: '900', letterSpacing: 1, marginTop: 15 }, receiptTitle: { color: '#fff', fontSize: 27, fontWeight: '900', letterSpacing: -0.5, marginTop: 4 }, receiptCode: { color: '#fff', fontSize: 15, fontWeight: '900', letterSpacing: 1.1, marginTop: 8, backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 }, receiptSubtitle: { color: 'rgba(255,255,255,0.72)', fontSize: 13, lineHeight: 19, fontWeight: '700', textAlign: 'center', maxWidth: 290, marginTop: 13 }, journeyCard: { backgroundColor: '#fff', borderRadius: 24, padding: 16, marginTop: 12, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft }, journeyRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10 }, journeyIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' }, journeyIconOn: { backgroundColor: colors.navy }, journeyTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900' }, journeySubtitle: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 2 }, journeyLine: { width: 2, height: 12, backgroundColor: colors.navy, marginLeft: 16, borderRadius: 1 }, livePill: { backgroundColor: colors.coralSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }, livePillText: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 }, receiptPrimary: { minHeight: 54, borderRadius: 18, backgroundColor: colors.coral, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, ...shadow.soft }, receiptPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '900' }, receiptSecondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 }, receiptSecondaryText: { color: colors.navy, fontSize: 13.5, fontWeight: '900' },
});
