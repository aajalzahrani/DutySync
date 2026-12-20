import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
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
  TextInput as NativeTextInput,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from './components/SemanticDateTimePicker';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import SemanticTextInput from './components/SemanticTextInput';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  startAt,
  endAt,
  query,
  where,
} from 'firebase/firestore';

import { auth, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import ActingChairpersonField, { MANPOWER_ACTING_FORM_ENABLED, MANPOWER_ACTING_ABSENCE_TYPES, useChairpersonAssignments, resolveChairpersonDepartment, type ActingChairpersonChoice } from './manpower/ActingChairpersonField';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import { EmptyBox, FieldRow, PremiumCard, formatHumanDate, roleKey, useDutySyncUI } from './DutySyncUI';
import AdaptiveGrid from './components/AdaptiveGrid';
import { loadManagedEmployeeIds, refreshManagedEmployeeIds } from './managerScope';
import { classifyScheduleCode, isOrienteeCode as isCanonicalOrienteeCode } from './scheduleCodeContract';
import { isDemoUser } from './demoData';
import { dispatchDemoAction, getDemoState } from './demo/demoStore';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { publishCoverageEventLinkResult } from './timeBalance/coverageEventLinkSession';
import { useAppSession } from './session/AppSessionContext';
import { useRoster } from './useRoster';
import {
  actingSupervisorAreaLabel,
  actingSupervisorPhaseLabel,
  formatActingSupervisorExpiry,
  isActingSupervisorSlotAllowed,
  type ActingSupervisorAccess,
} from './actingSupervisor/actingSupervisorAccess';
import { useActingSupervisorAccess } from './actingSupervisor/useActingSupervisorAccess';
import { lookupActingSupervisorEventEmployee, validateActingSupervisorWrite } from './actingSupervisor/actingSupervisorServer';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import {
  DEFAULT_EVENT_FILTERS,
  EVENT_AREA_OPTIONS,
  LEAVE_EVENT_TYPES,
  SUPPORT_EVENT_TYPES,
  type EventDateRange,
  type EventDecision,
  type EventSection,
  type EventFilters,
  type EventRangePreset,
  type ShiftEvent,
} from './events/eventTypes';
import {
  EVENT_TYPE_OPTIONS as PRODUCTION_EVENT_TYPES,
  normalizeEmployeeId as normalizeCanonicalEmployeeId,
  normalizeEvent,
} from './events/eventTypes';
import { normalizeExactEmployeeSearch, normalizeIndexedEmployeeSearchId } from './events/eventQueryPagination';
import { loadAdministrativeClosureStates } from './events/historicalAdministrativeOverlay';
import { loadProgressivePendingFeed } from './events/progressivePendingFeed';
import { DIAGNOSTICS_RUNTIME_ALLOWED } from './events/diagnosticsRuntimeGate';
import {
  EVENT_NAME_SEARCH_RESULT_LIMIT,
  employeeNameSearchPrefix,
  normalizeEmployeeNameResult,
  type EmployeeNameSearchResult,
} from './events/eventEmployeeNameSearch';
import {
  affectedDateKeys,
  eventOverlapsRange,
  eventDateRangeLabel,
  resolveEventRange,
  millisecondsUntilNextOperationalBoundary,
  riyadhOperationalContext,
  type EventsOperationalContext,
} from './events/eventDateRange';
import {
  activeTodayCount,
  applyEventFilters,
  dedupeEvents,
  eventOperationalSlotForSection,
  operationalSlotOrdinal,
  selectEventsForSection,
  selectUnderReviewEvents,
  sortHistoryEvents,
  sortOperationalEvents,
  sortPendingEvents,
  updateTodayEventCache,
  type EventOperationalSlot,
  type TodayEventCache,
} from './events/eventFilters';
import {
  applyEventDecisionTransaction,
  completeEventFollowUpTransaction,
  closeEventOperationTransaction,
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
  canAmendEvent as canAmendProductionEvent,
  canCancelEvent as canCancelProductionEvent,
  canCompleteEventFollowUp,
  canOperationCloseEvent,
  canTakeEventAction,
  canReadEvent,
  canViewEvent,
  createEventActionGuard,
  createEventDeepLinkGuard,
  initialEventWorkflowState,
  isActionableEvent,
  isOwnerOrOperation,
  resolveDeepLinkedEvent,
  selectActionableEvents,
} from './events/eventWorkflow';
import {
  isEventCreationAccessMutationCode,
  resolveEventPrefillAccess,
} from './events/eventCreationAccess';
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
import { loadEmployeeRosterScheduleContext, loadEventScheduleContext, type EventScheduleContext, type EffectiveEmployeeAssignment } from './events/eventScheduleContext';
import { buildAssignableShiftCodeTargets, isNoOpCodeChange, selectAvailableShiftCodeTargets, selectCodeChangeEligibilityAssignments, shiftCodeAreaLabel, type ShiftCodeTarget } from './events/shiftCodeAvailability';
import { eventExperienceColors, eventShiftIdentityColors } from './events/eventExperienceTokens';
import { EventCard } from './events/components/EventCard';
import {
  EVENT_BULK_LIMIT,
  EVENT_BULK_LABELS,
  shouldOfferEventBulkRetry,
  eventBulkActionIntersection,
  eventBulkRequestItems,
  type EventBulkAction,
} from './events/eventBulkActions';
import {
  bulkMutateOperationalShiftEvents,
  type BulkEventMutationItem,
} from './events/shiftEventMutation';
import { EventDetailsModal } from './events/components/EventDetailsModal';
import NewEventEmployeeSearch from './events/components/NewEventEmployeeSearch';
import ExistingEventEmployeeDirectorySearch from './events/components/ExistingEventEmployeeDirectorySearch';
import { EventsFilterModal } from './events/components/EventsFilterModal';
import { EventsPeriodSelector } from './events/components/EventsPeriodSelector';
import {
  amendOperationalShiftEvent,
  createOperationalShiftEvent,
  previewOperationalTraineeCoverage,
  ShiftEventOperationalMutationError,
  type TraineeCoverageCandidate,
  type TraineeCoveragePreviewItem,
  type TraineeCoveragePreviewResponse,
} from './events/shiftEventMutation';

type PendingEventBulkRequest = {
  batchId: string;
  bulkAction: EventBulkAction;
  items: BulkEventMutationItem[];
};
type EventBulkFailure = { eventId: string; employeeName: string; reason: string };
type EventBulkOutcome = { completed: number; needsAttention: number; failures: EventBulkFailure[] };

function bulkFailureMessage(reason: string) {
  if (reason === 'stale_revision') return 'Changed — please refresh';
  if (reason === 'not_ready') return 'Not ready yet';
  if (reason === 'not_allowed' || reason === 'scope_denied') return 'This action is not available';
  if (reason === 'not_found') return 'Event unavailable';
  return 'Please review this Event';
}

function newEventBulkId() {
  return `events_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

type ShiftKey = 'day' | 'night';
type AreaKey = 'all' | 'cc' | 'gc' | 'er' | 'cctt_bronch' | 'ambulatory' | 'admin' | 'education' | 'other';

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

type EventEmployeeLookupContext = Readonly<{
  actingSupervisorAccess?: ActingSupervisorAccess | null;
  startDate?: string;
  shift?: ShiftKey;
}>;

const DATE_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };

function defaultEventSectionForRole(role: string): EventSection {
  return role === 'owner' || role === 'operation' ? 'pending' : role === 'line_manager' ? 'review' : 'events';
}

type EventTimelineRelation = 'current' | 'earlier' | 'upcoming' | 'history';
type EventTimelineRow =
  | { kind: 'event'; key: string; item: ShiftEvent }
  | { kind: 'slot'; key: string; slot: EventOperationalSlot; relation: EventTimelineRelation };

function formatOperationalTimelineDate(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return serviceDate;
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function buildOperationalTimelineRows(
  rows: ShiftEvent[],
  section: EventSection,
  context: EventsOperationalContext,
): EventTimelineRow[] {
  const timelineSection = section === 'history' ? 'history' : 'events';
  const currentOrdinal = operationalSlotOrdinal(context);
  const output: EventTimelineRow[] = [];
  let previousSlotKey = '';

  for (const item of rows) {
    const slot = eventOperationalSlotForSection(item, timelineSection, context);
    if (slot) {
      const slotKey = `${slot.serviceDate}:${slot.shift}`;
      if (slotKey !== previousSlotKey) {
        const slotOrdinal = operationalSlotOrdinal(slot);
        const relation: EventTimelineRelation = section === 'history'
          ? 'history'
          : slotOrdinal === currentOrdinal
            ? 'current'
            : slotOrdinal < currentOrdinal
              ? 'earlier'
              : 'upcoming';
        output.push({ kind: 'slot', key: `slot:${slotKey}:${relation}`, slot, relation });
        previousSlotKey = slotKey;
      }
    }
    output.push({ kind: 'event', key: `event:${item.id}`, item });
  }

  return output;
}

// Emergency recovery of the already-live employee-directory selection path.
// This does NOT enable the unproven certified-search bridge or change imports.
const B137_EXISTING_EVENT_DIRECTORY_RECOVERY = true;

export default function EventsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const ui = useDutySyncUI();
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const tabContentBottom = route?.name === 'EventsTab' && !isPortalPresentation
    ? getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true })
    : 32;
  const currentRole = roleKey(user?.role);
  const actorUid = String(auth.currentUser?.uid || session.currentUser?.uid || user?.uid || '');
  const demo = isDemoUser(user);
  const actingSupervisorRequested = !demo && currentRole === 'employee' && route?.params?.actingSupervisor === true;
  const actingEmployeeId = session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '';
  const {
    loading: actingRosterLoading,
    items: actingRosterItems,
  } = useRoster(actingSupervisorRequested ? actingEmployeeId : '', { includePreviousOperationalDay: true });
  const actingSupervisorAccess = useActingSupervisorAccess(actingRosterItems, actingSupervisorRequested);
  const canOpenEvents = demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canCreateEvent = !session.isViewAsActive && (demo || ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole) || (!!actingSupervisorAccess && actingSupervisorRequested));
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
  const nameSearchSequenceRef = useRef(0);
  const actionGuardRef = useRef(createEventActionGuard());
  const screenMountedRef = useRef(true);
  const eventDiagnosticsEnabledRef = useRef(false);
  const eventDiagnosticSequenceRef = useRef(0);
  const activeEventActionRef = useRef<EventDiagnosticAction>('');

  const [rangeEvents, setRangeEvents] = useState<ShiftEvent[]>([]);
  const [todayCache, setTodayCache] = useState<TodayEventCache>({ events: [], authoritative: false });
  const [operationalContext, setOperationalContext] = useState<EventsOperationalContext>(() => riyadhOperationalContext());
  const initialSection = defaultEventSectionForRole(currentRole);
  const [pendingEvents, setPendingEvents] = useState<ShiftEvent[]>([]);
  const [section, setSection] = useState<EventSection>(initialSection);
  const [rangePreset, setRangePreset] = useState<EventRangePreset>('today');
  const [range, setRange] = useState<EventDateRange>(() => resolveEventRange('today'));
  const [customStart, setCustomStart] = useState(range.startDate);
  const [customEnd, setCustomEnd] = useState(range.endDate);
  const [customPicker, setCustomPicker] = useState<'start' | 'end' | null>(null);
  const [filters, setFilters] = useState<EventFilters>({ ...DEFAULT_EVENT_FILTERS });
  const [exactSearchEmployeeId, setExactSearchEmployeeId] = useState('');
  const [selectedNameSearch, setSelectedNameSearch] = useState<EmployeeNameSearchResult | null>(null);
  const [nameSearchMatches, setNameSearchMatches] = useState<EmployeeNameSearchResult[]>([]);
  const [nameSearchLoading, setNameSearchLoading] = useState(false);
  const [nameSearchMessage, setNameSearchMessage] = useState('');
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [loading, setLoading] = useState(canOpenEvents);
  const [pendingLoading, setPendingLoading] = useState(initialSection === 'pending' && canOpenEvents && isOwnerOrOperation(currentRole));
  const [pendingLoaded, setPendingLoaded] = useState(canOpenEvents && !isOwnerOrOperation(currentRole));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [pendingError, setPendingError] = useState('');
  const [scopeError, setScopeError] = useState('');
  const [managedEmployeeIds, setManagedEmployeeIds] = useState<string[]>([]);
  const [scopeReady, setScopeReady] = useState(true);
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
  const [eventToAmend, setEventToAmend] = useState<ShiftEvent | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<ShiftEvent | null>(null);
  const [bulkSelectionMode, setBulkSelectionMode] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkConfirmAction, setBulkConfirmAction] = useState<EventBulkAction | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkRunGuardRef = useRef(false);
  const [bulkRetryRequest, setBulkRetryRequest] = useState<PendingEventBulkRequest | null>(null);
  const [bulkMessage, setBulkMessage] = useState('');
  const [bulkOutcome, setBulkOutcome] = useState<EventBulkOutcome | null>(null);
  const eventCreationAllowedEmployeeIds = actingSupervisorRequested && Array.isArray(route?.params?.actingAllowedEmployeeIds)
    ? route.params.actingAllowedEmployeeIds
    : undefined;
  const eventCreationAllowedEmployeeIdsKey = Array.isArray(eventCreationAllowedEmployeeIds)
    ? eventCreationAllowedEmployeeIds.map(normalizeCanonicalEmployeeId).filter(Boolean).sort().join('|')
    : '';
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

  // Date/advanced-filter changes can also clear the search field. Never
  // keep a previous exact employee ID pinned behind a cleared text input.
  useEffect(() => {
    if (exactSearchEmployeeId && normalizeIndexedEmployeeSearchId(filters.search) !== exactSearchEmployeeId) {
      setExactSearchEmployeeId('');
      setSelectedNameSearch(null);
    }
  }, [filters.search, exactSearchEmployeeId]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNextBoundary = () => {
      timer = setTimeout(() => {
        if (disposed) return;
        const next = riyadhOperationalContext();
        setOperationalContext((current) => current.serviceDate === next.serviceDate && current.shift === next.shift ? current : next);
        scheduleNextBoundary();
      }, millisecondsUntilNextOperationalBoundary());
    };
    scheduleNextBoundary();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (rangePreset === 'custom') return;
    const next = resolveEventRange(rangePreset);
    setRange((current) => current.startDate === next.startDate && current.endDate === next.endDate && current.preset === next.preset ? current : next);
  }, [operationalContext.serviceDate, rangePreset]);

  useEffect(() => {
    const sessionIdentity = [
      actorUid,
      currentRole,
      normalizeCanonicalEmployeeId(user?.employeeId),
      demo ? 'demo' : 'live',
      session.isViewAsActive ? 'view-as' : 'direct',
    ].join('|');
    if (sessionIdentityRef.current !== sessionIdentity) {
      sessionCacheRef.current.clear();
      sessionIdentityRef.current = sessionIdentity;
      eventDiagnosticsEnabledRef.current = false;
      setEventDiagnosticsEnabled(false);
      setEventDiagnosticTrace([]);
      setSection(defaultEventSectionForRole(currentRole));
      setExactSearchEmployeeId('');
      nameSearchSequenceRef.current += 1;
      setSelectedNameSearch(null);
      setNameSearchMatches([]);
      setNameSearchMessage('');
      setNameSearchLoading(false);
      setFilters({ ...DEFAULT_EVENT_FILTERS });
      setBulkSelectionMode(false);
      setBulkSelectedIds([]);
      setBulkConfirmAction(null);
      setBulkRetryRequest(null);
      setBulkOutcome(null);
      setBulkMessage('');
    }
    rangeLoadSequenceRef.current += 1;
    pendingLoadSequenceRef.current += 1;
    deepLinkSequenceRef.current += 1;
    deepLinkGuardRef.current = createEventDeepLinkGuard();
    latestRangeKeyRef.current = '';
    setRangeEvents([]);
    setTodayCache({ events: [], authoritative: false });
    setPendingEvents([]);
    setPendingLoaded(canOpenEvents && !isOwnerOrOperation(currentRole));
    setPendingLoading(defaultEventSectionForRole(currentRole) === 'pending' && canOpenEvents && isOwnerOrOperation(currentRole));
    setPendingError('');
    setRangeCanLoadMore(false);
    setPendingCanLoadMore(false);
    setScopeError('');
    // Global operational read scope remains independent of action authority.
    // Do not make the pending Event feed depend on separate Directory hierarchy.
    setManagedEmployeeIds([]);
    setScopeReady(true);

  }, [actorUid, currentRole, demo, user?.employeeId, session.isViewAsActive]);

  useEffect(() => {
    // Global read does not depend on the separate manager decision scope.
    // The native action queue needs only its pending dataset. Defer the
    // independent range page until browsing starts; portal summaries still
    // require it immediately.
    if (section === 'pending' && !isPortalPresentation) return;
    void loadRangeDataset(false, 'reset');
  }, [section, isPortalPresentation, range.startDate, range.endDate, currentRole, user?.employeeId, exactSearchEmployeeId]);

  useEffect(() => {
    if (section !== 'pending' || currentRole === 'supervisor' || !scopeReady) return;
    void loadPendingDataset(false, 'reset');
  }, [section, currentRole, user?.employeeId, scopeReady, managedEmployeeIds.join('|'), operationalContext.serviceDate, operationalContext.shift, exactSearchEmployeeId]);

  useEffect(() => {
    if (!canCreateEvent || !eventPrefill) return;
    const key = makeEventPrefillKey(eventPrefill);
    if (openedPrefillKey.current === key) return;
    const access = resolveEventPrefillAccess({
      employeeId: eventPrefill?.employeeId,
      allowedEmployeeIds: eventCreationAllowedEmployeeIds,
      scopeReady: true,
    });
    if (access.pending) return;
    openedPrefillKey.current = key;
    if (!access.allowed) {
      navigation?.setParams?.({ eventPrefill: undefined });
      Alert.alert('Employee unavailable', access.message);
      return;
    }
    setNewEventSessionKey((value) => value + 1);
    setNewVisible(true);
  }, [canCreateEvent, eventPrefill, eventCreationAllowedEmployeeIdsKey]);

  useEffect(() => {
    if (!eventPrefill) openedPrefillKey.current = '';
  }, [eventPrefill]);

  useEffect(() => {
    if (!requestedEventId || requestedEventId.includes('/') || deepLinkGuardRef.current.has(requestedEventId)) return;
    if (!deepLinkGuardRef.current.consume(requestedEventId)) return;
    navigation?.setParams?.({ eventId: undefined });
    void openDeepLinkedEvent(requestedEventId);
  }, [requestedEventId, currentRole]);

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
        canAccess: (event) => canReadEvent(event, currentRole),
      });
      if (sequence !== deepLinkSequenceRef.current) return;
      if (result.state === 'opened' && result.event) {
        const [verified] = await loadAdministrativeClosureStates([result.event as ShiftEvent]);
        if (sequence !== deepLinkSequenceRef.current) return;
        setActionMessage('');
        openEventDetails(verified, true);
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
    setEventToAmend(null);
    openedPrefillKey.current = '';
    if (route?.params?.eventPrefill) {
      navigation?.setParams?.({ eventPrefill: undefined });
    }
    setNewEventSessionKey((value) => value + 1);
    setNewVisible(true);
  }

  function closeNewEventModal() {
    setNewVisible(false);
    setEventToAmend(null);
    if (route?.params?.eventPrefill) {
      navigation?.setParams?.({ eventPrefill: undefined });
    }
    if (actingSupervisorRequested) {
      navigation?.goBack?.();
    }
  }

  function scopedLoadInput(pageSize: number) {
    return {
      exactEmployeeId: exactSearchEmployeeId,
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
      managedEmployeeIds: [],
      exactEmployeeId: exactSearchEmployeeId,
      dataset: 'range',
      range: targetRange,
    });
  }

  function pendingDatasetKey() {
    return buildEventDatasetCacheKey({
      role: currentRole,
      userEmployeeId: String(user?.employeeId || '').trim(),
      managedEmployeeIds,
      exactEmployeeId: exactSearchEmployeeId,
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
      operationalContext,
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
      const rows = loadPersistentDemoShiftEvents(targetRange.startDate);
      setRangeEvents((current) => mode === 'more' ? current : rows);
      setTodayCache((current) => updateTodayEventCache(current, {
        range: targetRange,
        page: rows,
        mode,
        canLoadMore: false,
        operationalContext,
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
      const verifiedRangeEvents = await loadAdministrativeClosureStates(rangeResult.events);
      const entry = {
        key,
        dataset: 'range' as const,
        range: targetRange,
        pagination: rangeResult.pagination,
        canLoadMore: rangeResult.canLoadMore,
        events: mode === 'more' && previous
          ? dedupeEvents([...previous.events, ...verifiedRangeEvents])
          : verifiedRangeEvents,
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
      if (sequence === rangeLoadSequenceRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  async function loadPendingDataset(asRefresh = false, mode: 'reset' | 'more' = 'reset') {
    function clearPendingDataset() {
      pendingLoadSequenceRef.current += 1;
      setPendingEvents([]);
      setPendingCanLoadMore(false);
      setPendingLoaded(canOpenEvents);
      setPendingError('');
      setPendingLoading(false);
      setLoadingMore(false);
    }
    // Preserve the explicit access/Supervisor boundary, then enforce action authority.
    if (!canOpenEvents || currentRole === 'supervisor') {
      clearPendingDataset();
      return;
    }
    if (!isOwnerOrOperation(currentRole)) {
      clearPendingDataset();
      return;
    }
    if (demo) {
      const rows = loadPersistentDemoShiftEvents(range.startDate);
      setPendingEvents(rows.filter((event) => canTakeEventAction(event as any, currentRole, user?.employeeId, managedEmployeeIds)));
      setPendingLoaded(true);
      setPendingLoading(false);
      return;
    }
    const key = pendingDatasetKey();
    const cached = sessionCacheRef.current.getPending(key);
    // Sidecar writes are independent of shiftEvents; refetch on tab visits.
    if (mode === 'reset' && !asRefresh && cached) {
      sessionCacheRef.current.invalidatePending(key);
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
      // Indexed first lane shows current workflow actions before historical A.
      // The canonical query is kept as a complete fallback; neither missing
      // closure evidence nor a 14->15 night shift can be silently discarded.
      const result = await sessionCacheRef.current.coalesce(requestKey, () =>
        loadProgressivePendingFeed({
          previousPagination: mode === 'more' ? previous?.pagination : null,
          knownEventIds: mode === 'more' ? previous?.events.map(item => item.id) : [],
          pageSize: EVENT_PENDING_PAGE_SIZE,
          maxPages: 3,
          load: (pendingLane, pagination) => loadPendingReviewEvents({
            ...scopedLoadInput(EVENT_PENDING_PAGE_SIZE),
            pagination,
            pendingLane,
          }),
          select: async events => {
            const verified = await loadAdministrativeClosureStates(events);
            return sortPendingEvents(
              selectActionableEvents(verified, currentRole, user?.employeeId, managedEmployeeIds),
              operationalContext,
            );
          },
        })
      );
      if (sequence !== pendingLoadSequenceRef.current) return;
      const actionable = result.events as ShiftEvent[];
      const entry = {
        key,
        dataset: 'pending' as const,
        pagination: result.pagination,
        canLoadMore: result.canLoadMore,
        events: mode === 'more' && previous
          ? sortPendingEvents(dedupeEvents([...previous.events, ...actionable]), operationalContext)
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
      if (sequence === pendingLoadSequenceRef.current) {
        setPendingLoading(false);
        setLoadingMore(false);
      }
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

  function selectSection(next: EventSection) {
    setSection(next);
    if (next === 'history' || next === 'upcoming' || next === 'events') {
      const preset = next === 'history' ? 'previous_30' : next === 'upcoming' ? 'next_7' : 'today';
      setRangePreset(preset);
      setRange(resolveEventRange(preset));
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
    if (session.isViewAsActive || (decision !== 'cancel' && !canTakeEventAction(item, currentRole, user?.employeeId, managedEmployeeIds)) || !actionGuard.acquire(item.id)) {
      recordEventDiagnostic('guard blocked duplicate action', '', decision);
      updateEventDetailsRoute(item.id, {
        actionMessage: 'This action is already in progress.',
        actionOutcome: 'error',
      });
      return false;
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
        dispatchDemoAction({ type: 'upsert_shift_event', event: updatedEvent as any });
        const patchLocal = (rows: ShiftEvent[]) => rows.map((row) =>
          row.id === item.id ? updatedEvent : row);
        setRangeEvents(patchLocal);
        setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
        setPendingEvents((rows) => patchLocal(rows).filter((event) => canTakeEventAction(event as any, currentRole, user?.employeeId, managedEmployeeIds)));
        setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
        updateEventDetailsRoute(item.id, {
          event: updatedEvent,
          canReview: false,
          canCancel: canCancelProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
          canAmend: canAmendProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
          actionMessage: 'Event updated.',
          actionOutcome: 'success',
        });
        recordEventDiagnostic('UI state committed', 'demo local action', decision);
        return true;
      }
      recordEventDiagnostic('Server call started', '', decision);
      const result = await applyEventDecisionTransaction({
        eventId: item.id,
        expectedStatus: item.status,
        expectedRevision: Math.max(1, Number(item.operationalRevision) || 1),
        decision,
        actor: {
          employeeId: String(user?.employeeId || '').trim(),
          name: String(user?.fullName || user?.employeeName || '').trim(),
          role: currentRole,
        },
        managedEmployeeIds,
      });
      recordEventDiagnostic('Server call resolved', '', decision);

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
        return true;
      }

      setLoading(false);
      setPendingLoading(false);
      setLoadingMore(false);
      setRangeEvents(patchLocal);
      setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
      setPendingEvents((rows) => patchLocal(rows).filter((event) => canTakeEventAction(event as any, currentRole, user?.employeeId, managedEmployeeIds)));
      setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
      updateEventDetailsRoute(item.id, {
        event: updatedEvent,
        canReview: !demo && !session.isViewAsActive && isActionableEvent(updatedEvent as any, currentRole) && canTakeEventAction(updatedEvent, currentRole, user?.employeeId, managedEmployeeIds),
        canCancel: !demo && canCancelProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
        canAmend: !demo && canAmendProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
        canCompleteFollowUp: !demo && !session.isViewAsActive && canCompleteEventFollowUp(updatedEvent as any, currentRole) && canTakeEventAction(updatedEvent, currentRole, user?.employeeId, managedEmployeeIds),
        actionMessage: 'Event updated.',
        actionOutcome: 'success',
      });
      recordEventDiagnostic('UI state committed', 'decision result', decision);
      return true;
    } catch (err: any) {
      recordEventDiagnostic('Server call rejected', err instanceof EventDecisionError ? err.code : 'unclassified', decision);
      if (!screenMountedRef.current) {
        recordEventDiagnostic('UI state skipped because unmounted', 'error result', decision);
        return false;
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
      return false;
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

  async function performFollowUpCompletion(item: ShiftEvent) {
    const attendanceClosure = ['early_leave', 'late_coming'].includes(String(item.eventType || '').trim().toLowerCase())
      && String(item.status || '').trim().toLowerCase() === 'schedule_updated_pending_line_manager_closure';
    const actionGuard = actionGuardRef.current;
    if (session.isViewAsActive || !canTakeEventAction(item, currentRole, user?.employeeId, managedEmployeeIds) || !actionGuard.acquire(item.id)) {
      updateEventDetailsRoute(item.id, { actionMessage: 'This action is already in progress.', actionOutcome: 'error' });
      return false;
    }
    activeEventActionRef.current = 'follow_up';
    setActionInProgress(item.id);
    setActionMessage('');
    updateEventDetailsRoute(item.id, { actionInProgress: true, actionMessage: '', actionOutcome: 'idle' });
    recordEventDiagnostic('follow-up started', '', 'follow_up');
    try {
      let updatedEvent: ShiftEvent;
      if (demo) {
        updatedEvent = attendanceClosure ? {
          ...item,
          status: 'line_manager_closed',
          lineManagerClosedAt: new Date().toISOString(),
          lineManagerClosedByName: String(user?.fullName || user?.employeeName || '').trim(),
        } as ShiftEvent : {
          ...item,
          status: 'line_manager_followup_completed',
          followUpStatus: 'completed',
          hrEntryStatus: 'completed',
          followUpCompletedAt: new Date().toISOString(),
          followUpCompletedByName: String(user?.fullName || user?.employeeName || '').trim(),
        } as ShiftEvent;
      } else {
        const result = await completeEventFollowUpTransaction({
          eventId: item.id,
          expectedRevision: Math.max(1, Number(item.operationalRevision) || 1),
        });
        updatedEvent = result.event as ShiftEvent;
      }

      sessionCacheRef.current.invalidateInFlight();
      rangeLoadSequenceRef.current += 1;
      pendingLoadSequenceRef.current += 1;
      sessionCacheRef.current.patchEvent(item.id, updatedEvent);
      sessionCacheRef.current.removePendingEvent(item.id);

      const patchLocal = (rows: ShiftEvent[]) => rows.map((row) => row.id === item.id ? { ...row, ...updatedEvent } as ShiftEvent : row);
      if (screenMountedRef.current) {
        setRangeEvents(patchLocal);
        setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
        setPendingEvents((rows) => patchLocal(rows).filter((event) => canTakeEventAction(event as any, currentRole, user?.employeeId, managedEmployeeIds)));
        setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
        updateEventDetailsRoute(item.id, {
          event: updatedEvent,
          canReview: false,
          canCancel: !demo && canCancelProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
          canAmend: !demo && canAmendProductionEvent(updatedEvent as any, currentRole, user?.employeeId),
          canCompleteFollowUp: false,
          actionMessage: attendanceClosure ? 'Event closed.' : 'Follow-up complete.',
          actionOutcome: 'success',
        });
      }
      recordEventDiagnostic(attendanceClosure ? 'line manager closure completed' : 'follow-up completed', '', 'follow_up');
      return true;
    } catch (err: any) {
      const message = err instanceof EventDecisionError && err.code === 'conflict'
        ? 'This Event was already updated.'
        : err instanceof EventDecisionError && err.code === 'not_allowed'
          ? attendanceClosure ? 'This closure is no longer available.' : 'This follow-up is no longer available.'
          : attendanceClosure ? 'Could not close this Event. Please try again.' : 'Could not complete this follow-up. Please try again.';
      if (screenMountedRef.current) {
        setActionMessage(message);
        updateEventDetailsRoute(item.id, { actionMessage: message, actionOutcome: 'error' });
      }
      recordEventDiagnostic('follow-up failed', err instanceof EventDecisionError ? err.code : 'unclassified', 'follow_up');
      return false;
    } finally {
      actionGuard.release(item.id);
      activeEventActionRef.current = '';
      if (screenMountedRef.current) {
        setActionInProgress('');
        updateEventDetailsRoute(item.id, { actionInProgress: false });
      }
    }
  }

  async function performOperationClose(item: ShiftEvent) {
    if (demo || session.isViewAsActive || !canOperationCloseEvent(item, currentRole)) return false;
    if (!actionGuardRef.current.acquire(item.id)) return false;
    activeEventActionRef.current = 'operation_close';
    setActionInProgress(item.id);
    setActionMessage('');
    updateEventDetailsRoute(item.id, { actionInProgress: true, actionMessage: '', actionOutcome: 'idle' });
    try {
      const result = await closeEventOperationTransaction({
        eventId: item.id,
        expectedStatus: item.status,
        expectedRevision: Math.max(1, Number(item.operationalRevision) || 1),
      });
      const updatedEvent = result.event as ShiftEvent;
      sessionCacheRef.current.invalidateInFlight();
      rangeLoadSequenceRef.current += 1;
      pendingLoadSequenceRef.current += 1;
      sessionCacheRef.current.patchEvent(item.id, updatedEvent);
      sessionCacheRef.current.removePendingEvent(item.id);
      const patchLocal = (rows: ShiftEvent[]) => rows.map((row) => row.id === item.id ? updatedEvent : row);
      if (screenMountedRef.current) {
        setRangeEvents(patchLocal);
        setPendingEvents((rows) => patchLocal(rows).filter((event) => canTakeEventAction(event, currentRole, user?.employeeId, managedEmployeeIds)));
        setTodayCache((current) => ({ ...current, events: patchLocal(current.events) }));
        setSelectedEvent((current) => current?.id === item.id ? updatedEvent : current);
        updateEventDetailsRoute(item.id, {
          event: updatedEvent,
          canReview: false,
          canOperationClose: false,
          actionMessage: 'Event closed.',
          actionOutcome: 'success',
        });
      }
      return true;
    } catch (error) {
      const message = error instanceof EventDecisionError && error.code === 'conflict'
        ? 'This event has changed. Please refresh.'
        : 'Unable to close this event. Please try again.';
      if (screenMountedRef.current) {
        setActionMessage(message);
        updateEventDetailsRoute(item.id, { actionMessage: message, actionOutcome: 'error' });
      }
      return false;
    } finally {
      actionGuardRef.current.release(item.id);
      activeEventActionRef.current = '';
      if (screenMountedRef.current) {
        setActionInProgress('');
        updateEventDetailsRoute(item.id, { actionInProgress: false });
      }
    }
  }

  function handleSavedEvent(saved: ShiftEvent) {
    const coveragePrefill = String(eventPrefill?.source || '').trim().toLowerCase() === 'time_balance_coverage';
    const isAmendment = !!eventToAmend && eventToAmend.id === saved.id;
    const pendingEligible = canTakeEventAction(saved as any, currentRole, user?.employeeId, managedEmployeeIds);
    if (isAmendment) {
      sessionCacheRef.current.clear();
      sessionCacheRef.current.setDirect(saved);
    } else {
      sessionCacheRef.current.addCreatedEvent(saved, pendingEligible);
    }
    setRangeEvents((rows) => eventOverlapsRange(saved, range)
      ? dedupeEvents([saved, ...rows.filter((item) => item.id !== saved.id)])
      : rows.filter((item) => item.id !== saved.id));
    setPendingEvents((rows) => pendingLoaded && pendingEligible
      ? sortPendingEvents(dedupeEvents([saved, ...rows.filter((item) => item.id !== saved.id)]), operationalContext)
      : rows.filter((item) => item.id !== saved.id));
    const serviceDate = operationalContext.serviceDate;
    setTodayCache((current) => {
      if (!current.authoritative) return current;
      const withoutSaved = current.events.filter((item) => item.id !== saved.id);
      return eventOverlapsRange(saved, { startDate: serviceDate, endDate: serviceDate })
        ? { ...current, events: dedupeEvents([saved, ...withoutSaved]) }
        : { ...current, events: withoutSaved };
    });
    setSelectedEvent((current) => current?.id === saved.id ? saved : current);
    if (coveragePrefill && saved.coverageClaimId && saved.coverageLinkMode === 'atomic_event') {
      publishCoverageEventLinkResult({
        claimId: saved.coverageClaimId,
        eventId: saved.id,
        eventRevision: saved.operationalRevision || 1,
      });
    }
    closeNewEventModal();
    if (coveragePrefill && saved.coverageClaimId && saved.coverageLinkMode === 'atomic_event') {
      navigation?.goBack?.();
    }
  }

  function openAmendEvent(item: ShiftEvent) {
    if (demo || session.isViewAsActive || !canAmendProductionEvent(item as any, currentRole, user?.employeeId)) return;
    setSelectedEvent(null);
    setOpenedFromNotification(false);
    setActionMessage('');
    setEventToAmend(item);
    setNewEventSessionKey((value) => value + 1);
    setNewVisible(true);
  }

  function openEventDetails(item: ShiftEvent, fromNotification = false) {
    setActionMessage('');
    setOpenedFromNotification(fromNotification);
    setDeepLinkState('idle');
    if (Platform.OS === 'ios') {
      setSelectedEvent(null);
      registerEventDetailsRoute({
        event: item,
        canReview: !demo && !session.isViewAsActive && isActionableEvent(item as any, currentRole) && canTakeEventAction(item, currentRole, user?.employeeId, managedEmployeeIds),
        canCancel: !demo && !session.isViewAsActive && canCancelProductionEvent(item as any, currentRole, user?.employeeId),
        canAmend: !demo && !session.isViewAsActive && canAmendProductionEvent(item as any, currentRole, user?.employeeId),
        canCompleteFollowUp: !demo && !session.isViewAsActive && canTakeEventAction(item, currentRole, user?.employeeId, managedEmployeeIds) && canCompleteEventFollowUp(item as any, currentRole),
        canOperationClose: !demo && !session.isViewAsActive && canOperationCloseEvent(item, currentRole),
        reviewMode: String(item.status || '') === 'pending_line_manager_approval' ? 'line_manager' : 'operation',
        openedFromNotification: fromNotification,
        runDecision: (latestEvent, decision) => performDecision(latestEvent, decision),
        runFollowUp: (latestEvent) => performFollowUpCompletion(latestEvent),
        runOperationClose: (latestEvent) => performOperationClose(latestEvent),
        runAmend: (latestEvent) => openAmendEvent(latestEvent),
      });
      navigation?.navigate?.('IosEventDetails', { eventId: item.id });
      return;
    }
    setSelectedEvent(item);
  }

  // Selection is scoped to the visible, loaded list. It cannot silently
  // carry hidden Events across a tab, filter, account or date change.
  useEffect(() => {
    setBulkSelectedIds([]);
    setBulkSelectionMode(false);
    setBulkConfirmAction(null);
    setBulkOutcome(null);
    setBulkMessage('');
  }, [section, range.startDate, range.endDate, filters, currentRole, session.isViewAsActive, user?.employeeId]);

  const sectionRows = useMemo(() => {
    if (section === 'pending') return sortPendingEvents(applyEventFilters(pendingEvents as any, filters), operationalContext) as ShiftEvent[];
    if (section === 'review') return applyEventFilters(selectUnderReviewEvents(rangeEvents, range, operationalContext) as any, filters) as ShiftEvent[];
    const ranged = selectEventsForSection(rangeEvents as any, section === 'history' ? 'history' : section === 'upcoming' ? 'upcoming' : 'events', range, operationalContext) as ShiftEvent[];
    const filtered = applyEventFilters(ranged as any, filters) as ShiftEvent[];
    return section === 'history'
      ? sortHistoryEvents(filtered as any, operationalContext) as ShiftEvent[]
      : sortOperationalEvents(filtered as any, range, operationalContext) as ShiftEvent[];
  }, [section, rangeEvents, pendingEvents, filters, range.startDate, range.endDate, operationalContext.serviceDate, operationalContext.shift]);

  const canBulkSelect = canOpenEvents && !demo && !session.isViewAsActive;
  const selectedBulkEvents = useMemo(() => {
    const byId = new Map<string, ShiftEvent>(sectionRows.map((event): [string, ShiftEvent] => [event.id, event]));
    return bulkSelectedIds.map((id) => byId.get(id)).filter((event): event is ShiftEvent => !!event);
  }, [sectionRows, bulkSelectedIds]);
  const eligibleBulkActions = useMemo(() =>
    selectedBulkEvents.length === bulkSelectedIds.length
      ? eventBulkActionIntersection(selectedBulkEvents, currentRole, String(user?.employeeId || ''), managedEmployeeIds)
      : [],
    [selectedBulkEvents, bulkSelectedIds.length, currentRole, user?.employeeId, managedEmployeeIds],
  );

  function applyExactEmployeeIdSearch() {
    const exact = normalizeExactEmployeeSearch(filters.search);
    if (!exact) return;
    nameSearchSequenceRef.current += 1;
    setNameSearchLoading(false);
    setNameSearchMatches([]);
    setNameSearchMessage('');
    setSelectedNameSearch(null);
    setExactSearchEmployeeId(exact);
  }

  async function findEmployeeByName() {
    const term = employeeNameSearchPrefix(filters.search);
    if (!term || !canOpenEvents || demo) return;
    const sequence = ++nameSearchSequenceRef.current;
    const sessionAtStart = sessionIdentityRef.current;
    setNameSearchLoading(true);
    setNameSearchMatches([]);
    setNameSearchMessage('');
    try {
      // Existing authenticated, read-only directory. Prefix-indexed, hard
      // limit 12; never scan shiftEvents or personnel source documents.
      const snap = await getDocs(query(
        collection(db, 'employeeDirectory'),
        orderBy('fullNameKey', 'asc'),
        startAt(term),
        endAt(`${term}\uf8ff`),
        limit(EVENT_NAME_SEARCH_RESULT_LIMIT),
      ));
      if (!screenMountedRef.current || sequence !== nameSearchSequenceRef.current
        || sessionAtStart !== sessionIdentityRef.current) return;
      const candidates = snap.docs
        .map((entry) => normalizeEmployeeNameResult(entry.id, entry.data()))
        .filter((entry): entry is EmployeeNameSearchResult => entry !== null);
      setNameSearchMatches(candidates);
      setNameSearchMessage(candidates.length ? '' : 'No names found. Try the first letters of a name.');
    } catch {
      if (sequence === nameSearchSequenceRef.current && screenMountedRef.current
        && sessionAtStart === sessionIdentityRef.current) {
        setNameSearchMessage('Name search is unavailable. Please try again.');
      }
    } finally {
      if (sequence === nameSearchSequenceRef.current && screenMountedRef.current
        && sessionAtStart === sessionIdentityRef.current) setNameSearchLoading(false);
    }
  }

  function selectEmployeeNameResult(employee: EmployeeNameSearchResult) {
    nameSearchSequenceRef.current += 1;
    setNameSearchMatches([]);
    setNameSearchMessage('');
    setNameSearchLoading(false);
    setSelectedNameSearch(employee);
    // Resolve a selected name to one exact identity before querying Events;
    // never treat a partial name match as an authorization or approval scope.
    setFilters((current) => ({ ...current, search: employee.employeeId }));
    setExactSearchEmployeeId(employee.employeeId);
  }

  function submitEventsSearch() {
    if (normalizeExactEmployeeSearch(filters.search)) applyExactEmployeeIdSearch();
    else void findEmployeeByName();
  }

  function showMyEvents() {
    const employeeId = normalizeIndexedEmployeeSearchId(user?.employeeId);
    if (!employeeId || !canOpenEvents) return;
    nameSearchSequenceRef.current += 1;
    setNameSearchLoading(false);
    setNameSearchMatches([]);
    setNameSearchMessage('');
    setSelectedNameSearch(null);
    setFilters((current) => ({ ...current, search: employeeId }));
    setExactSearchEmployeeId(employeeId);
    selectSection('events');
  }

  function toggleBulkSelection(item: ShiftEvent) {
    if (!canBulkSelect || bulkBusy || bulkRetryRequest || !!item.administrativeClosureState) return;
    setBulkSelectionMode(true);
    setBulkOutcome(null);
    setBulkMessage('');
    setBulkSelectedIds((previous) => previous.includes(item.id)
      ? previous.filter((id) => id !== item.id)
      : previous.length < EVENT_BULK_LIMIT ? [...previous, item.id] : previous);
  }

  async function executeBulkRequest(request: PendingEventBulkRequest) {
    if (!canBulkSelect || bulkRunGuardRef.current) return;
    bulkRunGuardRef.current = true;
    setBulkBusy(true);
    setBulkRetryRequest(request);
    setBulkMessage('');
    const sessionAtStart = sessionIdentityRef.current;
    const uidAtStart = auth.currentUser?.uid;
    const names = new Map<string, string>([...rangeEvents, ...pendingEvents, ...selectedBulkEvents].map((item): [string, string] => [item.id, item.employeeName]));
    try {
      const result = await bulkMutateOperationalShiftEvents(request);
      // A late reply must not update another user's workspace.
      if (!screenMountedRef.current || sessionAtStart !== sessionIdentityRef.current || uidAtStart !== auth.currentUser?.uid) return;
      sessionCacheRef.current.invalidateInFlight();
      rangeLoadSequenceRef.current += 1;
      pendingLoadSequenceRef.current += 1;
      const changed = new Map<string, ShiftEvent>();
      for (const row of result.results) {
        if (!row.ok || !row.event) continue;
        const persisted = { ...row.event, id: row.eventId } as ShiftEvent;
        changed.set(row.eventId, persisted);
        sessionCacheRef.current.patchEvent(row.eventId, persisted);
        if (!canTakeEventAction(persisted, currentRole, user?.employeeId, managedEmployeeIds)) {
          sessionCacheRef.current.removePendingEvent(row.eventId);
        }
      }
      const patch = (rows: ShiftEvent[]) => rows.map((item) => changed.get(item.id) || item);
      setRangeEvents(patch);
      setPendingEvents((rows) => patch(rows).filter((item) =>
        canTakeEventAction(item, currentRole, user?.employeeId, managedEmployeeIds)));
      setTodayCache((current) => ({ ...current, events: patch(current.events) }));
      setSelectedEvent((current) => current ? (changed.get(current.id) || current) : current);
      setBulkOutcome({
        completed: result.completed,
        needsAttention: result.needsAttention,
        failures: result.results.filter((row) => !row.ok).map((row) => ({
          eventId: row.eventId,
          employeeName: names.get(row.eventId) || 'Event',
          reason: bulkFailureMessage(row.reason || ''),
        })),
      });
      setBulkRetryRequest(shouldOfferEventBulkRetry(result.results) ? request : null);
      setBulkSelectedIds([]);
      setBulkSelectionMode(false);
    } catch {
      if (!screenMountedRef.current || sessionAtStart !== sessionIdentityRef.current || uidAtStart !== auth.currentUser?.uid) return;
      // Keep the exact batch key and original revisions: a retry cannot
      // apply any already committed item twice.
      setBulkMessage('Could not confirm the result. Retry the same selection safely.');
    } finally {
      bulkRunGuardRef.current = false;
      if (screenMountedRef.current) setBulkBusy(false);
    }
  }

  function confirmBulkAction() {
    const action = bulkConfirmAction;
    setBulkConfirmAction(null);
    if (!action || bulkBusy || bulkRetryRequest || !canBulkSelect
      || selectedBulkEvents.length !== bulkSelectedIds.length
      || !eligibleBulkActions.includes(action)) return;
    const request: PendingEventBulkRequest = {
      batchId: newEventBulkId(),
      bulkAction: action,
      items: eventBulkRequestItems(selectedBulkEvents),
    };
    void executeBulkRequest(request);
  }

  const timelineRows = useMemo(
    () => buildOperationalTimelineRows(sectionRows, section, operationalContext),
    [sectionRows, section, operationalContext.serviceDate, operationalContext.shift],
  );

  const totalFilteredRange = useMemo(
    () => applyEventFilters(rangeEvents as any, filters).length,
    [rangeEvents, filters]
  );
  const activeToday = useMemo(() => activeTodayCount(todayCache, operationalContext), [todayCache, operationalContext.serviceDate, operationalContext.shift]);
  const activeTodayValue: number | string = activeToday ?? '—';
  const filteredRangeValue: number | string = rangeCanLoadMore ? `${totalFilteredRange}+` : totalFilteredRange;
  const pendingValue: number | string = pendingLoaded
    ? pendingCanLoadMore ? `${pendingEvents.length}+` : pendingEvents.length
    : '—';
  const isSectionLoading = section === 'pending' ? pendingLoading : loading;
  const sectionError = section === 'pending' ? (scopeError || pendingError) : error;
  const emptyTitle = section === 'pending' ? (pendingCanLoadMore ? 'More events to review' : 'You are all caught up') : section === 'review' ? 'No events under review' : section === 'history' ? 'No History results' : section === 'upcoming' ? 'No upcoming events' : 'No live events';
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
  const emptySubtitle = section === 'review'
    ? rangeCanLoadMore ? 'Load more to check this period.' : 'No events are awaiting review in this period.'
    : section === 'pending' && !isOwnerOrOperation(currentRole)
    ? 'Review and closure are handled by Owner or Operation. View Events in Live, Upcoming or History.'
    : filters.search || filters.eventType !== 'all' || filters.presentationStatus !== 'all' || filters.duration !== 'all'
    ? 'No Events match the current filters.'
    : section === 'pending'
      ? pendingCanLoadMore ? 'Load more to check additional events.' : 'Nothing currently needs your action.'
      : rangeCanLoadMore ? 'Load more to check additional events.' : `No events match ${eventDateRangeLabel(range)}.`;

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <FlatList
        data={isSectionLoading || sectionError || !canOpenEvents ? [] : timelineRows}
        keyExtractor={(row) => row.key}
        renderItem={({ item: row }) => row.kind === 'slot' ? (
          <OperationalSlotHeader slot={row.slot} relation={row.relation} section={section} />
        ) : (
          <EventCard
            item={row.item}
            inTimeline
            actionRequired={!session.isViewAsActive && canTakeEventAction(row.item, currentRole, user?.employeeId, managedEmployeeIds)}
            onPress={() => bulkSelectionMode ? toggleBulkSelection(row.item) : openEventDetails(row.item)}
            onLongPress={canBulkSelect ? () => toggleBulkSelection(row.item) : undefined}
            selectionMode={bulkSelectionMode}
            selected={bulkSelectedIds.includes(row.item.id)}
            featured={section === 'pending' && !bulkSelectionMode && !session.isViewAsActive
              && isOwnerOrOperation(currentRole) && row.item.id === sectionRows[0]?.id}
          />
        )}
        contentContainerStyle={[ui.scroll, { paddingBottom: tabContentBottom }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refreshWorkspace()} />}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={9}
        removeClippedSubviews={Platform.OS === 'android'}
        ListHeaderComponent={(
          <>
            {!isPortalPresentation && (
              <EventWorkspaceHero
                navigation={navigation}
                showBack={route?.name === 'Events'}
                canCreate={canCreateEvent}
                onNewEvent={openNewEventModal}
                operationalContext={operationalContext}
                section={section}
                canAct={isOwnerOrOperation(currentRole)}
              />
            )}

            {!canOpenEvents && !requestedEventId ? (
              <EmptyBox title="Not available" subtitle="Events are available for supervisors, line managers, Operation, and Owner." />
            ) : (
              <>
                <View style={s.workspaceCard}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.segmentedTabs} accessibilityLabel="Event sections">
                    {[
                      { key: 'pending', label: pendingLoaded
                        ? `Needs Action (${pendingEvents.length}${pendingCanLoadMore ? '+' : ''})`
                        : 'Needs Action' },
                      { key: 'review', label: 'Under Review' },
                      { key: 'events', label: 'Live' },
                      { key: 'upcoming', label: 'Upcoming' },
                      { key: 'history', label: 'History' },
                    ].filter((item) => item.key === 'review' ? !isOwnerOrOperation(currentRole) : item.key !== 'pending' || isOwnerOrOperation(currentRole)).map((item) => (
                      <TouchableOpacity
                        key={item.key}
                        style={[s.segmentedTab, section === item.key && s.segmentedTabActive]}
                        onPress={() => selectSection(item.key as any)}
                        activeOpacity={0.86}
                        hitSlop={HIT_SLOP_8}
                      >
                        <Text style={[s.segmentedTabText, section === item.key && s.segmentedTabTextActive]}>{item.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  <View style={s.filterHead}>
                    <TouchableOpacity style={s.dateButton} onPress={() => setFiltersVisible(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                      <Ionicons name="options-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
                      <Text style={s.dateButtonText}>{activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters'}</Text>
                    </TouchableOpacity>
                    {!!normalizeIndexedEmployeeSearchId(user?.employeeId) && canOpenEvents && (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Show my Events"
                        style={s.myEventsButton} onPress={showMyEvents} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
                        <Ionicons name="person-outline" size={16} color={appearanceColor(colors.navy, 'text')} />
                        <Text style={s.myEventsButtonText}>My Events</Text>
                      </TouchableOpacity>
                    )}
                    {canBulkSelect && (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={bulkSelectionMode ? 'Finish selecting Events' : 'Select Events'}
                        disabled={bulkBusy || !!bulkRetryRequest}
                        style={bulkUiStyles.selectButton}
                        onPress={() => {
                          setBulkSelectionMode((current) => !current);
                          setBulkSelectedIds([]);
                          setBulkOutcome(null);
                          setBulkMessage('');
                        }}
                      >
                        <Ionicons name={bulkSelectionMode ? 'close-outline' : 'checkbox-outline'} size={18} color={appearanceColor(colors.navy, 'text')} />
                        <Text style={[bulkUiStyles.selectButtonText, {color: appearanceColor(colors.navy, 'text')}]}>{bulkSelectionMode ? 'Done' : 'Select'}</Text>
                      </TouchableOpacity>
                    )}
                    {isPortalPresentation && canCreateEvent && (
                      <TouchableOpacity style={s.newButton} onPress={openNewEventModal} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Ionicons name="add" size={18} color="#fff" />
                        <Text style={s.newButtonText}>New Event</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {section === 'pending' ? (
                    <View style={s.actionableScope}>
                      <View style={s.actionableScopeIcon}><Ionicons name="flash-outline" size={16} color={eventExperienceColors.coralText} /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={s.actionableScopeTop}>
                          <Text style={s.actionableScopeTitle}>All actionable dates</Text>
                          <ShiftIdentityChip shift={operationalContext.shift} current compact />
                        </View>
                        <Text style={s.actionableScopeSub}>Service date · {formatOperationalTimelineDate(operationalContext.serviceDate)}</Text>
                      </View>
                    </View>
                  ) : (
                    <>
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
                      <View style={s.rangeSearchRow}>
                        <View style={s.rangePill}>
                          <Ionicons name="calendar-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
                          <Text style={s.rangeLabel}>{eventDateRangeLabel(range)}</Text>
                          <ShiftIdentityChip shift={operationalContext.shift} compact />
                        </View>
                      </View>
                    </>
                  )}
                  <View style={s.searchShell}>
                    <Ionicons name="search-outline" size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
                    <NativeTextInput
                      style={s.searchInput}
                      value={filters.search}
                      onChangeText={(search) => {
                        nameSearchSequenceRef.current += 1;
                        setNameSearchMatches([]);
                        setNameSearchMessage('');
                        setNameSearchLoading(false);
                        setSelectedNameSearch(null);
                        setFilters((current) => ({ ...current, search }));
                        if (exactSearchEmployeeId && normalizeIndexedEmployeeSearchId(search) !== exactSearchEmployeeId) {
                          setExactSearchEmployeeId('');
                        }
                      }}
                      onSubmitEditing={submitEventsSearch}
                      returnKeyType="search"
                      placeholder="Search employee, type, creator or reason"
                      placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                      autoCapitalize="none"
                    />
                    {!!normalizeExactEmployeeSearch(filters.search) && !demo && (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Find all Events for this employee ID"
                        onPress={applyExactEmployeeIdSearch}
                        style={[bulkUiStyles.findIdButton, {backgroundColor: appearanceColor(colors.coral, 'accent')}]}>
                        <Text style={bulkUiStyles.findIdButtonText}>Find ID</Text>
                      </TouchableOpacity>
                    )}
                    {!!employeeNameSearchPrefix(filters.search) && !demo && (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Find employee by name"
                        disabled={nameSearchLoading}
                        onPress={() => void findEmployeeByName()}
                        style={[bulkUiStyles.findIdButton, {backgroundColor: appearanceColor(colors.coral, 'accent')}]}
                      >
                        <Text style={bulkUiStyles.findIdButtonText}>{nameSearchLoading ? 'Finding...' : 'Find name'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {!!selectedNameSearch && !!exactSearchEmployeeId && (
                    <Text style={[bulkUiStyles.searchHint, {color: appearanceColor(colors.mutedText, 'secondary')}]}
                    >Events for {selectedNameSearch.employeeName} · ID {selectedNameSearch.employeeId}</Text>
                  )}
                  {!!nameSearchMessage && (
                    <Text style={[bulkUiStyles.searchHint, {color: appearanceColor(colors.mutedText, 'secondary')}]}
                    >{nameSearchMessage}</Text>
                  )}
                  {nameSearchMatches.length > 0 && (
                    <View style={bulkUiStyles.nameResults}>
                      <Text style={[bulkUiStyles.searchHint, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
                        {nameSearchMatches.length >= EVENT_NAME_SEARCH_RESULT_LIMIT
                          ? 'Showing the first matches. Type more letters to narrow the list.'
                          : 'Choose an employee'}
                      </Text>
                      {nameSearchMatches.map((employee) => (
                        <TouchableOpacity key={employee.employeeId}
                          accessibilityRole="button"
                          accessibilityLabel={`Find Events for ${employee.employeeName}`}
                          style={[bulkUiStyles.nameResultButton, {borderColor: appearanceColor(colors.lightBorder, 'border')}]}
                          onPress={() => selectEmployeeNameResult(employee)}>
                          <Text style={{color: appearanceColor(colors.navy, 'text')}}>
                            {employee.employeeName} · {employee.employeeId}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                  {!!exactSearchEmployeeId && (
                    <Text style={[bulkUiStyles.searchHint, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
                      {section === 'pending' ? 'Employee ID · all action dates' : 'Employee ID · selected dates'}
                    </Text>
                  )}
                  {!exactSearchEmployeeId && !!filters.search && (section === 'pending' ? pendingCanLoadMore : rangeCanLoadMore) && (
                    <Text style={[bulkUiStyles.searchHint, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
                      More matches may be available. Load more to continue.
                    </Text>
                  )}
                </View>

                {bulkSelectionMode && canBulkSelect && (
                  <View style={[bulkUiStyles.toolbar, {backgroundColor: appearanceColor(colors.white, 'surface')}]}>
                    <Text style={[bulkUiStyles.toolbarTitle, {color: appearanceColor(colors.navy, 'text')}]}> {bulkSelectedIds.length} selected · max {EVENT_BULK_LIMIT}</Text>
                    <Text style={[bulkUiStyles.toolbarSubtitle, {color: appearanceColor(colors.mutedText, 'secondary')}]}>Select events from this list only.</Text>
                    {selectedBulkEvents.length === bulkSelectedIds.length && selectedBulkEvents.length > 0 && eligibleBulkActions.length > 0
                      ? <View style={bulkUiStyles.actionRow}>
                          {eligibleBulkActions.map((action) => (
                            <TouchableOpacity
                              key={action}
                              accessibilityRole="button"
                              disabled={bulkBusy || !!bulkRetryRequest}
                              onPress={() => setBulkConfirmAction(action)}
                              style={[bulkUiStyles.actionButton, {backgroundColor: appearanceColor(colors.coral, 'accent')}]}>
                              <Text style={bulkUiStyles.actionButtonText}>{EVENT_BULK_LABELS[action]}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      : <Text style={[bulkUiStyles.toolbarSubtitle, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
                          {bulkSelectedIds.length ? 'No shared action for this selection.' : 'Tap Events to choose them.'}
                        </Text>}
                  </View>
                )}
                {!!bulkRetryRequest && (
                  <View style={[bulkUiStyles.toolbar, {backgroundColor: appearanceColor(colors.white, 'surface')}]}>
                    <Text style={[bulkUiStyles.toolbarTitle, {color: appearanceColor(colors.navy, 'text')}]}>{bulkMessage || 'Checking your selection.'}</Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={bulkBusy}
                      style={[bulkUiStyles.actionButton, {backgroundColor: appearanceColor(colors.coral, 'accent')}]} 
                      onPress={() => void executeBulkRequest(bulkRetryRequest)}>
                      <Text style={bulkUiStyles.actionButtonText}>{bulkBusy ? 'Working...' : 'Retry same selection'}</Text>
                    </TouchableOpacity>
                    {!bulkBusy && (
                      <TouchableOpacity accessibilityRole="button" style={bulkUiStyles.outcomeDismiss} onPress={() => {
                        setBulkRetryRequest(null);
                        setBulkMessage('');
                      }}>
                        <Text style={[bulkUiStyles.selectButtonText, {color: appearanceColor(colors.navy, 'text')}]}>Dismiss retry</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {!!bulkOutcome && (
                  <View style={[bulkUiStyles.toolbar, {backgroundColor: appearanceColor(colors.white, 'surface')}]}>
                    <Text style={[bulkUiStyles.toolbarTitle, {color: appearanceColor(colors.navy, 'text')}]}>
                      {bulkOutcome.completed} completed · {bulkOutcome.needsAttention} need attention
                    </Text>
                    {bulkOutcome.failures.map((failure) => (
                      <Text key={failure.eventId} style={[bulkUiStyles.toolbarSubtitle, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
                        {failure.employeeName} · {failure.reason}
                      </Text>
                    ))}
                    {bulkOutcome.needsAttention > 0 && (
                      <TouchableOpacity accessibilityRole="button" style={bulkUiStyles.outcomeDismiss} onPress={() => void refreshWorkspace()}>
                        <Text style={[bulkUiStyles.selectButtonText, {color: appearanceColor(colors.navy, 'text')}]}>Refresh list</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={bulkUiStyles.outcomeDismiss} onPress={() => setBulkOutcome(null)} accessibilityRole="button">
                      <Text style={[bulkUiStyles.selectButtonText, {color: appearanceColor(colors.navy, 'text')}]}>Dismiss</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {isPortalPresentation && (
                  <View style={s.summaryRow}>
                    <SummaryItem label="Showing" value={filteredRangeValue} />
                    <SummaryItem label="Needs Action" value={pendingValue} />
                    <SummaryItem label={todayCache.authoritative ? 'Active Today' : 'Active Today unavailable'} value={activeTodayValue} />
                  </View>
                )}

                {!!actionMessage && <EmptyBox title="Review updated" subtitle={actionMessage} />}
                {deepLinkState === 'loading' && <EmptyBox title="Opening Event" subtitle="Loading the Event from your notification." />}
                {deepLinkState === 'unavailable' && <EmptyBox title="Event unavailable" subtitle="This Event no longer exists." />}
                {deepLinkState === 'forbidden' && <EmptyBox title="Event unavailable" subtitle="This Event is not available to you." />}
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
                  <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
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
                  ? <ActivityIndicator color={appearanceColor(colors.navy, 'text')} />
                  : <Text style={s.loadMoreText}>{section === 'pending' ? 'Load 20 more' : 'Load 30 more'}</Text>}
              </TouchableOpacity>
            )
            : null
        )}
      />

      <Modal visible={!!bulkConfirmAction} transparent animationType="fade" onRequestClose={() => setBulkConfirmAction(null)}>
        <View style={bulkUiStyles.overlay}>
          <View style={[bulkUiStyles.confirmCard, {backgroundColor: appearanceColor(colors.white, 'surface')}] }>
            <Text style={[bulkUiStyles.confirmTitle, {color: appearanceColor(colors.navy, 'text')}]}>
              {bulkConfirmAction ? EVENT_BULK_LABELS[bulkConfirmAction] : 'Confirm action'}
            </Text>
            <Text style={[bulkUiStyles.confirmBody, {color: appearanceColor(colors.mutedText, 'secondary')}]}>
              Apply this action to {selectedBulkEvents.length} selected {selectedBulkEvents.length === 1 ? 'Event' : 'Events'}?
            </Text>
            <View style={bulkUiStyles.confirmRow}>
              <TouchableOpacity accessibilityRole="button" style={bulkUiStyles.cancelButton} onPress={() => setBulkConfirmAction(null)}>
                <Text style={[bulkUiStyles.selectButtonText, {color: appearanceColor(colors.navy, 'text')}]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" style={[bulkUiStyles.actionButton, {backgroundColor: appearanceColor(colors.coral, 'accent')}]} onPress={confirmBulkAction}>
                <Text style={bulkUiStyles.actionButtonText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <NewEventModal
        visible={newVisible}
        user={user}
        demo={demo}
        prefill={eventPrefill}
        sessionKey={newEventSessionKey}
        allowedEmployeeIds={eventCreationAllowedEmployeeIds}
        actingSupervisorAccess={actingSupervisorAccess}
        coalesceRequest={(key: string, loader: () => Promise<unknown>) => sessionCacheRef.current.coalesce(key, loader)}
        onClose={closeNewEventModal}
        amendEvent={eventToAmend}
        onSaved={handleSavedEvent}
      />

      {Platform.OS !== 'ios' && <EventDetailsModal
        visible={!!selectedEvent}
        item={selectedEvent}
        canReview={!demo && !session.isViewAsActive && !!selectedEvent && isActionableEvent(selectedEvent as any, currentRole) && canTakeEventAction(selectedEvent, currentRole, user?.employeeId, managedEmployeeIds)}
        canCancel={!demo && !session.isViewAsActive && !!selectedEvent && canCancelProductionEvent(selectedEvent as any, currentRole, user?.employeeId)}
        canAmend={!demo && !session.isViewAsActive && !!selectedEvent && canAmendProductionEvent(selectedEvent as any, currentRole, user?.employeeId)}
        canCompleteFollowUp={!demo && !session.isViewAsActive && !!selectedEvent && canTakeEventAction(selectedEvent, currentRole, user?.employeeId, managedEmployeeIds) && canCompleteEventFollowUp(selectedEvent as any, currentRole)}
        canOperationClose={!demo && !session.isViewAsActive && !!selectedEvent && canOperationCloseEvent(selectedEvent, currentRole)}
        canActivateDiagnostics={DIAGNOSTICS_RUNTIME_ALLOWED && !session.isViewAsActive}
        actionInProgress={selectedEvent?.id === actionInProgress}
        actionMessage={selectedEvent ? actionMessage : ''}
        diagnosticsEnabled={eventDiagnosticsEnabled && DIAGNOSTICS_RUNTIME_ALLOWED && !session.isViewAsActive}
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
        onApprove={(item) => performDecision(item, 'approve')}
        onReject={(item) => performDecision(item, 'reject')}
        onAmend={(item) => openAmendEvent(item)}
        onCancel={(item) => performDecision(item, 'cancel')}
        onCompleteFollowUp={performFollowUpCompletion}
        onOperationClose={performOperationClose}
        onDiagnosticsEnabledChange={changeEventDiagnosticsEnabled}
        onDiagnosticTrace={recordEventDiagnostic}
        reviewMode={String(selectedEvent?.status || '') === 'pending_line_manager_approval' ? 'line_manager' : 'operation'}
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
              <DutySyncDateRangeCalendar
                key={`events-custom-range:${customPicker}:${customStart}:${customEnd}`}
                mode="range"
                title="Custom Event Range"
                subtitle="Choose the full reporting window in one calendar."
                startDate={parseIsoDate(customStart)}
                endDate={parseIsoDate(customEnd)}
                fallbackDate={parseIsoDate(customStart || range.startDate)}
                initialField={customPicker}
                startLabel="From"
                endLabel="To"
                applyLabel="Apply Range"
                onApplyRange={(startDate, endDate) => {
                  const nextStart = toIsoDate(startDate);
                  const nextEnd = toIsoDate(endDate);
                  const next = resolveEventRange('custom', new Date(), { startDate: nextStart, endDate: nextEnd });
                  setCustomStart(nextStart);
                  setCustomEnd(nextEnd);
                  setRangePreset('custom');
                  setRange(next);
                  setCustomPicker(null);
                }}
                onClose={() => setCustomPicker(null)}
              />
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
  actingSupervisorAccess,
  amendEvent,
  coalesceRequest,
  onClose,
  onSaved,
}: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const insets = useSafeAreaInsets();
  const initialOperationalContextRef = useRef<EventsOperationalContext>(riyadhOperationalContext());
  const [step, setStep] = useState(0);
  const [eventType, setEventType] = useState('sick_leave');
  const [startDate, setStartDate] = useState(parseIsoDate(initialOperationalContextRef.current.serviceDate));
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [durationDays, setDurationDays] = useState('1');
  const [shift, setShift] = useState<ShiftKey>(initialOperationalContextRef.current.shift);
  const [area, setArea] = useState<AreaKey>('all');
  const [suggestions, setSuggestions] = useState<EmployeeOption[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeOption | null>(null);
  const [verifiedSearchChoice, setVerifiedSearchChoice] = useState<{ scopeKey:string;epoch:string;identityKey:string;employeeId:string;formKey:string } | null>(null);
  const manpowerRuntime = useManpowerRuntimeRelease(visible);
  const chairpersonFormAllowed = manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED && !demo && ['owner','operation'].includes(roleKey(user?.role)) && visible;
  const { config: chairpersonConfig, loading: chairpersonLoading, error: chairpersonError } = useChairpersonAssignments(chairpersonFormAllowed);
  const [actingChairperson, setActingChairperson] = useState<ActingChairpersonChoice | null>(null);
  const [employeeLookup, setEmployeeLookup] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWarning, setLookupWarning] = useState('');
  const [showEmployeeSearch, setShowEmployeeSearch] = useState(true);
  const [scheduleContext, setScheduleContext] = useState<EventScheduleContext | null>(null);
  const [scheduleContextLoading, setScheduleContextLoading] = useState(false);
  const [scheduleContextError, setScheduleContextError] = useState('');
  const [codePickerMode, setCodePickerMode] = useState<'code_change' | 'support' | null>(null);
  const [originalShiftCode, setOriginalShiftCode] = useState('');
  const [newShiftCode, setNewShiftCode] = useState('');
  const [code, setCode] = useState('');
  const [hours, setHours] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [mutationConflict, setMutationConflict] = useState<ShiftEventOperationalMutationError | null>(null);
  const [traineeCoverage, setTraineeCoverage] = useState<TraineeCoveragePreviewResponse | null>(null);
  const [traineeCoverageLoading, setTraineeCoverageLoading] = useState(false);
  const [traineeCoverageError, setTraineeCoverageError] = useState('');
  const [eventAccessError, setEventAccessError] = useState('');
  const [traineeCoverageSelections, setTraineeCoverageSelections] = useState<Record<string, string>>({});
  const [trainerPickerItemKey, setTrainerPickerItemKey] = useState('');
  const [traineeCoverageRetryKey, setTraineeCoverageRetryKey] = useState(0);
  const [discardConfirmationVisible, setDiscardConfirmationVisible] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
  const appliedPrefillKey = useRef('');
  const initialStartIsoRef = useRef(initialOperationalContextRef.current.serviceDate);
  const initialShiftRef = useRef<ShiftKey>(initialOperationalContextRef.current.shift);
  const suggestionCacheRef = useRef(new Map<string, EmployeeOption[]>());
  const coverageDocumentCacheRef = useRef(new Map<string, any | null>());
  const employeeLookupCacheRef = useRef(new Map<string, EmployeeOption | null>());
  const scheduleContextCacheRef = useRef(new Map<string, EventScheduleContext>());
  const suggestionSequenceRef = useRef(0);
  const employeeLookupSequenceRef = useRef(0);
  const scheduleContextSequenceRef = useRef(0);
  const traineeCoverageSequenceRef = useRef(0);
  const createCacheIdentityRef = useRef('');

  const isAmendMode = !!amendEvent?.id;
  const chairpersonDepartment = resolveChairpersonDepartment(chairpersonConfig, selectedEmployee?.employeeId || '');
  const actingEligibleEvent = !!chairpersonDepartment && MANPOWER_ACTING_ABSENCE_TYPES.has(eventType);
  useEffect(() => { setActingChairperson(null); }, [selectedEmployee?.employeeId, eventType, visible]);
  const allowedEmployeeScopeKey = Array.isArray(allowedEmployeeIds)
    ? allowedEmployeeIds.map(normalizeCanonicalEmployeeId).filter(Boolean).sort().join('|')
    : '';
  const amendmentRevision = Math.max(1, Number(amendEvent?.operationalRevision) || 1);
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
    newShiftCode,
    hours,
    shift,
    area,
  }), [selectedEmployee?.employeeId, eventType, startIso, durationDays, reason, notes, code, newShiftCode, hours, shift, area]);
  const endIso = draftValidation.normalized?.endDate || '';
  const effectiveDurationDays = eventType === 'code_change' ? 1 : Math.max(1, Number(durationDays) || 1);
  const eventDates = useMemo(() => affectedDateKeys(startIso, effectiveDurationDays), [startIso, effectiveDurationDays]);
  const requiresShiftAvailability = eventType === 'code_change' || isSupportEvent;
  const managedEventSchedule = !demo && !actingSupervisorAccess && roleKey(user?.role) === 'line_manager';
  const scheduleDates = requiresShiftAvailability ? eventDates : [startIso];
  const demoAssignments = useMemo(() => demo
    ? eventDates.map((date) => demoEffectiveAssignment(date, selectedEmployee?.shiftCode, selectedEmployee?.area))
    : [], [demo, eventDates, selectedEmployee?.shiftCode, selectedEmployee?.area]);
  const effectiveAssignments = useMemo(() => demo
    ? demoAssignments
    : selectCodeChangeEligibilityAssignments(scheduleContext, eventDates), [demo, demoAssignments, eventDates, scheduleContext]);
  const operationalAssignments = useMemo(() => demo
    ? demoAssignments
    : eventDates.map((date) => scheduleContext?.effectiveAssignments?.[date]).filter(Boolean) as EffectiveEmployeeAssignment[], [demo, demoAssignments, eventDates, scheduleContext]);
  const currentAssignment = demo
    ? demoAssignments[0] || null
    : eventType === 'code_change'
      ? scheduleContext?.effectiveAssignments?.[startIso] || scheduleContext?.assignments?.[startIso] || null
      : scheduleContext?.assignments?.[startIso] || null;
  const availableShiftTargets = useMemo(() => {
    if (demo) {
      const targets = buildAssignableShiftCodeTargets(shift, { includeSupervisor: eventType === 'code_change', includeAmbulatoryCodeChange: eventType === 'code_change' });
      return eventType === 'code_change' ? targets.filter((target) => !isNoOpCodeChange(operationalAssignments, target)) : targets;
    }
    if (!scheduleContext || !requiresShiftAvailability) return [];
    const targets = selectVerifiedEventTargets(
      scheduleContext, eventDates, shift,
      eventType === 'code_change' ? selectedEmployee?.employeeId : '',
      eventType === 'code_change',
    );
    return eventType === 'code_change' ? targets.filter((target) => !isNoOpCodeChange(operationalAssignments, target)) : targets;
  }, [demo, scheduleContext, requiresShiftAvailability, shift, eventType, eventDates.join('|'), selectedEmployee?.employeeId, operationalAssignments, isAmendMode]);
  const codeChangeGuardError = useMemo(() => eventType === 'code_change'
    ? codeChangeAssignmentError(effectiveAssignments, eventDates, shift, demo ? false : scheduleContextLoading, demo ? '' : scheduleContextError)
    : '', [eventType, effectiveAssignments, eventDates, shift, demo, scheduleContextLoading, scheduleContextError]);
  const fieldError = (field: string) => (
    touchedFields.has(field) || step === 4 ? draftValidation.errors[field] || '' : ''
  );
  const traineeCoverageItems = traineeCoverage?.items || [];
  const traineeCoverageSelectedCount = traineeCoverageItems.filter((item) => !!traineeCoverageSelections[item.itemKey]).length;
  const traineeCoverageComplete = !traineeCoverage?.required
    || (traineeCoverageItems.length > 0 && traineeCoverageSelectedCount === traineeCoverageItems.length);
  const trainerPickerItem = traineeCoverageItems.find((item) => item.itemKey === trainerPickerItemKey) || null;
  const commonCoverageCandidate = useMemo(() => {
    if (traineeCoverageItems.length < 2) return null;
    const first = traineeCoverageItems[0]?.candidates || [];
    return first.find((candidate) => traineeCoverageItems.every((item) => item.candidates.some((option) => option.employeeId === candidate.employeeId))) || null;
  }, [traineeCoverageItems]);

  useEffect(() => {
    if (mutationConflict) setMutationConflict(null);
  }, [selectedEmployee?.employeeId, eventType, startIso, durationDays, shift, area, newShiftCode, code, hours, reason, notes]);

  useEffect(() => {
    const identity = `${String(auth.currentUser?.uid || user?.uid || '')}|${normalizeCanonicalEmployeeId(user?.employeeId)}`;
    if (createCacheIdentityRef.current === identity) return;
    createCacheIdentityRef.current = identity;
    suggestionCacheRef.current.clear();
    coverageDocumentCacheRef.current.clear();
    employeeLookupCacheRef.current.clear();
    scheduleContextCacheRef.current.clear();
    suggestionSequenceRef.current += 1;
    employeeLookupSequenceRef.current += 1;
    scheduleContextSequenceRef.current += 1;
    traineeCoverageSequenceRef.current += 1;
  }, [user?.uid, user?.employeeId]);

  useEffect(() => {
    if (!visible) {
      appliedPrefillKey.current = '';
      return;
    }
    resetForm();
    appliedPrefillKey.current = '';
  }, [visible, sessionKey]);

  useEffect(() => {
    if (!visible || isAmendMode || !prefill) return;
    const key = makeEventPrefillKey(prefill);
    if (!key || appliedPrefillKey.current === key) return;
    appliedPrefillKey.current = key;

    const prefillDate = parseIsoDate(String(prefill.date || ''));
    const prefillShift = normalizeShiftKey(prefill.shift);
    const prefillArea = normalizeEventAreaKey(prefill.area);
    const prefillEmployeeId = String(prefill.employeeId || '').trim();
    const prefillEmployeeName = String(prefill.employeeName || prefillEmployeeId || 'Employee').trim();
    const prefillCode = String(prefill.code || '').trim();
    const prefillOriginalArea = normalizeEventAreaKey(prefill.originalArea || prefill.area);
    const prefillEventType = String(prefill.eventType || '').trim().toLowerCase();
    const prefillHours = String(prefill.hours || '').trim();
    const prefillAccess = resolveEventPrefillAccess({
      employeeId: prefillEmployeeId,
      allowedEmployeeIds,
      scopeReady: true,
    });

    if (!prefillAccess.allowed) {
      setStep(2);
      setSelectedEmployee(null);
      setVerifiedSearchChoice(null);
      setEmployeeLookup(prefillEmployeeName === 'Employee' ? '' : prefillEmployeeName);
      setShowEmployeeSearch(true);
      setLookupWarning(prefillAccess.message);
      return;
    }

    setStep(0);
    if (PRODUCTION_EVENT_TYPES.some((item) => item.key === prefillEventType)) setEventType(prefillEventType);
    setStartDate(prefillDate);
    setDurationDays('1');
    setShift(prefillShift);
    setArea(prefillArea);
    setVerifiedSearchChoice(null);
    setSelectedEmployee({
      employeeId: prefillEmployeeId,
      employeeName: prefillEmployeeName,
      shiftCode: prefillCode,
      area: prefillOriginalArea,
      sourceDate: toIsoDate(prefillDate),
      sourceShift: prefillShift,
      sourceLabel: String(prefill.source || '').trim().toLowerCase().startsWith('education_hub') ? 'Education Hub' : 'Dashboard',
      scheduleAssignment: String(prefill.scheduleAssignment || prefillCode || '').trim(),
    });
    setEmployeeLookup('');
    setShowEmployeeSearch(false);
    setOriginalShiftCode(prefillCode);
    if (prefillEventType === 'code_change') setNewShiftCode(String(prefill.newShiftCode || '').trim().toUpperCase());
    if (prefillHours) setHours(prefillHours);
    setReason(String(prefill.reason || '').trim());
    setNotes(String(prefill.notes || '').trim());
    setLookupWarning('');
  }, [visible, prefill, sessionKey, isAmendMode, allowedEmployeeScopeKey]);

  useEffect(() => {
    if (!visible || !isAmendMode || !amendEvent) return;
    const amendStart = parseIsoDate(String(amendEvent.startDate || ''));
    const amendShift = normalizeShiftKey(amendEvent.shift);
    const amendArea = normalizeEventAreaKey(amendEvent.area);
    const amendCode = String(amendEvent.originalShiftCode || '').trim();
    initialStartIsoRef.current = String(amendEvent.startDate || '');
    initialShiftRef.current = amendShift;
    setStep(0);
    setEventType(String(amendEvent.eventType || 'sick_leave'));
    setStartDate(amendStart);
    setDurationDays(String(Math.max(1, Number(amendEvent.durationDays) || 1)));
    setShift(amendShift);
    setArea(amendArea);
    setVerifiedSearchChoice(null);
    setSelectedEmployee({
      employeeId: String(amendEvent.employeeId || '').trim(),
      employeeName: String(amendEvent.employeeName || amendEvent.employeeId || 'Employee').trim(),
      employeeEmail: String(amendEvent.employeeEmail || '').trim(),
      lineManagerId: String(amendEvent.lineManagerId || '').trim(),
      lineManagerName: String(amendEvent.lineManagerName || '').trim(),
      shiftCode: amendCode,
      area: amendArea,
      sourceDate: String(amendEvent.startDate || '').trim(),
      sourceShift: amendShift,
      sourceLabel: 'Existing Event',
    });
    setEmployeeLookup('');
    setShowEmployeeSearch(false);
    setOriginalShiftCode(amendCode);
    setNewShiftCode(String(amendEvent.newShiftCode || '').trim());
    setCode(String(amendEvent.code || '').trim());
    setHours(amendEvent.hours ? String(amendEvent.hours) : '');
    setReason(String(amendEvent.reason || ''));
    setNotes(String(amendEvent.notes || ''));
    setLookupWarning('');
    setMutationConflict(null);
  }, [visible, sessionKey, isAmendMode, amendEvent?.id]);

  useEffect(() => {
    if (isAmendMode) return;
    if (eventType === 'code_change') setDurationDays('1');
    else if (eventType === 'death_leave') setDurationDays('5');
    if (eventType !== 'code_change') setNewShiftCode('');
    if (!SUPPORT_EVENT_TYPES.has(eventType)) {
      setCode('');
      setHours('');
    }
  }, [eventType, isAmendMode]);


  useEffect(() => {
    const employeeId = String(selectedEmployee?.employeeId || '').trim();
    if (!visible || !employeeId) {
      scheduleContextSequenceRef.current += 1;
      setScheduleContext(null);
      setScheduleContextLoading(false);
      setScheduleContextError('');
      setOriginalShiftCode('');
      setCodePickerMode(null);
      return;
    }
    if (demo) {
      setOriginalShiftCode(String(selectedEmployee?.shiftCode || '').trim().toUpperCase());
      setScheduleContext(null);
      setScheduleContextLoading(false);
      setScheduleContextError('');
      return;
    }

    const sequence = ++scheduleContextSequenceRef.current;
    const excludedEventId = isAmendMode ? String(amendEvent?.id || '').trim() : '';
    const cacheKey = `${managedEventSchedule ? 'managed' : 'operational'}|${requiresShiftAvailability ? 'availability' : 'roster'}|${normalizeCanonicalEmployeeId(employeeId)}|${scheduleDates.join(',')}|exclude:${excludedEventId}`;
    const applyContext = (context: EventScheduleContext) => {
      if (sequence !== scheduleContextSequenceRef.current) return;
      setScheduleContext(context);
      setScheduleContextError('');
      const first = eventType === 'code_change'
        ? context.effectiveAssignments?.[startIso] || context.assignments?.[startIso]
        : context.assignments?.[startIso];
      setOriginalShiftCode(String(first?.code || '').trim());
      if (eventType === 'code_change') {
        const assignments = eventDates.map((date) => context.effectiveAssignments?.[date] || context.assignments?.[date]).filter(Boolean) as EffectiveEmployeeAssignment[];
        const workingShifts = Array.from(new Set(assignments.filter((item) => item.isWorking && item.shift).map((item) => item.shift)));
        if (assignments.length === eventDates.length && assignments.every((item) => item.isWorking) && workingShifts.length === 1) setShift(workingShifts[0] as ShiftKey);
      }
    };
    const cached = scheduleContextCacheRef.current.get(cacheKey);
    if (cached) {
      applyContext(cached);
      setScheduleContextLoading(false);
      return;
    }
    setScheduleContextLoading(true);
    setScheduleContextError('');
    const loadSchedule = () => requiresShiftAvailability
      ? loadEventScheduleContext({ employeeId, dates: scheduleDates, excludeEventId: excludedEventId, accessMode: managedEventSchedule ? 'managed' : undefined })
      : loadEmployeeRosterScheduleContext({ employeeId, dates: scheduleDates, accessMode: managedEventSchedule ? 'managed' : undefined });
    void coalesceRequest(`event-schedule:${createCacheIdentityRef.current}:${cacheKey}`, loadSchedule)
      .then((value: any) => {
        const context = value as EventScheduleContext;
        if (sequence !== scheduleContextSequenceRef.current) return;
        setBoundedLocalCache(scheduleContextCacheRef.current, cacheKey, context, 12);
        applyContext(context);
      })
      .catch((error: any) => {
        console.log('Event schedule context load error:', error);
        if (sequence !== scheduleContextSequenceRef.current) return;
        setScheduleContext(null);
        setScheduleContextError('Could not verify the employee schedule for the selected date.');
        setOriginalShiftCode('');
      })
      .finally(() => {
        if (sequence === scheduleContextSequenceRef.current) setScheduleContextLoading(false);
      });
  }, [visible, demo, selectedEmployee?.employeeId, selectedEmployee?.shiftCode, startIso, scheduleDates.join('|'), eventType, requiresShiftAvailability, managedEventSchedule, isAmendMode, amendEvent?.id]);

  useEffect(() => {
    const employeeId = String(selectedEmployee?.employeeId || '').trim();
    if (!visible || demo || !employeeId || isSupportEvent) {
      traineeCoverageSequenceRef.current += 1;
      setTraineeCoverage(null);
      setTraineeCoverageLoading(false);
      setTraineeCoverageError('');
      setEventAccessError('');
      setTraineeCoverageSelections({});
      setTrainerPickerItemKey('');
      return;
    }
    if (step < 3) {
      traineeCoverageSequenceRef.current += 1;
      setTraineeCoverage(null);
      setTraineeCoverageLoading(false);
      setTraineeCoverageError('');
      setEventAccessError('');
      setTraineeCoverageSelections({});
      setTrainerPickerItemKey('');
      return;
    }
    if (step !== 3) return;

    const sequence = ++traineeCoverageSequenceRef.current;
    setTraineeCoverageLoading(true);
    setTraineeCoverageError('');
    setEventAccessError('');
    const timer = setTimeout(() => {
      const previewArea = area === 'all'
        ? normalizeEventAreaKey(selectedEmployee?.area || 'other')
        : area;
      void previewOperationalTraineeCoverage({
        event: {
          employeeId,
          employeeIdNormalized: normalizeCanonicalEmployeeId(employeeId),
          eventType,
          startDate: startIso,
          durationDays: effectiveDurationDays,
          affectedDates: eventDates,
          shift,
          area: previewArea,
          originalShiftCode: originalShiftCode || selectedEmployee?.shiftCode || '',
          newShiftCode,
          code,
          hours: Number(hours) || 0,
          source: String(prefill?.source || '').trim() || (actingSupervisorAccess ? 'acting_supervisor_dashboard' : 'app'),
        },
        excludeEventId: isAmendMode ? String(amendEvent?.id || '').trim() : '',
        actingSupervisor: !!actingSupervisorAccess,
      })
        .then((result) => {
          if (sequence !== traineeCoverageSequenceRef.current) return;
          setTraineeCoverage(result);
          setEventAccessError('');
          setTraineeCoverageSelections((current) => {
            const existingByItem = new Map((Array.isArray(amendEvent?.traineeCoverageAssignments) ? amendEvent.traineeCoverageAssignments : [])
              .map((item: any) => [String(item?.itemKey || '').trim(), String(item?.replacementTrainerEmployeeId || '').trim()]));
            const next: Record<string, string> = {};
            result.items.forEach((item) => {
              const currentId = String(current[item.itemKey] || '').trim();
              const amendId = String(existingByItem.get(item.itemKey) || '').trim();
              const preferred = currentId || amendId;
              if (preferred && item.candidates.some((candidate) => candidate.employeeId === preferred)) next[item.itemKey] = preferred;
            });
            return next;
          });
          if (!result.required) setTrainerPickerItemKey('');
        })
        .catch((error) => {
          console.log('Orientee coverage preview error:', error);
          if (sequence !== traineeCoverageSequenceRef.current) return;
          setTraineeCoverage(null);
          setTraineeCoverageSelections({});
          setTrainerPickerItemKey('');
          if (error instanceof ShiftEventOperationalMutationError && isEventCreationAccessMutationCode(error.mutationCode)) {
            setTraineeCoverageError('');
            setEventAccessError(error.message || 'This employee is outside your current Event access scope.');
          } else {
            setEventAccessError('');
            setTraineeCoverageError('Could not check orientee coverage. Try again.');
          }
        })
        .finally(() => {
          if (sequence === traineeCoverageSequenceRef.current) setTraineeCoverageLoading(false);
        });
    }, 260);

    return () => clearTimeout(timer);
  }, [visible, demo, step, selectedEmployee?.employeeId, selectedEmployee?.area, eventType, startIso, effectiveDurationDays, eventDates.join('|'), shift, area, originalShiftCode, newShiftCode, code, hours, isSupportEvent, isAmendMode, amendEvent?.id, actingSupervisorAccess, traineeCoverageRetryKey]);

  useEffect(() => {
    if (!demo && !scheduleContext) return;
    const selectedCode = eventType === 'code_change' ? newShiftCode : isSupportEvent ? code : '';
    if (!selectedCode) return;
    const selectedKey = `${area}|${String(selectedCode).trim().toUpperCase()}`;
    if (availableShiftTargets.some((target) => target.key === selectedKey)) return;
    if (eventType === 'code_change') setNewShiftCode('');
    if (isSupportEvent) setCode('');
  }, [demo, scheduleContext, availableShiftTargets, eventType, isSupportEvent, area, newShiftCode, code]);

  function handleEventTypeSelection(nextType: string) {
    const normalizedNext = String(nextType || '').trim().toLowerCase();
    if (!PRODUCTION_EVENT_TYPES.some((item) => item.key === normalizedNext) || normalizedNext === eventType) return;
    setEventType(normalizedNext);
    setMutationConflict(null);
    if (normalizedNext === 'code_change') {
      setDurationDays('1');
      setCode('');
      setHours('');
    } else {
      setNewShiftCode('');
      if (normalizedNext === 'death_leave') setDurationDays('5');
      if (!SUPPORT_EVENT_TYPES.has(normalizedNext)) {
        setCode('');
        setHours('');
      }
    }
  }

  async function loadSuggestions() {
    const sequence = ++suggestionSequenceRef.current;
    try {
      setLoadingSuggestions(true);
      setLookupWarning('');
      if (SUPPORT_EVENT_TYPES.has(eventType)) {
        setSuggestions([]);
        return;
      }
      const scheduleRead = await openScheduleReadForCurrentMode(db);
      const generation = scheduleRead.pin?.sequence ?? 'legacy';
      const cacheKey = `${generation}|${startIso}|${shift}|${area}`;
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
            const coverageKey = `${generation}:${date}:${rosterType}`;
            if (coverageDocumentCacheRef.current.has(coverageKey)) {
              return coverageDocumentCacheRef.current.get(coverageKey) || null;
            }
            const coverage = await coalesceRequest(
              `create-coverage:${createCacheIdentityRef.current}:${coverageKey}`,
              () => getCoverageDoc(date, rosterType, scheduleRead),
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

  async function lookupEmployee(explicitEmployeeId?: string) {
    const key = normalizeCanonicalEmployeeId(explicitEmployeeId || employeeLookup);
    if (!key) {
      Alert.alert('Employee ID required', 'Enter an Employee ID first.');
      return;
    }
    const sequence = ++employeeLookupSequenceRef.current;
    try {
      setLookupLoading(true);
      setLookupWarning('');
      const lookupCacheKey = actingSupervisorAccess
        ? `${key}|acting:${actingSupervisorAccess.area}:${startIso}:${shift}`
        : key;
      let found = employeeLookupCacheRef.current.get(lookupCacheKey);
      if (found === undefined) {
        found = await coalesceRequest(
          `create-employee:${createCacheIdentityRef.current}:${lookupCacheKey}`,
          () => findEmployeeById(key, { actingSupervisorAccess, startDate: startIso, shift }),
        ) as EmployeeOption | null;
        setBoundedLocalCache(employeeLookupCacheRef.current, lookupCacheKey, found, 20);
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
      setVerifiedSearchChoice(null);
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

  function selectTraineeCoverageTrainer(itemKey: string, employeeId: string) {
    setTraineeCoverageSelections((current) => ({ ...current, [itemKey]: employeeId }));
    setTrainerPickerItemKey('');
  }

  function applyTrainerToAllCoverage(candidate: TraineeCoverageCandidate) {
    const next: Record<string, string> = {};
    traineeCoverageItems.forEach((item) => {
      if (item.candidates.some((option) => option.employeeId === candidate.employeeId)) next[item.itemKey] = candidate.employeeId;
    });
    setTraineeCoverageSelections((current) => ({ ...current, ...next }));
  }

  async function saveEvent() {
    if (saving) return;
    setMutationConflict(null);
    setTouchedFields(new Set(['employeeId', 'eventType', 'startDate', ...(eventType === 'code_change' ? [] : ['durationDays']), 'code', 'newShiftCode', 'hours']));
    const validation = validateEventDraft({
      employeeId: selectedEmployee?.employeeId,
      eventType,
      startDate: startIso,
      durationDays,
      reason,
      notes,
      code,
      newShiftCode,
      hours,
      shift,
      area,
    });
    if (!validation.valid || !validation.normalized) {
      const first = Object.values(validation.errors)[0] || 'Review the required Event fields.';
      Alert.alert('Review Event details', first);
      return;
    }
    if (chairpersonFormAllowed && (chairpersonLoading || chairpersonError)) {
      Alert.alert('Department assignment unavailable', 'Reopen this Event and try again.');
      return;
    }
    if (chairpersonFormAllowed && actingEligibleEvent && !actingChairperson) {
      Alert.alert('Acting required', 'Choose an Acting Department Chairperson.');
      setStep(3);
      return;
    }
    if (managedEventSchedule && (scheduleContextLoading || !!scheduleContextError || !scheduleContext || scheduleContext.assignments?.[startIso]?.source === 'missing')) {
      Alert.alert('Schedule unavailable', 'Could not verify the employee schedule for the selected date.');
      return;
    }
    if (traineeCoverageLoading) {
      Alert.alert('Checking orientee coverage', 'Available preceptors are still being checked.');
      return;
    }
    if (eventAccessError) {
      Alert.alert('Event unavailable', eventAccessError);
      return;
    }
    if (traineeCoverageError) {
      Alert.alert('Coverage check needed', 'Try the orientee coverage check again before saving.');
      return;
    }
    if (traineeCoverage?.required && !traineeCoverageComplete) {
      Alert.alert('Choose orientee coverage', 'Select a preceptor for every affected training day.');
      setStep(3);
      return;
    }
    const initialWorkflow = initialEventWorkflowState(eventType);
    if (demo) {
      const employeeName = selectedEmployee.employeeName || selectedEmployee.employeeId;
      const createdEvent = normalizeEvent(`DEMO-EVENT-LOCAL-${Date.now()}`, {
        employeeId: validation.normalized.employeeId,
        employeeIdNormalized: validation.normalized.employeeIdNormalized,
        employeeName,
        eventType,
        eventTypeLabel: selectedType.label,
        status: initialWorkflow.status,
        startDate: validation.normalized.startDate,
        endDate: validation.normalized.endDate,
        durationDays: validation.normalized.durationDays,
        shift: validation.normalized.shift,
        area: area === 'all' ? normalizeEventAreaKey(selectedEmployee?.area || 'other') : area,
        originalShiftCode: originalShiftCode.trim() || selectedEmployee.shiftCode || '',
        newShiftCode: validation.normalized.newShiftCode,
        code: validation.normalized.code,
        hours: validation.normalized.hours,
        reason: validation.normalized.reason,
        notes: validation.normalized.notes,
        affectsCoverage: eventType !== 'early_leave' && eventType !== 'late_coming',
        requiresOperationApproval: initialWorkflow.requiresOperationApproval,
        createdAt: new Date().toISOString(),
        createdByName: user?.fullName || user?.employeeName || 'Demo Line Manager',
      });
      dispatchDemoAction({ type: 'upsert_shift_event', event: createdEvent as any });
      resetForm();
      onSaved?.(createdEvent);
      return;
    }

    try {
      setSaving(true);
      // The legacy server contract is still live. Re-resolve the exact
      // directory identity before every emergency Event create; never trust
      // an unverified name/employee ID or use a stale search result.
      if (B137_EXISTING_EVENT_DIRECTORY_RECOVERY && !isAmendMode && !actingSupervisorAccess) {
        const wanted = normalizeCanonicalEmployeeId(validation.normalized.employeeId);
        const refreshed = await findEmployeeById(validation.normalized.employeeId);
        const allowed = !Array.isArray(allowedEmployeeIds) ||
          allowedEmployeeIds.some(id => normalizeCanonicalEmployeeId(id) === wanted);
        if (!wanted || !refreshed || normalizeCanonicalEmployeeId(refreshed.employeeId) !== wanted || !allowed) {
          throw new Error('EVENT_DIRECTORY_REVALIDATION_FAILED');
        }
      }
      const eventAreaAtSave = area === 'all'
        ? normalizeEventAreaKey(selectedEmployee?.area || 'other')
        : area;
      const affectedDatesAtSave = affectedDateKeys(validation.normalized.startDate, validation.normalized.durationDays);
      if (actingSupervisorAccess) {
        const targetShift = String(validation.normalized.shift || '').trim().toUpperCase();
        const locallyAllowed = affectedDatesAtSave.length === 1 && isActingSupervisorSlotAllowed(
          actingSupervisorAccess,
          {
            dateKey: validation.normalized.startDate,
            shift: targetShift,
            area: eventAreaAtSave,
          },
        );
        if (!locallyAllowed) {
          throw new Error('ACTING_SUPERVISOR_ACCESS_DENIED');
        }
        await validateActingSupervisorWrite({
          targetDate: validation.normalized.startDate,
          targetShift: targetShift as 'DAY' | 'NIGHT',
          targetArea: eventAreaAtSave as 'cc' | 'gc',
          affectedDates: affectedDatesAtSave,
          purpose: 'event',
        });
      }
      let originalShiftCodeAtSave = originalShiftCode.trim() || selectedEmployee.shiftCode || '';
      if (eventType === 'code_change' || isSupportEvent) {
        const freshDates = affectedDateKeys(validation.normalized.startDate, validation.normalized.durationDays);
        const freshContext = await loadEventScheduleContext({
          employeeId: validation.normalized.employeeId,
          dates: freshDates,
          excludeEventId: isAmendMode ? String(amendEvent?.id || '').trim() : '',
          accessMode: managedEventSchedule ? 'managed' : undefined,
        });
        if (eventType === 'code_change') {
          const freshAssignments = selectCodeChangeEligibilityAssignments(freshContext, freshDates);
          const eligibilityError = codeChangeAssignmentError(freshAssignments, freshDates, validation.normalized.shift as ShiftKey, false, '');
          if (eligibilityError) {
            Alert.alert('Code Change unavailable', eligibilityError);
            return;
          }
          originalShiftCodeAtSave = String(freshContext.effectiveAssignments?.[validation.normalized.startDate]?.code
            || freshContext.assignments?.[validation.normalized.startDate]?.code
            || originalShiftCodeAtSave).trim();
        }
        const freshTargets = selectVerifiedEventTargets(
          freshContext, freshDates, validation.normalized.shift as ShiftKey,
          eventType === 'code_change' ? validation.normalized.employeeId : '',
          eventType === 'code_change',
        );
        const freshOperationalAssignments = freshDates.map((date) => freshContext.effectiveAssignments?.[date]).filter(Boolean) as EffectiveEmployeeAssignment[];
        const selectedCode = eventType === 'code_change' ? validation.normalized.newShiftCode : validation.normalized.code;
        const selectedKey = `${eventAreaAtSave}|${String(selectedCode || '').trim().toUpperCase()}`;
        const selectedTarget = freshTargets.find((target) => target.key === selectedKey);
        if (eventType === 'code_change' && selectedTarget && isNoOpCodeChange(freshOperationalAssignments, selectedTarget)) {
          Alert.alert('No change selected', 'Choose a different assignment before saving.');
          return;
        }
        if (!selectedTarget) {
          Alert.alert('Shift code unavailable', eventType === 'code_change' ? 'The selected code is no longer available for this shift. Choose another code.' : 'The selected code is no longer available for every selected day. Choose another code.');
          return;
        }
      }
      const closure = closureForEventType(eventType);
      const employeeName = selectedEmployee.employeeName || selectedEmployee.employeeId;
      const payload = {
        employeeId: validation.normalized.employeeId,
        employeeIdNormalized: validation.normalized.employeeIdNormalized,
        employeeName,
        employeeEmail: selectedEmployee.employeeEmail || '',
        lineManagerId: selectedEmployee.lineManagerId || '',
        lineManagerName: selectedEmployee.lineManagerName || '',
        eventType,
        eventTypeLabel: selectedType.label,
        status: initialWorkflow.status,
        startDate: validation.normalized.startDate,
        endDate: validation.normalized.endDate,
        affectedDates: affectedDatesAtSave,
        durationDays: validation.normalized.durationDays,
        shift: validation.normalized.shift,
        area: eventAreaAtSave,
        originalShiftCode: originalShiftCodeAtSave,
        newShiftCode: validation.normalized.newShiftCode,
        code: validation.normalized.code,
        hours: validation.normalized.hours,
        reason: validation.normalized.reason,
        notes: validation.normalized.notes,
        affectsCoverage: eventType !== 'early_leave' && eventType !== 'late_coming',
        requiresOperationApproval: initialWorkflow.requiresOperationApproval,
        requiresHrEntry: closure.requiresHrEntry,
        hrEntryStatus: closure.requiresHrEntry ? 'pending' : 'not_required',
        closurePath: closure.closurePath,
        source: String(prefill?.source || '').trim() || (actingSupervisorAccess ? 'acting_supervisor_dashboard' : 'app'),
        ...(String(prefill?.coverageClaimId || '').trim() ? { coverageClaimId: String(prefill.coverageClaimId).trim() } : {}),
        ...(String(prefill?.coverageOpportunityId || '').trim() ? { coverageOpportunityId: String(prefill.coverageOpportunityId).trim() } : {}),
        ...(String(prefill?.timeBalanceCoverageType || '').trim() ? { timeBalanceCoverageType: String(prefill.timeBalanceCoverageType).trim() } : {}),
        ...(String(prefill?.coverageStartAt || '').trim() ? { coverageStartAt: String(prefill.coverageStartAt).trim() } : {}),
        ...(String(prefill?.coverageEndAt || '').trim() ? { coverageEndAt: String(prefill.coverageEndAt).trim() } : {}),
        ...(actingSupervisorAccess ? {
          actingSupervisor: true,
          actingSupervisorCode: actingSupervisorAccess.code,
          actingSupervisorArea: actingSupervisorAccess.area,
          actingSupervisorPhase: actingSupervisorAccess.phase,
          actingSupervisorAssignedDate: actingSupervisorAccess.assignment.dateKey,
          actingSupervisorAssignedShift: actingSupervisorAccess.assignment.shift,
          actingSupervisorExpiresAt: actingSupervisorAccess.expiresAtIso,
        } : {}),
        scheduleImpactStatus: 'active',
        followUpStatus: 'not_started',
        traineeCoveragePlan: traineeCoverageItems.map((item) => ({
          itemKey: item.itemKey,
          date: item.date,
          orienteeKey: item.orienteeKey,
          traineeEmployeeId: item.traineeEmployeeId,
          replacementTrainerEmployeeId: traineeCoverageSelections[item.itemKey] || '',
        })),
      };
      const result = isAmendMode && amendEvent
        ? await amendOperationalShiftEvent({
            eventId: amendEvent.id,
            expectedRevision: amendmentRevision,
            event: payload,
            ...(actingEligibleEvent && actingChairperson ? {actingEmployeeDocumentId: actingChairperson.documentId} : {}),
          })
        : await createOperationalShiftEvent(
            payload, !!actingSupervisorAccess, actingEligibleEvent ? actingChairperson?.documentId || '' : '',
            verifiedSearchChoice
              && verifiedSearchChoice.formKey === JSON.stringify([startIso,shift,area,eventType,effectiveDurationDays])
              && normalizeCanonicalEmployeeId(verifiedSearchChoice.employeeId) === normalizeCanonicalEmployeeId(validation.normalized.employeeId)
              ? {scopeKey:verifiedSearchChoice.scopeKey,epoch:verifiedSearchChoice.epoch,identityKey:verifiedSearchChoice.identityKey,employeeId:verifiedSearchChoice.employeeId}
              : undefined,
            !actingSupervisorAccess && !B137_EXISTING_EVENT_DIRECTORY_RECOVERY, // Legacy server write path remains enabled; principal and acting grants stay enforced.
          );
      const savedEvent = normalizeEvent(result.eventId, result.event as any);
      resetForm();
      onSaved?.(savedEvent);
    } catch (err) {
      console.log('Shift event save error:', err);
      if (err instanceof ShiftEventOperationalMutationError) {
        if (err.mutationCode === 'trainee_coverage_required' || err.mutationCode === 'replacement_trainer_unavailable' || err.mutationCode === 'trainee_coverage_scope_too_large') {
          setMutationConflict(null);
          setTraineeCoverageError(err.mutationCode === 'trainee_coverage_scope_too_large' ? 'Could not check orientee coverage. Try again.' : 'Coverage changed. Review the available preceptors again.');
          setStep(3);
        } else {
          setMutationConflict(err);
          setStep(4);
        }
      } else if (err instanceof Error && err.message === 'EVENT_DIRECTORY_REVALIDATION_FAILED') {
        Alert.alert('Employee details changed', 'Search for this employee again before saving.');
      } else if (err instanceof Error && err.message === 'ACTING_SUPERVISOR_ACCESS_DENIED') {
        Alert.alert('Supervisor access ended', 'This event is outside your assigned/current or immediate next supervisor shift, or the access window has ended.');
      } else {
        Alert.alert(isAmendMode ? 'Amendment failed' : 'Save failed', isAmendMode ? 'Could not apply this Event amendment.' : 'Could not save this event.');
      }
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    const initialContext = riyadhOperationalContext();
    const initialStart = parseIsoDate(initialContext.serviceDate);
    initialStartIsoRef.current = initialContext.serviceDate;
    initialShiftRef.current = initialContext.shift;
    setStep(0);
    setEventType('sick_leave');
    setStartDate(initialStart);
    setDurationDays('1');
    setShift(initialContext.shift);
    setArea('all');
    setSuggestions([]);
    setSelectedEmployee(null);
    setVerifiedSearchChoice(null);
    setEmployeeLookup('');
    setLookupWarning('');
    setShowEmployeeSearch(true);
    setScheduleContext(null);
    setScheduleContextLoading(false);
    setScheduleContextError('');
    setCodePickerMode(null);
    setOriginalShiftCode('');
    setNewShiftCode('');
    setCode('');
    setHours('');
    setReason('');
    setNotes('');
    setDiscardConfirmationVisible(false);
    setMutationConflict(null);
    traineeCoverageSequenceRef.current += 1;
    setTraineeCoverage(null);
    setTraineeCoverageLoading(false);
    setTraineeCoverageError('');
    setEventAccessError('');
    setTraineeCoverageSelections({});
    setTrainerPickerItemKey('');
    setTraineeCoverageRetryKey(0);
    setTouchedFields(new Set());
  }

  function closeWithoutSaving() {
    setDiscardConfirmationVisible(false);
    resetForm();
    appliedPrefillKey.current = '';
    onClose?.();
  }

  const steps = ['Type', 'When', 'Employee', 'Details', 'Review'];
  const amendmentCoverageBaseline = isAmendMode && Array.isArray(amendEvent?.traineeCoverageAssignments)
    ? amendEvent.traineeCoverageAssignments.map((item: any) => `${String(item?.itemKey || '').trim()}:${String(item?.replacementTrainerEmployeeId || '').trim()}`).filter(Boolean).sort().join('|')
    : '';
  const amendmentCoverageCurrent = isAmendMode
    ? traineeCoverageItems.map((item) => `${item.itemKey}:${String(traineeCoverageSelections[item.itemKey] || '').trim()}`).sort().join('|')
    : '';
  const amendmentBaselineFingerprint = isAmendMode && amendEvent ? JSON.stringify({
    eventType: String(amendEvent.eventType || ''),
    startDate: String(amendEvent.startDate || ''),
    durationDays: String(Math.max(1, Number(amendEvent.durationDays) || 1)),
    shift: String(amendEvent.shift || '').toLowerCase(),
    area: normalizeEventAreaKey(amendEvent.area),
    employeeId: normalizeCanonicalEmployeeId(amendEvent.employeeIdNormalized || amendEvent.employeeId),
    newShiftCode: String(amendEvent.newShiftCode || '').trim().toUpperCase(),
    code: String(amendEvent.code || '').trim().toUpperCase(),
    hours: amendEvent.hours ? String(amendEvent.hours) : '',
    reason: String(amendEvent.reason || ''),
    notes: String(amendEvent.notes || ''),
    traineeCoverage: amendmentCoverageBaseline,
  }) : '';
  const amendmentCurrentFingerprint = isAmendMode ? JSON.stringify({
    eventType,
    startDate: startIso,
    durationDays: String(Math.max(1, Number(durationDays) || 1)),
    shift,
    area: normalizeEventAreaKey(area),
    employeeId: normalizeCanonicalEmployeeId(selectedEmployee?.employeeId),
    newShiftCode: newShiftCode.trim().toUpperCase(),
    code: code.trim().toUpperCase(),
    hours: String(hours),
    reason,
    notes,
    traineeCoverage: amendmentCoverageCurrent,
  }) : '';
  const isDirty = isAmendMode
    ? amendmentCurrentFingerprint !== amendmentBaselineFingerprint
    : step > 0
      || eventType !== 'sick_leave'
      || startIso !== initialStartIsoRef.current
      || durationDays !== '1'
      || shift !== initialShiftRef.current
      || area !== 'all'
      || !!selectedEmployee
      || !!employeeLookup.trim()
      || !!newShiftCode.trim()
      || !!code.trim()
      || !!hours.trim()
      || !!reason.trim()
      || !!notes.trim();
  const traineeCoverageBlocked = traineeCoverageLoading || !!traineeCoverageError || !!eventAccessError || (traineeCoverage?.required === true && !traineeCoverageComplete);
  const nextBlocked = step === 3 && traineeCoverageBlocked;
  const submitBlocked = saving || !draftValidation.valid || traineeCoverageBlocked
    || (managedEventSchedule && (scheduleContextLoading || !!scheduleContextError || !scheduleContext || scheduleContext.assignments?.[startIso]?.source === 'missing'));

  function handleClose() {
    if (saving) return;
    if (trainerPickerItemKey) {
      setTrainerPickerItemKey('');
      return;
    }
    if (codePickerMode) {
      setCodePickerMode(null);
      return;
    }
    if (discardConfirmationVisible) {
      setDiscardConfirmationVisible(false);
      return;
    }
    if (!isDirty) {
      closeWithoutSaving();
      return;
    }
    setDiscardConfirmationVisible(true);
  }

  function advanceStep() {
    const fieldsByStep = [
      ['eventType'],
      eventType === 'code_change' ? ['startDate'] : ['startDate', 'durationDays'],
      ['employeeId'],
      ['code', 'newShiftCode', 'hours'],
    ];
    setTouchedFields((current) => new Set([...current, ...(fieldsByStep[step] || [])]));
    if (step === 3) {
      if (traineeCoverageLoading) {
        Alert.alert('Checking orientee coverage', 'Available preceptors are still being checked.');
        return;
      }
      if (eventAccessError) {
        Alert.alert('Event unavailable', eventAccessError);
        return;
      }
      if (traineeCoverageError) {
        Alert.alert('Coverage check needed', 'Try the orientee coverage check again before continuing.');
        return;
      }
      if (traineeCoverage?.required && !traineeCoverageComplete) {
        Alert.alert('Choose orientee coverage', 'Select a preceptor for every affected training day.');
        return;
      }
    }
    goToStep(Math.min(4, step + 1));
  }

  function goToStep(nextStep: number) {
    setStep(nextStep);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView style={s.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.sheet, { paddingTop: Math.max(18, insets.top + 8), paddingBottom: Math.max(18, insets.bottom + 12) }]}>
          <LinearGradient
            colors={[colors.navy3, colors.navy2]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.createHero}
          >
            <View style={s.createHeroOrb} />
            <View style={s.sheetHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.createKicker}>
                  {isAmendMode
                    ? `AMEND · REVISION ${amendmentRevision}`
                    : actingSupervisorAccess
                      ? `ACTING SUPERVISOR · ${actingSupervisorAccess.code}`
                      : 'SHIFT EVENT'}
                </Text>
                <Text style={s.createTitle}>{isAmendMode ? 'Amend Shift Event' : 'New Shift Event'}</Text>
                {(isAmendMode || actingSupervisorAccess) && (
                  <Text style={s.createSub}>
                    {isAmendMode
                      ? 'Employee stays fixed. Changing Event Type restarts the applicable workflow.'
                      : `${actingSupervisorAreaLabel(actingSupervisorAccess!.area)} · ${actingSupervisorPhaseLabel(actingSupervisorAccess!.phase)} · Current + next shift · Until ${formatActingSupervisorExpiry(actingSupervisorAccess!)}`}
                  </Text>
                )}
              </View>
              <TouchableOpacity style={s.createCloseButton} onPress={handleClose} activeOpacity={0.86} hitSlop={HIT_SLOP_10} accessibilityRole="button" accessibilityLabel="Close event form">
                <Ionicons name="close" size={23} color={colors.white} />
              </TouchableOpacity>
            </View>
          </LinearGradient>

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
                {isAmendMode && (
                  <PremiumCard style={s.amendLockedCard}>
                    <View style={s.amendLockedIcon}><Ionicons name="refresh-outline" size={20} color={appearanceColor(colors.purple, 'violet')} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.amendLockedKicker}>EVENT TYPE · EDITABLE</Text>
                      <Text style={s.amendLockedTitle}>{selectedType.label}</Text>
                      <Text style={s.amendLockedText}>Changing the type revalidates operational conflicts and restarts the applicable approval workflow. Employee identity stays locked.</Text>
                    </View>
                  </PremiumCard>
                )}
                <AdaptiveGrid minItemWidth={130} maxColumns={2} gap={10} style={s.optionGrid}>
                  {PRODUCTION_EVENT_TYPES.map((item) => (
                    <TouchableOpacity key={item.key} style={[s.typeTile, eventType === item.key && s.typeTileActive]} onPress={() => handleEventTypeSelection(item.key)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                      <View style={[s.typeIconWrap, eventType === item.key && s.typeIconWrapActive]}>
                        <Ionicons name={item.icon as any} size={22} color={eventType === item.key ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.navy, 'text')} />
                      </View>
                      {eventType === item.key && (
                        <View style={s.typeSelectedMark}><Ionicons name="checkmark" size={12} color={colors.white} /></View>
                      )}
                      <Text style={[s.typeTileText, eventType === item.key && s.typeTileTextActive]}>{item.label}</Text>
                    </TouchableOpacity>
                  ))}
                </AdaptiveGrid>
                <InlineFieldError message={fieldError('eventType')} />
              </>
            )}

            {step === 1 && (
              <>
                <TouchableOpacity style={s.dateWideButton} onPress={() => setShowStartPicker(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                  <Ionicons name="calendar-outline" size={20} color={appearanceColor(colors.coral, 'accent')} />
                  <View>
                    <Text style={s.fieldMiniLabel}>Start service date</Text>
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

                {eventType !== 'code_change' && (
                  <>
                    <Text style={s.inputLabel}>Duration</Text>
                    <View style={s.durationStepper}>
                      <TouchableOpacity style={[s.durationStepButton, Number(durationDays) <= 1 && s.durationStepButtonDisabled]} onPress={() => setDurationDays(String(Math.max(1, (Number(durationDays) || 1) - 1)))} disabled={Number(durationDays) <= 1} activeOpacity={0.86} hitSlop={HIT_SLOP_8} accessibilityRole="button" accessibilityLabel="Decrease duration">
                        <Ionicons name="remove" size={22} color={Number(durationDays) <= 1 ? appearanceColor(colors.mutedText, 'secondary') : appearanceColor(colors.navy, 'text')} />
                      </TouchableOpacity>
                      <View style={s.durationValueWrap}><Text style={s.durationValue}>{Math.max(1, Number(durationDays) || 1)}</Text><Text style={s.durationUnit}>{Math.max(1, Number(durationDays) || 1) === 1 ? 'Day' : 'Days'}</Text></View>
                      <TouchableOpacity style={s.durationStepButton} onPress={() => setDurationDays(String((Number(durationDays) || 1) + 1))} activeOpacity={0.86} hitSlop={HIT_SLOP_8} accessibilityRole="button" accessibilityLabel="Increase duration">
                        <Ionicons name="add" size={22} color={appearanceColor(colors.navy, 'text')} />
                      </TouchableOpacity>
                    </View>
                    <InlineFieldError message={fieldError('durationDays')} />
                  </>
                )}
                {showShift && (
                  <>
                    <Text style={s.inputLabel}>Shift</Text>
                    <View style={s.segment}>
                      <SegmentButton label="Day" active={shift === 'day'} onPress={() => setShift('day')} shiftTone="day" />
                      <SegmentButton label="Night" active={shift === 'night'} onPress={() => setShift('night')} shiftTone="night" />
                    </View>
                  </>
                )}
                {eventType === 'code_change' || isSupportEvent ? (
                  <View style={s.autoAreaNote}><Ionicons name="sparkles-outline" size={17} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.autoAreaNoteText}>Area will be set automatically from the shift code you choose.</Text></View>
                ) : (
                  <><Text style={s.inputLabel}>Area</Text><View style={s.areaGrid}>{EVENT_AREA_OPTIONS.map((item) => <SegmentButton key={item.key} label={item.label} active={area === item.key} onPress={() => setArea(item.key as AreaKey)} />)}</View></>
                )}
              </>
            )}

            {step === 2 && (
              <>
                {!!selectedEmployee && !showEmployeeSearch && (
                  <PremiumCard style={s.selectedEmployeeCard}>
                    <View style={s.selectedEmployeeHead}>
                      <Text style={s.fieldMiniLabel}>Selected employee</Text>
                      {isAmendMode && <View style={s.lockedChip}><Ionicons name="lock-closed" size={10} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.lockedChipText}>LOCKED</Text></View>}
                    </View>
                    <Text style={s.selectedEmployeeName}>{selectedEmployee.employeeName}</Text>
                    <Text style={s.selectedEmployeeMeta}>
                      {selectedEmployee.employeeId} · {originalShiftCode || selectedEmployee.shiftCode || 'No duty code'} · {formatArea(area === 'all' ? selectedEmployee.area : area)} {capitalize(shift)}
                    </Text>
                    {!!selectedEmployee.warning && <Text style={s.warningText}>{selectedEmployee.warning}</Text>}
                    {!isAmendMode && (
                      <TouchableOpacity
                        style={[s.secondaryButton, s.changeEmployeeButton]}
                        onPress={() => setShowEmployeeSearch(true)}
                        activeOpacity={0.88}
                        hitSlop={HIT_SLOP_8}
                      >
                        <Text style={s.secondaryButtonText}>Change employee</Text>
                      </TouchableOpacity>
                    )}
                  </PremiumCard>
                )}

                {showEmployeeSearch && (
                  <>
                    {actingSupervisorAccess ? (
                      <View>
                        <Text style={s.inputLabel}>Employee ID</Text>
                        <TextInput
                          value={employeeLookup}
                          onChangeText={setEmployeeLookup}
                          placeholder="Enter the employee ID"
                          style={s.input}
                          keyboardType="default"
                          autoCapitalize="characters"
                          editable={!lookupLoading && visible && !isAmendMode}
                        />
                        <TouchableOpacity style={s.secondaryButton} onPress={() => void lookupEmployee()}
                          disabled={lookupLoading || !employeeLookup.trim()}>
                          <Text style={s.secondaryButtonText}>{lookupLoading ? 'Checking employee...' : 'Find employee'}</Text>
                        </TouchableOpacity>
                        {!!lookupWarning && <Text style={s.warningText}>{lookupWarning}</Text>}
                      </View>
                    ) : (
                    B137_EXISTING_EVENT_DIRECTORY_RECOVERY ? (
                    <ExistingEventEmployeeDirectorySearch
                      query={employeeLookup}
                      onQueryChange={setEmployeeLookup}
                      allowedEmployeeIds={allowedEmployeeIds}
                      disabled={demo || isAmendMode || !visible}
                      styles={s}
                      textColor={appearanceColor(colors.text, 'text')}
                      mutedColor={appearanceColor(colors.mutedText, 'secondary')}
                      onSelect={(result) => {
                        setEmployeeLookup(result.employeeId);
                        void lookupEmployee(result.employeeId);
                      }}
                    />
                    ) : (
                    <NewEventEmployeeSearch
                      query={employeeLookup}
                      onQueryChange={setEmployeeLookup}
                      form={{ date: startIso, shift, area, eventType, durationDays: effectiveDurationDays }}
                      allowedEmployeeIds={allowedEmployeeIds}
                      disabled={demo || isAmendMode || !visible}
                      styles={s}
                      textColor={appearanceColor(colors.text, 'text')}
                      mutedColor={appearanceColor(colors.mutedText, 'secondary')}
                      onSelect={(result) => {
                        if (isAmendMode) return;
                        const resultArea = normalizeEventAreaKey(area);
                        setVerifiedSearchChoice({
                          scopeKey: result.scopeKey, epoch: result.epoch, identityKey: result.identityKey,
                          employeeId: result.employeeId,
                          formKey: JSON.stringify([startIso,shift,area,eventType,effectiveDurationDays]),
                        });
                        setSelectedEmployee({
                          employeeId: result.employeeId,
                          employeeName: result.employeeName,
                          area: resultArea,
                          shiftCode: result.duty === 'ON_DUTY' ? result.shiftCode : '',
                          warning: result.duty === 'UNKNOWN'
                            ? 'Duty could not be verified. Schedule review is required before saving.'
                            : result.duty === 'OFF_DUTY'
                              ? 'Not scheduled on this shift. Review event eligibility before saving.' : '',
                        });
                        setOriginalShiftCode(result.duty === 'ON_DUTY' ? result.shiftCode : '');
                        setShowEmployeeSearch(false);
                      }}
                    />
                    )
                    )}
                    <InlineFieldError message={fieldError('employeeId')} />
                  </>
                )}
                {!showEmployeeSearch && <InlineFieldError message={fieldError('employeeId')} />}
              </>
            )}

            {step === 3 && (
              <>
                <Text style={s.inputLabel}>Current assignment</Text>
                <PremiumCard style={s.assignmentCard}>
                  <View style={s.assignmentHead}><View style={s.assignmentIcon}><Ionicons name="calendar-outline" size={19} color={appearanceColor(colors.navy, 'text')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.assignmentCode}>{scheduleContextLoading ? 'Checking schedule...' : (currentAssignment?.code || 'Schedule unavailable')}</Text><Text style={s.assignmentLabel}>{scheduleContextLoading ? 'Reading the employee schedule' : (currentAssignment?.label || scheduleContextError || 'Verified assignment not available')}</Text></View>{scheduleContextLoading ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" /> : <Ionicons name={currentAssignment?.isWorking ? 'checkmark-circle' : 'information-circle-outline'} size={22} color={currentAssignment?.isWorking ? appearanceColor(colors.sage, 'success') : colors.amber} />}</View>
                  {effectiveAssignments.length > 1 && <View style={s.assignmentDays}>{effectiveAssignments.slice(0, 6).map((item) => <View key={item.date} style={s.assignmentDayPill}><Text style={s.assignmentDayText}>{item.date.slice(5)} · {item.code || 'N/A'}</Text></View>)}{effectiveAssignments.length > 6 && <Text style={s.assignmentMore}>+{effectiveAssignments.length - 6} more</Text>}</View>}
                  {!!scheduleContextError && <Text style={s.warningText}>{scheduleContextError}</Text>}
                </PremiumCard>
                {eventType === 'code_change' && (
                  <>
                    {!!codeChangeGuardError && !scheduleContextLoading && <View style={s.codeGuard}><Ionicons name="alert-circle-outline" size={18} color={appearanceColor(colors.coral, 'accent')} /><Text style={s.codeGuardText}>{codeChangeGuardError}</Text></View>}
                    <Text style={s.inputLabel}>New shift code</Text>
                    <ShiftCodeSelectionButton label="New assignment" code={newShiftCode} area={area} loading={scheduleContextLoading} disabled={!!codeChangeGuardError || scheduleContextLoading || !!scheduleContextError} onPress={() => setCodePickerMode('code_change')} />
                    <InlineFieldError message={fieldError('newShiftCode')} />
                  </>
                )}
                {isSupportEvent && (
                  <>
                    <Text style={s.inputLabel}>{selectedType.label} code</Text>
                    <ShiftCodeSelectionButton label={`${selectedType.label} assignment`} code={code} area={area} loading={scheduleContextLoading} disabled={scheduleContextLoading || !!scheduleContextError} onPress={() => setCodePickerMode('support')} />
                    <InlineFieldError message={fieldError('code')} />
                    <Text style={s.inputLabel}>Hours</Text>
                    <SemanticTextInput semanticType="number" minimum={0} step="0.25" style={s.input} value={hours} onChangeText={setHours} placeholder="0.00" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} keyboardType="decimal-pad" />
                    <InlineFieldError message={fieldError('hours')} />
                  </>
                )}
                {!!eventAccessError && (
                  <View style={s.codeGuard}>
                    <Ionicons name="lock-closed-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
                    <Text style={s.codeGuardText}>{eventAccessError}</Text>
                  </View>
                )}
                <TraineeCoverageCard
                  loading={traineeCoverageLoading}
                  error={traineeCoverageError}
                  preview={traineeCoverage}
                  selections={traineeCoverageSelections}
                  commonCandidate={commonCoverageCandidate}
                  onRetry={() => setTraineeCoverageRetryKey((value) => value + 1)}
                  onChoose={(itemKey) => setTrainerPickerItemKey(itemKey)}
                  onUseAll={applyTrainerToAllCoverage}
                />
                {chairpersonFormAllowed && actingEligibleEvent ? (
                  <ActingChairpersonField value={actingChairperson} onChange={setActingChairperson} excludeEmployeeId={selectedEmployee?.employeeId || ''} />
                ) : null}
                <Text style={s.inputLabel}>Reason <Text style={s.optionalLabel}>(optional)</Text></Text>
                <TextInput style={[s.input, s.textArea]} value={reason} onChangeText={setReason} placeholder="Add context if helpful" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} multiline />
                <Text style={s.inputLabel}>Notes</Text>
                <TextInput style={[s.input, s.textArea]} value={notes} onChangeText={setNotes} placeholder="Optional notes" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} multiline />
              </>
            )}

            {step === 4 && (
              <>
                <View style={s.reviewSummaryCard}>
                  <View style={s.reviewSummaryHead}>
                    <View style={s.reviewSummaryIcon}>
                      <Ionicons name={selectedType.icon as any} size={22} color={appearanceColor(colors.purple, 'violet')} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.reviewSummaryKicker}>{isAmendMode ? `AMEND · REVISION ${amendmentRevision}` : 'REVIEW'}</Text>
                      <Text style={s.reviewSummaryTitle}>{selectedType.label}</Text>
                      <Text style={s.reviewSummarySub} numberOfLines={2}>
                        {selectedEmployee?.employeeName || 'Employee not selected'} · {formatHumanDate(startIso)} · {formatArea(area === 'all' ? selectedEmployee?.area : area)}
                      </Text>
                    </View>
                  </View>
                  <FieldRow label="Employee" value={selectedEmployee ? `${selectedEmployee.employeeName} (${selectedEmployee.employeeId})` : 'Not selected'} />
                  {eventType === 'code_change' ? (
                    <FieldRow label="Date" value={formatHumanDate(startIso)} />
                  ) : (
                    <>
                      <FieldRow label="Period" value={endIso ? `${formatHumanDate(startIso)} – ${formatHumanDate(endIso)}` : 'Incomplete'} />
                      <FieldRow label="Duration" value={draftValidation.normalized ? `${draftValidation.normalized.durationDays} day(s)` : 'Incomplete'} />
                    </>
                  )}
                  {chairpersonFormAllowed && actingEligibleEvent ? (
                    <FieldRow label="Acting Department Chairperson" value={actingChairperson?.fullName || 'Not selected'} />
                  ) : null}
                  <FieldRow label="Shift" value={capitalize(shift)} />
                  <FieldRow label="Area" value={formatArea(area === 'all' ? selectedEmployee?.area : area)} />
                  {!!originalShiftCode && <FieldRow label="Current Code" value={originalShiftCode} />}
                  {!!draftValidation.normalized?.newShiftCode && <FieldRow label="New Code" value={draftValidation.normalized.newShiftCode} />}
                </View>

                {!!traineeCoverageItems.length && (
                  <View style={s.reviewCoverageCard}>
                    <View style={s.reviewCoverageHead}>
                      <View style={s.reviewCoverageIcon}><Ionicons name="people" size={18} color={appearanceColor(colors.sage, 'success')} /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.reviewCoverageKicker}>ORIENTEE COVERAGE</Text>
                        <Text style={s.reviewCoverageTitle}>{traineeCoverageComplete ? 'Fully covered' : `${traineeCoverageSelectedCount} of ${traineeCoverageItems.length} covered`}</Text>
                      </View>
                      {traineeCoverageComplete && <Ionicons name="checkmark-circle" size={22} color={appearanceColor(colors.sage, 'success')} />}
                    </View>
                    {traineeCoverageItems.map((item) => {
                      const selectedId = traineeCoverageSelections[item.itemKey];
                      const trainer = item.candidates.find((candidate) => candidate.employeeId === selectedId);
                      return (
                        <View key={item.itemKey} style={s.reviewCoverageRow}>
                          <Text style={s.reviewCoverageDate}>{formatHumanDate(item.date, { month: 'short', day: 'numeric' })}</Text>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={s.reviewCoverageTrainee} numberOfLines={1}>{item.traineeName}</Text>
                            <Text style={s.reviewCoverageTrainer} numberOfLines={1}>{trainer?.employeeName || 'Preceptor not selected'}</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {!!mutationConflict && (
                  <OperationalMutationConflictCard error={mutationConflict} />
                )}

                {!draftValidation.valid && (
                  <View style={s.reviewErrors}>
                    <Text style={s.reviewErrorsTitle}>Complete these fields before submitting:</Text>
                    {Object.values(draftValidation.errors).map((message) => <Text key={message} style={s.fieldErrorText}>• {message}</Text>)}
                  </View>
                )}
              </>
            )}

          </ScrollView>

          <View style={s.sheetActions}>
            <TouchableOpacity style={s.secondaryButton} onPress={step === 0 ? handleClose : () => goToStep(step - 1)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
              <Text style={s.secondaryButtonText}>{step === 0 ? 'Cancel' : 'Back'}</Text>
            </TouchableOpacity>
            {step < 4 ? (
              <TouchableOpacity style={[s.primaryButton, nextBlocked && s.buttonDisabled]} onPress={advanceStep} disabled={nextBlocked} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                {step === 3 && traineeCoverageLoading ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryButtonText}>Next</Text>}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[s.primaryButton, submitBlocked && s.buttonDisabled]} onPress={saveEvent} disabled={submitBlocked} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryButtonText}>{isAmendMode ? 'Apply Amendment' : 'Submit Event'}</Text>}
              </TouchableOpacity>
            )}
          </View>
        </View>

        <ShiftCodePickerOverlay visible={!!codePickerMode} mode={codePickerMode || 'code_change'} targets={availableShiftTargets} selectedCode={codePickerMode === 'support' ? code : newShiftCode} selectedArea={area} shift={shift} dateCount={eventDates.length} onClose={() => setCodePickerMode(null)} onSelect={(target) => { setArea(target.area as AreaKey); if (codePickerMode === 'support') setCode(target.code); else setNewShiftCode(target.code); setCodePickerMode(null); }} />
        <TrainerCoveragePickerOverlay
          visible={!!trainerPickerItem}
          item={trainerPickerItem}
          selectedId={trainerPickerItem ? traineeCoverageSelections[trainerPickerItem.itemKey] || '' : ''}
          onClose={() => setTrainerPickerItemKey('')}
          onSelect={(candidate) => trainerPickerItem && selectTraineeCoverageTrainer(trainerPickerItem.itemKey, candidate.employeeId)}
        />

        {discardConfirmationVisible && (
          <View style={[StyleSheet.absoluteFillObject, s.inlineModalOverlay, s.inlineModalOverlayTop]} accessibilityViewIsModal>
            <SafeAreaView style={s.inlineConfirmSafe} edges={['top', 'bottom']}>
              <View style={s.discardCard}>
                <View style={s.discardIcon}>
                  <Ionicons name="warning-outline" size={24} color={appearanceColor(colors.coral, 'accent')} />
                </View>
                <Text style={s.discardTitle}>{isAmendMode ? 'Discard amendment?' : 'Discard event?'}</Text>
                <Text style={s.discardText}>{isAmendMode ? 'Your amendment changes will be lost. The original Event will stay unchanged.' : 'The event details you entered will be lost.'}</Text>
                <View style={s.discardActions}>
                  <TouchableOpacity style={s.secondaryButton} onPress={() => setDiscardConfirmationVisible(false)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                    <Text style={s.secondaryButtonText}>Keep Editing</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.primaryButton, s.discardButton]} onPress={closeWithoutSaving} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                    <Text style={s.primaryButtonText}>Discard</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </SafeAreaView>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ShiftCodeSelectionButton({ label, code, area, loading, disabled, onPress }: { label: string; code: string; area: string; loading: boolean; disabled: boolean; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return <TouchableOpacity style={[s.shiftCodeSelector, disabled && s.buttonDisabled]} onPress={onPress} disabled={disabled} activeOpacity={0.88} hitSlop={HIT_SLOP_8}><View style={s.shiftCodeSelectorIcon}><Ionicons name="grid-outline" size={19} color={appearanceColor(colors.purple, 'violet')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.shiftCodeSelectorLabel}>{label}</Text><Text style={[s.shiftCodeSelectorValue, !code && s.shiftCodeSelectorPlaceholder]}>{loading ? 'Checking availability...' : code ? `${code} · ${shiftCodeAreaLabel(area)}` : 'Select an available shift code'}</Text></View>{loading ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="small" /> : <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />}</TouchableOpacity>;
}

function coverageInitials(name: string) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (words.slice(0, 2).map((word) => word.slice(0, 1).toUpperCase()).join('') || 'TR').slice(0, 2);
}

function TraineeCoverageCard({
  loading,
  error,
  preview,
  selections,
  commonCandidate,
  onRetry,
  onChoose,
  onUseAll,
}: {
  loading: boolean;
  error: string;
  preview: TraineeCoveragePreviewResponse | null;
  selections: Record<string, string>;
  commonCandidate: TraineeCoverageCandidate | null;
  onRetry: () => void;
  onChoose: (itemKey: string) => void;
  onUseAll: (candidate: TraineeCoverageCandidate) => void;
}) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  if (!loading && !error && !preview?.required) return null;
  const items = preview?.items || [];
  const selectedCount = items.filter((item) => !!selections[item.itemKey]).length;
  const complete = items.length > 0 && selectedCount === items.length;
  return (
    <LinearGradient
      colors={[appearanceColor('#F8FBFF', 'surface'), appearanceColor('#F4F7FF', 'elevated')]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.traineeCoverageCard}
    >
      <View pointerEvents="none" style={s.traineeCoverageOrbOne} />
      <View pointerEvents="none" style={s.traineeCoverageOrbTwo} />
      <View style={s.traineeCoverageHead}>
        <View style={s.traineeCoverageHeroIcon}>
          <Ionicons name="people-outline" size={22} color={appearanceColor(colors.purple, 'violet')} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.traineeCoverageKicker}>TRAINING COVERAGE</Text>
          <Text style={s.traineeCoverageTitle}>{loading ? 'Checking orientee coverage' : error ? 'Coverage check needed' : 'Keep training covered'}</Text>
          <Text style={s.traineeCoverageSub}>
            {loading
              ? 'Finding available preceptors for the selected days.'
              : error
                ? 'Try again to see the available preceptors.'
                : `${preview?.traineeCount || 0} ${Number(preview?.traineeCount || 0) === 1 ? 'orientee' : 'orientees'} · ${preview?.affectedDays || 0} ${Number(preview?.affectedDays || 0) === 1 ? 'day' : 'days'} need coverage`}
          </Text>
        </View>
        {!loading && !error && (
          <View style={[s.traineeCoverageProgress, complete && s.traineeCoverageProgressDone]}>
            <Text style={[s.traineeCoverageProgressText, complete && s.traineeCoverageProgressTextDone]}>{selectedCount}/{items.length}</Text>
          </View>
        )}
      </View>

      {loading && <View style={s.traineeCoverageLoading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /><Text style={s.traineeCoverageLoadingText}>Looking across the selected shifts…</Text></View>}

      {!!error && !loading && (
        <TouchableOpacity style={s.traineeCoverageRetry} onPress={onRetry} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
          <Ionicons name="refresh" size={17} color={appearanceColor(colors.purple, 'violet')} />
          <Text style={s.traineeCoverageRetryText}>Try again</Text>
        </TouchableOpacity>
      )}

      {!loading && !error && !!commonCandidate && !complete && items.length > 1 && (
        <TouchableOpacity style={s.traineeCoverageUseAll} onPress={() => onUseAll(commonCandidate)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
          <View style={s.traineeCoverageUseAllAvatar}><Text style={s.traineeCoverageUseAllAvatarText}>{coverageInitials(commonCandidate.employeeName)}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.traineeCoverageUseAllLabel}>Available for every day</Text>
            <Text style={s.traineeCoverageUseAllName} numberOfLines={1}>{commonCandidate.employeeName}</Text>
          </View>
          <View style={s.traineeCoverageUseAllAction}><Text style={s.traineeCoverageUseAllActionText}>Use for all</Text><Ionicons name="arrow-forward" size={14} color={colors.white} /></View>
        </TouchableOpacity>
      )}

      {!loading && !error && items.map((item) => {
        const selectedId = selections[item.itemKey] || '';
        const selected = item.candidates.find((candidate) => candidate.employeeId === selectedId) || null;
        const noCandidates = item.candidates.length === 0;
        return (
          <TouchableOpacity
            key={item.itemKey}
            style={[s.traineeCoverageRow, !!selected && s.traineeCoverageRowSelected, noCandidates && s.traineeCoverageRowUnavailable]}
            onPress={() => onChoose(item.itemKey)}
            activeOpacity={0.88}
            hitSlop={HIT_SLOP_8}
            accessibilityRole="button"
            accessibilityLabel={`Choose preceptor for ${item.traineeName} on ${formatHumanDate(item.date)}`}
          >
            <View style={[s.traineeCoverageAvatar, !!selected && s.traineeCoverageAvatarSelected]}>
              <Text style={[s.traineeCoverageAvatarText, !!selected && s.traineeCoverageAvatarTextSelected]}>{coverageInitials(item.traineeName)}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={s.traineeCoverageRowTop}>
                <Text style={s.traineeCoverageTrainee} numberOfLines={1}>{item.traineeName}</Text>
                <Text style={s.traineeCoverageDate}>{formatHumanDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
              </View>
              <Text style={[s.traineeCoverageTrainer, !selected && s.traineeCoverageTrainerPending]} numberOfLines={1}>
                {selected ? selected.employeeName : noCandidates ? 'No preceptor available' : 'Choose preceptor'}
              </Text>
              {!!selected && <Text style={s.traineeCoverageMeta}>{[selected.shiftCode, selected.area ? formatArea(selected.area) : ''].filter(Boolean).join(' · ')}</Text>}
            </View>
            <Ionicons name={selected ? 'checkmark-circle' : 'chevron-forward'} size={21} color={selected ? appearanceColor(colors.sage, 'success') : noCandidates ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.mutedText, 'secondary')} />
          </TouchableOpacity>
        );
      })}

      {!loading && !error && complete && (
        <View style={s.traineeCoverageComplete}>
          <Ionicons name="checkmark-circle" size={18} color={appearanceColor(colors.sage, 'success')} />
          <Text style={s.traineeCoverageCompleteText}>All affected training days are covered</Text>
        </View>
      )}
    </LinearGradient>
  );
}

function TrainerCoveragePickerOverlay({ visible, item, selectedId, onClose, onSelect }: {
  visible: boolean;
  item: TraineeCoveragePreviewItem | null;
  selectedId: string;
  onClose: () => void;
  onSelect: (candidate: TraineeCoverageCandidate) => void;
}) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const [search, setSearch] = useState('');
  useEffect(() => { if (!visible) setSearch(''); }, [visible]);
  const candidates = item?.candidates || [];
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? candidates.filter((candidate) => `${candidate.employeeName} ${candidate.employeeId} ${candidate.shiftCode} ${candidate.area}`.toLowerCase().includes(needle)) : candidates;
  }, [candidates, search]);
  if (!visible || !item) return null;
  return (
    <View style={[StyleSheet.absoluteFillObject, s.codePickerOverlay, s.inlineModalOverlay]} accessibilityViewIsModal>
      <SafeAreaView style={s.trainerPickerSheet} edges={['bottom']}>
        <View style={s.codePickerHandle} />
        <View style={s.trainerPickerHeader}>
          <View style={s.trainerPickerHeroAvatar}><Text style={s.trainerPickerHeroAvatarText}>{coverageInitials(item.traineeName)}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.codePickerKicker}>CHOOSE PRECEPTOR</Text>
            <Text style={s.trainerPickerTitle} numberOfLines={1}>{item.traineeName}</Text>
            <Text style={s.codePickerSub}>{formatHumanDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {capitalize(item.shift)}</Text>
          </View>
          <TouchableOpacity style={s.codePickerClose} onPress={onClose} hitSlop={HIT_SLOP_10}><Ionicons name="close" size={22} color={appearanceColor(colors.text, 'text')} /></TouchableOpacity>
        </View>
        <View style={s.codePickerSearch}>
          <Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search available preceptors" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.codePickerSearchInput} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {filtered.length ? filtered.map((candidate) => {
            const active = candidate.employeeId === selectedId;
            return (
              <TouchableOpacity key={candidate.employeeId} style={[s.trainerPickerRow, active && s.trainerPickerRowActive]} onPress={() => onSelect(candidate)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                <View style={[s.trainerPickerAvatar, active && s.trainerPickerAvatarActive]}><Text style={[s.trainerPickerAvatarText, active && s.trainerPickerAvatarTextActive]}>{coverageInitials(candidate.employeeName)}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.trainerPickerNameRow}>
                    <Text style={s.trainerPickerName} numberOfLines={1}>{candidate.employeeName}</Text>
                    {candidate.recommended && <View style={s.bestMatchBadge}><Ionicons name="sparkles" size={10} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.bestMatchBadgeText}>BEST MATCH</Text></View>}
                  </View>
                  <Text style={s.trainerPickerMeta}>{[candidate.shiftCode, candidate.area ? formatArea(candidate.area) : ''].filter(Boolean).join(' · ')}</Text>
                </View>
                <Ionicons name={active ? 'checkmark-circle' : 'chevron-forward'} size={21} color={active ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.mutedText, 'secondary')} />
              </TouchableOpacity>
            );
          }) : <EmptyBox title="No preceptors available" subtitle="Try another date or adjust the Event before continuing." />}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function ShiftCodePickerOverlay({ visible, mode, targets, selectedCode, selectedArea, shift, dateCount, onClose, onSelect }: { visible: boolean; mode: 'code_change' | 'support'; targets: ShiftCodeTarget[]; selectedCode: string; selectedArea: string; shift: ShiftKey; dateCount: number; onClose: () => void; onSelect: (target: ShiftCodeTarget) => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const [search, setSearch] = useState('');
  useEffect(() => { if (!visible) setSearch(''); }, [visible]);
  const filtered = useMemo(() => { const needle = search.trim().toLowerCase(); return needle ? targets.filter((target) => `${target.code} ${target.areaLabel}`.toLowerCase().includes(needle)) : targets; }, [targets, search]);
  const groups = useMemo(() => ['cc', 'gc', 'er', 'cctt_bronch', 'ambulatory'].map((area) => ({ area, label: shiftCodeAreaLabel(area), items: filtered.filter((target) => target.area === area) })).filter((group) => group.items.length), [filtered]);
  if (!visible) return null;
  return <View style={[StyleSheet.absoluteFillObject, s.codePickerOverlay, s.inlineModalOverlay]} accessibilityViewIsModal><SafeAreaView style={s.codePickerSheet} edges={['bottom']}><View style={s.codePickerHandle} /><View style={s.codePickerHeader}><View style={{ flex: 1 }}><Text style={s.codePickerKicker}>{mode === 'code_change' ? 'NEW ASSIGNMENT' : 'SUPPORT ASSIGNMENT'}</Text><Text style={s.codePickerTitle}>Available {shift === 'night' ? 'Night' : 'Day'} Codes</Text><Text style={s.codePickerSub}>{dateCount === 1 ? 'Available on the selected date' : `Available across all ${dateCount} selected days`}</Text></View><TouchableOpacity style={s.codePickerClose} onPress={onClose} hitSlop={HIT_SLOP_10}><Ionicons name="close" size={22} color={appearanceColor(colors.text, 'text')} /></TouchableOpacity></View><View style={s.codePickerSearch}><Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} /><TextInput value={search} onChangeText={setSearch} placeholder="Search code or area" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.codePickerSearchInput} autoCapitalize="characters" /></View><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>{groups.length ? groups.map((group) => <View key={group.area} style={s.codeGroup}><View style={s.codeGroupHead}><Text style={s.codeGroupTitle}>{group.label}</Text><Text style={s.codeGroupCount}>{group.items.length} available</Text></View><View style={s.codeGrid}>{group.items.map((target) => { const active = target.code === String(selectedCode || '').trim().toUpperCase() && target.area === selectedArea; return <TouchableOpacity key={target.key} style={[s.codeTile, target.kind === 'supervisor' && s.codeTileSupervisor, active && s.codeTileActive]} onPress={() => onSelect(target)} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>{target.kind === 'supervisor' && <View style={s.supervisorCodeBadge}><Ionicons name="star" size={9} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.supervisorCodeBadgeText}>SUP</Text></View>}<Text style={[s.codeTileText, target.kind === 'supervisor' && s.codeTileSupervisorText, active && s.codeTileTextActive]}>{target.code}</Text>{active && <Ionicons name="checkmark-circle" size={16} color={appearanceColor(colors.sage, 'success')} />}</TouchableOpacity>; })}</View></View>) : <EmptyBox title="No available codes" subtitle={mode === 'code_change' ? 'No shift code is free for the selected shift.' : 'No shift code is free across every selected day.'} />}</ScrollView></SafeAreaView></View>;
}

function EmployeeOptionRow({ item, active, onPress }: { item: EmployeeOption; active: boolean; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return (
    <TouchableOpacity style={[s.employeeRow, active && s.employeeRowActive]} onPress={onPress} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
      <View style={{ flex: 1 }}>
        <Text style={s.employeeName}>{item.employeeName}</Text>
        <Text style={s.employeeMeta}>{item.employeeId}  |  {item.shiftCode || 'No code'}  |  {item.sourceLabel || formatArea(item.area)}</Text>
        {!!item.warning && <Text style={s.warningText}>{item.warning}</Text>}
      </View>
      <Ionicons name={active ? 'checkmark-circle' : 'chevron-forward'} size={20} color={active ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.mutedText, 'secondary')} />
    </TouchableOpacity>
  );
}

function EventWorkspaceHero({
  navigation,
  showBack,
  canCreate,
  onNewEvent,
  operationalContext,
  section,
  canAct,
}: {
  navigation: any;
  showBack: boolean;
  canCreate: boolean;
  onNewEvent: () => void;
  operationalContext: EventsOperationalContext;
  section: EventSection;
  canAct: boolean;
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const isNight = operationalContext.shift === 'night';
  const focus = section === 'pending'
    ? canAct ? { title: 'Your actions', detail: 'Review what needs you now' }
      : { title: 'Events to review', detail: 'Follow the current decisions' }
    : section === 'review'
      ? { title: 'Under review', detail: 'Follow decisions in this period' }
    : section === 'history'
      ? { title: 'Event history', detail: 'See what was completed' }
      : section === 'upcoming'
        ? { title: 'Coming up', detail: 'See the next changes' }
        : { title: 'Live events', detail: 'Follow changes as they happen' };
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.eventsHero}
    >
      <View pointerEvents="none" style={[s.heroOrbLarge, isNight ? s.heroOrbLargeNight : s.heroOrbLargeDay]} />
      <View pointerEvents="none" style={s.heroOrbSmall} />
      <View pointerEvents="none" style={s.heroHalo} />

      <View style={s.heroTopRow}>
        {showBack ? (
          <TouchableOpacity
            style={s.heroNavButton}
            onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            activeOpacity={0.84}
            hitSlop={HIT_SLOP_10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={19} color={colors.white} />
          </TouchableOpacity>
        ) : (
          <View style={s.heroBrandPill}>
            <View style={s.heroMark}>
              <Text style={s.heroBrandMarkText}>DS</Text>
            </View>
            <Text style={s.heroBrandText}>DutySync</Text>
          </View>
        )}

        {canCreate ? (
          <TouchableOpacity style={s.heroCreateButton} onPress={onNewEvent} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={s.heroCreateTitle}>New Event</Text>
          </TouchableOpacity>
        ) : <View />}
      </View>

      <View style={s.heroContentRow}>
        <View style={s.heroCopy}>
          <Text style={s.heroKicker}>EVENT INTELLIGENCE</Text>
          <Text style={s.heroTitle}>{focus.title}</Text>
          <Text style={s.heroSubtitle}>{focus.detail}</Text>
        </View>

        <View style={{ transform: [{ scale: 0.8 }], width: 90, height: 66, alignItems: 'center', justifyContent: 'center' }}><EventWorkspaceHeroGraphic night={isNight} /></View>
      </View>

      <View style={s.heroContextRail}>
        <View style={s.heroDutyRow}>
          <Ionicons name="calendar-outline" size={14} color="rgba(255,255,255,0.72)" />
          <Text style={s.heroDutyDate}>{formatOperationalTimelineDate(operationalContext.serviceDate)}</Text>
        </View>
        <ShiftIdentityChip shift={operationalContext.shift} current compact />
      </View>


    </LinearGradient>
  );
}

function EventWorkspaceHeroGraphic({ night }: { night: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={s.heroVisual}>
      <View style={s.heroVisualOrbitOuter} />
      <View style={s.heroVisualOrbitInner} />

      <View style={[s.heroShiftCard, s.heroShiftCardBack]}>
        <View style={[s.heroShiftAccent, night ? s.heroShiftAccentLavender : s.heroShiftAccentAmber]} />
        <Ionicons name={night ? 'moon-outline' : 'sunny-outline'} size={14} color={night ? '#AFA3F1' : '#E5B352'} />
        <View style={s.heroShiftLineShort} />
      </View>

      <View style={[s.heroShiftCard, s.heroShiftCardFront]}>
        <View style={s.heroShiftCardTop}>
          <View style={s.heroShiftMiniDot} />
          <View style={s.heroShiftMiniDotSoft} />
        </View>
        <View style={s.heroShiftLine} />
        <View style={s.heroShiftLineShort} />
      </View>

      <View style={s.heroVisualConnector} />
      <View style={s.heroVisualNode}>
        <Ionicons name="pulse-outline" size={18} color={colors.white} />
      </View>

      <View style={s.heroVisualSparkOne} />
      <View style={s.heroVisualSparkTwo} />
    </View>
  );
}

function SummaryItem({ label, value }: { label: string; value: number | string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return (
    <View style={s.summaryItem}>
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function InlineFieldError({ message }: { message?: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return message ? <Text style={s.fieldErrorText}>{message}</Text> : null;
}

function OperationalMutationConflictCard({ error }: { error: ShiftEventOperationalMutationError }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const details = error.details || ({} as any);
  const slot = [details.date, details.shift ? capitalize(details.shift) : ''].filter(Boolean).join(' · ');
  const target = [details.code, details.group ? String(details.group).toUpperCase() : ''].filter(Boolean).join(' · ');
  const title = error.mutationCode === 'code_slot_conflict' ? 'That shift code is already in use'
    : error.mutationCode === 'scope_denied' ? 'Access to this duty is restricted'
      : error.mutationCode === 'stale_revision' ? 'This Event was updated'
        : 'The Event could not be saved';
  return (
    <View style={s.mutationConflictCard} accessibilityLiveRegion="assertive">
      <View style={s.mutationConflictIcon}><Ionicons name="shield-outline" size={22} color={appearanceColor(colors.coral, 'accent')} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.mutationConflictKicker}>EVENT NEEDS ATTENTION</Text>
        <Text style={s.mutationConflictTitle}>{title}</Text>
        <Text style={s.mutationConflictText}>{error.message}</Text>
        {!!slot && <Text style={s.mutationConflictMeta}>{slot}</Text>}
        {!!target && <Text style={s.mutationConflictMeta}>{target}</Text>}
      </View>
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ShiftIdentityChip({ shift, current = false, compact = false }: { shift: ShiftKey; current?: boolean; compact?: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const night = shift === 'night';
  const shiftColors = night ? eventShiftIdentityColors.night : eventShiftIdentityColors.day;
  return (
    <View style={[
      s.shiftIdentityChip,
      night ? s.shiftIdentityNight : s.shiftIdentityDay,
      compact && s.shiftIdentityCompact,
    ]}>
      <Ionicons name={night ? 'moon-outline' : 'sunny-outline'} size={compact ? 13 : 14} color={shiftColors.icon} />
      <Text style={[s.shiftIdentityText, night ? s.shiftIdentityTextNight : s.shiftIdentityTextDay]}>
        {night ? 'Night' : 'Day'}
      </Text>
      {current && <View style={s.currentMiniChip}><Text style={s.currentMiniChipText}>CURRENT</Text></View>}
    </View>
  );
}

function OperationalSlotHeader({
  slot,
  relation,
  section,
}: {
  slot: EventOperationalSlot;
  relation: EventTimelineRelation;
  section: EventSection;
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const night = slot.shift === 'night';
  const shiftColors = night ? eventShiftIdentityColors.night : eventShiftIdentityColors.day;
  return (
    <View style={s.timelineSlotHeader}>
      <View style={s.timelineRail}>
        <View style={[s.timelineSlotDot, { backgroundColor: shiftColors.icon }]} />
        <View style={s.timelineRailLine} />
      </View>
      <View style={s.timelineSlotText}>
        <Text style={[s.timelineSlotKicker, night ? s.timelineSlotKickerNight : s.timelineSlotKickerDay]}>
          {formatOperationalTimelineDate(slot.serviceDate)} · {night ? 'NIGHT' : 'DAY'}
        </Text>
        <Text style={s.timelineSlotDate}>{relation === 'current' ? 'Current operational shift' : relation === 'earlier' && section !== 'history' ? 'Earlier unresolved shift' : section === 'history' ? 'Event history' : 'Upcoming shift'}</Text>
      </View>
      {relation === 'current' && <View style={s.timelineCurrentChip}><Text style={s.timelineCurrentChipText}>CURRENT</Text></View>}
      {section !== 'history' && relation === 'earlier' && <View style={s.timelineEarlierChip}><Text style={s.timelineEarlierChipText}>UNRESOLVED</Text></View>}
    </View>
  );
}

function SegmentButton({ label, active, onPress, shiftTone }: { label: string; active: boolean; onPress: () => void; shiftTone?: ShiftKey }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/EventsScreen.tsx']);
  const isDay = shiftTone === 'day';
  const isNight = shiftTone === 'night';
  const shiftColors = isNight ? eventShiftIdentityColors.night : eventShiftIdentityColors.day;
  return (
    <TouchableOpacity
      style={[
        s.segmentButton,
        isDay && s.segmentButtonDay,
        isNight && s.segmentButtonNight,
        active && s.segmentButtonActive,
        active && isDay && s.segmentButtonDayActive,
        active && isNight && s.segmentButtonNightActive,
      ]}
      onPress={onPress}
      activeOpacity={0.88}
      hitSlop={HIT_SLOP_8}
    >
      {!!shiftTone && <Ionicons name={isNight ? 'moon-outline' : 'sunny-outline'} size={16} color={shiftColors.icon} />}
      <Text style={[
        s.segmentButtonText,
        isDay && s.segmentButtonTextDay,
        isNight && s.segmentButtonTextNight,
        active && s.segmentButtonTextActive,
        active && isDay && s.segmentButtonTextDayActive,
        active && isNight && s.segmentButtonTextNightActive,
      ]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Managed availability is computed on the server from ALL staff impacts,
 * but only authorized code keys and managed rows reach the client. Never
 * rebuild a global slot count from the manager's redacted staff list. */
function selectVerifiedEventTargets(
  context: EventScheduleContext,
  dates: string[], shift: ShiftKey,
  excludedEmployeeId: string, includeSupervisor: boolean,
): ShiftCodeTarget[] {
  if (context.authorizedAvailableCodeKeys) {
    if (dates.some((date) => !context.authorizedAvailableCodeKeys?.[date])) return [];
    const targets = buildAssignableShiftCodeTargets(shift, {
      includeSupervisor,
      includeAmbulatoryCodeChange: includeSupervisor,
    });
    return targets.filter((target) => dates.every((date) =>
      (context.authorizedAvailableCodeKeys?.[date]?.[shift] || []).includes(target.key),
    ));
  }
  return selectAvailableShiftCodeTargets({
    days: context.days, shift, excludedEmployeeId,
    includeSupervisor, includeAmbulatoryCodeChange: includeSupervisor,
  });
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
  loadCoverage?: (date: string, rosterType: string) => Promise<any | null>,
) {
  const read = loadCoverage ?? await (async () => {
    const pinned = await openScheduleReadForCurrentMode(db);
    return (date: string, rosterType: string) => getCoverageDoc(date, rosterType, pinned);
  })();
  const targetSlots = [{ date: startDate, shift, sourceLabel: 'Selected shift' }];

  const rows: EmployeeOption[] = [];
  for (const slot of targetSlots) {
    const docs = await Promise.all(rosterTypesForArea(area).map((rosterType) => read(slot.date, rosterType)));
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

async function getCoverageDoc(date: string, rosterType: string, reads: Awaited<ReturnType<typeof openScheduleReadForCurrentMode>>) {
  const snap = await reads.readDocument('rosterDailyCoverage', `${date}_${rosterType}`);
  return snap.exists() ? snap.data() : null;
}

async function findEmployeeById(
  employeeId: string,
  context: EventEmployeeLookupContext = {},
): Promise<EmployeeOption | null> {
  const normalized = normalizeCanonicalEmployeeId(employeeId);
  if (!normalized) return null;

  if (context.actingSupervisorAccess) {
    const dateKey = String(context.startDate || '').trim();
    const shift = context.shift === 'night' ? 'NIGHT' : 'DAY';
    if (!dateKey || !isActingSupervisorSlotAllowed(context.actingSupervisorAccess, {
      dateKey,
      shift,
      area: context.actingSupervisorAccess.area,
    })) return null;
    const scoped = await lookupActingSupervisorEventEmployee({
      employeeId: normalized,
      targetDate: dateKey,
      targetShift: shift,
      targetArea: context.actingSupervisorAccess.area,
    });
    return scoped ? employeeFromDoc(scoped.employeeId, scoped) : null;
  }

  const directorySnap = await getDocs(query(
    collection(db, 'employeeDirectory'),
    where('employeeIdNormalized', '==', normalized),
    limit(2),
  ));
  if (directorySnap.empty) return null;

  const exact = String(employeeId || '').trim();
  const exactMatches = directorySnap.docs.filter((entry) => {
    const data = entry.data() as any;
    return String(data?.employeeIdExact || '').trim() === exact
      || String(data?.employeeId || '').trim() === exact;
  });
  const directoryDoc = exactMatches.length === 1
    ? exactMatches[0]
    : directorySnap.size === 1
      ? directorySnap.docs[0]
      : null;
  if (!directoryDoc) return null;

  const operational = await getDoc(doc(db, 'employeeOperationalDirectory', directoryDoc.id));
  return operational.exists() ? employeeFromDoc(operational.id, operational.data()) : null;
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
const KNOWN_EVENT_AREAS = ['cc', 'gc', 'er', 'cctt_bronch', 'ambulatory', 'admin', 'education', 'other'];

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
  if (text === 'cctt_bronch' || text === 'cctt bronch' || text === 'cctt+bronch' || text === 'cctt + bronch') return 'cctt_bronch';
  if (text === 'admin' || text === 'administration' || text === 'admin-on call' || text === 'admin on call') return 'admin';
  if (text === 'education' || text === 'educator' || text === 'educator9d' || text === '9d') return 'education';
  return text;
}

function inferMemberAreaFromCode(value: any) {
  const result = classifyScheduleCode(value);
  if (['cc', 'gc', 'er', 'cctt_bronch', 'ambulatory', 'education'].includes(String(result.area || ''))) return result.area || '';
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
    prefill.originalArea || '',
    prefill.eventType || '',
    prefill.newShiftCode || '',
    prefill.reason || '',
    prefill.hours || '',
    prefill.coverageClaimId || '',
  ].join('|');
}

function loadPersistentDemoShiftEvents(date: string): ShiftEvent[] {
  const state = getDemoState();
  if (Array.isArray(state.shiftEvents) && state.shiftEvents.length) {
    return state.shiftEvents.map((event: any) => normalizeEvent(String(event?.id || ''), event));
  }
  const seeded = makeDemoEvents(date);
  dispatchDemoAction({ type: 'replace_shift_events', events: seeded as any[] });
  return seeded;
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
      employeeName: 'Demo Preceptor',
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

function demoEffectiveAssignment(date: string, value: any, fallbackArea: any): EffectiveEmployeeAssignment {
  const code = String(value || 'OFF').trim().toUpperCase() || 'OFF';
  const classified = classifyScheduleCode(code, { rosterType: String(fallbackArea || '').trim().toLowerCase() });
  return {
    date,
    code,
    label: String(classified.displayLabel || code),
    area: String(classified.area || fallbackArea || '').trim().toLowerCase(),
    shift: classified.shift === 'night' ? 'night' : classified.shift === 'day' ? 'day' : '',
    isWorking: classified.isWorking === true,
    isOff: classified.classification === 'off',
    source: 'employee_roster',
  };
}

function codeChangeAssignmentError(assignments: EffectiveEmployeeAssignment[], dates: string[], shift: ShiftKey, loading: boolean, loadError: string) {
  if (loading) return '';
  if (loadError) return loadError;
  if (!dates.length || assignments.length !== dates.length) return 'The employee schedule could not be verified for the selected date.';
  if (assignments.some((item) => !item.isWorking)) return 'Code Change is only available when the employee is working on the selected date. OFF, leave, and unavailable days must use the appropriate event instead.';
  const shifts = Array.from(new Set(assignments.map((item) => item.shift).filter(Boolean)));
  if (shifts.length !== 1) return 'The scheduled shift could not be resolved for the selected date.';
  if (shifts[0] !== shift) return `The employee is scheduled on the ${shifts[0] === 'night' ? 'Night' : 'Day'} shift for this date.`;
  return '';
}

function formatArea(value: any) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'all') return 'All';
  if (raw === 'cc') return 'Critical Care';
  if (raw === 'gc') return 'General Care';
  if (raw === 'er') return 'ER';
  if (raw === 'cctt_bronch') return 'CCTT + Bronch';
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

const baseScreenStyles = StyleSheet.create({
  eventsHero: { borderRadius: 28, padding: 11, marginBottom: 8, minHeight: 0, overflow: 'hidden', ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 214, height: 214, borderRadius: 107, right: -90, top: -104 },
  heroOrbLargeDay: { backgroundColor: 'rgba(245,166,35,0.14)' },
  heroOrbLargeNight: { backgroundColor: 'rgba(102,81,199,0.20)' },
  heroOrbSmall: { position: 'absolute', width: 132, height: 132, borderRadius: 66, left: -70, bottom: -72, backgroundColor: 'rgba(102,81,199,0.14)' },
  heroHalo: { position: 'absolute', width: 112, height: 112, borderRadius: 56, right: 18, top: 57, borderWidth: 1, borderColor: 'rgba(169,216,255,0.17)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  heroNavButton: { width: 36, height: 36, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroBrandPill: { minHeight: 34, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)', paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroMark: { width: 32, height: 32, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  heroBrandMarkText: { color: colors.white, fontSize: 10.5, fontWeight: '900', letterSpacing: -0.2 },
  heroBrandText: { color: 'rgba(255,255,255,0.86)', fontSize: 11.5, fontWeight: '900' },
  heroCreateButton: { minHeight: 36, borderRadius: 13, backgroundColor: 'rgba(255,111,97,0.90)', paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(255,181,171,0.24)' },
  heroCreateTitle: { color: colors.white, fontSize: 12.5, fontWeight: '900' },
  heroContentRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  heroCopy: { flex: 1, minWidth: 0, paddingRight: 3 },
  heroKicker: { color: '#FFB0A6', fontSize: 9.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.9 },
  heroTitle: { color: colors.white, fontSize: 26, lineHeight: 30, fontWeight: '900', letterSpacing: -0.9, marginTop: 2 },
  heroSubtitle: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3, maxWidth: 190 },
  heroVisual: { width: 112, height: 82, flexShrink: 0, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  heroVisualOrbitOuter: { position: 'absolute', width: 108, height: 82, borderRadius: 42, borderWidth: 1, borderColor: 'rgba(169,216,255,0.18)' },
  heroVisualOrbitInner: { position: 'absolute', width: 78, height: 58, borderRadius: 30, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  heroShiftCard: { position: 'absolute', width: 56, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', padding: 7 },
  heroShiftCardBack: { left: 9, top: 14, transform: [{ rotate: '-8deg' }] },
  heroShiftCardFront: { right: 8, bottom: 13, transform: [{ rotate: '6deg' }] },
  heroShiftAccent: { position: 'absolute', left: 0, top: 8, bottom: 8, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  heroShiftAccentAmber: { backgroundColor: '#E5B352' },
  heroShiftAccentLavender: { backgroundColor: '#9F90EA' },
  heroShiftCardTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroShiftMiniDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,111,97,0.86)' },
  heroShiftMiniDotSoft: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(169,216,255,0.58)' },
  heroShiftLine: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.42)', marginTop: 7 },
  heroShiftLineShort: { width: 25, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', marginTop: 6 },
  heroVisualConnector: { position: 'absolute', width: 42, height: 1, backgroundColor: 'rgba(255,255,255,0.22)', transform: [{ rotate: '-34deg' }] },
  heroVisualNode: { position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,111,97,0.92)', borderWidth: 4, borderColor: 'rgba(11,35,71,0.86)', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  heroVisualSparkOne: { position: 'absolute', width: 7, height: 7, borderRadius: 4, right: 9, top: 11, backgroundColor: 'rgba(112,213,155,0.74)' },
  heroVisualSparkTwo: { position: 'absolute', width: 5, height: 5, borderRadius: 3, left: 13, bottom: 9, backgroundColor: 'rgba(169,216,255,0.78)' },
  heroContextRail: { minHeight: 38, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heroDutyRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroDutyDate: { color: 'rgba(255,255,255,0.78)', fontSize: 11, lineHeight: 15, fontWeight: '800', flexShrink: 1 },
  heroDutyDivider: { width: 3, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.42)' },
  heroPulseTrack: { height: 10, marginTop: 5, justifyContent: 'center', position: 'relative' },
  heroPulseLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginHorizontal: 3 },
  heroPulseDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  heroPulseDotFirst: { left: 4 },
  heroPulseDotActive: { left: '48%', width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,111,97,0.92)' },
  heroPulseDotLast: { right: 4 },
  workspaceCard: { backgroundColor: colors.white, borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 9, marginBottom: 9, ...shadow.soft },
  segmentedTabs: { flexDirection: 'row', gap: 5, borderRadius: 17, backgroundColor: colors.cream2, padding: 3, marginBottom: 8, alignItems: 'center' },
  segmentedTab: { minHeight: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  segmentedTabActive: { backgroundColor: colors.navy, ...shadow.soft },
  segmentedTabText: { color: eventExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900', textAlign: 'center' },
  segmentedTabTextActive: { color: colors.white },
  myEventsButton: { minHeight: 38, borderRadius: 13, backgroundColor: colors.cream2, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  myEventsButtonText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  rangeSearchRow: { flexDirection: 'row', marginTop: 8 },
  rangePill: { minHeight: 38, borderRadius: 15, paddingHorizontal: 11, backgroundColor: colors.cream2, flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  shiftIdentityChip: { alignSelf: 'flex-start', minHeight: 30, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 5 },
  shiftIdentityCompact: { minHeight: 27, paddingHorizontal: 8, paddingVertical: 4 },
  shiftIdentityDay: { backgroundColor: eventShiftIdentityColors.day.background, borderColor: eventShiftIdentityColors.day.border },
  shiftIdentityNight: { backgroundColor: eventShiftIdentityColors.night.background, borderColor: eventShiftIdentityColors.night.border },
  shiftIdentityText: { fontSize: 11.5, fontWeight: '900' },
  shiftIdentityTextDay: { color: eventShiftIdentityColors.day.text },
  shiftIdentityTextNight: { color: eventShiftIdentityColors.night.text },
  currentMiniChip: { borderRadius: 999, backgroundColor: colors.navy, paddingHorizontal: 6, paddingVertical: 2, marginLeft: 1 },
  currentMiniChipText: { color: colors.white, fontSize: 8.5, lineHeight: 11, fontWeight: '900', letterSpacing: 0.45 },
  timelineSlotHeader: { minHeight: 46, paddingHorizontal: 2, paddingVertical: 7, marginTop: 5, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  timelineRail: { width: 18, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  timelineSlotDot: { width: 8, height: 8, borderRadius: 4, zIndex: 2 },
  timelineRailLine: { position: 'absolute', top: 0, bottom: -15, width: 1, backgroundColor: colors.lightBorder },
  timelineSlotText: { flex: 1, minWidth: 0 },
  timelineSlotKicker: { fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.55 },
  timelineSlotKickerDay: { color: eventShiftIdentityColors.day.text },
  timelineSlotKickerNight: { color: eventShiftIdentityColors.night.text },
  timelineSlotDate: { color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 1 },
  timelineCurrentChip: { borderRadius: 999, backgroundColor: colors.navy, paddingHorizontal: 8, paddingVertical: 4 },
  timelineCurrentChipText: { color: colors.white, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.45 },
  timelineEarlierChip: { borderRadius: 999, backgroundColor: colors.coralSoft, paddingHorizontal: 7, paddingVertical: 4 },
  timelineEarlierChipText: { color: eventExperienceColors.coralText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.3 },
  actionableScope: { minHeight: 58, borderRadius: 16, backgroundColor: '#FFF8F5', borderWidth: 1, borderColor: 'rgba(255,111,97,0.1)', padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9 },
  actionableScopeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  actionableScopeIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  actionableScopeTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  actionableScopeSub: { color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  searchShell: { minHeight: 46, borderRadius: 16, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12 },
  createHero: { borderRadius: 22, padding: 14, overflow: 'hidden' },
  createHeroOrb: { position: 'absolute', width: 120, height: 120, borderRadius: 60, right: -46, top: -62, backgroundColor: 'rgba(255,111,97,0.10)' },
  createKicker: { color: '#FFB0A6', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9 },
  createTitle: { color: colors.white, fontSize: 23, lineHeight: 27, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 },
  createSub: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 4 },
  createCloseButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  typeIconWrap: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  typeIconWrapActive: { backgroundColor: colors.purpleSoft },
  typeSelectedMark: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center' },
  typeTileTextActive: { color: colors.purple },
  reviewSummaryCard: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, ...shadow.soft },
  reviewSummaryHead: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 10 },
  reviewSummaryIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  reviewSummaryKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  reviewSummaryTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', marginTop: 2 },
  reviewSummarySub: { color: eventExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  filterHead: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 7 },
  dateButton: { flex: 1, minHeight: 48, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateButtonText: { color: colors.text, fontSize: 12.5, fontWeight: '900', flexShrink: 1 },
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
  rangeLabel: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  searchInput: { flex: 1, minHeight: 44, paddingHorizontal: 0, color: colors.text, fontSize: 14, fontWeight: '800' },
  summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  summaryItem: { flex: 1, minHeight: 76, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', padding: 8, ...shadow.soft },
  summaryValue: { color: colors.text, fontSize: 24, fontWeight: '900' },
  summaryLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 3, textAlign: 'center' },
  fieldErrorText: { color: colors.red, fontSize: 12, lineHeight: 17, fontWeight: '800', marginTop: 6 },
  mutationConflictCard: { marginTop: 12, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,111,97,0.30)', backgroundColor: '#FFF4F1', padding: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 11, ...shadow.soft },
  mutationConflictIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  mutationConflictKicker: { color: colors.coral, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  mutationConflictTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  mutationConflictText: { color: eventExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  mutationConflictMeta: { color: colors.coral, fontSize: 10.5, fontWeight: '900', marginTop: 5 },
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
  sheet: { height: '94%', backgroundColor: colors.cream, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 16, borderWidth: 1, borderColor: colors.lightBorder },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sheetScroll: { flex: 1, minHeight: 0 },
  sheetTitle: { color: colors.text, fontSize: 27, lineHeight: 31, fontWeight: '900', letterSpacing: -0.55 },
  sheetSub: { color: eventExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  closeButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  stepRow: { flexDirection: 'row', gap: 5, marginBottom: 10, marginTop: 10 },
  stepDot: { flex: 1, minHeight: 40, borderRadius: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  stepDotActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  stepText: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  stepTextActive: { color: '#fff' },
  optionGrid: {},
  typeTile: { width: '100%', minHeight: 96, borderRadius: 19, padding: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, justifyContent: 'space-between', position: 'relative', ...shadow.soft },
  typeTileActive: { borderColor: 'rgba(102,81,199,0.65)', backgroundColor: '#FBFAFF' },
  typeTileText: { color: colors.text, fontSize: 14, lineHeight: 17, fontWeight: '900', marginTop: 10 },
  dateWideButton: { minHeight: 60, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  fieldMiniLabel: { color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.35 },
  dateWideText: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  inputLabel: { color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.45, textTransform: 'uppercase', marginBottom: 7, marginTop: 8 },
  optionalLabel: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800' },
  input: { minHeight: 50, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 12, color: colors.text, fontSize: 14, fontWeight: '700' },
  durationStepper: { minHeight: 64, borderRadius: 19, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, ...shadow.soft },
  durationStepButton: { width: 50, height: 50, borderRadius: 17, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  durationStepButtonDisabled: { opacity: 0.4 },
  durationValueWrap: { minWidth: 92, alignItems: 'center', justifyContent: 'center' },
  durationValue: { color: colors.text, fontSize: 22, fontWeight: '900' },
  durationUnit: { color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', marginTop: 1 },
  autoAreaNote: { marginTop: 14, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(102,81,199,0.18)', backgroundColor: '#F5F2FF', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 9 },
  autoAreaNoteText: { flex: 1, color: colors.purple, fontSize: 12, lineHeight: 17, fontWeight: '900' },
  assignmentCard: { padding: 14, marginBottom: 10 },
  assignmentHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  assignmentIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  assignmentCode: { color: colors.text, fontSize: 15.5, fontWeight: '900' },
  assignmentLabel: { color: eventExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  assignmentDays: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  assignmentDayPill: { borderRadius: 999, backgroundColor: colors.cream2, paddingHorizontal: 9, paddingVertical: 5 },
  assignmentDayText: { color: colors.text, fontSize: 10, fontWeight: '900' },
  assignmentMore: { color: colors.mutedText, fontSize: 10, fontWeight: '900', alignSelf: 'center' },
  codeGuard: { borderRadius: 18, backgroundColor: colors.coralSoft, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 8 },
  codeGuardText: { flex: 1, color: colors.coral, fontSize: 12, lineHeight: 17, fontWeight: '900' },
  shiftCodeSelector: { minHeight: 66, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, ...shadow.soft },
  shiftCodeSelectorIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#F5F2FF', alignItems: 'center', justifyContent: 'center' },
  shiftCodeSelectorLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  shiftCodeSelectorValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 2 },
  shiftCodeSelectorPlaceholder: { color: colors.mutedText },
  inlineModalOverlay: { zIndex: 90, elevation: 50 },
  inlineModalOverlayTop: { backgroundColor: 'rgba(7,20,38,0.54)', justifyContent: 'center' },
  inlineConfirmSafe: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  discardCard: { width: '100%', maxWidth: 460, borderRadius: 26, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 20, ...shadow.soft },
  discardIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  discardTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900' },
  discardText: { color: eventExperienceColors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '700', marginTop: 6 },
  discardActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  discardButton: { backgroundColor: colors.coral },
  codePickerOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(7,20,38,0.48)' },
  codePickerSheet: { maxHeight: '86%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 16, paddingTop: 10, borderWidth: 1, borderColor: colors.lightBorder },
  codePickerHandle: { width: 42, height: 5, borderRadius: 999, backgroundColor: colors.lightBorder, alignSelf: 'center', marginBottom: 12 },
  codePickerHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  codePickerKicker: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  codePickerTitle: { color: colors.text, fontSize: 23, fontWeight: '900', marginTop: 3 },
  codePickerSub: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '800', marginTop: 3 },
  codePickerClose: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  codePickerSearch: { minHeight: 50, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 14, marginBottom: 10 },
  codePickerSearchInput: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800', paddingVertical: 0 },
  codeGroup: { marginTop: 10, marginBottom: 8 },
  codeGroupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  codeGroupTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  codeGroupCount: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  codeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  codeTile: { minWidth: 70, minHeight: 46, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  codeTileSupervisor: { minWidth: 92, borderColor: 'rgba(102,81,199,0.26)', backgroundColor: '#F8F6FF' },
  codeTileSupervisorText: { color: colors.purple },
  supervisorCodeBadge: { borderRadius: 999, backgroundColor: colors.purpleSoft, paddingHorizontal: 5, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', gap: 2 },
  supervisorCodeBadgeText: { color: colors.purple, fontSize: 8, fontWeight: '900', letterSpacing: 0.35 },
  codeTileActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
  codeTileText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  codeTileTextActive: { color: colors.sage },
  traineeCoverageCard: { borderRadius: 24, borderWidth: 1, borderColor: 'rgba(102,81,199,0.16)', padding: 15, marginTop: 14, marginBottom: 6, overflow: 'hidden', ...shadow.soft },
  traineeCoverageOrbOne: { position: 'absolute', width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(102,81,199,0.055)', right: -32, top: -44 },
  traineeCoverageOrbTwo: { position: 'absolute', width: 70, height: 70, borderRadius: 35, backgroundColor: 'rgba(75,164,135,0.055)', left: -24, bottom: -28 },
  traineeCoverageHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  traineeCoverageHeroIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  traineeCoverageKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 1.05 },
  traineeCoverageTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  traineeCoverageSub: { color: eventExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  traineeCoverageProgress: { minWidth: 42, height: 32, borderRadius: 999, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  traineeCoverageProgressDone: { backgroundColor: colors.sageSoft },
  traineeCoverageProgressText: { color: colors.purple, fontSize: 11, fontWeight: '900' },
  traineeCoverageProgressTextDone: { color: colors.sage },
  traineeCoverageLoading: { minHeight: 52, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.72)', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, marginTop: 13 },
  traineeCoverageLoadingText: { color: eventExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '800' },
  traineeCoverageRetry: { alignSelf: 'flex-start', minHeight: 44, borderRadius: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(102,81,199,0.18)', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, marginTop: 13 },
  traineeCoverageRetryText: { color: colors.purple, fontSize: 12.5, fontWeight: '900' },
  traineeCoverageUseAll: { minHeight: 70, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(102,81,199,0.16)', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, marginTop: 13 },
  traineeCoverageUseAllAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  traineeCoverageUseAllAvatarText: { color: colors.purple, fontSize: 13, fontWeight: '900' },
  traineeCoverageUseAllLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.35, textTransform: 'uppercase' },
  traineeCoverageUseAllName: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  traineeCoverageUseAllAction: { minHeight: 38, borderRadius: 13, backgroundColor: colors.purple, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 10 },
  traineeCoverageUseAllActionText: { color: colors.white, fontSize: 10.5, fontWeight: '900' },
  traineeCoverageRow: { minHeight: 72, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.86)', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, marginTop: 9 },
  traineeCoverageRowSelected: { borderColor: 'rgba(75,164,135,0.32)', backgroundColor: '#FBFFFD' },
  traineeCoverageRowUnavailable: { borderColor: 'rgba(226,100,88,0.20)', backgroundColor: '#FFFDFC' },
  traineeCoverageAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  traineeCoverageAvatarSelected: { backgroundColor: colors.sageSoft },
  traineeCoverageAvatarText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  traineeCoverageAvatarTextSelected: { color: colors.sage },
  traineeCoverageRowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  traineeCoverageTrainee: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 17, fontWeight: '900' },
  traineeCoverageDate: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900' },
  traineeCoverageTrainer: { color: colors.sage, fontSize: 12.5, lineHeight: 17, fontWeight: '900', marginTop: 3 },
  traineeCoverageTrainerPending: { color: colors.coral },
  traineeCoverageMeta: { color: eventExperienceColors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  traineeCoverageComplete: { minHeight: 42, borderRadius: 15, backgroundColor: colors.sageSoft, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 11 },
  traineeCoverageCompleteText: { color: colors.sage, fontSize: 11.5, fontWeight: '900' },
  trainerPickerSheet: { maxHeight: '88%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 16, paddingTop: 10, borderWidth: 1, borderColor: colors.lightBorder },
  trainerPickerHeader: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  trainerPickerHeroAvatar: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  trainerPickerHeroAvatarText: { color: colors.purple, fontSize: 14, fontWeight: '900' },
  trainerPickerTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 2 },
  trainerPickerRow: { minHeight: 70, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, marginBottom: 9 },
  trainerPickerRowActive: { borderColor: 'rgba(75,164,135,0.34)', backgroundColor: '#FBFFFD' },
  trainerPickerAvatar: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  trainerPickerAvatarActive: { backgroundColor: colors.sageSoft },
  trainerPickerAvatarText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  trainerPickerAvatarTextActive: { color: colors.sage },
  trainerPickerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  trainerPickerName: { flexShrink: 1, color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  trainerPickerMeta: { color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  bestMatchBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, backgroundColor: colors.purpleSoft, paddingHorizontal: 7, paddingVertical: 4 },
  bestMatchBadgeText: { color: colors.purple, fontSize: 8, fontWeight: '900', letterSpacing: 0.45 },
  reviewCoverageCard: { borderRadius: 22, backgroundColor: '#FBFFFD', borderWidth: 1, borderColor: 'rgba(75,164,135,0.24)', padding: 14, marginTop: 12 },
  reviewCoverageHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  reviewCoverageIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.sageSoft, alignItems: 'center', justifyContent: 'center' },
  reviewCoverageKicker: { color: colors.sage, fontSize: 9, fontWeight: '900', letterSpacing: 0.75 },
  reviewCoverageTitle: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  reviewCoverageRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 9, marginTop: 8 },
  reviewCoverageDate: { minWidth: 52, color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  reviewCoverageTrainee: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  reviewCoverageTrainer: { color: colors.sage, fontSize: 11.5, fontWeight: '800', marginTop: 2 },
  textArea: { minHeight: 86, paddingTop: 12, textAlignVertical: 'top' },
  segment: { flexDirection: 'row', gap: 10 },
  areaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  segmentButton: { flex: 1, minWidth: '45%', minHeight: 48, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  segmentButtonDay: { backgroundColor: eventShiftIdentityColors.day.surfaceBackground, borderColor: eventShiftIdentityColors.day.surfaceBorder },
  segmentButtonNight: { backgroundColor: eventShiftIdentityColors.night.surfaceBackground, borderColor: eventShiftIdentityColors.night.surfaceBorder },
  segmentButtonActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  segmentButtonDayActive: { backgroundColor: eventShiftIdentityColors.day.activeBackground, borderColor: eventShiftIdentityColors.day.activeBorder },
  segmentButtonNightActive: { backgroundColor: eventShiftIdentityColors.night.activeBackground, borderColor: eventShiftIdentityColors.night.activeBorder },
  segmentButtonText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  segmentButtonTextDay: { color: eventShiftIdentityColors.day.text },
  segmentButtonTextNight: { color: eventShiftIdentityColors.night.text },
  segmentButtonTextActive: { color: '#fff' },
  segmentButtonTextDayActive: { color: eventShiftIdentityColors.day.activeText },
  segmentButtonTextNightActive: { color: eventShiftIdentityColors.night.activeText },
  lookupCard: { padding: 14 },
  amendLockedCard: { padding: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderColor: 'rgba(102,81,199,0.22)', backgroundColor: '#FBFAFF' },
  amendLockedIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  amendLockedKicker: { color: colors.purple, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  amendLockedTitle: { color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 3 },
  amendLockedText: { color: eventExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 4 },
  selectedEmployeeCard: { padding: 16, marginBottom: 12 },
  selectedEmployeeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  lockedChip: { borderRadius: 999, backgroundColor: colors.purpleSoft, paddingHorizontal: 8, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 4 },
  lockedChipText: { color: colors.purple, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.55 },
  selectedEmployeeName: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: -0.35, marginTop: 6 },
  selectedEmployeeMeta: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 18, marginTop: 4 },
  changeEmployeeButton: { marginTop: 12, flex: 0 },
  cardMiniTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 10 },
  suggestionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 8 },
  employeeRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, padding: 14, marginBottom: 10 },
  employeeRowActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
  employeeName: { color: colors.text, fontSize: 14, lineHeight: 17, fontWeight: '900' },
  employeeMeta: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '700', marginTop: 3 },
  warningText: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 8, lineHeight: 17 },
  reviewNote: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '700', lineHeight: 18, marginTop: 12 },
  sheetActions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  primaryButtonText: { color: colors.navy, fontSize: 14.5, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  rejectButton: { backgroundColor: colors.redSoft, borderColor: colors.redSoft },
  rejectButtonText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  detailsHead: { marginBottom: 8 },
});
const s = baseScreenStyles;


// Bulk selection is deliberately below the frozen Events Hero.
const bulkUiStyles = StyleSheet.create({
  findIdButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  findIdButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  nameResults: {marginTop: 8, gap: 4},
  nameResultButton: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1},
  searchHint: { fontSize: 12, lineHeight: 17, marginTop: 8, paddingHorizontal: 3 },
  selectButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 12 },
  selectButtonText: { fontSize: 13, fontWeight: '800' },
  toolbar: { marginTop: 12, padding: 14, borderRadius: 16, gap: 8 },
  toolbarTitle: { fontSize: 15, lineHeight: 20, fontWeight: '800' },
  toolbarSubtitle: { fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 4 },
  actionButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9, alignSelf: 'flex-start' },
  actionButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  outcomeDismiss: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  confirmCard: { width: '100%', maxWidth: 420, borderRadius: 22, padding: 20, gap: 16 },
  confirmTitle: { fontSize: 20, fontWeight: '900' },
  confirmBody: { fontSize: 15, lineHeight: 22 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 },
  cancelButton: { minHeight: 44, paddingHorizontal: 15, justifyContent: 'center', alignItems: 'center' },
});
