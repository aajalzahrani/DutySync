import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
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
  type SwapOperationReasonCode,
} from './swapDecisionService';
import { colors, shadow } from './theme';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { swapReviewPresentation, swapTimelineNoteLabel } from './swapReviewReason';
import SwapRejectionReasonPanel from './SwapRejectionReasonPanel';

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
  requestMode?: string;
  serverValidatedSmartSwap?: boolean;
  autoApprovalReason?: string;
  operationReviewReason?: string;
  operationReviewReasons?: string[];
  operationReviewHardReasons?: string[];
  autoApprovalEvaluation?: any;
  operationRejectionReasonLabel?: string;
  operationRejectionNote?: string;
  orienteeReviewSummaries?: Array<{
    assignmentId: string;
    reason: string;
    orienteeEmployeeId: string;
    trainerEmployeeId: string;
    date: string;
  }>;
};

type HistoryFilter = 'all' | 'auto' | 'manual' | 'closed';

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
    requestMode: String(raw?.requestMode || 'manual'),
    serverValidatedSmartSwap: raw?.serverValidatedSmartSwap === true,
    autoApprovalReason: String(raw?.autoApprovalReason || ''),
    operationReviewReason: String(raw?.operationReviewReason || ''),
    operationReviewReasons: Array.isArray(raw?.operationReviewReasons) ? raw.operationReviewReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    operationReviewHardReasons: Array.isArray(raw?.operationReviewHardReasons) ? raw.operationReviewHardReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    autoApprovalEvaluation: raw?.autoApprovalEvaluation || null,
    operationRejectionReasonLabel: String(raw?.operationRejectionReasonLabel || ''),
    operationRejectionNote: String(raw?.operationRejectionNote || ''),
    orienteeReviewSummaries: Array.isArray(raw?.orienteeReviewSummaries)
      ? raw.orienteeReviewSummaries.map((item: any) => ({
          assignmentId: String(item?.assignmentId || ''),
          reason: String(item?.reason || ''),
          orienteeEmployeeId: String(item?.orienteeEmployeeId || ''),
          trainerEmployeeId: String(item?.trainerEmployeeId || ''),
          date: String(item?.date || ''),
        }))
      : [],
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
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const { verificationStatus } = session;
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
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
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [rejectOpenId, setRejectOpenId] = useState('');
  const [decisionBusyId, setDecisionBusyId] = useState('');
  const historyCounts = useMemo(() => ({
    all: history.length,
    auto: history.filter((item) => item.autoApproved).length,
    manual: history.filter((item) => item.status === 'approved' && !item.autoApproved).length,
    closed: history.filter((item) => item.status !== 'approved').length,
  }), [history]);
  const filteredHistory = useMemo(() => history.filter((item) => {
    if (historyFilter === 'auto') return item.autoApproved === true;
    if (historyFilter === 'manual') return item.status === 'approved' && item.autoApproved !== true;
    if (historyFilter === 'closed') return item.status !== 'approved';
    return true;
  }), [history, historyFilter]);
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
      ? 'Eligible Smart Shifter swaps will be approved automatically until 1 hour before the earliest shift.'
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

  async function runSwapDecision(
    item: SwapRow,
    decision: 'approved' | 'rejected_by_supervisor',
    reasonCode?: SwapOperationReasonCode,
    reasonNote?: string,
  ) {
    if (decisionBusyId) return;
    const approved = decision === 'approved';
    try {
      setDecisionBusyId(item.id);
      if (isDemoUser(user)) {
        dispatchDemoAction({
          type: 'advance_swap',
          swapId: item.id,
          decision: approved ? 'approve' : 'reject',
        });
        Alert.alert(approved ? 'Swap Approved' : 'Swap Rejected', approved ? 'The swap was approved.' : 'The rejection reason was shared with the request participants.');
        setRejectOpenId('');
        await loadSwaps(true);
        return;
      }
      const result = await finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote);
      if ((result as any)?.swap?.status === 'closed_shift_started') {
        Alert.alert('Swap Closed', 'The earliest shift has started, so this swap was closed automatically.');
      } else {
        Alert.alert(approved ? 'Swap Approved' : 'Swap Rejected', approved ? 'The swap was approved.' : 'The rejection reason was shared with the request participants.');
      }
      setRejectOpenId('');
      await loadSwaps(true);
    } catch (error: any) {
      console.log('Swap decision error:', error);
      Alert.alert('Could not complete review', error?.message || 'Refresh the request and try again.');
    } finally {
      setDecisionBusyId('');
    }
  }

  function decide(item: SwapRow, decision: 'approved' | 'rejected_by_supervisor') {
    if (decision === 'rejected_by_supervisor') {
      setRejectOpenId((current) => current === item.id ? '' : item.id);
      return;
    }
    Alert.alert('Approve Shift Swap?', 'Approve this shift swap request?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => void runSwapDecision(item, 'approved') },
    ]);
  }

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[ui.scroll, s.scrollContent]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void loadSwaps(true); if (isOwner && !isDemoUser(user)) void loadAutoApprovalSettings(); }} />}
        showsVerticalScrollIndicator={false}
      >
        {!isPortalPresentation && (
          <ApprovalsHero
            approvalMode={approvalMode}
            onCallLabel={onCallLabel}
            pendingCount={swaps.length}
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          />
        )}

        {isOwner && !isDemoUser(user) && (
          <PremiumCard style={s.autoApprovalCard}>
            <View style={s.autoApprovalRow}>
              <View style={s.autoApprovalIcon}>
                <Ionicons name="flash-outline" size={19} color={appearanceColor(colors.coral, 'accent')} />
              </View>
              <View style={s.autoApprovalCopy}>
                <Text style={s.autoApprovalTitle}>Swap Auto Approval</Text>
                <View style={s.autoApprovalStateRow}>
                  <View style={[s.autoApprovalStateDot, { backgroundColor: autoApprovalSettings?.autoApprovalEnabled ? colors.sage : colors.mutedText }]} />
                  <Text style={s.autoApprovalStatus}>{autoApprovalSettings?.autoApprovalEnabled ? 'ON' : 'OFF'}</Text>
                </View>
              </View>
              {autoApprovalLoading || autoApprovalSaving ? (
                <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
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
            <View style={s.ruleRail}>
              <RuleChip icon="sparkles-outline" label="Smart Shifter Only" tone="purple" />
              <RuleChip icon="time-outline" label="1-Hour Cutoff" tone="coral" />
              <RuleChip icon="calendar-outline" label="Different Dates" tone="sage" />
            </View>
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

        <View style={s.sectionHeader}>
          <View>
            <Text style={s.sectionEyebrow}>DECISION QUEUE</Text>
            <Text style={s.sectionTitle}>Pending Approval</Text>
          </View>
          <View style={s.countPill}><Text style={s.countText}>{swaps.length}</Text></View>
        </View>

        {loading ? (
          <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 46 }} />
        ) : swaps.length === 0 ? (
          <EmptyBox title="No Pending Swap Approvals" subtitle={approvalMode === 'on_call' ? 'Only accepted swaps for your current coverage window appear here.' : 'Accepted swaps will appear here for Operation review.'} />
        ) : (
          swaps.map((item) => (
            <PremiumCard key={item.id} style={focusSwapId === item.id ? { ...s.approvalCard, ...s.focusedCard } : s.approvalCard}>
              <View style={s.cardTopRow}>
                <View style={s.cardIcon}>
                  <Ionicons name="git-compare-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
                </View>
                <View style={s.cardIdentity}>
                  <Text numberOfLines={1} style={s.cardTitle}>{item.fromUserName} ⇄ {item.toUserName}</Text>
                  <Text numberOfLines={1} style={s.cardSub}>{formatDateTime(item.updatedAt || item.createdAt)}</Text>
                </View>
                <View style={s.statusWrap}>
                  <StatusBadge status={approvalMode === 'on_call' ? 'Pending On-call Approval' : 'Pending Operation Approval'} />
                </View>
              </View>

              <ApprovalExchange
                leftName={item.fromUserName}
                leftShift={item.yourShiftType}
                leftDate={item.yourShiftDate}
                rightName={item.toUserName}
                rightShift={item.colleagueShiftType}
                rightDate={item.colleagueShiftDate}
              />

              {!!item.note && (
                <View style={s.noteRow}>
                  <Ionicons name="create-outline" size={15} color={appearanceColor(colors.mutedText, 'secondary')} />
                  <Text style={s.note}>{item.note}</Text>
                </View>
              )}
              <OperationReviewSummary item={item} />
              <TimelineLog timeline={item.timeline || []} />

              <View style={s.actions}>
                <TouchableOpacity disabled={decisionBusyId === item.id} style={[s.primaryBtn, s.approveBtn, decisionBusyId === item.id && { opacity: 0.55 }]} onPress={() => decide(item, 'approved')} activeOpacity={0.86}>
                  <Ionicons name="checkmark" size={17} color="#fff" />
                  <Text style={s.primaryText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity disabled={decisionBusyId === item.id} style={[s.primaryBtn, s.rejectBtn, decisionBusyId === item.id && { opacity: 0.55 }]} onPress={() => decide(item, 'rejected_by_supervisor')} activeOpacity={0.86}>
                  <Ionicons name="close" size={17} color="#fff" />
                  <Text style={s.primaryText}>Reject</Text>
                </TouchableOpacity>
              </View>
              {rejectOpenId === item.id && (
                <SwapRejectionReasonPanel
                  swap={item}
                  busy={decisionBusyId === item.id}
                  onCancel={() => setRejectOpenId('')}
                  onSubmit={(code, note) => void runSwapDecision(item, 'rejected_by_supervisor', code, note)}
                />
              )}
            </PremiumCard>
          ))
        )}

        {approvalMode === 'operation' && history.length > 0 && (
          <View style={s.historySection}>
            <View style={s.sectionHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.sectionEyebrow}>AUDIT TRAIL</Text>
                <Text style={s.sectionTitle}>Recent Swap History</Text>
              </View>
              <View style={s.historyCount}><Text style={s.historyCountText}>{history.length}</Text></View>
            </View>
            <View style={s.historyFilterRow}>
              {([
                ['all', 'All', historyCounts.all],
                ['auto', 'Auto Approved', historyCounts.auto],
                ['manual', 'Manual', historyCounts.manual],
                ['closed', 'Closed / Rejected', historyCounts.closed],
              ] as const).map(([value, label, count]) => (
                <TouchableOpacity
                  key={value}
                  style={[s.historyFilterChip, historyFilter === value && s.historyFilterChipActive]}
                  onPress={() => setHistoryFilter(value)}
                  activeOpacity={0.84}
                  accessibilityRole="button"
                  accessibilityState={{ selected: historyFilter === value }}
                >
                  <Text style={[s.historyFilterText, historyFilter === value && s.historyFilterTextActive]}>{label}</Text>
                  <View style={[s.historyFilterCount, historyFilter === value && s.historyFilterCountActive]}>
                    <Text style={[s.historyFilterCountText, historyFilter === value && s.historyFilterCountTextActive]}>{count}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
            {filteredHistory.length === 0 ? (
              <EmptyBox title="No matching swap history" subtitle="Try another audit filter." />
            ) : filteredHistory.map((item) => (
              <PremiumCard key={`history_${item.id}`} style={focusSwapId === item.id ? { ...s.historyCard, ...s.focusedCard } : s.historyCard}>
                <View style={s.historyTopRow}>
                  <View style={[s.historyIconBox, item.status === 'approved' ? s.historyIconApproved : s.historyIconClosed]}>
                    <Ionicons name={item.status === 'approved' ? 'checkmark-circle-outline' : item.status === 'closed_shift_started' ? 'time-outline' : 'close-circle-outline'} size={18} color={item.status === 'approved' ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.coral, 'accent')} />
                  </View>
                  <View style={s.cardIdentity}>
                    <Text numberOfLines={1} style={s.historyTitle}>{item.fromUserName} ⇄ {item.toUserName}</Text>
                    <Text numberOfLines={2} style={s.historyMeta}>{historyMethodLabel(item)}  •  {formatDateTime(item.updatedAt || item.createdAt)}</Text>
                  </View>
                  <View style={[s.historyBadge, item.status === 'approved' ? s.historyBadgeApproved : s.historyBadgeClosed]}>
                    <Text style={s.historyBadgeText}>{historyStatusLabel(item.status)}</Text>
                  </View>
                </View>

                <View style={s.historyExchange}>
                  <Text numberOfLines={1} style={s.historyShiftText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate, { month: 'short', day: 'numeric' })}</Text>
                  <View style={s.historySwapNode}><Ionicons name="swap-horizontal" size={14} color={appearanceColor(colors.purple, 'violet')} /></View>
                  <Text numberOfLines={1} style={s.historyShiftText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate, { month: 'short', day: 'numeric' })}</Text>
                </View>

                {item.status === 'rejected_by_supervisor' && !!item.operationRejectionReasonLabel && (
                  <View style={s.historyReviewBox}>
                    <View style={s.historyReviewRow}>
                      <View style={s.historyReviewDot} />
                      <Text style={s.historyReviewDetail}>Reason · {item.operationRejectionReasonLabel}</Text>
                    </View>
                    {!!item.operationRejectionNote && <Text style={s.historyReviewMore}>{item.operationRejectionNote}</Text>}
                  </View>
                )}

                {item.status === 'approved' && (
                  <>
                    <View style={s.historyFlagRow}>
                      {item.autoApproved && (
                        <View style={[s.historyFlag, s.historyFlagAuto]}>
                          <Ionicons name="flash-outline" size={13} color={appearanceColor(colors.purple, 'violet')} />
                          <Text style={s.historyFlagAutoText}>AUTO APPROVED</Text>
                        </View>
                      )}
                      {item.derivedScheduleSyncStatus === 'completed' && (
                        <View style={[s.historyFlag, s.historyFlagSynced]}>
                          <Ionicons name="checkmark-circle-outline" size={13} color={appearanceColor(colors.sage, 'success')} />
                          <Text style={s.historyFlagSyncedText}>SCHEDULE SYNCED</Text>
                        </View>
                      )}
                      {Number(item.orienteeReviewCount || 0) > 0 && (
                        <View style={[s.historyFlag, s.historyFlagReview]}>
                          <Ionicons name="alert-circle-outline" size={13} color={appearanceColor(requestExperienceColors.coralText, 'accent')} />
                          <Text style={s.historyFlagReviewText}>ORIENTEE REVIEW · {item.orienteeReviewCount}</Text>
                        </View>
                      )}
                    </View>
                    {!!item.orienteeReviewSummaries?.length && (
                      <View style={s.historyReviewBox}>
                        {item.orienteeReviewSummaries.slice(0, 3).map((review, index) => (
                          <View key={`${item.id}_${review.assignmentId || index}`} style={s.historyReviewRow}>
                            <View style={s.historyReviewDot} />
                            <Text style={s.historyReviewDetail}>
                              Orientee {review.orienteeEmployeeId || 'Unknown'} · {formatHumanDate(review.date, { month: 'short', day: 'numeric' })} · {orienteeReviewReasonLabel(review.reason)}
                            </Text>
                          </View>
                        ))}
                        {item.orienteeReviewSummaries.length > 3 && (
                          <Text style={s.historyReviewMore}>+{item.orienteeReviewSummaries.length - 3} more review item(s)</Text>
                        )}
                      </View>
                    )}
                  </>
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

function orienteeReviewReasonLabel(reason: string) {
  if (reason === 'trainer_schedule_changed') return 'Preceptor schedule changed';
  if (reason === 'orientee_schedule_changed') return 'Orientee schedule changed';
  return String(reason || 'Needs review').replace(/_/g, ' ');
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
    const reads = await openScheduleReadForCurrentMode(db);
    const snap = await reads.readDocument('onCallDaily', today);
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

function ApprovalsHero({ approvalMode, onCallLabel, pendingCount, onBack }: { approvalMode: 'operation' | 'on_call' | 'none'; onCallLabel: string; pendingCount: number; onBack: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  const modeLabel = approvalMode === 'on_call' ? `On-call • ${onCallLabel || 'Today'}` : approvalMode === 'operation' ? 'Operation Review' : 'No Approval Access Today';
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
        <TouchableOpacity style={s.heroBackBtn} onPress={onBack} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back" activeOpacity={0.86}>
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroTitleWrap}>
          <Text style={s.heroKicker}>SHIFT EXCHANGE</Text>
          <Text style={s.heroTitle}>Swap Approvals</Text>
          <Text style={s.heroSubtitle}>{modeLabel}</Text>
        </View>
        <View style={s.heroPendingBadge}>
          <Text style={s.heroPendingValue}>{pendingCount}</Text>
          <Text style={s.heroPendingLabel}>Pending</Text>
        </View>
      </View>

      <View style={s.heroArt} pointerEvents="none">
        <View style={[s.heroPersonCard, s.heroPersonLeft]}>
          <View style={s.heroAvatar}><Ionicons name="person-outline" size={15} color={colors.purple} /></View>
          <View style={s.heroLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View>
        </View>
        <View style={s.heroApprovalNode}>
          <Ionicons name="checkmark" size={18} color="#fff" />
        </View>
        <View style={[s.heroPersonCard, s.heroPersonRight]}>
          <View style={[s.heroAvatar, { backgroundColor: colors.sageSoft }]}><Ionicons name="person-outline" size={15} color={colors.sage} /></View>
          <View style={s.heroLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View>
        </View>
        <View style={s.heroConnector}><Ionicons name="swap-horizontal" size={17} color="#fff" /></View>
      </View>
    </LinearGradient>
  );
}

function RuleChip({ icon, label, tone }: { icon: any; label: string; tone: 'purple' | 'coral' | 'sage' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  const bg = tone === 'purple' ? colors.purpleSoft : tone === 'coral' ? colors.coralSoft : colors.sageSoft;
  const fg = tone === 'purple' ? colors.purple : tone === 'coral' ? requestExperienceColors.coralText : requestExperienceColors.sageText;
  return (
    <View style={[s.ruleChip, { backgroundColor: appearance.color(bg, tone === 'purple' ? 'violetSoft' : tone === 'coral' ? 'accentSoft' : 'successSoft') }]}>
      <Ionicons name={icon} size={13} color={appearance.color(fg, tone === 'purple' ? 'violet' : tone === 'coral' ? 'accent' : 'success')} />
      <Text style={[s.ruleChipText, { color: appearance.color(fg, tone === 'purple' ? 'violet' : tone === 'coral' ? 'accent' : 'success') }]}>{label}</Text>
    </View>
  );
}

function ApprovalExchange({ leftName, leftShift, leftDate, rightName, rightShift, rightDate }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  return (
    <View style={s.exchangeCanvas}>
      <ApprovalShiftSide eyebrow="EMPLOYEE A" name={leftName} shift={leftShift} date={leftDate} tone="purple" />
      <View style={s.exchangeNode}>
        <View style={s.exchangeNodeCircle}><Ionicons name="swap-horizontal" size={16} color={appearanceColor(colors.navy, 'text')} /></View>
      </View>
      <ApprovalShiftSide eyebrow="EMPLOYEE B" name={rightName} shift={rightShift} date={rightDate} tone="sage" />
    </View>
  );
}

function ApprovalShiftSide({ eyebrow, name, shift, date, tone }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  const accent = tone === 'purple' ? colors.purple : requestExperienceColors.sageText;
  const soft = tone === 'purple' ? colors.purpleSoft : colors.sageSoft;
  return (
    <View style={s.shiftSide}>
      <View style={s.shiftTopRow}>
        <Text style={s.shiftEyebrow}>{eyebrow}</Text>
        <View style={[s.shiftIcon, { backgroundColor: appearance.color(soft, tone === 'purple' ? 'violetSoft' : 'successSoft') }]}>
          <Ionicons name={String(shift).toLowerCase().includes('night') ? 'moon-outline' : 'sunny-outline'} size={13} color={appearance.color(accent, tone === 'purple' ? 'violet' : 'success')} />
        </View>
      </View>
      <Text numberOfLines={1} style={s.shiftName}>{name}</Text>
      <Text numberOfLines={1} style={[s.shiftType, { color: appearance.color(accent, tone === 'purple' ? 'violet' : 'success') }]}>{shift || 'Shift'}</Text>
      <Text numberOfLines={1} style={s.shiftDate}>{formatHumanDate(date, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
    </View>
  );
}

function OperationReviewSummary({ item }: { item: SwapRow }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
  const presentation = swapReviewPresentation(item);
  if (!presentation) return null;
  const smartRequest = String(item.requestMode || '').toLowerCase() === 'smart';
  const accent = presentation.tone === 'danger' ? requestExperienceColors.coralText : presentation.tone === 'info' ? colors.purple : colors.coral;
  return (
    <View style={s.reviewSummary}>
      <View style={s.reviewSummaryHeader}>
        <View style={[s.reviewSummaryIcon, { backgroundColor: appearance.color(`${accent}14`, presentation.tone === 'danger' ? 'dangerSoft' : presentation.tone === 'info' ? 'violetSoft' : 'accentSoft') }]}>
          <Ionicons name={presentation.tone === 'danger' ? 'alert-circle-outline' : 'information-circle-outline'} size={17} color={appearance.color(accent, presentation.tone === 'danger' ? 'danger' : presentation.tone === 'info' ? 'violet' : 'accent')} />
        </View>
        <View style={s.reviewSummaryCopy}>
          <Text style={s.reviewSummaryEyebrow}>WHY OPERATION REVIEW</Text>
          <Text style={s.reviewSummaryTitle}>{presentation.title}</Text>
        </View>
        <View style={[s.reviewModeBadge, smartRequest ? s.reviewModeSmart : s.reviewModeManual]}>
          <Text style={smartRequest ? s.reviewModeSmartText : s.reviewModeManualText}>{smartRequest ? 'SMART' : 'MANUAL'}</Text>
        </View>
      </View>
      <Text style={s.reviewSummaryDetail}>{presentation.detail}</Text>
      {presentation.code === 'personnel_file_blocked' && (
        <Text style={s.reviewSummarySafety}>Personnel File enforcement remains active. Approval will be revalidated by the server.</Text>
      )}
    </View>
  );
}

function TimelineLog({ timeline }: { timeline: any[] }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapApprovals);
  const s = appearance.styles;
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

const baseReviewedStyles = StyleSheet.create({
  scrollContent: { paddingTop: 10 },
  hero: { minHeight: 222, borderRadius: 30, padding: 16, overflow: 'hidden', marginBottom: 14, ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: 'rgba(255,255,255,0.055)', right: -55, top: -75 },
  heroOrbSmall: { position: 'absolute', width: 88, height: 88, borderRadius: 44, backgroundColor: 'rgba(255,111,97,0.14)', left: -18, bottom: -8 },
  heroTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, zIndex: 4 },
  heroBackBtn: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroTitleWrap: { flex: 1, minWidth: 0 },
  heroKicker: { color: '#FF9C8F', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  heroTitle: { color: '#fff', fontSize: 27, lineHeight: 31, fontWeight: '900', letterSpacing: -0.7, marginTop: 2 },
  heroSubtitle: { color: 'rgba(255,255,255,0.84)', fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 3 },
  heroPendingBadge: { minWidth: 58, minHeight: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 9, paddingVertical: 6, alignItems: 'center' },
  heroPendingValue: { color: '#fff', fontSize: 17, lineHeight: 19, fontWeight: '900' },
  heroPendingLabel: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, fontWeight: '800', marginTop: 2 },
  heroArt: { height: 92, marginTop: 15, justifyContent: 'center' },
  heroPersonCard: { position: 'absolute', width: 124, height: 61, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.96)', padding: 10, flexDirection: 'row', gap: 9, alignItems: 'center' },
  heroPersonLeft: { left: 5, top: 7, transform: [{ rotate: '-4deg' }] },
  heroPersonRight: { right: 5, top: 20, transform: [{ rotate: '4deg' }] },
  heroAvatar: { width: 29, height: 29, borderRadius: 11, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  heroLines: { flex: 1, gap: 6 },
  heroLineWide: { height: 7, width: '82%', borderRadius: 99, backgroundColor: 'rgba(16,33,61,0.14)' },
  heroLineShort: { height: 6, width: '56%', borderRadius: 99, backgroundColor: 'rgba(16,33,61,0.08)' },
  heroApprovalNode: { position: 'absolute', left: '50%', top: 19, marginLeft: -18, width: 36, height: 36, borderRadius: 14, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', zIndex: 5, borderWidth: 3, borderColor: colors.navy },
  heroConnector: { position: 'absolute', left: '50%', bottom: 4, marginLeft: -18, width: 36, height: 30, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  autoApprovalCard: { padding: 15, borderRadius: 22 },
  autoApprovalRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  autoApprovalIcon: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  autoApprovalCopy: { flex: 1 },
  autoApprovalTitle: { color: colors.text, fontSize: 15.5, fontWeight: '900' },
  autoApprovalStateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  autoApprovalStateDot: { width: 7, height: 7, borderRadius: 4 },
  autoApprovalStatus: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '900' },
  ruleRail: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  ruleChip: { minHeight: 30, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  ruleChipText: { fontSize: 11.5, fontWeight: '900' },
  autoApprovalMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 9 },
  autoApprovalError: { color: requestExperienceColors.redText, fontSize: 13, fontWeight: '800', lineHeight: 18, marginTop: 8 },
  loadError: { color: requestExperienceColors.redText, fontSize: 13.5, fontWeight: '800', lineHeight: 19, marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, marginTop: 3, marginBottom: 10, paddingHorizontal: 2 },
  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  sectionTitle: { color: colors.text, fontSize: 21, lineHeight: 25, fontWeight: '900', letterSpacing: -0.45, marginTop: 2 },
  countPill: { minWidth: 34, height: 30, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  countText: { color: requestExperienceColors.coralText, fontSize: 13, fontWeight: '900' },
  approvalCard: { padding: 15, borderRadius: 22 },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  cardIdentity: { flex: 1, minWidth: 0, paddingTop: 1 },
  cardTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900' },
  cardSub: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },
  statusWrap: { maxWidth: '43%', alignItems: 'flex-end' },
  exchangeCanvas: { flexDirection: 'row', alignItems: 'stretch', marginTop: 13, backgroundColor: colors.cream, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 8 },
  shiftSide: { flex: 1, minWidth: 0, backgroundColor: '#fff', borderRadius: 15, padding: 10 },
  shiftTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  shiftEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.35 },
  shiftIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  shiftName: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 8 },
  shiftType: { fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 4 },
  shiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },
  exchangeNode: { width: 34, alignItems: 'center', justifyContent: 'center' },
  exchangeNodeCircle: { width: 30, height: 30, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  noteRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 11, paddingHorizontal: 3 },
  note: { flex: 1, color: requestExperienceColors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  reviewSummary: { marginTop: 12, borderRadius: 18, padding: 14, backgroundColor: 'rgba(255,247,237,0.92)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.18)' },
  reviewSummaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewSummaryIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  reviewSummaryCopy: { flex: 1, minWidth: 0 },
  reviewSummaryEyebrow: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  reviewSummaryTitle: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  reviewSummaryDetail: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 9 },
  reviewSummarySafety: { color: requestExperienceColors.coralText, fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 7 },
  reviewModeBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  reviewModeSmart: { backgroundColor: 'rgba(124,58,237,0.10)' },
  reviewModeManual: { backgroundColor: 'rgba(100,116,139,0.10)' },
  reviewModeSmartText: { color: colors.purple, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  reviewModeManualText: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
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
  approveBtn: { backgroundColor: colors.sage },
  rejectBtn: { backgroundColor: colors.red },
  primaryText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  historySection: { marginTop: 18 },
  historyFilterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 11 },
  historyFilterChip: { minHeight: 36, borderRadius: 13, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  historyFilterChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  historyFilterText: { color: colors.text, fontSize: 11.5, fontWeight: '900' },
  historyFilterTextActive: { color: '#fff' },
  historyFilterCount: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  historyFilterCountActive: { backgroundColor: 'rgba(255,255,255,0.16)' },
  historyFilterCountText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  historyFilterCountTextActive: { color: '#fff' },
  historyCount: { minWidth: 34, height: 30, borderRadius: 15, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  historyCountText: { color: colors.purple, fontSize: 12.5, fontWeight: '900' },
  historyCard: { padding: 14, borderRadius: 21 },
  historyTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  historyIconBox: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  historyIconApproved: { backgroundColor: colors.sageSoft },
  historyIconClosed: { backgroundColor: colors.coralSoft },
  historyTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900' },
  historyMeta: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  historyBadge: { maxWidth: 116, borderRadius: 11, paddingHorizontal: 8, paddingVertical: 6 },
  historyBadgeApproved: { backgroundColor: 'rgba(82,140,120,0.14)' },
  historyBadgeClosed: { backgroundColor: colors.coralSoft },
  historyBadgeText: { color: colors.text, fontSize: 11.5, fontWeight: '900', textAlign: 'center' },
  historyExchange: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 11, backgroundColor: colors.cream, borderRadius: 15, paddingHorizontal: 10, paddingVertical: 9 },
  historyShiftText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '900' },
  historySwapNode: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  historyMetaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 9 },
  historyMetaText: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800' },
  historyReviewText: { color: requestExperienceColors.coralText, fontSize: 12.5, fontWeight: '900' },
  historyFlagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  historyFlag: { minHeight: 27, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 4 },
  historyFlagAuto: { backgroundColor: colors.purpleSoft },
  historyFlagSynced: { backgroundColor: colors.sageSoft },
  historyFlagReview: { backgroundColor: colors.coralSoft },
  historyFlagAutoText: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.25 },
  historyFlagSyncedText: { color: requestExperienceColors.sageText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.2 },
  historyFlagReviewText: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.15 },
  historyReviewBox: { marginTop: 8, borderRadius: 14, backgroundColor: '#FFF9F7', paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  historyReviewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  historyReviewDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.coral, marginTop: 5 },
  historyReviewDetail: { flex: 1, minWidth: 0, color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  historyReviewMore: { color: requestExperienceColors.mutedText, fontSize: 11, lineHeight: 15, fontWeight: '800', marginLeft: 14 },
});
