import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AdaptiveGrid from './components/AdaptiveGrid';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import Ionicons from './icons/DutySyncIonicons';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import type { SelectedCoverageTile } from './dashboard/coverage/coverageTypes';
import { buildEducationSummativeOnDutyOptions } from './educationOperations/educationTrainerDomain';
import { EducatorHubHero } from './educatorHub/EducatorHubUI';
import SummativePreceptorPicker from './educatorHub/SummativePreceptorPicker';
import { searchEducatorHubOrientees } from './educatorHub/educatorHubService';
import { formatSummativeClinicalPlacement } from './educatorHub/summativeClinicalPlacement';
import type { EducatorDutyContext, EducatorOnDutyTraineeOption, OrienteeHubRecord } from './educatorHub/educatorHubTypes';
import { calculateSummativeScore, SUMMATIVE_CRITERION_COUNT, SUMMATIVE_PERFORMANCE_RATINGS, SUMMATIVE_RATING_LABELS, SUMMATIVE_TEMPLATE_V1, type SummativeRating } from './educatorHub/summativeTemplateV1';
import { loadSummativeDutyContext, loadSummativeEducatorDetails, reviseSummativeEvaluation, submitSummativeEvaluation, planSummativeDate } from './educatorHub/summativeService';
import { assessmentDateWithinWindow, shiftAssessmentDate } from './educatorHub/scheduledAssessmentDate';
import type { SummativeEducatorDetails, SummativeLevel, SummativePreceptorOption } from './educatorHub/summativeTypes';
import { ScoreOrb } from './educatorHub/SummativeUI';
import { TraineeEventBadge } from './educatorHub/TraineeEventBadge';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { goBackOrFallback, useUnsavedChangesGuard, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { colors } from './theme';

const STEPS = ['Context', 'Evaluation', 'Notes', 'Review'] as const;
const LEVELS: Array<{ key: SummativeLevel; label: string }> = [
  { key: 'beginner', label: 'Beginner' }, { key: 'intermediate', label: 'Intermediate' }, { key: 'advanced', label: 'Advanced' },
];
const SUMMATIVE_FALLBACK = { name: 'EducatorEvaluationCenter' } as const;

function isoDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}
function dateIso(value: Date) {
  const year = value.getFullYear(); const month = String(value.getMonth() + 1).padStart(2, '0'); const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function monthsBetween(startIso: string, endIso: string) {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(startIso || '')) ? startIso.split('-').map(Number) : [];
  const end = /^\d{4}-\d{2}-\d{2}$/.test(String(endIso || '')) ? endIso.split('-').map(Number) : [];
  if (start.length !== 3 || end.length !== 3) return '';
  let months = ((end[0] - start[0]) * 12) + (end[1] - start[1]); if (end[2] < start[2]) months -= 1;
  return String(Math.max(0, Math.min(240, months)));
}
function localPreceptor(context: EducatorDutyContext | null, employeeId: string): SummativePreceptorOption | null {
  const row = (context?.preceptorCandidates || []).find((item) => String(item.employeeId || '').toLowerCase() === String(employeeId || '').toLowerCase());
  if (!row) return null;
  return { employeeDocumentId: '', employeeId: row.employeeId, displayName: row.displayName, email: row.email, role: '' };
}

export default function EducatorSummativeScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorEvaluationCenter', params: { user } });
  const blocked = session.isViewAsActive || session.isShowcaseActive;
  const evaluationId = String(route?.params?.evaluationId || '').trim(); const revising = !!evaluationId;
  const todayCoverageTile = (route?.params?.todayCoverageTile || null) as SelectedCoverageTile | null;
  const routeTodayOnDuty = (Array.isArray(route?.params?.todayOnDuty) ? route.params.todayOnDuty : []) as EducatorOnDutyTraineeOption[];
  const todayOnDuty = useMemo(() => routeTodayOnDuty.length ? routeTodayOnDuty : buildEducationSummativeOnDutyOptions(todayCoverageTile), [routeTodayOnDuty, todayCoverageTile]);
  const requestIdRef = useRef(`sum_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`);
  const [step, setStep] = useState(0);
  const [trainee, setTrainee] = useState<OrienteeHubRecord | null>((route?.params?.trainee as OrienteeHubRecord) || null);
  const [searchText, setSearchText] = useState(''); const [searching, setSearching] = useState(false); const [results, setResults] = useState<OrienteeHubRecord[]>([]);
  const [resolvingTrainee, setResolvingTrainee] = useState('');
  const [dutyContext, setDutyContext] = useState<EducatorDutyContext | null>(null); const [loadingContext, setLoadingContext] = useState(false);
  const todayDateKey = useMemo(() => buildDashboardTimeContext(new Date()).riyadhCalendarDateKey, []);
  const [dateKey, setDateKey] = useState(todayDateKey); const [calendarOpen, setCalendarOpen] = useState(false);
  const [plannedDateKey, setPlannedDateKey] = useState(todayDateKey);
  const [scheduleId, setScheduleId] = useState('');
  const [planCalendarOpen, setPlanCalendarOpen] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [shift, setShift] = useState(''); const [section, setSection] = useState(''); const [category, setCategory] = useState(''); const [unit, setUnit] = useState('');
  const [selectedPreceptor, setSelectedPreceptor] = useState<SummativePreceptorOption | null>(null); const [preceptorPickerOpen, setPreceptorPickerOpen] = useState(false);
  const [workloadHandled, setWorkloadHandled] = useState(''); const [workloadTotal, setWorkloadTotal] = useState(''); const [totalMonths, setTotalMonths] = useState('');
  const [level, setLevel] = useState<SummativeLevel | ''>(''); const [responses, setResponses] = useState<Record<string, SummativeRating>>({});
  const [criterionComments, setCriterionComments] = useState<Record<string, string>>({});
  const [educatorNoteAssignment, setEducatorNoteAssignment] = useState(''); const [preceptorRecommendations, setPreceptorRecommendations] = useState(''); const [precepteeRecommendations, setPrecepteeRecommendations] = useState('');
  const [dirty, setDirty] = useState(false); const [loadingExisting, setLoadingExisting] = useState(revising); const [submitting, setSubmitting] = useState(false); const [error, setError] = useState(''); const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<SummativeEducatorDetails | null>(null);
  const { allowNextExit } = useUnsavedChangesGuard(navigation, dirty);

  useEffect(() => {
    if (!revising || blocked) return;
    let active = true; setLoadingExisting(true);
    loadSummativeEducatorDetails(evaluationId).then(({ item, canRevise }) => {
      if (!active) return; if (!canRevise) throw new Error('This evaluation is not available for revision.');
      setExisting(item); setTrainee({ directoryId: item.directoryId, displayName: item.traineeName, orienteeId: item.orienteeId, kfmcEmail: item.precepteeEmail, level: item.level, startDate: '', finishDate: '', orienteeActive: true });
      setDateKey(item.dateKey); setShift(item.shift); setSection(item.section); setCategory(item.category); setUnit(item.unit);
      setSelectedPreceptor(item.preceptorEmployeeId ? { employeeDocumentId: item.preceptorEmployeeDocumentId || '', employeeId: item.preceptorEmployeeId, displayName: item.preceptorName || item.preceptorEmployeeId, email: item.preceptorEmail || '', role: '' } : null);
      setWorkloadHandled(String(item.workloadHandled ?? '')); setWorkloadTotal(String(item.workloadTotal ?? '')); setTotalMonths(String(item.totalMonths ?? '')); setLevel((item.level as SummativeLevel) || '');
      setResponses(item.responses || {}); setCriterionComments(item.criterionComments || {}); setEducatorNoteAssignment(item.educatorNoteAssignment || ''); setPreceptorRecommendations(item.preceptorRecommendations || ''); setPrecepteeRecommendations(item.precepteeRecommendations || ''); setError(''); setDirty(false);
    }).catch((loadError: any) => { if (active) setError('Could not load this evaluation. Please try again.'); }).finally(() => { if (active) setLoadingExisting(false); });
    return () => { active = false; };
  }, [blocked, evaluationId, revising]);

  useEffect(() => {
    if (revising || blocked || !trainee?.directoryId) return;
    let active = true; setLoadingContext(true); setError('');
    loadSummativeDutyContext(trainee.directoryId, dateKey).then(({ context }) => {
      if (!active) return;
      setDutyContext(context); setShift(context.shift || ''); setSection(context.section || ''); setCategory(context.category || ''); setUnit(context.unit || '');
      setSelectedPreceptor(localPreceptor(context, context.preceptorEmployeeId || ''));
      setTotalMonths(monthsBetween(trainee.startDate, dateKey)); setError('');
    }).catch((loadError: any) => {
      if (!active) return;
      setDutyContext(null); setShift(''); setSection(''); setCategory(''); setUnit(''); setSelectedPreceptor(null);
      setError("Could not load today's clinical details. Please try again.");
    }).finally(() => { if (active) setLoadingContext(false); });
    return () => { active = false; };
  }, [blocked, revising, trainee?.directoryId, dateKey]);

  const score = useMemo(() => calculateSummativeScore(responses), [responses]); const ratedCount = Object.keys(responses).length;
  const clinicalPlacement = useMemo(() => formatSummativeClinicalPlacement({ targetArea: dutyContext?.targetArea || section || category, expectedTrainerCode: dutyContext?.expectedTrainerCode, fallbackUnit: unit, fallbackSection: section, fallbackCategory: category }), [category, dutyContext?.expectedTrainerCode, dutyContext?.targetArea, section, unit]);
  function change<T>(setter: React.Dispatch<React.SetStateAction<T>>, value: T) { setter(value); setDirty(true); }
  async function runSearch() {
    const query = searchText.trim(); if (query.length < 2 || searching) return; Keyboard.dismiss(); setSearching(true);
    try { const response = await searchEducatorHubOrientees(query); setResults(response.items || []); setError(''); } catch (searchError: any) { setResults([]); setError('Could not search orientees. Please try again.'); } finally { setSearching(false); }
  }
  async function selectOnDutyTrainee(option: EducatorOnDutyTraineeOption) {
    const identity = String(option.rosterIdentity || '').trim();
    if (!identity || resolvingTrainee) return;
    setResolvingTrainee(identity); setError('');
    try {
      const response = await searchEducatorHubOrientees(identity);
      const items = response.items || [];
      const canonical = identity.toLowerCase();
      const exact = items.find((item) => String(item.orienteeId || '').trim().toLowerCase() === canonical || String(item.directoryId || '').trim().toLowerCase() === canonical) || (items.length === 1 ? items[0] : null);
      if (!exact) { setError('Could not resolve this roster orientee. Use search below.'); return; }
      selectTrainee({ ...exact, dutyContext: option.dutyContext });
    } catch (resolveError: any) {
      setError('Could not open this on-duty orientee. Please try again.');
    } finally { setResolvingTrainee(''); }
  }
  function selectTrainee(item: OrienteeHubRecord) { setScheduleId(''); setTrainee(item); setResults([]); setSearchText(''); setDutyContext(null); setShift(''); setSection(''); setCategory(''); setUnit(''); setSelectedPreceptor(null); setTotalMonths(monthsBetween(item.startDate, dateKey)); setDirty(true); }
  async function confirmScheduledDate() {
    if (!trainee?.directoryId || blocked || revising || planBusy) return;
    setPlanBusy(true); setError('');
    try {
      const result = await planSummativeDate(trainee.directoryId, plannedDateKey);
      setScheduleId(result.scheduleId);
      if (!assessmentDateWithinWindow(plannedDateKey, dateKey, todayDateKey)) {
        const lower = shiftAssessmentDate(plannedDateKey,-2);
        setDateKey(todayDateKey >= lower && todayDateKey <= result.maxDateKey ? todayDateKey : plannedDateKey);
      }
      setDirty(true);
    } catch { setError('Could not confirm the scheduled date. Please try again.'); }
    finally { setPlanBusy(false); }
  }
  function contextValidationErrors() {
    const nextErrors: Record<string, string> = {};
    if (!revising && (!scheduleId || !assessmentDateWithinWindow(plannedDateKey, dateKey, todayDateKey))) nextErrors.scheduled = 'Confirm the scheduled date and choose an evaluation date within two days.';
    const handled = Number(workloadHandled || 0); const total = Number(workloadTotal || 0); const months = Number(totalMonths || 0);
    if (!trainee) nextErrors.trainee = 'Select an orientee.';
    if (!selectedPreceptor) nextErrors.preceptor = 'Select the on-duty preceptor.';
    if (!level) nextErrors.level = 'Select the orientee level.';
    if (!Number.isFinite(handled) || handled < 0) nextErrors.workloadHandled = 'Enter a valid handled count.';
    if (!Number.isFinite(total) || total < 0) nextErrors.workloadTotal = 'Enter a valid total count.';
    if (Number.isFinite(handled) && Number.isFinite(total) && handled > total) nextErrors.workloadHandled = 'Handled cannot exceed total.';
    if (!Number.isFinite(months) || months < 0) nextErrors.totalMonths = 'Months in Training is invalid.';
    return nextErrors;
  }
  function evaluationValidationErrors() {
    const nextErrors: Record<string, string> = {};
    SUMMATIVE_TEMPLATE_V1.forEach((sectionItem) => sectionItem.criteria.forEach((criterion) => {
      const rating = responses[criterion.id];
      if (!rating) nextErrors[`rating:${criterion.id}`] = 'Rating required.';
      if ((rating === 'below_average' || rating === 'unacceptable') && !String(criterionComments[criterion.id] || '').trim()) nextErrors[`comment:${criterion.id}`] = 'Comment required for this rating.';
    }));
    return nextErrors;
  }
  function next() {
    setError('');
    if (step === 0) {
      const nextErrors = contextValidationErrors(); setFieldErrors(nextErrors);
      if (Object.keys(nextErrors).length) return;
      if (!revising && (!dutyContext || loadingContext)) { setError('Wait for roster duty context to finish loading.'); return; }
    }
    if (step === 1) {
      const nextErrors = evaluationValidationErrors(); setFieldErrors(nextErrors);
      if (Object.keys(nextErrors).length) return;
      if (score.ratedCount === 0) { setError('At least one evaluation point must be rated.'); return; }
    }
    setFieldErrors({}); setStep((value) => Math.min(STEPS.length - 1, value + 1));
  }
  function backStep() { if (step > 0) setStep((value) => value - 1); else goBackOrFallback(navigation, { name: SUMMATIVE_FALLBACK.name, params: { user } }); }

  async function submit() {
    if (!trainee || submitting) return;
    const contextErrors = contextValidationErrors();
    if (Object.keys(contextErrors).length) { setFieldErrors(contextErrors); setError(''); setStep(0); return; }
    if (!revising && (!dutyContext || loadingContext)) { setError('Wait for roster duty context to finish loading.'); setStep(0); return; }
    const evaluationErrors = evaluationValidationErrors();
    if (Object.keys(evaluationErrors).length) { setFieldErrors(evaluationErrors); setError(''); setStep(1); return; }
    if (score.ratedCount === 0) { setError('At least one evaluation point must be rated.'); setStep(1); return; }
    setSubmitting(true); setError('');
    try {
      let id = evaluationId;
      if (revising) {
        await reviseSummativeEvaluation(evaluationId, { responses, criterionComments, educatorNoteAssignment: educatorNoteAssignment.trim(), preceptorRecommendations: preceptorRecommendations.trim(), precepteeRecommendations: precepteeRecommendations.trim() });
      } else {
        const result = await submitSummativeEvaluation({
          clientRequestId: requestIdRef.current, directoryId: trainee.directoryId, dateKey, scheduleId, shift, section, category, unit,
          preceptorEmployeeDocumentId: selectedPreceptor?.employeeDocumentId || '', preceptorEmployeeId: selectedPreceptor?.employeeId || '',
          workloadHandled: Number(workloadHandled || 0), workloadTotal: Number(workloadTotal || 0), totalMonths: Number(totalMonths || 0), level: level as SummativeLevel, responses, criterionComments,
          educatorNoteAssignment: educatorNoteAssignment.trim(), preceptorRecommendations: preceptorRecommendations.trim(), precepteeRecommendations: precepteeRecommendations.trim(),
        }); id = result.evaluationId;
      }
      allowNextExit(); setDirty(false); navigation.replace('EducatorEvaluationDetails', { user, evaluationId: id });
    } catch (submitError: any) { setError('Could not save this evaluation. Please try again.'); } finally { setSubmitting(false); }
  }

  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title="Unavailable in preview" /></View></SafeAreaView>;
  if (loadingExisting) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /></View></SafeAreaView>;

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.shell}>
          <EducatorHubHero eyebrow="SUMMATIVE EVALUATION" title={revising ? 'Review Revision' : 'New Evaluation'} subtitle={trainee?.displayName || 'Select orientee'} onBack={backStep} />
          <AdaptiveGrid minItemWidth={70} maxColumns={4} gap={6} style={s.steps}>{STEPS.map((name, index) => <TouchableOpacity key={name} style={[s.step, index === step && s.stepActive, index < step && s.stepDone]} onPress={() => index <= step && setStep(index)} activeOpacity={0.85}><Text style={[s.stepNo, index === step && s.stepNoActive]}>{index < step ? '✓' : index + 1}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={[s.stepText, index === step && s.stepTextActive]}>{name}</Text></TouchableOpacity>)}</AdaptiveGrid>
          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          {step === 0 && !revising && <PremiumCard>
            <Text style={s.cardKicker}>SCHEDULED EVALUATION</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => setPlanCalendarOpen(true)} disabled={planBusy}><Text style={s.cardTitle}>Scheduled · {plannedDateKey}</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => void confirmScheduledDate()} disabled={planBusy || !!scheduleId || !trainee} style={{ padding: 12, backgroundColor: '#6651C7', borderRadius: 12, marginTop: 8 }}><Text style={{ color:'#FFFFFF', fontWeight:'700',textAlign:'center' }}>{scheduleId ? 'Scheduled date confirmed' : planBusy ? 'Confirming...' : 'Confirm scheduled date'}</Text></TouchableOpacity>
            {scheduleId ? <Text style={s.cardKicker}>Evaluation date · {dateKey} · ±2 days</Text> : null}
          </PremiumCard>}
          {step === 0 && <ContextStep fieldErrors={fieldErrors} revising={revising} trainee={trainee} todayOnDuty={todayOnDuty} resolvingTrainee={resolvingTrainee} onSelectOnDuty={selectOnDutyTrainee} searchText={searchText} setSearchText={setSearchText} searching={searching} results={results} onSearch={runSearch} onSelect={selectTrainee} loadingContext={loadingContext} dateKey={dateKey} onDate={() => { if (!revising && !scheduleId) { setError('Confirm scheduled date first.'); return; } setCalendarOpen(true); }} shift={shift} clinicalPlacement={clinicalPlacement} dutyContext={dutyContext} selectedPreceptor={selectedPreceptor} onPreceptorPicker={() => setPreceptorPickerOpen(true)} workloadHandled={workloadHandled} workloadTotal={workloadTotal} totalMonths={totalMonths} onWorkloadHandled={(v: string) => { change(setWorkloadHandled, v); setFieldErrors((current) => ({ ...current, workloadHandled: '' })); }} onWorkloadTotal={(v: string) => { change(setWorkloadTotal, v); setFieldErrors((current) => ({ ...current, workloadTotal: '' })); }} level={level} onLevel={(v: SummativeLevel) => { change(setLevel, v); setFieldErrors((current) => ({ ...current, level: '' })); }} />}
          {step === 1 && <EvaluationStep fieldErrors={fieldErrors} responses={responses} criterionComments={criterionComments} onRate={(id: string, rating?: SummativeRating) => { setResponses((current) => { const next = { ...current }; if (rating) next[id] = rating; else delete next[id]; return next; }); setFieldErrors((current) => ({ ...current, [`rating:${id}`]: '' })); if (rating !== 'below_average' && rating !== 'unacceptable') setCriterionComments((current) => { const next = { ...current }; delete next[id]; return next; }); setDirty(true); }} onComment={(id: string, value: string) => { setCriterionComments((current) => ({ ...current, [id]: value.slice(0, 200) })); if (value.trim()) setFieldErrors((current) => ({ ...current, [`comment:${id}`]: '' })); setDirty(true); }} />}
          {step === 2 && <NotesStep educatorNoteAssignment={educatorNoteAssignment} preceptorRecommendations={preceptorRecommendations} precepteeRecommendations={precepteeRecommendations} onEducator={(v: string) => change(setEducatorNoteAssignment, v)} onPreceptor={(v: string) => change(setPreceptorRecommendations, v)} onPreceptee={(v: string) => change(setPrecepteeRecommendations, v)} />}
          {step === 3 && <ReviewStep trainee={trainee} dateKey={dateKey} level={level} clinicalPlacement={clinicalPlacement} score={score} responses={responses} criterionComments={criterionComments} educatorNoteAssignment={educatorNoteAssignment} preceptorRecommendations={preceptorRecommendations} precepteeRecommendations={precepteeRecommendations} />}

          {planCalendarOpen && !revising ? <DutySyncDateRangeCalendar mode="single" title="Scheduled Evaluation Date" singleLabel="Scheduled date" singleDate={isoDate(plannedDateKey) || undefined} fallbackDate={isoDate(todayDateKey) || undefined} minimumDate={isoDate(trainee?.startDate || '') || undefined} maximumDate={isoDate(trainee?.finishDate || '') || undefined} applyLabel="Use scheduled date" onApplyDate={(date) => { setPlannedDateKey(dateIso(date)); setScheduleId(''); setPlanCalendarOpen(false); setDirty(true); }} onClose={() => setPlanCalendarOpen(false)} /> : null}
          {calendarOpen && !revising && scheduleId ? <DutySyncDateRangeCalendar mode="single" title="Evaluation Date" subtitle="Within 2 days of the scheduled date" singleLabel="Date" singleDate={isoDate(dateKey) || undefined} fallbackDate={isoDate(plannedDateKey) || undefined} minimumDate={isoDate(shiftAssessmentDate(plannedDateKey,-2)) || undefined} maximumDate={isoDate(shiftAssessmentDate(plannedDateKey,2) > todayDateKey ? todayDateKey : shiftAssessmentDate(plannedDateKey,2)) || undefined} applyLabel="Use Date" onApplyDate={(date) => { const nextDate = dateIso(date); setDateKey(nextDate); setDutyContext(null); setShift(''); setSection(''); setCategory(''); setUnit(''); setSelectedPreceptor(null); setDirty(true); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} /> : null}

          <View style={s.footer}><TouchableOpacity style={s.secondary} onPress={backStep} activeOpacity={0.85}><Text style={s.secondaryText}>{step === 0 ? 'Cancel' : 'Back'}</Text></TouchableOpacity>{step < 3 ? <TouchableOpacity style={s.primary} onPress={next} activeOpacity={0.87}><Text style={s.primaryText}>Continue</Text><Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></TouchableOpacity> : <TouchableOpacity style={[s.primary, submitting && s.disabled]} onPress={() => void submit()} disabled={submitting} activeOpacity={0.87}>{submitting ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={s.primaryText}>{revising ? 'Send Revision' : 'Submit Evaluation'}</Text><Ionicons name="checkmark" size={18} color="#FFFFFF" /></>}</TouchableOpacity>}</View>
        </View>
      </ScrollView>
      <SummativePreceptorPicker visible={preceptorPickerOpen} localCandidates={dutyContext?.preceptorCandidates || []} selectedEmployeeId={selectedPreceptor?.employeeId || ''} onClose={() => setPreceptorPickerOpen(false)} onSelect={(item) => { setSelectedPreceptor(item); setFieldErrors((current) => ({ ...current, preceptor: '' })); setDirty(true); }} />
    </SafeAreaView>
  );
}

function ContextStep(props: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles;
  return <View>
    {!props.trainee && !props.revising ? <>
      <PremiumCard><View style={s.cardHead}><View><Text style={s.cardKicker}>TODAY</Text><Text style={s.cardTitle}>On Duty Orientees</Text></View><View style={s.autoPill}><Text style={s.autoPillText}>{props.todayOnDuty.length}</Text></View></View>{props.todayOnDuty.length ? props.todayOnDuty.map((item: EducatorOnDutyTraineeOption) => { const resolving = props.resolvingTrainee === item.rosterIdentity; return <TouchableOpacity key={`${item.rosterIdentity}-${item.shiftCode}`} style={s.resultRow} onPress={() => void props.onSelectOnDuty(item)} disabled={!!props.resolvingTrainee} activeOpacity={0.84}><View style={s.avatar}><Text style={s.avatarText}>{item.displayName.slice(0, 1).toUpperCase()}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.resultName}>{item.displayName}</Text><TraineeEventBadge event={item.activeEvent} compact /><Text style={s.resultMeta}>{[item.shiftCode, formatSummativeClinicalPlacement({ targetArea: item.dutyContext.targetArea || item.dutyContext.section, expectedTrainerCode: item.dutyContext.expectedTrainerCode, fallbackUnit: item.dutyContext.unit, fallbackSection: item.dutyContext.section, fallbackCategory: item.dutyContext.category }), item.dutyContext.shift].filter(Boolean).join(' · ')}</Text>{item.dutyContext.trainerMatchStatus === 'unmatched' ? <Text style={s.unmatchedMeta}>Expected {item.dutyContext.expectedTrainerCode || 'preceptor'} · unavailable</Text> : null}</View>{resolving ? <ActivityIndicator size="small" color={appearance.color(colors.purple, 'info')} /> : <Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} />}</TouchableOpacity>; }) : <Text style={s.emptyInline}>No orientees are listed in today&apos;s 9D coverage.</Text>}</PremiumCard>
      <PremiumCard><Text style={s.cardTitle}>Find Orientee</Text><View style={s.searchRow}><TextInput value={props.searchText} onChangeText={props.setSearchText} placeholder="Name or orientee ID" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} style={s.searchInput} returnKeyType="search" onSubmitEditing={() => void props.onSearch()} /><TouchableOpacity style={s.searchBtn} onPress={() => void props.onSearch()} activeOpacity={0.85}>{props.searching ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="search" size={18} color="#FFFFFF" />}</TouchableOpacity></View>{props.results.map((item: OrienteeHubRecord) => <TouchableOpacity key={item.directoryId} style={s.resultRow} onPress={() => props.onSelect(item)} activeOpacity={0.84}><View style={s.avatar}><Text style={s.avatarText}>{item.displayName.slice(0, 1).toUpperCase()}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.resultName}>{item.displayName}</Text><Text style={s.resultMeta}>{item.orienteeId ? `ID ${item.orienteeId}` : ''}</Text><TraineeEventBadge event={item.activeEvent} compact /></View><Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} /></TouchableOpacity>)}</PremiumCard>{props.fieldErrors?.trainee ? <Text style={s.inlineFieldError}>{props.fieldErrors.trainee}</Text> : null}
    </> : null}
    {props.trainee ? <PremiumCard><View style={s.identity}><View style={s.avatarBig}><Text style={s.avatarBigText}>{props.trainee.displayName.slice(0, 1).toUpperCase()}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.identityName}>{props.trainee.displayName}</Text><Text style={s.identityMeta}>{props.trainee.orienteeId ? `ID ${props.trainee.orienteeId}` : ''}</Text><TraineeEventBadge event={props.trainee.activeEvent} compact /></View>{props.loadingContext ? <ActivityIndicator color={appearance.color(colors.purple, 'info')} /> : <Ionicons name="checkmark-circle" size={22} color={appearance.color(colors.sage, 'success')} />}</View></PremiumCard> : null}
    {props.trainee && <PremiumCard>
      <View style={s.cardHead}><View><Text style={s.cardKicker}>CLINICAL CONTEXT</Text><Text style={s.cardTitle}>Evaluation Context</Text></View></View>
      {props.revising ? <ReadRow label="Date" value={props.dateKey} /> : <TouchableOpacity style={s.dateSelector} onPress={props.onDate} activeOpacity={0.84}><View><Text style={s.dateSelectorLabel}>DATE</Text><Text style={s.dateSelectorValue}>{props.dateKey}</Text></View><View style={s.dateSelectorIcon}><Ionicons name="calendar-outline" size={18} color={appearance.color("#6651C7", 'info')} /></View></TouchableOpacity>}
      <AdaptiveGrid minItemWidth={132} maxColumns={2} gap={8} style={s.contextGrid}>
        <ContextTile icon="time-outline" label="Shift" value={props.shift} />
        <ContextTile icon="location-outline" label="Clinical Placement" value={props.clinicalPlacement} />
      </AdaptiveGrid>
      <TouchableOpacity style={s.preceptorCard} onPress={props.onPreceptorPicker} activeOpacity={0.85} disabled={props.revising} accessibilityRole="button">
        <View style={s.preceptorIcon}><Ionicons name="person-outline" size={19} color={appearance.color("#2B7655", 'success')} /></View><View style={s.preceptorCopy}><View style={s.preceptorLabelRow}><Text style={s.preceptorLabel}>PRECEPTOR</Text></View><Text numberOfLines={1} style={s.preceptorName}>{props.selectedPreceptor?.displayName || 'Select preceptor'}</Text>{props.selectedPreceptor?.employeeId ? <Text numberOfLines={1} style={s.preceptorMeta}>ID {props.selectedPreceptor.employeeId}</Text> : null}</View>{!props.revising ? <Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} /> : null}
      </TouchableOpacity>
      {props.fieldErrors?.preceptor ? <Text style={s.inlineFieldError}>{props.fieldErrors.preceptor}</Text> : null}
    </PremiumCard>}
    {props.trainee && <><PremiumCard><Text style={s.cardKicker}>TRAINING CONTEXT</Text><Text style={s.cardTitle}>Training Stage</Text><ContextTile icon="time-outline" label="Months in Training" value={String(props.totalMonths || '0')} />{props.revising ? <ReadRow label="Level" value={LEVELS.find((item) => item.key === props.level)?.label || props.level} /> : <><Text style={s.fieldLabel}>LEVEL</Text><AdaptiveGrid minItemWidth={88} maxColumns={3} gap={7}>{LEVELS.map((item) => <TouchableOpacity key={item.key} onPress={() => props.onLevel(item.key)} style={[s.levelTile, props.level === item.key && s.levelTileOn]} activeOpacity={0.84}><Text style={[s.levelText, props.level === item.key && s.levelTextOn]}>{item.label}</Text></TouchableOpacity>)}</AdaptiveGrid>{props.fieldErrors?.level ? <Text style={s.inlineFieldError}>{props.fieldErrors.level}</Text> : null}</>}</PremiumCard><PremiumCard><Text style={s.cardKicker}>CLINICAL ACTIVITY</Text><Text style={s.cardTitle}>Assignment Activity</Text>{props.revising ? <AdaptiveGrid minItemWidth={125} maxColumns={2} gap={8} style={s.formGrid}><ContextTile icon="pulse-outline" label="Handled" value={String(props.workloadHandled || '0')} /><ContextTile icon="analytics-outline" label="Total" value={String(props.workloadTotal || '0')} /></AdaptiveGrid> : <AdaptiveGrid minItemWidth={125} maxColumns={2} gap={8} style={s.formGrid}><NumberField label="Handled" value={props.workloadHandled} onChange={props.onWorkloadHandled} error={props.fieldErrors?.workloadHandled} /><NumberField label="Total" value={props.workloadTotal} onChange={props.onWorkloadTotal} error={props.fieldErrors?.workloadTotal} /></AdaptiveGrid>}</PremiumCard></>}
  </View>;
}

function ContextTile({ icon, label, value }: { icon: string; label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles; return <View style={s.contextTile}><View style={s.contextIcon}><Ionicons name={icon as any} size={15} color={appearance.color("#6651C7", 'info')} /></View><Text style={s.contextLabel}>{label.toUpperCase()}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={s.contextValue}>{value || 'Not available'}</Text></View>; }
function ReadRow({ label, value }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles; return <View style={s.readRow}><Text style={s.readLabel}>{label}</Text><Text style={s.readValue}>{value || '—'}</Text></View>; }
function NumberField({ label, value, onChange, error }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles; return <View><View style={[s.numberField, !!error && s.numberFieldError]}><Text style={s.numberLabel}>{label.toUpperCase()}</Text><TextInput value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} style={s.numberInput} /></View>{error ? <Text style={s.inlineFieldError}>{error}</Text> : null}</View>; }

function EvaluationStep({ fieldErrors, responses, criterionComments, onRate, onComment }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compactRatings = width < 600 || fontScale > 1.0;
  const [sectionIndex, setSectionIndex] = useState(0);
  const [infoCriterionId, setInfoCriterionId] = useState('');
  const activeSection = SUMMATIVE_TEMPLATE_V1[Math.max(0, Math.min(SUMMATIVE_TEMPLATE_V1.length - 1, sectionIndex))];
  const completed = Object.keys(responses).length;
  const progress = Math.round((completed / SUMMATIVE_CRITERION_COUNT) * 100);
  return <View>
    <PremiumCard>
      <View style={s.evaluationProgressHead}><View><Text style={s.cardKicker}>EVALUATION PROGRESS</Text><Text style={s.cardTitle}>{completed}/{SUMMATIVE_CRITERION_COUNT} completed</Text></View><View style={s.progressBadge}><Text style={s.progressBadgeText}>{progress}%</Text></View></View>
      <View style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` as any }]} /></View>
      <AdaptiveGrid minItemWidth={105} maxColumns={4} gap={7} style={s.sectionNav}>{SUMMATIVE_TEMPLATE_V1.map((section, index) => { const sectionDone = section.criteria.every((criterion) => !!responses[criterion.id]); const active = index === sectionIndex; return <TouchableOpacity key={section.id} style={[s.sectionNavTile, active && s.sectionNavTileOn]} onPress={() => setSectionIndex(index)} activeOpacity={0.84} accessibilityRole="button"><View style={[s.sectionNavDot, sectionDone && s.sectionNavDotDone, active && s.sectionNavDotOn]}>{sectionDone ? <Ionicons name="checkmark" size={13} color="#FFFFFF" /> : <Text style={[s.sectionNavNumber, active && s.sectionNavNumberOn]}>{index + 1}</Text>}</View><Text numberOfLines={2} style={[s.sectionNavText, active && s.sectionNavTextOn]}>{section.label}</Text></TouchableOpacity>; })}</AdaptiveGrid>
    </PremiumCard>
    <PremiumCard>
      <View style={s.sectionHead}><View style={s.sectionIcon}><Ionicons name="analytics-outline" size={16} color={appearance.color("#6651C7", 'info')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.sectionName}>{activeSection.label}</Text><Text style={s.sectionCount}>{activeSection.criteria.length} evaluation points</Text></View><Text style={s.sectionPosition}>{sectionIndex + 1}/{SUMMATIVE_TEMPLATE_V1.length}</Text></View>
      {activeSection.criteria.map((criterion) => { const selected = responses[criterion.id] as SummativeRating | undefined; const notApplicable = selected === 'not_applicable'; const lowRating = selected === 'below_average' || selected === 'unacceptable'; const comment = String(criterionComments[criterion.id] || ''); const infoOpen = infoCriterionId === criterion.id; const ratingError = fieldErrors?.[`rating:${criterion.id}`]; const commentError = fieldErrors?.[`comment:${criterion.id}`]; return <View key={criterion.id} style={s.criterion}>
        <View style={s.criterionHeading}><Text style={s.criterionTitle}>{criterion.label}</Text><TouchableOpacity style={[s.infoButton, infoOpen && s.infoButtonOn]} onPress={() => setInfoCriterionId(infoOpen ? '' : criterion.id)} activeOpacity={0.82} accessibilityRole="button" accessibilityLabel={`About ${criterion.label}`}><Ionicons name={infoOpen ? 'close' : 'information-circle-outline'} size={18} color={infoOpen ? '#FFFFFF' : appearance.color('#6651C7', 'info')} /></TouchableOpacity><TouchableOpacity style={[s.naToggle, notApplicable && s.naToggleOn]} onPress={() => onRate(criterion.id, notApplicable ? undefined : 'not_applicable')} activeOpacity={0.83} accessibilityRole="checkbox" accessibilityState={{ checked: notApplicable }}><Ionicons name={notApplicable ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={notApplicable ? '#FFFFFF' : appearance.color(colors.mutedText, 'secondary')} /><Text style={[s.naText, notApplicable && s.naTextOn]}>N/A</Text></TouchableOpacity></View>
        {infoOpen ? <View style={s.infoPanel}><Ionicons name="bulb-outline" size={17} color={appearance.color("#6651C7", 'info')} /><Text style={s.infoText}>{criterion.description}</Text></View> : null}
        <AdaptiveGrid minItemWidth={compactRatings ? 240 : 170} maxColumns={compactRatings ? 1 : 2} gap={7} style={s.ratingGrid}>{SUMMATIVE_PERFORMANCE_RATINGS.map((rating) => { const active = selected === rating; return <TouchableOpacity key={rating} style={[s.ratingChoice, active && s.ratingChoiceOn, notApplicable && s.ratingChoiceDisabled]} disabled={notApplicable} onPress={() => onRate(criterion.id, rating)} activeOpacity={0.83}><Text numberOfLines={1} style={[s.ratingChoiceText, active && s.ratingChoiceTextOn]}>{SUMMATIVE_RATING_LABELS[rating]}</Text></TouchableOpacity>; })}</AdaptiveGrid>
        {ratingError ? <Text style={s.inlineFieldError}>{ratingError}</Text> : null}
        {lowRating ? <View style={[s.commentField, !comment.trim() && s.commentFieldRequired]}><View style={s.requiredRow}><Ionicons name="alert-circle-outline" size={15} color={appearance.color("#B4483E", 'danger')} /><Text style={s.requiredText}>{commentError || `Required for ${SUMMATIVE_RATING_LABELS[selected as SummativeRating]}`}</Text></View><TextInput value={comment} onChangeText={(value) => onComment(criterion.id, value)} maxLength={200} placeholder="Add specific clinical context" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} multiline style={s.commentInput} /><Text style={s.commentCount}>{comment.length}/200</Text></View> : null}
      </View>; })}
      <View style={s.sectionFooter}><TouchableOpacity style={[s.sectionMove, sectionIndex === 0 && s.disabled]} disabled={sectionIndex === 0} onPress={() => setSectionIndex((value) => Math.max(0, value - 1))} activeOpacity={0.84}><Ionicons name="arrow-back" size={16} color={appearance.color(colors.navy, 'text')} /><Text style={s.sectionMoveText}>Previous Section</Text></TouchableOpacity><TouchableOpacity style={[s.sectionMove, s.sectionMovePrimary, sectionIndex === SUMMATIVE_TEMPLATE_V1.length - 1 && s.disabled]} disabled={sectionIndex === SUMMATIVE_TEMPLATE_V1.length - 1} onPress={() => setSectionIndex((value) => Math.min(SUMMATIVE_TEMPLATE_V1.length - 1, value + 1))} activeOpacity={0.84}><Text style={s.sectionMoveTextPrimary}>Next Section</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></TouchableOpacity></View>
    </PremiumCard>
  </View>;
}
function NotesStep({ educatorNoteAssignment, preceptorRecommendations, precepteeRecommendations, onEducator, onPreceptor, onPreceptee }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles; return <View><PremiumCard><Text style={s.cardTitle}>Assignment & Notes</Text><TextInput value={educatorNoteAssignment} onChangeText={onEducator} maxLength={4000} placeholder="Educator note or assignment" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} multiline style={s.textArea} /><Text style={s.charCount}>{educatorNoteAssignment.length}/4000</Text></PremiumCard><PremiumCard><Text style={s.cardTitle}>Preceptor Recommendations</Text><TextInput value={preceptorRecommendations} onChangeText={onPreceptor} maxLength={4000} placeholder="Recommendations from the preceptor perspective" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} multiline style={s.textArea} /><Text style={s.charCount}>{preceptorRecommendations.length}/4000</Text></PremiumCard><PremiumCard><Text style={s.cardTitle}>Orientee Recommendations</Text><TextInput value={precepteeRecommendations} onChangeText={onPreceptee} maxLength={4000} placeholder="Recommendations for the orientee" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} multiline style={s.textArea} /><Text style={s.charCount}>{precepteeRecommendations.length}/4000</Text></PremiumCard></View>; }
function ReviewStep({ trainee, dateKey, level, clinicalPlacement, score, responses, criterionComments, educatorNoteAssignment, preceptorRecommendations, precepteeRecommendations }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summativeEditor);
  const s = appearance.styles; return <View><PremiumCard><View style={s.reviewTop}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.cardKicker}>READY TO SUBMIT</Text><Text style={s.reviewName}>{trainee?.displayName || 'Orientee'}</Text><Text style={s.reviewMeta}>{dateKey} · {String(level || '').replace(/^./, (c) => c.toUpperCase())}</Text><Text style={s.reviewPlacement}>{clinicalPlacement}</Text></View><ScoreOrb value={score.percentageScore} /></View></PremiumCard>{SUMMATIVE_TEMPLATE_V1.map((section) => <PremiumCard key={section.id}><Text style={s.cardTitle}>{section.label}</Text>{section.criteria.map((criterion) => <View key={criterion.id} style={s.reviewCriterionWrap}><View style={s.reviewCriterion}><Text style={s.reviewCriterionLabel}>{criterion.label}</Text><Text style={s.reviewCriterionRating}>{SUMMATIVE_RATING_LABELS[responses[criterion.id] as SummativeRating] || 'Not rated'}</Text></View>{criterionComments[criterion.id] ? <Text style={s.reviewComment}>{criterionComments[criterion.id]}</Text> : null}</View>)}</PremiumCard>)}{educatorNoteAssignment ? <PremiumCard><Text style={s.cardTitle}>Assignment & Notes</Text><Text style={s.noteRead}>{educatorNoteAssignment}</Text></PremiumCard> : null}<PremiumCard><Text style={s.cardTitle}>Preceptor Recommendations</Text><Text style={s.noteRead}>{preceptorRecommendations || 'No recommendation entered.'}</Text></PremiumCard><PremiumCard><Text style={s.cardTitle}>Orientee Recommendations</Text><Text style={s.noteRead}>{precepteeRecommendations || 'No recommendation entered.'}</Text></PremiumCard></View>; }

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 }, shell: { width: '100%', maxWidth: 980, alignSelf: 'center' }, center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  steps: { marginTop: 10, marginBottom: 12 }, step: { minHeight: 58, borderRadius: 18, backgroundColor: '#F7F5F2', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }, stepActive: { backgroundColor: colors.navy }, stepDone: { backgroundColor: '#EAF6EF' }, stepNo: { color: colors.mutedText, fontSize: 10, fontWeight: '900' }, stepNoActive: { color: '#BFD5EA' }, stepText: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', marginTop: 3 }, stepTextActive: { color: '#FFFFFF' },
  error: { minHeight: 46, borderRadius: 16, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 12 }, errorText: { flex: 1, color: '#A8433B', fontSize: 12, fontWeight: '800' }, inlineFieldError: { color: '#A8433B', fontSize: 10.5, lineHeight: 15, fontWeight: '800', marginTop: 6 }, charCount: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'right', marginTop: 5 }, numberFieldError: { borderColor: '#D88C84', backgroundColor: '#FFF8F7' }, cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, cardKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }, cardTitle: { color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginBottom: 11 }, autoPill: { minHeight: 28, borderRadius: 999, backgroundColor: '#F0EDFF', paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 4 }, autoPillText: { color: '#6651C7', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.5 },
  searchRow: { minHeight: 54, flexDirection: 'row', gap: 8 }, searchInput: { flex: 1, minWidth: 0, borderRadius: 17, backgroundColor: '#F7F5F2', paddingHorizontal: 13, color: colors.text, fontSize: 13.5, fontWeight: '800' }, searchBtn: { width: 54, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, resultRow: { minHeight: 62, marginTop: 8, borderRadius: 18, backgroundColor: '#FAF8F5', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 9 }, avatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#6651C7', fontSize: 15, fontWeight: '900' }, resultName: { color: colors.text, fontSize: 13.5, fontWeight: '900' }, resultMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 }, identity: { flexDirection: 'row', alignItems: 'center', gap: 11 }, avatarBig: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, avatarBigText: { color: '#6651C7', fontSize: 19, fontWeight: '900' }, identityName: { color: colors.text, fontSize: 16, fontWeight: '900' }, identityMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  unmatchedMeta: { color: colors.coral, fontSize: 10.5, lineHeight: 14, fontWeight: '900', marginTop: 3 }, emptyInline: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', paddingVertical: 10 },
  dateSelector: { minHeight: 62, borderRadius: 19, backgroundColor: '#FBF9FF', borderWidth: 1, borderColor: '#DED8F6', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }, dateSelectorLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 }, dateSelectorValue: { color: colors.navy, fontSize: 14.5, fontWeight: '900', marginTop: 2 }, dateSelectorIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, contextGrid: { marginTop: 2, marginBottom: 9 }, contextTile: { minHeight: 78, borderRadius: 18, backgroundColor: '#F8F7F5', borderWidth: 1, borderColor: '#EEEAE4', padding: 10 }, contextIcon: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, contextLabel: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.55, marginTop: 6 }, contextValue: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 1 },
  preceptorCard: { minHeight: 78, borderRadius: 20, backgroundColor: '#F1F8F4', borderWidth: 1, borderColor: '#DCEDE3', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 }, preceptorIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#E2F2E8', alignItems: 'center', justifyContent: 'center' }, preceptorCopy: { flex: 1, minWidth: 0 }, preceptorLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, preceptorLabel: { color: '#51715E', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.6 }, matchPill: { minHeight: 20, borderRadius: 999, backgroundColor: '#D8EEDF', paddingHorizontal: 6, justifyContent: 'center' }, matchPillText: { color: '#2B7655', fontSize: 7.5, fontWeight: '900', letterSpacing: 0.35 }, preceptorName: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 3 }, preceptorMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  readRow: { minHeight: 55, borderRadius: 17, backgroundColor: '#F7F5F2', paddingHorizontal: 12, justifyContent: 'center', marginBottom: 8 }, readLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 }, readValue: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 2 }, fieldLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.6, marginTop: 13, marginBottom: 7 }, formGrid: { marginTop: 5 }, numberField: { minHeight: 75, borderRadius: 18, backgroundColor: '#F8F7F5', borderWidth: 1, borderColor: '#EEEAE4', paddingHorizontal: 10, paddingTop: 9 }, numberLabel: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.45 }, numberInput: { flex: 1, color: colors.navy, fontSize: 18, fontWeight: '900', paddingVertical: 3 }, levelTile: { minHeight: 48, borderRadius: 16, backgroundColor: '#F7F5F2', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 }, levelTileOn: { backgroundColor: colors.navy }, levelText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '900' }, levelTextOn: { color: '#FFFFFF' },
  evaluationProgressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }, progressBadge: { minWidth: 52, minHeight: 38, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }, progressBadgeText: { color: '#6651C7', fontSize: 12, fontWeight: '900' }, progressTrack: { height: 8, borderRadius: 999, backgroundColor: '#ECE8F9', overflow: 'hidden', marginTop: 2, marginBottom: 12 }, progressFill: { height: '100%', borderRadius: 999, backgroundColor: '#6651C7' }, sectionNav: { marginTop: 2 }, sectionNavTile: { minHeight: 66, borderRadius: 17, backgroundColor: '#F8F7F5', borderWidth: 1, borderColor: '#EEEAE4', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 7 }, sectionNavTileOn: { backgroundColor: colors.navy, borderColor: colors.navy }, sectionNavDot: { width: 25, height: 25, borderRadius: 9, backgroundColor: '#ECE9E4', alignItems: 'center', justifyContent: 'center', marginBottom: 5 }, sectionNavDotDone: { backgroundColor: '#3C9B73' }, sectionNavDotOn: { backgroundColor: 'rgba(255,255,255,0.16)' }, sectionNavNumber: { color: colors.mutedText, fontSize: 10, fontWeight: '900' }, sectionNavNumberOn: { color: '#FFFFFF' }, sectionNavText: { color: colors.mutedText, fontSize: 9.5, lineHeight: 12, textAlign: 'center', fontWeight: '900' }, sectionNavTextOn: { color: '#FFFFFF' }, sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 4 }, sectionIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, sectionName: { color: colors.text, fontSize: 16, fontWeight: '900' }, sectionCount: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 }, sectionPosition: { color: colors.purple, fontSize: 11, fontWeight: '900' }, criterion: { borderTopWidth: 1, borderTopColor: '#EEEAE4', paddingTop: 12, marginTop: 10 }, criterionHeading: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }, criterionTitle: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '900' }, infoButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, infoButtonOn: { backgroundColor: '#6651C7' }, infoPanel: { minHeight: 54, borderRadius: 15, backgroundColor: '#F7F4FF', borderWidth: 1, borderColor: '#E1DAFF', flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, marginBottom: 9 }, infoText: { flex: 1, color: '#4D4668', fontSize: 11.2, lineHeight: 17, fontWeight: '700' }, naToggle: { minWidth: 66, minHeight: 44, borderRadius: 15, backgroundColor: '#F1EFEC', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 9 }, naToggleOn: { backgroundColor: colors.navy }, naText: { color: colors.mutedText, fontSize: 11, fontWeight: '900' }, naTextOn: { color: '#FFFFFF' }, ratingGrid: { marginBottom: 2 }, ratingChoice: { minHeight: 52, borderRadius: 15, backgroundColor: '#F7F5F2', borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 5 }, ratingChoiceOn: { backgroundColor: '#F0EDFF', borderColor: '#B9AEDF' }, ratingChoiceDisabled: { opacity: 0.42 }, ratingChoiceText: { color: colors.mutedText, fontSize: 11.2, lineHeight: 15, textAlign: 'center', fontWeight: '900' }, ratingChoiceTextOn: { color: '#5C49B5' }, commentField: { minHeight: 74, borderRadius: 16, backgroundColor: '#F8F7F5', borderWidth: 1, borderColor: '#EEEAE4', marginTop: 8, paddingHorizontal: 10, paddingTop: 7, paddingBottom: 5 }, commentFieldRequired: { borderColor: '#E6AAA3', backgroundColor: '#FFF8F6' }, requiredRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 }, requiredText: { color: '#A8433B', fontSize: 10.5, fontWeight: '900' }, commentInput: { minHeight: 44, color: colors.text, fontSize: 12, lineHeight: 17, fontWeight: '700', padding: 0, textAlignVertical: 'top' }, commentCount: { alignSelf: 'flex-end', color: colors.mutedText, fontSize: 9, fontWeight: '800' },
  sectionFooter: { flexDirection: 'row', gap: 8, marginTop: 14 }, sectionMove: { flex: 1, minHeight: 48, borderRadius: 16, backgroundColor: '#F0EEEA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 }, sectionMovePrimary: { backgroundColor: colors.navy }, sectionMoveText: { color: colors.navy, fontSize: 10.8, fontWeight: '900' }, sectionMoveTextPrimary: { color: '#FFFFFF', fontSize: 10.8, fontWeight: '900' }, textArea: { minHeight: 130, borderRadius: 19, backgroundColor: '#F8F7F5', color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700', padding: 12, textAlignVertical: 'top' }, reviewTop: { minHeight: 128, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, reviewName: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900', marginTop: 3 }, reviewMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 4 }, reviewPlacement: { color: colors.purple, fontSize: 11, lineHeight: 16, fontWeight: '900', marginTop: 6 }, reviewCriterionWrap: { borderTopWidth: 1, borderTopColor: '#EEEAE4', paddingVertical: 9 }, reviewCriterion: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 9 }, reviewCriterionLabel: { flex: 1, color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '800' }, reviewCriterionRating: { maxWidth: '42%', color: colors.purple, fontSize: 10.5, fontWeight: '900', textAlign: 'right' }, reviewComment: { color: colors.mutedText, fontSize: 10.8, lineHeight: 16, fontWeight: '700', marginTop: 5 }, noteRead: { color: colors.text, fontSize: 12.5, lineHeight: 19, fontWeight: '700' },
  footer: { flexDirection: 'row', gap: 9, marginTop: 4 }, secondary: { flex: 0.38, minHeight: 54, borderRadius: 18, backgroundColor: '#F1EFEC', alignItems: 'center', justifyContent: 'center' }, secondaryText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' }, primary: { flex: 1, minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12 }, primaryText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' }, disabled: { opacity: 0.55 },
});
