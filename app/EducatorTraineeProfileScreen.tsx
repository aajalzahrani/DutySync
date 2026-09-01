import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, ui } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import {
  CoverageCard,
  EducatorHubHero,
  HistoryCard,
  MetricStrip,
  SectionHeading,
} from './educatorHub/EducatorHubUI';
import { loadEducatorHubHistory, loadEducatorHubTrainee } from './educatorHub/educatorHubService';
import type {
  EducatorHubTraineeBundle,
  OrienteeHubRecord,
  SpotCheckHistoryItem,
} from './educatorHub/educatorHubTypes';
import { spotCheckItemLabel } from './educatorHub/spotCheckTemplateV1';

export default function EducatorTraineeProfileScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const seed = route?.params?.trainee as OrienteeHubRecord | undefined;
  const directoryId = String(seed?.directoryId || route?.params?.directoryId || '').trim();
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const [bundle, setBundle] = useState<EducatorHubTraineeBundle | null>(null);
  const [loading, setLoading] = useState(!blocked && !!directoryId);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'history'>('overview');
  const activeRef = useRef(true);

  useEffect(() => () => { activeRef.current = false; }, []);

  useEffect(() => {
    if (blocked || !directoryId) return;
    let active = true;
    setLoading(true);
    setHistoryLoaded(false);
    setLoadingHistory(false);
    loadEducatorHubTrainee(directoryId)
      .then((result) => { if (active) { setBundle(result); setError(''); } })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Educator trainee load error:', loadError);
        setError(loadError?.message || 'Could not load this trainee.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [blocked, directoryId]);

  const trainee = bundle?.trainee || seed;
  const summary = bundle?.summary || null;
  const needsReview = useMemo(() => Object.entries(summary?.latestItemStates || {})
    .filter(([, value]) => value.state === 'review')
    .sort((a, b) => Number(b[1].observedAtMs || 0) - Number(a[1].observedAtMs || 0)), [summary]);

  useEffect(() => {
    if (blocked || loading || tab !== 'history' || historyLoaded || loadingHistory || !bundle || !directoryId) return;
    void loadInitialHistory();
  }, [blocked, loading, tab, historyLoaded, loadingHistory, bundle, directoryId]);

  async function loadInitialHistory() {
    if (blocked || loadingHistory || historyLoaded || !directoryId) return;
    try {
      setLoadingHistory(true);
      const page = await loadEducatorHubHistory(directoryId);
      if (!activeRef.current) return;
      setBundle((current) => current ? {
        ...current,
        history: page.items || [],
        nextCursorKey: page.nextCursorKey,
      } : current);
      setHistoryLoaded(true);
      setError('');
    } catch (loadError: any) {
      console.log('Educator trainee history load error:', loadError);
      if (activeRef.current) setError(loadError?.message || 'Could not load Spot Check history.');
    } finally {
      if (activeRef.current) setLoadingHistory(false);
    }
  }

  async function loadMore() {
    if (!historyLoaded || !bundle?.nextCursorKey || loadingMore || !directoryId) return;
    try {
      setLoadingMore(true);
      const page = await loadEducatorHubHistory(directoryId, bundle.nextCursorKey);
      if (!activeRef.current) return;
      setBundle((current) => current ? {
        ...current,
        history: [...current.history, ...(page.items || [])],
        nextCursorKey: page.nextCursorKey,
      } : current);
    } catch (loadError: any) {
      console.log('Educator trainee history load error:', loadError);
      if (activeRef.current) setError(loadError?.message || 'Could not load earlier Spot Checks.');
    } finally {
      if (activeRef.current) setLoadingMore(false);
    }
  }

  function startSpotCheck() {
    if (!trainee) return;
    navigation.navigate('EducatorSpotCheck', { user, trainee, dutyContext: seed?.dutyContext || trainee?.dutyContext });
  }

  function openHistory(item: SpotCheckHistoryItem) {
    navigation.navigate('EducatorSpotCheckDetails', { user, directoryId, spotCheckId: item.id, trainee });
  }

  if (blocked) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={s.scroll}>
          <EducatorHubHero eyebrow="TRAINEE DEVELOPMENT" title="Educator Hub" subtitle="Clinical records are unavailable in preview sessions." onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} />
          <EmptyBox title="Unavailable in preview" subtitle="Exit View As or Executive Showcase before opening Spot Check records." />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[s.scroll, { paddingBottom: 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.shell}>
          <EducatorHubHero
            eyebrow="TRAINEE DEVELOPMENT"
            title={trainee?.displayName || 'Trainee Profile'}
            subtitle={[
              trainee?.orienteeId ? `Orientee ID ${trainee.orienteeId}` : '',
              trainee?.level || '',
            ].filter(Boolean).join(' · ') || 'Clinical Spot Check history and development'}
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            actionLabel="Start Spot Check"
            onAction={startSpotCheck}
          />

          <View style={s.tabs} accessibilityRole="tablist">
            <TouchableOpacity style={[s.tab, tab === 'overview' && s.tabOn]} onPress={() => setTab('overview')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: tab === 'overview' }}>
              <Ionicons name="pulse-outline" size={17} color={tab === 'overview' ? '#FFFFFF' : colors.navy} />
              <Text style={[s.tabText, tab === 'overview' && s.tabTextOn]}>Overview</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.tab, tab === 'history' && s.tabOn]} onPress={() => setTab('history')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: tab === 'history' }}>
              <Ionicons name="time-outline" size={17} color={tab === 'history' ? '#FFFFFF' : colors.navy} />
              <Text style={[s.tabText, tab === 'history' && s.tabTextOn]}>History</Text>
            </TouchableOpacity>
          </View>

          {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color="#B85247" /><Text style={s.errorText}>{error}</Text></View>}

          {loading ? (
            <View style={s.loading}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading trainee development...</Text></View>
          ) : !trainee ? (
            <EmptyBox title="Trainee unavailable" subtitle="This Orientee Directory record could not be resolved." />
          ) : tab === 'overview' ? (
            <>
              <View style={s.section}>
                <SectionHeading title="Clinical snapshot" subtitle="Progress across completed Spot Checks" icon="analytics-outline" />
                <PremiumCard><MetricStrip summary={summary} /></PremiumCard>
              </View>

              <View style={s.section}><CoverageCard summary={summary} /></View>

              <View style={s.section}>
                <SectionHeading title="Needs Review" subtitle="Current learning focus areas" icon="flag-outline" />
                <PremiumCard style={s.reviewCard}>
                  {needsReview.length ? needsReview.slice(0, 8).map(([itemId, state], index) => (
                    <View key={itemId} style={[s.reviewRow, index < Math.min(needsReview.length, 8) - 1 && s.reviewDivider]}>
                      <View style={s.reviewIcon}><Ionicons name="alert-circle-outline" size={18} color="#B85247" /></View>
                      <View style={s.reviewCopy}>
                        <Text style={s.reviewTitle}>{spotCheckItemLabel(itemId)}</Text>
                        <Text style={s.reviewMeta}>{state.dateKey}{state.note ? ` · ${state.note}` : ''}</Text>
                      </View>
                    </View>
                  )) : (
                    <View style={s.clearState}><View style={s.clearIcon}><Ionicons name="checkmark" size={21} color="#2B7655" /></View><View><Text style={s.clearTitle}>No open review items</Text><Text style={s.clearText}>All reviewed items are up to date.</Text></View></View>
                  )}
                </PremiumCard>
              </View>

              <View style={s.section}>
                <SectionHeading title="Development trend" subtitle="Recent review load and handled workload" icon="trending-up-outline" />
                <PremiumCard>
                  <TrendRail label="Needs Review" values={(summary?.recentNeedsReviewTrend || []).map((item) => item.value)} suffix="" />
                  <View style={s.trendDivider} />
                  <TrendRail label="Workload handled" values={(summary?.recentWorkloadTrend || []).map((item) => item.value)} suffix="%" />
                </PremiumCard>
              </View>
            </>
          ) : (
            <View style={s.section}>
              <SectionHeading title="Spot Check history" subtitle="Submitted records are read-only" icon="time-outline" />
              {loadingHistory ? (
                <View style={s.loading}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading Spot Check history...</Text></View>
              ) : bundle?.history?.length ? bundle.history.map((item) => <HistoryCard key={item.id} item={item} onPress={() => openHistory(item)} />) : <EmptyBox title="No Spot Checks yet" subtitle="Start a Spot Check to create the first historical record." />}
              {!!bundle?.nextCursorKey && (
                <TouchableOpacity style={s.loadMore} onPress={() => void loadMore()} disabled={loadingMore} activeOpacity={0.86} accessibilityRole="button">
                  {loadingMore ? <ActivityIndicator color={colors.navy} /> : <Ionicons name="chevron-down-outline" size={18} color={colors.navy} />}
                  <Text style={s.loadMoreText}>{loadingMore ? 'Loading...' : 'Load Earlier Checks'}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function TrendRail({ label, values, suffix }: { label: string; values: number[]; suffix: string }) {
  const visible = values.slice(-8);
  return (
    <View>
      <View style={s.trendHead}><Text style={s.trendLabel}>{label}</Text><Text style={s.trendSummary}>{visible.length ? visible.map((value) => `${value}${suffix}`).join(' → ') : 'No trend yet'}</Text></View>
      <View style={s.trendTrack}>
        {visible.map((value, index) => {
          const max = Math.max(...visible, 1);
          const height = 12 + Math.round((Math.max(0, value) / max) * 34);
          return <View key={`${index}-${value}`} style={s.trendCell}><View style={[s.trendBar, { height }]} /><Text style={s.trendValue}>{value}{suffix}</Text></View>;
        })}
        {!visible.length && <View style={s.noTrend}><Text style={s.noTrendText}>Trend appears after submitted Spot Checks.</Text></View>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  shell: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  tabs: { flexDirection: 'row', gap: 7, backgroundColor: '#F0ECE6', borderRadius: 18, padding: 5, marginBottom: 15 },
  tab: { flex: 1, minHeight: 44, borderRadius: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.navy },
  tabText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  tabTextOn: { color: '#FFFFFF' },
  errorCard: { minHeight: 48, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#FFD7D2', flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 13 },
  errorText: { flex: 1, color: '#A8433B', fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  loading: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '700' },
  section: { marginTop: 5, marginBottom: 9 },
  reviewCard: { paddingVertical: 3 },
  reviewRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 },
  reviewDivider: { borderBottomWidth: 1, borderBottomColor: '#F0ECE7' },
  reviewIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#FFF1EC', alignItems: 'center', justifyContent: 'center' },
  reviewCopy: { flex: 1, minWidth: 0 },
  reviewTitle: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '900' },
  reviewMeta: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  clearState: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12 },
  clearIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#EEF8F1', alignItems: 'center', justifyContent: 'center' },
  clearTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  clearText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  trendHead: { gap: 2 },
  trendLabel: { color: colors.text, fontSize: 13, fontWeight: '900' },
  trendSummary: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  trendTrack: { minHeight: 76, flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 10 },
  trendCell: { flex: 1, minWidth: 28, alignItems: 'center', justifyContent: 'flex-end' },
  trendBar: { width: '72%', maxWidth: 32, minHeight: 12, borderRadius: 8, backgroundColor: '#6651C7' },
  trendValue: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 5 },
  noTrend: { flex: 1, minHeight: 54, borderRadius: 16, backgroundColor: '#FBF8F4', alignItems: 'center', justifyContent: 'center' },
  noTrendText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  trendDivider: { height: 1, backgroundColor: '#F0ECE7', marginVertical: 17 },
  loadMore: { minHeight: 48, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFDFC', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 8 },
  loadMoreText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
});
