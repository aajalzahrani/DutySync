import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, ui } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import AdaptiveGrid from './components/AdaptiveGrid';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import { EducatorHubHero, SectionHeading } from './educatorHub/EducatorHubUI';
import { loadEducatorDutyContext, submitEducatorSpotCheck } from './educatorHub/educatorHubService';
import {
  SPOT_CHECK_ITEM_COUNT,
  SPOT_CHECK_TEMPLATE_V1,
  SPOT_CHECK_TEMPLATE_VERSION,
} from './educatorHub/spotCheckTemplateV1';
import type {
  EducatorDutyContext,
  EducatorDutyStaffOption,
  OrienteeHubRecord,
  SpotCheckDecision,
  SpotCheckResponse,
  SpotCheckResponseState,
  SubmitSpotCheckInput,
} from './educatorHub/educatorHubTypes';

const STEPS = ['Duty', 'Assessment', 'Notes', 'Review'] as const;

function isValidIsoDate(value: string) {
  const match = String(value || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function numberValue(value: string) {
  const parsed = Number(String(value || '').trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export default function EducatorSpotCheckScreen({ navigation, route }: any) {
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const trainee = route?.params?.trainee as OrienteeHubRecord | undefined;
  const routeDutyContext = (route?.params?.dutyContext || trainee?.dutyContext) as EducatorDutyContext | undefined;
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const educationToday = buildDashboardTimeContext(new Date()).riyadhCalendarDateKey;
  const initialDutyContext = routeDutyContext?.dateKey === educationToday ? routeDutyContext : undefined;

  const [step, setStep] = useState(0);
  const [dateKey, setDateKey] = useState(initialDutyContext?.dateKey || educationToday);
  const [dutyContext, setDutyContext] = useState<EducatorDutyContext | null>(initialDutyContext || null);
  const [loadingDutyContext, setLoadingDutyContext] = useState(!initialDutyContext && !!trainee?.directoryId);
  const [shift, setShift] = useState(initialDutyContext?.shift || '');
  const [section, setSection] = useState(initialDutyContext?.section || '');
  const [category, setCategory] = useState(initialDutyContext?.category || '');
  const [unit, setUnit] = useState(initialDutyContext?.unit || '');
  const [preceptorEmployeeId, setPreceptorEmployeeId] = useState(initialDutyContext?.preceptorEmployeeId || '');
  const [contextEdited, setContextEdited] = useState(false);
  const [preceptorQuery, setPreceptorQuery] = useState('');
  const [openChoice, setOpenChoice] = useState<'shift' | 'section' | 'category' | 'unit' | 'preceptor' | null>(null);
  const [workloadHandled, setWorkloadHandled] = useState('');
  const [workloadTotal, setWorkloadTotal] = useState('');
  const [responses, setResponses] = useState<Record<string, SpotCheckResponse>>({});
  const [openDomain, setOpenDomain] = useState<string>('general');
  const [additionalObservedActivity, setAdditionalObservedActivity] = useState('');
  const [educatorComments, setEducatorComments] = useState('');
  const [assignments, setAssignments] = useState('');
  const [preceptorRecommendations, setPreceptorRecommendations] = useState('');
  const [precepteeReflectionStatus, setPrecepteeReflectionStatus] = useState('');
  const [decision, setDecision] = useState<SpotCheckDecision | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const clientRequestIdRef = useRef('');


  useEffect(() => {
    if (blocked || !trainee?.directoryId || initialDutyContext) return;
    let active = true;
    setLoadingDutyContext(true);
    loadEducatorDutyContext(trainee.directoryId)
      .then((result) => {
        if (!active) return;
        const context = result?.context || null;
        setDutyContext(context);
        if (context) {
          setDateKey(context.dateKey || educationToday);
          setShift(context.shift || '');
          setSection(context.section || '');
          setCategory(context.category || '');
          setUnit(context.unit || '');
          setPreceptorEmployeeId(context.preceptorEmployeeId || '');
        }
      })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Educator duty context load error:', loadError);
        setError(loadError?.message || "Could not load today's duty context.");
      })
      .finally(() => { if (active) setLoadingDutyContext(false); });
    return () => { active = false; };
  }, [blocked, educationToday, initialDutyContext, trainee?.directoryId]);

  const selectedPreceptor = useMemo(() => (dutyContext?.preceptorCandidates || []).find((item) => item.employeeId === preceptorEmployeeId) || null, [dutyContext?.preceptorCandidates, preceptorEmployeeId]);
  const visiblePreceptors = useMemo(() => {
    const query = preceptorQuery.trim().toLowerCase();
    const candidates = dutyContext?.preceptorCandidates || [];
    if (!query) return candidates.slice(0, 12);
    return candidates.filter((item) => [item.displayName, item.employeeId, item.email].some((value) => String(value || '').toLowerCase().includes(query))).slice(0, 12);
  }, [dutyContext?.preceptorCandidates, preceptorQuery]);

  const dirty = useMemo(() => Boolean(
    step > 0
      || contextEdited || workloadHandled || workloadTotal
      || Object.keys(responses).length
      || additionalObservedActivity || educatorComments || assignments || preceptorRecommendations || precepteeReflectionStatus
      || decision,
  ), [additionalObservedActivity, assignments, contextEdited, decision, educatorComments, precepteeReflectionStatus, preceptorRecommendations, responses, step, workloadHandled, workloadTotal]);
  useUnsavedChangesGuard(navigation, dirty && !submitting);

  const counts = useMemo(() => {
    const values = Object.values(responses);
    const done = values.filter((item) => item.state === 'done').length;
    const review = values.filter((item) => item.state === 'review').length;
    return { done, review, remaining: SPOT_CHECK_ITEM_COUNT - done - review };
  }, [responses]);

  const handled = numberValue(workloadHandled);
  const total = numberValue(workloadTotal);
  const workloadPercent = total > 0 ? Math.min(100, Math.round((handled / total) * 100)) : 0;
  const workloadInvalid = handled > total && total >= 0;

  function setResponse(itemId: string, state: SpotCheckResponseState) {
    setResponses((current) => {
      if (current[itemId]?.state === state) {
        const next = { ...current };
        delete next[itemId];
        return next;
      }
      return { ...current, [itemId]: { state, note: current[itemId]?.note || '' } };
    });
  }

  function setResponseNote(itemId: string, note: string) {
    setResponses((current) => current[itemId] ? { ...current, [itemId]: { ...current[itemId], note } } : current);
  }

  function validateStep(nextStep: number) {
    if (!trainee?.directoryId) return 'Trainee identity is required.';
    if (loadingDutyContext) return "Wait for today's duty context to finish loading.";
    if (!isValidIsoDate(dateKey)) return "Today's Riyadh date could not be resolved.";
    if (workloadInvalid) return 'Patients handled cannot be greater than total assignment.';
    if (nextStep > 1 && Object.keys(responses).length === 0) return 'Assess at least one checklist item before continuing.';
    return '';
  }

  function next() {
    const message = validateStep(step + 1);
    if (message) { setError(message); return; }
    setError('');
    setStep((current) => Math.min(3, current + 1));
  }

  function back() {
    if (step > 0) { setError(''); setStep((current) => Math.max(0, current - 1)); return; }
    goBackOrFallback(navigation, APP_HOME_FALLBACK);
  }

  async function submit() {
    if (viewAsPreview) {
      setError('View As is read-only. Exit preview mode to submit this Spot Check.');
      return;
    }
    const validation = validateStep(4);
    if (validation) { setError(validation); return; }
    if (!decision) { setError('Choose Approve or Reject before submitting.'); return; }
    if (!trainee?.directoryId || submitting) return;
    if (!clientRequestIdRef.current) {
      clientRequestIdRef.current = `spot-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    }
    const payload: SubmitSpotCheckInput = {
      dutyContextVersion: 1,
      clientRequestId: clientRequestIdRef.current,
      directoryId: trainee.directoryId,
      dateKey,
      shift: shift.trim(),
      section: section.trim(),
      category: category.trim(),
      unit: unit.trim(),
      preceptorEmployeeId: selectedPreceptor?.employeeId || '',
      preceptorName: selectedPreceptor?.displayName || '',
      preceptorEmail: selectedPreceptor?.email || '',
      workloadHandled: handled,
      workloadTotal: total,
      responses,
      additionalObservedActivity: additionalObservedActivity.trim(),
      educatorComments: educatorComments.trim(),
      assignments: assignments.trim(),
      preceptorRecommendations: preceptorRecommendations.trim(),
      precepteeReflectionStatus: precepteeReflectionStatus.trim(),
      decision,
      templateVersion: SPOT_CHECK_TEMPLATE_VERSION,
    };
    try {
      setSubmitting(true);
      setError('');
      const result = await submitEducatorSpotCheck(payload);
      navigation.replace('EducatorSpotCheckDetails', {
        user,
        directoryId: trainee.directoryId,
        spotCheckId: result.spotCheckId,
        trainee,
        justSubmitted: true,
      });
    } catch (submitError: any) {
      console.log('Spot Check submit error:', submitError);
      setError(submitError?.message || 'Could not submit Spot Check.');
    } finally {
      setSubmitting(false);
    }
  }

  if (blocked) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={s.scroll}>
          <EducatorHubHero eyebrow="CLINICAL SPOT CHECK" title="New Spot Check" subtitle="Clinical submissions are unavailable in preview sessions." onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} />
          <EmptyBox title="Unavailable in preview" subtitle="Exit View As or Executive Showcase before creating a Spot Check." />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          {...keyboardAwareScrollProps}
          contentContainerStyle={[s.scroll, { paddingBottom: 132 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.shell}>
            <EducatorHubHero
              eyebrow="CLINICAL SPOT CHECK"
              title="New Spot Check"
              subtitle={trainee?.displayName ? `${trainee.displayName}${trainee.orienteeId ? ` · ID ${trainee.orienteeId}` : ''}` : 'Select a trainee from Educator Hub'}
              onBack={back}
            />
            <StepRail step={step} />
            {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color="#B85247" /><Text style={s.errorText}>{error}</Text></View>}

            {step === 0 && (
              <>
                <SectionHeading title="Duty context" subtitle="Clinical context for this observation" icon="calendar-outline" />
                <PremiumCard style={s.surfaceCard}>
                  <IdentityRow label="Preceptee" value={trainee?.displayName || 'Unavailable'} meta={trainee?.orienteeId ? `ID ${trainee.orienteeId}` : trainee?.kfmcEmail || ''} icon="person-outline" />
                  <View style={s.contextSignal}>
                    <View style={s.contextSignalIcon}><Ionicons name={dutyContext?.matched ? 'sparkles-outline' : 'information-circle-outline'} size={18} color={dutyContext?.matched ? '#2B7655' : '#6651C7'} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.contextSignalTitle}>{loadingDutyContext ? "Loading today's roster..." : dutyContext?.matched ? "Auto-filled from today's roster" : "No same-day roster match"}</Text>
                      <Text style={s.contextSignalText}>{loadingDutyContext ? "DutySync is resolving the trainee's clinical context." : dutyContext?.matched ? "Values below come from the same Riyadh-day roster. Change them only among roster-backed options." : "The trainee was not identified in today's roster. Duty fields stay blank unless the roster provides an allowed option."}</Text>
                    </View>
                    {loadingDutyContext && <ActivityIndicator size="small" color={colors.coral} />}
                  </View>
                  <ReadOnlyContextField label="Date" value={dateKey} icon="calendar-outline" helper="Riyadh today" />
                  <AdaptiveGrid minItemWidth={136} maxColumns={2} gap={9} style={s.twoCol}>
                    <ChoiceField label="Shift" value={shift} options={dutyContext?.shiftOptions || []} open={openChoice === 'shift'} onToggle={() => setOpenChoice(openChoice === 'shift' ? null : 'shift')} onSelect={(value) => { setShift(value); setContextEdited(true); setOpenChoice(null); }} />
                    <ChoiceField label="Section" value={section} options={dutyContext?.sectionOptions || []} open={openChoice === 'section'} onToggle={() => setOpenChoice(openChoice === 'section' ? null : 'section')} onSelect={(value) => { setSection(value); setContextEdited(true); setOpenChoice(null); }} />
                  </AdaptiveGrid>
                  <AdaptiveGrid minItemWidth={136} maxColumns={2} gap={9} style={s.twoCol}>
                    <ChoiceField label="Category" value={category} options={dutyContext?.categoryOptions || []} open={openChoice === 'category'} onToggle={() => setOpenChoice(openChoice === 'category' ? null : 'category')} onSelect={(value) => { setCategory(value); setContextEdited(true); setOpenChoice(null); }} />
                    <ChoiceField label="Unit" value={unit} options={dutyContext?.unitOptions || []} open={openChoice === 'unit'} onToggle={() => setOpenChoice(openChoice === 'unit' ? null : 'unit')} onSelect={(value) => { setUnit(value); setContextEdited(true); setOpenChoice(null); }} />
                  </AdaptiveGrid>
                  <PreceptorField selected={selectedPreceptor} candidates={visiblePreceptors} query={preceptorQuery} open={openChoice === 'preceptor'} onToggle={() => setOpenChoice(openChoice === 'preceptor' ? null : 'preceptor')} onQuery={setPreceptorQuery} onSelect={(item) => { setPreceptorEmployeeId(item.employeeId); setContextEdited(true); setOpenChoice(null); setPreceptorQuery(''); }} onClear={() => { setPreceptorEmployeeId(''); setContextEdited(true); setPreceptorQuery(''); }} />
                </PremiumCard>

                <SectionHeading title="Workload handled" subtitle="Enter handled and total patients; DutySync calculates the percentage" icon="speedometer-outline" />
                <PremiumCard style={s.workloadCard}>
                  <View style={s.workloadHero}>
                    <View><Text style={s.cardEyebrow}>WORKLOAD</Text><Text style={s.workloadPercent}>{workloadPercent}%</Text><Text style={s.workloadCaption}>of assignment handled</Text></View>
                    <View style={s.workloadGraphic}><Ionicons name="pulse-outline" size={28} color="#6651C7" /></View>
                  </View>
                  <View style={s.track}><View style={[s.trackFill, { width: `${workloadPercent}%` as any }]} /></View>
                  <AdaptiveGrid minItemWidth={136} maxColumns={2} gap={9} style={s.twoCol}>
                    <Field label="Patients handled" value={workloadHandled} onChangeText={setWorkloadHandled} placeholder="0" keyboardType="number-pad" />
                    <Field label="Total assignment" value={workloadTotal} onChangeText={setWorkloadTotal} placeholder="0" keyboardType="number-pad" />
                  </AdaptiveGrid>
                  {workloadInvalid && <Text style={s.inlineError}>Patients handled cannot exceed total assignment.</Text>}
                </PremiumCard>
              </>
            )}

            {step === 1 && (
              <>
                <SectionHeading title="Assessment" subtitle="Tap Done or Review. Unselected items remain Not Assessed." icon="checkbox-outline" />
                <PremiumCard style={s.countCard}>
                  <MiniCount value={counts.done} label="Done" tone="sage" />
                  <MiniCount value={counts.review} label="Review" tone="coral" />
                  <MiniCount value={counts.remaining} label="Remaining" tone="neutral" />
                </PremiumCard>
                {SPOT_CHECK_TEMPLATE_V1.map((domain) => {
                  const open = openDomain === domain.id;
                  const domainValues = domain.items.map((item) => responses[item.id]).filter(Boolean);
                  const done = domainValues.filter((item) => item?.state === 'done').length;
                  const review = domainValues.filter((item) => item?.state === 'review').length;
                  return (
                    <PremiumCard key={domain.id} style={s.domainCard}>
                      <TouchableOpacity style={s.domainHeader} onPress={() => setOpenDomain(open ? '' : domain.id)} activeOpacity={0.86} accessibilityRole="button">
                        <View style={s.domainIcon}><Ionicons name="medical-outline" size={18} color="#6651C7" /></View>
                        <View style={s.domainCopy}>
                          <Text style={s.domainTitle}>{domain.label}</Text>
                          <Text style={s.domainMeta}>{domain.items.length} items · {done} Done · {review} Review</Text>
                        </View>
                        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={19} color={colors.mutedText} />
                      </TouchableOpacity>
                      {open && (
                        <View style={s.domainBody}>
                          {domain.items.map((item, index) => {
                            const value = responses[item.id];
                            return (
                              <View key={item.id} style={[s.itemRow, index < domain.items.length - 1 && s.itemDivider]}>
                                <Text style={s.itemLabel}>{item.label}</Text>
                                <View style={s.assessmentActions}>
                                  <AssessmentButton selected={value?.state === 'done'} state="done" onPress={() => setResponse(item.id, 'done')} />
                                  <AssessmentButton selected={value?.state === 'review'} state="review" onPress={() => setResponse(item.id, 'review')} />
                                </View>
                                {value?.state === 'review' && (
                                  <TextInput
                                    style={s.reviewNoteInput}
                                    value={value.note || ''}
                                    onChangeText={(text) => setResponseNote(item.id, text)}
                                    placeholder="Optional review note"
                                    placeholderTextColor={colors.mutedText}
                                    multiline
                                    maxLength={500}
                                  />
                                )}
                              </View>
                            );
                          })}
                        </View>
                      )}
                    </PremiumCard>
                  );
                })}
              </>
            )}

            {step === 2 && (
              <>
                <SectionHeading title="Notes & follow-up" subtitle="Add notes and next steps" icon="document-text-outline" />
                <NoteCard label="Additional observed activity" helper="Mention anything performed that is not included in the checklist." value={additionalObservedActivity} onChangeText={setAdditionalObservedActivity} />
                <NoteCard label="Educator comments" value={educatorComments} onChangeText={setEducatorComments} />
                <NoteCard label="Assignments" value={assignments} onChangeText={setAssignments} />
                <NoteCard label="Preceptor's Recommendations" value={preceptorRecommendations} onChangeText={setPreceptorRecommendations} />
                <NoteCard label="Preceptee reflection and status" value={precepteeReflectionStatus} onChangeText={setPrecepteeReflectionStatus} />
              </>
            )}

            {step === 3 && (
              <>
                <SectionHeading title="Review & submit" subtitle="Confirm the clinical record before final submission" icon="shield-checkmark-outline" />
                <PremiumCard style={s.reviewSummaryCard}>
                  <View style={s.reviewSummaryTop}>
                    <View><Text style={s.cardEyebrow}>READY TO SUBMIT</Text><Text style={s.reviewSummaryName}>{trainee?.displayName || 'Trainee'}</Text><Text style={s.reviewSummaryMeta}>{dateKey}{shift ? ` · ${shift}` : ''}{section ? ` · ${section}` : ''}</Text></View>
                    <View style={s.reviewSignal}><Ionicons name="shield-checkmark-outline" size={25} color="#2B7655" /></View>
                  </View>
                  <View style={s.reviewNumberRow}>
                    <SummaryNumber value={counts.done} label="DONE" color="#2B7655" />
                    <SummaryNumber value={counts.review} label="REVIEW" color="#B85247" />
                    <SummaryNumber value={counts.remaining} label="NOT ASSESSED" color={colors.mutedText} />
                  </View>
                  <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Workload</Text><Text style={s.reviewInfoValue}>{handled} / {total} · {workloadPercent}%</Text></View>
                  <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Unit</Text><Text style={s.reviewInfoValue}>{unit || 'Not entered'}</Text></View>
                  <View style={s.reviewInfoRow}><Text style={s.reviewInfoLabel}>Preceptor</Text><Text style={s.reviewInfoValue}>{selectedPreceptor ? `${selectedPreceptor.displayName}${selectedPreceptor.employeeId ? ` · ${selectedPreceptor.employeeId}` : ''}` : 'Not selected'}</Text></View>
                </PremiumCard>

                <PremiumCard style={s.decisionCard}>
                  <Text style={s.cardEyebrow}>FINAL DECISION</Text>
                  <Text style={s.decisionTitle}>Approve or Reject</Text>
                  <Text style={s.decisionHelper}>Review your choice before submitting.</Text>
                  <View style={s.decisionRow}>
                    <DecisionButton value="approved" selected={decision === 'approved'} onPress={() => setDecision('approved')} />
                    <DecisionButton value="rejected" selected={decision === 'rejected'} onPress={() => setDecision('rejected')} />
                  </View>
                </PremiumCard>
              </>
            )}
          </View>
        </ScrollView>

        <View style={[s.sticky, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={s.stickyCounts}>
            <Text style={s.stickyText}><Text style={s.doneText}>{counts.done}</Text> Done</Text>
            <Text style={s.stickyText}><Text style={s.reviewText}>{counts.review}</Text> Review</Text>
            <Text style={s.stickyText}>{counts.remaining} Remaining</Text>
          </View>
          <View style={s.stickyActions}>
            {step > 0 && <TouchableOpacity style={s.backAction} onPress={back} activeOpacity={0.86}><Ionicons name="chevron-back" size={18} color={colors.navy} /><Text style={s.backActionText}>Back</Text></TouchableOpacity>}
            <TouchableOpacity style={[s.continueAction, (submitting || (step === 3 && (!decision || viewAsPreview))) && s.actionDisabled]} onPress={() => step === 3 ? void submit() : next()} disabled={submitting || (step === 3 && (!decision || viewAsPreview))} activeOpacity={0.86} accessibilityRole="button">
              {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.continueText}>{step === 3 ? (viewAsPreview ? 'Preview only' : 'Submit Spot Check') : 'Continue'}</Text>}
              {!submitting && <Ionicons name={step === 3 ? 'checkmark-circle-outline' : 'arrow-forward'} size={18} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function StepRail({ step }: { step: number }) {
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
  return (
    <View style={s.identityRow}>
      <View style={s.identityIcon}><Ionicons name={icon} size={19} color="#6651C7" /></View>
      <View style={{ flex: 1 }}><Text style={s.fieldLabel}>{label}</Text><Text style={s.identityValue}>{value}</Text>{!!meta && <Text style={s.identityMeta}>{meta}</Text>}</View>
    </View>
  );
}

function ReadOnlyContextField({ label, value, icon, helper }: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap; helper?: string }) {
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.readOnlyContext}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.readOnlyValue}>{value || 'Not available'}</Text>{!!helper && <Text style={s.readOnlyHelper}>{helper}</Text>}</View>
        <Ionicons name={icon} size={19} color={colors.navy} />
      </View>
    </View>
  );
}

function ChoiceField({ label, value, options, open, onToggle, onSelect }: { label: string; value: string; options: string[]; open: boolean; onToggle: () => void; onSelect: (value: string) => void }) {
  const unique = Array.from(new Set((options || []).filter(Boolean)));
  const disabled = unique.length === 0;
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TouchableOpacity style={[s.choiceControl, disabled && s.choiceDisabled]} onPress={onToggle} disabled={disabled} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ expanded: open, disabled }}>
        <Text numberOfLines={1} style={[s.choiceValue, !value && s.choicePlaceholder]}>{value || (disabled ? 'Not available in roster' : `Select ${label.toLowerCase()}`)}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={disabled ? colors.mutedText : colors.navy} />
      </TouchableOpacity>
      {open && unique.length > 0 && (
        <View style={s.choicePanel}>
          {unique.map((option) => (
            <TouchableOpacity key={option} style={[s.choiceOption, option === value && s.choiceOptionOn]} onPress={() => onSelect(option)} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: option === value }}>
              <Text style={[s.choiceOptionText, option === value && s.choiceOptionTextOn]} numberOfLines={2}>{option}</Text>
              {option === value && <Ionicons name="checkmark" size={16} color="#2B7655" />}
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

function PreceptorField({ selected, candidates, query, open, onToggle, onQuery, onSelect, onClear }: { selected: EducatorDutyStaffOption | null; candidates: EducatorDutyStaffOption[]; query: string; open: boolean; onToggle: () => void; onQuery: (value: string) => void; onSelect: (item: EducatorDutyStaffOption) => void; onClear: () => void }) {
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
        <Ionicons name={open ? 'chevron-up' : 'people-outline'} size={18} color={colors.navy} />
      </TouchableOpacity>
      {open && (
        <View style={s.preceptorPanel}>
          <View style={s.preceptorSearchRow}>
            <Ionicons name="search-outline" size={17} color={colors.mutedText} />
            <TextInput value={query} onChangeText={onQuery} placeholder="Filter today's staff" placeholderTextColor={colors.mutedText} style={s.preceptorSearchInput} autoCapitalize="none" autoCorrect={false} />
            {!!query && <TouchableOpacity onPress={() => onQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}><Ionicons name="close" size={17} color={colors.mutedText} /></TouchableOpacity>}
          </View>
          {selected && <TouchableOpacity style={s.preceptorClear} onPress={onClear}><Text style={s.preceptorClearText}>Clear selection</Text></TouchableOpacity>}
          {candidates.length ? candidates.map((item) => {
            const context = [item.shift, item.section || item.unit].filter(Boolean).join(' Â· ');
            return (
              <TouchableOpacity key={`${item.employeeId}-${item.shift}-${item.unit}`} style={[s.preceptorRow, selected?.employeeId === item.employeeId && s.choiceOptionOn]} onPress={() => onSelect(item)} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: selected?.employeeId === item.employeeId }}>
                <View style={s.preceptorAvatar}><Ionicons name="person-outline" size={17} color="#6651C7" /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.preceptorCandidateHeader}>
                    <Text style={s.preceptorName} numberOfLines={1}>{item.displayName || item.employeeId}</Text>
                    {!!item.employeeId && <View style={s.preceptorIdPill}><Text numberOfLines={1} style={s.preceptorIdText}>#{item.employeeId}</Text></View>}
                  </View>
                  {!!context && <Text style={s.preceptorContext} numberOfLines={1}>{context}</Text>}
                </View>
                {selected?.employeeId === item.employeeId && <Ionicons name="checkmark-circle" size={19} color="#2B7655" />}
              </TouchableOpacity>
            );
          }) : <Text style={s.noChoiceText}>No matching on-duty staff.</Text>}
        </View>
      )}
    </View>
  );
}
function Field({ label, value, onChangeText, placeholder, keyboardType, autoCapitalize }: any) {
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={s.textInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedText}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        maxLength={200}
      />
    </View>
  );
}

function MiniCount({ value, label, tone }: { value: number; label: string; tone: 'sage' | 'coral' | 'neutral' }) {
  const background = tone === 'sage' ? '#EEF8F1' : tone === 'coral' ? '#FFF1EC' : '#F5F2EE';
  const foreground = tone === 'sage' ? '#2B7655' : tone === 'coral' ? '#B85247' : colors.mutedText;
  return <View style={[s.countCell, { backgroundColor: background }]}><Text style={[s.countValue, { color: foreground }]}>{value}</Text><Text style={s.countLabel}>{label}</Text></View>;
}

function AssessmentButton({ selected, state, onPress }: { selected: boolean; state: SpotCheckResponseState; onPress: () => void }) {
  const done = state === 'done';
  return (
    <TouchableOpacity
      style={[s.assessmentBtn, selected && (done ? s.doneBtnOn : s.reviewBtnOn)]}
      onPress={onPress}
      activeOpacity={0.84}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Ionicons name={done ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={17} color={selected ? (done ? '#2B7655' : '#B85247') : colors.mutedText} />
      <Text style={[s.assessmentBtnText, selected && { color: done ? '#2B7655' : '#B85247' }]}>{done ? 'Done' : 'Review'}</Text>
    </TouchableOpacity>
  );
}

function NoteCard({ label, helper, value, onChangeText }: { label: string; helper?: string; value: string; onChangeText: (text: string) => void }) {
  return (
    <PremiumCard style={s.noteCard}>
      <Text style={s.noteLabel}>{label}</Text>
      {!!helper && <Text style={s.noteHelper}>{helper}</Text>}
      <TextInput
        style={s.noteInput}
        value={value}
        onChangeText={onChangeText}
        placeholder="Add note"
        placeholderTextColor={colors.mutedText}
        multiline
        textAlignVertical="top"
        maxLength={4000}
      />
    </PremiumCard>
  );
}

function SummaryNumber({ value, label, color }: { value: number; label: string; color: string }) {
  return <View style={s.summaryNumber}><Text style={[s.summaryNumberValue, { color }]}>{value}</Text><Text style={s.summaryNumberLabel}>{label}</Text></View>;
}

function DecisionButton({ value, selected, onPress }: { value: SpotCheckDecision; selected: boolean; onPress: () => void }) {
  const approved = value === 'approved';
  return (
    <TouchableOpacity
      style={[s.decisionBtn, selected && (approved ? s.approveBtnOn : s.rejectBtnOn)]}
      onPress={onPress}
      activeOpacity={0.86}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Ionicons name={approved ? 'checkmark-circle-outline' : 'close-circle-outline'} size={21} color={selected ? (approved ? '#2B7655' : '#B43F38') : colors.mutedText} />
      <Text style={[s.decisionBtnText, selected && { color: approved ? '#2B7655' : '#B43F38' }]}>{approved ? 'Approve' : 'Reject'}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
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
  fieldValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 3 },
  twoCol: { flexDirection: 'row', gap: 9 },
  fieldWrap: { flex: 1, marginBottom: 11 },
  textInput: { minHeight: 49, borderRadius: 17, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, color: colors.text, fontSize: 13.5, fontWeight: '700', marginTop: 5 },
  workloadCard: { marginBottom: 16 },
  workloadHero: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardEyebrow: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  workloadPercent: { color: colors.text, fontSize: 34, lineHeight: 39, fontWeight: '900', letterSpacing: 0, marginTop: 2 },
  workloadCaption: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  workloadGraphic: { width: 57, height: 57, borderRadius: 20, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  track: { height: 9, borderRadius: 99, backgroundColor: '#EEE9E2', overflow: 'hidden', marginVertical: 15 },
  trackFill: { height: '100%', borderRadius: 99, backgroundColor: '#6651C7' },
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
