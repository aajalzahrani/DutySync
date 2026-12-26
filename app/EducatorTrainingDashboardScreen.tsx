import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import AdaptiveGrid from './components/AdaptiveGrid';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import Ionicons from './icons/DutySyncIonicons';
import { formatSummativePercentage, SUMMATIVE_TEMPLATE_V1, summativePercentageFromLegacy } from './educatorHub/summativeTemplateV1';
import { loadSummativeDashboard, loadSummativeEducatorHistory } from './educatorHub/summativeService';
import { loadTraineeEventDayStatus } from './educatorHub/educatorHubService';
import { matchTraineeEvent, TraineeEventBadge } from './educatorHub/TraineeEventBadge';
import { riyadhDateKey } from './events/eventDateRange';
import type { SummativeDashboardData, SummativeTraineeSummary } from './educatorHub/summativeTypes';
import { MetricTile, ScoreOrb } from './educatorHub/SummativeUI';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { colors } from './theme';

export default function EducatorTrainingDashboardScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.trainingDashboard);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const backUser = session.viewerUser || session.currentUser || route?.params?.user || {};
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorEvaluationCenter', params: { user: backUser } });
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const blocked = session.isViewAsActive || session.isShowcaseActive;
  const [data, setData] = useState<SummativeDashboardData | null>(null);
  const [loading, setLoading] = useState(!blocked);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [expandedKey, setExpandedKey] = useState('');

  async function load(force = false) {
    if (blocked) return;
    force ? setRefreshing(true) : setLoading(true);
    try {
      const [dashboard, eventStatus] = await Promise.all([loadSummativeDashboard(), loadTraineeEventDayStatus(riyadhDateKey())]);
      const events = Array.isArray(eventStatus?.items) ? eventStatus.items : [];
      setData({ ...dashboard, trainees: (dashboard.trainees || []).map((item) => ({ ...item, activeEvent: matchTraineeEvent(events, item) })) });
      setError('');
    } catch (loadError: any) {
      setError('Could not load Summative Progress. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => { void load(false); }, [blocked]);
  useEffect(() => navigation?.addListener?.('focus', () => { if (!blocked) void load(true); }), [navigation, blocked]);

  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><EmptyBox title="Unavailable in preview" /></View></SafeAreaView>;

  const overview = data?.overview;
  const trainees = data?.trainees || [];

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={appearance.color(colors.purple, 'info')} />}
      >
        <View style={s.shell}>
          <TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, { name: 'EducatorEvaluationCenter', params: { user } })} activeOpacity={0.84} accessibilityRole="button">
            <Ionicons name="chevron-back" size={20} color={appearance.color(colors.navy, 'text')} />
            <Text style={s.backText}>Evaluation Center</Text>
          </TouchableOpacity>

          <LinearGradient colors={['#251D51', '#3A2A78', '#1E193F']} style={s.hero}>
            <View style={s.heroOrb} />
            <View style={s.heroHead}>
              <View style={{ flex: 1, minWidth: 0 }}><Text style={s.heroKicker}>SUMMATIVE PROGRESS</Text><Text style={s.heroTitle}>Evaluation progress</Text><Text style={s.heroSub}>See what needs attention across every orientee.</Text></View>
              <View style={s.heroIcon}><Ionicons name="analytics-outline" size={23} color="#FFFFFF" /></View>
            </View>
            <AdaptiveGrid minItemWidth={105} maxColumns={3} gap={8} style={s.heroMetrics}>
              <HeroMetric value={overview?.totalEvaluations || 0} label="Evaluations" />
              <HeroMetric value={(overview?.pendingTraineeReviewCount || 0) + (overview?.reviewRequestedCount || 0)} label="Orientee Action" />
              <HeroMetric value={overview?.pendingFinalApprovalCount || 0} label="Final Approval" />
            </AdaptiveGrid>
          </LinearGradient>

          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          {loading && !data ? <View style={s.loading}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /></View> : <>
            <AdaptiveGrid minItemWidth={108} maxColumns={5} gap={8} style={s.metrics}>
              <MetricTile icon="documents-outline" value={overview?.totalEvaluations || 0} label="Total" tone="blue" />
              <MetricTile icon="hourglass-outline" value={overview?.pendingTraineeReviewCount || 0} label="Awaiting Orientee" tone="blue" />
              <MetricTile icon="alert-circle-outline" value={overview?.reviewRequestedCount || 0} label="Review Requested" tone="coral" />
              <MetricTile icon="shield-checkmark-outline" value={overview?.pendingFinalApprovalCount || 0} label="Final Approval" tone="purple" />
              <MetricTile icon="checkmark-circle-outline" value={overview?.finalizedCount || 0} label="Finalized" tone="sage" />
            </AdaptiveGrid>

            <View style={s.sectionHead}>
              <View style={s.sectionIcon}><Ionicons name="people-outline" size={18} color={appearance.color(colors.navy, 'text')} /></View>
              <View style={{ flex: 1, minWidth: 0 }}><Text style={s.sectionTitle}>Orientee Progress</Text><Text style={s.sectionSub}>Expand an orientee for performance insights.</Text></View>
              <Text style={s.sectionCount}>{trainees.length}</Text>
            </View>

            {trainees.length ? trainees.map((item) => {
              const key = item.traineeKey || item.directoryId;
              return <ProgressRow key={key} item={item} onOpenEvaluation={(evaluationId) => navigation.navigate('EducatorEvaluationDetails', { user, evaluationId })} expanded={expandedKey === key} onToggle={() => setExpandedKey((current) => current === key ? '' : key)} />;
            }) : <EmptyBox title="No evaluations yet" subtitle="Active evaluations will appear here." />}
          </>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroMetric({ value, label }: { value: number; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.trainingDashboard);
  const s = appearance.styles;
  return <View style={s.heroMetric}><Text style={s.heroMetricValue}>{value}</Text><Text style={s.heroMetricLabel}>{label}</Text></View>;
}

function ProgressRow({ item, expanded, onToggle, onOpenEvaluation }: { item: SummativeTraineeSummary; expanded: boolean; onToggle: () => void; onOpenEvaluation: (id: string) => void }) {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof loadSummativeEducatorHistory>>['items']>([]);
  const [historyLoading, setHistoryLoading] = useState(false); const [historyError, setHistoryError] = useState(false);
  useEffect(() => { if (!expanded) return; let active = true; setHistoryLoading(true); setHistoryError(false); setHistory([]); loadSummativeEducatorHistory(item.directoryId).then(result => { if (active) setHistory(result.items || []); }).catch(() => { if (active) setHistoryError(true); }).finally(() => { if (active) setHistoryLoading(false); }); return () => { active = false; }; }, [expanded, item.directoryId]);
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.trainingDashboard);
  const s = appearance.styles;
  const performance = item.performance;
  const pending = item.pendingTraineeReviewCount + item.reviewRequestedCount + item.pendingFinalApprovalCount;
  const state = item.reviewRequestedCount > 0
    ? { label: 'REVIEW REQUESTED', bg: '#FFF0EE', fg: '#B4483E' }
    : item.pendingTraineeReviewCount > 0
      ? { label: 'AWAITING ORIENTEE', bg: '#FFF4E8', fg: '#A85B35' }
      : item.pendingFinalApprovalCount > 0
        ? { label: 'FINAL APPROVAL', bg: '#F0EDFF', fg: '#6651C7' }
        : { label: 'UP TO DATE', bg: '#EEF8F1', fg: '#2B7655' };

  return <View style={s.progressCard}>
    <TouchableOpacity style={s.progressHead} onPress={onToggle} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ expanded }}>
      <View style={s.avatar}><Text style={s.avatarText}>{String(item.traineeName || 'T').slice(0, 1).toUpperCase()}</Text></View>
      <View style={s.progressCopy}><Text numberOfLines={1} style={s.progressName}>{item.traineeName || 'Orientee'}</Text><TraineeEventBadge event={item.activeEvent} compact /><Text numberOfLines={1} style={s.progressMeta}>{[item.orienteeId ? `ID ${item.orienteeId}` : '', item.latestEvaluationDateKey ? `Latest ${formatDate(item.latestEvaluationDateKey)}` : ''].filter(Boolean).join(' · ') || 'Summative evaluation'}</Text></View>
      <View style={[s.statePill, { backgroundColor: state.bg }]}><Text style={[s.stateText, { color: state.fg }]}>{state.label}</Text></View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={appearance.color(colors.mutedText, 'secondary')} />
    </TouchableOpacity>

    <AdaptiveGrid minItemWidth={86} maxColumns={5} gap={7} style={s.rowMetrics}>
      <MiniMetric value={item.totalEvaluations} label="Total" />
      <MiniMetric value={item.pendingTraineeReviewCount} label="Awaiting" />
      <MiniMetric value={item.reviewRequestedCount} label="Review" />
      <MiniMetric value={item.pendingFinalApprovalCount} label="Approval" />
      <MiniMetric value={item.finalizedCount} label="Finalized" />
    </AdaptiveGrid>

    {expanded ? <View style={s.expanded}>
      <View style={s.expandedTitleRow}><View><Text style={s.cardKicker}>PERFORMANCE INSIGHTS</Text><Text style={s.cardTitle}>Finalized evaluations</Text></View><Text style={s.finalizedMeta}>{item.finalizedCount} finalized</Text></View>
      {performance && performance.finalizedCount > 0 ? <PerformanceInsights performance={performance} /> : <Text style={s.emptyInsight}>Performance insights appear after the first finalized evaluation.</Text>}
      <Text style={s.cardTitle}>Individual evaluations</Text>
      {historyLoading ? <ActivityIndicator color={appearance.color(colors.purple, 'info')}/> : historyError ? <Text style={s.emptyInsight}>Could not load evaluations. Collapse and expand to retry.</Text> : !history.length ? <Text style={s.emptyInsight}>No evaluations recorded.</Text> : history.map(entry => <TouchableOpacity key={entry.id} accessibilityRole="button" style={{minHeight:48,justifyContent:'center'}} onPress={()=>onOpenEvaluation(entry.id)}><Text style={s.progressName}>{entry.dateKey} · {entry.statusLabel}</Text><Text style={s.progressMeta}>{entry.evaluatorName}</Text></TouchableOpacity>)}
      {pending > 0 ? <View style={s.attention}><Ionicons name="time-outline" size={17} color={appearance.color("#6651C7", 'info')} /><Text style={s.attentionText}>{pending} evaluation{pending === 1 ? '' : 's'} still in progress.</Text></View> : null}
    </View> : null}
  </View>;
}

function MiniMetric({ value, label }: { value: number; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.trainingDashboard);
  const s = appearance.styles;
  return <View style={s.miniMetric}><Text style={s.miniValue}>{value || 0}</Text><Text style={s.miniLabel}>{label}</Text></View>;
}

function PerformanceInsights({ performance }: { performance: NonNullable<SummativeTraineeSummary['performance']> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.trainingDashboard);
  const s = appearance.styles;
  const overall = Number(performance.percentageScore ?? summativePercentageFromLegacy(performance));
  const latest = Number(performance.latestScorePercent ?? summativePercentageFromLegacy({ averageScore: performance.latestScore }));
  const previous = Number(performance.previousScorePercent ?? summativePercentageFromLegacy({ averageScore: performance.previousScore }));
  const trend = performance.finalizedCount >= 2 ? latest - previous : null;

  return <>
    <View style={s.performanceTop}>
      <ScoreOrb value={overall} label="Current" />
      <View style={s.performanceCopy}>
        <Text style={s.performanceLabel}>Latest</Text><Text style={s.performanceValue}>{formatSummativePercentage(latest)}</Text>
        <Text style={s.performanceTrend}>{trend === null ? 'First finalized evaluation' : trend > 0.04 ? `+${trend.toFixed(1)}% from previous` : trend < -0.04 ? `${trend.toFixed(1)}% from previous` : 'Stable from previous'}</Text>
      </View>
    </View>
    <View style={s.competencyList}>
      {SUMMATIVE_TEMPLATE_V1.map((section) => {
        const source = performance.sections?.[section.id];
        const score = source?.ratedCount ? (Number(source.totalPoints || 0) / (Number(source.ratedCount) * 5)) * 100 : null;
        return <View key={section.id} style={s.competencyRow}><Text style={s.competencyLabel}>{section.label}</Text><Text style={s.competencyValue}>{score === null ? '—' : formatSummativePercentage(score)}</Text></View>;
      })}
    </View>
  </>;
}

function formatDate(value: string) {
  const parsed = Date.parse(`${value}T12:00:00`);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 },
  shell: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  center: { flex: 1, padding: 18, alignItems: 'center', justifyContent: 'center' },
  back: { alignSelf: 'flex-start', minHeight: 44, borderRadius: 16, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, marginBottom: 10, borderWidth: 1, borderColor: colors.lightBorder },
  backText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  hero: { minHeight: 224, borderRadius: 30, padding: 18, overflow: 'hidden', marginBottom: 13 },
  heroOrb: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -72, top: -100, backgroundColor: 'rgba(179,161,255,0.12)' },
  heroHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  heroKicker: { color: '#C9BEFF', fontSize: 10, fontWeight: '900', letterSpacing: 1.0 },
  heroTitle: { color: '#FFFFFF', fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 3 },
  heroSub: { color: 'rgba(255,255,255,0.68)', fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 4 },
  heroIcon: { width: 47, height: 47, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  heroMetrics: { marginTop: 24 },
  heroMetric: { minHeight: 68, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  heroMetricValue: { color: '#FFFFFF', fontSize: 21, fontWeight: '900' },
  heroMetricLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 9.5, fontWeight: '900', marginTop: 2, textAlign: 'center' },
  error: { minHeight: 46, borderRadius: 16, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 12 },
  errorText: { flex: 1, color: '#A8433B', fontSize: 12, fontWeight: '800' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  metrics: { marginBottom: 18 },
  sectionHead: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8, paddingHorizontal: 2 },
  sectionIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900' },
  sectionSub: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  sectionCount: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  progressCard: { marginBottom: 11, borderRadius: 24, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, overflow: 'hidden' },
  progressHead: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 11 },
  avatar: { width: 47, height: 47, borderRadius: 17, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  avatarText: { color: '#6651C7', fontSize: 17, fontWeight: '900' },
  progressCopy: { flex: 1, minWidth: 0 },
  progressName: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  progressMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  statePill: { minHeight: 28, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  stateText: { fontSize: 8.5, fontWeight: '900', letterSpacing: 0.25 },
  rowMetrics: { paddingHorizontal: 12, paddingBottom: 12 },
  miniMetric: { minHeight: 55, borderRadius: 15, backgroundColor: '#F8F6F2', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  miniValue: { color: colors.navy, fontSize: 17, fontWeight: '900' },
  miniLabel: { color: colors.mutedText, fontSize: 8.8, fontWeight: '800', marginTop: 1, textAlign: 'center' },
  expanded: { borderTopWidth: 1, borderTopColor: '#F0ECE7', backgroundColor: '#FBF9F6', padding: 13 },
  expandedTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  cardKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9 },
  cardTitle: { color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 2 },
  finalizedMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', paddingTop: 2 },
  emptyInsight: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 12 },
  performanceTop: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 },
  performanceCopy: { flex: 1, minWidth: 0 },
  performanceLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  performanceValue: { color: colors.navy, fontSize: 24, lineHeight: 29, fontWeight: '900', marginTop: 2 },
  performanceTrend: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '800', marginTop: 3 },
  competencyList: { marginTop: 12, borderTopWidth: 1, borderTopColor: '#EDE8E1', paddingTop: 8 },
  competencyRow: { minHeight: 39, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  competencyLabel: { color: colors.text, fontSize: 11.5, fontWeight: '800' },
  competencyValue: { color: colors.purple, fontSize: 11.5, fontWeight: '900' },
  attention: { minHeight: 44, borderRadius: 15, backgroundColor: '#F0EDFF', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, marginTop: 12 },
  attentionText: { flex: 1, color: '#4E439C', fontSize: 10.5, lineHeight: 15, fontWeight: '800' },
});
