import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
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
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import DutySyncAdBanner from './DutySyncAdBanner';
import { respondToSwap, type SwapDeclineReasonCode } from './swapDecisionService';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import { swapTimelineNoteLabel } from './swapReviewReason';
import { normalizeEmployeeId } from './useRoster';

type LinkedLeg = {
  legId: string;
  toUserId: string;
  toUserIdNormalized: string;
  toUserName: string;
  yourShiftDate: string;
  yourShiftType: string;
  yourShiftCode: string;
  colleagueShiftDate: string;
  colleagueShiftType: string;
  colleagueShiftCode: string;
  responseStatus: string;
  declineReasonCode?: string;
  declineReasonLabel?: string;
};

type SwapRow = {
  id: string;
  requestShape: 'single' | 'linked';
  requestCode: string;
  requestMode: string;
  fromUserId: string;
  fromUserIdNormalized: string;
  fromUserName: string;
  toUserId: string;
  toUserIdNormalized: string;
  toUserName: string;
  participantIds: string[];
  linkedLegs: LinkedLeg[];
  responseSummary?: { required: number; accepted: number; rejected: number; waiting: number };
  yourShiftDate: string;
  yourShiftType: string;
  colleagueShiftDate: string;
  colleagueShiftType: string;
  note: string;
  status: string;
  employeeBResponse?: string;
  operationDecision?: string;
  rejectionReasonLabel?: string;
  operationRejectionReasonLabel?: string;
  operationRejectionNote?: string;
  createdAt?: any;
  updatedAt?: any;
  timeline?: any[];
};

type SwapTab = 'all' | 'action' | 'waiting' | 'done';

type DeclineReasonOption = {
  code: SwapDeclineReasonCode;
  label: string;
  icon: string;
};

const DECLINE_REASONS: DeclineReasonOption[] = [
  { code: 'not_available', label: 'Not available', icon: 'time-outline' },
  { code: 'schedule_conflict', label: 'Schedule conflict', icon: 'calendar-outline' },
  { code: 'personal_commitment', label: 'Personal commitment', icon: 'person-outline' },
  { code: 'prefer_not_to_swap', label: 'Prefer not to swap', icon: 'hand-left-outline' },
  { code: 'other', label: 'Other', icon: 'ellipsis-horizontal' },
];

function normalizeLeg(raw: any, index: number): LinkedLeg {
  return {
    legId: String(raw?.legId || (index === 0 ? 'B' : 'C')),
    toUserId: String(raw?.toUserId || ''),
    toUserIdNormalized: String(raw?.toUserIdNormalized || normalizeEmployeeId(raw?.toUserId || '')),
    toUserName: String(raw?.toUserName || `Employee ${index === 0 ? 'B' : 'C'}`),
    yourShiftDate: String(raw?.yourShiftDate || ''),
    yourShiftType: String(raw?.yourShiftType || 'Shift'),
    yourShiftCode: String(raw?.yourShiftCode || raw?.yourShiftType || ''),
    colleagueShiftDate: String(raw?.colleagueShiftDate || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || 'Shift'),
    colleagueShiftCode: String(raw?.colleagueShiftCode || raw?.colleagueShiftType || ''),
    responseStatus: String(raw?.responseStatus || 'waiting').toLowerCase(),
    declineReasonCode: String(raw?.declineReasonCode || ''),
    declineReasonLabel: String(raw?.declineReasonLabel || ''),
  };
}

function normalizeSwap(id: string, raw: any): SwapRow {
  const requestShape: 'single' | 'linked' = String(raw?.requestShape || '').toLowerCase() === 'linked' ? 'linked' : 'single';
  return {
    id,
    requestShape,
    requestCode: String(raw?.requestCode || (requestShape === 'linked' ? `LS-${id.slice(-4).toUpperCase()}` : `SS-${id.slice(-4).toUpperCase()}`)),
    requestMode: String(raw?.requestMode || 'manual'),
    fromUserId: String(raw?.fromUserId || ''),
    fromUserIdNormalized: String(raw?.fromUserIdNormalized || normalizeEmployeeId(raw?.fromUserId || '')),
    fromUserName: String(raw?.fromUserName || 'Employee A'),
    toUserId: String(raw?.toUserId || ''),
    toUserIdNormalized: String(raw?.toUserIdNormalized || normalizeEmployeeId(raw?.toUserId || '')),
    toUserName: String(raw?.toUserName || 'Employee B'),
    participantIds: Array.isArray(raw?.participantIds) ? raw.participantIds.map((value: any) => String(value || '')).filter(Boolean) : [],
    linkedLegs: requestShape === 'linked' && Array.isArray(raw?.linkedLegs) ? raw.linkedLegs.slice(0, 2).map(normalizeLeg) : [],
    responseSummary: raw?.responseSummary && typeof raw.responseSummary === 'object'
      ? {
        required: Number(raw.responseSummary.required || 2),
        accepted: Number(raw.responseSummary.accepted || 0),
        rejected: Number(raw.responseSummary.rejected || 0),
        waiting: Number(raw.responseSummary.waiting || 0),
      }
      : undefined,
    yourShiftDate: String(raw?.yourShiftDate || ''),
    yourShiftType: String(raw?.yourShiftType || 'Day'),
    colleagueShiftDate: String(raw?.colleagueShiftDate || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || 'Day'),
    note: String(raw?.note || ''),
    status: String(raw?.status || 'pending_b'),
    employeeBResponse: String(raw?.employeeBResponse || ''),
    operationDecision: String(raw?.operationDecision || ''),
    rejectionReasonLabel: String(raw?.rejectionReasonLabel || ''),
    operationRejectionReasonLabel: String(raw?.operationRejectionReasonLabel || ''),
    operationRejectionNote: String(raw?.operationRejectionNote || ''),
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

function displayStatus(item: SwapRow, receiver = false) {
  if (item.status === 'pending_b') {
    if (item.requestShape === 'linked') {
      const summary = item.responseSummary || { required: 2, accepted: 0, waiting: 2, rejected: 0 };
      if (receiver) return 'Your Response';
      if (summary.accepted > 0) return `${summary.accepted} of ${summary.required} Accepted`;
      return 'Waiting for Responses';
    }
    return receiver ? 'Your Response' : 'Waiting for Employee';
  }
  if (item.status === 'pending_supervisor') return 'Final Review';
  if (item.status === 'rejected_by_b') return 'Declined';
  if (item.status === 'rejected_by_supervisor') return 'Not Approved';
  if (item.status === 'approved') return 'Approved';
  if (item.status === 'closed_shift_started') return 'Closed';
  return item.status || 'In Progress';
}

function userId(value: any) {
  return normalizeEmployeeId(String(value || ''));
}

function isRequester(item: SwapRow, employeeId: string) {
  return userId(item.fromUserIdNormalized || item.fromUserId) === userId(employeeId);
}

function linkedLegForUser(item: SwapRow, employeeId: string) {
  const id = userId(employeeId);
  if (!id || item.requestShape !== 'linked') return null;
  return item.linkedLegs.find((leg) => userId(leg.toUserIdNormalized || leg.toUserId) === id) || null;
}

function isReceiver(item: SwapRow, employeeId: string) {
  if (item.requestShape === 'linked') return !!linkedLegForUser(item, employeeId);
  return userId(item.toUserIdNormalized || item.toUserId) === userId(employeeId);
}

function canUserRespond(item: SwapRow, employeeId: string) {
  if (item.status !== 'pending_b') return false;
  if (item.requestShape === 'linked') return linkedLegForUser(item, employeeId)?.responseStatus === 'waiting';
  return isReceiver(item, employeeId);
}

function hasUserAcceptedLinked(item: SwapRow, employeeId: string) {
  return item.requestShape === 'linked' && linkedLegForUser(item, employeeId)?.responseStatus === 'accepted';
}

function isDoneStatus(status: string) {
  return ['approved', 'rejected', 'cancelled', 'rejected_by_b', 'rejected_by_supervisor', 'closed_shift_started'].includes(status);
}

function matchesTab(item: SwapRow, tab: SwapTab, employeeId: string) {
  if (tab === 'all') return true;
  if (tab === 'action') return canUserRespond(item, employeeId);
  if (tab === 'waiting') {
    if (item.status === 'pending_supervisor') return true;
    if (item.status !== 'pending_b') return false;
    return isRequester(item, employeeId) || hasUserAcceptedLinked(item, employeeId);
  }
  if (tab === 'done') return isDoneStatus(item.status);
  return true;
}

function emptyCopy(tab: SwapTab) {
  if (tab === 'action') return { title: 'Nothing needs you', subtitle: 'New swap requests that need your response will appear here.' };
  if (tab === 'waiting') return { title: 'Nothing waiting', subtitle: 'Requests waiting for another response or final review will appear here.' };
  if (tab === 'done') return { title: 'No completed swaps', subtitle: 'Your completed swaps will appear here.' };
  return { title: 'No swap requests', subtitle: 'Sent and received shift swaps will appear here.' };
}

export default function ShiftSwapInboxScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const focusSwapId = route?.params?.swapId || route?.params?.relatedId || '';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [swaps, setSwaps] = useState<SwapRow[]>([]);
  const [tab, setTab] = useState<SwapTab>('all');
  const [busyId, setBusyId] = useState('');
  const [noticeById, setNoticeById] = useState<Record<string, string>>({});
  const [declineForId, setDeclineForId] = useState('');
  const employeeId = String(user?.employeeId || '').trim();
  const swapViewerKey = `${session.authUid || ''}:${normalizeEmployeeId(employeeId) || employeeId}`;
  const activeSwapViewerKeyRef = React.useRef(swapViewerKey);
  activeSwapViewerKeyRef.current = swapViewerKey;
  const [focusedSwapMissing, setFocusedSwapMissing] = useState(false);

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
    const requestedViewerKey = swapViewerKey;
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setFocusedSwapMissing(false);

      if (!employeeId) {
        if (activeSwapViewerKeyRef.current === requestedViewerKey) setSwaps([]);
        return;
      }

      if (isDemoUser(user)) {
        if (activeSwapViewerKeyRef.current === requestedViewerKey) {
          setSwaps(getDemoSwaps().map((item: any) => normalizeSwap(item.id, item)).sort((a, b) => sortableTime(b) - sortableTime(a)));
        }
        return;
      }

      const normalizedId = normalizeEmployeeId(employeeId) || employeeId;
      const requests = [
        getDocs(query(collection(db, 'swaps'), where('toUserId', '==', employeeId), limit(50))),
        getDocs(query(collection(db, 'swaps'), where('fromUserId', '==', employeeId), limit(50))),
        getDocs(query(collection(db, 'swaps'), where('participantIds', 'array-contains', normalizedId), limit(50))),
      ];
      const [receivedSnap, sentSnap, participantSnap] = await Promise.all(requests);
      const byId = new Map<string, SwapRow>();
      receivedSnap.docs.forEach((d) => byId.set(d.id, normalizeSwap(d.id, d.data())));
      sentSnap.docs.forEach((d) => byId.set(d.id, normalizeSwap(d.id, d.data())));
      participantSnap.docs.forEach((d) => byId.set(d.id, normalizeSwap(d.id, d.data())));
      const list = Array.from(byId.values()).sort((a, b) => sortableTime(b) - sortableTime(a));
      if (focusSwapId && !byId.has(String(focusSwapId))) {
        try {
          const linkedSnap = await getDoc(doc(db, 'swaps', String(focusSwapId)));
          if (activeSwapViewerKeyRef.current !== requestedViewerKey) return;
          if (linkedSnap.exists()) {
            const row = normalizeSwap(linkedSnap.id, linkedSnap.data());
            const participants = [row.fromUserId, row.toUserId, ...row.participantIds]
              .map(normalizeEmployeeId).filter(Boolean);
            if (participants.includes(normalizedId)) list.unshift(row);
            else setFocusedSwapMissing(true);
          } else {
            setFocusedSwapMissing(true);
          }
        } catch {
          if (activeSwapViewerKeyRef.current !== requestedViewerKey) return;
          setFocusedSwapMissing(true); // Existing Firestore rules remain the final authority.
        }
      }

      if (focusSwapId) {
        list.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
      }
      if (activeSwapViewerKeyRef.current === requestedViewerKey) setSwaps(list);
    } catch (error) {
      console.log('Swap inbox load error:', error);
      if (activeSwapViewerKeyRef.current === requestedViewerKey) setSwaps([]);
    } finally {
      if (activeSwapViewerKeyRef.current === requestedViewerKey) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  async function acceptSwap(item: SwapRow) {
    if (busyId) return;
    if (isDemoUser(user)) {
      dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: 'approve' });
      setNoticeById((current) => ({ ...current, [item.id]: item.requestShape === 'linked' ? 'Accepted. Waiting for the linked request to complete.' : 'Accepted. Final review is next.' }));
      await loadSwaps(true);
      return;
    }

    setBusyId(item.id);
    setDeclineForId('');
    try {
      const result = await respondToSwap(item.id, 'accept');
      const outcome = String(result?.outcome || '');
      const notice = outcome === 'auto_approved'
        ? 'Approved. Your schedule is updated.'
        : outcome === 'waiting_for_linked_participant'
          ? 'Accepted. One more response is needed.'
          : outcome === 'closed_shift_started'
            ? 'This swap closed because the earliest shift started.'
            : 'Accepted. The request is ready for final review.';
      setNoticeById((current) => ({ ...current, [item.id]: notice }));
      await loadSwaps(true);
    } catch (error) {
      console.log('Accept swap error:', error);
      Alert.alert('Could not accept', 'Refresh the request and try again.');
    } finally {
      setBusyId('');
    }
  }

  async function rejectSwap(item: SwapRow, reason: SwapDeclineReasonCode) {
    if (busyId) return;
    if (isDemoUser(user)) {
      dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: 'reject' });
      setDeclineForId('');
      await loadSwaps(true);
      return;
    }
    setBusyId(item.id);
    try {
      const result = await respondToSwap(item.id, 'reject', reason);
      setDeclineForId('');
      setNoticeById((current) => ({ ...current, [item.id]: result?.outcome === 'closed_shift_started' ? 'This swap closed because the earliest shift started.' : 'Your response has been sent.' }));
      await loadSwaps(true);
    } catch (error) {
      console.log('Reject swap error:', error);
      Alert.alert('Could not decline', 'Refresh the request and try again.');
    } finally {
      setBusyId('');
    }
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

        {!loading && focusedSwapMissing ? (
          <EmptyBox title="Swap unavailable" subtitle="This swap is no longer available to your account." />
        ) : null}

        {loading ? (
          <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 46 }} />
        ) : visibleSwaps.length === 0 ? (
          <EmptyBox title={emptyCopy(tab).title} subtitle={emptyCopy(tab).subtitle} />
        ) : (
          visibleSwaps.map((item) => {
            const receiver = isReceiver(item, employeeId);
            const canRespond = canUserRespond(item, employeeId);
            const busy = busyId === item.id;
            const requestIsLinked = item.requestShape === 'linked';
            const relevantLeg = linkedLegForUser(item, employeeId);
            const requester = isRequester(item, employeeId);
            return (
              <PremiumCard key={item.id} style={focusSwapId === item.id ? StyleSheet.flatten([s.swapCard, s.focusedCard]) : s.swapCard}>
                <View style={s.cardTopRow}>
                  <View style={[s.cardIcon, requestIsLinked && s.cardIconLinked]}>
                    <Ionicons name={requestIsLinked ? 'git-branch-outline' : 'swap-horizontal'} size={18} color={requestIsLinked ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.purple, 'violet')} />
                  </View>
                  <View style={s.cardIdentity}>
                    <View style={s.codeLine}>
                      <Text numberOfLines={1} style={s.cardTitle}>{item.requestCode}</Text>
                      <View style={[s.shapePill, requestIsLinked && s.shapePillLinked]}><Text style={[s.shapePillText, requestIsLinked && s.shapePillTextLinked]}>{requestIsLinked ? 'LINKED' : 'SINGLE'}</Text></View>
                    </View>
                    <Text numberOfLines={1} style={s.cardMeta}>{requestIsLinked ? (requester ? 'Two Smart Swaps · one request' : `Smart Swap from ${item.fromUserName || item.fromUserId}`) : (receiver ? `From ${item.fromUserName || item.fromUserId}` : `To ${item.toUserName || item.toUserId}`)}</Text>
                    <Text numberOfLines={1} style={s.cardTime}>{formatDateTime(item.updatedAt || item.createdAt)}</Text>
                  </View>
                  <View style={s.statusWrap}><StatusBadge status={displayStatus(item, receiver)} highContrast /></View>
                </View>

                {requestIsLinked ? (
                  requester ? <LinkedRequesterCanvas item={item} /> : relevantLeg ? <LinkedReceiverCanvas item={item} leg={relevantLeg} /> : null
                ) : (
                  <SwapExchangeCanvas
                    leftEyebrow={receiver ? 'THEIR SHIFT' : 'MY SHIFT'}
                    leftName={receiver ? (item.fromUserName || item.fromUserId) : 'You'}
                    leftShift={item.yourShiftType}
                    leftDate={item.yourShiftDate}
                    rightEyebrow={receiver ? 'MY SHIFT' : 'THEIR SHIFT'}
                    rightName={receiver ? 'You' : (item.toUserName || item.toUserId)}
                    rightShift={item.colleagueShiftType}
                    rightDate={item.colleagueShiftDate}
                  />
                )}

                {requestIsLinked && <LinkedProgress item={item} />}

                {!!noticeById[item.id] && (
                  <View style={s.noticePanel}>
                    <View style={s.noticeIcon}><Ionicons name="checkmark" size={15} color={appearanceColor(requestExperienceColors.sageText, 'success')} /></View>
                    <Text style={s.noticeText}>{noticeById[item.id]}</Text>
                  </View>
                )}

                {!!item.rejectionReasonLabel && item.status === 'rejected_by_b' && (
                  <View style={s.decisionPanel}>
                    <Ionicons name="information-circle-outline" size={16} color={appearanceColor(requestExperienceColors.coralText, 'accent')} />
                    <Text style={s.decisionText}>Declined · {item.rejectionReasonLabel}</Text>
                  </View>
                )}
                {!!item.operationRejectionReasonLabel && item.status === 'rejected_by_supervisor' && (
                  <View style={s.decisionPanel}>
                    <Ionicons name="information-circle-outline" size={16} color={appearanceColor(requestExperienceColors.coralText, 'accent')} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.decisionText}>Final review · {item.operationRejectionReasonLabel}</Text>
                      {!!item.operationRejectionNote && <Text style={s.decisionNoteText}>{item.operationRejectionNote}</Text>}
                    </View>
                  </View>
                )}

                {!!item.note && (
                  <View style={s.noteRow}>
                    <Ionicons name="create-outline" size={15} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} />
                    <Text style={s.noteText}>{item.note}</Text>
                  </View>
                )}

                <TimelineLog timeline={item.timeline || []} />

                {canRespond ? (
                  <View>
                    <View style={s.actions}>
                      <TouchableOpacity disabled={busy} style={[s.primaryBtn, s.acceptBtn, busy && s.disabledBtn]} onPress={() => acceptSwap(item)} activeOpacity={0.86}>
                        {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="checkmark" size={17} color="#fff" />}
                        <Text style={s.primaryText}>{requestIsLinked ? 'Accept My Part' : 'Accept Swap'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity disabled={busy} style={[s.primaryBtn, s.rejectBtn, busy && s.disabledBtn]} onPress={() => setDeclineForId((current) => current === item.id ? '' : item.id)} activeOpacity={0.86}>
                        <Ionicons name="close" size={17} color={appearanceColor(requestExperienceColors.redText, 'danger')} />
                        <Text style={s.rejectText}>Decline</Text>
                      </TouchableOpacity>
                    </View>
                    {declineForId === item.id && (
                      <DeclineReasonPicker busy={busy} onPick={(code) => rejectSwap(item, code)} onCancel={() => setDeclineForId('')} />
                    )}
                    {busy && (
                      <View style={s.smartCheckMini}>
                        <View style={s.smartCheckPulse}><Ionicons name="sparkles-outline" size={15} color={appearanceColor(colors.purple, 'violet')} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.smartCheckMiniTitle}>Smart Check in progress</Text>
                          <Text style={s.smartCheckMiniSub}>{requestIsLinked ? 'Confirming your linked request safely…' : 'Confirming the latest schedule safely…'}</Text>
                        </View>
                      </View>
                    )}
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

function DeclineReasonPicker({ busy, onPick, onCancel }: { busy: boolean; onPick: (code: SwapDeclineReasonCode) => void; onCancel: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <View style={s.reasonPicker}>
      <View style={s.reasonPickerHead}>
        <View>
          <Text style={s.reasonPickerEyebrow}>DECLINE REASON</Text>
          <Text style={s.reasonPickerTitle}>What works best?</Text>
        </View>
        <TouchableOpacity onPress={onCancel} hitSlop={REQUEST_TOUCH_HIT_SLOP}><Ionicons name="close" size={18} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} /></TouchableOpacity>
      </View>
      <View style={s.reasonChipWrap}>
        {DECLINE_REASONS.map((reason) => (
          <TouchableOpacity key={reason.code} disabled={busy} style={s.reasonChip} onPress={() => onPick(reason.code)} activeOpacity={0.84}>
            <Ionicons name={reason.icon as any} size={14} color={appearanceColor(colors.navy, 'text')} />
            <Text style={s.reasonChipText}>{reason.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function LinkedProgress({ item }: { item: SwapRow }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  const summary = item.responseSummary || {
    required: 2,
    accepted: item.linkedLegs.filter((leg) => leg.responseStatus === 'accepted').length,
    rejected: item.linkedLegs.filter((leg) => leg.responseStatus === 'rejected').length,
    waiting: item.linkedLegs.filter((leg) => leg.responseStatus === 'waiting').length,
  };
  const complete = item.status === 'approved';
  return (
    <View style={s.linkedProgress}>
      <View style={s.linkedProgressTop}>
        <Text style={s.linkedProgressTitle}>{complete ? 'Linked Swap complete' : item.status === 'pending_supervisor' ? 'Both accepted · final review' : `${summary.accepted} of ${summary.required} accepted`}</Text>
        <Text style={s.linkedProgressValue}>{Math.min(summary.accepted, summary.required)}/{summary.required}</Text>
      </View>
      <View style={s.progressTrack}>
        <View style={[s.progressFill, { width: complete ? '100%' : `${Math.max(6, Math.min(100, (summary.accepted / Math.max(1, summary.required)) * 100))}%` }]} />
      </View>
    </View>
  );
}

function LinkedRequesterCanvas({ item }: { item: SwapRow }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <View style={s.linkedCanvas}>
      <View style={s.linkedRoot}>
        <View style={s.avatarRoot}><Text style={s.avatarRootText}>YOU</Text></View>
        <View style={s.linkedRootCopy}>
          <Text style={s.linkedCanvasEyebrow}>LINKED SMART SWAP</Text>
          <Text style={s.linkedRootTitle}>Two swaps · one finish</Text>
        </View>
      </View>
      <View style={s.branchStem} />
      <View style={s.branchRail} />
      <View style={s.linkedBranches}>
        {item.linkedLegs.map((leg) => <LinkedBranch key={leg.legId} leg={leg} />)}
      </View>
    </View>
  );
}

function LinkedBranch({ leg }: { leg: LinkedLeg }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  const accepted = leg.responseStatus === 'accepted';
  const rejected = leg.responseStatus === 'rejected';
  const statusColor = accepted ? requestExperienceColors.sageText : rejected ? requestExperienceColors.redText : colors.purple;
  const statusBg = accepted ? colors.sageSoft : rejected ? colors.coralSoft : colors.purpleSoft;
  return (
    <View style={s.linkedBranchCard}>
      <View style={s.linkedBranchTop}>
        <View style={[s.avatarMini, { backgroundColor: appearance.color(statusBg, accepted ? 'successSoft' : rejected ? 'dangerSoft' : 'violetSoft') }]}><Text style={[s.avatarMiniText, { color: appearance.color(statusColor, accepted ? 'success' : rejected ? 'danger' : 'violet') }]}>{String(leg.legId || '?').slice(0, 1)}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={s.linkedBranchName}>{leg.toUserName || leg.toUserId}</Text>
          <Text style={[s.linkedBranchStatus, { color: appearance.color(statusColor, accepted ? 'success' : rejected ? 'danger' : 'violet') }]}>{accepted ? 'Accepted' : rejected ? 'Declined' : 'Waiting'}</Text>
        </View>
        <Ionicons name={accepted ? 'checkmark-circle' : rejected ? 'close-circle' : 'time-outline'} size={17} color={appearance.color(statusColor, accepted ? 'success' : rejected ? 'danger' : 'violet')} />
      </View>
      <View style={s.branchShiftRow}><Text style={s.branchShiftCode}>{leg.yourShiftCode || leg.yourShiftType}</Text><Ionicons name="arrow-forward" size={13} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} /><Text style={s.branchShiftCode}>{leg.colleagueShiftCode || leg.colleagueShiftType}</Text></View>
      <Text style={s.branchDate}>{formatHumanDate(leg.yourShiftDate, { month: 'short', day: 'numeric' })} ↔ {formatHumanDate(leg.colleagueShiftDate, { month: 'short', day: 'numeric' })}</Text>
    </View>
  );
}

function LinkedReceiverCanvas({ item, leg }: { item: SwapRow; leg: LinkedLeg }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <View style={s.receiverLinkedWrap}>
      <View style={s.privateLinkedBanner}>
        <View style={s.privateLinkedIcon}><Ionicons name="git-branch-outline" size={16} color={appearanceColor(colors.coral, 'accent')} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.privateLinkedTitle}>Your part of a Linked Swap</Text>
          <Text style={s.privateLinkedSub}>Your shift details are shown here. The other response stays private.</Text>
        </View>
      </View>
      <SwapExchangeCanvas
        leftEyebrow="THEIR SHIFT"
        leftName={item.fromUserName || item.fromUserId}
        leftShift={leg.yourShiftCode || leg.yourShiftType}
        leftDate={leg.yourShiftDate}
        rightEyebrow="MY SHIFT"
        rightName="You"
        rightShift={leg.colleagueShiftCode || leg.colleagueShiftType}
        rightDate={leg.colleagueShiftDate}
      />
    </View>
  );
}

function SwapInboxHero({ actionCount, waitingCount, doneCount, onBack, onNew }: { actionCount: number; waitingCount: number; doneCount: number; onBack: () => void; onNew: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <LinearGradient colors={[colors.navy3, colors.navy, '#173E74']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.heroOrbLarge} /><View style={s.heroOrbSmall} />
      <View style={s.heroTopRow}>
        <TouchableOpacity style={s.heroIconBtn} onPress={onBack} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back" activeOpacity={0.86}><Ionicons name="arrow-back" size={20} color="#fff" /></TouchableOpacity>
        <View style={s.heroTitleWrap}>
          <Text style={s.heroKicker}>SHIFT EXCHANGE</Text><Text style={s.heroTitle}>Swap Inbox</Text>
          <Text style={s.heroSubtitle}>{actionCount > 0 ? `${actionCount} request${actionCount === 1 ? '' : 's'} need your response` : 'Single and Linked Smart Swaps in one place'}</Text>
        </View>
        <TouchableOpacity style={s.heroNewBtn} onPress={onNew} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="New shift swap" activeOpacity={0.86}><Ionicons name="add" size={21} color="#fff" /></TouchableOpacity>
      </View>
      <View style={s.heroArt} pointerEvents="none">
        <View style={[s.heroShiftCard, s.heroShiftCardLeft]}><View style={s.heroShiftDot}><Ionicons name="sunny-outline" size={14} color={colors.amber} /></View><View style={s.heroShiftLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View></View>
        <View style={s.heroSwapNode}><Ionicons name="git-branch-outline" size={18} color={colors.purple} /></View>
        <View style={[s.heroShiftCard, s.heroShiftCardRight]}><View style={[s.heroShiftDot, { backgroundColor: colors.purpleSoft }]}><Ionicons name="moon-outline" size={14} color={colors.purple} /></View><View style={s.heroShiftLines}><View style={s.heroLineWide} /><View style={s.heroLineShort} /></View></View>
      </View>
      <View style={s.heroMetrics}><HeroMetric label="Needs Action" value={actionCount} tone="coral" /><HeroMetric label="Waiting" value={waitingCount} tone="purple" /><HeroMetric label="Completed" value={doneCount} tone="sage" /></View>
    </LinearGradient>
  );
}

function HeroMetric({ label, value, tone }: { label: string; value: number; tone: 'coral' | 'purple' | 'sage' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  const fg = tone === 'coral' ? '#FF9C8F' : tone === 'purple' ? '#C7BCFF' : '#A7E2C8';
  return <View style={s.heroMetric}><Text style={[s.heroMetricValue, { color: fg }]}>{value}</Text><Text numberOfLines={1} style={s.heroMetricLabel}>{label}</Text></View>;
}

function TabChip({ label, count = 0, active, onPress }: { label: string; count?: number; active: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <TouchableOpacity style={[s.tab, active && s.tabActive]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} activeOpacity={0.86}>
      <Text numberOfLines={1} style={[s.tabText, active && s.tabTextActive]}>{label}</Text>
      {count > 0 && <View style={[s.tabCount, active && s.tabCountActive]}><Text style={[s.tabCountText, active && s.tabCountTextActive]}>{count}</Text></View>}
    </TouchableOpacity>
  );
}

function SwapExchangeCanvas({ leftEyebrow, leftName, leftShift, leftDate, rightEyebrow, rightName, rightShift, rightDate }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  return (
    <View style={s.exchangeCanvas}>
      <ShiftSide eyebrow={leftEyebrow} name={leftName} shift={leftShift} date={leftDate} tone="purple" />
      <View style={s.exchangeNode}><View style={s.exchangeNodeLine} /><View style={s.exchangeNodeCircle}><Ionicons name="swap-horizontal" size={16} color={appearanceColor(colors.navy, 'text')} /></View><View style={s.exchangeNodeLine} /></View>
      <ShiftSide eyebrow={rightEyebrow} name={rightName} shift={rightShift} date={rightDate} tone="sage" />
    </View>
  );
}

function ShiftSide({ eyebrow, name, shift, date, tone }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  const accent = tone === 'purple' ? colors.purple : requestExperienceColors.sageText;
  const soft = tone === 'purple' ? colors.purpleSoft : colors.sageSoft;
  return (
    <View style={s.shiftSide}>
      <View style={s.shiftSideTop}><Text style={s.shiftEyebrow}>{eyebrow}</Text><View style={[s.shiftDot, { backgroundColor: appearance.color(soft, tone === 'purple' ? 'violetSoft' : 'successSoft') }]}><Ionicons name={String(shift).toLowerCase().includes('night') || String(shift).toUpperCase().startsWith('N') ? 'moon-outline' : 'sunny-outline'} size={13} color={appearance.color(accent, tone === 'purple' ? 'violet' : 'success')} /></View></View>
      <Text numberOfLines={1} style={s.shiftName}>{name}</Text><Text numberOfLines={1} style={[s.shiftType, { color: appearance.color(accent, tone === 'purple' ? 'violet' : 'success') }]}>{shift || 'Shift'}</Text><Text numberOfLines={1} style={s.shiftDate}>{formatHumanDate(date, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
    </View>
  );
}

function TimelineLog({ timeline }: { timeline: any[] }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.swapInbox);
  const s = appearance.styles;
  if (!timeline.length) return null;
  const clean = timeline.slice(-6);
  return (
    <View style={s.timelineBox}>
      <View style={s.timelineHeaderRow}><Text style={s.timelineHeader}>Journey</Text><Text style={s.timelineCount}>{clean.length}</Text></View>
      {clean.map((event, index) => (
        <View key={`${event.step || event.label}_${index}`} style={s.timelineRow}>
          <View style={[s.timelineDot, index === clean.length - 1 && s.timelineDotCurrent]} />
          <View style={s.timelineCopy}><Text style={s.timelineTitle}>{event.label || event.step || 'Updated'}</Text><Text style={s.timelineMeta}>{formatDateTime(event.at)}{event.by ? `  •  ${event.by}` : ''}</Text>{!!event.note && <Text style={s.timelineNote}>{swapTimelineNoteLabel(event.note)}</Text>}</View>
        </View>
      ))}
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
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
  swapCard: { padding: 15, borderRadius: 24 },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardIcon: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  cardIconLinked: { backgroundColor: colors.coralSoft },
  cardIdentity: { flex: 1, minWidth: 0, paddingTop: 1 },
  codeLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', letterSpacing: 0.15 },
  cardMeta: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 3 },
  cardTime: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 1 },
  shapePill: { backgroundColor: colors.purpleSoft, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  shapePillLinked: { backgroundColor: colors.coralSoft },
  shapePillText: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5 },
  shapePillTextLinked: { color: requestExperienceColors.coralText },
  statusWrap: { maxWidth: '38%', alignItems: 'flex-end' },
  exchangeCanvas: { flexDirection: 'row', alignItems: 'stretch', marginTop: 13, backgroundColor: colors.cream, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 8 },
  shiftSide: { flex: 1, minWidth: 0, backgroundColor: '#fff', borderRadius: 15, padding: 10 },
  shiftSideTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  shiftEyebrow: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5 },
  shiftDot: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  shiftName: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 8 },
  shiftType: { fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 4 },
  shiftDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },
  exchangeNode: { width: 34, alignItems: 'center', justifyContent: 'center' },
  exchangeNodeLine: { width: 12, height: 1, backgroundColor: 'rgba(16,33,61,0.12)' },
  exchangeNodeCircle: { width: 30, height: 30, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', marginVertical: 4 },
  linkedCanvas: { marginTop: 13, borderRadius: 22, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, overflow: 'hidden' },
  linkedRoot: { flexDirection: 'row', alignItems: 'center', gap: 9, alignSelf: 'center', paddingHorizontal: 10 },
  avatarRoot: { width: 38, height: 38, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  avatarRootText: { color: '#fff', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4 },
  linkedRootCopy: { minWidth: 0 },
  linkedCanvasEyebrow: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  linkedRootTitle: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 1 },
  branchStem: { width: 2, height: 12, backgroundColor: 'rgba(16,33,61,0.14)', alignSelf: 'center', marginTop: 5 },
  branchRail: { height: 2, backgroundColor: 'rgba(16,33,61,0.14)', marginHorizontal: '23%' },
  linkedBranches: { flexDirection: 'row', gap: 8, marginTop: 6 },
  linkedBranchCard: { flex: 1, minWidth: 0, backgroundColor: '#fff', borderRadius: 16, padding: 10, borderWidth: 1, borderColor: colors.lightBorder },
  linkedBranchTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  avatarMini: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  avatarMiniText: { fontSize: 11, fontWeight: '900' },
  linkedBranchName: { color: colors.text, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  linkedBranchStatus: { fontSize: 10.5, lineHeight: 14, fontWeight: '900', marginTop: 1 },
  branchShiftRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 9 },
  branchShiftCode: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  branchDate: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 4 },
  receiverLinkedWrap: { marginTop: 12 },
  privateLinkedBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, backgroundColor: colors.coralSoft, borderRadius: 16 },
  privateLinkedIcon: { width: 30, height: 30, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  privateLinkedTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  privateLinkedSub: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  linkedProgress: { marginTop: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 15, padding: 10 },
  linkedProgressTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  linkedProgressTitle: { color: colors.text, fontSize: 12, fontWeight: '900', flex: 1 },
  linkedProgressValue: { color: colors.purple, fontSize: 12, fontWeight: '900' },
  progressTrack: { height: 6, backgroundColor: colors.purpleSoft, borderRadius: 99, overflow: 'hidden', marginTop: 7 },
  progressFill: { height: '100%', backgroundColor: colors.purple, borderRadius: 99 },
  noticePanel: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.sageSoft, borderRadius: 14, padding: 10 },
  noticeIcon: { width: 26, height: 26, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  noticeText: { flex: 1, color: requestExperienceColors.sageText, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  decisionPanel: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.coralSoft, borderRadius: 14, padding: 10 },
  decisionText: { flex: 1, color: requestExperienceColors.coralText, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  decisionNoteText: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 3 },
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
  primaryBtn: { flex: 1, minHeight: 46, borderRadius: 16, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  acceptBtn: { backgroundColor: colors.navy },
  rejectBtn: { backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: 'rgba(185,68,58,0.12)' },
  disabledBtn: { opacity: 0.62 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  rejectText: { color: requestExperienceColors.redText, fontSize: 13, fontWeight: '900' },
  reasonPicker: { marginTop: 9, backgroundColor: colors.cream, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  reasonPickerHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  reasonPickerEyebrow: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  reasonPickerTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 1 },
  reasonChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  reasonChip: { minHeight: 36, borderRadius: 13, paddingHorizontal: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 6 },
  reasonChipText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  smartCheckMini: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9, padding: 10, borderRadius: 15, backgroundColor: colors.purpleSoft },
  smartCheckPulse: { width: 30, height: 30, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  smartCheckMiniTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  smartCheckMiniSub: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
});
