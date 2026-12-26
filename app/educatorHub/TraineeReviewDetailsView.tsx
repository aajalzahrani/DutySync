import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { goBackOrFallback } from '../navigation/navigationBackPolicy';
import { formatSummativeClinicalPlacement } from './summativeClinicalPlacement';
import { RatingReadout, SummativeStatusPill } from './SummativeUI';
import { SUMMATIVE_TEMPLATE_V1 } from './summativeTemplateV1';
import { decideDailyClinicalTrainerReview, loadTraineeReviewDetails, markTraineeReviewViewed } from './educatorHubService';
import { SpotCheckStatusPill } from './EducatorHubUI';
import { useAppSession } from '../session/AppSessionContext';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import type { TraineeReviewDetailsItem, TraineeReviewSpotContent, TraineeReviewSummativeContent } from './educatorHubTypes';
import type { DailyClinicalTrainerContent } from '../dailyClinicalProgress/dailyClinicalProgressTypes';
import { TraineeEventBadge } from './TraineeEventBadge';
import DailyClinicalProgressTimeline from '../dailyClinicalProgress/DailyClinicalProgressTimeline';
import DailyClinicalIdentityStrip from '../dailyClinicalProgress/DailyClinicalIdentityStrip';
const DAILY_DOMAIN = require('../../functions/shared/domain/dailyClinicalProgress');
const MIN_NOTE_CHARACTERS = Number(DAILY_DOMAIN.MIN_NOTE_CHARACTERS || 50);
const MAX_NOTE_CHARACTERS = Number(DAILY_DOMAIN.MAX_NOTE_CHARACTERS || 500);

export default function TraineeReviewDetailsView({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession(); const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const trainerQueueFallback = { name: 'EducatorHub', params: { user, mode: 'traineeReviews' } };
  const focused = useIsFocused(); const trainerReviewId = String(route?.params?.trainerReviewId || '').trim();
  const [item, setItem] = useState<TraineeReviewDetailsItem | null>(null); const [loading, setLoading] = useState(!!trainerReviewId); const [error, setError] = useState(''); const markingRef = useRef('');
  const load = useCallback(async () => {
    if (!trainerReviewId) return;
    setLoading(true);
    try {
      const result = await loadTraineeReviewDetails(trainerReviewId); const value = result?.item || null; setItem(value); setError('');
      if (!viewAsPreview && value && Number(value.viewedAtMs || 0) <= 0 && markingRef.current !== trainerReviewId) {
        markingRef.current = trainerReviewId;
        void markTraineeReviewViewed(trainerReviewId).then((marked) => setItem((current) => current?.id === trainerReviewId ? { ...current, viewedAtMs: marked.viewedAtMs } : current)).catch((viewError) => console.log('Orientee Review first-view marker error:', viewError));
      }
    } catch (loadError: any) { console.log('Orientee Review details load error:', loadError); setError('Could not load this orientee review.'); }
    finally { setLoading(false); }
  }, [trainerReviewId, viewAsPreview]);
  useEffect(() => { if (focused) void load(); }, [focused, load]);

  return <SafeAreaView style={ui.screen} edges={['top','bottom']}><ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}><View style={s.shell}>
    <LinearGradient colors={['#071C38','#123A59','#172A51']} style={s.hero}><View style={s.orbA}/><View style={s.heroTop}><TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, trainerQueueFallback)} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity><View style={s.readOnlyPill}><Ionicons name={item?.reviewType === 'daily_clinical_progress' ? 'create-outline' : 'eye-outline'} size={13} color="#FFFFFF"/><Text style={s.readOnlyText}>{item?.reviewType === 'daily_clinical_progress' ? 'PRECEPTOR REVIEW' : 'REVIEW DETAILS'}</Text></View></View><Text style={s.kicker}>ORIENTEE REVIEWS</Text><Text style={s.title}>{item?.traineeName || 'Clinical Review'}</Text>{item?.activeEvent ? <TraineeEventBadge event={item.activeEvent} /> : null}<Text style={s.subtitle}>{item ? `${item.reviewType === 'daily_clinical_progress' ? 'Daily Statistics and Evaluation' : item.reviewType === 'summative' ? 'Summative Evaluation' : 'Clinical Spot Check'} · ${formatDate(item.dateKey)}` : 'Loading clinical review'}</Text></LinearGradient>
    {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')}/><Text style={s.errorText}>{error}</Text></View>}
    {loading && !item ? <View style={s.loading}><ActivityIndicator color={appearance.color(colors.purple, 'info')}/><Text style={s.loadingText}>Loading review...</Text></View> : !item ? <EmptyBox title="Review unavailable" subtitle="This review is unavailable."/> : <>
      {item.content.reviewType === 'spot_check' ? <SpotContent content={item.content as TraineeReviewSpotContent}/> : item.content.reviewType === 'daily_clinical_progress' ? <DailyClinicalContent content={item.content as DailyClinicalTrainerContent} readOnly={viewAsPreview} onDone={() => goBackOrFallback(navigation, trainerQueueFallback)} /> : <SummativeContent content={item.content as TraineeReviewSummativeContent}/>}
    </>}
  </View></ScrollView></SafeAreaView>;
}

function SpotContent({ content }: { content: TraineeReviewSpotContent }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const placement = formatSummativeClinicalPlacement({ fallbackUnit: content.unit, fallbackSection: content.section, fallbackCategory: content.category });
  return <><PremiumCard style={s.contextCard}><View style={s.cardTop}><View style={{flex:1,minWidth:0}}><Text style={s.cardKicker}>CLINICAL SPOT CHECK</Text><Text style={s.cardTitle}>{formatDate(content.dateKey)}</Text><Text style={s.cardMeta}>{[content.shift,placement].filter(Boolean).join(' · ')}</Text></View><SpotCheckStatusPill status={content.status}/></View><Fact label="Educator" value={content.educatorName || 'Recorded educator'}/><Fact label="Preceptor" value={content.preceptorName || 'Recorded preceptor'}/><Fact label="Level" value={content.level ? content.level.replace(/^./, (value) => value.toUpperCase()) : 'Not recorded'}/><Fact label="Months in Training" value={String(content.totalMonths || 0)} last/></PremiumCard><ReadOnlyNote label="Assignment & Notes" value={content.educatorComments} prominent/><ReadOnlyNote label="Preceptor Recommendations" value={content.preceptorRecommendations}/><ReadOnlyNote label="Orientee Recommendations" value={content.precepteeRecommendations}/><ReadOnlyNote label="Orientee comment" value={content.traineeComment} prominent={!!content.traineeComment}/></>;
}

function SummativeContent({ content }: { content: TraineeReviewSummativeContent }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const placement = formatSummativeClinicalPlacement({ fallbackUnit: content.unit, fallbackSection: content.section, fallbackCategory: content.category });
  return <><PremiumCard style={s.contextCard}><View style={s.cardTop}><View style={{flex:1,minWidth:0}}><Text style={s.cardKicker}>SUMMATIVE EVALUATION</Text><Text style={s.cardTitle}>{formatDate(content.dateKey)}</Text><Text style={s.cardMeta}>{[content.level,content.shift,placement].filter(Boolean).join(' · ')}</Text></View><SummativeStatusPill status={content.status as any}/></View><Fact label="Evaluator" value={content.evaluatorName || 'Recorded evaluator'}/><Fact label="Preceptor" value={content.preceptorName || 'Recorded preceptor'}/><Fact label="Level" value={content.level ? content.level.replace(/^./, (value) => value.toUpperCase()) : 'Not recorded'}/><Fact label="Months in Training" value={String(content.totalMonths || 0)} last/></PremiumCard>
    {SUMMATIVE_TEMPLATE_V1.map((section) => <PremiumCard key={section.id}><Text style={s.sectionTitle}>{section.label}</Text>{section.criteria.map((criterion) => <View key={criterion.id} style={s.criterion}><View style={s.criterionTop}><Text style={s.criterionLabel}>{criterion.label}</Text><RatingReadout rating={content.responses?.[criterion.id] as any}/></View>{content.criterionComments?.[criterion.id] ? <Text style={s.criterionComment}>{content.criterionComments[criterion.id]}</Text> : null}</View>)}</PremiumCard>)}
    <ReadOnlyNote label="Assignment & Notes" value={content.educatorNoteAssignment}/><ReadOnlyNote label="Preceptor Recommendations" value={content.preceptorRecommendations}/><ReadOnlyNote label="Orientee Recommendations" value={content.precepteeRecommendations}/><ReadOnlyNote label="Orientee reflection" value={content.traineeReflection} prominent={!!content.traineeReflection}/>
  </>;
}


function DailyClinicalContent({ content, readOnly, onDone }: { content: DailyClinicalTrainerContent; readOnly: boolean; onDone: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const [verified, setVerified] = useState<Record<string, number>>(() => Object.keys(content.trainerVerifiedStatistics || {}).length ? { ...content.trainerVerifiedStatistics } : { ...content.statistics });
  const [ratings, setRatings] = useState<Record<string, string>>(() => ({ ...(content.trainerRatings || {}) }));
  const [criterionComments, setCriterionComments] = useState<Record<string, string>>(() => ({ ...(content.trainerCriterionComments || {}) }));
  const [comment, setComment] = useState(content.preceptorComment || '');
  const [assignment, setAssignment] = useState(content.assignment || '');
  const [returnReason, setReturnReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const template = useMemo(() => DAILY_DOMAIN.getDailyClinicalTemplate(content.area, content.trackId), [content.area, content.trackId]);
  const sections = template?.sections || [];
  const canAct = !readOnly && content.requiresTrainer !== false && ['pending_trainer', 'returned_to_trainer'].includes(content.status);
  const canReturnToOrientee = canAct && content.status === 'pending_trainer';
  const lowCommentInvalid = DAILY_DOMAIN.EVALUATION_DOMAINS.some((domain: any) => {
    const rating = ratings[domain.id];
    if (!['below_average','unacceptable'].includes(String(rating || '').toLowerCase())) return false;
    const length = String(criterionComments[domain.id] || '').trim().length;
    return length < MIN_NOTE_CHARACTERS || length > MAX_NOTE_CHARACTERS;
  });
  const missingRating = DAILY_DOMAIN.EVALUATION_DOMAINS.some((domain: any) => !ratings[domain.id]);
  const commonInvalid = comment.trim().length < MIN_NOTE_CHARACTERS || comment.trim().length > MAX_NOTE_CHARACTERS || assignment.trim().length > MAX_NOTE_CHARACTERS;

  function setRating(domainId: string, value: string) {
    setRatings((prev) => ({ ...prev, [domainId]: value }));
    if (!['below_average','unacceptable'].includes(value)) {
      setCriterionComments((prev) => { const next = { ...prev }; delete next[domainId]; return next; });
    }
  }

  async function decide(decision: 'approve' | 'return') {
    if (!canAct || submitting) return;
    if (decision === 'return' && !canReturnToOrientee) {
      Alert.alert('Educator re-review', 'This entry was returned by the Educator and must be resubmitted to the Educator.'); return;
    }
    if (decision === 'approve' && missingRating) { Alert.alert('Daily Evaluation', 'Complete all four ratings before approving.'); return; }
    if (decision === 'approve' && commonInvalid) { Alert.alert('Preceptor comment', `Enter ${MIN_NOTE_CHARACTERS}–${MAX_NOTE_CHARACTERS} characters. Assignment can be up to ${MAX_NOTE_CHARACTERS} characters.`); return; }
    if (decision === 'approve' && lowCommentInvalid) { Alert.alert('Rating comment required', `Every Below Average or Unacceptable item needs its own ${MIN_NOTE_CHARACTERS}–${MAX_NOTE_CHARACTERS} character comment.`); return; }
    if (decision === 'return' && (returnReason.trim().length < MIN_NOTE_CHARACTERS || returnReason.trim().length > MAX_NOTE_CHARACTERS)) { Alert.alert('Return reason', `Enter ${MIN_NOTE_CHARACTERS}–${MAX_NOTE_CHARACTERS} characters.`); return; }
    setSubmitting(true);
    try {
      await decideDailyClinicalTrainerReview({ recordId: content.id, decision, verifiedStatistics: verified, ratings, criterionComments, preceptorComment: comment, assignment, reason: returnReason, expectedRevision: content.revision });
      const returned = decision === 'return';
      Alert.alert(returned ? 'Returned to Orientee' : 'Forwarded to Educator', returned ? 'The orientee can update the same entry and submit it back to you.' : 'Your review is complete. This is now awaiting final Educator review.', [{ text: 'OK', onPress: onDone }]);
    } catch (error: any) { console.log('Preceptor review action error:', error); Alert.alert('Could not complete review', 'Please try again.'); }
    finally { setSubmitting(false); }
  }

  const label = content.trackLabel || (content.area === 'gc' ? 'General Care' : content.area === 'cc' ? 'Critical Care' : 'Ambulatory');
  const insight = content.preceptorInsights;
  return <>
    {content.status === 'returned_to_trainer' && content.educatorReturnReason ? <View style={s.dailyReturn}><View style={s.dailyReturnIcon}><Ionicons name="return-down-back-outline" size={18} color={appearance.color("#B65B47", 'danger')} /></View><View style={{flex:1}}><Text style={s.dailyReturnTitle}>Educator requested another review</Text><Text style={s.dailyReturnText}>{content.educatorReturnReason}</Text></View></View> : null}
    <PremiumCard style={s.contextCard}>
      <View style={s.cardTop}><View style={{flex:1,minWidth:0}}><Text style={s.cardKicker}>DAILY STATISTICS AND EVALUATION</Text><Text style={s.cardTitle}>{label} · {formatDate(content.dateKey)}</Text><Text style={s.cardMeta}>{[content.shiftCode, content.unit, content.section].filter(Boolean).join(' · ')}</Text></View><View style={s.dailyStatus}><Text style={s.dailyStatusText}>{content.status === 'returned_to_trainer' ? 'RE-REVIEW' : 'PENDING'}</Text></View></View>
      <DailyClinicalIdentityStrip orienteeName={content.traineeName || 'Orientee'} preceptorName={content.trainerName || 'Preceptor'} assignedEducatorName={content.assignedEducatorName || ''} requiresTrainer={content.requiresTrainer} />
      {Number(content.firstTraineeSubmittedAtMs || 0) > 0 ? <Fact label="First submitted" value={new Date(content.firstTraineeSubmittedAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })} /> : null}
      {Number(content.lastTraineeResubmittedAtMs || 0) > 0 ? <Fact label="Last resubmitted" value={new Date(content.lastTraineeResubmittedAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })} /> : null}
      {Number(content.traineeSubmissionDueAtMs || 0) > 0 ? <Fact label="Shift due" value={new Date(content.traineeSubmissionDueAtMs!).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })} /> : null}
      {content.lateEntryVerified && content.lateEntry ? <Text style={s.dailyReturnText}>Late Entry · First submission was after the original shift ended</Text> : null}
      {content.actionDueAtMs > Date.now() ? <View style={s.preceptorDue}><Ionicons name="timer-outline" size={15} color={appearance.color("#6651C7", 'info')}/><Text style={s.preceptorDueText}>{content.status === 'returned_to_trainer' ? 'Correction reminder in about ' : 'About '}{Math.max(0,Math.ceil((content.actionDueAtMs-Date.now())/3600000))}h{content.status === 'returned_to_trainer' ? '' : ' remaining'}</Text></View> : null}
    </PremiumCard>
    <PreceptorInsights insight={insight} />
    {sections.map((section: any) => <PremiumCard key={section.id}><Text style={s.sectionTitle}>{section.label}</Text><View style={s.dailyStatsGrid}>{section.items.map((field: any) => { const original=Number(content.statistics?.[field.id]||0); const value=Number(verified[field.id]??original); const changed=value!==original; return <TrainerNumericStepper key={field.id} label={field.label} unit={field.unit} value={value} original={original} editable={canAct} onChange={(next)=>setVerified((prev)=>({...prev,[field.id]:next}))} changed={changed}/>; })}</View></PremiumCard>)}
    <ReadOnlyNote label="Orientee Comment" value={content.traineeReflection} prominent />
    <PremiumCard>
      <Text style={s.cardKicker}>DAILY EVALUATION</Text><Text style={s.cardTitle}>Preceptor assessment</Text>
      {DAILY_DOMAIN.EVALUATION_DOMAINS.map((domain: any) => { const rating=ratings[domain.id]; const low=['below_average','unacceptable'].includes(String(rating||'').toLowerCase()); return <View key={domain.id} style={s.dailyRatingBlock}><Text style={s.dailyRatingTitle}>{domain.label}</Text><Text style={s.dailySectionMeta}>{domain.description}</Text><View style={s.dailyRatingChoices}>{DAILY_DOMAIN.PERFORMANCE_RATINGS.map((value:string)=>{const active=rating===value; return <TouchableOpacity disabled={!canAct} key={value} style={[s.dailyRatingChoice,active&&s.dailyRatingChoiceOn]} onPress={()=>setRating(domain.id,value)}><Text style={[s.dailyRatingText,active&&s.dailyRatingTextOn]}>{DAILY_DOMAIN.RATING_LABELS[value]}</Text></TouchableOpacity>;})}</View>{low?<View style={s.lowCommentBox}><View style={s.lowCommentHead}><Ionicons name="alert-circle-outline" size={16} color={appearance.color("#B65B47", 'danger')}/><Text style={s.lowCommentTitle}>Comment required for approval</Text></View><DailyTextArea label={`${domain.label} Comment`} placeholder={`Explain this ${DAILY_DOMAIN.RATING_LABELS[rating]} rating`} value={criterionComments[domain.id]||''} editable={canAct} onChange={(value)=>setCriterionComments((prev)=>({...prev,[domain.id]:value}))} compact requiredMin={0}/></View>:null}</View>; })}
      <DailyTextArea label="Preceptor Comment · Required for approval only" placeholder="Overall feedback for the orientee (minimum 50 characters to approve)" value={comment} editable={canAct} onChange={setComment}/>
      <DailyTextArea label="Assignment" placeholder="Match the orientee level with the next assignment" value={assignment} editable={canAct} onChange={setAssignment}/>
    </PremiumCard>
    {canAct ? <>
      {canReturnToOrientee ? <View style={s.dailyReturnPanel}><DailyTextArea label="Return to Orientee" placeholder="Reason for returning" value={returnReason} editable onChange={setReturnReason} compact requiredMin={MIN_NOTE_CHARACTERS}/></View> : <View style={s.guardrail}><View style={s.guardrailIcon}><Ionicons name="lock-closed-outline" size={19} color={appearance.color("#4E7562", 'success')}/></View><View style={{flex:1}}><Text style={s.guardrailTitle}>Returned by Educator</Text><Text style={s.dailySectionMeta}>Update your Preceptor review and resubmit only to the Educator.</Text></View></View>}
      <View style={s.dailyActions}>{canReturnToOrientee ? <TouchableOpacity style={[s.dailyReturnButton,(returnReason.trim().length<MIN_NOTE_CHARACTERS||returnReason.trim().length>MAX_NOTE_CHARACTERS)&&{opacity:.55}]} onPress={()=>void decide('return')} disabled={submitting||returnReason.trim().length<MIN_NOTE_CHARACTERS||returnReason.trim().length>MAX_NOTE_CHARACTERS}><Text style={s.dailyReturnButtonText}>Return to Orientee</Text></TouchableOpacity>:null}<TouchableOpacity style={[s.dailyApproveButton,(commonInvalid||lowCommentInvalid||missingRating)&&{opacity:.55}]} onPress={()=>void decide('approve')} disabled={submitting||commonInvalid||lowCommentInvalid||missingRating}><Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF"/><Text style={s.dailyApproveText}>{submitting?'Working…':content.status==='returned_to_trainer'?'Resubmit to Educator':'Approve & Forward'}</Text></TouchableOpacity></View>
    </> : null}
    <DailyClinicalProgressTimeline timeline={content.timeline} title="Daily Progress timeline" />
  </>;
}

function PreceptorInsights({ insight }: { insight: DailyClinicalTrainerContent['preceptorInsights'] }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const summative=insight?.summative; const focus=insight?.dailyStatistics?.focusItems||[];
  return <PremiumCard style={s.insightCard}><View style={s.insightTop}><View style={s.insightIcon}><Ionicons name="telescope-outline" size={20} color={appearance.color("#6651C7", 'info')}/></View><View style={{flex:1}}><Text style={s.cardKicker}>ORIENTEE REVIEW CONTEXT</Text><Text style={s.cardTitle}>Previous performance at a glance</Text></View></View><View style={s.insightMetrics}><InsightMetric value={summative?.finalizedCount||0} label="SUMMATIVE REVIEWS"/><InsightMetric value={summative?.averageScore||0} label="AVG / 5"/><InsightMetric value={insight?.dailyStatistics?.priorFinalizedRecords||0} label="PRIOR DAILY"/></View><View style={s.focusHead}><Text style={s.focusTitle}>Daily Statistics focus</Text><Text style={s.focusCount}>{focus.length} item{focus.length===1?'':'s'}</Text></View>{!focus.length?<View style={s.focusClear}><Ionicons name="checkmark-circle-outline" size={17} color={appearance.color("#2F7659", 'success')}/><Text style={s.focusClearText}>No prior item is below 1 or missing an entry.</Text></View>:<View style={s.focusGrid}>{focus.slice(0,18).map((item)=><View key={item.id} style={[s.focusItem,item.state==='no_previous_entry'&&s.focusItemEmpty]}><Text style={s.focusItemValue}>{item.state==='no_previous_entry'?'NO ENTRY':item.total}</Text><Text style={s.focusItemLabel}>{item.label}</Text><Text style={s.focusItemMeta}>{item.state==='no_previous_entry'?'No previous entry':`${item.recordedDays} recorded day${item.recordedDays===1?'':'s'}`}</Text></View>)}</View>}</PremiumCard>;
}
function InsightMetric({value,label}:{value:number;label:string}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles; return <View style={s.insightMetric}><Text style={s.insightMetricValue}>{Number.isInteger(Number(value))?Number(value):Number(value).toFixed(2)}</Text><Text style={s.insightMetricLabel}>{label}</Text></View>; }

function TrainerNumericStepper({ label, unit, value, original, editable, changed, onChange }: { label: string; unit?: string; value: number; original: number; editable: boolean; changed: boolean; onChange: (value: number) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const commit = (next: number) => onChange(Math.min(99999, Math.max(0, Math.round(next * 100) / 100)));
  return <View style={[s.dailyStatCard, changed && s.dailyStatCardChanged]}><View style={s.dailyStatTop}><View style={{flex:1,minWidth:0}}><Text style={s.dailyStatLabel}>{label}</Text>{changed ? <Text style={s.dailyChanged}>Reported {original} → Verified {value}</Text> : <Text style={s.dailyReported}>Reported {original}</Text>}</View>{unit && unit !== 'count' ? <Text style={s.dailyUnit}>{unit}</Text> : null}</View><View style={s.dailyStepperRow}><TouchableOpacity disabled={!editable} style={[s.dailyStepButton,!editable&&s.dailyStepDisabled]} onPress={() => commit(value - 1)}><Ionicons name="remove" size={17} color={appearance.color("#315268", 'text')}/></TouchableOpacity><TextInput editable={editable} selectTextOnFocus keyboardType="decimal-pad" value={String(value)} onChangeText={(text) => { const parsed = Number(text.replace(/[^0-9.]/g,'')); commit(Number.isFinite(parsed) ? parsed : 0); }} style={[s.dailyStatInput,!editable&&s.dailyStatInputReadOnly,changed&&s.dailyStatInputChanged]} /><TouchableOpacity disabled={!editable} style={[s.dailyStepButton,s.dailyStepPlus,!editable&&s.dailyStepDisabled]} onPress={() => commit(value + 1)}><Ionicons name="add" size={17} color="#FFFFFF"/></TouchableOpacity></View></View>;
}

function DailyTextArea({ label, placeholder, value, editable, onChange, compact = false, requiredMin = 0 }: { label: string; placeholder: string; value: string; editable: boolean; onChange: (value: string) => void; compact?: boolean; requiredMin?: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles;
  const count = value.trim().length;
  return <View style={s.dailyTextGroup}><View style={s.dailyTextHead}><Text style={s.dailyInputLabel}>{label}</Text><Text style={[s.dailyCharCount, ((requiredMin > 0 && count < requiredMin) || count > MAX_NOTE_CHARACTERS) && s.dailyCharCountNeeded]}>{`${count.toLocaleString()} / ${MAX_NOTE_CHARACTERS.toLocaleString()}${requiredMin > 0 ? ` · minimum ${requiredMin}` : ''}`}</Text></View><TextInput maxLength={MAX_NOTE_CHARACTERS} editable={editable} value={value} onChangeText={onChange} multiline textAlignVertical="top" style={[compact?s.dailyReturnInput:s.dailyTextArea,!editable&&s.dailyStatInputReadOnly]} placeholder={placeholder} placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}/></View>;
}

function Fact({label,value,last}:{label:string;value:string;last?:boolean}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles; return <View style={[s.fact,!last&&s.factDivider]}><Text style={s.factLabel}>{label}</Text><Text style={s.factValue}>{value}</Text></View>; }
function ReadOnlyNote({label,value,prominent}:{label:string;value:string;prominent?:boolean}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviewDetails);
  const s = appearance.styles; return <PremiumCard style={prominent ? { ...s.note, ...s.noteProminent } : s.note}><Text style={s.noteLabel}>{label}</Text><Text style={value?s.noteValue:s.noteEmpty}>{value||'No entry'}</Text></PremiumCard>; }
function formatDate(value:string){const date=new Date(`${value}T12:00:00Z`);return Number.isNaN(date.getTime())?value:date.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});}

const baseReviewedStyles=StyleSheet.create({
  scroll:{paddingHorizontal:16,paddingTop:8,paddingBottom:48},shell:{width:'100%',maxWidth:840,alignSelf:'center'},hero:{minHeight:190,borderRadius:30,padding:17,overflow:'hidden',marginBottom:12},orbA:{position:'absolute',width:210,height:210,borderRadius:105,right:-72,top:-100,backgroundColor:'rgba(136,188,222,0.13)'},heroTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},back:{width:44,height:44,borderRadius:16,backgroundColor:'rgba(255,255,255,0.10)',alignItems:'center',justifyContent:'center'},readOnlyPill:{minHeight:30,borderRadius:999,backgroundColor:'rgba(255,255,255,0.10)',paddingHorizontal:9,flexDirection:'row',alignItems:'center',gap:4},readOnlyText:{color:'#FFFFFF',fontSize:9.5,fontWeight:'900',letterSpacing:.5},kicker:{color:'#B9D0ED',fontSize:9.5,fontWeight:'900',letterSpacing:1,marginTop:13},title:{color:'#FFFFFF',fontSize:24,lineHeight:29,fontWeight:'900',marginTop:3},subtitle:{color:'rgba(255,255,255,0.67)',fontSize:11.5,lineHeight:16,fontWeight:'800',marginTop:4},error:{minHeight:46,borderRadius:16,backgroundColor:'#FFF0EE',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,marginBottom:11},errorText:{flex:1,color:'#A8433B',fontSize:12,fontWeight:'800'},loading:{minHeight:180,alignItems:'center',justifyContent:'center',gap:9},loadingText:{color:colors.mutedText,fontSize:12,fontWeight:'700'},guardrail:{minHeight:82,borderRadius:21,backgroundColor:'#F6FBF8',borderWidth:1,borderColor:'#D9EBE0',padding:12,flexDirection:'row',alignItems:'flex-start',gap:10,marginBottom:11},guardrailIcon:{width:40,height:40,borderRadius:14,backgroundColor:'#E9F5ED',alignItems:'center',justifyContent:'center'},guardrailTitle:{color:'#244F3D',fontSize:13,fontWeight:'900'},guardrailText:{color:'#577467',fontSize:10.8,lineHeight:16,fontWeight:'700',marginTop:3},contextCard:{marginBottom:10},cardTop:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10,marginBottom:8},cardKicker:{color:'#6651C7',fontSize:9.5,fontWeight:'900',letterSpacing:.8},cardTitle:{color:colors.text,fontSize:17,fontWeight:'900',marginTop:2},cardMeta:{color:colors.mutedText,fontSize:11,lineHeight:15,fontWeight:'700',marginTop:3},fact:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingVertical:7},factDivider:{borderBottomWidth:1,borderBottomColor:'#F0ECE7'},factLabel:{color:colors.mutedText,fontSize:10.5,fontWeight:'800'},factValue:{color:colors.text,fontSize:11.5,fontWeight:'900',textAlign:'right',maxWidth:'65%'},note:{marginBottom:9},noteProminent:{borderColor:'#DDD6FF',backgroundColor:'#FFFEFF'},noteLabel:{color:colors.text,fontSize:12.5,fontWeight:'900'},noteValue:{color:colors.text,fontSize:12.3,lineHeight:18,fontWeight:'700',marginTop:7},noteEmpty:{color:colors.mutedText,fontSize:11,fontStyle:'italic',fontWeight:'700',marginTop:7},sectionTitle:{color:colors.text,fontSize:15,fontWeight:'900',marginBottom:3},criterion:{borderTopWidth:1,borderTopColor:'#EEEAE4',paddingVertical:9},criterionTop:{minHeight:34,flexDirection:'row',alignItems:'center',gap:8},criterionLabel:{flex:1,minWidth:0,color:colors.text,fontSize:11.2,lineHeight:15,fontWeight:'800'},criterionComment:{color:colors.mutedText,fontSize:10.5,lineHeight:15,fontWeight:'700',marginTop:5},dailyReturn:{borderRadius:20,backgroundColor:'#FFF8F3',borderWidth:1,borderColor:'#F1DACD',padding:12,flexDirection:'row',gap:9,marginBottom:10},dailyReturnIcon:{width:36,height:36,borderRadius:13,backgroundColor:'#FFF0EA',alignItems:'center',justifyContent:'center'},dailyReturnTitle:{color:'#9B4E3F',fontSize:11.5,fontWeight:'900'},dailyReturnText:{color:'#7C6059',fontSize:10,lineHeight:15,fontWeight:'700',marginTop:3},dailyStatus:{minHeight:27,borderRadius:999,backgroundColor:'#E9F5F5',paddingHorizontal:9,alignItems:'center',justifyContent:'center'},dailyStatusText:{color:'#17677A',fontSize:9,fontWeight:'900',letterSpacing:.45},dailySectionMeta:{color:colors.mutedText,fontSize:10.5,lineHeight:13,fontWeight:'700',marginTop:3,marginBottom:8},dailyStatsGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:8,marginTop:8},dailyStatCard:{width:'48%',minHeight:108,borderRadius:18,backgroundColor:'#F8FAFB',borderWidth:1,borderColor:'#E7ECEF',padding:10},dailyStatCardChanged:{borderColor:'#BFDCD6',backgroundColor:'#F4FBF9'},dailyStatTop:{flexDirection:'row',gap:8,alignItems:'flex-start'},dailyStatLabel:{color:colors.text,fontSize:10.6,lineHeight:14,fontWeight:'800'},dailyReported:{color:colors.mutedText,fontSize:9.5,fontWeight:'700',marginTop:3},dailyChanged:{color:'#2F7659',fontSize:9.5,fontWeight:'900',marginTop:3},dailyUnit:{color:'#60727E',fontSize:9,fontWeight:'900',backgroundColor:'#EAF0F3',paddingHorizontal:7,paddingVertical:3,borderRadius:999,overflow:'hidden'},dailyStepperRow:{flexDirection:'row',alignItems:'center',gap:4,marginTop:8},dailyStepButton:{width:31,height:36,borderRadius:11,backgroundColor:'#E9EFF2',alignItems:'center',justifyContent:'center'},dailyStepPlus:{backgroundColor:'#17677A'},dailyStepDisabled:{opacity:.45},dailyStatInput:{flex:1,minWidth:30,height:36,borderRadius:11,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#DDE5E9',color:colors.text,textAlign:'center',fontSize:13,fontWeight:'900',paddingHorizontal:3},dailyStatInputReadOnly:{opacity:.72,backgroundColor:'#F0F2F4'},dailyStatInputChanged:{borderColor:'#86BDAF'},dailyRatingBlock:{borderTopWidth:1,borderTopColor:'#ECEEF1',paddingVertical:11},dailyRatingTitle:{color:colors.text,fontSize:11.5,fontWeight:'900'},dailyRatingChoices:{flexDirection:'row',flexWrap:'wrap',gap:5,marginTop:8},dailyRatingChoice:{borderRadius:999,backgroundColor:'#F2F3F6',paddingVertical:7,paddingHorizontal:9},dailyRatingChoiceOn:{backgroundColor:'#6651C7'},dailyRatingText:{color:colors.mutedText,fontSize:9.5,fontWeight:'900'},dailyRatingTextOn:{color:'#FFFFFF'},dailyTextGroup:{marginTop:11},dailyTextHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},dailyInputLabel:{color:colors.text,fontSize:10.5,fontWeight:'900'},dailyCharCount:{color:colors.mutedText,fontSize:10,fontWeight:'800'},dailyCharCountNeeded:{color:'#A8473D'},dailyTextArea:{minHeight:108,borderRadius:16,backgroundColor:'#F7F8FA',padding:12,color:colors.text,fontSize:11.3,lineHeight:17,textAlignVertical:'top',marginTop:7,borderWidth:1,borderColor:'#E7E9ED'},dailyReturnPanel:{borderRadius:20,backgroundColor:'#FFF8F3',borderWidth:1,borderColor:'#F1DACD',padding:12,marginTop:10},dailyReturnInput:{minHeight:82,borderRadius:14,backgroundColor:'#FFFFFF',padding:11,color:colors.text,fontSize:11,lineHeight:16,textAlignVertical:'top',marginTop:7,borderWidth:1,borderColor:'#F0DED5'},dailyActions:{flexDirection:'row',gap:8,marginTop:11,marginBottom:11},dailyReturnButton:{flex:1,minHeight:50,borderRadius:16,backgroundColor:'#FFF0EA',alignItems:'center',justifyContent:'center'},dailyReturnButtonText:{color:'#B65B47',fontSize:10.2,fontWeight:'900'},dailyApproveButton:{flex:1.25,minHeight:50,borderRadius:16,backgroundColor:'#2F7659',alignItems:'center',justifyContent:'center',flexDirection:'row',gap:6},dailyApproveText:{color:'#FFFFFF',fontSize:10.2,fontWeight:'900'},windowCard:{marginTop:2,marginBottom:10,flexDirection:'row',alignItems:'center',gap:10,backgroundColor:'#F8F6FF',borderColor:'#E2DCFA'},windowTitle:{color:'#51458D',fontSize:12.5,fontWeight:'900'},windowText:{color:'#6C6590',fontSize:10.5,lineHeight:15,fontWeight:'700',marginTop:2},
  preceptorDue:{marginTop:12,borderRadius:14,backgroundColor:'#F5F2FF',padding:9,flexDirection:'row',alignItems:'center',gap:7},
  preceptorDueText:{flex:1,color:'#62598D',fontSize:9.5,fontWeight:'800'},
  lowCommentBox:{marginTop:9,borderRadius:16,backgroundColor:'#FFF8F4',borderWidth:1,borderColor:'#F0D8CC',padding:10},
  lowCommentHead:{flexDirection:'row',alignItems:'center',gap:6}, lowCommentTitle:{color:'#A85543',fontSize:9.3,fontWeight:'900'},
  insightCard:{overflow:'hidden'}, insightTop:{flexDirection:'row',gap:10,alignItems:'flex-start'}, insightIcon:{width:42,height:42,borderRadius:15,backgroundColor:'#F1EEFF',alignItems:'center',justifyContent:'center'},
  insightMetrics:{flexDirection:'row',gap:7,marginTop:13}, insightMetric:{flex:1,minHeight:66,borderRadius:17,backgroundColor:'#F7F8FA',alignItems:'center',justifyContent:'center',paddingHorizontal:5}, insightMetricValue:{color:'#6651C7',fontSize:17,fontWeight:'900'}, insightMetricLabel:{color:colors.mutedText,fontSize:7.9,fontWeight:'900',letterSpacing:.35,textAlign:'center',marginTop:3},
  focusHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:15}, focusTitle:{color:colors.text,fontSize:11.2,fontWeight:'900'}, focusCount:{color:'#6651C7',fontSize:9.5,fontWeight:'900'},
  focusGrid:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8}, focusItem:{width:'48%',flexGrow:1,minHeight:78,borderRadius:16,backgroundColor:'#FFF6F1',borderWidth:1,borderColor:'#F0D7C9',padding:9}, focusItemEmpty:{backgroundColor:'#F6F3FF',borderColor:'#E4DDFC'}, focusItemValue:{color:'#A85543',fontSize:9,fontWeight:'900',letterSpacing:.4}, focusItemLabel:{color:colors.text,fontSize:9.7,lineHeight:13,fontWeight:'800',marginTop:4}, focusItemMeta:{color:colors.mutedText,fontSize:8.4,fontWeight:'700',marginTop:4}, focusClear:{borderRadius:15,backgroundColor:'#EFF8F3',padding:10,marginTop:8,flexDirection:'row',alignItems:'center',gap:7}, focusClearText:{flex:1,color:'#376A52',fontSize:9.5,fontWeight:'800'},

});
