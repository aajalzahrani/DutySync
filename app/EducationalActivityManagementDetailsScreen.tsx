import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from './icons/DutySyncIonicons';

import { AppHeader, FieldRow } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import {
  EDUCATIONAL_ATTENDANCE_LABELS,
  EDUCATIONAL_REQUEST_STATUS_LABELS,
} from './educationalActivities/educationalActivityDomain';
import {
  assignEducationalParticipants,
  cancelEducationalEnrollment,
  cancelEducationalSession,
  decideEducationalAttendanceRequest,
  deleteEducationalActivityDraft,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
  loadEducationalActivityBundle,
  loadEducationalSessionOperations,
  loadEducationalActivityReport,
  loadEducationalOperationalOverview,
  loadEducationalNotRegisteredEmployees,
  publishEducationalActivity,
  startEducationalSession,
  endEducationalSession,
  sendEducationalMandatoryAnnouncement,
  updateEducationalManualAttendance,
  updateEducationalActivityStatus,
} from './educationalActivities/educationalActivityService';
import {
  educationalSessionAwaitingClosure,
  normalizeEducationalAttendanceStatus,
  normalizeEducationalRole,
} from './educationalActivities/educationalActivityGovernance';
import {
  educationalReportGeneratedLabel,
  shareEducationalActivityReport,
} from './educationalActivities/educationalActivityReport';
import EducationalPeoplePicker from './educationalActivities/EducationalPeoplePicker';
import { educationalPolicyDefaults } from './educationalActivities/educationalActivityPolicies';
import {
  EducationalActivity,
  EducationalActivityReport,
  EducationalAttendanceRequest,
  EducationalBookingsCursor,
  EducationalBooking,
  EducationalRequestsCursor,
  EducationalSession,
  EducationalPerson,
  EducationalSessionBookingTotals,
  EducationalSessionRequestTotals,
  EducationalOperationalOverview,
  EducationalNotRegisteredPage,
} from './educationalActivities/educationalActivityTypes';
import {
  EducationalButton,
  EducationalAlertModal,
  EducationalEmpty,
  EducationalErrorState,
  EducationalHubSkeleton,
  EducationalLoading,
  EducationalTabs,
  useEducationalStyles,
} from './educationalActivities/EducationalActivitiesUI';
import {
  EducationalActivityCommandHero,
  EducationalOverviewPanel,
} from './educationalActivities/EducationalManagementUI';

type LoadState = 'loading' | 'refreshing' | 'success' | 'error';
type ActionRefreshScope = 'bookings' | 'requests' | 'both' | false;
type ActionRunOptions = {
  apply?: (result: any) => void;
  refreshBundle?: boolean;
  refreshOperational?: boolean;
  refreshOperations?: ActionRefreshScope;
};

export default function EducationalActivityManagementDetailsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  const educationalStyles = useEducationalStyles();
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const activityId = String(route?.params?.activityId || '');
  const entrySource = String(route?.params?.entrySource || '');
  const viewAsReadOnly = appSession.isViewAsActive;
  const routeActivityPreview = route?.params?.activityPreview
    && typeof route.params.activityPreview === 'object'
    ? route.params.activityPreview as EducationalActivity
    : null;
  const [activity, setActivity] = useState<EducationalActivity | null>(routeActivityPreview);
  const [sessions, setSessions] = useState<EducationalSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [bookings, setBookings] = useState<EducationalBooking[]>([]);
  const [requests, setRequests] = useState<EducationalAttendanceRequest[]>([]);
  const [bookingsNextCursor, setBookingsNextCursor] = useState<EducationalBookingsCursor | null>(null);
  const [requestsNextCursor, setRequestsNextCursor] = useState<EducationalRequestsCursor | null>(null);
  const [bookingTotals, setBookingTotals] = useState<EducationalSessionBookingTotals | null>(null);
  const [requestTotals, setRequestTotals] = useState<EducationalSessionRequestTotals | null>(null);
  const [operationsSearch, setOperationsSearch] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [loadState, setLoadState] = useState<LoadState>(routeActivityPreview ? 'refreshing' : 'loading');
  const [loadingOperations, setLoadingOperations] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ title: string; message?: string } | null>(null);
  const [permissions, setPermissions] = useState({
    canManage: false,
    isSpeaker: false,
    isOrganizer: false,
    canCreateDraft: false,
    canPublish: false,
    canOperate: false,
    canViewReport: false,
  });
  const [endSessionId, setEndSessionId] = useState('');
  const [report, setReport] = useState<EducationalActivityReport | null>(null);
  const [assignmentPickerVisible, setAssignmentPickerVisible] = useState(false);
  const [assignmentPeople, setAssignmentPeople] = useState<EducationalPerson[]>([]);
  const [operationalOverview, setOperationalOverview] = useState<EducationalOperationalOverview | null>(null);
  const [loadingOperationalOverview, setLoadingOperationalOverview] = useState(false);
  const [notRegisteredVisible, setNotRegisteredVisible] = useState(false);
  const [notRegisteredPage, setNotRegisteredPage] = useState<EducationalNotRegisteredPage | null>(null);
  const [notRegisteredSearch, setNotRegisteredSearch] = useState('');
  const [notRegisteredAppliedSearch, setNotRegisteredAppliedSearch] = useState('');
  const [loadingNotRegistered, setLoadingNotRegistered] = useState(false);
  const busyRef = useRef('');
  const notRegisteredCoverageTokenRef = useRef('');

  const policy = educationalPolicyDefaults(activity || {});
  const managerReadAccess = permissions.canManage;
  const speakerReadAccess = permissions.isSpeaker;
  const organizerReadAccess = permissions.isOrganizer;
  const owner = normalizeEducationalRole(user?.role) === 'owner' && !viewAsReadOnly;
  const manager = managerReadAccess && !viewAsReadOnly;
  const speaker = speakerReadAccess && !viewAsReadOnly;
  const organizer = organizerReadAccess && !viewAsReadOnly;
  const operationalAccess = permissions.canOperate || managerReadAccess || speakerReadAccess || organizerReadAccess;
  const readOnly = viewAsReadOnly || ['completing', 'completed', 'cancelled'].includes(activity?.status || '');
  const activityOperational = ['published', 'booking_closed', 'in_progress'].includes(activity?.status || '');
  const selectedSession = sessions.find((item) => item.id === selectedSessionId) || sessions[0];
  const selectedSessionReadOnly = readOnly
    || !activityOperational
    || !selectedSession
    || selectedSession.status === 'ending'
    || selectedSession.status === 'cancelled'
    || !['in_progress', 'completed'].includes(selectedSession.status);

  const targetAudienceCount = Math.max(
    Number(notRegisteredPage?.targetAudienceCount
      ?? operationalOverview?.audienceCount
      ?? activity?.audienceSnapshotCount
      ?? 0),
    0,
  );
  const registeredTargetCount = Math.max(
    Number(notRegisteredPage?.registeredCount ?? (
      policy.structureMode === 'multi_session_course'
        ? Number(activity?.registeredEmployeeCount || 0)
        : sessions.reduce((total, item) => (
          total + Math.max(Number(item.bookedCount || 0), 0) + Math.max(Number(item.extraAttendeeCount || 0), 0)
        ), 0)
    )),
    0,
  );
  const notRegisteredCount = Math.max(
    Number(notRegisteredPage?.notRegisteredCount ?? (targetAudienceCount - registeredTargetCount)),
    0,
  );
  const registrationRate = targetAudienceCount > 0
    ? Math.min(Math.round((registeredTargetCount / targetAudienceCount) * 100), 100)
    : 0;
  const waitlistedCount = Math.min(
    Math.max(Number(notRegisteredPage?.waitlistedCount ?? operationalOverview?.waitlistedCount ?? 0), 0),
    notRegisteredCount,
  );

  const load = useCallback(async (force = false) => {
    setLoadState((current) => ['success', 'refreshing'].includes(current) ? 'refreshing' : 'loading');
    try {
      setError('');
      const bundle = await loadEducationalActivityBundle(activityId, user, {
        mode: 'management',
        force,
      });
      setActivity(bundle.activity);
      setSessions(bundle.sessions);
      setPermissions({
        canManage: bundle.permissions.canManage,
        isSpeaker: bundle.permissions.isSpeaker,
        isOrganizer: bundle.permissions.isOrganizer === true,
        canCreateDraft: bundle.permissions.canCreateDraft === true,
        canPublish: bundle.permissions.canPublish === true,
        canOperate: bundle.permissions.canOperate === true,
        canViewReport: bundle.permissions.canViewReport === true,
      });
      setSelectedSessionId((current) => current || bundle.sessions[0]?.id || '');
      setLoadState('success');
    } catch (loadError: any) {
      console.log('Educational activity load error:', loadError); setError('Could not load this activity. Please try again.');
      setLoadState((current) => current === 'refreshing' ? 'success' : 'error');
    } finally {
      setRefreshing(false);
    }
  }, [activityId, user?.authUid, user?.employeeDocumentId, user?.employeeId, user?.role]);

  const loadOperations = useCallback(async (
    scope: 'both' | 'bookings' | 'requests' = 'both',
    append = false,
    bookingsCursor: EducationalBookingsCursor | null = null,
    requestsCursor: EducationalRequestsCursor | null = null,
    sessionIdOverride = '',
  ) => {
    const targetSessionId = sessionIdOverride || selectedSessionId;
    if (!targetSessionId || !operationalAccess) return;
    setLoadingOperations(true);
    try {
      const result = await loadEducationalSessionOperations(targetSessionId, {
        scope,
        bookingsCursor,
        requestsCursor,
      }, user);
      if (scope === 'both' || scope === 'bookings') {
        setBookings((current) => append ? mergeById(current, result.bookings) : result.bookings);
        if (result.bookingTotals) setBookingTotals(result.bookingTotals);
        else if (!append) setBookingTotals(null);
        setBookingsNextCursor(result.bookingsNextCursor);
      }
      if (scope === 'both' || scope === 'requests') {
        setRequests((current) => append ? mergeById(current, result.requests) : result.requests);
        if (result.requestTotals) setRequestTotals(result.requestTotals);
        else if (!append) setRequestTotals(null);
        setRequestsNextCursor(result.requestsNextCursor);
      }
    } catch (operationsError: any) {
      console.log('Educational session operations load error:', operationsError); setError('Could not load session details. Please try again.');
    } finally {
      setLoadingOperations(false);
    }
  }, [operationalAccess, selectedSessionId]);

  const loadOperational = useCallback(async (force = false) => {
    if (!activityId || !permissions.canManage) return;
    setLoadingOperationalOverview(true);
    try {
      const overview = await loadEducationalOperationalOverview(activityId, user, force);
      setOperationalOverview(overview);
    } catch (overviewError: any) {
      console.log('Educational operational overview error:', overviewError);
    } finally {
      setLoadingOperationalOverview(false);
    }
  }, [activityId, permissions.canManage, user]);

  async function loadNotRegistered(
    offset = 0,
    search = notRegisteredAppliedSearch,
    append = false,
    refreshCoverage = false,
  ) {
    if (!activityId || !managerReadAccess) return;
    if (!notRegisteredCoverageTokenRef.current) {
      notRegisteredCoverageTokenRef.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    setLoadingNotRegistered(true);
    try {
      const next = await loadEducationalNotRegisteredEmployees(activityId, {
        offset,
        pageSize: 50,
        search,
        coverageToken: notRegisteredCoverageTokenRef.current,
        refreshCoverage,
      }, user);
      setNotRegisteredPage((current) => {
        if (!append || !current) return next;
        const byKey = new Map(
          current.employees.map((item) => [`${item.employeeDocumentId || ''}:${item.employeeId}`, item]),
        );
        next.employees.forEach((item) => {
          byKey.set(`${item.employeeDocumentId || ''}:${item.employeeId}`, item);
        });
        return { ...next, employees: Array.from(byKey.values()) };
      });
    } catch (listError: any) {
      console.log('Educational registration coverage load error:', listError); setNotice({ title: 'Registration coverage unavailable', message: 'Please try again.' });
    } finally {
      setLoadingNotRegistered(false);
    }
  }

  function openNotRegistered() {
    notRegisteredCoverageTokenRef.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    setNotRegisteredVisible(true);
    setNotRegisteredSearch('');
    setNotRegisteredAppliedSearch('');
    setNotRegisteredPage(null);
    void loadNotRegistered(0, '', false, true);
  }

  function applyNotRegisteredSearch() {
    const search = notRegisteredSearch.trim();
    setNotRegisteredAppliedSearch(search);
    setNotRegisteredPage(null);
    void loadNotRegistered(0, search, false);
  }

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadOperational(false); }, [loadOperational]);
  useEffect(() => {
    setBookings([]);
    setRequests([]);
    setBookingsNextCursor(null);
    setRequestsNextCursor(null);
    setBookingTotals(null);
    setRequestTotals(null);
    setOperationsSearch('');
    if (activeTab === 'attendees') void loadOperations('bookings');
    if (activeTab === 'requests') void loadOperations('requests');
  }, [activeTab, loadOperations]);

  const tabs = useMemo(() => [
    { key: 'overview', label: 'Overview' },
    { key: 'sessions', label: 'Sessions' },
    { key: 'attendees', label: `People${bookingTotals ? ` (${bookingTotals.active})` : ''}` },
    { key: 'requests', label: `Requests${requestTotals ? ` (${requestTotals.total})` : ''}` },
    ...(permissions.canViewReport ? [{ key: 'report', label: 'Report' }] : []),
  ], [bookingTotals, permissions.canViewReport, requestTotals]);
  const normalizedSearch = operationsSearch.trim().toLowerCase();
  const visibleBookings = useMemo(() => bookings.filter((item) => {
    if (!normalizedSearch) return true;
    return `${item.employeeName || ''} ${item.employeeId || ''}`.toLowerCase().includes(normalizedSearch);
  }), [bookings, normalizedSearch]);
  const visibleRequests = useMemo(() => requests.filter((item) => {
    if (!normalizedSearch) return true;
    return `${item.employeeName || ''} ${item.employeeId || ''} ${item.reason || ''}`.toLowerCase().includes(normalizedSearch);
  }), [normalizedSearch, requests]);

  function patchActivity(changes: Partial<EducationalActivity>) {
    setActivity((current) => current ? { ...current, ...changes } : current);
  }

  function patchSession(sessionId: string, changes: Partial<EducationalSession>) {
    setSessions((current) => current.map((item) => (
      item.id === sessionId ? { ...item, ...changes } : item
    )));
  }

  function patchBookingAttendance(bookingId: string, nextStatus: any) {
    const previousStatus = String(
      bookings.find((item) => item.id === bookingId)?.attendanceStatus || 'not_recorded',
    );
    setBookings((current) => current.map((item) => (
      item.id === bookingId ? { ...item, attendanceStatus: nextStatus } : item
    )));
    setBookingTotals((current) => {
      if (!current || previousStatus === nextStatus) return current;
      const next = { ...current } as any;
      const decrement = (key: string) => { next[key] = Math.max(Number(next[key] || 0) - 1, 0); };
      const increment = (key: string) => { next[key] = Math.max(Number(next[key] || 0) + 1, 0); };
      const keyFor = (status: string) => status === 'attended'
        ? 'attended'
        : status === 'attended_half'
          ? 'attendedHalf'
          : status === 'no_show'
            ? 'noShow'
            : 'unresolved';
      decrement(keyFor(previousStatus));
      increment(keyFor(String(nextStatus)));
      return next;
    });
  }

  function refreshAfterAction(options: ActionRunOptions) {
    const tasks: Array<Promise<any>> = [];
    if (options.refreshBundle !== false) tasks.push(load(true));
    if (options.refreshOperational === true) tasks.push(loadOperational(true));
    if (options.refreshOperations) {
      tasks.push(loadOperations(options.refreshOperations));
    }
    if (tasks.length) {
      void Promise.allSettled(tasks);
    }
  }

  async function run(
    label: string,
    action: () => Promise<any>,
    success: string,
    options: ActionRunOptions = {},
  ) {
    if (busyRef.current) return;
    busyRef.current = label;
    setBusy(label);
    try {
      const result = await action();
      options.apply?.(result);
      setNotice({ title: success });
      refreshAfterAction(options);
    } catch (actionError: any) {
      const rawMessage = typeof actionError?.message === 'string' ? actionError.message : '';
      console.log('Educational activity action error:', label, actionError);
      const attendanceEarly = label.startsWith('attendance_')
        && /near the session time|not available yet/i.test(rawMessage);
      setNotice({
        title: attendanceEarly ? 'Attendance unavailable' : actionErrorTitle(label),
        message: attendanceEarly ? 'Attendance is not available yet.' : 'Please try again.',
      });
      // Multi-step operations can commit their primary state before a later delivery step fails.
      // Reconcile silently without delaying the error feedback shown to the manager.
      void load(true);
    } finally {
      if (busyRef.current === label) busyRef.current = '';
      setBusy((current) => current === label ? '' : current);
    }
  }

  function confirmPublish() {
    Alert.alert('Publish activity?', 'The activity will become visible to its Target Audience.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Publish',
        onPress: () => void run(
          'publish',
          () => publishEducationalActivity(activityId, user),
          'Activity published',
          {
            apply: () => {
              patchActivity({ status: 'published' });
              setSessions((current) => current.map((item) => ({ ...item, activityStatus: 'published' })));
            },
            refreshOperational: true,
          },
        ),
      },
    ]);
  }

  function confirmAnnouncement() {
    Alert.alert('Send missed notifications?', "Only employees who haven't received this notification will be contacted.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send',
        onPress: () => void run(
          'announce',
          () => sendEducationalMandatoryAnnouncement(activityId, user),
          'Notification campaign refreshed',
          { refreshBundle: false, refreshOperational: true },
        ),
      },
    ]);
  }

  function confirmDeleteDraft() {
    Alert.alert(
      'Delete Activity Draft?',
      'This permanently deletes the Draft and its scheduled Sessions. Published Activities cannot be deleted here.',
      [
        { text: 'Keep Draft', style: 'cancel' },
        {
          text: 'Delete Draft',
          style: 'destructive',
          onPress: () => {
            if (busyRef.current) return;
            busyRef.current = 'delete_draft';
            setBusy('delete_draft');
            void deleteEducationalActivityDraft(activityId, user)
              .then(() => navigation.replace('EducationalActivityManagement', { user, entrySource }))
              .catch((actionError: any) => {
                setNotice({
                  title: 'Draft could not be deleted',
                  message: 'Please try again.',
                });
              })
              .finally(() => {
                if (busyRef.current === 'delete_draft') busyRef.current = '';
                setBusy((current) => current === 'delete_draft' ? '' : current);
              });
          },
        },
      ],
    );
  }

  function confirmActivityStatus(status: 'completed' | 'cancelled') {
    const completed = status === 'completed';
    Alert.alert(completed ? 'Complete activity?' : 'Cancel activity?', completed
      ? 'Attendance changes will no longer be available.'
      : 'Future bookings and attendance will close.', [
      { text: 'Back', style: 'cancel' },
      {
        text: completed ? 'Complete' : 'Cancel Activity',
        style: completed ? 'default' : 'destructive',
        onPress: () => void run(
          status,
          () => updateEducationalActivityStatus(activityId, status, user),
          completed ? 'Activity completed' : 'Activity cancelled',
          {
            apply: () => {
              patchActivity({ status });
              if (status === 'cancelled') {
                setSessions((current) => current.map((item) => ({
                  ...item,
                  status: 'cancelled',
                  activityStatus: 'cancelled',
                  attendanceOpen: false,
                  bookedCount: 0,
                  extraAttendeeCount: 0,
                })));
              }
            },
            refreshOperational: true,
          },
        ),
      },
    ]);
  }

  function confirmSessionCancellation(session: EducationalSession) {
    const startsAtMs = Date.parse(String(session.startsAt || ''));
    const markNotHeld = session.status === 'scheduled'
      && Number.isFinite(startsAtMs)
      && startsAtMs <= Date.now();
    const cancellationType = markNotHeld ? 'not_held' : 'cancelled';
    const title = markNotHeld ? 'Mark session as Not Held?' : 'Cancel session?';
    const message = markNotHeld
      ? 'The session was not started. Its bookings will be cancelled and the session will remain in history.'
      : 'Bookings will no longer be available for this session.';
    Alert.alert(title, message, [
      { text: 'Keep Session', style: 'cancel' },
      {
        text: markNotHeld ? 'Mark Not Held' : 'Cancel Session',
        style: 'destructive',
        onPress: () => void run(
          `cancel_${session.id}`,
          () => cancelEducationalSession(session.id, { cancellationType }, user),
          markNotHeld ? 'Session marked as Not Held' : 'Session cancelled',
          {
            apply: () => patchSession(session.id, {
              status: 'cancelled',
              cancellationType,
              cancellationReason: cancellationType === 'not_held' ? 'Session was not held.' : 'Cancelled by management.',
              attendanceOpen: false,
              bookedCount: 0,
              extraAttendeeCount: 0,
            }),
            refreshOperational: true,
          },
        ),
      },
    ]);
  }

  function openEndSession(sessionId: string) {
    setSelectedSessionId(sessionId);
    setBookings([]);
    setBookingTotals(null);
    setEndSessionId(sessionId);
    void loadOperations('bookings', false, null, null, sessionId);
  }

  async function assignParticipants() {
    if (!assignmentPeople.length) {
      setNotice({ title: 'Select employees', message: 'Choose at least one employee to assign.' });
      return;
    }
    setBusy('assign_participants');
    try {
      const result = await assignEducationalParticipants(activityId, assignmentPeople, user);
      setNotice({
        title: 'Course assignments processed',
        message: `Assigned ${result.assigned}, unchanged ${result.unchanged}, failed ${result.failed}.`,
      });
      setAssignmentPeople([]);
      void Promise.allSettled([load(true), loadOperational(true)]);
    } catch (assignmentError: any) {
      console.log('Educational assignment error:', assignmentError); setNotice({ title: 'Assignments unavailable', message: 'Please try again.' });
    } finally {
      setBusy('');
    }
  }

  async function loadReport(exportFile = false) {
    setBusy(exportFile ? 'export_report' : 'load_report');
    try {
      const next = await loadEducationalActivityReport(activityId, user);
      setReport(next);
      if (exportFile) await shareEducationalActivityReport(next);
    } catch (reportError: any) {
      console.log('Educational activity report error:', reportError); setNotice({ title: 'Report unavailable', message: 'Please try again.' });
    } finally {
      setBusy('');
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView
        {...keyboardAwareScrollProps}
        contentContainerStyle={educationalStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void Promise.all([load(), loadOperational(true)]); }} />}
      >
        <AppHeader
          title={activity?.title || 'Educational Activity'}
          subtitle={!manager && (speaker || organizer)
            ? (speaker && organizer ? 'Speaker & Organizer' : speaker ? 'Speaker Activity' : 'Organizer Activity')
            : 'Management'}
          user={user}
          navigation={navigation}
          backFallback={{ name: 'EducationalActivityManagement', params: { user, entrySource } }}
          showBack
        />
        {!!busy && (
          <View style={operationalStyles.actionProgressBanner} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={appearanceColor(colors.purple, 'violet')} />
            <View style={{ flex: 1 }}>
              <Text style={operationalStyles.actionProgressTitle}>{actionProgressLabel(busy)}</Text>
              <Text style={operationalStyles.actionProgressDetail}>This update is still being completed. You can keep this screen open.</Text>
            </View>
          </View>
        )}
        {loadState === 'loading' ? <EducationalHubSkeleton count={2} /> : loadState === 'error' ? (
          <EducationalErrorState message={error} onRetry={() => void load()} />
        ) : !activity ? <EducationalEmpty title="Activity unavailable" />
          : loadState === 'refreshing' && !operationalAccess ? <EducationalHubSkeleton count={2} />
            : !operationalAccess ? <EducationalEmpty title="Access restricted" /> : (
          <>
            {!!error && <Text style={educationalStyles.error}>{error}</Text>}
            <EducationalActivityCommandHero
              activity={activity}
              sessions={sessions}
              audienceCount={managerReadAccess ? targetAudienceCount : undefined}
              registeredCount={managerReadAccess && targetAudienceCount > 0 ? registeredTargetCount : undefined}
            />
            {manager && !readOnly && (activity.status !== 'draft' || permissions.canCreateDraft) && (
              <View style={educationalStyles.actionRow}>
                <EducationalButton title="Edit" icon="create-outline" onPress={() => navigation.navigate('EducationalActivityEditor', { user, activityId, managementAccessVerified: true, entrySource })} secondary style={{ flex: 1 }} />
                {activity.status === 'draft' && permissions.canPublish && <EducationalButton
                  title={busy === 'publish' ? 'Publishing...' : 'Publish'}
                  onPress={confirmPublish}
                  disabled={!!busy && busy !== 'publish'}
                  loading={busy === 'publish'}
                  style={{ flex: 1 }}
                />}
              </View>
            )}
            {owner && activity.status === 'draft' && (
              <EducationalButton
                title={busy === 'delete_draft' ? 'Deleting Draft...' : 'Delete Draft'}
                icon="trash-outline"
                onPress={confirmDeleteDraft}
                disabled={!!busy && busy !== 'delete_draft'}
                loading={busy === 'delete_draft'}
                destructive
              />
            )}
            {manager
              && activity.status === 'published'
              && activity.activityType === 'mandatory'
              && Number(activity.mandatoryNotificationAudienceRevision || 0) < Number(activity.audienceSnapshotRevision || 1)
              && <EducationalButton
                title={activity.mandatoryNotificationSentAt ? 'Retry for Newly Added Employees' : 'Retry Mandatory Notifications'}
                icon="notifications-outline"
                onPress={confirmAnnouncement}
                disabled={!!busy && busy !== 'announce'}
                loading={busy === 'announce'}
              />}
            {manager && ['published', 'booking_closed', 'in_progress'].includes(activity.status) && (
              <View style={educationalStyles.actionRow}>
                <EducationalButton
                  title={busy === 'completed' ? 'Completing...' : 'Complete Activity'}
                  onPress={() => confirmActivityStatus('completed')}
                  loading={busy === 'completed'}
                  disabled={!!busy && busy !== 'completed'}
                  secondary
                  style={{ flex: 1 }}
                />
                <EducationalButton
                  title={busy === 'cancelled' ? 'Cancelling...' : 'Cancel Activity'}
                  onPress={() => confirmActivityStatus('cancelled')}
                  loading={busy === 'cancelled'}
                  disabled={!!busy && busy !== 'cancelled'}
                  destructive
                  style={{ flex: 1 }}
                />
              </View>
            )}
            {manager && activity.status === 'completing' && (
              <EducationalButton
                title="Resume Completion"
                onPress={() => confirmActivityStatus('completed')}
                disabled={busy === 'completed'}
              />
            )}
            <View style={{ height: 14 }} />
            <EducationalTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
            {activeTab === 'overview' && (
              <>
                <EducationalOverviewPanel
                  title="Activity setup"
                  subtitle="Learning, delivery and attendance settings"
                  icon="options-outline"
                >
                  <FieldRow label="Status" value={activity.status.replace(/_/g, ' ')} />
                  <FieldRow label="Type" value={activity.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} />
                  <FieldRow label="Delivery" value={activity.deliveryMode === 'blended' ? 'Blended' : activity.deliveryMode === 'online' ? 'Online' : 'Physical'} />
                  <FieldRow label="Speaker Type" value={activity.speakerType === 'external' ? 'External' : 'Internal'} />
                  <FieldRow label="Speakers" value={activity.speakerType === 'external'
                    ? activity.externalSpeakers.map((item) => item.name).join(', ')
                    : activity.speakers.map((item) => item.fullName).join(', ')} />
                  <FieldRow label="Organizer" value={activity.organizer?.fullName || 'Not assigned'} />
                  <FieldRow label="Structure" value={policy.structureMode === 'multi_session_course' ? 'Multi-session Course' : 'Repeated Offering'} />
                  <FieldRow label="Registration" value={policy.registrationMode === 'auto_enroll' ? 'Auto Enroll' : policy.registrationMode === 'manager_assignment' ? 'Manager Assignment' : 'Self Booking'} />
                  <FieldRow label="Capacity" value={policy.capacityPolicy === 'waitlist' ? 'Waitlist' : policy.capacityPolicy === 'strict_capacity' ? 'Strict Capacity' : `Approved Extra · Max ${policy.maxExtraAttendees}`} />
                  <FieldRow label="Attendance" value={policy.attendancePolicy === 'fixed_time_window' ? `Fixed QR (${policy.attendanceOpenMinutesBefore} before / ${policy.attendanceCloseMinutesAfter} after)` : 'Manual Open / Close'} />
                  <FieldRow label="Sessions" value={sessions.length || activity.sessionCount || 0} />
                  {policy.structureMode === 'multi_session_course' && (
                    <FieldRow label="Registered Employees" value={activity.registeredEmployeeCount || 0} />
                  )}
                  {policy.registrationMode === 'auto_enroll' && (
                    <>
                      <FieldRow label="Auto Enrollment" value={(activity.autoEnrollmentState || 'pending').replace(/_/g, ' ')} />
                      <FieldRow label="Enrollment Progress" value={`${activity.autoEnrollmentProcessedEmployeeCount || 0} processed · ${activity.autoEnrollmentFailedEmployeeCount || 0} failed`} />
                    </>
                  )}
                  {activity.audienceSnapshotRevision ? (
                    <FieldRow label="Target Audience" value={`${activity.audienceSnapshotCount || 0} employees`} />
                  ) : null}
                </EducationalOverviewPanel>

                {managerReadAccess && activity.status !== 'draft' && targetAudienceCount > 0 && (
                  <RegistrationCoverageCard
                    targetAudienceCount={targetAudienceCount}
                    registeredCount={registeredTargetCount}
                    notRegisteredCount={notRegisteredCount}
                    waitlistedCount={waitlistedCount}
                    registrationRate={registrationRate}
                    audienceRevision={Number(operationalOverview?.audienceRevision || activity.audienceSnapshotRevision || 1)}
                    loading={loadingOperationalOverview}
                    onOpenNotRegistered={openNotRegistered}
                    onOpenWaitlist={openNotRegistered}
                  />
                )}
                {managerReadAccess && activity.status !== 'draft' && (
                  <EducationalOperationalStatusCard
                    overview={operationalOverview}
                    loading={loadingOperationalOverview}
                    activityType={activity.activityType}
                    registrationMode={policy.registrationMode}
                  />
                )}

                {manager
                  && activityOperational
                  && policy.structureMode === 'multi_session_course'
                  && policy.registrationMode === 'manager_assignment'
                  && (
                    <EducationalOverviewPanel
                      title="Manager assignment"
                      subtitle="Assign employees across every future required session"
                      icon="people-outline"
                    >
                      <Text style={educationalStyles.muted}>Selected: {assignmentPeople.length}</Text>
                      <View style={educationalStyles.actionRow}>
                        <EducationalButton
                          title="Select Employees"
                          icon="people-outline"
                          onPress={() => setAssignmentPickerVisible(true)}
                          secondary
                          style={{ flex: 1 }}
                        />
                        <EducationalButton
                          title="Assign to Course"
                          onPress={() => void assignParticipants()}
                          disabled={!assignmentPeople.length || busy === 'assign_participants'}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </EducationalOverviewPanel>
                  )}

                {!activityOperational && activity.status === 'draft' && (
                  <EducationalOverviewPanel
                    title="Draft activity"
                    subtitle="Available after publication"
                    icon="create-outline"
                  >
                    <Text style={educationalStyles.muted}>
                      Publish this Activity before starting Sessions or recording attendance.
                    </Text>
                  </EducationalOverviewPanel>
                )}
              </>
            )}
            {activeTab === 'sessions' && loadState === 'refreshing' && !sessions.length && (
              <EducationalHubSkeleton count={2} />
            )}
            {activeTab === 'sessions' && sessions.map((item) => {
              const sessionReadOnly = readOnly
                || !activityOperational
                || item.status === 'completed'
                || item.status === 'cancelled';
              const selected = selectedSessionId === item.id;
                const availableSeats = Math.max(item.capacity - item.bookedCount, 0);
                const awaitingClosure = educationalSessionAwaitingClosure(item);
              return (
              <TouchableOpacity
                key={item.id}
                style={[educationalStyles.panel, selected && { borderColor: colors.coral }]}
                onPress={() => setSelectedSessionId(item.id)}
                activeOpacity={0.86}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={educationalStyles.value}>{formatEducationalDate(item.startsAt)}</Text>
                    <Text style={educationalStyles.muted}>{formatEducationalTimeRange(item.startsAt, item.endsAt)}</Text>
                  </View>
                  <View style={[educationalStyles.statusBadge, item.status === 'cancelled' && educationalStyles.statusBadgeDanger]}>
                    <Text style={educationalStyles.statusBadgeText}>{awaitingClosure ? 'Awaiting Closure' : sessionStatusLabel(item.status, item.cancellationType)}</Text>
                  </View>
                </View>
                <View style={educationalStyles.sessionStats}>
                  <SessionStat label="Capacity" value={item.capacity} />
                  <SessionStat label="Booked" value={item.bookedCount} />
                  <SessionStat label="Available" value={availableSeats} />
                  <SessionStat label="Extra" value={item.extraAttendeeCount} />
                  <SessionStat label="Attendance" value={item.attendanceCount} />
                </View>
                {selected && !sessionReadOnly && (
                  <>
                    <View style={educationalStyles.actionRow}>
                      {item.status === 'ending' ? (
                        <EducationalButton
                          title={busy === `end_${item.id}` ? 'Ending Session...' : 'Resume End Session'}
                          loading={busy === `end_${item.id}`}
                          disabled={!!busy && busy !== `end_${item.id}`}
                          onPress={() => void run(
                            `end_${item.id}`,
                            () => endEducationalSession(item.id, undefined, user),
                            'Session ended',
                            {
                              apply: (result) => {
                                if (result?.status === 'completed') patchSession(item.id, {
                                  status: 'completed',
                                  attendanceOpen: false,
                                  actualEndedAt: new Date().toISOString(),
                                });
                              },
                              refreshOperations: 'bookings',
                            },
                          )}
                          style={{ flex: 1 }}
                        />
                      ) : item.status === 'in_progress' ? (
                        <>
                          <EducationalButton
                            title="Display QR"
                            icon="qr-code-outline"
                            onPress={() => navigation.navigate('EducationalActivityQrDisplay', { user, activityId, sessionId: item.id })}
                            style={{ flex: 1 }}
                            accessibilityLabel="Display Session QR"
                          />
                          <EducationalButton title="End Session" onPress={() => void openEndSession(item.id)} secondary style={{ flex: 1 }} />
                        </>
                      ) : item.status === 'scheduled' ? (
                        <EducationalButton
                          title={busy === `start_${item.id}` ? 'Starting Session...' : 'Start Session'}
                          loading={busy === `start_${item.id}`}
                          disabled={!!busy && busy !== `start_${item.id}`}
                          onPress={() => void run(
                            `start_${item.id}`,
                            () => startEducationalSession(item.id, user),
                            'Session started',
                            {
                              apply: () => {
                                patchSession(item.id, {
                                  status: 'in_progress',
                                  attendanceOpen: true,
                                  actualStartedAt: new Date().toISOString(),
                                });
                                patchActivity({ status: 'in_progress' });
                              },
                            },
                          )}
                          style={{ flex: 1 }}
                        />
                      ) : null}
                    </View>
                    {item.status === 'in_progress' && (
                      <EducationalButton
                        title="Manual Attendance"
                        icon="people-outline"
                        onPress={() => { setSelectedSessionId(item.id); setActiveTab('attendees'); }}
                        secondary
                      />
                    )}
                    {manager && item.status === 'scheduled' && (
                      <EducationalButton
                        title={busy === `cancel_${item.id}`
                          ? (Date.parse(String(item.startsAt || '')) <= Date.now() ? 'Marking Not Held...' : 'Cancelling Session...')
                          : (Date.parse(String(item.startsAt || '')) <= Date.now() ? 'Mark Not Held' : 'Cancel Session')}
                        onPress={() => confirmSessionCancellation(item)}
                        loading={busy === `cancel_${item.id}`}
                        disabled={!!busy && busy !== `cancel_${item.id}`}
                        destructive
                      />
                    )}
                  </>
                )}
                {!selected && <Text style={[educationalStyles.muted, { marginTop: 12 }]}>Open Session</Text>}
              </TouchableOpacity>
              );
            })}
            {activeTab === 'attendees' && (
              <>
                <SessionSelector sessions={sessions} selectedId={selectedSession?.id || ''} onSelect={setSelectedSessionId} />
                <TextInput
                  style={educationalStyles.input}
                  value={operationsSearch}
                  onChangeText={setOperationsSearch}
                  placeholder="Search loaded attendees"
                />
                <Text style={educationalStyles.muted}>
                  Showing {bookings.length} of {bookingTotals?.total ?? bookings.length} booking records
                </Text>
                {!!bookingTotals && (
                  <View style={educationalStyles.panel}>
                    <Text style={educationalStyles.muted}>
                      Attended {bookingTotals.attended} | Half Session {bookingTotals.attendedHalf} | No Show {bookingTotals.noShow} | Not Recorded {bookingTotals.unresolved} | Cancelled {bookingTotals.cancelled}
                    </Text>
                  </View>
                )}
                {loadingOperations && !bookings.length ? <EducationalLoading /> : visibleBookings.length ? visibleBookings.filter((item) => item.status !== 'cancelled').map((booking) => (
                  <View key={booking.id} style={educationalStyles.panel}>
                    <Text style={educationalStyles.value}>{booking.employeeName}</Text>
                    <Text style={educationalStyles.muted}>{booking.employeeId} | {booking.bookingType === 'extra' ? 'Extra attendee' : 'Regular booking'}</Text>
                    <Text style={educationalStyles.muted}>{EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}</Text>
                    {manager
                      && policy.structureMode === 'multi_session_course'
                      && !!booking.enrollmentGroupId
                      && !selectedSessionReadOnly
                      && (
                        <EducationalButton
                          title="Remove Full Course Enrollment"
                          onPress={() => Alert.alert(
                            'Remove course enrollment?',
                            'All future required session bookings for this employee will be cancelled together.',
                            [
                              { text: 'Keep Enrollment', style: 'cancel' },
                              {
                                text: 'Remove Enrollment',
                                style: 'destructive',
                                onPress: () => void run(
                                  `remove_course_${booking.enrollmentGroupId}`,
                                  () => cancelEducationalEnrollment(booking.enrollmentGroupId || '', user, activityId),
                                  'Course enrollment removed',
                                  {
                                    apply: () => setBookings((current) => current.filter((item) => (
                                      item.enrollmentGroupId !== booking.enrollmentGroupId
                                    ))),
                                    refreshOperational: true,
                                    refreshOperations: 'bookings',
                                  },
                                ),
                              },
                            ],
                          )}
                          disabled={!!busy && busy !== `remove_course_${booking.enrollmentGroupId}`}
                          loading={busy === `remove_course_${booking.enrollmentGroupId}`}
                          destructive
                        />
                      )}
                    {!selectedSessionReadOnly && (
                      <View style={educationalStyles.chipRow}>
                        {(['attended', 'attended_half', 'no_show', 'not_recorded'] as const).map((status) => (
                          <TouchableOpacity
                            key={status}
                            style={[educationalStyles.chip, booking.attendanceStatus === status && educationalStyles.chipActive]}
                            onPress={() => void run(
                              `attendance_${booking.id}_${status}`,
                              () => updateEducationalManualAttendance(booking.id, status, user),
                              'Attendance updated',
                              {
                                apply: () => patchBookingAttendance(booking.id, status),
                                refreshBundle: false,
                                refreshOperations: 'bookings',
                              },
                            )}
                          >
                            <Text style={[educationalStyles.chipText, booking.attendanceStatus === status && educationalStyles.chipTextActive]}>{EDUCATIONAL_ATTENDANCE_LABELS[status]}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                )) : <EducationalEmpty title={operationsSearch ? 'No matching loaded attendees' : 'No attendees'} />}
                {!!bookingsNextCursor && (
                  <EducationalButton
                    title={loadingOperations ? 'Loading...' : 'Load More Attendees'}
                    onPress={() => void loadOperations('bookings', true, bookingsNextCursor)}
                    disabled={loadingOperations}
                    secondary
                  />
                )}
              </>
            )}
            {activeTab === 'requests' && (
              <>
                <SessionSelector sessions={sessions} selectedId={selectedSession?.id || ''} onSelect={setSelectedSessionId} />
                <TextInput
                  style={educationalStyles.input}
                  value={operationsSearch}
                  onChangeText={setOperationsSearch}
                  placeholder="Search loaded requests"
                />
                <Text style={educationalStyles.muted}>
                  Showing {requests.length} of {requestTotals?.total ?? requests.length} request records
                  {requestTotals ? ` | Pending ${requestTotals.pending}` : ''}
                </Text>
                {loadingOperations && !requests.length ? <EducationalLoading /> : visibleRequests.length ? visibleRequests.map((request) => {
                  const requestedSession = sessions.find((item) => item.id === request.requestedSessionId);
                  const approvedSession = sessions.find((item) => item.id === request.approvedSessionId);
                  const requestSessionReadOnly = !requestedSession
                    || requestedSession.status !== 'scheduled'
                    || readOnly;
                  return (
                  <View key={request.id} style={educationalStyles.panel}>
                    <Text style={educationalStyles.value}>{request.employeeName}</Text>
                    <Text style={educationalStyles.muted}>{request.employeeId}</Text>
                    <Text style={educationalStyles.muted}>
                      {request.requestType === 'waitlist' ? 'Waitlist' : 'Request'}: {EDUCATIONAL_REQUEST_STATUS_LABELS[request.status]}
                      {request.queuePosition ? ` · Position #${request.queuePosition}` : ''}
                    </Text>
                    <Text style={educationalStyles.muted}>
                      Requested Session: {requestedSession ? formatEducationalDateTime(requestedSession.startsAt) : 'Unavailable'}
                    </Text>
                    {!!approvedSession && (
                      <Text style={educationalStyles.muted}>
                        Approved Session: {formatEducationalDateTime(approvedSession.startsAt)}
                      </Text>
                    )}
                    {!!request.reason && <Text style={educationalStyles.muted}>Reason: {request.reason}</Text>}
                    {!!request.decisionHistory?.length && (
                      <View style={{ marginTop: 8 }}>
                        <Text style={educationalStyles.label}>History</Text>
                        {request.decisionHistory.map((history, index) => (
                          <Text key={`${request.id}_history_${index}`} style={educationalStyles.muted}>
                            {EDUCATIONAL_REQUEST_STATUS_LABELS[history.status]}
                            {history.decidedAt ? ` | ${formatEducationalDateTime(history.decidedAt)}` : ''}
                          </Text>
                        ))}
                      </View>
                    )}
                    {request.status === 'pending' && !requestSessionReadOnly && (
                      <View style={educationalStyles.actionRow}>
                        <EducationalButton
                          title={busy === `reject_${request.id}` ? 'Rejecting...' : 'Reject'}
                          loading={busy === `reject_${request.id}`}
                          onPress={() => void run(
                            `reject_${request.id}`,
                            () => decideEducationalAttendanceRequest(request.id, 'rejected', undefined, user),
                            'Request rejected',
                            {
                              apply: () => setRequests((current) => current.map((item) => (
                                item.id === request.id ? { ...item, status: 'rejected' } : item
                              ))),
                              refreshBundle: false,
                              refreshOperational: true,
                              refreshOperations: 'requests',
                            },
                          )}
                          destructive
                          style={{ flex: 1 }}
                        />
                        <EducationalButton
                          title={busy === `approve_${request.id}` ? 'Approving...' : 'Approve'}
                          loading={busy === `approve_${request.id}`}
                          onPress={() => void run(
                            `approve_${request.id}`,
                            () => decideEducationalAttendanceRequest(request.id, 'approved', request.requestedSessionId, user),
                            'Request approved',
                            {
                              apply: () => setRequests((current) => current.map((item) => (
                                item.id === request.id ? { ...item, status: 'approved' } : item
                              ))),
                              refreshOperational: true,
                              refreshOperations: 'both',
                            },
                          )}
                          style={{ flex: 1 }}
                        />
                      </View>
                    )}
                  </View>
                  );
                }) : <EducationalEmpty title={operationsSearch ? 'No matching loaded requests' : 'No requests'} />}
                {!!requestsNextCursor && (
                  <EducationalButton
                    title={loadingOperations ? 'Loading...' : 'Load More Requests'}
                    onPress={() => void loadOperations('requests', true, null, requestsNextCursor)}
                    disabled={loadingOperations}
                    secondary
                  />
                )}
              </>
            )}
            {activeTab === 'report' && permissions.canViewReport && (
              <>
                <View style={educationalStyles.actionRow}>
                  <EducationalButton title="Load Report" onPress={() => void loadReport(false)} disabled={busy === 'load_report'} secondary style={{ flex: 1 }} />
                  <EducationalButton title="Export XLSX" onPress={() => void loadReport(true)} disabled={busy === 'export_report'} style={{ flex: 1 }} />
                </View>
                {report ? (
                  <View style={educationalStyles.panel}>
                    <Text style={educationalStyles.sectionTitle}>{report.final ? 'Final Report' : 'Live Report'}</Text>
                    <Text style={educationalStyles.muted}>{educationalReportGeneratedLabel(report)}</Text>
                    <FieldRow label="Employees" value={report.counts.total} />
                    <FieldRow label="Attended" value={report.counts.attended} />
                    <FieldRow label="Attended Half Session" value={report.counts.attendedHalf} />
                    <FieldRow label="No Show" value={report.counts.noShow} />
                    <FieldRow label="Not Recorded" value={report.counts.notRecorded} />
                    <FieldRow label="Not Registered" value={report.counts.notRegistered} />
                    {report.activity.structureMode === 'multi_session_course' && (
                      <>
                        <FieldRow label="Course Completed" value={report.counts.courseCompleted || 0} />
                        <FieldRow label="Course Incomplete" value={report.counts.courseIncomplete || 0} />
                        <FieldRow
                          label="Completion Rule"
                          value={report.activity.completionRule === 'minimum_attendance_percentage'
                            ? `Minimum ${report.activity.minimumAttendancePercentage || 100}%`
                            : 'Attend All Required Sessions'}
                        />
                      </>
                    )}
                    {report.targetAudienceAttendancePercentage != null && (
                      <FieldRow
                        label="Target Audience Attendance"
                        value={`${report.targetAudienceAttendancePercentage}%`}
                      />
                    )}
                    <FieldRow
                      label="Participant Attendance"
                      value={`${report.participantAttendancePercentage}%`}
                    />
                  </View>
                ) : <EducationalEmpty title="Load the attendance report" />}
              </>
            )}
          </>
        )}
      </ScrollView>
      <EducationalPeoplePicker
        visible={assignmentPickerVisible}
        title="Assign Course Participants"
        selected={assignmentPeople}
        user={user}
        onClose={() => setAssignmentPickerVisible(false)}
        onChange={setAssignmentPeople}
      />
      <NotRegisteredEmployeesModal
        visible={notRegisteredVisible}
        page={notRegisteredPage}
        search={notRegisteredSearch}
        loading={loadingNotRegistered}
        onSearchChange={setNotRegisteredSearch}
        onApplySearch={applyNotRegisteredSearch}
        onClose={() => setNotRegisteredVisible(false)}
        onLoadMore={() => {
          if (notRegisteredPage?.nextOffset != null) {
            void loadNotRegistered(notRegisteredPage.nextOffset, notRegisteredAppliedSearch, true);
          }
        }}
      />
      <EducationalAlertModal
        visible={!!notice}
        title={notice?.title || ''}
        message={notice?.message}
        onPrimary={() => setNotice(null)}
      />
      <EndSessionModal
        visible={!!endSessionId}
        loading={loadingOperations && bookingTotals == null}
        unresolvedCount={bookingTotals?.unresolved ?? bookings.filter((item) =>
          item.sessionId === endSessionId
          && item.status !== 'cancelled'
          && normalizeEducationalAttendanceStatus(item.attendanceStatus) === 'not_recorded').length}
        onClose={() => setEndSessionId('')}
        onReview={() => {
          setEndSessionId('');
          setActiveTab('attendees');
        }}
        onResolve={(status) => {
          const sessionId = endSessionId;
          setEndSessionId('');
          void run(
            `end_${sessionId}`,
            () => endEducationalSession(sessionId, status, user),
            'Session ended',
            {
              apply: (result) => {
                if (result?.status === 'completed') patchSession(sessionId, {
                  status: 'completed',
                  attendanceOpen: false,
                  actualEndedAt: new Date().toISOString(),
                });
              },
              refreshOperations: 'bookings',
            },
          );
        }}
      />
    </SafeAreaView>
  );
}

function RegistrationCoverageCard({
  targetAudienceCount,
  registeredCount,
  notRegisteredCount,
  waitlistedCount,
  registrationRate,
  audienceRevision,
  loading,
  onOpenNotRegistered,
  onOpenWaitlist,
}: {
  targetAudienceCount: number;
  registeredCount: number;
  notRegisteredCount: number;
  waitlistedCount: number;
  registrationRate: number;
  audienceRevision: number;
  loading: boolean;
  onOpenNotRegistered: () => void;
  onOpenWaitlist: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  return (
    <View style={operationalStyles.coverageCard}>
      <LinearGradient
        colors={['#071B38', '#173E74', '#5A4FC4']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={operationalStyles.coverageHero}
      >
        <View style={operationalStyles.coverageOrbLarge} />
        <View style={operationalStyles.coverageOrbSmall} />
        <View style={operationalStyles.coverageHeaderRow}>
          <View style={operationalStyles.coverageIcon}>
            <Ionicons name="analytics-outline" size={22} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={operationalStyles.coverageKicker}>REGISTRATION COVERAGE</Text>
            <Text style={operationalStyles.coverageTitle}>{registrationRate}% of the target audience</Text>
            <Text style={operationalStyles.coverageSubtitle}>Current target group</Text>
          </View>
          {loading ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <View style={operationalStyles.ratePill}>
              <Text style={operationalStyles.ratePillText}>{registrationRate}%</Text>
            </View>
          )}
        </View>
        <View style={operationalStyles.progressTrack}>
          <View style={[operationalStyles.progressFill, { width: `${Math.max(Math.min(registrationRate, 100), 0)}%` }]} />
        </View>
      </LinearGradient>

      <View style={operationalStyles.coverageMetrics}>
        <CoverageMetric label="Target Audience" value={targetAudienceCount} icon="people-outline" />
        <View style={operationalStyles.metricDivider} />
        <CoverageMetric label="Registered" value={registeredCount} icon="checkmark-circle-outline" positive />
      </View>

      <TouchableOpacity
        style={operationalStyles.coverageActionRow}
        onPress={onOpenNotRegistered}
        activeOpacity={0.84}
        disabled={notRegisteredCount <= 0}
        accessibilityRole="button"
        accessibilityLabel={`Open ${notRegisteredCount} employees who have not registered`}
      >
        <View style={operationalStyles.coverageActionIcon}>
          <Ionicons name={notRegisteredCount > 0 ? 'person-remove-outline' : 'checkmark-done-outline'} size={19} color={notRegisteredCount > 0 ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.sage, 'success')} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={operationalStyles.coverageActionTitle}>Not Registered</Text>
          <Text style={operationalStyles.coverageActionDetail}>
            {notRegisteredCount > 0 ? 'Tap to review names and employee IDs' : 'Everyone in the target audience is registered'}
          </Text>
        </View>
        <Text style={[operationalStyles.coverageActionValue, notRegisteredCount <= 0 && { color: appearanceColor(colors.sage, 'success') }]}>{notRegisteredCount}</Text>
        {notRegisteredCount > 0 && <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />}
      </TouchableOpacity>

      {waitlistedCount > 0 && (
        <TouchableOpacity style={operationalStyles.waitlistRow} onPress={onOpenWaitlist} activeOpacity={0.84}>
          <View style={operationalStyles.waitlistDot} />
          <Text style={operationalStyles.waitlistText}>Waiting for a seat</Text>
          <Text style={operationalStyles.waitlistValue}>{waitlistedCount}</Text>
          <Ionicons name="arrow-forward" size={15} color={appearanceColor(colors.amber, 'warning')} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function CoverageMetric({
  label,
  value,
  icon,
  positive = false,
}: {
  label: string;
  value: number;
  icon: any;
  positive?: boolean;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  return (
    <View style={operationalStyles.metricCell}>
      <View style={[operationalStyles.metricIcon, positive && operationalStyles.metricIconPositive]}>
        <Ionicons name={icon} size={17} color={positive ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.blue, 'info')} />
      </View>
      <Text style={operationalStyles.metricValue}>{value}</Text>
      <Text style={operationalStyles.metricLabel}>{label}</Text>
    </View>
  );
}

function EducationalOperationalStatusCard({
  overview,
  loading,
  activityType,
  registrationMode,
}: {
  overview: EducationalOperationalOverview | null;
  loading: boolean;
  activityType: EducationalActivity['activityType'];
  registrationMode: string;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  const campaignStatus = overview?.mandatoryCampaign.status || 'pending';
  const campaignComplete = campaignStatus === 'completed'
    && Number(overview?.mandatoryCampaign.completedRevision || 0) >= Number(overview?.mandatoryCampaign.currentRevision || 0);
  const autoStatus = overview?.autoEnrollment.status || 'pending';
  const reminderReady = Number(overview?.reminders.enqueued || 0) + Number(overview?.reminders.staged || 0);
  const reminderExceptions = Number(overview?.reminders.cancelled || 0) + Number(overview?.reminders.expired || 0);

  return (
    <View style={operationalStyles.operationsCard}>
      <View style={operationalStyles.operationsHeader}>
        <View style={operationalStyles.operationsHeaderIcon}>
          <Ionicons name="pulse-outline" size={20} color={appearanceColor(colors.purple, 'violet')} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={operationalStyles.operationsKicker}>ACTIVITY STATUS</Text>
          <Text style={operationalStyles.operationsTitle}>Current status</Text>
        </View>
        {loading && <ActivityIndicator size="small" color={appearanceColor(colors.purple, 'violet')} />}
      </View>

      {activityType === 'mandatory' && (
        <OperationalStatusRow
          icon="notifications-outline"
          title="Mandatory campaign"
          detail={campaignComplete
            ? `${overview?.mandatoryCampaign.latestRecipientCount || 0} employee alerts sent to the current target group`
            : campaignStatus === 'processing'
              ? 'Employee alerts are being sent'
              : 'Some employees in the current target group still need an alert'}
          status={campaignComplete ? 'Issued' : campaignStatus === 'processing' ? 'Processing' : 'Attention'}
          tone={campaignComplete ? 'success' : campaignStatus === 'processing' ? 'progress' : 'warning'}
        />
      )}

      {registrationMode === 'auto_enroll' && (
        <OperationalStatusRow
          icon="flash-outline"
          title="Automatic enrollment"
          detail={`${overview?.autoEnrollment.processed || 0} processed · ${overview?.autoEnrollment.failed || 0} failed · ${overview?.autoEnrollment.target || 0} target`}
          status={autoStatus === 'completed' ? 'Complete' : autoStatus === 'failed' ? 'Review' : 'Processing'}
          tone={autoStatus === 'completed' ? 'success' : autoStatus === 'failed' ? 'danger' : 'progress'}
        />
      )}

      <OperationalStatusRow
        icon="alarm-outline"
        title="30-minute reminders"
        detail={`${reminderReady} scheduled · ${overview?.reminders.completed || 0} issued${reminderExceptions ? ` · ${reminderExceptions} closed` : ''}`}
        status={Number(overview?.reminders.pending || 0) > 0 ? 'Scheduling' : 'Ready'}
        tone={Number(overview?.reminders.pending || 0) > 0 ? 'progress' : 'success'}
        last
      />
    </View>
  );
}

function OperationalStatusRow({
  icon,
  title,
  detail,
  status,
  tone,
  last = false,
}: {
  icon: any;
  title: string;
  detail: string;
  status: string;
  tone: 'success' | 'progress' | 'warning' | 'danger';
  last?: boolean;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  const toneStyle = tone === 'success'
    ? operationalStyles.statusSuccess
    : tone === 'progress'
      ? operationalStyles.statusProgress
      : tone === 'danger'
        ? operationalStyles.statusDanger
        : operationalStyles.statusWarning;
  return (
    <View style={[operationalStyles.operationRow, last && operationalStyles.operationRowLast]}>
      <View style={operationalStyles.operationIcon}>
        <Ionicons name={icon} size={18} color={appearanceColor(colors.navy, 'text')} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={operationalStyles.operationTitle}>{title}</Text>
        <Text style={operationalStyles.operationDetail}>{detail}</Text>
      </View>
      <View style={[operationalStyles.statusPill, toneStyle]}>
        <Text style={operationalStyles.statusPillText}>{status}</Text>
      </View>
    </View>
  );
}

function NotRegisteredEmployeesModal({
  visible,
  page,
  search,
  loading,
  onSearchChange,
  onApplySearch,
  onClose,
  onLoadMore,
}: {
  visible: boolean;
  page: EducationalNotRegisteredPage | null;
  search: string;
  loading: boolean;
  onSearchChange: (value: string) => void;
  onApplySearch: () => void;
  onClose: () => void;
  onLoadMore: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  return (
    <Modal visible={visible} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={onClose}>
      <SafeAreaView style={operationalStyles.modalBackdrop}>
        <KeyboardAvoidingView
          style={operationalStyles.modalKeyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={operationalStyles.peopleModal}>
          <View style={operationalStyles.modalHandle} />
          <View style={operationalStyles.modalHeader}>
            <View style={operationalStyles.modalHeaderIcon}>
              <Ionicons name="people-outline" size={22} color={appearanceColor(colors.coral, 'accent')} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={operationalStyles.modalKicker}>REGISTRATION COVERAGE</Text>
              <Text style={operationalStyles.modalTitle}>Not Registered Employees</Text>
              <Text style={operationalStyles.modalSubtitle}>
                Current target group
              </Text>
            </View>
            <TouchableOpacity style={operationalStyles.modalClose} onPress={onClose} accessibilityLabel="Close">
              <Ionicons name="close" size={21} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>
          </View>

          <View style={operationalStyles.modalSummaryRow}>
            <ModalSummary label="Target" value={page?.targetAudienceCount || 0} />
            <ModalSummary label="Registered" value={page?.registeredCount || 0} positive />
            <ModalSummary label="Not Registered" value={page?.notRegisteredCount || 0} alert />
          </View>

          <View style={operationalStyles.searchRow}>
            <TextInput
              value={search}
              onChangeText={onSearchChange}
              onSubmitEditing={onApplySearch}
              placeholder="Search name or employee ID"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              style={operationalStyles.searchInput}
              returnKeyType="search"
            />
            <TouchableOpacity style={operationalStyles.searchButton} onPress={onApplySearch}>
              <Ionicons name="search" size={19} color={colors.white} />
            </TouchableOpacity>
          </View>

          <ScrollView {...keyboardAwareScrollProps} style={operationalStyles.peopleList} contentContainerStyle={operationalStyles.peopleListContent} showsVerticalScrollIndicator={false}>
            {loading && !page ? (
              <View style={operationalStyles.modalLoading}>
                <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
                <Text style={operationalStyles.modalLoadingText}>Checking registration coverage...</Text>
              </View>
            ) : page?.employees.length ? page.employees.map((employee) => (
              <View key={`${employee.employeeDocumentId || ''}:${employee.employeeId}`} style={operationalStyles.employeeRow}>
                <View style={operationalStyles.employeeAvatar}>
                  <Text style={operationalStyles.employeeAvatarText}>{initials(employee.fullName)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={operationalStyles.employeeNameRow}>
                    <Text style={operationalStyles.employeeName}>{employee.fullName || 'Employee'}</Text>
                    {employee.waitlisted && (
                      <View style={operationalStyles.waitlistedBadge}>
                        <Text style={operationalStyles.waitlistedBadgeText}>WAITLISTED</Text>
                      </View>
                    )}
                  </View>
                  <Text style={operationalStyles.employeeMeta}>Employee ID: {employee.employeeId || 'Unavailable'}</Text>
                  <Text style={operationalStyles.employeeReason}>{audienceReasonLabel(employee.targetReason)}</Text>
                </View>
              </View>
            )) : (
              <View style={operationalStyles.modalEmpty}>
                <Ionicons name="checkmark-circle-outline" size={36} color={appearanceColor(colors.sage, 'success')} />
                <Text style={operationalStyles.modalEmptyTitle}>No matching employees</Text>
                <Text style={operationalStyles.modalEmptyDetail}>Everyone is registered, or no employee matches your search.</Text>
              </View>
            )}

            {!!page?.nextOffset && (
              <EducationalButton
                title={loading ? 'Loading...' : 'Load More Employees'}
                onPress={onLoadMore}
                disabled={loading}
                secondary
              />
            )}
            {loading && !!page && <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginVertical: 14 }} />}
          </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function ModalSummary({ label, value, positive = false, alert = false }: { label: string; value: number; positive?: boolean; alert?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagementDetails);
  const operationalStyles = appearance.styles;
  return (
    <View style={operationalStyles.modalSummaryCell}>
      <Text style={[operationalStyles.modalSummaryValue, positive && { color: appearanceColor(colors.sage, 'success') }, alert && { color: appearanceColor(colors.coral, 'accent') }]}>{value}</Text>
      <Text style={operationalStyles.modalSummaryLabel}>{label}</Text>
    </View>
  );
}

function initials(value: string): string {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'E';
  return `${parts[0]?.[0] || ''}${parts[1]?.[0] || ''}`.toUpperCase();
}

function audienceReasonLabel(value: string): string {
  const reason = String(value || 'Target Audience').trim();
  if (reason === 'all') return 'Matched by All Staff';
  if (reason === 'orientee') return 'Matched by Orientee Audience';
  if (reason.startsWith('role:')) return `Matched by Role: ${reason.slice(5).replace(/_/g, ' ')}`;
  if (reason.startsWith('employee')) return 'Matched as a Specific Employee';
  return 'Target Audience Member';
}

const baseReviewedStyles = StyleSheet.create({
  coverageCard: {
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(23,62,116,0.10)',
    marginBottom: 14,
    shadowColor: '#10213D',
    shadowOpacity: 0.10,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  coverageHero: { padding: 18, overflow: 'hidden' },
  coverageOrbLarge: { position: 'absolute', width: 170, height: 170, borderRadius: 999, right: -62, top: -92, backgroundColor: 'rgba(255,255,255,0.07)' },
  coverageOrbSmall: { position: 'absolute', width: 82, height: 82, borderRadius: 999, left: -28, bottom: -34, backgroundColor: 'rgba(255,255,255,0.05)' },
  coverageHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionProgressBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F3F0FF', borderWidth: 1, borderColor: '#DDD5FF', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 14 },
  actionProgressTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  actionProgressDetail: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', lineHeight: 14, marginTop: 2 },
  coverageIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  coverageKicker: { color: 'rgba(255,255,255,0.62)', fontSize: 10, fontWeight: '900', letterSpacing: 1.1 },
  coverageTitle: { color: colors.white, fontSize: 19, fontWeight: '900', letterSpacing: -0.45, marginTop: 3 },
  coverageSubtitle: { color: 'rgba(255,255,255,0.68)', fontSize: 11, fontWeight: '700', marginTop: 4 },
  ratePill: { minWidth: 54, height: 38, paddingHorizontal: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  ratePillText: { color: colors.white, fontSize: 15, fontWeight: '900' },
  progressTrack: { height: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden', marginTop: 17 },
  progressFill: { height: '100%', borderRadius: 999, backgroundColor: '#77D8AD' },
  coverageMetrics: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 15, backgroundColor: '#FBFCFF' },
  metricCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  metricDivider: { width: 1, backgroundColor: 'rgba(16,33,61,0.08)', marginVertical: 3 },
  metricIcon: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF3FF' },
  metricIconPositive: { backgroundColor: '#E8F7EF' },
  metricValue: { color: colors.text, fontSize: 23, fontWeight: '900', marginTop: 7 },
  metricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 2 },
  coverageActionRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 15, paddingVertical: 14, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)' },
  coverageActionIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF3F1' },
  coverageActionTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  coverageActionDetail: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 15, marginTop: 2 },
  coverageActionValue: { color: colors.coral, fontSize: 21, fontWeight: '900' },
  waitlistRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 15, marginBottom: 14, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#FFE3AA' },
  waitlistDot: { width: 8, height: 8, borderRadius: 999, backgroundColor: colors.amber },
  waitlistText: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '800' },
  waitlistValue: { color: colors.amber, fontSize: 15, fontWeight: '900' },
  operationsCard: { backgroundColor: colors.white, borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 15, paddingTop: 15, marginBottom: 14, shadowColor: '#10213D', shadowOpacity: 0.07, shadowRadius: 16, shadowOffset: { width: 0, height: 7 }, elevation: 3 },
  operationsHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingBottom: 11 },
  operationsHeaderIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF' },
  operationsKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 1.05 },
  operationsTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 2 },
  operationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)' },
  operationRowLast: { paddingBottom: 15 },
  operationIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F7FB' },
  operationTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  operationDetail: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', lineHeight: 14, marginTop: 2 },
  statusPill: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999 },
  statusSuccess: { backgroundColor: '#E7F7EE' },
  statusProgress: { backgroundColor: '#EDF2FF' },
  statusWarning: { backgroundColor: '#FFF4DB' },
  statusDanger: { backgroundColor: '#FFE9E7' },
  statusPillText: { color: colors.text, fontSize: 9, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.35 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,27,53,0.60)' },
  modalKeyboard: { flex: 1, justifyContent: 'flex-end' },
  peopleModal: { maxHeight: '91%', minHeight: '64%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden', paddingTop: 8 },
  modalHandle: { width: 46, height: 5, borderRadius: 999, alignSelf: 'center', backgroundColor: 'rgba(16,33,61,0.16)', marginBottom: 7 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 18, paddingBottom: 14 },
  modalHeaderIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  modalKicker: { color: colors.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.0 },
  modalTitle: { color: colors.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  modalSubtitle: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 3 },
  modalClose: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder },
  modalSummaryRow: { flexDirection: 'row', marginHorizontal: 18, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, paddingVertical: 12, marginBottom: 12 },
  modalSummaryCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  modalSummaryValue: { color: colors.text, fontSize: 20, fontWeight: '900' },
  modalSummaryLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '800', textAlign: 'center', marginTop: 3 },
  searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 18, marginBottom: 10 },
  searchInput: { flex: 1, minHeight: 48, borderRadius: 15, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '700' },
  searchButton: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  peopleList: { flex: 1 },
  peopleListContent: { paddingHorizontal: 18, paddingBottom: 34 },
  employeeRow: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 13, marginBottom: 9 },
  employeeAvatar: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1FF' },
  employeeAvatarText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  employeeNameRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  employeeName: { color: colors.text, fontSize: 14, fontWeight: '900', flexShrink: 1 },
  employeeMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  employeeReason: { color: colors.blue, fontSize: 10, fontWeight: '800', marginTop: 3, textTransform: 'capitalize' },
  waitlistedBadge: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 999, backgroundColor: '#FFF1CF' },
  waitlistedBadgeText: { color: colors.amber, fontSize: 8, fontWeight: '900', letterSpacing: 0.45 },
  modalLoading: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 10 },
  modalLoadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  modalEmpty: { minHeight: 220, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 },
  modalEmptyTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 10 },
  modalEmptyDetail: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, textAlign: 'center', marginTop: 5 },
});

function actionProgressLabel(label: string): string {
  if (label === 'publish') return 'Publishing activity';
  if (label === 'announce') return 'Refreshing notification campaign';
  if (label === 'completed') return 'Completing activity';
  if (label === 'cancelled') return 'Cancelling activity';
  if (label === 'delete_draft') return 'Deleting activity Draft';
  if (label.startsWith('start_')) return 'Starting session';
  if (label.startsWith('end_')) return 'Ending session and finalizing attendance';
  if (label.startsWith('cancel_')) return 'Updating session status';
  if (label.startsWith('attendance_')) return 'Saving attendance';
  if (label.startsWith('approve_') || label.startsWith('reject_')) return 'Processing attendance request';
  if (label.startsWith('remove_course_')) return 'Removing course enrollment';
  if (label === 'assign_participants') return 'Assigning participants';
  return 'Processing secure action';
}

function actionErrorTitle(label: string): string {
  if (label.startsWith('cancel_')) return 'Session cannot be cancelled';
  if (label.startsWith('attendance_')) return 'Attendance unavailable';
  if (label === 'publish') return 'Could not publish activity';
  if (label === 'announce') return 'Notification unavailable';
  if (label === 'delete_draft') return 'Draft could not be deleted';
  return 'Request unavailable';
}

function sessionStatusLabel(
  status: EducationalSession['status'],
  cancellationType?: EducationalSession['cancellationType'],
): string {
  if (status === 'cancelled' && cancellationType === 'not_held') return 'Not Held';
  if (status === 'attendance_open') return 'Attendance Open';
  if (status === 'booking_closed') return 'Booking Closed';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function SessionStat({ label, value }: { label: string; value: number }) {
  const educationalStyles = useEducationalStyles();
  return (
    <View style={educationalStyles.sessionStat}>
      <Text style={educationalStyles.sessionStatValue}>{value}</Text>
      <Text style={educationalStyles.sessionStatLabel}>{label}</Text>
    </View>
  );
}

function mergeById<T extends { id: string }>(current: T[], next: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  next.forEach((item) => byId.set(item.id, item));
  return Array.from(byId.values());
}

function SessionSelector({ sessions, selectedId, onSelect }: { sessions: EducationalSession[]; selectedId: string; onSelect: (id: string) => void }) {
  const educationalStyles = useEducationalStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
      <View style={educationalStyles.chipRow}>
        {sessions.map((session) => (
          <TouchableOpacity key={session.id} style={[educationalStyles.chip, selectedId === session.id && educationalStyles.chipActive]} onPress={() => onSelect(session.id)}>
            <Text style={[educationalStyles.chipText, selectedId === session.id && educationalStyles.chipTextActive]}>{formatEducationalDateTime(session.startsAt)}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

function EndSessionModal({
  visible,
  loading,
  unresolvedCount,
  onClose,
  onReview,
  onResolve,
}: {
  visible: boolean;
  loading: boolean;
  unresolvedCount: number;
  onClose: () => void;
  onReview: () => void;
  onResolve: (status?: 'attended' | 'attended_half' | 'no_show') => void;
}) {
  const appearanceColor = useAppearanceColor();
  const educationalStyles = useEducationalStyles();
  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(6,27,53,0.58)' }}>
        <View style={{ width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: colors.white, borderRadius: 8, padding: 20 }}>
          <Text style={educationalStyles.sectionTitle}>End Session</Text>
          {loading ? (
            <View style={{ alignItems: 'center', paddingVertical: 22, gap: 10 }} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={appearanceColor(colors.purple, 'violet')} />
              <Text style={educationalStyles.muted}>Checking attendance before closing the Session...</Text>
            </View>
          ) : (
            <>
              <Text style={educationalStyles.muted}>
                {unresolvedCount
                  ? `${unresolvedCount} attendance record(s) are Not Recorded.`
                  : 'Attendance is complete.'}
              </Text>
              {unresolvedCount > 0 ? (
                <>
                  <EducationalButton title="Mark All Attended" onPress={() => onResolve('attended')} />
                  <EducationalButton title="Mark All Attended Half Session" onPress={() => onResolve('attended_half')} secondary />
                  <EducationalButton title="Mark All No Show" onPress={() => onResolve('no_show')} secondary />
                  <EducationalButton title="Review Individually" onPress={onReview} secondary />
                </>
              ) : (
                <EducationalButton title="End Session" onPress={() => onResolve()} />
              )}
            </>
          )}
          <EducationalButton title="Cancel" onPress={onClose} secondary />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
