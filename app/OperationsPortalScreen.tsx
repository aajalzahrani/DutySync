import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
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
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { httpsCallable } from './viewAs/guardedFunctions';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, cloudFunctions, db } from './firebaseConfig';
import { useAppSession } from './session/AppSessionContext';
import { colors, shadow } from './theme';
import ActingChairpersonField, { MANPOWER_ACTING_FORM_ENABLED, useChairpersonAssignments, resolveChairpersonDepartment, type ActingChairpersonChoice } from './manpower/ActingChairpersonField';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import { createProtectedActingBooking, decideProtectedActingBooking } from './manpower/manpowerBookingService';
import { formatDateTime, formatHumanDate, PremiumCard, roleKey } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { getPeriodForDate } from './usePeriodCalculation';
import { RequestTimelineEvent, makeTimelineEvent } from './requestTimeline';
import { finalizeSwapDecision, type SwapOperationReasonCode } from './swapDecisionService';
import RosterImport from './components/RosterImport';
import SemanticTextInput from './components/SemanticTextInput';
import { BOOKING_LEAVE_TYPES, normalizeLeaveTypeName } from './leaveTypes';
import { mutateTrustedWorkflow, workflowVersion } from './notifications/trustedWorkflowService';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import SwapRejectionReasonPanel from './SwapRejectionReasonPanel';

type PortalQueueKey = 'requests' | 'bookings' | 'swaps' | 'access';

type PortalRequest = {
  id: string;
  r3Revision?: number;
  updatedAt?: any;
  employeeId: string;
  employeeName: string;
  requestType: string;
  status: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  notes: string;
  createdAt?: any;
  decisionBy?: string;
  decisionDate?: any;
  timeline?: RequestTimelineEvent[];
};

type PortalBooking = {
  id: string;
  r3Revision?: number;
  updatedAt?: any;
  manpowerBookingManaged?: boolean;
  employeeId: string;
  employeeName: string;
  employeeEmail?: string;
  status: string;
  totalBookingPeriod: string;
  officialSystemEntryDeadline?: string;
  createdAt?: any;
  confirmedAt?: any;
  cancelledAt?: any;
  segments: Array<{ vacationType: string; from: string; to: string }>;
};

type PortalSwap = {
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
  operationReviewReason?: string;
  operationReviewReasons?: string[];
  operationReviewHardReasons?: string[];
  autoApprovalEvaluation?: any;
};

type PortalAccessRequest = {
  id: string;
  fullName: string;
  employeeId: string;
  email: string;
  requestedRole: string;
  reason: string;
  status: string;
  createdAt?: any;
  reviewedAt?: any;
  reviewedBy?: string;
};

type EmployeeLite = {
  id: string;
  employeeId: string;
  fullName: string;
  email?: string;
  lineManagerId?: string;
};

type SegmentDraft = {
  id: string;
  vacationType: string;
  from: string;
  to: string;
};

const VACATION_TYPES = BOOKING_LEAVE_TYPES;

const OWNER_ACCESS = ['owner'];
const PORTAL_ACCESS = ['owner', 'operation'];

async function waitForPortalAuthReady(timeoutMs = 4000) {
  if (auth.currentUser) {
    try {
      await auth.currentUser.getIdToken();
    } catch {}
    return auth.currentUser;
  }

  return await new Promise<any>((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error('Your web session is not ready yet. Please sign in again and retry.'));
    }, timeoutMs);

    const unsubscribe = onAuthStateChanged(
      auth,
      async (firebaseUser) => {
        if (!firebaseUser) return;
        clearTimeout(timeout);
        unsubscribe();
        try {
          await firebaseUser.getIdToken();
        } catch {}
        resolve(firebaseUser);
      },
      (error) => {
        clearTimeout(timeout);
        unsubscribe();
        reject(error);
      }
    );
  });
}

export default function OperationsPortalScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const session = useAppSession();
  const { signOutSafely, verificationStatus } = session;
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const isOwner = verificationStatus === 'verified' && OWNER_ACCESS.includes(currentRole);
  const allowed = verificationStatus === 'verified' && PORTAL_ACCESS.includes(currentRole);
  const { width } = useWindowDimensions();
  const desktop = width >= 1180;
  const queueTabs = useMemo(
    () =>
      [
        { key: 'requests', label: 'Requests', icon: 'document-text-outline' },
        { key: 'bookings', label: 'Bookings', icon: 'ticket-outline' },
        { key: 'swaps', label: 'Swap Approvals', icon: 'swap-horizontal-outline' },
        ...(isOwner ? [{ key: 'access', label: 'Access', icon: 'person-add-outline' }] : []),
      ] as Array<{ key: PortalQueueKey; label: string; icon: string }>,
    [isOwner]
  );

  const [activeQueue, setActiveQueue] = useState<PortalQueueKey>('requests');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<PortalRequest[]>([]);
  const [bookings, setBookings] = useState<PortalBooking[]>([]);
  const [swaps, setSwaps] = useState<PortalSwap[]>([]);
  const [accessRequests, setAccessRequests] = useState<PortalAccessRequest[]>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [creatingBooking, setCreatingBooking] = useState(false);
  const [bookingQuery, setBookingQuery] = useState('');
  const [bookingDeadline, setBookingDeadline] = useState('');
  const [rosterModal, setRosterModal] = useState(false);
  const [loadIssues, setLoadIssues] = useState<string[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [employeesLoaded, setEmployeesLoaded] = useState(false);
  const manpowerRuntime = useManpowerRuntimeRelease(allowed && activeQueue === 'bookings');
  const actingFormEnabled = manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED && allowed && ['owner','operation'].includes(currentRole) && activeQueue === 'bookings';
  const { config: chairConfig, loading: chairLoading, error: chairError } = useChairpersonAssignments(actingFormEnabled);
  const [actingBookingEmployee, setActingBookingEmployee] = useState<EmployeeLite | null>(null);
  const [actingChoices, setActingChoices] = useState<Record<string, ActingChairpersonChoice | null>>({});
  const actingBookingDepartment = resolveChairpersonDepartment(chairConfig, actingBookingEmployee?.employeeId || '');
  const [bookingSegments, setBookingSegments] = useState<SegmentDraft[]>([
    { id: 'seg-1', vacationType: 'Annual Leave', from: '', to: '' },
  ]);

  useEffect(() => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    void loadPortal();
  }, [allowed]);

  useEffect(() => {
    const currentList = getActiveList();
    if (!currentList.length) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !currentList.some((item) => item.id === selectedId)) {
      setSelectedId(currentList[0].id);
    }
  }, [activeQueue, requests, bookings, swaps, accessRequests]);

  async function loadPortal(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      if (Platform.OS === 'web') {
        await waitForPortalAuthReady();
      }
      const issues: string[] = [];

      const requestJob = getDocs(query(collection(db, 'requests'), orderBy('createdAt', 'desc'), limit(150)))
        .then((snap) =>
          snap.docs
            .map((item) => normalizeRequest(item.id, item.data()))
            .filter((item) => String(item.status).toLowerCase().includes('pending'))
            .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
        )
        .catch((error: any) => {
          issues.push(`Requests: ${String(error?.message || error)}`);
          return null as PortalRequest[] | null;
        });

      const bookingJob = getDocs(query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(150)))
        .then((snap) =>
          snap.docs
            .map((item) => normalizeBooking(item.id, item.data()))
            .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
        )
        .catch((error: any) => {
          issues.push(`Bookings: ${String(error?.message || error)}`);
          return null as PortalBooking[] | null;
        });

      const swapJob = getDocs(query(collection(db, 'swaps'), orderBy('updatedAt', 'desc'), limit(80)))
        .then((snap) =>
          snap.docs
            .map((item) => normalizeSwap(item.id, item.data()))
            .filter((item) => item.status === 'pending_supervisor')
            .sort((a, b) => sortableTime(b.updatedAt || b.createdAt) - sortableTime(a.updatedAt || a.createdAt))
        )
        .catch((error: any) => {
          issues.push(`Swaps: ${String(error?.message || error)}`);
          return null as PortalSwap[] | null;
        });

      const accessJob = isOwner
        ? getDocs(query(collection(db, 'accessRequests'), orderBy('createdAt', 'desc'), limit(80)))
            .then((snap) => snap.docs.map((item: any) => normalizeAccessRequest(item.id, item.data())))
            .catch((error: any) => {
              issues.push(`Access requests: ${String(error?.message || error)}`);
              return null as PortalAccessRequest[] | null;
            })
        : Promise.resolve([] as PortalAccessRequest[] | null);

      const [nextRequests, nextBookings, nextSwaps, nextAccess] = await Promise.all([
        requestJob,
        bookingJob,
        swapJob,
        accessJob,
      ]);

      if (nextRequests) setRequests(nextRequests);
      if (nextBookings) setBookings(nextBookings);
      if (nextSwaps) setSwaps(nextSwaps);
      if (nextAccess) setAccessRequests(nextAccess);
      setLoadIssues(issues);

      const nothingLoaded =
        nextRequests === null &&
        nextBookings === null &&
        nextSwaps === null &&
        (isOwner ? nextAccess === null : true);

      if (nothingLoaded && issues.length) {
        Alert.alert('Load failed', issues[0]);
      }
    } catch (error) {
      console.log('Portal load error:', error);
      setLoadIssues([String((error as any)?.message || error || 'Could not load the desktop portal data.')]);
      Alert.alert('Load failed', String((error as any)?.message || 'Could not load the desktop portal data.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  function getActiveList() {
    if (activeQueue === 'requests') return requests;
    if (activeQueue === 'bookings') return bookings;
    if (activeQueue === 'swaps') return swaps;
    return accessRequests;
  }

  const filteredList = useMemo(() => {
    const value = search.trim().toLowerCase();
    const source = getActiveList();
    if (!value) return source;

    return source.filter((item: any) => {
      const bucket = [
        item.employeeName,
        item.employeeId,
        item.fullName,
        item.email,
        item.fromUserName,
        item.toUserName,
        item.requestType,
        item.status,
      ]
        .map((entry) => String(entry || '').toLowerCase())
        .join(' ');
      return bucket.includes(value);
    });
  }, [activeQueue, search, requests, bookings, swaps, accessRequests]);

  const selectedItem = useMemo(
    () => filteredList.find((item: any) => item.id === selectedId) || filteredList[0] || null,
    [filteredList, selectedId]
  );

  const bookingCandidates = useMemo(() => {
    const value = bookingQuery.trim().toLowerCase();
    if (!value) return [];
    return employees
      .filter((item) => `${item.fullName} ${item.employeeId} ${item.email || ''}`.toLowerCase().includes(value))
      .slice(0, 16);
  }, [employees, bookingQuery]);

  async function loadEmployees() {
    if (loadingEmployees || employeesLoaded) return;
    try {
      setLoadingEmployees(true);
      const snap = await getDocs(query(collection(db, 'employeeOperationalDirectory'), where('isActive', '==', true), limit(700)));
      const nextEmployees = snap.docs
        .map((item) => normalizeEmployee(item.id, item.data()))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      setEmployees(nextEmployees);
      setEmployeesLoaded(true);
    } catch (error: any) {
      console.log('Portal employees load error:', error);
      setLoadIssues((prev) => [...prev, `Employees: ${String(error?.message || error)}`].slice(-6));
      Alert.alert('Employee load failed', String(error?.message || 'Could not load active employees.'));
    } finally {
      setLoadingEmployees(false);
    }
  }

  async function decideRequest(item: PortalRequest, decision: 'Approved' | 'Rejected') {
    try {
      await mutateTrustedWorkflow(session.authUid, {action:decision === 'Approved' ? 'request.approve' : 'request.reject',
        entityId:item.id,...workflowVersion(item)});
      await loadPortal(true);
    } catch (error) {
      console.log('Portal request decision error:', error);
      Alert.alert('Action failed', 'Could not update this request.');
    }
  }

  async function markBookingConfirmed(item: PortalBooking) {
    try {
      if (item.manpowerBookingManaged) {
        await decideProtectedActingBooking(item.id, 'confirm');
      } else {
      await mutateTrustedWorkflow(session.authUid, {action:'booking.confirm',entityId:item.id,...workflowVersion(item)});
      }
            await loadPortal(true);
    } catch (error) {
      console.log('Portal booking confirm error:', error);
      Alert.alert('Action failed', 'Could not confirm this booking.');
    }
  }

  async function cancelBooking(item: PortalBooking) {
    try {
      const now = Timestamp.now();
      if (item.manpowerBookingManaged) {
        await decideProtectedActingBooking(item.id, 'cancel');
      } else {
      await mutateTrustedWorkflow(session.authUid, {action:'booking.cancel',entityId:item.id,...workflowVersion(item)});
      }
            await loadPortal(true);
    } catch (error) {
      console.log('Portal booking cancel error:', error);
      Alert.alert('Action failed', 'Could not cancel this booking.');
    }
  }

  async function resendBooking(item: PortalBooking) {
    try {
      await mutateTrustedWorkflow(session.authUid, {action:'booking.resend',entityId:item.id,...workflowVersion(item)});
      await loadPortal(true);
      Alert.alert('Saved', 'Your update has been saved.');
    } catch (error) {
      console.log('Portal booking resend error:', error);
      Alert.alert('Action failed', 'Could not resend this confirmation.');
    }
  }

  async function createBooking(employee: EmployeeLite, actingIds?: string[]) {
    if (actingFormEnabled && (chairLoading || chairError)) {
      Alert.alert('Department assignment unavailable', 'Reopen Bookings and try again.');
      return;
    }
    const department = resolveChairpersonDepartment(chairConfig, employee.employeeId);
    if (actingFormEnabled && department && !actingIds) {
      setActingBookingEmployee(employee);
      setActingChoices({});
      return;
    }
    if (actingFormEnabled && department && (actingIds?.length !== bookingSegments.length || actingIds?.some((id) => !id))) {
      Alert.alert('Acting required', 'Select an Acting Department Chairperson for every vacation period.');
      return;
    }
    const segments = bookingSegments
      .map((item) => ({
        vacationType: normalizeLeaveTypeName(item.vacationType) || item.vacationType.trim(),
        from: normalizeDateString(item.from),
        to: normalizeDateString(item.to),
      }))
      .filter((item) => item.vacationType && item.from && item.to);

    if (!employee?.employeeId) {
      Alert.alert('Select employee', 'Choose the employee first.');
      return;
    }
    if (!segments.length) {
      Alert.alert('Missing booking data', 'Add at least one valid vacation segment.');
      return;
    }

    try {
      setCreatingBooking(true);
      const totalDays = calculateTotalDays(segments);
      const totalBookingPeriod = getTotalPeriod(segments);
      if (actingFormEnabled && department && actingIds?.length) {
        const response = await createProtectedActingBooking({
          employeeDocumentId: employee.id, segments, actingEmployeeDocumentIds: actingIds,
          officialSystemEntryDeadline: normalizeDateString(bookingDeadline),
        });
        setBookingQuery('');
        setBookingDeadline('');
        setBookingSegments([{ id: `seg-${Date.now()}`, vacationType: 'Annual Leave', from: '', to: '' }]);
        setActingBookingEmployee(null);
        setActingChoices({});
        await loadPortal(true);
        setActiveQueue('bookings');
        setSelectedId(response.bookingId);
        Alert.alert('Created', 'Booking confirmation was created.');
        return;
      }
      const response = await mutateTrustedWorkflow(session.authUid, {action:'booking.create',employeeDocumentId:employee.id,
        segments,periodLabels:getSegmentPeriodLabels(segments),officialSystemEntryDeadline:normalizeDateString(bookingDeadline)});
      
      setBookingQuery('');
      setBookingDeadline('');
      setBookingSegments([{ id: `seg-${Date.now()}`, vacationType: 'Annual Leave', from: '', to: '' }]);
      await loadPortal(true);
      setActiveQueue('bookings');
      setSelectedId(response.entityId);
      Alert.alert('Created', 'Booking confirmation was created and reflected in the app.');
    } catch (error) {
      console.log('Portal create booking error:', error);
      Alert.alert('Create failed', 'Could not create this booking.');
    } finally {
      setCreatingBooking(false);
    }
  }

  async function decideSwap(item: PortalSwap, decision: 'approved' | 'rejected_by_supervisor', reasonCode?: SwapOperationReasonCode, reasonNote?: string) {
    try {
      await finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote);

      await loadPortal(true);
    } catch (error: any) {
      console.log('Portal swap decision error:', error);
      Alert.alert('Action failed', error?.message || 'Could not update this swap request.');
    }
  }

  async function reviewAccess(item: PortalAccessRequest, decision: 'approved' | 'rejected') {
    const currentAuthUser = auth.currentUser;
    if (!currentAuthUser) {
      Alert.alert('Authentication required', 'Please sign in again before reviewing access requests.');
      return;
    }

    try {
      const fn = httpsCallable(cloudFunctions, 'reviewAccessRequest');
      const idToken = await currentAuthUser.getIdToken(true);
      await fn({ requestId: item.id, decision, idToken });
      await loadPortal(true);
    } catch (error: any) {
      console.log('Portal access review error:', error);
      Alert.alert('Action failed', error?.message || 'Could not review this access request.');
    }
  }

  function updateSegment(id: string, field: keyof SegmentDraft, value: string) {
    setBookingSegments((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  }

  function addSegment() {
    setBookingSegments((prev) => [...prev, { id: `seg-${Date.now()}-${prev.length}`, vacationType: 'Annual Leave', from: '', to: '' }]);
  }

  function removeSegment(id: string) {
    setBookingSegments((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  async function handleSignOut() {
    if (session.isViewAsActive) {
      Alert.alert('View As is read-only', 'Exit View As before signing out of your real account.');
      return;
    }
    await signOutSafely();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  }

  if (!allowed) {
    return (
      <SafeAreaView style={p.screen} edges={['top', 'bottom']}>
        <View style={p.centerWrap}>
          <PremiumCard style={p.lockedCard}>
            <Text style={p.lockedTitle}>Operations Portal</Text>
            <Text style={p.lockedSub}>This desktop portal is available for Owner and Operation only.</Text>
            <TouchableOpacity style={p.backBtnWide} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel="Go back">
              <Text style={p.backBtnWideText}>Go Back</Text>
            </TouchableOpacity>
          </PremiumCard>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={p.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {Platform.OS === 'web' ? (
          <View style={p.topBar}>
            <View>
              <Text style={p.kicker}>DutySync</Text>
              <Text style={p.title}>Operations Portal</Text>
              <Text style={p.sub}>Desktop queue for requests, bookings, approvals, and account access.</Text>
            </View>
            <View style={p.topActions}>
              <TouchableOpacity style={p.ghostBtn} onPress={() => setRosterModal(true)} activeOpacity={0.88}>
                <Ionicons name="cloud-upload-outline" size={18} color={appearanceColor(colors.text, 'text')} />
                <Text style={p.ghostBtnText}>Upload Schedule</Text>
              </TouchableOpacity>
              <TouchableOpacity style={p.ghostBtn} onPress={() => loadPortal(true)} activeOpacity={0.88}>
                <Ionicons name="refresh" size={18} color={appearanceColor(colors.text, 'text')} />
                <Text style={p.ghostBtnText}>{refreshing ? 'Refreshing' : 'Refresh'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={p.ghostBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel="Go back">
                <Ionicons name="arrow-back" size={18} color={appearanceColor(colors.text, 'text')} />
                <Text style={p.ghostBtnText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity style={p.ghostBtn} onPress={() => void handleSignOut()} activeOpacity={0.88}>
                <Ionicons name="log-out-outline" size={18} color={appearanceColor(colors.text, 'text')} />
                <Text style={p.ghostBtnText}>Sign out</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={p.nativeJourneyWrap}>
            <ProfileJourneyHero
              title="Operations Portal"
              subtitle="Requests, bookings, approvals, and protected operational access in one workspace."
              eyebrow="OPERATIONS WORKSPACE"
              kind="operation"
              tone="coral"
              onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              preview={session.isViewAsActive}
            />
            <View style={p.nativeActions}>
              <TouchableOpacity style={p.nativeActionBtn} onPress={() => setRosterModal(true)} activeOpacity={0.88} accessibilityRole="button">
                <Ionicons name="cloud-upload-outline" size={18} color={appearanceColor(colors.navy, 'text')} />
                <Text style={p.nativeActionText}>Upload Schedule</Text>
              </TouchableOpacity>
              <TouchableOpacity style={p.nativeActionBtn} onPress={() => loadPortal(true)} activeOpacity={0.88} accessibilityRole="button">
                <Ionicons name="refresh" size={18} color={appearanceColor(colors.navy, 'text')} />
                <Text style={p.nativeActionText}>{refreshing ? 'Refreshing' : 'Refresh'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={p.nativeActionBtn} onPress={() => void handleSignOut()} activeOpacity={0.88} accessibilityRole="button">
                <Ionicons name="log-out-outline" size={18} color={appearanceColor(colors.navy, 'text')} />
                <Text style={p.nativeActionText}>Sign out</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {loading ? (
          <View style={p.loaderWrap}>
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="large" />
          </View>
        ) : (
          <View style={[p.shell, !desktop && p.shellStack]}>
            <View style={[p.sidebar, !desktop && p.sidebarStack]}>
              <PremiumCard style={p.statsCard}>
                <Text style={p.statsTitle}>Queue Snapshot</Text>
                <View style={p.statsGrid}>
                  <SnapshotCard label="Pending Requests" value={requests.length} tone="amber" />
                  <SnapshotCard label="Bookings" value={bookings.filter((item) => item.status === 'Confirmation Sent').length} tone="sage" />
                  <SnapshotCard label="Swap Approvals" value={swaps.length} tone="purple" />
                  {isOwner && <SnapshotCard label="Access Requests" value={accessRequests.filter((item) => item.status === 'pending').length} tone="blue" />}
                </View>
              </PremiumCard>

              <PremiumCard>
                <Text style={p.blockTitle}>Portal Sections</Text>
                <View style={p.tabColumn}>
                  {queueTabs.map((tab) => {
                    const active = activeQueue === tab.key;
                    return (
                      <TouchableOpacity
                        key={tab.key}
                        style={[p.queueTab, active && p.queueTabActive]}
                        onPress={() => setActiveQueue(tab.key)}
                        activeOpacity={0.88}
                      >
                        <View style={[p.queueTabIcon, active && p.queueTabIconActive]}>
                          <Ionicons name={tab.icon as any} size={18} color={active ? '#fff' : appearanceColor(colors.coral, 'accent')} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[p.queueTabTitle, active && p.queueTabTitleActive]}>{tab.label}</Text>
                          <Text style={[p.queueTabSub, active && p.queueTabSubActive]}>{describeQueue(tab.key)}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </PremiumCard>

              <PremiumCard>
                <Text style={p.blockTitle}>New Booking</Text>
                <Text style={p.helper}>Create a vacation confirmation from the desktop and push it back into the same DutySync flow.</Text>
                <TextInput
                  value={bookingQuery}
                  onChangeText={setBookingQuery}
                  placeholder="Search employee by name, ID, or email"
                  placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                  style={p.searchInput}
                  onFocus={() => {
                    if (!employeesLoaded) void loadEmployees();
                  }}
                />
                {!employeesLoaded ? (
                  <TouchableOpacity style={p.secondaryCta} onPress={() => void loadEmployees()} activeOpacity={0.88} disabled={loadingEmployees}>
                    {loadingEmployees ? <ActivityIndicator color={appearanceColor(colors.text, 'text')} size="small" /> : <Ionicons name="download-outline" size={18} color={appearanceColor(colors.text, 'text')} />}
                    <Text style={p.secondaryCtaText}>{loadingEmployees ? 'Loading employees' : 'Load active employees'}</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    {!bookingQuery.trim() ? (
                      <View style={p.searchHint}>
                        <Ionicons name="search-outline" size={16} color={appearanceColor(colors.mutedText, 'secondary')} />
                        <Text style={p.searchHintText}>Start typing to search employees. The list stays hidden until you search.</Text>
                      </View>
                    ) : (
                      <ScrollView style={p.employeePicker} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                        {bookingCandidates.length ? (
                          bookingCandidates.map((employee) => (
                            <TouchableOpacity
                              key={employee.id}
                              style={p.employeeRow}
                              onPress={() => void createBooking(employee)}
                              activeOpacity={0.88}
                              disabled={creatingBooking}
                            >
                              <View style={p.employeeBadge}>
                                <Text style={p.employeeBadgeText}>{getInitials(employee.fullName)}</Text>
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={p.employeeName}>{employee.fullName}</Text>
                                <Text style={p.employeeMeta}>{employee.employeeId}{employee.email ? `  ${employee.email}` : ''}</Text>
                              </View>
                              <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
                            </TouchableOpacity>
                          ))
                        ) : (
                          <View style={p.searchHint}>
                            <Ionicons name="alert-circle-outline" size={16} color={appearanceColor(colors.mutedText, 'secondary')} />
                            <Text style={p.searchHintText}>No matching employee was found for this search.</Text>
                          </View>
                        )}
                      </ScrollView>
                    )}
                  </>
                )}

                <Text style={[p.blockTitle, { fontSize: 16, marginTop: 14 }]}>Booking Draft</Text>
                <PortalDateField
                  value={bookingDeadline}
                  onChangeText={setBookingDeadline}
                  placeholder="Official system entry deadline (YYYY-MM-DD)"
                  style={p.searchInput}
                />
                {bookingSegments.map((segment, index) => (
                  <View key={segment.id} style={p.segmentCard}>
                    <View style={p.segmentHead}>
                      <Text style={p.segmentTitle}>Segment {index + 1}</Text>
                      {bookingSegments.length > 1 && (
                        <TouchableOpacity onPress={() => removeSegment(segment.id)} activeOpacity={0.88}>
                          <Ionicons name="trash-outline" size={16} color={appearanceColor(colors.red, 'danger')} />
                        </TouchableOpacity>
                      )}
                    </View>
                    <PortalSelectField
                      value={segment.vacationType}
                      onChangeText={(value) => updateSegment(segment.id, 'vacationType', value)}
                      options={VACATION_TYPES as unknown as string[]}
                      placeholder="Vacation type"
                      style={p.segmentInput}
                    />
                    <View style={p.segmentRow}>
                      <PortalDateField
                        value={segment.from}
                        onChangeText={(value) => updateSegment(segment.id, 'from', value)}
                        placeholder="From YYYY-MM-DD"
                        style={p.segmentHalf}
                      />
                      <PortalDateField
                        value={segment.to}
                        onChangeText={(value) => updateSegment(segment.id, 'to', value)}
                        placeholder="To YYYY-MM-DD"
                        style={p.segmentHalf}
                      />
                    </View>
                  </View>
                ))}
                {actingFormEnabled && actingBookingDepartment && actingBookingEmployee ? (
                  <View style={p.segmentCard}>
                    <View style={p.segmentHead}>
                      <Text style={p.segmentTitle}>Acting for {actingBookingEmployee.fullName}</Text>
                      <TouchableOpacity onPress={() => { setActingBookingEmployee(null); setActingChoices({}); }} accessibilityRole="button" accessibilityLabel="Change selected chairperson">
                        <Ionicons name="close-circle-outline" size={21} color={appearanceColor(colors.coral, 'accent')} />
                      </TouchableOpacity>
                    </View>
                    {bookingSegments.map((segment, index) => (
                      <ActingChairpersonField
                        key={segment.id} value={actingChoices[segment.id] || null}
                        excludeEmployeeId={actingBookingEmployee.employeeId}
                        onChange={(choice) => setActingChoices((current) => ({ ...current, [segment.id]: choice }))}
                        heading={`Acting Department Chairperson · Period ${index + 1}`}
                      />
                    ))}
                    <TouchableOpacity style={p.secondaryCta}
                      onPress={() => void createBooking(actingBookingEmployee, bookingSegments.map((segment) => actingChoices[segment.id]?.documentId || ''))}
                      disabled={creatingBooking} accessibilityRole="button" accessibilityLabel="Send chairperson vacation confirmation">
                      {creatingBooking ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : <><Ionicons name="checkmark-circle-outline" size={19} color={appearanceColor(colors.coral, 'accent')}/><Text style={p.secondaryCtaText}>Send Confirmation</Text></>}
                    </TouchableOpacity>
                  </View>
                ) : null}
                <TouchableOpacity style={p.secondaryCta} onPress={addSegment} activeOpacity={0.88}>
                  <Ionicons name="add" size={18} color={appearanceColor(colors.text, 'text')} />
                  <Text style={p.secondaryCtaText}>Add segment</Text>
                </TouchableOpacity>
              </PremiumCard>
            </View>

            <View style={p.mainColumn}>
              <PremiumCard>
                {!!loadIssues.length && (
                  <View style={p.issueBanner}>
                    <Text style={p.issueBannerTitle}>Portal load issues</Text>
                    <Text style={p.issueBannerText}>{loadIssues.slice(0, 3).join(' | ')}</Text>
                  </View>
                )}
                <View style={p.queueHead}>
                  <View>
                    <Text style={p.queueTitle}>{queueTabs.find((tab) => tab.key === activeQueue)?.label}</Text>
                    <Text style={p.queueSub}>{describeQueue(activeQueue)}</Text>
                  </View>
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Filter current queue"
                    placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                    style={[p.searchInput, p.queueSearch]}
                  />
                </View>

                {!filteredList.length ? (
                  <View style={p.emptyWrap}>
                    <Text style={p.emptyTitle}>Nothing waiting here</Text>
                    <Text style={p.emptySub}>This queue is currently clear.</Text>
                  </View>
                ) : (
                  <View style={[p.queueBody, !desktop && p.queueBodyStack]}>
                    <ScrollView style={[p.listPane, !desktop && p.listPaneStack]} showsVerticalScrollIndicator={false}>
                      {filteredList.map((item: any) => {
                        const selected = selectedItem?.id === item.id;
                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[p.listRow, selected && p.listRowActive]}
                            onPress={() => setSelectedId(item.id)}
                            activeOpacity={0.88}
                          >
                            <View style={p.listRowTop}>
                              <Text numberOfLines={1} style={p.listRowTitle}>{getRowTitle(activeQueue, item)}</Text>
                              <QueueStatusPill queue={activeQueue} status={item.status} />
                            </View>
                            <Text numberOfLines={2} style={p.listRowSub}>{getRowSubtitle(activeQueue, item)}</Text>
                            <Text style={p.listRowMeta}>{getRowMeta(activeQueue, item)}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    <View style={[p.detailPane, !desktop && p.detailPaneStack]}>
                      {selectedItem ? (
                        <>
                          {activeQueue === 'requests' && (
                            <RequestDetail
                              item={selectedItem as PortalRequest}
                              onApprove={() => void decideRequest(selectedItem as PortalRequest, 'Approved')}
                              onReject={() => void decideRequest(selectedItem as PortalRequest, 'Rejected')}
                            />
                          )}
                          {activeQueue === 'bookings' && (
                            <BookingDetail
                              item={selectedItem as PortalBooking}
                              onConfirm={() => void markBookingConfirmed(selectedItem as PortalBooking)}
                              onCancel={() => void cancelBooking(selectedItem as PortalBooking)}
                              onResend={() => void resendBooking(selectedItem as PortalBooking)}
                              onEdit={['owner','operation'].includes(roleKey(user?.role)) && !session.isViewAsActive && !session.isShowcaseActive && session.verificationStatus === 'verified'
                                ? () => navigation.navigate('Bookings', { editBookingId: selectedItem.id }) : undefined}
                            />
                          )}
                          {activeQueue === 'swaps' && (
                            <SwapDetail
                              item={selectedItem as PortalSwap}
                              onApprove={() => void decideSwap(selectedItem as PortalSwap, 'approved')}
                              onReject={(code, note) => void decideSwap(selectedItem as PortalSwap, 'rejected_by_supervisor', code, note)}
                            />
                          )}
                          {activeQueue === 'access' && (
                            <AccessDetail
                              item={selectedItem as PortalAccessRequest}
                              onApprove={() => void reviewAccess(selectedItem as PortalAccessRequest, 'approved')}
                              onReject={() => void reviewAccess(selectedItem as PortalAccessRequest, 'rejected')}
                            />
                          )}
                        </>
                      ) : null}
                    </View>
                  </View>
                )}
              </PremiumCard>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
      <RosterImport visible={rosterModal} onClose={() => setRosterModal(false)} user={user} />
    </SafeAreaView>
  );
}

function PortalDateField({
  value,
  onChangeText,
  placeholder,
  style,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  style?: any;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return (
    <SemanticTextInput
      semanticType="date"
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
      style={[p.segmentInput, style]}
    />
  );
}

function PortalSelectField({
  value,
  onChangeText,
  options,
  placeholder,
  style,
}: {
  value: string;
  onChangeText: (value: string) => void;
  options: string[];
  placeholder?: string;
  style?: any;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const normalizedOptions = [
    { label: placeholder || 'Select option', value: '', disabled: true },
    ...options.map((option) => ({ label: option, value: option })),
  ];

  return (
    <View style={[p.segmentInput, p.selectWrap, style]}>
      <SemanticTextInput
        value={value}
        onChangeText={onChangeText}
        options={normalizedOptions}
        accessibilityLabel={placeholder || 'Select option'}
        style={p.semanticSelect}
      />
      <Ionicons name="chevron-down" size={16} color={appearanceColor(colors.mutedText, 'secondary')} style={p.selectIcon} />
    </View>
  );
}

function RequestDetail({
  item,
  onApprove,
  onReject,
}: {
  item: PortalRequest;
  onApprove: () => void;
  onReject: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Text style={p.detailTitle}>{displayRequestType(item.requestType)}</Text>
      <Text style={p.detailSub}>{item.employeeName}  {item.employeeId}</Text>
      <InfoGrid
        rows={[
          { label: 'Status', value: item.status },
          { label: 'Submitted', value: formatDateTime(item.createdAt) },
          { label: 'Period', value: item.startDate ? getPeriodForDate(new Date(`${item.startDate}T00:00:00`)).label : 'Not available' },
          { label: 'Range', value: `${formatHumanDate(item.startDate, { month: 'short', day: 'numeric' })}  ${formatHumanDate(item.endDate, { month: 'short', day: 'numeric', year: 'numeric' })}` },
          { label: 'Days', value: String(item.totalDays || 0) },
          { label: 'Notes', value: item.notes || 'No notes' },
        ]}
      />
      <ActionRow>
        <PortalButton title="Approve Request" tone="sage" onPress={onApprove} />
        <PortalButton title="Reject Request" tone="red" onPress={onReject} />
      </ActionRow>
    </ScrollView>
  );
}

function BookingDetail({
  item,
  onConfirm,
  onCancel,
  onResend,
  onEdit,
}: {
  item: PortalBooking;
  onConfirm: () => void;
  onCancel: () => void;
  onResend: () => void;
  onEdit?: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Text style={p.detailTitle}>{item.employeeName}</Text>
      <Text style={p.detailSub}>{item.employeeId}{item.employeeEmail ? `  ${item.employeeEmail}` : ''}</Text>
      <InfoGrid
        rows={[
          { label: 'Status', value: item.status },
          { label: 'Booking Period', value: item.totalBookingPeriod || 'Not available' },
          { label: 'Created', value: formatDateTime(item.createdAt) },
          { label: 'Deadline', value: item.officialSystemEntryDeadline || 'Not set' },
          { label: 'Segments', value: item.segments.length ? item.segments.map((seg) => `${seg.vacationType}: ${seg.from} to ${seg.to}`).join('\n') : 'No segments' },
        ]}
      />
      <ActionRow>
        {!!onEdit && item.manpowerBookingManaged && item.status !== 'Cancelled' && <PortalButton title="Edit Booking" tone="navy" onPress={onEdit} />}
        <PortalButton title="Mark Confirmed" tone="sage" onPress={onConfirm} />
        <PortalButton title="Cancel Booking" tone="red" onPress={onCancel} />
        <PortalButton title="Resend Notification" tone="navy" onPress={onResend} />
      </ActionRow>
    </ScrollView>
  );
}

function SwapDetail({
  item,
  onApprove,
  onReject,
}: {
  item: PortalSwap;
  onApprove: () => void;
  onReject: (code: SwapOperationReasonCode, note: string) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const [rejectOpen, setRejectOpen] = useState(false);
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Text style={p.detailTitle}>Shift Swap Approval</Text>
      <Text style={p.detailSub}>{item.fromUserName}  {item.toUserName}</Text>
      <InfoGrid
        rows={[
          { label: 'Status', value: item.status },
          { label: 'Requested', value: formatDateTime(item.createdAt) },
          { label: 'Employee A Shift', value: `${item.yourShiftType}  ${formatHumanDate(item.yourShiftDate)}` },
          { label: 'Employee B Shift', value: `${item.colleagueShiftType}  ${formatHumanDate(item.colleagueShiftDate)}` },
          { label: 'Note', value: item.note || 'No note' },
        ]}
      />
      <ActionRow>
        <PortalButton title="Approve Swap" tone="sage" onPress={onApprove} />
        <PortalButton title="Reject Swap" tone="red" onPress={() => setRejectOpen((current) => !current)} />
      </ActionRow>
      {rejectOpen && (
        <SwapRejectionReasonPanel
          swap={item}
          compact
          onCancel={() => setRejectOpen(false)}
          onSubmit={(code, note) => { setRejectOpen(false); onReject(code, note); }}
        />
      )}
    </ScrollView>
  );
}

function AccessDetail({
  item,
  onApprove,
  onReject,
}: {
  item: PortalAccessRequest;
  onApprove: () => void;
  onReject: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Text style={p.detailTitle}>{item.fullName}</Text>
      <Text style={p.detailSub}>{item.employeeId || 'No employee ID'}  {item.email}</Text>
      <InfoGrid
        rows={[
          { label: 'Requested role', value: formatRole(item.requestedRole) },
          { label: 'Status', value: item.status },
          { label: 'Submitted', value: formatDateTime(item.createdAt) },
          { label: 'Reason', value: item.reason || 'No reason added' },
        ]}
      />
      <ActionRow>
        <PortalButton title="Approve Access" tone="sage" onPress={onApprove} />
        <PortalButton title="Reject Access" tone="red" onPress={onReject} />
      </ActionRow>
    </ScrollView>
  );
}

function SnapshotCard({ label, value, tone }: { label: string; value: number; tone: 'amber' | 'sage' | 'purple' | 'blue' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const toneMap = {
    amber: { bg: colors.amberSoft, fg: colors.amber },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
    blue: { bg: colors.blueSoft, fg: colors.blue },
  } as const;
  const current = toneMap[tone];
  return (
    <View style={[p.snapshotCard, { backgroundColor: current.bg }]}>
      <Text style={[p.snapshotValue, { color: current.fg }]}>{value}</Text>
      <Text style={p.snapshotLabel}>{label}</Text>
    </View>
  );
}

function InfoGrid({ rows }: { rows: Array<{ label: string; value: string }> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return (
    <View style={p.infoGrid}>
      {rows.map((row) => (
        <View key={`${row.label}-${row.value}`} style={p.infoCell}>
          <Text style={p.infoLabel}>{row.label}</Text>
          <Text style={p.infoValue}>{row.value}</Text>
        </View>
      ))}
    </View>
  );
}

function ActionRow({ children }: { children: React.ReactNode }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  return <View style={p.actionRow}>{children}</View>;
}

function PortalButton({
  title,
  tone,
  onPress,
}: {
  title: string;
  tone: 'sage' | 'red' | 'navy';
  onPress: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const styleMap = {
    sage: { bg: colors.sage, fg: '#fff' },
    red: { bg: colors.red, fg: '#fff' },
    navy: { bg: colors.navy, fg: '#fff' },
  } as const;
  const current = styleMap[tone];
  return (
    <TouchableOpacity style={[p.portalBtn, { backgroundColor: current.bg }]} onPress={onPress} activeOpacity={0.88}>
      <Text style={[p.portalBtnText, { color: current.fg }]}>{title}</Text>
    </TouchableOpacity>
  );
}

function QueueStatusPill({ queue, status }: { queue: PortalQueueKey; status: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.operationsPortal);
  const p = appearance.styles;
  const lower = String(status || '').toLowerCase();
  let bg = colors.amberSoft;
  let fg = colors.amber;
  if (lower.includes('approved') || lower.includes('confirmed')) {
    bg = colors.sageSoft;
    fg = colors.sage;
  }
  if (lower.includes('rejected') || lower.includes('cancelled')) {
    bg = colors.redSoft;
    fg = colors.red;
  }
  if (queue === 'swaps' && lower.includes('pending')) {
    bg = colors.purpleSoft;
    fg = colors.purple;
  }
  return (
    <View style={[p.statusPill, { backgroundColor: bg }]}>
      <Text style={[p.statusPillText, { color: fg }]}>{status}</Text>
    </View>
  );
}

function describeQueue(queue: PortalQueueKey) {
  if (queue === 'requests') return 'Pending employee requests waiting for action';
  if (queue === 'bookings') return 'Vacation confirmations and booking follow-up';
  if (queue === 'swaps') return 'Accepted swaps waiting for operation review';
  return 'New access requests submitted from the public sign-in flow';
}

function getRowTitle(queue: PortalQueueKey, item: any) {
  if (queue === 'requests') return `${item.employeeName}  ${displayRequestType(item.requestType)}`;
  if (queue === 'bookings') return item.employeeName;
  if (queue === 'swaps') return `${item.fromUserName}  ${item.toUserName}`;
  return item.fullName;
}

function getRowSubtitle(queue: PortalQueueKey, item: any) {
  if (queue === 'requests') return `${formatHumanDate(item.startDate, { month: 'short', day: 'numeric' })}  ${formatHumanDate(item.endDate, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  if (queue === 'bookings') return item.totalBookingPeriod || 'Vacation confirmation';
  if (queue === 'swaps') return `${item.yourShiftType}  ${item.yourShiftDate}  ${item.colleagueShiftType}  ${item.colleagueShiftDate}`;
  return `${formatRole(item.requestedRole)}  ${item.email}`;
}

function getRowMeta(queue: PortalQueueKey, item: any) {
  if (queue === 'requests') return `${item.employeeId}  ${formatDateTime(item.createdAt)}`;
  if (queue === 'bookings') return `${item.employeeId}  ${formatDateTime(item.createdAt)}`;
  if (queue === 'swaps') return formatDateTime(item.updatedAt || item.createdAt);
  return `${item.employeeId || 'No ID'}  ${formatDateTime(item.createdAt)}`;
}

function normalizeRequest(id: string, raw: any): PortalRequest {
  const startDate = normalizeDateString(raw?.startDate || raw?.from || raw?.date || raw?.yourShiftDate || '');
  const endDate = normalizeDateString(raw?.endDate || raw?.to || raw?.date || raw?.colleagueShiftDate || startDate);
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
    status: String(raw?.status || 'Pending'),
    startDate,
    endDate,
    totalDays: Number(raw?.totalDays || calculateDays(startDate, endDate)),
    notes,
    createdAt: raw?.createdAt || raw?.submittedOn || raw?.submittedAt || null,
    decisionBy: raw?.decisionBy || '',
    decisionDate: raw?.decisionDate || null,
    timeline: Array.isArray(raw?.timeline) ? raw.timeline : [],
  };
}

function normalizeBooking(id: string, raw: any): PortalBooking {
  return {
    id,
    r3Revision: Number.isSafeInteger(raw?.r3Revision) ? raw.r3Revision : 0,
    updatedAt: raw?.updatedAt ?? null,
    manpowerBookingManaged: raw?.manpowerBookingManaged === true,
    employeeId: String(raw?.employeeId || ''),
    employeeName: String(raw?.employeeName || raw?.employee || 'Employee'),
    employeeEmail: String(raw?.employeeEmail || ''),
    status: String(raw?.status || 'Confirmation Sent'),
    totalBookingPeriod: String(raw?.totalBookingPeriod || ''),
    officialSystemEntryDeadline: String(raw?.officialSystemEntryDeadline || ''),
    createdAt: raw?.createdAt || raw?.sentAt || null,
    confirmedAt: raw?.confirmedAt || null,
    cancelledAt: raw?.cancelledAt || null,
    segments: normalizeBookingSegments(raw),
  };
}

function normalizeSwap(id: string, raw: any): PortalSwap {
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
    operationReviewReason: String(raw?.operationReviewReason || ''),
    operationReviewReasons: Array.isArray(raw?.operationReviewReasons) ? raw.operationReviewReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    operationReviewHardReasons: Array.isArray(raw?.operationReviewHardReasons) ? raw.operationReviewHardReasons.map((value: any) => String(value || '')).filter(Boolean) : [],
    autoApprovalEvaluation: raw?.autoApprovalEvaluation || null,
  };
}

function normalizeAccessRequest(id: string, raw: any): PortalAccessRequest {
  return {
    id,
    fullName: String(raw?.fullName || raw?.name || 'Unknown'),
    employeeId: String(raw?.employeeId || ''),
    email: String(raw?.email || ''),
    requestedRole: String(raw?.requestedRole || 'employee'),
    reason: String(raw?.reason || raw?.notes || ''),
    status: String(raw?.status || 'pending'),
    createdAt: raw?.createdAt || null,
    reviewedAt: raw?.reviewedAt || null,
    reviewedBy: String(raw?.reviewedBy || ''),
  };
}

function normalizeEmployee(id: string, raw: any): EmployeeLite {
  return {
    id,
    employeeId: String(raw?.employeeId || id || ''),
    fullName: String(raw?.fullName || raw?.employeeName || raw?.name || 'Employee'),
    email: String(raw?.email || ''),
    lineManagerId: String(raw?.lineManagerId || raw?.lineManagerEmployeeId || ''),
  };
}

function displayRequestType(type: string) {
  const value = String(type || '').toLowerCase();
  if (value.includes('swap')) return 'Shift Swap Request';
  if (value.includes('off')) return 'Days OFF Request';
  return 'Vacation Request';
}

function normalizeBookingSegments(raw: any) {
  const segments = Array.isArray(raw?.segments) ? raw.segments : Array.isArray(raw?.vacationDetails) ? raw.vacationDetails : [];
  return segments.map((segment: any) => ({
    vacationType: normalizeLeaveTypeName(segment?.vacationType || segment?.type) || String(segment?.vacationType || segment?.type || 'Vacation Segment'),
    from: normalizeDateString(segment?.from || segment?.startDate || ''),
    to: normalizeDateString(segment?.to || segment?.endDate || ''),
  }));
}

function normalizeDateString(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value.trim();
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function sortableTime(value: any) {
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function calculateDays(from: string, to: string) {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1);
}

function calculateTotalDays(segments: Array<{ from: string; to: string }>) {
  return segments.reduce((sum, segment) => sum + calculateDays(segment.from, segment.to), 0);
}

function getTotalPeriod(segments: Array<{ from: string; to: string }>) {
  const ordered = segments
    .flatMap((segment) => [segment.from, segment.to])
    .filter(Boolean)
    .sort();
  if (!ordered.length) return 'Not available';
  return `${formatHumanDate(ordered[0], { month: 'short', day: 'numeric' })}  ${formatHumanDate(ordered[ordered.length - 1], { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

function getSegmentPeriodLabels(segments: Array<{ from: string; to: string }>) {
  const labels = new Set<string>();
  segments.forEach((segment) => {
    if (!segment.from) return;
    labels.add(getPeriodForDate(new Date(`${segment.from}T00:00:00`)).label);
  });
  return Array.from(labels);
}

function formatRole(role: string) {
  const value = String(role || '').trim().toLowerCase();
  if (value === 'line_manager') return 'Line Manager';
  if (value === 'operation') return 'Operation';
  if (value === 'supervisor') return 'Supervisor';
  if (value === 'owner') return 'Owner';
  return 'Employee';
}

function getInitials(name?: string) {
  const value = String(name || 'DutySync').trim();
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, marginBottom: 16 },
  nativeJourneyWrap: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10 },
  nativeActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  nativeActionBtn: { flexGrow: 1, minWidth: 120, minHeight: 48, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  nativeActionText: { color: colors.navy, fontSize: 13.5, fontWeight: '900' },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '800' },
  title: { color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.4 },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 4, maxWidth: 620 },
  topActions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  ghostBtn: { minHeight: 46, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, ...shadow.soft },
  ghostBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  shell: { flex: 1, flexDirection: 'row', gap: 16 },
  shellStack: { flexDirection: 'column' },
  sidebar: { width: 370, gap: 14 },
  sidebarStack: { width: '100%' },
  mainColumn: { flex: 1 },
  statsCard: { marginBottom: 0 },
  statsTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 12 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  snapshotCard: { width: '48%', borderRadius: 18, padding: 14 },
  snapshotValue: { fontSize: 28, fontWeight: '800' },
  snapshotLabel: { color: colors.text, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 6 },
  blockTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  helper: { color: colors.mutedText, fontSize: 12, fontWeight: '600', lineHeight: 18, marginBottom: 10 },
  tabColumn: { gap: 10 },
  queueTab: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  queueTabActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  queueTabIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  queueTabIconActive: { backgroundColor: 'rgba(255,255,255,0.12)' },
  queueTabTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  queueTabTitleActive: { color: '#fff' },
  queueTabSub: { color: colors.mutedText, fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: 2 },
  queueTabSubActive: { color: 'rgba(255,255,255,0.74)' },
  searchInput: { minHeight: 48, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '700' },
  searchHint: { marginTop: 10, minHeight: 54, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', gap: 10, alignItems: 'center' },
  searchHintText: { flex: 1, color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  employeePicker: { maxHeight: 240, marginTop: 10 },
  employeeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  employeeBadge: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  employeeBadgeText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  employeeName: { color: colors.text, fontSize: 13, fontWeight: '800' },
  employeeMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '600', marginTop: 2 },
  segmentCard: { marginTop: 10, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12 },
  segmentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  segmentTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  segmentRow: { flexDirection: 'row', gap: 10 },
  segmentInput: { minHeight: 44, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, color: colors.text, fontSize: 13, fontWeight: '700' },
  selectWrap: { justifyContent: 'center', paddingHorizontal: 0 },
  semanticSelect: { minHeight: 42, borderWidth: 0, backgroundColor: 'transparent', color: colors.text, fontSize: 14, fontWeight: '700', paddingLeft: 12, paddingRight: 34, outlineStyle: 'none', appearance: 'none', cursor: 'pointer' } as any,
  selectIcon: { position: 'absolute', right: 12, top: 14, pointerEvents: 'none' as any },
  segmentHalf: { flex: 1 },
  secondaryCta: { minHeight: 44, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 12 },
  secondaryCtaText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  queueHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 14 },
  queueTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  queueSub: { color: colors.mutedText, fontSize: 12, fontWeight: '600', marginTop: 4 },
  issueBanner: {
    borderRadius: 18,
    backgroundColor: '#FFF1EE',
    borderWidth: 1,
    borderColor: 'rgba(243, 117, 93, 0.24)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 14,
  },
  issueBannerTitle: { color: colors.red, fontSize: 12, fontWeight: '800', marginBottom: 4 },
  issueBannerText: { color: colors.text, fontSize: 12, fontWeight: '600', lineHeight: 18 },
  queueSearch: { width: 280 },
  queueBody: { flexDirection: 'row', gap: 14, minHeight: 640 },
  queueBodyStack: { flexDirection: 'column' },
  listPane: { width: 370 },
  listPaneStack: { width: '100%', maxHeight: 280 },
  listRow: { borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 10 },
  listRowActive: { backgroundColor: '#fff', borderColor: colors.coral },
  listRowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' },
  listRowTitle: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800', lineHeight: 20 },
  listRowSub: { color: colors.mutedText, fontSize: 12, fontWeight: '600', lineHeight: 18, marginTop: 6 },
  listRowMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 8 },
  detailPane: { flex: 1, backgroundColor: colors.cream2, borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 18 },
  detailPaneStack: { minHeight: 420 },
  detailTitle: { color: colors.text, fontSize: 24, fontWeight: '800' },
  detailSub: { color: colors.mutedText, fontSize: 13, fontWeight: '600', lineHeight: 18, marginTop: 4, marginBottom: 14 },
  infoGrid: { gap: 10 },
  infoCell: { borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 14 },
  infoLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '700' },
  infoValue: { color: colors.text, fontSize: 14, fontWeight: '800', lineHeight: 20, marginTop: 5 },
  actionRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 14 },
  portalBtn: { minHeight: 46, borderRadius: 16, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  portalBtnText: { fontSize: 13, fontWeight: '700' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', justifyContent: 'center', minHeight: 260 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  emptySub: { color: colors.mutedText, fontSize: 13, fontWeight: '600', marginTop: 6 },
  loaderWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  lockedCard: { width: 420, maxWidth: '100%', alignItems: 'center' },
  lockedTitle: { color: colors.text, fontSize: 28, fontWeight: '800' },
  lockedSub: { color: colors.mutedText, fontSize: 14, fontWeight: '600', textAlign: 'center', lineHeight: 21, marginTop: 8 },
  backBtnWide: { marginTop: 18, minHeight: 48, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  backBtnWideText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
