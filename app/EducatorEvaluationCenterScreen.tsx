import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AdaptiveGrid from './components/AdaptiveGrid';
import { EmptyBox, useDutySyncUI } from './DutySyncUI';
import Ionicons from './icons/DutySyncIonicons';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { colors } from './theme';
import { CenterItemCard, ActionPanel, EvaluationCenterHero } from './educatorHub/SummativeUI';
import { loadEducatorHubHome, loadTraineeEventDayStatus } from './educatorHub/educatorHubService';
import { matchTraineeEvent } from './educatorHub/TraineeEventBadge';
import { riyadhDateKey } from './events/eventDateRange';
import type { EducatorOnDutyTraineeOption } from './educatorHub/educatorHubTypes';
import { loadSummativeCenter } from './educatorHub/summativeService';
import type { SummativeCenterData } from './educatorHub/summativeTypes';

export default function EducatorEvaluationCenterScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.evaluationCenter);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession(); const user = session.viewerUser || session.currentUser || route?.params?.user || {}; const blocked = session.isViewAsActive || session.isShowcaseActive;
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } });
  const todayCoverageTile = route?.params?.todayCoverageTile || null;
  const cacheIdentity = String(session.viewAsKey || session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || 'summative-center');
  const [todayOnDuty, setTodayOnDuty] = useState<EducatorOnDutyTraineeOption[]>([]);
  const [data, setData] = useState<SummativeCenterData | null>(null); const [loading, setLoading] = useState(!blocked); const [refreshing, setRefreshing] = useState(false); const [error, setError] = useState('');
  async function load(force = false) { if (blocked) return; force ? setRefreshing(true) : setLoading(true); try { const today = riyadhDateKey(); const [center, home, eventStatus] = await Promise.all([loadSummativeCenter(), loadEducatorHubHome(`${cacheIdentity}:summative`, force), loadTraineeEventDayStatus(today)]); const events = Array.isArray(eventStatus?.items) ? eventStatus.items : []; const decorate = (item: any) => ({ ...item, activeEvent: matchTraineeEvent(events, item) }); setData({ ...center, queue: (center.queue || []).map(decorate), recentFinalized: (center.recentFinalized || []).map(decorate) }); setTodayOnDuty(Array.isArray(home?.onDutyTrainees) ? home.onDutyTrainees : []); setError(''); } catch (loadError: any) { console.log('Evaluation Center load error:', loadError); setError('Could not load Evaluation Center.'); } finally { setLoading(false); setRefreshing(false); } }
  useEffect(() => { void load(false); }, [blocked]);
  useEffect(() => navigation?.addListener?.('focus', () => { if (!blocked) void load(true); }), [navigation, blocked]);
  if (blocked) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.blocked}><EmptyBox title="Unavailable in preview" /></View></SafeAreaView>;
  const overview = data?.overview || { pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, reviewRequestedCount: 0, finalizedCount: 0, rejectedCount: 0, totalEvaluations: 0 };
  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={appearance.color(colors.purple, 'info')} />}>
        <View style={s.shell}>
          <TouchableOpacity style={s.back} onPress={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })} activeOpacity={0.84} accessibilityRole="button"><Ionicons name="chevron-back" size={20} color={appearance.color(colors.navy, 'text')} /><Text style={s.backText}>Educator Hub</Text></TouchableOpacity>
          <EvaluationCenterHero pending={overview.pendingTraineeReviewCount} finalApproval={overview.pendingFinalApprovalCount} reviewRequested={overview.reviewRequestedCount} rejected={overview.rejectedCount} />
          <AdaptiveGrid minItemWidth={140} maxColumns={2} gap={10} style={s.actions}><ActionPanel icon="add-circle-outline" title="New Evaluation" metric="Summative" onPress={() => navigation.navigate('EducatorSummative', { user, todayCoverageTile, todayOnDuty })} /><ActionPanel icon="analytics-outline" title="Summative Progress" metric={`${overview.totalEvaluations} evaluations`} tone="purple" onPress={() => navigation.navigate('EducatorTrainingDashboard', { user })} /></AdaptiveGrid>
          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearance.color("#B4483E", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}
          <View style={s.sectionHead}><View><Text style={s.sectionKicker}>TO REVIEW</Text><Text style={s.sectionTitle}>Evaluations to Review</Text></View><Text style={s.sectionCount}>{data?.queue?.length || 0}</Text></View>
          {loading && !data ? <View style={s.loading}><ActivityIndicator color={appearance.color(colors.purple, 'info')} /></View> : data?.queue?.length ? data.queue.map((item) => <CenterItemCard key={item.id} item={item} onPress={() => navigation.navigate('EducatorEvaluationDetails', { user, evaluationId: item.id })} />) : <EmptyBox title="Nothing to review" />}
          <View style={[s.sectionHead, { marginTop: 17 }]}><View><Text style={s.sectionKicker}>RECENT ACTIVITY</Text><Text style={s.sectionTitle}>Recent Decisions</Text></View><Text style={s.sectionCount}>{data?.recentFinalized?.length || 0}</Text></View>
          {data?.recentFinalized?.length ? data.recentFinalized.map((item) => <CenterItemCard key={item.id} item={item} onPress={() => navigation.navigate('EducatorEvaluationDetails', { user, evaluationId: item.id })} />) : <EmptyBox title="No recent decisions" />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const baseReviewedStyles = StyleSheet.create({ scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 46 }, shell: { width: '100%', maxWidth: 980, alignSelf: 'center' }, blocked: { flex: 1, padding: 18, justifyContent: 'center' }, back: { alignSelf: 'flex-start', minHeight: 44, borderRadius: 16, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, marginBottom: 10, borderWidth: 1, borderColor: colors.lightBorder }, backText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' }, actions: { marginBottom: 16 }, error: { minHeight: 46, borderRadius: 16, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 13 }, errorText: { flex: 1, color: '#A8433B', fontSize: 12, fontWeight: '800' }, sectionHead: { minHeight: 52, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 2 }, sectionKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9 }, sectionTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 2 }, sectionCount: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900', paddingBottom: 3 }, loading: { minHeight: 110, alignItems: 'center', justifyContent: 'center' } });
