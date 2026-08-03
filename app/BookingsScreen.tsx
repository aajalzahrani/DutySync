import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { collection, doc, getDoc, getDocs, limit, query, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, FieldRow, PremiumCard, StatusBadge, formatHumanDate, roleKey, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { getDemoBookings, getDemoEmployees, isDemoUser } from './demoData';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';
import { BOOKING_LEAVE_TYPES, normalizeLeaveTypeName } from './leaveTypes';
import { buildClientNotificationDocument } from './notifications/notificationDocument';

type BookingStatus = 'Confirmation Sent' | 'Confirmed' | 'Cancelled';
type Segment = { vacationType: string; from: string; to: string };
type SegmentForm = { vacationType: string; fromDate: Date | null; toDate: Date | null; showFrom?: boolean; showTo?: boolean };
type NewConfirmationPayload = { segments: Segment[]; officialSystemEntryDeadline: string };
type Booking = {
  id: string;
  employeeName: string;
  employeeId: string;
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
export default function BookingsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const currentRole = roleKey(user?.role);
  const focusBookingId = String(route?.params?.bookingId || '').trim();
  const canManageBookings = ['owner', 'operation', 'line_manager'].includes(currentRole);
  const personalBookingsOnly = !canManageBookings;
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState('All Periods');
  const [modalVisible, setModalVisible] = useState(false);
  const [requestPolicy, setRequestPolicy] = useState<any>(null);

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    try {
      setLoading(true);
      if (isDemoUser(user)) {
        setEmployees(getDemoEmployees());
        setBookings(getDemoBookings().map((item: any) => normalizeBooking(item.id, item)));
        return;
      }
      const loadedRequestPolicy = await loadRequestPolicyForBookingPeriods();
      setRequestPolicy(loadedRequestPolicy);
      const ownEmployeeId = String(user?.employeeId || user?.id || '').trim();

      if (currentRole === 'line_manager') {
        const allowedIds = new Set(await loadManagedEmployeeIds(user, true));
        const employeeSnaps = await Promise.all(
          chunkIds(Array.from(allowedIds)).map((ids) => getDocs(query(collection(db, 'employees'), where('employeeId', 'in', ids), limit(40))))
        );
        const scopedEmployees = employeeSnaps
          .flatMap((snap) => snap.docs.map((d) => normalizeEmployee(d.id, d.data())))
          .sort((a, b) => a.fullName.localeCompare(b.fullName));
        setEmployees(scopedEmployees);

        if (!allowedIds.size) {
          setBookings([]);
          return;
        }

        const snaps = await Promise.all(
          chunkIds(Array.from(allowedIds)).map((ids) => getDocs(query(collection(db, 'bookings'), where('employeeId', 'in', ids), limit(80))))
        );
        const scopedBookings = snaps
          .flatMap((snap) => snap.docs.map((docSnap) => normalizeBooking(docSnap.id, docSnap.data())))
          .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt))
          .slice(0, 160);
        setBookings(scopedBookings);
        return;
      }

      if (canManageBookings) {
        const [employeeSnap, bookingSnap] = await Promise.all([
          getDocs(query(collection(db, 'employees'), where('isActive', '==', true), limit(700))),
          getDocs(query(collection(db, 'bookings'), limit(120))),
        ]);
        const allEmployees = employeeSnap.docs.map((d) => normalizeEmployee(d.id, d.data())).sort((a, b) => a.fullName.localeCompare(b.fullName));
        const allBookings = bookingSnap.docs.map((docSnap) => normalizeBooking(docSnap.id, docSnap.data())).sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
        setBookings(allBookings);
        setEmployees(allEmployees);
        return;
      }

      if (!ownEmployeeId) {
        setBookings([]);
        setEmployees([]);
        return;
      }

      const [ownBookingSnap, ownEmployeeSnap] = await Promise.all([
        getDocs(query(collection(db, 'bookings'), where('employeeId', '==', ownEmployeeId), limit(40))),
        getDocs(query(collection(db, 'employees'), where('employeeId', '==', ownEmployeeId), limit(1))),
      ]);

      const ownBookings = ownBookingSnap.docs
        .map((docSnap) => normalizeBooking(docSnap.id, docSnap.data()))
        .sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
      const ownEmployees = ownEmployeeSnap.docs.map((docSnap) => normalizeEmployee(docSnap.id, docSnap.data()));

      setBookings(ownBookings);
      setEmployees(ownEmployees);
    } catch (error) {
      console.log('Bookings load error:', error);
      setBookings([]);
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  }

  async function resendConfirmation(item: Booking) {
    if (isDemoUser(user)) {
      Alert.alert('Confirmation resent', 'The confirmation notification has been resent to the employee.');
      return;
    }
    try {
      const totalBookingPeriod = item.totalBookingPeriod || getTotalPeriod(item.segments);

      await writeBatch(db).set(doc(collection(db, 'notifications')), buildClientNotificationDocument({
        recipientEmployeeId: item.employeeId,
        title: 'Vacation Confirmation Resent',
        body: `Your vacation confirmation for ${totalBookingPeriod} has been resent.${item.officialSystemEntryDeadline ? ` Official system entry deadline: ${item.officialSystemEntryDeadline}.` : ''}`,
        type: 'booking',
        bookingId: item.id,
        createdAt: Timestamp.now(),
      })).commit();

      Alert.alert('Confirmation resent', 'The confirmation notification has been resent to the employee.');
    } catch (error) {
      console.log('Resend confirmation error:', error);
      Alert.alert('Error', 'Could not resend confirmation.');
    }
  }

  async function markAsConfirmed(item: Booking) {
    if (isDemoUser(user)) {
      setBookings((prev) => prev.map((booking) =>
        booking.id === item.id ? { ...booking, status: 'Confirmed', confirmedAt: new Date().toISOString() } : booking));
      return;
    }
    Alert.alert('Mark as Confirmed', 'Use this only after HR/RMS/Mawared approval is confirmed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'bookings', item.id), {
              status: 'Confirmed',
              confirmedBy: user?.employeeId || user?.id || '',
              confirmedAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });
            setBookings((prev) => prev.map((b) => (b.id === item.id ? { ...b, status: 'Confirmed' } : b)));
          } catch (error) {
            console.log('Mark confirmed error:', error);
            Alert.alert('Error', 'Could not update booking status.');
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
            setBookings((prev) => prev.map((booking) =>
              booking.id === item.id ? { ...booking, status: 'Cancelled', cancelledAt: new Date().toISOString() } : booking));
            Alert.alert('Cancelled', 'The employee has been notified.');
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
          try {
            const now = Timestamp.now();
            const batch = writeBatch(db);
            const bookingRef = doc(db, 'bookings', item.id);
            batch.update(bookingRef, {
              status: 'Cancelled',
              cancelledBy: user?.employeeId || user?.id || '',
              cancelledAt: now,
              updatedAt: now,
            });
            batch.set(doc(collection(db, 'notifications')), buildClientNotificationDocument({
              recipientEmployeeId: item.employeeId,
              type: 'booking',
              bookingId: item.id,
              title: 'Vacation Confirmation Cancelled',
              body: `Your vacation confirmation for ${item.totalBookingPeriod || getTotalPeriod(item.segments)} has been cancelled.`,
              createdAt: now,
            }));
            await batch.commit();
            setBookings((prev) => prev.map((b) => (b.id === item.id ? { ...b, status: 'Cancelled', cancelledAt: now } : b)));
            Alert.alert('Cancelled', 'The employee has been notified.');
          } catch (error) {
            console.log('Cancel confirmation error:', error);
            Alert.alert('Error', 'Could not cancel confirmation.');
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
      setBookings((current) => [{
        id: `DEMO-LEAVE-BOOKING-LOCAL-${current.length + 1}`,
        employeeName: employee.fullName,
        employeeId: employee.employeeId,
        employeeEmail: employee.email,
        status: 'Confirmation Sent',
        segments,
        totalBookingPeriod: getTotalPeriod(segments),
        totalDays: calculateTotalDays(segments),
        createdAt: new Date().toISOString(),
        officialSystemEntryDeadline: payload.officialSystemEntryDeadline,
      }, ...current]);
      setModalVisible(false);
      Alert.alert('Confirmation created');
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
      const bookingRef = doc(collection(db, 'bookings'));
      const batch = writeBatch(db);
      const now = Timestamp.now();
      const bookingData = {
        employeeId: employee.employeeId,
        employeeName: employee.fullName,
        employeeEmail: employee.email || '',
        lineManagerId: String(employee.lineManagerId || ''),
        segments,
        totalDays,
        totalBookingPeriod,
        periodLabels: getSegmentPeriodLabels(segments, requestPolicy),
        officialSystemEntryDeadline,
        status: 'Confirmation Sent',
        createdBy: user?.employeeId || user?.id || '',
        sentAt: now,
        createdAt: now,
        updatedAt: now,
      };
      batch.set(bookingRef, bookingData);

      const employeeNotificationRef = doc(collection(db, 'notifications'));
      batch.set(employeeNotificationRef, {
        userId: employee.employeeId,
        type: 'booking',
        relatedId: bookingRef.id,
        title: 'Vacation Confirmation',
        message: `Your vacation confirmation for ${totalBookingPeriod} is ready.${officialSystemEntryDeadline ? ` Please enter it in the official system before ${officialSystemEntryDeadline}.` : ''}`,
        isRead: false,
        createdAt: now,
      });


      await batch.commit();
      const newBooking = normalizeBooking(bookingRef.id, bookingData);
      setBookings((prev) => [newBooking, ...prev]);
      setModalVisible(false);
      Alert.alert('Confirmation sent', 'The employee has been notified.');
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
    const s = search.trim().toLowerCase();
    return bookings.filter((item) => {
      const matchesFilter = filter === 'All' || String(item.status) === filter;
      const matchesPeriod = periodFilter === 'All Periods' || getBookingPeriodLabels(item, requestPolicy).includes(periodFilter);
      const matchesSearch = !s || item.employeeName.toLowerCase().includes(s) || item.employeeId.toLowerCase().includes(s);
      return matchesFilter && matchesPeriod && matchesSearch;
    });
  }, [bookings, filter, periodFilter, requestPolicy, search]);

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 160 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {!isPortalPresentation && <AppHeader title="Bookings" subtitle={personalBookingsOnly ? "Your vacation confirmations" : "Vacation confirmations"} user={user} navigation={navigation} backFallback={APP_HOME_FALLBACK} showBack={route?.name === 'Bookings'} />}

          {canManageBookings && (
            <TouchableOpacity style={s.newBtn} onPress={() => setModalVisible(true)} activeOpacity={0.85}>
              <Ionicons name="add-circle-outline" size={20} color="#fff" />
              <Text style={s.newBtnText}>New Vacation Confirmation</Text>
            </TouchableOpacity>
          )}

          {canManageBookings && (
            <>
              <View style={s.searchWrap}>
                <Ionicons name="search-outline" size={18} color={colors.mutedText} />
                <TextInput value={search} onChangeText={setSearch} placeholder="Search by employee name, ID" placeholderTextColor={colors.mutedText} style={s.searchInput} autoCorrect={false} />
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chipsContent}>
                {FILTERS.map((item) => (
                  <TouchableOpacity key={item} style={[s.chip, filter === item && s.chipActive]} onPress={() => setFilter(item)} activeOpacity={0.85}>
                    <Text style={[s.chipText, filter === item && s.chipTextActive]}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chipsContent}>
                {availablePeriods.map((item) => (
                  <TouchableOpacity key={item} style={[s.chip, periodFilter === item && s.chipActive]} onPress={() => setPeriodFilter(item)} activeOpacity={0.85}>
                    <Text style={[s.chipText, periodFilter === item && s.chipTextActive]}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>
          )}

          {loading ? (
            <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
          ) : filtered.length === 0 ? (
            <EmptyBox title="No bookings found" subtitle={personalBookingsOnly ? "Your vacation confirmations will appear here." : "Vacation confirmations will appear here."} />
          ) : (
            [...filtered].sort((a, b) => {
              if (focusBookingId && a.id === focusBookingId) return -1;
              if (focusBookingId && b.id === focusBookingId) return 1;
              return sortableTime(b.createdAt) - sortableTime(a.createdAt);
            }).map((item) => <BookingCard key={item.id} item={item} canManage={canManageBookings} periodPolicy={requestPolicy} onMarkConfirmed={() => markAsConfirmed(item)} onResend={() => resendConfirmation(item)} onCancel={() => cancelConfirmation(item)} />)
          )}
        </ScrollView>

        <NewConfirmationModal
          visible={modalVisible}
          employees={employees}
          onClose={() => setModalVisible(false)}
          onSubmit={createConfirmation}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function NewConfirmationModal({ visible, employees, onClose, onSubmit }: any) {
  const [queryText, setQueryText] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeLite | null>(null);
  const [segments, setSegments] = useState<SegmentForm[]>([{ vacationType: 'Annual Leave', fromDate: null, toDate: null }]);
  const [officialSystemEntryDeadline, setOfficialSystemEntryDeadline] = useState<Date | null>(null);
  const [showDeadline, setShowDeadline] = useState(false);
  const [saving, setSaving] = useState(false);
  const closeConfirmationOpen = React.useRef(false);

  useEffect(() => {
    if (!visible) return;
    setQueryText('');
    setSelectedEmployee(null);
    setSegments([{ vacationType: 'Annual Leave', fromDate: null, toDate: null }]);
    setOfficialSystemEntryDeadline(null);
    setShowDeadline(false);
    setSaving(false);
  }, [visible]);

  const filteredEmployees = useMemo(() => {
    const value = queryText.trim().toLowerCase();
    if (value.length < 2) return [];
    return employees.filter((e: EmployeeLite) => e.fullName.toLowerCase().includes(value) || e.employeeId.toLowerCase().includes(value)).slice(0, 20);
  }, [employees, queryText]);

  function updateSegment(index: number, patch: Partial<SegmentForm>) {
    setSegments((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  function addSegment() {
    setSegments((prev) => {
      const last = prev[prev.length - 1];
      if (!last?.fromDate && !last?.toDate) {
        return [...prev, { vacationType: 'Annual Leave', fromDate: null, toDate: null }];
      }

      const baseDate = last.toDate || last.fromDate;
      if (!baseDate) {
        return [...prev, { vacationType: 'Annual Leave', fromDate: null, toDate: null }];
      }

      const spanDays = getSegmentDurationDays(last);
      const nextStart = addLocalDays(baseDate, 1);
      const nextEnd = addLocalDays(nextStart, Math.max(0, spanDays - 1));
      return [...prev, { vacationType: 'Annual Leave', fromDate: nextStart, toDate: nextEnd }];
    });
  }

  async function submit() {
    if (!selectedEmployee) {
      Alert.alert('Select employee', 'Please select an employee first.');
      return;
    }
    const prepared: Segment[] = segments.map((s) => ({
      vacationType: normalizeLeaveTypeName(s.vacationType) || s.vacationType,
      from: s.fromDate ? isoDate(s.fromDate) : '',
      to: s.toDate ? isoDate(s.toDate) : '',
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
    setSaving(true);
    await onSubmit(selectedEmployee, { segments: prepared, officialSystemEntryDeadline: isoDate(officialSystemEntryDeadline) });
    setSaving(false);
  }

  const isDirty = !!queryText.trim()
    || !!selectedEmployee
    || !!officialSystemEntryDeadline
    || segments.length > 1
    || segments.some((segment) => !!segment.fromDate || !!segment.toDate || segment.vacationType !== 'Annual Leave');

  function closeWithoutSaving() {
    closeConfirmationOpen.current = false;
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

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={requestClose}>
      <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 44 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={s.modalHeader}>
              <View>
                <Text style={s.modalTitle}>New Confirmation</Text>
                <Text style={s.modalSub}>Send vacation confirmation to an employee</Text>
              </View>
              <TouchableOpacity style={s.closeBtn} onPress={requestClose} accessibilityRole="button" accessibilityLabel="Close booking form"><Ionicons name="close" size={22} color={colors.text} /></TouchableOpacity>
            </View>

            <PremiumCard>
              <Text style={s.blockTitle}>Employee</Text>
              <View style={s.searchWrapFlat}>
                <Ionicons name="search-outline" size={18} color={colors.mutedText} />
                <TextInput value={queryText} onChangeText={setQueryText} placeholder="Search employee name or ID" placeholderTextColor={colors.mutedText} style={s.searchInput} autoCorrect={false} />
              </View>
              {!!selectedEmployee && <Text style={s.selectedText}>Selected: {selectedEmployee.fullName}  {selectedEmployee.employeeId}</Text>}
              <View style={{ marginTop: 10 }}>
                {filteredEmployees.map((emp: EmployeeLite) => (
                  <TouchableOpacity key={emp.id} style={[s.employeeRow, selectedEmployee?.employeeId === emp.employeeId && s.employeeRowOn]} onPress={() => setSelectedEmployee(emp)}>
                    <View style={s.employeeAvatar}><Text style={s.employeeAvatarText}>{emp.fullName?.[0] || 'E'}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.employeeName}>{emp.fullName}</Text>
                      <Text style={s.employeeMeta}>Employee ID: {emp.employeeId}</Text>
                    </View>
                    {selectedEmployee?.employeeId === emp.employeeId && <Ionicons name="checkmark-circle" size={22} color={colors.sage} />}
                  </TouchableOpacity>
                ))}
              </View>
            </PremiumCard>

            <PremiumCard>
              <Text style={s.blockTitle}>Vacation Details</Text>
              {segments.map((segment, index) => (
                <View key={index} style={s.segmentBox}>
                  <Text style={s.segmentHeader}>Segment {index + 1}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
                    {VACATION_TYPES.map((type) => (
                      <TouchableOpacity key={type} style={[s.typeChip, segment.vacationType === type && s.typeChipOn]} onPress={() => updateSegment(index, { vacationType: type })}>
                        <Text style={[s.typeChipText, segment.vacationType === type && s.typeChipTextOn]}>{type}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  <DatePickerButton label="From" date={segment.fromDate} onPress={() => updateSegment(index, { showFrom: true })} />
                  <DatePickerButton label="To" date={segment.toDate} onPress={() => updateSegment(index, { showTo: true })} />

                  {segment.showFrom && (
                    <DateTimePicker
                      value={segment.fromDate || getSegmentPickerFallback(segments, index, 'from') || new Date()}
                      mode="date"
                      minimumDate={getSegmentMinimumFromDate(segments, index) || undefined}
                      display={Platform.OS === 'ios' ? 'inline' : 'default'}
                      onChange={(_, d) => {
                        if (Platform.OS !== 'ios') updateSegment(index, { showFrom: false });
                        if (d) {
                          const fromDate = cleanLocalDate(d);
                          const nextPatch: Partial<SegmentForm> = { fromDate };
                          if (segment.toDate && compareLocalDates(segment.toDate, fromDate) < 0) {
                            nextPatch.toDate = fromDate;
                          }
                          updateSegment(index, nextPatch);
                        }
                      }}
                    />
                  )}
                  {Platform.OS === 'ios' && segment.showFrom && <DoneSmall onPress={() => updateSegment(index, { showFrom: false })} />}

                  {segment.showTo && (
                    <DateTimePicker
                      value={segment.toDate || segment.fromDate || getSegmentPickerFallback(segments, index, 'to') || new Date()}
                      mode="date"
                      minimumDate={segment.fromDate || getSegmentPickerFallback(segments, index, 'from') || undefined}
                      display={Platform.OS === 'ios' ? 'inline' : 'default'}
                      onChange={(_, d) => {
                        if (Platform.OS !== 'ios') updateSegment(index, { showTo: false });
                        if (d) updateSegment(index, { toDate: cleanLocalDate(d) });
                      }}
                    />
                  )}
                  {Platform.OS === 'ios' && segment.showTo && <DoneSmall onPress={() => updateSegment(index, { showTo: false })} />}

                  {segments.length > 1 && (
                    <TouchableOpacity onPress={() => setSegments((prev) => prev.filter((_, i) => i !== index))} style={s.removeSegment}>
                      <Text style={s.removeText}>Remove Segment</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}

              <TouchableOpacity style={s.addSegment} onPress={addSegment}>
                <Ionicons name="add" size={18} color={colors.coral} />
                <Text style={s.addSegmentText}>Add Vacation Segment</Text>
              </TouchableOpacity>

              <View style={s.segmentBox}>
                <Text style={s.segmentHeader}>Official System Entry Deadline</Text>
                <DatePickerButton label="RMS/Mawared Deadline" date={officialSystemEntryDeadline} onPress={() => setShowDeadline(true)} />
                {showDeadline && (
                  <DateTimePicker
                    value={officialSystemEntryDeadline || getFirstSegmentStartDate(segments) || new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    onChange={(_, d) => {
                      if (Platform.OS !== 'ios') setShowDeadline(false);
                      if (d) setOfficialSystemEntryDeadline(cleanLocalDate(d));
                    }}
                  />
                )}
                {Platform.OS === 'ios' && showDeadline && <DoneSmall onPress={() => setShowDeadline(false)} />}
              </View>

              <View style={s.summaryBox}>
                <FieldRow label="Total Booking Period" value={getTotalPeriod(segments.map(formToSegment))} />
                <FieldRow label="Total Days" value={calculateTotalDays(segments.map(formToSegment))} />
              </View>
            </PremiumCard>

            <TouchableOpacity style={[s.sendBtn, saving && { opacity: 0.65 }]} onPress={submit} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.sendBtnText}>Send Confirmation</Text>}
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function DatePickerButton({ label, date, onPress }: { label: string; date: Date | null; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.datePickBtn} onPress={onPress} activeOpacity={0.85}>
      <View>
        <Text style={s.datePickLabel}>{label}</Text>
        <Text style={s.datePickValue}>{date ? formatHumanDate(isoDate(date), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : `Select ${label.toLowerCase()} date`}</Text>
      </View>
      <Ionicons name="calendar-outline" size={22} color={colors.coral} />
    </TouchableOpacity>
  );
}
function DoneSmall({ onPress }: { onPress: () => void }) {
  return <TouchableOpacity style={s.doneSmall} onPress={onPress}><Text style={s.doneSmallText}>Done</Text></TouchableOpacity>;
}

function BookingCard({ item, canManage, periodPolicy, onMarkConfirmed, onResend, onCancel }: { item: Booking; canManage: boolean; periodPolicy?: any; onMarkConfirmed: () => void; onResend: () => void; onCancel: () => void }) {
  const status = String(item.status || '');
  const isConfirmed = status === 'Confirmed';
  const isCancelled = status === 'Cancelled';
  return (
    <PremiumCard>
      <View style={s.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.employee}>{item.employeeName || 'Employee'}</Text>
          <Text style={s.employeeId}>Employee ID: {item.employeeId || 'Not available'}</Text>
        </View>
        <StatusBadge status={item.status} />
      </View>

      <View style={s.divider} />
      <Text style={s.blockTitle}>Vacation Details</Text>
      {item.segments.length ? item.segments.map((seg, idx) => (
        <View key={`${item.id}_${idx}`} style={s.segmentRow}>
          <Text style={s.segmentType}>{seg.vacationType || 'Vacation Segment'}</Text>
          <Text style={s.segmentPeriod}>{formatSegment(seg)}</Text>
        </View>
      )) : <Text style={s.emptyText}>No vacation details added.</Text>}

      <View style={s.divider} />
      <FieldRow label="Total Booking Period" value={item.totalBookingPeriod || getTotalPeriod(item.segments)} />
      <FieldRow label="Total Days" value={item.totalDays ?? calculateTotalDays(item.segments)} />
      <FieldRow label="Period" value={getBookingPeriodLabels(item, periodPolicy).join(', ') || 'Not available'} />
      <FieldRow label="RMS/Mawared Entry Deadline" value={item.officialSystemEntryDeadline ? formatHumanDate(item.officialSystemEntryDeadline, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not set'} />

      <View style={s.actions}>
        {canManage && !isConfirmed && !isCancelled && <ActionButton title={status === 'Confirmation Sent' ? 'Resend Confirmation' : 'Send Confirmation'} icon="send-outline" onPress={onResend} />}
        <ActionButton title="View Details" icon="eye-outline" onPress={() => Alert.alert(item.employeeName, `${getTotalPeriod(item.segments)}  ${calculateTotalDays(item.segments)} days${item.officialSystemEntryDeadline ? `
Deadline: ${item.officialSystemEntryDeadline}` : ''}`)} />
      </View>
      {canManage && !isCancelled && (
        <View style={s.actions}>
          {!isConfirmed && <ActionButton title="Mark as Confirmed" icon="checkmark-circle-outline" onPress={onMarkConfirmed} />}
          <ActionButton title="Cancel Confirmation" icon="close-circle-outline" onPress={onCancel} />
        </View>
      )}
    </PremiumCard>
  );
}

function ActionButton({ title, icon, onPress, disabled }: any) {
  return (
    <TouchableOpacity style={[s.actionBtn, disabled && { opacity: 0.45 }]} onPress={onPress} activeOpacity={0.85} disabled={disabled}>
      <Ionicons name={icon} size={16} color={colors.text} />
      <Text style={s.actionBtnText}>{title}</Text>
    </TouchableOpacity>
  );
}

function normalizeBooking(id: string, raw: any): Booking {
  const segments = Array.isArray(raw?.segments) ? raw.segments : Array.isArray(raw?.vacationDetails) ? raw.vacationDetails : [];
  return {
    id,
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

function getSegmentPickerFallback(segments: SegmentForm[], index: number, target: 'from' | 'to') {
  const current = segments[index];
  if (current?.fromDate || current?.toDate) {
    return target === 'to' ? current.toDate || current.fromDate : current.fromDate || current.toDate;
  }
  const previous = segments[index - 1];
  const baseDate = previous?.toDate || previous?.fromDate;
  if (!baseDate) return null;
  const nextStart = addLocalDays(baseDate, 1);
  if (target === 'from') return nextStart;
  return addLocalDays(nextStart, Math.max(0, getSegmentDurationDays(previous) - 1));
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

const s = StyleSheet.create({
  newBtn: { minHeight: 52, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginBottom: 14, ...shadow.soft },
  newBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 15, height: 52, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  searchWrapFlat: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.cream2, borderRadius: 18, paddingHorizontal: 14, height: 52, borderWidth: 1, borderColor: colors.lightBorder, marginTop: 12 },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  chipsScroll: { marginTop: 14, marginBottom: 12, marginHorizontal: -18 },
  chipsContent: { paddingHorizontal: 18, gap: 9, paddingRight: 30 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff' },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  cardHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  employee: { color: colors.text, fontSize: 18, fontWeight: '900' },
  employeeId: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  divider: { height: 1, backgroundColor: 'rgba(16,33,61,0.07)', marginVertical: 14 },
  blockTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 10 },
  segmentRow: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.06)' },
  segmentType: { color: colors.text, fontSize: 14, fontWeight: '900' },
  segmentPeriod: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  emptyText: { color: colors.mutedText, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  actionBtn: { minHeight: 42, borderRadius: 16, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 12, flexGrow: 1 },
  actionBtnText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 },
  modalTitle: { color: colors.text, fontSize: 28, fontWeight: '900', letterSpacing: -0.6 },
  modalSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  closeBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  selectedText: { color: colors.sage, fontSize: 13, fontWeight: '900', marginTop: 10 },
  employeeRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.06)' },
  employeeRowOn: { backgroundColor: colors.sageSoft, borderRadius: 16, paddingHorizontal: 8, borderBottomWidth: 0, marginVertical: 4 },
  employeeAvatar: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  employeeAvatarText: { color: '#fff', fontWeight: '900' },
  employeeName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  employeeMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 2 },
  segmentBox: { backgroundColor: colors.cream2, borderRadius: 20, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: colors.lightBorder },
  segmentHeader: { color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 10 },
  typeChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  typeChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  typeChipText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  typeChipTextOn: { color: '#fff' },
  datePickBtn: { minHeight: 58, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  datePickLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  datePickValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 3 },
  doneSmall: { alignSelf: 'flex-end', backgroundColor: colors.coralSoft, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 8 },
  doneSmallText: { color: colors.coral, fontWeight: '900' },
  removeSegment: { alignSelf: 'flex-start', marginTop: 10 },
  removeText: { color: colors.red, fontWeight: '900' },
  addSegment: { minHeight: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: colors.coralSoft, marginTop: 4 },
  addSegmentText: { color: colors.coral, fontWeight: '900' },
  summaryBox: { marginTop: 14 },
  sendBtn: { minHeight: 56, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  sendBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
