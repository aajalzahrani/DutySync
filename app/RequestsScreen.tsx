import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { resolvePremiumWorkflowTone } from './appearance/premiumWorkflowTones';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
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
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, isManagementRole, roleKey, useDutySyncUI } from './DutySyncUI';
import { RequestTimelineEvent, makeTimelineEvent } from './requestTimeline';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { getDemoRequests, getDemoSwaps, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import DutySyncAdBanner from './DutySyncAdBanner';
import { useAppSession } from './session/AppSessionContext';
import { finalizeSwapDecision, type SwapOperationReasonCode } from './swapDecisionService';
import { mutateTrustedWorkflow, workflowVersion } from './notifications/trustedWorkflowService';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import { swapReviewPresentation, swapTimelineNoteLabel } from './swapReviewReason';
import SwapRejectionReasonPanel from './SwapRejectionReasonPanel';

const FILTERS = ['All', 'Vacation Requests', 'Swap Requests', 'Days Off Requests'];
const ACTIVE_REQUEST_STATUSES = ['Pending', 'Pending Employee Response', 'Pending Operation Approval'];

type StaffRequest = {
  id: string;
  r3Revision?: number;
  updatedAt?: any;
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

type SwapLinkedLegRow = {
  legId: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  colleagueShiftDate: string;
  yourShiftType: string;
  colleagueShiftType: string;
  yourShiftCode: string;
  colleagueShiftCode: string;
  responseStatus: string;
  declineReasonLabel: string;
};

type SwapApprovalRow = {
  id: string;
  requestCode: string;
  requestShape: 'single' | 'linked';
  linkedLegs: SwapLinkedLegRow[];
  responseSummary?: { required: number; accepted: number; rejected: number; waiting: number };
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  colleagueShiftDate: string;
  yourShiftType: string;
  colleagueShiftType: string;
  note: string;
  status: string;
  createdAt?: any;
  updatedAt?: any;
  timeline: any[];
  autoApproved: boolean;
  decisionBy: string;
  decisionByRole: string;
  requestMode: string;
  serverValidatedSmartSwap: boolean;
  autoApprovalReason: string;
  operationReviewReason: string;
  operationReviewReasons: string[];
  operationReviewHardReasons: string[];
  autoApprovalEvaluation?: any;
  employeeBResponse: string;
  rejectionReasonLabel: string;
  operationRejectionReasonLabel: string;
  operationRejectionNote: string;
  legacyAcceptanceReconciliation?: any;
};

type SwapQuickView = 'all' | 'action' | 'waiting' | 'completed';
type SwapFilterType = 'all' | 'smart' | 'manual';
type SwapFilterShape = 'all' | 'single' | 'linked';
type SwapFilterApproval = 'all' | 'auto' | 'operation';
type SwapFilterResult = 'all' | 'approved' | 'closed';
type SwapDetailFilters = {
  type: SwapFilterType;
  shape: SwapFilterShape;
  approval: SwapFilterApproval;
  result: SwapFilterResult;
};

const DEFAULT_SWAP_FILTERS: SwapDetailFilters = { type: 'all', shape: 'all', approval: 'all', result: 'all' };

export default function RequestsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const ui = useDutySyncUI();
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
  const [swapQuickView, setSwapQuickView] = useState<SwapQuickView>('all');
  const [swapFilters, setSwapFilters] = useState<SwapDetailFilters>(DEFAULT_SWAP_FILTERS);
  const [swapFiltersOpen, setSwapFiltersOpen] = useState(false);
  const [expandedSwapId, setExpandedSwapId] = useState('');
  const [swapBusyId, setSwapBusyId] = useState('');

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
        .map((item: any) => normalizeSwapApproval(item.id, item))
        .sort(compareSwapCommandRows);
      setSwapApprovals(rows);
      setSwapLoading(false);
      return undefined;
    }

    setSwapLoading(true);
    const swapQuery = query(collection(db, 'swaps'), orderBy('updatedAt', 'desc'), limit(100));
    return onSnapshot(
      swapQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => normalizeSwapApproval(d.id, d.data()))
          .sort(compareSwapCommandRows);
        setSwapApprovals(rows);
        setSwapLoading(false);
      },
      (error) => {
        console.log('Swap command center live update error:', error);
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
            await mutateTrustedWorkflow(session.authUid, {action:status === 'Approved' ? 'request.approve' : 'request.reject',
              entityId:item.id,...workflowVersion(item)});
            await loadRequests();
          } catch (error) {
            console.log('Request decision error:', error);
            Alert.alert('Error', 'Could not update request.');
          }
        },
      },
    ]);
  }

  async function updateSwapApproval(
    item: SwapApprovalRow,
    decision: 'approved' | 'rejected_by_supervisor',
    reasonCode?: SwapOperationReasonCode,
    reasonNote?: string,
  ) {
    if (!canDecideRequests) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }
    if (swapBusyId) return;
    if (item.status !== 'pending_supervisor') {
      Alert.alert('Already updated', 'This swap no longer needs a final review.');
      return;
    }

    const approving = decision === 'approved';
    const action = async () => {
      if (swapBusyId) return;
      setSwapBusyId(item.id);
      try {
        if (isDemoUser(user)) {
          dispatchDemoAction({ type: 'advance_swap', swapId: item.id, decision: approving ? 'approve' : 'reject' });
          setSwapApprovals(getDemoSwaps().map((row: any) => normalizeSwapApproval(row.id, row)).sort(compareSwapCommandRows));
        } else {
          await finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote);
        }
      } catch (error: any) {
        console.log('Swap approval decision error:', error);
        Alert.alert('Could not complete review', error?.message || 'Refresh the request and try again.');
      } finally {
        setSwapBusyId('');
      }
    };

    if (!approving) {
      await action();
      return;
    }

    Alert.alert(
      item.requestShape === 'linked' ? 'Approve Linked Swap?' : 'Approve Shift Swap?',
      item.requestShape === 'linked' ? 'Both linked responses are ready. Approve the complete request?' : 'Approve this shift swap request?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Approve', onPress: action },
      ],
    );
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

  const swapCommandRows = useMemo(() => {
    const value = search.trim().toLowerCase();
    return swapApprovals
      .filter((item) => swapMatchesCommandFilter(item, swapQuickView, swapFilters))
      .filter((item) => {
        if (!value) return true;
        const linkedSearch = item.linkedLegs.flatMap((leg) => [leg.toUserName, leg.toUserId]).join(' ').toLowerCase();
        return item.requestCode.toLowerCase().includes(value)
          || item.fromUserName.toLowerCase().includes(value)
          || item.fromUserId.toLowerCase().includes(value)
          || item.toUserName.toLowerCase().includes(value)
          || item.toUserId.toLowerCase().includes(value)
          || linkedSearch.includes(value);
      })
      .sort(compareSwapCommandRows);
  }, [swapApprovals, swapQuickView, swapFilters, search]);

  const swapCommandStats = useMemo(() => ({
    all: swapApprovals.length,
    action: swapApprovals.filter((item) => item.status === 'pending_supervisor').length,
    waiting: swapApprovals.filter((item) => item.status === 'pending_b').length,
    completed: swapApprovals.filter((item) => swapIsCompleted(item)).length,
  }), [swapApprovals]);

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
                    <Text style={[s.segmentedTabText, requestView === 'swapInbox' && s.segmentedTabTextActive]}>Swap Center</Text>
                  </TouchableOpacity>
                ) : null
              )}
              <TouchableOpacity style={[s.segmentedTab, requestView === 'history' && s.segmentedTabActive]} accessibilityRole="button" accessibilityState={{ selected: requestView === 'history' }} onPress={() => setRequestView('history')} activeOpacity={0.86}>
                <Text style={[s.segmentedTabText, requestView === 'history' && s.segmentedTabTextActive]}>History</Text>
              </TouchableOpacity>
            </View>

            {requestView === 'swapInbox' ? (
              <SwapCommandControls
                stats={swapCommandStats}
                quickView={swapQuickView}
                onQuickView={setSwapQuickView}
                filters={swapFilters}
                onFilters={setSwapFilters}
                filtersOpen={swapFiltersOpen}
                onToggleFilters={() => setSwapFiltersOpen((current) => !current)}
                search={search}
                onSearch={setSearch}
              />
            ) : (
              <>
                <View style={s.createHeadingRow}>
                  <View>
                    <Text style={s.sectionEyebrow}>QUICK REQUEST</Text>
                    <Text style={s.createHeading}>Choose a Request</Text>
                  </View>
                  <View style={s.createHeadingMark}>
                    <Ionicons name="sparkles-outline" size={17} color={appearanceColor(colors.coral, 'accent')} />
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
                        <Ionicons name="swap-horizontal" size={15} color={appearanceColor(colors.purple, 'violet')} />
                      </View>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.swapInboxTitle}>Swap Inbox</Text>
                      <Text style={s.swapInboxSub}>Sent & received shift swaps</Text>
                    </View>
                    <View style={s.rowChevron}>
                      <Ionicons name="chevron-forward" size={17} color={appearanceColor(colors.navy, 'text')} />
                    </View>
                  </TouchableOpacity>
                )}

                {management && (
                  <View style={s.searchWrap}>
                    <Ionicons name="search-outline" size={18} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} />
                    <TextInput
                      value={search}
                      onChangeText={setSearch}
                      placeholder="Search employee name or ID"
                      placeholderTextColor={appearanceColor(requestExperienceColors.mutedText, 'secondary')}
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
              <Text style={s.sectionEyebrow}>{requestView === 'swapInbox' ? 'LIVE DECISION WORKSPACE' : 'REQUEST STREAM'}</Text>
              <Text style={s.listTitle}>{requestView === 'swapInbox' ? 'Swap Center' : requestView === 'history' ? 'Request History' : 'Active Requests'}</Text>
            </View>
            <View style={s.listCountPill}>
              <Text style={s.listCountText}>{requestView === 'swapInbox' ? swapCommandRows.length : filtered.length}</Text>
            </View>
          </View>

          {requestView === 'swapInbox' ? (
            swapLoading ? (
              <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 40 }} />
            ) : swapCommandRows.length === 0 ? (
              <EmptyBox title="No Swaps Found" subtitle="Try another filter, or check back when new swap activity arrives." />
            ) : (
              swapCommandRows.map((item) => (
                <SwapCommandCard
                  key={item.id}
                  item={item}
                  expanded={expandedSwapId === item.id}
                  busy={swapBusyId === item.id}
                  onToggle={() => setExpandedSwapId((current) => current === item.id ? '' : item.id)}
                  onApprove={() => updateSwapApproval(item, 'approved')}
                  onReject={(reasonCode: SwapOperationReasonCode, reasonNote: string) => updateSwapApproval(item, 'rejected_by_supervisor', reasonCode, reasonNote)}
                />
              ))
            )
          ) : loading ? (
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 40 }} />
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
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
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
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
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
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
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
  const { resolved } = usePremiumAppearance();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const toneMap: any = {
    coral: { bg: colors.coralSoft, fg: colors.coral },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  };
  const light = toneMap[tone] || toneMap.coral;
  const statusKind = tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'danger';
  const t = resolvePremiumWorkflowTone(resolved, statusKind, light);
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

function SwapCommandControls({ stats, quickView, onQuickView, filters, onFilters, filtersOpen, onToggleFilters, search, onSearch }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const activeFilterCount = ['type', 'shape', 'approval', 'result'].filter((key) => filters?.[key] && filters[key] !== 'all').length;
  const setFilter = (key: keyof SwapDetailFilters, value: string) => onFilters({ ...filters, [key]: value });
  const clearFilters = () => onFilters(DEFAULT_SWAP_FILTERS);

  return (
    <View>
      <View style={s.swapCommandHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.sectionEyebrow}>SWAP COMMAND CENTER</Text>
          <Text style={s.swapCommandTitle}>Requests at a glance</Text>
          <Text style={s.swapCommandSub}>See what needs you, what is waiting, and what has finished.</Text>
        </View>
        <View style={s.swapCommandPulse}>
          <View style={s.swapCommandPulseDot} />
          <Text style={s.swapCommandPulseText}>LIVE</Text>
        </View>
      </View>

      <View style={s.swapQuickGrid}>
        <SwapQuickViewTile label="All" value={stats.all} icon="apps-outline" tone="blue" active={quickView === 'all'} onPress={() => onQuickView('all')} />
        <SwapQuickViewTile label="Needs Action" value={stats.action} icon="flash-outline" tone="coral" active={quickView === 'action'} onPress={() => onQuickView('action')} />
        <SwapQuickViewTile label="Waiting" value={stats.waiting} icon="time-outline" tone="purple" active={quickView === 'waiting'} onPress={() => onQuickView('waiting')} />
        <SwapQuickViewTile label="Completed" value={stats.completed} icon="checkmark-circle-outline" tone="sage" active={quickView === 'completed'} onPress={() => onQuickView('completed')} />
      </View>

      <View style={s.swapControlRow}>
        <View style={[s.searchWrap, s.swapSearchGrow]}>
          <Ionicons name="search-outline" size={18} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} />
          <TextInput
            value={search}
            onChangeText={onSearch}
            placeholder="Search name, ID or request code"
            placeholderTextColor={appearanceColor(requestExperienceColors.mutedText, 'secondary')}
            style={s.searchInput}
            autoCorrect={false}
          />
        </View>
        <TouchableOpacity style={[s.filterButton, filtersOpen && s.filterButtonActive]} onPress={onToggleFilters} activeOpacity={0.85} accessibilityRole="button" accessibilityState={{ expanded: filtersOpen }}>
          <Ionicons name="options-outline" size={17} color={filtersOpen ? '#fff' : appearanceColor(colors.navy, 'text')} />
          <Text style={[s.filterButtonText, filtersOpen && s.filterButtonTextActive]}>Filters</Text>
          {activeFilterCount > 0 && <View style={[s.filterCount, filtersOpen && s.filterCountActive]}><Text style={[s.filterCountText, filtersOpen && s.filterCountTextActive]}>{activeFilterCount}</Text></View>}
        </TouchableOpacity>
      </View>

      {activeFilterCount > 0 && !filtersOpen && (
        <View style={s.activeFilterRail}>
          {filters.type !== 'all' && <ActiveFilterPill label={filters.type === 'smart' ? 'Smart' : 'Manual'} onClear={() => setFilter('type', 'all')} />}
          {filters.shape !== 'all' && <ActiveFilterPill label={filters.shape === 'linked' ? 'Linked' : 'Single'} onClear={() => setFilter('shape', 'all')} />}
          {filters.approval !== 'all' && <ActiveFilterPill label={filters.approval === 'auto' ? 'Auto Approval' : 'Operation Approval'} onClear={() => setFilter('approval', 'all')} />}
          {filters.result !== 'all' && <ActiveFilterPill label={filters.result === 'approved' ? 'Approved' : 'Closed'} onClear={() => setFilter('result', 'all')} />}
        </View>
      )}

      {filtersOpen && (
        <View style={s.filterSheet}>
          <View style={s.filterSheetHead}>
            <View>
              <Text style={s.filterSheetEyebrow}>REFINE VIEW</Text>
              <Text style={s.filterSheetTitle}>Show the requests you need</Text>
            </View>
            {activeFilterCount > 0 && <TouchableOpacity onPress={clearFilters} hitSlop={REQUEST_TOUCH_HIT_SLOP}><Text style={s.clearFilterText}>Clear all</Text></TouchableOpacity>}
          </View>
          <FilterChoiceRow title="Type" value={filters.type} choices={[['all', 'All Types'], ['smart', 'Smart'], ['manual', 'Manual']]} onChange={(value: string) => setFilter('type', value)} />
          <FilterChoiceRow title="Shape" value={filters.shape} choices={[['all', 'All Shapes'], ['single', 'Single'], ['linked', 'Linked']]} onChange={(value: string) => setFilter('shape', value)} />
          <FilterChoiceRow title="Approval" value={filters.approval} choices={[['all', 'Any Approval'], ['auto', 'Auto'], ['operation', 'Operation']]} onChange={(value: string) => setFilter('approval', value)} />
          <FilterChoiceRow title="Result" value={filters.result} choices={[['all', 'Any Result'], ['approved', 'Approved'], ['closed', 'Closed']]} onChange={(value: string) => setFilter('result', value)} />
        </View>
      )}
    </View>
  );
}

function SwapQuickViewTile({ label, value, icon, tone, active, onPress }: any) {
  const { resolved } = usePremiumAppearance();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const palette: any = {
    coral: { bg: colors.coralSoft, fg: requestExperienceColors.coralText },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
    sage: { bg: colors.sageSoft, fg: requestExperienceColors.sageText },
  };
  const selected = resolvePremiumWorkflowTone(resolved,
    tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : tone === 'coral' ? 'danger' : 'info',
    palette[tone] || palette.blue);
  return (
    <TouchableOpacity style={[s.swapQuickTile, active && s.swapQuickTileActive]} onPress={onPress} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: active }}>
      <View style={[s.swapQuickIcon, { backgroundColor: active ? 'rgba(255,255,255,0.13)' : selected.bg }]}><Ionicons name={icon} size={15} color={active ? '#fff' : selected.fg} /></View>
      <Text style={[s.swapQuickValue, active && s.swapQuickValueActive]}>{value}</Text>
      <Text numberOfLines={1} style={[s.swapQuickLabel, active && s.swapQuickLabelActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ActiveFilterPill({ label, onClear }: { label: string; onClear: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  return (
    <TouchableOpacity style={s.activeFilterPill} onPress={onClear} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel={`Remove ${label} filter`}>
      <Text style={s.activeFilterPillText}>{label}</Text><Ionicons name="close" size={13} color={appearanceColor(colors.purple, 'violet')} />
    </TouchableOpacity>
  );
}

function FilterChoiceRow({ title, value, choices, onChange }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  return (
    <View style={s.filterChoiceSection}>
      <Text style={s.filterChoiceTitle}>{title}</Text>
      <View style={s.filterChoiceRail}>
        {choices.map(([key, label]: [string, string]) => (
          <TouchableOpacity key={key} style={[s.filterChoice, value === key && s.filterChoiceActive]} onPress={() => onChange(key)} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ selected: value === key }}>
            <Text style={[s.filterChoiceText, value === key && s.filterChoiceTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function SwapCommandCard({ item, expanded, busy, onToggle, onApprove, onReject }: any) {
  const { resolved } = usePremiumAppearance();
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const [rejectOpen, setRejectOpen] = useState(false);
  const smart = isSmartSwap(item);
  const linked = item.requestShape === 'linked';
  const review = swapReviewPresentation(item);
  const timeline = canonicalSwapTimeline(item.timeline || []);
  const needsAction = item.status === 'pending_supervisor';
  const status = swapStatusLabel(item);
  const statusVisual = resolvePremiumWorkflowTone(resolved,
    needsAction ? 'danger' : item.autoApproved ? 'success' : 'neutral',
    { bg: needsAction ? colors.coralSoft : item.autoApproved ? colors.sageSoft : colors.cream2,
      fg: needsAction ? requestExperienceColors.coralText : item.autoApproved ? requestExperienceColors.sageText : colors.navy });
  const statusTone = statusVisual.fg;
  const statusBg = statusVisual.bg;
  const declineLabel = item.operationRejectionReasonLabel || item.rejectionReasonLabel;

  return (
    <PremiumCard style={StyleSheet.flatten([s.requestCard, needsAction && s.swapActionCard])}>
      <View style={needsAction ? s.cardAccentCoral : linked ? s.cardAccentPurple : s.cardAccentBlue} />
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: resolvePremiumWorkflowTone(resolved,
          linked ? 'danger' : smart ? 'violet' : 'info',
          { bg: linked ? colors.coralSoft : smart ? colors.purpleSoft : colors.blueSoft,
            fg: linked ? colors.coral : smart ? colors.purple : colors.blue }).iconBg }]}>
          <Ionicons name={linked ? 'git-branch-outline' : smart ? 'sparkles-outline' : 'swap-horizontal-outline'} size={19} color={linked ? appearanceColor(colors.coral, 'accent') : smart ? appearanceColor(colors.purple, 'violet') : appearanceColor(colors.blue, 'info')} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={s.swapCodeTitleRow}>
            <Text numberOfLines={1} style={s.cardTitle}>{item.requestCode || 'Shift Swap'}</Text>
            <View style={[s.swapShapeTag, linked && s.swapShapeTagLinked]}><Text style={[s.swapShapeTagText, linked && s.swapShapeTagTextLinked]}>{linked ? 'LINKED' : 'SINGLE'}</Text></View>
          </View>
          <Text numberOfLines={1} style={s.cardSub}>{linked ? `${item.fromUserName || item.fromUserId} · 2 linked exchanges` : `${item.fromUserName || item.fromUserId} ↔ ${item.toUserName || item.toUserId}`}</Text>
          <Text numberOfLines={1} style={s.swapCardTimestamp}>{formatDateTime(item.updatedAt || item.createdAt)}</Text>
        </View>
        <View style={[s.swapStatusBadge, { backgroundColor: statusBg }]}><Text style={[s.swapStatusBadgeText, { color: statusTone }]}>{status}</Text></View>
      </View>

      <View style={s.swapBadgeRail}>
        <SwapMicroBadge icon={smart ? 'sparkles-outline' : 'hand-left-outline'} label={smart ? 'Smart' : 'Manual'} tone={smart ? 'purple' : 'blue'} />
        <SwapMicroBadge icon={linked ? 'git-branch-outline' : 'swap-horizontal-outline'} label={linked ? 'Linked' : 'Single'} tone={linked ? 'coral' : 'blue'} />
        {item.autoApproved && <SwapMicroBadge icon="shield-checkmark-outline" label="Auto Approved" tone="sage" />}
      </View>

      {linked ? <LinkedCommandCanvas item={item} /> : (
        <View style={s.exchangeRail}>
          <View style={s.exchangeSide}>
            <Text style={s.exchangeLabel}>EMPLOYEE A</Text>
            <Text numberOfLines={2} style={s.exchangeName}>{item.fromUserName || item.fromUserId || 'Employee'}</Text>
            <Text numberOfLines={1} style={s.exchangeValue}>{item.yourShiftType || 'Shift'}</Text>
            <Text style={s.exchangeDate}>{formatHumanDate(item.yourShiftDate, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
          </View>
          <View style={s.exchangeNode}><Ionicons name="swap-horizontal" size={15} color={colors.white} /></View>
          <View style={[s.exchangeSide, { alignItems: 'flex-end' }]}>
            <Text style={s.exchangeLabel}>EMPLOYEE B</Text>
            <Text numberOfLines={2} style={[s.exchangeName, s.exchangeNameRight]}>{item.toUserName || item.toUserId || 'Employee'}</Text>
            <Text numberOfLines={1} style={s.exchangeValue}>{item.colleagueShiftType || 'Shift'}</Text>
            <Text style={s.exchangeDate}>{formatHumanDate(item.colleagueShiftDate, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
          </View>
        </View>
      )}

      {needsAction && review && (
        <View style={s.swapReasonPanel}>
          <View style={s.swapReasonIcon}><Ionicons name="information-circle-outline" size={17} color={appearanceColor(colors.coral, 'accent')} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.swapReasonEyebrow}>WHY FINAL REVIEW</Text>
            <Text style={s.swapReasonTitle}>{review.title}</Text>
            <Text style={s.swapReasonDetail}>{review.detail}</Text>
          </View>
        </View>
      )}

      {!needsAction && item.autoApproved && (
        <View style={[s.swapReasonPanel, s.swapReasonPanelSuccess]}>
          <View style={[s.swapReasonIcon, { backgroundColor: resolvePremiumWorkflowTone(resolved, 'success', { bg: colors.sageSoft, fg: requestExperienceColors.sageText }).iconBg }]}><Ionicons name="shield-checkmark-outline" size={17} color={appearanceColor(requestExperienceColors.sageText, 'success')} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.swapReasonEyebrow, { color: appearanceColor(requestExperienceColors.sageText, 'success') }]}>SMART APPROVAL</Text>
            <Text style={s.swapReasonTitle}>Approved automatically</Text>
            <Text style={s.swapReasonDetail}>The latest eligibility, schedule, work & rest, and coverage checks passed.</Text>
          </View>
        </View>
      )}

      {!!declineLabel && (item.status === 'rejected_by_b' || item.status === 'rejected_by_supervisor') && (
        <View style={s.swapDecisionReasonPanel}>
          <Ionicons name="information-circle-outline" size={16} color={appearanceColor(requestExperienceColors.coralText, 'accent')} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.swapDecisionReasonEyebrow}>{item.status === 'rejected_by_b' ? 'EMPLOYEE RESPONSE' : 'FINAL REVIEW'}</Text>
            <Text style={s.swapDecisionReasonText}>{declineLabel}</Text>
            {item.status === 'rejected_by_supervisor' && !!item.operationRejectionNote && (
              <Text style={s.swapDecisionReasonNote}>{item.operationRejectionNote}</Text>
            )}
          </View>
        </View>
      )}

      {!!item.note && <Text style={s.notes} numberOfLines={expanded ? undefined : 2}>{item.note}</Text>}

      <View style={s.swapCardFooter}>
        <TouchableOpacity style={s.detailsButton} onPress={onToggle} hitSlop={REQUEST_TOUCH_HIT_SLOP} activeOpacity={0.84} accessibilityRole="button" accessibilityState={{ expanded }}>
          <Ionicons name={expanded ? 'chevron-up' : 'git-branch-outline'} size={14} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.detailsButtonText}>{expanded ? 'Hide Journey' : 'View Journey'}</Text>
        </TouchableOpacity>
        {needsAction && (
          <View style={s.actionsCompact}>
            <TouchableOpacity disabled={busy} style={[s.actionCompact, s.swapApproveAction, busy && s.actionDisabled]} onPress={onApprove} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button">
              {busy ? <ActivityIndicator size="small" color={appearanceColor(requestExperienceColors.sageText, 'success')} /> : <Ionicons name="checkmark" size={15} color={appearanceColor(requestExperienceColors.sageText, 'success')} />}
              <Text style={[s.actionText, { color: appearanceColor(requestExperienceColors.sageText, 'success') }]}>Approve</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} style={[s.actionCompact, s.swapRejectAction, busy && s.actionDisabled]} onPress={() => setRejectOpen((current) => !current)} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityState={{ expanded: rejectOpen }}>
              <Ionicons name="close" size={15} color={appearanceColor(requestExperienceColors.redText, 'danger')} />
              <Text style={[s.actionText, { color: appearanceColor(requestExperienceColors.redText, 'danger') }]}>Decline</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {needsAction && rejectOpen && (
        <SwapRejectionReasonPanel
          swap={item}
          busy={busy}
          onCancel={() => setRejectOpen(false)}
          onSubmit={(code, note) => { setRejectOpen(false); onReject(code, note); }}
        />
      )}

      {expanded && <SwapJourney timeline={timeline.visible} suppressedAccepted={0} decisionBy={item.decisionBy} decisionByRole={item.decisionByRole} />}
    </PremiumCard>
  );
}

function LinkedCommandCanvas({ item }: { item: SwapApprovalRow }) {
  const { resolved } = usePremiumAppearance();
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const summary = item.responseSummary || {
    required: 2,
    accepted: item.linkedLegs.filter((leg) => leg.responseStatus === 'accepted').length,
    rejected: item.linkedLegs.filter((leg) => leg.responseStatus === 'rejected').length,
    waiting: item.linkedLegs.filter((leg) => leg.responseStatus === 'waiting').length,
  };
  return (
    <View style={s.linkedCommandCanvas}>
      <View style={s.linkedCommandRoot}>
        <View style={s.linkedCommandAvatar}><Text style={s.linkedCommandAvatarText}>A</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.linkedCommandEyebrow}>REQUESTER</Text>
          <Text numberOfLines={1} style={s.linkedCommandRootName}>{item.fromUserName || item.fromUserId}</Text>
        </View>
        <View style={s.linkedCommandProgress}><Text style={s.linkedCommandProgressText}>{Math.min(summary.accepted, summary.required)}/{summary.required}</Text></View>
      </View>
      <View style={s.linkedCommandStem} /><View style={s.linkedCommandRail} />
      <View style={s.linkedCommandLegs}>
        {item.linkedLegs.map((leg, index) => {
          const state = String(leg.responseStatus || 'waiting').toLowerCase();
          const accepted = state === 'accepted';
          const rejected = state === 'rejected';
          const legVisual = resolvePremiumWorkflowTone(resolved,
            accepted ? 'success' : rejected ? 'danger' : 'violet',
            { bg: accepted ? colors.sageSoft : rejected ? colors.coralSoft : colors.purpleSoft,
              fg: accepted ? requestExperienceColors.sageText : rejected ? requestExperienceColors.redText : colors.purple });
          const tone = legVisual.fg;
          const bg = legVisual.iconBg;
          return (
            <View key={`${leg.legId}_${index}`} style={s.linkedCommandLegCard}>
              <View style={s.linkedCommandLegTop}>
                <View style={[s.linkedCommandLegAvatar, { backgroundColor: bg }]}><Text style={[s.linkedCommandLegAvatarText, { color: tone }]}>{leg.legId || (index === 0 ? 'B' : 'C')}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={s.linkedCommandLegName}>{leg.toUserName || leg.toUserId}</Text>
                  <Text style={[s.linkedCommandLegStatus, { color: tone }]}>{accepted ? 'Accepted' : rejected ? 'Declined' : 'Waiting'}</Text>
                </View>
              </View>
              <View style={s.linkedCommandShiftRail}>
                <Text numberOfLines={1} style={s.linkedCommandShiftCode}>{leg.yourShiftCode || leg.yourShiftType || 'Shift'}</Text>
                <Ionicons name="arrow-forward" size={12} color={appearanceColor(requestExperienceColors.mutedText, 'secondary')} />
                <Text numberOfLines={1} style={s.linkedCommandShiftCode}>{leg.colleagueShiftCode || leg.colleagueShiftType || 'Shift'}</Text>
              </View>
              <Text numberOfLines={1} style={s.linkedCommandDate}>{formatHumanDate(leg.yourShiftDate, { month: 'short', day: 'numeric' })} ↔ {formatHumanDate(leg.colleagueShiftDate, { month: 'short', day: 'numeric' })}</Text>
              {!!leg.declineReasonLabel && <Text numberOfLines={2} style={s.linkedCommandDeclineReason}>{leg.declineReasonLabel}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}


function SwapMicroBadge({ icon, label, tone }: any) {
  const { resolved } = usePremiumAppearance();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const palette: any = {
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
    sage: { bg: colors.sageSoft, fg: requestExperienceColors.sageText },
    coral: { bg: colors.coralSoft, fg: requestExperienceColors.coralText },
  };
  const selected = resolvePremiumWorkflowTone(resolved,
    tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : tone === 'coral' ? 'danger' : 'info',
    palette[tone] || palette.blue);
  return (
    <View style={[s.swapMicroBadge, { backgroundColor: selected.bg }]}>
      <Ionicons name={icon} size={12} color={selected.fg} />
      <Text style={[s.swapMicroBadgeText, { color: selected.fg }]}>{label}</Text>
    </View>
  );
}

function SwapJourney({ timeline, suppressedAccepted, decisionBy, decisionByRole }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  return (
    <View style={s.swapJourney}>
      <View style={s.swapJourneyHeader}>
        <View>
          <Text style={s.swapJourneyEyebrow}>REQUEST JOURNEY</Text>
          <Text style={s.swapJourneyTitle}>Progress & decision history</Text>
        </View>
        <View style={s.swapJourneyCount}><Text style={s.swapJourneyCountText}>{timeline.length}</Text></View>
      </View>

      {timeline.length ? timeline.map((event: any, index: number) => (
        <View key={`${event?.step || event?.label || 'event'}_${index}`} style={s.swapTimelineRow}>
          <View style={s.swapTimelineRail}>
            <View style={[s.swapTimelineDot, index === timeline.length - 1 && s.swapTimelineDotCurrent]} />
            {index < timeline.length - 1 && <View style={s.swapTimelineLine} />}
          </View>
          <View style={s.swapTimelineCopy}>
            <Text style={s.swapTimelineTitle}>{event?.label || event?.step || 'Updated'}</Text>
            <Text style={s.swapTimelineMeta}>{formatDateTime(event?.at)}{event?.by ? `  •  ${event.by}` : ''}</Text>
            {!!event?.note && <Text style={s.swapTimelineNote}>{swapTimelineNoteLabel(event.note)}</Text>}
          </View>
        </View>
      )) : <Text style={s.swapTimelineEmpty}>No timeline events were stored for this request.</Text>}

      {!!decisionBy && (
        <View style={s.swapDecisionAudit}>
          <Text style={s.swapDecisionAuditLabel}>Completed by</Text>
          <Text style={s.swapDecisionAuditValue}>{decisionBy}{decisionByRole ? `  •  ${decisionByRole}` : ''}</Text>
        </View>
      )}
    </View>
  );
}

function RequestCard({ item, management, onDetails, onApprove, onReject }: any) {
  const { resolved } = usePremiumAppearance();
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  const type = displayType(item.requestType);
  const periodInfo = item.startDate ? getPeriodForDate(new Date(`${item.startDate}T00:00:00`)) : null;
  const range = [formatHumanDate(item.startDate, { month: 'short', day: 'numeric' }), formatHumanDate(item.endDate, { month: 'short', day: 'numeric', year: 'numeric' })]
    .filter((v) => v && v !== 'Not available')
    .join(' – ');
  const typeVisual = resolvePremiumWorkflowTone(resolved,
    type.includes('Swap') ? 'violet' : type.includes('Off') ? 'info' : 'success',
    type.includes('Swap') ? { bg: colors.purpleSoft, fg: colors.purple }
      : type.includes('Off') ? { bg: colors.blueSoft, fg: colors.blue }
      : { bg: colors.sageSoft, fg: colors.sage });
  const tone = { ...typeVisual,
    icon: type.includes('Swap') ? 'swap-horizontal-outline' : type.includes('Off') ? 'leaf-outline' : 'airplane-outline',
    accent: type.includes('Swap') ? s.cardAccentPurple : type.includes('Off') ? s.cardAccentBlue : s.cardAccentSage };

  return (
    <PremiumCard style={s.requestCard}>
      <View style={tone.accent} />
      <View style={s.cardHead}>
        <View style={[s.typeBadgeIcon, { backgroundColor: tone.iconBg }]}>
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
          <Ionicons name="swap-horizontal-outline" size={13} color={appearanceColor(colors.purple, 'violet')} />
          <Text numberOfLines={1} style={s.swapProgressText}>{cleanSwapStatus(item.employeeBResponse, item.operationDecision)}</Text>
        </View>
      )}
      {!!item.notes && <Text numberOfLines={1} style={s.notes}>{item.notes}</Text>}

      <View style={s.cardFooter}>
        <TouchableOpacity style={s.detailsButton} onPress={onDetails} hitSlop={REQUEST_TOUCH_HIT_SLOP} activeOpacity={0.84}>
          <Text style={s.detailsButtonText}>View Details</Text>
          <Ionicons name="arrow-forward" size={14} color={appearanceColor(colors.navy, 'text')} />
        </TouchableOpacity>
        {management && String(item.status).toLowerCase().includes('pending') && (
          <View style={s.inlineDecisionActions}>
            <TouchableOpacity style={[s.iconDecisionButton, { backgroundColor: resolvePremiumWorkflowTone(resolved, 'success', { bg: colors.sageSoft, fg: colors.sage }).bg }]} onPress={onApprove} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityLabel="Approve request" accessibilityRole="button">
              <Ionicons name="checkmark" size={17} color={appearanceColor(colors.sage, 'success')} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.iconDecisionButton, { backgroundColor: resolvePremiumWorkflowTone(resolved, 'danger', { bg: colors.coralSoft, fg: colors.red }).bg }]} onPress={onReject} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityLabel="Reject request" accessibilityRole="button">
              <Ionicons name="close" size={17} color={appearanceColor(colors.red, 'danger')} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </PremiumCard>
  );
}

function CompactFact({ label, value }: { label: string; value: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/RequestsScreen.tsx']);
  return (
    <View style={s.compactFact}>
      <Text style={s.compactFactLabel}>{label}</Text>
      <Text numberOfLines={1} style={s.compactFactValue}>{value}</Text>
    </View>
  );
}

function normalizeSwapApproval(id: string, raw: any): SwapApprovalRow {
  const requestShape: 'single' | 'linked' = String(raw?.requestShape || '').toLowerCase() === 'linked' ? 'linked' : 'single';
  const linkedLegs: SwapLinkedLegRow[] = requestShape === 'linked' && Array.isArray(raw?.linkedLegs)
    ? raw.linkedLegs.slice(0, 2).map((leg: any, index: number) => ({
      legId: String(leg?.legId || (index === 0 ? 'B' : 'C')),
      toUserId: String(leg?.toUserId || ''),
      toUserName: String(leg?.toUserName || `Employee ${index === 0 ? 'B' : 'C'}`),
      yourShiftDate: String(leg?.yourShiftDate || ''),
      colleagueShiftDate: String(leg?.colleagueShiftDate || ''),
      yourShiftType: String(leg?.yourShiftType || ''),
      colleagueShiftType: String(leg?.colleagueShiftType || ''),
      yourShiftCode: String(leg?.yourShiftCode || ''),
      colleagueShiftCode: String(leg?.colleagueShiftCode || ''),
      responseStatus: String(leg?.responseStatus || 'waiting').toLowerCase(),
      declineReasonLabel: String(leg?.declineReasonLabel || ''),
    }))
    : [];
  return {
    id,
    requestCode: String(raw?.requestCode || (requestShape === 'linked' ? `LS-${id.slice(-4).toUpperCase()}` : `SS-${id.slice(-4).toUpperCase()}`)),
    requestShape,
    linkedLegs,
    responseSummary: raw?.responseSummary && typeof raw.responseSummary === 'object' ? {
      required: Number(raw.responseSummary.required || 2),
      accepted: Number(raw.responseSummary.accepted || 0),
      rejected: Number(raw.responseSummary.rejected || 0),
      waiting: Number(raw.responseSummary.waiting || 0),
    } : undefined,
    fromUserId: String(raw?.fromUserId || ''),
    fromUserName: String(raw?.fromUserName || raw?.employeeAName || ''),
    toUserId: String(raw?.toUserId || ''),
    toUserName: String(raw?.toUserName || raw?.employeeBName || ''),
    yourShiftDate: String(raw?.yourShiftDate || raw?.fromDate || ''),
    colleagueShiftDate: String(raw?.colleagueShiftDate || raw?.toDate || ''),
    yourShiftType: String(raw?.yourShiftType || raw?.fromShiftType || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || raw?.toShiftType || ''),
    note: String(raw?.note || ''),
    status: String(raw?.status || ''),
    createdAt: raw?.createdAt || raw?.submittedAt || null,
    updatedAt: raw?.updatedAt || raw?.decisionAt || raw?.createdAt || raw?.submittedAt || null,
    timeline: Array.isArray(raw?.timeline) ? raw.timeline : [],
    autoApproved: raw?.autoApproved === true,
    decisionBy: String(raw?.decisionBy || raw?.operationDecisionBy || ''),
    decisionByRole: String(raw?.decisionByRole || ''),
    requestMode: String(raw?.requestMode || 'manual'),
    serverValidatedSmartSwap: raw?.serverValidatedSmartSwap === true,
    autoApprovalReason: String(raw?.autoApprovalReason || ''),
    operationReviewReason: String(raw?.operationReviewReason || ''),
    operationReviewReasons: Array.isArray(raw?.operationReviewReasons) ? raw.operationReviewReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    operationReviewHardReasons: Array.isArray(raw?.operationReviewHardReasons) ? raw.operationReviewHardReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    autoApprovalEvaluation: raw?.autoApprovalEvaluation || null,
    employeeBResponse: String(raw?.employeeBResponse || ''),
    rejectionReasonLabel: String(raw?.rejectionReasonLabel || ''),
    operationRejectionReasonLabel: String(raw?.operationRejectionReasonLabel || ''),
    operationRejectionNote: String(raw?.operationRejectionNote || ''),
    legacyAcceptanceReconciliation: raw?.legacyAcceptanceReconciliation || null,
  };
}

function isSmartSwap(item: SwapApprovalRow) {
  return String(item.requestMode || '').toLowerCase() === 'smart' && item.serverValidatedSmartSwap === true;
}

function swapPriority(item: SwapApprovalRow) {
  if (item.status === 'pending_supervisor') return 0;
  if (item.status === 'pending_b') return 1;
  if (item.status === 'approved') return 2;
  if (item.status === 'rejected_by_supervisor' || item.status === 'rejected_by_b' || item.status === 'closed_shift_started') return 3;
  return 4;
}

function compareSwapCommandRows(a: SwapApprovalRow, b: SwapApprovalRow) {
  const priority = swapPriority(a) - swapPriority(b);
  if (priority !== 0) return priority;
  return sortableTime(b.updatedAt || b.createdAt) - sortableTime(a.updatedAt || a.createdAt);
}

function swapIsCompleted(item: SwapApprovalRow) {
  return ['approved', 'rejected_by_supervisor', 'rejected_by_b', 'closed_shift_started', 'cancelled'].includes(item.status);
}

function swapMatchesCommandFilter(item: SwapApprovalRow, quickView: SwapQuickView, filters: SwapDetailFilters) {
  if (quickView === 'action' && item.status !== 'pending_supervisor') return false;
  if (quickView === 'waiting' && item.status !== 'pending_b') return false;
  if (quickView === 'completed' && !swapIsCompleted(item)) return false;

  if (filters.type === 'smart' && !isSmartSwap(item)) return false;
  if (filters.type === 'manual' && isSmartSwap(item)) return false;
  if (filters.shape !== 'all' && item.requestShape !== filters.shape) return false;
  if (filters.approval === 'auto' && !(item.status === 'approved' && item.autoApproved)) return false;
  if (filters.approval === 'operation' && !(item.status === 'approved' && !item.autoApproved)) return false;
  if (filters.result === 'approved' && item.status !== 'approved') return false;
  if (filters.result === 'closed' && !['rejected_by_supervisor', 'rejected_by_b', 'closed_shift_started', 'cancelled'].includes(item.status)) return false;
  return true;
}

function swapStatusLabel(item: SwapApprovalRow) {
  if (item.status === 'pending_supervisor') return 'Needs Action';
  if (item.status === 'pending_b') {
    if (item.requestShape === 'linked' && Number(item.responseSummary?.accepted || 0) > 0) return `${item.responseSummary?.accepted || 0} of ${item.responseSummary?.required || 2} Accepted`;
    return item.requestShape === 'linked' ? 'Waiting for Responses' : 'Waiting for Employee';
  }
  if (item.status === 'approved' && item.autoApproved) return 'Auto Approved';
  if (item.status === 'approved') return 'Approved';
  if (item.status === 'rejected_by_supervisor') return 'Not Approved';
  if (item.status === 'rejected_by_b') return 'Declined';
  if (item.status === 'closed_shift_started') return 'Closed';
  return item.status || 'Updated';
}

function canonicalSwapTimeline(timeline: any[]) {
  let acceptedSeen = false;
  let suppressedAccepted = 0;
  const visible = (Array.isArray(timeline) ? timeline : []).filter((event) => {
    const step = String(event?.step || '').trim().toLowerCase();
    const label = String(event?.label || '').trim().toLowerCase();
    const accepted = step === 'employee_accepted' || label === 'employee accepted';
    if (!accepted) return true;
    if (!acceptedSeen) {
      acceptedSeen = true;
      return true;
    }
    suppressedAccepted += 1;
    return false;
  });
  return { visible, suppressedAccepted };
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
    r3Revision: Number.isSafeInteger(raw?.r3Revision) ? raw.r3Revision : 0,
    updatedAt: raw?.updatedAt ?? null,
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

const baseScreenStyles = StyleSheet.create({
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
  swapCommandHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 11 },
  swapCommandTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  swapCommandSub: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  swapCommandPulse: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.sageSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 6 },
  swapCommandPulseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: requestExperienceColors.sageText },
  swapCommandPulseText: { color: requestExperienceColors.sageText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5 },
  swapMetricRail: { flexDirection: 'row', gap: 6, marginBottom: 2 },
  swapMetric: { flex: 1, minWidth: 0, minHeight: 60, borderRadius: 15, paddingHorizontal: 8, paddingVertical: 8 },
  swapMetricTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  swapMetricValue: { fontSize: 16, lineHeight: 19, fontWeight: '900' },
  swapMetricLabel: { color: colors.text, fontSize: 10.5, lineHeight: 13, fontWeight: '900', marginTop: 5 },

  swapActionCard: { borderWidth: 1, borderColor: 'rgba(255,111,97,0.20)' },
  cardAccentCoral: { position: 'absolute', left: 0, top: 17, bottom: 17, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.coral },
  swapStatusBadge: { maxWidth: 118, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  swapStatusBadgeText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', textAlign: 'center' },
  swapBadgeRail: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  swapMicroBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5 },
  swapMicroBadgeText: { fontSize: 11.5, fontWeight: '900' },
  swapReasonPanel: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: 15, padding: 10, marginTop: 9, backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: 'rgba(255,111,97,0.12)' },
  swapReasonPanelSuccess: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.12)' },
  swapReasonIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.66)' },
  swapReasonEyebrow: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  swapReasonTitle: { color: colors.text, fontSize: 13.5, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  swapReasonDetail: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  swapCardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  swapApproveAction: { backgroundColor: colors.sageSoft },
  swapRejectAction: { backgroundColor: colors.coralSoft },
  actionDisabled: { opacity: 0.55 },

  swapJourney: { marginTop: 11, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingTop: 11 },
  swapJourneyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  swapJourneyEyebrow: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.75 },
  swapJourneyTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 2 },
  swapJourneyCount: { minWidth: 28, height: 27, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  swapJourneyCountText: { color: colors.purple, fontSize: 11.5, fontWeight: '900' },
  swapTimelineRow: { flexDirection: 'row', gap: 9, minHeight: 48 },
  swapTimelineRail: { width: 14, alignItems: 'center' },
  swapTimelineDot: { width: 8, height: 8, borderRadius: 4, marginTop: 4, backgroundColor: colors.sage },
  swapTimelineDotCurrent: { backgroundColor: colors.coral },
  swapTimelineLine: { flex: 1, width: 1, marginVertical: 3, backgroundColor: 'rgba(16,33,61,0.10)' },
  swapTimelineCopy: { flex: 1, minWidth: 0, paddingBottom: 8 },
  swapTimelineTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  swapTimelineMeta: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 2 },
  swapTimelineNote: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  swapTimelineEmpty: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', paddingVertical: 7 },
  swapLegacyAuditNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, borderRadius: 12, backgroundColor: colors.coralSoft, padding: 9, marginTop: 4 },
  swapLegacyAuditText: { flex: 1, color: requestExperienceColors.coralText, fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  swapDecisionAudit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: colors.cream2, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 8, marginTop: 7 },
  swapDecisionAuditLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900' },
  swapDecisionAuditValue: { flex: 1, color: colors.text, fontSize: 11.5, fontWeight: '900', textAlign: 'right' },

  swapQuickGrid: { flexDirection: 'row', gap: 7, marginBottom: 10 },
  swapQuickTile: { flex: 1, minWidth: 0, minHeight: 78, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 9, justifyContent: 'space-between' },
  swapQuickTileActive: { backgroundColor: colors.navy, borderColor: colors.navy, ...shadow.soft },
  swapQuickIcon: { width: 27, height: 27, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  swapQuickValue: { color: colors.text, fontSize: 18, lineHeight: 21, fontWeight: '900', marginTop: 4 },
  swapQuickValueActive: { color: '#fff' },
  swapQuickLabel: { color: requestExperienceColors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '900', marginTop: 1 },
  swapQuickLabelActive: { color: 'rgba(255,255,255,0.82)' },
  swapControlRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 2 },
  swapSearchGrow: { flex: 1, marginTop: 0, minWidth: 0 },
  filterButton: { minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  filterButtonActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterButtonText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  filterButtonTextActive: { color: '#fff' },
  filterCount: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  filterCountActive: { backgroundColor: 'rgba(255,255,255,0.16)' },
  filterCountText: { color: colors.purple, fontSize: 10.5, fontWeight: '900' },
  filterCountTextActive: { color: '#fff' },
  activeFilterRail: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  activeFilterPill: { minHeight: 30, borderRadius: 999, backgroundColor: colors.purpleSoft, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  activeFilterPillText: { color: colors.purple, fontSize: 11.5, fontWeight: '900' },
  filterSheet: { marginTop: 10, backgroundColor: colors.cream, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 12 },
  filterSheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 2 },
  filterSheetEyebrow: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.75 },
  filterSheetTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 2 },
  clearFilterText: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', paddingVertical: 4 },
  filterChoiceSection: { marginTop: 10 },
  filterChoiceTitle: { color: requestExperienceColors.mutedText, fontSize: 10.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.55, marginBottom: 6 },
  filterChoiceRail: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChoice: { minHeight: 34, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  filterChoiceActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterChoiceText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  filterChoiceTextActive: { color: '#fff' },
  swapCodeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swapShapeTag: { backgroundColor: colors.blueSoft, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3 },
  swapShapeTagLinked: { backgroundColor: colors.coralSoft },
  swapShapeTagText: { color: colors.blue, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  swapShapeTagTextLinked: { color: requestExperienceColors.coralText },
  swapCardTimestamp: { color: requestExperienceColors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 1 },
  swapDecisionReasonPanel: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 14, padding: 10, marginTop: 9, backgroundColor: colors.coralSoft },
  swapDecisionReasonEyebrow: { color: requestExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.65 },
  swapDecisionReasonText: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  swapDecisionReasonNote: { color: requestExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 4 },
  linkedCommandCanvas: { marginTop: 10, borderRadius: 18, backgroundColor: '#FBF9FF', borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  linkedCommandRoot: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center', minWidth: '68%', maxWidth: '92%' },
  linkedCommandAvatar: { width: 34, height: 34, borderRadius: 13, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  linkedCommandAvatarText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  linkedCommandEyebrow: { color: requestExperienceColors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.65 },
  linkedCommandRootName: { color: colors.text, fontSize: 12.5, fontWeight: '900', marginTop: 1 },
  linkedCommandProgress: { minWidth: 31, height: 27, borderRadius: 10, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  linkedCommandProgressText: { color: colors.purple, fontSize: 11, fontWeight: '900' },
  linkedCommandStem: { alignSelf: 'center', width: 2, height: 11, backgroundColor: 'rgba(16,33,61,0.12)', marginTop: 5 },
  linkedCommandRail: { height: 2, backgroundColor: 'rgba(16,33,61,0.12)', marginHorizontal: '24%' },
  linkedCommandLegs: { flexDirection: 'row', gap: 7, marginTop: 6 },
  linkedCommandLegCard: { flex: 1, minWidth: 0, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 9 },
  linkedCommandLegTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linkedCommandLegAvatar: { width: 27, height: 27, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  linkedCommandLegAvatarText: { fontSize: 10.5, fontWeight: '900' },
  linkedCommandLegName: { color: colors.text, fontSize: 11, lineHeight: 14, fontWeight: '900' },
  linkedCommandLegStatus: { fontSize: 10, fontWeight: '900', marginTop: 1 },
  linkedCommandShiftRail: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  linkedCommandShiftCode: { maxWidth: '42%', color: colors.navy, fontSize: 11, fontWeight: '900' },
  linkedCommandDate: { color: requestExperienceColors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '800', marginTop: 4 },
  linkedCommandDeclineReason: { color: requestExperienceColors.coralText, fontSize: 10, lineHeight: 14, fontWeight: '800', marginTop: 5 },


});
const s = baseScreenStyles;
