import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';

import Ionicons from '../icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import { colors } from '../theme';
import { APP_HOME_FALLBACK, goBackOrFallback, useAndroidNoHistoryBackFallback } from '../navigation/navigationBackPolicy';
import { useAppSession } from '../session/AppSessionContext';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import {
  loadDailyClinicalProgressHome,
  loadDailyClinicalOwnHistory,
  openDailyClinicalProgress,
  saveDailyClinicalProgressDraft,
  submitDailyClinicalProgress,
} from '../educatorHub/educatorHubService';
import type { DailyClinicalHomeData, DailyClinicalProgressRecord } from './dailyClinicalProgressTypes';
import DailyClinicalProgressTimeline from './DailyClinicalProgressTimeline';
import DailyClinicalIdentityStrip from './DailyClinicalIdentityStrip';
import { currentEducationMonth, shiftEducationMonth } from '../educatorHub/DailyPreceptorMonitoringWorkspace';

const DOMAIN = require('../../functions/shared/domain/dailyClinicalProgress');
const MIN_NOTE_CHARACTERS = Number(DOMAIN.MIN_NOTE_CHARACTERS || 50);
const MAX_NOTE_CHARACTERS = Number(DOMAIN.MAX_NOTE_CHARACTERS || 500);
const EDITABLE = new Set(['draft', 'returned_to_trainee']);
const STATUS_LABELS: Record<string, string> = {
  draft: 'In progress',
  returned_to_trainee: 'Returned for update',
  pending_trainer: 'With preceptor',
  returned_to_trainer: 'Preceptor review',
  pending_educator: 'With educator',
  finalized: 'Completed',
};

type WizardStep =
  | { key: 'today'; title: string }
  | { key: 'exposure'; title: string; section: any }
  | { key: 'education'; title: string }
  | { key: 'reflection'; title: string }
  | { key: 'review'; title: string };

export default function DailyClinicalProgressScreen(props: any) {
  if (props.route?.params?.historyOnly) return <OwnDailyHistory navigation={props.navigation} />;
  return <DailyClinicalEntryScreen {...props} />;
}
function OwnDailyHistory({ navigation }: any) {
  const ui = useDutySyncUI(); const color = useAppearanceColor();
  const [month, setMonth] = useState(currentEducationMonth); const [items, setItems] = useState<Awaited<ReturnType<typeof loadDailyClinicalOwnHistory>>['items']>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(false); const [refresh, setRefresh] = useState(0);
  useEffect(() => { let active = true; setLoading(true); setItems([]); setError(false); loadDailyClinicalOwnHistory(month).then(result => { if (active) setItems(result.items || []); }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [month, refresh]);
  const text = color(colors.text, 'text'); const accent = color(colors.purple, 'violet');
  return <SafeAreaView style={ui.screen} edges={['top','bottom']}><ScrollView contentContainerStyle={{padding:16,gap:12}}><PremiumCard style={{gap:12}}><TouchableOpacity accessibilityLabel="Go back" onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} style={{minHeight:44}}><Ionicons name="chevron-back" size={22} color={accent}/></TouchableOpacity><Text style={{color:text,fontSize:25,fontWeight:'900'}}>Daily Evaluation History</Text><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><TouchableOpacity accessibilityLabel="Previous month" onPress={() => setMonth(m=>shiftEducationMonth(m,-1))} style={{padding:12}}><Ionicons name="chevron-back" size={22} color={accent}/></TouchableOpacity><Text style={{color:text,fontWeight:'800'}}>{month}</Text><TouchableOpacity accessibilityLabel="Next month" disabled={month>=currentEducationMonth()} onPress={() => setMonth(m=>shiftEducationMonth(m,1))} style={{padding:12}}><Ionicons name="chevron-forward" size={22} color={accent}/></TouchableOpacity></View></PremiumCard>{loading ? <ActivityIndicator color={accent}/> : error ? <TouchableOpacity onPress={()=>setRefresh(v=>v+1)}><Text style={{color:text}}>Could not load history. Tap to retry.</Text></TouchableOpacity> : !items.length ? <EmptyBox title="No submitted evaluations" subtitle="Your submitted records remain available here."/> : items.map(item=><TouchableOpacity key={item.id} accessibilityRole="button" onPress={()=>navigation.push('DailyClinicalProgress',{dateKey:item.dateKey,historyOnly:false})}><PremiumCard style={{gap:5}}><Text style={{color:text,fontSize:17,fontWeight:'800'}}>{item.dateKey} · {STATUS_LABELS[item.status]}</Text><Text style={{color:text}}>{item.trackLabel || item.area}</Text><Text style={{color:color(colors.mutedText,'secondary')}}>{item.trainerName || 'Educator review'}{item.trainerEmployeeId ? ` · ID ${item.trainerEmployeeId}` : ''}</Text></PremiumCard></TouchableOpacity>)}</ScrollView></SafeAreaView>;
}
function DailyClinicalEntryScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const ui = useDutySyncUI();
  const requestedDateKey = String(route?.params?.dateKey || '').trim();
  const focused = useIsFocused();
  const session = useAppSession();
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  useAndroidNoHistoryBackFallback(navigation, APP_HOME_FALLBACK);
  const { width } = useWindowDimensions();
  const compact = width < 390;
  const [home, setHome] = useState<DailyClinicalHomeData | null>(null);
  const [record, setRecord] = useState<DailyClinicalProgressRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stepIndex, setStepIndex] = useState(0);
  const [statistics, setStatistics] = useState<Record<string, number>>({});
  const [education, setEducation] = useState<Record<string, number>>({});
  const [observationOnly, setObservationOnly] = useState(false);
  const [shiftSatisfaction, setShiftSatisfaction] = useState(0);
  const [reflection, setReflection] = useState('');
  const savedFingerprintRef = useRef('');
  const latestFingerprintRef = useRef('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoSaveState, setAutoSaveState] = useState<'saved' | 'saving' | 'error'>('saved');

  const draftFingerprint = useCallback((value: { statistics: Record<string, number>; education: Record<string, number>; observationOnly: boolean; shiftSatisfaction: number; reflection: string }) => JSON.stringify(value), []);

  const hydrate = useCallback((value: DailyClinicalProgressRecord | null) => {
    setRecord(value);
    if (!value) return;
    setStatistics(value.statistics || {});
    setEducation(value.education || {});
    setObservationOnly(value.observationOnly === true);
    setShiftSatisfaction(Math.max(0, Math.min(5, Number(value.shiftSatisfaction || 0))));
    setReflection(value.traineeReflection || '');
    const fingerprint = draftFingerprint({ statistics: value.statistics || {}, education: value.education || {}, observationOnly: value.observationOnly === true, shiftSatisfaction: Math.max(0, Math.min(5, Number(value.shiftSatisfaction || 0))), reflection: value.traineeReflection || '' });
    savedFingerprintRef.current = fingerprint;
    latestFingerprintRef.current = fingerprint;
    setAutoSaveState('saved');
  }, [draftFingerprint]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await loadDailyClinicalProgressHome(requestedDateKey);
      setHome(data);
      hydrate(data.record || null);
      setError('');
    } catch (nextError: any) {
      console.log('Daily Statistics load error:', nextError); setError('Could not load Daily Statistics and Evaluation.');
    } finally {
      setLoading(false);
    }
  }, [hydrate, requestedDateKey]);

  useEffect(() => {
    if (focused) void load();
  }, [focused, load]);

  const area = record?.area || home?.context?.area || '';
  const trackId = record?.trackId || home?.context?.trackId || '';
  const template = useMemo(() => DOMAIN.getDailyClinicalTemplate(area, trackId), [area, trackId]);
  const requiresTrainer = record?.requiresTrainer ?? home?.context?.requiresTrainer ?? true;
  const steps = useMemo<WizardStep[]>(() => {
    const exposure = (template?.sections || []).map((section: any) => ({ key: 'exposure' as const, title: section.label, section }));
    return [
      { key: 'today', title: 'Today' },
      ...exposure,
      { key: 'education', title: 'Education & shift' },
      { key: 'reflection', title: 'Orientee Comment' },
      { key: 'review', title: 'Review' },
    ];
  }, [template]);
  const currentStep = steps[Math.min(stepIndex, Math.max(0, steps.length - 1))];
  const recordEditable = !!record && EDITABLE.has(record.status);
  const currentFingerprint = useMemo(() => draftFingerprint({ statistics, education, observationOnly, shiftSatisfaction, reflection }), [draftFingerprint, education, observationOnly, reflection, shiftSatisfaction, statistics]);
  latestFingerprintRef.current = currentFingerprint;

  const ensureRecord = useCallback(async () => {
    if (record) return record;
    if (viewAsPreview) return null;
    setSaving(true);
    try {
      const result = await openDailyClinicalProgress(requestedDateKey);
      setHome((current) => current
        ? { ...current, context: result.context, record: result.record }
        : { todayDateKey: result.record.dateKey, context: result.context, record: result.record });
      hydrate(result.record);
      setError('');
      return result.record;
    } catch (nextError: any) {
      console.log('Daily Statistics start error:', nextError); setError('Could not start Daily Statistics and Evaluation.');
      return null;
    } finally {
      setSaving(false);
    }
  }, [hydrate, record, viewAsPreview, requestedDateKey]);

  const persist = useCallback(async (target: DailyClinicalProgressRecord | null, options: { silent?: boolean } = {}) => {
    if (!target || !EDITABLE.has(target.status) || viewAsPreview) return target;
    const fingerprintAtStart = latestFingerprintRef.current;
    if (!options.silent) setSaving(true);
    else setAutoSaveState('saving');
    try {
      const result = await saveDailyClinicalProgressDraft({
        recordId: target.id,
        statistics,
        education,
        observationOnly,
        shiftSatisfaction,
        traineeReflection: reflection,
        expectedRevision: target.revision,
      });
      savedFingerprintRef.current = fingerprintAtStart;
      if (latestFingerprintRef.current === fingerprintAtStart) hydrate(result.record);
      else setRecord(result.record);
      setAutoSaveState('saved');
      setError('');
      return result.record;
    } catch (nextError: any) {
      console.log('Daily Statistics save error:', nextError);
      setAutoSaveState('error');
      if (!options.silent) setError('Could not save your progress.');
      return null;
    } finally {
      if (!options.silent) setSaving(false);
    }
  }, [education, hydrate, observationOnly, reflection, shiftSatisfaction, statistics, viewAsPreview]);

  useEffect(() => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    if (!record || !recordEditable || viewAsPreview || currentFingerprint === savedFingerprintRef.current) return undefined;
    autoSaveTimerRef.current = setTimeout(() => {
      void persist(record, { silent: true });
    }, 1100);
    return () => { if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current); };
  }, [currentFingerprint, persist, record, recordEditable, viewAsPreview]);


  async function goNext() {
    if (viewAsPreview) {
      setStepIndex((value) => Math.min(value + 1, steps.length - 1));
      return;
    }
    let current = record;
    if (!current) current = await ensureRecord();
    if (!current) return;
    if (EDITABLE.has(current.status)) {
      if (autoSaveTimerRef.current) { clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
      const saved = await persist(current);
      if (!saved) return;
    }
    setStepIndex((value) => Math.min(value + 1, steps.length - 1));
  }

  async function submit() {
    if (!record || saving || viewAsPreview) return;
    if (autoSaveTimerRef.current) { clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    if (!Number.isFinite(shiftSatisfaction) || shiftSatisfaction < 1 || shiftSatisfaction > 5) {
      setError('Select Shift Satisfaction from 1 to 5 before submitting.');
      setStepIndex(Math.max(0, steps.findIndex((entry) => entry.key === 'education')));
      return;
    }
    const reflectionLength = reflection.trim().length;
    if (reflectionLength < MIN_NOTE_CHARACTERS || reflectionLength > MAX_NOTE_CHARACTERS) {
      setError(`Orientee Comment must be ${MIN_NOTE_CHARACTERS}–${MAX_NOTE_CHARACTERS} characters.`);
      setStepIndex(Math.max(0, steps.findIndex((entry) => entry.key === 'reflection')));
      return;
    }
    const saved = await persist(record);
    if (!saved) return;
    setSaving(true);
    try {
      const result = await submitDailyClinicalProgress(saved.id, saved.revision);
      hydrate(result.record);
      setStepIndex(0);
      setError('');
      Alert.alert(
        'Submitted',
        result.record.requiresTrainer
          ? `Your Daily Statistics and Evaluation is now with ${result.record.trainerName || 'your preceptor'}.`
          : 'Your Daily Statistics and Evaluation is now with the Educator for final review.',
      );
    } catch (nextError: any) {
      console.log('Daily Statistics submit error:', nextError); setError('Could not submit Daily Statistics and Evaluation.');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !home) {
    return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={styles.center}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /></View></SafeAreaView>;
  }

  if (!record && !home?.context?.eligible) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={styles.centerPad}>
          <EmptyBox title="Daily Statistics and Evaluation" subtitle={home?.context?.reason || error || 'Not available for today.'} />
          <TouchableOpacity style={styles.homeButton} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}>
            <Text style={styles.homeButtonText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!record) {
    const context = home?.context;
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={styles.launchScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.shell}>
            <LinearGradient colors={['#0B2946', '#185A70', '#153B5D']} style={styles.launchHero}>
              <View style={styles.heroOrbA} /><View style={styles.heroOrbB} />
              <TouchableOpacity style={styles.back} hitSlop={2} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity>
              <View style={styles.launchIcon}><Ionicons name="pulse-outline" size={28} color="#DFF8F4" /></View>
              <Text style={styles.kicker}>TODAY'S JOURNEY</Text>
              <Text style={styles.launchTitle}>Daily Statistics and Evaluation</Text>
              <Text style={styles.launchSubtitle}>Complete today’s clinical record in a few guided steps.</Text>
              <View style={styles.launchMetaRow}>
                <MetaPill icon="layers-outline" text={context?.areaLabel || 'Clinical placement'} />
                <MetaPill icon="time-outline" text={context?.shiftCode || context?.shift || 'Today'} />
              </View>
            </LinearGradient>
            {!!error && <ErrorBanner text={error} />}
            <DailyClinicalIdentityStrip
              orienteeName={context?.traineeName || 'Orientee'}
              preceptorName={context?.trainerName || ''} preceptorEmployeeId={context?.trainerEmployeeId}
              assignedEducatorName={context?.assignedEducatorName || ''}
              requiresTrainer={context?.requiresTrainer !== false}
              compact={compact}
            />
            <View style={{ height: 10 }} />
            <PremiumCard>
              <Text style={styles.cardKicker}>TODAY'S REVIEW</Text>
              <Text style={styles.cardTitle}>{context?.trackLabel || context?.areaLabel}</Text>
              <Journey requiresTrainer={context?.requiresTrainer !== false} status="draft" />
              {!viewAsPreview ? <TouchableOpacity style={styles.primary} onPress={() => void ensureRecord()} disabled={saving} activeOpacity={0.86}>
                {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.primaryText}>Start today</Text><Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></>}
              </TouchableOpacity> : null}
            </PremiumCard>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const status = STATUS_LABELS[record.status] || record.status;
  const trackLabel = record.trackLabel || (record.area === 'ambulatory' ? 'Ambulatory' : record.area === 'gc' ? 'General Care' : 'Critical Care');

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.shell}>
          <LinearGradient colors={['#082642', '#17556C', '#17314F']} style={styles.hero}>
            <View style={styles.heroOrbA} /><View style={styles.heroOrbB} />
            <View style={styles.heroTop}>
              <TouchableOpacity style={styles.back} hitSlop={2} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity>
              <View style={styles.statusPill}><View style={styles.statusDot} /><Text style={styles.statusText}>{status.toUpperCase()}</Text></View>
            </View>
            <Text style={styles.kicker}>DAILY STATISTICS AND EVALUATION</Text>
            <Text style={styles.title}>{trackLabel}</Text>
            <Text style={styles.meta}>{record.dateKey} · {record.shiftCode || record.shift || 'Today'}{record.trainerName ? ` · ${record.trainerName}` : ''}</Text>
            <Journey requiresTrainer={record.requiresTrainer} status={record.status} />
          </LinearGradient>

          <DailyClinicalIdentityStrip
            orienteeName={record.traineeName || 'Orientee'}
            preceptorName={recordEditable ? (home?.context?.trainerName || '') : (record.trainerName || '')} preceptorEmployeeId={recordEditable ? home?.context?.trainerEmployeeId : record.trainerEmployeeId}
            assignedEducatorName={record.assignedEducatorName || ''}
            requiresTrainer={record.requiresTrainer}
            compact={compact}
          />
          {record.actionDueAtMs > Date.now() ? <ActionDueCard dueAtMs={record.actionDueAtMs} status={record.status} /> : null}
          {!!error && <ErrorBanner text={error} />}
          {record.status === 'returned_to_trainee' && (record.trainerReturnReason || record.educatorReturnReason) ? (
            <View style={styles.returnBox}>
              <View style={styles.returnIcon}><Ionicons name="return-down-back-outline" size={18} color={appearanceColor("#B65B47", 'warning')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.returnTitle}>{record.educatorReturnReason ? 'Educator requested an update' : 'Preceptor requested an update'}</Text>
                <Text style={styles.returnText}>{record.educatorReturnReason || record.trainerReturnReason}</Text>
              </View>
            </View>
          ) : null}

          {!recordEditable ? <ReadOnlyRecord record={record} template={template} /> : (
            <>
              <View style={styles.stepHeader}>
                <View style={styles.stepHeaderRow}><Text style={styles.stepCount}>{stepIndex + 1} / {steps.length}</Text><Text style={styles.stepTitle}>{currentStep?.title}</Text></View>
                <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.max(6, Math.round(((stepIndex + 1) / steps.length) * 100))}%` }]} /></View>
              </View>

              {currentStep?.key === 'today' ? <TodayStep record={record} /> : null}
              {currentStep?.key === 'exposure' ? (
                <ExposureStep
                  section={currentStep.section}
                  values={statistics}
                  compact={compact}
                  disabled={viewAsPreview}
                  onChange={(id, value) => setStatistics((current) => ({ ...current, [id]: value }))}
                />
              ) : null}
              {currentStep?.key === 'education' ? (
                <EducationStep
                  education={education}
                  observationOnly={observationOnly}
                  shiftSatisfaction={shiftSatisfaction}
                  compact={compact}
                  disabled={viewAsPreview}
                  onEducation={(id, value) => setEducation((current) => ({ ...current, [id]: value }))}
                  onObservationOnly={setObservationOnly}
                  onShiftSatisfaction={setShiftSatisfaction}
                />
              ) : null}
              {currentStep?.key === 'reflection' ? <ReflectionStep value={reflection} onChange={setReflection} disabled={viewAsPreview} /> : null}
              {currentStep?.key === 'review' ? <ReviewStep record={record} template={template} statistics={statistics} education={education} reflection={reflection} shiftSatisfaction={shiftSatisfaction} observationOnly={observationOnly} /> : null}

              <View style={styles.footerNav}>
                <TouchableOpacity style={[styles.secondary, stepIndex === 0 && styles.secondaryDisabled]} disabled={stepIndex === 0 || saving} onPress={() => setStepIndex((value) => Math.max(0, value - 1))}>
                  <Ionicons name="arrow-back" size={16} color={stepIndex === 0 ? appearanceColor('#AEB5BD', 'disabledText') : appearanceColor(colors.text, 'text')} /><Text style={[styles.secondaryText, stepIndex === 0 && styles.secondaryTextDisabled]}>Back</Text>
                </TouchableOpacity>
                {currentStep?.key === 'review' ? (
                  <TouchableOpacity style={[styles.submit, (viewAsPreview || shiftSatisfaction < 1 || shiftSatisfaction > 5 || reflection.trim().length < MIN_NOTE_CHARACTERS || reflection.trim().length > MAX_NOTE_CHARACTERS) && { opacity: 0.58 }]} disabled={saving || viewAsPreview || shiftSatisfaction < 1 || shiftSatisfaction > 5 || reflection.trim().length < MIN_NOTE_CHARACTERS || reflection.trim().length > MAX_NOTE_CHARACTERS} onPress={() => void submit()} activeOpacity={0.86}>
                    {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.submitText}>{record.requiresTrainer ? 'Submit to Preceptor' : 'Submit to Educator'}</Text><Ionicons name="paper-plane-outline" size={16} color="#FFFFFF" /></>}
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity style={styles.next} disabled={saving} onPress={() => void goNext()} activeOpacity={0.86}>
                    {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.nextText}>{viewAsPreview ? 'Continue' : 'Save & continue'}</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></>}
                  </TouchableOpacity>
                )}
              </View>
              {!viewAsPreview ? <View style={styles.autoSaveStatus}><Ionicons name={autoSaveState === 'error' ? 'cloud-offline-outline' : autoSaveState === 'saving' ? 'cloud-upload-outline' : 'cloud-done-outline'} size={13} color={autoSaveState === 'error' ? appearanceColor('#A8473D', 'danger') : appearanceColor('#66758A', 'secondary')} /><Text style={[styles.autoSaveNote, autoSaveState === 'error' && { color: appearanceColor('#A8473D', 'danger') }]}>{autoSaveState === 'saving' ? 'Saving securely...' : autoSaveState === 'error' ? 'Save pending · will retry after the next change' : 'Saved'}</Text></View> : null}
              <View style={{ height: 10 }} />
              <DailyClinicalProgressTimeline timeline={record.timeline} />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Journey({ requiresTrainer, status }: { requiresTrainer: boolean; status: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const labels = requiresTrainer ? ['You', 'Preceptor', 'Educator', 'Complete'] : ['You', 'Educator', 'Complete'];
  const index = status === 'finalized' ? labels.length
    : status === 'pending_educator' ? (requiresTrainer ? 2 : 1)
      : ['pending_trainer', 'returned_to_trainer'].includes(status) ? 1 : 0;
  return (
    <View style={styles.journey}>
      {labels.map((label, position) => {
        const done = position < index || status === 'finalized';
        const current = position === index && status !== 'finalized';
        return (
          <React.Fragment key={label}>
            {position > 0 ? <View style={[styles.journeyLine, position <= index && styles.journeyLineOn]} /> : null}
            <View style={styles.journeyStep}>
              <View style={[styles.journeyDot, done && styles.journeyDotDone, current && styles.journeyDotCurrent]}>
                {done ? <Ionicons name="checkmark" size={10} color={appearanceColor("#0D4B52", 'info')} /> : <Text style={styles.journeyNumber}>{position + 1}</Text>}
              </View>
              <Text style={styles.journeyLabel}>{label}</Text>
            </View>
          </React.Fragment>
        );
      })}
    </View>
  );
}

function TodayStep({ record }: { record: DailyClinicalProgressRecord }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return (
    <PremiumCard>
      <View style={styles.sectionIcon}><Ionicons name="sparkles-outline" size={20} color={appearanceColor("#17677A", 'info')} /></View>
      <Text style={styles.cardKicker}>TODAY</Text>
      <Text style={styles.cardTitle}>Clinical day</Text>
      <View style={styles.factGrid}>
        <Fact label="DATE" value={record.dateKey} />
        <Fact label="CODE" value={record.shiftCode || '—'} />
        <Fact label="PLACEMENT" value={record.trackLabel || (record.area === 'gc' ? 'General Care' : record.area === 'cc' ? 'Critical Care' : 'Ambulatory')} />
        <Fact label="NEXT REVIEW" value={record.requiresTrainer ? (record.trainerName || 'Preceptor') : 'Educator'} />
      </View>
    </PremiumCard>
  );
}

function ExposureStep({ section, values, compact, disabled = false, onChange }: { section: any; values: Record<string, number>; compact: boolean; disabled?: boolean; onChange: (id: string, value: number) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return (
    <PremiumCard>
      <View style={styles.sectionHeaderRow}><View style={styles.sectionIcon}><Ionicons name="analytics-outline" size={20} color={appearanceColor("#17677A", 'info')} /></View><View style={{ flex: 1 }}><Text style={styles.cardKicker}>CLINICAL EXPOSURE</Text><Text style={styles.cardTitle}>{section.label}</Text></View></View>
      <View style={styles.fieldGrid}>
        {(section.items || []).map((field: any) => (
          <NumericStepper key={field.id} label={field.label} unit={field.unit} value={Number(values[field.id] || 0)} compact={compact} disabled={disabled} onChange={(value) => onChange(field.id, value)} />
        ))}
      </View>
    </PremiumCard>
  );
}

function EducationStep({ education, observationOnly, shiftSatisfaction, compact, disabled = false, onEducation, onObservationOnly, onShiftSatisfaction }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return (
    <PremiumCard>
      <View style={styles.sectionHeaderRow}><View style={styles.sectionIcon}><Ionicons name="school-outline" size={20} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1 }}><Text style={styles.cardKicker}>EDUCATION & SHIFT</Text><Text style={styles.cardTitle}>Capture the rest of today</Text></View></View>
      <View style={styles.fieldGrid}>
        {DOMAIN.COMMON_EDUCATION_ITEMS.map((field: any) => <NumericStepper key={field.id} label={field.label} unit={field.unit} value={Number(education[field.id] || 0)} compact={compact} disabled={disabled} onChange={(value) => onEducation(field.id, value)} />)}
        <SatisfactionPicker value={shiftSatisfaction} disabled={disabled} onChange={onShiftSatisfaction} />
      </View>
      <View style={styles.switchRow}><View style={{ flex: 1 }}><Text style={styles.switchTitle}>Observation only</Text><Text style={styles.switchCopy}>Turn this on when the day was observational rather than hands-on.</Text></View><Switch value={observationOnly} onValueChange={onObservationOnly} disabled={disabled} /></View>
    </PremiumCard>
  );
}

function ReflectionStep({ value, onChange, disabled = false }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return (
    <PremiumCard>
      <View style={styles.sectionHeaderRow}><View style={styles.sectionIcon}><Ionicons name="create-outline" size={20} color={appearanceColor("#B65B47", 'warning')} /></View><View style={{ flex: 1 }}><Text style={styles.cardKicker}>ORIENTEE COMMENT · REQUIRED</Text><Text style={styles.cardTitle}>Your clinical note</Text></View></View>
      <Text style={styles.copy}>Summarize today’s learning and areas where you want more exposure.</Text>
      <TextInput value={value} onChangeText={onChange} editable={!disabled} maxLength={MAX_NOTE_CHARACTERS} multiline textAlignVertical="top" placeholder="Write your Orientee Comment…" placeholderTextColor={appearanceColor("#9AA3AD", 'placeholder')} style={styles.textArea} />
      <Text style={[styles.charCount, (value.trim().length < MIN_NOTE_CHARACTERS || value.trim().length > MAX_NOTE_CHARACTERS) && styles.charCountNeeded]}>{value.trim().length.toLocaleString()} / {MAX_NOTE_CHARACTERS.toLocaleString()} · minimum {MIN_NOTE_CHARACTERS}</Text>
    </PremiumCard>
  );
}

function ReviewStep({ record, template, statistics, education, reflection, shiftSatisfaction, observationOnly }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const activeStatistics = (template?.sections || []).flatMap((section: any) => section.items || []).filter((field: any) => Number(statistics[field.id] || 0) > 0);
  const educationItems = DOMAIN.COMMON_EDUCATION_ITEMS.filter((field: any) => Number(education[field.id] || 0) > 0);
  return (
    <View style={styles.reviewStack}>
      <PremiumCard>
        <Text style={styles.cardKicker}>READY TO SEND</Text><Text style={styles.cardTitle}>{record.trackLabel || (record.area === 'gc' ? 'General Care' : record.area === 'cc' ? 'Critical Care' : 'Ambulatory')} · {record.dateKey}</Text>
        <View style={styles.reviewMetrics}><ReviewMetric value={activeStatistics.length} label="ACTIVE FIELDS" /><ReviewMetric value={activeStatistics.reduce((sum: number, field: any) => sum + Number(statistics[field.id] || 0), 0)} label="TOTAL EXPOSURE" /><ReviewMetric value={shiftSatisfaction} label="SATISFACTION" /></View>
      </PremiumCard>
      <PremiumCard>
        <Text style={styles.cardKicker}>CLINICAL SUMMARY</Text>
        <View style={styles.snapshotGrid}>
          {activeStatistics.map((field: any) => <SnapshotTile key={field.id} label={field.label} value={statistics[field.id]} />)}
          {educationItems.map((field: any) => <SnapshotTile key={field.id} label={field.label} value={education[field.id]} />)}
        </View>
        {!activeStatistics.length && !educationItems.length ? <Text style={styles.emptyText}>No clinical counters were recorded today.</Text> : null}
        {observationOnly ? <View style={styles.observationPill}><Ionicons name="eye-outline" size={14} color={appearanceColor("#5B5B96", 'violet')} /><Text style={styles.observationText}>Observation only</Text></View> : null}
        {observationOnly && activeStatistics.length ? <View style={styles.observationWarning}><Ionicons name="information-circle-outline" size={15} color={appearanceColor("#8A6B2F", 'warning')} /><Text style={styles.observationWarningText}>Observation only is on while clinical activity counts are recorded. Confirm this accurately reflects the day before submitting.</Text></View> : null}
      </PremiumCard>
      <PremiumCard><Text style={styles.cardKicker}>ORIENTEE COMMENT · REQUIRED</Text><Text style={styles.reflectionPreview}>{reflection || 'Orientee Comment is required before submission.'}</Text></PremiumCard>
    </View>
  );
}

function NumericStepper({ label, unit, value, onChange, minimum = 0, maximum = 99999, compact = false, disabled = false }: { label: string; unit?: string; value: number; onChange: (value: number) => void; minimum?: number; maximum?: number; compact?: boolean; disabled?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const normalized = Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : minimum;
  const commit = (next: number) => { const rounded = unit === 'count' || !unit ? Math.round(next) : Math.round(next * 10) / 10; onChange(Math.min(maximum, Math.max(minimum, rounded))); };
  return (
    <View style={[styles.numericCard, compact && styles.numericCardCompact]}>
      <View style={styles.numericHead}><Text style={styles.numericLabel}>{label}</Text>{unit && unit !== 'count' ? <Text style={styles.unitPill}>{unit}</Text> : null}</View>
      <View style={[styles.stepperRow, compact && styles.stepperRowCompact]}>
        <TouchableOpacity hitSlop={{ top: 5, bottom: 5, left: 7, right: 7 }} style={[styles.stepperButton, compact && styles.stepperButtonCompact, disabled && { opacity: 0.5 }]} disabled={disabled} onPress={() => commit(normalized - 1)} accessibilityRole="button" accessibilityLabel={`Decrease ${label}`}><Ionicons name="remove" size={18} color={appearanceColor("#315268", 'text')} /></TouchableOpacity>
        <TextInput
          value={String(normalized)}
          onChangeText={(text) => {
            const cleaned = unit === 'count' || !unit ? text.replace(/[^0-9]/g, '') : text.replace(/[^0-9.]/g, '');
            if (!cleaned) { commit(0); return; }
            const parsed = Number(cleaned);
            if (Number.isFinite(parsed)) commit(parsed);
          }}
          keyboardType={unit === 'count' || !unit ? 'number-pad' : 'decimal-pad'}
          editable={!disabled}
          selectTextOnFocus
          style={[styles.numericInput, compact && styles.numericInputCompact]}
          accessibilityLabel={`${label} numeric value`}
        />
        <TouchableOpacity hitSlop={{ top: 5, bottom: 5, left: 7, right: 7 }} style={[styles.stepperButton, compact && styles.stepperButtonCompact, styles.stepperButtonPlus, disabled && { opacity: 0.5 }]} disabled={disabled} onPress={() => commit(normalized + 1)} accessibilityRole="button" accessibilityLabel={`Increase ${label}`}><Ionicons name="add" size={18} color="#FFFFFF" /></TouchableOpacity>
      </View>
    </View>
  );
}

function SatisfactionPicker({ value, disabled, onChange }: { value: number; disabled?: boolean; onChange: (value: number) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return <View style={styles.satisfactionBlock}>
    <View style={styles.satisfactionHead}><View><Text style={styles.satisfactionLabel}>SHIFT SATISFACTION · REQUIRED</Text><Text style={styles.satisfactionCopy}>Select one score from 1 to 5.</Text></View><View style={styles.satisfactionValue}><Text style={styles.satisfactionValueText}>{value >= 1 ? value : '—'}</Text></View></View>
    <View style={styles.satisfactionChoices}>{[1,2,3,4,5].map((score) => <TouchableOpacity key={score} disabled={disabled} style={[styles.satisfactionChoice, value === score && styles.satisfactionChoiceOn, disabled && { opacity:.58 }]} onPress={() => onChange(score)}><Text style={[styles.satisfactionChoiceText, value === score && styles.satisfactionChoiceTextOn]}>{score}</Text></TouchableOpacity>)}</View>
  </View>;
}

function SnapshotTile({ label, value }: { label: string; value: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  return <View style={styles.snapshotTile}><Text style={styles.snapshotValue}>{Number.isInteger(Number(value)) ? Number(value) : Math.round(Number(value) * 100) / 100}</Text><Text style={styles.snapshotLabel}>{label}</Text></View>;
}

function ActionDueCard({ dueAtMs, status }: { dueAtMs: number; status: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const remainingHours = Math.max(0, Math.ceil((dueAtMs - Date.now()) / (60 * 60 * 1000)));
  const label = status === 'returned_to_trainee' ? 'Update requested' : status === 'returned_to_trainer' ? 'Preceptor follow-up' : 'Preceptor review';
  return <View style={styles.dueCard}><View style={styles.dueIcon}><Ionicons name="timer-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{flex:1}}><Text style={styles.dueTitle}>{label}</Text><Text style={styles.dueText}>{status === 'returned_to_trainee' || status === 'returned_to_trainer' ? 'Reminder in about ' : 'About '}{remainingHours} hour{remainingHours === 1 ? '' : 's'}{status === 'returned_to_trainee' || status === 'returned_to_trainer' ? '' : ' remaining'}</Text></View></View>;
}

function ReadOnlyRecord({ record, template }: { record: DailyClinicalProgressRecord; template: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles;
  const effectiveStats = { ...(record.statistics || {}), ...(record.requiresTrainer === false ? (record.educatorVerifiedStatistics || {}) : (record.trainerVerifiedStatistics || {})) };
  const allStats = (template?.sections || []).flatMap((section: any) => section.items || []).filter((field: any) => Object.prototype.hasOwnProperty.call(effectiveStats || {}, field.id));
  const educationItems = DOMAIN.COMMON_EDUCATION_ITEMS.filter((field: any) => Object.prototype.hasOwnProperty.call(record.education || {}, field.id));
  const statusTitle = record.status === 'finalized' ? 'Completed' : record.status === 'pending_educator' ? 'Awaiting Educator review' : record.status === 'returned_to_trainer' ? 'With Preceptor for re-review' : 'Awaiting Preceptor review';
  return <View style={styles.reviewStack}>
    <PremiumCard><View style={styles.readOnlyIcon}><Ionicons name={record.status === 'finalized' ? 'checkmark-circle-outline' : 'time-outline'} size={26} color={record.status === 'finalized' ? appearanceColor('#2F7659', 'success') : appearanceColor('#6651C7', 'violet')} /></View><Text style={styles.cardKicker}>CURRENT STATUS</Text><Text style={styles.cardTitle}>{statusTitle}</Text></PremiumCard>
    <PremiumCard><Text style={styles.cardKicker}>CLINICAL SUMMARY</Text><View style={styles.snapshotGrid}>{allStats.map((field: any) => <SnapshotTile key={field.id} label={field.label} value={Number(effectiveStats?.[field.id] || 0)} />)}{educationItems.map((field: any) => <SnapshotTile key={field.id} label={field.label} value={Number(record.education?.[field.id] || 0)} />)}</View>{!allStats.length && !educationItems.length ? <Text style={styles.emptyText}>No clinical counters were recorded.</Text> : null}<View style={styles.readOnlySatisfaction}><Text style={styles.readOnlySatisfactionLabel}>SHIFT SATISFACTION</Text><Text style={styles.readOnlySatisfactionValue}>{record.shiftSatisfaction || '—'} / 5</Text></View></PremiumCard>
    <PremiumCard><Text style={styles.cardKicker}>ORIENTEE COMMENT</Text><Text style={record.traineeReflection ? styles.reflectionPreview : styles.emptyText}>{record.traineeReflection || 'No comment recorded.'}</Text></PremiumCard>
    <PremiumCard><Text style={styles.cardKicker}>{record.requiresTrainer ? 'PRECEPTOR REVIEW' : 'EDUCATOR CLINICAL EVALUATION'}</Text>{DOMAIN.EVALUATION_DOMAINS.map((domain: any) => { const rating = record.requiresTrainer ? record.trainerRatings?.[domain.id] : record.educatorRatings?.[domain.id]; const criterionComment = record.requiresTrainer ? record.trainerCriterionComments?.[domain.id] : record.educatorCriterionComments?.[domain.id]; return <View key={domain.id} style={styles.readOnlyRating}><View style={{flex:1}}><Text style={styles.readOnlyRatingLabel}>{domain.label}</Text>{criterionComment ? <Text style={styles.readOnlyCriterionComment}>{criterionComment}</Text> : null}</View><Text style={styles.readOnlyRatingValue}>{rating ? DOMAIN.RATING_LABELS[rating] : 'Not recorded'}</Text></View>; })}{record.requiresTrainer ? <><Text style={styles.noteLabel}>PRECEPTOR COMMENT</Text><Text style={record.preceptorComment ? styles.reflectionPreview : styles.emptyText}>{record.preceptorComment || 'No comment recorded.'}</Text>{record.assignment ? <><Text style={[styles.noteLabel,{marginTop:12}]}>ASSIGNMENT</Text><Text style={styles.reflectionPreview}>{record.assignment}</Text></> : null}</> : null}</PremiumCard>
    {(record.educatorComment || record.status === 'finalized') ? <PremiumCard><Text style={styles.cardKicker}>EDUCATOR REVIEW</Text><Text style={record.educatorComment ? styles.reflectionPreview : styles.emptyText}>{record.educatorComment || 'No Educator comment recorded.'}</Text>{record.finalizedByName ? <Text style={styles.educatorActionedBy}>Reviewed by {record.finalizedByName}</Text> : null}</PremiumCard> : null}
    <DailyClinicalProgressTimeline timeline={record.timeline} />
  </View>;
}

function MetaPill({ icon, text }: { icon: string; text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles; return <View style={styles.metaPill}><Ionicons name={icon as any} size={13} color="#DFF8F4" /><Text style={styles.metaPillText}>{text}</Text></View>; }
function Fact({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles; return <View style={styles.fact}><Text style={styles.factLabel}>{label}</Text><Text style={styles.factValue} numberOfLines={2}>{value || '—'}</Text></View>; }
function ReviewMetric({ value, label }: { value: number; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles; return <View style={styles.reviewMetric}><Text style={styles.reviewMetricValue}>{Number.isInteger(value) ? value : Math.round(value * 100) / 100}</Text><Text style={styles.reviewMetricLabel}>{label}</Text></View>; }
function ErrorBanner({ text }: { text: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalDaily);
  const styles = appearance.styles; return <View style={styles.error}><Ionicons name="alert-circle-outline" size={18} color={appearanceColor("#A8473D", 'danger')} /><Text style={styles.errorText}>{text}</Text></View>; }

const baseReviewedStyles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerPad: { flex: 1, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 14 },
  launchScroll: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 },
  shell: { width: '100%', maxWidth: 900, alignSelf: 'center' },
  launchHero: { borderRadius: 32, padding: 18, minHeight: 265, overflow: 'hidden', marginBottom: 12 },
  hero: { borderRadius: 31, padding: 18, overflow: 'hidden', marginBottom: 13 },
  heroOrbA: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(113,228,211,.08)', right: -54, top: -72 },
  heroOrbB: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(151,137,255,.09)', left: -52, bottom: -58 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.11)', alignItems: 'center', justifyContent: 'center' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  launchIcon: { width: 58, height: 58, borderRadius: 20, backgroundColor: 'rgba(255,255,255,.10)', alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  kicker: { color: '#BEE9E5', fontSize: 10, fontWeight: '900', letterSpacing: 1.1, marginTop: 15 },
  launchTitle: { color: '#FFFFFF', fontSize: 29, fontWeight: '900', letterSpacing: -0.5, marginTop: 3 },
  launchSubtitle: { color: 'rgba(255,255,255,.72)', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 6, maxWidth: 600 },
  launchMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 17 },
  metaPill: { minHeight: 31, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.10)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaPillText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  statusPill: { minHeight: 31, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.11)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#83E2C4' },
  statusText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900', letterSpacing: .65 },
  title: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: -0.5, marginTop: 3 },
  meta: { color: 'rgba(255,255,255,.65)', fontSize: 11.5, fontWeight: '700', marginTop: 5 },
  journey: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 19 },
  journeyStep: { width: 54, alignItems: 'center' },
  journeyDot: { width: 25, height: 25, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,.34)', backgroundColor: 'rgba(255,255,255,.08)', alignItems: 'center', justifyContent: 'center' },
  journeyDotDone: { backgroundColor: '#BDEEE2', borderColor: '#BDEEE2' },
  journeyDotCurrent: { borderColor: '#FFFFFF', borderWidth: 2, backgroundColor: 'rgba(255,255,255,.18)' },
  journeyNumber: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900' },
  journeyLabel: { color: 'rgba(255,255,255,.74)', fontSize: 9, fontWeight: '800', marginTop: 5, textAlign: 'center' },
  journeyLine: { flex: 1, height: 2, backgroundColor: 'rgba(255,255,255,.16)', marginTop: 12, marginHorizontal: -6 },
  journeyLineOn: { backgroundColor: '#8DDBC8' },
  cardKicker: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: .9 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 4, letterSpacing: -0.25 },
  copy: { color: colors.mutedText, fontSize: 11.3, lineHeight: 17, fontWeight: '600', marginTop: 6 },
  primary: { minHeight: 52, borderRadius: 17, backgroundColor: '#17677A', marginTop: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  primaryText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  error: { borderRadius: 17, backgroundColor: '#FFF1EF', padding: 12, flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  errorText: { flex: 1, color: '#A8473D', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  returnBox: { borderRadius: 20, padding: 13, backgroundColor: '#FFF8F3', borderWidth: 1, borderColor: '#F2D9CC', flexDirection: 'row', gap: 10, marginBottom: 12 },
  returnIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#FFF0EA', alignItems: 'center', justifyContent: 'center' },
  returnTitle: { color: '#9B4E3F', fontSize: 11.5, fontWeight: '900' },
  returnText: { color: '#7C6059', fontSize: 10.3, lineHeight: 15, fontWeight: '600', marginTop: 3 },
  stepHeader: { marginBottom: 10, paddingHorizontal: 2 },
  stepHeaderRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  stepCount: { color: '#6651C7', fontSize: 9, fontWeight: '900' },
  stepTitle: { color: colors.text, fontSize: 16.5, fontWeight: '900' },
  progressTrack: { height: 5, borderRadius: 99, backgroundColor: '#E7EAEE', overflow: 'hidden', marginTop: 9 },
  progressFill: { height: '100%', borderRadius: 99, backgroundColor: '#4A7595' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#E8F4F4', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  factGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  fact: { width: '48%', minHeight: 71, borderRadius: 18, backgroundColor: '#F7F9FA', padding: 11, justifyContent: 'center' },
  factLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', letterSpacing: .7 },
  factValue: { color: colors.text, fontSize: 11.2, lineHeight: 15, fontWeight: '900', marginTop: 5 },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 9, marginTop: 14 },
  numericCard: { width: '48%', minHeight: 104, borderRadius: 20, backgroundColor: '#F8FAFB', borderWidth: 1, borderColor: '#E8EDF0', padding: 11 },
  numericCardCompact: { paddingHorizontal: 8 },
  numericHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  numericLabel: { flex: 1, color: colors.text, fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  unitPill: { color: '#5F7380', fontSize: 9, fontWeight: '900', backgroundColor: '#EAF0F3', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, overflow: 'hidden' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 9 },
  stepperRowCompact: { gap: 4 },
  stepperButton: { width: 36, height: 39, borderRadius: 13, backgroundColor: '#E9EFF2', alignItems: 'center', justifyContent: 'center' },
  stepperButtonCompact: { width: 31, height: 36, borderRadius: 11 },
  stepperButtonPlus: { backgroundColor: '#17677A' },
  numericInput: { flex: 1, minWidth: 30, height: 39, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5E9', color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', paddingHorizontal: 5 },
  numericInputCompact: { height: 36, fontSize: 13, paddingHorizontal: 2 },
  switchRow: { minHeight: 73, borderRadius: 19, backgroundColor: '#F7F5FE', marginTop: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  switchTitle: { color: colors.text, fontSize: 11.2, fontWeight: '900' },
  switchCopy: { color: colors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '600', marginTop: 3 },
  textArea: { minHeight: 190, borderRadius: 19, backgroundColor: '#F7F8FA', borderWidth: 1, borderColor: '#E7E9ED', padding: 13, color: colors.text, fontSize: 12, lineHeight: 19, textAlignVertical: 'top', marginTop: 14 },
  charCount: { alignSelf: 'flex-end', color: colors.mutedText, fontSize: 10, fontWeight: '800', marginTop: 6 },
  charCountNeeded: { color: '#A8473D' },
  reviewStack: { gap: 10 },
  reviewMetrics: { flexDirection: 'row', gap: 7, marginTop: 14 },
  reviewMetric: { flex: 1, minHeight: 68, borderRadius: 18, backgroundColor: '#F5F7F9', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  reviewMetricValue: { color: colors.text, fontSize: 17, fontWeight: '900' },
  reviewMetricLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: .45, marginTop: 3, textAlign: 'center' },
  summaryRow: { minHeight: 48, borderTopWidth: 1, borderTopColor: '#EDF0F2', flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  summaryLabel: { flex: 1, color: colors.text, fontSize: 11.2, lineHeight: 14, fontWeight: '700' },
  summaryValue: { minWidth: 39, minHeight: 29, borderRadius: 10, backgroundColor: '#E9F5F5', color: '#17677A', fontSize: 10.5, fontWeight: '900', textAlign: 'center', textAlignVertical: 'center', paddingHorizontal: 8, paddingVertical: 7, overflow: 'hidden' },
  observationPill: { alignSelf: 'flex-start', borderRadius: 999, backgroundColor: '#F1EEFF', paddingHorizontal: 10, paddingVertical: 7, flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 8 },
  observationText: { color: '#5B5B96', fontSize: 9.5, fontWeight: '900' },
  reflectionPreview: { color: colors.text, fontSize: 11.3, lineHeight: 18, fontWeight: '600', marginTop: 8 },
  emptyText: { color: colors.mutedText, fontSize: 10.5, lineHeight: 16, fontWeight: '600', paddingVertical: 12 },
  footerNav: { flexDirection: 'row', gap: 8, marginTop: 12 },
  secondary: { flex: .78, minHeight: 51, borderRadius: 17, backgroundColor: '#EFF2F4', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  secondaryDisabled: { opacity: .55 },
  secondaryText: { color: colors.text, fontSize: 10.5, fontWeight: '900' },
  secondaryTextDisabled: { color: '#AEB5BD' },
  next: { flex: 1.25, minHeight: 51, borderRadius: 17, backgroundColor: '#17677A', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  nextText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' },
  submit: { flex: 1.35, minHeight: 51, borderRadius: 17, backgroundColor: '#2F7659', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  submitText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' },
  autoSaveNote: { color: '#8B949D', fontSize: 9, lineHeight: 14, fontWeight: '600', textAlign: 'center', marginTop: 8, paddingHorizontal: 18 },
  readOnlyIcon: { width: 50, height: 50, borderRadius: 18, backgroundColor: '#F0F1FA', alignItems: 'center', justifyContent: 'center', marginBottom: 11 },
  satisfactionBlock: { width: '100%', borderRadius: 20, backgroundColor: '#F7F5FE', borderWidth: 1, borderColor: '#E7E1FA', padding: 12 },
  satisfactionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  satisfactionLabel: { color: '#6651C7', fontSize: 9.2, fontWeight: '900', letterSpacing: .7 },
  satisfactionCopy: { color: colors.mutedText, fontSize: 9.8, fontWeight: '700', marginTop: 3 },
  satisfactionValue: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  satisfactionValueText: { color: '#6651C7', fontSize: 18, fontWeight: '900' },
  satisfactionChoices: { flexDirection: 'row', gap: 7, marginTop: 11 },
  satisfactionChoice: { flex: 1, minHeight: 43, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E0EF', alignItems: 'center', justifyContent: 'center' },
  satisfactionChoiceOn: { backgroundColor: '#6651C7', borderColor: '#6651C7' },
  satisfactionChoiceText: { color: '#6651C7', fontSize: 13, fontWeight: '900' },
  satisfactionChoiceTextOn: { color: '#FFFFFF' },
  snapshotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  snapshotTile: { width: '48%', flexGrow: 0, flexShrink: 0, minHeight: 77, borderRadius: 18, backgroundColor: '#F7F9FA', borderWidth: 1, borderColor: '#E8EDF0', padding: 11, justifyContent: 'center' },
  snapshotValue: { color: '#17677A', fontSize: 19, fontWeight: '900' },
  snapshotLabel: { color: colors.text, fontSize: 9.7, lineHeight: 13, fontWeight: '800', marginTop: 4 },
  dueCard: { borderRadius: 19, backgroundColor: '#F6F3FF', borderWidth: 1, borderColor: '#E5DDFB', padding: 12, flexDirection: 'row', gap: 10, marginTop: 10, marginBottom: 10 },
  dueIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#EAE4FF', alignItems: 'center', justifyContent: 'center' },
  dueKicker: { color: '#6651C7', fontSize: 8.7, fontWeight: '900', letterSpacing: .7 },
  dueTitle: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 2 },
  dueText: { color: colors.mutedText, fontSize: 9.8, lineHeight: 14, fontWeight: '700', marginTop: 3 },
  readOnlySatisfaction: { marginTop: 13, borderRadius: 15, backgroundColor: '#F4F1FF', padding: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  readOnlySatisfactionLabel: { color: '#6651C7', fontSize: 9, fontWeight: '900', letterSpacing: .6 },
  readOnlySatisfactionValue: { color: '#6651C7', fontSize: 13, fontWeight: '900' },
  readOnlyRating: { minHeight: 57, borderTopWidth: 1, borderTopColor: '#EDF0F2', paddingVertical: 9, flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  readOnlyRatingLabel: { color: colors.text, fontSize: 10.7, fontWeight: '900' },
  readOnlyRatingValue: { maxWidth: '43%', color: '#6651C7', fontSize: 9.8, fontWeight: '900', textAlign: 'right' },
  readOnlyCriterionComment: { color: '#7A5A55', fontSize: 9.4, lineHeight: 14, fontWeight: '700', marginTop: 4 },
  noteLabel: { color: colors.mutedText, fontSize: 8.8, fontWeight: '900', letterSpacing: .7, marginTop: 8 },
  educatorActionedBy: { color: '#2F7659', fontSize: 9.8, fontWeight: '900', marginTop: 10 },
  homeButton: { minHeight: 45, borderRadius: 15, paddingHorizontal: 18, backgroundColor: '#EEF1F4', alignItems: 'center', justifyContent: 'center' },
  homeButtonText: { color: colors.text, fontSize: 10.5, fontWeight: '900' },
  autoSaveStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 7 },
  observationWarning: { marginTop: 9, borderRadius: 14, backgroundColor: '#FFF8E9', borderWidth: 1, borderColor: '#F0DFC0', padding: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  observationWarningText: { flex: 1, color: '#7B6538', fontSize: 9.5, lineHeight: 14, fontWeight: '700' },

});
