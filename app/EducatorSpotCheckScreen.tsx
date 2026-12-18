import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import AdaptiveGrid from './components/AdaptiveGrid';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import { assessmentDateKey, assessmentDateWithinWindow, assessmentLocalDate, shiftAssessmentDate } from './educatorHub/scheduledAssessmentDate';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import { EducatorHubHero, SectionHeading } from './educatorHub/EducatorHubUI';
import { TraineeEventBadge } from './educatorHub/TraineeEventBadge';
import { loadEducatorDutyContext, submitEducatorSpotCheck, planEducatorSpotDate } from './educatorHub/educatorHubService';
import { formatSummativeClinicalPlacement } from './educatorHub/summativeClinicalPlacement';
import { SPOT_CHECK_TEMPLATE_VERSION } from './educatorHub/spotCheckTemplateV1';
import type {
  EducatorDutyContext,
  EducatorDutyStaffOption,
  OrienteeHubRecord,
  SubmitSpotCheckInput,
} from './educatorHub/educatorHubTypes';

const STEPS = ['Context', 'Comments', 'Review'] as const;
const LEVELS = [
  { key: 'beginner', label: 'Beginner' },
  { key: 'intermediate', label: 'Intermediate' },
  { key: 'advanced', label: 'Advanced' },
] as const;
type SpotCheckLevel = typeof LEVELS[number]['key'];

function isValidIsoDate(value: string) {
  const match = String(value || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function numberValue(value: string) {
  const parsed = Number(String(value || '').trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function monthsBetween(startIso: string, endIso: string) {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(startIso || '')) ? startIso.split('-').map(Number) : [];
  const end = /^\d{4}-\d{2}-\d{2}$/.test(String(endIso || '')) ? endIso.split('-').map(Number) : [];
  if (start.length !== 3 || end.length !== 3) return '';
  let months = ((end[0] - start[0]) * 12) + (end[1] - start[1]);
  if (end[2] < start[2]) months -= 1;
  return String(Math.max(0, Math.min(240, months)));
}

export default function EducatorSpotCheckScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const trainee = route?.params?.trainee as OrienteeHubRecord | undefined;
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } });
  const routeDutyContext = (route?.params?.dutyContext || trainee?.dutyContext) as EducatorDutyContext | undefined;
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview) || (session as any).isShowcaseActive === true;
  const educationToday = buildDashboardTimeContext(new Date()).riyadhCalendarDateKey;
  const initialDutyContext = routeDutyContext?.dateKey === educationToday ? routeDutyContext : undefined;

  const [step, setStep] = useState(0);
  const [dateKey, setDateKey] = useState(initialDutyContext?.dateKey || educationToday);
  const [plannedDateKey, setPlannedDateKey] = useState(educationToday);
  const [scheduleId, setScheduleId] = useState('');
  const [planCalendarOpen, setPlanCalendarOpen] = useState(false);
  const [dateCalendarOpen, setDateCalendarOpen] = useState(false);
  const [planningDate, setPlanningDate] = useState(false);
  const [dutyContext, setDutyContext] = useState<EducatorDutyContext | null>(initialDutyContext || null);
  const [loadingDutyContext, setLoadingDutyContext] = useState(!initialDutyContext && !!trainee?.directoryId);
  const [shift, setShift] = useState(initialDutyContext?.shift || '');
  const [section, setSection] = useState(initialDutyContext?.section || '');
  const [category, setCategory] = useState(initialDutyContext?.category || '');
  const [unit, setUnit] = useState(initialDutyContext?.unit || '');
  const [preceptorEmployeeId, setPreceptorEmployeeId] = useState(initialDutyContext?.preceptorEmployeeId || '');
  const [contextEdited, setContextEdited] = useState(false);
  const [preceptorQuery, setPreceptorQuery] = useState('');
  const [openChoice, setOpenChoice] = useState<'preceptor' | null>(null);
  const [workloadHandled, setWorkloadHandled] = useState('');
  const [workloadTotal, setWorkloadTotal] = useState('');
  const [totalMonths, setTotalMonths] = useState(() => monthsBetween(trainee?.startDate || '', initialDutyContext?.dateKey || educationToday));
  const [level, setLevel] = useState<SpotCheckLevel | ''>('');
  const [educatorComments, setEducatorComments] = useState('');
  const [preceptorRecommendations, setPreceptorRecommendations] = useState('');
  const [precepteeRecommendations, setPrecepteeRecommendations] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clientRequestIdRef = useRef('');

  useEffect(() => {
    if (blocked || !trainee?.directoryId) return;
    if (initialDutyContext?.dateKey === dateKey) { setLoadingDutyContext(false); return; }
    let active = true;
    setLoadingDutyContext(true);
    loadEducatorDutyContext(trainee.directoryId, dateKey)
      .then((result) => {
        if (!active) return;
        const context = result?.context || null;
        setDutyContext(context);
        if (context) {
          setShift(context.shift || ''); setSection(context.section || ''); setCategory(context.category || ''); setUnit(context.unit || '');
          setPreceptorEmployeeId(context.preceptorEmployeeId || '');
          setTotalMonths(monthsBetween(trainee?.startDate || '', dateKey));
        }
      })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Educator duty context load error:', loadError);
        console.log('Spot Check duty context load error:', loadError); setError("Could not load today's details. Please try again.");
      })
      .finally(() => { if (active) setLoadingDutyContext(false); });
    return () => { active = false; };
  }, [blocked, dateKey, initialDutyContext, trainee?.directoryId]);

  const selectedPreceptor = useMemo(() => (dutyContext?.preceptorCandidates || []).find((item) => item.employeeId === preceptorEmployeeId) || null, [dutyContext?.preceptorCandidates, preceptorEmployeeId]);
  const visiblePreceptors = useMemo(() => {
    const query = preceptorQuery.trim().toLowerCase(); const candidates = dutyContext?.preceptorCandidates || [];
    if (!query) return candidates.slice(0, 12);
    return candidates.filter((item) => [item.displayName, item.employeeId, item.email].some((value) => String(value || '').toLowerCase().includes(query))).slice(0, 12);
  }, [dutyContext?.preceptorCandidates, preceptorQuery]);
  const clinicalPlacement = useMemo(() => formatSummativeClinicalPlacement({
    targetArea: dutyContext?.targetArea, expectedTrainerCode: dutyContext?.expectedTrainerCode,
    fallbackUnit: unit, fallbackSection: section, fallbackCategory: category,
  }), [category, dutyContext?.expectedTrainerCode, dutyContext?.targetArea, section, unit]);

  const dirty = useMemo(() => Boolean(step > 0 || contextEdited || workloadHandled || workloadTotal || level || educatorComments || preceptorRecommendations || precepteeRecommendations), [contextEdited, educatorComments, level, precepteeRecommendations, preceptorRecommendations, step, workloadHandled, workloadTotal]);
  useUnsavedChangesGuard(navigation, dirty && !submitting);
  const handled = numberValue(workloadHandled); const total = numberValue(workloadTotal); const months = numberValue(totalMonths);
  const workloadPercent = total > 0 ? Math.min(100, Math.round((handled / total) * 100)) : null;
  const workloadInvalid = handled > total && total >= 0;
  const hasFeedback = [educatorComments, preceptorRecommendations, precepteeRecommendations].some((value) => value.trim().length >= 10);

  function validationErrors(nextStep: number) {
    const nextErrors: Record<string, string> = {};
    if (!trainee?.directoryId) nextErrors.trainee = 'Orientee identity is required.';
    if (workloadInvalid) nextErrors.workloadHandled = 'Patients handled cannot exceed total assignment.';
    if (nextStep > 0 && !selectedPreceptor) nextErrors.preceptor = "Select the orientee's on-duty preceptor.";
    if (nextStep > 0 && !level) nextErrors.level = 'Select the orientee level.';
    if (nextStep > 1 && !hasFeedback) nextErrors.feedback = 'Add at least one comment or recommendation with at least 10 characters.';
    return nextErrors;
  }

  function next() {
    if (!scheduleId || !assessmentDateWithinWindow(plannedDateKey, dateKey, educationToday)) { setError('Confirm the scheduled date, then select an evaluation date within two days.'); return; }
    if (loadingDutyContext) { setError('Wait for the selected date duty context to finish loading.'); return; }
    if (!isValidIsoDate(dateKey)) { setError('The evaluation date could not be resolved.'); return; }
    const nextErrors = validationErrors(step + 1); setFieldErrors(nextErrors); setError('');
    if (Object.keys(nextErrors).length) return;
    setStep((current) => Math.min(2, current + 1));
  }
  function back() { if (step > 0) { setError(''); setStep((current) => Math.max(0, current - 1)); return; } goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } }); }

  async function confirmScheduledDate() {
    if (!trainee?.directoryId || planningDate || blocked || viewAsPreview) return;
    setPlanningDate(true); setError('');
    try {
      const result = await planEducatorSpotDate(trainee.directoryId, plannedDateKey);
      setScheduleId(result.scheduleId);
      if (!assessmentDateWithinWindow(plannedDateKey, dateKey, educationToday)) {
        const closest = shiftAssessmentDate(plannedDateKey, -2);
        setDateKey(educationToday >= closest && educationToday <= result.maxDateKey ? educationToday : plannedDateKey);
      }
      setContextEdited(true);
    } catch { setError('Scheduled date could not be confirmed. Please try again.'); }
    finally { setPlanningDate(false); }
  }

  async function submit() {
    if (!scheduleId || !assessmentDateWithinWindow(plannedDateKey, dateKey, educationToday)) { setError('Confirm scheduled date and select a valid evaluation day.'); return; }
    if (viewAsPreview) { setError('Available after exiting View As.'); return; }
    if (loadingDutyContext) { setError("Wait for today's duty context to finish loading."); return; }
    const submitErrors = validationErrors(3); setFieldErrors(submitErrors); setError(''); if (Object.keys(submitErrors).length) return;
    if (!trainee?.directoryId || submitting || !selectedPreceptor || !level) return;
    if (!clientRequestIdRef.current) clientRequestIdRef.current = `spot-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    const payload: SubmitSpotCheckInput = {
      dutyContextVersion: 1, clientRequestId: clientRequestIdRef.current, directoryId: trainee.directoryId, dateKey, scheduleId,
      shift: shift.trim(), section: section.trim(), category: category.trim(), unit: unit.trim(),
      preceptorEmployeeId: selectedPreceptor.employeeId || '', preceptorName: selectedPreceptor.displayName || '', preceptorEmail: selectedPreceptor.email || '',
      workflowVersion: 2, workloadHandled: handled, workloadTotal: total, totalMonths: months, level, responses: {}, additionalObservedActivity: '',
      educatorComments: educatorComments.trim(), assignments: '', preceptorRecommendations: preceptorRecommendations.trim(), precepteeReflectionStatus: precepteeRecommendations.trim(), decision: 'approved',
      templateVersion: SPOT_CHECK_TEMPLATE_VERSION,
    };
    setSubmitting(true); setError('');
    try {
      const result = await submitEducatorSpotCheck(payload);
      navigation.replace('EducatorSpotCheckDetails', { user, trainee, directoryId: trainee.directoryId, spotCheckId: result.spotCheckId });
    } catch (submitError: any) {
      console.log('Spot Check submit error:', submitError);
      console.log('Spot Check submit error:', submitError); setError('Could not submit this Spot Check. Please try again.');
    } finally { setSubmitting(false); }
  }

  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.scroll}><EducatorHubHero eyebrow="CLINICAL SPOT CHECK" title="New Spot Check" subtitle="Clinical feedback" onBack={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })} /><EmptyBox title="Not available" /></ScrollView></SafeAreaView>;

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={[s.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 132 }]}>
          <View style={s.shell}>
            <EducatorHubHero eyebrow="CLINICAL SPOT CHECK" title="New Spot Check" subtitle={trainee?.displayName || "Clinical feedback"} onBack={back} />
            <StepRail step={step} />
            {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color={appearance.color("#B85247", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

            {step === 0 && <>
              <SectionHeading title="Clinical context" subtitle="Orientee, placement and preceptor" icon="navigate-outline" />
              <PremiumCard style={s.surfaceCard}>
                <IdentityRow label="Orientee" value={trainee?.displayName || 'Orientee'} meta={[trainee?.orienteeId, trainee?.level].filter(Boolean).join(' · ')} icon="person-outline" />{trainee?.activeEvent ? <TraineeEventBadge event={trainee.activeEvent} /> : null}{fieldErrors.trainee ? <Text style={s.inlineError}>{fieldErrors.trainee}</Text> : null}
                <View style={s.contextSignal}><View style={s.contextSignalIcon}><Ionicons name={loadingDutyContext ? 'sync-outline' : dutyContext?.matched ? 'shield-checkmark-outline' : 'alert-circle-outline'} size={20} color={dutyContext?.matched ? appearance.color('#2B7655', 'success') : appearance.color('#6651C7', 'info')} /></View><View style={{ flex: 1 }}><Text style={s.contextSignalTitle}>{loadingDutyContext ? 'Loading clinical context' : dutyContext?.matched ? 'Clinical context ready' : 'Check clinical context'}</Text></View></View>
                <View style={{ gap: 8, marginVertical: 10 }}>
                  <Text style={s.levelLabel}>SCHEDULED EVALUATION DATE</Text>
                  <TouchableOpacity accessibilityRole="button" onPress={() => { setPlanCalendarOpen(true); }} disabled={planningDate}>
                    <ReadOnlyContextField label="Scheduled date" value={plannedDateKey} icon="calendar-outline" />
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" disabled={planningDate || !trainee?.directoryId || !!scheduleId || viewAsPreview} onPress={() => void confirmScheduledDate()} style={{ padding: 12, borderRadius: 12, backgroundColor: appearance.color('#6651C7','info') }}>
                    <Text style={{ color: '#FFFFFF', textAlign: 'center', fontWeight: '700' }}>{scheduleId ? 'Scheduled date confirmed' : planningDate ? 'Confirming...' : 'Confirm scheduled date'}</Text>
                  </TouchableOpacity>
                  {scheduleId ? <TouchableOpacity accessibilityRole="button" onPress={() => setDateCalendarOpen(true)}>
                    <ReadOnlyContextField label="Evaluation date · ±2 days" value={dateKey} icon="calendar-outline" />
                  </TouchableOpacity> : null}
                </View>
                <AdaptiveGrid minItemWidth={136} maxColumns={2} gap={9} style={s.twoCol}>
                  <ReadOnlyContextField label="Date" value={dateKey} icon="calendar-outline" />
                  <ReadOnlyContextField label="Shift" value={shift || 'Not available'} icon="time-outline" />
                </AdaptiveGrid>
                <ReadOnlyContextField label="Clinical Placement" value={clinicalPlacement} icon="medical-outline" helper={[section, unit].filter(Boolean).join(' · ')} />
                <PreceptorField selected={selectedPreceptor} candidates={visiblePreceptors} query={preceptorQuery} open={openChoice === 'preceptor'} onToggle={() => setOpenChoice(openChoice === 'preceptor' ? null : 'preceptor')} onQuery={setPreceptorQuery} onSelect={(item) => { setPreceptorEmployeeId(item.employeeId); setFieldErrors((current) => ({ ...current, preceptor: '' })); setContextEdited(true); setOpenChoice(null); setPreceptorQuery(''); }} onClear={() => { setPreceptorEmployeeId(''); setContextEdited(true); setPreceptorQuery(''); }} />{fieldErrors.preceptor ? <Text style={s.inlineError}>{fieldErrors.preceptor}</Text> : null}
              </PremiumCard>
              <SectionHeading title="Training Context" subtitle="Current stage of training" icon="school-outline" />
              <PremiumCard style={s.workloadCard}>
                <ReadOnlyContextField label="Months in Training" value={totalMonths || '0'} icon="time-outline" />
                <Text style={s.levelLabel}>LEVEL</Text>
                <AdaptiveGrid minItemWidth={88} maxColumns={3} gap={7}>{LEVELS.map((item) => <TouchableOpacity key={item.key} onPress={() => { setLevel(item.key); setFieldErrors((current) => ({ ...current, level: '' })); }} style={[s.levelTile, level === item.key && s.levelTileOn]} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: level === item.key }}><Text style={[s.levelText, level === item.key && s.levelTextOn]}>{item.label}</Text></TouchableOpacity>)}</AdaptiveGrid>{fieldErrors.level ? <Text style={s.inlineError}>{fieldErrors.level}</Text> : null}
              </PremiumCard>

              <SectionHeading title="Clinical Activity" subtitle="Assignment activity for this Spot Check" icon="pulse-outline" />
              <PremiumCard style={s.workloadCard}>
                <View style={s.workloadHero}><View><Text style={s.cardEyebrow}>ACTIVITY</Text><Text style={s.workloadActivityTitle}>{handled} of {total}</Text><Text style={s.workloadCaption}>Handled · Total</Text></View><View style={s.workloadGraphic}><Ionicons name="pulse-outline" size={28} color={appearance.color("#6651C7", 'info')} /></View></View>
                <AdaptiveGrid minItemWidth={125} maxColumns={2} gap={8} style={s.activityFields}><Field label="Handled" value={workloadHandled} onChangeText={(value: string) => { setWorkloadHandled(value); setFieldErrors((current) => ({ ...current, workloadHandled: '' })); }} error={fieldErrors.workloadHandled} placeholder="0" keyboardType="number-pad" /><Field label="Total" value={workloadTotal} onChangeText={setWorkloadTotal} placeholder="0" keyboardType="number-pad" /></AdaptiveGrid>
                {workloadPercent !== null ? <View style={s.activityProgress}><View style={s.track}><View style={[s.trackFill, { width: `${workloadPercent}%` as any }]} /></View><Text style={s.activityPercent}>{workloadPercent}%</Text></View> : null}
                
              </PremiumCard>
            </>}

            {step === 1 && <>
              <SectionHeading title="Comments" subtitle="Clinical feedback" icon="chatbox-ellipses-outline" />
              <NoteCard label="Assignment & Notes" value={educatorComments} onChangeText={(value: string) => { setEducatorComments(value); if (value.trim().length >= 10) setFieldErrors((current) => ({ ...current, feedback: '' })); }} error={fieldErrors.feedback} />
              <NoteCard label="Preceptor Recommendations" value={preceptorRecommendations} onChangeText={(value: string) => { setPreceptorRecommendations(value); if (value.trim().length >= 10) setFieldErrors((current) => ({ ...current, feedback: '' })); }} />
              <NoteCard label="Orientee Recommendations" value={precepteeRecommendations} onChangeText={(value: string) => { setPrecepteeRecommendations(value); if (value.trim().length >= 10) setFieldErrors((current) => ({ ...current, feedback: '' })); }} />
            </>}

            {step === 2 && <>
              <SectionHeading title="Review & submit" subtitle="Confirm before submit" icon="shield-checkmark-outline" />
              <PremiumCard style={s.reviewSummaryCard}>
                <View style={s.reviewSummaryTop}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.cardEyebrow}>READY TO SUBMIT</Text><Text style={s.reviewSummaryName}>{trainee?.displayName || 'Orientee'}</Text><Text style={s.reviewSummaryMeta}>{dateKey}{shift ? ` · ${shift}` : ''} · {clinicalPlacement}</Text></View><View style={s.reviewSignal}><Ionicons name="chatbox-ellipses-outline" size={25} color={appearance.color("#2B7655", 'success')} /></View></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Preceptor</Text><Text style={s.reviewInfoValue}>{selectedPreceptor?.displayName || 'Not selected'}</Text></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Training Context</Text><Text style={s.reviewInfoValue}>{months} months · {LEVELS.find((item) => item.key === level)?.label || level}</Text></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Clinical Activity</Text><Text style={s.reviewInfoValue}>{handled} handled · {total} total{workloadPercent !== null ? ` · ${workloadPercent}%` : ''}</Text></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Assignment & Notes</Text><Text style={s.reviewInfoValue} numberOfLines={4}>{educatorComments.trim() || 'No entry'}</Text></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Preceptor Recommendations</Text><Text style={s.reviewInfoValue} numberOfLines={4}>{preceptorRecommendations.trim() || 'No entry'}</Text></View>
                <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Orientee Recommendations</Text><Text style={s.reviewInfoValue} numberOfLines={4}>{precepteeRecommendations.trim() || 'No entry'}</Text></View>
              </PremiumCard>
            </>}
            {planCalendarOpen ? <DutySyncDateRangeCalendar mode="single" title="Scheduled Evaluation Date" singleDate={assessmentLocalDate(plannedDateKey)} fallbackDate={assessmentLocalDate(educationToday)} minimumDate={assessmentLocalDate(trainee?.startDate || '')} maximumDate={assessmentLocalDate(trainee?.finishDate || '')} onApplyDate={(date) => { setPlannedDateKey(assessmentDateKey(date)); setScheduleId(''); setPlanCalendarOpen(false); setContextEdited(true); }} onClose={() => setPlanCalendarOpen(false)} /> : null}
            {dateCalendarOpen && scheduleId ? <DutySyncDateRangeCalendar mode="single" title="Evaluation Date" subtitle="Within 2 days of the scheduled date" singleDate={assessmentLocalDate(dateKey)} fallbackDate={assessmentLocalDate(plannedDateKey)} minimumDate={assessmentLocalDate(shiftAssessmentDate(plannedDateKey,-2))} maximumDate={assessmentLocalDate(shiftAssessmentDate(plannedDateKey,2) > educationToday ? educationToday : shiftAssessmentDate(plannedDateKey,2))} onApplyDate={(date) => { setDateKey(assessmentDateKey(date)); setContextEdited(true); setDateCalendarOpen(false); }} onClose={() => setDateCalendarOpen(false)} /> : null}
          </View>
        </ScrollView>
        <View style={[s.sticky, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={s.stickyCounts}><Text style={s.stickyText}>Step <Text style={s.doneText}>{step + 1}</Text> of {STEPS.length}</Text><Text style={s.stickyText}>{STEPS[step]}</Text></View>
          <View style={s.stickyActions}>{step > 0 && <TouchableOpacity style={s.backAction} onPress={back} activeOpacity={0.86}><Ionicons name="chevron-back" size={18} color={appearance.color(colors.navy, 'text')} /><Text style={s.backActionText}>Back</Text></TouchableOpacity>}<TouchableOpacity style={[s.continueAction, (submitting || (step === 2 && viewAsPreview)) && s.actionDisabled]} onPress={() => step === 2 ? void submit() : next()} disabled={submitting || (step === 2 && viewAsPreview)} activeOpacity={0.86} accessibilityRole="button">{submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.continueText}>{step === 2 ? 'Submit Spot Check' : 'Continue'}</Text>}{!submitting && <Ionicons name={step === 2 ? 'checkmark-circle-outline' : 'arrow-forward'} size={18} color="#FFFFFF" />}</TouchableOpacity></View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function StepRail({ step }: { step: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <View style={s.stepRail}>
      {STEPS.map((label, index) => (
        <React.Fragment key={label}>
          <View style={s.stepCell}>
            <View style={[s.stepDot, index < step && s.stepDone, index === step && s.stepCurrent]}>
              {index < step ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : <Text style={[s.stepNumber, index === step && s.stepNumberOn]}>{index + 1}</Text>}
            </View>
            <Text style={[s.stepLabel, index === step && s.stepLabelOn]}>{label}</Text>
          </View>
          {index < STEPS.length - 1 && <View style={[s.stepLine, index < step && s.stepLineDone]} />}
        </React.Fragment>
      ))}
    </View>
  );
}

function IdentityRow({ label, value, meta, icon }: { label: string; value: string; meta?: string; icon: keyof typeof Ionicons.glyphMap }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <View style={s.identityRow}>
      <View style={s.identityIcon}><Ionicons name={icon} size={19} color={appearance.color("#6651C7", 'info')} /></View>
      <View style={{ flex: 1 }}><Text style={s.fieldLabel}>{label}</Text><Text style={s.identityValue}>{value}</Text>{!!meta && <Text style={s.identityMeta}>{meta}</Text>}</View>
    </View>
  );
}

function ReadOnlyContextField({ label, value, icon, helper }: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap; helper?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.readOnlyContext}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.readOnlyValue}>{value || 'Not available'}</Text>{!!helper && <Text style={s.readOnlyHelper}>{helper}</Text>}</View>
        <Ionicons name={icon} size={19} color={appearance.color(colors.navy, 'text')} />
      </View>
    </View>
  );
}

function ChoiceField({ label, value, options, open, onToggle, onSelect }: { label: string; value: string; options: string[]; open: boolean; onToggle: () => void; onSelect: (value: string) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  const unique = Array.from(new Set((options || []).filter(Boolean)));
  const disabled = unique.length === 0;
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TouchableOpacity style={[s.choiceControl, disabled && s.choiceDisabled]} onPress={onToggle} disabled={disabled} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ expanded: open, disabled }}>
        <Text numberOfLines={1} style={[s.choiceValue, !value && s.choicePlaceholder]}>{value || (disabled ? 'Not available in roster' : `Select ${label.toLowerCase()}`)}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={disabled ? appearance.color(colors.mutedText, 'secondary') : appearance.color(colors.navy, 'text')} />
      </TouchableOpacity>
      {open && unique.length > 0 && (
        <View style={s.choicePanel}>
          {unique.map((option) => (
            <TouchableOpacity key={option} style={[s.choiceOption, option === value && s.choiceOptionOn]} onPress={() => onSelect(option)} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: option === value }}>
              <Text style={[s.choiceOptionText, option === value && s.choiceOptionTextOn]} numberOfLines={2}>{option}</Text>
              {option === value && <Ionicons name="checkmark" size={16} color={appearance.color("#2B7655", 'success')} />}
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

function PreceptorField({ selected, candidates, query, open, onToggle, onQuery, onSelect, onClear }: { selected: EducatorDutyStaffOption | null; candidates: EducatorDutyStaffOption[]; query: string; open: boolean; onToggle: () => void; onQuery: (value: string) => void; onSelect: (item: EducatorDutyStaffOption) => void; onClear: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>Preceptor</Text>
      <TouchableOpacity style={s.choiceControl} onPress={onToggle} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        {selected ? (
          <View style={s.preceptorSelectedRow}>
            <Text numberOfLines={1} style={s.preceptorName}>{selected.displayName || selected.employeeId}</Text>
            {!!selected.employeeId && <View style={s.preceptorIdPill}><Text numberOfLines={1} style={s.preceptorIdText}>#{selected.employeeId}</Text></View>}
          </View>
        ) : (
          <Text numberOfLines={1} style={[s.choiceValue, s.choicePlaceholder]}>Select from on-duty staff</Text>
        )}
        <Ionicons name={open ? 'chevron-up' : 'people-outline'} size={18} color={appearance.color(colors.navy, 'text')} />
      </TouchableOpacity>
      {open && (
        <View style={s.preceptorPanel}>
          <View style={s.preceptorSearchRow}>
            <Ionicons name="search-outline" size={17} color={appearance.color(colors.mutedText, 'secondary')} />
            <TextInput value={query} onChangeText={onQuery} placeholder="Filter today's staff" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} style={s.preceptorSearchInput} autoCapitalize="none" autoCorrect={false} />
            {!!query && <TouchableOpacity onPress={() => onQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}><Ionicons name="close" size={17} color={appearance.color(colors.mutedText, 'secondary')} /></TouchableOpacity>}
          </View>
          {selected && <TouchableOpacity style={s.preceptorClear} onPress={onClear}><Text style={s.preceptorClearText}>Clear selection</Text></TouchableOpacity>}
          {candidates.length ? candidates.map((item) => {
            const context = [item.shift, item.section || item.unit].filter(Boolean).join(' · ');
            return (
              <TouchableOpacity key={`${item.employeeId}-${item.shift}-${item.unit}`} style={[s.preceptorRow, selected?.employeeId === item.employeeId && s.choiceOptionOn]} onPress={() => onSelect(item)} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: selected?.employeeId === item.employeeId }}>
                <View style={s.preceptorAvatar}><Ionicons name="person-outline" size={17} color={appearance.color("#6651C7", 'info')} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.preceptorCandidateHeader}>
                    <Text style={s.preceptorName} numberOfLines={1}>{item.displayName || item.employeeId}</Text>
                    {!!item.employeeId && <View style={s.preceptorIdPill}><Text numberOfLines={1} style={s.preceptorIdText}>#{item.employeeId}</Text></View>}
                  </View>
                  {!!context && <Text style={s.preceptorContext} numberOfLines={1}>{context}</Text>}
                </View>
                {selected?.employeeId === item.employeeId && <Ionicons name="checkmark-circle" size={19} color={appearance.color("#2B7655", 'success')} />}
              </TouchableOpacity>
            );
          }) : <Text style={s.noChoiceText}>No matching on-duty staff.</Text>}
        </View>
      )}
    </View>
  );
}
function Field({ label, value, onChangeText, placeholder, keyboardType, autoCapitalize, error }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={[s.textInput, !!error && s.fieldInputError]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={appearance.color(colors.mutedText, 'secondary')}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        maxLength={200}
      />
      {error ? <Text style={s.inlineError}>{error}</Text> : null}
    </View>
  );
}

function NoteCard({ label, helper, value, onChangeText, error }: { label: string; helper?: string; value: string; onChangeText: (text: string) => void; error?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.spotCheckEditor);
  const s = appearance.styles;
  return (
    <PremiumCard style={s.noteCard}>
      <Text style={s.noteLabel}>{label}</Text>
      {!!helper && <Text style={s.noteHelper}>{helper}</Text>}
      <TextInput
        style={[s.noteInput, !!error && s.fieldInputError]}
        value={value}
        onChangeText={onChangeText}
        placeholder="Add note"
        placeholderTextColor={appearance.color(colors.mutedText, 'secondary')}
        multiline
        textAlignVertical="top"
        maxLength={4000}
      />
      {error ? <Text style={s.inlineError}>{error}</Text> : null}
      <Text style={s.charCount}>{value.length}/4000</Text>
    </PremiumCard>
  );
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  shell: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  stepRail: { minHeight: 72, borderRadius: 22, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, marginBottom: 14 },
  stepCell: { flex: 1, minWidth: 0, alignItems: 'center', gap: 5 },
  stepDot: { width: 29, height: 29, borderRadius: 12, backgroundColor: '#EFEAE5', alignItems: 'center', justifyContent: 'center' },
  stepDone: { backgroundColor: '#3C9B73' },
  stepCurrent: { backgroundColor: colors.coral },
  stepNumber: { color: colors.mutedText, fontSize: 11, fontWeight: '900' },
  stepNumberOn: { color: '#FFFFFF' },
  stepLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  stepLabelOn: { color: colors.navy },
  stepLine: { flex: 0.45, height: 2, maxWidth: 42, minWidth: 8, backgroundColor: '#E7E0D8', marginBottom: 18 },
  stepLineDone: { backgroundColor: '#3C9B73' },
  errorCard: { minHeight: 48, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#FFD7D2', flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 13 },
  errorText: { flex: 1, color: '#A8433B', fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  surfaceCard: { marginBottom: 16 },
  identityRow: { flexDirection: 'row', gap: 11, alignItems: 'center', paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: '#F0ECE7', marginBottom: 12 },
  identityIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  identityValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 },
  identityMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  dateInputWrap: { minHeight: 52, flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingHorizontal: 13, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder },
  dateInput: { flex: 1, minHeight: 50, color: colors.text, fontSize: 14, fontWeight: '800', paddingVertical: 0 },
  contextSignal: { minHeight: 64, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: '#F5F3FF', borderWidth: 1, borderColor: '#E5E0FA', flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  contextSignalIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  contextSignalTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  contextSignalText: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  readOnlyContext: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 13, backgroundColor: '#F5F7FA', borderWidth: 1, borderColor: colors.lightBorder, marginTop: 5 },
  readOnlyValue: { color: colors.text, fontSize: 14, fontWeight: '900' },
  readOnlyHelper: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 1 },
  choiceControl: { minHeight: 51, borderRadius: 17, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 },
  choiceDisabled: { opacity: 0.72 },
  choiceValue: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13.5, fontWeight: '800' },
  choicePlaceholder: { color: colors.mutedText, fontWeight: '700' },
  choicePanel: { marginTop: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  choiceOption: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: '#F0ECE7' },
  choiceOptionOn: { backgroundColor: '#F0F8F3' },
  choiceOptionText: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  choiceOptionTextOn: { color: '#2B7655', fontWeight: '900' },
  preceptorPanel: { marginTop: 6, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', padding: 8 },
  preceptorSearchRow: { minHeight: 44, borderRadius: 14, backgroundColor: '#FBF8F4', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6 },
  preceptorSearchInput: { flex: 1, minWidth: 0, minHeight: 42, paddingVertical: 0, color: colors.text, fontSize: 12.5, fontWeight: '700' },
  preceptorClear: { minHeight: 38, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 6 },
  preceptorClearText: { color: '#B85247', fontSize: 11.5, fontWeight: '900' },
  preceptorRow: { minHeight: 58, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 9 },
  preceptorAvatar: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  preceptorName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  preceptorSelectedRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  preceptorCandidateHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  preceptorIdPill: { flexShrink: 0, maxWidth: '42%', minHeight: 24, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF3FA', borderWidth: 1, borderColor: '#DCE6F3' },
  preceptorIdText: { color: colors.navy, fontSize: 10.5, lineHeight: 14, fontWeight: '900' },
  preceptorContext: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 3 },
  noChoiceText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', textAlign: 'center', paddingVertical: 14 },
  fieldLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4 },
  levelLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4, marginTop: 4, marginBottom: 7 },
  levelTile: { minHeight: 46, borderRadius: 15, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  levelTileOn: { backgroundColor: '#F0EDFF', borderColor: '#CFC6F4' },
  levelText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '900', textAlign: 'center' },
  levelTextOn: { color: '#6651C7' },
  fieldValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 3 },
  twoCol: { flexDirection: 'row', gap: 9 },
  fieldWrap: { flex: 1, marginBottom: 11 },
  textInput: { minHeight: 49, borderRadius: 17, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, color: colors.text, fontSize: 13.5, fontWeight: '700', marginTop: 5 },
  workloadCard: { marginBottom: 16 },
  workloadHero: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardEyebrow: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  workloadActivityTitle: { color: colors.text, fontSize: 28, lineHeight: 33, fontWeight: '900', letterSpacing: 0, marginTop: 3 },
  workloadCaption: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  workloadGraphic: { width: 57, height: 57, borderRadius: 20, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  activityFields: { marginTop: 14 },
  activityProgress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2, marginBottom: 9 },
  track: { flex: 1, height: 9, borderRadius: 99, backgroundColor: '#EEE9E2', overflow: 'hidden' },
  activityPercent: { color: '#6651C7', fontSize: 11.5, fontWeight: '900' },
  trackFill: { height: '100%', borderRadius: 99, backgroundColor: '#6651C7' },
  fieldInputError: { borderColor: '#D88C84', backgroundColor: '#FFF8F7' },
  charCount: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'right', marginTop: 5 },
  inlineError: { color: '#B85247', fontSize: 11.5, fontWeight: '800', marginTop: -3, marginBottom: 5 },
  countCard: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  countCell: { flex: 1, minHeight: 64, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  countValue: { fontSize: 19, fontWeight: '900' },
  countLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 2 },
  domainCard: { marginBottom: 10 },
  domainHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10 },
  domainIcon: { width: 40, height: 40, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  domainCopy: { flex: 1, minWidth: 0 },
  domainTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  domainMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 3 },
  domainBody: { marginTop: 7, borderTopWidth: 1, borderTopColor: '#F0ECE7' },
  itemRow: { paddingVertical: 14 },
  itemDivider: { borderBottomWidth: 1, borderBottomColor: '#F0ECE7' },
  itemLabel: { color: colors.text, fontSize: 13, lineHeight: 18.5, fontWeight: '800' },
  assessmentActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  assessmentBtn: { flex: 1, minHeight: 44, borderRadius: 15, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  doneBtnOn: { backgroundColor: '#EEF8F1', borderColor: '#CFE8D8' },
  reviewBtnOn: { backgroundColor: '#FFF1EC', borderColor: '#F1D3CA' },
  assessmentBtnText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  reviewNoteInput: { minHeight: 57, borderRadius: 15, backgroundColor: '#FFF9F5', borderWidth: 1, borderColor: '#F1D3CA', paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontSize: 12.5, fontWeight: '700', marginTop: 9, textAlignVertical: 'top' },
  noteCard: { marginBottom: 11 },
  noteLabel: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  noteHelper: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  noteInput: { minHeight: 104, borderRadius: 17, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, paddingVertical: 11, color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 10 },
  reviewSummaryCard: { marginBottom: 11 },
  reviewSummaryTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  reviewSummaryName: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900', marginTop: 3 },
  reviewSummaryMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 3 },
  reviewSignal: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#EEF8F1', alignItems: 'center', justifyContent: 'center' },
  reviewNumberRow: { flexDirection: 'row', gap: 8, marginTop: 15 },
  summaryNumber: { flex: 1, minHeight: 68, borderRadius: 17, backgroundColor: '#FBF8F4', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  summaryNumberValue: { fontSize: 20, fontWeight: '900' },
  summaryNumberLabel: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.4, marginTop: 2, textAlign: 'center' },
  reviewInfoRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderTopWidth: 1, borderTopColor: '#F0ECE7', marginTop: 8, paddingTop: 8 },
  reviewInfoLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  reviewInfoValue: { color: colors.text, fontSize: 12, fontWeight: '900', maxWidth: '62%', textAlign: 'right' },
  decisionCard: { marginBottom: 8 },
  decisionTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 2 },
  decisionHelper: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 4 },
  decisionRow: { flexDirection: 'row', gap: 9, marginTop: 14 },
  decisionBtn: { flex: 1, minHeight: 54, borderRadius: 18, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  approveBtnOn: { backgroundColor: '#EEF8F1', borderColor: '#CFE8D8' },
  rejectBtnOn: { backgroundColor: '#FFF0EE', borderColor: '#F2CBC7' },
  decisionBtnText: { color: colors.mutedText, fontSize: 13.5, fontWeight: '900' },
  sticky: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFF9F2', borderTopWidth: 1, borderTopColor: '#E8E0D7', paddingHorizontal: 16, paddingTop: 9, shadowColor: '#061B35', shadowOffset: { width: 0, height: -8 }, shadowOpacity: 0.07, shadowRadius: 20, elevation: 8 },
  stickyCounts: { flexDirection: 'row', justifyContent: 'center', gap: 14, marginBottom: 7 },
  stickyText: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  doneText: { color: '#2B7655', fontWeight: '900' },
  reviewText: { color: '#B85247', fontWeight: '900' },
  stickyActions: { flexDirection: 'row', gap: 8 },
  backAction: { minHeight: 48, minWidth: 92, borderRadius: 17, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  backActionText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  continueAction: { flex: 1, minHeight: 48, borderRadius: 17, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  continueText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
  actionDisabled: { opacity: 0.45 },
});
