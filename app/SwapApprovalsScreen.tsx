import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { useAppSession } from './session/AppSessionContext';
import {
  finalizeSwapDecision,
  getSwapAutoApprovalSettings,
  setSwapAutoApprovalEnabled,
  type SwapAutoApprovalSettings,
} from './swapDecisionService';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';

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
  createdAt?: any;
  updatedAt?: any;
  timeline?: any[];
  autoApproved?: boolean;
  decisionBy?: string;
  decisionByRole?: string;
  derivedScheduleSyncStatus?: string;
  orienteeReviewCount?: number;
};

type CachedSwapApprovals = {
  swaps: SwapRow[];
  history: SwapRow[];
  approvalMode: 'operation' | 'on_call' | 'none';
  onCallLabel: string;
};

const swapApprovalsCache = new Map<string, CachedSwapApprovals>();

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
    status: String(raw?.status || 'pending_supervisor'),
    createdAt: raw?.createdAt || null,
    updatedAt: raw?.updatedAt || null,
    timeline: Array.isArray(raw?.timeline) ? raw.timeline : [],
    autoApproved: raw?.autoApproved === true,
    decisionBy: String(raw?.decisionBy || raw?.operationDecisionBy || ''),
    decisionByRole: String(raw?.decisionByRole || ''),
    derivedScheduleSyncStatus: String(raw?.derivedScheduleSyncStatus || ''),
    orienteeReviewCount: Number(raw?.orienteeReviewCount || 0),
  };
}

function sortableTime(item: SwapRow) {
  const value = item.updatedAt || item.createdAt;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

export default function SwapApprovalsScreen({ navigation, route }: any) {
  const { verificationStatus } = useAppSession();
  const user = route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const focusSwapId = route?.params?.swapId || route?.params?.relatedId || '';
  const role = normalizeRole(user?.role);
  const isOwner = role === 'owner';
  const cacheKey = `${String(user?.authUid || user?.employeeDocumentId || user?.employeeId || user?.id || 'anonymous')}:${role}`;
  const cached = swapApprovalsCache.get(cacheKey) || null;
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [swaps, setSwaps] = useState<SwapRow[]>(cached?.swaps || []);
  const [history, setHistory] = useState<SwapRow[]>(cached?.history || []);
  const [approvalMode, setApprovalMode] = useState<'operation' | 'on_call' | 'none'>(cached?.approvalMode || 'none');
  const [onCallLabel, setOnCallLabel] = useState(cached?.onCallLabel || '');
  const [loadError, setLoadError] = useState('');
  const [autoApprovalSettings, setAutoApprovalSettings] = useState<SwapAutoApprovalSettings | null>(null);
  const [autoApprovalLoading, setAutoApprovalLoading] = useState(isOwner);
  const [autoApprovalSaving, setAutoApprovalSaving] = useState(false);
  const [autoApprovalError, setAutoApprovalError] = useState('');
  const mountedRef = useRef(true);
  const requestSequenceRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    void loadSwaps();
    if (isOwner && !isDemoUser(user)) void loadAutoApprovalSettings();
    return () => {
      mountedRef.current = false;
      requestSequenceRef.current += 1;
    };
  }, []);

  async function loadSwaps(isRefresh = false) {
    if (inFlightRef.current) return inFlightRef.current;
    const requestSequence = ++requestSequenceRef.current;
    const performance = startPerformancePhase('swap-approvals', isRefresh ? 'refresh' : 'initial-load');
    const promise = (async () => {
    try {
      if (isRefresh) setRefreshing(true);
      else if (!swaps.length) setLoading(true);
      setLoadError('');
      if (isDemoUser(user)) {
        const demoSwaps = getDemoSwaps().map((item) => normalizeSwap(item.id, item));
        const list = demoSwaps.filter((item) => item.status === 'pending_supervisor');
        const recent = demoSwaps.filter((item) => item.status !== 'pending_supervisor' && item.status !== 'pending_b');
        setApprovalMode('on_call');
        setOnCallLabel('Demo Line Manager');
        setSwaps(list);
        setHistory(recent);
        performance.success({ rows: list.length, historyRows: recent.length, source: 'demo' });
        return;
      }
      const operationMode = role === 'owner' || role === 'operation';
      const historyStatuses = ['approved', 'rejected_by_supervisor', 'rejected_by_b', 'closed_shift_started'];
      const [snap, historySnap, onCallCheck] = await Promise.all([
        getDocs(query(collection(db, 'swaps'), where('status', '==', 'pending_supervisor'), limit(50))),
        operationMode
          ? getDocs(query(collection(db, 'swaps'), orderBy('updatedAt', 'desc'), limit(100)))
          : Promise.resolve(null),
        operationMode ? Promise.resolve({ allowed: false, label: '' }) : isCurrentOnCallUser(user),
      ]);
      if (!mountedRef.current || requestSequence !== requestSequenceRef.current) return;
      const rawList = snap.docs.map((d) => normalizeSwap(d.id, d.data())).sort((a, b) => sortableTime(b) - sortableTime(a));
      const list = operationMode
        ? rawList
        : onCallCheck.allowed
          ? rawList.filter((item) => isOnCallEligibleSwap(item))
          : [];

      const recent = historySnap
        ? historySnap.docs
          .map((d) => normalizeSwap(d.id, d.data()))
          .filter((item) => historyStatuses.includes(item.status))
          .sort((a, b) => sortableTime(b) - sortableTime(a))
          .slice(0, 50)
        : [];
      const nextApprovalMode = operationMode ? 'operation' : onCallCheck.allowed ? 'on_call' : 'none';
      const nextOnCallLabel = onCallCheck.label || '';
      setApprovalMode(nextApprovalMode);
      setOnCallLabel(nextOnCallLabel);
      if (focusSwapId) {
        list.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
        recent.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
      }
      swapApprovalsCache.set(cacheKey, { swaps: list, history: recent, approvalMode: nextApprovalMode, onCallLabel: nextOnCallLabel });
      setSwaps(list);
      setHistory(recent);
      performance.success({ rows: list.length, historyRows: recent.length, mode: nextApprovalMode });
    } catch (error) {
      performance.failure(error);
      console.log('Swap approvals load error:', error);
      if (mountedRef.current && requestSequence === requestSequenceRef.current) {
        setLoadError(dataLoadErrorMessage(error, 'Swap approvals are temporarily unavailable.'));
      }
    } finally {
      if (mountedRef.current && requestSequence === requestSequenceRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    })();
    inFlightRef.current = promise;
    try {
      await promise;
    } finally {
      if (inFlightRef.current === promise) inFlightRef.current = null;
    }
  }

  async function loadAutoApprovalSettings() {
    if (!isOwner || isDemoUser(user)) return;
    try {
      setAutoApprovalLoading(true);
      setAutoApprovalError('');
      const settings = await getSwapAutoApprovalSettings();
      if (mountedRef.current) setAutoApprovalSettings(settings);
    } catch (error: any) {
      console.log('Swap Auto Approval settings load error:', error);
      if (mountedRef.current) setAutoApprovalError(error?.message || 'Could not load Auto Approval settings.');
    } finally {
      if (mountedRef.current) setAutoApprovalLoading(false);
    }
  }

  function requestAutoApprovalChange(enabled: boolean) {
    const title = enabled ? 'Turn on Auto Approval?' : 'Turn off Auto Approval?';
    const message = enabled
      ? 'Eligible Smart Swaps will be approved automatically until 12 hours before the earliest shift.'
      : 'Accepted swaps will be sent to Operation for manual approval.';
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: enabled ? 'Turn On' : 'Turn Off',
        style: enabled ? 'default' : 'destructive',
        onPress: async () => {
          try {
            setAutoApprovalSaving(true);
            setAutoApprovalError('');
            const settings = await setSwapAutoApprovalEnabled(enabled, verificationStatus);
            if (mountedRef.current) setAutoApprovalSettings(settings);
          } catch (error: any) {
            console.log('Swap Auto Approval settings update error:', error);
            Alert.alert('Error', error?.message || 'Could not update Auto Approval.');
          } finally {
            if (mountedRef.current) setAutoApprovalSaving(false);
          }
        },
      },
    ]);
  }

  async function decide(item: SwapRow, decision: 'approved' | 'rejected_by_supervisor') {
    const approved = decision === 'approved';
    const byOnCall = approvalMode === 'on_call';
    Alert.alert(approved ? 'Approve swap?' : 'Reject swap?', approved ? 'Both employees will be notified.' : `Both employees will be notified that ${byOnCall ? 'On-call' : 'Operation'} rejected the swap.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: approved ? 'Approve' : 'Reject',
        style: approved ? 'default' : 'destructive',
        onPress: async () => {
          try {
            if (isDemoUser(user)) {
              dispatchDemoAction({
                type: 'advance_swap',
                swapId: item.id,
                decision: approved ? 'approve' : 'reject',
              });
              Alert.alert(approved ? 'Approved' : 'Rejected', 'The request status was updated. Both employees can track it from Shift Swap Inbox.');
              await loadSwaps(true);
              return;
            }
            const result = await finalizeSwapDecision(item.id, decision, verificationStatus);
            if ((result as any)?.swap?.status === 'closed_shift_started') {
              Alert.alert('Swap closed', 'The earliest shift has started, so this swap was closed automatically.');
            } else {
              Alert.alert(approved ? 'Approved' : 'Rejected', 'The request status was updated. Both employees can track it from Shift Swap Inbox.');
            }
            loadSwaps(true);
          } catch (error: any) {
            console.log('Swap decision error:', error);
            Alert.alert('Error', error?.message || 'Could not update the swap request.');
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void loadSwaps(true); if (isOwner && !isDemoUser(user)) void loadAutoApprovalSettings(); }} />}
        showsVerticalScrollIndicator={false}
      >
        {!isPortalPresentation && <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Swap Approvals</Text>
            <Text style={s.sub}>{approvalMode === 'on_call' ? `On-call: ${onCallLabel || 'Today'}` : approvalMode === 'operation' ? 'Operation review' : 'No approval access for today'}</Text>
          </View>
        </View>}

        {isOwner && !isDemoUser(user) && (
          <PremiumCard style={s.autoApprovalCard}>
            <View style={s.autoApprovalRow}>
              <View style={s.autoApprovalIcon}>
                <Ionicons name="flash-outline" size={22} color={colors.coral} />
              </View>
              <View style={s.autoApprovalCopy}>
                <Text style={s.autoApprovalTitle}>Swap Auto Approval</Text>
                <Text style={s.autoApprovalStatus}>
                  {autoApprovalSettings?.autoApprovalEnabled ? 'ON' : 'OFF'}
                </Text>
              </View>
              {autoApprovalLoading || autoApprovalSaving ? (
                <ActivityIndicator color={colors.coral} />
              ) : (
                <Switch
                  value={autoApprovalSettings?.autoApprovalEnabled === true}
                  onValueChange={requestAutoApprovalChange}
                  disabled={!autoApprovalSettings}
                  accessibilityRole="switch"
                  accessibilityLabel="Swap Auto Approval"
                />
              )}
            </View>
            <Text style={s.autoApprovalRule}>
              Smart Swaps only. Auto approval stops 12 hours before the earliest shift. Same-date swaps are blocked, and any open request closes automatically when the earliest shift starts.
            </Text>
            {!!autoApprovalSettings?.updatedByName && (
              <Text style={s.autoApprovalMeta}>Last changed by {autoApprovalSettings.updatedByName}</Text>
            )}
            {!!autoApprovalError && (
              <TouchableOpacity onPress={() => loadAutoApprovalSettings()} accessibilityRole="button">
                <Text style={s.autoApprovalError}>{autoApprovalError} Tap to retry.</Text>
              </TouchableOpacity>
            )}
          </PremiumCard>
        )}

        {!!loadError && <Text style={s.loadError}>{loadError}</Text>}

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : swaps.length === 0 ? (
          <EmptyBox title="No pending swap approvals" subtitle={approvalMode === 'on_call' ? 'Only accepted swaps for today, tomorrow, or weekend/Sunday coverage appear here.' : 'Accepted swaps will appear here for Operation review.'} />
        ) : (
          <>
            <Text style={s.sectionTitle}>Pending approval</Text>
            {swaps.map((item) => (
            <PremiumCard key={item.id} style={focusSwapId === item.id ? s.focusedCard : undefined}>
              <View style={s.cardHead}>
                <View style={s.iconBox}>
                  <Ionicons name="git-compare-outline" size={22} color={colors.coral} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>{item.fromUserName}  {item.toUserName}</Text>
                  
                </View>
                <StatusBadge status={approvalMode === 'on_call' ? 'Pending On-call Approval' : 'Pending Operation Approval'} />
              </View>

              <View style={s.detailBox}>
                <Text style={s.detailTitle}>Employee A Shift</Text>
                <Text style={s.detailText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate)}</Text>
                <Text style={[s.detailTitle, { marginTop: 10 }]}>Employee B Shift</Text>
                <Text style={s.detailText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate)}</Text>
              </View>

              {!!item.note && <Text style={s.note}>Note: {item.note}</Text>}
              <TimelineLog timeline={item.timeline || []} />

              <View style={s.actions}>
                <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.sage }]} onPress={() => decide(item, 'approved')}>
                  <Text style={s.primaryText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.red }]} onPress={() => decide(item, 'rejected_by_supervisor')}>
                  <Text style={s.primaryText}>Reject</Text>
                </TouchableOpacity>
              </View>
            </PremiumCard>
            ))}
          </>
        )}

        {approvalMode === 'operation' && history.length > 0 && (
          <View style={s.historySection}>
            <View style={s.historyHeader}>
              <View>
                <Text style={s.sectionTitle}>Recent swap history</Text>
                <Text style={s.historySubtitle}>Auto approvals, manual decisions, employee rejections, and timed closures.</Text>
              </View>
              <Text style={s.historyCount}>{history.length}</Text>
            </View>
            {history.map((item) => (
              <PremiumCard key={`history_${item.id}`} style={focusSwapId === item.id ? s.focusedCard : undefined}>
                <View style={s.cardHead}>
                  <View style={[s.iconBox, s.historyIconBox]}>
                    <Ionicons name={item.status === 'approved' ? 'checkmark-circle-outline' : item.status === 'closed_shift_started' ? 'time-outline' : 'close-circle-outline'} size={22} color={item.status === 'approved' ? colors.sage : colors.coral} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{item.fromUserName}  {item.toUserName}</Text>
                    <Text style={s.cardSub}>{historyMethodLabel(item)}  {formatDateTime(item.updatedAt || item.createdAt)}</Text>
                  </View>
                  <View style={[s.historyBadge, item.status === 'approved' ? s.historyBadgeApproved : s.historyBadgeClosed]}>
                    <Text style={s.historyBadgeText}>{historyStatusLabel(item.status)}</Text>
                  </View>
                </View>
                <View style={s.historyDetails}>
                  <Text style={s.historyDetailText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate)}</Text>
                  <Ionicons name="swap-horizontal-outline" size={16} color={colors.mutedText} />
                  <Text style={s.historyDetailText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate)}</Text>
                </View>
                {item.status === 'approved' && (
                  <View style={s.historyMetaRow}>
                    <Text style={s.historyMetaText}>Dashboard sync: {item.derivedScheduleSyncStatus === 'completed' ? 'Completed' : 'Not recorded'}</Text>
                    {Number(item.orienteeReviewCount || 0) > 0 && (
                      <Text style={s.historyReviewText}>{item.orienteeReviewCount} orientee review</Text>
                    )}
                  </View>
                )}
              </PremiumCard>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function historyStatusLabel(status: string) {
  if (status === 'approved') return 'Approved';
  if (status === 'rejected_by_supervisor') return 'Rejected by Operation';
  if (status === 'rejected_by_b') return 'Rejected by Employee';
  if (status === 'closed_shift_started') return 'Closed - Shift Started';
  return status || 'Updated';
}

function historyMethodLabel(item: SwapRow) {
  if (item.autoApproved) return 'Auto approved';
  if (item.status === 'approved') return item.decisionBy ? `Approved by ${item.decisionBy}` : 'Manually approved';
  if (item.status === 'rejected_by_supervisor') return item.decisionBy ? `Rejected by ${item.decisionBy}` : 'Rejected by Operation';
  if (item.status === 'rejected_by_b') return 'Rejected by receiving employee';
  if (item.status === 'closed_shift_started') return 'Closed automatically';
  return 'Updated';
}

function normalizeRole(value: any) {
  return String(value || '').toLowerCase().replace(/[\s-]+/g, '_').trim();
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
  return normalizeName(value)
    .split(' ')
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);
}

function compactName(value: any) {
  return nameTokens(value).join('');
}

function employeeId(value: any) {
  return String(value || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
}

function fuzzyOnCallMatchesUser(onCallName: string, user: any) {
  const onCallId = employeeId(onCallName);
  const userId = employeeId(user?.employeeId || user?.id);
  if (onCallId && userId && onCallId === userId) return true;

  const onCallTokens = nameTokens(onCallName);
  const userTokens = nameTokens(user?.fullName || user?.name || user?.employeeName || user?.displayName);
  if (!onCallTokens.length || !userTokens.length) return false;

  const onCallCompact = compactName(onCallName);
  const userCompact = compactName(user?.fullName || user?.name || user?.employeeName || user?.displayName);
  if (onCallCompact.length >= 5 && userCompact.includes(onCallCompact)) return true;
  if (userCompact.length >= 5 && onCallCompact.includes(userCompact)) return true;

  const matched = onCallTokens.filter((token) =>
    userTokens.some((candidate) => candidate === token || candidate.startsWith(token) || token.startsWith(candidate))
  );

  return matched.length >= Math.min(2, onCallTokens.length);
}

async function isCurrentOnCallUser(user: any) {
  try {
    const today = todayIso();
    const snap = await getDoc(doc(db, 'onCallDaily', today));
    const onCallName = snap.exists() ? String((snap.data() as any)?.onCallName || '') : '';
    return {
      allowed: !!onCallName && fuzzyOnCallMatchesUser(onCallName, user),
      label: onCallName,
    };
  } catch (error) {
    console.log('On-call check error:', error);
    return { allowed: false, label: '' };
  }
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
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  autoApprovalCard: { marginBottom: 14 },
  autoApprovalRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  autoApprovalIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  autoApprovalCopy: { flex: 1 },
  autoApprovalTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  autoApprovalStatus: { color: colors.mutedText, fontSize: 12, fontWeight: '900', marginTop: 3 },
  autoApprovalRule: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 18, marginTop: 12 },
  autoApprovalMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 8 },
  autoApprovalError: { color: colors.red, fontSize: 12, fontWeight: '800', lineHeight: 18, marginTop: 8 },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardHead: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  iconBox: { width: 46, height: 46, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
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
  loadError: { color: colors.red, fontSize: 13, fontWeight: '800', lineHeight: 19, marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  historySection: { marginTop: 20 },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 4 },
  historySubtitle: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: -5, marginBottom: 10 },
  historyCount: { minWidth: 30, height: 30, borderRadius: 15, backgroundColor: colors.coralSoft, color: colors.coral, textAlign: 'center', textAlignVertical: 'center', fontWeight: '900', paddingTop: 5 },
  historyIconBox: { backgroundColor: colors.cream2 },
  historyBadge: { maxWidth: 130, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6 },
  historyBadgeApproved: { backgroundColor: 'rgba(82,140,120,0.14)' },
  historyBadgeClosed: { backgroundColor: colors.coralSoft },
  historyBadgeText: { color: colors.text, fontSize: 10, fontWeight: '900', textAlign: 'center' },
  historyDetails: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, backgroundColor: 'rgba(16,33,61,0.035)', borderRadius: 16, padding: 12, marginTop: 12 },
  historyDetailText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  historyMetaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  historyMetaText: { color: colors.mutedText, fontSize: 11, fontWeight: '800' },
  historyReviewText: { color: colors.coral, fontSize: 11, fontWeight: '900' },
});
