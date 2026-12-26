import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { resolvePremiumWorkflowTone } from './appearance/premiumWorkflowTones';
import type { ResolvedAppearance } from './appearance/premiumAppearancePolicy';
import { TextInput } from './components/AppearanceTextInput';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import { collection, doc, getDoc, getDocs, limit, query, Timestamp, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import ActingChairpersonField, { MANPOWER_ACTING_FORM_ENABLED, useChairpersonAssignments, resolveChairpersonDepartment, type ActingChairpersonChoice } from './manpower/ActingChairpersonField';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import { createProtectedActingBooking, decideProtectedActingBooking, amendProtectedActingBooking } from './manpower/manpowerBookingService';
import { PremiumCard, formatHumanDate, getInitials, roleKey, useDutySyncUI } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { useAppSession } from './session/AppSessionContext';
import { getDemoBookings, getDemoEmployees, isDemoUser } from './demoData';
import { dispatchDemoAction } from './demo/demoStore';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { BOOKING_LEAVE_TYPES, normalizeLeaveTypeName } from './leaveTypes';
import { mutateTrustedWorkflow, workflowVersion } from './notifications/trustedWorkflowService';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import {
  bookingSegmentPickerReducer,
  createBookingSegmentId,
} from './bookings/bookingSegmentPickerState';

type BookingStatus = 'Confirmation Sent' | 'Confirmed' | 'Cancelled';
type BookingActionKind = 'resend' | 'confirm' | 'cancel';
type Segment = { vacationType: string; from: string; to: string };
type SegmentForm = { id: string; vacationType: string; fromDate: Date | null; toDate: Date | null };
type NewConfirmationPayload = { segments: Segment[]; officialSystemEntryDeadline: string; actingEmployeeDocumentIds?: string[] };
type Booking = {
  id: string;
  r3Revision?: number;
  updatedAt?: any;
  employeeName: string;
  employeeId: string;
  manpowerBookingManaged?: boolean;
  manpowerDelegationRevision?: number;
  employeeEmail?: string;
  lineManagerId?: string;
  status: BookingStatus | string;
  segments: Segment[];
  totalBookingPeriod?: string;
  totalDays?: number;
  periodLabels?: string[];
  createdAt?: any;
  confirmedAt?: any;
  officialSystemEntryDeadline?: string;
  cancelledAt?: any;
};
type EmployeeLite = { id: string; employeeId: string; fullName: string; email?: string; lineManagerId?: string; role?: string };
type RequestPeriodWindow = { label: string; start: string; end: string; period: number; year: number };

const FILTERS = ['All', 'Confirmation Sent', 'Confirmed', 'Cancelled'];
const VACATION_TYPES = BOOKING_LEAVE_TYPES;
const BOOKING_MUTED = '#5F6B7C';
const BOOKING_CORAL_TEXT = '#B54539';
const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

export default function BookingsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const ui = useDutySyncUI();
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const currentRole = roleKey(user?.role);
  const bookingViewerKey = `${currentRole}:${String(user?.employeeIdNormalized || user?.employeeId || user?.id || '').trim()}:${isPortalPresentation ? 'web' : 'app'}`;
  const focusBookingId = String(route?.params?.bookingId || '').trim();
  const canManageBookings = ['owner', 'operation', 'line_manager'].includes(currentRole);
  const personalBookingsOnly = !canManageBookings;
  const { width } = useWindowDimensions();
  const wideLayout = width >= 760;
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState('All Periods');
  const [periodPickerVisible, setPeriodPickerVisible] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const canEditActing = ['owner', 'operation'].includes(currentRole) && session.verificationStatus === 'verified'
    && !session.isViewAsActive && !session.isShowcaseActive;
  const [detailBooking, setDetailBooking] = useState<Booking | null>(null);
  const [requestPolicy, setRequestPolicy] = useState<any>(null);
  const [actionBusy, setActionBusy] = useState<Record<string, BookingActionKind | undefined>>({});
  const pendingConfirmationAlertRef = React.useRef<{ title: string; message?: string } | null>(null);
  const activeBookingViewerKeyRef = React.useRef(bookingViewerKey);
  activeBookingViewerKeyRef.current = bookingViewerKey;

  useEffect(() => { void loadData(); }, [bookingViewerKey]);
  useEffect(() => {
    if (!focusBookingId || loading || loadError) return undefined;
    let active = true;
    const requestedViewerKey = bookingViewerKey;
    const linked = bookings.find((item) => item.id === focusBookingId);
    if (linked) {
      setDetailBooking(linked);
      navigation.setParams({ bookingId: undefined });
      return undefined;
    }
    if (isDemoUser(user)) {
      navigation.setParams({ bookingId: undefined });
      return undefined;
    }
    void getDoc(doc(db, 'bookings', focusBookingId)).then((snap) => {
      if (!active || activeBookingViewerKeyRef.current !== requestedViewerKey) return;
      if (!snap.exists()) throw new Error('not-found');
      const resolved = normalizeBooking(snap.id, snap.data());
      setBookings((current) => current.some((item) => item.id === resolved.id) ? current : [resolved, ...current]);
      setDetailBooking(resolved);
      navigation.setParams({ bookingId: undefined });
    }).catch(() => {
      if (!active || activeBookingViewerKeyRef.current !== requestedViewerKey) return;
      Alert.alert('Booking unavailable', 'This booking is no longer available to your account.');
      navigation.setParams({ bookingId: undefined });
    });
    return () => { active = false; };
  }, [focusBookingId, loading, loadError, bookings, bookingViewerKey, navigation, user]);
  useEffect(() => {
    const requested = String(route?.params?.editBookingId || '');
    if (!requested || loading || !canEditActing) return;
    const booking = bookings.find(item => item.id === requested && item.manpowerBookingManaged && item.status !== 'Cancelled');
    if (booking) { setEditingBooking(booking); setModalVisible(true); }
    navigation.setParams({ editBookingId: undefined });
  }, [route?.params?.editBookingId, loading, bookings, canEditActing, navigation]);

  function flushPendingConfirmationAlert() {
    const pending = pendingConfirmationAlertRef.current;
    if (!pending) return;
    pendingConfirmationAlertRef.current = null;
    setTimeout(() => Alert.alert(pending.title, pending.message), 0);
  }

  function closeConfirmationWithAlert(title: string, message?: string) {
    pendingConfirmationAlertRef.current = { title, message };
    setModalVisible(false);
    if (Platform.OS !== 'ios') flushPendingConfirmationAlert();
  }

  function setBusy(bookingId: string, kind?: BookingActionKind) {
    setActionBusy((current) => {
      const next = { ...current };
      if (kind) next[bookingId] = kind;
      else delete next[bookingId];
      return next;
    });
  }

  async function loadData(refresh = false) {
    try {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setLoadError(false);

      if (isDemoUser(user)) {
        setEmployees(getDemoEmployees());
        setBookings(getDemoBookings().map((item: any) => normalizeBooking(item.id, item)));
        return;
      }
      const requestPolicyPromise = loadRequestPolicyForBookingPeriods();
      const ownEmployeeId = String(user?.employeeIdNormalized || user?.employeeId || user?.id || '').trim();

      if (currentRole === 'line_manager') {
        const [loadedRequestPolicy, managedEmployeeIds] = await Promise.all([
          requestPolicyPromise,
          loadManagedEmployeeIds(user, true),
        ]);
        setRequestPolicy(loadedRequestPolicy);
        const allowedIds = new Set(managedEmployeeIds);
        if (!allowedIds.size) {
          setEmployees([]);
          setBookings([]);
          return;
        }
        const [directEmployeeSnap, secondLevelEmployeeSnap, bookingSnaps] = await Promise.all([
          getDocs(query(
            collection(db, 'employeeOperationalDirectory'),
            where('lineManagerId', '==', ownEmployeeId),
            limit(700),
          )),
          getDocs(query(
            collection(db, 'employeeOperationalDirectory'),
            where('secondLevelManagerId', '==', ownEmployeeId),
            limit(700),
          )),
          Promise.all(
            chunkIds(Array.from(allowedIds)).map((ids) => getDocs(query(collection(db, 'bookings'), where('employeeId', 'in', ids), limit(80))))
          ),
        ]);
        const scopedEmployeesById = new Map<string, EmployeeLite>();
        const selfEmployee = normalizeEmployee(String(user?.employeeDocumentId || user?.id || ownEmployeeId), user);
        if (selfEmployee.employeeId && allowedIds.has(selfEmployee.employeeId)) {
          scopedEmployeesById.set(selfEmployee.employeeId, selfEmployee);
        }
        [...directEmployeeSnap.docs, ...secondLevelEmployeeSnap.docs]
          .map((d) => normalizeEmployee(d.id, d.data()))
          .filter((employee) => allowedIds.has(employee.employeeId))
          .forEach((employee) => scopedEmployeesById.set(employee.employeeId, employee));
        const scopedEmployees = Array.from(scopedEmployeesById.values())
          .sort((a, b) => a.fullName.localeCompare(b.fullName));
        setEmployees(scopedEmployees);
        const scopedBookings = bookingSnaps
          .flatMap((snap) => snap.docs.map((docSnap) => normalizeBooking(docSnap.id, docSnap.data())))
          .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
          .slice(0, 160);
        setBookings(scopedBookings);
        return;
      }

      if (canManageBookings) {
        const [loadedRequestPolicy, employeeSnap, bookingSnap] = await Promise.all([
          requestPolicyPromise,
          getDocs(query(collection(db, 'employeeOperationalDirectory'), where('isActive', '==', true), limit(700))),
          getDocs(query(collection(db, 'bookings'), limit(120))),
        ]);
        setRequestPolicy(loadedRequestPolicy);
        const allEmployees = employeeSnap.docs.map((d) => normalizeEmployee(d.id, d.data())).sort((a, b) => a.fullName.localeCompare(b.fullName));
        const allBookings = bookingSnap.docs.map((docSnap) => normalizeBooking(docSnap.id, docSnap.data())).sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
        setBookings(allBookings);
        setEmployees(allEmployees);
        return;
      }

      if (!ownEmployeeId) {
        setRequestPolicy(await requestPolicyPromise);
        setBookings([]);
        setEmployees([]);
        return;
      }

      const [loadedRequestPolicy, ownBookingSnap] = await Promise.all([
        requestPolicyPromise,
        getDocs(query(collection(db, 'bookings'), where('employeeId', '==', ownEmployeeId), limit(40))),
      ]);
      setRequestPolicy(loadedRequestPolicy);

      const ownBookings = ownBookingSnap.docs
        .map((docSnap) => normalizeBooking(docSnap.id, docSnap.data()))
        .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
      const ownEmployees = [normalizeEmployee(String(user?.employeeDocumentId || user?.id || ownEmployeeId), user)];

      setBookings(ownBookings);
      setEmployees(ownEmployees);
    } catch (error) {
      console.log('Bookings load error:', error);
      setLoadError(true);
      setBookings([]);
      setEmployees([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function resendConfirmation(item: Booking) {
    if (isDemoUser(user)) {
      Alert.alert('Confirmation resent', 'The confirmation notification has been resent to the employee.');
      return;
    }
    setBusy(item.id, 'resend');
    try {
      await mutateTrustedWorkflow(session.authUid, {action:'booking.resend',entityId:item.id,...workflowVersion(item)});
      await loadData(true);
      Alert.alert('Confirmation saved', 'Your update has been saved.');
    } catch (error) {
      console.log('Resend confirmation error:', error);
      Alert.alert('Error', 'Could not resend confirmation.');
    } finally {
      setBusy(item.id);
    }
  }

  async function markAsConfirmed(item: Booking) {
    if (isDemoUser(user)) {
      const changedAt = new Date().toISOString();
      dispatchDemoAction({ type: 'set_vacation_booking_status', bookingId: item.id, status: 'Confirmed', changedAt });
      setBookings(getDemoBookings().map((booking: any) => normalizeBooking(booking.id, booking)));
      return;
    }
    Alert.alert('Mark as Confirmed', 'Use this only after HR/RMS/Mawared approval is confirmed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          setBusy(item.id, 'confirm');
          try {
            if (item.manpowerBookingManaged) {
              await decideProtectedActingBooking(item.id, 'confirm');
            } else {
            await mutateTrustedWorkflow(session.authUid, {action:'booking.confirm',entityId:item.id,...workflowVersion(item)});
            }
            setBookings((prev) => prev.map((b) => (b.id === item.id ? { ...b, status: 'Confirmed' } : b)));
            await loadData(true);
          } catch (error) {
            console.log('Mark confirmed error:', error);
            Alert.alert('Error', 'Could not update booking status.');
          } finally {
            setBusy(item.id);
          }
        },
      },
    ]);
  }

  async function cancelConfirmation(item: Booking) {
    if (isDemoUser(user)) {
      Alert.alert('Cancel Confirmation', 'Cancel this vacation confirmation and notify the employee only?', [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Cancel Confirmation',
          style: 'destructive',
          onPress: () => {
            const changedAt = new Date().toISOString();
            dispatchDemoAction({ type: 'set_vacation_booking_status', bookingId: item.id, status: 'Cancelled', changedAt });
            setBookings(getDemoBookings().map((booking: any) => normalizeBooking(booking.id, booking)));
            Alert.alert('Cancelled', 'Local showcase notification updated.');
          },
        },
      ]);
      return;
    }
    Alert.alert('Cancel Confirmation', 'Cancel this vacation confirmation and notify the employee only?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Confirmation',
        style: 'destructive',
        onPress: async () => {
          setBusy(item.id, 'cancel');
          try {
            const now = Timestamp.now();
            if (item.manpowerBookingManaged) {
              await decideProtectedActingBooking(item.id, 'cancel');
            } else {
            await mutateTrustedWorkflow(session.authUid, {action:'booking.cancel',entityId:item.id,...workflowVersion(item)});
            }
            setBookings((prev) => prev.map((b) => (b.id === item.id ? { ...b, status: 'Cancelled', cancelledAt: now } : b)));
            await loadData(true);
            Alert.alert('Cancelled', 'Your update has been saved.');
          } catch (error) {
            console.log('Cancel confirmation error:', error);
            Alert.alert('Error', 'Could not cancel confirmation.');
          } finally {
            setBusy(item.id);
          }
        },
      },
    ]);
  }

  async function createConfirmation(employee: EmployeeLite, payload: NewConfirmationPayload) {
    if (isDemoUser(user)) {
      const segments = payload.segments || [];
      if (!employee.employeeId || !segments.length) {
        Alert.alert('Missing details', 'Please select an employee and add at least one vacation segment.');
        return;
      }
      const booking = {
        id: `DEMO-LEAVE-BOOKING-LOCAL-${Date.now()}`,
        employeeName: employee.fullName,
        employeeId: employee.employeeId,
        employeeEmail: employee.email,
        status: 'Confirmation Sent',
        segments: segments.map((segment: any) => ({ ...segment })),
        totalBookingPeriod: getTotalPeriod(segments),
        totalDays: calculateTotalDays(segments),
        createdAt: new Date().toISOString(),
        officialSystemEntryDeadline: payload.officialSystemEntryDeadline,
      };
      dispatchDemoAction({ type: 'create_vacation_booking', booking });
      setBookings(getDemoBookings().map((item: any) => normalizeBooking(item.id, item)));
      closeConfirmationWithAlert('Confirmation created');
      return;
    }
    if (!employee.employeeId) {
      Alert.alert('Missing employee', 'Please select an employee.');
      return;
    }
    const segments = payload.segments || [];
    const officialSystemEntryDeadline = payload.officialSystemEntryDeadline || '';

    if (!segments.length) {
      Alert.alert('Missing details', 'Please add at least one vacation segment.');
      return;
    }
    if (segments.some((s) => !s.vacationType || !s.from || !s.to)) {
      Alert.alert('Missing details', 'Each segment needs vacation type, from, and to.');
      return;
    }

    try {
      const totalDays = calculateTotalDays(segments);
      const totalBookingPeriod = getTotalPeriod(segments);
      if (editingBooking) {
        if (!canEditActing || !payload.actingEmployeeDocumentIds?.length) throw new Error('Select Acting for every vacation period.');
        await amendProtectedActingBooking({
          bookingId: editingBooking.id, expectedRevision: editingBooking.manpowerDelegationRevision || 0,
          employeeDocumentId: employee.id, segments, actingEmployeeDocumentIds: payload.actingEmployeeDocumentIds,
          officialSystemEntryDeadline,
        });
        await loadData(true);
        setEditingBooking(null);
        closeConfirmationWithAlert('Booking updated', 'The employee has been notified.');
        return;
      }
      if (payload.actingEmployeeDocumentIds?.length) {
        const response = await createProtectedActingBooking({
          employeeDocumentId: employee.id,
          segments,
          actingEmployeeDocumentIds: payload.actingEmployeeDocumentIds,
          officialSystemEntryDeadline,
        });
        setBookings((prev) => [normalizeBooking(response.bookingId, {
          employeeId: response.employeeId, employeeName: response.employeeName || employee.fullName,
          segments, totalDays: response.totalDays, totalBookingPeriod, officialSystemEntryDeadline,
          status: 'Confirmation Sent', manpowerBookingManaged: true, manpowerDelegationRevision: response.revision, createdAt: Timestamp.now(),
        }), ...prev]);
        closeConfirmationWithAlert('Confirmation sent', 'The employee has been notified.');
        return;
      }
      await mutateTrustedWorkflow(session.authUid, {action:'booking.create',employeeDocumentId:employee.id,
        segments,periodLabels:getSegmentPeriodLabels(segments,requestPolicy),officialSystemEntryDeadline});
      await loadData(true);
      closeConfirmationWithAlert('Confirmation created', 'Your confirmation has been saved.');
    } catch (error) {
      console.log('Create confirmation error:', error);
      Alert.alert('Error', 'Could not send confirmation.');
    }
  }

  const availablePeriods = useMemo(() => {
    const values = new Set<string>();
    bookings.forEach((item) => getBookingPeriodLabels(item, requestPolicy).forEach((label) => values.add(label)));
    return ['All Periods', ...Array.from(values).sort(comparePeriodLabels)];
  }, [bookings, requestPolicy]);

  const filtered = useMemo(() => {
    const searchValue = search.trim().toLowerCase();
    return bookings.filter((item) => {
      const matchesFilter = filter === 'All' || String(item.status) === filter;
      const matchesPeriod = periodFilter === 'All Periods' || getBookingPeriodLabels(item, requestPolicy).includes(periodFilter);
      const matchesSearch = !searchValue || item.employeeName.toLowerCase().includes(searchValue) || item.employeeId.toLowerCase().includes(searchValue);
      return matchesFilter && matchesPeriod && matchesSearch;
    });
  }, [bookings, filter, periodFilter, requestPolicy, search]);

  const visibleBookings = useMemo(() => [...filtered].sort((a, b) => {
    if (focusBookingId && a.id === focusBookingId) return -1;
    if (focusBookingId && b.id === focusBookingId) return 1;
    return sortableTime(b.createdAt) - sortableTime(a.createdAt);
  }), [filtered, focusBookingId]);

  const filtersActive = canManageBookings && (filter !== 'All' || periodFilter !== 'All Periods' || !!search.trim());

  function resetFilters() {
    setFilter('All');
    setPeriodFilter('All Periods');
    setSearch('');
  }

  const listHeader = (
    <View>
      {!isPortalPresentation && (
        <BookingsHero
          management={canManageBookings}
          showBack={route?.name === 'Bookings'}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
        />
      )}

      <View style={s.workspaceCard}>
        {isPortalPresentation && (
          <View style={s.portalHeading}>
            <Text style={s.sectionEyebrow}>VACATION CONFIRMATIONS</Text>
            <Text style={s.portalTitle}>Bookings</Text>
            <Text style={s.portalSubtitle}>{personalBookingsOnly ? 'Your vacation confirmations and entry deadlines.' : 'Manage vacation confirmations and official entry deadlines.'}</Text>
          </View>
        )}

        {canManageBookings ? (
          <>
            <View style={[s.workspaceTopRow, wideLayout && s.workspaceTopRowWide]}>
              <View style={s.workspaceHeadingCopy}>
                <Text style={s.sectionEyebrow}>CONFIRMATION WORKSPACE</Text>
                <Text style={s.workspaceTitle}>Vacation Confirmations</Text>
              </View>
              <TouchableOpacity
                style={s.newBtn}
                onPress={() => { setEditingBooking(null); setModalVisible(true); }}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="New Vacation Confirmation"
              >
                <Ionicons name="add" size={19} color="#fff" />
                <Text style={s.newBtnText}>New Confirmation</Text>
              </TouchableOpacity>
            </View>

            <View style={s.segmentedTabs} accessibilityRole="tablist">
              {FILTERS.map((item) => {
                const selected = filter === item;
                return (
                  <TouchableOpacity
                    key={item}
                    style={[s.segmentedTab, selected && s.segmentedTabActive]}
                    onPress={() => setFilter(item)}
                    activeOpacity={0.86}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${bookingFilterLabel(item)} bookings`}
                  >
                    <Ionicons name={bookingFilterIcon(item)} size={16} color={selected ? '#fff' : appearanceColor(bookingFilterColor(item), item === 'Confirmed' ? 'success' : item === 'Cancelled' ? 'danger' : item === 'Confirmation Sent' ? 'warning' : 'text')} />
                    <Text style={[s.segmentedTabText, selected && s.segmentedTabTextActive]}>{bookingFilterLabel(item)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[s.searchFilterRow, wideLayout && s.searchFilterRowWide]}>
              <View style={[s.searchWrap, wideLayout && { flex: 1 }]}>
                <Ionicons name="search-outline" size={19} color={BOOKING_MUTED} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search by name or employee ID"
                  placeholderTextColor={BOOKING_MUTED}
                  style={s.searchInput}
                  autoCorrect={false}
                  accessibilityLabel="Search vacation confirmations"
                />
                {!!search && (
                  <TouchableOpacity
                    style={s.searchClear}
                    onPress={() => setSearch('')}
                    hitSlop={TAP_HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                  >
                    <Ionicons name="close" size={18} color={BOOKING_MUTED} />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                style={[s.periodBtn, wideLayout && s.periodBtnWide]}
                onPress={() => setPeriodPickerVisible(true)}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel={`Period filter, ${periodFilter}`}
                accessibilityState={{ expanded: periodPickerVisible }}
              >
                <View style={s.periodBtnIcon}><Ionicons name="calendar-outline" size={17} color={appearanceColor(colors.navy, 'text')} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.periodBtnLabel}>Period</Text>
                  <Text numberOfLines={1} style={s.periodBtnValue}>{periodFilter}</Text>
                </View>
                <Ionicons name="chevron-down" size={17} color={BOOKING_MUTED} />
              </TouchableOpacity>
            </View>

            <View style={s.resultSummaryRow}>
              <Text style={s.resultSummary}>{loading ? 'Loading confirmations...' : loadError ? 'Confirmation list unavailable' : `Showing ${visibleBookings.length} ${visibleBookings.length === 1 ? 'confirmation' : 'confirmations'}`}</Text>
              {filtersActive && (
                <TouchableOpacity style={s.clearFiltersButton} onPress={resetFilters} hitSlop={TAP_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Clear booking filters">
                  <Text style={s.clearFilters}>Clear filters</Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        ) : (
          <View style={s.personalHeadingRow}>
            <View style={s.personalHeadingIcon}><Ionicons name="calendar-outline" size={21} color={appearanceColor(colors.sage, 'success')} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.sectionEyebrow}>MY BOOKINGS</Text>
              <Text style={s.workspaceTitle}>Your Vacation Confirmations</Text>
              <Text style={s.personalHeadingSub}>Vacation periods, confirmation status and official entry deadlines.</Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          data={loading || loadError ? [] : visibleBookings}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <BookingCard
              item={item}
              wide={wideLayout}
              canManage={canManageBookings}
              personal={personalBookingsOnly}
              periodPolicy={requestPolicy}
              focused={focusBookingId === item.id}
              busy={actionBusy[item.id]}
              onMarkConfirmed={() => markAsConfirmed(item)}
              onResend={() => resendConfirmation(item)}
              onCancel={() => cancelConfirmation(item)}
              onDetails={() => setDetailBooking(item)}
              onEdit={canEditActing && item.manpowerBookingManaged && item.status !== 'Cancelled' ? () => { setEditingBooking(item); setModalVisible(true); } : undefined}
            />
          )}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <View style={s.listStateWrap}>
              {loading ? (
                <BookingLoadingState />
              ) : loadError ? (
                <BookingErrorState onRetry={() => void loadData()} />
              ) : (
                <BookingEmptyState
                  personal={personalBookingsOnly}
                  filtered={filtersActive}
                  onReset={filtersActive ? resetFilters : undefined}
                />
              )}
            </View>
          }
          contentContainerStyle={[
            ui.scroll,
            s.listContent,
            isPortalPresentation && s.portalListContent,
            {
              paddingBottom: route?.name === 'BookingsTab' && !isPortalPresentation
                ? getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true })
                : 32,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={(
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadData(true)}
              tintColor={appearanceColor(colors.coral, 'accent')}
              colors={[colors.coral]}
            />
          )}
        />

        <NewConfirmationModal
          visible={modalVisible}
          employees={employees}
          onClose={() => setModalVisible(false)}
          onDismiss={flushPendingConfirmationAlert}
          onSubmit={createConfirmation}
          actingRole={currentRole}
          isDemo={isDemoUser(user)}
          initialBooking={editingBooking}
        />

        <BookingDetailsModal
          visible={!!detailBooking}
          booking={detailBooking}
          periodPolicy={requestPolicy}
          onClose={() => setDetailBooking(null)}
        />

        <PeriodPickerModal
          visible={periodPickerVisible}
          values={availablePeriods}
          selected={periodFilter}
          onSelect={(value) => {
            setPeriodFilter(value);
            setPeriodPickerVisible(false);
          }}
          onClose={() => setPeriodPickerVisible(false)}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function BookingsHero({ management, showBack, onBack }: { management: boolean; showBack: boolean; onBack: () => void }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.bookingsHero}
    >
      <View style={s.heroOrbLarge} />
      <View style={s.heroOrbSmall} />
      <View style={s.heroHalo} />

      <View style={s.heroTopRow}>
        <View style={s.heroTopLeft}>
          {showBack && (
            <TouchableOpacity
              style={s.heroBack}
              onPress={onBack}
              activeOpacity={0.86}
              hitSlop={TAP_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={19} color="#fff" />
            </TouchableOpacity>
          )}
          <View style={s.heroBrandPill}>
            <View style={s.heroBrandMark}><Text style={s.heroBrandMarkText}>DS</Text></View>
            <Text style={s.heroBrandText}>DutySync</Text>
          </View>
        </View>
        <View style={s.heroRolePill}>
          <Ionicons name={management ? 'shield-checkmark-outline' : 'person-outline'} size={13} color="#DDEBFF" />
          <Text style={s.heroRoleText}>{management ? 'Management' : 'My Bookings'}</Text>
        </View>
      </View>

      <View style={s.heroContentRow}>
        <View style={s.heroCopy}>
          <Text style={s.heroKicker}>VACATION CONFIRMATIONS</Text>
          <Text style={s.heroTitle}>Bookings</Text>
          <Text style={s.heroSubtitle}>{management ? 'Confirm vacation plans and official entry deadlines.' : 'Your vacation confirmations and official entry deadlines.'}</Text>
        </View>
        <BookingsHeroVisual />
      </View>

      <View style={s.heroCategoryRail}>
        <HeroCategory icon="calendar-outline" label="Vacation" tone="sage" />
        <HeroCategory icon="checkmark-circle-outline" label="Confirm" tone="coral" />
        <HeroCategory icon="time-outline" label="RMS Deadline" tone="blue" />
      </View>
    </LinearGradient>
  );
}

function BookingsHeroVisual() {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.heroVisual}>
      <View style={s.heroVisualOrbitOuter} />
      <View style={s.heroVisualOrbitInner} />
      <View style={s.heroCalendarCard}>
        <View style={s.heroCalendarBindingRow}>
          <View style={s.heroCalendarBinding} />
          <View style={s.heroCalendarBinding} />
        </View>
        <View style={s.heroCalendarGrid}>
          <View style={s.heroCalendarCell} />
          <View style={[s.heroCalendarCell, s.heroCalendarCellSage]} />
          <View style={[s.heroCalendarCell, s.heroCalendarCellSage]} />
          <View style={[s.heroCalendarCell, s.heroCalendarCellSage]} />
          <View style={s.heroCalendarCell} />
          <View style={s.heroCalendarCell} />
          <View style={s.heroCalendarCell} />
          <View style={s.heroCalendarCell} />
        </View>
      </View>
      <View style={s.heroConfirmNode}>
        <Ionicons name="checkmark" size={23} color="#fff" />
      </View>
      <View style={s.heroTimeline}>
        <View style={s.heroTimelineFill} />
        <View style={s.heroDeadlineNode}>
          <Ionicons name="time-outline" size={11} color="#fff" />
        </View>
      </View>
      <View style={s.heroSparkOne} />
      <View style={s.heroSparkTwo} />
    </View>
  );
}

function HeroCategory({ icon, label, tone }: { icon: any; label: string; tone: 'sage' | 'coral' | 'blue' }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const toneColor = tone === 'sage' ? '#B9F0D1' : tone === 'coral' ? '#FF9C8F' : '#A9D8FF';
  const toneBg = tone === 'sage' ? 'rgba(60,155,115,0.18)' : tone === 'coral' ? 'rgba(255,111,97,0.18)' : 'rgba(37,99,235,0.18)';
  return (
    <View style={s.heroCategory}>
      <View style={[s.heroCategoryIcon, { backgroundColor: toneBg }]}><Ionicons name={icon} size={14} color={toneColor} /></View>
      <Text style={s.heroCategoryText}>{label}</Text>
    </View>
  );
}

function NewConfirmationModal({ visible, employees, onClose, onDismiss, onSubmit, actingRole, isDemo, initialBooking }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const ui = useDutySyncUI();
  const segmentSequenceRef = React.useRef(0);
  const nextSegmentId = () => createBookingSegmentId(++segmentSequenceRef.current);
  const [queryText, setQueryText] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeLite | null>(null);
  const manpowerRuntime = useManpowerRuntimeRelease(visible);
  const actingAllowed = manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED && visible && !isDemo && ['owner','operation'].includes(actingRole);
  const { config: chairConfig, loading: chairLoading, error: chairError } = useChairpersonAssignments(actingAllowed);
  const chairDepartment = resolveChairpersonDepartment(chairConfig, selectedEmployee?.employeeId || '');
  const [actingChoices, setActingChoices] = useState<Record<string, ActingChairpersonChoice | null>>({});
  const [segments, setSegments] = useState<SegmentForm[]>(() => [{ id: nextSegmentId(), vacationType: 'Annual Leave', fromDate: null, toDate: null }]);
  const [officialSystemEntryDeadline, setOfficialSystemEntryDeadline] = useState<Date | null>(null);
  const [activePicker, dispatchPicker] = React.useReducer(bookingSegmentPickerReducer, null);
  const [saving, setSaving] = useState(false);
  const closeConfirmationOpen = React.useRef(false);

  useEffect(() => {
    dispatchPicker({ type: 'close' });
    if (!visible) return;
    setQueryText('');
    setSelectedEmployee(initialBooking ? employees.find((employee: EmployeeLite) => employee.employeeId === initialBooking.employeeId) || null : null);
    setActingChoices({});
    setSegments(initialBooking ? initialBooking.segments.map((segment: Segment) => ({ id: nextSegmentId(), vacationType: segment.vacationType, fromDate: parseLocalDate(segment.from), toDate: parseLocalDate(segment.to) })) : [{ id: nextSegmentId(), vacationType: 'Annual Leave', fromDate: null, toDate: null }]);
    setOfficialSystemEntryDeadline(initialBooking ? parseLocalDate(initialBooking.officialSystemEntryDeadline || '') : null);
    setSaving(false);
  }, [visible, initialBooking?.id]);

  const filteredEmployees = useMemo(() => {
    const value = queryText.trim().toLowerCase();
    if (value.length < 2) return [];
    return employees.filter((employee: EmployeeLite) => employee.fullName.toLowerCase().includes(value) || employee.employeeId.toLowerCase().includes(value)).slice(0, 20);
  }, [employees, queryText]);

  function updateSegment(segmentId: string, patch: Partial<Omit<SegmentForm, 'id'>>) {
    setSegments((prev) => prev.map((segment) => (segment.id === segmentId ? { ...segment, ...patch } : segment)));
  }

  function removeSegment(segmentId: string) {
    dispatchPicker({ type: 'remove-segment', segmentId });
    setSegments((prev) => prev.filter((segment) => segment.id !== segmentId));
  }

  function addSegment() {
    dispatchPicker({ type: 'close' });
    const segmentId = nextSegmentId();
    setSegments((prev) => {
      const last = prev[prev.length - 1];
      if (!last?.fromDate && !last?.toDate) {
        return [...prev, { id: segmentId, vacationType: 'Annual Leave', fromDate: null, toDate: null }];
      }

      const baseDate = last.toDate || last.fromDate;
      if (!baseDate) {
        return [...prev, { id: segmentId, vacationType: 'Annual Leave', fromDate: null, toDate: null }];
      }

      const spanDays = getSegmentDurationDays(last);
      const nextStart = addLocalDays(baseDate, 1);
      const nextEnd = addLocalDays(nextStart, Math.max(0, spanDays - 1));
      return [...prev, { id: segmentId, vacationType: 'Annual Leave', fromDate: nextStart, toDate: nextEnd }];
    });
  }

  async function submit() {
    if (!selectedEmployee) {
      Alert.alert('Select employee', 'Please select an employee first.');
      return;
    }
    const prepared: Segment[] = segments.map((segment) => ({
      vacationType: normalizeLeaveTypeName(segment.vacationType) || segment.vacationType,
      from: segment.fromDate ? isoDate(segment.fromDate) : '',
      to: segment.toDate ? isoDate(segment.toDate) : '',
    }));
    const validationMessage = validateVacationSegments(prepared);
    if (validationMessage) {
      Alert.alert('Check vacation dates', validationMessage);
      return;
    }
    if (!officialSystemEntryDeadline) {
      Alert.alert('Missing deadline', 'Please select the official system entry deadline.');
      return;
    }
    if (actingAllowed && (chairLoading || chairError)) {
      Alert.alert('Department assignment unavailable', 'Close and reopen this form to try again.');
      return;
    }
    const actingIds = actingAllowed && chairDepartment
      ? segments.map((segment) => actingChoices[segment.id]?.documentId || '')
      : [];
    if (actingAllowed && chairDepartment && actingIds.some((id) => !id)) {
      Alert.alert('Acting required', 'Choose an Acting Department Chairperson for every vacation period.');
      return;
    }
    setSaving(true);
    await onSubmit(selectedEmployee, { segments: prepared, officialSystemEntryDeadline: isoDate(officialSystemEntryDeadline), ...(actingIds.length ? {actingEmployeeDocumentIds: actingIds} : {}) });
    setSaving(false);
  }

  const isDirty = !!queryText.trim()
    || !!selectedEmployee
    || !!officialSystemEntryDeadline
    || segments.length > 1
    || segments.some((segment) => !!segment.fromDate || !!segment.toDate || segment.vacationType !== 'Annual Leave');

  function closeWithoutSaving() {
    closeConfirmationOpen.current = false;
    dispatchPicker({ type: 'close' });
    onClose();
  }

  function requestClose() {
    if (saving || closeConfirmationOpen.current) return;
    if (!isDirty) {
      closeWithoutSaving();
      return;
    }
    closeConfirmationOpen.current = true;
    Alert.alert('Discard confirmation?', 'The booking details you entered will be lost.', [
      { text: 'Keep editing', style: 'cancel', onPress: () => { closeConfirmationOpen.current = false; } },
      { text: 'Discard', style: 'destructive', onPress: closeWithoutSaving },
    ], {
      cancelable: true,
      onDismiss: () => { closeConfirmationOpen.current = false; },
    });
  }

  const preparedSegments = segments.map(formToSegment);
  const totalDays = calculateTotalDays(preparedSegments);
  const totalPeriod = getTotalPeriod(preparedSegments);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onDismiss={onDismiss} onRequestClose={requestClose}>
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.modalScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={s.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.modalEyebrow}>VACATION CONFIRMATION</Text>
                <Text style={s.modalTitle}>{initialBooking ? 'Edit Vacation Confirmation' : 'New Vacation Confirmation'}</Text>
                <Text style={s.modalSub}>Set the employee, vacation periods and RMS/Mawared entry deadline.</Text>
              </View>
              <TouchableOpacity style={s.closeBtn} onPress={requestClose} accessibilityRole="button" accessibilityLabel="Close booking form">
                <Ionicons name="close" size={22} color={appearanceColor(colors.text, 'text')} />
              </TouchableOpacity>
            </View>

            <View style={s.formProgressRail}>
              <FormProgressItem number="1" label="Employee" active={!!selectedEmployee} />
              <View style={s.formProgressLine} />
              <FormProgressItem number="2" label="Periods" active={segments.some((segment) => !!segment.fromDate && !!segment.toDate)} />
              <View style={s.formProgressLine} />
              <FormProgressItem number="3" label="Deadline" active={!!officialSystemEntryDeadline} />
              <View style={s.formProgressLine} />
              <FormProgressItem number="4" label="Review" active={!!selectedEmployee && totalDays > 0 && !!officialSystemEntryDeadline} />
            </View>

            <PremiumCard style={s.formSectionCard}>
              <SectionHeading icon="person-outline" step="01" title="Employee" subtitle="Choose the employee receiving this confirmation." />
              <View style={s.searchWrapFlat}>
                <Ionicons name="search-outline" size={19} color={BOOKING_MUTED} />
                <TextInput
                  value={queryText}
                  editable={!initialBooking}
                  onChangeText={setQueryText}
                  placeholder="Search employee by name or ID"
                  placeholderTextColor={BOOKING_MUTED}
                  style={s.searchInput}
                  autoCorrect={false}
                />
              </View>

              {!!selectedEmployee && (
                <View style={s.selectedEmployeeCard}>
                  <View style={[s.employeeAvatar, s.employeeAvatarSelected]}>
                    <Text style={s.employeeAvatarText}>{getInitials(selectedEmployee.fullName)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.employeeName}>{selectedEmployee.fullName}</Text>
                    <Text style={s.employeeMeta}>{selectedEmployee.employeeId}{selectedEmployee.email ? `  •  ${selectedEmployee.email}` : ''}</Text>
                  </View>
                  <Ionicons name="checkmark-circle" size={23} color={appearanceColor(colors.sage, 'success')} />
                </View>
              )}

              {!!filteredEmployees.length && (
                <View style={s.employeeResults}>
                  {filteredEmployees.map((employee: EmployeeLite) => {
                    const selected = selectedEmployee?.employeeId === employee.employeeId;
                    return (
                      <TouchableOpacity
                        key={employee.id}
                        style={[s.employeeRow, selected && s.employeeRowOn]}
                        onPress={() => { if (!initialBooking) setSelectedEmployee(employee); }}
                        activeOpacity={0.86}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <View style={s.employeeAvatar}><Text style={s.employeeAvatarText}>{getInitials(employee.fullName)}</Text></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.employeeName}>{employee.fullName}</Text>
                          <Text style={s.employeeMeta}>Employee ID: {employee.employeeId}</Text>
                        </View>
                        {selected && <Ionicons name="checkmark-circle" size={22} color={appearanceColor(colors.sage, 'success')} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </PremiumCard>

            <PremiumCard style={s.formSectionCard}>
              <SectionHeading icon="calendar-outline" step="02" title="Vacation Periods" subtitle="Add one or more non-overlapping vacation segments." />
              {segments.map((segment, index) => {
                const fromActive = activePicker?.kind === 'segment' && activePicker.segmentId === segment.id && activePicker.field === 'from';
                const toActive = activePicker?.kind === 'segment' && activePicker.segmentId === segment.id && activePicker.field === 'to';
                return (
                  <View key={segment.id} style={s.segmentBox}>
                  <View style={s.segmentBoxHeader}>
                    <View>
                      <Text style={s.segmentEyebrow}>VACATION SEGMENT</Text>
                      <Text style={s.segmentHeader}>Period {index + 1}</Text>
                    </View>
                    {segments.length > 1 && (
                      <TouchableOpacity
                        onPress={() => removeSegment(segment.id)}
                        style={s.removeSegment}
                        hitSlop={TAP_HIT_SLOP}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove vacation period ${index + 1}`}
                      >
                        <Ionicons name="trash-outline" size={17} color={appearanceColor(colors.red, 'danger')} />
                      </TouchableOpacity>
                    )}
                  </View>

                  <Text style={s.fieldCaption}>Vacation type</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.typeChipsContent}>
                    {VACATION_TYPES.map((type) => {
                      const selected = segment.vacationType === type;
                      return (
                        <TouchableOpacity
                          key={type}
                          style={[s.typeChip, selected && s.typeChipOn]}
                          onPress={() => updateSegment(segment.id, { vacationType: type })}
                          activeOpacity={0.86}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text style={[s.typeChipText, selected && s.typeChipTextOn]}>{type}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <View style={s.dateButtonPair}>
                    <DatePickerButton
                      label="From"
                      date={segment.fromDate}
                      onPress={() => dispatchPicker({ type: 'open-segment', segmentId: segment.id, field: 'from' })}
                      compact
                      active={fromActive}
                    />
                    <DatePickerButton
                      label="To"
                      date={segment.toDate}
                      onPress={() => dispatchPicker({ type: 'open-segment', segmentId: segment.id, field: 'to' })}
                      compact
                      active={toActive}
                    />
                  </View>

                  {(fromActive || toActive) && activePicker?.kind === 'segment' && (
                    <DutySyncDateRangeCalendar
                      key={`${segment.id}:${activePicker.field}`}
                      mode="range"
                      title={`Vacation Period ${index + 1}`}
                      subtitle="Choose the full vacation period in one calendar."
                      startDate={segment.fromDate}
                      endDate={segment.toDate}
                      fallbackDate={segment.fromDate || segment.toDate || getSegmentMinimumFromDate(segments, index)}
                      minimumDate={getSegmentMinimumFromDate(segments, index)}
                      initialField={activePicker.field === 'from' ? 'start' : 'end'}
                      startLabel="From"
                      endLabel="To"
                      applyLabel="Apply Vacation Period"
                      onApplyRange={(fromDate, toDate) => {
                        updateSegment(segment.id, { fromDate: cleanLocalDate(fromDate), toDate: cleanLocalDate(toDate) });
                        dispatchPicker({ type: 'close' });
                      }}
                      onClose={() => dispatchPicker({ type: 'close' })}
                    />
                  )}
                  {actingAllowed && chairDepartment ? (
                    <ActingChairpersonField
                      value={actingChoices[segment.id] || null}
                      onChange={(choice) => setActingChoices((prev) => ({...prev, [segment.id]: choice}))}
                      excludeEmployeeId={selectedEmployee?.employeeId || ''}
                      heading={`Acting Department Chairperson · Period ${index + 1}`}
                    />
                  ) : null}
                  </View>
                );
              })}

              <TouchableOpacity style={s.addSegment} onPress={addSegment} activeOpacity={0.86} accessibilityRole="button">
                <Ionicons name="add" size={18} color={BOOKING_CORAL_TEXT} />
                <Text style={s.addSegmentText}>Add Another Period</Text>
              </TouchableOpacity>
            </PremiumCard>

            <PremiumCard style={s.formSectionCard}>
              <SectionHeading icon="time-outline" step="03" title="Official System Entry Deadline" subtitle="Set the RMS/Mawared deadline for this vacation confirmation." />
              <View style={s.deadlineFormBox}>
                <DatePickerButton
                  label="RMS/Mawared Deadline"
                  date={officialSystemEntryDeadline}
                  onPress={() => dispatchPicker({ type: 'open-deadline' })}
                  active={activePicker?.kind === 'deadline'}
                />
                {activePicker?.kind === 'deadline' && (
                  <DutySyncDateRangeCalendar
                    key="booking-deadline-calendar"
                    mode="single"
                    title="Official System Entry Deadline"
                    subtitle="Set the RMS/Mawared entry deadline."
                    singleDate={officialSystemEntryDeadline}
                    fallbackDate={getFirstSegmentStartDate(segments)}
                    singleLabel="Deadline"
                    applyLabel="Set Deadline"
                    onApplyDate={(date) => {
                      setOfficialSystemEntryDeadline(cleanLocalDate(date));
                      dispatchPicker({ type: 'close' });
                    }}
                    onClose={() => dispatchPicker({ type: 'close' })}
                  />
                )}
              </View>
            </PremiumCard>

            <PremiumCard style={s.formSectionCard}>
              <SectionHeading icon="checkmark-circle-outline" step="04" title="Confirmation Summary" subtitle="Review the vacation range before sending." />
              <View style={s.summaryHero}>
                <View style={s.summaryHeroIcon}><Ionicons name="calendar-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.summaryLabel}>Vacation Period</Text>
                  <Text style={s.summaryPeriod}>{totalPeriod}</Text>
                  <Text style={s.summaryDays}>{totalDays} {totalDays === 1 ? 'day' : 'days'}</Text>
                </View>
              </View>
              <View style={s.summaryMiniGrid}>
                <SummaryMini label="Employee" value={selectedEmployee?.fullName || 'Not selected'} />
                <SummaryMini label="Deadline" value={officialSystemEntryDeadline ? formatHumanDate(isoDate(officialSystemEntryDeadline), { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not selected'} />
              </View>
            </PremiumCard>

            <View style={s.modalActionRow}>
              <TouchableOpacity style={s.modalCancelBtn} onPress={requestClose} disabled={saving} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ disabled: saving }}>
                <Text style={s.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.sendBtn, saving && { opacity: 0.65 }]} onPress={submit} disabled={saving} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ disabled: saving, busy: saving }} accessibilityLabel="Send vacation confirmation">
                {saving ? <ActivityIndicator color="#fff" /> : <><Ionicons name="send-outline" size={18} color="#fff" /><Text style={s.sendBtnText}>Send Confirmation</Text></>}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function FormProgressItem({ number, label, active }: { number: string; label: string; active: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.formProgressItem}>
      <View style={[s.formProgressNumber, active && s.formProgressNumberActive]}>
        {active ? <Ionicons name="checkmark" size={14} color="#fff" /> : <Text style={s.formProgressNumberText}>{number}</Text>}
      </View>
      <Text numberOfLines={1} style={[s.formProgressLabel, active && s.formProgressLabelActive]}>{label}</Text>
    </View>
  );
}

function SectionHeading({ icon, step, title, subtitle }: { icon: any; step: string; title: string; subtitle: string }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.sectionHeadingRow}>
      <View style={s.sectionHeadingIcon}><Ionicons name={icon} size={20} color={appearanceColor(colors.navy, 'text')} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.sectionHeadingStep}>{step}</Text>
        <Text style={s.sectionHeadingTitle}>{title}</Text>
        <Text style={s.sectionHeadingSub}>{subtitle}</Text>
      </View>
    </View>
  );
}

function SummaryMini({ label, value }: { label: string; value: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.summaryMini}>
      <Text style={s.summaryMiniLabel}>{label}</Text>
      <Text numberOfLines={2} style={s.summaryMiniValue}>{value}</Text>
    </View>
  );
}

function DatePickerButton({ label, date, onPress, compact = false, active = false }: { label: string; date: Date | null; onPress: () => void; compact?: boolean; active?: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <TouchableOpacity style={[s.datePickBtn, compact && s.datePickBtnCompact, active && s.datePickBtnActive]} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`${label} date`} accessibilityState={{ selected: active }}>
      <View style={{ flex: 1 }}>
        <Text style={s.datePickLabel}>{label}</Text>
        <Text numberOfLines={1} style={s.datePickValue}>{date ? formatHumanDate(isoDate(date), { month: 'short', day: 'numeric', year: 'numeric' }) : `Select ${label.toLowerCase()}`}</Text>
      </View>
      <Ionicons name="calendar-outline" size={20} color={BOOKING_CORAL_TEXT} />
    </TouchableOpacity>
  );
}


function BookingCard({
  item,
  wide,
  canManage,
  personal,
  periodPolicy,
  focused,
  busy,
  onMarkConfirmed,
  onResend,
  onCancel,
  onDetails,
  onEdit,
}: {
  item: Booking;
  wide: boolean;
  canManage: boolean;
  personal: boolean;
  periodPolicy?: any;
  focused: boolean;
  busy?: BookingActionKind;
  onMarkConfirmed: () => void;
  onResend: () => void;
  onCancel: () => void;
  onDetails: () => void;
  onEdit?: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const status = String(item.status || '');
  const isConfirmed = status === 'Confirmed';
  const isCancelled = status === 'Cancelled';
  const { resolved } = usePremiumAppearance();
  const statusMeta = getBookingStatusMeta(status, resolved);
  const totalPeriod = item.totalBookingPeriod || getTotalPeriod(item.segments);
  const totalDays = item.totalDays ?? calculateTotalDays(item.segments);
  const periodLabel = getBookingPeriodLabels(item, periodPolicy).join(', ') || 'Not available';
  const deadline = item.officialSystemEntryDeadline
    ? formatHumanDate(item.officialSystemEntryDeadline, { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Not set';

  return (
    <View style={[s.bookingCard, { borderLeftColor: statusMeta.color }, focused && s.bookingCardFocused]}>
      {focused && (
        <View style={s.focusBanner}>
          <Ionicons name="notifications-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.focusBannerText}>Opened from notification</Text>
        </View>
      )}

      <View style={s.bookingCardHeader}>
        {!personal && (
          <View style={[s.cardAvatar, { backgroundColor: statusMeta.avatarBg }]}>
            <Text style={[s.cardAvatarText, { color: statusMeta.avatarFg }]}>{getInitials(item.employeeName || 'Employee')}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          {!personal ? (
            <>
              <Text numberOfLines={2} style={s.cardEmployeeName}>{item.employeeName || 'Employee'}</Text>
              <Text style={s.cardEmployeeMeta}>{item.employeeId || 'Employee ID unavailable'}{item.employeeEmail ? `  •  ${item.employeeEmail}` : ''}</Text>
            </>
          ) : (
            <>
              <Text style={s.cardPersonalEyebrow}>VACATION CONFIRMATION</Text>
              <Text style={s.cardPersonalTitle}>{totalPeriod}</Text>
            </>
          )}
        </View>
        <BookingStatusBadge status={status} />
      </View>

      <View style={s.cardDivider} />

      {!personal && (
        <View style={s.periodHeroRow}>
          <View style={s.periodHeroIcon}><Ionicons name="calendar-outline" size={21} color={appearanceColor(colors.navy, 'text')} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.periodHeroLabel}>Vacation Period</Text>
            <Text style={s.periodHeroValue}>{totalPeriod}</Text>
            <Text style={s.periodHeroDays}>{totalDays} {totalDays === 1 ? 'day' : 'days'}</Text>
          </View>
          <View style={[s.scheduleImpactPill, { backgroundColor: statusMeta.soft }]}>
            <Ionicons name={statusMeta.icon} size={14} color={statusMeta.color} />
            <Text style={[s.scheduleImpactText, { color: statusMeta.color }]}>{statusMeta.impact}</Text>
          </View>
        </View>
      )}

      <View style={[s.cardBodyGrid, wide && s.cardBodyGridWide]}>
        <View style={[s.segmentsPanel, wide && s.segmentsPanelWide]}>
          <Text style={s.panelLabel}>VACATION DETAILS</Text>
          {item.segments.length ? item.segments.map((segment, index) => {
            const tone = getSegmentTone(index);
            const segmentDays = calculateDays(segment.from, segment.to);
            return (
              <View key={`${item.id}_${index}`} style={s.segmentCompactRow}>
                <View style={[s.segmentDot, { backgroundColor: tone }]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={s.segmentCompactType}>{segment.vacationType || 'Vacation Segment'}</Text>
                  <Text style={s.segmentCompactPeriod}>{formatSegment(segment)}</Text>
                </View>
                {!!segmentDays && <Text style={s.segmentDays}>{segmentDays}d</Text>}
              </View>
            );
          }) : <Text style={s.emptyText}>No vacation details added.</Text>}
        </View>

        <View style={[s.deadlinePanel, wide && s.deadlinePanelWide]}>
          <View style={s.deadlinePanelTop}>
            <View style={s.deadlineIcon}><Ionicons name="time-outline" size={18} color="#2B7655" /></View>
            <Text style={s.deadlinePanelLabel}>RMS/Mawared Entry Deadline</Text>
          </View>
          <Text style={s.deadlineValue}>{deadline}</Text>
          <Text numberOfLines={2} style={s.deadlinePeriod}>Period: {periodLabel}</Text>
        </View>
      </View>

      {personal && (
        <View style={s.personalPeriodSummary}>
          <View style={s.personalSummaryItem}>
            <Text style={s.personalSummaryLabel}>Total</Text>
            <Text style={s.personalSummaryValue}>{totalDays} {totalDays === 1 ? 'day' : 'days'}</Text>
          </View>
          <View style={s.personalSummaryDivider} />
          <View style={s.personalSummaryItem}>
            <Text style={s.personalSummaryLabel}>Period</Text>
            <Text numberOfLines={2} style={s.personalSummaryValue}>{periodLabel}</Text>
          </View>
        </View>
      )}

      <View style={s.actions}>
        {!!onEdit && <ActionButton title="Edit" icon="create-outline" tone="neutral" onPress={onEdit} disabled={!!busy} />}
        {canManage && !isConfirmed && !isCancelled && (
          <ActionButton
            title="Mark as Confirmed"
            icon="checkmark-circle-outline"
            tone="primary"
            onPress={onMarkConfirmed}
            loading={busy === 'confirm'}
            disabled={!!busy}
          />
        )}
        {canManage && !isConfirmed && !isCancelled && (
          <ActionButton
            title={status === 'Confirmation Sent' ? 'Resend' : 'Send'}
            icon="send-outline"
            tone="neutral"
            onPress={onResend}
            loading={busy === 'resend'}
            disabled={!!busy}
          />
        )}
        <ActionButton title="Details" icon="eye-outline" tone="neutral" onPress={onDetails} disabled={!!busy} />
        {canManage && !isCancelled && (
          <ActionButton
            title="Cancel Confirmation"
            icon="trash-outline"
            tone="danger"
            onPress={onCancel}
            loading={busy === 'cancel'}
            disabled={!!busy}
          />
        )}
      </View>
    </View>
  );
}

function BookingStatusBadge({ status }: { status: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const meta = getBookingStatusMeta(status, resolved);
  return (
    <View style={[s.statusBadge, { backgroundColor: meta.soft, borderColor: meta.border }]}>
      <Ionicons name={meta.icon} size={14} color={meta.color} />
      <Text style={[s.statusBadgeText, { color: meta.color }]}>{bookingFilterLabel(status).toUpperCase()}</Text>
    </View>
  );
}

function ActionButton({ title, icon, tone, onPress, disabled, loading }: any) {
  const { palette, resolved } = usePremiumAppearance();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const config = resolved === 'dark'
    ? tone === 'primary'
      ? { bg: palette.successAction, border: palette.successAction, fg: palette.onFilledAction }
      : tone === 'danger'
        ? { bg: palette.dangerSoft, border: palette.danger, fg: palette.danger }
        : { bg: palette.elevated, border: palette.border, fg: palette.text }
    : tone === 'primary'
      ? { bg: '#187A62', border: '#187A62', fg: '#fff' }
      : tone === 'danger'
        ? { bg: '#FFF8F7', border: 'rgba(228,82,74,0.3)', fg: '#B9443A' }
        : { bg: '#fff', border: 'rgba(16,33,61,0.14)', fg: colors.text };

  return (
    <TouchableOpacity
      style={[s.actionBtn, { backgroundColor: config.bg, borderColor: config.border }, disabled && s.actionBtnDisabled]}
      onPress={onPress}
      activeOpacity={0.86}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      accessibilityLabel={title}
    >
      {loading ? <ActivityIndicator size="small" color={config.fg} /> : <Ionicons name={icon} size={17} color={config.fg} />}
      <Text style={[s.actionBtnText, { color: config.fg }]}>{title}</Text>
    </TouchableOpacity>
  );
}

function BookingDetailsModal({ visible, booking, periodPolicy, onClose }: { visible: boolean; booking: Booking | null; periodPolicy?: any; onClose: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  const ui = useDutySyncUI();
  if (!booking) return null;
  const status = String(booking.status || 'Confirmation Sent');
  const { resolved } = usePremiumAppearance();
  const meta = getBookingStatusMeta(status, resolved);
  const totalPeriod = booking.totalBookingPeriod || getTotalPeriod(booking.segments);
  const totalDays = booking.totalDays ?? calculateTotalDays(booking.segments);
  const periodLabel = getBookingPeriodLabels(booking, periodPolicy).join(', ') || 'Not available';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={s.detailsScroll} showsVerticalScrollIndicator={false}>
          <View style={s.detailsHeader}>
            <TouchableOpacity style={s.detailsBackBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close booking details">
              <Ionicons name="chevron-down" size={21} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>
            <Text style={s.detailsHeaderTitle}>Booking Details</Text>
            <View style={s.detailsHeaderSpacer} />
          </View>

          <View style={[s.detailsStatusHero, { backgroundColor: meta.soft, borderColor: meta.border }]}>
            <View style={[s.detailsStatusIcon, { backgroundColor: resolved === 'dark' ? meta.avatarBg : meta.color }]}><Ionicons name={meta.icon} size={21} color={resolved === 'dark' ? meta.color : '#fff'} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[s.detailsStatusLabel, { color: meta.color }]}>{bookingFilterLabel(status).toUpperCase()}</Text>
              <Text style={s.detailsStatusHint}>{meta.hint}</Text>
            </View>
          </View>

          <PremiumCard>
            <View style={s.detailsEmployeeRow}>
              <View style={s.detailsAvatar}><Text style={s.detailsAvatarText}>{getInitials(booking.employeeName || 'Employee')}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.detailsEmployeeName}>{booking.employeeName || 'Employee'}</Text>
                <Text style={s.detailsEmployeeMeta}>{booking.employeeId || 'Employee ID unavailable'}</Text>
                {!!booking.employeeEmail && <Text style={s.detailsEmployeeMeta}>{booking.employeeEmail}</Text>}
              </View>
            </View>

            <View style={s.cardDivider} />
            <Text style={s.detailsSectionLabel}>VACATION PERIOD</Text>
            <Text style={s.detailsPeriod}>{totalPeriod}</Text>
            <Text style={s.detailsDays}>{totalDays} {totalDays === 1 ? 'day' : 'days'}</Text>

            <View style={s.detailsSegments}>
              {booking.segments.map((segment, index) => (
                <View key={`${booking.id}_detail_${index}`} style={s.detailsSegmentRow}>
                  <View style={[s.segmentDot, { backgroundColor: getSegmentTone(index) }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.detailsSegmentType}>{segment.vacationType || 'Vacation Segment'}</Text>
                    <Text style={s.detailsSegmentDate}>{formatSegment(segment)}</Text>
                  </View>
                  <Text style={s.detailsSegmentDays}>{calculateDays(segment.from, segment.to)}d</Text>
                </View>
              ))}
            </View>
          </PremiumCard>

          <View style={s.detailsDeadlineCard}>
            <View style={s.detailsDeadlineIcon}><Ionicons name="time-outline" size={20} color="#8F5A00" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.detailsDeadlineLabel}>RMS/Mawared Entry Deadline</Text>
              <Text style={s.detailsDeadlineValue}>{booking.officialSystemEntryDeadline ? formatHumanDate(booking.officialSystemEntryDeadline, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not set'}</Text>
              <Text style={s.detailsDeadlinePeriod}>Period: {periodLabel}</Text>
            </View>
          </View>

          <TouchableOpacity style={s.detailsCloseBtn} onPress={onClose} activeOpacity={0.86} accessibilityRole="button">
            <Text style={s.detailsCloseText}>Close</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function PeriodPickerModal({ visible, values, selected, onSelect, onClose }: { visible: boolean; values: string[]; selected: string; onSelect: (value: string) => void; onClose: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.filterOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close period filter" />
        <View style={s.filterSheet}>
          <View style={s.filterSheetHandle} />
          <View style={s.filterSheetHeader}>
            <View>
              <Text style={s.filterSheetEyebrow}>FILTER</Text>
              <Text style={s.filterSheetTitle}>Select Period</Text>
            </View>
            <TouchableOpacity style={s.filterSheetClose} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close period filter">
              <Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>
          </View>
          <ScrollView style={s.filterOptionsScroll} showsVerticalScrollIndicator={false}>
            {values.map((value) => {
              const active = value === selected;
              return (
                <TouchableOpacity
                  key={value}
                  style={[s.filterOption, active && s.filterOptionActive]}
                  onPress={() => onSelect(value)}
                  activeOpacity={0.86}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <View style={[s.filterOptionIcon, active && s.filterOptionIconActive]}><Ionicons name="calendar-outline" size={17} color={active ? '#fff' : appearanceColor(colors.navy, 'text')} /></View>
                  <Text style={[s.filterOptionText, active && s.filterOptionTextActive]}>{value}</Text>
                  {active && <Ionicons name="checkmark-circle" size={21} color={appearanceColor(colors.sage, 'success')} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function BookingLoadingState() {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View>
      {[0, 1, 2].map((item) => (
        <View key={item} style={s.skeletonCard}>
          <View style={s.skeletonTopRow}><View style={s.skeletonAvatar} /><View style={{ flex: 1, gap: 8 }}><View style={[s.skeletonLine, { width: '54%' }]} /><View style={[s.skeletonLineSmall, { width: '34%' }]} /></View><View style={s.skeletonBadge} /></View>
          <View style={[s.skeletonLine, { width: '62%', marginTop: 22 }]} />
          <View style={[s.skeletonLineSmall, { width: '90%', marginTop: 14 }]} />
          <View style={[s.skeletonLineSmall, { width: '75%', marginTop: 8 }]} />
        </View>
      ))}
    </View>
  );
}

function BookingErrorState({ onRetry }: { onRetry: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.stateCard}>
      <View style={[s.stateIcon, { backgroundColor: appearanceColor(colors.redSoft, 'dangerSoft') }]}><Ionicons name="cloud-offline-outline" size={25} color={appearanceColor(colors.red, 'danger')} /></View>
      <Text style={s.stateTitle}>Could not load vacation confirmations</Text>
      <Text style={s.stateSub}>Check your connection and try again.</Text>
      <TouchableOpacity style={s.stateBtn} onPress={onRetry} activeOpacity={0.86} accessibilityRole="button">
        <Ionicons name="refresh" size={18} color="#fff" />
        <Text style={s.stateBtnText}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

function BookingEmptyState({ personal, filtered, onReset }: { personal: boolean; filtered: boolean; onReset?: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/BookingsScreen.tsx']);
  return (
    <View style={s.stateCard}>
      <View style={[s.stateIcon, { backgroundColor: appearanceColor(colors.blueSoft, 'infoSoft') }]}><Ionicons name="calendar-clear-outline" size={25} color={appearanceColor(colors.navy, 'text')} /></View>
      <Text style={s.stateTitle}>{filtered ? 'No matching confirmations' : personal ? 'No vacation confirmations yet' : 'No vacation confirmations yet'}</Text>
      <Text style={s.stateSub}>{filtered ? 'Try a different status, period or employee search.' : personal ? 'Your vacation confirmations will appear here when they are sent.' : 'New vacation confirmations will appear here after they are created.'}</Text>
      {!!onReset && (
        <TouchableOpacity style={s.stateSecondaryBtn} onPress={onReset} activeOpacity={0.86} accessibilityRole="button">
          <Text style={s.stateSecondaryText}>Clear filters</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function bookingFilterLabel(value: string) {
  if (value === 'Confirmation Sent') return 'Sent';
  return value || 'Sent';
}

function bookingFilterIcon(value: string): any {
  if (value === 'Confirmed') return 'checkmark-circle-outline';
  if (value === 'Cancelled') return 'close-circle-outline';
  if (value === 'Confirmation Sent') return 'paper-plane-outline';
  return 'layers-outline';
}

function bookingFilterColor(value: string) {
  if (value === 'Confirmed') return '#2B7655';
  if (value === 'Cancelled') return '#B9443A';
  if (value === 'Confirmation Sent') return '#8F5A00';
  return colors.navy;
}

function getBookingStatusMeta(status: string, mode: ResolvedAppearance = 'light') {
  // Light must remain byte-for-byte equivalent to the former rendered values.
  // This is presentation-only; Confirmation Sent is not promoted to Confirmed.
  const light = status === 'Confirmed'
    ? {
      color: '#2B7655', soft: '#E8F6EE', border: 'rgba(43,118,85,0.18)',
      avatarBg: '#E8F6EE', avatarFg: '#2B7655', icon: 'checkmark-circle-outline' as any,
      impact: 'Affects schedule',
      hint: 'This confirmed vacation is reflected in schedule availability.',
    }
    : status === 'Cancelled'
      ? {
        color: '#B9443A', soft: '#FFF0EE', border: 'rgba(185,68,58,0.16)',
        avatarBg: '#FFF0EE', avatarFg: '#B9443A', icon: 'close-circle-outline' as any,
        impact: 'No schedule impact',
        hint: 'This vacation confirmation has been cancelled.',
      }
      : {
        color: '#9A5A00', soft: '#FFF5E6', border: 'rgba(154,90,0,0.15)',
        avatarBg: '#EEF4FF', avatarFg: colors.navy, icon: 'paper-plane-outline' as any,
        impact: 'Awaiting confirmation',
        hint: 'The vacation confirmation has been sent and is awaiting confirmation.',
      };
  if (mode === 'light') return light;
  const visual = resolvePremiumWorkflowTone(mode,
    status === 'Confirmed' ? 'success' : status === 'Cancelled' ? 'danger' : 'warning',
    { bg: light.soft, fg: light.color, iconBg: light.avatarBg, border: light.border },
  );
  return {
    ...light,
    color: visual.fg,
    soft: visual.bg,
    border: visual.border ?? light.border,
    avatarBg: visual.iconBg,
    avatarFg: visual.fg,
  };
}

function getSegmentTone(index: number) {
  const tones = [colors.sage, colors.purple, colors.blue2, colors.coral];
  return tones[index % tones.length];
}
function normalizeBooking(id: string, raw: any): Booking {
  const segments = Array.isArray(raw?.segments) ? raw.segments : Array.isArray(raw?.vacationDetails) ? raw.vacationDetails : [];
  return {
    id,
    r3Revision: Number.isSafeInteger(raw?.r3Revision) ? raw.r3Revision : 0,
    updatedAt: raw?.updatedAt ?? null,
    manpowerBookingManaged: raw?.manpowerBookingManaged === true,
    manpowerDelegationRevision: Number.isSafeInteger(raw?.manpowerDelegationRevision) ? raw.manpowerDelegationRevision : undefined,
    employeeName: String(raw?.employeeName || raw?.employee || ''),
    employeeId: String(raw?.employeeId || ''),
    employeeEmail: String(raw?.employeeEmail || ''),
    lineManagerId: String(raw?.lineManagerId || ''),
    status: String(raw?.status || 'Confirmation Sent'),
    segments: segments.map((s: any) => {
      const vacationType = normalizeLeaveTypeName(s?.vacationType || s?.type) || String(s?.vacationType || s?.type || 'Vacation Segment');
      return { vacationType, from: normalizeDate(s?.from || s?.startDate), to: normalizeDate(s?.to || s?.endDate) };
    }),
    totalBookingPeriod: raw?.totalBookingPeriod || '',
    totalDays: typeof raw?.totalDays === 'number' ? raw.totalDays : undefined,
    periodLabels: Array.isArray(raw?.periodLabels) ? raw.periodLabels.map((x: any) => String(x)) : undefined,
    createdAt: raw?.createdAt || null,
    confirmedAt: raw?.confirmedAt || null,
    cancelledAt: raw?.cancelledAt || null,
    officialSystemEntryDeadline: normalizeDate(raw?.officialSystemEntryDeadline || raw?.officialSystemDeadline || raw?.entryDeadline),
  };
}

function sortableTime(value: any) {
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function normalizeEmployee(id: string, raw: any): EmployeeLite {
  return { id, employeeId: String(raw?.employeeId || ''), fullName: String(raw?.fullName || raw?.name || ''), email: raw?.email || '', lineManagerId: raw?.lineManagerId || raw?.lineManager || '', role: raw?.role || 'employee' };
}

async function loadRequestPolicyForBookingPeriods() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'requestPolicy'));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    console.log('Booking period policy load error:', error);
    return null;
  }
}

function normalizeDate(value: any) {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    return isoDate(new Date(trimmed));
  }
  if (value?.toDate) return isoDate(value.toDate());
  if (typeof value?.seconds === 'number') return isoDate(new Date(value.seconds * 1000));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : isoDate(d);
}
function padDatePart(value: number) {
  return String(value).padStart(2, '0');
}
function cleanLocalDate(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function isoDate(d: Date) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${padDatePart(d.getMonth() + 1)}-${padDatePart(d.getDate())}`;
}
function addLocalDays(date: Date, days: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}
function parseLocalDate(value: string) {
  const normalized = normalizeDate(value);
  const match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
function localDayIndex(value: string | Date) {
  const date = value instanceof Date ? cleanLocalDate(value) : parseLocalDate(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  return Math.floor(date.getTime() / 86400000);
}
function compareLocalDates(a: string | Date, b: string | Date) {
  const left = localDayIndex(a);
  const right = localDayIndex(b);
  if (left === null || right === null) return 0;
  return left - right;
}

function getSegmentDurationDays(segment: SegmentForm) {
  if (!segment.fromDate || !segment.toDate) return 1;
  const start = new Date(segment.fromDate.getFullYear(), segment.fromDate.getMonth(), segment.fromDate.getDate());
  const end = new Date(segment.toDate.getFullYear(), segment.toDate.getMonth(), segment.toDate.getDate());
  const diff = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  return Math.max(1, diff);
}

function getSegmentMinimumFromDate(segments: SegmentForm[], index: number) {
  if (index <= 0) return null;
  const previous = segments[index - 1];
  const baseDate = previous?.toDate || previous?.fromDate;
  return baseDate ? addLocalDays(baseDate, 1) : null;
}
function getFirstSegmentStartDate(segments: SegmentForm[]) {
  return segments.find((segment) => segment.fromDate)?.fromDate || null;
}

function formToSegment(s: SegmentForm): Segment {
  return { vacationType: s.vacationType, from: s.fromDate ? isoDate(s.fromDate) : '', to: s.toDate ? isoDate(s.toDate) : '' };
}
function formatSegment(seg: Segment) {
  if (!seg.from && !seg.to) return 'Period not set';
  return formatDateRange(seg.from, seg.to || seg.from);
}
function getTotalPeriod(segments: Segment[]) {
  const valid = sortSegmentsByStart(segments.filter((s) => s.from || s.to));
  if (!valid.length) return 'Not available';
  const first = valid[0].from;
  const last = valid[valid.length - 1].to;
  return formatDateRange(first, last || first);
}
function calculateTotalDays(segments: Segment[]) {
  const countedDays = new Set<number>();
  segments.forEach((seg) => {
    const start = localDayIndex(seg.from);
    const end = localDayIndex(seg.to || seg.from);
    if (start === null || end === null || end < start) return;
    for (let day = start; day <= end; day += 1) countedDays.add(day);
  });
  return countedDays.size;
}
function calculateDays(from: string, to: string) {
  const start = localDayIndex(from);
  const end = localDayIndex(to || from);
  if (start === null || end === null) return 0;
  return Math.max(0, end - start + 1);
}
function sortSegmentsByStart(segments: Segment[]) {
  return [...segments].sort((a, b) => {
    const left = localDayIndex(a.from || a.to) ?? Number.MAX_SAFE_INTEGER;
    const right = localDayIndex(b.from || b.to) ?? Number.MAX_SAFE_INTEGER;
    return left - right;
  });
}
function sameLocalYear(a: string, b: string) {
  const left = parseLocalDate(a);
  const right = parseLocalDate(b);
  return Boolean(left && right && left.getFullYear() === right.getFullYear());
}
function formatDateRange(from: string, to: string) {
  if (!from && !to) return 'Not available';
  if (!from) return formatHumanDate(to, { month: 'short', day: 'numeric', year: 'numeric' });
  if (!to || from === to) return formatHumanDate(from, { month: 'short', day: 'numeric', year: 'numeric' });
  const firstFormat = sameLocalYear(from, to)
    ? { month: 'short', day: 'numeric' } as Intl.DateTimeFormatOptions
    : { month: 'short', day: 'numeric', year: 'numeric' } as Intl.DateTimeFormatOptions;
  return `${formatHumanDate(from, firstFormat)} - ${formatHumanDate(to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}
function validateVacationSegments(segments: Segment[]) {
  const valid = segments.filter((segment) => segment.from || segment.to);
  for (let index = 0; index < valid.length; index += 1) {
    const segment = valid[index];
    if (!segment.from || !segment.to) return 'Each segment needs vacation type, from, and to.';
    if (compareLocalDates(segment.to, segment.from) < 0) return 'Segment To date must be on or after the From date.';
    if (index > 0) {
      const previous = valid[index - 1];
      if (compareLocalDates(segment.from, previous.to) <= 0) {
        return 'This segment overlaps with a previous vacation period.';
      }
    }
  }
  return '';
}

function buildRequestPeriodWindows(policy: any): RequestPeriodWindow[] {
  const windows = new Map<string, RequestPeriodWindow>();
  const sources = [policy?.periodSettings, policy?.periods].filter(Boolean);

  sources.forEach((source) => {
    Object.values(source || {}).forEach((raw: any) => {
      const start = normalizeDate(raw?.periodStartDate);
      const end = normalizeDate(raw?.periodEndDate);
      const period = Number(raw?.period || 0);
      const year = Number(raw?.year || 0);
      const label = String(raw?.periodLabel || (period && year ? `Period ${period} ${year}` : '')).trim();
      if (!start || !end || !label) return;
      windows.set(`${label}_${start}_${end}`, { label, start, end, period, year });
    });
  });

  return Array.from(windows.values()).sort((a, b) => a.start.localeCompare(b.start) || comparePeriodLabels(a.label, b.label));
}

function getPeriodLabelForDate(value: string, policy?: any) {
  const date = normalizeDate(value);
  if (!date) return 'Not available';
  const configured = buildRequestPeriodWindows(policy).find((period) => period.start <= date && period.end >= date);
  if (configured?.label) return configured.label;
  const info = getPeriodForDate(new Date(`${date}T00:00:00`));
  return info?.label || `Period ${info?.period || ''} ${info?.year || ''}`.trim() || 'Not available';
}

function getRangePeriodLabels(from: string, to: string, policy?: any) {
  const start = normalizeDate(from);
  const end = normalizeDate(to || from);
  const windows = buildRequestPeriodWindows(policy);
  if (start && end && windows.length) {
    const labels = windows
      .filter((period) => period.start <= end && period.end >= start)
      .map((period) => period.label);
    if (labels.length) return labels;
  }
  return [getPeriodLabelForDate(start, policy), getPeriodLabelForDate(end, policy)];
}

function getSegmentPeriodLabels(segments: Segment[], policy?: any) {
  const labels = new Set<string>();
  segments.forEach((seg) => {
    getRangePeriodLabels(seg.from, seg.to, policy).forEach((label) => labels.add(label));
  });
  return Array.from(labels).filter((label) => label && label !== 'Not available').sort(comparePeriodLabels);
}

function getBookingPeriodLabels(item: Booking, policy?: any) {
  if (policy && item.segments?.length) return getSegmentPeriodLabels(item.segments, policy);
  if (item.periodLabels?.length) return item.periodLabels;
  return getSegmentPeriodLabels(item.segments, policy);
}

function parsePeriodLabel(label: string) {
  const match = String(label || '').match(/Period\s+(\d+)\s+(\d{4})/i);
  return match ? { period: Number(match[1]), year: Number(match[2]) } : { period: 999, year: 9999 };
}

function comparePeriodLabels(a: string, b: string) {
  if (a === 'All Periods') return -1;
  if (b === 'All Periods') return 1;
  const pa = parsePeriodLabel(a);
  const pb = parsePeriodLabel(b);
  return pa.year - pb.year || pa.period - pb.period || a.localeCompare(b);
}


const baseScreenStyles = StyleSheet.create({
  listContent: {},
  portalListContent: { paddingTop: 8 },
  listStateWrap: { marginTop: 2 },

  bookingsHero: { borderRadius: 30, padding: 16, marginBottom: 14, minHeight: 246, overflow: 'hidden', ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 228, height: 228, borderRadius: 114, right: -100, top: -118, backgroundColor: 'rgba(255,111,97,0.16)' },
  heroOrbSmall: { position: 'absolute', width: 158, height: 158, borderRadius: 79, left: -88, bottom: -88, backgroundColor: 'rgba(102,81,199,0.2)' },
  heroHalo: { position: 'absolute', width: 118, height: 118, borderRadius: 59, right: 21, top: 68, borderWidth: 1, borderColor: 'rgba(169,216,255,0.2)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heroTopLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  heroBack: { width: 38, height: 38, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', alignItems: 'center', justifyContent: 'center' },
  heroBrandPill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  heroBrandMark: { width: 24, height: 24, borderRadius: 9, backgroundColor: BOOKING_CORAL_TEXT, alignItems: 'center', justifyContent: 'center' },
  heroBrandMarkText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  heroBrandText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  heroRolePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  heroRoleText: { color: '#E3ECF8', fontSize: 11.5, fontWeight: '900' },
  heroContentRow: { minHeight: 128, flexDirection: 'row', alignItems: 'center' },
  heroCopy: { flex: 1, paddingRight: 5 },
  heroKicker: { color: '#FFB1A7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: '#fff', fontSize: 34, lineHeight: 39, fontWeight: '900', letterSpacing: -1.1, marginTop: 3 },
  heroSubtitle: { color: 'rgba(255,255,255,0.84)', fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 4, maxWidth: 214 },
  heroVisual: { width: 137, height: 116, marginRight: -3 },
  heroVisualOrbitOuter: { position: 'absolute', width: 108, height: 108, borderRadius: 54, right: 1, top: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroVisualOrbitInner: { position: 'absolute', width: 80, height: 80, borderRadius: 40, right: 15, top: 17, borderWidth: 1, borderColor: 'rgba(255,156,143,0.22)' },
  heroCalendarCard: { position: 'absolute', width: 78, height: 73, borderRadius: 17, right: 27, top: 20, backgroundColor: '#FFF9F2', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', paddingHorizontal: 10, paddingTop: 10, ...shadow.soft },
  heroCalendarBindingRow: { flexDirection: 'row', gap: 8, marginBottom: 9 },
  heroCalendarBinding: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.navy },
  heroCalendarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  heroCalendarCell: { width: 11, height: 11, borderRadius: 4, backgroundColor: 'rgba(16,33,61,0.08)' },
  heroCalendarCellSage: { backgroundColor: 'rgba(60,155,115,0.5)' },
  heroConfirmNode: { position: 'absolute', right: 7, top: 45, width: 38, height: 38, borderRadius: 15, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#173E74', ...shadow.soft },
  heroTimeline: { position: 'absolute', left: 6, right: 8, bottom: 7, height: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  heroTimelineFill: { width: '72%', height: 6, borderRadius: 999, backgroundColor: colors.coral },
  heroDeadlineNode: { position: 'absolute', right: 7, top: -8, width: 22, height: 22, borderRadius: 9, backgroundColor: '#F5A623', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#173E74' },
  heroSparkOne: { position: 'absolute', width: 6, height: 6, borderRadius: 3, right: 112, top: 15, backgroundColor: '#B9F0D1' },
  heroSparkTwo: { position: 'absolute', width: 5, height: 5, borderRadius: 3, right: 3, top: 29, backgroundColor: '#FF9C8F' },
  heroCategoryRail: { flexDirection: 'row', gap: 6, borderRadius: 18, padding: 5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroCategory: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 5, paddingVertical: 5 },
  heroCategoryIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  heroCategoryText: { flexShrink: 1, color: 'rgba(255,255,255,0.92)', fontSize: 11, fontWeight: '900' },

  workspaceCard: { backgroundColor: '#fff', borderRadius: 27, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 14, ...shadow.soft },
  portalHeading: { marginBottom: 17 },
  portalTitle: { color: colors.text, fontSize: 26, lineHeight: 31, fontWeight: '900', letterSpacing: -0.6, marginTop: 2 },
  portalSubtitle: { color: BOOKING_MUTED, fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 4 },
  sectionEyebrow: { color: BOOKING_CORAL_TEXT, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.92 },
  workspaceTopRow: { gap: 12, marginBottom: 15 },
  workspaceTopRowWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  workspaceHeadingCopy: { flex: 1 },
  workspaceTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  newBtn: { minHeight: 48, borderRadius: 16, backgroundColor: '#187A62', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 16, alignSelf: 'stretch', ...shadow.soft },
  newBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  segmentedTabs: { flexDirection: 'row', gap: 4, borderRadius: 18, backgroundColor: colors.cream2, padding: 4, marginBottom: 12 },
  segmentedTab: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 3 },
  segmentedTabActive: { backgroundColor: colors.navy, ...shadow.soft },
  segmentedTabText: { color: BOOKING_MUTED, fontSize: 12.5, fontWeight: '900', textAlign: 'center' },
  segmentedTabTextActive: { color: '#fff' },
  searchFilterRow: { gap: 10 },
  searchFilterRowWide: { flexDirection: 'row' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#fff', borderRadius: 17, paddingHorizontal: 13, minHeight: 50, borderWidth: 1, borderColor: 'rgba(16,33,61,0.13)' },
  searchWrapFlat: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.cream2, borderRadius: 17, paddingHorizontal: 14, minHeight: 52, borderWidth: 1, borderColor: colors.lightBorder },
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '800', paddingVertical: 10 },
  searchClear: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  periodBtn: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(16,33,61,0.13)', backgroundColor: '#fff', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  periodBtnWide: { width: 220 },
  periodBtnIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  periodBtnLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  periodBtnValue: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 1 },
  resultSummaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 11, paddingHorizontal: 2 },
  resultSummary: { color: BOOKING_MUTED, fontSize: 12.5, fontWeight: '800' },
  clearFiltersButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  clearFilters: { color: BOOKING_CORAL_TEXT, fontSize: 12.5, fontWeight: '900' },
  personalHeadingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  personalHeadingIcon: { width: 45, height: 45, borderRadius: 16, backgroundColor: colors.sageSoft, alignItems: 'center', justifyContent: 'center' },
  personalHeadingSub: { color: BOOKING_MUTED, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 4 },

  bookingCard: { backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 25, borderWidth: 1, borderLeftWidth: 4, borderColor: colors.lightBorder, padding: 15, marginBottom: 14, ...shadow.soft },
  bookingCardFocused: { borderColor: 'rgba(26,86,219,0.28)', shadowColor: '#1A56DB', shadowOpacity: 0.14 },
  focusBanner: { minHeight: 34, borderRadius: 12, backgroundColor: colors.blueSoft, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, marginBottom: 12 },
  focusBannerText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  bookingCardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  cardAvatar: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  cardAvatarText: { fontSize: 13.5, fontWeight: '900' },
  cardEmployeeName: { color: colors.text, fontSize: 17.5, lineHeight: 21, fontWeight: '900' },
  cardEmployeeMeta: { color: BOOKING_MUTED, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  cardPersonalEyebrow: { color: BOOKING_CORAL_TEXT, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8 },
  cardPersonalTitle: { color: colors.text, fontSize: 18.5, lineHeight: 23, fontWeight: '900', letterSpacing: -0.25, marginTop: 3 },
  statusBadge: { minHeight: 32, borderRadius: 999, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 6, maxWidth: 150 },
  statusBadgeText: { flexShrink: 1, fontSize: 11.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.2 },
  cardDivider: { height: 1, backgroundColor: 'rgba(16,33,61,0.07)', marginVertical: 13 },
  periodHeroRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  periodHeroIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  periodHeroLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  periodHeroValue: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', letterSpacing: -0.3, marginTop: 1 },
  periodHeroDays: { color: BOOKING_MUTED, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  scheduleImpactPill: { minHeight: 34, maxWidth: 126, borderRadius: 13, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  scheduleImpactText: { flexShrink: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  cardBodyGrid: { gap: 10 },
  cardBodyGridWide: { flexDirection: 'row', alignItems: 'stretch' },
  segmentsPanel: { backgroundColor: '#F9FBFD', borderRadius: 17, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)', padding: 11 },
  segmentsPanelWide: { flex: 1.45 },
  panelLabel: { color: BOOKING_MUTED, fontSize: 10.8, fontWeight: '900', letterSpacing: 0.75, marginBottom: 5 },
  segmentCompactRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.055)' },
  segmentDot: { width: 8, height: 8, borderRadius: 4 },
  segmentCompactType: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  segmentCompactPeriod: { color: BOOKING_MUTED, fontSize: 12, fontWeight: '700', marginTop: 2 },
  segmentDays: { color: colors.text, fontSize: 12, fontWeight: '900' },
  emptyText: { color: BOOKING_MUTED, fontSize: 13, fontWeight: '800', paddingVertical: 10 },
  deadlinePanel: { backgroundColor: '#ECF8F5', borderRadius: 17, borderWidth: 1, borderColor: 'rgba(43,118,85,0.13)', padding: 12 },
  deadlinePanelWide: { flex: 0.8, minWidth: 230 },
  deadlinePanelTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  deadlineIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: '#DDF2EA', alignItems: 'center', justifyContent: 'center' },
  deadlinePanelLabel: { flex: 1, color: '#356658', fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  deadlineValue: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 9 },
  deadlinePeriod: { color: '#53766B', fontSize: 12, lineHeight: 16, fontWeight: '800', marginTop: 3 },
  personalPeriodSummary: { marginTop: 10, flexDirection: 'row', borderRadius: 16, backgroundColor: colors.cream2, paddingVertical: 10 },
  personalSummaryItem: { flex: 1, paddingHorizontal: 12 },
  personalSummaryDivider: { width: 1, backgroundColor: 'rgba(16,33,61,0.08)' },
  personalSummaryLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  personalSummaryValue: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 13 },
  actionBtn: { minHeight: 46, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, flexGrow: 1, minWidth: 118 },
  actionBtnDisabled: { opacity: 0.55 },
  actionBtnText: { fontSize: 13.5, fontWeight: '900' },

  modalScroll: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingHorizontal: 17, paddingTop: Platform.OS === 'ios' ? 12 : 16, paddingBottom: 38 },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  modalEyebrow: { color: BOOKING_CORAL_TEXT, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.9 },
  modalTitle: { color: colors.text, fontSize: 27, lineHeight: 32, fontWeight: '900', letterSpacing: -0.65, marginTop: 2 },
  modalSub: { color: BOOKING_MUTED, fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 4, maxWidth: 430 },
  closeBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  formProgressRail: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 10, paddingVertical: 12, marginBottom: 14, ...shadow.soft },
  formProgressItem: { width: 55, alignItems: 'center' },
  formProgressNumber: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(16,33,61,0.18)', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  formProgressNumberActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  formProgressNumberText: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  formProgressLabel: { color: BOOKING_MUTED, fontSize: 11.5, lineHeight: 14, fontWeight: '800', marginTop: 5, textAlign: 'center' },
  formProgressLabelActive: { color: colors.navy },
  formProgressLine: { flex: 1, height: 1, backgroundColor: 'rgba(16,33,61,0.13)', marginTop: 14, marginHorizontal: -5 },
  formSectionCard: { padding: 15 },
  sectionHeadingRow: { flexDirection: 'row', gap: 11, alignItems: 'flex-start', marginBottom: 13 },
  sectionHeadingIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  sectionHeadingStep: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.65 },
  sectionHeadingTitle: { color: colors.text, fontSize: 17.5, lineHeight: 21, fontWeight: '900', marginTop: 1 },
  sectionHeadingSub: { color: BOOKING_MUTED, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  selectedEmployeeCard: { minHeight: 65, borderRadius: 18, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: 'rgba(43,118,85,0.13)', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginTop: 10 },
  employeeResults: { marginTop: 9 },
  employeeRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.06)' },
  employeeRowOn: { backgroundColor: colors.sageSoft, borderRadius: 16, borderBottomWidth: 0, marginVertical: 3 },
  employeeAvatar: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  employeeAvatarSelected: { backgroundColor: '#187A62' },
  employeeAvatarText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
  employeeName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  employeeMeta: { color: BOOKING_MUTED, fontSize: 11.8, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  segmentBox: { backgroundColor: colors.cream2, borderRadius: 19, padding: 12, marginBottom: 11, borderWidth: 1, borderColor: colors.lightBorder },
  segmentBoxHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11 },
  segmentEyebrow: { color: BOOKING_MUTED, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  segmentHeader: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 1 },
  removeSegment: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
  fieldCaption: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900', marginBottom: 7 },
  typeChipsContent: { gap: 7, paddingBottom: 10, paddingRight: 14 },
  typeChip: { minHeight: 44, paddingHorizontal: 13, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  typeChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  typeChipText: { color: BOOKING_MUTED, fontSize: 12.2, fontWeight: '900' },
  typeChipTextOn: { color: '#fff' },
  dateButtonPair: { flexDirection: 'row', gap: 8 },
  datePickBtn: { minHeight: 58, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.11)', borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  datePickBtnCompact: { flex: 1, minWidth: 0 },
  datePickBtnActive: { borderColor: 'rgba(6,27,53,0.42)', backgroundColor: '#F7FAFF' },
  datePickLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  datePickValue: { color: colors.text, fontSize: 13.5, fontWeight: '900', marginTop: 3 },
  addSegment: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: 'rgba(255,111,97,0.13)' },
  addSegmentText: { color: BOOKING_CORAL_TEXT, fontSize: 13.5, fontWeight: '900' },
  deadlineFormBox: { backgroundColor: '#ECF8F5', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(43,118,85,0.13)', padding: 10 },
  summaryHero: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderRadius: 18, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: 'rgba(26,86,219,0.08)' },
  summaryHeroIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  summaryLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  summaryPeriod: { color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  summaryDays: { color: BOOKING_MUTED, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  summaryMiniGrid: { flexDirection: 'row', gap: 8, marginTop: 8 },
  summaryMini: { flex: 1, borderRadius: 15, backgroundColor: colors.cream2, padding: 11 },
  summaryMiniLabel: { color: BOOKING_MUTED, fontSize: 11.5, fontWeight: '900' },
  summaryMiniValue: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900', marginTop: 3 },
  modalActionRow: { flexDirection: 'row', gap: 9, marginTop: 2 },
  modalCancelBtn: { minHeight: 54, minWidth: 105, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.14)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15 },
  modalCancelText: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  sendBtn: { flex: 1, minHeight: 54, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 15, ...shadow.soft },
  sendBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '900' },

  detailsScroll: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 17, paddingTop: 12, paddingBottom: 38 },
  detailsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  detailsBackBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  detailsHeaderTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  detailsHeaderSpacer: { width: 44, height: 44 },
  detailsStatusHero: { minHeight: 74, borderRadius: 20, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, marginBottom: 14 },
  detailsStatusIcon: { width: 43, height: 43, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  detailsStatusLabel: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.7 },
  detailsStatusHint: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  detailsEmployeeRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  detailsAvatar: { width: 48, height: 48, borderRadius: 18, backgroundColor: '#187A62', alignItems: 'center', justifyContent: 'center' },
  detailsAvatarText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  detailsEmployeeName: { color: colors.text, fontSize: 17, fontWeight: '900' },
  detailsEmployeeMeta: { color: BOOKING_MUTED, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  detailsSectionLabel: { color: BOOKING_MUTED, fontSize: 11, fontWeight: '900', letterSpacing: 0.75 },
  detailsPeriod: { color: colors.text, fontSize: 21, lineHeight: 26, fontWeight: '900', letterSpacing: -0.4, marginTop: 4 },
  detailsDays: { color: BOOKING_MUTED, fontSize: 13.5, fontWeight: '800', marginTop: 2 },
  detailsSegments: { marginTop: 14, borderRadius: 17, overflow: 'hidden', backgroundColor: '#F9FBFD', borderWidth: 1, borderColor: colors.lightBorder },
  detailsSegmentRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.06)' },
  detailsSegmentType: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  detailsSegmentDate: { color: BOOKING_MUTED, fontSize: 12, fontWeight: '700', marginTop: 2 },
  detailsSegmentDays: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  detailsDeadlineCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, backgroundColor: '#FFF6DF', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(143,90,0,0.12)', padding: 14, marginBottom: 14 },
  detailsDeadlineIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#FFE9B2', alignItems: 'center', justifyContent: 'center' },
  detailsDeadlineLabel: { color: '#725224', fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  detailsDeadlineValue: { color: colors.text, fontSize: 16.5, fontWeight: '900', marginTop: 4 },
  detailsDeadlinePeriod: { color: '#7D6A4D', fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 3 },
  detailsCloseBtn: { minHeight: 54, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  detailsCloseText: { color: '#fff', fontSize: 14.5, fontWeight: '900' },

  filterOverlay: { flex: 1, backgroundColor: 'rgba(3,15,32,0.34)', justifyContent: 'flex-end' },
  filterSheet: { width: '100%', maxWidth: 540, alignSelf: 'center', maxHeight: '72%', backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 9, paddingBottom: Platform.OS === 'ios' ? 28 : 18, ...shadow.soft },
  filterSheetHandle: { alignSelf: 'center', width: 42, height: 5, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.16)', marginBottom: 12 },
  filterSheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterSheetEyebrow: { color: BOOKING_CORAL_TEXT, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  filterSheetTitle: { color: colors.text, fontSize: 21, fontWeight: '900', marginTop: 2 },
  filterSheetClose: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  filterOptionsScroll: { maxHeight: 390 },
  filterOption: { minHeight: 54, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, marginBottom: 7 },
  filterOptionActive: { borderColor: 'rgba(43,118,85,0.2)', backgroundColor: colors.sageSoft },
  filterOptionIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  filterOptionIconActive: { backgroundColor: colors.navy },
  filterOptionText: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '900' },
  filterOptionTextActive: { color: colors.navy },

  skeletonCard: { backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 15, marginBottom: 14 },
  skeletonTopRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  skeletonAvatar: { width: 46, height: 46, borderRadius: 17, backgroundColor: 'rgba(16,33,61,0.08)' },
  skeletonLine: { height: 13, borderRadius: 7, backgroundColor: 'rgba(16,33,61,0.08)' },
  skeletonLineSmall: { height: 10, borderRadius: 6, backgroundColor: 'rgba(16,33,61,0.06)' },
  skeletonBadge: { width: 86, height: 30, borderRadius: 15, backgroundColor: 'rgba(16,33,61,0.07)' },
  stateCard: { backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', paddingHorizontal: 20, paddingVertical: 27, marginBottom: 14, ...shadow.soft },
  stateIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginBottom: 11 },
  stateTitle: { color: colors.text, fontSize: 16.5, fontWeight: '900', textAlign: 'center' },
  stateSub: { color: BOOKING_MUTED, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center', marginTop: 5, maxWidth: 330 },
  stateBtn: { minHeight: 46, borderRadius: 15, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 18, marginTop: 14 },
  stateBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  stateSecondaryBtn: { minHeight: 44, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 17, marginTop: 14 },
  stateSecondaryText: { color: BOOKING_CORAL_TEXT, fontSize: 13.5, fontWeight: '900' },
});
const s = baseScreenStyles;
