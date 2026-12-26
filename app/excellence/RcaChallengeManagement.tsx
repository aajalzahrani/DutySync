import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import type { ExcellenceChallenge, RcaManagementDetail, RcaManagementResult } from './excellenceTypes';
import { FORMAT_META, challengeStateCopy, formatDuration } from './rcaChallengeUi';
import {
  adjustRcaBowlScore,
  archiveRcaChallenge,
  closeRcaChallenge,
  finalizeRcaChallenge,
  loadRcaManagementDetail,
  loadRcaManagementList,
  publishRcaChallenge,
  scoreRcaEntry,
} from './rcaChallengesService';
import RcaChallengeBuilder from './RcaChallengeBuilder';

export default function RcaChallengeManagement({ onChanged }: { onChanged: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles;
  const [mode, setMode] = useState<'list' | 'builder' | 'detail'>('list');
  const [list, setList] = useState<ExcellenceChallenge[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<RcaManagementDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function reloadList() {
    setLoading(true);
    try { setList(await loadRcaManagementList(true)); }
    catch (error: any) { Alert.alert('Could not load challenges', error?.message || 'Please try again.'); }
    finally { setLoading(false); }
  }

  async function openDetail(challengeId: string) {
    setMode('detail'); setSelectedId(challengeId); setDetail(null); setLoading(true);
    try { setDetail(await loadRcaManagementDetail(challengeId)); }
    catch (error: any) { Alert.alert('Could not open challenge', error?.message || 'Please try again.'); setMode('list'); }
    finally { setLoading(false); }
  }

  useEffect(() => { void reloadList(); }, []);

  if (mode === 'builder') return <RcaChallengeBuilder onClose={() => setMode('list')} onCreated={() => { void reloadList(); onChanged(); }} />;
  if (mode === 'detail') {
    if (loading || !detail) return <LoadingView label="Opening challenge…" onBack={() => setMode('list')} />;
    return <ManagementDetail detail={detail} busy={busy} setBusy={setBusy} onBack={() => { setMode('list'); void reloadList(); }} onReload={async () => setDetail(await loadRcaManagementDetail(selectedId))} onChanged={onChanged} />;
  }

  return (
    <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
      <LinearGradient colors={['#071C38', '#0B2A52', '#173D68']} style={s.hero}>
        <View style={s.heroGlow} />
        <View style={s.heroTop}><View style={s.heroIcon}><Ionicons name="settings-outline" size={25} color="#FFD88A" /></View><TouchableOpacity onPress={() => void reloadList()} style={s.heroRefresh}>{loading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="refresh" size={18} color="#fff" />}</TouchableOpacity></View>
        <Text style={s.heroKicker}>CHALLENGE MANAGEMENT</Text><Text style={s.heroTitle}>Build. Run. Recognize.</Text><Text style={s.heroBody}>Create the competition, watch participation, review entries and confirm winners from one place.</Text>
        <TouchableOpacity onPress={() => setMode('builder')} style={s.createButton}><Ionicons name="add" size={20} color={appearanceColor(colors.navy, 'onFilledAction')} /><Text style={s.createButtonText}>Create Challenge</Text></TouchableOpacity>
      </LinearGradient>

      <View style={s.sectionHead}><View><Text style={s.sectionKicker}>YOUR CHALLENGES</Text><Text style={s.sectionTitle}>{list.length ? `${list.length} challenge${list.length === 1 ? '' : 's'}` : 'Ready when you are'}</Text></View></View>
      {loading && !list.length ? <View style={s.center}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.centerText}>Loading challenges…</Text></View> : list.length ? list.map((challenge) => <ManagementCard key={challenge.id} challenge={challenge} onPress={() => void openDetail(challenge.id)} />) : <View style={s.empty}><View style={s.emptyIcon}><Ionicons name="flag-outline" size={27} color={appearanceColor(colors.blue, 'info')} /></View><Text style={s.emptyTitle}>Start with one great challenge</Text><Text style={s.emptyBody}>Choose a format, add the content, set the winners and publish when it feels right.</Text></View>}
    </ScrollView>
  );
}

function ManagementCard({ challenge, onPress }: { challenge: ExcellenceChallenge; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles;
  const meta = FORMAT_META[challenge.format];
  return <TouchableOpacity onPress={onPress} activeOpacity={0.86} style={s.managementCard}><View style={s.cardIcon}><Ionicons name={meta.icon as any} size={22} color={appearanceColor(colors.blue, 'info')} /></View><View style={s.flex}><View style={s.cardKickerRow}><Text style={s.cardKicker}>{meta.short.toUpperCase()}</Text><Text style={s.cardDot}>•</Text><Text style={s.cardState}>{challengeStateCopy(challenge.state)}</Text></View><Text style={s.cardTitle}>{challenge.title}</Text><View style={s.metricsLine}><Text style={s.metricsText}>{challenge.stats?.submitted || 0} submitted</Text><Text style={s.metricsDot}>•</Text><Text style={s.metricsText}>{challenge.winnerRule === 'qualified' ? `${challenge.qualifyingScore}% target` : `Top ${challenge.winnerCount}`}</Text></View></View><Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>;
}

function ManagementDetail({ detail, busy, setBusy, onBack, onReload, onChanged }: { detail: RcaManagementDetail; busy: boolean; setBusy: (value: boolean) => void; onBack: () => void; onReload: () => Promise<void>; onChanged: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 || fontScale > 1.12;
  const challenge = detail.challenge;
  const meta = FORMAT_META[challenge.format];
  const [reviewTarget, setReviewTarget] = useState<RcaManagementResult | null>(null);

  async function run(action: 'publish' | 'close' | 'finalize' | 'archive') {
    if (busy) return;
    const messages: Record<string, [string, string]> = {
      publish: ['Publish challenge?', 'Participants will be able to join when it opens.'],
      close: ['Close challenge?', 'New entries will stop. You can then confirm the winners.'],
      finalize: ['Confirm winners?', 'Final results and recognition will be recorded.'],
      archive: ['Archive challenge?', 'It will leave the active management list.'],
    };
    Alert.alert(messages[action][0], messages[action][1], [
      { text: 'Cancel', style: 'cancel' },
      { text: action === 'archive' ? 'Archive' : 'Continue', style: action === 'archive' ? 'destructive' : 'default', onPress: async () => {
        setBusy(true);
        try {
          if (action === 'publish') await publishRcaChallenge(challenge.id);
          if (action === 'close') await closeRcaChallenge(challenge.id);
          if (action === 'finalize') await finalizeRcaChallenge(challenge.id);
          if (action === 'archive') await archiveRcaChallenge(challenge.id);
          await onReload(); onChanged();
          if (action === 'archive') onBack();
        } catch (error: any) { Alert.alert('Could not continue', error?.message || 'Please try again.'); }
        finally { setBusy(false); }
      } },
    ]);
  }

  async function adjust(team: string, delta: number) {
    if (busy) return; setBusy(true);
    try { await adjustRcaBowlScore(challenge.id, team, delta); await onReload(); onChanged(); }
    catch (error: any) { Alert.alert('Could not update score', error?.message || 'Please try again.'); }
    finally { setBusy(false); }
  }

  return (
    <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
      <View style={s.topBar}><TouchableOpacity onPress={onBack} style={s.roundButton}><Ionicons name="arrow-back" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><Text style={s.topTitle}>Challenge Control</Text><TouchableOpacity onPress={() => void onReload()} style={s.roundButton}><Ionicons name="refresh" size={18} color={appearanceColor(colors.blue, 'info')} /></TouchableOpacity></View>
      <LinearGradient colors={['#071C38', '#0B2A52', '#173D68']} style={s.detailHero}><View style={s.heroGlow} /><View style={s.detailBadge}><Ionicons name={meta.icon as any} size={23} color="#FFD88A" /></View><Text style={s.heroKicker}>{meta.label.toUpperCase()}</Text><Text style={[s.detailTitle, compact && s.detailTitleCompact]}>{challenge.title}</Text><Text style={s.heroBody}>{challenge.audienceLabel} · {challengeStateCopy(challenge.state)}</Text><View style={s.detailMetricRow}><DetailMetric value={String(challenge.stats?.started || 0)} label="Started" /><DetailMetric value={String(challenge.stats?.submitted || 0)} label="Submitted" /><DetailMetric value={String(detail.pendingReview || 0)} label="To review" /></View></LinearGradient>

      <View style={s.actionStrip}>
        {challenge.status === 'draft' && <ActionButton label="Publish" icon="rocket-outline" onPress={() => void run('publish')} primary />}
        {['published', 'live'].includes(challenge.status) && <ActionButton label="Close" icon="stop-circle-outline" onPress={() => void run('close')} />}
        {['closed', 'published', 'live'].includes(challenge.status) && <ActionButton label="Confirm Winners" icon="trophy-outline" onPress={() => void run('finalize')} primary />}
        {challenge.status === 'completed' && <ActionButton label="Archive" icon="archive-outline" onPress={() => void run('archive')} />}
      </View>

      {challenge.format === 'live_bowl' && <View style={s.whiteCard}><Text style={s.sectionKicker}>LIVE CONTROL</Text><Text style={s.sectionTitle}>Clinical Bowl scoreboard</Text>{Object.entries(challenge.liveScores || {}).sort((a, b) => b[1] - a[1]).map(([team, score], index) => <View key={team} style={s.bowlRow}><View style={[s.rankBadge, index === 0 && s.rankBadgeTop]}><Text style={s.rankText}>#{index + 1}</Text></View><Text style={s.bowlTeam}>{team}</Text><TouchableOpacity disabled={busy} onPress={() => void adjust(team, -1)} style={s.scoreButton}><Ionicons name="remove" size={18} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><Text style={s.bowlScore}>{score}</Text><TouchableOpacity disabled={busy} onPress={() => void adjust(team, 1)} style={[s.scoreButton, s.scoreButtonPlus]}><Ionicons name="add" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></TouchableOpacity></View>)}</View>}

      {!!detail.questionAnalytics.length && <View style={s.whiteCard}><Text style={s.sectionKicker}>QUESTION INSIGHTS</Text><Text style={s.sectionTitle}>Where the challenge got interesting</Text>{detail.questionAnalytics.sort((a, b) => a.percentCorrect - b.percentCorrect).slice(0, 8).map((row, index) => <View key={row.questionId} style={s.analyticsRow}><View style={s.analyticsNumber}><Text style={s.analyticsNumberText}>{index + 1}</Text></View><View style={s.flex}><Text style={s.analyticsTitle}>{row.percentCorrect}% correct</Text><Text style={s.analyticsBody}>{row.responses} response{row.responses === 1 ? '' : 's'}</Text></View><View style={s.analyticsBar}><View style={[s.analyticsFill, { width: `${Math.max(4, row.percentCorrect)}%` }]} /></View></View>)}</View>}

      <View style={s.whiteCard}><View style={s.sectionHead}><View><Text style={s.sectionKicker}>RESULTS</Text><Text style={s.sectionTitle}>{detail.results.length ? 'Participant results' : 'Waiting for the first result'}</Text></View></View>{detail.results.length ? detail.results.slice(0, 100).map((row) => <TouchableOpacity key={row.employeeId} activeOpacity={challenge.format === 'judged' || challenge.format === 'mission' ? 0.82 : 1} onPress={() => (challenge.format === 'judged' || challenge.format === 'mission') && setReviewTarget(row)} style={s.resultRow}><View style={s.rankBadge}><Text style={s.rankText}>#{row.rank}</Text></View><View style={s.flex}><Text style={s.resultName}>{row.name}</Text><Text style={s.resultMeta}>{row.unit} · {row.status === 'pending_review' ? 'Awaiting review' : `${Math.round(row.scorePercent)}%${row.durationMs ? ` · ${formatDuration(row.durationMs)}` : ''}`}</Text></View>{row.status === 'pending_review' ? <View style={s.reviewPill}><Text style={s.reviewPillText}>Review</Text></View> : <Text style={s.resultScore}>{Math.round(row.scorePercent)}%</Text>}</TouchableOpacity>) : <Text style={s.emptyBody}>Results appear here as participants complete the challenge.</Text>}</View>

      {!!challenge.winners?.length && <View style={s.winnerCard}><View style={s.winnerIcon}><Ionicons name="trophy" size={27} color={appearanceColor("#9A6A1D", 'warning')} /></View><Text style={s.winnerKicker}>WINNERS CONFIRMED</Text>{challenge.winners.map((winner: any, index: number) => <View key={`${winner.employeeId || winner.team || index}`} style={s.winnerRow}><Text style={s.winnerRank}>#{winner.rank || index + 1}</Text><Text style={s.winnerName}>{winner.name || winner.team || 'Winner'}</Text><Text style={s.winnerScore}>{winner.scorePercent != null ? `${Math.round(winner.scorePercent)}%` : winner.score != null ? `${winner.score}` : ''}</Text></View>)}</View>}

      {!!reviewTarget && <ReviewPanel challenge={challenge} target={reviewTarget} busy={busy} onClose={() => setReviewTarget(null)} onSaved={async (input) => { setBusy(true); try { await scoreRcaEntry({ challengeId: challenge.id, employeeId: reviewTarget.employeeId, ...input }); setReviewTarget(null); await onReload(); onChanged(); } catch (error: any) { Alert.alert('Could not save review', error?.message || 'Please try again.'); } finally { setBusy(false); } }} />}
    </ScrollView>
  );
}

function ReviewPanel({ challenge, target, busy, onClose, onSaved }: { challenge: ExcellenceChallenge; target: RcaManagementResult; busy: boolean; onClose: () => void; onSaved: (input: any) => Promise<void> }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles;
  const [note, setNote] = useState(target.reviewerNote || '');
  const [score, setScore] = useState(target.scorePercent ? String(Math.round(target.scorePercent)) : '');
  const [rubricScores, setRubricScores] = useState<Record<string, string>>(Object.fromEntries((challenge.rubric || []).map((row) => [row.id, target.rubricScores?.[row.id] != null ? String(target.rubricScores[row.id]) : ''])));
  const judged = challenge.format === 'judged';
  const calculated = useMemo(() => judged ? (challenge.rubric || []).reduce((sum, row) => sum + Math.max(0, Math.min(100, Number(rubricScores[row.id] || 0))) * (Number(row.weight || 0) / 100), 0) : Number(score || 0), [challenge.rubric, judged, rubricScores, score]);
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={s.reviewPanel}><View style={s.reviewPanelHead}><View style={s.flex}><Text style={s.sectionKicker}>REVIEW ENTRY</Text><Text style={s.sectionTitle}>{target.name}</Text></View><TouchableOpacity onPress={onClose} style={s.roundButton}><Ionicons name="close" size={19} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View><View style={s.entryPreview}><Text style={s.entryPreviewText}>{target.entryText}</Text></View>{judged ? (challenge.rubric || []).map((row) => <View key={row.id} style={s.reviewCriterion}><View style={s.flex}><Text style={s.criterionTitle}>{row.label}</Text><Text style={s.criterionWeight}>{Math.round(row.weight)}% of final score</Text></View><TextInput value={rubricScores[row.id] || ''} onChangeText={(value) => setRubricScores((current) => ({ ...current, [row.id]: value.replace(/[^0-9.]/g, '') }))} keyboardType="decimal-pad" placeholder="0" style={s.scoreInput} /></View>) : <View style={s.reviewCriterion}><View style={s.flex}><Text style={s.criterionTitle}>Mission score</Text><Text style={s.criterionWeight}>0–100</Text></View><TextInput value={score} onChangeText={(value) => setScore(value.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0" style={s.scoreInput} /></View>}<View style={s.reviewTotal}><Text style={s.reviewTotalLabel}>Final score</Text><Text style={s.reviewTotalValue}>{Math.round(calculated)}%</Text></View><TextInput value={note} onChangeText={setNote} multiline placeholder="Optional note for the participant" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={s.noteInput} /><TouchableOpacity disabled={busy} onPress={() => onSaved(judged ? { rubricScores: Object.fromEntries(Object.entries(rubricScores).map(([key, value]) => [key, Number(value || 0)])), reviewerNote: note } : { scorePercent: Math.max(0, Math.min(100, Number(score || 0))), reviewerNote: note })} style={[s.saveReviewButton, busy && s.disabled]}>{busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Text style={s.saveReviewText}>Save Review</Text><Ionicons name="checkmark-circle-outline" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></>}</TouchableOpacity></View></KeyboardAvoidingView>;
}

function ActionButton({ label, icon, onPress, primary }: { label: string; icon: string; onPress: () => void; primary?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles; return <TouchableOpacity onPress={onPress} style={[s.actionButton, primary && s.actionButtonPrimary]}><Ionicons name={icon as any} size={17} color={primary ? appearanceColor(colors.navy, 'onFilledAction') : appearanceColor(colors.navy, 'text')} /><Text style={[s.actionButtonText, primary && s.actionButtonTextPrimary]}>{label}</Text></TouchableOpacity>; }
function DetailMetric({ value, label }: { value: string; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles; return <View style={s.detailMetric}><Text style={s.detailMetricValue}>{value}</Text><Text style={s.detailMetricLabel}>{label}</Text></View>; }
function LoadingView({ label, onBack }: { label: string; onBack: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaManagement);
  const s = appearance.styles; return <View style={s.loading}><TouchableOpacity onPress={onBack} style={s.roundButton}><Ionicons name="arrow-back" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="large" /><Text style={s.centerText}>{label}</Text></View>; }

const baseReviewedStyles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: 16, paddingBottom: 48 },
  hero: { minHeight: 245, borderRadius: 28, padding: 20, overflow: 'hidden', ...shadow.soft },
  heroGlow: { position: 'absolute', width: 250, height: 250, borderRadius: 125, right: -115, top: -125, backgroundColor: 'rgba(255,111,97,0.14)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  heroRefresh: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  heroKicker: { color: '#C1D6EA', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 15 },
  heroTitle: { color: '#fff', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 5 },
  heroBody: { color: '#D4E4F2', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 5, maxWidth: 520 },
  createButton: { alignSelf: 'flex-start', minHeight: 48, borderRadius: 15, marginTop: 16, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.coral },
  createButtonText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 8 },
  sectionKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  sectionTitle: { color: colors.navy, fontSize: 16, lineHeight: 21, fontWeight: '900', marginTop: 3 },
  managementCard: { minHeight: 94, borderRadius: 22, padding: 13, marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  cardIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  cardKickerRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardKicker: { color: colors.blue, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  cardDot: { color: colors.coral, fontWeight: '900' },
  cardState: { color: colors.mutedText, fontSize: 8.5, fontWeight: '800' },
  cardTitle: { color: colors.navy, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 4 },
  metricsLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  metricsText: { color: colors.mutedText, fontSize: 9, fontWeight: '700' },
  metricsDot: { color: '#CBD3DC' },
  center: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  centerText: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 8 },
  empty: { minHeight: 210, borderRadius: 24, marginTop: 12, padding: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  emptyIcon: { width: 56, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  emptyTitle: { color: colors.navy, fontSize: 15, fontWeight: '900', marginTop: 11 },
  emptyBody: { color: colors.mutedText, fontSize: 10, lineHeight: 15, fontWeight: '600', textAlign: 'center', marginTop: 4, maxWidth: 300 },
  topBar: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  topTitle: { color: colors.navy, fontSize: 17, fontWeight: '900' },
  detailHero: { minHeight: 240, borderRadius: 28, padding: 20, overflow: 'hidden', ...shadow.soft },
  detailBadge: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  detailTitle: { color: '#fff', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 6, maxWidth: 560 },
  detailTitleCompact: { fontSize: 21, lineHeight: 26 },
  detailMetricRow: { flexDirection: 'row', gap: 8, marginTop: 15 },
  detailMetric: { minWidth: 82, minHeight: 62, borderRadius: 17, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  detailMetricValue: { color: '#fff', fontSize: 17, fontWeight: '900' },
  detailMetricLabel: { color: '#BFD3E7', fontSize: 8.5, fontWeight: '800', marginTop: 2 },
  actionStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  actionButton: { minHeight: 46, borderRadius: 14, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE4EA' },
  actionButtonPrimary: { backgroundColor: colors.coral, borderColor: colors.coral },
  actionButtonText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  actionButtonTextPrimary: { color: colors.navy },
  whiteCard: { marginTop: 13, borderRadius: 24, padding: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  bowlRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E7ECF1' },
  rankBadge: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F6' },
  rankBadgeTop: { backgroundColor: '#FFF1D9' },
  rankText: { color: colors.navy, fontSize: 10, fontWeight: '900' },
  bowlTeam: { flex: 1, color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  bowlScore: { width: 44, textAlign: 'center', color: colors.navy, fontSize: 20, fontWeight: '900' },
  scoreButton: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F4F7' },
  scoreButtonPlus: { backgroundColor: colors.coral },
  analyticsRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9 },
  analyticsNumber: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  analyticsNumberText: { color: colors.blue, fontSize: 9, fontWeight: '900' },
  analyticsTitle: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  analyticsBody: { color: colors.mutedText, fontSize: 8.5, fontWeight: '700', marginTop: 2 },
  analyticsBar: { width: 74, height: 6, borderRadius: 999, overflow: 'hidden', backgroundColor: '#E9EDF2' },
  analyticsFill: { height: 6, borderRadius: 999, backgroundColor: colors.coral },
  resultRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E8EDF2' },
  resultName: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  resultMeta: { color: colors.mutedText, fontSize: 8.8, fontWeight: '700', marginTop: 2 },
  resultScore: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  reviewPill: { minHeight: 30, borderRadius: 10, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF1D9' },
  reviewPillText: { color: '#9A6A1D', fontSize: 9, fontWeight: '900' },
  winnerCard: { marginTop: 13, borderRadius: 24, padding: 17, backgroundColor: '#FFF8E9', borderWidth: 1, borderColor: '#F4E1B6' },
  winnerIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0D1' },
  winnerKicker: { color: '#9A6A1D', fontSize: 8.5, fontWeight: '900', letterSpacing: 1, marginTop: 10 },
  winnerRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ECD9AE' },
  winnerRank: { width: 28, color: '#9A6A1D', fontSize: 11, fontWeight: '900' },
  winnerName: { flex: 1, color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  winnerScore: { color: '#9A6A1D', fontSize: 11, fontWeight: '900' },
  reviewPanel: { marginTop: 13, borderRadius: 24, padding: 16, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#DDE5ED' },
  reviewPanelHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  entryPreview: { borderRadius: 17, marginTop: 12, padding: 13, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E2E8F0' },
  entryPreviewText: { color: colors.text, fontSize: 10.5, lineHeight: 16, fontWeight: '600' },
  reviewCriterion: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  criterionTitle: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  criterionWeight: { color: colors.mutedText, fontSize: 8.5, fontWeight: '700', marginTop: 2 },
  scoreInput: { width: 70, minHeight: 46, borderRadius: 14, textAlign: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE4EC', color: colors.navy, fontSize: 14, fontWeight: '900' },
  reviewTotal: { minHeight: 58, borderRadius: 17, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.navy, marginTop: 8 },
  reviewTotalLabel: { color: '#C9D9E9', fontSize: 10, fontWeight: '800' },
  reviewTotalValue: { color: '#fff', fontSize: 20, fontWeight: '900' },
  noteInput: { minHeight: 80, borderRadius: 16, marginTop: 10, padding: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE4EC', color: colors.text, fontSize: 10.5, lineHeight: 15, fontWeight: '600' },
  saveReviewButton: { minHeight: 50, borderRadius: 16, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.coral },
  saveReviewText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  disabled: { opacity: 0.45 },
  loading: { flex: 1, minHeight: 500, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', gap: 10 },
});
