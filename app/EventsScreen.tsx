import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from './components/SemanticDateTimePicker';
import SemanticTextInput from './components/SemanticTextInput';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import {
  Timestamp,
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, FieldRow, PremiumCard, formatHumanDate, roleKey, ui } from './DutySyncUI';
import { loadManagedEmployeeIds, refreshManagedEmployeeIds } from './managerScope';
import { classifyScheduleCode, isOrienteeCode as isCanonicalOrienteeCode } from './scheduleCodeContract';
import { isDemoUser } from './demoData';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  DEFAULT_EVENT_FILTERS,
  EVENT_AREA_OPTIONS,
  LEAVE_EVENT_TYPES,
  SUPPORT_EVENT_TYPES,
  type EventDateRange,
  type EventDecision,
  type EventFilters,
  type EventRangePreset,
  type ShiftEvent,
} from './events/eventTypes';
import {
  EVENT_TYPE_OPTIONS as PRODUCTION_EVENT_TYPES,
  normalizeEmployeeId as normalizeCanonicalEmployeeId,
  normalizeEvent,
} from './events/eventTypes';
import {
  affectedDateKeys,
  eventOverlapsRange,
  eventDateRangeLabel,
  resolveEventRange,
  riyadhDateKey,
} from './events/eventDateRange';
import {
  activeTodayCount,
  applyEventFilters,
  dedupeEvents,
  sortHistoryEvents,
  sortOperationalEvents,
  sortPendingEvents,
  updateTodayEventCache,
  type TodayEventCache,
} from './events/eventFilters';
import { belongsInHistory } from './events/eventStatus';
import {
  applyEventDecisionTransaction,
  EVENT_PAGE_SIZE,
  EVENT_PENDING_PAGE_SIZE,
  loadEventById,
  loadPendingReviewEvents,
  loadRangeEvents,
} from './events/eventDataSource';
import {
  buildEventDatasetCacheKey,
  createEventSessionCache,
  eventPaginationFingerprint,
} from './events/eventSessionCache';
import {
  EventDecisionError,
  canCancelEvent as canCancelProductionEvent,
  canViewEvent,
  createEventActionGuard,
  createEventDeepLinkGuard,
  isActionableEvent,
  resolveDeepLinkedEvent,
  selectActionableEvents,
} from './events/eventWorkflow';
import {
  appendEventDiagnosticTrace,
  type EventDiagnosticAction,
  type EventDiagnosticRecorder,
  type EventDiagnosticTraceEntry,
} from './events/eventDiagnostics';
import {
  registerEventDetailsRoute,
  updateEventDetailsRoute,
} from './events/eventDetailsRouteStore';
import { validateEventDraft } from './events/eventValidation';
import { EventCard } from './events/components/EventCard';
import { EventDetailsModal } from './events/components/EventDetailsModal';
import { EventsFilterModal } from './events/components/EventsFilterModal';
import { EventsPeriodSelector } from './events/components/EventsPeriodSelector';

type ShiftKey = 'day' | 'night';
type AreaKey = 'all' | 'cc' | 'gc' | 'er' | 'ambulatory' | 'admin' | 'education' | 'other';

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

const DATE_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };

export default function EventsScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = route?.params?.user || session.currentUser || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const currentRole = roleKey(user?.role);
  const demo = isDemoUser(user);
  const canOpenEvents = demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canCreateEvent = demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const eventPrefill = route?.params?.eventPrefill || null;
  const openedPrefillKey = useRef('');
  const requestedEventId = String(route?.params?.eventId || '').trim();
  const deepLinkGuardRef = useRef(createEventDeepLinkGuard());
  const deepLinkSequenceRef = useRef(0);
  const rangeLoadSequenceRef = useRef(0);
  const pendingLoadSequenceRef = useRef(0);
  const latestRangeKeyRef = useRef('');
  const sessionCacheRef = useRef(createEventSessionCache());
  const sessionIdentityRef = useRef('');
  const actionGuardRef = useRef(createEventActionGuard());
  const screenMountedRef = useRef(true);
  const eventDiagnosticsEnabledRef = useRef(false);
  const eventDiagnosticSequenceRef = useRef(0);
  const activeEventActionRef = useRef<EventDiagnosticAction>('');

  const [rangeEvents, setRangeEvents] = useState<ShiftEvent[]>([]);
  const [todayCache, setTodayCache] = useState<TodayEventCache>({ events: [], authoritative: false });
  const [pendingEvents, setPendingEvents] = useState<ShiftEvent[]>([]);
  const [section, setSection] = useState<'events' | 'pending' | 'history'>('events');
  const [rangePreset, setRangePreset] = useState<EventRangePreset>('today');
  const [range, setRange] = useState<EventDateRange>(() => resolveEventRange('today'));
  const [customStart, setCustomStart] = useState(range.startDate);
  const [customEnd, setCustomEnd] = useState(range.endDate);
  const [customPicker, setCustomPicker] = useState<'start' | 'end' | 'review' | null>(null);
  const [filters, setFilters] = useState<EventFilters>({ ...DEFAULT_EVENT_FILTERS });
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [loading, setLoading] = useState(canOpenEvents);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingLoaded, setPendingLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [pendingError, setPendingError] = useState('');
  const [scopeError, setScopeError] = useState('');
  const [managedEmployeeIds, setManagedEmployeeIds] = useState<string[]>([]);
  const [scopeReady, setScopeReady] = useState(currentRole !== 'line_manager');
  const [rangeCanLoadMore, setRangeCanLoadMore] = useState(false);
  const [pendingCanLoadMore, setPendingCanLoadMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionInProgress, setActionInProgress] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [deepLinkState, setDeepLinkState] = useState<'idle' | 'loading' | 'unavailable' | 'forbidden' | 'error'>('idle');
  const [failedDeepLinkId, setFailedDeepLinkId] = useState('');
  const [openedFromNotification, setOpenedFromNotification] = useState(false);
  const [newVisible, setNewVisible] = useState(false);
  const [newEventSessionKey, setNewEventSessionKey] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<ShiftEvent | null>(null);
  const [eventDiagnosticsEnabled, setEventDiagnosticsEnabled] = useState(false);
  const [eventDiagnosticTrace, setEventDiagnosticTrace] = useState<EventDiagnosticTraceEntry[]>([]);

  const recordEventDiagnostic = useCallback<EventDiagnosticRecorder>((event, detail = '', action = '') => {
    if (!eventDiagnosticsEnabledRef.current || !screenMountedRef.current) return;
    const entry: EventDiagnosticTraceEntry = {
      sequence: ++eventDiagnosticSequenceRef.current,
      at: new Date().toISOString(),
      event,
      action,
      detail: String(detail || '').slice(0, 240),
    };
    setEventDiagnosticTrace((current) => appendEventDiagnosticTrace(current, entry));
  }, []);

  const changeEventDiagnosticsEnabled = useCallback((enabled: boolean) => {
    eventDiagnosticsEnabledRef.current = enabled;
    setEventDiagnosticsEnabled(enabled);
    if (!enabled) {
      setEventDiagnosticTrace([]);
      return;
    }
    const entry: EventDiagnosticTraceEntry = {
      sequence: ++eventDiagnosticSequenceRef.current,
      at: new Date().toISOString(),
      event: 'diagnostics enabled',
      action: '',
      detail: '',
    };
    setEventDiagnosticTrace((current) => appendEventDiagnosticTrace(current, entry));
  }, []);

  useEffect(() => {
    screenMountedRef.current = true;
    return () => {
      screenMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const sessionIdentity = [
      currentRole,
      normalizeCanonicalEmployeeId(user?.employeeId),
      demo ? 'demo' : 'live',
    ].join('|');
    if (sessionIdentityRef.current !== sessionIdentity) {
      sessionCacheRef.current.clear();
      sessionIdentityRef.current = sessionIdentity;
      eventDiagnosticsEnabledRef.current = false;
      setEventDiagnosticsEnabled(false);
      setEventDiagnosticTrace([]);
    }
    rangeLoadSequenceRef.current += 1;
    pendingLoadSequenceRef.current += 1;
    deepLinkSequenceRef.current += 1;
    deepLinkGuardRef.current = createEventDeepLinkGuard();
    latestRangeKeyRef.current = '';
    setRangeEvents([]);
    setTodayCache({ events: [], authoritative: false });
    setPendingEvents([]);
    setPendingLoaded(false);
    setPendingLoading(false);
    setRangeCanLoadMore(false);
    setPendingCanLoadMore(false);
    setScopeError('');
    if (currentRole !== 'line_manager' || demo) {
      setManagedEmployeeIds([]);
      setScopeReady(true);
      return () => { active = false; };
    }
    setScopeReady(false);
    loadManagedEmployeeIds(user, true)
      .then((ids) => {
        if (!active) return;
        setManagedEmployeeIds(ids);
        setScopeReady(true);
      })
      .catch(() => {
        if (!active) return;
        setManagedEmployeeIds([]);
        setScopeError('Could not load your managed employee scope.');
        setScopeReady(true);
      });
    return () => { active = false; };
  }, [currentRole, demo, user?.employeeId]);

  useEffect(() => {
    if (!scopeReady) return;
    void loadRangeDataset(false, 'reset');
  }, [range.startDate, range.endDate, currentRole, user?.employeeId, scopeReady, managedEmployeeIds.join('|')]);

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

  useEffect(() => {
    if (!requestedEventId || requestedEventId.includes('/') || deepLinkGuardRef.current.has(requestedEventId)) return;
    if (currentRole === 'line_manager' && !scopeReady) return;
    if (!deepLinkGuardRef.current.consume(requestedEventId)) return;
    navigation?.setParams?.({ eventId: undefined });
    void openDeepLinkedEvent(requestedEventId);
  }, [requestedEventId, currentRole, scopeReady, managedEmployeeIds.join('|')]);

  async function openDeepLinkedEvent(eventId: string) {
    const sequence = ++deepLinkSequenceRef.current;
    setDeepLinkState('loading');
    setOpenedFromNotification(false);
    setFailedDeepLinkId('');
    try {
      const result = await resolveDeepLinkedEvent({
        eventId,
        loadedEvents: sessionCacheRef.current.allLoadedEvents() as any,
        loadOne: (id) => {
          const cached = sessionCacheRef.current.getDirect(id);
          if (cached) return Promise.resolve(cached);
          const requestIdentity = sessionIdentityRef.current;
          return sessionCacheRef.current.coalesce(`direct:${id}`, async () => {
            const loaded = await loadEventById(id);
            if (loaded && requestIdentity === sessionIdentityRef.current) {
              sessionCacheRef.current.setDirect(loaded);
            }
            return loaded;
          });
        },
        canAccess: (event) => canViewEvent(event, currentRole, user?.employeeId, managedEmployeeIds),
      });
      if (sequence !== deepLinkSequenceRef.current) return;
      if (result.state === 'opened' && result.event) {
        setActionMessage('');
        openEventDetails(result.event as ShiftEvent, true);
        setDeepLinkState('idle');
        return;
      }
      setOpenedFromNotification(false);
      setDeepLinkState(result.state === 'forbidden' ? 'forbidden' : 'unavailable');
    } catch {
      if (sequence !== deepLinkSequenceRef.current) return;
      setOpenedFromNotification(false);
      setFailedDeepLinkId(eventId);
      setDeepLinkState('error');
    }
  }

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

  function scopedLoadInput(pageSize: number) {
    return {
      role: currentRole,
      userEmployeeId: String(user?.employeeId || '').trim(),
      managedEmployeeIds,
      pageSize,
    };
  }

  function rangeDatasetKey(targetRange = range) {
    return buildEventDatasetCacheKey({
      role: currentRole,
      userEmployeeId: String(user?.employeeId || '').trim(),
      managedEmployeeIds,
      dataset: 'range',
      range: targetRange,
    });
  }

  function pendingDatasetKey() {
    return buildEventDatasetCacheKey({
      role: currentRole,
      userEmployeeId: String(user?.employeeId || '').trim(),
      managedEmployeeIds,
      dataset: 'pending',
    });
  }

  function commitRangeEntry(entry: {
    events: ShiftEvent[];
    pagination: any;
    canLoadMore: boolean;
    range?: EventDateRange;
  }, targetRange: EventDateRange, key: string) {
    if (latestRangeKeyRef.current !== key) return;
    setRangeEvents(entry.events);
    setRangeCanLoadMore(entry.canLoadMore);
    setTodayCache((current) => updateTodayEventCache(current, {
      range: targetRange,
      page: entry.events,
      mode: 'reset',
      canLoadMore: entry.canLoadMore,
    }));
  }

  async function loadRangeDataset(
    asRefresh = false,
    mode: 'reset' | 'more' = 'reset',
    targetRange = range,
  ) {
    if (!canOpenEvents) {
      setRangeEvents([]);
      setLoading(false);
      return;
    }
    if (demo) {
      const rows = makeDemoEvents(targetRange.startDate);
      setRangeEvents((current) => mode === 'more' ? current : rows);
      setTodayCache((current) => updateTodayEventCache(current, {
        range: targetRange,
        page: rows,
        mode,
        canLoadMore: false,
      }));
      setLoading(false);
      return;
    }
    const key = rangeDatasetKey(targetRange);
    latestRangeKeyRef.current = key;
    const cached = sessionCacheRef.current.getRange(key);
    if (mode === 'reset' && !asRefresh && cached) {
      commitRangeEntry(cached, targetRange, key);
      setLoading(false);
      return;
    }
    const previous = mode === 'more' ? cached : null;
    if (mode === 'more' && (!previous || !previous.canLoadMore)) return;
    const sequence = ++rangeLoadSequenceRef.current;
    const requestIdentity = sessionIdentityRef.current;
    try {
      if (mode === 'more') setLoadingMore(true);
      else if (!asRefresh) setLoading(true);
      setError('');
      const requestKey = [
        'range',
        key,
        mode,
        eventPaginationFingerprint(previous?.pagination),
        asRefresh ? 'refresh' : 'normal',
      ].join('|');
      const rangeResult = await sessionCacheRef.current.coalesce(requestKey, () => loadRangeEvents({
        ...scopedLoadInput(EVENT_PAGE_SIZE),
        range: targetRange,
        pagination: mode === 'more' ? previous?.pagination : null,
      }));
      const entry = {
        key,
        dataset: 'range' as const,
        range: targetRange,
        pagination: rangeResult.pagination,
        canLoadMore: rangeResult.canLoadMore,
        events: mode === 'more' && previous
          ? dedupeEvents([...previous.events, ...(rangeResult.events as ShiftEvent[])])
          : rangeResult.events as ShiftEvent[],
      };
      if (
        requestIdentity !== sessionIdentityRef.current ||
        sequence !== rangeLoadSequenceRef.current ||
        latestRangeKeyRef.current !== key
      ) return;
      sessionCacheRef.current.setRange(entry);
      commitRangeEntry(entry, targetRange, key);
    } catch {
      if (sequence !== rangeLoadSequenceRef.current || latestRangeKeyRef.current !== key) return;
      console.log('Events load failed', { role: currentRole, range: `${targetRange.startDate}:${targetRange.endDate}` });
      setError('Could not load events.');
    } finally {
      if (sequence !== rangeLoadSequenceRef.current) return;
      setLoading(false);
      setLoadingMore(false);
    }
  }

  async function loadPendingDataset(asRefresh = false, mode: 'reset' | 'more' = 'reset') {
    if (!canOpenEvents || currentRole === 'supervisor') {
      setPendingEvents([]);
      setPendingLoading(false);
      return;
    }
    if (demo) {
      const rows = makeDemoEvents(range.startDate);
      setPendingEvents(rows.filter((event) => isActionableEvent(event as any, currentRole)));
      setPendingLoaded(true);
      setPendingLoading(false);
      return;
    }
    const key = pendingDatasetKey();
    const cached = sessionCacheRef.current.getPending(key);
    if (mode === 'reset' && !asRefresh && cached) {
      setPendingEvents(cached.events);
      setPendingCanLoadMore(cached.canLoadMore);
      setPendingLoaded(true);
      return;
    }
    const previous = mode === 'more' ? cached : null;
    if (mode === 'more' && (!previous || !previous.canLoadMore)) return;
    const sequence = ++pendingLoadSequenceRef.current;
    const requestIdentity = sessionIdentityRef.current;
    try {
      if (mode === 'more') setLoadingMore(true);
      else if (!asRefresh) setPendingLoading(true);
      setPendingError('');
      const requestKey = [
        'pending',
        key,
        mode,
        eventPaginationFingerprint(previous?.pagination),
        asRefresh ? 'refresh' : 'normal',
      ].join('|');
      const result = await sessionCacheRef.current.coalesce(requestKey, () => loadPendingReviewEvents({
        ...scopedLoadInput(EVENT_PENDING_PAGE_SIZE),
        pagination: mode === 'more' ? previous?.pagination : null,
      }));
      if (sequence !== pendingLoadSequenceRef.current) return;
      const actionable = selectActionableEvents(result.events, currentRole, user?.employeeId, managedEmployeeIds) as ShiftEvent[];
      const entry = {
        key,
        dataset: 'pending' as const,
        pagination: result.pagination,
        canLoadMore: result.canLoadMore,
        events: mode === 'more' && previous
          ? sortPendingEvents(dedupeEvents([...previous.events, ...actionable]))
          : actionable,
      };
      if (requestIdentity !== sessionIdentityRef.current) return;
      sessionCacheRef.current.setPending(entry);
      setPendingEvents(entry.events);
      setPendingCanLoadMore(entry.canLoadMore);
      setPendingLoaded(true);
    } catch {
      if (sequence !== pendingLoadSequenceRef.current) return;
      console.log('Pending Events load failed', { role: currentRole });
      setPendingError('Could not load Events that need your review.');
    } finally {
      if (sequence !== pendingLoadSequenceRef.current) return;
      setPendingLoading(false);
      setLoadingMore(false);
    }
  }

  async function refreshWorkspace() {
    setRefreshing(true);
    if (section === 'pending') {
      sessionCacheRef.current.invalidatePending(pendingDatasetKey());
      await loadPendingDataset(true, 'reset');
    } else {
      const key = rangeDatasetKey();
      sessionCacheRef.current.invalidateRange(key);
      await loadRangeDataset(true, 'reset');
    }
    setRefreshing(false);
  }

  async function loadMoreCurrentSection() {
    if (loadingMore) return;
    if (section === 'pending') await loadPendingDataset(false, 'more');
    else await loadRangeDataset(false, 'more');
  }

  function selectSection(next: 'events' | 'pending' | 'history') {
    setSection(next);
    if (next === 'pending' && currentRole !== 'supervisor' && scopeReady) {
      void loadPendingDataset(false, 'reset');
    }
  }

  async function retryManagedScope() {
    setScopeReady(false);
    setScopeError('');
    try {
      const ids = await refreshManagedEmployeeIds(user, true);
      setManagedEmployeeIds(ids);
    } catch {
      setManagedEmployeeIds([]);
      setScopeError('Could not load your managed employee scope.');
    } finally {
      setScopeReady(true);
    }
  }

  async function performDecision(item: ShiftEvent, decision: EventDecision) {
    const actionGuard = actionGuardRef.current;
    if (!actionGuard.acquire(item.id)) {
      recordEventDiagnostic('guard blocked duplicate action', '', decision);
      updateEventDetailsRoute(item.id, {
        actionMessage: 'This action is already in progress.',
        actionOutcome: 'error',
      });
      return;
    }
    activeEventActionRef.current = decision;
    recordEventDiagnostic('guard acquired', '', decision);
    setActionInProgress(item.id);
    setActionMessage('');
    updateEventDetailsRoute(item.id, {
      actionInProgress: true,
      actionMessage: '',
      actionOutcome: 'idle',
    });
    recordEventDiagnostic('operation started', '', decision);
    try {
      if (demo) {
        const status = decision === 'approve'
          ? 'approved_schedule_pending_update'
          : decision === 'reject' ? 'operation_rejected' : 'cancelled';
        const updatedEvent = { ...item, status } as ShiftEvent;
        const patchLocal = (rows: ShiftEvent[]) => rows.map((row) =>
          row.id === item.id ? updatedEvent : row);
        setRangeEvents(patchLocal);
        setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
        setPendingEvents((rows) => patchLocal(rows).filter((event) => isActionableEvent(event as any, currentRole)));
        setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
        updateEventDetailsRoute(item.id, {
          event: updatedEvent,
          canReview: false,
          canCancel: canCancelProductionEvent(updatedEvent as any, currentRole),
          actionMessage: 'Event updated.',
          actionOutcome: 'success',
        });
        recordEventDiagnostic('UI state committed', 'demo local action', decision);
        return;
      }
      recordEventDiagnostic('Firebase call started', '', decision);
      const result = await applyEventDecisionTransaction({
        eventId: item.id,
        expectedStatus: item.status,
        decision,
        actor: {
          employeeId: String(user?.employeeId || '').trim(),
          name: String(user?.fullName || user?.employeeName || '').trim(),
          role: currentRole,
        },
        managedEmployeeIds,
      });
      recordEventDiagnostic('Firebase call resolved', '', decision);

      // A range or pending query may have started before this transaction.
      // Invalidate those responses and their single-flight keys before committing
      // the authoritative result so an older query cannot overwrite or be reused
      // by a new load after the Event decision.
      sessionCacheRef.current.invalidateInFlight();
      rangeLoadSequenceRef.current += 1;
      pendingLoadSequenceRef.current += 1;

      const updatedEvent = result.event as ShiftEvent;
      const patchLocal = (rows: ShiftEvent[]) => rows.map((row) =>
        row.id === item.id ? { ...row, ...updatedEvent } as ShiftEvent : row);

      // Keep the session cache authoritative even when the screen is detached
      // while a platform-specific Event details view is open.
      sessionCacheRef.current.patchEvent(item.id, updatedEvent);
      if (!isActionableEvent(updatedEvent as any, currentRole)) {
        sessionCacheRef.current.removePendingEvent(item.id);
      }

      if (!screenMountedRef.current) {
        recordEventDiagnostic('UI state skipped because unmounted', 'cache reconciled', decision);
        return;
      }

      setLoading(false);
      setPendingLoading(false);
      setLoadingMore(false);
      setRangeEvents(patchLocal);
      setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
      setPendingEvents((rows) => patchLocal(rows).filter((event) => isActionableEvent(event as any, currentRole)));
      setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
      updateEventDetailsRoute(item.id, {
        event: updatedEvent,
        canReview: !demo && isActionableEvent(updatedEvent as any, currentRole),
        canCancel: !demo && canCancelProductionEvent(updatedEvent as any, currentRole),
        actionMessage: 'Event updated.',
        actionOutcome: 'success',
      });
      recordEventDiagnostic('UI state committed', 'decision result', decision);
    } catch (err: any) {
      recordEventDiagnostic('Firebase call rejected', err instanceof EventDecisionError ? err.code : 'unclassified', decision);
      if (!screenMountedRef.current) {
        recordEventDiagnostic('UI state skipped because unmounted', 'error result', decision);
        return;
      }
      if (err instanceof EventDecisionError && err.code === 'conflict') {
        setActionMessage('This Event was already updated.');
        updateEventDetailsRoute(item.id, {
          actionMessage: 'This Event was already updated.',
          actionOutcome: 'error',
        });
      } else if (err instanceof EventDecisionError && err.code === 'not_allowed') {
        setActionMessage('You no longer have permission to update this Event.');
        updateEventDetailsRoute(item.id, {
          actionMessage: 'You no longer have permission to update this Event.',
          actionOutcome: 'error',
        });
      } else {
        console.log('Event decision failed', { eventId: item.id, decision });
        setActionMessage('Could not update this Event. Please try again.');
        updateEventDetailsRoute(item.id, {
          actionMessage: 'Could not update this Event. Please try again.',
          actionOutcome: 'error',
        });
      }
      recordEventDiagnostic('UI state committed', 'inline error', decision);
    } finally {
      actionGuard.release(item.id);
      recordEventDiagnostic('guard released', '', decision);
      activeEventActionRef.current = '';
      if (screenMountedRef.current) {
        setActionInProgress('');
        updateEventDetailsRoute(item.id, { actionInProgress: false });
        recordEventDiagnostic('loading reset', '', decision);
      } else {
        recordEventDiagnostic('loading reset skipped because unmounted', '', decision);
      }
    }
  }

  function handleCreatedEvent(created: ShiftEvent) {
    const pendingEligible = isActionableEvent(created as any, currentRole);
    sessionCacheRef.current.addCreatedEvent(created, pendingEligible);
    if (eventOverlapsRange(created, range)) {
      setRangeEvents((rows) => dedupeEvents([created, ...rows]));
    }
    if (pendingLoaded && pendingEligible) {
      setPendingEvents((rows) => sortPendingEvents(dedupeEvents([created, ...rows])));
    }
    const today = riyadhDateKey();
    if (eventOverlapsRange(created, { startDate: today, endDate: today })) {
      setTodayCache((current) => current.authoritative
        ? { ...current, events: dedupeEvents([created, ...current.events]) }
        : current);
    }
    closeNewEventModal();
  }

  function openEventDetails(item: ShiftEvent, fromNotification = false) {
    setActionMessage('');
    setOpenedFromNotification(fromNotification);
    setDeepLinkState('idle');
    if (Platform.OS === 'ios') {
      setSelectedEvent(null);
      registerEventDetailsRoute({
        event: item,
        canReview: !demo && isActionableEvent(item as any, currentRole),
        canCancel: !demo && canCancelProductionEvent(item as any, currentRole),
        reviewMode: currentRole === 'line_manager' ? 'line_manager' : 'operation',
        openedFromNotification: fromNotification,
        runDecision: async (latestEvent, decision) => {
          await performDecision(latestEvent, decision);
        },
      });
      navigation?.navigate?.('IosEventDetails', { eventId: item.id });
      return;
    }
    setSelectedEvent(item);
  }

  const sectionRows = useMemo(() => {
    if (section === 'pending') return sortPendingEvents(applyEventFilters(pendingEvents as any, filters)) as ShiftEvent[];
    const ranged = rangeEvents.filter((event) => {
      if (section === 'history') return belongsInHistory(event as any);
      if (filters.presentationStatus !== 'all') return true;
      return !belongsInHistory(event as any);
    });
    const filtered = applyEventFilters(ranged as any, section === 'history' ? { ...filters, includeCancelled: true } : filters) as ShiftEvent[];
    return section === 'history' ? sortHistoryEvents(filtered as any) as ShiftEvent[] : sortOperationalEvents(filtered as any, range) as ShiftEvent[];
  }, [section, rangeEvents, pendingEvents, filters, range.startDate, range.endDate]);

  const totalFilteredRange = useMemo(
    () => applyEventFilters(rangeEvents as any, filters).length,
    [rangeEvents, filters]
  );
  const activeToday = useMemo(() => activeTodayCount(todayCache), [todayCache]);
  const activeTodayValue: number | string = activeToday ?? '—';
  const filteredRangeValue: number | string = rangeCanLoadMore ? `${totalFilteredRange}+` : totalFilteredRange;
  const pendingValue: number | string = pendingLoaded
    ? pendingCanLoadMore ? `${pendingEvents.length}+` : pendingEvents.length
    : '—';
  const isSectionLoading = section === 'pending' ? pendingLoading : loading;
  const sectionError = scopeError || (section === 'pending' ? pendingError : error);
  const emptyTitle = section === 'pending' ? 'No Events need your review' : section === 'history' ? 'No History results' : 'No Events';
  const activeFilterCount = [
    filters.eventType !== 'all',
    filters.presentationStatus !== 'all',
    !!filters.employeeId,
    !!filters.creator,
    filters.shift !== 'all',
    filters.area !== 'all',
    filters.duration !== 'all',
    filters.includeCancelled,
  ].filter(Boolean).length;
  const emptySubtitle = filters.search || filters.eventType !== 'all' || filters.presentationStatus !== 'all' || filters.duration !== 'all'
    ? 'No Events match the current filters.'
    : section === 'pending'
      ? 'Events requiring a decision from your role will appear here.'
      : `No Events overlap ${eventDateRangeLabel(range)}.`;

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <FlatList
        data={isSectionLoading || sectionError || !canOpenEvents ? [] : sectionRows}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <EventCard
            item={item}
            actionRequired={isActionableEvent(item as any, currentRole)}
            onPress={() => openEventDetails(item)}
          />
        )}
        contentContainerStyle={ui.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refreshWorkspace()} />}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={9}
        removeClippedSubviews={Platform.OS === 'android'}
        ListHeaderComponent={(
          <>
            {!isPortalPresentation && <AppHeader
              title="Shift Events"
              subtitle={canOpenEvents ? 'Operational Event workflow' : requestedEventId ? 'Event notification' : 'Not available for this role'}
              user={user}
              navigation={navigation}
              backFallback={APP_HOME_FALLBACK}
              showBack={route?.name === 'Events'}
            />}

            {!canOpenEvents && !requestedEventId ? (
              <EmptyBox title="Not available" subtitle="Events are available for supervisors, line managers, Operation, and Owner." />
            ) : (
              <>
                <PremiumCard>
                  <View style={s.filterHead}>
                    <TouchableOpacity style={s.dateButton} onPress={() => setFiltersVisible(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                      <Ionicons name="options-outline" size={18} color={colors.coral} />
                      <Text style={s.dateButtonText}>{activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters'}</Text>
                    </TouchableOpacity>
                    {canCreateEvent && (
                      <TouchableOpacity style={s.newButton} onPress={openNewEventModal} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Ionicons name="add" size={18} color="#fff" />
                        <Text style={s.newButtonText}>New Event</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                    {[
                      { key: 'events', label: 'Events' },
                      ...(currentRole === 'supervisor' ? [] : [{
                        key: 'pending',
                        label: pendingLoaded
                          ? `Needs My Review (${pendingEvents.length}${pendingCanLoadMore ? '+' : ''})`
                          : 'Needs My Review (Not loaded)',
                      }]),
                      { key: 'history', label: 'History' },
                    ].map((item) => (
                      <FilterChip key={item.key} label={item.label} active={section === item.key} onPress={() => selectSection(item.key as any)} />
                    ))}
                  </ScrollView>

                  <EventsPeriodSelector
                    selected={rangePreset}
                    onSelect={(preset) => {
                      if (preset === 'custom') {
                        setCustomStart(range.startDate);
                        setCustomEnd(range.endDate);
                        setCustomPicker('start');
                        return;
                      }
                      setRangePreset(preset);
                      setRange(resolveEventRange(preset));
                    }}
                  />
                  <Text style={s.rangeLabel}>{eventDateRangeLabel(range)} | Asia/Riyadh</Text>
                  <TextInput
                    style={s.searchInput}
                    value={filters.search}
                    onChangeText={(search) => setFilters((current) => ({ ...current, search }))}
                    placeholder="Search Event details"
                    placeholderTextColor={colors.mutedText}
                    autoCapitalize="none"
                  />
                </PremiumCard>

                <View style={s.summaryRow}>
                  <SummaryItem label="Filtered loaded" value={filteredRangeValue} />
                  <SummaryItem label={pendingLoaded ? 'Needs my review' : 'Review queue not loaded'} value={pendingValue} />
                  <SummaryItem label={todayCache.authoritative ? 'Active Today' : 'Active Today unavailable'} value={activeTodayValue} />
                </View>

                {!!actionMessage && <EmptyBox title="Review updated" subtitle={actionMessage} />}
                {deepLinkState === 'loading' && <EmptyBox title="Opening Event" subtitle="Loading the Event from your notification." />}
                {deepLinkState === 'unavailable' && <EmptyBox title="Event unavailable" subtitle="This Event no longer exists." />}
                {deepLinkState === 'forbidden' && <EmptyBox title="Event unavailable" subtitle="This Event is outside your permitted employee scope." />}
                {deepLinkState === 'error' && (
                  <>
                    <EmptyBox title="Could not open Event" subtitle="The Event could not be loaded. Check your connection and retry." />
                    <TouchableOpacity style={s.retryButton} onPress={() => failedDeepLinkId && void openDeepLinkedEvent(failedDeepLinkId)}>
                      <Text style={s.retryButtonText}>Retry Event</Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}
          </>
        )}
        ListEmptyComponent={(
          !canOpenEvents || requestedEventId && !canOpenEvents
            ? null
            : isSectionLoading
              ? (
                <PremiumCard style={{ alignItems: 'center' }}>
                  <ActivityIndicator color={colors.coral} />
                </PremiumCard>
              )
              : sectionError
                ? (
                  <>
                    <EmptyBox title="Load failed" subtitle={sectionError} />
                    <TouchableOpacity
                      style={s.retryButton}
                      onPress={() => scopeError
                        ? retryManagedScope()
                        : section === 'pending'
                          ? loadPendingDataset(true, 'reset')
                          : loadRangeDataset(true, 'reset')}
                    >
                      <Text style={s.retryButtonText}>Retry</Text>
                    </TouchableOpacity>
                  </>
                )
                : <EmptyBox title={emptyTitle} subtitle={emptySubtitle} />
        )}
        ListFooterComponent={(
          (section === 'pending' ? pendingCanLoadMore : rangeCanLoadMore) && !isSectionLoading
            ? (
              <TouchableOpacity style={s.loadMoreButton} onPress={() => void loadMoreCurrentSection()} disabled={loadingMore}>
                {loadingMore
                  ? <ActivityIndicator color={colors.navy} />
                  : <Text style={s.loadMoreText}>{section === 'pending' ? 'Load 20 more' : 'Load 30 more'}</Text>}
              </TouchableOpacity>
            )
            : null
        )}
      />

      <NewEventModal
        visible={newVisible}
        user={user}
        demo={demo}
        prefill={eventPrefill}
        sessionKey={newEventSessionKey}
        allowedEmployeeIds={currentRole === 'line_manager' ? managedEmployeeIds : undefined}
        coalesceRequest={(key: string, loader: () => Promise<unknown>) => sessionCacheRef.current.coalesce(key, loader)}
        onClose={closeNewEventModal}
        onSaved={handleCreatedEvent}
      />

      {Platform.OS !== 'ios' && <EventDetailsModal
        visible={!!selectedEvent}
        item={selectedEvent}
        canReview={!demo && !!selectedEvent && isActionableEvent(selectedEvent as any, currentRole)}
        canCancel={!demo && !!selectedEvent && canCancelProductionEvent(selectedEvent as any, currentRole)}
        actionInProgress={selectedEvent?.id === actionInProgress}
        actionMessage={selectedEvent ? actionMessage : ''}
        diagnosticsEnabled={eventDiagnosticsEnabled}
        diagnosticTrace={eventDiagnosticTrace}
        currentAction={activeEventActionRef.current}
        actionGuardActive={selectedEvent ? actionGuardRef.current.has(selectedEvent.id) : false}
        screenMounted={screenMountedRef.current}
        openedFromNotification={openedFromNotification}
        onClose={() => {
          setSelectedEvent(null);
          setOpenedFromNotification(false);
          setActionMessage('');
        }}
        onApprove={(item) => void performDecision(item, 'approve')}
        onReject={(item) => void performDecision(item, 'reject')}
        onCancel={(item) => void performDecision(item, 'cancel')}
        onDiagnosticsEnabledChange={changeEventDiagnosticsEnabled}
        onDiagnosticTrace={recordEventDiagnostic}
        reviewMode={currentRole === 'line_manager' ? 'line_manager' : 'operation'}
      />}

      <EventsFilterModal
        visible={filtersVisible}
        filters={filters}
        onClose={() => setFiltersVisible(false)}
        onApply={(next) => {
          setFilters(next);
          setFiltersVisible(false);
        }}
      />

      {!!customPicker && (
        <Modal transparent animationType="fade" visible onRequestClose={() => setCustomPicker(null)}>
          <View style={s.modalOverlay}>
            <View style={s.customRangeSheet}>
              <Text style={s.sheetTitle}>Custom range</Text>
              <Text style={s.inputLabel}>{customPicker === 'start' ? 'Start date' : 'End date'}</Text>
              {customPicker !== 'review' && (
                <DateTimePicker
                  value={parseIsoDate(customPicker === 'start' ? customStart : customEnd)}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'inline' : 'default'}
                  onChange={(_, picked) => {
                    if (picked) {
                      const value = toIsoDate(picked);
                      if (customPicker === 'start') setCustomStart(value);
                      else setCustomEnd(value);
                    }
                    if (Platform.OS !== 'ios') setCustomPicker(customPicker === 'start' ? 'end' : 'review');
                  }}
                />
              )}
              <FieldRow label="Start" value={customStart} />
              <FieldRow label="End" value={customEnd} />
              <View style={s.sheetActions}>
                <TouchableOpacity style={s.secondaryButton} onPress={() => setCustomPicker(customPicker === 'start' ? 'end' : 'start')}>
                  <Text style={s.secondaryButtonText}>{customPicker === 'start' ? 'Set End' : 'Set Start'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.primaryButton}
                  onPress={() => {
                    try {
                      const next = resolveEventRange('custom', new Date(), { startDate: customStart, endDate: customEnd });
                      setRangePreset('custom');
                      setRange(next);
                      setCustomPicker(null);
                    } catch {
                      Alert.alert('Invalid range', 'End date must be on or after start date.');
                    }
                  }}
                >
                  <Text style={s.primaryButtonText}>Apply</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

function NewEventModal({
  visible,
  user,
  demo,
  prefill,
  sessionKey,
  allowedEmployeeIds,
  coalesceRequest,
  onClose,
  onSaved,
}: any) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [eventType, setEventType] = useState('sick_leave');
  const [startDate, setStartDate] = useState(parseIsoDate(riyadhDateKey()));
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
  const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
  const appliedPrefillKey = useRef('');
  const initialStartIsoRef = useRef(riyadhDateKey());
  const closeConfirmationOpen = useRef(false);
  const suggestionCacheRef = useRef(new Map<string, EmployeeOption[]>());
  const coverageDocumentCacheRef = useRef(new Map<string, any | null>());
  const employeeLookupCacheRef = useRef(new Map<string, EmployeeOption | null>());
  const suggestionSequenceRef = useRef(0);
  const employeeLookupSequenceRef = useRef(0);
  const createCacheIdentityRef = useRef('');

  const selectedType = PRODUCTION_EVENT_TYPES.find((item) => item.key === eventType) || PRODUCTION_EVENT_TYPES[0];
  const startIso = toIsoDate(startDate);
  const isSupportEvent = SUPPORT_EVENT_TYPES.has(eventType);
  const showShift = true;
  const draftValidation = useMemo(() => validateEventDraft({
    employeeId: selectedEmployee?.employeeId,
    eventType,
    startDate: startIso,
    durationDays,
    reason,
    notes,
    code,
    hours,
    shift,
    area,
  }), [selectedEmployee?.employeeId, eventType, startIso, durationDays, reason, notes, code, hours, shift, area]);
  const endIso = draftValidation.normalized?.endDate || '';
  const fieldError = (field: string) => (
    touchedFields.has(field) || step === 4 ? draftValidation.errors[field] || '' : ''
  );

  useEffect(() => {
    const identity = normalizeCanonicalEmployeeId(user?.employeeId);
    if (createCacheIdentityRef.current === identity) return;
    createCacheIdentityRef.current = identity;
    suggestionCacheRef.current.clear();
    coverageDocumentCacheRef.current.clear();
    employeeLookupCacheRef.current.clear();
    suggestionSequenceRef.current += 1;
    employeeLookupSequenceRef.current += 1;
  }, [user?.employeeId]);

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

  async function loadSuggestions() {
    const sequence = ++suggestionSequenceRef.current;
    try {
      setLoadingSuggestions(true);
      setLookupWarning('');
      if (SUPPORT_EVENT_TYPES.has(eventType)) {
        setSuggestions([]);
        return;
      }
      const cacheKey = `${startIso}|${shift}|${area}`;
      let options = suggestionCacheRef.current.get(cacheKey);
      if (!options) {
        options = await coalesceRequest(
          `create-suggestions:${createCacheIdentityRef.current}:${cacheKey}`,
          () => loadScopedEmployeeSuggestions({
            eventType,
            startDate: startIso,
            shift,
            area,
          }, async (date, rosterType) => {
            const coverageKey = `${date}:${rosterType}`;
            if (coverageDocumentCacheRef.current.has(coverageKey)) {
              return coverageDocumentCacheRef.current.get(coverageKey) || null;
            }
            const coverage = await coalesceRequest(
              `create-coverage:${createCacheIdentityRef.current}:${coverageKey}`,
              () => getCoverageDoc(date, rosterType),
            );
            setBoundedLocalCache(coverageDocumentCacheRef.current, coverageKey, coverage || null, 24);
            return coverage || null;
          }),
        ) as EmployeeOption[];
        setBoundedLocalCache(suggestionCacheRef.current, cacheKey, options, 12);
      }
      if (sequence !== suggestionSequenceRef.current) return;
      const allowed = Array.isArray(allowedEmployeeIds)
        ? new Set(allowedEmployeeIds.map(normalizeCanonicalEmployeeId))
        : null;
      setSuggestions(allowed ? options.filter((item) => allowed.has(normalizeCanonicalEmployeeId(item.employeeId))) : options);
    } catch (err) {
      console.log('Event suggestions load error:', err);
      setSuggestions([]);
    } finally {
      setLoadingSuggestions(false);
    }
  }

  async function lookupEmployee() {
    const key = normalizeCanonicalEmployeeId(employeeLookup);
    if (!key) {
      Alert.alert('Employee ID required', 'Enter an Employee ID first.');
      return;
    }
    const sequence = ++employeeLookupSequenceRef.current;
    try {
      setLookupLoading(true);
      setLookupWarning('');
      let found = employeeLookupCacheRef.current.get(key);
      if (found === undefined) {
        found = await coalesceRequest(
          `create-employee:${createCacheIdentityRef.current}:${key}`,
          () => findEmployeeById(key),
        ) as EmployeeOption | null;
        setBoundedLocalCache(employeeLookupCacheRef.current, key, found, 20);
      }
      if (sequence !== employeeLookupSequenceRef.current) return;
      if (!found) {
        setLookupWarning('No matching employee was found.');
        return;
      }
      if (Array.isArray(allowedEmployeeIds) && !new Set(allowedEmployeeIds.map(normalizeCanonicalEmployeeId)).has(normalizeCanonicalEmployeeId(found.employeeId))) {
        setLookupWarning('This employee is outside your managed employee scope.');
        return;
      }
      const alreadySuggested = suggestions.some((item) => normalizeCanonicalEmployeeId(item.employeeId) === normalizeCanonicalEmployeeId(found.employeeId));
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
    setTouchedFields(new Set(['employeeId', 'eventType', 'startDate', 'durationDays', 'reason', 'code', 'hours']));
    const validation = validateEventDraft({
      employeeId: selectedEmployee?.employeeId,
      eventType,
      startDate: startIso,
      durationDays,
      reason,
      notes,
      code,
      hours,
      shift,
      area,
    });
    if (!validation.valid || !validation.normalized) {
      const first = Object.values(validation.errors)[0] || 'Review the required Event fields.';
      Alert.alert('Review Event details', first);
      return;
    }
    if (demo) {
      const employeeName = selectedEmployee.employeeName || selectedEmployee.employeeId;
      const createdEvent = normalizeEvent(`DEMO-EVENT-LOCAL-${Date.now()}`, {
        employeeId: validation.normalized.employeeId,
        employeeIdNormalized: validation.normalized.employeeIdNormalized,
        employeeName,
        eventType,
        eventTypeLabel: selectedType.label,
        status: 'pending_operation_review',
        startDate: validation.normalized.startDate,
        endDate: validation.normalized.endDate,
        durationDays: validation.normalized.durationDays,
        shift: validation.normalized.shift,
        area: area === 'all' ? normalizeEventAreaKey(selectedEmployee?.area || 'other') : area,
        reason: validation.normalized.reason,
        notes: validation.normalized.notes,
        createdAt: new Date().toISOString(),
        createdByName: user?.fullName || user?.employeeName || 'Demo Line Manager',
      });
      resetForm();
      onSaved?.(createdEvent);
      return;
    }

    try {
      setSaving(true);
      const now = Timestamp.now();
      const closure = closureForEventType(eventType);
      const employeeName = selectedEmployee.employeeName || selectedEmployee.employeeId;
      const eventArea = area === 'all' ? normalizeEventAreaKey(selectedEmployee?.area || 'other') : area;
      const payload = {
        employeeId: validation.normalized.employeeId,
        employeeIdNormalized: validation.normalized.employeeIdNormalized,
        employeeName,
        employeeEmail: selectedEmployee.employeeEmail || '',
        lineManagerId: selectedEmployee.lineManagerId || '',
        lineManagerName: selectedEmployee.lineManagerName || '',
        eventType,
        eventTypeLabel: selectedType.label,
        status: 'pending_operation_review',
        startDate: validation.normalized.startDate,
        endDate: validation.normalized.endDate,
        affectedDates: affectedDateKeys(validation.normalized.startDate, validation.normalized.durationDays),
        durationDays: validation.normalized.durationDays,
        shift: validation.normalized.shift,
        area: eventArea,
        originalShiftCode: originalShiftCode.trim() || selectedEmployee.shiftCode || '',
        newShiftCode: newShiftCode.trim(),
        code: validation.normalized.code,
        hours: validation.normalized.hours,
        reason: validation.normalized.reason,
        notes: validation.normalized.notes,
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
      const createdRef = await addDoc(collection(db, 'shiftEvents'), payload);
      const createdEvent = normalizeEvent(createdRef.id, payload);
      resetForm();
      onSaved?.(createdEvent);
    } catch (err) {
      console.log('Shift event save error:', err);
      Alert.alert('Save failed', 'Could not save this event.');
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    const initialStart = parseIsoDate(riyadhDateKey());
    initialStartIsoRef.current = riyadhDateKey();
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
    setTouchedFields(new Set());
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

  function advanceStep() {
    const fieldsByStep = [
      ['eventType'],
      ['startDate', 'durationDays'],
      ['employeeId'],
      ['reason', 'code', 'hours'],
    ];
    setTouchedFields((current) => new Set([...current, ...(fieldsByStep[step] || [])]));
    goToStep(Math.min(4, step + 1));
  }

  function goToStep(nextStep: number) {
    if (nextStep === 2 && step !== 2 && visible && !demo) {
      void loadSuggestions();
    }
    setStep(nextStep);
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
              <TouchableOpacity key={label} style={[s.stepDot, step === index && s.stepDotActive]} onPress={() => goToStep(index)} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
                <Text style={[s.stepText, step === index && s.stepTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView
            style={s.sheetScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            contentContainerStyle={{ paddingBottom: 12 }}
          >
            {step === 0 && (
              <>
                <View style={s.optionGrid}>
                  {PRODUCTION_EVENT_TYPES.map((item) => (
                    <TouchableOpacity key={item.key} style={[s.typeTile, eventType === item.key && s.typeTileActive]} onPress={() => setEventType(item.key)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                      <Ionicons name={item.icon as any} size={22} color={eventType === item.key ? colors.coral : colors.mutedText} />
                      <Text style={s.typeTileText}>{item.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <InlineFieldError message={fieldError('eventType')} />
              </>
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
                <InlineFieldError message={fieldError('startDate')} />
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
                <SemanticTextInput
                  semanticType="number"
                  minimum={1}
                  step={1}
                  style={s.input}
                  value={durationDays}
                  keyboardType="number-pad"
                  onChangeText={setDurationDays}
                  onBlur={() => setTouchedFields((current) => new Set([...current, 'durationDays']))}
                  placeholder="1"
                  placeholderTextColor={colors.mutedText}
                />
                <InlineFieldError message={fieldError('durationDays')} />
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
                  {EVENT_AREA_OPTIONS.map((item) => <SegmentButton key={item.key} label={item.label} active={area === item.key} onPress={() => setArea(item.key as AreaKey)} />)}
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
                        onChangeText={(value) => {
                          employeeLookupSequenceRef.current += 1;
                          setEmployeeLookup(value);
                        }}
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
                    <InlineFieldError message={fieldError('employeeId')} />
                  </>
                )}
                {!showEmployeeSearch && <InlineFieldError message={fieldError('employeeId')} />}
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
                    <InlineFieldError message={fieldError('code')} />
                    <Text style={s.inputLabel}>Hours</Text>
                    <SemanticTextInput semanticType="number" minimum={0} step="0.25" style={s.input} value={hours} onChangeText={setHours} placeholder="0.00" placeholderTextColor={colors.mutedText} keyboardType="decimal-pad" />
                    <InlineFieldError message={fieldError('hours')} />
                  </>
                )}
                <Text style={s.inputLabel}>Reason</Text>
                <TextInput style={[s.input, s.textArea]} value={reason} onChangeText={setReason} placeholder="Short reason" placeholderTextColor={colors.mutedText} multiline />
                <InlineFieldError message={fieldError('reason')} />
                <Text style={s.inputLabel}>Notes</Text>
                <TextInput style={[s.input, s.textArea]} value={notes} onChangeText={setNotes} placeholder="Optional notes" placeholderTextColor={colors.mutedText} multiline />
              </>
            )}

            {step === 4 && (
              <PremiumCard>
                <Text style={s.cardMiniTitle}>Review</Text>
                <FieldRow label="Type" value={selectedType.label} />
                <FieldRow label="Employee" value={selectedEmployee ? `${selectedEmployee.employeeName} (${selectedEmployee.employeeId})` : 'Not selected'} />
                <FieldRow label="Date" value={endIso ? `${formatHumanDate(startIso)} - ${formatHumanDate(endIso)}` : 'Incomplete'} />
                <FieldRow label="Duration" value={draftValidation.normalized ? `${draftValidation.normalized.durationDays} day(s)` : 'Incomplete'} />
                <FieldRow label="Shift" value={capitalize(shift)} />
                <FieldRow label="Area" value={formatArea(area === 'all' ? selectedEmployee?.area : area)} />
                <FieldRow label="Status after submit" value="Awaiting Operation Review" />
                {!draftValidation.valid && (
                  <View style={s.reviewErrors}>
                    <Text style={s.reviewErrorsTitle}>Complete these fields before submitting:</Text>
                    {Object.values(draftValidation.errors).map((message) => <Text key={message} style={s.fieldErrorText}>• {message}</Text>)}
                  </View>
                )}
                <Text style={s.reviewNote}>This event will be reflected in the schedule after you submit it.</Text>
              </PremiumCard>
            )}
          </ScrollView>

          <View style={s.sheetActions}>
            <TouchableOpacity style={s.secondaryButton} onPress={() => goToStep(Math.max(0, step - 1))} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
              <Text style={s.secondaryButtonText}>Back</Text>
            </TouchableOpacity>
            {step < 4 ? (
              <TouchableOpacity style={s.primaryButton} onPress={advanceStep} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <Text style={s.primaryButtonText}>Next</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[s.primaryButton, (!draftValidation.valid || saving) && s.buttonDisabled]} onPress={saveEvent} disabled={saving || !draftValidation.valid} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryButtonText}>Submit Event</Text>}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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

function SummaryItem({ label, value }: { label: string; value: number | string }) {
  return (
    <View style={s.summaryItem}>
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function InlineFieldError({ message }: { message?: string }) {
  return message ? <Text style={s.fieldErrorText}>{message}</Text> : null;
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

function setBoundedLocalCache<T>(cache: Map<string, T>, key: string, value: T, limit: number) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > limit) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

async function loadScopedEmployeeSuggestions(
  { eventType, startDate, shift, area }: { eventType: string; startDate: string; shift: ShiftKey; area: AreaKey },
  loadCoverage: (date: string, rosterType: string) => Promise<any | null> = getCoverageDoc,
) {
  const targetSlots = [{ date: startDate, shift, sourceLabel: 'Selected shift' }];

  const rows: EmployeeOption[] = [];
  for (const slot of targetSlots) {
    const docs = await Promise.all(rosterTypesForArea(area).map((rosterType) => loadCoverage(slot.date, rosterType)));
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
  const normalized = normalizeCanonicalEmployeeId(employeeId);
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
      normalizeCanonicalEmployeeId(member?.employeeId || member?.employeeIdNormalized),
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

function makeDemoEvents(date: string): ShiftEvent[] {
  return [
    normalizeEvent('demo-event-1', {
      employeeId: 'DEMO-0001',
      employeeName: 'Demo Employee 01',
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
      employeeId: 'DEMO-0002',
      employeeName: 'Demo Employee 02',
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
      employeeId: 'DEMO-0101',
      employeeName: 'Demo Operations Contact',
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
      employeeId: 'DEMO-0201',
      employeeName: 'Demo Trainer',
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
      employeeId: 'DEMO-0301',
      employeeName: 'Demo Employee 03',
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
      employeeId: 'DEMO-0401',
      employeeName: 'Demo Employee 04',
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

function dedupeEmployees(rows: EmployeeOption[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${normalizeCanonicalEmployeeId(row.employeeId)}|${row.sourceDate}|${row.sourceShift}`;
    if (!row.employeeId || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
  eventFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.lightBorder },
  eventFootText: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '800' },
  actionNeededText: { color: colors.coral, fontSize: 11, fontWeight: '900' },
  rangeLabel: { color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', marginTop: 8 },
  searchInput: { minHeight: 48, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 12 },
  summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  summaryItem: { flex: 1, minHeight: 76, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', padding: 8, ...shadow.soft },
  summaryValue: { color: colors.text, fontSize: 24, fontWeight: '900' },
  summaryLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 3, textAlign: 'center' },
  fieldErrorText: { color: colors.red, fontSize: 12, lineHeight: 17, fontWeight: '800', marginTop: 6 },
  reviewErrors: { marginTop: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.red, backgroundColor: colors.redSoft, padding: 12 },
  reviewErrorsTitle: { color: colors.red, fontSize: 13, lineHeight: 18, fontWeight: '900', marginBottom: 4 },
  buttonDisabled: { opacity: 0.45 },
  retryButton: { minHeight: 46, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  retryButtonText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  loadMoreButton: { minHeight: 52, borderRadius: 18, borderWidth: 1, borderColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginBottom: 12, backgroundColor: '#fff' },
  loadMoreText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  customRangeSheet: { backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  deepLinkBadge: { alignSelf: 'flex-start', marginTop: 7, borderRadius: 999, backgroundColor: colors.coralSoft, color: colors.coral, paddingHorizontal: 10, paddingVertical: 5, fontSize: 11, fontWeight: '900' },
  includeCancelledRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  includeCancelledText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  sheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  sheetScroll: { flex: 1, minHeight: 0 },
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
  sheetActions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectButtonText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  detailsHead: { marginBottom: 8 },
});
