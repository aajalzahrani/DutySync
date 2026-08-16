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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import { collection, doc, getDocs, limit, onSnapshot, query, where, Timestamp, orderBy } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { getPeriodForDate } from './usePeriodCalculation';
import { EmptyBox, PremiumCard, StatusBadge, formatHumanDate, isManagementRole, roleKey, ui } from './DutySyncUI';
import { RequestTimelineEvent, makeTimelineEvent } from './requestTimeline';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { getDemoRequests, getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import DutySyncAdBanner from './DutySyncAdBanner';
import { useAppSession } from './session/AppSessionContext';
import { finalizeSwapDecision } from './swapDecisionService';
import { buildClientNotificationDocument } from './notifications/notificationDocument';
import { addDoc, updateDoc } from './viewAs/guardedFirestore';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';

const FILTERS = ['All', 'Vacation Requests', 'Swap Requests', 'Days Off Requests'];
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
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const { verificationStatus } = session;
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const requestRoleKey = session.isShowcaseActive
    ? 'operation'
    : String(user?.role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const normalizedRole = roleKey(user?.role);
  const sessionAllowsManagement = isDemoUser(user) || verificationStatus === 'verified';
  const showcaseShiftSwapEnabled = !session.isShowcaseActive || session.showcaseConfig?.features?.shiftSwap === true;
  const canDecideRequests = sessionAllowsManagement && ['owner', 'operation', 'operations', 'ops'].includes(requestRoleKey);
  const management = sessionAllowsManagement && isManagementRole(user?.role);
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
    if (!canDecideRequests || !showcaseShiftSwapEnabled) {
      setSwapApprovals([]);
      setSwapLoading(false);
      return undefined;
    }
    if (isDemoUser(user)) {
      const rows = getDemoSwaps()
        .filter((item: any) => item.status === 'pending_supervisor')
        .map((item: any) => normalizeSwapApproval(item.id, item));
      setSwapApprovals(rows);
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
      Alert.alert(status === 'Approved' ? 'Approve Request' : 'Reject Request', `Set this local showcase request as ${status}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: status,
          style: status === 'Rejected' ? 'destructive' : 'default',
          onPress: () => {
            dispatchDemoAction({ type: 'set_request_status', requestId: item.id, status });
            setRequests(getDemoRequests().map((row: any) => normalizeRequest(row.id, row)));
          },
        },
      ]);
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

            await addDoc(collection(db, 'notifications'), buildClientNotificationDocument({
              recipientEmployeeId: item.employeeId,
              title: notificationTitle,
              body: notificationMessage,
              type: 'request',
              requestId: item.id,
              status,
              createdAt: Timestamp.now(),
            }));

            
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
    Alert.alert(approving ? 'Approve Shift Swap?' : 'Reject Shift Swap?', approving ? 'Approve this shift swap request?' : 'Reject this shift swap request?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: approving ? 'Approve' : 'Reject',
        style: approving ? 'default' : 'destructive',
        onPress: async () => {
          try {
            if (isDemoUser(user)) {
              dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: approving ? 'approve' : 'reject' });
            } else {
              await finalizeSwapDecision(item.id, decision, verificationStatus);
            }
            setSwapApprovals((prev) => prev.filter((row) => row.id !== item.id));
          } catch (error: any) {
            console.log('Swap approval decision error:', error);
            Alert.alert('Error', error?.message || 'Could not update swap request.');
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
        || (filter === 'Days Off Requests' && type === 'Days Off Request');
      const searchMatch = !value
        || item.employeeName.toLowerCase().includes(value)
        || item.employeeId.toLowerCase().includes(value);
      return filterMatch && searchMatch;
    });
  }, [requests, filter, search]);

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[
            ui.scroll,
            {
              paddingBottom: route?.name === 'RequestsTab' && !isPortalPresentation
                ? getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true })
                : 32,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {!isPortalPresentation && <RequestsWorkspaceHero management={management} />}

          <View style={s.workspaceCard}>
            <View style={s.segmentedTabs}>
              <TouchableOpacity style={[s.segmentedTab, requestView === 'active' && s.segmentedTabActive]} accessibilityRole="button" accessibilityState={{ selected: requestView === 'active' }} onPress={() => setRequestView('active')} activeOpacity={0.86}>
                <Text style={[s.segmentedTabText, requestView === 'active' && s.segmentedTabTextActive]}>Active</Text>
              </TouchableOpacity>
              {canDecideRequests && (
                showcaseShiftSwapEnabled ? (
                  <TouchableOpacity style={[s.segmentedTab, requestView === 'swapInbox' && s.segmentedTabActive]} accessibilityRole="button" accessibilityState={{ selected: requestView === 'swapInbox' }} onPress={() => setRequestView('swapInbox')} activeOpacity={0.86}>
                    <Text style={[s.segmentedTabText, requestView === 'swapInbox' && s.segmentedTabTextActive]}>Approvals</Text>
                  </TouchableOpacity>
                ) : null
              )}
              <TouchableOpacity style={[s.segmentedTab, requestView === 'history' && s.segmentedTabActive]} accessibilityRole="button" accessibilityState={{ selected: requestView === 'history' }} onPress={() => setRequestView('history')} activeOpacity={0.86}>
                <Text style={[s.segmentedTabText, requestView === 'history' && s.segmentedTabTextActive]}>History</Text>
              </TouchableOpacity>
            </View>

            {requestView !== 'swapInbox' && (
              <>
                <View style={s.createHeadingRow}>
                  <View>
                    <Text style={s.sectionEyebrow}>QUICK REQUEST</Text>
                    <Text style={s.createHeading}>Choose a Request</Text>
                  </View>
                  <View style={s.createHeadingMark}>
                    <Ionicons name="sparkles-outline" size={17} color={colors.coral} />
                  </View>
                </View>

                <View style={s.typeGrid}>
                  <RequestTypeTile kind="vacation" title="Vacation" tone="sage" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'vacation' })} />
                  {showcaseShiftSwapEnabled && <RequestTypeTile kind="swap" title="Shift Swap" tone="purple" onPress={() => navigation.navigate('SwapRequest', { user })} />}
                  <RequestTypeTile kind="daysOff" title="Days Off" tone="blue" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'days_off' })} />
                </View>

                {showcaseShiftSwapEnabled && (
                  <TouchableOpacity style={s.swapInboxCard} activeOpacity={0.86} onPress={() => navigation.navigate('SwapInbox', { user })}>
                    <View style={s.swapInboxVisual}>
                      <View style={s.swapInboxCardMiniLeft} />
                      <View style={s.swapInboxCardMiniRight} />
                      <View style={s.swapInboxOrbit}>
                        <Ionicons name="swap-horizontal" size={15} color={colors.purple} />
                      </View>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.swapInboxTitle}>Swap Inbox</Text>
                      <Text style={s.swapInboxSub}>Sent & received shift swaps</Text>
                    </View>
                    <View style={s.rowChevron}>
                      <Ionicons name="chevron-forward" size={17} color={colors.navy} />
                    </View>
                  </TouchableOpacity>
                )}

                {management && (
                  <View style={s.searchWrap}>
                    <Ionicons name="search-outline" size={18} color={requestExperienceColors.mutedText} />
                    <TextInput
                      value={search}
                      onChangeText={setSearch}
                      placeholder="Search employee name or ID"
                      placeholderTextColor={requestExperienceColors.mutedText}
                      style={s.searchInput}
                      autoCorrect={false}
                    />
                  </View>
                )}

                <View style={s.filterDivider} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chipsContent}>
                  {FILTERS.filter((item) => showcaseShiftSwapEnabled || item !== 'Swap Requests').map((item) => (
                    <TouchableOpacity key={item} style={[s.chip, filter === item && s.chipActive]} accessibilityRole="button" accessibilityState={{ selected: filter === item }} onPress={() => setFilter(item)} activeOpacity={0.85}>
                      <Text numberOfLines={1} style={[s.chipText, filter === item && s.chipTextActive]}>{requestFilterLabel(item)}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}
          </View>

          <View style={s.listHeaderRow}>
            <View>
              <Text style={s.sectionEyebrow}>{requestView === 'swapInbox' ? 'ACTION CENTER' : 'REQUEST STREAM'}</Text>
              <Text style={s.listTitle}>{requestView === 'swapInbox' ? 'Swap Approvals' : requestView === 'history' ? 'Request History' : 'Active Requests'}</Text>
            </View>
            <View style={s.listCountPill}>
              <Text style={s.listCountText}>{requestView === 'swapInbox' ? swapApprovals.length : filtered.length}</Text>
            </View>
          </View>

          {requestView === 'swapInbox' ? (
            swapLoading ? (
              <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
            ) : swapApprovals.length === 0 ? (
              <EmptyBox title="No Pending Swaps" subtitle="Accepted swaps awaiting an Operation decision will appear here." />
            ) : (
              swapApprovals.map((item) => (
                <SwapApprovalCard
                  key={item.id}
                  item={item}
                  onApprove={() => updateSwapApproval(item, 'approved')}
                  onReject={() => updateSwapApproval(item, 'rejected_by_supervisor')}
                />
              ))
            )
          ) : loading ? (
            <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
          ) : filtered.length === 0 ? (
            <EmptyBox title="No Requests Found" subtitle="Requests will appear here after submission." />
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

function RequestsWorkspaceHero({ management }: { management: boolean }) {
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.requestsHero}
    >
      <View style={s.heroOrbLarge} />
      <View style={s.heroOrbSmall} />
      <View style={s.heroHalo} />

      <View style={s.heroTopRow}>
        <View style={s.heroBrandPill}>
          <View style={s.heroBrandMark}><Text style={s.heroBrandMarkText}>DS</Text></View>
          <Text style={s.heroBrandText}>DutySync</Text>
        </View>
        <View style={s.heroRolePill}>
          <Ionicons name={management ? 'shield-checkmark-outline' : 'person-outline'} size={13} color="#DDEBFF" />
          <Text style={s.heroRoleText}>{management ? 'Management' : 'My Requests'}</Text>
        </View>
      </View>

      <View style={s.heroContentRow}>
        <View style={s.heroCopy}>
          <Text style={s.heroKicker}>REQUEST WORKSPACE</Text>
          <Text style={s.heroTitle}>Requests</Text>
          <Text style={s.heroSubtitle}>Vacation, Days Off & Shift Swap</Text>
        </View>
        <RequestsHeroVisual />
      </View>

      <View style={s.heroCategoryRail}>
        <HeroCategory icon="airplane-outline" label="Vacation" tone="sage" />
        <HeroCategory icon="swap-horizontal-outline" label="Shift Swap" tone="coral" />
        <HeroCategory icon="leaf-outline" label="Days Off" tone="blue" />
      </View>
    </LinearGradient>
  );
}

function RequestsHeroVisual() {
  return (
    <View style={s.heroVisual}>
      <View style={s.heroVisualOrbitOuter} />
      <View style={s.heroVisualOrbitInner} />
      <View style={[s.heroPaper, s.heroPaperBack]}>
        <Ionicons name="leaf-outline" size={16} color="#79A88F" />
        <View style={s.heroPaperLineShort} />
      </View>
      <View style={[s.heroPaper, s.heroPaperMiddle]}>
        <Ionicons name="airplane-outline" size={16} color="#6B8DBB" />
        <View style={s.heroPaperLine} />
      </View>
      <View style={[s.heroPaper, s.heroPaperFront]}>
        <View style={s.heroCalendarTop}>
          <View style={s.heroCalendarDot} />
          <View style={s.heroCalendarDot} />
        </View>
        <View style={s.heroCalendarGrid}>
          <View style={[s.heroCalendarCell, { backgroundColor: 'rgba(60,155,115,0.35)' }]} />
          <View style={s.heroCalendarCell} />
          <View style={[s.heroCalendarCell, { backgroundColor: 'rgba(255,111,97,0.8)' }]} />
          <View style={s.heroCalendarCell} />
          <View style={[s.heroCalendarCell, { backgroundColor: 'rgba(102,81,199,0.55)' }]} />
          <View style={s.heroCalendarCell} />
        </View>
      </View>
      <View style={s.heroSyncNode}>
        <Ionicons name="swap-horizontal" size={20} color={colors.white} />
      </View>
      <View style={s.heroSparkOne} />
      <View style={s.heroSparkTwo} />
    </View>
  );
}

function HeroCategory({ icon, label, tone }: { icon: any; label: string; tone: 'sage' | 'coral' | 'blue' }) {
  const toneColor = tone === 'sage' ? '#B9F0D1' : tone === 'coral' ? '#FF9C8F' : '#A9D8FF';
  const toneBg = tone === 'sage' ? 'rgba(60,155,115,0.18)' : tone === 'coral' ? 'rgba(255,111,97,0.18)' : 'rgba(37,99,235,0.18)';
  return (
    <View style={s.heroCategory}>
      <View style={[s.heroCategoryIcon, { backgroundColor: toneBg }]}>
        <Ionicons name={icon} size={14} color={toneColor} />
      </View>
      <Text style={s.heroCategoryText}>{label}</Text>
    </View>
  );
}

function requestFilterLabel(filter: string) {
  if (filter === 'Vacation Requests') return 'Vacation';
  if (filter === 'Swap Requests') return 'Shift Swap';
  if (filter === 'Days Off Requests') return 'Days Off';
  return 'All';
}

function RequestTypeTile({ kind, title, onPress, tone = 'coral' }: any) {
  const toneMap: any = {
    coral: { bg: colors.coralSoft, fg: colors.coral },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  };
  const t = toneMap[tone] || toneMap.coral;
  return (
    <TouchableOpacity style={s.typeTile} onPress={onPress} activeOpacity={0.86}>
      <View style={[s.typeArt, { backgroundColor: t.bg }]}>
        {kind === 'vacation' ? (
          <>
            <View style={s.vacationSun} />
            <View style={s.vacationHorizon} />
            <Ionicons name="airplane" size={22} color={t.fg} style={s.vacationPlane} />
          </>
        ) : kind === 'swap' ? (
          <>
            <View style={[s.swapMiniShift, s.swapMiniShiftLeft]}><View style={s.swapMiniShiftLine} /></View>
            <View style={[s.swapMiniShift, s.swapMiniShiftRight]}><View style={s.swapMiniShiftLine} /></View>
            <View style={s.swapMiniNode}><Ionicons name="swap-horizontal" size={16} color={colors.white} /></View>
          </>
        ) : (
          <>
            <View style={s.daysOffMoon} />
            <Ionicons name="leaf" size={24} color={t.fg} style={s.daysOffLeaf} />
            <View style={s.daysOffGround} />
          </>
        )}
      </View>
      <View style={s.typeTitleRow}>
        <Text numberOfLines={2} style={s.typeTitle}>{title}</Text>
        <Ionicons name="arrow-forward" size={14} color={t.fg} />
      </View>
    </TouchableOpacity>
  );
}

function SwapApprovalCard({ item, onApprove, onReject }: any) {
  return (
    <PremiumCard style={s.requestCard}>
      <View style={s.cardAccentPurple} />
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: colors.purpleSoft }]}>
          <Ionicons name="swap-horizontal-outline" size={19} color={colors.purple} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardTitle}>Shift Swap</Text>
        </View>
        <StatusBadge status="Pending Operation" highContrast />
      </View>

      <View style={s.exchangeRail}>
        <View style={s.exchangeSide}>
          <Text style={s.exchangeLabel}>REQUESTER</Text>
          <Text numberOfLines={2} style={s.exchangeName}>{item.fromUserName || item.fromUserId || 'Employee'}</Text>
          <Text numberOfLines={1} style={s.exchangeValue}>{item.yourShiftType || 'Shift'}</Text>
          <Text style={s.exchangeDate}>{formatHumanDate(item.yourShiftDate, { month: 'short', day: 'numeric' })}</Text>
        </View>
        <View style={s.exchangeNode}><Ionicons name="swap-horizontal" size={15} color={colors.white} /></View>
        <View style={[s.exchangeSide, { alignItems: 'flex-end' }]}>
          <Text style={s.exchangeLabel}>RECEIVER</Text>
          <Text numberOfLines={2} style={[s.exchangeName, s.exchangeNameRight]}>{item.toUserName || item.toUserId || 'Employee'}</Text>
          <Text numberOfLines={1} style={s.exchangeValue}>{item.colleagueShiftType || 'Shift'}</Text>
          <Text style={s.exchangeDate}>{formatHumanDate(item.colleagueShiftDate, { month: 'short', day: 'numeric' })}</Text>
        </View>
      </View>

      <View style={s.actionsCompact}>
        <TouchableOpacity style={[s.actionCompact, { backgroundColor: colors.sageSoft }]} onPress={onApprove} hitSlop={REQUEST_TOUCH_HIT_SLOP}>
          <Ionicons name="checkmark" size={15} color={colors.sage} />
          <Text style={[s.actionText, { color: requestExperienceColors.sageText }]}>Approve</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.actionCompact, { backgroundColor: colors.coralSoft }]} onPress={onReject} hitSlop={REQUEST_TOUCH_HIT_SLOP}>
          <Ionicons name="close" size={15} color={colors.red} />
          <Text style={[s.actionText, { color: requestExperienceColors.redText }]}>Reject</Text>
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
    .join(' – ');
  const tone = type.includes('Swap') ? { bg: colors.purpleSoft, fg: colors.purple, icon: 'swap-horizontal-outline', accent: s.cardAccentPurple }
    : type.includes('Off') ? { bg: colors.blueSoft, fg: colors.blue, icon: 'leaf-outline', accent: s.cardAccentBlue }
    : { bg: colors.sageSoft, fg: colors.sage, icon: 'airplane-outline', accent: s.cardAccentSage };

  return (
    <PremiumCard style={s.requestCard}>
      <View style={tone.accent} />
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: tone.bg }]}>
          <Ionicons name={tone.icon as any} size={19} color={tone.fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardTitle}>{type.replace(' Request', '')}</Text>
          <Text numberOfLines={1} style={s.cardSub}>
            {management ? `${item.employeeName || 'Employee'}  •  ${item.employeeId || 'No ID'}` : (range || formatHumanDate(item.createdAt))}
          </Text>
        </View>
        <StatusBadge status={item.status} highContrast />
      </View>

      {management && !!range && (
        <View style={s.rangeRail}>
          <Ionicons name="calendar-outline" size={14} color={tone.fg} />
          <Text numberOfLines={1} style={s.rangeRailText}>{range}</Text>
        </View>
      )}

      <View style={s.factRail}>
        {!!periodInfo && <CompactFact label="Period" value={`P${periodInfo.period}`} />}
        <CompactFact label="Submitted" value={formatHumanDate(item.createdAt, { month: 'short', day: 'numeric' })} />
        <CompactFact label="Days" value={String(item.totalDays || 0)} />
      </View>

      {type === 'Shift Swap Request' && (
        <View style={s.swapProgressPill}>
          <Ionicons name="swap-horizontal-outline" size={13} color={colors.purple} />
          <Text numberOfLines={1} style={s.swapProgressText}>{cleanSwapStatus(item.employeeBResponse, item.operationDecision)}</Text>
        </View>
      )}
      {!!item.notes && <Text numberOfLines={1} style={s.notes}>{item.notes}</Text>}

      <View style={s.cardFooter}>
        <TouchableOpacity style={s.detailsButton} onPress={onDetails} hitSlop={REQUEST_TOUCH_HIT_SLOP} activeOpacity={0.84}>
          <Text style={s.detailsButtonText}>View Details</Text>
          <Ionicons name="arrow-forward" size={14} color={colors.navy} />
        </TouchableOpacity>
        {management && String(item.status).toLowerCase().includes('pending') && (
          <View style={s.inlineDecisionActions}>
            <TouchableOpacity style={[s.iconDecisionButton, { backgroundColor: colors.sageSoft }]} onPress={onApprove} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityLabel="Approve request" accessibilityRole="button">
              <Ionicons name="checkmark" size={17} color={colors.sage} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.iconDecisionButton, { backgroundColor: colors.coralSoft }]} onPress={onReject} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityLabel="Reject request" accessibilityRole="button">
              <Ionicons name="close" size={17} color={colors.red} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </PremiumCard>
  );
}

function CompactFact({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.compactFact}>
      <Text style={s.compactFactLabel}>{label}</Text>
      <Text numberOfLines={1} style={s.compactFactValue}>{value}</Text>
    </View>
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
  if (value.includes('off')) return 'Days Off Request';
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
  requestsHero: {
    borderRadius: 30,
    padding: 16,
    marginBottom: 14,
    minHeight: 244,
    overflow: 'hidden',
    ...shadow.soft,
  },
  heroOrbLarge: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    right: -96,
    top: -112,
    backgroundColor: 'rgba(255,111,97,0.17)',
  },
  heroOrbSmall: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    left: -82,
    bottom: -82,
    backgroundColor: 'rgba(102,81,199,0.2)',
  },
  heroHalo: {
    position: 'absolute',
    width: 116,
    height: 116,
    borderRadius: 58,
    right: 22,
    top: 68,
    borderWidth: 1,
    borderColor: 'rgba(169,216,255,0.2)',
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroBrandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  heroBrandMark: { width: 24, height: 24, borderRadius: 9, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  heroBrandMarkText: { color: colors.white, fontSize: 10.5, fontWeight: '900' },
  heroBrandText: { color: colors.white, fontSize: 12, fontWeight: '900' },
  heroRolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  heroRoleText: { color: '#E3ECF8', fontSize: 11, fontWeight: '900' },
  heroContentRow: { minHeight: 126, flexDirection: 'row', alignItems: 'center' },
  heroCopy: { flex: 1, paddingRight: 6 },
  heroKicker: { color: '#FFB1A7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: colors.white, fontSize: 34, lineHeight: 39, fontWeight: '900', letterSpacing: -1.1, marginTop: 3 },
  heroSubtitle: { color: 'rgba(255,255,255,0.84)', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 4, maxWidth: 196 },
  heroVisual: { width: 132, height: 112, marginRight: -2 },
  heroVisualOrbitOuter: { position: 'absolute', width: 102, height: 102, borderRadius: 51, right: 1, top: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroVisualOrbitInner: { position: 'absolute', width: 76, height: 76, borderRadius: 38, right: 14, top: 17, borderWidth: 1, borderColor: 'rgba(255,156,143,0.22)' },
  heroPaper: { position: 'absolute', width: 58, height: 70, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.48)', padding: 8, ...shadow.soft },
  heroPaperBack: { right: 64, top: 30, backgroundColor: '#E8F6EE', transform: [{ rotate: '-9deg' }] },
  heroPaperMiddle: { right: 38, top: 20, backgroundColor: '#E7F6FD', transform: [{ rotate: '7deg' }] },
  heroPaperFront: { right: 12, top: 25, width: 66, height: 74, backgroundColor: '#FFF9F2', transform: [{ rotate: '-2deg' }] },
  heroPaperLine: { height: 4, width: 28, borderRadius: 2, backgroundColor: 'rgba(16,33,61,0.12)', marginTop: 8 },
  heroPaperLineShort: { height: 4, width: 20, borderRadius: 2, backgroundColor: 'rgba(16,33,61,0.12)', marginTop: 8 },
  heroCalendarTop: { flexDirection: 'row', gap: 5, marginBottom: 7 },
  heroCalendarDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.navy },
  heroCalendarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  heroCalendarCell: { width: 12, height: 12, borderRadius: 4, backgroundColor: 'rgba(16,33,61,0.08)' },
  heroSyncNode: { position: 'absolute', right: 2, bottom: 5, width: 39, height: 39, borderRadius: 16, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#173E74', ...shadow.soft },
  heroSparkOne: { position: 'absolute', width: 6, height: 6, borderRadius: 3, right: 108, top: 15, backgroundColor: '#B9F0D1' },
  heroSparkTwo: { position: 'absolute', width: 5, height: 5, borderRadius: 3, right: 0, top: 35, backgroundColor: '#FF9C8F' },
  heroCategoryRail: { flexDirection: 'row', gap: 6, borderRadius: 18, padding: 5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroCategory: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 5, paddingVertical: 5 },
  heroCategoryIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  heroCategoryText: { flexShrink: 1, color: 'rgba(255,255,255,0.92)', fontSize: 11, fontWeight: '900' },

  workspaceCard: { backgroundColor: colors.white, borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, padding: 13, marginBottom: 18, ...shadow.soft },
  segmentedTabs: { flexDirection: 'row', gap: 5, borderRadius: 19, backgroundColor: colors.cream2, padding: 4, marginBottom: 16 },
  segmentedTab: { flex: 1, minHeight: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segmentedTabActive: { backgroundColor: colors.navy, ...shadow.soft },
  segmentedTabText: { color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900', textAlign: 'center' },
  segmentedTabTextActive: { color: colors.white },

  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  createHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  createHeading: { color: colors.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  createHeadingMark: { width: 32, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },

  typeGrid: { flexDirection: 'row', gap: 8 },
  typeTile: { flex: 1, minWidth: 0, minHeight: 119, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, padding: 7, ...shadow.soft },
  typeArt: { height: 68, borderRadius: 16, overflow: 'hidden', position: 'relative' },
  typeTitleRow: { minHeight: 35, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingHorizontal: 3, marginTop: 7 },
  typeTitle: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 17, fontWeight: '900' },
  vacationSun: { position: 'absolute', width: 31, height: 31, borderRadius: 16, right: -4, top: -6, backgroundColor: 'rgba(245,166,35,0.2)' },
  vacationHorizon: { position: 'absolute', left: 8, right: 8, bottom: 15, height: 1, backgroundColor: 'rgba(60,155,115,0.24)', transform: [{ rotate: '-5deg' }] },
  vacationPlane: { position: 'absolute', left: 18, top: 22, transform: [{ rotate: '-18deg' }] },
  swapMiniShift: { position: 'absolute', width: 31, height: 42, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(102,81,199,0.14)', padding: 6 },
  swapMiniShiftLeft: { left: 8, top: 12, transform: [{ rotate: '-7deg' }] },
  swapMiniShiftRight: { right: 8, top: 12, transform: [{ rotate: '7deg' }] },
  swapMiniShiftLine: { height: 4, borderRadius: 2, backgroundColor: 'rgba(102,81,199,0.18)' },
  swapMiniNode: { position: 'absolute', left: '50%', marginLeft: -14, top: 21, width: 28, height: 28, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 2, borderColor: colors.purpleSoft },
  daysOffMoon: { position: 'absolute', width: 36, height: 36, borderRadius: 18, right: 9, top: 8, backgroundColor: 'rgba(26,86,219,0.08)' },
  daysOffLeaf: { position: 'absolute', left: 18, top: 21, transform: [{ rotate: '-18deg' }] },
  daysOffGround: { position: 'absolute', left: 13, right: 13, bottom: 12, height: 2, borderRadius: 1, backgroundColor: 'rgba(26,86,219,0.12)' },

  swapInboxCard: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#FBF9FF', borderWidth: 1, borderColor: 'rgba(102,81,199,0.12)', borderRadius: 19, padding: 10, marginTop: 11 },
  swapInboxVisual: { width: 52, height: 48, position: 'relative' },
  swapInboxCardMiniLeft: { position: 'absolute', width: 27, height: 35, borderRadius: 9, left: 2, top: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(102,81,199,0.13)', transform: [{ rotate: '-8deg' }] },
  swapInboxCardMiniRight: { position: 'absolute', width: 27, height: 35, borderRadius: 9, right: 2, top: 4, backgroundColor: colors.purpleSoft, borderWidth: 1, borderColor: 'rgba(102,81,199,0.13)', transform: [{ rotate: '8deg' }] },
  swapInboxOrbit: { position: 'absolute', width: 27, height: 27, borderRadius: 10, left: 13, top: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(102,81,199,0.12)' },
  swapInboxTitle: { color: colors.text, fontSize: 15.5, fontWeight: '900' },
  swapInboxSub: { color: requestExperienceColors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 2 },
  rowChevron: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },

  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.cream, borderRadius: 16, paddingHorizontal: 12, height: 46, borderWidth: 1, borderColor: colors.lightBorder, marginTop: 12 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  filterDivider: { height: 1, backgroundColor: 'rgba(16,33,61,0.06)', marginTop: 14, marginBottom: 10 },
  chipsScroll: { marginHorizontal: -2 },
  chipsContent: { gap: 7, paddingHorizontal: 2, paddingRight: 12 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  chipTextActive: { color: '#fff' },

  listHeaderRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 2 },
  listTitle: { color: colors.text, fontSize: 22, lineHeight: 27, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 },
  listCountPill: { minWidth: 34, height: 30, paddingHorizontal: 9, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  listCountText: { color: requestExperienceColors.coralText, fontSize: 13, fontWeight: '900' },

  requestCard: { padding: 13, borderRadius: 21, marginBottom: 10, overflow: 'hidden' },
  cardAccentSage: { position: 'absolute', left: 0, top: 17, bottom: 17, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.sage },
  cardAccentPurple: { position: 'absolute', left: 0, top: 17, bottom: 17, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.purple },
  cardAccentBlue: { position: 'absolute', left: 0, top: 17, bottom: 17, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.blue },
  cardHead: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  typeBadgeIcon: { width: 39, height: 39, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900' },
  cardSub: { color: requestExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 2 },
  rangeRail: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.cream, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7, marginTop: 10 },
  rangeRailText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '900' },
  factRail: { flexDirection: 'row', gap: 6, marginTop: 9 },
  compactFact: { flex: 1, minWidth: 0, backgroundColor: colors.cream2, borderRadius: 11, paddingHorizontal: 8, paddingVertical: 6 },
  compactFactLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.25 },
  compactFactValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2 },
  swapProgressPill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: colors.purpleSoft, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6, marginTop: 9 },
  swapProgressText: { flexShrink: 1, color: colors.purple, fontSize: 13, fontWeight: '900' },
  notes: { color: requestExperienceColors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 8, lineHeight: 18 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 9 },
  detailsButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.cream },
  detailsButtonText: { color: colors.navy, fontSize: 13.5, fontWeight: '900' },
  inlineDecisionActions: { flexDirection: 'row', gap: 6 },
  iconDecisionButton: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },

  exchangeRail: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FBF9FF', borderRadius: 15, padding: 10, marginTop: 10 },
  exchangeSide: { flex: 1, minWidth: 0 },
  exchangeLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  exchangeName: { color: colors.text, fontSize: 14, lineHeight: 17, fontWeight: '900', marginTop: 4, minHeight: 34 },
  exchangeNameRight: { textAlign: 'right' },
  exchangeValue: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  exchangeDate: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 1 },
  exchangeNode: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purple },
  actionsCompact: { flexDirection: 'row', gap: 7, marginTop: 9 },
  actionCompact: { minHeight: 40, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 11 },
  actionText: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
});
