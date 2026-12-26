import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useRef, useState } from 'react';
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
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import {
  SpotWorkflowSummaryCard,
  EducatorHubHero,
  HistoryCard,
  MetricStrip,
  SectionHeading,
} from './educatorHub/EducatorHubUI';
import { loadEducatorHubHistory, loadEducatorHubTrainee, loadTraineeEvents } from './educatorHub/educatorHubService';
import type {
  EducatorHubTraineeBundle,
  OrienteeHubRecord,
  SpotCheckHistoryItem,
  TraineeEventItem,
} from './educatorHub/educatorHubTypes';

export default function EducatorTraineeProfileScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeProfile);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const seed = route?.params?.trainee as OrienteeHubRecord | undefined;
  const directoryId = String(seed?.directoryId || route?.params?.directoryId || '').trim();
  useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } });
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const [bundle, setBundle] = useState<EducatorHubTraineeBundle | null>(null);
  const [loading, setLoading] = useState(!blocked && !!directoryId);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [eventItems, setEventItems] = useState<TraineeEventItem[]>([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'history' | 'events'>('overview');
  const activeRef = useRef(true);

  useEffect(() => () => { activeRef.current = false; }, []);

  useEffect(() => {
    if (blocked || !directoryId) return;
    let active = true;
    setLoading(true);
    setHistoryLoaded(false);
    setLoadingHistory(false);
    setEventsLoaded(false);
    setLoadingEvents(false);
    setEventItems([]);
    loadEducatorHubTrainee(directoryId)
      .then((result) => { if (active) { setBundle(result); setError(''); } })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Educator orientee load error:', loadError);
        console.log('Orientee profile load error:', loadError); setError('Could not load this orientee.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [blocked, directoryId]);

  const trainee = bundle?.trainee || seed;
  const summary = bundle?.summary || null;
  useEffect(() => {
    if (blocked || loading || tab !== 'history' || historyLoaded || loadingHistory || !bundle || !directoryId) return;
    void loadInitialHistory();
  }, [blocked, loading, tab, historyLoaded, loadingHistory, bundle, directoryId]);

  useEffect(() => {
    if (blocked || loading || tab !== 'events' || eventsLoaded || loadingEvents || !trainee || !directoryId) return;
    void loadInitialEvents();
  }, [blocked, loading, tab, eventsLoaded, loadingEvents, trainee, directoryId]);

  async function loadInitialEvents() {
    if (blocked || loadingEvents || eventsLoaded || !directoryId) return;
    try {
      setLoadingEvents(true);
      const response = await loadTraineeEvents({ directoryId });
      if (!activeRef.current) return;
      setEventItems(response.items || []);
      setEventsLoaded(true);
      setError('');
    } catch (loadError: any) {
      console.log('Educator orientee events load error:', loadError);
      if (activeRef.current) { console.log('Orientee Events load error:', loadError); setError('Could not load Orientee Events.'); }
    } finally {
      if (activeRef.current) setLoadingEvents(false);
    }
  }

  function openTraineeEvents() {
    if (!trainee) return;
    navigation.navigate('EducatorHub', { user, mode: 'traineeEvents', directoryId, trainee });
  }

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
      console.log('Educator orientee history load error:', loadError);
      if (activeRef.current) { console.log('Spot Check history load error:', loadError); setError('Could not load Spot Check history.'); }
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
      console.log('Educator orientee history load error:', loadError);
      if (activeRef.current) { console.log('Earlier Spot Checks load error:', loadError); setError('Could not load earlier Spot Checks.'); }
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
          <EducatorHubHero eyebrow="ORIENTEE DEVELOPMENT" title="Educator Hub" subtitle="Clinical development" onBack={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })} />
          <EmptyBox title="Unavailable in preview" />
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
            eyebrow="ORIENTEE DEVELOPMENT"
            title={trainee?.displayName || 'Orientee Profile'}
            subtitle={[
              trainee?.orienteeId ? `Orientee ID ${trainee.orienteeId}` : '',
              trainee?.level || '',
            ].filter(Boolean).join(' · ') || 'Clinical Spot Check history and development'}
            onBack={() => goBackOrFallback(navigation, { name: 'EducatorHub', params: { user } })}
            actionLabel="Start Spot Check"
            onAction={startSpotCheck}
          />

          <View style={s.tabs} accessibilityRole="tablist">
            <TouchableOpacity style={[s.tab, tab === 'overview' && s.tabOn]} onPress={() => setTab('overview')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: tab === 'overview' }}>
              <Ionicons name="pulse-outline" size={17} color={tab === 'overview' ? '#FFFFFF' : appearance.color(colors.navy, 'text')} />
              <Text style={[s.tabText, tab === 'overview' && s.tabTextOn]}>Overview</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.tab, tab === 'history' && s.tabOn]} onPress={() => setTab('history')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: tab === 'history' }}>
              <Ionicons name="time-outline" size={17} color={tab === 'history' ? '#FFFFFF' : appearance.color(colors.navy, 'text')} />
              <Text style={[s.tabText, tab === 'history' && s.tabTextOn]}>History</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.tab, tab === 'events' && s.tabOn]} onPress={() => setTab('events')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{ selected: tab === 'events' }}>
              <Ionicons name="calendar-outline" size={17} color={tab === 'events' ? '#FFFFFF' : appearance.color(colors.navy, 'text')} />
              <Text style={[s.tabText, tab === 'events' && s.tabTextOn]}>Events</Text>
            </TouchableOpacity>
          </View>

          {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color={appearance.color("#B85247", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

          {loading ? (
            <View style={s.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading orientee development...</Text></View>
          ) : !trainee ? (
            <EmptyBox title="Orientee unavailable" subtitle="This Orientee Directory record could not be resolved." />
          ) : tab === 'overview' ? (
            <>
              <View style={s.section}>
                <SectionHeading title="Spot Check progress" subtitle="Current status" icon="analytics-outline" />
                <SpotWorkflowSummaryCard summary={summary} />
              </View>

              <View style={s.section}>
                <SectionHeading title="Recent activity" subtitle="Open History for full Spot Check records" icon="time-outline" />
                <PremiumCard><MetricStrip summary={summary} /></PremiumCard>
              </View>
            </>
          ) : tab === 'history' ? (
            <View style={s.section}>
              <SectionHeading title="Spot Check history" subtitle="Completed Spot Checks appear here" icon="time-outline" />
              {loadingHistory ? (
                <View style={s.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading Spot Check history...</Text></View>
              ) : bundle?.history?.length ? bundle.history.map((item) => <HistoryCard key={item.id} item={item} onPress={() => openHistory(item)} />) : <EmptyBox title="No Spot Checks yet" subtitle="Start a Spot Check to create the first historical record." />}
              {!!bundle?.nextCursorKey && (
                <TouchableOpacity style={s.loadMore} onPress={() => void loadMore()} disabled={loadingMore} activeOpacity={0.86} accessibilityRole="button">
                  {loadingMore ? <ActivityIndicator color={appearance.color(colors.navy, 'text')} /> : <Ionicons name="chevron-down-outline" size={18} color={appearance.color(colors.navy, 'text')} />}
                  <Text style={s.loadMoreText}>{loadingMore ? 'Loading...' : 'Load Earlier Checks'}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={s.section}>
              <View style={s.eventsHeadingRow}>
                <View style={{ flex: 1, minWidth: 0 }}><SectionHeading title="Orientee Events" subtitle="Schedule history" icon="calendar-outline" /></View>
                <TouchableOpacity style={s.manageEvents} onPress={openTraineeEvents} activeOpacity={0.86} accessibilityRole="button">
                  <Ionicons name="options-outline" size={16} color="#FFFFFF" />
                  <Text style={s.manageEventsText}>{viewAsPreview ? 'View' : 'Manage'}</Text>
                </TouchableOpacity>
              </View>
              {loadingEvents ? (
                <View style={s.loading}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading Orientee Events...</Text></View>
              ) : eventItems.length ? eventItems.map((item) => <TraineeEventTimelineCard key={item.id} item={item} />) : (
                <EmptyBox title="No Orientee Events" subtitle="No schedule-impact events have been recorded for this orientee." />
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}


function TraineeEventTimelineCard({ item }: { item: TraineeEventItem }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeProfile);
  const s = appearance.styles;
  const cancelled = item.status === 'cancelled';
  const range = item.startDate === item.endDate ? item.startDate : `${item.startDate} → ${item.endDate}`;
  const schedule = item.impactKind === 'code_change' && item.newShiftCode
    ? `${item.originalShiftCode || 'Schedule'} → ${item.newShiftCode}`
    : item.hours > 0 ? `${item.hours} hours` : `${item.durationDays} ${item.durationDays === 1 ? 'day' : 'days'}`;
  return (
    <PremiumCard>
      <View style={s.eventCardTop}>
        <View style={[s.eventIcon, item.impactKind === 'unavailable' && s.eventIconWarn]}><Ionicons name={item.impactKind === 'code_change' ? 'swap-horizontal-outline' : item.impactKind === 'support' ? 'add-circle-outline' : 'calendar-outline'} size={19} color={item.impactKind === 'unavailable' ? appearance.color(colors.coral, 'accent') : appearance.color(colors.navy, 'text')} /></View>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.eventTitle}>{item.eventTypeLabel}</Text><Text style={s.eventMeta}>{range} · {schedule}</Text></View>
        <View style={[s.eventStatus, cancelled && s.eventStatusOff]}><Text style={[s.eventStatusText, cancelled && s.eventStatusTextOff]}>{cancelled ? 'Cancelled' : 'Active'}</Text></View>
      </View>
      {!!item.reason && <Text style={s.eventReason} numberOfLines={3}>{item.reason}</Text>}
    </PremiumCard>
  );
}

const baseReviewedStyles = StyleSheet.create({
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
  eventsHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  manageEvents: { minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 13, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  manageEventsText: { color: '#FFFFFF', fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  eventCardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eventIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#EDF3F8', alignItems: 'center', justifyContent: 'center' },
  eventIconWarn: { backgroundColor: '#FFF0EB' },
  eventTitle: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900' },
  eventMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  eventStatus: { borderRadius: 999, backgroundColor: '#E6F4E8', paddingHorizontal: 9, paddingVertical: 5 },
  eventStatusOff: { backgroundColor: '#F0ECE6' },
  eventStatusText: { color: '#3F7B4A', fontSize: 9.5, lineHeight: 12, fontWeight: '900' },
  eventStatusTextOff: { color: colors.mutedText },
  eventReason: { color: colors.text, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 10 },
});
