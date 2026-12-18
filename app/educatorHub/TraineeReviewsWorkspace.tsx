import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';

import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from '../navigation/navigationBackPolicy';
import { useAppSession } from '../session/AppSessionContext';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import { loadTraineeReviewHistory, loadTraineeReviews } from './educatorHubService';
import type { TraineeReviewHistoryItem, TraineeReviewListItem } from './educatorHubTypes';
import DailyPreceptorMonitoringWorkspace from './DailyPreceptorMonitoringWorkspace';
import { TraineeEventBadge } from './TraineeEventBadge';

type WorkspaceTab = 'reviews' | 'history';

export default function TraineeReviewsWorkspace({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const focused = useIsFocused();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const cacheIdentity = String(session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '');
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview) || session.isShowcaseActive;

  const [monitoringOpen, setMonitoringOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('reviews');
  const [items, setItems] = useState<TraineeReviewListItem[]>([]);
  const [historyItems, setHistoryItems] = useState<TraineeReviewHistoryItem[]>([]);
  const [historyDateKey, setHistoryDateKey] = useState('');
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [loading, setLoading] = useState(!blocked);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadReviews = useCallback(async (refresh = false) => {
    if (blocked) return;
    refresh ? setRefreshing(true) : setLoading(true);
    try {
      const result = await loadTraineeReviews(cacheIdentity);
      setItems(Array.isArray(result?.items) ? result.items : []);
      setError('');
    } catch (loadError: any) {
      console.log('Orientee Reviews load error:', loadError);
      setError('Could not load orientee reviews.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [blocked, cacheIdentity]);

  const loadHistory = useCallback(async (refresh = false) => {
    if (blocked) return;
    refresh ? setRefreshing(true) : setHistoryLoading(true);
    try {
      const result = await loadTraineeReviewHistory(cacheIdentity, refresh);
      setHistoryItems(Array.isArray(result?.items) ? result.items : []);
      setHistoryDateKey(String(result?.dateKey || ''));
      setHistoryLoaded(true);
      setError('');
    } catch (loadError: any) {
      console.log('Orientee Review history load error:', loadError);
      setError('Could not load orientee history.');
    } finally {
      setHistoryLoading(false);
      setRefreshing(false);
    }
  }, [blocked, cacheIdentity]);

  useEffect(() => {
    if (focused) void loadReviews(false);
  }, [focused, loadReviews]);

  useEffect(() => {
    if (focused && activeTab === 'history' && !historyLoaded) void loadHistory(false);
  }, [activeTab, focused, historyLoaded, loadHistory]);

  const unread = useMemo(() => items.filter((item) => Number(item.viewedAtMs || 0) <= 0).length, [items]);
  const trainees = useMemo(() => new Set(items.map((item) => item.orienteeId || item.directoryId).filter(Boolean)).size, [items]);

  if (blocked) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.center}><EmptyBox title="Unavailable in preview" subtitle="This screen is unavailable in preview mode." /></View>
      </SafeAreaView>
    );
  }

  if (monitoringOpen && !blocked && !viewAsPreview) return <DailyPreceptorMonitoringWorkspace navigation={navigation} ownOnly onClose={() => setMonitoringOpen(false)} />;
  const refreshActiveTab = () => activeTab === 'history' ? loadHistory(true) : loadReviews(true);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refreshActiveTab()} tintColor={appearance.color(colors.purple, 'info')} />}
      >
        <View style={s.shell}>
          <LinearGradient colors={['#071C38', '#123A59', '#172A51']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
            <View style={s.orbA} /><View style={s.orbB} />
            <View style={s.heroTop}>
              <TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back">
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={s.readOnlyPill}>
                <Ionicons name="file-tray-full-outline" size={13} color="#FFFFFF" />
                <Text style={s.readOnlyText}>PRECEPTOR VIEW</Text>
              </View>
            </View>
            <Text style={s.kicker}>CLINICAL DEVELOPMENT</Text>
            <Text style={s.title}>Orientee Reviews</Text>
            {!viewAsPreview ? <TouchableOpacity onPress={() => setMonitoringOpen(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: '#DCE7F8', fontWeight: '800' }}>My Monthly Monitoring ›</Text></TouchableOpacity> : null}
            <Text style={s.subtitle}>Daily Statistics and Evaluation · Spot Checks · Summative Evaluations</Text>
            <View style={s.metrics}>
              <Metric value={unread} label="NEW" accent />
              <View style={s.metricDivider} />
              <Metric value={items.length} label="REVIEWS" />
              <View style={s.metricDivider} />
              <Metric value={trainees} label="ORIENTEES" />
            </View>
          </LinearGradient>

          <View style={s.tabs} accessibilityRole="tablist">
            <WorkspaceTabButton active={activeTab === 'reviews'} icon="file-tray-full-outline" label="Reviews" count={items.length} onPress={() => { setActiveTab('reviews'); setError(''); }} />
            <WorkspaceTabButton active={activeTab === 'history'} icon="time-outline" label="History" count={historyLoaded ? historyItems.length : undefined} onPress={() => { setActiveTab('history'); setError(''); }} />
          </View>

          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          {activeTab === 'reviews' ? (
            loading && !items.length ? (
              <View style={s.loading}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /><Text style={s.loadingText}>Loading orientee reviews...</Text></View>
            ) : items.length ? (
              <View style={s.list}>
                {items.map((item) => <ReviewCard key={item.id} item={item} onPress={() => navigation.navigate('MyEvaluationDetails', { user, trainerReviewId: item.id })} />)}
              </View>
            ) : (
              <EmptyBox title="No orientee reviews" subtitle="Daily Statistics and Evaluation, Spot Checks and Summative Evaluations will appear here." />
            )
          ) : historyLoading && !historyLoaded ? (
            <View style={s.loading}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /><Text style={s.loadingText}>Loading orientee history...</Text></View>
          ) : historyItems.length ? (
            <View style={s.historyStack}>
              <View style={s.historyIntro}>
                <View style={s.historyIntroIcon}><Ionicons name="telescope-outline" size={19} color={appearance.color("#6651C7", 'info')} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.historyIntroKicker}>TODAY'S LINKED ORIENTEES</Text>
                  <Text style={s.historyIntroTitle}>Previous performance at a glance</Text>
                  {historyDateKey ? <Text style={s.historyIntroCopy}>{formatDate(historyDateKey)}</Text> : null}
                </View>
              </View>
              {historyItems.map((item) => <HistoryCard key={item.directoryId} item={item} />)}
            </View>
          ) : (
            <EmptyBox title="No history available" subtitle="Linked orientee history will appear here." />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function WorkspaceTabButton({ active, icon, label, count, onPress }: { active: boolean; icon: string; label: string; count?: number; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  return (
    <TouchableOpacity style={[s.tab, active && s.tabActive]} onPress={onPress} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <View style={[s.tabIcon, active && s.tabIconActive]}><Ionicons name={icon as any} size={15} color={active ? '#FFFFFF' : appearance.color('#6651C7', 'info')} /></View>
      <Text style={[s.tabText, active && s.tabTextActive]}>{label}</Text>
      {typeof count === 'number' ? <View style={[s.tabCount, active && s.tabCountActive]}><Text style={[s.tabCountText, active && s.tabCountTextActive]}>{count}</Text></View> : null}
    </TouchableOpacity>
  );
}

function Metric({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  return <View style={s.metric}><Text style={[s.metricValue, accent && value > 0 && s.metricValueAccent]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}

function ReviewCard({ item, onPress }: { item: TraineeReviewListItem; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  const unread = Number(item.viewedAtMs || 0) <= 0;
  const summative = item.reviewType === 'summative';
  const daily = item.reviewType === 'daily_clinical_progress';
  const typeLabel = daily ? 'Daily Statistics and Evaluation' : summative ? 'Summative Evaluation' : 'Clinical Spot Check';
  return (
    <TouchableOpacity style={[s.item, unread && s.itemUnread]} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`${unread ? 'New ' : ''}${typeLabel} for ${item.traineeName}`}>
      <View style={[s.itemIcon, daily ? s.itemIconDaily : summative ? s.itemIconSummative : s.itemIconSpot]}>
        <Ionicons name={daily ? 'pulse-outline' : summative ? 'ribbon-outline' : 'chatbox-ellipses-outline'} size={21} color={daily ? appearance.color('#17677A', 'info') : summative ? appearance.color('#6651C7', 'info') : appearance.color('#B65B47', 'accent')} />
      </View>
      <View style={s.itemBody}>
        <View style={s.itemTitleRow}>
          <Text style={s.itemName} numberOfLines={1}>{item.traineeName || 'Orientee'}</Text>
          {unread ? <View style={s.newPill}><Text style={s.newText}>NEW</Text></View> : <View style={s.viewedPill}><Ionicons name="eye-outline" size={11} color={appearance.color("#4E7562", 'success')} /><Text style={s.viewedText}>VIEWED</Text></View>}
        </View>
        <TraineeEventBadge event={item.activeEvent} compact />
        <Text style={s.itemType}>{typeLabel}{daily && item.dailyClinicalTrackLabel ? ` · ${item.dailyClinicalTrackLabel}` : ''} · {formatDate(item.dateKey)}</Text>
        <Text style={s.itemMeta} numberOfLines={1}>{daily ? 'Review requested' : item.evaluatorName ? `Educator · ${item.evaluatorName}` : 'Clinical review'}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
    </TouchableOpacity>
  );
}

function HistoryCard({ item }: { item: TraineeReviewHistoryItem }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  const [expanded, setExpanded] = useState(false);
  const insight = item.preceptorInsights;
  const summative = insight?.summative;
  const focus = insight?.dailyStatistics?.focusItems || [];
  const visibleFocus = expanded ? focus : focus.slice(0, 8);
  const placement = item.trackLabel || item.areaLabel || 'Clinical placement';
  const shift = [item.shift, item.shiftCode].filter(Boolean).join(' · ') || 'Current shift';
  return (
    <PremiumCard style={s.historyCard}>
      <View style={s.historyHead}>
        <View style={s.historyAvatar}><Text style={s.historyAvatarText}>{initials(item.traineeName)}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.historyName} numberOfLines={1}>{item.traineeName || 'Orientee'}</Text>
          <Text style={s.historyPlacement} numberOfLines={2}>{placement} · {shift}</Text>
        </View>
        <View style={s.linkedPill}><View style={s.linkedDot} /><Text style={s.linkedText}>LINKED</Text></View>
      </View>

      <View style={s.historyMetrics}>
        <HistoryMetric value={String(summative?.finalizedCount || 0)} label="SUMMATIVE" />
        <HistoryMetric value={summative?.finalizedCount ? String(summative.averageScore || 0) : '—'} label="AVG / 5" />
        <HistoryMetric value={String(insight?.dailyStatistics?.priorFinalizedRecords || 0)} label="DAILY ENTRIES" />
      </View>

      <View style={s.summativeStrip}>
        <View style={s.summativeIcon}><Ionicons name="ribbon-outline" size={15} color={appearance.color("#6651C7", 'info')} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.summativeTitle}>Summative summary</Text>
          <Text style={s.summativeCopy}>
            {summative?.finalizedCount
              ? `Latest ${formatScore(summative.latestScore)} / 5 · Previous ${formatScore(summative.previousScore)} / 5`
              : 'No completed Summative Evaluation yet.'}
          </Text>
        </View>
      </View>

      <View style={s.focusHead}>
        <View>
          <Text style={s.focusKicker}>DAILY STATISTICS FOCUS</Text>
          <Text style={s.focusTitle}>Items to prioritize during training</Text>
        </View>
        <View style={s.focusCount}><Text style={s.focusCountText}>{focus.length}</Text></View>
      </View>

      {!focus.length ? (
        <View style={s.focusClear}><Ionicons name="checkmark-circle-outline" size={17} color={appearance.color("#2F7659", 'success')} /><Text style={s.focusClearText}>No items need extra focus based on previous entries.</Text></View>
      ) : (
        <>
          <View style={s.focusGrid}>
            {visibleFocus.map((focusItem) => (
              <View key={focusItem.id} style={[s.focusItem, focusItem.state === 'no_previous_entry' && s.focusItemEmpty]}>
                <Text style={[s.focusValue, focusItem.state === 'no_previous_entry' && s.focusValueEmpty]}>{focusItem.state === 'no_previous_entry' ? 'NO ENTRY' : formatScore(focusItem.total)}</Text>
                <Text style={s.focusLabel} numberOfLines={3}>{focusItem.label}</Text>
                <Text style={s.focusMeta}>{focusItem.state === 'no_previous_entry' ? 'No previous entry' : `${focusItem.recordedDays} recorded day${focusItem.recordedDays === 1 ? '' : 's'}`}</Text>
              </View>
            ))}
          </View>
          {focus.length > 8 ? (
            <TouchableOpacity style={s.showAll} onPress={() => setExpanded((value) => !value)} activeOpacity={0.85}>
              <Text style={s.showAllText}>{expanded ? 'Show less' : `Show all ${focus.length} focus items`}</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color={appearance.color("#6651C7", 'info')} />
            </TouchableOpacity>
          ) : null}
        </>
      )}
    </PremiumCard>
  );
}

function HistoryMetric({ value, label }: { value: string; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeReviews);
  const s = appearance.styles;
  return <View style={s.historyMetric}><Text style={s.historyMetricValue}>{value}</Text><Text style={s.historyMetricLabel}>{label}</Text></View>;
}

function initials(value: string) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((part) => part[0]).join('') || 'OR').toUpperCase();
}

function formatScore(value: number) {
  const parsed = Number(value || 0);
  return Number.isInteger(parsed) ? String(parsed) : String(Math.round(parsed * 100) / 100);
}

function formatDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 },
  shell: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  center: { flex: 1, padding: 18, justifyContent: 'center' },
  hero: { minHeight: 250, borderRadius: 31, padding: 18, overflow: 'hidden', marginBottom: 12, shadowColor: '#061B35', shadowOffset: { width: 0, height: 13 }, shadowOpacity: .15, shadowRadius: 28, elevation: 5 },
  orbA: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -78, top: -105, backgroundColor: 'rgba(136,188,222,0.13)' },
  orbB: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -55, bottom: -88, backgroundColor: 'rgba(245,139,110,0.08)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { width: 44, height: 44, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  readOnlyPill: { minHeight: 32, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  readOnlyText:{color:'#FFFFFF',fontSize:9.5,fontWeight:'900',letterSpacing:.65},
  kicker: { color: '#B9D0ED', fontSize: 9.5, fontWeight: '900', letterSpacing: 1.05, marginTop: 14 },
  title: { color: '#FFFFFF', fontSize: 28, lineHeight: 33, fontWeight: '900', marginTop: 3 },
  subtitle: { color: 'rgba(255,255,255,0.68)', fontSize: 12, lineHeight: 17, fontWeight: '800', marginTop: 4 },
  metrics: { minHeight: 67, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.075)', flexDirection: 'row', alignItems: 'stretch', marginTop: 16 },
  metric: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  metricDivider: { width: 1, marginVertical: 13, backgroundColor: 'rgba(255,255,255,0.10)' },
  metricValue: { color: '#FFFFFF', fontSize: 20, lineHeight: 24, fontWeight: '900' },
  metricValueAccent: { color: '#FFB19F' },
  metricLabel:{color:'rgba(255,255,255,0.58)',fontSize:9,fontWeight:'900',letterSpacing:.45,marginTop:2},
  tabs: { minHeight: 58, borderRadius: 20, backgroundColor: '#F1F3F7', padding: 5, flexDirection: 'row', gap: 5, marginBottom: 12 },
  tab: { flex: 1, minWidth: 0, borderRadius: 16, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  tabActive: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E3EA', shadowColor: '#14213D', shadowOffset: { width: 0, height: 4 }, shadowOpacity: .08, shadowRadius: 9, elevation: 2 },
  tabIcon: { width: 29, height: 29, borderRadius: 10, backgroundColor: '#E7E2FF', alignItems: 'center', justifyContent: 'center' },
  tabIconActive: { backgroundColor: '#6651C7' },
  tabText: { color: '#737D89', fontSize: 10.5, fontWeight: '900' },
  tabTextActive: { color: colors.text },
  tabCount: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: '#E4E6EB', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  tabCountActive: { backgroundColor: '#F0EDFF' },
  tabCountText: { color: '#7F8790', fontSize: 9, fontWeight: '900' },
  tabCountTextActive: { color: '#6651C7' },
  error: { minHeight: 46, borderRadius: 16, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 12 },
  errorText: { flex: 1, color: '#A8433B', fontSize: 12, fontWeight: '800' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 9 },
  loadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '700' },
  list: { gap: 9 },
  item: { minHeight: 108, borderRadius: 23, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  itemUnread: { borderColor: '#F1CFC6', backgroundColor: '#FFFCFA' },
  itemIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  itemIconDaily: { backgroundColor: '#EAF5F5' },
  itemIconSummative: { backgroundColor: '#F0EDFF' },
  itemIconSpot: { backgroundColor: '#FFF0EA' },
  itemBody: { flex: 1, minWidth: 0 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  itemName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13.5, fontWeight: '900' },
  itemType: { color: colors.text, fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 5 },
  itemMeta: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', marginTop: 3 },
  newPill: { minHeight: 24, borderRadius: 999, backgroundColor: '#FFF0EA', paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  newText:{color:'#B65B47',fontSize:9,fontWeight:'900',letterSpacing:.5},
  viewedPill: { minHeight: 24, borderRadius: 999, backgroundColor: '#EEF7F1', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewedText:{color:'#4E7562',fontSize:9,fontWeight:'900',letterSpacing:.4},
  historyStack: { gap: 10 },
  historyIntro: { minHeight: 88, borderRadius: 22, backgroundColor: '#F7F5FE', borderWidth: 1, borderColor: '#E4DFF6', padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  historyIntroIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#ECE7FF', alignItems: 'center', justifyContent: 'center' },
  historyIntroKicker: { color: '#6651C7', fontSize: 8.5, fontWeight: '900', letterSpacing: .65 },
  historyIntroTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 2 },
  historyIntroCopy: { color: colors.mutedText, fontSize: 10, lineHeight: 14, fontWeight: '700', marginTop: 3 },
  historyCard: { overflow: 'hidden' },
  historyHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  historyAvatar: { width: 45, height: 45, borderRadius: 16, backgroundColor: '#EAF5F5', alignItems: 'center', justifyContent: 'center' },
  historyAvatarText: { color: '#17677A', fontSize: 11, fontWeight: '900' },
  historyName: { color: colors.text, fontSize: 13, fontWeight: '900' },
  historyPlacement: { color: colors.mutedText, fontSize: 9.5, lineHeight: 13, fontWeight: '700', marginTop: 3 },
  linkedPill: { minHeight: 25, borderRadius: 999, backgroundColor: '#EEF7F1', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  linkedDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#5EA184' },
  linkedText: { color: '#4E7562', fontSize: 8, fontWeight: '900', letterSpacing: .45 },
  historyMetrics: { flexDirection: 'row', gap: 7, marginTop: 13 },
  historyMetric: { flex: 1, minWidth: 0, minHeight: 63, borderRadius: 16, backgroundColor: '#F7F8FA', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  historyMetricValue: { color: '#6651C7', fontSize: 16, fontWeight: '900' },
  historyMetricLabel: { color: colors.mutedText, fontSize: 7.8, fontWeight: '900', letterSpacing: .35, marginTop: 3, textAlign: 'center' },
  summativeStrip: { minHeight: 58, borderRadius: 16, backgroundColor: '#F8F6FF', borderWidth: 1, borderColor: '#E7E1FB', padding: 10, marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  summativeIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: '#ECE7FF', alignItems: 'center', justifyContent: 'center' },
  summativeTitle: { color: colors.text, fontSize: 10.2, fontWeight: '900' },
  summativeCopy: { color: '#6C6590', fontSize: 9, lineHeight: 13, fontWeight: '700', marginTop: 2 },
  focusHead: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  focusKicker: { color: '#A85543', fontSize: 8.2, fontWeight: '900', letterSpacing: .55 },
  focusTitle: { color: colors.text, fontSize: 11.2, fontWeight: '900', marginTop: 2 },
  focusCount: { minWidth: 31, height: 31, borderRadius: 11, backgroundColor: '#FFF0EA', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 },
  focusCountText: { color: '#A85543', fontSize: 10, fontWeight: '900' },
  focusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  focusItem: { width: '48%', flexGrow: 0, flexShrink: 0, minHeight: 83, borderRadius: 16, backgroundColor: '#FFF6F1', borderWidth: 1, borderColor: '#F0D7C9', padding: 9 },
  focusItemEmpty: { backgroundColor: '#F6F3FF', borderColor: '#E4DDFC' },
  focusValue: { color: '#A85543', fontSize: 9, fontWeight: '900', letterSpacing: .4 },
  focusValueEmpty: { color: '#6651C7' },
  focusLabel: { color: colors.text, fontSize: 9.6, lineHeight: 13, fontWeight: '800', marginTop: 4 },
  focusMeta: { color: colors.mutedText, fontSize: 8.3, lineHeight: 11, fontWeight: '700', marginTop: 5 },
  focusClear: { minHeight: 46, borderRadius: 15, backgroundColor: '#EFF8F3', padding: 10, marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 7 },
  focusClearText: { flex: 1, color: '#376A52', fontSize: 9.5, lineHeight: 13, fontWeight: '800' },
  showAll: { minHeight: 42, borderRadius: 14, backgroundColor: '#F4F1FF', marginTop: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  showAllText: { color: '#6651C7', fontSize: 9.5, fontWeight: '900' },
});
