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
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, getDocs, limit, query, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, FieldRow, PremiumCard, StatusBadge, formatHumanDate, ui } from './DutySyncUI';

type BookingStatus = 'Confirmation Sent' | 'Confirmed' | 'Cancelled';
type Segment = { vacationType: string; from: string; to: string };
type SegmentForm = { vacationType: string; fromDate: Date | null; toDate: Date | null; showFrom?: boolean; showTo?: boolean };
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
  createdAt?: any;
};
type EmployeeLite = { id: string; employeeId: string; fullName: string; email?: string; lineManagerId?: string; role?: string };

const FILTERS = ['All', 'Confirmation Sent', 'Confirmed', 'Cancelled'];
const VACATION_TYPES = ['Annual Leave', 'Eid Holiday Leave', 'Educational Day', 'Professional Leave', 'National Day', 'Founding Day', 'Maternity Leave', 'Unpaid leave', 'Hajj Leave', 'Other'];
export default function BookingsScreen({ route }: any) {
  const user = route?.params?.user || {};
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [modalVisible, setModalVisible] = useState(false);

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    try {
      setLoading(true);
      const [bookingSnap, employeeSnap] = await Promise.all([
        getDocs(query(collection(db, 'bookings'), limit(80))),
        getDocs(query(collection(db, 'employees'), where('isActive', '==', true), limit(300))),
      ]);
      setBookings(bookingSnap.docs.map((docSnap) => normalizeBooking(docSnap.id, docSnap.data())));
      setEmployees(employeeSnap.docs.map((d) => normalizeEmployee(d.id, d.data())).sort((a, b) => a.fullName.localeCompare(b.fullName)));
    } catch (error) {
      console.log('Bookings load error:', error);
      setBookings([]);
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  }

  async function resendConfirmation(item: Booking) {
    try {
      const totalBookingPeriod = item.totalBookingPeriod || getTotalPeriod(item.segments);

      await writeBatch(db).set(doc(collection(db, 'notifications')), {
        userId: item.employeeId,
        employeeId: item.employeeId,
        employeeDocId: item.employeeId,
        title: 'Vacation Confirmation Resent',
        message: `Your vacation confirmation for ${totalBookingPeriod} has been resent.`,
        type: 'booking',
        targetType: 'booking',
        targetId: item.id,
        bookingId: item.id,
        isRead: false,
        createdAt: Timestamp.now(),
      }).commit();

      Alert.alert('Confirmation resent', 'The confirmation notification has been resent to the employee.');
    } catch (error) {
      console.log('Resend confirmation error:', error);
      Alert.alert('Error', 'Could not resend confirmation.');
    }
  }

  async function markAsConfirmed(item: Booking) {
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

  async function createConfirmation(employee: EmployeeLite, segments: Segment[]) {
    if (!employee.employeeId) {
      Alert.alert('Missing employee', 'Please select an employee.');
      return;
    }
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
        lineManagerId: employee.lineManagerId || '',
        segments,
        totalDays,
        totalBookingPeriod,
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
        message: `Your vacation confirmation for ${totalBookingPeriod} is ready.`,
        isRead: false,
        createdAt: now,
      });

      if (employee.lineManagerId) {
        const lmNotificationRef = doc(collection(db, 'notifications'));
        batch.set(lmNotificationRef, {
          userId: employee.lineManagerId,
          type: 'booking',
          relatedId: bookingRef.id,
          title: 'Vacation Confirmation Follow-up',
          message: `${employee.fullName} received a vacation confirmation. Mark as confirmed after RMS/Mawared approval.`,
          isRead: false,
          createdAt: now,
        });
      }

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

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return bookings.filter((item) => {
      const matchesFilter = filter === 'All' || String(item.status) === filter;
      const matchesSearch = !s || item.employeeName.toLowerCase().includes(s) || item.employeeId.toLowerCase().includes(s);
      return matchesFilter && matchesSearch;
    });
  }, [bookings, filter, search]);

  return (
    <SafeAreaView style={ui.screen} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 160 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <AppHeader title="Bookings" subtitle="Vacation Confirmations" user={user} />

          <TouchableOpacity style={s.newBtn} onPress={() => setModalVisible(true)} activeOpacity={0.85}>
            <Ionicons name="add-circle-outline" size={20} color="#fff" />
            <Text style={s.newBtnText}>New Vacation Confirmation</Text>
          </TouchableOpacity>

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

          {loading ? (
            <ActivityIndicator color={colors.coral} style={{ marginTop: 40 }} />
          ) : filtered.length === 0 ? (
            <EmptyBox title="No bookings found" subtitle="Vacation confirmations will appear here." />
          ) : (
            filtered.map((item) => <BookingCard key={item.id} item={item} onMarkConfirmed={() => markAsConfirmed(item)} onResend={() => resendConfirmation(item)} />)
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
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setQueryText('');
    setSelectedEmployee(null);
    setSegments([{ vacationType: 'Annual Leave', fromDate: null, toDate: null }]);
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
    setSegments((prev) => [...prev, { vacationType: 'Eid Holiday Leave', fromDate: null, toDate: null }]);
  }

  async function submit() {
    if (!selectedEmployee) {
      Alert.alert('Select employee', 'Please select an employee first.');
      return;
    }
    const prepared: Segment[] = segments.map((s) => ({
      vacationType: s.vacationType,
      from: s.fromDate ? isoDate(s.fromDate) : '',
      to: s.toDate ? isoDate(s.toDate) : '',
    }));
    setSaving(true);
    await onSubmit(selectedEmployee, prepared);
    setSaving(false);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 44 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={s.modalHeader}>
              <View>
                <Text style={s.modalTitle}>New Confirmation</Text>
                <Text style={s.modalSub}>Send vacation confirmation to an employee</Text>
              </View>
              <TouchableOpacity style={s.closeBtn} onPress={onClose}><Ionicons name="close" size={22} color={colors.text} /></TouchableOpacity>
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
                      value={segment.fromDate || new Date()}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'inline' : 'default'}
                      onChange={(_, d) => {
                        if (Platform.OS !== 'ios') updateSegment(index, { showFrom: false });
                        if (d) updateSegment(index, { fromDate: d });
                      }}
                    />
                  )}
                  {Platform.OS === 'ios' && segment.showFrom && <DoneSmall onPress={() => updateSegment(index, { showFrom: false })} />}

                  {segment.showTo && (
                    <DateTimePicker
                      value={segment.toDate || segment.fromDate || new Date()}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'inline' : 'default'}
                      onChange={(_, d) => {
                        if (Platform.OS !== 'ios') updateSegment(index, { showTo: false });
                        if (d) updateSegment(index, { toDate: d });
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

function BookingCard({ item, onMarkConfirmed, onResend }: { item: Booking; onMarkConfirmed: () => void; onResend: () => void }) {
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

      <View style={s.actions}>
        <ActionButton title={String(item.status) === 'Confirmation Sent' ? 'Resend Confirmation' : 'Send Confirmation'} icon="send-outline" onPress={onResend} />
        <ActionButton title="View Details" icon="eye-outline" onPress={() => Alert.alert(item.employeeName, `${getTotalPeriod(item.segments)}  ${calculateTotalDays(item.segments)} days`)} />
      </View>
      <View style={s.actions}>
        <ActionButton title="Mark as Confirmed" icon="checkmark-circle-outline" onPress={onMarkConfirmed} disabled={String(item.status) === 'Confirmed'} />
              </View>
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
    segments: segments.map((s: any) => ({ vacationType: String(s?.vacationType || s?.type || 'Vacation Segment'), from: normalizeDate(s?.from || s?.startDate), to: normalizeDate(s?.to || s?.endDate) })),
    totalBookingPeriod: raw?.totalBookingPeriod || '',
    totalDays: typeof raw?.totalDays === 'number' ? raw.totalDays : undefined,
    createdAt: raw?.createdAt || null,
  };
}

function normalizeEmployee(id: string, raw: any): EmployeeLite {
  return { id, employeeId: String(raw?.employeeId || ''), fullName: String(raw?.fullName || raw?.name || ''), email: raw?.email || '', lineManagerId: raw?.lineManagerId || raw?.lineManager || '', role: raw?.role || 'employee' };
}

function normalizeDate(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value;
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}
function isoDate(d: Date) { return d.toISOString().slice(0, 10); }
function formToSegment(s: SegmentForm): Segment {
  return { vacationType: s.vacationType, from: s.fromDate ? isoDate(s.fromDate) : '', to: s.toDate ? isoDate(s.toDate) : '' };
}
function formatSegment(seg: Segment) {
  if (!seg.from && !seg.to) return 'Period not set';
  return `${formatHumanDate(seg.from, { month: 'short', day: 'numeric' })}  ${formatHumanDate(seg.to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}
function getTotalPeriod(segments: Segment[]) {
  const valid = segments.filter((s) => s.from || s.to);
  if (!valid.length) return 'Not available';
  const first = valid[0].from;
  const last = valid[valid.length - 1].to;
  return `${formatHumanDate(first, { month: 'short', day: 'numeric' })}  ${formatHumanDate(last, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}
function calculateTotalDays(segments: Segment[]) { return segments.reduce((sum, seg) => sum + calculateDays(seg.from, seg.to), 0); }
function calculateDays(from: string, to: string) {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1);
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
