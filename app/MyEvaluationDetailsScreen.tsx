import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import AdaptiveGrid from './components/AdaptiveGrid';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import Ionicons from './icons/DutySyncIonicons';
import { EvaluationTimeline, RatingReadout, RevisionHistorySnapshots, SummativeStatusPill, formatSummativeDate } from './educatorHub/SummativeUI';
import { formatSummativeClinicalPlacement } from './educatorHub/summativeClinicalPlacement';
import { SUMMATIVE_TEMPLATE_V1 } from './educatorHub/summativeTemplateV1';
import { loadMyEvaluationDetails, respondToMyEvaluation } from './educatorHub/summativeService';
import type { MyEvaluationItem, SummativeDecision } from './educatorHub/summativeTypes';
import MySpotCheckDetailsView from './educatorHub/MySpotCheckDetailsView';
import TraineeReviewDetailsView from './educatorHub/TraineeReviewDetailsView';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { goBackOrFallback, useUnsavedChangesGuard, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { colors } from './theme';

function isOrienteeUser(user: any) { const values = [user?.role, user?.effectivePersonType, user?.personType].map((value) => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_')); return values.includes('orientee'); }

export default function MyEvaluationDetailsScreen(props: any) {
  const user = props?.route?.params?.user || {};
  const trainerReviewId = String(props?.route?.params?.trainerReviewId || '').trim();
  useAndroidNoHistoryBackFallback(props?.navigation, trainerReviewId
    ? { name: 'EducatorHub', params: { user, mode: 'traineeReviews' } }
    : { name: 'MyEvaluations', params: { user } });
  if (trainerReviewId) return <TraineeReviewDetailsView {...props} />;
  if (props?.route?.params?.reviewType === 'spot_check') return <MySpotCheckDetailsView {...props} />;
  return <SummativeEvaluationDetails {...props} />;
}

function SummativeEvaluationDetails({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.myEvaluationDetails);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession(); const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const preview = session.isViewAsActive; const blocked = session.isShowcaseActive || !isOrienteeUser(user); const focused = useIsFocused(); const evaluationId = String(route?.params?.evaluationId || '').trim();
  const [item, setItem] = useState<MyEvaluationItem | null>(null); const [loading, setLoading] = useState(!blocked); const [error, setError] = useState(''); const [reflection, setReflection] = useState(''); const [decision, setDecision] = useState<SummativeDecision>('accept'); const [dirty, setDirty] = useState(false); const [submitting, setSubmitting] = useState(false); const [infoCriterionId, setInfoCriterionId] = useState(''); const [reflectionError, setReflectionError] = useState('');
  const { allowNextExit } = useUnsavedChangesGuard(navigation, dirty);
  const load = useCallback(async () => { if (blocked || !evaluationId) return; setLoading(true); try { const result = await loadMyEvaluationDetails(evaluationId); setItem(result.item); setReflection(result.item?.traineeReflection || ''); setError(''); setDirty(false); } catch (loadError: any) { console.log('My evaluation load error:', loadError); setError('Could not load this evaluation. Please try again.'); } finally { setLoading(false); } }, [blocked, evaluationId]);
  useEffect(() => { if (focused) void load(); }, [focused, load]);
  function back() { goBackOrFallback(navigation, { name: 'MyEvaluations', params: { user } }); }
  async function submitResponse() { if (!item || submitting || preview) return; if (reflection.trim().length < 20) { setReflectionError('Enter at least 20 characters.'); setError(''); return; } setSubmitting(true); setReflectionError(''); setError(''); try { await respondToMyEvaluation(item.id, decision, reflection.trim()); allowNextExit(); setDirty(false); goBackOrFallback(navigation, { name: 'MyEvaluations', params: { user } }); } catch (submitError: any) { console.log('My evaluation response error:', submitError); setError('Could not save your response. Please try again.'); } finally { setSubmitting(false); } }

  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title="Unavailable" /></View></SafeAreaView>;
  if (loading && !item) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /></View></SafeAreaView>;
  if (!item) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title={error || 'Evaluation unavailable'} /></View></SafeAreaView>;
  const responseRequired = item.status === 'pending_trainee_review';
  const clinicalPlacement = formatSummativeClinicalPlacement({ targetArea: item.section || item.category, fallbackUnit: item.unit, fallbackSection: item.section, fallbackCategory: item.category });
  const canRespond = responseRequired && !preview;

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.shell}>
          <View style={s.topRow}><TouchableOpacity style={s.back} onPress={back} accessibilityRole="button"><Ionicons name="chevron-back" size={20} color={appearance.color(colors.navy, 'text')} /><Text style={s.backText}>My Evaluations</Text></TouchableOpacity><View style={s.statusRow}><SummativeStatusPill status={item.status} /></View></View>
          <View style={s.hero}><View style={s.heroBadge}><Ionicons name="ribbon-outline" size={24} color="#FFFFFF" /></View><Text style={s.kicker}>SUMMATIVE EVALUATION</Text><Text style={s.title}>{formatSummativeDate(item.dateKey)}</Text><Text style={s.meta}>{[item.evaluatorName, clinicalPlacement].filter(Boolean).join(' · ')}</Text><AdaptiveGrid minItemWidth={95} maxColumns={3} gap={7} style={s.heroFacts}><HeroFact label="LEVEL" value={String(item.level || '—').toUpperCase()} /><HeroFact label="SHIFT" value={item.shift || '—'} /><HeroFact label="PRECEPTOR" value={item.preceptorName || '—'} /></AdaptiveGrid></View>
          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={17} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          <EvaluationTimeline item={item} />
          <RevisionHistorySnapshots history={item.reviewHistory} />
          {item.status === 'rejected' ? <PremiumCard><Text style={s.cardKicker}>STATUS</Text><Text style={s.cardTitle}>Rejected</Text><Text style={s.copy}>{item.rejectionReason || 'Evaluation rejected.'}</Text></PremiumCard> : null}
          {item.lastReviewResponse ? <PremiumCard><Text style={s.cardKicker}>EVALUATOR RESPONSE</Text><Text style={s.cardTitle}>Review Response</Text><Text style={s.copy}>{item.lastReviewResponse}</Text></PremiumCard> : null}

          {SUMMATIVE_TEMPLATE_V1.map((section) => <PremiumCard key={section.id}><Text style={s.sectionTitle}>{section.label}</Text>{section.criteria.map((criterion) => { const infoOpen = infoCriterionId === criterion.id; return <View key={criterion.id} style={s.criterionWrap}><View style={s.criterion}><Text style={s.criterionText}>{criterion.label}</Text><TouchableOpacity style={[s.infoButton, infoOpen && s.infoButtonOn]} onPress={() => setInfoCriterionId(infoOpen ? '' : criterion.id)} accessibilityRole="button" accessibilityLabel={`About ${criterion.label}`}><Ionicons name={infoOpen ? 'close' : 'information-circle-outline'} size={17} color={infoOpen ? '#FFFFFF' : appearance.color('#6651C7', 'info')} /></TouchableOpacity><RatingReadout rating={item.responses?.[criterion.id]} /></View>{infoOpen ? <View style={s.infoPanel}><Ionicons name="bulb-outline" size={16} color={appearance.color("#6651C7", 'info')} /><Text style={s.infoText}>{criterion.description}</Text></View> : null}{item.criterionComments?.[criterion.id] ? <Text style={s.criterionComment}>{item.criterionComments[criterion.id]}</Text> : null}</View>; })}</PremiumCard>)}
          <PremiumCard><Text style={s.cardKicker}>EDUCATOR</Text><Text style={s.cardTitle}>Assignment & Notes</Text><Text style={s.copy}>{item.educatorNoteAssignment || 'No assignment or note entered.'}</Text></PremiumCard>
          <PremiumCard><Text style={s.cardKicker}>PRECEPTOR</Text><Text style={s.cardTitle}>Preceptor Recommendations</Text><Text style={s.copy}>{item.preceptorRecommendations || 'No recommendation entered.'}</Text></PremiumCard>
          <PremiumCard><Text style={s.cardKicker}>ORIENTEE</Text><Text style={s.cardTitle}>Orientee Recommendations</Text><Text style={s.copy}>{item.precepteeRecommendations || 'No recommendation entered.'}</Text></PremiumCard>

          {responseRequired ? <PremiumCard><View style={s.responseHead}><View style={s.responseHeadCopy}><Text style={s.cardKicker}>YOUR RESPONSE</Text><Text style={s.cardTitle}>Reflection</Text></View></View><TextInput value={reflection} onChangeText={(value) => { if (!canRespond) return; setReflection(value); if (value.trim().length >= 20) setReflectionError(''); setDirty(true); }} editable={canRespond} selectTextOnFocus={canRespond} maxLength={4000} placeholder="Write your reflection" placeholderTextColor={appearance.color(colors.mutedText, 'secondary')} multiline style={[s.textArea, !!reflectionError && s.textAreaError, !canRespond && s.textAreaReadOnly]} />{canRespond ? <View style={s.fieldMeta}>{reflectionError ? <Text style={s.inlineFieldError}>{reflectionError}</Text> : <Text style={s.fieldHint}>Minimum 20 characters</Text>}<Text style={s.charCount}>{reflection.length}/4000</Text></View> : null}<AdaptiveGrid minItemWidth={132} maxColumns={2} gap={8} style={s.decisions}><DecisionTile active={decision === 'accept'} icon="checkmark-circle-outline" title="Accept Evaluation" disabled={!canRespond} onPress={() => { if (!canRespond) return; setDecision('accept'); setDirty(true); }} /><DecisionTile active={decision === 'request_review'} icon="chatbox-ellipses-outline" title="Request Review" disabled={!canRespond} onPress={() => { if (!canRespond) return; setDecision('request_review'); setDirty(true); }} coral /></AdaptiveGrid><TouchableOpacity style={[s.submit, (submitting || !canRespond) && s.submitOff]} disabled={submitting || !canRespond} onPress={() => void submitResponse()} activeOpacity={0.86}>{submitting ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={s.submitText}>Submit Response</Text><Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></>}</TouchableOpacity></PremiumCard> : item.traineeReflection ? <PremiumCard><Text style={s.cardKicker}>YOUR RESPONSE</Text><Text style={s.cardTitle}>{item.traineeDecision === 'accept' ? 'Accepted' : 'Review Requested'}</Text><Text style={s.responseState}>{responseStateLabel(item)}</Text><Text style={s.copy}>{item.traineeReflection}</Text></PremiumCard> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function responseStateLabel(item: MyEvaluationItem) { if (item.status === 'pending_final_approval') return 'Awaiting Final Approval'; if (item.status === 'review_requested') return 'Awaiting Evaluator Review'; if (item.status === 'finalized') return item.finalizedWithOpenReview ? 'Final Approval · Review Preserved' : 'Approved'; if (item.status === 'rejected') return 'Closed · Rejected'; return ''; }

function HeroFact({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.myEvaluationDetails);
  const s = appearance.styles; return <View style={s.heroFact}><Text style={s.heroFactLabel}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={s.heroFactValue}>{value}</Text></View>; }
function DecisionTile({ active, icon, title, onPress, coral, disabled }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.myEvaluationDetails);
  const s = appearance.styles; return <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.84} style={[s.decision, active && (coral ? s.decisionCoral : s.decisionOn), disabled && s.decisionDisabled]}><Ionicons name={icon} size={20} color={active ? (coral ? appearance.color('#B4483E', 'danger') : appearance.color('#2B7655', 'success')) : appearance.color(colors.mutedText, 'secondary')} /><Text style={[s.decisionText, active && { color: coral ? appearance.color('#B4483E', 'danger') : appearance.color('#2B7655', 'success') }]}>{title}</Text></TouchableOpacity>; }

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 48 }, shell: { width: '100%', maxWidth: 820, alignSelf: 'center' }, center: { flex: 1, justifyContent: 'center', padding: 18 }, topRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7, marginBottom: 9 }, back: { minHeight: 44, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 }, backText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }, previewPill: { minHeight: 28, borderRadius: 999, backgroundColor: '#F0EDFF', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }, previewText: { color: '#6651C7', fontSize: 8, fontWeight: '900', letterSpacing: 0.5 },
  hero: { minHeight: 224, borderRadius: 30, backgroundColor: colors.navy, padding: 17, marginBottom: 12, overflow: 'hidden' }, heroBadge: { width: 48, height: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' }, kicker: { color: '#B9D0ED', fontSize: 9.5, fontWeight: '900', letterSpacing: 1, marginTop: 13 }, title: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 3 }, meta: { color: 'rgba(255,255,255,0.66)', fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 4 }, heroFacts: { marginTop: 15 }, heroFact: { minHeight: 59, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.075)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }, heroFactLabel: { color: 'rgba(255,255,255,0.54)', fontSize: 8, fontWeight: '900', letterSpacing: 0.45 }, heroFactValue: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontWeight: '900', marginTop: 3, maxWidth: '100%' }, error: { minHeight: 44, borderRadius: 15, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, marginBottom: 10 }, errorText: { flex: 1, color: '#A8433B', fontSize: 11.5, fontWeight: '800' },
  responseHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }, responseHeadCopy: { flex: 1, minWidth: 0 }, readOnlyPill: { minHeight: 28, borderRadius: 999, backgroundColor: '#F0EDFF', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }, readOnlyText: { color: '#6651C7', fontSize: 8, fontWeight: '900', letterSpacing: 0.45 }, responseState: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '900', marginTop: 5 },
  cardKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }, cardTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 2 }, copy: { color: colors.text, fontSize: 12.5, lineHeight: 19, fontWeight: '700', marginTop: 10 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 3 }, criterionWrap: { borderTopWidth: 1, borderTopColor: '#EEEAE4', paddingVertical: 9 }, criterion: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 }, criterionText: { flex: 1, minWidth: 0, color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '800' }, infoButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, infoButtonOn: { backgroundColor: '#6651C7' }, infoPanel: { borderRadius: 14, backgroundColor: '#F7F4FF', borderWidth: 1, borderColor: '#E1DAFF', flexDirection: 'row', alignItems: 'flex-start', gap: 7, padding: 9, marginTop: 4 }, infoText: { flex: 1, color: '#4D4668', fontSize: 10.8, lineHeight: 16, fontWeight: '700' }, criterionComment: { color: colors.mutedText, fontSize: 10.8, lineHeight: 16, fontWeight: '700', marginTop: 5 }, textArea: { minHeight: 130, borderRadius: 19, backgroundColor: '#F7F5F2', color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700', padding: 12, textAlignVertical: 'top', marginTop: 12 }, textAreaReadOnly: { opacity: 0.72, backgroundColor: '#F3F1EE' }, textAreaError: { borderWidth: 1, borderColor: '#D88C84', backgroundColor: '#FFF8F7' }, fieldMeta: { minHeight: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 5 }, inlineFieldError: { flex: 1, color: '#A8433B', fontSize: 10.5, fontWeight: '800' }, fieldHint: { flex: 1, color: colors.mutedText, fontSize: 10, fontWeight: '700' }, charCount: { color: colors.mutedText, fontSize: 10, fontWeight: '800' }, decisions: { marginTop: 10 }, decision: { minHeight: 66, borderRadius: 19, backgroundColor: '#F7F5F2', borderWidth: 1, borderColor: '#EEEAE4', padding: 10, justifyContent: 'space-between' }, decisionOn: { backgroundColor: '#EAF6EF', borderColor: '#C9E6D4' }, decisionCoral: { backgroundColor: '#FFF0EE', borderColor: '#F2CFCB' }, decisionDisabled: { opacity: 0.58 }, decisionText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 7 }, submit: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, marginTop: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, submitOff: { opacity: 0.55 }, submitText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
});
