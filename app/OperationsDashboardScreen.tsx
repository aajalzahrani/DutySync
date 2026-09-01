import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, serverTimestamp, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { FieldRow, PremiumCard, roleKey, ui } from './DutySyncUI';
import DutySyncAdBanner from './DutySyncAdBanner';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import OfficialScheduleExportModal from './OfficialScheduleExportModal';
import {
  defaultCoverageSettings,
  getClinicIdealCount,
  getEducationIdealCount,
  normalizeCoverageSettings,
} from './coverageSettings';
import {
  extractTrainerNumber,
  formatOrienteeAreaLabel,
  formatOrienteeShiftLabel,
  isOrienteeShiftCode,
  normalizeOrienteeAreaKey,
  normalizeOrienteeCode,
  normalizeOrienteeShiftKey,
  orienteeMatchesTrainer,
  resolveOrienteeTargetContext,
  trainerMatchesOrienteeShift,
} from './orienteeUtils';
import { addIsoDateDays, getOperationalShiftSlots, type OperationalShiftCode } from './shiftTiming';
import { loadConfirmedBookingLeaveImpactMap, loadConfirmedBookingLeaveImpactMapStrict } from './bookingScheduleImpact';
import { isDemoUser } from './demoData';
import {
  buildLoadStatsDocumentId,
  createLoadStatsRequestTracker,
  createLoadStatsSelection,
} from './loadStats/loadStatsIdentity';
import {
  createDashboardLoadStatsSelections,
  createDashboardLoadStatsSnapshot,
  createDashboardTileLoadStatsSelection,
  createLoadStatsNavigationParams,
  isValidDashboardLoadStatsSnapshot,
  replaceDashboardLoadStatsResult,
  selectDashboardLoadStatsResult,
  type DashboardLoadStatsSnapshot,
} from './loadStats/loadStatsDashboardBinding';
import {
  consumeDashboardLoadStatsSavedSelections,
  createDashboardLoadStatsFreshnessTracker,
  type DashboardLoadStatsFreshnessTracker,
} from './loadStats/loadStatsDashboardFreshness';
import { readLoadStats } from './loadStats/loadStatsFirestoreService';
import type { LoadStatsGroupSummary, LoadStatsReadResult, LoadStatsReadStatus, LoadStatsSelection } from './loadStats/loadStatsTypes';
import type { MobileSchedulingDisabledNotice } from './mobileSchedulingOperations';
import { classifyScheduleCode, isEducation9DCode } from './scheduleCodeContract';
import {
  buildDashboardContext,
  createDashboardLoadToken,
  dashboardContextKey,
  isCurrentDashboardLoadToken,
} from './dashboard/dashboardContext';
import {
  patchDashboardCoverageDate,
  refreshSelectedCoverageTileFromDay,
  selectCoverageDayForSelectedTile,
} from './dashboard/liveEventCoverageRefresh';
import type { DashboardContext, DashboardLoadToken } from './dashboard/dashboardTypes';
import { createClinicMidnightScheduler, type ClinicMidnightScheduler } from './dashboard/clinicMidnightRollover';
import OnDutySupervisorsCard from './dashboard/supervisors/OnDutySupervisorsCard';
import { DashboardChapter, DashboardLoadingState, OperationsDashboardHero } from './dashboard/OperationsDashboardExperience';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { usePortalPresentation } from './portal/PortalPresentationContext';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import AdaptiveGrid from './components/AdaptiveGrid';
import { useAppSession } from './session/AppSessionContext';
import { useRoster } from './useRoster';
import {
  actingSupervisorAreaLabel,
  actingSupervisorMinutesRemaining,
  actingSupervisorPhaseLabel,
  actingSupervisorShiftLabel,
  formatActingSupervisorExpiry,
  isActingSupervisorSlotAllowed,
  type ActingSupervisorAccess,
} from './actingSupervisor/actingSupervisorAccess';
import { useActingSupervisorAccess } from './actingSupervisor/useActingSupervisorAccess';
import { setDoc } from './viewAs/guardedFirestore';
import {
  buildEducationCalendarContext,
  selectEducationCoverageForDate,
  selectEducationOrienteesForCoverageDay,
  type EducationCoverageSelection,
} from './dashboard/educationCalendarContext';
import { initialEventWorkflowState } from './events/eventWorkflow';
import { selectAvailableShiftCodeTargets, selectCodeChangeEligibilityAssignments } from './events/shiftCodeAvailability';
import { loadEventScheduleContext } from './events/eventScheduleContext';
import { createOperationalShiftEvent, ShiftEventOperationalMutationError } from './events/shiftEventMutation';
import type {
  CoverageDay,
  CoverageShiftKey,
  DashboardEventImpact,
  OnDutyStaffMember,
  OrienteeDetailRow,
  OrienteeManualAssignment,
  OrienteeStaffMember,
  SelectedCoverageTile,
  StaffAdjustmentDoc,
} from './dashboard/coverage/coverageTypes';
import {
  COVERAGE_ADJUSTMENT_AREAS as STAFF_ADJUSTMENT_AREAS,
  COVERAGE_ADJUSTMENT_LABELS as STAFF_ADJUSTMENT_LABELS,
  countCoverageCategory as countCoverageArea,
  countCoverageDutyArea as countArea,
  countCoverageEducator9D as countEducator9D,
  coverageStaffKey as staffKey,
  coverageEventAppliesOnDate,
  normalizeCoverageEmployeeId as normalizeAdjustmentEmployeeId,
  normalizeCoverageEventArea,
  normalizeCoverageShift,
  selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts,
  selectCoverageShiftBlock,
  selectCoverageShiftFromOperationalSlot,
  selectCoverageTotalForShift,
  selectOrderedCoverageSections,
  selectOrienteeStatusProjection,
  toCoverageDutyStaffMember as toStaffMember,
} from './dashboard/coverage/coverageSelectors';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const OWNER_REFRESH_TTL = 10 * 60 * 1000;
const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };
const DASHBOARD_CACHE_SCHEMA_VERSION = 'v4';
const DASHBOARD_SUMMARY_CACHE_KEY = 'dutysync:dashboard:summary:v6';
const DASHBOARD_COVERAGE_CACHE_KEY = `dutysync:dashboard:coverage:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_ONCALL_CACHE_KEY = `dutysync:dashboard:oncall:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_META_CACHE_KEY = `dutysync:dashboard:meta:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_BASE_COVERAGE_CACHE_KEY = 'dutysync:dashboard:base-coverage:v1';
const COVERAGE_TYPES = ['cc', 'gc', 'admin', 'ambulatory'];
const ACTIVE_EVENT_IMPACT_STATUSES = [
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
];
type QuickCodeChangeTarget = {
  key: string;
  area: string;
  areaLabel: string;
  code: string;
  label: string;
  kind: 'coverage' | 'supervisor';
};

type TrainerCandidate = OnDutyStaffMember & {
  __suggestedTrainer?: boolean;
  __currentTrainer?: boolean;
};

type CoverageAdjustChangeHandler = (nextSelected?: SelectedCoverageTile | null) => void;

type DashboardLoadStatsRefreshOptions = Readonly<{
  cycleId: number;
  authoritative: boolean;
  additionalSelections?: readonly LoadStatsSelection[];
}>;

export default function OperationsDashboardScreen({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const portalPresentation = usePortalPresentation();
  const isPortalPresentation = route?.params?.presentation === 'web' || portalPresentation?.isPortalWeb === true;
  const currentRole = roleKey(user?.role);
  const demo = isDemoUser(user);
  const actingSupervisorRequested = !demo && currentRole === 'employee' && route?.params?.actingSupervisor === true;
  const actingEmployeeId = session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '';
  const {
    loading: actingRosterLoading,
    items: actingRosterItems,
  } = useRoster(actingSupervisorRequested ? actingEmployeeId : '', { includePreviousOperationalDay: true });
  const actingSupervisorAccess = useActingSupervisorAccess(actingRosterItems, actingSupervisorRequested);
  const isOwnerUser = currentRole === 'owner';
  const refreshCooldownMs = isOwnerUser ? OWNER_REFRESH_TTL : TWO_HOURS;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [summary, setSummary] = useState<any>(null);
  const [coverage, setCoverage] = useState<any>(null);
  const [onCallWeek, setOnCallWeek] = useState<any[]>([]);
  const [selectedCoverageTile, setSelectedCoverageTile] = useState<SelectedCoverageTile | null>(null);
  const selectedCoverageTileRef = useRef<SelectedCoverageTile | null>(null);
  const [dashboardContext, setDashboardContext] = useState<DashboardContext>(() => buildDashboardContext({
    now: new Date(),
    userRole: roleKey(user?.role),
  }));
  const [officialExportVisible, setOfficialExportVisible] = useState(false);
  const inFlightDashboardLoadRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const inFlightDashboardFocusRef = useRef<Promise<void> | null>(null);
  const dashboardFocusActiveRef = useRef(false);
  const latestDashboardLoadRef = useRef<DashboardLoadToken>({ id: 0, contextKey: '', context: dashboardContext });
  const clinicMidnightSchedulerRef = useRef<ClinicMidnightScheduler | null>(null);
  const lastValidSummaryRef = useRef<{ contextKey: string; summary: any } | null>(null);
  const baseCoverageDocsByDateRef = useRef<Record<string, any[]>>({});
  const baseCoverageRosterUploadIdRef = useRef('');
  const baseCoverageCacheHydratedRosterIdRef = useRef('');
  const baseCoverageCacheHydrationRef = useRef<Promise<void> | null>(null);
  const liveEventImpactsByDateRef = useRef<Record<string, DashboardEventImpact[]>>({});
  const liveEventSnapshotReadyDatesRef = useRef<Set<string>>(new Set());
  const liveEventRefreshRevisionRef = useRef<Record<string, number>>({});
  const liveEventRefreshInFlightRef = useRef<Record<string, Promise<void>>>({});
  const loadStatsFreshnessRef = useRef<DashboardLoadStatsFreshnessTracker | null>(null);
  const [loadStatsRefreshingKeys, setLoadStatsRefreshingKeys] = useState<readonly string[]>([]);
  if (!loadStatsFreshnessRef.current) {
    loadStatsFreshnessRef.current = createDashboardLoadStatsFreshnessTracker(readLoadStats);
  }
  const canExportOfficialSchedule = ['owner', 'operation'].includes(roleKey(user?.role));

  const mobileSchedulingDisabledNotice = route?.params?.mobileSchedulingDisabledNotice as MobileSchedulingDisabledNotice | undefined;
  const shownMobileSchedulingNoticeRef = useRef<string | null>(null);
  const lastScheduleChangeSignalRef = useRef<string>('');
  const scheduleChangeSignalInitializedRef = useRef(false);

  useEffect(() => {
    const noticeId = String(mobileSchedulingDisabledNotice?.id || '').trim();
    if (!noticeId || shownMobileSchedulingNoticeRef.current === noticeId) return;

    shownMobileSchedulingNoticeRef.current = noticeId;
    Alert.alert(
      mobileSchedulingDisabledNotice?.title || 'Schedule management moved',
      mobileSchedulingDisabledNotice?.message || 'Schedule management is moving to the DutySync Scheduler web workspace. Employee schedules remain available in DutySync.',
    );
    navigation?.setParams?.({ mobileSchedulingDisabledNotice: undefined });
  }, [mobileSchedulingDisabledNotice?.id, mobileSchedulingDisabledNotice?.message, mobileSchedulingDisabledNotice?.title, navigation]);

  useEffect(() => {
    if (actingSupervisorRequested && !actingSupervisorAccess) {
      dashboardFocusActiveRef.current = false;
      return undefined;
    }
    if (demo) {
      loadDemoDashboard();
      const unsubscribe = navigation?.addListener?.('focus', () => loadDemoDashboard());
      return unsubscribe;
    }
    void handleDashboardFocus();
    const unsubscribeFocus = navigation?.addListener?.('focus', () => {
      void handleDashboardFocus();
    });
    const unsubscribeBlur = navigation?.addListener?.('blur', () => {
      dashboardFocusActiveRef.current = false;
    });
    return () => {
      unsubscribeFocus?.();
      unsubscribeBlur?.();
      dashboardFocusActiveRef.current = false;
    };
  }, [
    navigation,
    demo,
    user?.employeeId,
    user?.id,
    user?.email,
    user?.role,
    actingSupervisorRequested,
    actingSupervisorAccess?.code,
    actingSupervisorAccess?.area,
    actingSupervisorAccess?.assignment.dateKey,
    actingSupervisorAccess?.assignment.shift,
    actingSupervisorAccess?.expiresAtIso,
  ]);

  useEffect(() => {
    const scheduler = createClinicMidnightScheduler({
      getNow: () => new Date(),
      onMidnight: handleClinicMidnightRollover,
    });
    clinicMidnightSchedulerRef.current?.clear();
    clinicMidnightSchedulerRef.current = scheduler;
    scheduler.schedule();

    const unsubscribeFocus = navigation?.addListener?.('focus', scheduler.schedule);
    const unsubscribeBlur = navigation?.addListener?.('blur', scheduler.clear);
    return () => {
      unsubscribeFocus?.();
      unsubscribeBlur?.();
      scheduler.clear();
      if (clinicMidnightSchedulerRef.current === scheduler) {
        clinicMidnightSchedulerRef.current = null;
      }
    };
  }, [navigation, demo, user?.employeeId, user?.id, user?.email, user?.role]);

  useEffect(() => {
    if (demo) return undefined;
    const timer = setInterval(() => {
      void loadDashboard();
    }, TWO_HOURS);
    return () => clearInterval(timer);
  }, [navigation, demo, user?.employeeId, user?.id, user?.email, user?.role]);

  useEffect(() => {
    if (demo) return undefined;
    return onSnapshot(
      doc(db, 'systemSignals', 'scheduleChanges'),
      snapshot => {
        const isInitialSnapshot = !scheduleChangeSignalInitializedRef.current;
        scheduleChangeSignalInitializedRef.current = true;
        if (!snapshot.exists()) return;
        const data = snapshot.data() || {};
        const timestamp = data.updatedAt?.toMillis?.()
          || Number(data.updatedAt?.seconds || 0) * 1000
          || String(data.updatedAtIso || '');
        const signalKey = `${String(data.swapId || '')}:${String(timestamp || '')}`;
        if (!signalKey || signalKey === ':') return;
        if (isInitialSnapshot) {
          lastScheduleChangeSignalRef.current = signalKey;
          return;
        }
        if (lastScheduleChangeSignalRef.current === signalKey) return;
        lastScheduleChangeSignalRef.current = signalKey;
        void loadDashboard(true, true);
      },
      error => console.log('Dashboard schedule change listener error:', error),
    );
  }, [demo, user?.employeeId, user?.id, user?.email, user?.role]);

  const liveEventDatesKey = useMemo(() => {
    const dates = uniqueStrings([
      summary?.todayCoverage?.date,
      summary?.nextCoverage?.date,
      ...(Array.isArray(summary?.weeklyCoverage) ? summary.weeklyCoverage.map((day: CoverageDay) => day?.date) : []),
    ]).filter(isIsoDate);
    return dates.join('|');
  }, [summary?.todayCoverage?.date, summary?.nextCoverage?.date, summary?.weeklyCoverage]);

  function alignBaseCoverageRoster(rosterUploadId: string) {
    const normalizedRosterUploadId = String(rosterUploadId || '').trim();
    if (!normalizedRosterUploadId) return;
    if (
      baseCoverageRosterUploadIdRef.current
      && baseCoverageRosterUploadIdRef.current !== normalizedRosterUploadId
    ) {
      baseCoverageDocsByDateRef.current = {};
      baseCoverageCacheHydratedRosterIdRef.current = '';
      baseCoverageCacheHydrationRef.current = null;
    }
    baseCoverageRosterUploadIdRef.current = normalizedRosterUploadId;
  }

  function rememberBaseCoverageDocs(
    docsByDate: Record<string, any[]>,
    rosterUploadId: string,
    replace = false,
  ) {
    const normalizedRosterUploadId = String(rosterUploadId || '').trim();
    if (normalizedRosterUploadId) alignBaseCoverageRoster(normalizedRosterUploadId);
    if (replace) baseCoverageDocsByDateRef.current = {};
    Object.entries(docsByDate || {}).forEach(([date, docs]) => {
      if (!isIsoDate(date) || !Array.isArray(docs)) return;
      baseCoverageDocsByDateRef.current[date] = docs;
    });
  }

  async function hydrateBaseCoverageCache(rosterUploadId: string) {
    const normalizedRosterUploadId = String(rosterUploadId || '').trim();
    if (!normalizedRosterUploadId) return;
    alignBaseCoverageRoster(normalizedRosterUploadId);
    if (baseCoverageCacheHydratedRosterIdRef.current === normalizedRosterUploadId) return;

    const existing = baseCoverageCacheHydrationRef.current;
    if (existing) {
      await existing;
      if (baseCoverageCacheHydratedRosterIdRef.current === normalizedRosterUploadId) return;
    }

    const task = (async () => {
      const cached = await readCachedJson(DASHBOARD_BASE_COVERAGE_CACHE_KEY);
      if (baseCoverageRosterUploadIdRef.current !== normalizedRosterUploadId) return;
      if (String(cached?.rosterUploadId || '').trim() === normalizedRosterUploadId) {
        const cachedDocs = cached?.docsByDate && typeof cached.docsByDate === 'object'
          ? cached.docsByDate as Record<string, any[]>
          : {};
        const currentDocs = baseCoverageDocsByDateRef.current;
        baseCoverageDocsByDateRef.current = { ...cachedDocs, ...currentDocs };
      }
      baseCoverageCacheHydratedRosterIdRef.current = normalizedRosterUploadId;
    })();
    baseCoverageCacheHydrationRef.current = task;
    try {
      await task;
    } finally {
      if (baseCoverageCacheHydrationRef.current === task) {
        baseCoverageCacheHydrationRef.current = null;
      }
    }
  }

  async function persistBaseCoverageCache(rosterUploadId: string) {
    const normalizedRosterUploadId = String(rosterUploadId || '').trim();
    if (!normalizedRosterUploadId || baseCoverageRosterUploadIdRef.current !== normalizedRosterUploadId) return;
    await writeCachedJson(DASHBOARD_BASE_COVERAGE_CACHE_KEY, {
      rosterUploadId: normalizedRosterUploadId,
      docsByDate: baseCoverageDocsByDateRef.current,
    });
  }

  async function loadBaseCoverageDocsForDates(dates: string[], rosterUploadId: string) {
    const uniqueDates = uniqueStrings(dates).filter(isIsoDate);
    if (!uniqueDates.length) return {} as Record<string, any[]>;
    const normalizedRosterUploadId = String(rosterUploadId || '').trim();
    if (!normalizedRosterUploadId) return loadCoverageDocsByDates(uniqueDates);

    await hydrateBaseCoverageCache(normalizedRosterUploadId);
    alignBaseCoverageRoster(normalizedRosterUploadId);
    const missingDates = uniqueDates.filter((date) => !Array.isArray(baseCoverageDocsByDateRef.current[date]));
    if (missingDates.length) {
      const loaded = await loadCoverageDocsByDates(missingDates);
      if (baseCoverageRosterUploadIdRef.current === normalizedRosterUploadId) {
        rememberBaseCoverageDocs(loaded, normalizedRosterUploadId);
        await persistBaseCoverageCache(normalizedRosterUploadId);
      }
    }

    return uniqueDates.reduce<Record<string, any[]>>((result, date) => {
      result[date] = baseCoverageDocsByDateRef.current[date] || [];
      return result;
    }, {});
  }

  async function loadBaseCoverageDocsForLiveEventDate(date: string) {
    const expectedRosterUploadId = String(lastValidSummaryRef.current?.summary?.scheduleStatus?.rosterUploadId || '').trim();
    const docsByDate = await loadBaseCoverageDocsForDates([date], expectedRosterUploadId);
    return docsByDate[date] || [];
  }

  async function loadDashboardImpactMap(dates: string[]) {
    const uniqueDates = uniqueStrings(dates).filter(isIsoDate);
    const result: Record<string, DashboardEventImpact[]> = {};
    uniqueDates.forEach((date) => { result[date] = []; });
    if (!uniqueDates.length) return result;

    const unresolvedDates = uniqueDates.filter((date) => !liveEventSnapshotReadyDatesRef.current.has(date));
    const [bookingImpactsByDate, queriedShiftEventsByDate] = await Promise.all([
      loadConfirmedBookingLeaveImpactMap(uniqueDates),
      loadShiftEventImpactMapByQuery(unresolvedDates),
    ]);

    uniqueDates.forEach((date) => {
      const shiftEvents = liveEventSnapshotReadyDatesRef.current.has(date)
        ? liveEventImpactsByDateRef.current[date] || []
        : queriedShiftEventsByDate[date] || [];
      result[date] = [
        ...shiftEvents,
        ...((bookingImpactsByDate[date] || []) as DashboardEventImpact[]),
      ];
    });
    return result;
  }

  function scheduleLiveEventCoverageRefresh(date: string) {
    if (!isIsoDate(date)) return;
    const revision = (liveEventRefreshRevisionRef.current[date] || 0) + 1;
    liveEventRefreshRevisionRef.current[date] = revision;
    const previous = liveEventRefreshInFlightRef.current[date] || Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        const activeDashboardLoad = inFlightDashboardLoadRef.current?.promise;
        if (activeDashboardLoad) {
          await activeDashboardLoad.catch(() => undefined);
        }
        if (liveEventRefreshRevisionRef.current[date] !== revision) return;

        const validBeforeRead = lastValidSummaryRef.current;
        const loadTokenBeforeRead = latestDashboardLoadRef.current;
        if (!validBeforeRead || validBeforeRead.contextKey !== loadTokenBeforeRead.contextKey) return;
        if (!summaryContainsCoverageDate(validBeforeRead.summary, date)) return;

        try {
          const [baseDocs, bookingImpactsByDate] = await Promise.all([
            loadBaseCoverageDocsForLiveEventDate(date),
            loadConfirmedBookingLeaveImpactMapStrict([date]),
          ]);
          if (liveEventRefreshRevisionRef.current[date] !== revision) return;

          if (
            latestDashboardLoadRef.current.id !== loadTokenBeforeRead.id
            || inFlightDashboardLoadRef.current?.promise
          ) {
            scheduleLiveEventCoverageRefresh(date);
            return;
          }

          const validAtCommit = lastValidSummaryRef.current;
          if (!validAtCommit || validAtCommit.contextKey !== loadTokenBeforeRead.contextKey) return;
          if (!summaryContainsCoverageDate(validAtCommit.summary, date)) return;

          const shiftEventImpacts = liveEventImpactsByDateRef.current[date] || [];
          const impacts = [
            ...shiftEventImpacts,
            ...((bookingImpactsByDate[date] || []) as DashboardEventImpact[]),
          ];
          const nextSummary = patchDashboardCoverageDate({
            summary: validAtCommit.summary,
            context: loadTokenBeforeRead.context,
            date,
            docs: baseDocs,
            impacts,
          });

          lastValidSummaryRef.current = { contextKey: validAtCommit.contextKey, summary: nextSummary };
          setSummary(nextSummary);

          const selected = selectedCoverageTileRef.current;
          if (selected?.date === date) {
            const nextSelectedDay = selectCoverageDayForSelectedTile(nextSummary, selected);
            const nextSelected = refreshSelectedCoverageTileFromDay(selected, nextSelectedDay);
            if (nextSelected) {
              selectedCoverageTileRef.current = nextSelected;
              setSelectedCoverageTile(nextSelected);
            }
          }

          await writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary);
        } catch (error) {
          console.log('Dashboard targeted Event refresh error:', error);
        }
      });

    liveEventRefreshInFlightRef.current[date] = task;
    task.then(
      () => {
        if (liveEventRefreshInFlightRef.current[date] === task) delete liveEventRefreshInFlightRef.current[date];
      },
      () => {
        if (liveEventRefreshInFlightRef.current[date] === task) delete liveEventRefreshInFlightRef.current[date];
      },
    );
  }

  function commitOperationalEventToDashboard(eventId: string, rawEvent: any) {
    const impact = normalizeDashboardEventImpact(eventId, rawEvent);
    const previousDates = Object.entries(liveEventImpactsByDateRef.current)
      .filter(([, items]) => (items || []).some((item) => item.id === eventId))
      .map(([date]) => date);
    const dates = uniqueStrings([
      ...previousDates,
      ...(Array.isArray(impact.affectedDates) ? impact.affectedDates : []),
      impact.startDate,
      impact.endDate,
    ]).filter(isIsoDate);
    const active = ACTIVE_EVENT_IMPACT_STATUSES.includes(impact.status);
    dates.forEach((date) => {
      const current = (liveEventImpactsByDateRef.current[date] || []).filter((item) => item.id !== eventId);
      liveEventImpactsByDateRef.current[date] = active && coverageEventAppliesOnDate(impact, date)
        ? [...current, impact]
        : current;
      if (summaryContainsCoverageDate(lastValidSummaryRef.current?.summary, date)) {
        scheduleLiveEventCoverageRefresh(date);
      }
    });
  }

  useEffect(() => {
    if (demo) return undefined;
    const dates = liveEventDatesKey.split('|').filter(isIsoDate);
    if (!dates.length) return undefined;

    const unsubscribers = dates.map((date) => onSnapshot(
      query(
        collection(db, 'shiftEvents'),
        where('affectedDates', 'array-contains', date),
        where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
        limit(120),
      ),
      (snapshot) => {
        liveEventImpactsByDateRef.current[date] = snapshot.docs
          .map((docSnap) => normalizeDashboardEventImpact(docSnap.id, docSnap.data()))
          .filter((event) => coverageEventAppliesOnDate(event, date));
        liveEventSnapshotReadyDatesRef.current.add(date);
        scheduleLiveEventCoverageRefresh(date);
      },
      (error) => console.log('Dashboard live event listener error:', error),
    ));

    return () => {
      dates.forEach((date) => {
        liveEventSnapshotReadyDatesRef.current.delete(date);
        delete liveEventImpactsByDateRef.current[date];
      });
      unsubscribers.forEach((unsubscribe) => unsubscribe?.());
    };
  }, [demo, liveEventDatesKey]);

  function selectCoverageTile(tile: SelectedCoverageTile | null) {
    selectedCoverageTileRef.current = tile;
    setSelectedCoverageTile(tile);
    setDashboardContext((current) => {
      const selectedShift = normalizeCoverageShift(tile?.coverageDay?.activeShift || tile?.shift) || current.currentSlot.shift;
      const selectedDateKey = isIsoDate(tile?.date) ? tile.date : current.currentSlot.dateKey;
      return Object.freeze({
        ...current,
        selectedDateKey,
        selectedShift,
        loadStatsDateKey: selectedDateKey,
        loadStatsShift: selectedShift,
      });
    });
  }

  function buildLoadContext(now: Date) {
    const selectedTile = selectedCoverageTileRef.current;
    const selectedShift = normalizeCoverageShift(
      selectedTile?.coverageDay?.activeShift || selectedTile?.shift,
    );
    const baseContext = buildDashboardContext({
      now,
      selectedDateKey: isIsoDate(selectedTile?.date) ? selectedTile?.date : undefined,
      selectedShift: selectedShift || undefined,
      userRole: currentRole,
    });
    if (!actingSupervisorAccess) return baseContext;
    return scopeDashboardContextForActingSupervisor(baseContext, actingSupervisorAccess, selectedTile);
  }

  async function handleDashboardFocus() {
    if (actingSupervisorRequested && !actingSupervisorAccess) return;
    if (dashboardFocusActiveRef.current) {
      const currentFocus = inFlightDashboardFocusRef.current;
      if (currentFocus) await currentFocus;
      return;
    }
    dashboardFocusActiveRef.current = true;
    const capturedNow = new Date();
    const loadContext = buildLoadContext(capturedNow);
    const slots = operationalSlotsFromDashboardContext(loadContext);
    const dashboardSelections = createDashboardLoadStatsSelections([slots.current, slots.next]);
    const savedSelections = consumeDashboardLoadStatsSavedSelections();
    const tracker = loadStatsFreshnessRef.current!;
    const cycleId = tracker.beginCycle();
    const refreshKeys = uniqueStrings(
      [...dashboardSelections, ...savedSelections].map((selection) => buildLoadStatsDocumentId(selection)),
    );
    setLoadStatsRefreshingKeys(refreshKeys);

    const promise = loadDashboard(false, false, capturedNow, {
      cycleId,
      authoritative: true,
      additionalSelections: savedSelections,
    });
    inFlightDashboardFocusRef.current = promise;
    try {
      await promise;
    } finally {
      if (tracker.isCurrentCycle(cycleId)) setLoadStatsRefreshingKeys([]);
      if (inFlightDashboardFocusRef.current === promise) inFlightDashboardFocusRef.current = null;
    }
  }

  async function loadDashboardLoadStats(
    blocks: Array<{ date: string; shift: string }>,
    refreshOptions?: DashboardLoadStatsRefreshOptions,
  ) {
    const dashboardSelections = createDashboardLoadStatsSelections(blocks);
    const additionalSelections = refreshOptions?.additionalSelections || [];
    const cycleId = refreshOptions?.cycleId ?? loadStatsFreshnessRef.current!.getCurrentCycleId();
    const outcome = await loadStatsFreshnessRef.current!.refreshSelections(
      [...dashboardSelections, ...additionalSelections],
      cycleId,
    );
    const resultByKey = new Map(
      outcome.results.map((result) => [buildLoadStatsDocumentId(result.selection), result]),
    );
    const dashboardResults = dashboardSelections.map((selection) => resultByKey.get(buildLoadStatsDocumentId(selection))!);
    return createDashboardLoadStatsSnapshot(dashboardResults);
  }

  function handleClinicMidnightRollover(capturedNow: Date) {
    const nextContext = buildLoadContext(capturedNow);
    const token = createDashboardLoadToken(latestDashboardLoadRef.current.id, nextContext);
    latestDashboardLoadRef.current = token;
    setDashboardContext(nextContext);

    if (demo) {
      loadDemoDashboard(nextContext);
      return;
    }

    if (!hasClinicCoverageForContext(lastValidSummaryRef.current?.summary, nextContext)) {
      void loadDashboard(true, true, capturedNow);
    }
  }

  function loadDemoDashboard(loadContext = buildLoadContext(new Date())) {
    setDashboardContext(loadContext);
    const bundle = buildDemoDashboardBundle(loadContext);
    setSummary(bundle.summary);
    setCoverage(bundle.coverage);
    setOnCallWeek(bundle.onCallWeek);
    setLoading(false);
    setRefreshing(false);
  }

  async function loadDashboard(
    force = false,
    bypassCooldown = false,
    capturedNow = new Date(),
    loadStatsRefreshOptions?: DashboardLoadStatsRefreshOptions,
  ) {
    if (actingSupervisorRequested && !actingSupervisorAccess) return;
    const loadContext = buildLoadContext(capturedNow);
    const slotsForLoad = operationalSlotsFromDashboardContext(loadContext);
    const contextKey = dashboardContextKey(loadContext);
    const requestKey = `${contextKey}:${force || bypassCooldown ? 'force' : 'normal'}:${loadStatsRefreshOptions?.cycleId ?? 'background'}`;
    const existingLoad = inFlightDashboardLoadRef.current;
    if (existingLoad?.key === requestKey) {
      await existingLoad.promise;
      return;
    }

    const token = createDashboardLoadToken(latestDashboardLoadRef.current.id, loadContext);
    latestDashboardLoadRef.current = token;
    setDashboardContext(loadContext);

    const promise = runDashboardLoad(force, bypassCooldown, slotsForLoad, token, loadStatsRefreshOptions);
    inFlightDashboardLoadRef.current = { key: requestKey, promise };
    try {
      await promise;
    } finally {
      if (inFlightDashboardLoadRef.current?.promise === promise) {
        inFlightDashboardLoadRef.current = null;
      }
    }
  }

  async function runDashboardLoad(
    force: boolean,
    bypassCooldown: boolean,
    slotsForLoad: ReturnType<typeof getOperationalShiftSlots>,
    token: DashboardLoadToken,
    loadStatsRefreshOptions?: DashboardLoadStatsRefreshOptions,
  ) {
    const { context: loadContext, contextKey } = token;
    const isCurrentRequest = () => isCurrentDashboardLoadToken(latestDashboardLoadRef.current, token);
    const authoritativeLoadStatsPromise = loadStatsRefreshOptions?.authoritative
      ? loadDashboardLoadStats([slotsForLoad.current, slotsForLoad.next], loadStatsRefreshOptions)
      : null;
    const commitValidSummary = (nextSummary: any) => {
      if (!isCurrentRequest()) return false;
      lastValidSummaryRef.current = { contextKey, summary: nextSummary };
      setSummary(nextSummary);
      setLoadError('');
      return true;
    };
    const loadPerformance = startPerformancePhase('dashboard', force ? 'forced-load' : 'initial-load');
    let loadPerformanceSettled = false;
    let corePerformance: ReturnType<typeof startPerformancePhase> | null = null;
    let corePerformanceSettled = false;
    let enrichmentPerformance: ReturnType<typeof startPerformancePhase> | null = null;
    let enrichmentPerformanceSettled = false;
    const markLoadSuccess = (source: string) => {
      if (loadPerformanceSettled) return;
      loadPerformanceSettled = true;
      loadPerformance.success({ source });
    };

    try {
      if (demo) {
        if (isCurrentRequest()) loadDemoDashboard(loadContext);
        markLoadSuccess('demo');
        return;
      }
      const [cachedSummary, cachedCoverage, cachedOnCall] = await Promise.all([
        readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),
        readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),
        readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),
      ]);
      const usableCachedSummary = summaryMatchesOperationalSlots(cachedSummary, slotsForLoad) ? cachedSummary : null;
      const hasUsableSummaryCache = !!usableCachedSummary;
      if (cachedCoverage && isCurrentRequest()) {
        setCoverage(cachedCoverage);
      }
      if (Array.isArray(cachedOnCall) && isCurrentRequest()) {
        setOnCallWeek(cachedOnCall);
      }
      if (hasUsableSummaryCache) {
        commitValidSummary(usableCachedSummary);
        if (isCurrentRequest()) setCoverage(cachedCoverage || fallbackCoverageSettings());
        if (isCurrentRequest()) setOnCallWeek(Array.isArray(cachedOnCall) ? cachedOnCall : []);
        if (isCurrentRequest()) setLoading(false);
        markLoadSuccess('cache');
      } else {
        if (isCurrentRequest()) setLoading(true);
      }

      const meta = await readDashboardMeta(user);
      const canHitServer = bypassCooldown || !hasUsableSummaryCache || shouldHitServer({ isOwnerUser, force, meta, refreshCooldownMs });

      if (!canHitServer) {
        const [scheduleStatus, authoritativeLoadStatsSnapshot] = await Promise.all([
          loadScheduleStatus(),
          authoritativeLoadStatsPromise || Promise.resolve(null),
        ]);
        const nextCachedSummary = {
          ...usableCachedSummary,
          scheduleStatus,
          ...(authoritativeLoadStatsSnapshot ? {
            loadStatsSnapshot: authoritativeLoadStatsSnapshot,
            loadStatsByContext: authoritativeLoadStatsSnapshot.valuesBySelection,
          } : {}),
        };
        commitValidSummary(nextCachedSummary);
        if (isCurrentRequest()) await writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextCachedSummary);
        markLoadSuccess('cache');
        return;
      }

      const scheduleStatusPromise = loadScheduleStatus();
      let scheduleStatus = usableCachedSummary?.scheduleStatus || fallbackSummary(loadContext).scheduleStatus;
      if (usableCachedSummary) scheduleStatus = await scheduleStatusPromise;
      const currentRosterUploadId = String(scheduleStatus?.rosterUploadId || '').trim();
      const cachedRosterUploadId = String(usableCachedSummary?.scheduleStatus?.rosterUploadId || '').trim();
      const cachedTodayDate = String(usableCachedSummary?.todayCoverage?.date || '').trim();
      const cachedNextDate = String(usableCachedSummary?.nextCoverage?.date || '').trim();
      const canLightRefresh = !force
        && !!usableCachedSummary
        && !!cachedRosterUploadId
        && cachedRosterUploadId === currentRosterUploadId
        && cachedTodayDate === slotsForLoad.current.date
        && cachedNextDate === slotsForLoad.next.date;

      if (canLightRefresh) {
        const { current: currentSlot, next: nextSlot } = slotsForLoad;
        const cachedTodayCoverage = normalizeCoverageDay(usableCachedSummary.todayCoverage, currentSlot.date, currentSlot.shift);
        const cachedNextCoverage = normalizeCoverageDay(usableCachedSummary.nextCoverage, nextSlot.date, nextSlot.shift);
        const cachedWeeklyCoverage = Array.isArray(usableCachedSummary.weeklyCoverage)
          ? usableCachedSummary.weeklyCoverage.map((day: any) => normalizeCoverageDay(day, day?.date || loadContext.riyadhCalendarDateKey))
          : [cachedTodayCoverage];
        const weeklyDates = uniqueStrings(cachedWeeklyCoverage.map((day: CoverageDay) => day.date));
        const eventDates = uniqueStrings([cachedTodayCoverage.date, cachedNextCoverage.date, ...weeklyDates]);
        const [loadStatsSnapshot, eventImpactsByDate, baseCoverageDocsByDate] = await Promise.all([
          authoritativeLoadStatsPromise || loadDashboardLoadStats([currentSlot, nextSlot], loadStatsRefreshOptions),
          loadDashboardImpactMap(eventDates),
          loadBaseCoverageDocsForDates(eventDates, currentRosterUploadId),
        ]);
        const baseRosterCoverage = selectDashboardRosterCoverage(loadContext, baseCoverageDocsByDate, weeklyDates);
        const baseTodayCoverage = baseRosterCoverage.current;
        const baseNextCoverage = baseRosterCoverage.next;
        const baseWeeklyCoverage = baseRosterCoverage.weeklyCoverage;
        const adjustedTodayCoverage = applyEventImpactsToCoverageDay(baseTodayCoverage, eventImpactsByDate[baseTodayCoverage.date] || []);
        const adjustedNextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
        const adjustedWeeklyCoverage = baseWeeklyCoverage.map((day: CoverageDay) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
        const nextSummary = {
          ...usableCachedSummary,
          todayCoverage: adjustedTodayCoverage,
          nextCoverage: adjustedNextCoverage,
          weeklyCoverage: adjustedWeeklyCoverage,
          loadStatsSnapshot,
          loadStatsByContext: loadStatsSnapshot.valuesBySelection,
          staffAdjustmentsToday: {},
          scheduleStatus,
          coverageSource: 'rosterDailyCoverage',
          lastRefreshAt: loadContext.capturedAtIso,
          refreshMode: 'light',
        };
        commitValidSummary(nextSummary);
        if (isCurrentRequest()) {
          await Promise.all([
            writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),
            writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),
          ]);
        }
        markLoadSuccess('light-refresh');
        return;
      }

      corePerformance = startPerformancePhase('dashboard', 'core-coverage');
      const coverageDates = dashboardRosterCoverageDates(loadContext);
      const coreCoverageDates = uniqueStrings([slotsForLoad.current.date, slotsForLoad.next.date]);
      const remainingCoverageDates = coverageDates.filter((date) => !coreCoverageDates.includes(date));
      const coverageSettingsPromise = getDoc(doc(db, 'settings', 'coverage'));
      const onCallPromise = loadOnCallForwardWeek(loadContext);
      const coreCoverageDocsPromise = loadCoverageDocsByDates(coreCoverageDates);
      const remainingCoverageDocsPromise = loadCoverageDocsByDates(remainingCoverageDates);
      const coreCoverageDocs = await coreCoverageDocsPromise;
      rememberBaseCoverageDocs(coreCoverageDocs, currentRosterUploadId);
      const coreRosterCoverage = selectDashboardRosterCoverage(loadContext, coreCoverageDocs, coreCoverageDates);
      const { weeklyCoverage: coreWeeklyCoverage, current: coreTodayCoverage, next: coreNextCoverage } = coreRosterCoverage;
      const baseSummary = {
        ...fallbackSummary(loadContext),
        ...(usableCachedSummary && typeof usableCachedSummary === 'object' ? usableCachedSummary : {}),
      };
      const coreSummary = {
        ...baseSummary,
        todayCoverage: coreTodayCoverage,
        nextCoverage: coreNextCoverage,
        weeklyCoverage: coreWeeklyCoverage,
        scheduleStatus,
        coverageSource: 'rosterDailyCoverage',
        lastRefreshAt: loadContext.capturedAtIso,
        refreshMode: 'core',
      };
      const hasDisplayedValidSummary = lastValidSummaryRef.current?.contextKey === contextKey;
      const coreCommitted = !hasDisplayedValidSummary && commitValidSummary(coreSummary);
      if (coreCommitted) {
        setCoverage(cachedCoverage || fallbackCoverageSettings());
        setLoading(false);
      }
      corePerformance.success({ coverageDocuments: coreCoverageDates.length * COVERAGE_TYPES.length });
      corePerformanceSettled = true;
      if (coreCommitted) markLoadSuccess('server-core');

      enrichmentPerformance = startPerformancePhase('dashboard', 'background-enrichment');
      const [coverageSnap, remainingCoverageDocs, nextOnCall, resolvedScheduleStatus] = await Promise.all([
        coverageSettingsPromise,
        remainingCoverageDocsPromise,
        onCallPromise,
        scheduleStatusPromise,
      ]);
      scheduleStatus = resolvedScheduleStatus;
      const resolvedRosterUploadId = String(scheduleStatus?.rosterUploadId || '').trim();
      rememberBaseCoverageDocs({ ...coreCoverageDocs, ...remainingCoverageDocs }, resolvedRosterUploadId, true);
      const rosterCoverage = selectDashboardRosterCoverage(
        loadContext,
        { ...coreCoverageDocs, ...remainingCoverageDocs },
        coverageDates,
      );
      const { weeklyCoverage, current: baseTodayCoverage, next: baseNextCoverage } = rosterCoverage;
      const nextCoverageSettings = normalizeCoverageSettings(coverageSnap.exists() ? coverageSnap.data() : null);
      const enrichedBaseSummary = baseSummary;
      const eventDates = uniqueStrings([baseTodayCoverage.date, baseNextCoverage.date, ...weeklyCoverage.map((day) => day.date)]);
      const [loadStatsSnapshot, eventImpactsByDate] = await Promise.all([
        authoritativeLoadStatsPromise || loadDashboardLoadStats([slotsForLoad.current, slotsForLoad.next], loadStatsRefreshOptions),
        loadDashboardImpactMap(eventDates),
      ]);
      const adjustedWeeklyCoverage = weeklyCoverage.map((day) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
      const todayCoverage = applyEventImpactsToCoverageDay(baseTodayCoverage, eventImpactsByDate[baseTodayCoverage.date] || []);
      const nextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
      const nextSummary = {
        ...enrichedBaseSummary,
        todayCoverage,
        nextCoverage,
        weeklyCoverage: adjustedWeeklyCoverage,
        loadStatsSnapshot,
        loadStatsByContext: loadStatsSnapshot.valuesBySelection,
        staffAdjustmentsToday: {},
        scheduleStatus,
        coverageSource: 'rosterDailyCoverage',
        lastRefreshAt: loadContext.capturedAtIso,
      };

      const committed = commitValidSummary(nextSummary);
      if (committed) {
        setCoverage(nextCoverageSettings);
        setOnCallWeek(nextOnCall);
      }

      if (isCurrentRequest()) {
        await Promise.all([
          writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),
          writeCachedJson(DASHBOARD_COVERAGE_CACHE_KEY, nextCoverageSettings),
          writeCachedJson(DASHBOARD_ONCALL_CACHE_KEY, nextOnCall),
          persistBaseCoverageCache(resolvedRosterUploadId),
          writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),
        ]);
      }
      enrichmentPerformance.success();
      enrichmentPerformanceSettled = true;
      markLoadSuccess('server');
    } catch (error) {
      if (corePerformance && !corePerformanceSettled) corePerformance.failure(error);
      if (enrichmentPerformance && !enrichmentPerformanceSettled) enrichmentPerformance.failure(error);
      if (!loadPerformanceSettled) {
        loadPerformanceSettled = true;
        loadPerformance.failure(error);
      }
      console.log('Dashboard load error:', error);
      const authoritativeLoadStatsSnapshot = authoritativeLoadStatsPromise
        ? await authoritativeLoadStatsPromise
        : null;
      const [cachedSummary, cachedCoverage, cachedOnCall] = await Promise.all([
        readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),
        readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),
        readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),
      ]);
      const usableCachedSummary = summaryMatchesOperationalSlots(cachedSummary, slotsForLoad) ? cachedSummary : null;
      const baseFallbackSummary = usableCachedSummary || (lastValidSummaryRef.current?.contextKey === contextKey ? lastValidSummaryRef.current.summary : null);
      const fallbackValidSummary = baseFallbackSummary && authoritativeLoadStatsSnapshot
        ? {
          ...baseFallbackSummary,
          loadStatsSnapshot: authoritativeLoadStatsSnapshot,
          loadStatsByContext: authoritativeLoadStatsSnapshot.valuesBySelection,
        }
        : baseFallbackSummary;
      if (fallbackValidSummary) {
        commitValidSummary(fallbackValidSummary);
        if (isCurrentRequest()) setLoading(false);
      } else if (isCurrentRequest()) {
        setLoadError(dataLoadErrorMessage(error, 'Dashboard data is temporarily unavailable.'));
        setLoading(false);
      }
      if (cachedCoverage && isCurrentRequest()) setCoverage(cachedCoverage);
      if (Array.isArray(cachedOnCall) && isCurrentRequest()) setOnCallWeek(cachedOnCall);
    } finally {
      if (isCurrentRequest() && lastValidSummaryRef.current?.contextKey === contextKey) setLoading(false);
      if (!loadPerformanceSettled && lastValidSummaryRef.current?.contextKey === contextKey) {
        markLoadSuccess('preserved-cache');
      }
    }
  }

  const data = summary || fallbackSummary(dashboardContext);
  const c = coverage || fallbackCoverageSettings();
  const { current: currentSlot, next: nextSlot } = operationalSlotsFromDashboardContext(dashboardContext);
  const currentCoverageShift = selectCoverageShiftFromOperationalSlot(currentSlot.shift);
  const nextCoverageShift = selectCoverageShiftFromOperationalSlot(nextSlot.shift);
  const today = normalizeCoverageDay(data.todayCoverage, currentSlot.date, currentSlot.shift);
  const nextCoverage = normalizeCoverageDay(data.nextCoverage, nextSlot.date, nextSlot.shift);
  const weeklyCoverage: CoverageDay[] = (Array.isArray(data.weeklyCoverage) ? data.weeklyCoverage : [today])
    .map((day: any) => normalizeCoverageDay(day, day?.date || dashboardContext.riyadhCalendarDateKey));
  const educationCalendarContext = useMemo(
    () => buildEducationCalendarContext(dashboardContext.educationCalendarDateKey),
    [dashboardContext.educationCalendarDateKey],
  );
  const todayEducationSelection = useMemo(
    () => selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>(
      weeklyCoverage,
      educationCalendarContext.todayDateKey,
    ),
    [weeklyCoverage, educationCalendarContext.todayDateKey],
  );
  const tomorrowEducationSelection = useMemo(
    () => selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>(
      weeklyCoverage,
      educationCalendarContext.tomorrowDateKey,
    ),
    [weeklyCoverage, educationCalendarContext.tomorrowDateKey],
  );
  const upcomingEducationDateKey = useMemo(
    () => addIsoDateDays(educationCalendarContext.todayDateKey, 2),
    [educationCalendarContext.todayDateKey],
  );
  const upcomingEducationSelection = useMemo(
    () => selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>(
      weeklyCoverage,
      upcomingEducationDateKey,
    ),
    [weeklyCoverage, upcomingEducationDateKey],
  );
  const todayEducationTile = buildEducationTile(
    'Today 9D',
    'school-outline',
    todayEducationSelection,
    getEducationIdealCount(c),
  );
  const tomorrowEducationTile = buildEducationTile(
    'Tomorrow 9D',
    'calendar-number-outline',
    tomorrowEducationSelection,
    getEducationIdealCount(c),
  );
  const upcomingEducationTile = buildEducationTile(
    'Upcoming 9D',
    'calendar-outline',
    upcomingEducationSelection,
    getEducationIdealCount(c),
  );
  const clinicCoverageDays = useMemo(() => {
    const daysByDate = new Map(weeklyCoverage.map((item) => [item.date, item]));
    return [dashboardContext.clinicCalendarDateKey, dashboardContext.nextClinicCalendarDateKey].map(
      (date) => daysByDate.get(date) || fallbackCoverageDay(date, 'DAY'),
    );
  }, [weeklyCoverage, dashboardContext.clinicCalendarDateKey, dashboardContext.nextClinicCalendarDateKey]);

  useEffect(() => {
    const selected = selectedCoverageTileRef.current;
    if (selected?.title === 'Today 9D' && selected.date !== todayEducationTile.date) {
      selectCoverageTile(todayEducationTile);
    } else if (selected?.title === 'Tomorrow 9D' && selected.date !== tomorrowEducationTile.date) {
      selectCoverageTile(tomorrowEducationTile);
    } else if (selected?.title === 'Upcoming 9D' && selected.date !== upcomingEducationTile.date) {
      selectCoverageTile(upcomingEducationTile);
    }
  }, [educationCalendarContext.todayDateKey, educationCalendarContext.tomorrowDateKey, upcomingEducationDateKey]);

  const weeklySharedMax = useMemo(
    () => weeklyCoverage.reduce((maxValue, item) => Math.max(maxValue, safeNumber(item.dayShift), safeNumber(item.nightShift)), 1),
    [weeklyCoverage],
  );
  const loadStatsRefreshingKeySet = useMemo(() => new Set(loadStatsRefreshingKeys), [loadStatsRefreshingKeys]);

  const shiftCoverageBlocks = useMemo(() => {
    const blocks = selectOrderedCoverageSections([
      selectCoverageShiftBlock({ day: today, shift: currentCoverageShift, coverageSettings: c, loadStatsByContext: data.loadStatsByContext, keyPrefix: 'current' }),
      selectCoverageShiftBlock({ day: nextCoverage, shift: nextCoverageShift, coverageSettings: c, loadStatsByContext: data.loadStatsByContext, keyPrefix: 'next' }),
    ]);
    return blocks.map((block) => {
      const hydratedItems = block.items.map((item) => {
        const selection = createDashboardTileLoadStatsSelection(item);
        const binding = selection
          ? selectDashboardLoadStatsResult(data.loadStatsSnapshot as DashboardLoadStatsSnapshot | undefined, selection)
          : null;
        const selectionKey = selection ? buildLoadStatsDocumentId(selection) : '';
        const loadStatsStatus = selectionKey && loadStatsRefreshingKeySet.has(selectionKey)
          ? 'loading'
          : binding?.status || 'error';
        return { ...item, loadStatsStatus };
      });
      const items = actingSupervisorAccess
        ? hydratedItems.filter((item) => String(item.area || '').trim().toLowerCase() === actingSupervisorAccess.area)
        : hydratedItems;
      return {
        ...block,
        items,
        total: actingSupervisorAccess ? items.reduce((sum, item) => sum + safeNumber(item.value), 0) : block.total,
      };
    });
  }, [
    today,
    nextCoverage,
    currentCoverageShift,
    nextCoverageShift,
    c,
    data.loadStatsByContext,
    data.loadStatsSnapshot,
    loadStatsRefreshingKeySet,
    actingSupervisorAccess?.area,
  ]);

  const activeShift = currentCoverageShift === 'night' ? 'Night' : 'Day';
  const totalActive = selectCoverageTotalForShift(today, currentCoverageShift);
  const currentCcCount = currentCoverageShift === 'night' ? safeNumber(today.ccNight) : safeNumber(today.ccDay);
  const currentGcCount = currentCoverageShift === 'night' ? safeNumber(today.gcNight) : safeNumber(today.gcDay);
  const currentErCount = currentCoverageShift === 'night' ? safeNumber(today.erNight) : safeNumber(today.erDay);
  const lastRefreshDate = useMemo(() => toDate(data?.lastRefreshAt), [data?.lastRefreshAt]);
  const metaRefreshDate = lastRefreshDate;
  const canRefresh = isOwnerUser || !metaRefreshDate || Date.now() - metaRefreshDate.getTime() >= refreshCooldownMs;
  const nextRefresh = metaRefreshDate && !isOwnerUser ? new Date(metaRefreshDate.getTime() + refreshCooldownMs) : null;

  async function refreshData() {
    if (!canRefresh) {
      const meta = await readDashboardMeta(user);
      const lastServerRefreshAt = toDate(meta?.lastServerRefreshAt);
      const remaining = lastServerRefreshAt ? Math.max(0, refreshCooldownMs - (Date.now() - lastServerRefreshAt.getTime())) : refreshCooldownMs;
      Alert.alert('Refresh limited', `Dashboard can be refreshed again in ${formatCooldown(remaining)}.`);
      return;
    }
    let loadStatsCycleId: number | null = null;
    try {
      setRefreshing(true);
      const capturedNow = new Date();
      const loadContext = buildLoadContext(capturedNow);
      const slots = operationalSlotsFromDashboardContext(loadContext);
      const selections = createDashboardLoadStatsSelections([slots.current, slots.next]);
      const tracker = loadStatsFreshnessRef.current!;
      const cycleId = tracker.beginCycle();
      loadStatsCycleId = cycleId;
      setLoadStatsRefreshingKeys(selections.map((selection) => buildLoadStatsDocumentId(selection)));
      await loadDashboard(true, false, capturedNow, { cycleId, authoritative: true });
    } catch (error) {
      console.log('Dashboard refresh error:', error);
      Alert.alert('Error', 'Could not refresh dashboard.');
    } finally {
      if (loadStatsCycleId !== null && loadStatsFreshnessRef.current!.isCurrentCycle(loadStatsCycleId)) {
        setLoadStatsRefreshingKeys([]);
      }
      setRefreshing(false);
    }
  }

  function commitModalLoadStatsResult(result: LoadStatsReadResult) {
    if (result.selection.group === 'clinics') return;
    const slots = operationalSlotsFromDashboardContext(dashboardContext);
    const expectedSelections = createDashboardLoadStatsSelections([slots.current, slots.next]);
    setSummary((currentSummary: any) => {
      if (!currentSummary) return currentSummary;
      const nextSnapshot = replaceDashboardLoadStatsResult(
        currentSummary.loadStatsSnapshot as DashboardLoadStatsSnapshot | undefined,
        result,
        expectedSelections,
      );
      if (!nextSnapshot) return currentSummary;
      const nextSummary = {
        ...currentSummary,
        loadStatsSnapshot: nextSnapshot,
        loadStatsByContext: nextSnapshot.valuesBySelection,
      };
      lastValidSummaryRef.current = {
        contextKey: dashboardContextKey(dashboardContext),
        summary: nextSummary,
      };
      return nextSummary;
    });
  }

  return (
    <SafeAreaView style={[ui.screen, isPortalPresentation && s.portalScreen]} edges={isPortalPresentation ? [] : ['top']}>
      <ScrollView
        contentContainerStyle={[
          ui.scroll,
          isPortalPresentation && s.portalScroll,
          {
            paddingBottom: route?.name === 'DashboardTab' && !isPortalPresentation
              ? getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: false })
              : isPortalPresentation ? 30 : Math.max(36, insets.bottom + 16),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {!isPortalPresentation
          && route?.name === 'Dashboard'
          && (loading || !summary || (actingSupervisorRequested && (actingRosterLoading || !actingSupervisorAccess)))
          && (
            <TouchableOpacity
              style={s.dashboardBackUtility}
              onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              activeOpacity={0.86}
              hitSlop={HIT_SLOP_10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={colors.navy} />
            </TouchableOpacity>
          )}
        {actingSupervisorRequested && (actingRosterLoading || !actingSupervisorAccess) ? (
          <ActingSupervisorAccessGate loading={actingRosterLoading} onHome={() => navigation?.navigate?.('Home')} />
        ) : loading ? (
          <DashboardLoadingState />
        ) : !summary && loadError ? (
          <PremiumCard style={s.dashboardErrorCard}>
            <View style={s.dashboardErrorIcon}>
              <Ionicons name="cloud-offline-outline" size={28} color={colors.coral} />
            </View>
            <Text style={s.dashboardErrorEyebrow}>LIVE OPERATIONS</Text>
            <Text style={s.dashboardErrorTitle}>Dashboard unavailable</Text>
            <Text style={s.dashboardErrorText}>{loadError}</Text>
            <TouchableOpacity
              style={s.dashboardRetryButton}
              onPress={() => void loadDashboard(true, true)}
              activeOpacity={0.86}
              hitSlop={HIT_SLOP_10}
              accessibilityRole="button"
              accessibilityLabel="Retry loading dashboard"
            >
              <Ionicons name="refresh-outline" size={17} color="#FFFFFF" />
              <Text style={s.dashboardRetryText}>Try Again</Text>
            </TouchableOpacity>
          </PremiumCard>
        ) : (
          <>
            {actingSupervisorAccess ? (
              <ActingSupervisorDashboardHero
                access={actingSupervisorAccess}
                currentCount={safeNumber(shiftCoverageBlocks[0]?.total)}
                nextCount={safeNumber(shiftCoverageBlocks[1]?.total)}
                refreshing={refreshing}
                onRefresh={refreshData}
                showBack={!isPortalPresentation && route?.name === 'Dashboard'}
                onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              />
            ) : (
              <OperationsDashboardHero
                portal={isPortalPresentation}
                roleLabel={formatDashboardRoleLabel(currentRole)}
                dateLabel={formatShortDate(today.date)}
                shiftLabel={activeShift}
                totalActive={totalActive}
                ccCount={currentCcCount}
                gcCount={currentGcCount}
                erCount={currentErCount}
                  refreshing={refreshing}
                canRefresh={canRefresh}
                lastRefreshLabel={lastRefreshDate ? formatTime(lastRefreshDate) : 'Not yet'}
                nextRefreshLabel={canRefresh ? 'Ready' : undefined}
                onRefresh={refreshData}
                showBack={!isPortalPresentation && route?.name === 'Dashboard'}
                onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
              />
            )}

            <DashboardChapter
              eyebrow="RIGHT NOW"
              title="Live Operations"
              subtitle={actingSupervisorAccess ? 'Your assigned area across the current and immediate next shift' : 'Current and next shift readiness at a glance'}
              icon="pulse-outline"
              tone="coral"
            />

            <AdaptiveGrid
              minItemWidth={isPortalPresentation ? 410 : 280}
              maxColumns={isPortalPresentation ? 2 : 1}
              gap={isPortalPresentation ? 14 : 0}
              style={s.dashboardModuleGrid}
              testID="dashboard-live-operations-grid"
            >
              <View style={s.dashboardModule}>
                <SectionHeader icon="pulse-outline" title="Coverage" subtitle="Active shift appears first" tone="coral" />
                <PremiumCard style={StyleSheet.flatten([s.sectionCard, isPortalPresentation && s.portalSectionCard])}>
                  {shiftCoverageBlocks.map((block, index) => (
                    <React.Fragment key={block.key}>
                      {index > 0 && <Divider />}
                      <CoverageShiftBlock
                        title={block.title}
                        subtitle={formatShortDate(block.date)}
                        total={block.total}
                        items={block.items}
                        onTilePress={selectCoverageTile}
                      />
                    </React.Fragment>
                  ))}
                </PremiumCard>
              </View>

              <View style={s.dashboardModule}>
                <SectionHeader icon="people-outline" title="On-Duty Supervisors" subtitle="Current and next operational shifts" tone="sage" />
                <OnDutySupervisorsCard
                  allowedArea={actingSupervisorAccess?.area}
                  current={{
                    date: currentSlot.date,
                    dateLabel: formatShortDate(currentSlot.date),
                    shift: currentSlot.shift,
                    coverageDay: today,
                  }}
                  next={{
                    date: nextSlot.date,
                    dateLabel: formatShortDate(nextSlot.date),
                    shift: nextSlot.shift,
                    coverageDay: nextCoverage,
                  }}
                />
              </View>
            </AdaptiveGrid>

            {!actingSupervisorAccess && (
              <>
                <DashboardChapter
                  eyebrow="FORWARD LOOK"
                  title="Planning Ahead"
                  subtitle="Seven-day staffing, clinics, education and on-call coverage"
                  icon="calendar-outline"
                  tone="blue"
                />

                <SectionHeader icon="analytics-outline" title="Weekly View" subtitle="Day and night staffing · 7 days forward" tone="blue" />
                <PremiumCard style={StyleSheet.flatten([s.sectionCard, isPortalPresentation && s.portalSectionCard])}>
                  <View style={s.weekHeader}>
                    <View style={s.weekLeadCopy}>
                      <Text style={s.weekEyebrow}>SHIFT TREND</Text>
                      <Text style={s.weekLeadTitle}>Staffing through the week</Text>
                    </View>
                    <View style={s.weekLegend}>
                      <View style={s.weekLegendItem}><View style={[s.weekLegendDot, s.weekDayBar]} /><Text style={s.weekLegendText}>Day</Text></View>
                      <View style={s.weekLegendItem}><View style={[s.weekLegendDot, s.weekNightBar]} /><Text style={s.weekLegendText}>Night</Text></View>
                    </View>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.weekGraph}>
                    {weeklyCoverage.map((item) => (
                      <WeeklyBar key={item.date} item={item} maxValue={weeklySharedMax} />
                    ))}
                  </ScrollView>
                </PremiumCard>

                <SectionHeader icon="heart-outline" title="Clinics" subtitle="Today and the next clinic day" tone="sage" />
                <AdaptiveGrid
                  minItemWidth={isPortalPresentation ? 360 : 280}
                  maxColumns={isPortalPresentation ? 2 : 1}
                  gap={isPortalPresentation ? 12 : 0}
                  style={s.dashboardModuleGrid}
                  testID="dashboard-clinics-days-grid"
                >
                  <ClinicsDayCard
                    title="Clinics Today"
                    date={dashboardContext.clinicCalendarDateKey}
                    item={clinicCoverageDays[0]}
                    settings={c}
                    onTilePress={selectCoverageTile}
                  />
                  <ClinicsDayCard
                    title="Next Clinic Day"
                    date={dashboardContext.nextClinicCalendarDateKey}
                    item={clinicCoverageDays[1]}
                    settings={c}
                    onTilePress={selectCoverageTile}
                  />
                </AdaptiveGrid>

                <SectionHeader icon="call-outline" title="On-call This Week" subtitle="Seven-day on-call roster" tone="coral" />
                <PremiumCard style={StyleSheet.flatten([s.sectionCard, isPortalPresentation && s.portalSectionCard])}>
                  {onCallWeek.length ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.onCallRail}>
                      {onCallWeek.map((item) => <OnCallChip key={item.date} item={item} />)}
                    </ScrollView>
                  ) : (
                    <View style={s.inlineEmptyState}>
                      <View style={s.inlineEmptyIcon}><Ionicons name="call-outline" size={20} color={colors.mutedText} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.inlineEmptyTitle}>No on-call schedule available</Text>
                        <Text style={s.inlineEmptyText}>This week’s on-call roster has not been published to the dashboard.</Text>
                      </View>
                    </View>
                  )}
                </PremiumCard>

                <DashboardChapter
                  eyebrow="WORKFLOW"
                  title="Operational Signals"
                  subtitle="Schedule freshness and publishing tools"
                  icon="git-network-outline"
                  tone="purple"
                />

                <AdaptiveGrid
                  minItemWidth={isPortalPresentation ? 360 : 280}
                  maxColumns={1}
                  gap={0}
                  style={s.dashboardModuleGrid}
                  testID="dashboard-workflow-signals-grid"
                >
                  <View style={s.dashboardModule}>
                    <SectionHeader icon="cloud-done-outline" title="Schedule Status" subtitle="Latest imported schedule data" tone="sage" />
                    <ScheduleStatusPanel status={data.scheduleStatus || {}} />
                  </View>
                </AdaptiveGrid>

                <DutySyncAdBanner placement="dashboard" />

                {canExportOfficialSchedule && (
                  <>
                    <SectionHeader icon="document-text-outline" title="Official Schedule Export" subtitle="Create the operational schedule package" tone="coral" />
                    <TouchableOpacity
                      style={[s.exportCard, isPortalPresentation && s.portalExportCard]}
                      onPress={() => setOfficialExportVisible(true)}
                      activeOpacity={0.88}
                      hitSlop={HIT_SLOP_8}
                      accessibilityRole="button"
                      accessibilityLabel="Export official schedule"
                    >
                      <View style={s.exportGraphic}>
                        <View style={s.exportPaperBack} />
                        <View style={s.exportPaperFront}>
                          <Ionicons name="document-text-outline" size={22} color={colors.coral} />
                          <View style={s.exportPaperLine} />
                          <View style={[s.exportPaperLine, s.exportPaperLineShort]} />
                        </View>
                        <View style={s.exportCheck}><Ionicons name="checkmark" size={16} color="#FFFFFF" /></View>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.exportEyebrow}>OWNER · OPERATION</Text>
                        <Text style={s.exportTitle}>Export Official Schedule</Text>
                        <Text style={s.exportSub}>Build the approved PDF or Excel package with signatures and optional appendix.</Text>
                      </View>
                      <View style={s.exportChevron}><Ionicons name="chevron-forward" size={20} color={colors.navy} /></View>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}
          </>
        )}

        <CoverageStaffModal
          selected={selectedCoverageTile}
          user={user}
          navigation={navigation}
          actingSupervisorAccess={actingSupervisorAccess}
          loadStatsFreshness={loadStatsFreshnessRef.current!}
          onLoadStatsResolved={commitModalLoadStatsResult}
          rosterUploadId={data.scheduleStatus?.rosterUploadId || ''}
          settings={c}
          onChanged={(nextSelected) => {
            if (nextSelected) {
              selectCoverageTile(nextSelected);
              setSummary((prev: any) => mergeSelectedTileIntoSummary(prev || fallbackSummary(dashboardContext), nextSelected));
            }
            void loadDashboard(true, true);
          }}
          onOperationalEventCommitted={(eventId, event) => commitOperationalEventToDashboard(eventId, event)}
          onClose={() => selectCoverageTile(null)}
        />
        <OfficialScheduleExportModal
          visible={officialExportVisible}
          onClose={() => setOfficialExportVisible(false)}
          user={user}
          defaultArea="all"
          defaultShift="both"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function scopeDashboardContextForActingSupervisor(
  baseContext: DashboardContext,
  access: ActingSupervisorAccess,
  selectedTile?: SelectedCoverageTile | null,
): DashboardContext {
  const currentSlot = Object.freeze({
    dateKey: access.assignment.dateKey,
    shift: access.assignment.shift === 'NIGHT' ? 'night' as const : 'day' as const,
  });
  const nextSlot = Object.freeze({
    dateKey: access.nextSlot.dateKey,
    shift: access.nextSlot.shift === 'NIGHT' ? 'night' as const : 'day' as const,
  });
  const selectedShift = normalizeCoverageShift(selectedTile?.coverageDay?.activeShift || selectedTile?.shift);
  const selectedDateKey = String(selectedTile?.date || '').trim();
  const selectedArea = String(selectedTile?.area || '').trim().toLowerCase();
  const selectedIsAllowed = selectedArea === access.area && [currentSlot, nextSlot].some(
    (slot) => slot.dateKey === selectedDateKey && slot.shift === selectedShift,
  );
  const activeSelection = selectedIsAllowed
    ? { dateKey: selectedDateKey, shift: selectedShift as 'day' | 'night' }
    : currentSlot;

  return Object.freeze({
    ...baseContext,
    operationalServiceDateKey: currentSlot.dateKey,
    operationalShift: currentSlot.shift,
    currentSlot,
    nextSlot,
    selectedDateKey: activeSelection.dateKey,
    selectedShift: activeSelection.shift,
    loadStatsDateKey: activeSelection.dateKey,
    loadStatsShift: activeSelection.shift,
  });
}

function ActingSupervisorAccessGate({
  loading,
  onHome,
}: {
  loading: boolean;
  onHome: () => void;
}) {
  return (
    <PremiumCard style={s.actingGateCard}>
      <View style={s.actingGateIcon}>
        {loading
          ? <ActivityIndicator color={colors.coral} />
          : <Ionicons name="lock-closed-outline" size={28} color={colors.coral} />}
      </View>
      <Text style={s.actingGateTitle}>
        {loading ? 'Verifying supervisor assignment' : 'Supervisor access ended'}
      </Text>
      <Text style={s.actingGateText}>
        {loading
          ? 'DutySync is checking your live roster assignment and 30-minute handover window.'
          : 'Your Acting Supervisor window is no longer active. Your permanent Employee access is unchanged.'}
      </Text>
      {!loading && (
        <TouchableOpacity style={s.actingGateButton} onPress={onHome} activeOpacity={0.88}>
          <Text style={s.actingGateButtonText}>Back to Home</Text>
          <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
        </TouchableOpacity>
      )}
    </PremiumCard>
  );
}

function ActingSupervisorDashboardHero({
  access,
  currentCount,
  nextCount,
  refreshing,
  onRefresh,
  showBack,
  onBack,
}: {
  access: ActingSupervisorAccess;
  currentCount: number;
  nextCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  showBack?: boolean;
  onBack?: () => void;
}) {
  const isNight = access.assignment.shift === 'NIGHT';
  const remaining = actingSupervisorMinutesRemaining(access);
  const phase = actingSupervisorPhaseLabel(access.phase);
  return (
    <View style={s.actingHero}>
      <View pointerEvents="none" style={s.actingHeroOrbLarge} />
      <View pointerEvents="none" style={s.actingHeroOrbSmall} />

      <View style={s.actingHeroTop}>
        <View style={s.actingHeroIdentityRail}>
          {showBack && !!onBack && (
            <TouchableOpacity
              style={s.actingHeroBack}
              onPress={onBack}
              activeOpacity={0.86}
              hitSlop={HIT_SLOP_10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          )}
          <View style={s.actingHeroIdentity}>
            <View style={s.actingHeroIcon}>
              <Ionicons name={isNight ? 'moon' : 'sunny'} size={22} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.actingHeroKicker}>ACTING SUPERVISOR · {access.code}</Text>
              <Text style={s.actingHeroTitle}>{actingSupervisorAreaLabel(access.area)} Shift Command</Text>
              <Text style={s.actingHeroSub}>{phase} · Access until {formatActingSupervisorExpiry(access)}</Text>
            </View>
          </View>
        </View>
        <TouchableOpacity
          style={s.actingHeroRefresh}
          onPress={onRefresh}
          disabled={refreshing}
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel="Refresh shift dashboard"
        >
          {refreshing
            ? <ActivityIndicator color="#FFFFFF" size="small" />
            : <Ionicons name="refresh" size={19} color="#FFFFFF" />}
        </TouchableOpacity>
      </View>

      <View style={s.actingHeroScope}>
        <View style={s.actingHeroSlot}>
          <Text style={s.actingHeroSlotKicker}>CURRENT</Text>
          <View style={s.actingHeroSlotTitleRow}>
            <Ionicons name={access.assignment.shift === 'NIGHT' ? 'moon-outline' : 'sunny-outline'} size={16} color="#FFD6C9" />
            <Text style={s.actingHeroSlotTitle}>{actingSupervisorShiftLabel(access.assignment.shift)}</Text>
          </View>
          <Text style={s.actingHeroSlotDate}>{formatShortDate(access.assignment.dateKey)}</Text>
          <Text style={s.actingHeroSlotCount}>{Math.max(0, currentCount).toFixed(0)} staff</Text>
        </View>

        <View style={s.actingHeroFlow}>
          <View style={s.actingHeroFlowLine} />
          <View style={s.actingHeroFlowIcon}>
            <Ionicons name="arrow-forward" size={15} color={colors.navy} />
          </View>
          <View style={s.actingHeroFlowLine} />
        </View>

        <View style={s.actingHeroSlot}>
          <Text style={s.actingHeroSlotKicker}>NEXT</Text>
          <View style={s.actingHeroSlotTitleRow}>
            <Ionicons name={access.nextSlot.shift === 'NIGHT' ? 'moon-outline' : 'sunny-outline'} size={16} color="#D7D2FF" />
            <Text style={s.actingHeroSlotTitle}>{actingSupervisorShiftLabel(access.nextSlot.shift)}</Text>
          </View>
          <Text style={s.actingHeroSlotDate}>{formatShortDate(access.nextSlot.dateKey)}</Text>
          <Text style={s.actingHeroSlotCount}>{Math.max(0, nextCount).toFixed(0)} staff</Text>
        </View>
      </View>

      <View style={s.actingHeroFooter}>
        <View style={s.actingHeroStatusPill}>
          <View style={s.actingHeroLiveDot} />
          <Text style={s.actingHeroStatusText}>
            {access.phase === 'handover' ? `Handover · ${remaining} min remaining` : phase}
          </Text>
        </View>
        <Text style={s.actingHeroFooterText}>Current + immediate next · {actingSupervisorAreaLabel(access.area)} only</Text>
      </View>
    </View>
  );
}

function dashboardRosterCoverageDates(context: DashboardContext) {
  const slots = operationalSlotsFromDashboardContext(context);
  const startDate = parseIsoDateLocal(slots.current.date);
  return uniqueStrings([
    ...Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(startDate, index))),
    slots.current.date,
    slots.next.date,
  ]);
}

function selectDashboardRosterCoverage(context: DashboardContext, docsByDate: Record<string, any[]>, dates: string[]) {
  const slots = operationalSlotsFromDashboardContext(context);
  const weeklyCoverage = dates.map((date) => {
    const docs = docsByDate[date] || COVERAGE_TYPES.map((type) => ({ rosterType: type }));
    return selectCoverageDayFromDocuments({ date, docs, currentSlot: slots.current });
  });
  return {
    weeklyCoverage,
    current: selectCoverageDayFromDocuments({
      date: slots.current.date,
      docs: docsByDate[slots.current.date] || [],
      forcedShift: slots.current.shift,
      currentSlot: slots.current,
    }),
    next: selectCoverageDayFromDocuments({
      date: slots.next.date,
      docs: docsByDate[slots.next.date] || [],
      forcedShift: slots.next.shift,
      currentSlot: slots.current,
    }),
  };
}

async function loadCoverageDocsByDates(dates: string[]) {
  const uniqueDates = Array.from(new Set(dates.filter(Boolean)));
  const snaps = await Promise.all(
    uniqueDates.flatMap((date) => COVERAGE_TYPES.map((type) => getDoc(doc(db, 'rosterDailyCoverage', `${date}_${type}`))))
  );
  const docsByDate: Record<string, any[]> = {};
  uniqueDates.forEach((date, dateIndex) => {
    docsByDate[date] = COVERAGE_TYPES.map((type, typeIndex) => {
      const snap = snaps[(dateIndex * COVERAGE_TYPES.length) + typeIndex];
      return { rosterType: type, coverageDocumentId: `${date}_${type}`, ...(snap.exists() ? snap.data() : {}) };
    });
  });
  return docsByDate;
}

async function loadShiftEventImpactMapByQuery(dates: string[]) {
  const uniqueDates = uniqueStrings(dates).filter(isIsoDate);
  const result: Record<string, DashboardEventImpact[]> = {};
  uniqueDates.forEach((date) => { result[date] = []; });
  if (!uniqueDates.length) return result;

  await Promise.all(uniqueDates.map(async (date) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'shiftEvents'),
        where('affectedDates', 'array-contains', date),
        where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
        limit(120),
      ));
      result[date] = snap.docs
        .map((docSnap) => normalizeDashboardEventImpact(docSnap.id, docSnap.data()))
        .filter((event) => coverageEventAppliesOnDate(event, date));
    } catch (error) {
      console.log('Dashboard shift Event impact load error:', error);
      result[date] = [];
    }
  }));
  return result;
}

function normalizeDashboardEventImpact(id: string, raw: any): DashboardEventImpact {
  const startDate = String(raw?.startDate || '').trim();
  const endDate = String(raw?.endDate || startDate).trim();
  return {
    id,
    employeeId: String(raw?.employeeId || '').trim(),
    employeeIdNormalized: normalizeAdjustmentEmployeeId(raw?.employeeIdNormalized || raw?.employeeId),
    employeeName: String(raw?.employeeName || 'Employee').trim(),
    eventType: String(raw?.eventType || '').trim(),
    eventTypeLabel: String(raw?.eventTypeLabel || raw?.eventType || 'Event').trim(),
    status: String(raw?.status || '').trim(),
    startDate,
    endDate,
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((item: any) => String(item || '').trim()).filter(Boolean) : [],
    shift: String(raw?.shift || '').trim().toLowerCase(),
    area: normalizeCoverageEventArea(raw?.area),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
    codeChangeSequence: Math.max(0, Number(raw?.codeChangeSequence) || 0),
    createdAt: raw?.createdAt,
  };
}

function applyEventImpactsToCoverageDay(day: CoverageDay, events: DashboardEventImpact[]) {
  const normalized = normalizeCoverageDay(day);
  return selectCoverageDayWithEventImpacts(normalized, events);
}

function makeDetailTileItem(title: string, category: string, shift: string, value: number, ideal: number, icon: string, day: CoverageDay) {
  const normalizedCategory = String(category || '').toLowerCase();
  const staff = (day.coverageStaff || []).filter((member) => {
    if (normalizedCategory === 'educator9d') return isEducator9DMember(member);
    return String(member.category || member.area || '').toLowerCase() === normalizedCategory;
  });
  const currentCounted = normalizedCategory === 'educator9d'
    ? countEducator9D(staff)
    : countCoverageArea(staff, normalizedCategory);
  const rosterCount = safeNumber(value);
  const allShiftStaff = [...(day.onDutyStaffDay || []), ...(day.onDutyStaffNight || []), ...(day.coverageStaff || [])];
  return {
    title,
    area: normalizedCategory,
    shift,
    value: currentCounted,
    ideal,
    icon,
    date: day.date,
    staff,
    allShiftStaff,
    coverageDay: day,
    orienteeStaff: day.orienteeStaff || [],
    rosterCount,
  };
}

function clinicLoadStatsAreaKey(area: string) {
  const text = String(area || '').toLowerCase();
  if (text === 'pft') return 'PFT';
  if (text === 'pr') return 'PR';
  if (text === 'bronchoscopy') return 'BRONCH';
  return null;
}

function clinicNeedLabel(area: string) {
  const key = String(area || '').toUpperCase();
  if (key === 'PFT') return 'PFT Clinics Needed';
  if (key === 'BRONCH') return 'Bronch Staff Needed';
  if (key === 'PR') return 'PR Staff Needed';
  return 'Needed';
}

function formatSelectedShift(value: string) {
  const text = String(value || '').toLowerCase();
  if (text === 'night') return 'Night Shift';
  if (text === 'day') return 'Day Shift';
  if (text === 'clinic') return 'Clinic';
  if (text === 'education') return 'Education';
  if (text === 'admin') return 'Admin';
  if (text === 'supervisor') return 'Supervisor';
  if (text === 'short') return 'Short Shift';
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Details';
}

async function loadAdjustmentMapForDate(date: string, rosterUploadId: string) {
  const shifts = ['DAY', 'NIGHT', 'CLINIC', 'EDUCATION'];
  const snaps = await Promise.all(shifts.map((shift) => getDoc(doc(db, 'shiftStaffAdjustments', `${date}_${shift}`))));
  const result: Record<string, StaffAdjustmentDoc> = {};
  snaps.forEach((snap, index) => {
    const shift = shifts[index];
    if (!snap.exists()) return;
    const data: any = snap.data();
    const savedUploadId = String(data?.rosterUploadId || '').trim();
    const currentUploadId = String(rosterUploadId || '').trim();
    if (savedUploadId && currentUploadId && savedUploadId !== currentUploadId) return;
    result[shift] = data;
  });
  return result;
}

function isEducator9DMember(member: any) {
  return isEducation9DCode(member?.shiftCode);
}

function adjustmentAreaKey(area: any) {
  const text = String(area || '').trim().toLowerCase();
  if (text === 'educator9d') return 'education';
  if (text === 'amb') return 'ambulatory';
  return text || 'cc';
}

function dashboardEventAreaKey(area: any, member?: any) {
  const tileArea = adjustmentAreaKey(area);
  if (tileArea === 'education' || tileArea === 'educator9d') return 'education';
  if (['pft', 'pr', 'bronchoscopy', 'ambulatory'].includes(tileArea)) return 'ambulatory';
  if (['cc', 'gc', 'er', 'admin'].includes(tileArea)) return tileArea;

  const code = String(member?.shiftCode || '').trim().toUpperCase();
  const classified = classifyScheduleCode(code, { rosterType: member?.sourceRosterType || member?.rosterType || member?.area });
  if (['cc', 'gc', 'er'].includes(String(classified.area || ''))) return String(classified.area);

  const memberArea = adjustmentAreaKey(member?.normalizedArea || member?.area || member?.coverageArea || member?.category || member?.categoryLabel || member?.areaLabel || member?.sourceRosterType || member?.rosterType);
  if (['pft', 'pr', 'bronchoscopy', 'ambulatory'].includes(memberArea)) return 'ambulatory';
  if (['cc', 'gc', 'er', 'admin', 'education'].includes(memberArea)) return memberArea;

  const number = Number((code.match(/\d+/) || [''])[0]);
  if (Number.isFinite(number) && (number >= 40 && number <= 45 || number === 50)) return 'er';
  if (/^9D\d+/.test(code) || code === 'ED') return 'education';
  if (/^[96]/.test(code)) return 'admin';
  if (code.includes('AMB') || /^P\d+/.test(code) || /^RH\d*/.test(code) || /^BR\d*/.test(code)) return 'ambulatory';
  return 'other';
}

function adjustmentDocShift(value: any) {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'clinic') return 'CLINIC';
  if (shift === 'education') return 'EDUCATION';
  return shift === 'night' ? 'NIGHT' : 'DAY';
}

function emptyAdjustmentGroups(value?: Record<string, Record<string, any>>) {
  return STAFF_ADJUSTMENT_AREAS.reduce((next, area) => {
    next[area] = { ...(value?.[area] || {}) };
    return next;
  }, {} as Record<string, Record<string, any>>);
}

function normalizeAssignableShiftCode(value: any) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function makeShiftCodeRange(prefix: 'D' | 'N', start: number, end: number) {
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => `${prefix}${start + index}`);
}

function getAssignableShiftCodesForTile(tile: SelectedCoverageTile | null) {
  if (!tile) return [];
  const area = adjustmentAreaKey(tile.area);
  const shift = normalizeOrienteeShiftKey(tile.shift) || getTileDefaultShift(tile);
  const prefix = shift === 'night' ? 'N' : 'D';

  if (area === 'cc') return makeShiftCodeRange(prefix, 1, 39);
  if (area === 'gc') return makeShiftCodeRange(prefix, 1, 30);
  if (area === 'er') return [...makeShiftCodeRange(prefix, 40, 45), `${prefix}50`];
  return [];
}

function getAvailableShiftCodesForTile(tile: SelectedCoverageTile | null) {
  const base = getAssignableShiftCodesForTile(tile);
  if (!tile || !base.length) return base;
  const used = new Set(
    (tile.staff || [])
      .filter((member) => !member.isExcluded)
      .map((member) => normalizeAssignableShiftCode(member.shiftCode))
      .filter(Boolean)
  );
  return base.filter((code) => !used.has(code));
}

function mergeSelectedTileIntoSummary(currentSummary: any, selectedTile: SelectedCoverageTile | null) {
  if (!currentSummary || !selectedTile?.date || !selectedTile.coverageDay) return currentSummary;
  const nextDay = selectedTile.coverageDay;
  const mergeDay = (day: any) => String(day?.date || '') === String(selectedTile.date) ? nextDay : day;
  const nextWeekly = Array.isArray(currentSummary.weeklyCoverage)
    ? currentSummary.weeklyCoverage.map(mergeDay)
    : currentSummary.weeklyCoverage;
  return {
    ...currentSummary,
    todayCoverage: mergeDay(currentSummary.todayCoverage),
    nextCoverage: mergeDay(currentSummary.nextCoverage),
    weeklyCoverage: nextWeekly,
  };
}

function findExistingStaffForAdd(employeeId: string, name: string, staff: OnDutyStaffMember[]) {
  const normalizedId = normalizeAdjustmentEmployeeId(employeeId);
  const normalizedName = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return (staff || []).find((member) => {
    if (member.isExcluded) return false;
    const memberId = normalizeAdjustmentEmployeeId(member.employeeIdNormalized || member.employeeId);
    const memberName = String(member.employeeName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return (!!normalizedId && normalizedId === memberId) || (!!normalizedName && normalizedName === memberName);
  });
}

function selectedAreaSupportsOrientees(area: any) {
  const text = String(area || '').toLowerCase();
  const normalized = normalizeOrienteeAreaKey(text);
  return ['cc', 'gc', 'ambulatory', 'educator9d', 'education', 'er', 'pft', 'pr', 'bronchoscopy'].includes(text)
    || ['cc', 'gc', 'ambulatory', 'education', 'er'].includes(normalized);
}

function getOrienteeMatchingAreaForStaffMember(member: OnDutyStaffMember, fallbackArea: any) {
  return normalizeOrienteeAreaKey(member?.rosterType || member?.category || fallbackArea || member?.area)
    || normalizeOrienteeAreaKey(fallbackArea || member?.area);
}

function getOrienteeTargetContext(entry: OrienteeStaffMember, tile: SelectedCoverageTile | null) {
  return resolveOrienteeTargetContext(
    entry,
    tile?.date,
    getTileMatchingShift(tile),
    tile?.area,
  );
}

function orienteeMatchesSelectedTileContext(entry: OrienteeStaffMember, tile: SelectedCoverageTile | null) {
  if (!tile) return false;
  const rawArea = String(tile.area || '').toLowerCase();
  const tileArea = normalizeOrienteeAreaKey(rawArea);
  const isEducationTile = rawArea === 'educator9d' || tileArea === 'education';
  if (!isEducationTile && !selectedAreaSupportsOrientees(tileArea)) return false;

  const tileShift = getTileMatchingShift(tile);
  const context = getOrienteeTargetContext(entry, tile);
  if (!context.targetShift || context.targetShift !== tileShift) return false;

  if (isEducationTile) return true;
  return context.targetArea === tileArea;
}

function getRelevantOrienteesForSelectedTile(tile: SelectedCoverageTile | null) {
  if (!tile) return [];
  const rawArea = String(tile.area || '').toLowerCase();
  const tileArea = normalizeOrienteeAreaKey(rawArea);
  if (rawArea === 'educator9d' || tileArea === 'education') {
    if (!isIsoDate(tile.date)) return [];
    const coverageDay = tile.coverageDay || fallbackCoverageDay(tile.date, 'DAY');
    return getEducationOrienteesForCoverageDay({
      ...coverageDay,
      date: tile.date,
      orienteeStaff: Array.isArray(tile.orienteeStaff) ? tile.orienteeStaff : coverageDay.orienteeStaff,
    }, tile.date);
  }
  const orienteeStaff = Array.isArray(tile.orienteeStaff) ? tile.orienteeStaff : [];
  return orienteeStaff.filter((entry) => orienteeMatchesSelectedTileContext(entry, tile));
}

function orienteeManualDocId(date: string, orienteeKey: string) {
  return `${date}_${String(orienteeKey || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || 'orientee'}`;
}

function orienteeKeyForEntry(entry: OrienteeStaffMember, tile?: SelectedCoverageTile | null) {
  const context = getOrienteeTargetContext(entry, tile || null);
  const date = String(context.date || tile?.date || '').trim();
  const code = String(entry?.orienteeCode || entry?.shiftCode || 'O').trim().toUpperCase();
  const person = String(entry?.employeeIdNormalized || entry?.employeeId || entry?.employeeName || '').trim().toLowerCase();
  return [date, context.targetArea || 'unknown', context.targetShift || 'unknown', code || 'O', person || 'unknown'].join('|');
}

function formatAreaLabel(area: any) {
  const normalized = normalizeOrienteeAreaKey(area);
  if (normalized === 'cc') return 'CC';
  if (normalized === 'gc') return 'GC';
  if (normalized === 'ambulatory') return 'AMB';
  if (normalized === 'education') return 'Education';
  if (normalized === 'er') return 'ER';
  if (normalized === 'admin') return 'Admin';
  return String(area || 'Not assigned').toUpperCase();
}

function getTileDefaultShift(tile: SelectedCoverageTile | null): 'day' | 'night' {
  const selectedShift = normalizeOrienteeShiftKey(tile?.shift);
  if (selectedShift === 'day' || selectedShift === 'night') return selectedShift;
  const activeShift = tile?.coverageDay?.activeShift;
  if (activeShift === 'day' || activeShift === 'night') return activeShift;
  return 'day';
}

function getTileMatchingShift(tile: SelectedCoverageTile | null) {
  const rawArea = String(tile?.area || '').toLowerCase();
  const area = normalizeOrienteeAreaKey(rawArea);
  if (rawArea === 'educator9d' || area === 'education') return 'day';
  return getTileDefaultShift(tile);
}

function getTrainerPoolForTile(tile: SelectedCoverageTile | null, targetShift?: any) {
  if (!tile) return [];
  const requiredShift = normalizeOrienteeShiftKey(targetShift);
  const selectedDate = String(tile.date || tile.coverageDay?.date || '').trim();
  const all = [
    ...(tile.coverageDay?.onDutyStaffDay || []),
    ...(tile.coverageDay?.onDutyStaffNight || []),
    ...(tile.coverageDay?.coverageStaff || []),
    ...(tile.allShiftStaff || []),
  ];
  const seen = new Set<string>();
  return all.filter((member) => {
    if (!member || member.isExcluded || isOrienteeShiftCode(member.shiftCode)) return false;
    const memberDate = String(member.date || '').trim();
    if (selectedDate && memberDate && memberDate !== selectedDate) return false;
    if (requiredShift && !trainerMatchesOrienteeShift(member, requiredShift)) return false;
    const memberArea = normalizeOrienteeAreaKey(member.area || member.category || member.rosterType);
    if (memberArea === 'admin') return false;
    const key = staffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getManualAssignmentForEntry(entry: OrienteeStaffMember, tile: SelectedCoverageTile | null, manualAssignments: OrienteeManualAssignment[]) {
  const key = orienteeKeyForEntry(entry, tile);
  const date = String(tile?.date || '').trim();
  const context = getOrienteeTargetContext(entry, tile);
  const activeAssignments = manualAssignments.filter((item) => item.status !== 'inactive' && String(item.date || '') === date);
  const exact = activeAssignments.find((item) => item.orienteeKey === key);
  if (exact) return exact;

  const entryId = String(entry.employeeIdNormalized || entry.employeeId || '').trim().toLowerCase();
  const entryCode = String(entry.orienteeCode || entry.shiftCode || '').trim().toUpperCase();
  const entryName = String(entry.employeeName || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return activeAssignments.find((item) => {
    const storedKeyParts = String(item.orienteeKey || '').split('|');
    const assignmentArea = normalizeOrienteeAreaKey(item.targetArea || item.sourceArea || storedKeyParts[1]);
    if (!assignmentArea || assignmentArea !== context.targetArea) return false;
    const storedShift = normalizeOrienteeShiftKey(item.targetShift || storedKeyParts[2]);
    const assignmentShift = storedShift === 'current' ? getTileMatchingShift(tile) : storedShift;
    if (!assignmentShift || assignmentShift !== context.targetShift) return false;

    const assignmentId = String(item.orienteeEmployeeIdNormalized || item.orienteeEmployeeId || '').trim().toLowerCase();
    if (entryId && assignmentId) return entryId === assignmentId;
    return String(item.orienteeCode || '').trim().toUpperCase() === entryCode
      && String(item.orienteeName || '').trim().replace(/\s+/g, ' ').toLowerCase() === entryName;
  });
}

function getMatchedOrienteesForMember(
  member: OnDutyStaffMember,
  selectedArea: string,
  orienteeStaff: OrienteeStaffMember[],
  selectedShift?: string,
  manualAssignments: OrienteeManualAssignment[] = [],
  tile?: SelectedCoverageTile | null,
) {
  const matchArea = getOrienteeMatchingAreaForStaffMember(member, selectedArea);
  if (!selectedAreaSupportsOrientees(matchArea) && !selectedAreaSupportsOrientees(selectedArea)) return [];
  if (member?.isExcluded) return [];
  const memberKey = staffKey(member);
  return orienteeStaff.filter((entry) => {
    const manual = getManualAssignmentForEntry(entry, tile || null, manualAssignments);
    if (manual?.trainerEmployeeId || manual?.trainerEmployeeIdNormalized || manual?.trainerName) {
      const manualKey = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const trainerKey = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualKey && manualKey === trainerKey;
    }
    return orienteeMatchesTrainer(member, entry, matchArea || selectedArea, selectedShift);
  }).map((entry) => {
    const manual = getManualAssignmentForEntry(entry, tile || null, manualAssignments);
    return manual ? { ...entry, trainerNumber: extractTrainerNumber(manual.trainerShiftCode || entry.trainerNumber) } : entry;
  });
}

function buildOrienteeDetailsRows(tile: SelectedCoverageTile | null, manualAssignments: OrienteeManualAssignment[] = []): OrienteeDetailRow[] {
  if (!tile) return [];
  const orienteeStaff = getRelevantOrienteesForSelectedTile(tile);
  const trainerPool = getTrainerPoolForTile(tile);
  const tileShift = getTileMatchingShift(tile);

  return orienteeStaff.map((entry) => {
    const context = getOrienteeTargetContext(entry, tile);
    const sourceArea = context.sourceArea;
    const sourceShift = context.sourceShift;
    const parsed = context.parsed;
    const targetArea = context.targetArea || sourceArea || normalizeOrienteeAreaKey(tile.area);
    const targetShift = context.targetShift || tileShift;
    const trainerNumber = context.trainerNumber;
    const derivedTargetTrainerCode = context.derivedTargetTrainerCode;
    const key = orienteeKeyForEntry(entry, tile);
    const manual = getManualAssignmentForEntry(entry, tile, manualAssignments);

    const automaticTrainer = trainerPool.find((member) =>
      orienteeMatchesTrainer(member, entry, targetArea || sourceArea || tile.area, targetShift)
    ) || null;

    const manualTrainer = manual ? trainerPool.find((member) => {
      const manualId = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const memberId = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualId && manualId === memberId && trainerMatchesOrienteeShift(member, targetShift);
    }) : null;

    const resolvedTrainer = manualTrainer || (manual ? null : automaticTrainer);
    const hasManualReference = !!manual?.trainerName || !!manual?.trainerEmployeeId || !!manual?.trainerEmployeeIdNormalized;
    const hasManualTrainer = !!manualTrainer;
    const hasTrainer = !!resolvedTrainer || hasManualTrainer;
    const trainerName = resolvedTrainer?.employeeName || manual?.trainerName || '';
    const trainerCode = resolvedTrainer?.shiftCode || manual?.trainerShiftCode
      || derivedTargetTrainerCode || (trainerNumber ? `#${trainerNumber}` : '');
    const status: OrienteeDetailRow['status'] = hasManualTrainer
      ? 'manual'
      : resolvedTrainer
        ? 'matched'
        : derivedTargetTrainerCode || trainerNumber || hasManualReference
          ? 'unmatched'
          : 'unassigned';
    const reason = status === 'matched'
      ? 'Matched from schedule code'
      : status === 'manual'
        ? 'Manually assigned'
        : status === 'unmatched'
          ? 'Trainer unavailable'
          : 'No trainer number in code';

    return {
      key,
      orienteeName: entry.employeeName,
      orienteeCode: parsed.normalizedCode || entry.orienteeCode || entry.shiftCode || 'O',
      sourceArea: sourceArea || 'education',
      areaLabel: formatOrienteeAreaLabel(entry),
      targetArea: targetArea || '',
      targetAreaLabel: formatAreaLabel(targetArea),
      targetShift: targetShift || '',
      targetShiftLabel: formatOrienteeShiftLabel(targetShift),
      trainerName: trainerName || 'Not assigned',
      trainerCode,
      trainerEmployeeId: resolvedTrainer?.employeeIdNormalized || resolvedTrainer?.employeeId || manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId,
      hasTrainer,
      status,
      reason,
      entry,
      manualAssignment: manual,
    };
  }).sort((a, b) => {
    const order = { unmatched: 0, unassigned: 1, manual: 2, matched: 3 } as Record<string, number>;
    return (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.orienteeName.localeCompare(b.orienteeName, 'en');
  });
}

function getEducationOrienteesForCoverageDay(day?: CoverageDay | null, dateKey = String(day?.date || '').trim()) {
  if (!isIsoDate(dateKey)) return [];
  return [...selectEducationOrienteesForCoverageDay(day, dateKey)];
}


async function loadScheduleStatus() {
  try {
    const rosterTypes = ['cc', 'gc', 'ambulatory', 'admin'];
    const uploadSnaps = await Promise.all(
      rosterTypes.map((rosterType) => getDoc(doc(db, 'rosterUploads', rosterType)))
    );

    const uploads = uploadSnaps
      .filter((snap) => snap.exists())
      .map((snap) => ({ id: snap.id, ...(snap.data() as any) }));

    if (!uploads.length) {
      return {
        lastUpload: 'Not available',
        uploadedBy: 'Not available',
        coveredPeriod: 'Not available',
        totalEmployees: 'Not available',
        totalOrientees: '0',
        totalSynced: 'Not available',
        rosterUploadId: '',
      };
    }

    uploads.sort((a: any, b: any) => dateMillis(b.uploadedAt || b.updatedAt || b.createdAt) - dateMillis(a.uploadedAt || a.updatedAt || a.createdAt));
    const latest: any = uploads[0] || {};
    const lastDate = toDate(latest.uploadedAt || latest.updatedAt || latest.createdAt);
    const totalEmployees = uploads.reduce((sum: number, item: any) => {
      const explicitStaff = Number(item.staffEmployeesCount);
      const legacyTotal = Number(item.employeesCount || 0);
      const count = Number.isFinite(explicitStaff) && explicitStaff > 0 ? explicitStaff : legacyTotal;
      return sum + (Number.isFinite(count) ? count : 0);
    }, 0);
    const totalOrientees = uploads.reduce((sum: number, item: any) => {
      const count = Number(item.orienteeEmployeesCount || 0);
      return sum + (Number.isFinite(count) ? count : 0);
    }, 0);
    const totalSynced = uploads.reduce((sum: number, item: any) => {
      const explicitTotal = Number(item.totalEmployeesWithOrientees);
      const legacyTotal = Number(item.employeesCount || 0);
      const count = Number.isFinite(explicitTotal) && explicitTotal > 0 ? explicitTotal : legacyTotal;
      return sum + (Number.isFinite(count) ? count : 0);
    }, 0);

    return {
      lastUpload: lastDate ? formatDateTime(lastDate) : 'Available',
      uploadedBy: latest.uploadedByName || latest.uploadedBy || latest.userName || latest.uploadedByEmployeeId || latest.sourceFile || 'Operation Team',
      coveredPeriod: latest.coveredPeriod || latest.periodLabel || formatPeriod(latest.year, latest.period),
      totalEmployees: totalEmployees || latest.totalEmployees || 'Not available',
      totalOrientees: String(totalOrientees || 0),
      totalSynced: totalSynced || totalEmployees || latest.totalEmployees || 'Not available',
      rosterUploadId: latest.latestUploadKey || latest.uploadKey || latest.id || '',
    };
  } catch (error) {
    console.log('Schedule status load error:', error);
    return {
      lastUpload: 'Not available',
      uploadedBy: 'Not available',
      coveredPeriod: 'Not available',
      totalEmployees: 'Not available',
      totalOrientees: '0',
      totalSynced: 'Not available',
      rosterUploadId: '',
    };
  }
}

async function loadOnCallForwardWeek(context: DashboardContext) {
  const startDate = parseIsoDateLocal(context.riyadhCalendarDateKey);
  const dates = Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(startDate, index)));
  const snaps = await Promise.all(dates.map((date) => getDoc(doc(db, 'onCallDaily', date))));
  return snaps.map((snap, index) => snap.exists() ? { date: dates[index], ...snap.data() } : { date: dates[index], onCallName: '' });
}

function SectionHeader({ icon, title, subtitle, tone = 'coral' }: any) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  const toneStyle = tone === 'sage'
    ? s.sectionIconSage
    : tone === 'purple'
      ? s.sectionIconPurple
      : tone === 'blue'
        ? s.sectionIconBlue
        : s.sectionIconCoral;
  const iconColor = tone === 'sage'
    ? '#2B7655'
    : tone === 'purple'
      ? colors.purple
      : tone === 'blue'
        ? colors.blue
        : '#B9443A';
  return (
    <View style={[s.sectionHeader, compact && s.portalSectionHeader]}>
      <View style={[s.sectionIcon, toneStyle, compact && s.portalSectionIcon]}><Ionicons name={icon} size={compact ? 17 : 19} color={iconColor} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.sectionTitle, compact && s.portalSectionTitle]}>{title}</Text>
        <Text style={[s.sectionSub, compact && s.portalSectionSub]}>{subtitle}</Text>
      </View>
    </View>
  );
}

function formatDashboardRoleLabel(role: string) {
  if (role === 'owner') return 'Owner';
  if (role === 'operation') return 'Operation';
  if (role === 'line_manager') return 'Line Manager';
  if (role === 'supervisor') return 'Supervisor';
  return 'Operations';
}

function CoverageShiftBlock({ title, subtitle, total, items, onTilePress }: any) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  return (
    <View style={s.coverageShiftCanvas}>
      <View style={s.coverageBlockHead}>
        <View style={s.coverageBlockTitleWrap}>
          <View style={s.coverageBlockPulse}>
            <Ionicons name="pulse-outline" size={16} color={colors.coral} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.cardTitle, compact && s.portalCardTitle]}>{title}</Text>
          <Text style={[s.cardSub, compact && s.portalCardSub]}>{subtitle}</Text>
          </View>
        </View>
        <View style={s.coverageTotalWrap}>
          <Text style={s.coverageTotalLabel}>ON DUTY</Text>
          <Text style={[s.coverageTotal, compact && s.portalCoverageTotal]}>{total}</Text>
        </View>
      </View>
      <AdaptiveGrid
        minItemWidth={compact ? 150 : 88}
        maxColumns={compact ? 4 : 3}
        gap={8}
        style={[s.coverageGrid, compact && s.portalCoverageGrid]}
        testID="dashboard-coverage-grid"
      >
        {items.map((item: any) => <CoverageTile key={`${item.title}-${item.shift}`} {...item} onPress={() => onTilePress?.(item)} />)}
      </AdaptiveGrid>
    </View>
  );
}

function CoverageTile({ title, value, ideal, icon, staff, needByHours, finalNeed, loadStatsStatus, onPress }: any) {
  const portal = usePortalPresentation();
  const portalCompact = portal?.density === 'compact';
  const numericValue = safeNumber(value);
  const numericIdeal = Math.max(0, safeNumber(ideal));
  const pct = percentOf(numericValue, numericIdeal);
  const diff = numericValue - numericIdeal;
  const statusColor = diff < 0 ? colors.coral : colors.sage;
  const staffCount = Array.isArray(staff) ? staff.length : 0;
  const required = Number.isFinite(Number(needByHours)) ? Number(needByHours) : null;
  const finalNeedValue = Number.isFinite(Number(finalNeed)) ? Number(finalNeed) : numericIdeal;
  const need = finalNeedValue - numericValue;
  const identity = coverageTileIdentity(title);
  const statusLabel = diff < 0 ? `Short ${Math.abs(diff)}` : 'On target';
  return (
    <TouchableOpacity
      style={[s.coverageTile, { backgroundColor: identity.surface }, portalCompact && s.portalCoverageTile]}
      onPress={onPress}
      activeOpacity={0.88}
      hitSlop={HIT_SLOP_8}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${numericValue} of ${numericIdeal}, ${diff < 0 ? `short ${Math.abs(diff)}` : 'on target'}. View staff`}
    >
      <View pointerEvents="none" style={[s.coverageTileOrb, { backgroundColor: identity.orb }]} />
      <View pointerEvents="none" style={[s.coverageTileAccent, { backgroundColor: identity.accent }]} />
      <View style={s.tileTop}>
        <View style={[s.tileIcon, { backgroundColor: identity.soft }, portalCompact && s.portalTileIcon]}>
          <Ionicons name={icon} size={portalCompact ? 18 : 20} color={identity.icon} />
        </View>
        <View style={[s.tilePercentPill, { backgroundColor: diff < 0 ? '#FFF0EC' : '#EEF8F2' }]}>
          <Text style={[s.tilePct, { color: statusColor }]}>{pct}%</Text>
        </View>
      </View>
      <Text style={s.tileTitle}>{title}</Text>
      <View style={s.valueLine}>
        <Text style={[s.tileValue, portalCompact && s.portalTileValue]}>{numericValue}</Text>
        <Text style={s.tileIdeal}>/{numericIdeal}</Text>
      </View>
      <ProgressLine pct={pct} color={statusColor} />
      <View style={[s.coverageStatusPill, { backgroundColor: diff < 0 ? '#FFF0EC' : '#EEF8F2' }]}>
        <Ionicons name={diff < 0 ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={12} color={statusColor} />
        <Text style={[s.tileNote, s.coverageStatusText, { color: statusColor }]}>{statusLabel}</Text>
      </View>
      {loadStatsStatus === 'loading' ? (
        <Text style={s.tileMutedNote}>Refreshing load stats...</Text>
      ) : loadStatsStatus === 'error' ? (
        <Text style={s.tileMutedNote}>Load stats unavailable</Text>
      ) : required !== null ? (
        <Text style={[s.tileNote, { color: need > 0 ? colors.coral : colors.sage }]}>{`Hours need ${required.toFixed(2)}${need > 0 ? ` | Gap ${need.toFixed(0)}` : ' | Covered'}`}</Text>
      ) : (title === 'CC Staff' || title === 'GC Staff' || title === 'ER Staff') ? (
        <Text style={s.tileMutedNote}>Load stats not submitted</Text>
      ) : null}
      <View style={s.tapHintRow}>
        <Ionicons name="list-outline" size={12} color={colors.mutedText} />
        <Text style={s.tapHintText} numberOfLines={1}>{staffCount ? `${staffCount} names` : 'View names'}</Text>
        <Ionicons name="chevron-forward" size={12} color={colors.mutedText} />
      </View>
    </TouchableOpacity>
  );
}

function coverageTileIdentity(title: string) {
  if (String(title).startsWith('CC')) {
    return { accent: colors.coral, soft: '#FFF0EC', surface: '#FFFCFA', icon: '#B9443A', orb: 'rgba(244,116,99,0.055)' };
  }
  if (String(title).startsWith('GC')) {
    return { accent: colors.sage, soft: '#EEF8F2', surface: '#FBFEFC', icon: '#2B7655', orb: 'rgba(60,155,115,0.055)' };
  }
  if (String(title).startsWith('ER')) {
    return { accent: colors.purple, soft: '#F3F0FF', surface: '#FCFBFF', icon: colors.purple, orb: 'rgba(102,81,199,0.055)' };
  }
  return { accent: colors.blue, soft: '#EDF7FE', surface: '#FAFDFF', icon: colors.blue, orb: 'rgba(37,99,235,0.05)' };
}

function clinicTileIdentity(title: string) {
  const key = String(title || '').trim().toLowerCase();
  if (key === 'pft') return { surface: '#F8FCFF', soft: '#EAF6FE', icon: '#2563A6' };
  if (key === 'pr') return { surface: '#F8FCF9', soft: '#E9F7EF', icon: '#2B7655' };
  if (key === 'bronch') return { surface: '#FBFAFF', soft: '#F0EDFF', icon: colors.purple };
  if (key === 'amb') return { surface: '#FFFBF8', soft: '#FFF0EC', icon: '#B9443A' };
  if (key.includes('today 9d')) return { surface: '#FBFAFF', soft: '#F0EDFF', icon: colors.purple };
  if (key.includes('tomorrow 9d')) return { surface: '#F8FCFF', soft: '#EAF6FE', icon: '#2563A6' };
  return { surface: '#FCFAF7', soft: colors.cream2, icon: colors.navy };
}


type EducatorHubEducationWorkspaceData = Readonly<{
  contextDateKey: string;
  settings: any;
  tiles: readonly SelectedCoverageTile[];
}>;

const EDUCATOR_HUB_EDUCATION_CACHE_MS = 60 * 1000;
let educatorHubEducationCache: {
  key: string;
  cachedAt: number;
  value: EducatorHubEducationWorkspaceData;
} | null = null;
let educatorHubEducationInFlight: {
  key: string;
  promise: Promise<EducatorHubEducationWorkspaceData>;
} | null = null;

function educatorHubEducationCacheKey(cacheIdentity: string, dateKey: string) {
  const identity = String(cacheIdentity || '').trim().toLowerCase();
  const date = String(dateKey || '').trim();
  return identity && date ? `${identity}:${date}` : '';
}

async function loadEducatorHubEducationWorkspaceData({
  userRole,
  cacheIdentity,
  force = false,
}: {
  userRole: any;
  cacheIdentity: string;
  force?: boolean;
}): Promise<EducatorHubEducationWorkspaceData> {
  const dashboardContext = buildDashboardContext({
    now: new Date(),
    userRole: roleKey(userRole),
  });
  const educationCalendarContext = buildEducationCalendarContext(dashboardContext.educationCalendarDateKey);
  const upcomingDateKey = addIsoDateDays(educationCalendarContext.todayDateKey, 2);
  const dates = [
    educationCalendarContext.todayDateKey,
    educationCalendarContext.tomorrowDateKey,
    upcomingDateKey,
  ];
  const key = educatorHubEducationCacheKey(cacheIdentity, educationCalendarContext.todayDateKey);
  const now = Date.now();

  if (!force && key && educatorHubEducationCache?.key === key
    && now - educatorHubEducationCache.cachedAt < EDUCATOR_HUB_EDUCATION_CACHE_MS) {
    return educatorHubEducationCache.value;
  }
  if (key && educatorHubEducationInFlight?.key === key) {
    return educatorHubEducationInFlight.promise;
  }

  const promise = (async (): Promise<EducatorHubEducationWorkspaceData> => {
    const [docsByDate, shiftEventImpactsByDate, bookingImpactsByDate, settingsSnapshot] = await Promise.all([
      loadCoverageDocsByDates(dates),
      loadShiftEventImpactMapByQuery(dates),
      loadConfirmedBookingLeaveImpactMap(dates),
      getDoc(doc(db, 'settings', 'coverage')),
    ]);

    const coverageDays = selectDashboardRosterCoverage(
      dashboardContext,
      docsByDate,
      dates,
    ).weeklyCoverage.map((day) =>
      applyEventImpactsToCoverageDay(day, [
        ...(shiftEventImpactsByDate[day.date] || []),
        ...((bookingImpactsByDate[day.date] || []) as DashboardEventImpact[]),
      ])
    );

    const settings = normalizeCoverageSettings(settingsSnapshot.exists() ? settingsSnapshot.data() : null);
    const selections = dates.map((date) =>
      selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>(coverageDays, date)
    );
    const ideal = getEducationIdealCount(settings);
    const value: EducatorHubEducationWorkspaceData = Object.freeze({
      contextDateKey: educationCalendarContext.todayDateKey,
      settings,
      tiles: Object.freeze([
        buildEducationTile('Today 9D', 'school-outline', selections[0], ideal),
        buildEducationTile('Tomorrow 9D', 'calendar-number-outline', selections[1], ideal),
        buildEducationTile('Upcoming 9D', 'calendar-outline', selections[2], ideal),
      ]),
    });
    return value;
  })();

  if (key) educatorHubEducationInFlight = { key, promise };
  try {
    const value = await promise;
    if (key) educatorHubEducationCache = { key, cachedAt: Date.now(), value };
    return value;
  } finally {
    if (key && educatorHubEducationInFlight?.promise === promise) {
      educatorHubEducationInFlight = null;
    }
  }
}

export function EducatorHubEducationWorkspace({
  user,
  navigation,
  cacheIdentity,
}: {
  user: any;
  navigation?: any;
  cacheIdentity: string;
}) {
  const [data, setData] = useState<EducatorHubEducationWorkspaceData | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<SelectedCoverageTile | null>(null);
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const loadStatsFreshnessRef = useRef<DashboardLoadStatsFreshnessTracker | null>(null);

  if (!loadStatsFreshnessRef.current) {
    loadStatsFreshnessRef.current = createDashboardLoadStatsFreshnessTracker(readLoadStats);
  }

  const visibleData = loadedIdentity === cacheIdentity ? data : null;
  const visibleError = loadedIdentity === cacheIdentity ? error : '';
  const settings = visibleData?.settings || fallbackCoverageSettings();
  const todayTile = visibleData?.tiles?.[0] || null;
  const todayEducators = Math.max(0, safeNumber(todayTile?.value));
  const todayOrientees = Array.isArray(todayTile?.orienteeStaff) ? todayTile!.orienteeStaff!.length : 0;
  const horizonDays = visibleData?.tiles?.length || 3;

  async function refreshWorkspace(force = false) {
    const requestId = ++requestRef.current;
    if (force) setRefreshing(true);
    else setLoading(true);
    setError('');
    setSelected((current) => (loadedIdentity === cacheIdentity ? current : null));

    try {
      const next = await loadEducatorHubEducationWorkspaceData({
        userRole: user?.role,
        cacheIdentity,
        force,
      });
      if (requestId !== requestRef.current) return;

      setData(next);
      setLoadedIdentity(cacheIdentity);
      setError('');
      setSelected((current) => {
        if (!current) return null;
        return next.tiles.find((tile) =>
          tile.title === current.title && tile.date === current.date
        ) || null;
      });
    } catch (loadError: any) {
      if (requestId !== requestRef.current) return;
      console.log('Educator Hub Education workspace load error:', loadError);
      setLoadedIdentity(cacheIdentity);
      setError(loadError?.message || 'Could not load Education coverage.');
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
        hasLoadedRef.current = true;
      }
    }
  }

  useEffect(() => {
    hasLoadedRef.current = false;
    void refreshWorkspace(false);
    return () => {
      requestRef.current += 1;
    };
  }, [cacheIdentity, user?.role]);

  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => {
      if (hasLoadedRef.current) void refreshWorkspace(true);
    });
    return unsubscribe;
  }, [navigation, cacheIdentity, user?.role]);

  return (
    <View style={s.educatorHubEducationWrap} testID="educator-hub-education-workspace">
      <View style={s.educatorHubEducationHero}>
        <View pointerEvents="none" style={s.educatorHubEducationOrbA} />
        <View pointerEvents="none" style={s.educatorHubEducationOrbB} />
        <View style={s.educatorHubEducationHeroTop}>
          <View style={s.educatorHubEducationIdentity}>
            <View style={s.educatorHubEducationHeroIcon}>
              <Ionicons name="school-outline" size={24} color="#FFFFFF" />
            </View>
            <View style={s.educatorHubEducationHeroCopy}>
              <Text style={s.educatorHubEducationKicker}>EDUCATION / ROSTER SYNC</Text>
              <Text style={s.educatorHubEducationTitle}>9D Education Command Center</Text>
              <Text style={s.educatorHubEducationSub}>
                Trainer alignment, trainee context, and three-day Education coverage using the same operational roster logic.
              </Text>
            </View>
          </View>
          <View style={s.educatorHubEducationLivePill}>
            <View style={s.educatorHubEducationLiveDot} />
            <Text style={s.educatorHubEducationLiveText}>CURRENT</Text>
          </View>
        </View>

        <View style={s.educatorHubEducationMetrics}>
          {[
            { label: 'TODAY 9D', value: todayEducators },
            { label: 'ORIENTEES', value: todayOrientees },
            { label: 'DAY HORIZON', value: horizonDays },
          ].map((metric, index) => (
            <View
              key={metric.label}
              style={[s.educatorHubEducationMetric, index > 0 && s.educatorHubEducationMetricDivider]}
            >
              <Text style={s.educatorHubEducationMetricValue}>{metric.value}</Text>
              <Text style={s.educatorHubEducationMetricLabel} numberOfLines={1}>{metric.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <PremiumCard style={s.educatorHubEducationDaysCard}>
        <View style={s.educatorHubEducationDaysHead}>
          <View style={s.educatorHubEducationDaysCopy}>
            <Text style={s.educatorHubEducationDaysKicker}>THREE-DAY VIEW</Text>
            <Text style={s.educatorHubEducationDaysTitle}>Education coverage</Text>
            <Text style={s.educatorHubEducationDaysSub}>Today / Tomorrow / Upcoming</Text>
          </View>
          <TouchableOpacity
            style={[s.educatorHubEducationRefresh, (refreshing || loading) && s.educatorHubEducationRefreshDisabled]}
            onPress={() => void refreshWorkspace(true)}
            disabled={refreshing || loading}
            activeOpacity={0.84}
            accessibilityRole="button"
            accessibilityLabel="Refresh Education coverage"
            hitSlop={HIT_SLOP_8}
          >
            {refreshing || loading
              ? <ActivityIndicator size="small" color={colors.navy} />
              : <Ionicons name="refresh-outline" size={20} color={colors.navy} />}
          </TouchableOpacity>
        </View>

        {loading && !visibleData ? (
          <View style={s.educatorHubEducationLoading}>
            <ActivityIndicator color={colors.purple} />
            <Text style={s.educatorHubEducationLoadingText}>Loading Education coverage...</Text>
          </View>
        ) : visibleData ? (
          <AdaptiveGrid
            minItemWidth={86}
            maxColumns={3}
            gap={8}
            style={s.educatorHubEducationGrid}
            testID="educator-hub-education-grid"
          >
            {visibleData.tiles.map((tile, index) => (
              <EducationDayTile
                key={tile.title}
                label={index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : 'Upcoming'}
                icon={index === 0 ? 'school-outline' : index === 1 ? 'calendar-number-outline' : 'calendar-outline'}
                tile={tile}
                ideal={getEducationIdealCount(settings)}
                onPress={() => setSelected(tile)}
              />
            ))}
          </AdaptiveGrid>
        ) : (
          <View style={s.educatorHubEducationEmpty}>
            <Ionicons name="cloud-offline-outline" size={23} color={colors.coral} />
            <Text style={s.educatorHubEducationEmptyTitle}>Education coverage unavailable</Text>
            <Text style={s.educatorHubEducationEmptyText}>No operational Education snapshot could be loaded.</Text>
            <TouchableOpacity
              style={s.educatorHubEducationRetry}
              onPress={() => void refreshWorkspace(true)}
              activeOpacity={0.84}
              accessibilityRole="button"
            >
              <Text style={s.educatorHubEducationRetryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        )}

        {!!visibleError && !!visibleData && (
          <View style={s.educatorHubEducationInlineError}>
            <Ionicons name="alert-circle-outline" size={17} color={colors.coral} />
            <Text style={s.educatorHubEducationInlineErrorText}>
              Refresh failed. Showing the last available Education snapshot.
            </Text>
          </View>
        )}
      </PremiumCard>

      <CoverageStaffModal
        selected={loadedIdentity === cacheIdentity ? selected : null}
        user={user}
        navigation={navigation}
        actingSupervisorAccess={null}
        loadStatsFreshness={loadStatsFreshnessRef.current!}
        onLoadStatsResolved={() => {}}
        rosterUploadId=""
        settings={settings}
        onChanged={() => { void refreshWorkspace(true); }}
        onOperationalEventCommitted={() => { void refreshWorkspace(true); }}
        onClose={() => setSelected(null)}
      />
    </View>
  );
}

function CoverageStaffModal({
  selected,
  user,
  navigation,
  actingSupervisorAccess,
  loadStatsFreshness,
  onLoadStatsResolved,
  rosterUploadId,
  onChanged,
  onOperationalEventCommitted,
  onClose,
  settings,
}: {
  selected: SelectedCoverageTile | null;
  user: any;
  navigation?: any;
  actingSupervisorAccess?: ActingSupervisorAccess | null;
  loadStatsFreshness: DashboardLoadStatsFreshnessTracker;
  onLoadStatsResolved: (result: LoadStatsReadResult) => void;
  rosterUploadId: string;
  onChanged: CoverageAdjustChangeHandler;
  onOperationalEventCommitted: (eventId: string, event: any) => void;
  onClose: () => void;
  settings: any;
}) {
  const modalInsets = useSafeAreaInsets();
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'staff' | 'load'>('staff');
  const [addOpen, setAddOpen] = useState(false);
  const [manualId, setManualId] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualLookupLoading, setManualLookupLoading] = useState(false);
  const [manualLookupMessage, setManualLookupMessage] = useState('');
  const [manualLookupCache, setManualLookupCache] = useState<Record<string, string>>({});
  const [actionMember, setActionMember] = useState<OnDutyStaffMember | null>(null);
  const [viewSelected, setViewSelected] = useState<SelectedCoverageTile | null>(selected);
  const [exactLoadStats, setExactLoadStats] = useState<LoadStatsGroupSummary | null>(null);
  const [exactLoadStatsStatus, setExactLoadStatsStatus] = useState<LoadStatsReadStatus>('not_submitted');
  const exactLoadStatsRequestRef = useRef(createLoadStatsRequestTracker());
  const pendingNavigationRef = useRef<{ screen: string; params: any } | null>(null);
  const [manualAssignments, setManualAssignments] = useState<OrienteeManualAssignment[]>([]);
  const [assignOrientee, setAssignOrientee] = useState<OrienteeDetailRow | null>(null);
  const [pendingOrienteeAssignment, setPendingOrienteeAssignment] = useState<{ row: OrienteeDetailRow; trainer: OnDutyStaffMember } | null>(null);
  const [trainerSearch, setTrainerSearch] = useState('');
  const [savingOrienteeAssignment, setSavingOrienteeAssignment] = useState(false);
  const [quickCodeChangeMember, setQuickCodeChangeMember] = useState<OnDutyStaffMember | null>(null);
  const [quickCodeChangeTarget, setQuickCodeChangeTarget] = useState<QuickCodeChangeTarget | null>(null);
  const [quickCodeChangeReason, setQuickCodeChangeReason] = useState('');
  const [quickCodeChangeConflict, setQuickCodeChangeConflict] = useState<ShiftEventOperationalMutationError | null>(null);
  const [savingQuickCodeChange, setSavingQuickCodeChange] = useState(false);
  const [matchRefreshKey, setMatchRefreshKey] = useState(0);
  const [refreshingMatches, setRefreshingMatches] = useState(false);
  const [matchesRefreshMessage, setMatchesRefreshMessage] = useState('');
  const currentSelected = viewSelected || selected;
  const rawStaff = Array.isArray(currentSelected?.staff) ? currentSelected.staff : [];
  const currentRole = roleKey(user?.role);
  const selectedArea = String(currentSelected?.area || '').toLowerCase();
  const selectedAdjustmentArea = adjustmentAreaKey(selectedArea);
  const canAdjust = false;
  const canManageOrientees = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const actingSelectionAllowed = !!actingSupervisorAccess && !!currentSelected?.date && isActingSupervisorSlotAllowed(
    actingSupervisorAccess,
    {
      dateKey: String(currentSelected.date || ''),
      shift: getTileDefaultShift(currentSelected) === 'night' ? 'NIGHT' : 'DAY',
      area: selectedArea,
    },
  );
  const canAddEventFromDashboard = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole) || actingSelectionAllowed;
  const canQuickCodeChange = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canUseStaffActions = canAdjust || canAddEventFromDashboard || canQuickCodeChange;
  const assignableShiftCodes = useMemo(() => getAssignableShiftCodesForTile(currentSelected), [currentSelected]);
  const availableShiftCodes = useMemo(() => getAvailableShiftCodesForTile(currentSelected), [currentSelected]);
  const quickCodeChangeTargets = useMemo<QuickCodeChangeTarget[]>(() => {
    if (!currentSelected?.coverageDay) return [];
    return selectAvailableShiftCodeTargets({
      days: [currentSelected.coverageDay],
      shift: getTileDefaultShift(currentSelected),
      excludedEmployeeId: quickCodeChangeMember?.employeeIdNormalized || quickCodeChangeMember?.employeeId || '',
      includeSupervisor: true,
    });
  }, [currentSelected, quickCodeChangeMember?.employeeId, quickCodeChangeMember?.employeeIdNormalized]);
  const requiresManualShiftCode = assignableShiftCodes.length > 0;
  const supportsLoadStats = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'educator9d', 'education'].includes(selectedArea);
  const clinicRowKey = clinicLoadStatsAreaKey(selectedArea);
  const selectedLoadStatsSelection = useMemo(
    () => createDashboardTileLoadStatsSelection({
      date: currentSelected?.date,
      shift: currentSelected?.shift,
      area: currentSelected?.area,
    }),
    [currentSelected?.date, currentSelected?.shift, currentSelected?.area],
  );
  const selectedLoadStatsSelectionKey = selectedLoadStatsSelection
    ? buildLoadStatsDocumentId(selectedLoadStatsSelection)
    : '';
  const relevantOrientees = useMemo(
    () => getRelevantOrienteesForSelectedTile(currentSelected),
    [currentSelected],
  );
  const staffCardOrientees = useMemo(() => {
    const isEducation = selectedArea === 'educator9d' || selectedArea === 'education';
    if (isEducation) return relevantOrientees;
    const dayOrientees = Array.isArray(currentSelected?.coverageDay?.orienteeStaff)
      ? currentSelected!.coverageDay!.orienteeStaff
      : [];
    return dayOrientees.length ? dayOrientees : relevantOrientees;
  }, [currentSelected, relevantOrientees, selectedArea]);

  const orienteeDetailRows = useMemo(
    () => buildOrienteeDetailsRows(currentSelected, manualAssignments),
    [currentSelected, manualAssignments, matchRefreshKey],
  );
  const orienteeStatusProjection = useMemo(() => selectOrienteeStatusProjection(orienteeDetailRows), [orienteeDetailRows]);
  const matchedOrientees = orienteeStatusProjection.summary.matched;
  const unmatchedOrientees = orienteeStatusProjection.summary.unmatched;
  const unassignedOrientees = orienteeStatusProjection.summary.unassigned;
  const compactModal = screenWidth < 380;
  const isClinicStaffTile = ['pft', 'pr', 'bronchoscopy', 'ambulatory'].includes(selectedArea);
  const isEducationStaffTile = selectedArea === 'educator9d' || selectedArea === 'education';
  const denseStaffGrid = isClinicStaffTile || isEducationStaffTile;
  const staffCardColumns = denseStaffGrid ? ((screenWidth < 340 || fontScale > 1.15) ? 2 : 3) : (compactModal ? 1 : 2);
  const denseStaffCardWidth = denseStaffGrid
    ? Math.floor((Math.max(0, screenWidth - 28) - ((staffCardColumns - 1) * 8)) / staffCardColumns)
    : undefined;
  const trainerMatchColumns = screenWidth >= 560 ? 3 : 2;

  useEffect(() => {
    let mounted = true;
    setViewSelected(selected);

    async function loadSelectedAdjustment() {
      if (!selected?.date) return;
      try {
        if (!mounted) return;
        setViewSelected(selected);
      } catch (error) {
        console.log('Selected staff adjustment read error:', error);
      }
    }

    void loadSelectedAdjustment();
    return () => { mounted = false; };
  }, [selected, rosterUploadId]);

  useEffect(() => {
    if (selected) {
      setSearch('');
      setTab('staff');
      setAddOpen(false);
      setManualId('');
      setManualName('');
      setManualCode('');
      setManualLookupLoading(false);
      setManualLookupMessage('');
      setActionMember(null);
      setAssignOrientee(null);
      setPendingOrienteeAssignment(null);
      setTrainerSearch('');
      setQuickCodeChangeMember(null);
      setQuickCodeChangeTarget(null);
      setQuickCodeChangeReason('');
      setSavingQuickCodeChange(false);
      setMatchRefreshKey(0);
    }
  }, [selected?.date, selected?.shift, selected?.area]);

  useEffect(() => {
    if (!addOpen || !requiresManualShiftCode) {
      if (!addOpen) setManualCode('');
      return;
    }
    if (!availableShiftCodes.length) {
      setManualCode('');
      return;
    }
    if (!availableShiftCodes.includes(manualCode)) {
      setManualCode(availableShiftCodes[0]);
    }
  }, [addOpen, requiresManualShiftCode, availableShiftCodes, manualCode]);

  useEffect(() => {
    if (!addOpen) return;
    const normalizedId = normalizeAdjustmentEmployeeId(manualId);
    if (!normalizedId) {
      setManualLookupLoading(false);
      setManualLookupMessage('');
      return;
    }

    const cachedName = manualLookupCache[normalizedId];
    if (cachedName) {
      setManualName(cachedName);
      setManualLookupMessage('Employee found.');
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setManualLookupLoading(true);
      setManualLookupMessage('Finding employee...');
      try {
        const snap = await getDocs(query(collection(db, 'employees'), where('employeeId', '==', normalizedId), limit(1)));
        if (cancelled) return;
        if (!snap.empty) {
          const employee = snap.docs[0].data() as any;
          const resolvedName = String(employee.fullName || employee.employeeName || employee.name || '').trim();
          if (resolvedName) {
            setManualName(resolvedName);
            setManualLookupCache((prev) => ({ ...prev, [normalizedId]: resolvedName }));
            setManualLookupMessage('Employee found.');
          } else {
            setManualLookupMessage('Employee found without a name. Enter the name manually.');
          }
        } else {
          setManualLookupMessage('Employee not found. Enter the name manually.');
        }
      } catch (error) {
        console.log('Employee lookup error:', error);
        if (!cancelled) setManualLookupMessage('Could not lookup employee. Enter the name manually.');
      } finally {
        if (!cancelled) setManualLookupLoading(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addOpen, manualId, manualLookupCache]);

  function assignmentMayApplyToTile(item: OrienteeManualAssignment, tile: SelectedCoverageTile | null) {
    if (!tile || String(item.date || '') !== String(tile.date || '')) return false;
    const rawArea = String(tile.area || '').toLowerCase();
    const tileArea = normalizeOrienteeAreaKey(rawArea);
    if (rawArea === 'educator9d' || tileArea === 'education') return true;

    const storedKeyParts = String(item.orienteeKey || '').split('|');
    const assignmentArea = normalizeOrienteeAreaKey(item.targetArea || item.sourceArea || storedKeyParts[1]);
    if (!assignmentArea || assignmentArea !== tileArea) return false;
    const storedShift = normalizeOrienteeShiftKey(item.targetShift || storedKeyParts[2]);
    const assignmentShift = storedShift === 'current' ? getTileMatchingShift(tile) : storedShift;
    return !!assignmentShift && assignmentShift === getTileMatchingShift(tile);
  }

  async function readManualAssignmentsForDate(date: string, tile: SelectedCoverageTile | null) {
    const q = query(collection(db, 'orienteeManualAssignments'), where('date', '==', date), limit(200));
    const snap = await getDocs(q);
    const assignments = snap.docs
      .map((item) => ({ id: item.id, ...(item.data() as any) }))
      .filter((item) => item.status !== 'inactive' && assignmentMayApplyToTile(item, tile));

    // The legacy date-wide query is intentionally capped. If it reaches that cap,
    // a freshly written canonical assignment can fall outside the returned window.
    // Supplement only saturated reads with deterministic direct IDs for the
    // currently visible orientees. This preserves legacy compatibility without
    // adding reads to the normal (<200 document) path.
    if (!tile || snap.size < 200) return assignments;

    const existingIds = new Set(assignments.map((item) => String(item.id || '')));
    const expectedDocs = getRelevantOrienteesForSelectedTile(tile)
      .map((entry) => {
        const orienteeKey = orienteeKeyForEntry(entry, tile);
        return {
          orienteeKey,
          docId: orienteeManualDocId(date, orienteeKey),
        };
      })
      .filter((item, index, all) => item.docId && all.findIndex((candidate) => candidate.docId === item.docId) === index)
      .filter((item) => !existingIds.has(item.docId));

    if (!expectedDocs.length) return assignments;

    const exactSnaps = await Promise.all(
      expectedDocs.map((item) => getDoc(doc(db, 'orienteeManualAssignments', item.docId))),
    );
    const merged = new Map(assignments.map((item) => [String(item.id || ''), item]));
    exactSnaps.forEach((item) => {
      if (!item.exists()) return;
      const assignment = { id: item.id, ...(item.data() as any) };
      if (assignment.status === 'inactive' || !assignmentMayApplyToTile(assignment, tile)) return;
      merged.set(item.id, assignment);
    });
    return Array.from(merged.values());
  }

  async function refreshOrienteeMatchesWithFeedback() {
    if (refreshingMatches) return;
    if (!currentSelected?.date) {
      setManualAssignments([]);
      setMatchRefreshKey((value) => value + 1);
      setMatchesRefreshMessage('No date selected.');
      return;
    }
    setRefreshingMatches(true);
    setMatchesRefreshMessage('Refreshing matches...');
    try {
      const assignments = await readManualAssignmentsForDate(currentSelected.date, currentSelected);
      setManualAssignments(assignments);
      setMatchRefreshKey((value) => value + 1);
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      setMatchesRefreshMessage(`Matches refreshed ${hh}:${mm}`);
    } catch (error) {
      console.log('Orientee manual assignments refresh error:', error);
      setMatchesRefreshMessage('Could not refresh matches.');
      Alert.alert('Refresh failed', 'Could not refresh trainer matches. Please try again.');
    } finally {
      setRefreshingMatches(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    async function loadManualAssignments() {
      if (!currentSelected?.date) {
        setManualAssignments([]);
        return;
      }
      try {
        const assignments = await readManualAssignmentsForDate(currentSelected.date, currentSelected);
        if (!mounted) return;
        setManualAssignments(assignments);
      } catch (error) {
        console.log('Orientee manual assignments load error:', error);
        if (mounted) setManualAssignments([]);
      }
    }
    void loadManualAssignments();
    return () => { mounted = false; };
  }, [currentSelected?.date, currentSelected?.shift, currentSelected?.area]);

  useEffect(() => {
    let mounted = true;
    async function loadExactStats() {
      if (!currentSelected || !selectedLoadStatsSelection) {
        exactLoadStatsRequestRef.current.clear();
        if (mounted) {
          setExactLoadStats(null);
          setExactLoadStatsStatus('not_submitted');
        }
        return;
      }

      const selection = selectedLoadStatsSelection;
      const request = exactLoadStatsRequestRef.current.start(selection);
      const currentResult = loadStatsFreshness.getCurrentResult(selection);
      if (currentResult) {
        setExactLoadStats(currentResult.status === 'submitted' ? currentResult.summary : null);
        setExactLoadStatsStatus(currentResult.status);
        onLoadStatsResolved(currentResult);
        return;
      }

      setExactLoadStats(null);
      setExactLoadStatsStatus('loading');
      const cycleId = loadStatsFreshness.getCurrentCycleId();
      const outcome = await loadStatsFreshness.refreshSelections([selection], cycleId);
      const result = outcome.results[0];
      if (!mounted || !outcome.isCurrentCycle || !exactLoadStatsRequestRef.current.isCurrent(request)) return;
      setExactLoadStats(result.status === 'submitted' ? result.summary : null);
      setExactLoadStatsStatus(result.status);
      onLoadStatsResolved(result);
    }
    void loadExactStats();
    return () => {
      mounted = false;
    };
  }, [selectedLoadStatsSelectionKey]);

  const staff = useMemo(() => {
    const needle = search.trim().toLowerCase();

    return [...rawStaff]
      .filter((member) => {
        if (!needle) return true;
        const haystack = [
          member.employeeName,
          member.employeeId,
          member.employeeIdNormalized,
          member.shiftCode,
          member.categoryLabel,
          member.areaLabel,
          member.area,
          ['D50', 'N50'].includes(String(member.shiftCode || '').trim().toUpperCase()) ? 'CCTT Bronch CCTT + Bronch' : '',
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        return haystack.includes(needle);
      })
      .sort((a, b) => {
        if (!!a.isExcluded !== !!b.isExcluded) return a.isExcluded ? 1 : -1;
        const codeCompare = compareNatural(a.shiftCode || '', b.shiftCode || '');
        if (codeCompare !== 0) return codeCompare;

        const nameCompare = compareNatural(a.employeeName || '', b.employeeName || '');
        if (nameCompare !== 0) return nameCompare;

        return compareNatural(a.employeeIdNormalized || a.employeeId || '', b.employeeIdNormalized || b.employeeId || '');
      });
  }, [rawStaff, search]);

  function updateSelectedTile(nextSelected: SelectedCoverageTile | null, notify = true) {
    setViewSelected(nextSelected);
    if (notify) {
      onChanged?.(nextSelected);
    }
  }

  function recalculateSelectedValue(tile: SelectedCoverageTile) {
    const area = String(tile.area || '').toLowerCase();
    if (area === 'educator9d' || area === 'education') {
      return countEducator9D(tile.staff || []);
    }
    if (['cc', 'gc', 'er'].includes(area)) {
      return countArea(tile.staff || [], area);
    }
    return countCoverageArea(tile.staff || [], adjustmentAreaKey(area));
  }

  function updateMemberInSelectedTile(
    member: OnDutyStaffMember,
    updater: (staff: OnDutyStaffMember[], key: string) => OnDutyStaffMember[]
  ) {
    if (!currentSelected) return null;
    const key = staffKey(member);
    const nextStaff = updater([...(currentSelected.staff || [])], key);
    const nextSelected = {
      ...currentSelected,
      staff: nextStaff,
    };
    return {
      ...nextSelected,
      value: recalculateSelectedValue(nextSelected),
      adjustmentDelta: recalculateSelectedValue(nextSelected) - (nextSelected.rosterCount ?? nextSelected.value ?? 0),
    };
  }

  async function saveAdjustment(updater: (data: StaffAdjustmentDoc) => StaffAdjustmentDoc, optimisticSelected?: SelectedCoverageTile | null) {
    if (!currentSelected) return;
    try {
      if (optimisticSelected) {
        updateSelectedTile(optimisticSelected, false);
      }
      const shift = adjustmentDocShift(currentSelected.shift);
      const docId = `${currentSelected.date}_${shift}`;
      const ref = doc(db, 'shiftStaffAdjustments', docId);
      const snap = await getDoc(ref);
      const current: StaffAdjustmentDoc = snap.exists() ? (snap.data() as any) : {};
      const savedUploadId = String(current.rosterUploadId || '').trim();
      const currentUploadId = String(rosterUploadId || '').trim();
      const base: StaffAdjustmentDoc = savedUploadId && currentUploadId && savedUploadId !== currentUploadId ? {} : current;
      const next = updater({
        rosterUploadId,
        excluded: emptyAdjustmentGroups(base.excluded),
        added: emptyAdjustmentGroups(base.added),
        transfers: { ...(base.transfers || {}) },
      });
      await setDoc(ref, {
        ...next,
        rosterUploadId,
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
        updatedByName: user?.fullName || user?.name || '',
      }, { merge: false });
      if (optimisticSelected) {
      const refreshedSelected = currentSelected;
        updateSelectedTile(refreshedSelected, false);
        onChanged?.(refreshedSelected);
      }
    } catch (error) {
      console.log('Staff adjustment error:', error);
      if (selected) {
        setViewSelected(selected);
      }
      Alert.alert('Error', 'Could not save staff adjustment.');
    }
  }

  function excludeMember(member: OnDutyStaffMember) {
    if (!currentSelected) return;
    const area = adjustmentAreaKey(currentSelected.area);
    const key = staffKey(member);
    const optimisticSelected = updateMemberInSelectedTile(member, (staff) =>
      staff.map((item) => (staffKey(item) === key ? { ...item, isExcluded: true, adjustmentStatus: 'excluded' as const } : item))
    );
    saveAdjustment((data) => {
      data.excluded = emptyAdjustmentGroups(data.excluded);
      data.excluded[area] = data.excluded[area] || {};
      data.excluded[area][key] = { ...member, key };
      if (data.added?.[area]?.[key]) delete data.added[area][key];
      if (data.transfers?.[key]) delete data.transfers[key];
      return data;
    }, optimisticSelected);
    setActionMember(null);
  }

  function includeMember(member: OnDutyStaffMember) {
    if (!currentSelected) return;
    const area = adjustmentAreaKey(currentSelected.area);
    const key = staffKey(member);
    const optimisticSelected = updateMemberInSelectedTile(member, (staff) =>
      staff.map((item) => (staffKey(item) === key ? { ...item, isExcluded: false, adjustmentStatus: undefined } : item))
    );
    saveAdjustment((data) => {
      data.excluded = emptyAdjustmentGroups(data.excluded);
      if (data.excluded?.[area]?.[key]) delete data.excluded[area][key];
      return data;
    }, optimisticSelected);
    setActionMember(null);
  }

  function transferMember(member: OnDutyStaffMember, toGroup: string) {
    if (!currentSelected) return;
    const fromGroup = adjustmentAreaKey(currentSelected.area);
    const key = staffKey(member);
    const optimisticSelected = updateMemberInSelectedTile(member, (staff, staffMemberKey) =>
      staff.filter((item) => staffKey(item) !== staffMemberKey)
    );
    saveAdjustment((data) => {
      data.transfers = data.transfers || {};
      data.transfers[key] = { ...member, key, fromGroup, toGroup };
      if (data.excluded?.[fromGroup]?.[key]) delete data.excluded[fromGroup][key];
      return data;
    }, optimisticSelected);
    setActionMember(null);
  }

  function addManualStaff() {
    if (!currentSelected) return;
    const name = manualName.trim();
    const employeeId = manualId.trim();
    if (!name && !employeeId) {
      Alert.alert('Missing staff', 'Enter employee name or employee ID.');
      return;
    }
    const area = adjustmentAreaKey(currentSelected.area);
    const shiftCode = requiresManualShiftCode ? normalizeAssignableShiftCode(manualCode) : 'MANUAL';
    if (requiresManualShiftCode && !shiftCode) {
      Alert.alert('Missing code', 'Select an available shift code.');
      return;
    }
    if (requiresManualShiftCode && !availableShiftCodes.includes(shiftCode)) {
      Alert.alert('Code unavailable', 'This shift code is already used. Pick another available code.');
      return;
    }
    const duplicate = findExistingStaffForAdd(employeeId, name, currentSelected?.allShiftStaff || rawStaff);
    if (duplicate) {
      Alert.alert('Already on duty', 'This employee is already counted in this shift. Use Transfer if you need to move them to another unit.');
      return;
    }
    const normalizedManualId = normalizeAdjustmentEmployeeId(employeeId);
    const manualMember: OnDutyStaffMember = {
      employeeId,
      employeeIdNormalized: normalizedManualId,
      employeeName: name || employeeId,
      area,
      areaLabel: STAFF_ADJUSTMENT_LABELS[area] || area.toUpperCase(),
      category: ['cc', 'gc', 'er'].includes(area) ? undefined : area,
      categoryLabel: ['cc', 'gc', 'er'].includes(area) ? undefined : STAFF_ADJUSTMENT_LABELS[area] || area.toUpperCase(),
      shift: currentSelected.shift,
      shiftCode,
      shiftLabel: requiresManualShiftCode ? `${shiftCode} manual coverage` : 'Manual adjustment',
      adjustmentStatus: 'manual' as const,
      isExcluded: false,
    };
    const key = staffKey(manualMember);
    const optimisticSelected = updateMemberInSelectedTile(manualMember, (staff) => ([
      ...staff,
      manualMember,
    ]));
    saveAdjustment((data) => {
      data.added = emptyAdjustmentGroups(data.added);
      data.added[area] = data.added[area] || {};
      data.added[area][key] = {
        employeeId,
        employeeIdNormalized: normalizedManualId,
        employeeName: name || employeeId,
        area,
        category: ['cc', 'gc', 'er'].includes(area) ? undefined : area,
        shift: currentSelected.shift,
        shiftCode,
        shiftLabel: requiresManualShiftCode ? `${shiftCode} manual coverage` : 'Manual adjustment',
      };
      return data;
    }, optimisticSelected);
    setManualId('');
    setManualName('');
    setManualCode('');
    setManualLookupMessage('');
    setAddOpen(false);
  }

  function getAvailableTrainersForOrientee(row: OrienteeDetailRow | null) {
    if (!row || !currentSelected) return [];
    const trainerPersonKey = (member: any) => String(member?.employeeIdNormalized || member?.employeeId || member?.employeeName || '').trim().toLowerCase();
    const currentTrainerKeys = new Set(
      [row.trainerEmployeeId, row.trainerName === 'Not assigned' ? '' : row.trainerName]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const isCurrentTrainer = (member: OnDutyStaffMember) => {
      const memberKeys = [
        String(member.employeeIdNormalized || '').trim().toLowerCase(),
        String(member.employeeId || '').trim().toLowerCase(),
        String(member.employeeName || '').trim().toLowerCase(),
      ].filter(Boolean);
      return memberKeys.some((key) => currentTrainerKeys.has(key));
    };
    const all = getTrainerPoolForTile(currentSelected);
    const orienteeCandidate: OrienteeStaffMember = {
      employeeName: row.orienteeName,
      orienteeCode: row.orienteeCode,
      shiftCode: row.orienteeCode,
      sourceRosterType: row.sourceArea,
      targetArea: row.targetArea,
      targetShift: row.targetShift,
      sourceShift: row.targetShift,
      trainerNumber: row.trainerNumber,
    };
    const targetShift = normalizeOrienteeShiftKey(row.targetShift || getTileDefaultShift(currentSelected));
    const targetArea = normalizeOrienteeAreaKey(row.targetArea || row.sourceArea || currentSelected.area);
    const sameShiftAvailable = all.filter((member) => {
      const memberKey = trainerPersonKey(member);
      if (!memberKey) return false;

      const memberCode = normalizeOrienteeCode(member.shiftCode);
      const memberShift = normalizeOrienteeShiftKey(member.shift);
      const shiftMatches = targetShift
        ? trainerMatchesOrienteeShift(member, targetShift)
          || (targetShift === 'day' && !!memberCode && !/^N\d+/.test(memberCode) && !memberCode.includes('NIGHT') && memberShift !== 'night')
          || (targetShift === 'night' && (memberShift === 'night' || /^N\d+/.test(memberCode) || memberCode.includes('NIGHT')))
        : true;
      if (!shiftMatches) return false;

      // The code match is a suggestion, not a hard filter. For manual assignment,
      // keep every available same-shift trainer visible so unmatched/unassigned trainees
      // can still be handled even when the imported trainee code has no exact match.
      return true;
    });

    const withSuggestionFlag: TrainerCandidate[] = sameShiftAvailable.map((member) => {
      const suggested = orienteeMatchesTrainer(member, orienteeCandidate, row.targetArea || row.sourceArea, targetShift);
      return { ...member, __suggestedTrainer: suggested, __currentTrainer: isCurrentTrainer(member) };
    });

    return withSuggestionFlag.sort((a, b) => {
      const aCurrent = a.__currentTrainer ? 1 : 0;
      const bCurrent = b.__currentTrainer ? 1 : 0;
      if (aCurrent !== bCurrent) return bCurrent - aCurrent;
      const aSuggested = (a as any).__suggestedTrainer ? 1 : 0;
      const bSuggested = (b as any).__suggestedTrainer ? 1 : 0;
      if (aSuggested !== bSuggested) return bSuggested - aSuggested;
      const aArea = normalizeOrienteeAreaKey(a.area || a.category || a.rosterType);
      const bArea = normalizeOrienteeAreaKey(b.area || b.category || b.rosterType);
      const aSameArea = targetArea && aArea === targetArea ? 1 : 0;
      const bSameArea = targetArea && bArea === targetArea ? 1 : 0;
      if (aSameArea !== bSameArea) return bSameArea - aSameArea;
      return String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en');
    });
  }

  const availableTrainersForAssignOrientee = useMemo(
    () => getAvailableTrainersForOrientee(assignOrientee),
    [assignOrientee, orienteeDetailRows, currentSelected],
  );

  const filteredTrainersForAssignOrientee = useMemo(() => {
    const needle = trainerSearch.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!needle) return availableTrainersForAssignOrientee;
    return availableTrainersForAssignOrientee.filter((trainer) => {
      const haystack = [
        trainer.employeeName,
        trainer.employeeId,
        trainer.employeeIdNormalized,
        trainer.area,
        trainer.areaLabel,
        trainer.category,
        trainer.categoryLabel,
        trainer.rosterType,
        trainer.shift,
        trainer.shiftCode,
        trainer.shiftLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [availableTrainersForAssignOrientee, trainerSearch]);

  async function saveOrienteeManualAssignment(row: OrienteeDetailRow, trainer: OnDutyStaffMember) {
    if (!currentSelected) return;
    if (savingOrienteeAssignment) return;
    const nextTrainerKey = String(trainer.employeeIdNormalized || trainer.employeeId || trainer.employeeName || '').trim().toLowerCase();
    const currentTrainerKey = String(
      row.manualAssignment?.trainerEmployeeIdNormalized
      || row.manualAssignment?.trainerEmployeeId
      || row.manualAssignment?.trainerName
      || '',
    ).trim().toLowerCase();
    if (nextTrainerKey && nextTrainerKey === currentTrainerKey) {
      setPendingOrienteeAssignment(null);
      setAssignOrientee(null);
      return;
    }
    try {
      setSavingOrienteeAssignment(true);
      const assignment: OrienteeManualAssignment = {
        date: currentSelected.date,
        status: 'active',
        orienteeKey: row.key,
        orienteeName: row.orienteeName,
        orienteeCode: row.orienteeCode,
        orienteeEmployeeId: row.entry?.employeeId || row.entry?.employeeIdNormalized || '',
        orienteeEmployeeIdNormalized: row.entry?.employeeIdNormalized || row.entry?.employeeId || '',
        sourceArea: row.sourceArea,
        targetArea: row.targetArea,
        targetShift: row.targetShift,
        trainerEmployeeId: trainer.employeeId || trainer.employeeIdNormalized || '',
        trainerEmployeeIdNormalized: trainer.employeeIdNormalized || trainer.employeeId || '',
        trainerName: trainer.employeeName,
        trainerShiftCode: trainer.shiftCode,
        trainerArea: normalizeOrienteeAreaKey(trainer.area || trainer.category || trainer.rosterType),
        assignedBy: user?.employeeId || user?.email || '',
        assignedByName: user?.fullName || user?.name || '',
        assignedAt: serverTimestamp(),
      };
      const docId = row.manualAssignment?.id || orienteeManualDocId(currentSelected.date, row.key);
      const assignmentRef = doc(db, 'orienteeManualAssignments', docId);
      await setDoc(assignmentRef, assignment, { merge: true });
      const persistedAssignmentSnap = await getDoc(assignmentRef);
      if (!persistedAssignmentSnap.exists()) {
        throw Object.assign(new Error('Trainer assignment read-back failed.'), { code: 'trainer-assignment/readback-missing' });
      }
      const persistedAssignment = {
        id: persistedAssignmentSnap.id,
        ...(persistedAssignmentSnap.data() as any),
      } as OrienteeManualAssignment;
      setManualAssignments((prev) => {
        const without = prev.filter((item) => item.orienteeKey !== row.key && item.id !== docId);
        return [...without, persistedAssignment];
      });
      setMatchRefreshKey((value) => value + 1);
      setPendingOrienteeAssignment(null);
      setAssignOrientee(null);
      setTrainerSearch('');
    } catch (error) {
      console.log('Orientee manual assignment save error:', error);
      const errorRecord = error && typeof error === 'object' ? (error as { code?: unknown; name?: unknown }) : null;
      const rawCode = String(errorRecord?.code || '').trim();
      const rawName = String(errorRecord?.name || '').trim();
      const diagnosticCode = (rawCode || rawName || 'unknown').slice(0, 80);
      const customerMessage = diagnosticCode === 'view-as/read-only'
        ? 'View As is read-only. Exit preview mode before assigning a trainer.'
        : diagnosticCode === 'executive-showcase/production-blocked'
          ? 'Trainer assignment is unavailable while Executive Showcase is active.'
          : 'Could not assign trainer to this trainee.';
      Alert.alert(
        'Assignment failed',
        `${customerMessage}\n\nDiagnostic code: ${diagnosticCode}`,
      );
    } finally {
      setSavingOrienteeAssignment(false);
    }
  }

  function confirmOrienteeManualAssignment(row: OrienteeDetailRow, trainer: OnDutyStaffMember) {
    if (savingOrienteeAssignment) return;
    const isCurrent = (trainer as TrainerCandidate).__currentTrainer;
    if (isCurrent) {
      return;
    }
    setPendingOrienteeAssignment({ row, trainer });
  }

  function showMemberActions(member: OnDutyStaffMember) {
    if (!canUseStaffActions) return;
    setActionMember(member);
  }

  function closeActiveCoverageOverlay() {
    if (quickCodeChangeMember) {
      if (savingQuickCodeChange) return true;
      setQuickCodeChangeMember(null);
      setQuickCodeChangeTarget(null);
      setQuickCodeChangeReason('');
      return true;
    }
    if (pendingOrienteeAssignment) {
      if (savingOrienteeAssignment) return true;
      setPendingOrienteeAssignment(null);
      return true;
    }
    if (assignOrientee) {
      if (savingOrienteeAssignment) return true;
      setAssignOrientee(null);
      setTrainerSearch('');
      return true;
    }
    if (actionMember) {
      setActionMember(null);
      return true;
    }
    return false;
  }

  function handleCoverageRequestClose() {
    if (closeActiveCoverageOverlay()) return;
    onClose();
  }

  function navigateAfterCoverageModalDismiss(screen: string, params: any) {
    if (Platform.OS === 'ios') {
      pendingNavigationRef.current = { screen, params };
      onClose();
      return;
    }
    onClose();
    navigation?.navigate?.(screen, params);
  }

  function handleCoverageModalDismiss() {
    const pending = pendingNavigationRef.current;
    if (!pending) return;
    pendingNavigationRef.current = null;
    navigation?.navigate?.(pending.screen, pending.params);
  }

  function openEventShortcut(member: OnDutyStaffMember) {
    if (!currentSelected) return;
    const targetShift = getTileDefaultShift(currentSelected) === 'night' ? 'night' : 'day';
    const targetArea = dashboardEventAreaKey(currentSelected.area, member);
    const shiftCode = String(member.shiftCode || '').trim();
    const employeeId = String(member.employeeId || member.employeeIdNormalized || '').trim();
    const employeeName = String(member.employeeName || employeeId || 'Staff').trim();
    setActionMember(null);
    const allowedEmployeeIds = rawStaff
      .map((item) => String(item.employeeIdNormalized || item.employeeId || '').trim())
      .filter(Boolean);
    navigateAfterCoverageModalDismiss(actingSupervisorAccess ? 'Events' : 'EventsTab', {
      user,
      actingSupervisor: !!actingSupervisorAccess,
      actingAllowedEmployeeIds: actingSupervisorAccess ? allowedEmployeeIds : undefined,
      eventPrefill: {
        source: 'dashboard',
        employeeId,
        employeeName,
        date: currentSelected.date,
        shift: targetShift,
        area: targetArea,
        code: shiftCode,
        scheduleAssignment: String(member.shiftLabel || member.categoryLabel || member.areaLabel || shiftCode || '').trim(),
      },
    });
  }

  function openQuickCodeChange(member: OnDutyStaffMember) {
    if (!currentSelected || !canQuickCodeChange) return;
    const originalCode = normalizeAssignableShiftCode(member.shiftCode);
    const originalArea = dashboardEventAreaKey(currentSelected.area, member);
    const targets = currentSelected.coverageDay
      ? selectAvailableShiftCodeTargets({
          days: [currentSelected.coverageDay],
          shift: getTileDefaultShift(currentSelected),
          excludedEmployeeId: member.employeeIdNormalized || member.employeeId || '',
          includeSupervisor: true,
        })
      : [];
    const preferred = targets.find((item) => item.code !== originalCode || item.area !== originalArea) || targets[0] || null;
    setActionMember(null);
    setQuickCodeChangeMember(member);
    setQuickCodeChangeTarget(preferred);
    setQuickCodeChangeReason('');
    setQuickCodeChangeConflict(null);
  }

  async function saveQuickCodeChange() {
    if (!currentSelected || !quickCodeChangeMember || !quickCodeChangeTarget || savingQuickCodeChange) return;
    const employeeId = String(quickCodeChangeMember.employeeId || quickCodeChangeMember.employeeIdNormalized || '').trim();
    const employeeName = String(quickCodeChangeMember.employeeName || employeeId || 'Staff').trim();
    const originalShiftCode = normalizeAssignableShiftCode(quickCodeChangeMember.shiftCode);
    const newShiftCode = normalizeAssignableShiftCode(quickCodeChangeTarget.code);
    const originalArea = dashboardEventAreaKey(currentSelected.area, quickCodeChangeMember);
    const reason = quickCodeChangeReason.trim();
    const targetShift = getTileDefaultShift(currentSelected) === 'night' ? 'night' : 'day';

    setQuickCodeChangeConflict(null);
    if (!employeeId && !employeeName) {
      Alert.alert('Missing employee', 'Could not identify this staff member.');
      return;
    }
    if (!newShiftCode) {
      Alert.alert('Missing code', 'Select the new shift code.');
      return;
    }
    if (originalShiftCode === newShiftCode && originalArea === quickCodeChangeTarget.area) {
      Alert.alert('No change selected', 'Pick a different code or area before saving.');
      return;
    }
    if (isDemoUser(user)) {
      Alert.alert('Demo mode', 'Demo data is read-only.');
      return;
    }

    const initialWorkflow = initialEventWorkflowState('code_change');
    try {
      setSavingQuickCodeChange(true);
      const freshContext = await loadEventScheduleContext({ employeeId, dates: [currentSelected.date] });
      const freshAssignment = selectCodeChangeEligibilityAssignments(freshContext, [currentSelected.date])[0];
      if (!freshAssignment?.isWorking) {
        Alert.alert('Code Change unavailable', 'Code Change is only available while the employee is scheduled to work.');
        return;
      }
      const freshTargets = selectAvailableShiftCodeTargets({
        days: freshContext.days,
        shift: targetShift,
        excludedEmployeeId: employeeId,
        includeSupervisor: true,
      });
      const targetStillAvailable = freshTargets.some((target) =>
        target.area === quickCodeChangeTarget.area && target.code === newShiftCode);
      if (!targetStillAvailable) {
        Alert.alert('Code no longer available', 'This code is no longer available. Choose another available code.');
        return;
      }
      const mutation = await createOperationalShiftEvent({
        employeeId,
        employeeIdNormalized: normalizeAdjustmentEmployeeId(employeeId),
        employeeName,
        lineManagerId: String((quickCodeChangeMember as any).lineManagerId || '').trim(),
        lineManagerName: String((quickCodeChangeMember as any).lineManagerName || '').trim(),
        eventType: 'code_change',
        eventTypeLabel: 'Code Change',
        status: initialWorkflow.status,
        startDate: currentSelected.date,
        endDate: currentSelected.date,
        affectedDates: [currentSelected.date],
        durationDays: 1,
        shift: targetShift,
        area: quickCodeChangeTarget.area,
        originalArea,
        originalShiftCode,
        newShiftCode,
        code: '',
        hours: 0,
        reason,
        notes: '',
        affectsCoverage: true,
        requiresOperationApproval: initialWorkflow.requiresOperationApproval,
        requiresHrEntry: false,
        hrEntryStatus: 'not_required',
        closurePath: 'operation_closure',
        source: 'dashboard_quick_code_change',
        scheduleImpactStatus: 'active',
        followUpStatus: 'not_started',
        scheduleAssignment: String(quickCodeChangeMember.shiftLabel || quickCodeChangeMember.categoryLabel || quickCodeChangeMember.areaLabel || originalShiftCode || '').trim(),
      });
      onOperationalEventCommitted?.(mutation.eventId, mutation.event);
      setQuickCodeChangeMember(null);
      setQuickCodeChangeTarget(null);
      setQuickCodeChangeReason('');
      setQuickCodeChangeConflict(null);
      Alert.alert('Applied', 'Code change was saved and applied without an approval step.');
    } catch (error) {
      console.log('Quick code change save error:', error);
      if (error instanceof ShiftEventOperationalMutationError) {
        setQuickCodeChangeConflict(error);
      } else {
        Alert.alert('Save failed', 'Could not save this code change.');
      }
    } finally {
      setSavingQuickCodeChange(false);
    }
  }

  function openSelectedLoadStatsEditor() {
    if (!selectedLoadStatsSelection) return;
    const shiftLabel = selectedLoadStatsSelection.shift === 'CLINIC'
      ? 'Clinic Period'
      : selectedLoadStatsSelection.shift === 'NIGHT' ? 'Night Shift' : 'Day Shift';
    const params = createLoadStatsNavigationParams(
      selectedLoadStatsSelection,
      `${selectedLoadStatsSelection.group.toUpperCase()} ${shiftLabel}`,
    );
    navigateAfterCoverageModalDismiss('LoadStats', {
      user,
      ...params,
      actingSupervisor: !!actingSupervisorAccess,
    });
  }

  const effectiveLoadStats = selectedLoadStatsSelection ? exactLoadStats : currentSelected?.loadStats;
  const cachedLoadStatsStatus = (currentSelected as any)?.loadStatsStatus as LoadStatsReadStatus | undefined;
  const effectiveLoadStatsStatus: LoadStatsReadStatus = selectedLoadStatsSelection
    ? exactLoadStatsStatus
    : cachedLoadStatsStatus || (currentSelected?.loadStats ? 'submitted' : 'not_submitted');
  const loadStatsAreas = effectiveLoadStats?.areas || {};
  const loadStatsRows = Object.keys(loadStatsAreas).map((area) => ({ area, ...loadStatsAreas[area] }));
  const loadStatsClosedCount = loadStatsRows.filter((row: any) => row.operationalStatus === 'closed').length;
  const loadStatsNoPatientsCount = loadStatsRows.filter((row: any) => row.operationalStatus === 'no_patients').length;
  const loadMinimum = Math.max(0, safeNumber(currentSelected?.minimumCoverage));
  const loadNeedByHours = currentSelected?.needByHours == null ? null : Math.max(0, safeNumber(currentSelected?.needByHours));
  const loadFinalNeed = Math.max(loadMinimum, loadNeedByHours ?? 0);
  const loadCurrent = Math.max(0, safeNumber(currentSelected?.value));
  const loadGap = loadCurrent - loadFinalNeed;
  const clinicRow = clinicRowKey ? loadStatsAreas?.[clinicRowKey] : null;
  const isEducationTile = selectedArea === 'educator9d' || selectedArea === 'education';
  const secondaryTabLabel = isEducationTile ? 'Trainer Matches' : 'Load Stats';
  const secondaryTabAccessibilityLabel = isEducationTile ? 'Trainer matches' : 'Load stats';

  return (
    <Modal
      visible={!!selected}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent={Platform.OS === 'android'}
      navigationBarTranslucent={Platform.OS === 'android'}
      onRequestClose={handleCoverageRequestClose}
      onDismiss={handleCoverageModalDismiss}
    >
      <SafeAreaView
        style={[
          s.staffGridScreen,
          Platform.OS === 'ios' && {
            paddingTop: Math.max(modalInsets.top, 20),
            paddingBottom: Math.max(modalInsets.bottom, 0),
          },
        ]}
        edges={Platform.OS === 'ios' ? [] : ['top', 'bottom']}
        accessibilityViewIsModal
      >
        <KeyboardAvoidingView style={s.staffGridKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.staffGridHeader}>
          <View style={s.staffGridTitleColumn}>
            <Text style={s.sheetTitle} numberOfLines={2}>{currentSelected?.title || 'Coverage staff'}</Text>
            <Text style={s.sheetSub}>
              {currentSelected ? `${formatShortDate(currentSelected.date)} · ${formatSelectedShift(currentSelected.shift)} · ${currentSelected.value} counted` : ''}
            </Text>
          </View>
          <TouchableOpacity
            style={s.sheetClose}
            onPress={onClose}
            activeOpacity={0.85}
            hitSlop={HIT_SLOP_10}
            accessibilityRole="button"
            accessibilityLabel="Close coverage workspace"
          >
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={s.modalTabs}>
          <TouchableOpacity
            style={[s.modalTab, tab === 'staff' && s.modalTabActive]}
            onPress={() => setTab('staff')}
            activeOpacity={0.88}
            hitSlop={HIT_SLOP_8}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'staff' }}
            accessibilityLabel="Staff list"
          >
            <Text style={[s.modalTabText, tab === 'staff' && s.modalTabTextActive]}>Staff List</Text>
          </TouchableOpacity>
          {supportsLoadStats && (
            <TouchableOpacity
              style={[s.modalTab, tab === 'load' && s.modalTabActive]}
              onPress={() => setTab('load')}
              activeOpacity={0.88}
              hitSlop={HIT_SLOP_8}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === 'load' }}
              accessibilityLabel={secondaryTabAccessibilityLabel}
            >
              <Text style={[s.modalTabText, tab === 'load' && s.modalTabTextActive]}>{secondaryTabLabel}</Text>
            </TouchableOpacity>
          )}
        </View>

        {tab === 'staff' ? (
          <>
            <View style={s.staffSearchBox}>
              <Ionicons name="search" size={18} color={colors.mutedText} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search name, ID, area, or code"
                placeholderTextColor={colors.mutedText}
                style={s.staffSearchInput}
                autoCorrect={false}
                autoCapitalize="none"
                clearButtonMode="while-editing"
              />
              {!!search.trim() && (
                <TouchableOpacity onPress={() => setSearch('')} activeOpacity={0.85} hitSlop={HIT_SLOP_10}>
                  <Ionicons name="close-circle" size={18} color={colors.mutedText} />
                </TouchableOpacity>
              )}
            </View>

            <View style={s.sheetSummaryRow}>
              <View style={s.sheetSummaryPill}>
                <Text style={s.sheetSummaryLabel}>Schedule</Text>
                <Text style={s.sheetSummaryValue}>{currentSelected?.rosterCount ?? currentSelected?.value ?? 0}</Text>
              </View>
              <View style={s.sheetSummaryPill}>
                <Text style={s.sheetSummaryLabel}>Adjustments</Text>
                <Text style={s.sheetSummaryValue}>{formatSigned((currentSelected?.value ?? 0) - (currentSelected?.rosterCount ?? currentSelected?.value ?? 0))}</Text>
              </View>
              <View style={s.sheetSummaryPill}>
                <Text style={s.sheetSummaryLabel}>Final</Text>
                <Text style={s.sheetSummaryValue}>{currentSelected?.value ?? 0}</Text>
              </View>
            </View>

            {canAdjust && (
              <View style={s.addStaffBox}>
                {addOpen ? (
                  <>
                    <Text style={s.addStaffTitle}>Add Staff to {STAFF_ADJUSTMENT_LABELS[selectedAdjustmentArea] || selectedAdjustmentArea.toUpperCase()}</Text>
                    <TextInput
                      value={manualId}
                      onChangeText={setManualId}
                      placeholder="Employee ID"
                      placeholderTextColor={colors.mutedText}
                      style={s.addStaffInput}
                      keyboardType="number-pad"
                    />
                    {!!manualLookupMessage && (
                      <View style={s.lookupRow}>
                        {manualLookupLoading ? <ActivityIndicator color={colors.coral} size="small" /> : null}
                        <Text style={s.lookupText}>{manualLookupMessage}</Text>
                      </View>
                    )}
                    <TextInput value={manualName} onChangeText={setManualName} placeholder="Employee name" placeholderTextColor={colors.mutedText} style={s.addStaffInput} />
                    {requiresManualShiftCode && (
                      <View style={s.codePickerBox}>
                        <Text style={s.codePickerTitle}>Available code</Text>
                        {availableShiftCodes.length ? (
                          <View style={s.codePickerWrap}>
                            {availableShiftCodes.map((code) => {
                              const selectedCode = manualCode === code;
                              return (
                                <TouchableOpacity
                                  key={code}
                                  style={[s.codePill, selectedCode && s.codePillActive]}
                                  onPress={() => setManualCode(code)}
                                  activeOpacity={0.86}
                                  hitSlop={HIT_SLOP_8}
                                >
                                  <Text style={[s.codePillText, selectedCode && s.codePillTextActive]}>{code}</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        ) : (
                          <Text style={s.lookupText}>No available codes in this card. Exclude or transfer someone first.</Text>
                        )}
                      </View>
                    )}
                    <View style={s.addStaffActions}>
                      <TouchableOpacity
                        style={s.smallCancelBtn}
                        onPress={() => {
                          setAddOpen(false);
                          setManualId('');
                          setManualName('');
                          setManualCode('');
                          setManualLookupMessage('');
                        }}
                        activeOpacity={0.88}
                        hitSlop={HIT_SLOP_8}
                      >
                        <Text style={s.smallCancelText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.smallSaveBtn} onPress={addManualStaff} activeOpacity={0.88} hitSlop={HIT_SLOP_8}><Text style={s.smallSaveText}>Add</Text></TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <TouchableOpacity style={s.addStaffButton} onPress={() => setAddOpen(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={s.addStaffButtonText}>Add Staff</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <FlatList
              data={staff}
              key={`coverage-staff-grid-${staffCardColumns}`}
              numColumns={staffCardColumns}
              keyExtractor={(member, index) =>
                `${member.employeeIdNormalized || member.employeeId || member.employeeName || 'staff'}-${member.shiftCode || 'code'}-${index}`
              }
              style={s.staffGridList}
              contentContainerStyle={staff.length ? s.staffGridContent : s.staffGridEmptyContent}
              columnWrapperStyle={staffCardColumns > 1 ? s.staffGridRow : undefined}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              extraData={staff.map((member) => `${member.employeeIdNormalized || member.employeeId || member.employeeName || 'staff'}:${member.isExcluded ? 'excluded' : 'included'}:${member.adjustmentStatus || ''}`).join('|')}
              removeClippedSubviews={false}
              initialNumToRender={40}
              maxToRenderPerBatch={40}
              windowSize={21}
              ListEmptyComponent={
                <View style={s.staffEmptyBox}>
                  <Ionicons name="information-circle-outline" size={26} color={colors.mutedText} />
                  <Text style={s.emptyText}>
                    {rawStaff.length ? 'No staff matched your search.' : 'Names will appear after the next successful schedule sync.'}
                  </Text>
                </View>
              }
              renderItem={({ item: member }) => (
                (() => {
                  const memberOrientees = getMatchedOrienteesForMember(member, selectedArea, staffCardOrientees, currentSelected?.shift, manualAssignments, currentSelected);
                  return (
                    <TouchableOpacity style={[s.staffGridCard, denseStaffGrid && s.staffGridCardDense, denseStaffGrid && denseStaffCardWidth ? { flex: 0, width: denseStaffCardWidth } : null, member.isExcluded && s.staffGridCardExcluded]} onPress={() => showMemberActions(member)} activeOpacity={canUseStaffActions ? 0.82 : 1} disabled={!canUseStaffActions} hitSlop={canUseStaffActions ? HIT_SLOP_8 : undefined}>
                      {denseStaffGrid ? (
                        <>
                          <View style={s.staffDenseTop}>
                            <View style={[s.staffMiniAvatar, s.staffMiniAvatarDense, member.isExcluded && s.staffMiniAvatarExcluded]}>
                              <Text style={[s.staffAvatarText, s.staffAvatarTextDense]}>{initials(member.employeeName)}</Text>
                            </View>
                            <View style={[s.shiftCodeBadgeSmall, s.shiftCodeBadgeDense, member.isExcluded && s.shiftCodeBadgeExcluded]}>
                              <Text style={[s.shiftCodeText, s.shiftCodeTextDense]}>{member.shiftCode}</Text>
                            </View>
                          </View>
                          <Text style={[s.staffGridName, s.staffGridNameDense, member.isExcluded && s.staffGridTextExcluded]} numberOfLines={2}>{member.employeeName}</Text>
                          <Text style={[s.staffGridMeta, s.staffGridMetaDense]} numberOfLines={1}>{member.employeeId || member.employeeIdNormalized || 'No ID'}</Text>
                          <Text style={[s.staffGridArea, s.staffGridAreaDense]} numberOfLines={2}>
                            {['D50', 'N50'].includes(String(member.shiftCode || '').trim().toUpperCase()) ? 'ER · CCTT + BRONCH' : (member.categoryLabel || member.areaLabel || member.area || '').toString().toUpperCase()}
                          </Text>
                          {member.isExcluded && <Text style={[s.excludedBadge, s.excludedBadgeDense]}>Excluded</Text>}
                          {memberOrientees.length ? (
                            <View style={[s.orienteeBadgeBox, s.orienteeBadgeBoxDense]}>
                              <Text style={[s.orienteeBadgeTitle, s.orienteeBadgeTitleDense]}>
                                {memberOrientees.length === 1 ? 'Trainee' : `Trainees ${memberOrientees.length}`}
                              </Text>
                              <Text style={[s.orienteeBadgeNames, s.orienteeBadgeNamesDense]} numberOfLines={2}>
                                {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}
                              </Text>
                            </View>
                          ) : null}
                          {canUseStaffActions && (
                            <View style={[s.staffActionRail, s.staffActionRailDense]}>
                              <Text style={[s.staffActionHint, s.staffActionHintDense]} numberOfLines={1}>{canAdjust ? (member.isExcluded ? 'Tap to include' : 'Tap to adjust') : 'Tap to act'}</Text>
                              <Ionicons name="chevron-forward" size={12} color={colors.mutedText} />
                            </View>
                          )}
                        </>
                      ) : (
                        <>
                          <View style={s.staffIdentityRow}>
                            <View style={[s.staffMiniAvatar, member.isExcluded && s.staffMiniAvatarExcluded]}>
                              <Text style={s.staffAvatarText}>{initials(member.employeeName)}</Text>
                            </View>
                            <View style={s.staffIdentityCopy}>
                              <Text style={[s.staffGridName, member.isExcluded && s.staffGridTextExcluded]} numberOfLines={2}>{member.employeeName}</Text>
                              <Text style={s.staffGridMeta} numberOfLines={1}>{member.employeeId || member.employeeIdNormalized || 'No ID'}</Text>
                            </View>
                            <View style={[s.shiftCodeBadgeSmall, member.isExcluded && s.shiftCodeBadgeExcluded]}>
                              <Text style={s.shiftCodeText}>{member.shiftCode}</Text>
                            </View>
                          </View>
                          <View style={s.staffMetaRail}>
                            <Text style={s.staffGridArea} numberOfLines={1}>
                              {['D50', 'N50'].includes(String(member.shiftCode || '').trim().toUpperCase()) ? 'ER · CCTT + BRONCH' : (member.categoryLabel || member.areaLabel || member.area || '').toString().toUpperCase()}
                            </Text>
                            {member.isExcluded && <Text style={s.excludedBadge}>Excluded</Text>}
                          </View>
                          {memberOrientees.length ? (
                            <View style={s.orienteeBadgeBox}>
                              <Text style={s.orienteeBadgeTitle}>
                                {memberOrientees.length === 1 ? 'Trainee' : `Trainees (${memberOrientees.length})`}
                              </Text>
                              <Text style={s.orienteeBadgeNames} numberOfLines={2}>
                                {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}
                              </Text>
                            </View>
                          ) : null}
                          {canUseStaffActions && (
                            <View style={s.staffActionRail}>
                              <Text style={s.staffActionHint}>{canAdjust ? (member.isExcluded ? 'Tap to include' : 'Tap to adjust') : 'Tap to add event'}</Text>
                              <Ionicons name="chevron-forward" size={13} color={colors.mutedText} />
                            </View>
                          )}
                        </>
                      )}
                    </TouchableOpacity>
                  );
                })()
              )}
            />
          </>
        ) : (
          <ScrollView style={s.loadStatsList} contentContainerStyle={s.loadStatsContent} showsVerticalScrollIndicator={false}>
            <View style={s.loadStatsHeaderBox}>
              <View style={s.loadStatsHeaderRow}>
                <View style={s.loadStatsHeaderText}>
                  <Text style={s.loadStatsHeaderTitle}>
                    {isEducationTile ? 'Trainer Matches' : `Load Stats | ${String(currentSelected?.area || '').toUpperCase()}`}
                  </Text>
                  <Text style={s.loadStatsHeaderSub}>
                    {isEducationTile
                      ? `${currentSelected?.title || 'Education'} · ${formatShortDate(currentSelected?.date || '')} · ${formatSelectedShift(currentSelected?.shift)}`
                      : formatLoadUpdated(effectiveLoadStats, effectiveLoadStatsStatus)}
                  </Text>
                  {(loadStatsClosedCount > 0 || loadStatsNoPatientsCount > 0) && (
                    <View style={s.loadStatsStateSummaryRow}>
                      {loadStatsNoPatientsCount > 0 && (
                        <View style={[s.loadStatsStateSummaryPill, s.loadStatsStateSummaryNoPatients]}>
                          <Ionicons name="bed-outline" size={12} color={colors.sage} />
                          <Text style={[s.loadStatsStateSummaryText, { color: colors.sage }]}>{loadStatsNoPatientsCount} no patients</Text>
                        </View>
                      )}
                      {loadStatsClosedCount > 0 && (
                        <View style={[s.loadStatsStateSummaryPill, s.loadStatsStateSummaryClosed]}>
                          <Ionicons name="lock-closed-outline" size={12} color={colors.purple} />
                          <Text style={[s.loadStatsStateSummaryText, { color: colors.purple }]}>{loadStatsClosedCount} closed</Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>
                {!!selectedLoadStatsSelection && (
                  <TouchableOpacity style={s.openLoadStatsButton} onPress={openSelectedLoadStatsEditor} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
                    <Ionicons name="open-outline" size={16} color={colors.navy} />
                    <Text style={s.openLoadStatsText}>{isEducationTile ? 'Load Stats' : 'Open Editor'}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            {isEducationTile ? (
              <>
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Current 9D</Text>
                    <Text style={s.sheetSummaryValue}>{loadCurrent.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Orientees</Text>
                    <Text style={s.sheetSummaryValue}>{orienteeDetailRows.length.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Matched</Text>
                    <Text style={s.sheetSummaryValue}>{matchedOrientees.toFixed(0)}</Text>
                  </View>
                </View>
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Unmatched</Text>
                    <Text style={s.sheetSummaryValue}>{unmatchedOrientees.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Unassigned</Text>
                    <Text style={s.sheetSummaryValue}>{unassignedOrientees.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Total</Text>
                    <Text style={s.sheetSummaryValue}>{orienteeDetailRows.length.toFixed(0)}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[s.recheckMatchesButton, refreshingMatches && s.recheckMatchesButtonDisabled]}
                  onPress={refreshOrienteeMatchesWithFeedback}
                  disabled={refreshingMatches}
                  activeOpacity={0.86}
                  hitSlop={HIT_SLOP_8}
                >
                  {refreshingMatches ? (
                    <ActivityIndicator size="small" color={colors.navy} />
                  ) : (
                    <Ionicons name="refresh-outline" size={17} color={colors.navy} />
                  )}
                  <Text style={s.recheckMatchesText}>{refreshingMatches ? 'Refreshing Matches...' : 'Refresh Matches'}</Text>
                </TouchableOpacity>
                {matchesRefreshMessage ? <Text style={s.recheckMatchesStatus}>{matchesRefreshMessage}</Text> : null}
                {orienteeDetailRows.length ? (
                  <View style={s.loadStatsGrid}>
                    {orienteeDetailRows.map((row, index) => {
                      const canOpenTrainerPicker = canManageOrientees && ['matched', 'manual', 'unmatched', 'unassigned'].includes(row.status);
                      const isChangeTrainer = row.status === 'matched' || row.status === 'manual';
                      const isMatchedTrainer = row.status === 'matched' || row.status === 'manual';
                      const isMissingTrainer = row.status === 'unmatched' || row.status === 'unassigned';
                      return (
                        <View
                          key={row.key}
                          style={[
                            s.loadStatsRow,
                            isEducationTile && s.educationMatchRow,
                            isEducationTile && (trainerMatchColumns === 3 ? s.educationMatchRowThree : s.educationMatchRowTwo),
                            compactModal && !isEducationTile && s.compactLoadStatsRow,
                            isMatchedTrainer && s.matchedOrienteeRow,
                            isMissingTrainer && s.assignableOrienteeRow,
                          ]}
                        >
                          <View style={[s.orienteeDetailTop, isEducationTile && s.educationOrienteeDetailTop]}>
                            <Text style={[s.loadAreaName, isEducationTile && s.educationMatchName]} numberOfLines={2}>{index + 1}. {row.orienteeName} - {row.orienteeCode}</Text>
                            <Text style={[s.orienteeStatusPill, isEducationTile && s.educationStatusPill, row.status === 'matched' || row.status === 'manual' ? s.orienteeStatusMatched : row.status === 'unmatched' ? s.orienteeStatusUnmatched : s.orienteeStatusUnassigned]}>{row.status === 'manual' ? 'ASSIGNED' : row.status === 'matched' ? 'MATCHED' : row.status === 'unmatched' ? 'NEEDS TRAINER' : 'UNASSIGNED'}</Text>
                          </View>
                          <Text style={[s.loadAreaMetric, isEducationTile && s.educationMatchMetric]}>Trainer: {row.trainerName}{row.trainerCode ? ` (${row.trainerCode})` : ''}</Text>
                          <Text style={[s.loadAreaMetric, isEducationTile && s.educationMatchMetric]}>Target: {row.targetAreaLabel} {row.targetShiftLabel}</Text>
                          {canOpenTrainerPicker ? (
                            <TouchableOpacity
                              style={[s.trainerActionButton, isEducationTile && s.educationTrainerActionButton, isChangeTrainer && s.trainerActionButtonChange]}
                              onPress={() => {
                                setTrainerSearch('');
                                setAssignOrientee(row);
                              }}
                              activeOpacity={0.86}
                              hitSlop={HIT_SLOP_8}
                            >
                              <Text style={[s.trainerActionText, isChangeTrainer && s.trainerActionTextChange]}>
                                {isChangeTrainer ? 'Change Trainer' : 'Select Trainer'}
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={s.staffEmptyBox}>
                    <Ionicons name="school-outline" size={26} color={colors.mutedText} />
                    <Text style={s.emptyText}>No orientees are linked to this date.</Text>
                  </View>
                )}
              </>
            ) : clinicRowKey ? (
              <>
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Current Counted</Text>
                    <Text style={s.sheetSummaryValue}>{loadCurrent.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Ideal Count</Text>
                    <Text style={s.sheetSummaryValue}>{Math.max(0, safeNumber(currentSelected?.ideal)).toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>{clinicNeedLabel(clinicRowKey)}</Text>
                    <Text style={s.sheetSummaryValue}>{safeNumber(clinicRow?.patientCount).toFixed(0)}</Text>
                  </View>
                </View>
                <View style={s.clinicStatusSummaryRail}>
                  <View style={s.clinicStatusSummaryIcon}>
                    <Ionicons
                      name={loadCurrent >= Math.max(0, safeNumber(currentSelected?.ideal)) ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                      size={17}
                      color={loadCurrent >= Math.max(0, safeNumber(currentSelected?.ideal)) ? colors.sage : colors.coral}
                    />
                  </View>
                  <View style={s.clinicStatusSummaryCopy}>
                    <Text style={s.clinicStatusSummaryLabel}>Coverage status</Text>
                    <Text style={[s.clinicStatusSummaryValue, { color: loadCurrent >= Math.max(0, safeNumber(currentSelected?.ideal)) ? colors.sage : colors.coral }]}>
                      {loadCurrent >= Math.max(0, safeNumber(currentSelected?.ideal)) ? 'On target' : `Short ${Math.max(0, Math.round(Math.max(0, safeNumber(currentSelected?.ideal)) - loadCurrent))}`}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <>
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Total Hours</Text>
                    <Text style={s.sheetSummaryValue}>{safeNumber(effectiveLoadStats?.totalHours).toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Need by Hours</Text>
                    <Text style={s.sheetSummaryValue}>{loadNeedByHours == null ? '-' : loadNeedByHours.toFixed(2)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Min Coverage</Text>
                    <Text style={s.sheetSummaryValue}>{loadMinimum.toFixed(0)}</Text>
                  </View>
                </View>
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Current Counted</Text>
                    <Text style={s.sheetSummaryValue}>{loadCurrent.toFixed(0)}</Text>
                  </View>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Gap / Status</Text>
                    <Text style={[s.sheetSummaryValue, { color: loadGap < 0 ? colors.coral : colors.sage }]}>
                      {loadGap < 0 ? `-${Math.abs(loadGap).toFixed(0)}` : 'On target'}
                    </Text>
                  </View>
                </View>
              </>
            )}
            {!isEducationTile && (loadStatsRows.length ? (
              <View style={s.loadStatsGrid}>
                {loadStatsRows.map((row: any) => {
                  const state = String(row.operationalStatus || '');
                  const stateLabel = loadStatsOperationalStateLabel(state, row.hours);
                  return (
                    <View key={row.area} style={[s.loadStatsRow, clinicRowKey && s.clinicLoadStatsRow, compactModal && !clinicRowKey && s.compactLoadStatsRow, state === 'no_patients' && s.loadStatsRowNoPatients, state === 'closed' && s.loadStatsRowClosed]}>
                      <View style={s.loadAreaHeader}>
                        <Text style={s.loadAreaName}>{row.area}</Text>
                        {!clinicRowKey && stateLabel && (
                          <Text style={[s.loadAreaStatePill, state === 'no_patients' && s.loadAreaStateNoPatients, state === 'closed' && s.loadAreaStateClosed]}>
                            {stateLabel}
                          </Text>
                        )}
                      </View>
                      {clinicRowKey ? (
                        <Text style={s.loadAreaMetric}>{clinicNeedLabel(row.area)}: {safeNumber(row.patientCount).toFixed(0)}</Text>
                      ) : state === 'no_patients' ? (
                        <Text style={s.loadAreaMetric}>No active patient load · 0 hours</Text>
                      ) : state === 'closed' ? (
                        <Text style={s.loadAreaMetric}>Area closed for this shift · 0 hours</Text>
                      ) : (
                        <>
                          <Text style={s.loadAreaMetric}>Hours: {safeNumber(row.hours).toFixed(2)}</Text>
                          <Text style={s.loadAreaMetric}>Need by hours: {safeNumber(row.requiredStaff).toFixed(2)} staff</Text>
                        </>
                      )}
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={s.staffEmptyBox}>
                <Ionicons name="stats-chart-outline" size={26} color={colors.mutedText} />
                <Text style={s.emptyText}>{loadStatsEmptyMessage(effectiveLoadStatsStatus)}</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {!!assignOrientee && (
          <View style={[StyleSheet.absoluteFillObject, s.inlineActionOverlay]} accessibilityViewIsModal>
            <View style={s.actionOverlay}>
              <SafeAreaView style={s.actionOverlaySafe} edges={['top', 'bottom']}>
                <View style={s.actionSheet}>
                  <TouchableOpacity
                    style={s.actionSheetClose}
                    onPress={() => {
                      if (savingOrienteeAssignment) return;
                      setPendingOrienteeAssignment(null);
                      setAssignOrientee(null);
                      setTrainerSearch('');
                    }}
                    disabled={savingOrienteeAssignment}
                    activeOpacity={0.85}
                    hitSlop={HIT_SLOP_10}
                  >
                    <Ionicons name="close" size={22} color={colors.text} />
                  </TouchableOpacity>
                  <View style={s.actionIconBox}>
                    <Ionicons name="person-add-outline" size={30} color={colors.coral} />
                  </View>
                  <Text style={s.actionTitle}>{assignOrientee.status === 'matched' || assignOrientee.status === 'manual' ? 'Change Trainer' : 'Assign Trainer'}</Text>
                  <View style={s.orienteePickerHeader}>
                    <Text style={s.orienteePickerLabel}>Trainee</Text>
                    <Text style={s.orienteePickerName}>{assignOrientee.orienteeName}</Text>
                    <Text style={s.orienteePickerMeta}>{assignOrientee.orienteeCode} · {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>
                  </View>
                  {pendingOrienteeAssignment ? (
                    <View style={s.trainerConfirmBox}>
                      <Text style={s.trainerConfirmTitle}>
                        {pendingOrienteeAssignment.row.status === 'matched' || pendingOrienteeAssignment.row.status === 'manual'
                          ? 'Confirm Trainer Change'
                          : 'Confirm Trainer Assignment'}
                      </Text>
                      <View style={s.trainerConfirmLine}>
                        <Text style={s.trainerConfirmLabel}>Trainee</Text>
                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.row.orienteeName || 'Trainee'} ({pendingOrienteeAssignment.row.orienteeCode || '-'})</Text>
                      </View>
                      <View style={s.trainerConfirmLine}>
                        <Text style={s.trainerConfirmLabel}>Trainer</Text>
                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.trainer.employeeName || 'Trainer'} ({pendingOrienteeAssignment.trainer.shiftCode || '-'})</Text>
                      </View>
                      <Text style={s.trainerConfirmMeta}>
                        {formatShortDate(currentSelected?.date || '')} | {pendingOrienteeAssignment.row.targetAreaLabel} {pendingOrienteeAssignment.row.targetShiftLabel}
                      </Text>
                      <View style={s.trainerConfirmActions}>
                        <TouchableOpacity
                          style={[s.trainerConfirmButton, s.trainerConfirmCancel, savingOrienteeAssignment && s.actionButtonDisabled]}
                          onPress={() => { if (!savingOrienteeAssignment) setPendingOrienteeAssignment(null); }}
                          activeOpacity={savingOrienteeAssignment ? 1 : 0.88}
                          disabled={savingOrienteeAssignment}
                          hitSlop={HIT_SLOP_8}
                        >
                          <Text style={s.actionButtonCancelText}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[s.trainerConfirmButton, s.trainerConfirmPrimary, savingOrienteeAssignment && s.actionButtonDisabled]}
                          onPress={() => { void saveOrienteeManualAssignment(pendingOrienteeAssignment.row, pendingOrienteeAssignment.trainer); }}
                          activeOpacity={savingOrienteeAssignment ? 1 : 0.88}
                          disabled={savingOrienteeAssignment}
                          hitSlop={HIT_SLOP_8}
                        >
                          {savingOrienteeAssignment ? (
                            <ActivityIndicator color="#FFFFFF" />
                          ) : (
                            <Text style={s.actionButtonPrimaryText}>{pendingOrienteeAssignment.row.status === 'matched' || pendingOrienteeAssignment.row.status === 'manual' ? 'Confirm Change' : 'Confirm Assignment'}</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <>
                      <View style={[s.staffSearchBox, s.trainerSearchBox]}>
                        <Ionicons name="search" size={18} color={colors.mutedText} />
                        <TextInput
                          value={trainerSearch}
                          onChangeText={setTrainerSearch}
                          placeholder="Search trainers or area"
                          placeholderTextColor={colors.mutedText}
                          style={s.staffSearchInput}
                          autoCorrect={false}
                          autoCapitalize="none"
                          clearButtonMode="while-editing"
                        />
                        {!!trainerSearch.trim() && (
                          <TouchableOpacity onPress={() => setTrainerSearch('')} activeOpacity={0.85} hitSlop={HIT_SLOP_10}>
                            <Ionicons name="close-circle" size={18} color={colors.mutedText} />
                          </TouchableOpacity>
                        )}
                      </View>
                      <ScrollView style={{ maxHeight: 390 }} contentContainerStyle={s.trainerCandidateList} showsVerticalScrollIndicator={false}>
                        {filteredTrainersForAssignOrientee.length ? filteredTrainersForAssignOrientee.map((trainer) => {
                          const trainerCandidate = trainer as TrainerCandidate;
                          const trainerDisabled = !!trainerCandidate.__currentTrainer || savingOrienteeAssignment;
                          return (
                            <TouchableOpacity
                              key={staffKey(trainer)}
                              style={[s.trainerCandidateRow, trainerDisabled && s.actionButtonDisabled]}
                              onPress={() => confirmOrienteeManualAssignment(assignOrientee, trainer)}
                              activeOpacity={trainerDisabled ? 1 : 0.88}
                              disabled={trainerDisabled}
                              hitSlop={HIT_SLOP_8}
                              accessibilityRole="button"
                              accessibilityState={{ disabled: trainerDisabled }}
                              accessibilityLabel={`${trainer.employeeName || 'Trainer'}, ${formatAreaLabel(trainer.area || trainer.category)}, ${trainer.shiftCode || ''}`}
                            >
                              <View style={s.trainerCandidateAvatar}>
                                <Text style={s.trainerCandidateAvatarText}>{initials(trainer.employeeName)}</Text>
                              </View>
                              <View style={s.trainerCandidateCopy}>
                                <Text style={s.trainerCandidateName} numberOfLines={2}>{trainer.employeeName}</Text>
                                <Text style={s.trainerCandidateMeta} numberOfLines={2}>{formatAreaLabel(trainer.area || trainer.category)} · {trainer.shiftCode} · {formatOrienteeShiftLabel(trainer.shift)}</Text>
                                <View style={s.trainerBadgeRow}>
                                  {trainerCandidate.__currentTrainer ? (
                                    <Text style={[s.trainerBadge, s.trainerBadgeCurrent]}>Current</Text>
                                  ) : null}
                                  {trainerCandidate.__suggestedTrainer ? (
                                    <Text style={[s.trainerBadge, s.trainerBadgeSuggested]}>Suggested</Text>
                                  ) : (
                                    <Text style={[s.trainerBadge, s.trainerBadgeAvailable]}>Available</Text>
                                  )}
                                </View>
                              </View>
                              {savingOrienteeAssignment ? (
                                <ActivityIndicator color={colors.navy} />
                              ) : (
                                <View style={s.trainerCandidateArrow}>
                                  <Ionicons name={trainerCandidate.__currentTrainer ? 'checkmark' : 'chevron-forward'} size={17} color={trainerCandidate.__currentTrainer ? colors.sage : colors.navy} />
                                </View>
                              )}
                            </TouchableOpacity>
                          );
                        }) : (
                          <View style={s.staffEmptyBox}>
                            <Ionicons name="information-circle-outline" size={24} color={colors.mutedText} />
                            <Text style={s.emptyText}>No trainers found</Text>
                          </View>
                        )}
                        <TouchableOpacity style={[s.trainerPickerCancel, savingOrienteeAssignment && s.actionButtonDisabled]} onPress={() => { if (savingOrienteeAssignment) return; setPendingOrienteeAssignment(null); setAssignOrientee(null); setTrainerSearch(''); }} activeOpacity={savingOrienteeAssignment ? 1 : 0.88} disabled={savingOrienteeAssignment} hitSlop={HIT_SLOP_8}>
                          <Text style={s.actionButtonCancelText}>Cancel</Text>
                        </TouchableOpacity>
                      </ScrollView>
                    </>
                  )}
                </View>
              </SafeAreaView>
            </View>
          </View>
        )}

        {!!actionMember && (
          <View style={[StyleSheet.absoluteFillObject, s.inlineActionOverlay]} accessibilityViewIsModal>
            <View style={s.actionOverlay}>
              <SafeAreaView style={s.actionOverlaySafe} edges={['top', 'bottom']}>
                <View style={s.actionSheet}>
                  <TouchableOpacity
                    style={s.actionSheetClose}
                    onPress={() => setActionMember(null)}
                    activeOpacity={0.85}
                    hitSlop={HIT_SLOP_10}
                  >
                    <Ionicons name="close" size={22} color={colors.text} />
                  </TouchableOpacity>
                  <View style={s.actionIconBox}>
                    <Ionicons name={canAdjust && actionMember?.isExcluded ? 'refresh-outline' : 'calendar-number-outline'} size={30} color={colors.coral} />
                  </View>
                  <Text style={s.actionTitle}>{actionMember?.employeeName || 'Staff'}</Text>
                  <Text style={s.actionSub}>{canAdjust ? 'Temporary adjustment for this shift only.' : 'Create a schedule event for this staff member.'}</Text>
                  <View style={s.actionGrid}>
                    {canQuickCodeChange && (
                      <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonPrimary]} onPress={() => actionMember && openQuickCodeChange(actionMember)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Text style={s.actionButtonPrimaryText}>Quick Code Change</Text>
                      </TouchableOpacity>
                    )}
                    {canAddEventFromDashboard && (
                      <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonPrimary]} onPress={() => actionMember && openEventShortcut(actionMember)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Text style={s.actionButtonPrimaryText}>Add Event</Text>
                      </TouchableOpacity>
                    )}
                    {canAdjust && actionMember?.isExcluded ? (
                      <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonPrimary]} onPress={() => actionMember && includeMember(actionMember)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Text style={s.actionButtonPrimaryText}>Include in this shift</Text>
                      </TouchableOpacity>
                    ) : canAdjust ? (
                      <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonDanger]} onPress={() => actionMember && excludeMember(actionMember)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Text style={s.actionButtonDangerText}>Exclude</Text>
                      </TouchableOpacity>
                    ) : null}
                    {canAdjust && !actionMember?.isExcluded && STAFF_ADJUSTMENT_AREAS.filter((item) => item !== adjustmentAreaKey(currentSelected?.area)).map((target) => (
                      <TouchableOpacity key={target} style={[s.actionButton, compactModal && s.compactActionButton]} onPress={() => actionMember && transferMember(actionMember, target)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                        <Text style={s.actionButtonText}>Transfer to {STAFF_ADJUSTMENT_LABELS[target] || target.toUpperCase()}</Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonCancel]} onPress={() => setActionMember(null)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                      <Text style={s.actionButtonCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </SafeAreaView>
            </View>
          </View>
        )}

        {!!quickCodeChangeMember && (
          <View style={[StyleSheet.absoluteFillObject, s.inlineActionOverlay]} accessibilityViewIsModal>
            <View style={s.actionOverlay}>
              <SafeAreaView style={s.actionOverlaySafe} edges={['top', 'bottom']}>
                <View style={s.actionSheet}>
                  <TouchableOpacity
                    style={s.actionSheetClose}
                    onPress={() => {
                      if (savingQuickCodeChange) return;
                      setQuickCodeChangeMember(null);
                      setQuickCodeChangeConflict(null);
                    }}
                    disabled={savingQuickCodeChange}
                    activeOpacity={0.85}
                    hitSlop={HIT_SLOP_10}
                  >
                    <Ionicons name="close" size={22} color={colors.text} />
                  </TouchableOpacity>
                  <View style={s.actionIconBox}>
                    <Ionicons name="swap-horizontal-outline" size={30} color={colors.coral} />
                  </View>
                  <Text style={s.actionTitle}>Quick Code Change</Text>
                  <Text style={s.actionSub}>Apply a Code Change directly to schedule views and tracking.</Text>
                  <PremiumCard style={s.quickCodeInfoCard}>
                    <FieldRow label="Employee" value={quickCodeChangeMember.employeeName || 'Staff'} />
                    <FieldRow label="Schedule date" value={formatShortDate(currentSelected?.date || '')} />
                    <FieldRow label="Shift" value={getTileDefaultShift(currentSelected) === 'night' ? 'Night' : 'Day'} />
                    <FieldRow label="Current code" value={normalizeAssignableShiftCode(quickCodeChangeMember.shiftCode) || 'Not available'} />
                  </PremiumCard>
                  <View style={s.codeRailHeader}>
                    <Text style={s.addStaffTitle}>New code</Text>
                    {quickCodeChangeTargets.length > 3 ? (
                      <View style={s.codeRailHint}><Text style={s.codeRailHintText}>Swipe for more</Text><Ionicons name="arrow-forward" size={13} color={colors.mutedText} /></View>
                    ) : null}
                  </View>
                  {quickCodeChangeTargets.length ? (
                    <View style={s.codePickerBox}>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.codePillRow} style={s.codePickerScroller} keyboardShouldPersistTaps="handled">
                        {quickCodeChangeTargets.map((target) => {
                          const selectedTarget = quickCodeChangeTarget?.key === target.key;
                          return (
                            <TouchableOpacity
                              key={target.key}
                              style={[s.codePill, selectedTarget && s.codePillActive]}
                              onPress={() => { setQuickCodeChangeTarget(target); setQuickCodeChangeConflict(null); }}
                              disabled={savingQuickCodeChange}
                              activeOpacity={0.86}
                              hitSlop={HIT_SLOP_8}
                            >
                              {target.kind === 'supervisor' && <View style={[s.supervisorPillBadge, selectedTarget && s.supervisorPillBadgeActive]}><Ionicons name="star" size={9} color={selectedTarget ? '#FFFFFF' : colors.purple} /><Text style={[s.supervisorPillBadgeText, selectedTarget && s.supervisorPillBadgeTextActive]}>SUP</Text></View>}<Text style={[s.codePillText, target.kind === 'supervisor' && s.codePillSupervisorText, selectedTarget && s.codePillTextActive]}>{target.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : (
                    <View style={s.staffEmptyBox}>
                      <Ionicons name="information-circle-outline" size={24} color={colors.mutedText} />
                      <Text style={s.emptyText}>No code options available for this shift.</Text>
                    </View>
                  )}
                  {!!quickCodeChangeConflict && (
                    <View style={s.quickConflictCard} accessibilityLiveRegion="assertive">
                      <View style={s.quickConflictIcon}><Ionicons name="shield-outline" size={21} color={colors.coral} /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.quickConflictKicker}>OPERATIONAL CONFLICT</Text>
                        <Text style={s.quickConflictTitle}>This shift changed before you saved</Text>
                        <Text style={s.quickConflictText}>{quickCodeChangeConflict.message}</Text>
                        {!!quickCodeChangeConflict.details?.code && <Text style={s.quickConflictMeta}>{quickCodeChangeConflict.details.code} · {String(quickCodeChangeConflict.details.group || '').toUpperCase()}</Text>}
                      </View>
                    </View>
                  )}
                  <Text style={s.addStaffTitle}>Reason (optional)</Text>
                  <TextInput
                    value={quickCodeChangeReason}
                    onChangeText={(value) => { setQuickCodeChangeReason(value); setQuickCodeChangeConflict(null); }}
                    placeholder="Add context if helpful"
                    placeholderTextColor={colors.mutedText}
                    style={[s.addStaffInput, { minHeight: 72, textAlignVertical: 'top', paddingTop: 12 }]}
                    multiline
                    editable={!savingQuickCodeChange}
                  />
                  <View style={s.actionGrid}>
                    <TouchableOpacity
                      style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonPrimary, savingQuickCodeChange && s.actionButtonDisabled]}
                      onPress={saveQuickCodeChange}
                      disabled={savingQuickCodeChange || !quickCodeChangeTarget}
                      activeOpacity={savingQuickCodeChange ? 1 : 0.88}
                      hitSlop={HIT_SLOP_8}
                    >
                      {savingQuickCodeChange ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.actionButtonPrimaryText}>Apply Code Change</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonCancel, savingQuickCodeChange && s.actionButtonDisabled]}
                      onPress={() => {
                        if (savingQuickCodeChange) return;
                        setQuickCodeChangeMember(null);
                        setQuickCodeChangeConflict(null);
                      }}
                      disabled={savingQuickCodeChange}
                      activeOpacity={savingQuickCodeChange ? 1 : 0.88}
                      hitSlop={HIT_SLOP_8}
                    >
                      <Text style={s.actionButtonCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </SafeAreaView>
            </View>
          </View>
        )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function WeeklyBar({ item, maxValue }: { item: CoverageDay; maxValue: number }) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  const dayShift = safeNumber(item.dayShift);
  const nightShift = safeNumber(item.nightShift);
  const scaleBase = Math.max(1, maxValue);
  const dayPct = Math.max(4, Math.round((dayShift / scaleBase) * 100));
  const nightPct = Math.max(4, Math.round((nightShift / scaleBase) * 100));
  return (
    <View style={[s.weekItem, compact && s.portalWeekItem]}>
      <Text style={s.weekDate}>{formatTinyDate(item.date)}</Text>
      <View style={s.weekMetricRow}>
        <Text style={s.weekMetricLabel}>Day</Text>
        <Text style={s.weekMetricValue}>{dayShift}</Text>
      </View>
      <View style={s.weekTrack}>
        <View style={[s.weekTrackFill, s.weekDayBar, { width: `${dayPct}%` }]} />
      </View>
      <View style={s.weekMetricRow}>
        <Text style={s.weekMetricLabel}>Night</Text>
        <Text style={s.weekMetricValue}>{nightShift}</Text>
      </View>
      <View style={s.weekTrack}>
        <View style={[s.weekTrackFill, s.weekNightBar, { width: `${nightPct}%` }]} />
      </View>
      <Text style={s.weekNums}>{dayShift}/{nightShift}</Text>
    </View>
  );
}

function ClinicsDayCard({ title, date, item, settings, onTilePress }: any) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  const clinicDay = item || fallbackCoverageDay(date || '1970-01-01', 'DAY');
  const tiles = [
    makeDetailTileItem('PFT', 'pft', 'clinic', clinicDay.activePftClinic || 0, getClinicIdealCount(settings, 'pft'), 'fitness-outline', clinicDay),
    makeDetailTileItem('PR', 'pr', 'clinic', clinicDay.activePrClinic || 0, getClinicIdealCount(settings, 'pr'), 'heart-outline', clinicDay),
    makeDetailTileItem('Bronch', 'bronchoscopy', 'clinic', clinicDay.activeBronchoscopyClinic || 0, getClinicIdealCount(settings, 'bronchoscopy'), 'medkit-outline', clinicDay),
    makeDetailTileItem('AMB', 'ambulatory', 'clinic', clinicDay.activeAmbulatoryClinic || 0, getClinicIdealCount(settings, 'ambulatory'), 'briefcase-outline', clinicDay),
  ];
  return (
    <PremiumCard style={StyleSheet.flatten([s.sectionCard, compact && s.portalSectionCard])}>
      <View style={s.coverageBlockHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{title}</Text>
          <Text style={s.cardSub}>{date ? formatShortDate(date) : 'Not available'}</Text>
        </View>
        <Text style={s.coverageTotal}>{clinicDay.activePftClinic + clinicDay.activePrClinic + clinicDay.activeBronchoscopyClinic + clinicDay.activeAmbulatoryClinic}</Text>
      </View>
      <AdaptiveGrid
        minItemWidth={compact ? 112 : 86}
        maxColumns={compact ? 4 : 3}
        gap={8}
        style={s.clinicGrid}
        testID="dashboard-clinic-grid"
      >
        {tiles.map((tile) => (
          <ClinicTile
            key={`${tile.title}-${tile.area}-${tile.date}`}
            icon={tile.icon}
            title={tile.title}
            label={tile.title === 'PFT' ? 'P1/P7/P11/P15' : tile.title === 'PR' ? 'RH1' : tile.title === 'Bronch' ? 'BR1' : 'Ambulatory'}
            value={tile.value}
            ideal={tile.ideal}
            staffCount={tile.value}
            dense
            onPress={() => onTilePress?.(tile)}
          />
        ))}
        {!compact ? <View pointerEvents="none" style={s.clinicGridSpacer} /> : null}
        {!compact ? <View pointerEvents="none" style={s.clinicGridSpacer} /> : null}
      </AdaptiveGrid>
    </PremiumCard>
  );
}

function EducationDayTile({ label, icon, tile, ideal, onPress }: any) {
  const staffCount = Math.max(0, safeNumber(tile?.value));
  const target = Math.max(0, safeNumber(ideal));
  const orienteeCount = Array.isArray(tile?.orienteeStaff) ? tile.orienteeStaff.length : 0;
  const hasTarget = target > 0;
  const pct = hasTarget ? percentOf(staffCount, target) : 0;
  const good = hasTarget && staffCount >= target;
  const statusColor = !hasTarget ? colors.blue : good ? colors.sage : colors.coral;
  const statusText = !hasTarget ? 'No target' : good ? 'On target' : `Short ${Math.max(0, target - staffCount)}`;

  return (
    <TouchableOpacity
      style={s.educationDayTile}
      onPress={onPress}
      activeOpacity={0.88}
      hitSlop={HIT_SLOP_8}
      accessibilityRole="button"
      accessibilityLabel={`${label} education, ${staffCount} of ${target} educators, ${orienteeCount} orientees. View details`}
    >
      <View style={s.educationDayTop}>
        <View style={s.educationDayIcon}><Ionicons name={icon} size={17} color={colors.purple} /></View>
        <View style={s.educationCodePill}><Text style={s.educationCodePillText}>9D</Text></View>
      </View>
      <Text style={s.educationDayTitle} numberOfLines={1}>{label}</Text>
      <Text style={s.educationDayDate} numberOfLines={1}>{formatTinyDate(tile?.date || '')}</Text>
      <View style={s.educationMetricLine}>
        <View style={s.educationStaffMetric}>
          <Text style={s.educationStaffValue}>{staffCount}</Text>
          <Text style={s.educationStaffTarget}>/{target}</Text>
        </View>
        <View style={s.educationOrienteePill}>
          <Ionicons name="people-outline" size={12} color={colors.purple} />
          <Text style={s.educationOrienteePillText}>{orienteeCount}</Text>
        </View>
      </View>
      <ProgressLine pct={pct} color={statusColor} />
      <Text style={[s.educationDayStatus, { color: statusColor }]} numberOfLines={1}>{statusText}</Text>
    </TouchableOpacity>
  );
}

function ClinicTile({ icon, title, label, value, ideal, wide, dense, onPress, staffCount, orienteeCount }: any) {
  const portal = usePortalPresentation();
  const portalCompact = portal?.density === 'compact';
  const numericValue = safeNumber(value);
  const numericIdeal = Math.max(0, safeNumber(ideal));
  const hasStaffingTarget = numericIdeal > 0;
  const pct = hasStaffingTarget ? percentOf(numericValue, numericIdeal) : 0;
  const good = hasStaffingTarget && numericValue >= numericIdeal;
  const color = !hasStaffingTarget ? colors.blue : good ? colors.sage : colors.coral;
  const coverageNote = !hasStaffingTarget ? 'No staffing target' : good ? 'On target' : `Short ${Math.max(0, numericIdeal - numericValue)}`;
  const identity = clinicTileIdentity(title);
  return (
    <TouchableOpacity
      style={[s.clinicTile, dense && s.clinicTileDense, { backgroundColor: identity.surface }, portalCompact && s.portalClinicTile]}
      onPress={onPress}
      activeOpacity={0.88}
      disabled={!onPress}
      hitSlop={onPress ? HIT_SLOP_8 : undefined}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? (hasStaffingTarget ? `${title}, ${numericValue} of ${numericIdeal}. View staff` : `${title}, ${numericValue} counted, no staffing target. View staff`) : undefined}
    >
      <View style={s.clinicTop}>
        <View style={[s.tileIcon, dense && s.clinicTileIconDense, { backgroundColor: identity.soft }, portalCompact && s.portalTileIcon]}><Ionicons name={icon} size={portalCompact ? 18 : dense ? 17 : 21} color={identity.icon} /></View>
        <View style={[s.clinicStatusPill, dense && s.clinicStatusPillDense, { backgroundColor: !hasStaffingTarget ? '#EDF7FE' : good ? '#EEF8F2' : '#FFF0EC' }]}>
          <Text style={[s.tilePct, dense && s.clinicTilePctDense, { color }]}>{hasStaffingTarget ? `${pct}%` : '—'}</Text>
        </View>
      </View>
      <View style={[s.valueLine, dense && s.clinicValueLineDense]}>
        <Text style={[s.tileValue, dense && s.clinicTileValueDense, portalCompact && s.portalTileValue]}>{numericValue}</Text>
        <Text style={[s.tileIdeal, dense && s.clinicTileIdealDense]}>/{numericIdeal}</Text>
      </View>
      <Text style={[s.tileTitle, dense && s.clinicTileTitleDense]} numberOfLines={1}>{title}</Text>
      <Text style={[s.tileLabel, dense && s.clinicTileLabelDense]} numberOfLines={dense ? 2 : 1}>{label}</Text>
      <ProgressLine pct={pct} color={color} />
      <Text style={[s.tileNote, dense && s.clinicTileNoteDense, { color }]} numberOfLines={dense ? 2 : undefined}>{coverageNote}</Text>
      {Number.isFinite(Number(orienteeCount)) ? (
        <Text style={s.tileMutedNote}>Orientees: {Number(orienteeCount || 0)}</Text>
      ) : null}
      {onPress ? (
        <View style={s.tapHintRow}>
          <Ionicons name="list-outline" size={12} color={colors.mutedText} />
          <Text style={s.tapHintText}>{Number(staffCount || 0) ? `${staffCount} names` : 'View names'}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function OnCallChip({ item }: any) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  const name = formatOnCallName(item.onCallName || item.name || item.code || '');
  return (
    <View style={[s.onCallChip, compact && s.portalOnCallChip]}>
      <View style={s.onCallChipTop}>
        <Text style={s.onCallDate}>{formatTinyDate(item.date)}</Text>
        <View style={s.onCallIcon}><Ionicons name="call-outline" size={14} color="#B9443A" /></View>
      </View>
      <Text style={[s.onCallName, name.length > 18 && s.onCallNameCompact]} numberOfLines={2}>
        {name || 'Not assigned'}
      </Text>
    </View>
  );
}

function formatOnCallName(value: any) {
  const clean = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (/^[A-Z0-9]{1,4}$/.test(clean)) return clean;

  const words = clean
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (/^[A-Z]\.?$/.test(word)) return word.replace('.', '');
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    });

  if (words.length <= 2) return words.join(' ');
  return `${words[0]} ${words[words.length - 1]}`;
}

function ScheduleStatusPanel({ status }: { status: any }) {
  const portal = usePortalPresentation();
  const compact = portal?.density === 'compact';
  const totalEmployees = status?.totalEmployees || 'Not available';
  const totalSynced = status?.totalSynced || status?.totalEmployees || 'Not available';
  return (
    <PremiumCard style={StyleSheet.flatten([s.scheduleStatusCard, compact && s.portalSectionCard])}>
      <View style={s.scheduleStatusTop}>
        <View style={s.scheduleStatusMark}>
          <Ionicons name="cloud-done-outline" size={22} color="#2B7655" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.scheduleStatusEyebrow}>CURRENT SOURCE</Text>
          <Text style={s.scheduleStatusTitle} numberOfLines={2}>{status?.lastUpload || 'Schedule status unavailable'}</Text>
          <Text style={s.scheduleStatusBy} numberOfLines={1}>Uploaded by {status?.uploadedBy || 'Not available'}</Text>
        </View>
      </View>
      <AdaptiveGrid minItemWidth={126} maxColumns={2} gap={9} style={s.scheduleStatusGrid} testID="dashboard-schedule-status-grid">
        <ScheduleStatusFact icon="calendar-outline" label="Covered Period" value={status?.coveredPeriod || 'Not available'} />
        <ScheduleStatusFact icon="sync-outline" label="Total Synced" value={totalSynced} />
        <ScheduleStatusFact icon="people-outline" label="Employees" value={totalEmployees} />
        <ScheduleStatusFact icon="school-outline" label="Orientees" value={status?.totalOrientees || '0'} />
      </AdaptiveGrid>
    </PremiumCard>
  );
}

function ScheduleStatusFact({ icon, label, value }: { icon: any; label: string; value: any }) {
  return (
    <View style={s.scheduleStatusFact}>
      <View style={s.scheduleStatusFactIcon}><Ionicons name={icon} size={16} color={colors.navy} /></View>
      <Text style={s.scheduleStatusFactLabel}>{label}</Text>
      <Text style={s.scheduleStatusFactValue} numberOfLines={2}>{String(value ?? 'Not available')}</Text>
    </View>
  );
}

function ProgressLine({ pct, color }: any) {
  const width = `${clampPercent(pct)}%`;
  return (
    <View style={s.progressBg}>
      <View style={[s.progressFill, { width: width as any, backgroundColor: color }]} />
    </View>
  );
}

function Divider() {
  return <View style={s.divider} />;
}

function isApproved(status: string) {
  return status.includes('approved') || status.includes('accept') || status.includes('confirmed');
}

function isRejected(status: string) {
  return status.includes('reject') || status.includes('cancel') || status.includes('decline');
}

function dateMillis(value: any) {
  const d = toDate(value);
  return d ? d.getTime() : 0;
}

function formatPeriod(year: any, period: any) {
  if (!year && !period) return 'Not available';
  if (year && period) return `${year}  Period ${period}`;
  return String(year || period || 'Not available');
}

function safeNumber(value: any) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function clampPercent(value: any) {
  const n = safeNumber(value);
  return Math.max(0, Math.min(100, n));
}

function percentOf(value: any, ideal: any) {
  const numerator = Math.max(0, safeNumber(value));
  const denominator = Math.max(0, safeNumber(ideal));
  if (denominator <= 0) return 0;
  return clampPercent(Math.round((numerator / denominator) * 100));
}

function normalizeCoverageDay(value: any, fallbackDate = '1970-01-01', forcedShift?: OperationalShiftCode): CoverageDay {
  const fallback = fallbackCoverageDay(fallbackDate, forcedShift);
  const source = value && typeof value === 'object' ? value : fallback;
  const date = isIsoDate(source.date) ? source.date : fallback.date;
  const activeShift = source.activeShift === 'night' ? 'night' : 'day';
  const ccDay = safeNumber(source.ccDay);
  const ccNight = safeNumber(source.ccNight);
  const gcDay = safeNumber(source.gcDay);
  const gcNight = safeNumber(source.gcNight);
  const erDay = safeNumber(source.erDay);
  const erNight = safeNumber(source.erNight);
  return {
    ...fallback,
    ...source,
    date,
    activeShift,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: safeNumber(source.dayShift) || ccDay + gcDay + erDay,
    nightShift: safeNumber(source.nightShift) || ccNight + gcNight + erNight,
    activePftClinic: safeNumber(source.activePftClinic),
    activePrClinic: safeNumber(source.activePrClinic),
    activeBronchoscopyClinic: safeNumber(source.activeBronchoscopyClinic),
    activeAmbulatoryClinic: safeNumber(source.activeAmbulatoryClinic),
    racdCoordinator: safeNumber(source.racdCoordinator),
    educator9D: safeNumber(source.educator9D),
    ccStaff: safeNumber(source.ccStaff),
    gcStaff: safeNumber(source.gcStaff),
    erStaff: safeNumber(source.erStaff),
    onDutyStaffDay: Array.isArray(source.onDutyStaffDay) ? source.onDutyStaffDay : [],
    onDutyStaffNight: Array.isArray(source.onDutyStaffNight) ? source.onDutyStaffNight : [],
    coverageStaff: Array.isArray(source.coverageStaff) ? source.coverageStaff : [],
    orienteeStaff: Array.isArray(source.orienteeStaff) ? source.orienteeStaff : [],
  };
}

function summaryMatchesOperationalSlots(summary: any, slots: ReturnType<typeof getOperationalShiftSlots>) {
  if (!summary || typeof summary !== 'object') return false;
  if (!isResolvedDashboardSummary(summary)) return false;
  const current = normalizeCoverageDay(summary.todayCoverage, slots.current.date, slots.current.shift);
  const next = normalizeCoverageDay(summary.nextCoverage, slots.next.date, slots.next.shift);
  const loadStatsSelections = createDashboardLoadStatsSelections([slots.current, slots.next]);
  return current.date === slots.current.date
    && current.activeShift === selectCoverageShiftFromOperationalSlot(slots.current.shift)
    && next.date === slots.next.date
    && next.activeShift === selectCoverageShiftFromOperationalSlot(slots.next.shift)
    && isValidDashboardLoadStatsSnapshot(summary.loadStatsSnapshot, loadStatsSelections);
}

function isResolvedDashboardSummary(summary: any) {
  if (!summary || typeof summary !== 'object') return false;
  if (String(summary.coverageSource || '') !== 'rosterDailyCoverage') return false;
  if (!toDate(summary.lastRefreshAt)) return false;
  if (!summary.todayCoverage || typeof summary.todayCoverage !== 'object') return false;
  if (!summary.nextCoverage || typeof summary.nextCoverage !== 'object') return false;
  return Array.isArray(summary.weeklyCoverage) && summary.weeklyCoverage.length > 0;
}

function hasClinicCoverageForContext(summary: any, context: DashboardContext) {
  const dates = new Set(
    (Array.isArray(summary?.weeklyCoverage) ? summary.weeklyCoverage : [])
      .map((day: any) => String(day?.date || '').trim())
      .filter(isIsoDate),
  );
  return dates.has(context.clinicCalendarDateKey)
    && dates.has(context.nextClinicCalendarDateKey);
}

function dashboardScopeKey(user: any) {
  const raw = String(user?.employeeId || user?.id || user?.email || user?.fullName || 'global').trim().toLowerCase();
  return raw.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'global';
}

function dashboardMetaKey(user: any) {
  return `${DASHBOARD_META_CACHE_KEY}:${dashboardScopeKey(user)}`;
}

async function readCachedJson(key: string) {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeCachedJson(key: string, value: any) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.log('Cache write error:', key, error);
  }
}

async function readDashboardMeta(user: any) {
  return readCachedJson(dashboardMetaKey(user));
}

async function writeDashboardMeta(user: any, value: any) {
  await writeCachedJson(dashboardMetaKey(user), value);
}

function shouldHitServer({
  isOwnerUser,
  force,
  meta,
  refreshCooldownMs,
}: {
  isOwnerUser: boolean;
  force: boolean;
  meta: any;
  refreshCooldownMs: number;
}) {
  if (isOwnerUser) return true;
  const lastServerRefreshAt = toDate(meta?.lastServerRefreshAt);
  if (!lastServerRefreshAt) return true;
  if (force) return true;
  return Date.now() - lastServerRefreshAt.getTime() >= refreshCooldownMs;
}

function formatCooldown(ms: number) {
  const totalMinutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  if (minutes <= 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function operationalSlotsFromDashboardContext(context: DashboardContext): ReturnType<typeof getOperationalShiftSlots> {
  return {
    current: {
      date: context.currentSlot.dateKey,
      shift: context.currentSlot.shift === 'night' ? 'NIGHT' : 'DAY',
    },
    next: {
      date: context.nextSlot.dateKey,
      shift: context.nextSlot.shift === 'night' ? 'NIGHT' : 'DAY',
    },
  };
}

function buildEducationTile(
  title: 'Today 9D' | 'Tomorrow 9D' | 'Upcoming 9D',
  icon: string,
  selection: EducationCoverageSelection<CoverageDay, OnDutyStaffMember, OrienteeStaffMember>,
  ideal: number,
): SelectedCoverageTile {
  const day = selection.coverageDay || fallbackCoverageDay(selection.dateKey, 'DAY');
  const educationStaff = [...selection.educationStaff];
  const orientees = [...selection.orientees];
  const coverageDay: CoverageDay = {
    ...day,
    date: selection.dateKey,
    educator9D: educationStaff.length,
    orienteeStaff: orientees,
  };
  const tile = makeDetailTileItem(
    title,
    'educator9d',
    'education',
    educationStaff.length,
    ideal,
    icon,
    coverageDay,
  );
  return {
    ...tile,
    value: educationStaff.length,
    staff: educationStaff,
    allShiftStaff: [
      ...(day.onDutyStaffDay || []),
      ...(day.onDutyStaffNight || []),
      ...(day.coverageStaff || []),
    ],
    coverageDay,
    orienteeStaff: orientees,
  };
}

function uniqueStrings(values: any[]) {
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)));
}

function summaryContainsCoverageDate(summary: any, date: string) {
  if (!summary || !isIsoDate(date)) return false;
  if (String(summary?.todayCoverage?.date || '') === date) return true;
  if (String(summary?.nextCoverage?.date || '') === date) return true;
  return (Array.isArray(summary?.weeklyCoverage) ? summary.weeklyCoverage : [])
    .some((day: any) => String(day?.date || '') === date);
}

function addDays(date: Date, days: number) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function formatShortDate(value: string) {
  const date = parseIsoDate(value);
  return date ? date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Not available';
}

function formatTinyDate(value: string) {
  const date = parseIsoDate(value);
  return date ? date.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }) : '--';
}

function toDate(value: any) {
  if (!value) return null;
  if (value?.toDate) return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isIsoDate(value: any) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function parseIsoDate(value: any) {
  if (!isIsoDate(value)) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}


function formatSigned(value: number) {
  const n = Number(value || 0);
  if (n > 0) return `+${n}`;
  return String(n);
}

function formatLoadUpdated(value: any, status: LoadStatsReadStatus = 'not_submitted') {
  if (status === 'loading') return 'Loading load stats...';
  if (status === 'error') return 'Load stats unavailable';
  if (!value) return 'Load stats not submitted';
  const date = toDate(value.updatedAt);
  const time = date ? formatDateTime(date) : '';
  const by = String(value.updatedByName || value.updatedBy || '').trim();
  if (time && by) return `Last updated ${time} by ${by}`;
  if (time) return `Last updated ${time}`;
  if (by) return `Last updated by ${by}`;
  return 'Load stats submitted';
}

function loadStatsEmptyMessage(status: LoadStatsReadStatus) {
  if (status === 'loading') return 'Loading load stats...';
  if (status === 'error') return 'Could not load shift stats.';
  return 'Load stats not submitted for this shift.';
}

function loadStatsOperationalStateLabel(status: string, hours: unknown) {
  if (status === 'no_patients') return 'NO PATIENTS';
  if (status === 'closed') return 'CLOSED';
  if (status === 'active') return 'ACTIVE';
  return safeNumber(hours) > 0 ? 'ACTIVE' : '';
}

function formatDateTime(date: Date) {
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatTime(date: Date) {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function fallbackCoverageSettings() {
  return defaultCoverageSettings();
}

function fallbackCoverageDay(date: string, forcedShift?: OperationalShiftCode): CoverageDay {
  const slots = forcedShift ? null : getOperationalShiftSlots(new Date());
  const activeShift = forcedShift
    ? forcedShift.toLowerCase() as 'day' | 'night'
    : date === slots?.current.date
      ? (slots.current.shift === 'NIGHT' ? 'night' : 'day')
      : 'day';
  return {
    date,
    activeShift,
    dayShift: 0,
    nightShift: 0,
    ccDay: 0,
    ccNight: 0,
    gcDay: 0,
    gcNight: 0,
    erDay: 0,
    erNight: 0,
    activePftClinic: 0,
    activePrClinic: 0,
    activeBronchoscopyClinic: 0,
    activeAmbulatoryClinic: 0,
    racdCoordinator: 0,
    educator9D: 0,
    ccStaff: 0,
    gcStaff: 0,
    erStaff: 0,
    onDutyStaffDay: [],
    onDutyStaffNight: [],
    coverageStaff: [],
    orienteeStaff: [],
  };
}

function buildDemoDashboardBundle(context: DashboardContext) {
  const now = new Date(context.capturedAtIso);
  const slots = operationalSlotsFromDashboardContext(context);
  const currentDate = parseIsoDateLocal(slots.current.date);
  const today = buildDemoCoverageDay(slots.current.date, selectCoverageShiftFromOperationalSlot(slots.current.shift));
  const next = buildDemoCoverageDay(slots.next.date, selectCoverageShiftFromOperationalSlot(slots.next.shift));
  const weeklyCoverage = Array.from({ length: 7 }, (_, index) => {
    const date = toIsoDate(addDays(currentDate, index));
    const shift = date === slots.current.date ? selectCoverageShiftFromOperationalSlot(slots.current.shift) : 'day';
    return buildDemoCoverageDay(date, shift);
  });
  const demoBlocks = [
    { date: today.date, shift: today.activeShift },
    { date: next.date, shift: next.activeShift },
  ];
  const loadStatsByContext = buildDemoLoadStatsByContext(demoBlocks, context.capturedAtIso);
  const loadStatsSnapshot = buildDemoLoadStatsSnapshot(demoBlocks, loadStatsByContext);
  const summary = {
    ...fallbackSummary(context),
    todayCoverage: today,
    nextCoverage: next,
    weeklyCoverage,
    loadStatsSnapshot,
    loadStatsByContext,
    scheduleStatus: {
      lastUpload: formatDateTime(now),
      uploadedBy: 'Demo Operation Lead',
      coveredPeriod: 'Demo 6-week schedule',
      totalEmployees: 216,
    },
    coverageSource: 'demo',
    refreshMode: 'demo',
    lastRefreshAt: now.toISOString(),
  };

  return {
    summary,
    coverage: fallbackCoverageSettings(),
    onCallWeek: weeklyCoverage.map((day, index) => ({
      date: day.date,
      name: `Demo On-Call ${index + 1}`,
      shiftCode: index % 2 === 0 ? '9' : 'V',
    })),
  };
}

function buildDemoCoverageDay(date: string, activeShift: CoverageShiftKey): CoverageDay {
  const ccDay = buildDemoStaff('cc', 'day', 19, 'D');
  const ccNight = buildDemoStaff('cc', 'night', 20, 'N');
  const gcDay = buildDemoStaff('gc', 'day', 14, 'D');
  const gcNight = buildDemoStaff('gc', 'night', 13, 'N');
  const erDay = buildDemoStaff('er', 'day', 3, 'D', 40);
  const erNight = buildDemoStaff('er', 'night', 3, 'N', 40);
  const dayStaff = [...ccDay, ...gcDay, ...erDay];
  const nightStaff = [...ccNight, ...gcNight, ...erNight];
  const coverageStaff = [
    buildDemoCoverageStaff('pft', 'PFT Clinic', 'P1'),
    buildDemoCoverageStaff('pft', 'PFT Clinic', 'P7'),
    buildDemoCoverageStaff('pft', 'PFT Clinic', 'P11'),
    buildDemoCoverageStaff('pr', 'PR Clinic', 'RH1'),
    buildDemoCoverageStaff('bronchoscopy', 'Bronchoscopy Clinic', 'BR1'),
    buildDemoCoverageStaff('ambulatory', 'Ambulatory Clinic', 'AMB'),
    buildDemoCoverageStaff('educator9d', 'Education', '9D1'),
    buildDemoCoverageStaff('educator9d', 'Education', '9D2'),
  ];
  return {
    date,
    activeShift,
    dayShift: dayStaff.length,
    nightShift: nightStaff.length,
    ccDay: ccDay.length,
    ccNight: ccNight.length,
    gcDay: gcDay.length,
    gcNight: gcNight.length,
    erDay: erDay.length,
    erNight: erNight.length,
    activePftClinic: 3,
    activePrClinic: 1,
    activeBronchoscopyClinic: 1,
    activeAmbulatoryClinic: 1,
    racdCoordinator: 1,
    educator9D: 2,
    ccStaff: activeShift === 'night' ? ccNight.length : ccDay.length,
    gcStaff: activeShift === 'night' ? gcNight.length : gcDay.length,
    erStaff: activeShift === 'night' ? erNight.length : erDay.length,
    onDutyStaffDay: dayStaff,
    onDutyStaffNight: nightStaff,
    coverageStaff,
    orienteeStaff: [
      {
        employeeId: 'DEMO-OR-001',
        employeeIdNormalized: 'demo-or-001',
        employeeName: 'Demo Orientee 01',
        rosterType: 'ambulatory',
        sourceRosterType: 'ambulatory',
        orienteeCode: 'OC5',
        trainerNumber: '5',
        targetArea: 'cc',
        targetShift: 'day',
        sourceShift: 'day',
        shiftCode: 'OC5',
        shiftLabel: 'Demo CC Day Orientee',
      },
      {
        employeeId: 'DEMO-OR-002',
        employeeIdNormalized: 'demo-or-002',
        employeeName: 'Demo Orientee 02',
        rosterType: 'gc',
        sourceRosterType: 'gc',
        orienteeCode: 'O7',
        trainerNumber: '7',
        targetArea: 'gc',
        targetShift: 'night',
        sourceShift: 'night',
        shiftCode: 'O7',
        shiftLabel: 'Demo GC Night Orientee',
      },
    ],
  };
}

function buildDemoStaff(area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey, count: number, prefix: string, startNumber = 1): OnDutyStaffMember[] {
  const areaLabel = area === 'cc' ? 'Critical Care' : area === 'gc' ? 'General Care' : 'ER';
  return Array.from({ length: count }, (_, index) => {
    const number = startNumber + index;
    return {
      employeeId: `DEMO-${area.toUpperCase()}-${shift.toUpperCase()}-${String(number).padStart(2, '0')}`,
      employeeIdNormalized: `demo-${area}-${shift}-${number}`,
      employeeName: `Demo ${area.toUpperCase()} Staff ${String(number).padStart(2, '0')}`,
      rosterType: area,
      area,
      areaLabel,
      category: area,
      categoryLabel: areaLabel,
      shift,
      shiftCode: `${prefix}${number}`,
      shiftLabel: `${prefix}${number} Demo ${areaLabel} ${shift === 'night' ? 'Night' : 'Day'} Shift`,
    };
  });
}

function buildDemoCoverageStaff(area: string, areaLabel: string, shiftCode: string): OnDutyStaffMember {
  return {
    employeeId: `DEMO-${String(area).toUpperCase()}-${shiftCode}`,
    employeeIdNormalized: `demo-${area}-${shiftCode}`.toLowerCase(),
    employeeName: `Demo ${areaLabel} Staff`,
    rosterType: area,
    area,
    areaLabel,
    category: area,
    categoryLabel: areaLabel,
    shift: area === 'educator9d' ? 'education' : 'clinic',
    shiftCode,
    shiftLabel: `${shiftCode} Demo ${areaLabel}`,
  };
}

function buildDemoLoadStats(date: string, capturedAtIso: string) {
  const makeStats = (shift: 'DAY' | 'NIGHT', group: 'cc' | 'gc' | 'er', totalHours: number, totalRequiredStaff: number) => ({
    group,
    date,
    shift,
    totalHours,
    totalRequiredStaff,
    totalPatients: 0,
    updatedAt: capturedAtIso,
    updatedByName: 'Demo Supervisor',
    areas: {
      Demo: { hours: totalHours, requiredStaff: totalRequiredStaff, patientCount: 0 },
    },
  });
  return {
    DAY: {
      cc: makeStats('DAY', 'cc', 168, 19.75),
      gc: makeStats('DAY', 'gc', 114, 13.4),
      er: makeStats('DAY', 'er', 26, 3),
    },
    NIGHT: {
      cc: makeStats('NIGHT', 'cc', 170, 20),
      gc: makeStats('NIGHT', 'gc', 112, 13.2),
      er: makeStats('NIGHT', 'er', 24, 3),
    },
  };
}

function buildDemoLoadStatsByContext(blocks: Array<{ date: string; shift: string }>, capturedAtIso: string) {
  const result: Record<string, LoadStatsGroupSummary> = {};
  blocks.forEach((block) => {
    const shift = String(block.shift || '').toLowerCase() === 'night' ? 'NIGHT' : 'DAY';
    const dateStats = buildDemoLoadStats(block.date, capturedAtIso)?.[shift] || {};
    (['cc', 'gc', 'er'] as const).forEach((group) => {
      const stats = dateStats[group];
      if (stats) {
        const selection = createLoadStatsSelection({ dateKey: block.date, shift, group });
        result[buildLoadStatsDocumentId(selection)] = stats;
      }
    });
  });
  return result;
}

function buildDemoLoadStatsSnapshot(
  blocks: Array<{ date: string; shift: string }>,
  valuesBySelection: Record<string, LoadStatsGroupSummary>
) {
  const results = createDashboardLoadStatsSelections(blocks).map((selection): LoadStatsReadResult => {
    const documentId = buildLoadStatsDocumentId(selection);
    const summary = valuesBySelection[documentId];
    return {
      status: 'submitted',
      selection,
      documentId,
      documentData: summary,
      summary,
      error: null,
    };
  });
  return createDashboardLoadStatsSnapshot(results);
}

function fallbackSummary(context: DashboardContext) {
  const slots = operationalSlotsFromDashboardContext(context);
  const today = fallbackCoverageDay(slots.current.date, slots.current.shift);
  const next = fallbackCoverageDay(slots.next.date, slots.next.shift);
  return {
    todayCoverage: today,
    nextCoverage: next,
    weeklyCoverage: [today],
    scheduleStatus: { lastUpload: 'Not available', uploadedBy: 'Not available', coveredPeriod: 'Not available', totalEmployees: 'Not available' },
  };
}

function compareNatural(a: string, b: string) {
  return String(a || '').localeCompare(String(b || ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function parseIsoDateLocal(dateIso: string) {
  const match = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date(dateIso);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function initials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

const s = StyleSheet.create({
  dashboardBackUtility: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2, borderWidth: 0, marginBottom: 12, shadowOpacity: 0, elevation: 0 },
  actingGateCard: {
    marginTop: 26,
    paddingVertical: 28,
    alignItems: 'center',
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  actingGateIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  actingGateTitle: { color: colors.text, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  actingGateText: { color: colors.mutedText, fontSize: 13, lineHeight: 20, fontWeight: '700', textAlign: 'center', marginTop: 8, maxWidth: 420 },
  actingGateButton: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.navy, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 },
  actingGateButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  actingHero: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.navy,
    borderRadius: 30,
    padding: 20,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    ...shadow.soft,
  },
  actingHeroOrbLarge: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -116, top: -138, backgroundColor: 'rgba(255,122,89,0.18)' },
  actingHeroOrbSmall: { position: 'absolute', width: 120, height: 120, borderRadius: 60, left: -62, bottom: -78, backgroundColor: 'rgba(102,81,199,0.18)' },
  actingHeroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  actingHeroIdentityRail: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  actingHeroBack: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  actingHeroIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  actingHeroIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  actingHeroKicker: { color: '#FFD8CC', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 1.05 },
  actingHeroTitle: { color: '#FFFFFF', fontSize: 21, lineHeight: 26, fontWeight: '900', marginTop: 3 },
  actingHeroSub: { color: 'rgba(255,255,255,0.74)', fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 4 },
  actingHeroRefresh: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  actingHeroScope: { flexDirection: 'row', alignItems: 'stretch', marginTop: 20, gap: 10 },
  actingHeroSlot: { flex: 1, minHeight: 126, borderRadius: 22, padding: 14, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  actingHeroSlotKicker: { color: 'rgba(255,255,255,0.62)', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.85 },
  actingHeroSlotTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  actingHeroSlotTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  actingHeroSlotDate: { color: 'rgba(255,255,255,0.74)', fontSize: 12, lineHeight: 16, fontWeight: '800', marginTop: 5 },
  actingHeroSlotCount: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', marginTop: 'auto' },
  actingHeroFlow: { width: 26, alignItems: 'center', justifyContent: 'center' },
  actingHeroFlowLine: { width: 1, flex: 1, backgroundColor: 'rgba(255,255,255,0.13)' },
  actingHeroFlowIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginVertical: 6 },
  actingHeroFooter: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between', marginTop: 16, flexWrap: 'wrap' },
  actingHeroStatusPill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 11, paddingVertical: 8 },
  actingHeroLiveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#65D49B' },
  actingHeroStatusText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '900' },
  actingHeroFooterText: { color: 'rgba(255,255,255,0.72)', fontSize: 12, lineHeight: 16, fontWeight: '800', flexShrink: 1 },
  liveCard: {
    backgroundColor: colors.navy,
    borderRadius: 28,
    padding: 20,
    marginBottom: 18,
    overflow: 'hidden',
    ...shadow.soft,
  },
  liveTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14 },
  kicker: { color: '#FFD577', fontSize: 12, fontWeight: '900', letterSpacing: 0 },
  liveTitle: { color: '#FFFFFF', fontSize: 32, lineHeight: 38, fontWeight: '900', marginTop: 4 },
  refreshOrb: {
    width: 66,
    height: 66,
    borderRadius: 24,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshOrbDisabled: { backgroundColor: 'rgba(255,255,255,0.18)' },
  shiftPillRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18, flexWrap: 'wrap' },
  shiftPill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
  shiftPillText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  liveDate: { color: 'rgba(255,255,255,0.74)', fontSize: 13, fontWeight: '900' },
  heroMetrics: { flexDirection: 'row', gap: 12, marginTop: 20 },
  heroMetric: { flex: 1, minHeight: 105, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.09)', padding: 14, justifyContent: 'center' },
  heroIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' },
  heroValue: { color: '#FFFFFF', fontSize: 32, fontWeight: '900', marginTop: 8 },
  heroLabel: { color: 'rgba(255,255,255,0.70)', fontSize: 13, fontWeight: '900' },
  liveFoot: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 16 },
  liveFootText: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '800', flex: 1 },
  exportCard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 102, borderRadius: 22, backgroundColor: '#FFF5F1', borderWidth: 0, padding: 13, marginBottom: 16, overflow: 'hidden', shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  exportIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  exportTitle: { color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900' },
  exportSub: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  exportGraphic: { width: 72, height: 76, position: 'relative', justifyContent: 'center', alignItems: 'center' },
  exportPaperBack: { position: 'absolute', width: 42, height: 54, borderRadius: 12, backgroundColor: '#E7F6FD', borderWidth: 0, transform: [{ rotate: '-8deg' }], left: 8, top: 9 },
  exportPaperFront: { width: 48, height: 60, borderRadius: 13, backgroundColor: '#FFF9F2', borderWidth: 0, padding: 9, transform: [{ rotate: '3deg' }] },
  exportPaperLine: { height: 4, width: 25, borderRadius: 2, backgroundColor: 'rgba(16,33,61,0.11)', marginTop: 7 },
  exportPaperLineShort: { width: 17, marginTop: 5 },
  exportCheck: { position: 'absolute', right: 4, bottom: 4, width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.sage, borderWidth: 2, borderColor: '#FFFFFF' },
  exportEyebrow: { color: '#B9443A', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.7 },
  exportChevron: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5, marginBottom: 9 },
  sectionIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  sectionIconCoral: { backgroundColor: '#FFF0EC', borderColor: '#F7D2CB' },
  sectionIconSage: { backgroundColor: '#EEF8F2', borderColor: '#CFE8D9' },
  sectionIconPurple: { backgroundColor: '#F3F0FF', borderColor: '#DED8FA' },
  sectionIconBlue: { backgroundColor: '#EDF7FE', borderColor: '#CFE9F7' },
  sectionTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900', letterSpacing: -0.35 },
  sectionSub: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 1 },
  sectionCard: { marginBottom: 14, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 14, shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  dashboardModuleGrid: { width: '100%' },
  dashboardModule: { width: '100%', minWidth: 0 },
  cardTitle: { color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '900' },
  cardSub: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  coverageShiftCanvas: { position: 'relative', overflow: 'visible' },
  coverageBlockHead: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between' },
  coverageBlockTitleWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 },
  coverageBlockPulse: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EC', borderWidth: 0 },
  coverageTotalWrap: { alignItems: 'flex-end', justifyContent: 'center', minWidth: 54 },
  coverageTotalLabel: { color: '#7A8492', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.55 },
  coverageTotal: { color: colors.coral, fontSize: 27, lineHeight: 31, fontWeight: '900' },
  coverageGrid: { marginTop: 12 },
  coverageTile: {
    width: '100%',
    minWidth: 0,
    minHeight: 178,
    borderRadius: 18,
    padding: 9,
    overflow: 'hidden',
    borderWidth: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  coverageTileOrb: { position: 'absolute', width: 54, height: 54, borderRadius: 27, right: -18, top: -22 },
  coverageTileAccent: { position: 'absolute', left: 12, right: 12, top: 0, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, opacity: 0.92 },
  fullWidthTile: { width: '100%', minWidth: 0 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  tileIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  tilePercentPill: { minHeight: 24, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
  tilePct: { fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  valueLine: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 5 },
  tileValue: { color: colors.text, fontSize: 24, lineHeight: 28, fontWeight: '900' },
  tileIdeal: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800', marginBottom: 2 },
  tileTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 7 },
  tileLabel: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  tileNote: { fontSize: 12.5, lineHeight: 17, fontWeight: '900', marginTop: 6 },
  tileMutedNote: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 6 },
  coverageStatusPill: { alignSelf: 'flex-start', minHeight: 25, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 4, marginTop: 8 },
  coverageStatusText: { marginTop: 0, fontSize: 11.5, lineHeight: 15 },
  progressBg: { height: 6, borderRadius: 999, backgroundColor: colors.cream2, overflow: 'hidden', marginTop: 8 },
  progressFill: { height: '100%', borderRadius: 999 },
  divider: { height: 1, backgroundColor: 'rgba(16,33,61,0.055)', marginVertical: 16 },
  weekHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  weekLeadCopy: { flex: 1, minWidth: 170 },
  weekEyebrow: { color: colors.blue, fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.85 },
  weekLeadTitle: { color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '900', marginTop: 2 },
  weekLegend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  weekLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  weekLegendDot: { width: 9, height: 9, borderRadius: 5 },
  weekLegendText: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800' },
  bigNumber: { color: colors.coral, fontSize: 30, fontWeight: '900' },
  weekGraph: { alignItems: 'stretch', gap: 10, marginTop: 14, paddingRight: 4, paddingBottom: 2 },
  weekItem: { width: 126, minHeight: 126, borderRadius: 18, backgroundColor: '#FFF9F2', borderWidth: 0, paddingVertical: 11, paddingHorizontal: 11, shadowOpacity: 0, elevation: 0 },
  weekDayBar: { backgroundColor: colors.coral },
  weekNightBar: { backgroundColor: colors.navy },
  weekDate: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  weekMetricRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  weekMetricLabel: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800' },
  weekMetricValue: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  weekTrack: { height: 8, borderRadius: 999, backgroundColor: colors.cream2, overflow: 'hidden', marginTop: 6 },
  weekTrackFill: { height: '100%', borderRadius: 999 },
  weekNums: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800', marginTop: 10 },
  clinicGrid: { marginTop: 11 },
  clinicTile: { width: '100%', minWidth: 0, minHeight: 132, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 9, shadowOpacity: 0, elevation: 0 },
  clinicTileDense: { minHeight: 122, borderRadius: 16, padding: 8 },
  clinicTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  clinicTileIconDense: { width: 29, height: 29, borderRadius: 10 },
  clinicStatusPill: { minHeight: 25, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
  clinicStatusPillDense: { minHeight: 22, paddingHorizontal: 5, paddingVertical: 3 },
  clinicTilePctDense: { fontSize: 12, lineHeight: 15 },
  clinicValueLineDense: { marginTop: 4 },
  clinicTileValueDense: { fontSize: 21, lineHeight: 24 },
  clinicTileIdealDense: { fontSize: 11.5, lineHeight: 14, marginBottom: 1 },
  clinicTileTitleDense: { fontSize: 12.5, lineHeight: 16, marginTop: 5 },
  clinicTileLabelDense: { fontSize: 10.5, lineHeight: 13, minHeight: 26, marginTop: 1 },
  clinicTileNoteDense: { fontSize: 12, lineHeight: 15, marginTop: 4 },
  clinicGridSpacer: { width: '100%', minHeight: 0 },
  educationSurface: { padding: 10 },
  educationRow: {},
  educatorHubEducationWrap: { width: '100%', marginBottom: 14 },
  educatorHubEducationHero: { minHeight: 214, borderRadius: 28, backgroundColor: colors.navy, paddingHorizontal: 16, paddingTop: 17, paddingBottom: 15, marginBottom: 12, overflow: 'hidden' },
  educatorHubEducationOrbA: { position: 'absolute', width: 188, height: 188, borderRadius: 94, right: -54, top: -72, backgroundColor: 'rgba(164,147,255,0.13)' },
  educatorHubEducationOrbB: { position: 'absolute', width: 126, height: 126, borderRadius: 63, left: -42, bottom: -64, backgroundColor: 'rgba(244,116,99,0.10)' },
  educatorHubEducationHeroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  educatorHubEducationIdentity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  educatorHubEducationHeroIcon: { width: 50, height: 50, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  educatorHubEducationHeroCopy: { flex: 1, minWidth: 0 },
  educatorHubEducationKicker: { color: '#CFC6FF', fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 1.05 },
  educatorHubEducationTitle: { color: '#FFFFFF', fontSize: 20.5, lineHeight: 25, fontWeight: '900', letterSpacing: -0.35, marginTop: 4 },
  educatorHubEducationSub: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 5 },
  educatorHubEducationLivePill: { minHeight: 30, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  educatorHubEducationLiveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#91D3AE' },
  educatorHubEducationLiveText: { color: '#FFFFFF', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.65 },
  educatorHubEducationMetrics: { minHeight: 66, marginTop: 17, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.075)', flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden' },
  educatorHubEducationMetric: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, paddingVertical: 9 },
  educatorHubEducationMetricDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.10)' },
  educatorHubEducationMetricValue: { color: '#FFFFFF', fontSize: 22, lineHeight: 26, fontWeight: '900' },
  educatorHubEducationMetricLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 9.2, lineHeight: 12, fontWeight: '900', letterSpacing: 0.35, marginTop: 2 },
  educatorHubEducationDaysCard: { padding: 12, marginBottom: 0 },
  educatorHubEducationDaysHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 9 },
  educatorHubEducationDaysCopy: { flex: 1, minWidth: 0 },
  educatorHubEducationDaysKicker: { color: colors.purple, fontSize: 10, lineHeight: 12, fontWeight: '900', letterSpacing: 0.9 },
  educatorHubEducationDaysTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  educatorHubEducationDaysSub: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '800', marginTop: 2 },
  educatorHubEducationRefresh: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  educatorHubEducationRefreshDisabled: { opacity: 0.62 },
  educatorHubEducationGrid: {},
  educatorHubEducationLoading: { minHeight: 126, alignItems: 'center', justifyContent: 'center', gap: 9 },
  educatorHubEducationLoadingText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  educatorHubEducationEmpty: { minHeight: 154, borderRadius: 18, backgroundColor: '#FBFAFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 15 },
  educatorHubEducationEmptyTitle: { color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900', marginTop: 7, textAlign: 'center' },
  educatorHubEducationEmptyText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3, textAlign: 'center' },
  educatorHubEducationRetry: { minHeight: 44, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginTop: 11 },
  educatorHubEducationRetryText: { color: '#FFFFFF', fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  educatorHubEducationInlineError: { minHeight: 44, borderRadius: 14, backgroundColor: '#FFF4F1', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, marginTop: 9 },
  educatorHubEducationInlineErrorText: { flex: 1, minWidth: 0, color: colors.coral, fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  educationDayTile: { width: '100%', minWidth: 0, minHeight: 126, borderRadius: 16, backgroundColor: '#FBFAFF', padding: 8, borderWidth: 0, shadowOpacity: 0, elevation: 0 },
  educationDayTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  educationDayIcon: { width: 29, height: 29, borderRadius: 10, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  educationCodePill: { minHeight: 22, borderRadius: 999, backgroundColor: '#EEF3F8', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 3 },
  educationCodePillText: { color: colors.navy, fontSize: 11.5, lineHeight: 14, fontWeight: '900' },
  educationDayTitle: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 6 },
  educationDayDate: { color: colors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '800', marginTop: 1 },
  educationMetricLine: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 5, marginTop: 5 },
  educationStaffMetric: { flexDirection: 'row', alignItems: 'flex-end' },
  educationStaffValue: { color: colors.text, fontSize: 21, lineHeight: 24, fontWeight: '900' },
  educationStaffTarget: { color: colors.mutedText, fontSize: 11.5, lineHeight: 14, fontWeight: '800', marginBottom: 1 },
  educationOrienteePill: { minHeight: 24, borderRadius: 999, backgroundColor: '#F0EDFF', flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 4 },
  educationOrienteePillText: { color: colors.purple, fontSize: 11.5, lineHeight: 14, fontWeight: '900' },
  educationDayStatus: { fontSize: 12, lineHeight: 15, fontWeight: '900', marginTop: 4 },
  onCallRail: { gap: 10, paddingRight: 4 },
  onCallChip: { width: 132, minHeight: 88, borderRadius: 18, backgroundColor: '#FFF4E8', padding: 11, justifyContent: 'space-between', borderWidth: 0 },
  onCallChipTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  onCallIcon: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#FFF0EC', alignItems: 'center', justifyContent: 'center' },
  onCallDate: { color: '#B9443A', fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  onCallName: { color: colors.text, fontSize: 13.5, lineHeight: 18, fontWeight: '900', marginTop: 10 },
  onCallNameCompact: { fontSize: 12.5, lineHeight: 17 },
  scheduleStatusCard: { marginBottom: 14, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 14, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  scheduleStatusTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  scheduleStatusMark: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF8F2', borderWidth: 0 },
  scheduleStatusEyebrow: { color: '#2B7655', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.8 },
  scheduleStatusTitle: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  scheduleStatusBy: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  scheduleStatusGrid: { marginTop: 13 },
  scheduleStatusFact: { width: '100%', minHeight: 76, borderRadius: 15, backgroundColor: '#FFF7EE', borderWidth: 0, padding: 9 },
  scheduleStatusFactIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 0 },
  scheduleStatusFactLabel: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800', marginTop: 7 },
  scheduleStatusFactValue: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  emptyText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19 },
  inlineEmptyState: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 18, backgroundColor: '#FFF4E8', borderWidth: 0, padding: 11 },
  inlineEmptyIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },
  inlineEmptyTitle: { color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900' },
  inlineEmptyText: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 2 },

  tapHintRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 7 },
  tapHintText: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(14,28,49,0.48)', justifyContent: 'flex-end' },
  staffSheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 20 },
  sheetHandle: { alignSelf: 'center', width: 48, height: 5, borderRadius: 999, backgroundColor: colors.lightBorder, marginBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  sheetTitle: { color: colors.text, fontSize: 22, lineHeight: 27, fontWeight: '900', letterSpacing: -0.35 },
  sheetSub: { color: '#5F6B7C', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  sheetClose: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.cream2, borderWidth: 0, alignItems: 'center', justifyContent: 'center' },
  sheetSummaryRow: { flexDirection: 'row', gap: 7, marginTop: 8, marginBottom: 7 },
  sheetSummaryPill: { flex: 1, borderRadius: 14, backgroundColor: '#FFF4E8', borderWidth: 0, paddingHorizontal: 7, paddingVertical: 8, alignItems: 'center' },
  sheetSummaryLabel: { color: '#5F6B7C', fontSize: 11.5, lineHeight: 15, fontWeight: '800', textAlign: 'center' },
  sheetSummaryValue: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2, textAlign: 'center' },
  staffList: { marginTop: 4, flex: 1 },
  staffListContent: { gap: 9, paddingBottom: 28 },
  staffRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 10 },
  staffAvatar: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  staffAvatarText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  staffName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  staffMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 2 },
  shiftCodeBadge: { minWidth: 48, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center' },
  shiftCodeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  staffEmptyBox: { minHeight: 108, borderRadius: 18, backgroundColor: '#FFF4E8', borderWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16 },
  modalAdFooter: { marginTop: 10, marginBottom: 8 },
  staffGridScreen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: 14 },
  staffGridKeyboard: { flex: 1, paddingTop: 8, paddingBottom: 8 },
  staffGridHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 9 },
  staffGridTitleColumn: { flex: 1, minWidth: 0 },
  staffSearchBox: {
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 10,
  },
  staffSearchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 14, fontWeight: '800', padding: 0 },
  trainerSearchBox: { marginBottom: 12 },
  staffGridList: { flex: 1 },
  staffGridContent: { paddingBottom: 104 },
  staffGridEmptyContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 110 },
  staffGridRow: { gap: 8 },
  staffGridCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 108,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    padding: 10,
    marginBottom: 8,
  },
  staffGridCardDense: { minHeight: 116, borderRadius: 16, padding: 8 },
  staffDenseTop: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5, marginBottom: 5 },
  staffGridCardExcluded: {
    backgroundColor: '#F1F3F5',
    opacity: 0.72,
  },
  staffGridTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 7 },
  staffIdentityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  staffIdentityCopy: { flex: 1, minWidth: 0 },
  staffMetaRail: { minHeight: 22, marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  staffActionRail: { minHeight: 26, marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  staffMiniAvatar: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staffMiniAvatarExcluded: { backgroundColor: '#E3E7EC' },
  staffMiniAvatarDense: { width: 26, height: 26, borderRadius: 9 },
  staffAvatarTextDense: { fontSize: 10.5, lineHeight: 13 },
  shiftCodeBadgeSmall: {
    minWidth: 42,
    borderRadius: 13,
    backgroundColor: colors.navy,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  shiftCodeBadgeExcluded: { backgroundColor: '#7C8794' },
  shiftCodeBadgeDense: { minWidth: 34, borderRadius: 10, paddingHorizontal: 5, paddingVertical: 4 },
  shiftCodeTextDense: { fontSize: 11.5, lineHeight: 14 },
  staffGridName: { color: colors.text, fontSize: 14.5, fontWeight: '900', lineHeight: 18, minWidth: 0 },
  staffGridNameDense: { fontSize: 13, lineHeight: 16, minHeight: 32 },
  staffGridTextExcluded: { color: '#7C8794' },
  excludedBadge: { alignSelf: 'flex-start', borderRadius: 999, backgroundColor: '#D8DEE6', color: '#56616F', paddingHorizontal: 7, paddingVertical: 3, fontSize: 10.5, lineHeight: 14, fontWeight: '900', overflow: 'hidden' },
  staffGridMeta: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 16, fontWeight: '800', marginTop: 2 },
  staffGridMetaDense: { fontSize: 11.5, lineHeight: 14, marginTop: 2 },
  staffGridArea: { flex: 1, minWidth: 0, color: '#B9443A', fontSize: 12, lineHeight: 16, fontWeight: '900' },
  staffGridAreaDense: { flex: 0, fontSize: 11.5, lineHeight: 14, minHeight: 28, marginTop: 4 },
  excludedBadgeDense: { alignSelf: 'flex-start', fontSize: 9.5, lineHeight: 12, paddingHorizontal: 5, paddingVertical: 2, marginTop: 3 },
  orienteeBadgeBox: {
    marginTop: 6,
    borderRadius: 12,
    backgroundColor: colors.blueSoft,
    borderWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  orienteeBadgeTitle: { color: colors.blue, fontSize: 12, lineHeight: 16, fontWeight: '900' },
  orienteeBadgeTitleDense: { fontSize: 10.5, lineHeight: 13 },
  orienteeBadgeNames: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  orienteeBadgeNamesDense: { fontSize: 11.5, lineHeight: 14 },
  orienteeBadgeBoxDense: { marginTop: 5, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 5 },
  staffActionRailDense: { minHeight: 20, marginTop: 4 },
  staffActionHintDense: { fontSize: 10.5, lineHeight: 13 },

  modalTabs: { flexDirection: 'row', gap: 4, marginBottom: 9, borderRadius: 18, backgroundColor: colors.cream2, padding: 4 },
  modalTab: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: 'transparent', borderWidth: 0, alignItems: 'center', justifyContent: 'center' },
  modalTabActive: { backgroundColor: colors.navy },
  modalTabText: { color: colors.mutedText, fontSize: 13, lineHeight: 17, fontWeight: '900' },
  modalTabTextActive: { color: '#FFFFFF' },
  addStaffBox: { backgroundColor: '#FFFFFF', borderRadius: 17, borderWidth: 0, padding: 11, marginBottom: 9 },
  addStaffButton: { minHeight: 44, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  addStaffButtonText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  addStaffTitle: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 8 },
  addStaffInput: { minHeight: 44, borderRadius: 14, backgroundColor: colors.cream2, borderWidth: 0, color: colors.text, fontSize: 14, fontWeight: '800', paddingHorizontal: 12, marginBottom: 8 },
  codePillRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 2, paddingRight: 24 },
  lookupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -2, marginBottom: 8 },
  lookupText: { flex: 1, color: colors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 17 },
  codePickerBox: { marginBottom: 10, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 0, paddingVertical: 8, paddingHorizontal: 8 },
  codePickerScroller: { marginHorizontal: -2 },
  quickCodeInfoCard: { marginBottom: 10, borderRadius: 17, backgroundColor: '#FBF8F3', borderWidth: 0, padding: 12, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  codeRailHeader: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  codeRailHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8 },
  codeRailHintText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  codePickerTitle: { color: colors.mutedText, fontSize: 12, lineHeight: 16, fontWeight: '900', marginBottom: 7 },
  codePickerWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  codePill: { minWidth: 48, minHeight: 42, borderRadius: 12, borderWidth: 0, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  codePillActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  codePillText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  codePillTextActive: { color: '#fff' },
  codePillSupervisorText: { color: colors.purple },
  supervisorPillBadge: { borderRadius: 999, backgroundColor: colors.purpleSoft, paddingHorizontal: 5, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', gap: 2 },
  supervisorPillBadgeActive: { backgroundColor: 'rgba(255,255,255,0.18)' },
  supervisorPillBadgeText: { color: colors.purple, fontSize: 11.5, lineHeight: 15, fontWeight: '900', letterSpacing: 0.25 },
  supervisorPillBadgeTextActive: { color: '#fff' },
  quickConflictCard: { borderRadius: 18, borderWidth: 0, backgroundColor: '#FFF0EC', padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  quickConflictIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  quickConflictKicker: { color: colors.coral, fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.8 },
  quickConflictTitle: { color: colors.text, fontSize: 13.5, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  quickConflictText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  quickConflictMeta: { color: colors.coral, fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 5 },
  addStaffActions: { flexDirection: 'row', gap: 10 },
  smallCancelBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  smallCancelText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  smallSaveBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  smallSaveText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  staffActionHint: { flex: 1, minWidth: 0, color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  loadStatsList: { flex: 1 },
  loadStatsContent: { paddingBottom: 104, gap: 8 },
  loadStatsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, writingDirection: 'ltr', alignItems: 'flex-start' },
  loadStatsHeaderBox: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 12, marginBottom: 2 },
  loadStatsHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  loadStatsHeaderText: { flex: 1, minWidth: 0 },
  loadStatsHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  loadStatsHeaderSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  loadStatsStateSummaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  loadStatsStateSummaryPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1 },
  loadStatsStateSummaryNoPatients: { backgroundColor: colors.sageSoft, borderColor: 'rgba(43,118,85,0.18)' },
  loadStatsStateSummaryClosed: { backgroundColor: colors.purpleSoft, borderColor: 'rgba(102,81,199,0.18)' },
  loadStatsStateSummaryText: { fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  openLoadStatsButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 0, paddingHorizontal: 10, backgroundColor: colors.cream2, borderRadius: 12 },
  openLoadStatsText: { color: colors.navy, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  loadStatsRow: { width: '48%', minWidth: 0, flexGrow: 0, minHeight: 86, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 9 },
  educationMatchRow: { width: '48%', minWidth: 0, flexGrow: 0, minHeight: 128, borderRadius: 15, padding: 9 },
  educationMatchRowTwo: { width: '48%' },
  educationMatchRowThree: { width: '31.5%' },
  educationOrienteeDetailTop: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 5 },
  educationMatchName: { width: '100%', fontSize: 13.5, lineHeight: 17 },
  educationStatusPill: { alignSelf: 'flex-start', fontSize: 11.5, lineHeight: 14, paddingHorizontal: 6, paddingVertical: 3 },
  educationMatchMetric: { fontSize: 12.5, lineHeight: 16, marginTop: 4 },
  educationTrainerActionButton: { width: '100%', alignSelf: 'stretch', minHeight: 40, marginTop: 7, paddingHorizontal: 7 },
  clinicLoadStatsRow: { width: '31.5%', minWidth: 0, minHeight: 76, padding: 8 },
  clinicStatusSummaryRail: { minHeight: 52, borderRadius: 15, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, paddingVertical: 8, marginTop: 1, marginBottom: 8 },
  clinicStatusSummaryIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  clinicStatusSummaryCopy: { flex: 1, minWidth: 0 },
  clinicStatusSummaryLabel: { color: colors.mutedText, fontSize: 11.5, lineHeight: 14, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.35 },
  clinicStatusSummaryValue: { fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  loadStatsRowNoPatients: { backgroundColor: '#F4FAF6', borderColor: 'rgba(43,118,85,0.20)' },
  loadStatsRowClosed: { backgroundColor: '#F8F6FD', borderColor: 'rgba(102,81,199,0.20)' },
  compactLoadStatsRow: { width: '48%', minWidth: 0, flexGrow: 0 },
  matchedOrienteeRow: { backgroundColor: '#F4FBF7' },
  assignableOrienteeRow: { backgroundColor: colors.coralSoft },
  orienteeDetailTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  orienteeStatusPill: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  orienteeStatusMatched: { color: colors.sage, backgroundColor: '#E7F5EC' },
  orienteeStatusUnmatched: { color: colors.coral, backgroundColor: '#FFF0ED' },
  orienteeStatusUnassigned: { color: colors.amber, backgroundColor: '#FFF6DE' },
  assignHint: { color: colors.coral, fontSize: 11, fontWeight: '900', marginTop: 8 },
  trainerActionButton: { alignSelf: 'flex-start', minHeight: 38, borderRadius: 12, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
  trainerActionButtonChange: { backgroundColor: '#EEF3F8', borderWidth: 0 },
  trainerActionText: { color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontWeight: '900', textAlign: 'center' },
  trainerActionTextChange: { color: colors.navy },
  loadAreaHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 7 },
  loadAreaName: { color: colors.text, fontSize: 15, fontWeight: '900', flex: 1, minWidth: 0 },
  loadAreaStatePill: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.blueSoft, color: colors.navy, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  loadAreaStateNoPatients: { backgroundColor: colors.sageSoft, color: colors.sage },
  loadAreaStateClosed: { backgroundColor: colors.purpleSoft, color: colors.purple },
  loadAreaMetric: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 5 },
  recheckMatchesButton: { minHeight: 44, borderRadius: 15, backgroundColor: colors.blueSoft, borderWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 9 },
  recheckMatchesButtonDisabled: { opacity: 0.72 },
  recheckMatchesText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  recheckMatchesStatus: { marginTop: -4, marginBottom: 10, textAlign: 'center', color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  inlineActionOverlay: { zIndex: 90, elevation: 50 },
  actionOverlay: { flex: 1, backgroundColor: 'rgba(14,28,49,0.54)' },
  actionOverlaySafe: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  actionSheet: { width: '100%', maxWidth: 520, maxHeight: '88%', borderRadius: 24, backgroundColor: '#FFFFFF', padding: 16, paddingTop: 18, borderWidth: 0, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  actionSheetClose: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: colors.cream2,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
    shadowOpacity: 0,
    elevation: 0,
  },
  actionIconBox: { width: 58, height: 58, borderRadius: 22, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  actionTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  actionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 8, marginBottom: 16 },
  orienteePickerHeader: { borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 0, padding: 11, marginTop: 9, marginBottom: 12 },
  orienteePickerLabel: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  orienteePickerName: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 5 },
  orienteePickerMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '900', marginTop: 4 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, writingDirection: 'ltr', justifyContent: 'center' },
  actionButton: { width: '31.5%', minWidth: 134, maxWidth: 198, flexGrow: 0, minHeight: 50, borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  compactActionButton: { width: '47.5%', minWidth: 132, maxWidth: 176, flexGrow: 0 },
  trainerCandidateList: { gap: 9, paddingBottom: 6 },
  trainerCandidateRow: { width: '100%', minHeight: 70, borderRadius: 16, backgroundColor: '#FBF8F3', borderWidth: 0, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  trainerCandidateAvatar: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  trainerCandidateAvatarText: { color: colors.purple, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  trainerCandidateCopy: { flex: 1, minWidth: 0 },
  trainerCandidateName: { color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900' },
  trainerCandidateMeta: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },
  trainerCandidateArrow: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  trainerPickerCancel: { width: '100%', minHeight: 46, borderRadius: 15, backgroundColor: colors.cream2, borderWidth: 0, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  actionButtonPrimary: { backgroundColor: colors.navy, borderColor: colors.navy },
  actionButtonDanger: { backgroundColor: '#EF5350', borderColor: '#EF5350' },
  actionButtonCancel: { backgroundColor: colors.cream2, borderWidth: 0 },
  actionButtonDisabled: { opacity: 0.68 },
  actionButtonText: { color: colors.text, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  trainerBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-start', gap: 4, marginTop: 4 },
  trainerBadge: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, fontSize: 11.5, lineHeight: 15, fontWeight: '900', textAlign: 'center', marginTop: 5 },
  trainerBadgeCurrent: { color: '#FFFFFF', backgroundColor: colors.navy },
  trainerBadgeSuggested: { color: colors.sage, backgroundColor: '#E7F5EC' },
  trainerBadgeAvailable: { color: colors.navy, backgroundColor: colors.blueSoft },
  actionButtonSub: { color: colors.mutedText, fontSize: 12, lineHeight: 16, fontWeight: '800', textAlign: 'center', marginTop: 3 },
  actionButtonPrimaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonDangerText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonCancelText: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  trainerConfirmBox: { borderRadius: 18, backgroundColor: '#FBF8F3', borderWidth: 0, padding: 14, gap: 10, marginTop: 4 },
  trainerConfirmTitle: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  trainerConfirmLine: { borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 0, padding: 11, gap: 4 },
  trainerConfirmLabel: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '900', textTransform: 'uppercase' },
  trainerConfirmValue: { color: colors.text, fontSize: 14, fontWeight: '900' },
  trainerConfirmMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  trainerConfirmActions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  trainerConfirmButton: { flex: 1, minHeight: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  trainerConfirmCancel: { backgroundColor: colors.cream2, borderWidth: 0 },
  trainerConfirmPrimary: { backgroundColor: colors.navy, borderWidth: 1, borderColor: colors.navy },
  portalScreen: { backgroundColor: '#FBF8F3' },
  portalScroll: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 30 },
  portalHero: {
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    padding: 16,
    marginBottom: 14,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  portalHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  portalHeroTitleRow: { minWidth: 260, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  portalHeroMark: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: '#F8D7D1' },
  portalKicker: { color: colors.coral, fontSize: 9, lineHeight: 13, fontWeight: '900' },
  portalHeroTitle: { color: colors.text, fontSize: 21, lineHeight: 26, fontWeight: '900', marginTop: 1 },
  portalHeroSubtitle: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 1 },
  portalRefreshButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 11, backgroundColor: colors.navy, paddingHorizontal: 13 },
  portalRefreshText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  portalMetricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  portalMetricCard: { minWidth: 150, flexBasis: 190, flexGrow: 1, minHeight: 84, borderRadius: 14, borderWidth: 1, padding: 12, justifyContent: 'space-between' },
  portalMetricWarm: { backgroundColor: '#FFF9ED', borderColor: '#F4DFC0' },
  portalMetricNavy: { backgroundColor: '#F0F4F9', borderColor: '#D8E1EC' },
  portalMetricCoral: { backgroundColor: '#FFF2EF', borderColor: '#F6D2CC' },
  portalMetricSuccess: { backgroundColor: '#EEF8F2', borderColor: '#CFE8D9' },
  portalMetricTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  portalMetricIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.74)' },
  portalMetricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900' },
  portalMetricValue: { color: colors.text, fontSize: 24, lineHeight: 28, fontWeight: '900', marginTop: 8 },
  portalHeroFooter: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#E8EDF3' },
  portalHeroFooterText: { flex: 1, color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  portalSectionHeader: { gap: 9, marginTop: 4, marginBottom: 8 },
  portalSectionIcon: { width: 34, height: 34, borderRadius: 10 },
  portalSectionTitle: { fontSize: 18.5, lineHeight: 23 },
  portalSectionSub: { fontSize: 12, lineHeight: 16, marginTop: 1 },
  portalSectionCard: { borderRadius: 14, padding: 14, marginBottom: 12, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  portalCardTitle: { fontSize: 15, lineHeight: 20 },
  portalCardSub: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  portalCoverageTotal: { fontSize: 22 },
  portalCoverageGrid: { marginTop: 11 },
  portalCoverageTile: { width: '100%', minWidth: 0, minHeight: 104, borderRadius: 13, padding: 9, shadowOpacity: 0.04, shadowRadius: 12 },
  portalClinicTile: { width: '100%', minWidth: 0, minHeight: 112, borderRadius: 13, padding: 9, shadowOpacity: 0.04, shadowRadius: 12 },
  portalTileIcon: { width: 32, height: 32, borderRadius: 10 },
  portalTileValue: { fontSize: 21, lineHeight: 24 },
  portalWeekItem: { width: 108, minHeight: 112, borderRadius: 13, paddingVertical: 10, paddingHorizontal: 9, shadowOpacity: 0.04, shadowRadius: 12 },
  portalOnCallChip: { width: 112, minHeight: 76, borderRadius: 13, padding: 10 },
  portalExportCard: { minHeight: 76, borderRadius: 14, padding: 12, marginBottom: 12, shadowOpacity: 0.05, shadowRadius: 16 },
  dashboardErrorCard: { alignItems: 'center', marginTop: 22, paddingVertical: 28, paddingHorizontal: 20, borderRadius: 24, backgroundColor: '#FFFFFF', borderWidth: 0, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  dashboardErrorIcon: { width: 56, height: 56, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft, marginBottom: 12 },
  dashboardErrorEyebrow: { color: '#B9443A', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.85 },
  dashboardErrorTitle: { color: colors.text, fontSize: 21, lineHeight: 26, fontWeight: '900', marginTop: 4 },
  dashboardErrorText: { color: '#5F6B7C', fontSize: 13.5, fontWeight: '700', lineHeight: 20, textAlign: 'center', marginTop: 7, maxWidth: 460 },
  dashboardRetryButton: { minWidth: 132, minHeight: 48, flexDirection: 'row', gap: 7, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 17, paddingHorizontal: 16 },
  dashboardRetryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },

});
