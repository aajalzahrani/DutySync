import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import DutySyncAdBanner from './DutySyncAdBanner';
import { respondToSwap } from './swapDecisionService';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import { swapTimelineNoteLabel } from './swapReviewReason';

type SwapRow = {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  yourShiftType: string;
  colleagueShiftDate: string;
  colleagueShiftType: string;
  note: string;
  status: string;
  employeeBResponse?: string;
  operationDecision?: string;
  createdAt?: any;
  updatedAt?: any;
  timeline?: any[];
};

type SwapTab = 'all' | 'action' | 'waiting' | 'done';

function normalizeSwap(id: string, raw: any): SwapRow {
  return {
    id,
    fromUserId: String(raw?.fromUserId || ''),
    fromUserName: String(raw?.fromUserName || 'Employee A'),
    toUserId: String(raw?.toUserId || ''),
    toUserName: String(raw?.toUserName || 'Employee B'),
    yourShiftDate: String(raw?.yourShiftDate || ''),
    yourShiftType: String(raw?.yourShiftType || 'Day'),
    colleagueShiftDate: String(raw?.colleagueShiftDate || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || 'Day'),
    note: String(raw?.note || ''),
    status: String(raw?.status || 'pending_b'),
    employeeBResponse: String(raw?.employeeBResponse || ''),
    operationDecision: String(raw?.operationDecision || ''),
    createdAt: raw?.createdAt || null,
    updatedAt: raw?.updatedAt || null,
    timeline: Array.isArray(raw?.timeline) ? raw.timeline : [],
  };
}

function sortableTime(item: SwapRow) {
  const value = item.updatedAt || item.createdAt;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function displayStatus(status: string, isReceiver = true) {
  if (status === 'pending_b') return isReceiver ? 'Pending Your Response' : 'Pending Employee Response';
  if (status === 'pending_supervisor') return 'Pending Approval';
  if (status === 'rejected_by_b') return 'Rejected by Employee';
  if (status === 'rejected_by_supervisor') return 'Rejected by Operation';
  if (status === 'approved') return 'Approved';
  if (status === 'closed_shift_started') return 'Closed - Shift Started';
  return status || 'Pending';
}

function isReceiver(item: SwapRow, employeeId: string) {
  return String(item.toUserId || '').trim() === employeeId;
}

function isDoneStatus(status: string) {
  return status === 'approved' || status === 'rejected' || status === 'cancelled' || status === 'rejected_by_b' || status === 'rejected_by_supervisor' || status === 'closed_shift_started';
}

function matchesTab(item: SwapRow, tab: SwapTab, employeeId: string) {
  const receiver = isReceiver(item, employeeId);
  if (tab === 'all') return true;
  if (tab === 'action') return item.status === 'pending_b' && receiver;
  if (tab === 'waiting') return item.status === 'pending_supervisor' || (item.status === 'pending_b' && !receiver);
  if (tab === 'done') return isDoneStatus(item.status);
  return true;
}

function emptyCopy(tab: SwapTab) {
  if (tab === 'action') return { title: 'No action needed', subtitle: 'Swap requests waiting for your response will appear here.' };
  if (tab === 'waiting') return { title: 'No waiting swaps', subtitle: 'Requests you sent or accepted requests pending Operation will appear here.' };
  if (tab === 'done') return { title: 'No completed swaps', subtitle: 'Approved and rejected swaps will appear here.' };
  return { title: 'No swap requests', subtitle: 'Sent and received swap requests will appear here.' };
}

export default function ShiftSwapInboxScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const focusSwapId = route?.params?.swapId || route?.params?.relatedId || '';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [swaps, setSwaps] = useState<SwapRow[]>([]);
  const [tab, setTab] = useState<SwapTab>('all');
  const employeeId = String(user?.employeeId || '').trim();

  const tabCounts = useMemo(() => ({
    all: swaps.length,
    action: swaps.filter((item) => matchesTab(item, 'action', employeeId)).length,
    waiting: swaps.filter((item) => matchesTab(item, 'waiting', employeeId)).length,
    done: swaps.filter((item) => matchesTab(item, 'done', employeeId)).length,
  }), [employeeId, swaps]);

  const visibleSwaps = useMemo(() => swaps.filter((item) => matchesTab(item, tab, employeeId)), [employeeId, swaps, tab]);

  useEffect(() => {
    loadSwaps();
  }, [user?.employeeId]);

  async function loadSwaps(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      if (!employeeId) {
        setSwaps([]);
        return;
      }

      if (isDemoUser(user)) {
        setSwaps(getDemoSwaps().map((item: any) => normalizeSwap(item.id, item)).sort((a, b) => sortableTime(b) - sortableTime(a)));
        return;
      }

      const [receivedSnap, sentSnap] = await Promise.all([
        getDocs(query(collection(db, 'swaps'), where('toUserId', '==', employeeId), limit(50))),
        getDocs(query(collection(db, 'swaps'), where('fromUserId', '==', employeeId), limit(50))),
      ]);
      const byId = new Map<string, SwapRow>();
      receivedSnap.docs.forEach((d) => byId.set(d.id, normalizeSwap(d.id, d.data())));
      sentSnap.docs.forEach((d) => byId.set(d.id, normalizeSwap(d.id, d.data())));
      const list = Array.from(byId.values()).sort((a, b) => sortableTime(b) - sortableTime(a));

      if (focusSwapId) {
        list.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
      }

      setSwaps(list);
    } catch (error) {
      console.log('Swap inbox load error:', error);
      setSwaps([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function acceptSwap(item: SwapRow) {
    if (isDemoUser(user)) {
      dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: 'approve' });
      Alert.alert('Sent to Operation', 'The swap is pending Operation approval.');
      await loadSwaps(true);
      return;
    }
    Alert.alert('Accept Shift Swap?', 'If all approval conditions are met, the schedule may update immediately.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Accept',
        onPress: async () => {
          try {
            const result = await respondToSwap(item.id, 'accept');
            if (result?.outcome === 'auto_approved') {
              Alert.alert('Swap Approved', 'The schedule was updated automatically.');
            } else if (result?.outcome === 'closed_shift_started') {
              Alert.alert('Swap Closed', 'The earliest shift has started, so this swap was closed automatically.');
            } else {
              Alert.alert('Sent to Operation', 'The swap is pending Operation approval.');
            }
            await loadSwaps(true);
          } catch (error) {
            console.log('Accept swap error:', error);
            Alert.alert('Error', 'Could not accept the swap. Refresh and try again.');
          }
        },
      },
    ]);
  }

  async function rejectSwap(item: SwapRow) {
    if (isDemoUser(user)) {
      dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: 'reject' });
      Alert.alert('Swap Rejected', 'The swap request was rejected.');
      await loadSwaps(true);
      return;
    }
    Alert.alert('Reject Shift Swap?', '', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: async () => {
          try {
            const result = await respondToSwap(item.id, 'reject');
            if (result?.outcome === 'closed_shift_started') {
              Alert.alert('Swap Closed', 'The earliest shift has started, so this swap was closed automatically.');
            } else {
              Alert.alert('Swap Rejected', 'The swap request was rejected.');
            }
            await loadSwaps(true);
          } catch (error) {
            console.log('Reject swap error:', error);
            Alert.alert('Error', 'Could not reject the swap. Refresh and try again.');
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[ui.scroll, s.scrollContent]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadSwaps(true)} />}
        showsVerticalScrollIndicator={false}
      >
        <SwapInboxHero
          actionCount={tabCounts.action}
          waitingCount={tabCounts.waiting}
          doneCount={tabCounts.done}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          onNew={() => navigation.navigate('SwapRequest', { user })}
        />

        <View style={s.workspaceCard}>
          <View style={s.tabRail}>
            <TabChip label="All" count={tabCounts.all} active={tab === 'all'} onPress={() => setTab('all')} />
            <TabChip label="With You" count={tabCounts.action} active={tab === 'action'} onPress={() => setTab('action')} />
            <TabChip label="Waiting" count={tabCounts.waiting} active={tab === 'waiting'} onPress={() => setTab('waiting')} />
            <TabChip label="Done" count={tabCounts.done} active={tab === 'done'} onPress={() => setTab('done')} />
          </View>
        </View>

        <View style={s.streamHeader}>
          <View>
            <Text style={s.sectionEyebrow}>{tab === 'action' ? 'ACTION NEEDED' : tab === 'waiting' ? 'IN PROGRESS' : tab === 'done' ? 'COMPLETED' : 'SHIFT EXCHANGES'}</Text>
            <Text style={s.streamTitle}>{tab === 'action' ? 'Your Response' : tab === 'waiting' ? 'Waiting' : tab === 'done' ? 'Swap History' : 'All Swaps'}</Text>
          </View>
          <View style={s.countPill}><Text style={s.countText}>{visibleSwaps.length}</Text></View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 46 }} />
        ) : visibleSwaps.length === 0 ? (
          <EmptyBox title={emptyCopy(tab).title} subtitle={emptyCopy(tab).subtitle} />
        ) : (
          visibleSwaps.map((item) => {
            const receiver = isReceiver(item, employeeId);
            const pending = item.status === 'pending_b';
            const canRespond = pending && receiver;
            const leftName = receiver ? (item.fromUserName || item.fromUserId) : 'You';
            const rightName = receiver ? 'You' : (item.toUserName || item.toUserId);
            return (
              <PremiumCard key={item.id} style={focusSwapId === item.id ? { ...s.swapCard, ...s.focusedCard } : s.swapCard}>
                <View style={s.cardTopRow}>
                  <View style={s.cardIcon}>
                    <Ionicons name="swap-horizontal" size={18} color={colors.purple} />
                  </View>
                  <View style={s.cardIdentity}>
                    <Text numberOfLines={1} style={s.cardTitle}>{receiver ? `From ${item.fromUserName || item.fromUserId}` : `To ${item.toUserName || item.toUserId}`}</Text>
                    <Text numberOfLines={1} style={s.cardMeta}>{formatDateTime(item.updatedAt || item.createdAt)}</Text>
                  </View>
                  <View style={s.statusWrap}>
                    <StatusBadge status={displayStatus(item.status, receiver)} highContrast />
                  </View>
                </View>

                <SwapExchangeCanvas
                  leftEyebrow={receiver ? 'THEIR SHIFT' : 'MY SHIFT'}
                  leftName={leftName}
                  leftShift={item.yourShiftType}
                  leftDate={item.yourShiftDate}
                  rightEyebrow={receiver ? 'MY SHIFT' : 'THEIR SHIFT'}
                  rightName={rightName}
                  rightShift={item.colleagueShiftType}
                  rightDate={item.colleagueShiftDate}
                />

                {!!item.note && (
                  <View style={s.noteRow}>
                    <Ionicons name="create-outline" size={15} color={colors.mutedText} />
                    <Text style={s.noteText}>{item.note}</Text>
                  </View>
                )}

                <TimelineLog timeline={item.timeline || []} />

                {canRespond ? (
                  <View style={s.actions}>
                    <TouchableOpacity style={[s.primaryBtn, s.acceptBtn]} onPress={() => acceptSwap(item)} activeOpacity={0.86}>
                      <Ionicons name="checkmark" size={17} color="#fff" />
                      <Text style={s.primaryText}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.primaryBtn, s.rejectBtn]} onPress={() => rejectSwap(item)} activeOpacity={0.86}>
                      <Ionicons name="close" size={17} color="#fff" />
                      <Text style={s.primaryText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </PremiumCard>
            );
          })
        )}

        <DutySyncAdBanner placement="swapInbox" />
      </ScrollView>
    </SafeAreaView>
  );
}

function SwapInboxHero({ actionCount, waitingCount, doneCount, onBack, onNew }: { actionCount: number; waitingCount: number; doneCount: number; onBack: () => void; onNew: () => void }) {
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.hero}
    >
      <View style={s.heroOrbLarge} />
      <View style={s.heroOrbSmall} />
      <View style={s.heroTopRow}>
        <TouchableOpacity style={s.heroIconBtn} onPress={onBack} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back" activeOpacity={0.86}>
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroTitleWrap}>
          <Text style={s.heroKicker}>SHIFT EXCHANGE</Text>
          <Text style={s.heroTitle}>Swap Inbox</Text>
          <Text style={s.heroSubtitle}>{actionCount > 0 ? `${actionCount} request${actionCount === 1 ? '' : 's'} need your response` : 'Sent and received shift swaps'}</Text>
        </View>
        <TouchableOpacity style={s.heroNewBtn} onPress={onNew} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="New shift swap" activeOpacity={0.86}>
          <Ionicons name="add" size={21} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={s.heroArt} pointerEvents="none">
        <View style={[s.heroShiftCard, s.heroShiftCardLeft]}>
          <View style={s.heroShiftDot}><Ionicons name="sunny-outline" size={14} color={colors.amber} /></View>
          <View style={s.heroShiftLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View>
        </View>
        <View style={s.heroSwapNode}><Ionicons name="swap-horizontal" size={18} color={colors.purple} /></View>
        <View style={[s.heroShiftCard, s.heroShiftCardRight]}>
          <View style={[s.heroShiftDot, { backgroundColor: colors.purpleSoft }]}><Ionicons name="moon-outline" size={14} color={colors.purple} /></View>
          <View style={s.heroShiftLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View>
        </View>
      </View>

      <View style={s.heroMetrics}>
        <HeroMetric label="Needs Action" value={actionCount} tone="coral" />
        <HeroMetric label="Waiting" value={waitingCount} tone="purple" />
        <HeroMetric label="Closed" value={doneCount} tone="sage" />
      </View>
    </LinearGradient>
  );
}

function HeroMetric({ label, value, tone }: { label: string; value: number; tone: 'coral' | 'purple' | 'sage' }) {
  const fg = tone === 'coral' ? '#FF9C8F' : tone === 'purple' ? '#C7BCFF' : '#A7E2C8';
  return (
    <View style={s.heroMetric}>
      <Text style={[s.heroMetricValue, { color: fg }]}>{value}</Text>
      <Text numberOfLines={1} style={s.heroMetricLabel}>{label}</Text>
    </View>
  );
}

function TabChip({ label, count = 0, active, onPress }: { label: string; count?: number; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.tab, active && s.tabActive]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} activeOpacity={0.86}>
      <Text numberOfLines={1} style={[s.tabText, active && s.tabTextActive]}>{label}</Text>
      {count > 0 && <View style={[s.tabCount, active && s.tabCountActive]}><Text style={[s.tabCountText, active && s.tabCountTextActive]}>{count}</Text></View>}
    </TouchableOpacity>
  );
}

function SwapExchangeCanvas({ leftEyebrow, leftName, leftShift, leftDate, rightEyebrow, rightName, rightShift, rightDate }: any) {
  return (
    <View style={s.exchangeCanvas}>
      <ShiftSide eyebrow={leftEyebrow} name={leftName} shift={leftShift} date={leftDate} tone="purple" />
      <View style={s.exchangeNode}>
        <View style={s.exchangeNodeLine} />
        <View style={s.exchangeNodeCircle}><Ionicons name="swap-horizontal" size={16} color={colors.navy} /></View>
        <View style={s.exchangeNodeLine} />
      </View>
      <ShiftSide eyebrow={rightEyebrow} name={rightName} shift={rightShift} date={rightDate} tone="sage" />
    </View>
  );
}

function ShiftSide({ eyebrow, name, shift, date, tone }: any) {
  const accent = tone === 'purple' ? colors.purple : requestExperienceColors.sageText;
  const soft = tone === 'purple' ? colors.purpleSoft : colors.sageSoft;
  return (
    <View style={s.shiftSide}>
      <View style={s.shiftSideTop}>
        <Text style={s.shiftEyebrow}>{eyebrow}</Text>
        <View style={[s.shiftDot, { backgroundColor: soft }]}>
          <Ionicons name={String(shift).toLowerCase().includes('night') ? 'moon-outline' : 'sunny-outline'} size={13} color={accent} />
        </View>
      </View>
      <Text numberOfLines={1} style={s.shiftName}>{name}</Text>
      <Text numberOfLines={1} style={[s.shiftType, { color: accent }]}>{shift || 'Shift'}</Text>
      <Text numberOfLines={1} style={s.shiftDate}>{formatHumanDate(date, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
    </View>
  );
}

function TimelineLog({ timeline }: { timeline: any[] }) {
  if (!timeline.length) return null;
  return (
    <View style={s.timelineBox}>
      <View style={s.timelineHeaderRow}>
        <Text style={s.timelineHeader}>Journey</Text>
        <Text style={s.timelineCount}>{timeline.length}</Text>
      </View>
      {timeline.map((event, index) => (
        <View key={`${event.step || event.label}_${index}`} style={s.timelineRow}>
          <View style={[s.timelineDot, index === timeline.length - 1 && s.timelineDotCurrent]} />
          <View style={s.timelineCopy}>
            <Text style={s.timelineTitle}>{event.label || event.step || 'Updated'}</Text>
            <Text style={s.timelineMeta}>{formatDateTime(event.at)}{event.by ? `  •  ${event.by}` : ''}</Text>
            {!!event.note && <Text style={s.timelineNote}>{swapTimelineNoteLabel(event.note)}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  scrollContent: { paddingTop: 10 },
  hero: { minHeight: 286, borderRadius: 30, padding: 16, overflow: 'hidden', marginBottom: 14, ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: 'rgba(255,255,255,0.055)', right: -60, top: -70 },
  heroOrbSmall: { position: 'absolute', width: 92, height: 92, borderRadius: 46, backgroundColor: 'rgba(255,111,97,0.14)', left: -20, bottom: 26 },
  heroTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, zIndex: 3 },
  heroIconBtn: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroNewBtn: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  heroTitleWrap: { flex: 1, minWidth: 0 },
  heroKicker: { color: '#FF9C8F', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  heroTitle: { color: '#fff', fontSize: 28, lineHeight: 32, fontWeight: '900', letterSpacing: -0.75, marginTop: 2 },
  heroSubtitle: { color: 'rgba(255,255,255,0.84)', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  heroArt: { height: 92, marginTop: 15, justifyContent: 'center' },
  heroShiftCard: { position: 'absolute', width: 126, height: 64, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.96)', padding: 10, flexDirection: 'row', gap: 9, alignItems: 'center' },
  heroShiftCardLeft: { left: 5, top: 8, transform: [{ rotate: '-4deg' }] },
  heroShiftCardRight: { right: 5, top: 18, transform: [{ rotate: '4deg' }] },
  heroShiftDot: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.amberSoft, alignItems: 'center', justifyContent: 'center' },
  heroShiftLines: { flex: 1, gap: 6 },
  heroLineWide: { height: 7, width: '82%', borderRadius: 99, backgroundColor: 'rgba(16,33,61,0.14)' },
  heroLineShort: { height: 6, width: '55%', borderRadius: 99, backgroundColor: 'rgba(16,33,61,0.08)' },
  heroSwapNode: { position: 'absolute', left: '50%', top: 28, marginLeft: -19, width: 38, height: 38, borderRadius: 15, backgroundColor: '#fff', borderWidth: 3, borderColor: colors.cream, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  heroMetrics: { flexDirection: 'row', gap: 8, marginTop: 3 },
  heroMetric: { flex: 1, minHeight: 50, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', paddingHorizontal: 10, paddingVertical: 7 },
  heroMetricValue: { fontSize: 16, lineHeight: 18, fontWeight: '900' },
  heroMetricLabel: { color: 'rgba(255,255,255,0.86)', fontSize: 11.5, fontWeight: '800', marginTop: 2 },
  workspaceCard: { backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 5, marginBottom: 18, ...shadow.soft },
  tabRail: { flexDirection: 'row', gap: 4 },
  tab: { flex: 1, minHeight: 44, borderRadius: 16, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  tabActive: { backgroundColor: colors.navy },
  tabText: { color: requestExperienceColors.mutedText, fontSize: 13, fontWeight: '900' },
  tabTextActive: { color: '#fff' },
  tabCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },
  tabCountActive: { backgroundColor: 'rgba(255,255,255,0.15)' },
  tabCountText: { color: colors.text, fontSize: 11.5, fontWeight: '900' },
  tabCountTextActive: { color: '#fff' },
  streamHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10, paddingHorizontal: 2 },
  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  streamTitle: { color: colors.text, fontSize: 21, lineHeight: 25, fontWeight: '900', letterSpacing: -0.45, marginTop: 2 },
  countPill: { minWidth: 34, height: 30, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  countText: { color: requestExperienceColors.coralText, fontSize: 13, fontWeight: '900' },
  swapCard: { padding: 15, borderRadius: 22 },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  cardIdentity: { flex: 1, minWidth: 0, paddingTop: 1 },
  cardTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900' },
  cardMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  statusWrap: { maxWidth: '44%', alignItems: 'flex-end' },
  exchangeCanvas: { flexDirection: 'row', alignItems: 'stretch', marginTop: 13, backgroundColor: colors.cream, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 8 },
  shiftSide: { flex: 1, minWidth: 0, backgroundColor: '#fff', borderRadius: 15, padding: 10 },
  shiftSideTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  shiftEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.35 },
  shiftDot: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  shiftName: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 8 },
  shiftType: { fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 4 },
  shiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },
  exchangeNode: { width: 34, alignItems: 'center', justifyContent: 'center' },
  exchangeNodeLine: { width: 12, height: 1, backgroundColor: 'rgba(16,33,61,0.12)' },
  exchangeNodeCircle: { width: 30, height: 30, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', marginVertical: 4 },
  noteRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 11, paddingHorizontal: 3 },
  noteText: { flex: 1, color: requestExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  timelineBox: { marginTop: 11, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingTop: 10 },
  timelineHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  timelineHeader: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  timelineCount: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900' },
  timelineRow: { flexDirection: 'row', gap: 9, paddingVertical: 5 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.sage, marginTop: 5 },
  timelineDotCurrent: { backgroundColor: colors.coral },
  timelineCopy: { flex: 1, minWidth: 0 },
  timelineTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  timelineMeta: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 16, fontWeight: '800', marginTop: 2 },
  timelineNote: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 9, marginTop: 12 },
  primaryBtn: { flex: 1, minHeight: 44, borderRadius: 15, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  acceptBtn: { backgroundColor: colors.sage },
  rejectBtn: { backgroundColor: colors.red },
  primaryText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
});
