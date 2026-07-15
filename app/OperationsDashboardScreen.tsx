import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDoc, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, roleKey, ui } from './DutySyncUI';
import DutySyncAdBanner from './DutySyncAdBanner';
import OfficialScheduleExportModal from './OfficialScheduleExportModal';
import {
  defaultCoverageSettings,
  getClinicIdealCount,
  getCoverageMinimumTotal,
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
import { getOperationalShiftSlots, type OperationalShiftCode } from './shiftTiming';
import { loadConfirmedBookingLeaveImpactMap } from './bookingScheduleImpact';
import { isDemoUser } from './demoData';
import { getExactLoadStats, isExactLoadStatsContext, loadStatsContextId } from './loadStatsContext';
import type { MobileSchedulingDisabledNotice } from './mobileSchedulingOperations';
import { classifyScheduleCode, isEducation9DCode } from './scheduleCodeContract';
import {
  buildDashboardContext,
  createDashboardLoadToken,
  dashboardContextKey,
  isCurrentDashboardLoadToken,
} from './dashboard/dashboardContext';
import type { DashboardContext, DashboardLoadToken } from './dashboard/dashboardTypes';
import { createClinicMidnightScheduler, type ClinicMidnightScheduler } from './dashboard/clinicMidnightRollover';
import {
  buildEducationCalendarContext,
  selectEducationCoverageForDate,
  selectEducationOrienteesForCoverageDay,
  selectUniqueEducationStaff,
  type EducationCoverageSelection,
} from './dashboard/educationCalendarContext';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const OWNER_REFRESH_TTL = 10 * 60 * 1000;
const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };
const DASHBOARD_CACHE_SCHEMA_VERSION = 'v4';
const DASHBOARD_SUMMARY_CACHE_KEY = `dutysync:dashboard:summary:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_COVERAGE_CACHE_KEY = `dutysync:dashboard:coverage:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_ONCALL_CACHE_KEY = `dutysync:dashboard:oncall:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_META_CACHE_KEY = `dutysync:dashboard:meta:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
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
const UNAVAILABLE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);
const STAFF_ADJUSTMENT_AREAS = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'ambulatory', 'education'];
const STAFF_ADJUSTMENT_LABELS: Record<string, string> = {
  cc: 'CC',
  gc: 'GC',
  er: 'ER',
  pft: 'PFT Clinic',
  pr: 'PR Clinic',
  bronchoscopy: 'Bronchoscopy Clinic',
  ambulatory: 'Ambulatory Clinic',
  education: 'Education',
};
const ACTIONABLE_SWAP_STATUSES = new Set([
  '',
  'pending',
  'pending_employee',
  'pending_employee_response',
  'pending_b',
  'accepted_by_employee',
  'employee_accepted',
  'pending_operation',
  'pending_operation_approval',
  'pending_operation_review',
]);

type CoverageDay = {
  date: string;
  activeShift: 'day' | 'night';
  dayShift: number;
  nightShift: number;
  ccDay: number;
  ccNight: number;
  gcDay: number;
  gcNight: number;
  erDay: number;
  erNight: number;
  activePftClinic: number;
  activePrClinic: number;
  activeBronchoscopyClinic: number;
  activeAmbulatoryClinic: number;
  racdCoordinator: number;
  educator9D: number;
  ccStaff: number;
  gcStaff: number;
  erStaff: number;
  onDutyStaffDay: OnDutyStaffMember[];
  onDutyStaffNight: OnDutyStaffMember[];
  coverageStaff: OnDutyStaffMember[];
  orienteeStaff: OrienteeStaffMember[];
};

type OnDutyStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  area: string;
  areaLabel?: string;
  category?: string;
  categoryLabel?: string;
  shift: string;
  shiftCode: string;
  shiftLabel?: string;
  date?: string;
  isExcluded?: boolean;
  adjustmentStatus?: 'excluded' | 'manual' | 'transferred';
};

type QuickCodeChangeTarget = {
  key: string;
  area: string;
  areaLabel: string;
  code: string;
  label: string;
};

type OrienteeStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  sourceRosterType?: string;
  sourceCoverageDocId?: string;
  coverageDocumentId?: string;
  orienteeCode: string;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
  sourceShift?: string;
  date?: string;
  sourceSheetName?: string;
  derivedTargetTrainerCode?: string;
  targetResolutionType?: string;
  specialTargetCode?: string;
  orienteeMetadataNumber?: string;
  targetCategory?: string;
  targetDurationHours?: number | null;
  orienteeUnassigned?: boolean;
  shiftCode?: string;
  shiftLabel?: string;
};


type OrienteeManualAssignment = {
  id?: string;
  date: string;
  status?: string;
  orienteeKey: string;
  orienteeName?: string;
  orienteeCode?: string;
  orienteeEmployeeId?: string;
  orienteeEmployeeIdNormalized?: string;
  sourceArea?: string;
  targetArea?: string;
  targetShift?: string;
  trainerEmployeeId?: string;
  trainerEmployeeIdNormalized?: string;
  trainerName?: string;
  trainerShiftCode?: string;
  trainerArea?: string;
  assignedBy?: string;
  assignedByName?: string;
  assignedAt?: any;
};

type OrienteeDetailRow = {
  key: string;
  orienteeName: string;
  orienteeCode: string;
  sourceArea: string;
  areaLabel: string;
  targetArea: string;
  targetAreaLabel: string;
  targetShift: string;
  targetShiftLabel: string;
  trainerNumber?: string;
  trainerName: string;
  trainerCode: string;
  trainerEmployeeId?: string;
  hasTrainer: boolean;
  status: 'matched' | 'manual' | 'unmatched' | 'unassigned';
  reason: string;
  entry: OrienteeStaffMember;
  manualAssignment?: OrienteeManualAssignment;
};

type TrainerCandidate = OnDutyStaffMember & {
  __suggestedTrainer?: boolean;
  __currentTrainer?: boolean;
};

type LoadStatsGroupSummary = {
  group: 'cc' | 'gc' | 'er' | 'clinics';
  date: string;
  shift: string;
  totalHours: number;
  totalRequiredStaff: number;
  totalPatients?: number;
  updatedAt?: any;
  updatedBy?: string;
  updatedByName?: string;
  areas: Record<string, { hours?: number; requiredStaff?: number; patientCount?: number }>;
};

type StaffAdjustmentDoc = {
  rosterUploadId?: string;
  excluded?: Record<string, Record<string, any>>;
  added?: Record<string, Record<string, any>>;
  transfers?: Record<string, any>;
};

type DashboardEventImpact = {
  id: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  startDate: string;
  endDate: string;
  affectedDates: string[];
  shift: string;
  area: string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
};

type SelectedCoverageTile = {
  title: string;
  area: string;
  shift: string;
  value: number;
  ideal: number;
  date: string;
  staff: OnDutyStaffMember[];
  allShiftStaff?: OnDutyStaffMember[];
  coverageDay?: CoverageDay;
  orienteeStaff?: OrienteeStaffMember[];
  rosterCount?: number;
  adjustmentDelta?: number;
  loadStats?: LoadStatsGroupSummary | null;
  minimumCoverage?: number;
  needByHours?: number | null;
  finalNeed?: number;
  gap?: number;
  idealLabel?: string;
};

type CoverageShiftKey = 'day' | 'night';

type CoverageAdjustChangeHandler = (nextSelected?: SelectedCoverageTile | null) => void;

export default function OperationsDashboardScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const demo = isDemoUser(user);
  const isOwnerUser = roleKey(user?.role) === 'owner';
  const refreshCooldownMs = isOwnerUser ? OWNER_REFRESH_TTL : TWO_HOURS;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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
  const latestDashboardLoadRef = useRef<DashboardLoadToken>({ id: 0, contextKey: '', context: dashboardContext });
  const clinicMidnightSchedulerRef = useRef<ClinicMidnightScheduler | null>(null);
  const lastValidSummaryRef = useRef<{ contextKey: string; summary: any } | null>(null);
  const canExportOfficialSchedule = ['owner', 'operation'].includes(roleKey(user?.role));

  const mobileSchedulingDisabledNotice = route?.params?.mobileSchedulingDisabledNotice as MobileSchedulingDisabledNotice | undefined;
  const shownMobileSchedulingNoticeRef = useRef<string | null>(null);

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
    if (demo) {
      loadDemoDashboard();
      const unsubscribe = navigation?.addListener?.('focus', () => loadDemoDashboard());
      return unsubscribe;
    }
    loadDashboard();
    const unsubscribe = navigation?.addListener?.('focus', () => loadDashboard());
    return unsubscribe;
  }, [navigation, demo, user?.employeeId, user?.id, user?.email, user?.role]);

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

  const liveEventDatesKey = useMemo(() => {
    const dates = uniqueStrings([
      summary?.todayCoverage?.date,
      summary?.nextCoverage?.date,
      ...(Array.isArray(summary?.weeklyCoverage) ? summary.weeklyCoverage.map((day: CoverageDay) => day?.date) : []),
    ]).filter(isIsoDate);
    return dates.join('|');
  }, [summary?.todayCoverage?.date, summary?.nextCoverage?.date, summary?.weeklyCoverage]);

  useEffect(() => {
    if (demo) return undefined;
    const dates = liveEventDatesKey.split('|').filter(isIsoDate);
    if (!dates.length) return undefined;

    const initialized = new Set<string>();
    const unsubscribers = dates.map((date) => onSnapshot(
      query(
        collection(db, 'shiftEvents'),
        where('affectedDates', 'array-contains', date),
        where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
        limit(120),
      ),
      () => {
        if (!initialized.has(date)) {
          initialized.add(date);
          return;
        }
        void loadDashboard(true, true);
      },
      (error) => console.log('Dashboard live event listener error:', error),
    ));

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe?.());
  }, [demo, liveEventDatesKey]);

  function selectCoverageTile(tile: SelectedCoverageTile | null) {
    selectedCoverageTileRef.current = tile;
    setSelectedCoverageTile(tile);
    setDashboardContext((current) => {
      const selectedShift = normalizeDashboardShift(tile?.coverageDay?.activeShift || tile?.shift) || current.currentSlot.shift;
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
    const selectedShift = normalizeDashboardShift(
      selectedTile?.coverageDay?.activeShift || selectedTile?.shift,
    );
    return buildDashboardContext({
      now,
      selectedDateKey: isIsoDate(selectedTile?.date) ? selectedTile?.date : undefined,
      selectedShift: selectedShift || undefined,
      userRole: roleKey(user?.role),
    });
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

  async function loadDashboard(force = false, bypassCooldown = false, capturedNow = new Date()) {
    const loadContext = buildLoadContext(capturedNow);
    const slotsForLoad = operationalSlotsFromDashboardContext(loadContext);
    const contextKey = dashboardContextKey(loadContext);
    const requestKey = `${contextKey}:${force || bypassCooldown ? 'force' : 'normal'}`;
    const existingLoad = inFlightDashboardLoadRef.current;
    if (existingLoad?.key === requestKey) {
      await existingLoad.promise;
      return;
    }

    const token = createDashboardLoadToken(latestDashboardLoadRef.current.id, loadContext);
    latestDashboardLoadRef.current = token;
    setDashboardContext(loadContext);

    const promise = runDashboardLoad(force, bypassCooldown, slotsForLoad, token);
    inFlightDashboardLoadRef.current = { key: requestKey, promise };
    try {
      await promise;
    } finally {
      if (inFlightDashboardLoadRef.current?.promise === promise) {
        inFlightDashboardLoadRef.current = null;
      }
    }
  }

  async function runDashboardLoad(force: boolean, bypassCooldown: boolean, slotsForLoad: ReturnType<typeof getOperationalShiftSlots>, token: DashboardLoadToken) {
    const { context: loadContext, contextKey } = token;
    const isCurrentRequest = () => isCurrentDashboardLoadToken(latestDashboardLoadRef.current, token);
    const commitValidSummary = (nextSummary: any) => {
      if (!isCurrentRequest()) return false;
      lastValidSummaryRef.current = { contextKey, summary: nextSummary };
      setSummary(nextSummary);
      return true;
    };

    try {
      if (demo) {
        if (isCurrentRequest()) loadDemoDashboard(loadContext);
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
      } else {
        if (isCurrentRequest()) setLoading(true);
      }

      const meta = await readDashboardMeta(user);
      const canHitServer = bypassCooldown || !hasUsableSummaryCache || shouldHitServer({ isOwnerUser, force, meta, refreshCooldownMs });

      if (!canHitServer) {
        const [scheduleStatus, liveRequestsSnapshot] = await Promise.all([
          loadScheduleStatus(),
          loadLiveRequestsSnapshot(usableCachedSummary.requestsSnapshot),
        ]);
        const nextCachedSummary = {
          ...usableCachedSummary,
          scheduleStatus,
          requestsSnapshot: liveRequestsSnapshot,
        };
        commitValidSummary(nextCachedSummary);
        if (isCurrentRequest()) await writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextCachedSummary);
        return;
      }

      const scheduleStatus = await loadScheduleStatus();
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
        const baseTodayCoverage = normalizeCoverageDay(usableCachedSummary.todayCoverage, currentSlot.date, currentSlot.shift);
        const baseNextCoverage = normalizeCoverageDay(usableCachedSummary.nextCoverage, nextSlot.date, nextSlot.shift);
        const cachedWeeklyCoverage = Array.isArray(usableCachedSummary.weeklyCoverage)
          ? usableCachedSummary.weeklyCoverage.map((day: any) => normalizeCoverageDay(day, day?.date || loadContext.riyadhCalendarDateKey))
          : [baseTodayCoverage];
        const eventDates = uniqueStrings([baseTodayCoverage.date, baseNextCoverage.date, ...cachedWeeklyCoverage.map((day: CoverageDay) => day.date)]);
        const [loadStatsByContext, eventImpactsByDate] = await Promise.all([
          loadLoadStatsForCoverageBlocks([currentSlot, nextSlot]),
          loadActiveEventImpactMap(eventDates),
        ]);
        const liveRequestsSnapshot = await loadLiveRequestsSnapshot(usableCachedSummary.requestsSnapshot);
        const adjustedTodayCoverage = applyEventImpactsToCoverageDay(baseTodayCoverage, eventImpactsByDate[baseTodayCoverage.date] || []);
        const adjustedNextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
        const adjustedWeeklyCoverage = cachedWeeklyCoverage.map((day: CoverageDay) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
        const nextSummary = {
          ...usableCachedSummary,
          todayCoverage: adjustedTodayCoverage,
          nextCoverage: adjustedNextCoverage,
          weeklyCoverage: adjustedWeeklyCoverage,
          loadStatsByContext,
          staffAdjustmentsToday: {},
          requestsSnapshot: liveRequestsSnapshot,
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
        return;
      }

      const [summarySnap, coverageSnap, weeklyCoverage, nextOnCall] = await Promise.all([
        getDoc(doc(db, 'summaries', 'dashboard_current')),
        getDoc(doc(db, 'settings', 'coverage')),
        loadWeeklyRosterCoverage(loadContext),
        loadOnCallForwardWeek(loadContext),
      ]);

      const { current: baseTodayCoverage, next: baseNextCoverage } = await loadOperationalCoveragePair(loadContext);
      const eventDates = uniqueStrings([baseTodayCoverage.date, baseNextCoverage.date, ...weeklyCoverage.map((day) => day.date)]);
      const [loadStatsByContext, eventImpactsByDate] = await Promise.all([
        loadLoadStatsForCoverageBlocks([slotsForLoad.current, slotsForLoad.next]),
        loadActiveEventImpactMap(eventDates),
      ]);
      const liveRequestsSnapshot = await loadLiveRequestsSnapshot(summarySnap.exists() ? (summarySnap.data() as any)?.requestsSnapshot : cachedSummary?.requestsSnapshot);
      const adjustedWeeklyCoverage = weeklyCoverage.map((day) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
      const todayCoverage = applyEventImpactsToCoverageDay(baseTodayCoverage, eventImpactsByDate[baseTodayCoverage.date] || []);
      const nextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
      const baseSummary = {
        ...fallbackSummary(loadContext),
        ...(usableCachedSummary && typeof usableCachedSummary === 'object' ? usableCachedSummary : {}),
        ...(summarySnap.exists() ? summarySnap.data() : {}),
      };
      const nextSummary = {
        ...baseSummary,
        todayCoverage,
        nextCoverage,
        weeklyCoverage: adjustedWeeklyCoverage,
        loadStatsByContext,
        staffAdjustmentsToday: {},
        requestsSnapshot: liveRequestsSnapshot,
        scheduleStatus,
        coverageSource: 'rosterDailyCoverage',
        lastRefreshAt: loadContext.capturedAtIso,
      };
      const nextCoverageSettings = normalizeCoverageSettings(coverageSnap.exists() ? coverageSnap.data() : null);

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
          writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),
        ]);
      }
    } catch (error) {
      console.log('Dashboard load error:', error);
      const [cachedSummary, cachedCoverage, cachedOnCall] = await Promise.all([
        readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),
        readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),
        readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),
      ]);
      const usableCachedSummary = summaryMatchesOperationalSlots(cachedSummary, slotsForLoad) ? cachedSummary : null;
      const fallbackValidSummary = usableCachedSummary || (lastValidSummaryRef.current?.contextKey === contextKey ? lastValidSummaryRef.current.summary : null);
      if (fallbackValidSummary) {
        commitValidSummary(fallbackValidSummary);
        if (isCurrentRequest()) setLoading(false);
      } else if (isCurrentRequest()) {
        setLoading(true);
      }
      if (cachedCoverage && isCurrentRequest()) setCoverage(cachedCoverage);
      if (Array.isArray(cachedOnCall) && isCurrentRequest()) setOnCallWeek(cachedOnCall);
    } finally {
      if (isCurrentRequest() && lastValidSummaryRef.current?.contextKey === contextKey) setLoading(false);
    }
  }

  const data = summary || fallbackSummary(dashboardContext);
  const c = coverage || fallbackCoverageSettings();
  const { current: currentSlot, next: nextSlot } = operationalSlotsFromDashboardContext(dashboardContext);
  const currentCoverageShift = getCoverageShiftFromSlot(currentSlot.shift);
  const nextCoverageShift = getCoverageShiftFromSlot(nextSlot.shift);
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
    }
  }, [educationCalendarContext.todayDateKey, educationCalendarContext.tomorrowDateKey]);

  const weeklySharedMax = useMemo(
    () => weeklyCoverage.reduce((maxValue, item) => Math.max(maxValue, safeNumber(item.dayShift), safeNumber(item.nightShift)), 1),
    [weeklyCoverage],
  );

  const shiftCoverageBlocks = useMemo(() => {
    return getCoverageSectionsOrdered(
      buildCoverageShiftBlock(today, currentCoverageShift, c, data.loadStatsByContext, 'current'),
      buildCoverageShiftBlock(nextCoverage, nextCoverageShift, c, data.loadStatsByContext, 'next'),
    );
  }, [today, nextCoverage, currentCoverageShift, nextCoverageShift, c, data.loadStatsByContext]);

  const activeShift = currentCoverageShift === 'night' ? 'Night' : 'Day';
  const totalActive = getCoverageTotalForShift(today, currentCoverageShift);
  const dayMetricCoverage = currentCoverageShift === 'day' ? today : nextCoverageShift === 'day' ? nextCoverage : today;
  const nightMetricCoverage = currentCoverageShift === 'night' ? today : nextCoverageShift === 'night' ? nextCoverage : today;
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
    try {
      setRefreshing(true);
      await loadDashboard(true);
    } catch (error) {
      console.log('Dashboard refresh error:', error);
      Alert.alert('Error', 'Could not refresh dashboard.');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader title="Dashboard" subtitle="Operations Overview" user={user} />
        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 60 }} />
        ) : (
          <>
            <View style={s.liveCard}>
              <View style={s.liveTop}>
                <View>
                  <Text style={s.kicker}>RCA</Text>
                  <Text style={s.liveTitle}>Live Dashboard</Text>
                </View>
                <TouchableOpacity style={[s.refreshOrb, !canRefresh && s.refreshOrbDisabled]} onPress={refreshData} disabled={refreshing || !canRefresh} hitSlop={HIT_SLOP_10}>
                  {refreshing ? <ActivityIndicator color="#fff" /> : <Ionicons name="refresh" size={28} color="#fff" />}
                </TouchableOpacity>
              </View>

              <View style={s.shiftPillRow}>
                <View style={s.shiftPill}>
                  <Ionicons name={currentCoverageShift === 'night' ? 'moon-outline' : 'sunny-outline'} size={18} color="#FFD577" />
                  <Text style={s.shiftPillText}>{activeShift} Shift</Text>
                </View>
                <Text style={s.liveDate}>{formatShortDate(today.date)}</Text>
              </View>

              <View style={s.heroMetrics}>
                <HeroMetric icon="sunny-outline" label="Day" value={dayMetricCoverage.dayShift} />
                <HeroMetric icon="moon-outline" label="Night" value={nightMetricCoverage.nightShift} />
              </View>

              <View style={s.liveFoot}>
                <Ionicons name="time-outline" size={17} color="rgba(255,255,255,0.72)" />
                <Text style={s.liveFootText}>
                  Last: {lastRefreshDate ? formatDateTime(lastRefreshDate) : 'Not available'} {nextRefresh ? `- Next: ${formatTime(nextRefresh)}` : '- Refresh ready'}
                </Text>
              </View>
            </View>

            <SectionHeader icon="pulse-outline" title="Coverage" subtitle="Active shift appears first" />
            <PremiumCard style={s.sectionCard}>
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

            <SectionHeader icon="analytics-outline" title="Weekly View" subtitle="7 days forward" />
            <PremiumCard style={s.sectionCard}>
              <View style={s.weekHeader}>
                <View>
                </View>
                <Text style={s.bigNumber}>{totalActive}</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.weekGraph}>
                {weeklyCoverage.map((item) => (
                  <WeeklyBar key={item.date} item={item} maxValue={weeklySharedMax} />
                ))}
              </ScrollView>
            </PremiumCard>

            <SectionHeader icon="heart-outline" title="Clinics" subtitle="Next clinic days" />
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

            <SectionHeader icon="school-outline" title="Education" subtitle="Educator coverage" />
            <PremiumCard style={s.sectionCard}>
              <View style={s.educationRow}>
                <ClinicTile
                  icon="school-outline"
                  title="Today 9D"
                  label="Education"
                  value={todayEducationTile.value}
                  ideal={getEducationIdealCount(c)}
                  staffCount={todayEducationTile.value}
                  orienteeCount={todayEducationTile.orienteeStaff?.length || 0}
                  onPress={() => selectCoverageTile(todayEducationTile)}
                />
                <ClinicTile
                  icon="calendar-number-outline"
                  title="Tomorrow 9D"
                  label="Education"
                  value={tomorrowEducationTile.value}
                  ideal={getEducationIdealCount(c)}
                  staffCount={tomorrowEducationTile.value}
                  orienteeCount={tomorrowEducationTile.orienteeStaff?.length || 0}
                  onPress={() => selectCoverageTile(tomorrowEducationTile)}
                />
              </View>
            </PremiumCard>

            <SectionHeader icon="call-outline" title="On-call This Week" subtitle="7 days forward" />
            <PremiumCard style={s.sectionCard}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.onCallRail}>
                {onCallWeek.length ? onCallWeek.map((item) => <OnCallChip key={item.date} item={item} />) : (
                  <Text style={s.emptyText}>Upload Admin-On Call schedule to show this week's on-call.</Text>
                )}
              </ScrollView>
            </PremiumCard>

            <SectionHeader icon="swap-horizontal-outline" title="Requests" subtitle="Request and swap movement" />
            <PremiumCard style={s.sectionCard}>
              <View style={s.requestGrid}>
                <RequestStat title="Pending" value={data.requestsSnapshot?.pending ?? 0} color={colors.amber} />
                <RequestStat title="Approved" value={data.requestsSnapshot?.approved ?? 0} color={colors.sage} />
                <RequestStat title="Rejected" value={data.requestsSnapshot?.rejected ?? 0} color={colors.coral} />
                <RequestStat title="Swap" value={data.requestsSnapshot?.shiftSwapRequests ?? 0} color={colors.purple} />
              </View>
              <StatusBarRow data={data.requestsSnapshot || {}} />
            </PremiumCard>

            <SectionHeader icon="cloud-done-outline" title="Schedule Status" subtitle="Latest imported schedule data" />
            <PremiumCard style={s.sectionCard}>
              <FieldRow label="Last Upload" value={data.scheduleStatus?.lastUpload || 'Not available'} />
              <FieldRow label="Uploaded By" value={data.scheduleStatus?.uploadedBy || 'Not available'} />
              <FieldRow label="Covered Period" value={data.scheduleStatus?.coveredPeriod || 'Not available'} />
              <FieldRow label="Total Employees" value={data.scheduleStatus?.totalEmployees || 'Not available'} />
              <FieldRow label="Total Orientees" value={data.scheduleStatus?.totalOrientees || '0'} />
              <FieldRow label="Total Synced" value={data.scheduleStatus?.totalSynced || data.scheduleStatus?.totalEmployees || 'Not available'} />
            </PremiumCard>

            <DutySyncAdBanner placement="dashboard" />

            {canExportOfficialSchedule && (
              <>
                <SectionHeader icon="document-text-outline" title="Official Schedule Export" subtitle="PDF package with signatures" />
                <TouchableOpacity style={s.exportCard} onPress={() => setOfficialExportVisible(true)} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
                  <View style={s.exportIcon}>
                    <Ionicons name="document-text-outline" size={24} color={colors.coral} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.exportTitle}>Export Official Schedule</Text>
                    <Text style={s.exportSub}>A4 landscape PDF with prepared and approved signature blocks.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={22} color={colors.mutedText} />
                </TouchableOpacity>
              </>
            )}

          </>
        )}
        <CoverageStaffModal
          selected={selectedCoverageTile}
          user={user}
          navigation={navigation}
          rosterUploadId={data.scheduleStatus?.rosterUploadId || ''}
          settings={c}
          onChanged={(nextSelected) => {
            if (nextSelected) {
              selectCoverageTile(nextSelected);
              setSummary((prev: any) => mergeSelectedTileIntoSummary(prev || fallbackSummary(dashboardContext), nextSelected));
            }
            void loadDashboard(true, true);
          }}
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

async function loadWeeklyRosterCoverage(context: DashboardContext) {
  const slots = operationalSlotsFromDashboardContext(context);
  const startDate = parseIsoDateLocal(slots.current.date);
  const dates = Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(startDate, index)));
  const docsByDate = await loadCoverageDocsByDates(dates);

  return dates.map((date) => {
    const docs = docsByDate[date] || COVERAGE_TYPES.map((type) => ({ rosterType: type }));
    return buildCoverageDay(date, docs, undefined, context);
  });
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

async function loadActiveEventImpactMap(dates: string[]) {
  const uniqueDates = uniqueStrings(dates).filter(isIsoDate);
  const result: Record<string, DashboardEventImpact[]> = {};
  uniqueDates.forEach((date) => { result[date] = []; });
  if (!uniqueDates.length) return result;

  const bookingImpactsByDate = await loadConfirmedBookingLeaveImpactMap(uniqueDates);
  await Promise.all(uniqueDates.map(async (date) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'shiftEvents'),
        where('affectedDates', 'array-contains', date),
        where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
        limit(120),
      ));
      result[date] = [
        ...snap.docs
          .map((docSnap) => normalizeDashboardEventImpact(docSnap.id, docSnap.data()))
          .filter((event) => eventAppliesOnDate(event, date)),
        ...((bookingImpactsByDate[date] || []) as DashboardEventImpact[]),
      ];
    } catch (error) {
      console.log('Dashboard event impact load error:', error);
      result[date] = [...((bookingImpactsByDate[date] || []) as DashboardEventImpact[])];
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
    area: normalizeEventArea(raw?.area),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
  };
}

function eventAppliesOnDate(event: DashboardEventImpact, date: string) {
  if (!ACTIVE_EVENT_IMPACT_STATUSES.includes(event.status)) return false;
  if (event.affectedDates.includes(date)) return true;
  return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
}

function normalizeEventArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  return area;
}

async function loadOperationalCoveragePair(context: DashboardContext) {
  const slots = operationalSlotsFromDashboardContext(context);
  const docsByDate = await loadCoverageDocsByDates([slots.current.date, slots.next.date]);
  return {
    current: buildCoverageDay(slots.current.date, docsByDate[slots.current.date] || [], slots.current.shift, context),
    next: buildCoverageDay(slots.next.date, docsByDate[slots.next.date] || [], slots.next.shift, context),
  };
}

function buildCoverageDay(date: string, docs: any[], forcedShift: OperationalShiftCode | undefined, context: DashboardContext): CoverageDay {
  const slots = operationalSlotsFromDashboardContext(context);
  const activeShift = forcedShift
    ? forcedShift.toLowerCase() as 'day' | 'night'
    : date === slots.current.date
      ? (slots.current.shift === 'NIGHT' ? 'night' : 'day')
      : 'day';
  const ccDay = sumDocs(docs, ['ccDay']);
  const ccNight = sumDocs(docs, ['ccNight']);
  const gcDay = sumDocs(docs, ['gcDay']);
  const gcNight = sumDocs(docs, ['gcNight']);
  const erDay = sumDocs(docs, ['erDay']);
  const erNight = sumDocs(docs, ['erNight']);

  return {
    date,
    activeShift,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    activePftClinic: sumDocs(docs, ['activePftClinic']),
    activePrClinic: sumDocs(docs, ['activePrClinic']),
    activeBronchoscopyClinic: sumDocs(docs, ['activeBronchoscopyClinic']),
    activeAmbulatoryClinic: sumDocs(docs, ['activeAmbulatoryClinic']),
    racdCoordinator: sumDocs(docs, ['racdCoordinator']),
    educator9D: sumDocs(docs, ['educator9D']),
    ccStaff: activeShift === 'night' ? ccNight : ccDay,
    gcStaff: activeShift === 'night' ? gcNight : gcDay,
    erStaff: activeShift === 'night' ? erNight : erDay,
    onDutyStaffDay: collectOnDutyStaff(docs, 'day'),
    onDutyStaffNight: collectOnDutyStaff(docs, 'night'),
    coverageStaff: collectCoverageStaff(docs),
    orienteeStaff: collectOrienteeStaff(docs),
  };
}

function applyEventImpactsToCoverageDay(day: CoverageDay, events: DashboardEventImpact[]) {
  const normalized = normalizeCoverageDay(day);
  if (!events.length) return normalized;

  const dayStaff = [...normalized.onDutyStaffDay];
  const nightStaff = [...normalized.onDutyStaffNight];
  const coverageStaff = [...normalized.coverageStaff];
  const consumedUnavailableEvents = new Set<string>();

  events.forEach((event) => {
    if (!eventAppliesOnDate(event, normalized.date)) return;
    const shift = normalizeDashboardShift(event.shift);
    if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === 'code_change')) return;

    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      const eventKey = eventImpactPersonKey(event, normalized.date, shift || 'any');
      if (consumedUnavailableEvents.has(eventKey)) return;
      consumedUnavailableEvents.add(eventKey);
      if (shift === 'night') removeEventEmployee(nightStaff, event);
      else if (shift === 'day') removeEventEmployee(dayStaff, event);
      else {
        removeEventEmployee(dayStaff, event);
        removeEventEmployee(nightStaff, event);
      }
      removeEventEmployee(coverageStaff, event);
      return;
    }

    if (event.eventType === 'code_change') {
      const sourceList = shift === 'night' ? nightStaff : dayStaff;
      const member = takeEventEmployee(sourceList, event) || takeEventEmployee(coverageStaff, event);
      if (!member) return;
      const nextCode = event.newShiftCode || event.code || member.shiftCode;
      const nextArea = event.area || inferAreaFromShiftCode(nextCode, member.area);
      const updated: OnDutyStaffMember = {
        ...member,
        area: nextArea,
        areaLabel: nextArea.toUpperCase(),
        category: isClinicArea(nextArea) ? nextArea : member.category,
        categoryLabel: isClinicArea(nextArea) ? nextArea.toUpperCase() : member.categoryLabel,
        shift,
        shiftCode: nextCode,
        shiftLabel: `${nextCode} ${event.eventTypeLabel || 'Code Change'}`.trim(),
      };
      (isClinicArea(nextArea) ? coverageStaff : sourceList).push(updated);
      return;
    }

    if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
      const nextArea = event.area || inferAreaFromShiftCode(event.code, '');
      if (!nextArea) return;
      const member: OnDutyStaffMember = {
        employeeId: event.employeeId || event.employeeIdNormalized,
        employeeIdNormalized: event.employeeIdNormalized || normalizeAdjustmentEmployeeId(event.employeeId),
        employeeName: event.employeeName || 'Employee',
        rosterType: 'event',
        area: nextArea,
        areaLabel: nextArea.toUpperCase(),
        category: isClinicArea(nextArea) ? nextArea : undefined,
        categoryLabel: isClinicArea(nextArea) ? nextArea.toUpperCase() : undefined,
        shift,
        shiftCode: event.code || event.eventTypeLabel,
        shiftLabel: event.eventTypeLabel,
        adjustmentStatus: 'manual',
      };
      (isClinicArea(nextArea) ? coverageStaff : (shift === 'night' ? nightStaff : dayStaff)).push(member);
    }
  });

  return recalculateCoverageDay({
    ...normalized,
    onDutyStaffDay: sortStaffMembers(deduplicateStaff(dayStaff)),
    onDutyStaffNight: sortStaffMembers(deduplicateStaff(nightStaff)),
    coverageStaff: sortStaffMembers(deduplicateStaff(coverageStaff)),
  });
}

function recalculateCoverageDay(day: CoverageDay): CoverageDay {
  const ccDay = countArea(day.onDutyStaffDay, 'cc');
  const ccNight = countArea(day.onDutyStaffNight, 'cc');
  const gcDay = countArea(day.onDutyStaffDay, 'gc');
  const gcNight = countArea(day.onDutyStaffNight, 'gc');
  const erDay = countArea(day.onDutyStaffDay, 'er');
  const erNight = countArea(day.onDutyStaffNight, 'er');
  return {
    ...day,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === 'night' ? ccNight : ccDay,
    gcStaff: day.activeShift === 'night' ? gcNight : gcDay,
    erStaff: day.activeShift === 'night' ? erNight : erDay,
    activePftClinic: countCoverageArea(day.coverageStaff, 'pft'),
    activePrClinic: countCoverageArea(day.coverageStaff, 'pr'),
    activeBronchoscopyClinic: countCoverageArea(day.coverageStaff, 'bronchoscopy'),
    activeAmbulatoryClinic: countCoverageArea(day.coverageStaff, 'ambulatory'),
    educator9D: countEducator9D(day.coverageStaff),
  };
}

function normalizeDashboardShift(value: any): 'day' | 'night' | '' {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

function eventMatchesMember(member: OnDutyStaffMember, event: DashboardEventImpact) {
  const eventId = event.employeeIdNormalized || normalizeAdjustmentEmployeeId(event.employeeId);
  const memberId = normalizeAdjustmentEmployeeId(member.employeeIdNormalized || member.employeeId);
  if (eventId && memberId && eventId === memberId) return true;
  if (eventId) return false;
  const eventCode = String(event.originalShiftCode || '').trim().toUpperCase();
  if (eventCode && String(member.shiftCode || '').trim().toUpperCase() === eventCode) return true;
  return false;
}

function eventImpactPersonKey(event: DashboardEventImpact, date: string, shift: string) {
  const id = event.employeeIdNormalized || normalizeAdjustmentEmployeeId(event.employeeId);
  const code = String(event.originalShiftCode || event.code || '').trim().toUpperCase();
  return `${date}|${shift}|${id || code || event.id}`;
}

function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index >= 0) list.splice(index, 1);
}

function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}

function inferAreaFromShiftCode(code: any, fallback: string) {
  const base = normalizeEventArea(fallback);
  const result = classifyScheduleCode(code, { rosterType: base });
  if (['cc', 'gc', 'er', 'ambulatory', 'education'].includes(String(result.area || ''))) return result.area || base || '';
  return base || '';
}

function isClinicArea(area: string) {
  return ['pft', 'pr', 'bronchoscopy', 'ambulatory', 'educator9d', 'education'].includes(String(area || '').toLowerCase());
}

function deduplicateStaff(staff: OnDutyStaffMember[]) {
  const seen = new Set<string>();
  return staff.filter((member) => {
    const key = staffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sortStaffMembers(staff: OnDutyStaffMember[]) {
  return [...staff].sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function collectOnDutyStaff(docs: any[], shift: 'day' | 'night') {
  const field = shift === 'night' ? 'onDutyStaffNight' : 'onDutyStaffDay';
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((doc) => {
    const list = Array.isArray(doc?.[field]) ? doc[field] : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const area = String(item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !area || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${area}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || doc?.rosterType || '').trim(),
        area,
        areaLabel: area.toUpperCase(),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || doc?.date || '').trim(),
      });
    });
  });
  return staff.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function collectCoverageStaff(docs: any[]) {
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((doc) => {
    const list = Array.isArray(doc?.coverageStaff) ? doc.coverageStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const category = String(item?.category || item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !category || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${category}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || doc?.rosterType || '').trim(),
        area: String(item?.area || category).trim().toLowerCase(),
        areaLabel: String(item?.areaLabel || item?.area || category).trim().toUpperCase(),
        category,
        categoryLabel: String(item?.categoryLabel || category).trim(),
        shift: String(item?.shift || '').trim(),
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || doc?.date || '').trim(),
      });
    });
  });
  return staff.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function collectOrienteeStaff(docs: any[]) {
  const seen = new Set<string>();
  const staff: OrienteeStaffMember[] = [];
  docs.forEach((doc) => {
    const list = Array.isArray(doc?.orienteeStaff) ? doc.orienteeStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const orienteeCode = String(item?.orienteeCode || item?.shiftCode || '').trim().toUpperCase();
      if (!employeeName || !orienteeCode) return;
      const key = [
        employeeId || employeeName,
        orienteeCode,
        String(item?.trainerRosterType || item?.targetArea || '').trim().toLowerCase(),
        String(item?.trainerShift || item?.targetShift || '').trim().toLowerCase(),
      ].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || '').trim().toLowerCase(),
        sourceRosterType: String(item?.sourceRosterType || doc?.rosterType || '').trim().toLowerCase(),
        sourceCoverageDocId: String(item?.sourceCoverageDocId || item?.coverageDocumentId || doc?.coverageDocumentId || doc?.id || '').trim(),
        coverageDocumentId: String(item?.coverageDocumentId || item?.sourceCoverageDocId || doc?.coverageDocumentId || doc?.id || '').trim(),
        orienteeCode,
        trainerNumber: String(item?.trainerNumber || '').trim(),
        trainerScope: String(item?.trainerScope || '').trim().toLowerCase(),
        trainerRosterType: String(item?.trainerRosterType || '').trim().toLowerCase(),
        trainerShift: String(item?.trainerShift || '').trim().toLowerCase(),
        targetArea: String(item?.targetArea || '').trim().toLowerCase(),
        targetShift: String(item?.targetShift || '').trim().toLowerCase(),
        sourceShift: String(item?.sourceShift || item?.shift || doc?.shift || '').trim().toLowerCase(),
        date: String(item?.date || doc?.date || '').trim(),
        sourceSheetName: String(item?.sourceSheetName || '').trim(),
        derivedTargetTrainerCode: String(item?.derivedTargetTrainerCode || '').trim().toUpperCase(),
        targetResolutionType: String(item?.targetResolutionType || '').trim(),
        specialTargetCode: String(item?.specialTargetCode || '').trim().toUpperCase(),
        orienteeMetadataNumber: String(item?.orienteeMetadataNumber || '').trim(),
        targetCategory: String(item?.targetCategory || '').trim(),
        targetDurationHours: item?.targetDurationHours == null || item?.targetDurationHours === ''
          ? null
          : Number.isFinite(Number(item.targetDurationHours)) ? Number(item.targetDurationHours) : null,
        orienteeUnassigned: item?.orienteeUnassigned === true,
        shiftCode: String(item?.shiftCode || '').trim(),
        shiftLabel: String(item?.shiftLabel || '').trim(),
      });
    });
  });
  return staff.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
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

function getCoverageShiftFromSlot(shift: OperationalShiftCode): CoverageShiftKey {
  return shift === 'NIGHT' ? 'night' : 'day';
}

function getCoverageTitleForShift(shift: CoverageShiftKey) {
  return shift === 'night' ? 'Night Shift Coverage' : 'Day Shift Coverage';
}

function getCoverageTotalForShift(day: CoverageDay, shift: CoverageShiftKey) {
  return shift === 'night' ? safeNumber(day.nightShift) : safeNumber(day.dayShift);
}

function getCoverageAreaValue(day: CoverageDay, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey) {
  if (area === 'cc') return shift === 'night' ? safeNumber(day.ccNight) : safeNumber(day.ccDay);
  if (area === 'gc') return shift === 'night' ? safeNumber(day.gcNight) : safeNumber(day.gcDay);
  return shift === 'night' ? safeNumber(day.erNight) : safeNumber(day.erDay);
}

function getCoverageLoadStats(loadStatsByContext: any, date: string, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey): LoadStatsGroupSummary | null {
  const shiftKey = shift === 'night' ? 'NIGHT' : 'DAY';
  return getExactLoadStats<LoadStatsGroupSummary>(loadStatsByContext, { date, shift: shiftKey, group: area });
}

function buildCoverageShiftBlock(day: CoverageDay, shift: CoverageShiftKey, coverageSettings: any, loadStatsByContext: any, keyPrefix: string) {
  return {
    key: `${keyPrefix}-${day.date}-${shift}`,
    date: day.date,
    shift,
    title: getCoverageTitleForShift(shift),
    total: getCoverageTotalForShift(day, shift),
    items: [
      makeCoverageTileItem('CC Staff', 'cc', shift, getCoverageAreaValue(day, 'cc', shift), getCoverageMinimumTotal(coverageSettings, 'cc', shift), 'medical-outline', day, getCoverageLoadStats(loadStatsByContext, day.date, 'cc', shift)),
      makeCoverageTileItem('GC Staff', 'gc', shift, getCoverageAreaValue(day, 'gc', shift), getCoverageMinimumTotal(coverageSettings, 'gc', shift), 'people-outline', day, getCoverageLoadStats(loadStatsByContext, day.date, 'gc', shift)),
      makeCoverageTileItem('ER Staff', 'er', shift, getCoverageAreaValue(day, 'er', shift), getCoverageMinimumTotal(coverageSettings, 'er', shift), 'flash-outline', day, getCoverageLoadStats(loadStatsByContext, day.date, 'er', shift)),
    ],
  };
}

function getCoverageSectionsOrdered(...sections: ReturnType<typeof buildCoverageShiftBlock>[]) {
  const seen = new Set<string>();
  return sections.filter((section) => {
    const key = `${section.date}-${section.shift}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function makeCoverageTileItem(title: string, area: 'cc' | 'gc' | 'er', shift: 'day' | 'night', value: number, ideal: number, icon: string, day: CoverageDay, loadStats: LoadStatsGroupSummary | null = null) {
  const list = shift === 'night' ? day.onDutyStaffNight : day.onDutyStaffDay;
  const staff = list.filter((member) => String(member.area || '').toLowerCase() === area);
  const allShiftStaff = [...(day.onDutyStaffDay || []), ...(day.onDutyStaffNight || []), ...(day.coverageStaff || [])];
  const minimumCoverage = Math.max(0, safeNumber(ideal));
  const needByHours = loadStats ? Math.max(0, safeNumber(loadStats.totalRequiredStaff)) : null;
  const finalNeed = Math.max(minimumCoverage, needByHours ?? 0);
  const rosterCount = safeNumber(value);
  const currentCounted = countArea(staff, area);
  return {
    title,
    area,
    shift,
    value: currentCounted,
    ideal: minimumCoverage,
    icon,
    date: day.date,
    staff,
    allShiftStaff,
    coverageDay: day,
    orienteeStaff: day.orienteeStaff || [],
    rosterCount,
    adjustmentDelta: currentCounted - rosterCount,
    loadStats,
    minimumCoverage,
    needByHours,
    finalNeed,
    gap: currentCounted - finalNeed,
    idealLabel: ['cc', 'gc'].includes(area) ? 'By area' : '17',
  };
}


async function loadLoadStatsForCoverageBlocks(blocks: Array<{ date: string; shift: string }>) {
  const contexts = Array.from(new Map(blocks.flatMap((block) => ['cc', 'gc', 'er'].map((group) => {
    const context = {
      date: String(block.date || '').trim(),
      shift: String(block.shift || '').toUpperCase() === 'NIGHT' ? 'NIGHT' as const : 'DAY' as const,
      group,
    };
    return [loadStatsContextId(context.date, context.shift, context.group), context] as const;
  }))).values());
  const snaps = await Promise.all(contexts.map((context) =>
    getDoc(doc(db, 'loadStatsShifts', loadStatsContextId(context.date, context.shift, context.group)))
  ));
  const result: Record<string, LoadStatsGroupSummary> = {};
  snaps.forEach((snap, index) => {
    if (!snap.exists()) return;
    const data: any = snap.data();
    const expected = contexts[index];
    if (!isExactLoadStatsContext(data, expected)) return;
    const id = loadStatsContextId(expected.date, expected.shift, expected.group);
    result[id] = normalizeLoadStatsSummary(data, expected.date, expected.shift, expected.group as 'cc' | 'gc' | 'er');
  });
  return result;
}

function normalizeLoadStatsSummary(data: any, date: string, shift: string, group: 'cc' | 'gc' | 'er' | 'clinics'): LoadStatsGroupSummary {
  const rawAreas = data?.areas || {};
  const areas = Object.fromEntries(Object.keys(rawAreas).map((area) => [area, {
    hours: safeNumber(rawAreas?.[area]?.hours ?? rawAreas?.[area]?.actualHours),
    requiredStaff: safeNumber(rawAreas?.[area]?.requiredStaff),
    patientCount: safeNumber(rawAreas?.[area]?.patientCount),
  }]));
  return {
    group,
    date: String(data?.date || date),
    shift,
    totalHours: safeNumber(data?.totalHours) || Object.values(areas).reduce((sum: number, item: any) => sum + safeNumber(item?.hours), 0),
    totalRequiredStaff: safeNumber(data?.totalRequiredStaff) || Object.values(areas).reduce((sum: number, item: any) => sum + safeNumber(item?.requiredStaff), 0),
    totalPatients: safeNumber(data?.totalPatients) || Object.values(areas).reduce((sum: number, item: any) => sum + safeNumber(item?.patientCount), 0),
    updatedAt: data?.updatedAt,
    updatedBy: data?.updatedBy,
    updatedByName: data?.updatedByName,
    areas,
  };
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

function applyAdjustmentMapToCoverageDay(day: CoverageDay, adjustmentMap: Record<string, StaffAdjustmentDoc>) {
  const adjusted = applyStaffAdjustmentsToCoverageDay(day, adjustmentMap);
  const dayStaff = adjusted.onDutyStaffDay;
  const nightStaff = adjusted.onDutyStaffNight;
  const coverageStaff = adjusted.coverageStaff;
  const ccDay = countArea(dayStaff, 'cc');
  const gcDay = countArea(dayStaff, 'gc');
  const erDay = countArea(dayStaff, 'er');
  const ccNight = countArea(nightStaff, 'cc');
  const gcNight = countArea(nightStaff, 'gc');
  const erNight = countArea(nightStaff, 'er');
  const activePftClinic = countCoverageArea(coverageStaff, 'pft');
  const activePrClinic = countCoverageArea(coverageStaff, 'pr');
  const activeBronchoscopyClinic = countCoverageArea(coverageStaff, 'bronchoscopy');
  const activeAmbulatoryClinic = countCoverageArea(coverageStaff, 'ambulatory');
  const educator9D = countEducator9D(coverageStaff);
  return {
    ...day,
    ccDay,
    gcDay,
    erDay,
    ccNight,
    gcNight,
    erNight,
    activePftClinic,
    activePrClinic,
    activeBronchoscopyClinic,
    activeAmbulatoryClinic,
    educator9D,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === 'night' ? ccNight : ccDay,
    gcStaff: day.activeShift === 'night' ? gcNight : gcDay,
    erStaff: day.activeShift === 'night' ? erNight : erDay,
    onDutyStaffDay: dayStaff,
    onDutyStaffNight: nightStaff,
    coverageStaff,
  };
}

function applyStaffAdjustmentsToCoverageDay(day: CoverageDay, adjustmentMap: Record<string, StaffAdjustmentDoc>) {
  const dayMap = staffListToMap(day.onDutyStaffDay || []);
  const nightMap = staffListToMap(day.onDutyStaffNight || []);
  const coverageMap = staffListToMap(day.coverageStaff || []);

  const deleteEverywhere = (key: string) => {
    dayMap.delete(key);
    nightMap.delete(key);
    coverageMap.delete(key);
  };

  const findExisting = (key: string, value: any) => {
    return dayMap.get(key) || nightMap.get(key) || coverageMap.get(key) || toStaffMember(value, String(value?.area || value?.category || '').toLowerCase(), 'day');
  };

  const putInGroup = (key: string, value: any, group: string, shiftHint: 'day' | 'night') => {
    const normalizedGroup = String(group || '').toLowerCase();
    if (!normalizedGroup) return;
    if (['cc', 'gc', 'er'].includes(normalizedGroup)) {
      const target = shiftHint === 'night' ? nightMap : dayMap;
      target.set(key, toStaffMember(value, normalizedGroup, shiftHint));
      return;
    }
    const coverageGroup = normalizedGroup === 'education' && isEducator9DMember(value) ? 'educator9d' : normalizedGroup;
    coverageMap.set(key, toCoverageStaffMember(value, coverageGroup));
  };

  Object.entries(adjustmentMap || {}).forEach(([shiftKey, adjustment]) => {
    if (!adjustment) return;
    const shiftHint: 'day' | 'night' = String(shiftKey || '').toUpperCase() === 'NIGHT' ? 'night' : 'day';

    STAFF_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.excluded?.[group] || {}).forEach(([key, value]: any) => {
        const existing = findExisting(String(key), value);
        const excludedMember = { ...existing, ...value, isExcluded: true, adjustmentStatus: 'excluded' as const };
        deleteEverywhere(String(key));
        putInGroup(String(key), excludedMember, group, shiftHint);
      });
    });

    Object.values(adjustment.transfers || {}).forEach((transfer: any) => {
      const key = String(transfer?.key || transfer?.employeeKey || transfer?.employeeIdNormalized || transfer?.employeeId || '').trim() || staffKey(transfer);
      const toGroup = String(transfer?.toGroup || '').toLowerCase();
      const existing = findExisting(key, transfer);
      deleteEverywhere(key);
      if (toGroup) putInGroup(key, { ...existing, ...transfer, isExcluded: false, adjustmentStatus: 'transferred' }, toGroup, shiftHint);
    });

    STAFF_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.added?.[group] || {}).forEach(([key, value]: any) => {
        deleteEverywhere(key);
        putInGroup(key, { ...value, adjustmentStatus: 'manual' }, group, shiftHint);
      });
    });
  });

  return {
    onDutyStaffDay: Array.from(dayMap.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en')),
    onDutyStaffNight: Array.from(nightMap.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en')),
    coverageStaff: Array.from(coverageMap.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en')),
  };
}

function staffListToMap(list: OnDutyStaffMember[]) {
  const map = new Map<string, OnDutyStaffMember>();
  list.forEach((member) => map.set(staffKey(member), member));
  return map;
}

function applyStaffAdjustmentsToList(baseList: OnDutyStaffMember[], adjustment: StaffAdjustmentDoc | null, shift: 'day' | 'night') {
  if (!adjustment) return baseList;
  const list = [...baseList];
  const byKey = new Map<string, OnDutyStaffMember>();
  list.forEach((member) => byKey.set(staffKey(member), member));

  STAFF_ADJUSTMENT_AREAS.forEach((group) => {
    Object.entries(adjustment.excluded?.[group] || {}).forEach(([key, value]: any) => {
      const existing = byKey.get(String(key)) || toStaffMember(value, group, shift);
      byKey.set(String(key), { ...existing, ...value, isExcluded: true, adjustmentStatus: 'excluded' });
    });
  });

  Object.values(adjustment.transfers || {}).forEach((transfer: any) => {
    const key = String(transfer?.key || transfer?.employeeKey || transfer?.employeeIdNormalized || transfer?.employeeId || '').trim() || staffKey(transfer);
    const fromGroup = String(transfer?.fromGroup || '').toLowerCase();
    const toGroup = String(transfer?.toGroup || '').toLowerCase();
    const existing = byKey.get(key) || toStaffMember(transfer, fromGroup || toGroup, shift);
    byKey.delete(key);
    if (toGroup) byKey.set(key, { ...existing, area: toGroup, areaLabel: STAFF_ADJUSTMENT_LABELS[toGroup] || toGroup.toUpperCase(), isExcluded: false, adjustmentStatus: 'transferred' });
  });

  STAFF_ADJUSTMENT_AREAS.forEach((group) => {
    Object.entries(adjustment.added?.[group] || {}).forEach(([key, value]: any) => {
      byKey.set(key, { ...toStaffMember(value, group, shift), adjustmentStatus: 'manual' });
    });
  });

  return Array.from(byKey.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function toStaffMember(value: any, area: string, shift: string): OnDutyStaffMember {
  const normalizedArea = String(area || value?.area || value?.category || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizeAdjustmentEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedArea,
    areaLabel: STAFF_ADJUSTMENT_LABELS[normalizedArea] || normalizedArea.toUpperCase(),
    shift,
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function toCoverageStaffMember(value: any, category: string): OnDutyStaffMember {
  const normalizedCategory = String(category || value?.category || value?.area || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizeAdjustmentEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedCategory,
    areaLabel: STAFF_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory.toUpperCase(),
    category: normalizedCategory,
    categoryLabel: STAFF_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory,
    shift: String(value?.shift || (normalizedCategory === 'education' ? 'education' : 'clinic')).trim(),
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function countArea(list: OnDutyStaffMember[], area: string) {
  return list.filter((member) => String(member.area || '').toLowerCase() === area && !(member as any).isExcluded).length;
}

function countCoverageArea(list: OnDutyStaffMember[], category: string) {
  const target = String(category || '').toLowerCase();
  return list.filter((member) => String(member.category || member.area || '').toLowerCase() === target && !(member as any).isExcluded).length;
}

function isEducator9DMember(member: any) {
  return isEducation9DCode(member?.shiftCode);
}

function countEducator9D(list: OnDutyStaffMember[]) {
  return selectUniqueEducationStaff(list).length;
}

function staffKey(member: any) {
  const id = normalizeAdjustmentEmployeeId(member?.employeeIdNormalized || member?.employeeId);
  const name = String(member?.employeeName || member?.name || '').trim().toLowerCase().replace(/\s+/g, '_');
  const code = String(member?.shiftCode || '').trim().toUpperCase();
  return [id || name || 'staff', code || 'code'].join('|');
}

function normalizeAdjustmentEmployeeId(value: any) {
  const cleaned = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, '') : cleaned;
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

  const memberArea = adjustmentAreaKey(member?.normalizedArea || member?.area || member?.coverageArea || member?.category || member?.categoryLabel || member?.areaLabel || member?.sourceRosterType || member?.rosterType);
  if (['pft', 'pr', 'bronchoscopy', 'ambulatory'].includes(memberArea)) return 'ambulatory';
  if (['cc', 'gc', 'er', 'admin', 'education'].includes(memberArea)) return memberArea;

  const code = String(member?.shiftCode || '').trim().toUpperCase();
  const number = Number((code.match(/\d+/) || [''])[0]);
  if (Number.isFinite(number) && number >= 40 && number <= 45) return 'er';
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
  if (area === 'er') return makeShiftCodeRange(prefix, 40, 45);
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

function inferShiftFromCodeForQuickChange(code: any) {
  const normalized = normalizeAssignableShiftCode(code);
  if (!normalized) return '';
  if (['AN', 'PN', 'NS'].includes(normalized) || normalized.startsWith('N')) return 'night';
  if (['AD', 'PD', 'DS'].includes(normalized) || normalized.startsWith('D') || /^[96]/.test(normalized)) return 'day';
  return '';
}

function shouldSkipQuickCodeChangeCode(code: any) {
  const normalized = normalizeAssignableShiftCode(code);
  if (!normalized || normalized === '-' || normalized === 'OFF') return true;
  return isOrienteeShiftCode(normalized);
}

function quickCodeChangeAreaLabel(area: string) {
  const normalized = adjustmentAreaKey(area);
  if (STAFF_ADJUSTMENT_LABELS[normalized]) return STAFF_ADJUSTMENT_LABELS[normalized];
  if (normalized === 'admin') return 'Admin';
  if (normalized === 'other') return 'Other';
  return normalized.toUpperCase();
}

function buildQuickCodeChangeTargets(tile: SelectedCoverageTile | null): QuickCodeChangeTarget[] {
  if (!tile) return [];
  const shift = getTileDefaultShift(tile);
  const seen = new Map<string, QuickCodeChangeTarget>();
  const source = [...(tile.allShiftStaff || []), ...(tile.staff || [])];

  source.forEach((member: OnDutyStaffMember) => {
    const code = normalizeAssignableShiftCode(member.shiftCode);
    if (shouldSkipQuickCodeChangeCode(code)) return;

    const codeShift = inferShiftFromCodeForQuickChange(code);
    if (codeShift && codeShift !== shift) return;

    const area = dashboardEventAreaKey(tile.area, member);
    const areaLabel = quickCodeChangeAreaLabel(area);
    const key = `${area}|${code}`;
    if (!seen.has(key)) {
      seen.set(key, {
        key,
        area,
        areaLabel,
        code,
        label: `${code} - ${areaLabel}`,
      });
    }
  });

  if (!seen.size) {
    const area = dashboardEventAreaKey(tile.area);
    const areaLabel = quickCodeChangeAreaLabel(area);
    getAssignableShiftCodesForTile(tile).forEach((code) => {
      const key = `${area}|${code}`;
      seen.set(key, { key, area, areaLabel, code, label: `${code} - ${areaLabel}` });
    });
  }

  return Array.from(seen.values()).sort((a, b) => {
    const areaCompare = compareNatural(a.areaLabel, b.areaLabel);
    return areaCompare || compareNatural(a.code, b.code);
  });
}


function recalculateTileValueForStaff(tile: SelectedCoverageTile, staff: OnDutyStaffMember[]) {
  const area = String(tile.area || '').toLowerCase();
  if (area === 'educator9d' || area === 'education') return countEducator9D(staff);
  if (['cc', 'gc', 'er'].includes(area)) return countArea(staff, area);
  return countCoverageArea(staff, adjustmentAreaKey(area));
}

function applyAdjustmentDocToSelectedTile(tile: SelectedCoverageTile, adjustment: StaffAdjustmentDoc | null | undefined) {
  if (!tile || !adjustment) return tile;
  const area = adjustmentAreaKey(tile.area);
  const shift = getTileDefaultShift(tile);
  const byKey = new Map<string, OnDutyStaffMember>();
  (tile.staff || []).forEach((member) => byKey.set(staffKey(member), member));

  Object.entries(adjustment.excluded?.[area] || {}).forEach(([key, value]: any) => {
    const existing = byKey.get(String(key)) || toStaffMember(value, area, shift);
    byKey.set(String(key), { ...existing, ...value, isExcluded: true, adjustmentStatus: 'excluded' as const });
  });

  Object.values(adjustment.transfers || {}).forEach((transfer: any) => {
    const key = String(transfer?.key || transfer?.employeeKey || transfer?.employeeIdNormalized || transfer?.employeeId || '').trim() || staffKey(transfer);
    const fromGroup = adjustmentAreaKey(transfer?.fromGroup);
    const toGroup = adjustmentAreaKey(transfer?.toGroup);
    if (fromGroup === area) byKey.delete(key);
    if (toGroup === area) {
      const existing = byKey.get(key) || toStaffMember(transfer, area, shift);
      byKey.set(key, { ...existing, ...transfer, area, areaLabel: STAFF_ADJUSTMENT_LABELS[area] || area.toUpperCase(), isExcluded: false, adjustmentStatus: 'transferred' as const });
    }
  });

  Object.entries(adjustment.added?.[area] || {}).forEach(([key, value]: any) => {
    byKey.set(String(key), { ...toStaffMember(value, area, shift), adjustmentStatus: 'manual' as const, isExcluded: false });
  });

  const staff = Array.from(byKey.values()).sort((a, b) => {
    if (!!a.isExcluded !== !!b.isExcluded) return a.isExcluded ? 1 : -1;
    const codeCompare = compareNatural(a.shiftCode || '', b.shiftCode || '');
    if (codeCompare !== 0) return codeCompare;
    return compareNatural(a.employeeName || '', b.employeeName || '');
  });
  const value = recalculateTileValueForStaff(tile, staff);
  return {
    ...tile,
    staff,
    value,
    adjustmentDelta: value - (tile.rosterCount ?? tile.value ?? 0),
  };
}

function allStaffForCoverageDay(day?: CoverageDay | null) {
  if (!day) return [];
  return [
    ...(day.onDutyStaffDay || []),
    ...(day.onDutyStaffNight || []),
    ...(day.coverageStaff || []),
  ];
}

function applyAdjustmentMapToSelectedTile(tile: SelectedCoverageTile, adjustmentMap: Record<string, StaffAdjustmentDoc>) {
  if (!tile) return tile;
  const selectedShift = adjustmentDocShift(tile.shift);
  const selectedAdjustment = adjustmentMap?.[selectedShift] || null;
  const withSelectedStaff = applyAdjustmentDocToSelectedTile(tile, selectedAdjustment);
  const adjustedCoverageDay = tile.coverageDay
    ? applyAdjustmentMapToCoverageDay(tile.coverageDay, adjustmentMap || {})
    : tile.coverageDay;

  return {
    ...withSelectedStaff,
    coverageDay: adjustedCoverageDay,
    allShiftStaff: adjustedCoverageDay ? allStaffForCoverageDay(adjustedCoverageDay) : withSelectedStaff.allShiftStaff,
  };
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

function getTileDefaultShift(tile: SelectedCoverageTile | null) {
  const selectedShift = normalizeOrienteeShiftKey(tile?.shift);
  if (selectedShift) return selectedShift;
  const active = normalizeOrienteeShiftKey(tile?.coverageDay?.activeShift);
  if (active) return active;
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

function SectionHeader({ icon, title, subtitle }: any) {
  return (
    <View style={s.sectionHeader}>
      <View style={s.sectionIcon}><Ionicons name={icon} size={20} color={colors.coral} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        <Text style={s.sectionSub}>{subtitle}</Text>
      </View>
    </View>
  );
}

function HeroMetric({ icon, label, value }: any) {
  return (
    <View style={s.heroMetric}>
      <View style={s.heroIcon}><Ionicons name={icon} size={24} color="#FFD577" /></View>
      <Text style={s.heroValue}>{value}</Text>
      <Text style={s.heroLabel}>{label}</Text>
    </View>
  );
}

function CoverageShiftBlock({ title, subtitle, total, items, onTilePress }: any) {
  return (
    <View>
      <View style={s.coverageBlockHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{title}</Text>
          <Text style={s.cardSub}>{subtitle}</Text>
        </View>
        <Text style={s.coverageTotal}>{total}</Text>
      </View>
      <View style={s.coverageGrid}>
        {items.map((item: any) => <CoverageTile key={`${item.title}-${item.shift}`} {...item} onPress={() => onTilePress?.(item)} />)}
      </View>
    </View>
  );
}

function CoverageTile({ title, value, ideal, icon, staff, needByHours, finalNeed, onPress }: any) {
  const { width: screenWidth } = useWindowDimensions();
  const compact = screenWidth < 340;
  const numericValue = safeNumber(value);
  const numericIdeal = Math.max(0, safeNumber(ideal));
  const pct = percentOf(numericValue, numericIdeal);
  const diff = numericValue - numericIdeal;
  const statusColor = diff < 0 ? colors.coral : colors.sage;
  const staffCount = Array.isArray(staff) ? staff.length : 0;
  const required = Number.isFinite(Number(needByHours)) ? Number(needByHours) : null;
  const finalNeedValue = Number.isFinite(Number(finalNeed)) ? Number(finalNeed) : numericIdeal;
  const need = finalNeedValue - numericValue;
  return (
    <TouchableOpacity style={[s.coverageTile, compact && s.compactCoverageTile]} onPress={onPress} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
      <View style={s.tileTop}>
        <View style={s.tileIcon}><Ionicons name={icon} size={22} color={statusColor} /></View>
        <Text style={[s.tilePct, { color: statusColor }]}>{pct}%</Text>
      </View>
      <View style={s.valueLine}>
        <Text style={s.tileValue}>{numericValue}</Text>
        <Text style={s.tileIdeal}>/{numericIdeal}</Text>
      </View>
      <Text style={s.tileTitle}>{title}</Text>
      <ProgressLine pct={pct} color={statusColor} />
      <Text style={[s.tileNote, { color: statusColor }]}>{diff < 0 ? `Short ${Math.abs(diff)}` : 'On target'}</Text>
      {required !== null ? (
        <Text style={[s.tileNote, { color: need > 0 ? colors.coral : colors.sage }]}>{`Hours need ${required.toFixed(2)}${need > 0 ? ` | Gap ${need.toFixed(0)}` : ' | Covered'}`}</Text>
      ) : (title === 'CC Staff' || title === 'GC Staff' || title === 'ER Staff') ? (
        <Text style={s.tileMutedNote}>Load stats not submitted</Text>
      ) : null}
      <View style={s.tapHintRow}>
        <Ionicons name="list-outline" size={12} color={colors.mutedText} />
        <Text style={s.tapHintText}>{staffCount ? `${staffCount} names` : 'View names'}</Text>
      </View>
    </TouchableOpacity>
  );
}


function CoverageStaffModal({ selected, user, navigation, rosterUploadId, onChanged, onClose, settings }: { selected: SelectedCoverageTile | null; user: any; navigation?: any; rosterUploadId: string; onChanged: CoverageAdjustChangeHandler; onClose: () => void; settings: any }) {
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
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
  const [clinicLoadStats, setClinicLoadStats] = useState<LoadStatsGroupSummary | null>(null);
  const [manualAssignments, setManualAssignments] = useState<OrienteeManualAssignment[]>([]);
  const [assignOrientee, setAssignOrientee] = useState<OrienteeDetailRow | null>(null);
  const [pendingOrienteeAssignment, setPendingOrienteeAssignment] = useState<{ row: OrienteeDetailRow; trainer: OnDutyStaffMember } | null>(null);
  const [trainerSearch, setTrainerSearch] = useState('');
  const [savingOrienteeAssignment, setSavingOrienteeAssignment] = useState(false);
  const [quickCodeChangeMember, setQuickCodeChangeMember] = useState<OnDutyStaffMember | null>(null);
  const [quickCodeChangeTarget, setQuickCodeChangeTarget] = useState<QuickCodeChangeTarget | null>(null);
  const [quickCodeChangeReason, setQuickCodeChangeReason] = useState('');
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
  const canAddEventFromDashboard = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canQuickCodeChange = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canUseStaffActions = canAdjust || canAddEventFromDashboard || canQuickCodeChange;
  const assignableShiftCodes = useMemo(() => getAssignableShiftCodesForTile(currentSelected), [currentSelected]);
  const availableShiftCodes = useMemo(() => getAvailableShiftCodesForTile(currentSelected), [currentSelected]);
  const quickCodeChangeTargets = useMemo(() => buildQuickCodeChangeTargets(currentSelected), [currentSelected]);
  const requiresManualShiftCode = assignableShiftCodes.length > 0;
  const supportsLoadStats = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'educator9d', 'education'].includes(selectedArea);
  const clinicRowKey = clinicLoadStatsAreaKey(selectedArea);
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
  const matchedOrientees = orienteeDetailRows.filter((item) => item.status === 'matched' || item.status === 'manual').length;
  const unmatchedOrientees = orienteeDetailRows.filter((item) => item.status === 'unmatched').length;
  const unassignedOrientees = orienteeDetailRows.filter((item) => item.status === 'unassigned').length;
  const compactModal = screenWidth < 380;
  const staffCardColumns = compactModal ? 1 : 2;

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
    return snap.docs
      .map((item) => ({ id: item.id, ...(item.data() as any) }))
      .filter((item) => item.status !== 'inactive' && assignmentMayApplyToTile(item, tile));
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
    async function loadClinicStats() {
      if (!currentSelected || !clinicRowKey) {
        if (mounted) setClinicLoadStats(null);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'loadStatsShifts', `${currentSelected.date}_CLINIC_CLINICS`));
        if (!mounted) return;
        if (!snap.exists()) {
          setClinicLoadStats(null);
          return;
        }
        setClinicLoadStats(normalizeLoadStatsSummary(snap.data(), currentSelected.date, 'CLINIC', 'clinics'));
      } catch (error) {
        console.log('Clinic load stats read error:', error);
        if (mounted) setClinicLoadStats(null);
      }
    }
    void loadClinicStats();
    return () => {
      mounted = false;
    };
  }, [currentSelected?.date, clinicRowKey]);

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
      await setDoc(doc(db, 'orienteeManualAssignments', docId), assignment, { merge: true });
      setManualAssignments((prev) => {
        const without = prev.filter((item) => item.orienteeKey !== row.key && item.id !== docId);
        return [...without, { ...assignment, id: docId }];
      });
      setMatchRefreshKey((value) => value + 1);
      setPendingOrienteeAssignment(null);
      setAssignOrientee(null);
      setTrainerSearch('');
    } catch (error) {
      console.log('Orientee manual assignment save error:', error);
      Alert.alert('Error', 'Could not assign trainer to this trainee.');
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

  function openEventShortcut(member: OnDutyStaffMember) {
    if (!currentSelected) return;
    const targetShift = getTileDefaultShift(currentSelected) === 'night' ? 'night' : 'day';
    const targetArea = dashboardEventAreaKey(currentSelected.area, member);
    const shiftCode = String(member.shiftCode || '').trim();
    const employeeId = String(member.employeeId || member.employeeIdNormalized || '').trim();
    const employeeName = String(member.employeeName || employeeId || 'Staff').trim();
    setActionMember(null);
    onClose?.();
    navigation?.navigate?.('EventsTab', {
      user,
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
    const preferred = quickCodeChangeTargets.find((item) => item.code !== originalCode || item.area !== originalArea) || quickCodeChangeTargets[0] || null;
    setActionMember(null);
    setQuickCodeChangeMember(member);
    setQuickCodeChangeTarget(preferred);
    setQuickCodeChangeReason('');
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
    if (!reason) {
      Alert.alert('Reason required', 'Enter a reason for this code change.');
      return;
    }
    if (isDemoUser(user)) {
      Alert.alert('Demo mode', 'Demo data is read-only.');
      return;
    }

    try {
      setSavingQuickCodeChange(true);
      const now = serverTimestamp();
      await addDoc(collection(db, 'shiftEvents'), {
        employeeId,
        employeeIdNormalized: normalizeAdjustmentEmployeeId(employeeId),
        employeeName,
        lineManagerId: String((quickCodeChangeMember as any).lineManagerId || '').trim(),
        lineManagerName: String((quickCodeChangeMember as any).lineManagerName || '').trim(),
        eventType: 'code_change',
        eventTypeLabel: 'Code Change',
        status: 'pending_operation_review',
        startDate: currentSelected.date,
        endDate: currentSelected.date,
        affectedDates: [currentSelected.date],
        durationDays: 1,
        shift: targetShift,
        area: quickCodeChangeTarget.area,
        originalArea: quickCodeChangeTarget.area,
        originalShiftCode,
        newShiftCode,
        code: '',
        hours: 0,
        reason,
        notes: '',
        affectsCoverage: true,
        requiresOperationApproval: true,
        requiresHrEntry: false,
        hrEntryStatus: 'not_required',
        closurePath: 'operation_closure',
        source: 'dashboard_quick_code_change',
        scheduleImpactStatus: 'active',
        followUpStatus: 'not_started',
        scheduleAssignment: String(quickCodeChangeMember.shiftLabel || quickCodeChangeMember.categoryLabel || quickCodeChangeMember.areaLabel || originalShiftCode || '').trim(),
        createdAt: now,
        createdBy: user?.employeeId || '',
        createdByName: user?.fullName || user?.employeeName || user?.name || '',
        updatedAt: now,
        updatedBy: user?.employeeId || '',
        updatedByName: user?.fullName || user?.employeeName || user?.name || '',
      });
      setQuickCodeChangeMember(null);
      setQuickCodeChangeTarget(null);
      setQuickCodeChangeReason('');
      onChanged?.(currentSelected);
      Alert.alert('Saved', 'Code change event was created for Operation review.');
    } catch (error) {
      console.log('Quick code change save error:', error);
      Alert.alert('Save failed', 'Could not save this code change.');
    } finally {
      setSavingQuickCodeChange(false);
    }
  }

  const effectiveLoadStats = currentSelected?.loadStats || clinicLoadStats;
  const loadStatsAreas = effectiveLoadStats?.areas || {};
  const loadStatsRows = Object.keys(loadStatsAreas).map((area) => ({ area, ...loadStatsAreas[area] }));
  const loadMinimum = Math.max(0, safeNumber(currentSelected?.minimumCoverage));
  const loadNeedByHours = currentSelected?.needByHours == null ? null : Math.max(0, safeNumber(currentSelected?.needByHours));
  const loadFinalNeed = Math.max(loadMinimum, loadNeedByHours ?? 0);
  const loadCurrent = Math.max(0, safeNumber(currentSelected?.value));
  const loadGap = loadCurrent - loadFinalNeed;
  const clinicRow = clinicRowKey ? loadStatsAreas?.[clinicRowKey] : null;
  const isEducationTile = selectedArea === 'educator9d' || selectedArea === 'education';

  return (
    <Modal visible={!!selected} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView
        style={[
          s.staffGridScreen,
          {
            paddingTop: Math.max(insets.top + 8, 16),
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
        edges={['top', 'bottom']}
      >
        <View style={s.staffGridHeader}>
          <View style={s.staffGridTitleColumn}>
            <Text style={s.sheetTitle} numberOfLines={2}>{currentSelected?.title || 'Coverage staff'}</Text>
            <Text style={s.sheetSub}>
              {currentSelected ? `${formatShortDate(currentSelected.date)} | ${formatSelectedShift(currentSelected.shift)} | ${currentSelected.value} counted` : ''}
            </Text>
          </View>
          <TouchableOpacity style={s.sheetClose} onPress={onClose} activeOpacity={0.85} hitSlop={HIT_SLOP_10}>
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={s.modalTabs}>
          <TouchableOpacity style={[s.modalTab, tab === 'staff' && s.modalTabActive]} onPress={() => setTab('staff')} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
            <Text style={[s.modalTabText, tab === 'staff' && s.modalTabTextActive]}>Staff List</Text>
          </TouchableOpacity>
          {supportsLoadStats && (
            <TouchableOpacity style={[s.modalTab, tab === 'load' && s.modalTabActive]} onPress={() => setTab('load')} activeOpacity={0.88} hitSlop={HIT_SLOP_8}>
              <Text style={[s.modalTabText, tab === 'load' && s.modalTabTextActive]}>Load Stats</Text>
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
                    <TouchableOpacity style={[s.staffGridCard, member.isExcluded && s.staffGridCardExcluded]} onPress={() => showMemberActions(member)} activeOpacity={canUseStaffActions ? 0.82 : 1} disabled={!canUseStaffActions} hitSlop={canUseStaffActions ? HIT_SLOP_8 : undefined}>
                      <View style={s.staffGridTop}>
                        <View style={[s.staffMiniAvatar, member.isExcluded && s.staffMiniAvatarExcluded]}>
                          <Text style={s.staffAvatarText}>{initials(member.employeeName)}</Text>
                        </View>
                        <View style={[s.shiftCodeBadgeSmall, member.isExcluded && s.shiftCodeBadgeExcluded]}>
                          <Text style={s.shiftCodeText}>{member.shiftCode}</Text>
                        </View>
                      </View>
                      <Text style={[s.staffGridName, member.isExcluded && s.staffGridTextExcluded]} numberOfLines={2}>{member.employeeName}</Text>
                      {member.isExcluded && <Text style={s.excludedBadge}>Excluded</Text>}
                      <Text style={s.staffGridMeta} numberOfLines={1}>{member.employeeId || member.employeeIdNormalized || 'No ID'}</Text>
                      <Text style={s.staffGridArea} numberOfLines={1}>
                        {(member.categoryLabel || member.areaLabel || member.area || '').toString().toUpperCase()}
                      </Text>
                      {memberOrientees.length ? (
                        <View style={s.orienteeBadgeBox}>
                          <Text style={s.orienteeBadgeTitle}>
                            {memberOrientees.length === 1 ? 'Trainee' : `Trainees (${memberOrientees.length})`}
                          </Text>
                          <Text style={s.orienteeBadgeNames} numberOfLines={3}>
                            {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}
                          </Text>
                        </View>
                      ) : null}
                      {canUseStaffActions && <Text style={s.staffActionHint}>{canAdjust ? (member.isExcluded ? 'Tap to include' : 'Tap to adjust') : 'Tap to add event'}</Text>}
                    </TouchableOpacity>
                  );
                })()
              )}
            />
          </>
        ) : (
          <ScrollView style={s.loadStatsList} contentContainerStyle={s.loadStatsContent} showsVerticalScrollIndicator={false}>
            <View style={s.loadStatsHeaderBox}>
              <Text style={s.loadStatsHeaderTitle}>Load Stats | {String(currentSelected?.area || '').toUpperCase()}</Text>
              <Text style={s.loadStatsHeaderSub}>{formatLoadUpdated(effectiveLoadStats)}</Text>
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
                        <View key={row.key} style={[s.loadStatsRow, compactModal && s.compactLoadStatsRow, isMatchedTrainer && s.matchedOrienteeRow, isMissingTrainer && s.assignableOrienteeRow]}>
                          <View style={s.orienteeDetailTop}>
                            <Text style={s.loadAreaName} numberOfLines={2}>{index + 1}. {row.orienteeName} - {row.orienteeCode}</Text>
                            <Text style={[s.orienteeStatusPill, row.status === 'matched' || row.status === 'manual' ? s.orienteeStatusMatched : row.status === 'unmatched' ? s.orienteeStatusUnmatched : s.orienteeStatusUnassigned]}>{row.status === 'manual' ? 'ASSIGNED' : row.status === 'matched' ? 'MATCHED' : row.status === 'unmatched' ? 'NEEDS TRAINER' : 'UNASSIGNED'}</Text>
                          </View>
                          <Text style={s.loadAreaMetric}>Trainer: {row.trainerName}{row.trainerCode ? ` (${row.trainerCode})` : ''}</Text>
                          <Text style={s.loadAreaMetric}>Target: {row.targetAreaLabel} {row.targetShiftLabel}</Text>
                          {canOpenTrainerPicker ? (
                            <TouchableOpacity
                              style={[s.trainerActionButton, isChangeTrainer && s.trainerActionButtonChange]}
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
                <View style={s.sheetSummaryRow}>
                  <View style={s.sheetSummaryPill}>
                    <Text style={s.sheetSummaryLabel}>Status</Text>
                    <Text style={[s.sheetSummaryValue, { color: loadCurrent >= Math.max(0, safeNumber(currentSelected?.ideal)) ? colors.sage : colors.coral }]}>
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
                {loadStatsRows.map((row: any) => (
                  <View key={row.area} style={[s.loadStatsRow, compactModal && s.compactLoadStatsRow]}>
                    <Text style={s.loadAreaName}>{row.area}</Text>
                    {clinicRowKey ? (
                      <Text style={s.loadAreaMetric}>{clinicNeedLabel(row.area)}: {safeNumber(row.patientCount).toFixed(0)}</Text>
                    ) : (
                      <>
                        <Text style={s.loadAreaMetric}>Hours: {safeNumber(row.hours).toFixed(2)}</Text>
                        <Text style={s.loadAreaMetric}>Need by hours: {safeNumber(row.requiredStaff).toFixed(2)} staff</Text>
                      </>
                    )}
                  </View>
                ))}
              </View>
            ) : (
              <View style={s.staffEmptyBox}>
                <Ionicons name="stats-chart-outline" size={26} color={colors.mutedText} />
                <Text style={s.emptyText}>Load stats not submitted for this shift.</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {!!assignOrientee && (
          <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => { if (!savingOrienteeAssignment) { setPendingOrienteeAssignment(null); setAssignOrientee(null); } }}>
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
                      <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={s.actionGrid} showsVerticalScrollIndicator={false}>
                        {filteredTrainersForAssignOrientee.length ? filteredTrainersForAssignOrientee.map((trainer) => (
                          <TouchableOpacity
                            key={staffKey(trainer)}
                            style={[s.actionButton, s.trainerCandidateButton, compactModal && s.compactTrainerCandidateButton, ((trainer as TrainerCandidate).__currentTrainer || savingOrienteeAssignment) && s.actionButtonDisabled]}
                            onPress={() => confirmOrienteeManualAssignment(assignOrientee, trainer)}
                            activeOpacity={(trainer as TrainerCandidate).__currentTrainer || savingOrienteeAssignment ? 1 : 0.88}
                            disabled={(trainer as TrainerCandidate).__currentTrainer || savingOrienteeAssignment}
                            hitSlop={HIT_SLOP_8}
                          >
                            {savingOrienteeAssignment ? <ActivityIndicator color={colors.navy} /> : <Text style={s.actionButtonText}>{trainer.employeeName}</Text>}
                            <View style={s.trainerBadgeRow}>
                              {(trainer as TrainerCandidate).__currentTrainer ? (
                                <Text style={[s.trainerBadge, s.trainerBadgeCurrent]}>Current</Text>
                              ) : null}
                              {(trainer as TrainerCandidate).__suggestedTrainer ? (
                                <Text style={[s.trainerBadge, s.trainerBadgeSuggested]}>Suggested</Text>
                              ) : (
                                <Text style={[s.trainerBadge, s.trainerBadgeAvailable]}>Available</Text>
                              )}
                            </View>
                            <Text style={s.actionButtonSub}>{formatAreaLabel(trainer.area || trainer.category)} | {trainer.shiftCode} | {formatOrienteeShiftLabel(trainer.shift)}</Text>
                          </TouchableOpacity>
                        )) : (
                          <View style={s.staffEmptyBox}>
                            <Ionicons name="information-circle-outline" size={24} color={colors.mutedText} />
                            <Text style={s.emptyText}>No trainers found</Text>
                          </View>
                        )}
                        <TouchableOpacity style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonCancel, savingOrienteeAssignment && s.actionButtonDisabled]} onPress={() => { if (savingOrienteeAssignment) return; setPendingOrienteeAssignment(null); setAssignOrientee(null); setTrainerSearch(''); }} activeOpacity={savingOrienteeAssignment ? 1 : 0.88} disabled={savingOrienteeAssignment} hitSlop={HIT_SLOP_8}>
                          <Text style={s.actionButtonCancelText}>Cancel</Text>
                        </TouchableOpacity>
                      </ScrollView>
                    </>
                  )}
                </View>
              </SafeAreaView>
            </View>
          </Modal>
        )}

        {!!actionMember && (
          <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => setActionMember(null)}>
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
          </Modal>
        )}

        {!!quickCodeChangeMember && (
          <Modal
            visible
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={() => {
              if (savingQuickCodeChange) return;
              setQuickCodeChangeMember(null);
            }}
          >
            <View style={s.actionOverlay}>
              <SafeAreaView style={s.actionOverlaySafe} edges={['top', 'bottom']}>
                <View style={s.actionSheet}>
                  <TouchableOpacity
                    style={s.actionSheetClose}
                    onPress={() => {
                      if (savingQuickCodeChange) return;
                      setQuickCodeChangeMember(null);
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
                  <Text style={s.actionSub}>Create a Code Change event for Operation review.</Text>
                  <PremiumCard style={{ marginBottom: 12 }}>
                    <FieldRow label="Employee" value={quickCodeChangeMember.employeeName || 'Staff'} />
                    <FieldRow label="Schedule date" value={formatShortDate(currentSelected?.date || '')} />
                    <FieldRow label="Shift" value={getTileDefaultShift(currentSelected) === 'night' ? 'Night' : 'Day'} />
                    <FieldRow label="Current code" value={normalizeAssignableShiftCode(quickCodeChangeMember.shiftCode) || 'Not available'} />
                  </PremiumCard>
                  <Text style={s.addStaffTitle}>New code</Text>
                  {quickCodeChangeTargets.length ? (
                    <View style={s.codePickerBox}>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.codePillRow}>
                        {quickCodeChangeTargets.map((target) => {
                          const selectedTarget = quickCodeChangeTarget?.key === target.key;
                          return (
                            <TouchableOpacity
                              key={target.key}
                              style={[s.codePill, selectedTarget && s.codePillActive]}
                              onPress={() => setQuickCodeChangeTarget(target)}
                              disabled={savingQuickCodeChange}
                              activeOpacity={0.86}
                              hitSlop={HIT_SLOP_8}
                            >
                              <Text style={[s.codePillText, selectedTarget && s.codePillTextActive]}>{target.label}</Text>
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
                  <Text style={s.addStaffTitle}>Reason</Text>
                  <TextInput
                    value={quickCodeChangeReason}
                    onChangeText={setQuickCodeChangeReason}
                    placeholder="Reason for code change"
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
                      {savingQuickCodeChange ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.actionButtonPrimaryText}>Save Code Change</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[s.actionButton, compactModal && s.compactActionButton, s.actionButtonCancel, savingQuickCodeChange && s.actionButtonDisabled]}
                      onPress={() => {
                        if (savingQuickCodeChange) return;
                        setQuickCodeChangeMember(null);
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
          </Modal>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function WeeklyBar({ item, maxValue }: { item: CoverageDay; maxValue: number }) {
  const dayShift = safeNumber(item.dayShift);
  const nightShift = safeNumber(item.nightShift);
  const scaleBase = Math.max(1, maxValue);
  const dayPct = Math.max(4, Math.round((dayShift / scaleBase) * 100));
  const nightPct = Math.max(4, Math.round((nightShift / scaleBase) * 100));
  return (
    <View style={s.weekItem}>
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
  const clinicDay = item || fallbackCoverageDay(date || '1970-01-01', 'DAY');
  const tiles = [
    makeDetailTileItem('PFT', 'pft', 'clinic', clinicDay.activePftClinic || 0, getClinicIdealCount(settings, 'pft'), 'fitness-outline', clinicDay),
    makeDetailTileItem('PR', 'pr', 'clinic', clinicDay.activePrClinic || 0, getClinicIdealCount(settings, 'pr'), 'heart-outline', clinicDay),
    makeDetailTileItem('Bronch', 'bronchoscopy', 'clinic', clinicDay.activeBronchoscopyClinic || 0, getClinicIdealCount(settings, 'bronchoscopy'), 'medkit-outline', clinicDay),
    makeDetailTileItem('AMB', 'ambulatory', 'clinic', clinicDay.activeAmbulatoryClinic || 0, getClinicIdealCount(settings, 'ambulatory'), 'briefcase-outline', clinicDay),
  ];
  return (
    <PremiumCard style={s.sectionCard}>
      <View style={s.coverageBlockHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{title}</Text>
          <Text style={s.cardSub}>{date ? formatShortDate(date) : 'Not available'}</Text>
        </View>
        <Text style={s.coverageTotal}>{clinicDay.activePftClinic + clinicDay.activePrClinic + clinicDay.activeBronchoscopyClinic + clinicDay.activeAmbulatoryClinic}</Text>
      </View>
      <View style={s.clinicGrid}>
        {tiles.map((tile) => (
          <ClinicTile
            key={`${tile.title}-${tile.area}-${tile.date}`}
            icon={tile.icon}
            title={tile.title}
            label={tile.title === 'PFT' ? 'P1/P7/P11/P15' : tile.title === 'PR' ? 'RH1' : tile.title === 'Bronch' ? 'BR1' : 'Ambulatory'}
            value={tile.value}
            ideal={tile.ideal}
            staffCount={tile.value}
            onPress={() => onTilePress?.(tile)}
          />
        ))}
      </View>
    </PremiumCard>
  );
}

function ClinicTile({ icon, title, label, value, ideal, wide, onPress, staffCount, orienteeCount }: any) {
  const { width: screenWidth } = useWindowDimensions();
  const compact = screenWidth < 360;
  const numericValue = safeNumber(value);
  const numericIdeal = Math.max(0, safeNumber(ideal));
  const pct = percentOf(numericValue, numericIdeal);
  const good = numericIdeal > 0 ? numericValue >= numericIdeal : numericValue > 0;
  const color = good ? colors.sage : colors.coral;
  return (
    <TouchableOpacity style={[s.clinicTile, compact && s.compactClinicTile]} onPress={onPress} activeOpacity={0.88} disabled={!onPress} hitSlop={onPress ? HIT_SLOP_8 : undefined}>
      <View style={s.clinicTop}>
        <View style={s.tileIcon}><Ionicons name={icon} size={21} color={color} /></View>
        <Text style={[s.tilePct, { color }]}>{pct}%</Text>
      </View>
      <View style={s.valueLine}>
        <Text style={s.tileValue}>{numericValue}</Text>
        <Text style={s.tileIdeal}>/{numericIdeal}</Text>
      </View>
      <Text style={s.tileTitle} numberOfLines={1}>{title}</Text>
      <Text style={s.tileLabel} numberOfLines={1}>{label}</Text>
      <ProgressLine pct={pct} color={color} />
      <Text style={[s.tileNote, { color }]}>{good ? 'On target' : `Short ${Math.max(0, numericIdeal - numericValue)}`}</Text>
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
  const name = formatOnCallName(item.onCallName || item.name || item.code || '');
  return (
    <View style={s.onCallChip}>
      <Text style={s.onCallDate}>{formatTinyDate(item.date)}</Text>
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

function RequestStat({ title, value, color }: any) {
  return (
    <View style={s.requestStat}>
      <View style={[s.requestDot, { backgroundColor: color }]} />
      <Text style={s.requestValue}>{value}</Text>
      <Text style={s.requestTitle}>{title}</Text>
    </View>
  );
}

function StatusBarRow({ data }: any) {
  const pending = safeNumber(data.pending);
  const approved = safeNumber(data.approved);
  const rejected = safeNumber(data.rejected);
  const total = Math.max(1, pending + approved + rejected);
  return (
    <View style={s.statusBarWrap}>
      <View style={[s.statusSegment, { flex: safeFlex(pending, total), backgroundColor: colors.amber }]} />
      <View style={[s.statusSegment, { flex: safeFlex(approved, total), backgroundColor: colors.sage }]} />
      <View style={[s.statusSegment, { flex: safeFlex(rejected, total), backgroundColor: colors.coral }]} />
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

function sumDocs(docs: any[], keys: string[]) {
  return docs.reduce((total, item) => total + keys.reduce((sum, key) => sum + safeNumber(item?.[key]), 0), 0);
}

function safeNumber(value: any) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function safeFlex(value: any, total: any) {
  const numerator = Math.max(0, safeNumber(value));
  const denominator = Math.max(1, safeNumber(total));
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : 0;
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
  return current.date === slots.current.date
    && current.activeShift === getCoverageShiftFromSlot(slots.current.shift)
    && next.date === slots.next.date
    && next.activeShift === getCoverageShiftFromSlot(slots.next.shift);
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
  title: 'Today 9D' | 'Tomorrow 9D',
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

function formatLoadUpdated(value: any) {
  if (!value) return 'Load stats not submitted';
  const date = toDate(value.updatedAt);
  const time = date ? formatDateTime(date) : '';
  const by = String(value.updatedByName || value.updatedBy || '').trim();
  if (time && by) return `Last updated ${time} by ${by}`;
  if (time) return `Last updated ${time}`;
  if (by) return `Last updated by ${by}`;
  return 'Load stats submitted';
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
  const today = buildDemoCoverageDay(slots.current.date, getCoverageShiftFromSlot(slots.current.shift));
  const next = buildDemoCoverageDay(slots.next.date, getCoverageShiftFromSlot(slots.next.shift));
  const weeklyCoverage = Array.from({ length: 7 }, (_, index) => {
    const date = toIsoDate(addDays(currentDate, index));
    const shift = date === slots.current.date ? getCoverageShiftFromSlot(slots.current.shift) : 'day';
    return buildDemoCoverageDay(date, shift);
  });
  const summary = {
    ...fallbackSummary(context),
    todayCoverage: today,
    nextCoverage: next,
    weeklyCoverage,
    loadStatsByContext: buildDemoLoadStatsByContext([
      { date: today.date, shift: today.activeShift },
      { date: next.date, shift: next.activeShift },
    ], context.capturedAtIso),
    requestsSnapshot: normalizeRequestsSnapshot({
      vacationRequests: 6,
      shiftSwapRequests: 3,
      pending: 4,
      approved: 3,
      rejected: 2,
    }),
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
      if (stats) result[loadStatsContextId(block.date, shift, group)] = stats;
    });
  });
  return result;
}

function fallbackSummary(context: DashboardContext) {
  const slots = operationalSlotsFromDashboardContext(context);
  const today = fallbackCoverageDay(slots.current.date, slots.current.shift);
  const next = fallbackCoverageDay(slots.next.date, slots.next.shift);
  return {
    todayCoverage: today,
    nextCoverage: next,
    weeklyCoverage: [today],
    requestsSnapshot: normalizeRequestsSnapshot(null),
    scheduleStatus: { lastUpload: 'Not available', uploadedBy: 'Not available', coveredPeriod: 'Not available', totalEmployees: 'Not available' },
  };
}

function normalizeRequestsSnapshot(value: any) {
  const raw = value || {};
  return {
    vacationRequests: safeCount(raw.vacationRequests),
    shiftSwapRequests: safeCount(raw.shiftSwapRequests),
    pending: safeCount(raw.pending),
    approved: safeCount(raw.approved),
    rejected: safeCount(raw.rejected),
  };
}

async function loadLiveRequestsSnapshot(fallback?: any) {
  const next = {
    vacationRequests: 0,
    shiftSwapRequests: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  };

  try {
    const [requestsSnap, swapsSnap] = await Promise.all([
      getDocs(query(collection(db, 'requests'), orderBy('createdAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'swaps'), orderBy('createdAt', 'desc'), limit(160))),
    ]);

    requestsSnap.forEach((requestDoc) => {
      const raw: any = requestDoc.data() || {};
      const type = String(raw.requestType || raw.type || '').toLowerCase();
      if (!type.includes('swap')) next.vacationRequests += 1;
      tallyRequestStatus(next, raw.status || raw.operationDecision || raw.employeeBResponse);
    });

    swapsSnap.forEach((swapDoc) => {
      const raw: any = swapDoc.data() || {};
      const status = raw.status || raw.operationDecision || raw.employeeBResponse;
      if (!isActionableSwapStatus(status)) return;
      next.shiftSwapRequests += 1;
      next.pending += 1;
    });

    return normalizeRequestsSnapshot(next);
  } catch (error) {
    console.log('Dashboard request stats load error:', error);
    return normalizeRequestsSnapshot(fallback);
  }
}

function isActionableSwapStatus(statusValue: any) {
  const status = String(statusValue || '').trim().toLowerCase();
  return ACTIONABLE_SWAP_STATUSES.has(status) || (status.includes('pending') && !status.includes('reject') && !status.includes('cancel'));
}

function tallyRequestStatus(target: { pending: number; approved: number; rejected: number }, statusValue: any) {
  const status = String(statusValue || '').trim().toLowerCase();
  if (!status) {
    target.pending += 1;
    return;
  }

  if (status.includes('reject') || status.includes('declin') || status.includes('cancel')) {
    target.rejected += 1;
    return;
  }

  if (status.includes('approv') || status === 'accepted' || status.includes('closed') || status.includes('completed')) {
    target.approved += 1;
    return;
  }

  target.pending += 1;
}

function safeCount(value: any) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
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
  exportCard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 92, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 16, ...shadow.soft },
  exportIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  exportTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  exportSub: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '800', marginTop: 3 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, marginBottom: 10 },
  sectionIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  sectionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  sectionCard: { marginBottom: 16 },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  coverageBlockHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, justifyContent: 'space-between' },
  coverageTotal: { color: colors.coral, fontSize: 26, fontWeight: '900' },
  coverageGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginTop: 14, alignItems: 'flex-start' },
  coverageTile: { width: '31%', minWidth: 0, flexGrow: 0, flexShrink: 0, minHeight: 122, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, ...shadow.soft },
  compactCoverageTile: { width: '48%', minWidth: 0, minHeight: 116, flexGrow: 0 },
  fullWidthTile: { width: '100%', minWidth: 0 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tileIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  tilePct: { fontSize: 10, fontWeight: '900' },
  valueLine: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 11 },
  tileValue: { color: colors.text, fontSize: 24, lineHeight: 28, fontWeight: '900' },
  tileIdeal: { color: colors.mutedText, fontSize: 12, fontWeight: '900', marginBottom: 2 },
  tileTitle: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 4 },
  tileLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '800', marginTop: 2 },
  tileNote: { fontSize: 10, fontWeight: '900', marginTop: 6 },
  tileMutedNote: { color: colors.mutedText, fontSize: 9, fontWeight: '900', marginTop: 6 },
  progressBg: { height: 7, borderRadius: 999, backgroundColor: colors.cream2, overflow: 'hidden', marginTop: 9 },
  progressFill: { height: '100%', borderRadius: 999 },
  divider: { height: 1, backgroundColor: colors.lightBorder, marginVertical: 20 },
  weekHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  bigNumber: { color: colors.coral, fontSize: 30, fontWeight: '900' },
  weekGraph: { alignItems: 'stretch', gap: 10, marginTop: 16, paddingRight: 4 },
  weekItem: { width: 122, minHeight: 126, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingVertical: 12, paddingHorizontal: 10, ...shadow.soft },
  weekDayBar: { backgroundColor: colors.coral },
  weekNightBar: { backgroundColor: colors.navy },
  weekDate: { color: colors.text, fontSize: 11, fontWeight: '900' },
  weekMetricRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  weekMetricLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  weekMetricValue: { color: colors.text, fontSize: 11, fontWeight: '900' },
  weekTrack: { height: 8, borderRadius: 999, backgroundColor: colors.cream2, overflow: 'hidden', marginTop: 6 },
  weekTrackFill: { height: '100%', borderRadius: 999 },
  weekNums: { color: colors.mutedText, fontSize: 10, fontWeight: '900', marginTop: 10 },
  clinicGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14, alignItems: 'flex-start' },
  clinicTile: { width: '48%', minWidth: 0, flexGrow: 0, minHeight: 136, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, ...shadow.soft },
  compactClinicTile: { width: '100%', minWidth: 0, minHeight: 116 },
  clinicTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  educationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  onCallRail: { gap: 10, paddingRight: 4 },
  onCallChip: { width: 124, minHeight: 88, borderRadius: 18, backgroundColor: colors.cream2, padding: 12, justifyContent: 'space-between', borderWidth: 1, borderColor: colors.lightBorder },
  onCallDate: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  onCallName: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 10 },
  onCallNameCompact: { fontSize: 12, lineHeight: 16 },
  requestGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  requestStat: { width: '47.5%', minHeight: 86, borderRadius: 18, backgroundColor: colors.cream2, padding: 14 },
  requestDot: { width: 10, height: 10, borderRadius: 5 },
  requestValue: { color: colors.text, fontSize: 28, fontWeight: '900', marginTop: 8 },
  requestTitle: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  statusBarWrap: { flexDirection: 'row', height: 12, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.cream2, marginTop: 16 },
  statusSegment: { height: '100%' },
  emptyText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19 },

  tapHintRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 7 },
  tapHintText: { color: colors.mutedText, fontSize: 9, fontWeight: '900' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(14,28,49,0.48)', justifyContent: 'flex-end' },
  staffSheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 20 },
  sheetHandle: { alignSelf: 'center', width: 48, height: 5, borderRadius: 999, backgroundColor: colors.lightBorder, marginBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  sheetTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  sheetSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  sheetClose: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  sheetSummaryRow: { flexDirection: 'row', gap: 10, marginTop: 12, marginBottom: 10 },
  sheetSummaryPill: { flex: 1, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, alignItems: 'center' },
  sheetSummaryLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  sheetSummaryValue: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 2 },
  staffList: { marginTop: 4, flex: 1 },
  staffListContent: { gap: 9, paddingBottom: 28 },
  staffRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10 },
  staffAvatar: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  staffAvatarText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  staffName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  staffMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 2 },
  shiftCodeBadge: { minWidth: 48, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center' },
  shiftCodeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  staffEmptyBox: { minHeight: 120, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 18 },
  modalAdFooter: { marginTop: 10, marginBottom: 8 },
  staffGridScreen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: 16 },
  staffGridHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  staffGridTitleColumn: { flex: 1, minWidth: 0 },
  staffSearchBox: {
    minHeight: 48,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 10,
  },
  staffSearchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 14, fontWeight: '800', padding: 0 },
  trainerSearchBox: { marginBottom: 12 },
  staffGridList: { flex: 1 },
  staffGridContent: { paddingBottom: 110 },
  staffGridEmptyContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 110 },
  staffGridRow: { gap: 10 },
  staffGridCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 128,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
    marginBottom: 10,
  },
  staffGridCardExcluded: {
    backgroundColor: '#F1F3F5',
    borderColor: '#D5DAE0',
    opacity: 0.72,
  },
  staffGridTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 9 },
  staffMiniAvatar: {
    width: 34,
    height: 34,
    borderRadius: 13,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staffMiniAvatarExcluded: { backgroundColor: '#E3E7EC' },
  shiftCodeBadgeSmall: {
    minWidth: 42,
    borderRadius: 13,
    backgroundColor: colors.navy,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  shiftCodeBadgeExcluded: { backgroundColor: '#7C8794' },
  staffGridName: { color: colors.text, fontSize: 13, fontWeight: '900', lineHeight: 17, minHeight: 34, minWidth: 0 },
  staffGridTextExcluded: { color: '#7C8794' },
  excludedBadge: { alignSelf: 'flex-start', marginTop: 4, borderRadius: 999, backgroundColor: '#D8DEE6', color: '#56616F', paddingHorizontal: 8, paddingVertical: 3, fontSize: 9, fontWeight: '900', overflow: 'hidden' },
  staffGridMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 7 },
  staffGridArea: { color: colors.coral, fontSize: 10, fontWeight: '900', marginTop: 4 },
  orienteeBadgeBox: {
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    paddingHorizontal: 9,
    paddingVertical: 8,
    gap: 3,
  },
  orienteeBadgeTitle: { color: colors.blue, fontSize: 10, fontWeight: '900' },
  orienteeBadgeNames: { color: colors.text, fontSize: 10, lineHeight: 14, fontWeight: '800' },

  modalTabs: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  modalTab: { flex: 1, minHeight: 44, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  modalTabActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  modalTabText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  modalTabTextActive: { color: '#FFFFFF' },
  addStaffBox: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10 },
  addStaffButton: { minHeight: 44, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  addStaffButtonText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  addStaffTitle: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 8 },
  addStaffInput: { minHeight: 44, borderRadius: 14, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, color: colors.text, fontSize: 14, fontWeight: '800', paddingHorizontal: 12, marginBottom: 8 },
  codePillRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lookupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -2, marginBottom: 8 },
  lookupText: { flex: 1, color: colors.mutedText, fontSize: 11, fontWeight: '800', lineHeight: 16 },
  codePickerBox: { marginBottom: 10 },
  codePickerTitle: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginBottom: 7 },
  codePickerWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  codePill: { minWidth: 48, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  codePillActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  codePillText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  codePillTextActive: { color: '#fff' },
  addStaffActions: { flexDirection: 'row', gap: 10 },
  smallCancelBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  smallCancelText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  smallSaveBtn: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  smallSaveText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  staffActionHint: { color: colors.mutedText, fontSize: 9, fontWeight: '900', marginTop: 6 },
  loadStatsList: { flex: 1 },
  loadStatsContent: { paddingBottom: 110, gap: 10 },
  loadStatsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, writingDirection: 'ltr', alignItems: 'flex-start' },
  loadStatsHeaderBox: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 2 },
  loadStatsHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  loadStatsHeaderSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  loadStatsRow: { width: '48%', minWidth: 0, flexGrow: 0, minHeight: 96, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10 },
  compactLoadStatsRow: { width: '48%', minWidth: 0, flexGrow: 0 },
  matchedOrienteeRow: { borderColor: 'rgba(91,161,126,0.34)', backgroundColor: '#F4FBF7' },
  assignableOrienteeRow: { borderColor: colors.coral, backgroundColor: colors.coralSoft },
  orienteeDetailTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  orienteeStatusPill: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, fontSize: 8, fontWeight: '900' },
  orienteeStatusMatched: { color: colors.sage, backgroundColor: '#E7F5EC' },
  orienteeStatusUnmatched: { color: colors.coral, backgroundColor: '#FFF0ED' },
  orienteeStatusUnassigned: { color: colors.amber, backgroundColor: '#FFF6DE' },
  assignHint: { color: colors.coral, fontSize: 11, fontWeight: '900', marginTop: 8 },
  trainerActionButton: { minHeight: 44, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 10 },
  trainerActionButtonChange: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.navy },
  trainerActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  trainerActionTextChange: { color: colors.navy },
  loadAreaName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  loadAreaMetric: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 5 },
  recheckMatchesButton: { minHeight: 46, borderRadius: 16, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 10 },
  recheckMatchesButtonDisabled: { opacity: 0.72 },
  recheckMatchesText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  recheckMatchesStatus: { marginTop: -4, marginBottom: 10, textAlign: 'center', color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  actionOverlay: { flex: 1, backgroundColor: 'rgba(14,28,49,0.54)' },
  actionOverlaySafe: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  actionSheet: { width: '100%', maxWidth: 520, maxHeight: '88%', borderRadius: 26, backgroundColor: '#FFFFFF', padding: 18, paddingTop: 20, ...shadow.soft },
  actionSheetClose: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
    ...shadow.soft,
  },
  actionIconBox: { width: 58, height: 58, borderRadius: 22, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  actionTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  actionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 8, marginBottom: 16 },
  orienteePickerHeader: { borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginTop: 10, marginBottom: 14 },
  orienteePickerLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  orienteePickerName: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 5 },
  orienteePickerMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '900', marginTop: 4 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, writingDirection: 'ltr', justifyContent: 'center' },
  actionButton: { width: '31.5%', minWidth: 134, maxWidth: 198, flexGrow: 0, minHeight: 56, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  compactActionButton: { width: '47.5%', minWidth: 132, maxWidth: 176, flexGrow: 0 },
  trainerCandidateButton: { width: '47%', minWidth: 150, maxWidth: 230, minHeight: 86, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  compactTrainerCandidateButton: { width: '47%', minWidth: 138, maxWidth: 210 },
  actionButtonPrimary: { backgroundColor: colors.navy, borderColor: colors.navy },
  actionButtonDanger: { backgroundColor: '#EF5350', borderColor: '#EF5350' },
  actionButtonCancel: { backgroundColor: '#FFFFFF' },
  actionButtonDisabled: { opacity: 0.68 },
  actionButtonText: { color: colors.text, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  trainerBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 4 },
  trainerBadge: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, fontSize: 9, fontWeight: '900', textAlign: 'center', marginTop: 5 },
  trainerBadgeCurrent: { color: '#FFFFFF', backgroundColor: colors.navy },
  trainerBadgeSuggested: { color: colors.sage, backgroundColor: '#E7F5EC' },
  trainerBadgeAvailable: { color: colors.navy, backgroundColor: colors.blueSoft },
  actionButtonSub: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'center', marginTop: 3 },
  actionButtonPrimaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonDangerText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonCancelText: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  trainerConfirmBox: { borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 16, gap: 12, marginTop: 4 },
  trainerConfirmTitle: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  trainerConfirmLine: { borderRadius: 16, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, gap: 4 },
  trainerConfirmLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  trainerConfirmValue: { color: colors.text, fontSize: 14, fontWeight: '900' },
  trainerConfirmMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  trainerConfirmActions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  trainerConfirmButton: { flex: 1, minHeight: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  trainerConfirmCancel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  trainerConfirmPrimary: { backgroundColor: colors.navy, borderWidth: 1, borderColor: colors.navy },

});
