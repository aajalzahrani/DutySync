import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import AdaptiveGrid from './components/AdaptiveGrid';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import Ionicons from './icons/DutySyncIonicons';
import { EvaluationTimeline, MetricTile, RatingReadout, RevisionHistorySnapshots, ScoreOrb, SummativeStatusPill, formatSummativeDate } from './educatorHub/SummativeUI';
import { formatSummativeClinicalPlacement } from './educatorHub/summativeClinicalPlacement';
import { formatSummativePercentage, SUMMATIVE_TEMPLATE_V1, summativePercentageFromLegacy } from './educatorHub/summativeTemplateV1';
import { deleteSummativeEvaluation, finalizeSummativeEvaluation, loadSummativeEducatorDetails, maintainSummativeEvaluation, rejectSummativeEvaluation } from './educatorHub/summativeService';
import { loadTraineeEventDayStatus } from './educatorHub/educatorHubService';
import { matchTraineeEvent, TraineeEventBadge } from './educatorHub/TraineeEventBadge';
import { riyadhDateKey } from './events/eventDateRange';
import type { SummativeEducatorDetailsResult } from './educatorHub/summativeTypes';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { colors } from './theme';

const CENTER_FALLBACK = { name: 'EducatorEvaluationCenter' } as const;
type ModalMode = 'maintain' | 'finalize' | 'finalize_override' | 'reject' | 'delete' | '';

export default function EducatorEvaluationDetailsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.evaluationDetails);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession(); const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorEvaluationCenter', params: { user } });
  const evaluationId = String(route?.params?.evaluationId || '').trim(); const blocked = session.isViewAsActive || session.isShowcaseActive; const focused = useIsFocused();
  const [data, setData] = useState<SummativeEducatorDetailsResult | null>(null); const [loading, setLoading] = useState(!blocked); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>(''); const [modalText, setModalText] = useState(''); const [modalError, setModalError] = useState(''); const [infoCriterionId, setInfoCriterionId] = useState('');

  const load = useCallback(async () => {
    if (blocked || !evaluationId) return; setLoading(true);
    try { const [details, eventStatus] = await Promise.all([loadSummativeEducatorDetails(evaluationId), loadTraineeEventDayStatus(riyadhDateKey())]); setData({ ...details, item: { ...details.item, activeEvent: matchTraineeEvent(eventStatus?.items, details.item) } }); setError(''); } catch (loadError: any) { setError('Could not load this evaluation. Please try again.'); } finally { setLoading(false); }
  }, [blocked, evaluationId]);
  useEffect(() => { if (focused) void load(); }, [focused, load]);

  function back() { goBackOrFallback(navigation, { name: CENTER_FALLBACK.name, params: { user } }); }
  function open(mode: ModalMode) { setModalMode(mode); setModalText(''); setModalError(''); }
  function close() { if (!busy) { setModalMode(''); setModalText(''); setModalError(''); } }
  async function runModalAction() {
    if (!data?.item || busy) return;
    const text = modalText.trim();
    if (modalMode === 'maintain' && text.length < 3) { setModalError('Add a response.'); return; }
    if ((modalMode === 'reject' || modalMode === 'delete') && text.length < 10) { setModalError('Add a clear reason.'); return; }
    setBusy(true); setModalError('');
    try {
      if (modalMode === 'maintain') await maintainSummativeEvaluation(evaluationId, text);
      if (modalMode === 'finalize' || modalMode === 'finalize_override') await finalizeSummativeEvaluation(evaluationId, text);
      if (modalMode === 'reject') await rejectSummativeEvaluation(evaluationId, text);
      if (modalMode === 'delete') await deleteSummativeEvaluation(evaluationId, text);
      const wasDelete = modalMode === 'delete'; setModalMode(''); setModalText('');
      if (wasDelete) back(); else await load();
    } catch (actionError: any) { setModalError('Could not complete this action. Please try again.'); } finally { setBusy(false); }
  }


  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title="Unavailable in preview" /></View></SafeAreaView>;
  if (loading && !data) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /></View></SafeAreaView>;
  if (!data?.item) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title={error || 'Evaluation unavailable'} /></View></SafeAreaView>;
  const item = data.item; const openReview = item.status === 'review_requested';
  const clinicalPlacement = formatSummativeClinicalPlacement({ targetArea: item.section || item.category, fallbackUnit: item.unit, fallbackSection: item.section, fallbackCategory: item.category });

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.shell}>
          <View style={s.topRow}><TouchableOpacity style={s.back} onPress={back} accessibilityRole="button"><Ionicons name="chevron-back" size={20} color={appearanceColor(colors.navy, 'text')} /><Text style={s.backText}>Evaluation Center</Text></TouchableOpacity><SummativeStatusPill status={item.status} /></View>
          <View style={s.hero}>
            <View style={s.heroCopy}><Text style={s.kicker}>SUMMATIVE EVALUATION</Text><Text numberOfLines={2} style={s.title}>{item.traineeName}</Text><Text style={s.meta}>{formatSummativeDate(item.dateKey)} · {item.evaluatorName || 'Evaluator'}</Text><TraineeEventBadge event={item.activeEvent} /><View style={s.idPill}><Text style={s.idPillText}>{item.orienteeId ? `ID ${item.orienteeId}` : String(item.level || '').toUpperCase()}</Text></View></View>
            <ScoreOrb value={summativePercentageFromLegacy(item.score || {})} />
          </View>
          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={17} color={appearanceColor("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          <AdaptiveGrid minItemWidth={118} maxColumns={4} gap={8} style={s.metrics}>
            <MetricTile icon="analytics-outline" value={`${item.workloadHandled}/${item.workloadTotal}`} label="Workload" tone="blue" />
            <MetricTile icon="calendar-outline" value={item.totalMonths} label="Months in Training" tone="purple" />
            <MetricTile icon="location-outline" value={clinicalPlacement} label="Clinical Placement" tone="sage" />
            <MetricTile icon="person-outline" value={item.preceptorName || '—'} label="Preceptor" tone="coral" />
          </AdaptiveGrid>

          <EvaluationTimeline item={item} />
          <RevisionHistorySnapshots history={item.reviewHistory} />

          {openReview ? <PremiumCard><View style={s.reviewHead}><View style={s.reviewIcon}><Ionicons name="chatbox-ellipses-outline" size={19} color={appearanceColor("#B4483E", 'danger')} /></View><View style={{ flex: 1 }}><Text style={s.cardKicker}>OPEN REVIEW</Text><Text style={s.cardTitle}>Orientee Reflection</Text></View></View><Text style={s.reflection}>{item.traineeReflection || 'Review requested.'}</Text></PremiumCard> : null}
          {!!item.lastReviewResponse && item.status === 'pending_trainee_review' ? <PremiumCard><Text style={s.cardKicker}>EVALUATOR RESPONSE</Text><Text style={s.cardTitle}>Review Response</Text><Text style={s.reflection}>{item.lastReviewResponse}</Text></PremiumCard> : null}
          {item.status === 'rejected' ? <PremiumCard><Text style={s.cardKicker}>ADMIN DECISION</Text><Text style={s.cardTitle}>Rejected</Text><Text style={s.reflection}>{item.rejectionReason || 'Rejected'}</Text></PremiumCard> : null}

          {SUMMATIVE_TEMPLATE_V1.map((section) => <PremiumCard key={section.id}><View style={s.sectionHead}><Text style={s.sectionTitle}>{section.label}</Text><Text style={s.sectionScore}>{formatSummativePercentage(summativePercentageFromLegacy(item.score?.sections?.[section.id] || {}))}</Text></View>{section.criteria.map((criterion) => { const infoOpen = infoCriterionId === criterion.id; return <View key={criterion.id} style={s.criterionWrap}><View style={s.criterion}><Text style={s.criterionText}>{criterion.label}</Text><TouchableOpacity style={[s.infoButton, infoOpen && s.infoButtonOn]} onPress={() => setInfoCriterionId(infoOpen ? '' : criterion.id)} accessibilityRole="button" accessibilityLabel={`About ${criterion.label}`}><Ionicons name={infoOpen ? 'close' : 'information-circle-outline'} size={17} color={infoOpen ? '#FFFFFF' : appearanceColor('#6651C7', 'violet')} /></TouchableOpacity><RatingReadout rating={item.responses?.[criterion.id]} /></View>{infoOpen ? <View style={s.infoPanel}><Ionicons name="bulb-outline" size={16} color={appearanceColor("#6651C7", 'violet')} /><Text style={s.infoText}>{criterion.description}</Text></View> : null}{item.criterionComments?.[criterion.id] ? <Text style={s.criterionComment}>{item.criterionComments[criterion.id]}</Text> : null}</View>; })}</PremiumCard>)}

          <PremiumCard><AdaptiveGrid minItemWidth={180} maxColumns={3} gap={10}><NoteBlock label="Assignment & Notes" text={item.educatorNoteAssignment || 'No assignment or note entered.'} /><NoteBlock label="Preceptor Recommendations" text={item.preceptorRecommendations || 'No recommendation entered.'} /><NoteBlock label="Orientee Recommendations" text={item.precepteeRecommendations || 'No recommendation entered.'} /></AdaptiveGrid></PremiumCard>

          {(data.canRevise || data.canMaintain || data.canFinalize || data.canReject || data.canDelete) ? <View style={s.actionSection}><Text style={s.actionKicker}>ACTIONS</Text><AdaptiveGrid minItemWidth={135} maxColumns={3} gap={8}>
            {data.canRevise ? <ActionButton icon="create-outline" label="Revise" tone="purple" onPress={() => navigation.navigate('EducatorSummative', { user, evaluationId })} /> : null}
            {data.canMaintain ? <ActionButton icon="shield-checkmark-outline" label="Keep Evaluation" tone="navy" onPress={() => open('maintain')} /> : null}
            {data.canFinalize ? <ActionButton icon="checkmark-circle-outline" label="Final Approval" tone="sage" onPress={() => open(openReview ? 'finalize_override' : 'finalize')} loading={busy} /> : null}
            {data.canReject ? <ActionButton icon="close-circle-outline" label="Reject" tone="coral" onPress={() => open('reject')} /> : null}
            {data.canDelete ? <ActionButton icon="trash-outline" label="Delete" tone="danger" onPress={() => open('delete')} /> : null}
          </AdaptiveGrid></View> : null}
        </View>
      </ScrollView>
      <DecisionModal mode={modalMode} itemStatus={item.status} value={modalText} onChange={setModalText} error={modalError} busy={busy} onClose={close} onSubmit={() => void runModalAction()} />
    </SafeAreaView>
  );
}

function NoteBlock({ label, text }: { label: string; text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.evaluationDetails);
  const s = appearance.styles; return <View style={s.noteBlock}><Text style={s.noteLabel}>{label}</Text><Text style={s.noteText}>{text}</Text></View>; }
function ActionButton({ icon, label, tone, onPress, loading }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.evaluationDetails);
  const s = appearance.styles; const palette: any = { navy: [colors.navy, '#FFFFFF'], purple: ['#F0EDFF', '#5B48B3'], sage: ['#E7F5EC', '#2B7655'], coral: ['#FFF0EE', '#B4483E'], danger: ['#FBEAEC', '#9F303A'] }; const [bg, fg] = palette[tone] || palette.navy; return <TouchableOpacity onPress={onPress} disabled={loading} activeOpacity={0.85} style={[s.actionBtn, { backgroundColor: appearance.color(bg, tone === 'purple' ? 'violetSoft' : tone === 'sage' ? 'successSoft' : tone === 'coral' || tone === 'danger' ? 'dangerSoft' : 'hero') }]}><View style={[s.actionIcon, { backgroundColor: tone === 'navy' ? 'rgba(255,255,255,0.10)' : appearance.color('rgba(255,255,255,0.55)', 'elevated') }]}>{loading ? <ActivityIndicator size="small" color={appearance.color(fg, tone === 'purple' ? 'violet' : tone === 'sage' ? 'success' : tone === 'coral' || tone === 'danger' ? 'danger' : 'onFilledAction')} /> : <Ionicons name={icon} size={19} color={appearance.color(fg, tone === 'purple' ? 'violet' : tone === 'sage' ? 'success' : tone === 'coral' || tone === 'danger' ? 'danger' : 'onFilledAction')} />}</View><Text style={[s.actionText, { color: appearance.color(fg, tone === 'purple' ? 'violet' : tone === 'sage' ? 'success' : tone === 'coral' || tone === 'danger' ? 'danger' : 'onFilledAction') }]}>{label}</Text></TouchableOpacity>; }

function DecisionModal({ mode, itemStatus, value, onChange, error, busy, onClose, onSubmit }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.evaluationDetails);
  const s = appearance.styles;
  if (!mode) return null;
  const config: any = {
    maintain: { kicker: 'REVIEW RESPONSE', title: 'Keep Evaluation', placeholder: 'Response to orientee review', submit: 'Return to Orientee', icon: 'shield-checkmark-outline' },
    finalize: { kicker: 'FINAL APPROVAL', title: 'Approve Evaluation', placeholder: '', submit: 'Confirm Approval', icon: 'checkmark-circle-outline', showInput: false },
    finalize_override: { kicker: 'FINAL APPROVAL', title: 'Approve with Review Open', placeholder: 'Optional final response', submit: 'Confirm Approval', icon: 'checkmark-circle-outline', showInput: true },
    reject: { kicker: 'ADMIN ACTION', title: 'Reject Evaluation', placeholder: 'Reason for rejection', submit: 'Reject', icon: 'close-circle-outline' },
    delete: { kicker: 'ADMIN ACTION', title: 'Delete Evaluation', placeholder: 'Reason for deletion', submit: 'Delete', icon: 'trash-outline' },
  };
  const c = config[mode];
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={s.modalBackdrop}><SafeAreaView edges={['top', 'bottom']} style={s.modalSafe}><View style={s.modalCard}><View style={s.modalHead}><View style={s.modalBadge}><Ionicons name={c.icon} size={21} color={mode === 'reject' || mode === 'delete' ? appearanceColor('#B4483E', 'danger') : appearanceColor(colors.purple, 'violet')} /></View><TouchableOpacity style={s.modalClose} onPress={onClose} disabled={busy}><Ionicons name="close" size={19} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View><Text style={s.modalKicker}>{c.kicker}</Text><Text style={s.modalTitle}>{c.title}</Text>{mode === 'delete' && itemStatus === 'finalized' ? <Text style={s.deleteFinalWarning}>Deleting an approved evaluation recalculates this orientee’s performance summary from the remaining approved evaluations.</Text> : null}{c.showInput !== false ? <><TextInput value={value} onChangeText={onChange} placeholder={c.placeholder} placeholderTextColor={appearanceColor(colors.mutedText, 'placeholder')} multiline maxLength={4000} style={s.modalInput} editable={!busy} /><View style={s.modalFieldMeta}>{error ? <Text style={s.modalError}>{error}</Text> : <View />}<Text style={s.modalCount}>{value.length}/4000</Text></View></> : <Text style={s.modalConfirmCopy}>This will lock the evaluation as approved and add it to Training Dashboard results.</Text>}<View style={s.modalActions}><TouchableOpacity style={s.modalCancel} onPress={onClose} disabled={busy}><Text style={s.modalCancelText}>Cancel</Text></TouchableOpacity><TouchableOpacity style={[s.modalSubmit, (mode === 'reject' || mode === 'delete') && s.modalSubmitDanger]} onPress={onSubmit} disabled={busy}>{busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.modalSubmitText}>{c.submit}</Text>}</TouchableOpacity></View></View></SafeAreaView></View></Modal>;
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 46 }, shell: { width: '100%', maxWidth: 980, alignSelf: 'center' }, center: { flex: 1, justifyContent: 'center', padding: 18 }, topRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, marginBottom: 9 }, back: { minHeight: 44, maxWidth: '65%', borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 5 }, backText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  hero: { minHeight: 176, borderRadius: 29, backgroundColor: colors.navy, padding: 17, flexDirection: 'row', alignItems: 'center', gap: 15, marginBottom: 12, overflow: 'hidden' }, heroCopy: { flex: 1, minWidth: 0 }, kicker: { color: '#B9D0ED', fontSize: 9.5, fontWeight: '900', letterSpacing: 1 }, title: { color: '#FFFFFF', fontSize: 24, lineHeight: 29, fontWeight: '900', marginTop: 4 }, meta: { color: 'rgba(255,255,255,0.68)', fontSize: 11, lineHeight: 15, fontWeight: '800', marginTop: 5 }, idPill: { alignSelf: 'flex-start', minHeight: 27, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', justifyContent: 'center', paddingHorizontal: 8, marginTop: 9 }, idPillText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.5 }, error: { minHeight: 44, borderRadius: 15, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, marginBottom: 10 }, errorText: { flex: 1, color: '#A8433B', fontSize: 11.5, fontWeight: '800' }, metrics: { marginBottom: 12 },
  cardKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 0.75 }, cardTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 2 }, reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 9 }, reviewIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#FFF0EE', alignItems: 'center', justifyContent: 'center' }, reflection: { color: colors.text, fontSize: 12.5, lineHeight: 19, fontWeight: '700', marginTop: 12 }, sectionHead: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900' }, sectionScore: { color: colors.purple, fontSize: 15, fontWeight: '900' }, criterionWrap: { borderTopWidth: 1, borderTopColor: '#EEEAE4', paddingVertical: 9 }, criterion: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 }, criterionText: { flex: 1, minWidth: 0, color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '800' }, infoButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, infoButtonOn: { backgroundColor: '#6651C7' }, infoPanel: { borderRadius: 14, backgroundColor: '#F7F4FF', borderWidth: 1, borderColor: '#E1DAFF', flexDirection: 'row', alignItems: 'flex-start', gap: 7, padding: 9, marginTop: 4 }, infoText: { flex: 1, color: '#4D4668', fontSize: 10.8, lineHeight: 16, fontWeight: '700' }, criterionComment: { color: colors.mutedText, fontSize: 10.8, lineHeight: 16, fontWeight: '700', marginTop: 5 }, noteBlock: { minHeight: 90, borderRadius: 18, backgroundColor: '#F8F7F5', padding: 11 }, noteLabel: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 }, noteText: { color: colors.text, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 7 },
  actionSection: { marginTop: 2, marginBottom: 7 }, actionKicker: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.8, marginBottom: 7, marginLeft: 2 }, actionBtn: { minHeight: 88, borderRadius: 20, padding: 10, justifyContent: 'space-between' }, actionIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, actionText: { fontSize: 12, lineHeight: 16, fontWeight: '900', marginTop: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(3,14,29,0.58)', justifyContent: 'center', paddingHorizontal: 15 }, modalSafe: { width: '100%', maxWidth: 560, alignSelf: 'center' }, modalCard: { borderRadius: 28, backgroundColor: '#FCFBF9', padding: 17, shadowColor: '#061B35', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 30, elevation: 16 }, modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, modalBadge: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, modalClose: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' }, modalKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 14 }, modalTitle: { color: colors.navy, fontSize: 22, lineHeight: 27, fontWeight: '900', marginTop: 3 }, modalConfirmCopy: { color: colors.mutedText, fontSize: 12.5, lineHeight: 19, fontWeight: '700', marginTop: 12 }, modalInput: { minHeight: 120, borderRadius: 19, backgroundColor: '#F6F4F1', borderWidth: 1, borderColor: '#E8E3DD', color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700', textAlignVertical: 'top', padding: 12, marginTop: 14 }, modalError: { color: '#A8433B', fontSize: 11.5, fontWeight: '800', marginTop: 7 }, modalActions: { flexDirection: 'row', gap: 8, marginTop: 12 }, modalCancel: { flex: 0.42, minHeight: 50, borderRadius: 17, backgroundColor: '#F0EEEA', alignItems: 'center', justifyContent: 'center' }, modalCancelText: { color: colors.navy, fontSize: 12, fontWeight: '900' }, modalSubmit: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, modalSubmitDanger: { backgroundColor: '#9F303A' }, modalSubmitText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  modalFieldMeta: { minHeight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 5 }, modalCount: { color: colors.mutedText, fontSize: 10, fontWeight: '800' }, deleteFinalWarning: { color: '#7A4B12', backgroundColor: '#FFF7E8', borderRadius: 12, padding: 9, fontSize: 10.5, lineHeight: 15, fontWeight: '800', marginTop: 9 }
});
