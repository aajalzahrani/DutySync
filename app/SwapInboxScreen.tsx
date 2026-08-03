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
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { makeTimelineEvent } from './requestTimeline';
import { getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import DutySyncAdBanner from './DutySyncAdBanner';
import { buildClientNotificationDocument } from './notifications/notificationDocument';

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
  return status || 'Pending';
}

function isReceiver(item: SwapRow, employeeId: string) {
  return String(item.toUserId || '').trim() === employeeId;
}

function isDoneStatus(status: string) {
  return status === 'approved' || status === 'rejected' || status === 'cancelled' || status === 'rejected_by_b' || status === 'rejected_by_supervisor';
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

async function addNotification(userId: string, data: any) {
  if (!userId) return;
  await addDoc(collection(db, 'notifications'), buildClientNotificationDocument({
    recipientEmployeeId: userId,
    type: 'swap',
    title: String(data?.title || 'Swap Update'),
    body: String(data?.message || data?.body || ''),
    status: String(data?.status || ''),
    swapId: String(data?.swapId || data?.requestId || data?.relatedId || data?.targetId || ''),
    createdAt: serverTimestamp(),
    extra: data,
  }));
}

function todayIso() {
  return toIsoDate(new Date());
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(date: string, days: number) {
  const value = new Date(`${date}T00:00:00`);
  value.setDate(value.getDate() + days);
  return toIsoDate(value);
}

function isWeekendOrSunday(date: string) {
  const day = new Date(`${date}T00:00:00`).getDay();
  return day === 5 || day === 6 || day === 0;
}

function isOnCallEligibleSwap(item: SwapRow) {
  const today = todayIso();
  const tomorrow = addDaysIso(today, 1);
  const swapDates = [item.yourShiftDate, item.colleagueShiftDate].filter(Boolean);
  if (swapDates.some((date) => date === today || date === tomorrow)) return true;

  const todayDay = new Date(`${today}T00:00:00`).getDay();
  if (![5, 6].includes(todayDay)) return false;

  const weekendDates = [today];
  if (todayDay === 5) weekendDates.push(addDaysIso(today, 1), addDaysIso(today, 2));
  if (todayDay === 6) weekendDates.push(addDaysIso(today, 1));

  return swapDates.some((date) => weekendDates.includes(date) && isWeekendOrSunday(date));
}

function normalizeName(value: any) {
  return String(value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameTokens(value: any) {
  return normalizeName(value).split(' ').map((x) => x.trim()).filter((x) => x.length >= 2);
}

function compactName(value: any) {
  return nameTokens(value).join('');
}

function employeeId(value: any) {
  return String(value || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
}

function fuzzyOnCallMatchesEmployee(onCallName: string, employee: any) {
  const onCallId = employeeId(onCallName);
  const currentId = employeeId(employee?.employeeId || employee?.id);
  if (onCallId && currentId && onCallId === currentId) return true;

  const employeeName = employee?.fullName || employee?.name || employee?.employeeName || employee?.displayName || '';
  const onCallTokens = nameTokens(onCallName);
  const employeeTokens = nameTokens(employeeName);
  if (!onCallTokens.length || !employeeTokens.length) return false;

  const onCallCompact = compactName(onCallName);
  const employeeCompact = compactName(employeeName);
  if (onCallCompact.length >= 5 && employeeCompact.includes(onCallCompact)) return true;
  if (employeeCompact.length >= 5 && onCallCompact.includes(employeeCompact)) return true;

  const matched = onCallTokens.filter((token) =>
    employeeTokens.some((candidate) => candidate === token || candidate.startsWith(token) || token.startsWith(candidate))
  );

  return matched.length >= Math.min(2, onCallTokens.length);
}

async function loadTodayOnCallEmployee() {
  const onCallSnap = await getDoc(doc(db, 'onCallDaily', todayIso()));
  const onCallName = onCallSnap.exists() ? String((onCallSnap.data() as any)?.onCallName || '') : '';
  if (!onCallName) return null;

  const employeesSnap = await getDocs(query(collection(db, 'employees'), limit(500)));
  const matched = employeesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .find((employee: any) => fuzzyOnCallMatchesEmployee(onCallName, employee));

  return matched ? { ...matched, onCallName } : null;
}

async function loadOperationRecipients() {
  const recipients = new Map<string, any>();
  const roles = ['operation', 'owner'];

  for (const role of roles) {
    const snap = await getDocs(query(collection(db, 'employees'), where('role', '==', role), limit(30)));
    snap.docs.forEach((d) => {
      const employee: any = { id: d.id, ...d.data() };
      const key = String(employee.employeeId || employee.id || '').trim();
      if (key) recipients.set(key, employee);
    });
  }

  return Array.from(recipients.values());
}

export default function ShiftSwapInboxScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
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
      Alert.alert('Sent to Operation', 'The swap is now pending Operation approval.');
      await loadSwaps(true);
      return;
    }
    Alert.alert('Accept swap?', 'This will send the swap request to Operation for final approval.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Accept',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'swaps', item.id), {
              status: 'pending_supervisor',
              employeeBResponse: 'Accepted',
              respondedByBAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              timeline: arrayUnion(makeTimelineEvent('employee_accepted', 'Employee Accepted', user?.fullName || user?.employeeId || item.toUserName || '')),
            });

            const operations = await loadOperationRecipients();
            const onCallEmployee = isOnCallEligibleSwap(item) ? await loadTodayOnCallEmployee().catch(() => null) : null;
            await Promise.all(
              [
                ...operations.map((op: any) => ({ employee: op, onCall: false })),
                ...(onCallEmployee ? [{ employee: onCallEmployee, onCall: true }] : []),
              ].map(({ employee, onCall }: any) => addNotification(String(employee.employeeId || employee.id || ''), {
                title: 'Swap Pending Operation Approval',
                message: onCall
                  ? `${item.fromUserName} and ${item.toUserName || user?.fullName || 'Employee B'} accepted a swap request eligible for On-call approval.`
                  : `${item.fromUserName} and ${item.toUserName || user?.fullName || 'Employee B'} accepted a swap request.`,
                relatedId: item.id,
                requestId: item.id,
                swapId: item.id,
                targetId: item.id,
                status: 'pending_supervisor',
              }))
            );

            Alert.alert('Sent to Operation', 'The swap is now pending Operation approval.');
            loadSwaps(true);
          } catch (error) {
            console.log('Accept swap error:', error);
            Alert.alert('Error', 'Could not accept the swap request.');
          }
        },
      },
    ]);
  }

  async function rejectSwap(item: SwapRow) {
    if (isDemoUser(user)) {
      dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: 'reject' });
      Alert.alert('Rejected', 'The request status was updated. The requester can track it from Shift Swap Inbox.');
      await loadSwaps(true);
      return;
    }
    Alert.alert('Reject swap?', '', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'swaps', item.id), {
              status: 'rejected_by_b',
              employeeBResponse: 'Rejected',
              respondedByBAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              timeline: arrayUnion(makeTimelineEvent('employee_rejected', 'Employee Rejected', user?.fullName || user?.employeeId || item.toUserName || '')),
            });

            Alert.alert('Rejected', 'The request status was updated. The requester can track it from Shift Swap Inbox.');
            loadSwaps(true);
          } catch (error) {
            console.log('Reject swap error:', error);
            Alert.alert('Error', 'Could not reject the swap request.');
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadSwaps(true)} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Shift Swap Inbox</Text>
            <Text style={s.sub}>Track sent swaps and respond to requests</Text>
          </View>
          <TouchableOpacity style={s.newBtn} onPress={() => navigation.navigate('SwapRequest', { user })} activeOpacity={0.85}>
            <Ionicons name="add" size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chipsContent}>
          <TabChip label="All" count={tabCounts.all} active={tab === 'all'} onPress={() => setTab('all')} />
          <TabChip label="With you" count={tabCounts.action} active={tab === 'action'} onPress={() => setTab('action')} />
          <TabChip label="Waiting" count={tabCounts.waiting} active={tab === 'waiting'} onPress={() => setTab('waiting')} />
          <TabChip label="Done" count={tabCounts.done} active={tab === 'done'} onPress={() => setTab('done')} />
        </ScrollView>

        <View style={s.centerSummary}>
          <CenterMetric label="Needs action" value={tabCounts.action} tone="coral" />
          <CenterMetric label="Waiting" value={tabCounts.waiting} tone="purple" />
          <CenterMetric label="Closed" value={tabCounts.done} tone="sage" />
        </View>

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : visibleSwaps.length === 0 ? (
          <EmptyBox title={emptyCopy(tab).title} subtitle={emptyCopy(tab).subtitle} />
        ) : (
          visibleSwaps.map((item) => {
            const isReceiver = String(item.toUserId || '').trim() === employeeId;
            const pending = item.status === 'pending_b';
            const canRespond = pending && isReceiver;
            return (
              <PremiumCard key={item.id} style={focusSwapId === item.id ? s.focusedCard : undefined}>
                <View style={s.cardHead}>
                  <View style={s.iconBox}>
                    <Ionicons name="swap-horizontal-outline" size={22} color={colors.purple} />
                  </View>
                  <View style={s.cardHeadContent}>
                    <View style={s.cardCopy}>
                      <Text style={s.cardTitle} numberOfLines={2} ellipsizeMode="tail">Swap Request</Text>
                      <Text style={s.cardSub} numberOfLines={2} ellipsizeMode="tail">
                        {isReceiver ? `Requested by ${item.fromUserName || item.fromUserId}` : `Sent to ${item.toUserName || item.toUserId}`}
                      </Text>
                    </View>
                    <View style={s.cardStatus}>
                      <StatusBadge status={displayStatus(item.status, isReceiver)} />
                    </View>
                  </View>
                </View>

                <View style={s.detailBox}>
                  <Text style={s.detailTitle}>Requester Shift</Text>
                  <Text style={s.detailText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate)} </Text>
                  <Text style={[s.detailTitle, { marginTop: 10 }]}>Your Shift</Text>
                  <Text style={s.detailText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate)}</Text>
                </View>

                {!!item.note && <Text style={s.note}>Note: {item.note}</Text>}
                <TimelineLog timeline={item.timeline || []} />

                {canRespond ? (
                  <View style={s.actions}>
                    <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.sage }]} onPress={() => acceptSwap(item)}>
                      <Text style={s.primaryText}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.red }]} onPress={() => rejectSwap(item)}>
                      <Text style={s.primaryText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={s.infoPill}>
                    <Text style={s.infoText}>{displayStatus(item.status, isReceiver)}</Text>
                  </View>
                )}
              </PremiumCard>
            );
          })
        )}

        <DutySyncAdBanner placement="swapInbox" />
      </ScrollView>
    </SafeAreaView>
  );
}

function TabChip({ label, count = 0, active, onPress }: { label: string; count?: number; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.85}>
      <Text numberOfLines={1} style={[s.chipText, active && s.chipTextActive]}>{label}{count ? ` ${count}` : ''}</Text>
    </TouchableOpacity>
  );
}

function CenterMetric({ label, value, tone }: { label: string; value: number; tone: 'coral' | 'purple' | 'sage' }) {
  const bg = tone === 'coral' ? colors.coralSoft : tone === 'purple' ? colors.purpleSoft : colors.sageSoft;
  const fg = tone === 'coral' ? colors.coral : tone === 'purple' ? colors.purple : colors.sage;
  return (
    <View style={s.metricBox}>
      <Text style={[s.metricValue, { color: fg }]}>{value}</Text>
      <Text style={s.metricLabel}>{label}</Text>
      <View style={[s.metricLine, { backgroundColor: bg }]} />
    </View>
  );
}

function TimelineLog({ timeline }: { timeline: any[] }) {
  if (!timeline.length) return null;
  return (
    <View style={s.timelineBox}>
      <Text style={s.timelineHeader}>Timeline</Text>
      {timeline.map((event, index) => (
        <View key={`${event.step || event.label}_${index}`} style={s.timelineRow}>
          <Text style={s.timelineTitle}>{event.label || event.step || 'Updated'}</Text>
          <Text style={s.timelineMeta}>{formatDateTime(event.at)}{event.by ? `  By ${event.by}` : ''}</Text>
          {!!event.note && <Text style={s.timelineNote}>{event.note}</Text>}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  newBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  chipsScroll: { marginBottom: 14, marginHorizontal: -18 },
  chipsContent: { paddingHorizontal: 18, gap: 9, paddingRight: 30 },
  centerSummary: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  metricBox: { flex: 1, minHeight: 82, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, overflow: 'hidden', ...shadow.soft },
  metricValue: { fontSize: 24, fontWeight: '900' },
  metricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 3 },
  metricLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 5 },
  chip: { minWidth: 40, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', ...shadow.soft },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  cardHeadContent: { flex: 1, minWidth: 0, gap: 10 },
  cardCopy: { minWidth: 0 },
  cardStatus: { alignSelf: 'flex-start', maxWidth: '100%' },
  iconBox: { width: 46, height: 46, borderRadius: 18, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900', flexShrink: 1 },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3, lineHeight: 17, flexShrink: 1 },
  detailBox: { backgroundColor: 'rgba(16,33,61,0.035)', borderRadius: 18, padding: 14, marginTop: 14 },
  detailTitle: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  detailText: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  note: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 12 },
  timelineBox: { marginTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.08)', paddingTop: 12, gap: 8 },
  timelineHeader: { color: colors.text, fontSize: 13, fontWeight: '900' },
  timelineRow: { backgroundColor: colors.cream2, borderRadius: 14, padding: 10 },
  timelineTitle: { color: colors.text, fontSize: 12, fontWeight: '900' },
  timelineMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  timelineNote: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 3, lineHeight: 15 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: { flex: 1, borderRadius: 16, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  infoPill: { marginTop: 14, borderRadius: 16, paddingVertical: 12, alignItems: 'center', backgroundColor: colors.cream2 },
  infoText: { color: colors.text, fontSize: 13, fontWeight: '900' },
});
