import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  Timestamp,
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, FieldRow, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, roleKey, ui } from './DutySyncUI';
import { chunkIds, loadManagedEmployeeIds } from './managerScope';
import { classifyScheduleCode, isOrienteeCode as isCanonicalOrienteeCode } from './scheduleCodeContract';
import { isDemoUser } from './demoData';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';

type ShiftKey = 'day' | 'night';
type AreaKey = 'all' | 'cc' | 'gc' | 'er' | 'ambulatory' | 'admin' | 'education' | 'other';

type EventStatus =
  | 'pending_operation_review'
  | 'approved_schedule_pending_update'
  | 'rejected_schedule_pending_update'
  | 'pending_line_manager_approval'
  | 'line_manager_approved'
  | 'line_manager_rejected'
  | 'rejected_by_operation'
  | 'schedule_updated_pending_line_manager_followup'
  | 'schedule_updated_pending_operation_closure'
  | 'schedule_updated_pending_line_manager_closure'
  | 'line_manager_followup_completed'
  | 'operation_closed'
  | 'line_manager_closed'
  | 'cancelled'
  | 'canceled';

type ShiftEvent = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeEmail?: string;
  lineManagerId?: string;
  lineManagerName?: string;
  eventType: string;
  eventTypeLabel: string;
  status: EventStatus | string;
  startDate: string;
  endDate: string;
  durationDays: number;
  shift?: ShiftKey | string;
  area?: AreaKey | string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
  affectedDates?: string[];
  reason?: string;
  notes?: string;
  affectsCoverage?: boolean;
  requiresOperationApproval?: boolean;
  requiresHrEntry?: boolean;
  hrEntryStatus?: string;
  closurePath?: string;
  source?: string;
  createdAt?: any;
  createdBy?: string;
  createdByName?: string;
  updatedAt?: any;
  approvedAt?: any;
  approvedByName?: string;
  rejectedAt?: any;
  rejectedByName?: string;
  cancelledAt?: any;
  cancelledByName?: string;
};

type EmployeeOption = {
  employeeId: string;
  employeeName: string;
  employeeEmail?: string;
  lineManagerId?: string;
  lineManagerName?: string;
  shiftCode?: string;
  area?: string;
  scheduleAssignment?: string;
  sourceRosterType?: string;
  sourceDate?: string;
  sourceShift?: ShiftKey;
  sourceLabel?: string;
  warning?: string;
};

const EVENT_TYPES = [
  { key: 'sick_leave', label: 'Sick Leave', icon: 'medkit-outline' },
  { key: 'emergency_leave', label: 'Emergency Leave', icon: 'alert-circle-outline' },
  { key: 'annual_leave', label: 'Annual Leave', icon: 'calendar-outline' },
  { key: 'death_leave', label: 'Death Leave', icon: 'ribbon-outline' },
  { key: 'accompany_leave', label: 'Accompany Leave', icon: 'people-outline' },
  { key: 'absence', label: 'Absence', icon: 'person-remove-outline' },
  { key: 'code_change', label: 'Code Change', icon: 'swap-horizontal-outline' },
  { key: 'early_leave', label: 'Early Leave', icon: 'exit-outline' },
  { key: 'late_coming', label: 'Late Coming', icon: 'time-outline' },
  { key: 'overtime', label: 'Overtime', icon: 'add-circle-outline' },
  { key: 'time_owing', label: 'Time Owing', icon: 'hourglass-outline' },
] as const;

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'pending_review', label: 'Pending Review' },
  { key: 'approved', label: 'Approved' },
  { key: 'line_manager', label: 'Line Manager' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'cancelled', label: 'Cancelled' },
] as const;

const ACTIVE_OPERATION_STATUSES: EventStatus[] = ['pending_operation_review'];
const ACTIVE_EVENT_IMPACT_STATUSES = new Set([
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
]);
const LEAVE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'accompany_leave', 'death_leave']);
const APPROVED_EVENT_STATUSES = new Set([
  'approved_schedule_pending_update',
  'line_manager_approved',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
]);
const LINE_MANAGER_EVENT_STATUSES = new Set([
  'pending_line_manager_approval',
  'line_manager_approved',
  'line_manager_rejected',
  'schedule_updated_pending_line_manager_followup',
]);
const REJECTED_EVENT_STATUSES = new Set(['rejected_schedule_pending_update', 'rejected_by_operation', 'line_manager_rejected']);
const CANCELLED_EVENT_STATUSES = new Set(['cancelled', 'canceled']);
const SINGLE_SHIFT_TYPES = new Set(['absence', 'early_leave', 'late_coming', 'code_change']);
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);
const AREA_OPTIONS: { key: AreaKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'cc', label: 'CC' },
  { key: 'gc', label: 'GC' },
  { key: 'ambulatory', label: 'AMB' },
  { key: 'er', label: 'ER' },
  { key: 'admin', label: 'Admin' },
  { key: 'education', label: 'Education' },
  { key: 'other', label: 'Other' },
];

const DATE_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };

function cleanStatus(value: any) {
  return String(value || '').trim().toLowerCase();
}

function isOwnerOrOperation(role: string) {
  return role === 'owner' || role === 'operation';
}

function isLeaveEvent(item: ShiftEvent) {
  return LEAVE_EVENT_TYPES.has(String(item.eventType || '').trim().toLowerCase());
}

function isAbsenceEvent(item: ShiftEvent) {
  return String(item.eventType || '').trim().toLowerCase() === 'absence';
}

function isCancelledEvent(item: ShiftEvent) {
  return CANCELLED_EVENT_STATUSES.has(cleanStatus(item.status));
}

function canOperationReviewEvent(item: ShiftEvent | null, role: string) {
  if (!item || !isOwnerOrOperation(role)) return false;
  if (isAbsenceEvent(item)) return false;
  return cleanStatus(item.status) === 'pending_operation_review';
}

function canLineManagerReviewEvent(item: ShiftEvent | null, role: string) {
  if (!item || role !== 'line_manager') return false;
  const status = cleanStatus(item.status);
  return (isLeaveEvent(item) && status === 'pending_line_manager_approval') || (isAbsenceEvent(item) && status === 'pending_operation_review');
}

function canCancelEvent(item: ShiftEvent | null, role: string) {
  return !!item && isOwnerOrOperation(role) && !isCancelledEvent(item);
}

function nextApproveStatus(item: ShiftEvent, role: string): EventStatus {
  if (role === 'line_manager') {
    return isAbsenceEvent(item) ? 'approved_schedule_pending_update' : 'line_manager_approved';
  }
  return isLeaveEvent(item) ? 'pending_line_manager_approval' : 'approved_schedule_pending_update';
}

function nextRejectStatus(role: string): EventStatus {
  return role === 'line_manager' ? 'line_manager_rejected' : 'rejected_schedule_pending_update';
}

function statusMatchesFilter(item: ShiftEvent, filter: string, viewMode: string, role: string) {
  const status = cleanStatus(item.status);
  const filterKey = filter || 'all';

  if (filterKey === 'all') {
    if (viewMode === 'inbox' && isOwnerOrOperation(role)) return status === 'pending_operation_review';
    if (viewMode === 'inbox' && role === 'line_manager') return canLineManagerReviewEvent(item, role);
    return true;
  }
  if (filterKey === 'active') return ACTIVE_EVENT_IMPACT_STATUSES.has(status);
  if (filterKey === 'pending_review') return status === 'pending_operation_review';
  if (filterKey === 'approved') return APPROVED_EVENT_STATUSES.has(status);
  if (filterKey === 'line_manager') return LINE_MANAGER_EVENT_STATUSES.has(status) || canLineManagerReviewEvent(item, 'line_manager');
  if (filterKey === 'rejected') return REJECTED_EVENT_STATUSES.has(status);
  if (filterKey === 'cancelled') return CANCELLED_EVENT_STATUSES.has(status);
  return status === filterKey;
}

export default function EventsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const demo = isDemoUser(user);
  const canOpenEvents = demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canCreateEvent = demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canReviewByRole = !demo && ['owner', 'operation', 'line_manager'].includes(currentRole);
  const defaultView = ['owner', 'operation', 'line_manager'].includes(currentRole) ? 'inbox' : 'created';
  const eventPrefill = route?.params?.eventPrefill || null;
  const openedPrefillKey = useRef('');

  const [events, setEvents] = useState<ShiftEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>(defaultView === 'inbox' ? (currentRole === 'line_manager' ? 'line_manager' : 'pending_review') : 'all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [viewMode, setViewMode] = useState(defaultView);
  const [newVisible, setNewVisible] = useState(false);
  const [newEventSessionKey, setNewEventSessionKey] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<ShiftEvent | null>(null);

  const selectedDateIso = toIsoDate(date);
  const currentShiftLabel = getCurrentShiftLabel();

  useEffect(() => {
    loadEvents(false);
  }, [selectedDateIso, statusFilter, typeFilter, viewMode, currentRole, user?.employeeId]);

  useEffect(() => {
    if (!canCreateEvent || !eventPrefill) return;
    const key = makeEventPrefillKey(eventPrefill);
    if (openedPrefillKey.current === key) return;
    openedPrefillKey.current = key;
    setNewEventSessionKey((value) => value + 1);
    setNewVisible(true);
  }, [canCreateEvent, eventPrefill]);

  useEffect(() => {
    if (!eventPrefill) openedPrefillKey.current = '';
  }, [eventPrefill]);

  function openNewEventModal() {
    openedPrefillKey.current = '';
    if (route?.params?.eventPrefill) {
      navigation?.setParams?.({ eventPrefill: undefined });
    }
    setNewEventSessionKey((value) => value + 1);
    setNewVisible(true);
  }

  function closeNewEventModal() {
    setNewVisible(false);
    if (route?.params?.eventPrefill) {
      navigation?.setParams?.({ eventPrefill: undefined });
    }
  }

  async function loadEvents(asRefresh = false) {
    if (!canOpenEvents) {
      setEvents([]);
      setLoading(false);
      return;
    }
    if (demo) {
      setEvents(makeDemoEvents(selectedDateIso));
      setLoading(false);
      return;
    }

    try {
      if (asRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const rows = await loadScopedEvents({
        user,
        role: currentRole,
        selectedDate: selectedDateIso,
        statusFilter,
        typeFilter,
        viewMode,
      });
      setEvents(rows);
    } catch (err: any) {
      console.log('Events load error:', err);
      setError('Could not load events.');
      setEvents([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function updateEventStatus(item: ShiftEvent, nextStatus: EventStatus) {
    if (demo) {
      Alert.alert('Demo mode', 'This is sample data. Sign in with your account to take action.');
      return;
    }

    const isCancel = nextStatus === 'cancelled';
    const allowed =
      (isCancel && canCancelEvent(item, currentRole)) ||
      (nextStatus === 'pending_line_manager_approval' && canOperationReviewEvent(item, currentRole)) ||
      (nextStatus === 'approved_schedule_pending_update' && (canOperationReviewEvent(item, currentRole) || (currentRole === 'line_manager' && isAbsenceEvent(item)))) ||
      (nextStatus === 'rejected_schedule_pending_update' && canOperationReviewEvent(item, currentRole)) ||
      (nextStatus === 'line_manager_approved' && canLineManagerReviewEvent(item, currentRole)) ||
      (nextStatus === 'line_manager_rejected' && canLineManagerReviewEvent(item, currentRole));

    if (!allowed) {
      Alert.alert('Not allowed', 'You do not have permission to update this event.');
      return;
    }

    try {
      const now = Timestamp.now();
      const statusMeta: any = {
        status: nextStatus,
        updatedAt: now,
        updatedBy: user?.employeeId || '',
        updatedByName: user?.fullName || user?.employeeName || '',
      };
      if (nextStatus === 'approved_schedule_pending_update' || nextStatus === 'pending_line_manager_approval') {
        statusMeta.approvedAt = now;
        statusMeta.approvedBy = user?.employeeId || '';
        statusMeta.approvedByName = user?.fullName || user?.employeeName || '';
      }
      if (nextStatus === 'rejected_schedule_pending_update') {
        statusMeta.rejectedAt = now;
        statusMeta.rejectedBy = user?.employeeId || '';
        statusMeta.rejectedByName = user?.fullName || user?.employeeName || '';
      }
      if (nextStatus === 'line_manager_approved') {
        statusMeta.lineManagerApprovedAt = now;
        statusMeta.lineManagerApprovedBy = user?.employeeId || '';
        statusMeta.lineManagerApprovedByName = user?.fullName || user?.employeeName || '';
      }
      if (nextStatus === 'line_manager_rejected') {
        statusMeta.lineManagerRejectedAt = now;
        statusMeta.lineManagerRejectedBy = user?.employeeId || '';
        statusMeta.lineManagerRejectedByName = user?.fullName || user?.employeeName || '';
        statusMeta.rejectedAt = now;
        statusMeta.rejectedBy = user?.employeeId || '';
        statusMeta.rejectedByName = user?.fullName || user?.employeeName || '';
      }
      if (nextStatus === 'cancelled') {
        statusMeta.cancelledAt = now;
        statusMeta.cancelledBy = user?.employeeId || '';
        statusMeta.cancelledByName = user?.fullName || user?.employeeName || '';
      }
      await updateDoc(doc(db, 'shiftEvents', item.id), statusMeta);
      setEvents((prev) => prev.map((row) => (row.id === item.id ? { ...row, ...statusMeta } : row)));
      setSelectedEvent((prev) => (prev?.id === item.id ? { ...prev, ...statusMeta } : prev));
    } catch (err) {
      console.log('Event status update error:', err);
      Alert.alert('Update failed', 'Could not update this event.');
    }
  }

  const filteredEvents = useMemo(() => events, [events]);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadEvents(true)} />}
      >
        <AppHeader
          title="Shift Events"
          subtitle={canOpenEvents ? landingSubtitle(currentRole, viewMode) : 'Not available for this role'}
          user={user}
          navigation={navigation}
          backFallback={APP_HOME_FALLBACK}
          showBack={route?.name === 'Events'}
        />

        {!canOpenEvents ? (
          <EmptyBox title="Not available" subtitle="Events are available for supervisors, line managers, Operation, and Owner." />
        ) : (
          <>
            <PremiumCard>
              <View style={s.filterHead}>
                <TouchableOpacity style={s.dateButton} onPress={() => setShowDatePicker(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                  <Ionicons name="calendar-outline" size={18} color={colors.coral} />
                  <Text style={s.dateButtonText}>{formatHumanDate(selectedDateIso, DATE_FORMAT)}</Text>
                </TouchableOpacity>
                {canCreateEvent && (
                  <TouchableOpacity style={s.newButton} onPress={openNewEventModal} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={s.newButtonText}>New Event</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={s.operationalLabel}>
                <View style={s.operationalItem}>
                  <Text style={s.operationalKey}>Schedule Date</Text>
                  <Text style={s.operationalValue}>{formatHumanDate(selectedDateIso, DATE_FORMAT)}</Text>
                </View>
                <View style={s.operationalDivider} />
                <View style={s.operationalItem}>
                  <Text style={s.operationalKey}>Current Shift</Text>
                  <Text style={s.operationalValue}>{currentShiftLabel}</Text>
                </View>
              </View>

              {showDatePicker && (
                <>
                  <DateTimePicker
                    value={date}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    onChange={(_, picked) => {
                      if (Platform.OS !== 'ios') setShowDatePicker(false);
                      if (picked) setDate(picked);
                    }}
                  />
                  {Platform.OS === 'ios' && (
                    <TouchableOpacity style={s.doneButton} onPress={() => setShowDatePicker(false)} hitSlop={HIT_SLOP_10}>
                      <Text style={s.doneButtonText}>Done</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                {viewModesForRole(currentRole).map((item) => (
                  <FilterChip key={item.key} label={item.label} active={viewMode === item.key} onPress={() => setViewMode(item.key)} />
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                {STATUS_FILTERS.map((item) => (
                  <FilterChip key={item.key} label={item.label} active={statusFilter === item.key} onPress={() => setStatusFilter(item.key)} />
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                <FilterChip label="All Types" active={typeFilter === 'all'} onPress={() => setTypeFilter('all')} />
                {EVENT_TYPES.map((item) => (
                  <FilterChip key={item.key} label={item.label} active={typeFilter === item.key} onPress={() => setTypeFilter(item.key)} />
                ))}
              </ScrollView>
            </PremiumCard>

            {loading ? (
              <PremiumCard style={{ alignItems: 'center' }}>
                <ActivityIndicator color={colors.coral} />
              </PremiumCard>
            ) : error ? (
              <EmptyBox title="Load failed" subtitle={error} />
            ) : filteredEvents.length === 0 ? (
              <EmptyBox title="No events" subtitle="Events for the selected date and filters will appear here." />
            ) : (
              filteredEvents.map((item) => (
                <EventCard key={item.id} item={item} onPress={() => setSelectedEvent(item)} />
              ))
            )}
          </>
        )}
      </ScrollView>

      <NewEventModal
        visible={newVisible}
        user={user}
        demo={demo}
        prefill={eventPrefill}
        sessionKey={newEventSessionKey}
        onClose={closeNewEventModal}
        onSaved={() => {
          closeNewEventModal();
          loadEvents(true);
        }}
      />

      <EventDetailsModal
        visible={!!selectedEvent}
        item={selectedEvent}
        canReview={canReviewByRole && (canOperationReviewEvent(selectedEvent, currentRole) || canLineManagerReviewEvent(selectedEvent, currentRole))}
        canCancel={canCancelEvent(selectedEvent, currentRole)}
        onClose={() => setSelectedEvent(null)}
        onApprove={(item) => updateEventStatus(item, nextApproveStatus(item, currentRole))}
        onReject={(item) => updateEventStatus(item, nextRejectStatus(currentRole))}
        onCancel={(item) => updateEventStatus(item, 'cancelled')}
        reviewMode={currentRole === 'line_manager' ? 'line_manager' : 'operation'}
      />
    </SafeAreaView>
  );
}

function NewEventModal({ visible, user, demo, prefill, sessionKey, onClose, onSaved }: any) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [eventType, setEventType] = useState('sick_leave');
  const [startDate, setStartDate] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [durationDays, setDurationDays] = useState('1');
  const [shift, setShift] = useState<ShiftKey>('day');
  const [area, setArea] = useState<AreaKey>('all');
  const [suggestions, setSuggestions] = useState<EmployeeOption[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeOption | null>(null);
  const [employeeLookup, setEmployeeLookup] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWarning, setLookupWarning] = useState('');
  const [showEmployeeSearch, setShowEmployeeSearch] = useState(true);
  const [originalShiftCode, setOriginalShiftCode] = useState('');
  const [newShiftCode, setNewShiftCode] = useState('');
  const [code, setCode] = useState('');
  const [hours, setHours] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const appliedPrefillKey = useRef('');
  const initialStartIsoRef = useRef(toIsoDate(new Date()));
  const closeConfirmationOpen = useRef(false);

  const selectedType = EVENT_TYPES.find((item) => item.key === eventType) || EVENT_TYPES[0];
  const startIso = toIsoDate(startDate);
  const daysNumber = Math.max(1, Number(durationDays) || 1);
  const endIso = toIsoDate(addDays(startDate, daysNumber - 1));
  const isSupportEvent = SUPPORT_EVENT_TYPES.has(eventType);
  const affectedDates = makeDateRangeKeys(startDate, daysNumber);
  const showShift = true;

  useEffect(() => {
    if (!visible) {
      appliedPrefillKey.current = '';
      return;
    }
    resetForm();
    appliedPrefillKey.current = '';
  }, [visible, sessionKey]);

  useEffect(() => {
    if (!visible || !prefill) return;
    const key = makeEventPrefillKey(prefill);
    if (!key || appliedPrefillKey.current === key) return;
    appliedPrefillKey.current = key;

    const prefillDate = parseIsoDate(String(prefill.date || ''));
    const prefillShift = normalizeShiftKey(prefill.shift);
    const prefillArea = normalizeEventAreaKey(prefill.area);
    const prefillEmployeeId = String(prefill.employeeId || '').trim();
    const prefillEmployeeName = String(prefill.employeeName || prefillEmployeeId || 'Employee').trim();
    const prefillCode = String(prefill.code || '').trim();

    setStep(0);
    setStartDate(prefillDate);
    setDurationDays('1');
    setShift(prefillShift);
    setArea(prefillArea);
    setSelectedEmployee({
      employeeId: prefillEmployeeId,
      employeeName: prefillEmployeeName,
      shiftCode: prefillCode,
      area: prefillArea,
      sourceDate: toIsoDate(prefillDate),
      sourceShift: prefillShift,
      sourceLabel: 'Dashboard',
      scheduleAssignment: String(prefill.scheduleAssignment || prefillCode || '').trim(),
    });
    setEmployeeLookup('');
    setShowEmployeeSearch(false);
    setOriginalShiftCode(prefillCode);
    setLookupWarning('');
  }, [visible, prefill, sessionKey]);

  useEffect(() => {
    if (eventType === 'death_leave') setDurationDays('5');
    if (eventType !== 'code_change') setNewShiftCode('');
    if (!SUPPORT_EVENT_TYPES.has(eventType)) {
      setCode('');
      setHours('');
    }
  }, [eventType]);

  useEffect(() => {
    if (!visible || demo) return;
    loadSuggestions();
  }, [visible, eventType, startIso, shift, area, daysNumber]);

  async function loadSuggestions() {
    try {
      setLoadingSuggestions(true);
      setLookupWarning('');
      if (SUPPORT_EVENT_TYPES.has(eventType)) {
        setSuggestions([]);
        return;
      }
      const options = await loadScopedEmployeeSuggestions({
        eventType,
        startDate: startIso,
        shift,
        area,
      });
      setSuggestions(options);
    } catch (err) {
      console.log('Event suggestions load error:', err);
      setSuggestions([]);
    } finally {
      setLoadingSuggestions(false);
    }
  }

  async function lookupEmployee() {
    const key = normalizeEmployeeId(employeeLookup);
    if (!key) {
      Alert.alert('Employee ID required', 'Enter an Employee ID first.');
      return;
    }
    try {
      setLookupLoading(true);
      setLookupWarning('');
      const found = await findEmployeeById(key);
      if (!found) {
        setLookupWarning('No matching employee was found.');
        return;
      }
      const alreadySuggested = suggestions.some((item) => normalizeEmployeeId(item.employeeId) === normalizeEmployeeId(found.employeeId));
      const foundArea = normalizeEventAreaKey(found.area);
      setSelectedEmployee({
        ...found,
        area: foundArea,
        warning: alreadySuggested ? '' : 'Not in the selected shift list. Review before saving.',
      });
      setShowEmployeeSearch(false);
      if (foundArea !== 'all') setArea(foundArea);
    } catch (err) {
      console.log('Event employee lookup error:', err);
      setLookupWarning('Could not check this employee.');
    } finally {
      setLookupLoading(false);
    }
  }

  async function saveEvent() {
    if (demo) {
      Alert.alert('Demo mode', 'This is sample data. Sign in with your account to create events.');
      return;
    }
    if (!selectedEmployee?.employeeId) {
      Alert.alert('Employee required', 'Choose an employee before saving.');
      return;
    }
    if (!reason.trim() && ['absence', 'code_change', 'early_leave', 'late_coming', 'overtime', 'time_owing'].includes(eventType)) {
      Alert.alert('Reason required', 'Add a short reason before saving.');
      return;
    }
    if (isSupportEvent && (!hours.trim() || !area || !code.trim())) {
      Alert.alert('Support details', 'Code, hours, and area are required.');
      return;
    }

    try {
      setSaving(true);
      const now = Timestamp.now();
      const closure = closureForEventType(eventType);
      const employeeName = selectedEmployee.employeeName || selectedEmployee.employeeId;
      const eventArea = area === 'all' ? normalizeEventAreaKey(selectedEmployee?.area || 'other') : area;
      const payload = {
        employeeId: selectedEmployee.employeeId,
        employeeIdNormalized: normalizeEmployeeId(selectedEmployee.employeeId),
        employeeName,
        employeeEmail: selectedEmployee.employeeEmail || '',
        lineManagerId: selectedEmployee.lineManagerId || '',
        lineManagerName: selectedEmployee.lineManagerName || '',
        eventType,
        eventTypeLabel: selectedType.label,
        status: 'pending_operation_review',
        startDate: startIso,
        endDate: endIso,
        affectedDates,
        durationDays: daysNumber,
        shift,
        area: eventArea,
        originalShiftCode: originalShiftCode.trim() || selectedEmployee.shiftCode || '',
        newShiftCode: newShiftCode.trim(),
        code: code.trim(),
        hours: Number(hours) || 0,
        reason: reason.trim(),
        notes: notes.trim(),
        affectsCoverage: eventType !== 'early_leave' && eventType !== 'late_coming',
        requiresOperationApproval: true,
        requiresHrEntry: closure.requiresHrEntry,
        hrEntryStatus: closure.requiresHrEntry ? 'pending' : 'not_required',
        closurePath: closure.closurePath,
        source: 'app',
        scheduleImpactStatus: 'active',
        followUpStatus: 'not_started',
        createdAt: now,
        createdBy: user?.employeeId || '',
        createdByName: user?.fullName || user?.employeeName || '',
        updatedAt: now,
        updatedBy: user?.employeeId || '',
        updatedByName: user?.fullName || user?.employeeName || '',
      };
      await addDoc(collection(db, 'shiftEvents'), payload);
      resetForm();
      onSaved?.();
    } catch (err) {
      console.log('Shift event save error:', err);
      Alert.alert('Save failed', 'Could not save this event.');
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    const initialStart = new Date();
    initialStartIsoRef.current = toIsoDate(initialStart);
    setStep(0);
    setEventType('sick_leave');
    setStartDate(initialStart);
    setDurationDays('1');
    setShift('day');
    setArea('all');
    setSuggestions([]);
    setSelectedEmployee(null);
    setEmployeeLookup('');
    setLookupWarning('');
    setShowEmployeeSearch(true);
    setOriginalShiftCode('');
    setNewShiftCode('');
    setCode('');
    setHours('');
    setReason('');
    setNotes('');
  }

  function closeWithoutSaving() {
    closeConfirmationOpen.current = false;
    resetForm();
    appliedPrefillKey.current = '';
    onClose?.();
  }

  const steps = ['Type', 'Date', 'Employee', 'Details', 'Review'];
  const isDirty = step > 0
    || eventType !== 'sick_leave'
    || startIso !== initialStartIsoRef.current
    || durationDays !== '1'
    || shift !== 'day'
    || area !== 'all'
    || !!selectedEmployee
    || !!employeeLookup.trim()
    || !!newShiftCode.trim()
    || !!code.trim()
    || !!hours.trim()
    || !!reason.trim()
    || !!notes.trim();

  function handleClose() {
    if (saving || closeConfirmationOpen.current) return;
    if (!isDirty) {
      closeWithoutSaving();
      return;
    }
    closeConfirmationOpen.current = true;
    Alert.alert('Discard event?', 'The event details you entered will be lost.', [
      { text: 'Keep editing', style: 'cancel', onPress: () => { closeConfirmationOpen.current = false; } },
      { text: 'Discard', style: 'destructive', onPress: closeWithoutSaving },
    ], {
      cancelable: true,
      onDismiss: () => { closeConfirmationOpen.current = false; },
    });
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView style={s.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.sheet, { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(18, insets.bottom + 12) }]}>
          <View style={s.sheetHeader}>
            <View>
              <Text style={s.sheetTitle}>New Shift Event</Text>
              <Text style={s.sheetSub}>Create a shift event</Text>
            </View>
            <TouchableOpacity style={s.closeButton} onPress={handleClose} activeOpacity={0.86} hitSlop={HIT_SLOP_10} accessibilityRole="button" accessibilityLabel="Close event form">
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={s.stepRow}>
            {steps.map((label, index) => (
              <TouchableOpacity key={label} style={[s.stepDot, step === index && s.stepDotActive]} onPress={() => setStep(index)} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
                <Text style={[s.stepText, step === index && s.stepTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: Math.max(18, insets.bottom + 12) }}>
            {step === 0 && (
              <View style={s.optionGrid}>
                {EVENT_TYPES.map((item) => (
                  <TouchableOpacity key={item.key} style={[s.typeTile, eventType === item.key && s.typeTileActive]} onPress={() => setEventType(item.key)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                    <Ionicons name={item.icon as any} size={22} color={eventType === item.key ? colors.coral : colors.mutedText} />
                    <Text style={s.typeTileText}>{item.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {step === 1 && (
              <>
                <TouchableOpacity style={s.dateWideButton} onPress={() => setShowStartPicker(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                  <Ionicons name="calendar-outline" size={20} color={colors.coral} />
                  <View>
                    <Text style={s.fieldMiniLabel}>Start date</Text>
                    <Text style={s.dateWideText}>{formatHumanDate(startIso, DATE_FORMAT)}</Text>
                  </View>
                </TouchableOpacity>
                {showStartPicker && (
                  <>
                    <DateTimePicker
                      value={startDate}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'inline' : 'default'}
                      onChange={(_, picked) => {
                        if (Platform.OS !== 'ios') setShowStartPicker(false);
                        if (picked) setStartDate(picked);
                      }}
                    />
                    {Platform.OS === 'ios' && <TouchableOpacity style={s.doneButton} onPress={() => setShowStartPicker(false)} hitSlop={HIT_SLOP_10}><Text style={s.doneButtonText}>Done</Text></TouchableOpacity>}
                  </>
                )}

                <Text style={s.inputLabel}>Duration days</Text>
                <TextInput
                  style={s.input}
                  value={durationDays}
                  keyboardType="number-pad"
                  onChangeText={setDurationDays}
                  placeholder="1"
                  placeholderTextColor={colors.mutedText}
                />
                {showShift && (
                  <>
                    <Text style={s.inputLabel}>Shift</Text>
                    <View style={s.segment}>
                      <SegmentButton label="Day" active={shift === 'day'} onPress={() => setShift('day')} />
                      <SegmentButton label="Night" active={shift === 'night'} onPress={() => setShift('night')} />
                    </View>
                  </>
                )}
                <Text style={s.inputLabel}>Area</Text>
                <View style={s.areaGrid}>
                  {AREA_OPTIONS.map((item) => <SegmentButton key={item.key} label={item.label} active={area === item.key} onPress={() => setArea(item.key)} />)}
                </View>
              </>
            )}

            {step === 2 && (
              <>
                {!!selectedEmployee && !showEmployeeSearch && (
                  <PremiumCard style={s.selectedEmployeeCard}>
                    <Text style={s.fieldMiniLabel}>Selected employee</Text>
                    <Text style={s.selectedEmployeeName}>{selectedEmployee.employeeName}</Text>
                    <Text style={s.selectedEmployeeMeta}>
                      {selectedEmployee.employeeId} · {originalShiftCode || selectedEmployee.shiftCode || 'No duty code'} · {formatArea(area === 'all' ? selectedEmployee.area : area)} {capitalize(shift)}
                    </Text>
                    {!!selectedEmployee.warning && <Text style={s.warningText}>{selectedEmployee.warning}</Text>}
                    <TouchableOpacity
                      style={[s.secondaryButton, s.changeEmployeeButton]}
                      onPress={() => setShowEmployeeSearch(true)}
                      activeOpacity={0.88}
                      hitSlop={HIT_SLOP_8}
                    >
                      <Text style={s.secondaryButtonText}>Change employee</Text>
                    </TouchableOpacity>
                  </PremiumCard>
                )}

                {showEmployeeSearch && (
                  <>
                    <PremiumCard style={s.lookupCard}>
                      <Text style={s.cardMiniTitle}>Find employee</Text>
                      <TextInput
                        style={s.input}
                        value={employeeLookup}
                        onChangeText={setEmployeeLookup}
                        placeholder="Employee ID"
                        placeholderTextColor={colors.mutedText}
                        keyboardType="default"
                      />
                      <TouchableOpacity style={s.secondaryButton} onPress={lookupEmployee} disabled={lookupLoading} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        {lookupLoading ? <ActivityIndicator color={colors.navy} /> : <Text style={s.secondaryButtonText}>Find Employee</Text>}
                      </TouchableOpacity>
                      {!!lookupWarning && <Text style={s.warningText}>{lookupWarning}</Text>}
                    </PremiumCard>

                    <View style={s.suggestionHead}>
                      <Text style={s.cardMiniTitle}>Suggested employees</Text>
                      {loadingSuggestions && <ActivityIndicator color={colors.coral} size="small" />}
                    </View>
                    {suggestions.length === 0 && !loadingSuggestions ? (
                      <EmptyBox title="No suggestions" subtitle={isSupportEvent ? 'Use employee search for this event.' : 'Try another date, shift, or area.'} />
                    ) : (
                      suggestions.map((item) => (
                        <EmployeeOptionRow
                          key={`${item.employeeId}-${item.sourceDate}-${item.sourceShift}-${item.shiftCode}`}
                          item={item}
                          active={selectedEmployee?.employeeId === item.employeeId}
                          onPress={() => {
                            setSelectedEmployee(item);
                            const itemArea = normalizeEventAreaKey(item.area);
                            if (itemArea !== 'all') setArea(itemArea);
                            setOriginalShiftCode(item.shiftCode || '');
                            setShowEmployeeSearch(false);
                          }}
                        />
                      ))
                    )}
                  </>
                )}
              </>
            )}

            {step === 3 && (
              <>
                <Text style={s.inputLabel}>Current shift</Text>
                <TextInput style={s.input} value={originalShiftCode} onChangeText={setOriginalShiftCode} placeholder={selectedEmployee?.shiftCode || 'Optional'} placeholderTextColor={colors.mutedText} />
                {eventType === 'code_change' && (
                  <>
                    <Text style={s.inputLabel}>New shift code</Text>
                    <TextInput style={s.input} value={newShiftCode} onChangeText={setNewShiftCode} placeholder="New code" placeholderTextColor={colors.mutedText} autoCapitalize="characters" />
                  </>
                )}
                {isSupportEvent && (
                  <>
                    <Text style={s.inputLabel}>{selectedType.label} code</Text>
                    <TextInput style={s.input} value={code} onChangeText={setCode} placeholder="Code" placeholderTextColor={colors.mutedText} autoCapitalize="characters" />
                    <Text style={s.inputLabel}>Hours</Text>
                    <TextInput style={s.input} value={hours} onChangeText={setHours} placeholder="0.00" placeholderTextColor={colors.mutedText} keyboardType="decimal-pad" />
                  </>
                )}
                <Text style={s.inputLabel}>Reason</Text>
                <TextInput style={[s.input, s.textArea]} value={reason} onChangeText={setReason} placeholder="Short reason" placeholderTextColor={colors.mutedText} multiline />
                <Text style={s.inputLabel}>Notes</Text>
                <TextInput style={[s.input, s.textArea]} value={notes} onChangeText={setNotes} placeholder="Optional notes" placeholderTextColor={colors.mutedText} multiline />
              </>
            )}

            {step === 4 && (
              <PremiumCard>
                <Text style={s.cardMiniTitle}>Review</Text>
                <FieldRow label="Type" value={selectedType.label} />
                <FieldRow label="Employee" value={selectedEmployee ? `${selectedEmployee.employeeName} (${selectedEmployee.employeeId})` : 'Not selected'} />
                <FieldRow label="Date" value={`${formatHumanDate(startIso)} - ${formatHumanDate(endIso)}`} />
                <FieldRow label="Shift" value={capitalize(shift)} />
                <FieldRow label="Area" value={formatArea(area === 'all' ? selectedEmployee?.area : area)} />
                <FieldRow label="Status after submit" value="Under Review" />
                <Text style={s.reviewNote}>This event will be reflected in the schedule after you submit it.</Text>
              </PremiumCard>
            )}
          </ScrollView>

          <View style={s.sheetActions}>
            <TouchableOpacity style={s.secondaryButton} onPress={() => setStep(Math.max(0, step - 1))} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
              <Text style={s.secondaryButtonText}>Back</Text>
            </TouchableOpacity>
            {step < 4 ? (
              <TouchableOpacity style={s.primaryButton} onPress={() => setStep(Math.min(4, step + 1))} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <Text style={s.primaryButtonText}>Next</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={s.primaryButton} onPress={saveEvent} disabled={saving} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryButtonText}>Submit Event</Text>}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function EventDetailsModal({ visible, item, canReview, canCancel, onClose, onApprove, onReject, onCancel, reviewMode }: any) {
  const insets = useSafeAreaInsets();
  if (!item) return null;
  const approveLabel = reviewMode === 'line_manager' ? 'LM Approve' : 'Approve';
  const rejectLabel = reviewMode === 'line_manager' ? 'LM Reject' : 'Reject';
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.modalOverlay}>
        <View style={[s.sheet, { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(18, insets.bottom + 12) }]}>
          <View style={s.sheetHeader}>
            <View>
              <Text style={s.sheetTitle}>{item.eventTypeLabel || 'Shift Event'}</Text>
              <Text style={s.sheetSub}>{item.employeeName}</Text>
            </View>
            <TouchableOpacity style={s.closeButton} onPress={onClose} activeOpacity={0.86} hitSlop={HIT_SLOP_10}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Math.max(18, insets.bottom + 12) }}>
            <PremiumCard>
              <View style={s.detailsHead}>
                <StatusBadge status={formatStatus(item.status)} />
              </View>
              <FieldRow label="Employee" value={`${item.employeeName} (${item.employeeId})`} />
              <FieldRow label="Date" value={`${formatHumanDate(item.startDate)} - ${formatHumanDate(item.endDate)}`} />
              <FieldRow label="Duration" value={`${item.durationDays || 1} day(s)`} />
              <FieldRow label="Shift" value={item.shift ? capitalize(item.shift) : 'Not required'} />
              <FieldRow label="Area" value={formatArea(item.area)} />
              <FieldRow label="Current shift" value={item.originalShiftCode || 'Not available'} />
              <FieldRow label="New code" value={item.newShiftCode || 'Not available'} />
              <FieldRow label="Hours" value={item.hours ? String(item.hours) : 'Not required'} />
              <FieldRow label="Reason" value={item.reason || 'Not available'} />
              <FieldRow label="Notes" value={item.notes || 'Not available'} />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardMiniTitle}>Timeline</Text>
              <FieldRow label="Created" value={`${formatDateTime(item.createdAt)}${item.createdByName ? ` by ${item.createdByName}` : ''}`} />
              {!!item.approvedAt && <FieldRow label="Approved" value={`${formatDateTime(item.approvedAt)}${item.approvedByName ? ` by ${item.approvedByName}` : ''}`} />}
              {!!item.rejectedAt && <FieldRow label="Rejected" value={`${formatDateTime(item.rejectedAt)}${item.rejectedByName ? ` by ${item.rejectedByName}` : ''}`} />}
              {!!item.cancelledAt && <FieldRow label="Cancelled" value={`${formatDateTime(item.cancelledAt)}${item.cancelledByName ? ` by ${item.cancelledByName}` : ''}`} />}
            </PremiumCard>
          </ScrollView>

          {canReview && (
            <View style={s.sheetActions}>
              <TouchableOpacity style={[s.secondaryButton, s.rejectButton]} onPress={() => onReject(item)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <Text style={s.rejectButtonText}>{rejectLabel}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.primaryButton} onPress={() => onApprove(item)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <Text style={s.primaryButtonText}>{approveLabel}</Text>
              </TouchableOpacity>
            </View>
          )}
          {canCancel && (
            <View style={s.sheetActions}>
              <TouchableOpacity style={[s.secondaryButton, s.rejectButton]} onPress={() => onCancel(item)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <Text style={s.rejectButtonText}>Cancel Event</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

function EventCard({ item, onPress }: { item: ShiftEvent; onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.88} onPress={onPress} hitSlop={HIT_SLOP_8}>
      <PremiumCard>
        <View style={s.eventHead}>
          <View style={s.eventIcon}>
            <Ionicons name={iconForEvent(item.eventType) as any} size={22} color={colors.coral} />
          </View>
          <View style={s.eventTextColumn}>
            <Text style={s.eventTitle} numberOfLines={2}>{item.eventTypeLabel || 'Shift Event'}</Text>
            <Text style={s.eventSub} numberOfLines={2}>{item.employeeName}</Text>
          </View>
          <View style={s.eventBadgeWrap}>
            <StatusBadge status={formatStatus(item.status)} />
          </View>
        </View>
        <View style={s.eventMeta}>
          <Text style={s.eventMetaText}>{formatHumanDate(item.startDate)}</Text>
          <Text style={s.eventMetaText}>{item.shift ? capitalize(item.shift) : 'No shift'}</Text>
          <Text style={s.eventMetaText}>{formatArea(item.area)}</Text>
        </View>
      </PremiumCard>
    </TouchableOpacity>
  );
}

function EmployeeOptionRow({ item, active, onPress }: { item: EmployeeOption; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.employeeRow, active && s.employeeRowActive]} onPress={onPress} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
      <View style={{ flex: 1 }}>
        <Text style={s.employeeName}>{item.employeeName}</Text>
        <Text style={s.employeeMeta}>{item.employeeId}  |  {item.shiftCode || 'No code'}  |  {item.sourceLabel || formatArea(item.area)}</Text>
        {!!item.warning && <Text style={s.warningText}>{item.warning}</Text>}
      </View>
      <Ionicons name={active ? 'checkmark-circle' : 'chevron-forward'} size={20} color={active ? colors.sage : colors.mutedText} />
    </TouchableOpacity>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function SegmentButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.segmentButton, active && s.segmentButtonActive]} onPress={onPress} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
      <Text style={[s.segmentButtonText, active && s.segmentButtonTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

async function loadScopedEvents({ user, role, selectedDate, statusFilter, typeFilter, viewMode }: any): Promise<ShiftEvent[]> {
  const constraints: any[] = [where('startDate', '==', selectedDate)];

  function withStatus(base: any[]) {
    if (viewMode === 'inbox' && ['owner', 'operation'].includes(role) && (!statusFilter || statusFilter === 'all' || statusFilter === 'pending_review')) {
      return [...base, where('status', 'in', ACTIVE_OPERATION_STATUSES)];
    }
    return base;
  }

  async function readWith(base: any[]) {
    const snap = await getDocs(query(collection(db, 'shiftEvents'), ...base, limit(80)));
    return snap.docs.map((d) => normalizeEvent(d.id, d.data()));
  }

  let rows: ShiftEvent[] = [];
  if (['owner', 'operation'].includes(role)) {
    rows = await readWith(withStatus(constraints));
  } else if (role === 'line_manager') {
    const allowedIds = await loadManagedEmployeeIds(user, true);
    const chunks = chunkIds(allowedIds, 30);
    const snaps = await Promise.all(
      chunks.map((ids) => getDocs(query(collection(db, 'shiftEvents'), where('employeeId', 'in', ids), where('startDate', '==', selectedDate), limit(50))))
    );
    rows = snaps.flatMap((snap) => snap.docs.map((d) => normalizeEvent(d.id, d.data())));
  } else if (role === 'supervisor') {
    const ownId = String(user?.employeeId || '').trim();
    rows = ownId ? await readWith(withStatus([...constraints, where('createdBy', '==', ownId)])) : [];
  }

  rows = rows.filter((item) => statusMatchesFilter(item, statusFilter, viewMode, role));
  if (typeFilter && typeFilter !== 'all') rows = rows.filter((item) => item.eventType === typeFilter);
  return dedupeEvents(rows).sort((a, b) => sortableTime(b.createdAt) - sortableTime(a.createdAt));
}

async function loadScopedEmployeeSuggestions({ eventType, startDate, shift, area }: { eventType: string; startDate: string; shift: ShiftKey; area: AreaKey }) {
  const targetSlots = [{ date: startDate, shift, sourceLabel: 'Selected shift' }];

  const rows: EmployeeOption[] = [];
  for (const slot of targetSlots) {
    const docs = await Promise.all(rosterTypesForArea(area).map((rosterType) => getCoverageDoc(slot.date, rosterType)));
    docs.forEach((coverage: any) => {
      const sourceRosterType = String(coverage?.rosterType || '').trim().toLowerCase();
      const staff = getCoverageStaffForSlot(coverage, slot.shift);
      staff.forEach((member: any) => {
        const shiftCode = String(member?.shiftCode || '').trim();
        if (isOrienteeCode(shiftCode)) return;
        if (!memberMatchesArea(member, area, sourceRosterType)) return;
        rows.push({
          employeeId: String(member.employeeId || member.employeeIdNormalized || '').trim(),
          employeeName: String(member.employeeName || 'Employee').trim(),
          employeeEmail: String(member.employeeEmail || '').trim(),
          lineManagerId: String(member.lineManagerId || '').trim(),
          lineManagerName: String(member.lineManagerName || '').trim(),
          shiftCode,
          area: resolveMemberArea(member, area, sourceRosterType),
          scheduleAssignment: String(member.scheduleAssignment || member.shiftLabel || member.assignmentLabel || shiftCode || '').trim(),
          sourceRosterType,
          sourceDate: slot.date,
          sourceShift: slot.shift,
          sourceLabel: slot.sourceLabel,
        });
      });
    });
  }
  return dedupeEmployees(rows).slice(0, 80);
}

async function getCoverageDoc(date: string, rosterType: string) {
  const snap = await getDoc(doc(db, 'rosterDailyCoverage', `${date}_${rosterType}`));
  return snap.exists() ? snap.data() : null;
}

async function findEmployeeById(employeeId: string): Promise<EmployeeOption | null> {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized) return null;

  const direct = await getDoc(doc(db, 'employees', normalized));
  if (direct.exists()) return employeeFromDoc(direct.id, direct.data());

  const snap = await getDocs(query(collection(db, 'employees'), where('employeeId', '==', employeeId), limit(1)));
  if (!snap.empty) return employeeFromDoc(snap.docs[0].id, snap.docs[0].data());

  const normalizedSnap = await getDocs(query(collection(db, 'employees'), where('employeeIdNormalized', '==', normalized), limit(1)));
  if (!normalizedSnap.empty) return employeeFromDoc(normalizedSnap.docs[0].id, normalizedSnap.docs[0].data());

  return null;
}

function employeeFromDoc(id: string, raw: any): EmployeeOption {
  return {
    employeeId: String(raw?.employeeId || id || '').trim(),
    employeeName: String(raw?.fullName || raw?.employeeName || raw?.employeeNameKey || id || '').trim(),
    employeeEmail: String(raw?.email || '').trim(),
    lineManagerId: String(raw?.lineManagerId || raw?.lineManagerEmployeeId || '').trim(),
    lineManagerName: String(raw?.lineManagerName || '').trim(),
  };
}

function normalizeEvent(id: string, raw: any): ShiftEvent {
  return {
    id,
    employeeId: String(raw?.employeeId || '').trim(),
    employeeName: String(raw?.employeeName || 'Employee').trim(),
    employeeEmail: String(raw?.employeeEmail || '').trim(),
    lineManagerId: String(raw?.lineManagerId || '').trim(),
    lineManagerName: String(raw?.lineManagerName || '').trim(),
    eventType: String(raw?.eventType || '').trim(),
    eventTypeLabel: String(raw?.eventTypeLabel || labelForEvent(raw?.eventType)).trim(),
    status: String(raw?.status || 'pending_operation_review') as EventStatus,
    startDate: String(raw?.startDate || '').trim(),
    endDate: String(raw?.endDate || raw?.startDate || '').trim(),
    durationDays: Number(raw?.durationDays) || 1,
    shift: raw?.shift,
    area: raw?.area,
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((item: any) => String(item || '').trim()).filter(Boolean) : [],
    reason: String(raw?.reason || '').trim(),
    notes: String(raw?.notes || '').trim(),
    affectsCoverage: raw?.affectsCoverage !== false,
    requiresOperationApproval: raw?.requiresOperationApproval !== false,
    requiresHrEntry: raw?.requiresHrEntry === true,
    hrEntryStatus: String(raw?.hrEntryStatus || '').trim(),
    closurePath: String(raw?.closurePath || '').trim(),
    source: String(raw?.source || 'app').trim(),
    createdAt: raw?.createdAt,
    createdBy: String(raw?.createdBy || '').trim(),
    createdByName: String(raw?.createdByName || '').trim(),
    updatedAt: raw?.updatedAt,
    approvedAt: raw?.approvedAt,
    approvedByName: raw?.approvedByName,
    rejectedAt: raw?.rejectedAt,
    rejectedByName: raw?.rejectedByName,
    cancelledAt: raw?.cancelledAt,
    cancelledByName: raw?.cancelledByName,
  };
}

function closureForEventType(eventType: string) {
  if (LEAVE_EVENT_TYPES.has(eventType) || eventType === 'absence') {
    return { requiresHrEntry: true, closurePath: 'line_manager_rms_mawared_followup' };
  }
  if (eventType === 'code_change') return { requiresHrEntry: false, closurePath: 'operation_closure' };
  if (eventType === 'early_leave' || eventType === 'late_coming') return { requiresHrEntry: false, closurePath: 'line_manager_closure' };
  if (eventType === 'overtime' || eventType === 'time_owing') return { requiresHrEntry: false, closurePath: 'operation_closed_or_completed_after_schedule_update' };
  return { requiresHrEntry: false, closurePath: 'operation_closure' };
}

const COVERAGE_ROSTER_TYPES = ['admin', 'cc', 'gc', 'ambulatory', 'er', 'education'];
const KNOWN_EVENT_AREAS = ['cc', 'gc', 'er', 'ambulatory', 'admin', 'education', 'other'];

function rosterTypesForArea(area: AreaKey) {
  if (area === 'all') return COVERAGE_ROSTER_TYPES;
  if (area === 'cc') return ['cc'];
  if (area === 'gc') return ['gc'];
  if (area === 'ambulatory') return ['ambulatory'];
  if (area === 'education') return ['education'];
  if (area === 'admin') return ['admin'];
  if (area === 'er') return ['er', 'cc'];
  return [];
}

function getCoverageStaffForSlot(coverage: any, shift: ShiftKey) {
  if (!coverage) return [];
  const primary = shift === 'night' ? coverage?.onDutyStaffNight || [] : coverage?.onDutyStaffDay || [];
  const support = Array.isArray(coverage?.coverageStaff) ? coverage.coverageStaff.filter((member: any) => memberMatchesShift(member, shift)) : [];
  const seen = new Set<string>();
  return [...primary, ...support].filter((member: any) => {
    const key = [
      normalizeEmployeeId(member?.employeeId || member?.employeeIdNormalized),
      String(member?.employeeName || '').trim().toLowerCase(),
      String(member?.shiftCode || '').trim().toUpperCase(),
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function memberMatchesShift(member: any, shift: ShiftKey) {
  const explicit = String(member?.shift || member?.sourceShift || member?.shiftType || '').trim().toLowerCase();
  if (explicit === 'day' || explicit === 'night') return explicit === shift;
  const result = classifyScheduleCode(member?.shiftCode || member?.code, { rosterType: member?.sourceRosterType || member?.rosterType });
  if (result.shift) return result.shift === shift;
  return shift === 'day';
}

function memberMatchesArea(member: any, area: AreaKey, sourceRosterType = '') {
  if (area === 'all') return true;
  const resolved = resolveMemberArea(member, 'other', sourceRosterType);
  return resolved === area;
}

function resolveMemberArea(member: any, fallback: AreaKey, sourceRosterType = '') {
  const source = normalizeAreaSignal(
    sourceRosterType ||
    member?.sourceRosterType ||
    member?.rosterType ||
    member?.coverageType ||
    member?.scheduleGroup ||
    member?.scheduleArea,
  );
  if (source && KNOWN_EVENT_AREAS.includes(source)) return source;

  const explicit = normalizeAreaSignal(
    member?.normalizedArea ||
    member?.area ||
    member?.coverageArea ||
    member?.unit ||
    member?.unitName ||
    member?.department ||
    member?.category ||
    member?.categoryLabel ||
    member?.group ||
    member?.groupLabel ||
    member?.areaLabel,
  );
  const inferred = inferMemberAreaFromCode(member?.shiftCode || member?.code);
  if (explicit && KNOWN_EVENT_AREAS.includes(explicit)) return explicit;
  if (inferred && KNOWN_EVENT_AREAS.includes(inferred)) return inferred;
  return normalizeEventAreaKey(fallback);
}

function normalizeAreaSignal(value: any) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  if (text === 'critical_care' || text === 'critical care' || text === 'cc') return 'cc';
  if (text === 'general_care' || text === 'general care' || text === 'gc') return 'gc';
  if (text === 'ambulatory' || text === 'amb' || text === 'clinic' || text === 'clinics' || text === 'pft' || text === 'pr' || text === 'bronch' || text === 'bronchoscopy') return 'ambulatory';
  if (text === 'er' || text === 'emergency' || text === 'emergency room') return 'er';
  if (text === 'admin' || text === 'administration' || text === 'admin-on call' || text === 'admin on call') return 'admin';
  if (text === 'education' || text === 'educator' || text === 'educator9d' || text === '9d') return 'education';
  return text;
}

function inferMemberAreaFromCode(value: any) {
  const result = classifyScheduleCode(value);
  if (['cc', 'gc', 'er', 'ambulatory', 'education'].includes(String(result.area || ''))) return result.area || '';
  if (result.category === 'admin_day' || result.classification === 'short_day') return 'admin';
  return '';
}

function normalizeEventAreaKey(value: any): AreaKey {
  const normalized = normalizeAreaSignal(value);
  if (KNOWN_EVENT_AREAS.includes(normalized)) return normalized as AreaKey;
  if (String(value || '').trim().toLowerCase() === 'all') return 'all';
  return 'other';
}

function normalizeShiftKey(value: any): ShiftKey {
  return String(value || '').trim().toLowerCase() === 'night' ? 'night' : 'day';
}

function makeEventPrefillKey(prefill: any) {
  if (!prefill) return '';
  return [
    prefill.source || '',
    prefill.employeeId || '',
    prefill.date || '',
    prefill.shift || '',
    prefill.code || '',
    prefill.area || '',
  ].join('|');
}

function nextShiftSlot(date: string, shift: ShiftKey) {
  if (shift === 'day') return { date, shift: 'night' as ShiftKey };
  return { date: toIsoDate(addDays(parseIsoDate(date), 1)), shift: 'day' as ShiftKey };
}

function viewModesForRole(role: string) {
  if (['owner', 'operation'].includes(role)) return [{ key: 'inbox', label: 'Inbox' }, { key: 'all', label: 'All Events' }];
  if (role === 'line_manager') return [{ key: 'inbox', label: 'Inbox' }, { key: 'all', label: 'Team Events' }];
  return [{ key: 'created', label: 'My Created' }];
}

function landingSubtitle(role: string, viewMode: string) {
  if (['owner', 'operation'].includes(role)) return viewMode === 'inbox' ? 'Operation review queue' : 'Events by selected date';
  if (role === 'line_manager') return viewMode === 'inbox' ? 'Team follow-up queue' : 'Team events by selected date';
  return 'Events you created';
}

function makeDemoEvents(date: string): ShiftEvent[] {
  return [
    normalizeEvent('demo-event-1', {
      employeeId: '1306',
      employeeName: 'Analyn Basallote',
      eventType: 'sick_leave',
      eventTypeLabel: 'Sick Leave',
      status: 'pending_operation_review',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'cc',
      originalShiftCode: 'D12',
      createdAt: new Date().toISOString(),
      createdByName: 'Demo Supervisor',
    }),
    normalizeEvent('demo-event-2', {
      employeeId: '999002',
      employeeName: 'Sarah Demo',
      eventType: 'absence',
      eventTypeLabel: 'Absence',
      status: 'approved_schedule_pending_update',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'night',
      area: 'gc',
      originalShiftCode: 'N7',
      createdAt: new Date(Date.now() - 1800000).toISOString(),
      createdByName: 'Line Manager Demo',
    }),
    normalizeEvent('demo-event-3', {
      employeeId: '999003',
      employeeName: 'Fahad Demo',
      eventType: 'code_change',
      eventTypeLabel: 'Code Change',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'cc',
      originalShiftCode: 'D12',
      newShiftCode: 'D18',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      createdByName: 'Operation Demo',
    }),
    normalizeEvent('demo-event-4', {
      employeeId: '999004',
      employeeName: 'Mona Demo',
      eventType: 'overtime',
      eventTypeLabel: 'Overtime',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'er',
      code: 'D40',
      hours: 12,
      createdAt: new Date(Date.now() - 5400000).toISOString(),
      createdByName: 'Operation Demo',
    }),
    normalizeEvent('demo-event-5', {
      employeeId: '999005',
      employeeName: 'Noura Demo',
      eventType: 'time_owing',
      eventTypeLabel: 'Time Owing',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'night',
      area: 'cc',
      code: 'N14',
      hours: 12,
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      createdByName: 'Operation Demo',
    }),
    normalizeEvent('demo-event-6', {
      employeeId: '999006',
      employeeName: 'Hala Demo',
      eventType: 'annual_leave',
      eventTypeLabel: 'Annual Leave',
      status: 'cancelled',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'ambulatory',
      originalShiftCode: 'P1',
      createdAt: new Date(Date.now() - 9000000).toISOString(),
      createdByName: 'Supervisor Demo',
    }),
  ];
}

function dedupeEvents(rows: ShiftEvent[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

function dedupeEmployees(rows: EmployeeOption[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${normalizeEmployeeId(row.employeeId)}|${row.sourceDate}|${row.sourceShift}`;
    if (!row.employeeId || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function formatStatus(value: any) {
  const status = cleanStatus(value);
  if (status === 'pending_operation_review') return 'Under Review';
  if (status === 'approved_schedule_pending_update') return 'Approved';
  if (status === 'rejected_schedule_pending_update' || status === 'rejected_by_operation') return 'Rejected';
  if (status === 'pending_line_manager_approval' || status === 'schedule_updated_pending_line_manager_followup') return 'Waiting Line Manager';
  if (status === 'line_manager_approved') return 'Line Manager Approved';
  if (status === 'line_manager_rejected') return 'Line Manager Rejected';
  if (CANCELLED_EVENT_STATUSES.has(status)) return 'Cancelled';
  if (APPROVED_EVENT_STATUSES.has(status)) return 'Approved';
  const raw = status.replace(/_/g, ' ').trim();
  if (!raw) return 'Pending';
  return raw.replace(/\b\w/g, (char) => char.toUpperCase());
}

function labelForEvent(value: any) {
  const found = EVENT_TYPES.find((item) => item.key === value);
  return found?.label || 'Shift Event';
}

function iconForEvent(value: any) {
  const found = EVENT_TYPES.find((item) => item.key === value);
  return found?.icon || 'calendar-outline';
}

function formatArea(value: any) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'all') return 'All';
  if (raw === 'cc') return 'Critical Care';
  if (raw === 'gc') return 'General Care';
  if (raw === 'er') return 'ER';
  if (raw === 'ambulatory' || raw === 'amb') return 'Ambulatory / ED / Tech';
  if (raw === 'admin') return 'Admin / On Call';
  if (raw === 'education' || raw === 'educator9d') return 'Education';
  if (raw === 'other') return 'Other';
  return raw ? capitalize(raw) : 'Not available';
}

function capitalize(value: any) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function normalizeEmployeeId(value: any) {
  return String(value || '').trim().replace(/^0+/, '');
}

function isOrienteeCode(value: any) {
  return isCanonicalOrienteeCode(value);
}

function toIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseIsoDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function makeDateRangeKeys(startDate: Date, days: number) {
  return Array.from({ length: Math.max(1, days || 1) }, (_, index) => toIsoDate(addDays(startDate, index)));
}

function sortableTime(value: any) {
  if (!value) return 0;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function getCurrentShiftLabel() {
  const hour = new Date().getHours();
  return hour >= 7 && hour < 19 ? 'Day' : 'Night';
}

const s = StyleSheet.create({
  filterHead: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  dateButton: { flex: 1, minHeight: 48, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateButtonText: { color: colors.text, fontSize: 13, fontWeight: '900', flexShrink: 1 },
  newButton: { minHeight: 48, borderRadius: 18, backgroundColor: colors.navy, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  newButtonText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  operationalLabel: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: colors.cream2, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10 },
  operationalItem: { flex: 1, minWidth: 0 },
  operationalKey: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  operationalValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 4 },
  operationalDivider: { width: 1, backgroundColor: colors.lightBorder, marginHorizontal: 10 },
  chipRow: { gap: 8, paddingVertical: 5, paddingRight: 18 },
  chip: { flexShrink: 0, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  doneButton: { alignSelf: 'flex-end', paddingHorizontal: 16, paddingVertical: 10 },
  doneButtonText: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  eventHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  eventIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  eventTextColumn: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  eventTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', flexShrink: 1, flexWrap: 'wrap' },
  eventSub: { color: colors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 2, flexShrink: 1, flexWrap: 'wrap' },
  eventBadgeWrap: { flexShrink: 0, maxWidth: 132, alignItems: 'flex-end' },
  eventMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  eventMetaText: { color: colors.mutedText, backgroundColor: colors.cream2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, fontSize: 12, fontWeight: '900' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  sheetTitle: { color: colors.text, fontSize: 26, fontWeight: '900', letterSpacing: -0.4 },
  sheetSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  closeButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  stepRow: { flexDirection: 'row', gap: 7, marginBottom: 12 },
  stepDot: { flex: 1, minHeight: 36, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  stepDotActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  stepText: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  stepTextActive: { color: '#fff' },
  optionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  typeTile: { width: '48%', minHeight: 84, borderRadius: 20, padding: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, justifyContent: 'space-between' },
  typeTileActive: { borderColor: colors.coral, backgroundColor: colors.coralSoft },
  typeTileText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  dateWideButton: { minHeight: 68, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  fieldMiniLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  dateWideText: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 2 },
  inputLabel: { color: colors.mutedText, fontSize: 13, fontWeight: '900', marginBottom: 7, marginTop: 8 },
  input: { minHeight: 52, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 14, color: colors.text, fontSize: 15, fontWeight: '800' },
  textArea: { minHeight: 86, paddingTop: 12, textAlignVertical: 'top' },
  segment: { flexDirection: 'row', gap: 10 },
  areaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  segmentButton: { flex: 1, minWidth: '45%', minHeight: 48, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  segmentButtonActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  segmentButtonText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  segmentButtonTextActive: { color: '#fff' },
  lookupCard: { padding: 14 },
  selectedEmployeeCard: { padding: 16, marginBottom: 12 },
  selectedEmployeeName: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 6 },
  selectedEmployeeMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '900', lineHeight: 20, marginTop: 4 },
  changeEmployeeButton: { marginTop: 12, flex: 0 },
  cardMiniTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  suggestionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 8 },
  employeeRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, padding: 14, marginBottom: 10 },
  employeeRowActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
  employeeName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  employeeMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  warningText: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 8, lineHeight: 17 },
  reviewNote: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 12 },
  sheetActions: { flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectButtonText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  detailsHead: { marginBottom: 8 },
});
