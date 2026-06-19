import React, { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, roleKey, ui } from './DutySyncUI';
import DutySyncAdBanner from './DutySyncAdBanner';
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
  normalizeOrienteeShiftKey,
  orienteeMatchesArea,
  orienteeMatchesTrainer,
  parseOrienteeCode,
  resolveOrienteeTrainerArea,
  resolveOrienteeTrainerShift,
  trainerMatchesOrienteeShift,
} from './orienteeUtils';
import { getOperationalShiftSlots, type OperationalShiftCode } from './shiftTiming';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const OWNER_REFRESH_TTL = 10 * 60 * 1000;
const DASHBOARD_CACHE_SCHEMA_VERSION = 'v4';
const DASHBOARD_SUMMARY_CACHE_KEY = `dutysync:dashboard:summary:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_COVERAGE_CACHE_KEY = `dutysync:dashboard:coverage:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_ONCALL_CACHE_KEY = `dutysync:dashboard:oncall:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const DASHBOARD_META_CACHE_KEY = `dutysync:dashboard:meta:${DASHBOARD_CACHE_SCHEMA_VERSION}`;
const COVERAGE_TYPES = ['cc', 'gc', 'admin', 'ambulatory'];
const ACTIVE_EVENT_IMPACT_STATUSES = [
  'pending_operation_review',
  'approved_schedule_pending_update',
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
  isExcluded?: boolean;
  adjustmentStatus?: 'excluded' | 'manual' | 'transferred';
};

type OrienteeStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  sourceRosterType?: string;
  orienteeCode: string;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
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
  trainerName: string;
  trainerCode: string;
  trainerEmployeeId?: string;
  hasTrainer: boolean;
  status: 'matched' | 'manual' | 'unmatched' | 'unassigned';
  reason: string;
  entry: OrienteeStaffMember;
  manualAssignment?: OrienteeManualAssignment;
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

type CoverageAdjustChangeHandler = (nextSelected?: SelectedCoverageTile | null) => void;

export default function OperationsDashboardScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const isOwnerUser = roleKey(user?.role) === 'owner';
  const refreshCooldownMs = isOwnerUser ? OWNER_REFRESH_TTL : TWO_HOURS;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [coverage, setCoverage] = useState<any>(null);
  const [onCallWeek, setOnCallWeek] = useState<any[]>([]);
  const [selectedCoverageTile, setSelectedCoverageTile] = useState<SelectedCoverageTile | null>(null);

  useEffect(() => {
    loadDashboard();
    const unsubscribe = navigation?.addListener?.('focus', () => loadDashboard());
    return unsubscribe;
  }, [navigation, user?.employeeId, user?.id, user?.email, user?.role]);

  useEffect(() => {
    const timer = setInterval(() => {
      void loadDashboard();
    }, TWO_HOURS);
    return () => clearInterval(timer);
  }, [navigation, user?.employeeId, user?.id, user?.email, user?.role]);

  async function loadDashboard(force = false, bypassCooldown = false) {
    try {
      const [cachedSummary, cachedCoverage, cachedOnCall] = await Promise.all([
        readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),
        readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),
        readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),
      ]);
      const hasUsableCache = !!cachedSummary || !!cachedCoverage || Array.isArray(cachedOnCall);
      if (hasUsableCache) {
        setSummary(cachedSummary || fallbackSummary());
        setCoverage(cachedCoverage || fallbackCoverageSettings());
        setOnCallWeek(Array.isArray(cachedOnCall) ? cachedOnCall : []);
        setLoading(false);
      } else {
        setLoading(true);
      }

      const meta = await readDashboardMeta(user);
      const canHitServer = bypassCooldown || shouldHitServer({ isOwnerUser, force, meta, refreshCooldownMs });

      if (!canHitServer) {
        if (!hasUsableCache) {
          setSummary(fallbackSummary());
          setCoverage(fallbackCoverageSettings());
          setOnCallWeek([]);
        }
        return;
      }

      const scheduleStatus = await loadScheduleStatus();
      const currentRosterUploadId = String(scheduleStatus?.rosterUploadId || '').trim();
      const cachedRosterUploadId = String(cachedSummary?.scheduleStatus?.rosterUploadId || '').trim();
      const todayIso = toIsoDate(new Date());
      const cachedTodayDate = String(cachedSummary?.todayCoverage?.date || '').trim();
      const canLightRefresh = !force && !!cachedSummary && !!cachedRosterUploadId && cachedRosterUploadId === currentRosterUploadId && cachedTodayDate === todayIso;

      if (canLightRefresh) {
        const { current: currentSlot, next: nextSlot } = getOperationalShiftSlots(new Date());
        const baseTodayCoverage = normalizeCoverageDay(cachedSummary.todayCoverage || fallbackCoverageDay(currentSlot.date, currentSlot.shift));
        const baseNextCoverage = normalizeCoverageDay(cachedSummary.nextCoverage || fallbackCoverageDay(nextSlot.date, nextSlot.shift));
        const cachedWeeklyCoverage = Array.isArray(cachedSummary.weeklyCoverage) ? cachedSummary.weeklyCoverage.map(normalizeCoverageDay) : [baseTodayCoverage];
        const eventDates = uniqueStrings([baseTodayCoverage.date, baseNextCoverage.date, ...cachedWeeklyCoverage.map((day: CoverageDay) => day.date)]);
        const [todayLoadStats, eventImpactsByDate] = await Promise.all([
          loadLoadStatsForDate(baseTodayCoverage.date),
          loadActiveEventImpactMap(eventDates),
        ]);
        const adjustedTodayCoverage = applyEventImpactsToCoverageDay(baseTodayCoverage, eventImpactsByDate[baseTodayCoverage.date] || []);
        const adjustedNextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
        const adjustedWeeklyCoverage = cachedWeeklyCoverage.map((day: CoverageDay) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
        const nextSummary = {
          ...cachedSummary,
          todayCoverage: adjustedTodayCoverage,
          nextCoverage: adjustedNextCoverage,
          weeklyCoverage: adjustedWeeklyCoverage,
          loadStatsToday: todayLoadStats,
          staffAdjustmentsToday: {},
          scheduleStatus,
          coverageSource: 'rosterDailyCoverage',
          lastRefreshAt: new Date().toISOString(),
          refreshMode: 'light',
        };
        setSummary(nextSummary);
        await Promise.all([
          writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),
          writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),
        ]);
        return;
      }

      const [summarySnap, coverageSnap, weeklyCoverage, nextOnCall] = await Promise.all([
        getDoc(doc(db, 'summaries', 'dashboard_current')),
        getDoc(doc(db, 'settings', 'coverage')),
        loadWeeklyRosterCoverage(),
        loadOnCallForwardWeek(),
      ]);

      const { current: baseTodayCoverage, next: baseNextCoverage } = await loadOperationalCoveragePair();
      const eventDates = uniqueStrings([baseTodayCoverage.date, baseNextCoverage.date, ...weeklyCoverage.map((day) => day.date)]);
      const [todayLoadStats, eventImpactsByDate] = await Promise.all([
        loadLoadStatsForDate(baseTodayCoverage.date),
        loadActiveEventImpactMap(eventDates),
      ]);
      const adjustedWeeklyCoverage = weeklyCoverage.map((day) => applyEventImpactsToCoverageDay(day, eventImpactsByDate[day.date] || []));
      const todayCoverage = adjustedWeeklyCoverage[0] || baseTodayCoverage;
      const nextCoverage = applyEventImpactsToCoverageDay(baseNextCoverage, eventImpactsByDate[baseNextCoverage.date] || []);
      const baseSummary = {
        ...fallbackSummary(),
        ...(cachedSummary && typeof cachedSummary === 'object' ? cachedSummary : {}),
        ...(summarySnap.exists() ? summarySnap.data() : {}),
      };
      const nextSummary = {
        ...baseSummary,
        todayCoverage,
        nextCoverage,
        weeklyCoverage: adjustedWeeklyCoverage,
        loadStatsToday: todayLoadStats,
        staffAdjustmentsToday: {},
        requestsSnapshot: normalizeRequestsSnapshot(baseSummary.requestsSnapshot),
        scheduleStatus,
        coverageSource: 'rosterDailyCoverage',
        lastRefreshAt: new Date().toISOString(),
      };
      const nextCoverageSettings = normalizeCoverageSettings(coverageSnap.exists() ? coverageSnap.data() : null);

      setSummary(nextSummary);
      setCoverage(nextCoverageSettings);
      setOnCallWeek(nextOnCall);

      await Promise.all([
        writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),
        writeCachedJson(DASHBOARD_COVERAGE_CACHE_KEY, nextCoverageSettings),
        writeCachedJson(DASHBOARD_ONCALL_CACHE_KEY, nextOnCall),
        writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),
      ]);
    } catch (error) {
      console.log('Dashboard load error:', error);
      const [cachedSummary, cachedCoverage, cachedOnCall] = await Promise.all([
        readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),
        readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),
        readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),
      ]);
      setSummary(cachedSummary || fallbackSummary());
      setCoverage(cachedCoverage || fallbackCoverageSettings());
      setOnCallWeek(Array.isArray(cachedOnCall) ? cachedOnCall : []);
    } finally {
      setLoading(false);
    }
  }

  const data = summary || fallbackSummary();
  const c = coverage || fallbackCoverageSettings();
  const { current: currentSlot, next: nextSlot } = getOperationalShiftSlots(new Date());
  const today = normalizeCoverageDay(data.todayCoverage || fallbackCoverageDay(currentSlot.date, currentSlot.shift));
  const nextCoverage = normalizeCoverageDay(data.nextCoverage || fallbackCoverageDay(nextSlot.date, nextSlot.shift));
  const weeklyCoverage: CoverageDay[] = (Array.isArray(data.weeklyCoverage) ? data.weeklyCoverage : [today]).map(normalizeCoverageDay);
  const clinicCoverageDays = useMemo(() => {
    const baseDays = weeklyCoverage.length ? weeklyCoverage : [today];
    const nextBusinessDays = baseDays.filter((item) => isClinicBusinessDay(item.date));
    if (nextBusinessDays.length >= 2) return nextBusinessDays;

    const existingDates = new Set(baseDays.map((item) => item.date));
    const fallbackDays = [...nextBusinessDays];
    let cursor = new Date();

    while (fallbackDays.length < 2) {
      const iso = toIsoDate(cursor);
      if (isClinicBusinessDay(iso) && !existingDates.has(iso)) {
        fallbackDays.push(fallbackCoverageDay(iso));
      }
      cursor = addDays(cursor, 1);
    }

    return fallbackDays;
  }, [weeklyCoverage, today]);

  const weeklySharedMax = useMemo(
    () => weeklyCoverage.reduce((maxValue, item) => Math.max(maxValue, safeNumber(item.dayShift), safeNumber(item.nightShift)), 1),
    [weeklyCoverage],
  );

  const shiftCoverageBlocks = useMemo(() => {
    const dayBlock = {
      key: 'day',
      date: today.date,
      title: 'Day Shift Coverage',
      total: today.dayShift,
      items: [
        makeCoverageTileItem('CC Staff', 'cc', 'day', today.ccDay, getCoverageMinimumTotal(c, 'cc', 'day'), 'medical-outline', today, data.loadStatsToday?.DAY?.cc || null),
        makeCoverageTileItem('GC Staff', 'gc', 'day', today.gcDay, getCoverageMinimumTotal(c, 'gc', 'day'), 'people-outline', today, data.loadStatsToday?.DAY?.gc || null),
        makeCoverageTileItem('ER Staff', 'er', 'day', today.erDay, getCoverageMinimumTotal(c, 'er', 'day'), 'flash-outline', today, data.loadStatsToday?.DAY?.er || null),
      ],
    };

    const nightBlock = {
      key: 'night',
      date: today.date,
      title: 'Night Shift Coverage',
      total: today.nightShift,
      items: [
        makeCoverageTileItem('CC Staff', 'cc', 'night', today.ccNight, getCoverageMinimumTotal(c, 'cc', 'night'), 'medical-outline', today, data.loadStatsToday?.NIGHT?.cc || null),
        makeCoverageTileItem('GC Staff', 'gc', 'night', today.gcNight, getCoverageMinimumTotal(c, 'gc', 'night'), 'people-outline', today, data.loadStatsToday?.NIGHT?.gc || null),
        makeCoverageTileItem('ER Staff', 'er', 'night', today.erNight, getCoverageMinimumTotal(c, 'er', 'night'), 'flash-outline', today, data.loadStatsToday?.NIGHT?.er || null),
      ],
    };

    const nextShiftBlock = {
      key: 'next-shift',
      date: nextCoverage.date,
      title: nextCoverage.activeShift === 'night' ? 'Night Shift Coverage' : 'Day Shift Coverage',
      total: nextCoverage.activeShift === 'night' ? nextCoverage.nightShift : nextCoverage.dayShift,
      items: [
        makeCoverageTileItem('CC Staff', 'cc', nextCoverage.activeShift, nextCoverage.activeShift === 'night' ? nextCoverage.ccNight : nextCoverage.ccDay, getCoverageMinimumTotal(c, 'cc', nextCoverage.activeShift), 'medical-outline', nextCoverage, null),
        makeCoverageTileItem('GC Staff', 'gc', nextCoverage.activeShift, nextCoverage.activeShift === 'night' ? nextCoverage.gcNight : nextCoverage.gcDay, getCoverageMinimumTotal(c, 'gc', nextCoverage.activeShift), 'people-outline', nextCoverage, null),
        makeCoverageTileItem('ER Staff', 'er', nextCoverage.activeShift, nextCoverage.activeShift === 'night' ? nextCoverage.erNight : nextCoverage.erDay, getCoverageMinimumTotal(c, 'er', nextCoverage.activeShift), 'flash-outline', nextCoverage, null),
      ],
    };

    return today.activeShift === 'night' ? [nightBlock, nextShiftBlock] : [dayBlock, nextShiftBlock];
  }, [today, nextCoverage, c, data.loadStatsToday]);

  const activeShift = today.activeShift === 'night' ? 'Night' : 'Day';
  const activeCoverage = {
    cc: today.activeShift === 'night' ? today.ccNight : today.ccDay,
    gc: today.activeShift === 'night' ? today.gcNight : today.gcDay,
    er: today.activeShift === 'night' ? today.erNight : today.erDay,
  };
  const totalActive = activeCoverage.cc + activeCoverage.gc + activeCoverage.er;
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
                <TouchableOpacity style={[s.refreshOrb, !canRefresh && s.refreshOrbDisabled]} onPress={refreshData} disabled={refreshing || !canRefresh}>
                  {refreshing ? <ActivityIndicator color="#fff" /> : <Ionicons name="refresh" size={28} color="#fff" />}
                </TouchableOpacity>
              </View>

              <View style={s.shiftPillRow}>
                <View style={s.shiftPill}>
                  <Ionicons name={today.activeShift === 'night' ? 'moon-outline' : 'sunny-outline'} size={18} color="#FFD577" />
                  <Text style={s.shiftPillText}>{activeShift} Shift</Text>
                </View>
                <Text style={s.liveDate}>{formatShortDate(today.date)}</Text>
              </View>

              <View style={s.heroMetrics}>
                <HeroMetric icon="sunny-outline" label="Day" value={today.dayShift} />
                <HeroMetric icon="moon-outline" label="Night" value={today.nightShift} />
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
                    onTilePress={setSelectedCoverageTile}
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
              date={clinicCoverageDays[0]?.date}
              item={clinicCoverageDays[0] || fallbackCoverageDay(nextClinicBusinessDateIso(new Date()))}
              settings={c}
              onTilePress={setSelectedCoverageTile}
            />
            <ClinicsDayCard
              title="Next Clinic Day"
              date={clinicCoverageDays[1]?.date}
              item={clinicCoverageDays[1] || fallbackCoverageDay(nextClinicBusinessDateIso(addDays(new Date(), 1)))}
              settings={c}
              onTilePress={setSelectedCoverageTile}
            />

            <SectionHeader icon="school-outline" title="Education" subtitle="Educator coverage" />
            <PremiumCard style={s.sectionCard}>
              <View style={s.educationRow}>
                <ClinicTile
                  icon="school-outline"
                  title="Today 9D"
                  label="Education"
                  value={weeklyCoverage[0]?.educator9D || 0}
                  ideal={getEducationIdealCount(c)}
                  staffCount={makeDetailTileItem('Today 9D', 'educator9d', 'education', weeklyCoverage[0]?.educator9D || 0, getEducationIdealCount(c), 'school-outline', weeklyCoverage[0] || fallbackCoverageDay(toIsoDate(new Date()))).value}
                  orienteeCount={countOrienteesForEducationTile(weeklyCoverage[0])}
                  onPress={() => setSelectedCoverageTile(makeDetailTileItem('Today 9D', 'educator9d', 'education', weeklyCoverage[0]?.educator9D || 0, getEducationIdealCount(c), 'school-outline', weeklyCoverage[0] || fallbackCoverageDay(toIsoDate(new Date()))))}
                />
                <ClinicTile
                  icon="calendar-number-outline"
                  title="Tomorrow 9D"
                  label="Education"
                  value={weeklyCoverage[1]?.educator9D || 0}
                  ideal={getEducationIdealCount(c)}
                  staffCount={makeDetailTileItem('Tomorrow 9D', 'educator9d', 'education', weeklyCoverage[1]?.educator9D || 0, getEducationIdealCount(c), 'calendar-number-outline', weeklyCoverage[1] || fallbackCoverageDay(toIsoDate(addDays(new Date(), 1)))).value}
                  orienteeCount={countOrienteesForEducationTile(weeklyCoverage[1])}
                  onPress={() => setSelectedCoverageTile(makeDetailTileItem('Tomorrow 9D', 'educator9d', 'education', weeklyCoverage[1]?.educator9D || 0, getEducationIdealCount(c), 'calendar-number-outline', weeklyCoverage[1] || fallbackCoverageDay(toIsoDate(addDays(new Date(), 1))))) }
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

          </>
        )}
        <CoverageStaffModal
          selected={selectedCoverageTile}
          user={user}
          rosterUploadId={data.scheduleStatus?.rosterUploadId || ''}
          settings={c}
          onChanged={(nextSelected) => {
            if (nextSelected) {
              setSelectedCoverageTile(nextSelected);
              setSummary((prev: any) => mergeSelectedTileIntoSummary(prev || fallbackSummary(), nextSelected));
            }
            void loadDashboard(true, true);
          }}
          onClose={() => setSelectedCoverageTile(null)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

async function loadWeeklyRosterCoverage() {
  const dates = Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(new Date(), index)));
  const docsByDate = await loadCoverageDocsByDates(dates);

  return dates.map((date, dateIndex) => {
    const docs = docsByDate[date] || COVERAGE_TYPES.map((type) => ({ rosterType: type }));
    return buildCoverageDay(date, docs);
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
      return { rosterType: type, ...(snap.exists() ? snap.data() : {}) };
    });
  });
  return docsByDate;
}

async function loadActiveEventImpactMap(dates: string[]) {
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
        .filter((event) => eventAppliesOnDate(event, date));
    } catch (error) {
      console.log('Dashboard event impact load error:', error);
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

async function loadOperationalCoveragePair(now = new Date()) {
  const slots = getOperationalShiftSlots(now);
  const docsByDate = await loadCoverageDocsByDates([slots.current.date, slots.next.date]);
  return {
    current: buildCoverageDay(slots.current.date, docsByDate[slots.current.date] || [], slots.current.shift),
    next: buildCoverageDay(slots.next.date, docsByDate[slots.next.date] || [], slots.next.shift),
  };
}

function buildCoverageDay(date: string, docs: any[], forcedShift?: OperationalShiftCode): CoverageDay {
  const slots = getOperationalShiftSlots(new Date());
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

  events.forEach((event) => {
    if (!eventAppliesOnDate(event, normalized.date)) return;
    const shift = normalizeDashboardShift(event.shift);
    if (!shift && (UNAVAILABLE_EVENT_TYPES.has(event.eventType) || SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === 'code_change')) return;

    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      removeEventEmployee(shift === 'night' ? nightStaff : dayStaff, event);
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
  const eventCode = String(event.originalShiftCode || '').trim().toUpperCase();
  if (eventCode && String(member.shiftCode || '').trim().toUpperCase() === eventCode) return true;
  return false;
}

function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (eventMatchesMember(list[index], event)) list.splice(index, 1);
  }
}

function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}

function inferAreaFromShiftCode(code: any, fallback: string) {
  const normalized = String(code || '').trim().toUpperCase();
  const number = Number((normalized.match(/\d+/) || [''])[0]);
  if (number >= 40 && number <= 45) return 'er';
  const base = normalizeEventArea(fallback);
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
        orienteeCode,
        trainerNumber: String(item?.trainerNumber || '').trim(),
        trainerScope: String(item?.trainerScope || '').trim().toLowerCase(),
        trainerRosterType: String(item?.trainerRosterType || '').trim().toLowerCase(),
        trainerShift: String(item?.trainerShift || '').trim().toLowerCase(),
        targetArea: String(item?.targetArea || '').trim().toLowerCase(),
        targetShift: String(item?.targetShift || '').trim().toLowerCase(),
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


async function loadLoadStatsForDate(date: string) {
  const ids = [
    `${date}_DAY_CC`,
    `${date}_DAY_GC`,
    `${date}_DAY_ER`,
    `${date}_NIGHT_CC`,
    `${date}_NIGHT_GC`,
    `${date}_NIGHT_ER`,
  ];
  const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, 'loadStatsShifts', id))));
  const result: any = { DAY: { cc: null, gc: null, er: null }, NIGHT: { cc: null, gc: null, er: null } };
  snaps.forEach((snap, index) => {
    if (!snap.exists()) return;
    const data: any = snap.data();
    const shift = String(data.shift || (ids[index].includes('_NIGHT_') ? 'NIGHT' : 'DAY')).toUpperCase();
    const fallbackGroup = ids[index].endsWith('_GC') ? 'gc' : ids[index].endsWith('_ER') ? 'er' : 'cc';
    const group = String(data.group || fallbackGroup).toLowerCase();
    result[shift] = result[shift] || {};
    result[shift][group] = normalizeLoadStatsSummary(data, date, shift, group as 'cc' | 'gc' | 'er');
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
  const category = String(member?.category || member?.area || '').toLowerCase();
  const shift = String(member?.shift || '').toLowerCase();
  const code = String(member?.shiftCode || '').replace(/\s+/g, '').toUpperCase();
  return category === 'educator9d' || /^9D\d+$/i.test(code) || (category === 'education' && shift === 'education');
}

function countEducator9D(list: OnDutyStaffMember[]) {
  return list.filter((member) => isEducator9DMember(member) && !(member as any).isExcluded).length;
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
  return ['cc', 'gc', 'ambulatory', 'educator9d', 'education'].includes(text);
}

function getRelevantOrienteesForSelectedTile(tile: SelectedCoverageTile | null) {
  if (!tile) return [];
  const orienteeStaff = Array.isArray(tile.orienteeStaff) ? tile.orienteeStaff : [];
  const area = String(tile.area || '').toLowerCase();
  if (area === 'educator9d' || area === 'education') return orienteeStaff;
  if (!selectedAreaSupportsOrientees(area)) return [];
  return orienteeStaff.filter((entry) => orienteeMatchesArea(entry, area));
}

function orienteeManualDocId(date: string, orienteeKey: string) {
  return `${date}_${String(orienteeKey || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || 'orientee'}`;
}

function orienteeKeyForEntry(entry: OrienteeStaffMember, tile?: SelectedCoverageTile | null) {
  const date = String(tile?.date || '').trim();
  const sourceArea = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType || tile?.area);
  const code = String(entry?.orienteeCode || entry?.shiftCode || 'O').trim().toUpperCase();
  const person = String(entry?.employeeIdNormalized || entry?.employeeId || entry?.employeeName || '').trim().toLowerCase();
  return [date, sourceArea || 'unknown', code || 'O', person || 'unknown'].join('|');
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

function getTrainerPoolForTile(tile: SelectedCoverageTile | null) {
  if (!tile) return [];
  const all = [
    ...(tile.coverageDay?.onDutyStaffDay || []),
    ...(tile.coverageDay?.onDutyStaffNight || []),
    ...(tile.coverageDay?.coverageStaff || []),
    ...(tile.allShiftStaff || []),
  ];
  const seen = new Set<string>();
  return all.filter((member) => {
    if (!member || member.isExcluded || isOrienteeShiftCode(member.shiftCode)) return false;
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
  return manualAssignments.find((item) => item.status !== 'inactive' && item.orienteeKey === key)
    || manualAssignments.find((item) => item.status !== 'inactive'
      && String(item.orienteeCode || '').trim().toUpperCase() === String(entry.orienteeCode || entry.shiftCode || '').trim().toUpperCase()
      && String(item.orienteeName || '').trim().toLowerCase() === String(entry.employeeName || '').trim().toLowerCase());
}

function getMatchedOrienteesForMember(
  member: OnDutyStaffMember,
  selectedArea: string,
  orienteeStaff: OrienteeStaffMember[],
  selectedShift?: string,
  manualAssignments: OrienteeManualAssignment[] = [],
  tile?: SelectedCoverageTile | null,
) {
  if (!selectedAreaSupportsOrientees(selectedArea)) return [];
  if (member?.isExcluded) return [];
  const memberKey = staffKey(member);
  return orienteeStaff.filter((entry) => {
    const manual = getManualAssignmentForEntry(entry, tile || null, manualAssignments);
    if (manual?.trainerEmployeeId || manual?.trainerEmployeeIdNormalized || manual?.trainerName) {
      const manualKey = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const trainerKey = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualKey && manualKey === trainerKey;
    }
    return orienteeMatchesTrainer(member, entry, selectedArea, selectedShift);
  }).map((entry) => {
    const manual = getManualAssignmentForEntry(entry, tile || null, manualAssignments);
    return manual ? { ...entry, trainerNumber: extractTrainerNumber(manual.trainerShiftCode || entry.trainerNumber) } : entry;
  });
}

function buildOrienteeDetailsRows(tile: SelectedCoverageTile | null, manualAssignments: OrienteeManualAssignment[] = []): OrienteeDetailRow[] {
  if (!tile) return [];
  const orienteeStaff = getRelevantOrienteesForSelectedTile(tile);
  const trainerPool = getTrainerPoolForTile(tile);
  const tileShift = getTileDefaultShift(tile);

  return orienteeStaff.map((entry) => {
    const sourceArea = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType || tile.area);
    const parsed = parseOrienteeCode(entry?.orienteeCode || entry?.shiftCode, sourceArea || tile.area, tileShift);
    const targetArea = resolveOrienteeTrainerArea(entry) || parsed.targetArea || sourceArea || normalizeOrienteeAreaKey(tile.area);
    const resolvedShift = resolveOrienteeTrainerShift(entry, tileShift);
    const targetShift = resolvedShift === 'current' ? tileShift : resolvedShift || tileShift;
    const trainerNumber = String(entry?.trainerNumber || parsed.trainerNumber || '').replace(/^0+/, '');
    const key = orienteeKeyForEntry(entry, tile);
    const manual = getManualAssignmentForEntry(entry, tile, manualAssignments);

    const automaticTrainer = trainerNumber
      ? trainerPool.find((member) => {
          const memberArea = normalizeOrienteeAreaKey(member.area || member.category || member.rosterType);
          if (targetArea && memberArea !== targetArea) return false;
          if (!trainerMatchesOrienteeShift(member, targetShift)) return false;
          return extractTrainerNumber(member.shiftCode) === trainerNumber;
        })
      : null;

    const manualTrainer = manual ? trainerPool.find((member) => {
      const manualId = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const memberId = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualId && manualId === memberId;
    }) : null;

    const resolvedTrainer = manualTrainer || (manual ? null : automaticTrainer);
    const hasManualTrainer = !!manual?.trainerName || !!manual?.trainerEmployeeId || !!manual?.trainerEmployeeIdNormalized;
    const hasTrainer = !!resolvedTrainer || hasManualTrainer;
    const trainerName = resolvedTrainer?.employeeName || manual?.trainerName || '';
    const trainerCode = resolvedTrainer?.shiftCode || manual?.trainerShiftCode || (trainerNumber ? `#${trainerNumber}` : '');
    const status: OrienteeDetailRow['status'] = hasManualTrainer
      ? 'manual'
      : resolvedTrainer
        ? 'matched'
        : trainerNumber
          ? 'unmatched'
          : 'unassigned';
    const reason = status === 'matched'
      ? 'Matched from schedule code'
      : status === 'manual'
        ? 'Manually assigned'
        : status === 'unmatched'
          ? `No ${formatAreaLabel(targetArea)} ${formatOrienteeShiftLabel(targetShift)} trainer found for ${trainerNumber}`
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

function countOrienteesForEducationTile(day?: CoverageDay | null) {
  return Array.isArray(day?.orienteeStaff) ? day!.orienteeStaff.length : 0;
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

async function loadOnCallForwardWeek() {
  const dates = Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(new Date(), index)));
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
    <TouchableOpacity style={s.coverageTile} onPress={onPress} activeOpacity={0.88}>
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


function CoverageStaffModal({ selected, user, rosterUploadId, onChanged, onClose, settings }: { selected: SelectedCoverageTile | null; user: any; rosterUploadId: string; onChanged: CoverageAdjustChangeHandler; onClose: () => void; settings: any }) {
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
  const currentSelected = viewSelected || selected;
  const rawStaff = Array.isArray(currentSelected?.staff) ? currentSelected.staff : [];
  const currentRole = roleKey(user?.role);
  const selectedArea = String(currentSelected?.area || '').toLowerCase();
  const selectedAdjustmentArea = adjustmentAreaKey(selectedArea);
  const canAdjust = false;
  const canManageOrientees = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const assignableShiftCodes = useMemo(() => getAssignableShiftCodesForTile(currentSelected), [currentSelected]);
  const availableShiftCodes = useMemo(() => getAvailableShiftCodesForTile(currentSelected), [currentSelected]);
  const requiresManualShiftCode = assignableShiftCodes.length > 0;
  const supportsLoadStats = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'educator9d', 'education'].includes(selectedArea);
  const clinicRowKey = clinicLoadStatsAreaKey(selectedArea);
  const relevantOrientees = useMemo(
    () => getRelevantOrienteesForSelectedTile(currentSelected),
    [currentSelected],
  );
  const orienteeDetailRows = useMemo(
    () => buildOrienteeDetailsRows(currentSelected, manualAssignments),
    [currentSelected, manualAssignments],
  );
  const matchedOrientees = orienteeDetailRows.filter((item) => item.status === 'matched' || item.status === 'manual').length;
  const unmatchedOrientees = orienteeDetailRows.filter((item) => item.status === 'unmatched').length;
  const unassignedOrientees = orienteeDetailRows.filter((item) => item.status === 'unassigned').length;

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

  useEffect(() => {
    let mounted = true;
    async function loadManualAssignments() {
      if (!currentSelected?.date) {
        setManualAssignments([]);
        return;
      }
      try {
        const q = query(collection(db, 'orienteeManualAssignments'), where('date', '==', currentSelected.date));
        const snap = await getDocs(q);
        if (!mounted) return;
        setManualAssignments(snap.docs.map((item) => ({ id: item.id, ...(item.data() as any) })).filter((item) => item.status !== 'inactive'));
      } catch (error) {
        console.log('Orientee manual assignments load error:', error);
        if (mounted) setManualAssignments([]);
      }
    }
    void loadManualAssignments();
    return () => { mounted = false; };
  }, [currentSelected?.date]);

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
    const takenTrainerKeys = new Set(
      orienteeDetailRows
        .filter((item) => item.hasTrainer && item.key !== row.key)
        .map((item) => String(item.trainerEmployeeId || item.trainerName || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const all = getTrainerPoolForTile(currentSelected);
    return all
      .filter((member) => {
        const area = normalizeOrienteeAreaKey(member.area || member.category || member.rosterType);
        if (!area) return false;
        if (!trainerMatchesOrienteeShift(member, normalizeOrienteeShiftKey(row.targetShift))) return false;
        const memberKey = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
        return !!memberKey && !takenTrainerKeys.has(memberKey);
      })
      .sort((a, b) => String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en'));
  }

  async function saveOrienteeManualAssignment(row: OrienteeDetailRow, trainer: OnDutyStaffMember) {
    if (!currentSelected) return;
    try {
      const assignment: OrienteeManualAssignment = {
        date: currentSelected.date,
        status: 'active',
        orienteeKey: row.key,
        orienteeName: row.orienteeName,
        orienteeCode: row.orienteeCode,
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
      const docId = orienteeManualDocId(currentSelected.date, row.key);
      await setDoc(doc(db, 'orienteeManualAssignments', docId), assignment, { merge: true });
      setManualAssignments((prev) => {
        const without = prev.filter((item) => item.orienteeKey !== row.key);
        return [...without, { ...assignment, id: docId }];
      });
      setAssignOrientee(null);
    } catch (error) {
      console.log('Orientee manual assignment save error:', error);
      Alert.alert('Error', 'Could not assign trainer to this trainee.');
    }
  }

  function showMemberActions(member: OnDutyStaffMember) {
    if (!canAdjust) return;
    setActionMember(member);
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
      <SafeAreaView style={s.staffGridScreen} edges={['top', 'bottom']}>
        <View style={s.staffGridHeader}>
          <View style={{ flex: 1 }}>
            <Text style={s.sheetTitle}>{currentSelected?.title || 'Coverage staff'}</Text>
            <Text style={s.sheetSub}>
              {currentSelected ? `${formatShortDate(currentSelected.date)} | ${formatSelectedShift(currentSelected.shift)} | ${currentSelected.value} counted` : ''}
            </Text>
          </View>
          <TouchableOpacity style={s.sheetClose} onPress={onClose} activeOpacity={0.85}>
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={s.modalTabs}>
          <TouchableOpacity style={[s.modalTab, tab === 'staff' && s.modalTabActive]} onPress={() => setTab('staff')} activeOpacity={0.88}>
            <Text style={[s.modalTabText, tab === 'staff' && s.modalTabTextActive]}>Staff List</Text>
          </TouchableOpacity>
          {supportsLoadStats && (
            <TouchableOpacity style={[s.modalTab, tab === 'load' && s.modalTabActive]} onPress={() => setTab('load')} activeOpacity={0.88}>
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
                <TouchableOpacity onPress={() => setSearch('')} activeOpacity={0.85}>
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
                      >
                        <Text style={s.smallCancelText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.smallSaveBtn} onPress={addManualStaff} activeOpacity={0.88}><Text style={s.smallSaveText}>Add</Text></TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <TouchableOpacity style={s.addStaffButton} onPress={() => setAddOpen(true)} activeOpacity={0.88}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={s.addStaffButtonText}>Add Staff</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <FlatList
              data={staff}
              key="coverage-staff-grid"
              numColumns={2}
              keyExtractor={(member, index) =>
                `${member.employeeIdNormalized || member.employeeId || member.employeeName || 'staff'}-${member.shiftCode || 'code'}-${index}`
              }
              style={s.staffGridList}
              contentContainerStyle={staff.length ? s.staffGridContent : s.staffGridEmptyContent}
              columnWrapperStyle={s.staffGridRow}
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
                  const memberOrientees = getMatchedOrienteesForMember(member, selectedArea, relevantOrientees, currentSelected?.shift, manualAssignments, currentSelected);
                  return (
                    <TouchableOpacity style={[s.staffGridCard, member.isExcluded && s.staffGridCardExcluded]} onPress={() => showMemberActions(member)} activeOpacity={canAdjust ? 0.82 : 1} disabled={!canAdjust}>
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
                      {canAdjust && <Text style={s.staffActionHint}>{member.isExcluded ? 'Tap to include' : 'Tap to adjust'}</Text>}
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
                {orienteeDetailRows.length ? (
                  <View style={s.loadStatsGrid}>
                    {orienteeDetailRows.map((row, index) => {
                      const canAssign = canManageOrientees && (row.status === 'unmatched' || row.status === 'unassigned');
                      return (
                        <TouchableOpacity key={row.key} style={[s.loadStatsRow, canAssign && s.assignableOrienteeRow]} onPress={() => canAssign && setAssignOrientee(row)} activeOpacity={canAssign ? 0.84 : 1} disabled={!canAssign}>
                          <View style={s.orienteeDetailTop}>
                            <Text style={s.loadAreaName} numberOfLines={2}>{index + 1}. {row.orienteeName} - {row.orienteeCode}</Text>
                            <Text style={[s.orienteeStatusPill, row.status === 'matched' || row.status === 'manual' ? s.orienteeStatusMatched : row.status === 'unmatched' ? s.orienteeStatusUnmatched : s.orienteeStatusUnassigned]}>{row.status.toUpperCase()}</Text>
                          </View>
                          <Text style={s.loadAreaMetric}>Trainer: {row.trainerName}{row.trainerCode ? ` (${row.trainerCode})` : ''}</Text>
                          <Text style={s.loadAreaMetric}>Target: {row.targetAreaLabel} {row.targetShiftLabel}</Text>
                          <Text style={s.loadAreaMetric}>From: {formatAreaLabel(row.sourceArea)} | Status: {row.status}</Text>
                          <Text style={s.loadAreaMetric}>{row.reason}</Text>
                          {canAssign ? <Text style={s.assignHint}>Tap to assign an available on-duty trainer</Text> : null}
                        </TouchableOpacity>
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
            {loadStatsRows.length ? (
              <View style={s.loadStatsGrid}>
                {loadStatsRows.map((row: any) => (
                  <View key={row.area} style={s.loadStatsRow}>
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
            )}
          </ScrollView>
        )}

        {!!assignOrientee && (
          <View style={s.actionOverlay}>
            <View style={s.actionSheet}>
              <View style={s.actionIconBox}>
                <Ionicons name="person-add-outline" size={30} color={colors.coral} />
              </View>
              <Text style={s.actionTitle}>Assign Trainer</Text>
              <Text style={s.actionSub}>{assignOrientee.orienteeName} | {assignOrientee.orienteeCode} | {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>
              <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={s.actionGrid} showsVerticalScrollIndicator={false}>
                {getAvailableTrainersForOrientee(assignOrientee).length ? getAvailableTrainersForOrientee(assignOrientee).map((trainer) => (
                  <TouchableOpacity key={staffKey(trainer)} style={s.actionButton} onPress={() => saveOrienteeManualAssignment(assignOrientee, trainer)} activeOpacity={0.88}>
                    <Text style={s.actionButtonText}>{trainer.employeeName}</Text>
                    <Text style={s.actionButtonSub}>{formatAreaLabel(trainer.area || trainer.category)} | {trainer.shiftCode} | {formatOrienteeShiftLabel(trainer.shift)}</Text>
                  </TouchableOpacity>
                )) : (
                  <View style={s.staffEmptyBox}>
                    <Ionicons name="information-circle-outline" size={24} color={colors.mutedText} />
                    <Text style={s.emptyText}>No available on-duty trainers for this orientee shift.</Text>
                  </View>
                )}
                <TouchableOpacity style={[s.actionButton, s.actionButtonCancel]} onPress={() => setAssignOrientee(null)} activeOpacity={0.88}>
                  <Text style={s.actionButtonCancelText}>Cancel</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        )}

        {!!actionMember && (
          <View style={s.actionOverlay}>
            <View style={s.actionSheet}>
              <View style={s.actionIconBox}>
                <Ionicons name={actionMember?.isExcluded ? 'refresh-outline' : 'swap-horizontal-outline'} size={30} color={colors.coral} />
              </View>
              <Text style={s.actionTitle}>{actionMember?.employeeName || 'Staff'}</Text>
              <Text style={s.actionSub}>Temporary adjustment for this shift only.</Text>
              <View style={s.actionGrid}>
                {actionMember?.isExcluded ? (
                  <TouchableOpacity style={[s.actionButton, s.actionButtonPrimary]} onPress={() => actionMember && includeMember(actionMember)} activeOpacity={0.88}>
                    <Text style={s.actionButtonPrimaryText}>Include in this shift</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity style={[s.actionButton, s.actionButtonDanger]} onPress={() => actionMember && excludeMember(actionMember)} activeOpacity={0.88}>
                    <Text style={s.actionButtonDangerText}>Exclude</Text>
                  </TouchableOpacity>
                )}
                {!actionMember?.isExcluded && STAFF_ADJUSTMENT_AREAS.filter((item) => item !== adjustmentAreaKey(currentSelected?.area)).map((target) => (
                  <TouchableOpacity key={target} style={s.actionButton} onPress={() => actionMember && transferMember(actionMember, target)} activeOpacity={0.88}>
                    <Text style={s.actionButtonText}>Transfer to {STAFF_ADJUSTMENT_LABELS[target] || target.toUpperCase()}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={[s.actionButton, s.actionButtonCancel]} onPress={() => setActionMember(null)} activeOpacity={0.88}>
                  <Text style={s.actionButtonCancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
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
  const clinicDay = item || fallbackCoverageDay(date || toIsoDate(new Date()));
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
  const numericValue = safeNumber(value);
  const numericIdeal = Math.max(0, safeNumber(ideal));
  const pct = percentOf(numericValue, numericIdeal);
  const good = numericIdeal > 0 ? numericValue >= numericIdeal : numericValue > 0;
  const color = good ? colors.sage : colors.coral;
  return (
    <TouchableOpacity style={[s.clinicTile, wide && s.clinicTileWide]} onPress={onPress} activeOpacity={0.88} disabled={!onPress}>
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

function normalizeCoverageDay(value: any): CoverageDay {
  const fallback = fallbackCoverageDay(toIsoDate(new Date()));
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
  if (!force) return Date.now() - lastServerRefreshAt.getTime() >= refreshCooldownMs;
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
  const slots = getOperationalShiftSlots(new Date());
  const activeShift = forcedShift
    ? forcedShift.toLowerCase() as 'day' | 'night'
    : date === slots.current.date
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

function fallbackSummary() {
  const slots = getOperationalShiftSlots(new Date());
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

function isClinicBusinessDay(dateIso?: string) {
  const date = dateIso ? parseIsoDateLocal(dateIso) : new Date();
  const day = date.getDay();
  return day !== 5 && day !== 6;
}

function nextClinicBusinessDateIso(startDate: Date) {
  let cursor = startDate;
  for (let i = 0; i < 14; i += 1) {
    const iso = toIsoDate(cursor);
    if (isClinicBusinessDay(iso)) return iso;
    cursor = addDays(cursor, 1);
  }
  return toIsoDate(startDate);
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
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, marginBottom: 10 },
  sectionIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  sectionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  sectionCard: { marginBottom: 16 },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  coverageBlockHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, justifyContent: 'space-between' },
  coverageTotal: { color: colors.coral, fontSize: 26, fontWeight: '900' },
  coverageGrid: { flexDirection: 'row', gap: 10, marginTop: 14 },
  coverageTile: { width: '31.5%', minHeight: 132, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, ...shadow.soft },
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
  clinicGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  clinicTile: { width: '48.4%', minHeight: 136, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, ...shadow.soft },
  clinicTileWide: { width: '100%', minHeight: 116 },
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
  sheetClose: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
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
  staffGridScreen: { flex: 1, backgroundColor: colors.cream, paddingHorizontal: 16, paddingTop: 8 },
  staffGridHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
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
  staffGridList: { flex: 1 },
  staffGridContent: { paddingBottom: 110 },
  staffGridEmptyContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 110 },
  staffGridRow: { gap: 10 },
  staffGridCard: {
    flex: 1,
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
  staffGridTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 },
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
  staffGridName: { color: colors.text, fontSize: 13, fontWeight: '900', lineHeight: 17, minHeight: 34 },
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
  lookupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -2, marginBottom: 8 },
  lookupText: { flex: 1, color: colors.mutedText, fontSize: 11, fontWeight: '800', lineHeight: 16 },
  codePickerBox: { marginBottom: 10 },
  codePickerTitle: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginBottom: 7 },
  codePickerWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  codePill: { minWidth: 48, minHeight: 34, borderRadius: 12, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  codePillActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  codePillText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  codePillTextActive: { color: '#fff' },
  addStaffActions: { flexDirection: 'row', gap: 10 },
  smallCancelBtn: { flex: 1, minHeight: 42, borderRadius: 14, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  smallCancelText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  smallSaveBtn: { flex: 1, minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  smallSaveText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  staffActionHint: { color: colors.mutedText, fontSize: 9, fontWeight: '900', marginTop: 6 },
  loadStatsList: { flex: 1 },
  loadStatsContent: { paddingBottom: 110, gap: 10 },
  loadStatsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, writingDirection: 'ltr' },
  loadStatsHeaderBox: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 2 },
  loadStatsHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  loadStatsHeaderSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  loadStatsRow: { width: '48%', minHeight: 112, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 14 },
  assignableOrienteeRow: { borderColor: colors.coral, backgroundColor: colors.coralSoft },
  orienteeDetailTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  orienteeStatusPill: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, fontSize: 8, fontWeight: '900' },
  orienteeStatusMatched: { color: colors.sage, backgroundColor: '#E7F5EC' },
  orienteeStatusUnmatched: { color: colors.coral, backgroundColor: '#FFF0ED' },
  orienteeStatusUnassigned: { color: colors.amber, backgroundColor: '#FFF6DE' },
  assignHint: { color: colors.coral, fontSize: 11, fontWeight: '900', marginTop: 8 },
  loadAreaName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  loadAreaMetric: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 5 },
  actionOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(14,28,49,0.54)', justifyContent: 'center', padding: 18, zIndex: 50, elevation: 50 },
  actionSheet: { borderRadius: 26, backgroundColor: '#FFFFFF', padding: 18, ...shadow.soft },
  actionIconBox: { width: 58, height: 58, borderRadius: 22, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  actionTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  actionSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 8, marginBottom: 16 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, writingDirection: 'ltr' },
  actionButton: { width: '48%', minHeight: 54, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  actionButtonPrimary: { backgroundColor: colors.navy, borderColor: colors.navy },
  actionButtonDanger: { backgroundColor: '#EF5350', borderColor: '#EF5350' },
  actionButtonCancel: { backgroundColor: '#FFFFFF' },
  actionButtonText: { color: colors.text, fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonSub: { color: colors.mutedText, fontSize: 10, fontWeight: '800', textAlign: 'center', marginTop: 3 },
  actionButtonPrimaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonDangerText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  actionButtonCancelText: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textAlign: 'center' },

});
