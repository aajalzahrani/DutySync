import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDoc, arrayUnion, collection, doc, getDocs, limit, onSnapshot, query, serverTimestamp, updateDoc, where, Timestamp, orderBy } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { getPeriodForDate } from './usePeriodCalculation';
import { AppHeader, EmptyBox, PremiumCard, StatusBadge, formatHumanDate, isManagementRole, roleKey, ui } from './DutySyncUI';
import { RequestTimelineEvent, makeTimelineEvent } from './requestTimeline';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { getDemoRequests, isDemoUser } from './demoData';
import DutySyncAdBanner from './DutySyncAdBanner';
import { applyApprovedSwapToSchedule } from './swapSchedule';

const FILTERS = ['All', 'Vacation Requests', 'Swap Requests', 'Days OFF Requests'];
const ACTIVE_REQUEST_STATUSES = ['Pending', 'Pending Employee Response', 'Pending Operation Approval'];

type StaffRequest = {
  id: string;
  requestType: string;
  employeeId: string;
  employeeName: string;
  status: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  notes: string;
  createdAt?: any;
  swapWithName?: string;
  employeeBResponse?: string;
  operationDecision?: string;
  decisionBy?: string;
  decisionDate?: any;
  rejectionReason?: string;
  timeline?: RequestTimelineEvent[];
};

type RequestView = 'active' | 'swapInbox' | 'history';

type SwapApprovalRow = {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  colleagueShiftDate: string;
  yourShiftType: string;
  colleagueShiftType: string;
  status: string;
  createdAt?: any;
};

export default function RequestsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const requestRoleKey = String(user?.role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const normalizedRole = roleKey(user?.role);
  const canDecideRequests = ['owner', 'operation', 'operations', 'ops'].includes(requestRoleKey);
  const management = isManagementRole(user?.role);
  const [requests, setRequests] = useState<StaffRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [requestView, setRequestView] = useState<RequestView>('active');
  const [swapApprovals, setSwapApprovals] = useState<SwapApprovalRow[]>([]);
  const [swapLoading, setSwapLoading] = useState(false);

  useEffect(() => {
    if (requestView === 'swapInbox') return subscribeSwapApprovals();
    if (requestView === 'history') {
      loadRequests();
      return undefined;
    }
    return subscribeActiveRequests();
  }, [user?.employeeId, user?.role, requestView]);

  function subscribeActiveRequests() {
    if (isDemoUser(user)) {
      setRequests(getDemoRequests().map((item: any) => normalizeRequest(item.id, item)));
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    let unsubs: Array<() => void> = [];
    const sourceMaps = new Map<number, Map<string, StaffRequest>>();

    const publish = () => {
      const merged = new Map<string, StaffRequest>();
      sourceMaps.forEach((source) => source.forEach((row, id) => merged.set(id, row)));
      const rows = Array.from(merged.values())
        .filter(isActiveRequest)
        .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
        .slice(0, 120);
      setRequests(rows);
      setLoading(false);
    };

    async function start() {
      try {
        setLoading(true);
        setRequests([]);
        const liveQueries: any[] = [];

        if (normalizedRole === 'line_manager') {
          const employeeIds = await loadManagedEmployeeIds(user, true);
          chunkIds(employeeIds, 30).forEach((ids) => {
            if (ids.length) liveQueries.push(query(collection(db, 'requests'), where('employeeId', 'in', ids), limit(80)));
          });
        } else if (management) {
          ACTIVE_REQUEST_STATUSES.forEach((status) => {
            liveQueries.push(query(collection(db, 'requests'), where('status', '==', status), limit(60)));
          });
        } else {
          liveQueries.push(query(collection(db, 'requests'), where('employeeId', '==', user?.employeeId || ''), orderBy('createdAt', 'desc'), limit(50)));
        }

        if (cancelled) return;
        if (!liveQueries.length) {
          setRequests([]);
          setLoading(false);
          return;
        }

        unsubs = liveQueries.map((requestQuery, index) => onSnapshot(
          requestQuery,
          (snap) => {
            sourceMaps.set(index, new Map(snap.docs.map((d) => [d.id, normalizeRequest(d.id, d.data())])));
            publish();
          },
          (error) => {
            console.log('Requests live update error:', error);
            setLoading(false);
          },
        ));
      } catch (error) {
        console.log('Requests live setup error:', error);
        setRequests([]);
        setLoading(false);
      }
    }

    start();
    return () => {
      cancelled = true;
      unsubs.forEach((unsub) => unsub());
    };
  }

  function subscribeSwapApprovals() {
    if (!canDecideRequests || isDemoUser(user)) {
      setSwapApprovals([]);
      setSwapLoading(false);
      return undefined;
    }

    setSwapLoading(true);
    const swapQuery = query(collection(db, 'swaps'), where('status', '==', 'pending_supervisor'), limit(60));
    return onSnapshot(
      swapQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => normalizeSwapApproval(d.id, d.data()))
          .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
        setSwapApprovals(rows);
        setSwapLoading(false);
      },
      (error) => {
        console.log('Swap approvals live update error:', error);
        setSwapApprovals([]);
        setSwapLoading(false);
      },
    );
  }

  async function loadRequests() {
    try {
      setLoading(true);
      if (isDemoUser(user)) {
        setRequests(getDemoRequests().map((item: any) => normalizeRequest(item.id, item)));
        return;
      }
      if (normalizedRole === 'line_manager') {
        const employeeIds = await loadManagedEmployeeIds(user, true);
        if (!employeeIds.length) {
          setRequests([]);
          return;
        }
        const snaps = await Promise.all(
          chunkIds(employeeIds).map((ids) => getDocs(query(collection(db, 'requests'), where('employeeId', 'in', ids), limit(80))))
        );
        const rows = snaps
          .flatMap((snap) => snap.docs.map((d) => normalizeRequest(d.id, d.data())))
          .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
          .slice(0, 120);
        setRequests(rows);
        return;
      }

      const requestQuery = management
        ? query(collection(db, 'requests'), orderBy('createdAt', 'desc'), limit(80))
        : query(collection(db, 'requests'), where('employeeId', '==', user?.employeeId || ''), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(requestQuery);
      setRequests(snap.docs.map((d) => normalizeRequest(d.id, d.data())));
    } catch (error) {
      console.log('Requests load error:', error);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }

  async function updateStatus(item: StaffRequest, status: 'Approved' | 'Rejected') {
    if (isDemoUser(user)) {
      Alert.alert('Demo mode', 'This is sample data. Sign in with your account to take action.');
      return;
    }
    Alert.alert(status === 'Approved' ? 'Approve Request' : 'Reject Request', `Set this request as ${status}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status,
        style: status === 'Rejected' ? 'destructive' : 'default',
        onPress: async () => {
          try {
            const decisionBy = user?.fullName || user?.employeeId || user?.id || 'Operation';
            const decisionDate = new Date().toISOString();
            const timelineEntry = makeTimelineEvent(
              status === 'Approved' ? 'approved' : 'rejected',
              status,
              decisionBy,
            );
            const baseTimeline = item.timeline?.length
              ? item.timeline
              : [{ step: 'submitted', label: 'Submitted', at: item.createdAt || null, by: item.employeeName || item.employeeId || '' }];
            const updates = {
              status,
              decisionBy,
              decisionDate,
              updatedAt: decisionDate,
              timeline: [...baseTimeline, timelineEntry],
            };
            await updateDoc(doc(db, 'requests', item.id), updates);

            const notificationTitle = status === 'Approved' ? 'Request Approved' : 'Request Rejected';
            const notificationMessage = status === 'Approved'
              ? 'Your request has been approved by Operation.'
              : 'Your request has been rejected by Operation.';

            await addDoc(collection(db, 'notifications'), {
              userId: item.employeeId,
              employeeId: item.employeeId,
              employeeDocId: item.employeeId,
              title: notificationTitle,
              message: notificationMessage,
              type: 'request',
              targetType: 'request',
              targetId: item.id,
              requestId: item.id,
              status,
              isRead: false,
              createdAt: Timestamp.now(),
            });

            
            setRequests((prev) => prev.map((r) => (r.id === item.id ? { ...r, ...updates } : r)));
          } catch (error) {
            console.log('Request decision error:', error);
            Alert.alert('Error', 'Could not update request.');
          }
        },
      },
    ]);
  }

  async function updateSwapApproval(item: SwapApprovalRow, decision: 'approved' | 'rejected_by_supervisor') {
    if (!canDecideRequests) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }

    const approving = decision === 'approved';
    Alert.alert(approving ? 'Approve swap?' : 'Reject swap?', approving ? 'This will approve the swap request.' : 'This will reject the swap request.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: approving ? 'Approve' : 'Reject',
        style: approving ? 'default' : 'destructive',
        onPress: async () => {
          try {
            if (approving) await applyApprovedSwapToSchedule(item, user);
            const actorName = user?.fullName || user?.employeeName || user?.employeeId || 'Operation';
            await updateDoc(doc(db, 'swaps', item.id), {
              status: decision,
              operationDecision: approving ? 'Approved by Operation' : 'Rejected by Operation',
              operationDecisionBy: actorName,
              operationDecisionAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              timeline: arrayUnion({
                step: approving ? 'operation_approved' : 'operation_rejected',
                label: approving ? 'Operation Approved' : 'Operation Rejected',
                by: actorName,
                at: new Date().toISOString(),
              }),
            });
            setSwapApprovals((prev) => prev.filter((row) => row.id !== item.id));
          } catch (error) {
            console.log('Swap approval decision error:', error);
            Alert.alert('Error', 'Could not update swap request.');
          }
        },
      },
    ]);
  }

  const filtered = useMemo(() => {
    const value = search.trim().toLowerCase();
    return requests.filter((item) => {
      const type = displayType(item.requestType);
      const filterMatch = filter === 'All'
        || (filter === 'Vacation Requests' && type === 'Vacation Request')
        || (filter === 'Swap Requests' && type === 'Shift Swap Request')
        || (filter === 'Days OFF Requests' && type === 'Days OFF Request');
      const searchMatch = !value
        || item.employeeName.toLowerCase().includes(value)
        || item.employeeId.toLowerCase().includes(value);
      return filterMatch && searchMatch;
    });
  }, [requests, filter, search]);

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 150 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <AppHeader title="Requests" subtitle="Track and manage requests" user={user} />

          {management && (
            <View style={s.searchWrap}>
              <Ionicons name="search-outline" size={18} color={colors.mutedText} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search by employee name, ID"
                placeholderTextColor={colors.mutedText}
                style={s.searchInput}
                autoCorrect={false}
              />
            </View>
          )}

          <View style={s.viewTabs}>
            <TouchableOpacity style={[s.viewTab, requestView === 'active' && s.viewTabOn]} onPress={() => setRequestView('active')} activeOpacity={0.85}>
              <Text style={[s.viewTabText, requestView === 'active' && s.viewTabTextOn]}>Active</Text>
            </TouchableOpacity>
            {canDecideRequests && (
              <TouchableOpacity style={[s.viewTab, requestView === 'swapInbox' && s.viewTabOn]} onPress={() => setRequestView('swapInbox')} activeOpacity={0.85}>
                <Text style={[s.viewTabText, requestView === 'swapInbox' && s.viewTabTextOn]}>Swap Inbox</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[s.viewTab, requestView === 'history' && s.viewTabOn]} onPress={() => setRequestView('history')} activeOpacity={0.85}>
              <Text style={[s.viewTabText, requestView === 'history' && s.viewTabTextOn]}>History</Text>
            </TouchableOpacity>
          </View>

          {requestView !== 'swapInbox' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chipsContent}>
              {FILTERS.map((item) => (
                <TouchableOpacity key={item} style={[s.chip, filter === item && s.chipActive]} onPress={() => setFilter(item)} activeOpacity={0.85}>
                  <Text numberOfLines={1} style={[s.chipText, filter === item && s.chipTextActive]}>{item}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {requestView !== 'swapInbox' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.typeScroll} contentContainerStyle={s.typeContent}>
              <RequestTypeTile icon="airplane-outline" title="Vacation" subtitle="" tone="sage" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'vacation' })} />
              <RequestTypeTile icon="swap-horizontal-outline" title="Shift Swap" subtitle="" tone="purple" onPress={() => navigation.navigate('SwapRequest', { user })} />
              <RequestTypeTile icon="leaf-outline" title="Days OFF" subtitle="" tone="blue" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'days_off' })} />
            </ScrollView>
          )}

          {requestView !== 'swapInbox' && (
            <TouchableOpacity style={s.swapInboxCard} activeOpacity={0.86} onPress={() => navigation.navigate('SwapInbox', { user })}>
              <View style={s.swapInboxIcon}>
                <Ionicons name="mail-unread-outline" size={21} color={colors.purple} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.swapInboxTitle}>Shift Swap Inbox</Text>
                <Text style={s.swapInboxSub}>Reply to swap requests sent to you.</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
            </TouchableOpacity>
          )}

          {requestView === 'swapInbox' ? (
            <>
              <Text style={s.listTitle}>Swap Approval Inbox</Text>
              {swapLoading ? (
                <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
              ) : swapApprovals.length === 0 ? (
                <EmptyBox title="No pending swaps" subtitle="Accepted swap requests waiting for Operation approval will appear here." />
              ) : (
                swapApprovals.map((item) => (
                  <SwapApprovalCard
                    key={item.id}
                    item={item}
                    onApprove={() => updateSwapApproval(item, 'approved')}
                    onReject={() => updateSwapApproval(item, 'rejected_by_supervisor')}
                  />
                ))
              )}
            </>
          ) : (
            <>
              <Text style={s.listTitle}>{requestView === 'history' ? 'Request History' : 'Active Requests'}</Text>

              {loading ? (
                <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
              ) : filtered.length === 0 ? (
                <EmptyBox title="No requests found" subtitle="Requests will appear here after submission." />
              ) : (
                filtered.map((item) => (
                  <RequestCard
                    key={item.id}
                    item={item}
                    management={canDecideRequests}
                    onDetails={() => navigation.navigate('RequestDetails', { user, request: item })}
                    onApprove={() => updateStatus(item, 'Approved')}
                    onReject={() => updateStatus(item, 'Rejected')}
                  />
                ))
              )}
            </>
          )}

          <DutySyncAdBanner placement="requestsMain" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function sortableTime(value: any) {
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function RequestTypeTile({ icon, title, subtitle, onPress, tone = 'coral' }: any) {
  const toneMap: any = {
    coral: { bg: colors.coralSoft, fg: colors.coral },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  };
  const t = toneMap[tone] || toneMap.coral;
  return (
    <TouchableOpacity style={s.typeTile} onPress={onPress} activeOpacity={0.85}>
      <View style={[s.typeIcon, { backgroundColor: t.bg }]}>
        <Ionicons name={icon} size={22} color={t.fg} />
      </View>
      <Text style={s.typeTitle}>{title}</Text>
      <Text numberOfLines={2} style={s.typeSub}>{subtitle}</Text>
    </TouchableOpacity>
  );
}

function SwapApprovalCard({ item, onApprove, onReject }: any) {
  return (
    <PremiumCard style={s.requestCard}>
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: colors.purpleSoft }]}>
          <Ionicons name="swap-horizontal-outline" size={20} color={colors.purple} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>Shift Swap Approval</Text>
          <Text style={s.cardSub}>{item.fromUserName || item.fromUserId} with {item.toUserName || item.toUserId}</Text>
        </View>
        <StatusBadge status="Pending Operation" />
      </View>
      <View style={s.swapDetailBox}>
        <Text style={s.detailLine}>Requester: {item.yourShiftType || 'Shift'}  {formatHumanDate(item.yourShiftDate, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
        <Text style={s.detailLine}>Receiver: {item.colleagueShiftType || 'Shift'}  {formatHumanDate(item.colleagueShiftDate, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
      </View>
      <View style={s.actions}>
        <TouchableOpacity style={[s.actionBtn, { backgroundColor: colors.sageSoft }]} onPress={onApprove}>
          <Text style={[s.actionText, { color: colors.sage }]}>Approve</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.actionBtn, { backgroundColor: colors.coralSoft }]} onPress={onReject}>
          <Text style={[s.actionText, { color: colors.red }]}>Reject</Text>
        </TouchableOpacity>
      </View>
    </PremiumCard>
  );
}

function RequestCard({ item, management, onDetails, onApprove, onReject }: any) {
  const type = displayType(item.requestType);
  const periodInfo = item.startDate ? getPeriodForDate(new Date(`${item.startDate}T00:00:00`)) : null;
  const range = [formatHumanDate(item.startDate, { month: 'short', day: 'numeric' }), formatHumanDate(item.endDate, { month: 'short', day: 'numeric', year: 'numeric' })]
    .filter((v) => v && v !== 'Not available')
    .join('  ');
  const tone = type.includes('Swap') ? { bg: colors.purpleSoft, fg: colors.purple, icon: 'swap-horizontal-outline' }
    : type.includes('OFF') ? { bg: colors.blueSoft, fg: colors.blue, icon: 'leaf-outline' }
    : { bg: colors.sageSoft, fg: colors.sage, icon: 'airplane-outline' };

  return (
    <PremiumCard style={s.requestCard}>
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: tone.bg }]}>
          <Ionicons name={tone.icon as any} size={20} color={tone.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{type}</Text>
          <Text style={s.cardSub}>{management ? `${item.employeeName || 'Employee'}  ${item.employeeId || 'No ID'}` : (range || formatHumanDate(item.createdAt))}</Text>
        </View>
        <StatusBadge status={item.status} />
      </View>

      <View style={s.compactMeta}>
        {!!periodInfo && <MetaPill label="Period" value={`P${periodInfo.period}  ${periodInfo.year}`} />}
        <MetaPill label="Submitted" value={formatHumanDate(item.createdAt, { month: 'short', day: 'numeric' })} />
        <MetaPill label="Days" value={String(item.totalDays || 0)} />
      </View>

      {!!range && <Text style={s.rangeText}>{range}</Text>}
      {type === 'Shift Swap Request' && <Text style={s.swapText}>{cleanSwapStatus(item.employeeBResponse, item.operationDecision)}</Text>}
      {!!item.notes && <Text numberOfLines={2} style={s.notes}>Notes: {item.notes}</Text>}

      <View style={s.actions}>
        <TouchableOpacity style={s.actionBtn} onPress={onDetails}>
          <Ionicons name="eye-outline" size={16} color={colors.text} />
          <Text style={s.actionText}>View Details</Text>
        </TouchableOpacity>
        {management && String(item.status).toLowerCase().includes('pending') && (
          <>
            <TouchableOpacity style={s.actionBtn} onPress={onApprove}><Text style={[s.actionText, { color: colors.sage }]}>Approve</Text></TouchableOpacity>
            <TouchableOpacity style={s.actionBtn} onPress={onReject}><Text style={[s.actionText, { color: colors.red }]}>Reject</Text></TouchableOpacity>
          </>
        )}
      </View>
    </PremiumCard>
  );
}

function normalizeSwapApproval(id: string, raw: any): SwapApprovalRow {
  return {
    id,
    fromUserId: String(raw?.fromUserId || ''),
    fromUserName: String(raw?.fromUserName || raw?.employeeAName || ''),
    toUserId: String(raw?.toUserId || ''),
    toUserName: String(raw?.toUserName || raw?.employeeBName || ''),
    yourShiftDate: String(raw?.yourShiftDate || raw?.fromDate || ''),
    colleagueShiftDate: String(raw?.colleagueShiftDate || raw?.toDate || ''),
    yourShiftType: String(raw?.yourShiftType || raw?.fromShiftType || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || raw?.toShiftType || ''),
    status: String(raw?.status || ''),
    createdAt: raw?.createdAt || raw?.submittedAt || null,
  };
}

function isActiveRequest(item: StaffRequest) {
  const status = String(item.status || '').toLowerCase();
  if (!status) return true;
  return !status.includes('approved')
    && !status.includes('reject')
    && !status.includes('cancel')
    && !status.includes('closed')
    && !status.includes('done');
}

function MetaPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.metaPill}>
      <Text style={s.metaLabel}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  );
}

function normalizeRequest(id: string, raw: any): StaffRequest {
  const startDate = normalizeDateValue(raw?.startDate || raw?.from || raw?.date || raw?.yourShiftDate || '');
  const endDate = normalizeDateValue(raw?.endDate || raw?.to || raw?.date || raw?.colleagueShiftDate || startDate);
  const employeeId = String(raw?.employeeId || raw?.fromUserId || '');
  const rawNotes = String(raw?.notes || raw?.note || raw?.reason || raw?.message || '').trim();
  const notes = rawNotes && rawNotes !== employeeId ? rawNotes : '';
  return {
    id,
    requestType: String(raw?.requestType || raw?.type || (raw?.fromUserId ? 'Shift Swap Request' : 'Vacation Request')),
    employeeId,
    employeeName: String(raw?.employeeName || raw?.fromUserName || raw?.fullName || raw?.name || ''),
    status: normalizeStatus(raw?.status),
    startDate,
    endDate,
    totalDays: Number(raw?.totalDays || calculateDays(startDate, endDate)),
    notes,
    createdAt: raw?.createdAt || raw?.submittedOn || raw?.submittedAt || null,
    swapWithName: String(raw?.swapWithName || raw?.targetEmployeeName || raw?.employeeBName || raw?.toUserName || ''),
    employeeBResponse: raw?.employeeBResponse || raw?.targetResponse || statusToBResponse(raw?.status) || '',
    operationDecision: raw?.operationDecision || statusToOperation(raw?.status) || '',
    decisionBy: raw?.decisionBy || '',
    decisionDate: raw?.decisionDate || null,
    rejectionReason: raw?.rejectionReason || '',
    timeline: Array.isArray(raw?.timeline) ? raw.timeline : [],
  };
}

function normalizeStatus(status: any) {
  const value = String(status || 'Pending');
  const lower = value.toLowerCase();
  if (lower === 'pending_b') return 'Pending Employee Response';
  if (lower === 'pending_operation') return 'Pending Operation Approval';
  if (lower === 'accepted_by_b') return 'Pending Operation Approval';
  if (lower === 'rejected_by_b') return 'Rejected by Employee';
  if (lower === 'approved') return 'Approved';
  if (lower === 'rejected') return 'Rejected';
  return value;
}
function statusToBResponse(status: any) {
  const lower = String(status || '').toLowerCase();
  if (lower === 'pending_b') return 'Pending Employee Response';
  if (lower === 'rejected_by_b') return 'Rejected by Employee';
  if (lower === 'accepted_by_b' || lower === 'pending_operation') return 'Accepted by Employee';
  return '';
}
function statusToOperation(status: any) {
  const lower = String(status || '').toLowerCase();
  if (lower === 'accepted_by_b' || lower === 'pending_operation') return 'Pending Operation';
  if (lower === 'approved') return 'Approved by Operation';
  if (lower === 'rejected') return 'Rejected by Operation';
  return '';
}

function normalizeDateValue(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value;
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function displayType(type: string) {
  const value = String(type || '').toLowerCase();
  if (value.includes('swap')) return 'Shift Swap Request';
  if (value.includes('off')) return 'Days OFF Request';
  return 'Vacation Request';
}
function cleanSwapStatus(b: string, op: string) {
  const left = b || 'Pending Employee Response';
  const right = op || (left.includes('Accepted') ? 'Pending Operation' : '');
  return right ? `${left}  ${right}` : left;
}

function calculateDays(from: string, to: string) {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1);
}

const s = StyleSheet.create({
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 15, height: 52, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  viewTabs: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 10 },
  viewTab: { flex: 1, minHeight: 46, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, ...shadow.soft },
  viewTabOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  viewTabText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  viewTabTextOn: { color: '#fff' },
  chipsScroll: { marginTop: 14, marginBottom: 12, marginHorizontal: -18 },
  chipsContent: { paddingHorizontal: 18, gap: 9, paddingRight: 30 },
  chip: { minWidth: 40, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff' },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  typeScroll: { marginHorizontal: -18, marginBottom: 18 },
  typeContent: { paddingHorizontal: 22, gap: 14, paddingRight: 28 },
  typeTile: { width: 110, minHeight: 50, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 35, padding: 12, ...shadow.soft },
  typeIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  typeTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  typeSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 5, lineHeight: 16 },
  swapInboxCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 22, padding: 15, marginBottom: 18, ...shadow.soft },
  swapInboxIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  swapInboxTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  swapInboxSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  listTitle: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.4, marginBottom: 12 },
  requestCard: { paddingVertical: 16 },
  cardHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  typeBadgeIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  compactMeta: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 14 },
  metaPill: { backgroundColor: colors.cream2, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
  metaLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  metaValue: { color: colors.text, fontSize: 12, fontWeight: '900', marginTop: 2 },
  rangeText: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 12 },
  swapText: { color: colors.purple, fontSize: 12, fontWeight: '900', marginTop: 8 },
  swapDetailBox: { backgroundColor: colors.cream2, borderRadius: 18, padding: 13, marginTop: 14 },
  detailLine: { color: colors.text, fontSize: 13, fontWeight: '800', lineHeight: 20 },
  notes: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 8, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  actionBtn: { minHeight: 40, borderRadius: 16, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 13 },
  actionText: { color: colors.text, fontSize: 12, fontWeight: '900' },
});
