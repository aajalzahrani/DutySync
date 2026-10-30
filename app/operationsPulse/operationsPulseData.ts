import { getPeriodForDate } from '../usePeriodCalculation';
import { auth, cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { educationalViewAsRequest } from '../viewAs/viewAsRuntime';

export type PulseGroup = 'cc' | 'gc' | 'er';
export type PulseShift = 'day' | 'night';
export type PulseGroupFilter = PulseGroup | 'all';
export type PulseShiftFilter = PulseShift | 'all';
export type PulseRangeMode = 'period' | 'custom';

export type PulseRange = Readonly<{
  mode: PulseRangeMode;
  anchorDate: string;
  start: string;
  end: string;
  dates: readonly string[];
  label: string;
}>;

export type PulseCoveragePoint = Readonly<{
  date: string;
  group: PulseGroup;
  shift: PulseShift;
  need: number;
  minimumNeed: number;
  loadNeed: number | null;
  loadHours: number | null;
  plan: number;
  actual: number;
  planImpact: number;
  gap: number;
  loadStatus: 'submitted' | 'not_submitted';
  rosterDocuments: number;
  rosterStatus: 'complete' | 'partial' | 'missing';
  /** Additive read projection only; old stored need/gap remain planning data. */
  operational?: Readonly<{version:1; need:number|null; hours:number|null; chair:number|null;
    scheduled:number|null; source:string; provisional:boolean}>;
}>;

export type PulseEventDriver = Readonly<{
  key: string;
  label: string;
  eventType: string;
  value: number;
  negative: number;
  positive: number;
  count: number;
}>;

export type PulseEventReportItem = Readonly<{
  id: string;
  employeeId: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  date: string;
  shift: string;
  area: string;
  startDate: string;
  endDate: string;
  originalShiftCode: string;
  newShiftCode: string;
  code: string;
  hours: number;
  affectsActual: boolean;
  buckets: readonly string[];
  impactByBucket: Readonly<Record<string, number>>;
}>;

export type PulseEventReportRow = Readonly<{
  id: string;
  employeeId: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  shift: string;
  area: string;
  startDate: string;
  endDate: string;
  affectsActual: boolean;
  impact: number;
  operationalSlots: number;
}>;

export type PulseRequestSummary = Readonly<{
  total: number;
  vacation: number;
  daysOff: number;
  pending: number;
  approved: number;
  rejected: number;
}>;

export type PulseSwapSummary = Readonly<{
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}>;

export type PulseBookingSummary = Readonly<{
  total: number;
  confirmed: number;
  pending: number;
  cancelled: number;
}>;

export type PulseEducationSummary = Readonly<{
  totalActivities: number;
  completedActivities: number;
  scheduledSessions: number;
  totalCapacity: number;
  registeredEmployees: number;
  truncated: boolean;
}>;

export type PulseClinicSummary = Readonly<{
  pft: number;
  pr: number;
  bronchoscopy: number;
  ambulatory: number;
  total: number;
  submitted: boolean;
}>;

export type PulseCapacityGroup = Readonly<{
  key: string;
  staffCount: number;
  shiftsPerEmployee: number;
  capacity: number;
}>;

export type PulseCapacityArea = Readonly<{
  dayNeed: number;
  nightNeed: number;
  scheduleDays: number;
  dayRequired: number;
  nightRequired: number;
  requiredOperationalShifts: number;
  groups: readonly PulseCapacityGroup[];
  eligibleStaffCount: number;
  availableStaffShifts: number;
  balance: number;
  coveragePct: number;
  normalShiftsPerEmployee: number | null;
  requiredStaffEquivalent: number | null;
}>;

export type PulseCapacityState = Readonly<{
  status: 'confirmed' | 'edited' | 'inherited' | 'missing' | string;
  saved: boolean;
  sourcePeriodKey: string;
  config: any;
  calculated: Readonly<{
    scheduleDays: number;
    areas: Readonly<Record<PulseGroup, PulseCapacityArea>>;
    requiredOperationalShifts: number;
    availableStaffShifts: number;
    eligibleStaffCount: number;
    balance: number;
    coveragePct: number;
    normalShiftsPerEmployee: number | null;
    requiredStaffEquivalent: number | null;
  }> | null;
}>;

export type PulsePlanState = Readonly<{
  source: 'plan_baseline' | 'unavailable' | string;
  baselineStatus: string;
  baselineVersionId: string;
  eligibleOperationalEmployeeIds: readonly string[];
  baselineEligibleOperationalStaffCount: number;
  excludedNineCodeEmployeeCount: number;
}>;

export type PulseLeaveSummary = Readonly<{
  periodLabel: string;
  periodCount: number;
  requestedLeaveShifts: number;
  bookedLeaveShifts: number;
  requestedEmployees: number;
  bookedEmployees: number;
  utilizationPct: number | null;
  bookingVsRequestedPct: number | null;
  requiredOperationalShifts: number;
  eligibleOperationalStaffCount: number;
  excludedNineCodeEmployeeCount: number;
  baselineReady: boolean;
  capacityConfirmed: boolean;
}>;

export type PulseSourceState = Readonly<{
  coverage: 'ready' | 'error';
  loadStats: 'ready' | 'error';
  events: 'ready' | 'error';
  requests: 'ready' | 'error';
  swaps: 'ready' | 'error';
  bookings: 'ready' | 'error';
  education: 'ready' | 'error';
}>;

export type OperationsPulseData = Readonly<{
  range: PulseRange;
  periodLabel: string;
  coveragePoints: readonly PulseCoveragePoint[];
  eventDriversByDate: Readonly<Record<string, Readonly<Record<string, readonly PulseEventDriver[]>>>>;
  eventReportByDate: Readonly<Record<string, readonly PulseEventReportItem[]>>;
  requests: PulseRequestSummary;
  swaps: PulseSwapSummary;
  bookings: PulseBookingSummary;
  education: PulseEducationSummary;
  leave: PulseLeaveSummary;
  plan: PulsePlanState;
  capacity: PulseCapacityState;
  clinicsByDate: Readonly<Record<string, PulseClinicSummary>>;
  sourceState: PulseSourceState;
  completeness: Readonly<{
    rosterDocumentsFound: number;
    rosterDocumentsExpected: number;
    loadStatsSubmitted: number;
    loadStatsExpected: number;
  }>;
  latestLoadStatsUpdatedAtMillis: number;
}>;

type PulseReadModelDay = Readonly<{
  date: string;
  coveragePoints?: readonly PulseCoveragePoint[];
  eventDrivers?: Readonly<Record<string, readonly PulseEventDriver[]>>;
  eventReport?: readonly PulseEventReportItem[];
  clinic?: PulseClinicSummary;
  completeness?: Readonly<{
    rosterDocumentsFound?: number;
    rosterDocumentsExpected?: number;
    loadStatsSubmitted?: number;
    loadStatsExpected?: number;
  }>;
  latestLoadStatsUpdatedAtMillis?: number;
  planSource?: string;
  baselineVersionId?: string;
  baselineStatus?: string;
}>;

type PulseReadModelBundle = Readonly<{
  schemaVersion: number;
  period: Readonly<{
    key: string;
    year: number;
    period: number;
    label: string;
    start: string;
    end: string;
  }>;
  sourceState?: Partial<PulseSourceState>;
  plan?: Partial<PulsePlanState>;
  capacity?: Partial<PulseCapacityState>;
  days?: readonly PulseReadModelDay[];
  domains?: Readonly<Record<'requests' | 'swaps' | 'bookings' | 'education', Readonly<Record<string, any>>>>;
}>;

const READ_MODEL_SCHEMA_VERSION = 5;
const periodCache = new Map<string, { loadedAt: number; bundle: PulseReadModelBundle }>();
const inFlightPeriodLoads = new Map<string, Promise<PulseReadModelBundle>>();
let observedAuthSession: object | null = null;
let authSessionEpoch = 0;
function pulseCacheScope() {
  if (auth.currentUser !== observedAuthSession) { observedAuthSession=auth.currentUser; authSessionEpoch++;
    periodCache.clear(); inFlightPeriodLoads.clear(); }
  if (!auth.currentUser) throw new Error('Please sign in again.');
  return `${authSessionEpoch}:${auth.currentUser.uid}:${JSON.stringify(educationalViewAsRequest() || null)}`;
}

function pad2(value: number) { return String(value).padStart(2, '0'); }
export function toIsoDate(date: Date) { return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
export function parseIsoDate(value: string) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}
export function addIsoDays(value: string, days: number) {
  const date = parseIsoDate(value);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}
function enumerateDates(start: string, end: string) {
  const dates: string[] = [];
  let cursor = parseIsoDate(start);
  const last = parseIsoDate(end);
  while (cursor <= last) {
    dates.push(toIsoDate(cursor));
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1, 12, 0, 0, 0);
  }
  return dates;
}
function validIso(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')); }
function formatShortDate(value: string) { return parseIsoDate(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
function safeNumber(value: unknown) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
function normalizeStatusKey(value: unknown) { return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
function normalizeEmployeeId(value: unknown) {
  const normalized = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) return '';
  return /^\d+$/.test(normalized) ? normalized.replace(/^0+/, '') : normalized;
}
function rangesOverlap(leftStart: string, leftEnd: string, rightStart: string, rightEnd: string) { return leftStart <= rightEnd && leftEnd >= rightStart; }

export function resolvePulseRange(anchorIso: string, mode: PulseRangeMode, customStart?: string, customEnd?: string): PulseRange {
  const anchor = validIso(anchorIso) ? anchorIso : toIsoDate(new Date());
  if (mode === 'custom') {
    let start = validIso(String(customStart || '')) ? String(customStart) : anchor;
    let end = validIso(String(customEnd || '')) ? String(customEnd) : start;
    if (end < start) [start, end] = [end, start];
    return Object.freeze({
      mode,
      anchorDate: anchor,
      start,
      end,
      dates: Object.freeze(enumerateDates(start, end)),
      label: `Custom · ${formatShortDate(start)}–${formatShortDate(end)}`,
    });
  }
  const period = getPeriodForDate(parseIsoDate(anchor));
  const start = toIsoDate(period.startDate);
  const end = toIsoDate(period.endDate);
  return Object.freeze({ mode: 'period', anchorDate: anchor, start, end, dates: Object.freeze(enumerateDates(start, end)), label: `${period.label} · 42 days` });
}

function periodIdentity(date: string) {
  const period = getPeriodForDate(parseIsoDate(date));
  return { key: `${period.year}_p${period.period}`, anchorDate: toIsoDate(period.startDate) };
}
function validateBundle(value: any): PulseReadModelBundle {
  if (!value || typeof value !== 'object' || safeNumber(value.schemaVersion) !== READ_MODEL_SCHEMA_VERSION) throw new Error('Operations Pulse reporting data is not compatible with this app version.');
  if (!value.period || typeof value.period !== 'object' || !String(value.period.key || '').trim()) throw new Error('Operations Pulse reporting period is unavailable.');
  if (!Array.isArray(value.days)) throw new Error('Operations Pulse daily reporting data is unavailable.');
  return value as PulseReadModelBundle;
}
async function fetchPeriodBundle(anchorDate: string, options: Readonly<{ bypassCache?: boolean; retrySources?: boolean }> = {}) {
  const identity = periodIdentity(anchorDate);
  const scope = pulseCacheScope();
  const cacheKey = `${scope}:${identity.key}`;
  const cached = periodCache.get(cacheKey);
  if (!options.bypassCache && cached) return cached.bundle;
  const requestKey = `${cacheKey}:${options.retrySources ? 'retry' : 'read'}`;
  const existing = inFlightPeriodLoads.get(requestKey);
  if (existing) return existing;
  const pending = (async () => {
    const loadPulseReadModel = httpsCallable(cloudFunctions, 'loadOperationsPulseReadModel');
    const result = await loadPulseReadModel({ anchorDate: identity.anchorDate, retrySources: options.retrySources === true, clientSchemaVersion: READ_MODEL_SCHEMA_VERSION });
    const bundle = validateBundle((result as any)?.data);
    if (pulseCacheScope() !== scope) throw new Error('Your session changed. Please try again.');
    periodCache.set(cacheKey, { loadedAt: Date.now(), bundle });
    return bundle;
  })();
  inFlightPeriodLoads.set(requestKey, pending);
  try { return await pending; } finally { if (inFlightPeriodLoads.get(requestKey) === pending) inFlightPeriodLoads.delete(requestKey); }
}
function mergeSourceState(bundles: readonly PulseReadModelBundle[]): PulseSourceState {
  const keys: (keyof PulseSourceState)[] = ['coverage', 'loadStats', 'events', 'requests', 'swaps', 'bookings', 'education'];
  const state = {} as Record<keyof PulseSourceState, 'ready' | 'error'>;
  keys.forEach((key) => { state[key] = bundles.some((bundle) => bundle.sourceState?.[key] === 'error') ? 'error' : 'ready'; });
  return Object.freeze(state) as PulseSourceState;
}
function uniqueDomainItems(bundles: readonly PulseReadModelBundle[], type: 'requests' | 'swaps' | 'bookings' | 'education') {
  const items = new Map<string, any>();
  bundles.forEach((bundle) => Object.entries(bundle.domains?.[type] || {}).forEach(([id, item]) => items.set(id, item)));
  return items;
}
function itemOverlapsRange(item: any, range: PulseRange) {
  const start = String(item?.startDate || item?.createdDate || '').slice(0, 10);
  const end = String(item?.endDate || start).slice(0, 10);
  return !!start && !!end && rangesOverlap(start, end, range.start, range.end);
}
function summarizeRequests(items: Map<string, any>, range: PulseRange): PulseRequestSummary {
  let vacation = 0; let daysOff = 0; let pending = 0; let approved = 0; let rejected = 0; let total = 0;
  items.forEach((item) => {
    if (!itemOverlapsRange(item, range)) return;
    total += 1;
    if (String(item?.type || '') === 'days_off') daysOff += 1; else vacation += 1;
    const status = normalizeStatusKey(item?.status);
    if (status.includes('approved')) approved += 1;
    else if (status.includes('rejected') || status.includes('cancelled') || status.includes('canceled')) rejected += 1;
    else pending += 1;
  });
  return Object.freeze({ total, vacation, daysOff, pending, approved, rejected });
}
function summarizeSwaps(items: Map<string, any>, range: PulseRange): PulseSwapSummary {
  let total = 0; let pending = 0; let approved = 0; let rejected = 0;
  items.forEach((item) => {
    const yourShiftDate = String(item?.yourShiftDate || '').slice(0, 10);
    const colleagueShiftDate = String(item?.colleagueShiftDate || '').slice(0, 10);
    if (![yourShiftDate, colleagueShiftDate].some((date) => date >= range.start && date <= range.end)) return;
    total += 1;
    const status = normalizeStatusKey(item?.status);
    if (status === 'approved' || status.includes('closed_shift_started')) approved += 1;
    else if (status.includes('rejected') || status.includes('cancelled') || status.includes('canceled')) rejected += 1;
    else pending += 1;
  });
  return Object.freeze({ total, pending, approved, rejected });
}
function bookingOverlaps(item: any, range: PulseRange) {
  return (Array.isArray(item?.segments) ? item.segments : []).some((segment: any) => rangesOverlap(String(segment?.from || ''), String(segment?.to || ''), range.start, range.end));
}
function summarizeBookings(items: Map<string, any>, range: PulseRange): PulseBookingSummary {
  let confirmed = 0; let pending = 0; let cancelled = 0;
  items.forEach((item) => {
    if (!bookingOverlaps(item, range)) return;
    const status = normalizeStatusKey(item?.status);
    const isConfirmed = status.includes('confirmed') || status.includes('approved') || status.includes('accepted') || status.includes('completed') || status.includes('confirmation_sent');
    const isCancelled = status.includes('cancelled') || status.includes('canceled') || status.includes('rejected');
    if (isConfirmed) confirmed += 1; else if (isCancelled) cancelled += 1; else pending += 1;
  });
  return Object.freeze({ total: confirmed + pending + cancelled, confirmed, pending, cancelled });
}
function summarizeEducation(items: Map<string, any>, range: PulseRange): PulseEducationSummary {
  let totalActivities = 0; let completedActivities = 0; let scheduledSessions = 0; let totalCapacity = 0; let registeredEmployees = 0;
  items.forEach((item) => {
    const start = String(item?.startDateKey || '').slice(0, 10);
    const end = String(item?.endDateKey || start).slice(0, 10);
    if (!start || !end || !rangesOverlap(start, end, range.start, range.end)) return;
    totalActivities += 1;
    if (String(item?.status || '') === 'completed') completedActivities += 1;
    scheduledSessions += Math.max(0, safeNumber(item?.sessionCount));
    totalCapacity += Math.max(0, safeNumber(item?.capacity));
    registeredEmployees += Math.max(0, safeNumber(item?.registeredEmployeeCount));
  });
  return Object.freeze({ totalActivities, completedActivities, scheduledSessions, totalCapacity, registeredEmployees, truncated: false });
}
function leaveShiftsFromDays(days: number) {
  const total = Math.max(0, Math.floor(safeNumber(days)));
  if (total < 5) return 0;
  const fullWeeks = Math.floor(total / 7);
  const remainder = total % 7;
  return fullWeeks * 4 + (remainder >= 5 ? 4 : 0);
}
function daysWithinPeriod(start: string, end: string, periodStart: string, periodEnd: string) {
  if (!validIso(start) || !validIso(end)) return [];
  const clippedStart = start < periodStart ? periodStart : start;
  const clippedEnd = end > periodEnd ? periodEnd : end;
  if (clippedStart > clippedEnd) return [];
  return enumerateDates(clippedStart, clippedEnd);
}
function buildLeaveDaysByEmployee(items: Map<string, any>, period: PulseReadModelBundle['period'], kind: 'requests' | 'bookings') {
  const daysByEmployee = new Map<string, Set<string>>();
  items.forEach((item) => {
    const id = normalizeEmployeeId(item?.employeeId);
    if (!id) return;
    if (kind === 'requests') {
      if (String(item?.type || '') !== 'vacation') return;
      const status = normalizeStatusKey(item?.status);
      if (status.includes('cancelled') || status.includes('canceled')) return;
      const days = daysWithinPeriod(String(item?.startDate || ''), String(item?.endDate || ''), period.start, period.end);
      if (!days.length) return;
      const target = daysByEmployee.get(id) || new Set<string>();
      days.forEach((day) => target.add(day));
      daysByEmployee.set(id, target);
      return;
    }
    const status = normalizeStatusKey(item?.status);
    const confirmed = status.includes('confirmed') || status.includes('approved') || status.includes('accepted') || status.includes('completed') || status.includes('confirmation_sent');
    if (!confirmed) return;
    const target = daysByEmployee.get(id) || new Set<string>();
    (Array.isArray(item?.segments) ? item.segments : []).forEach((segment: any) => {
      daysWithinPeriod(String(segment?.from || ''), String(segment?.to || ''), period.start, period.end).forEach((day) => target.add(day));
    });
    if (target.size) daysByEmployee.set(id, target);
  });
  return daysByEmployee;
}
function summarizeLeave(bundle: PulseReadModelBundle): PulseLeaveSummary {
  const plan = bundle.plan || {};
  const capacity = bundle.capacity || {};
  const eligible = new Set((Array.isArray(plan.eligibleOperationalEmployeeIds) ? plan.eligibleOperationalEmployeeIds : []).map(normalizeEmployeeId).filter(Boolean));
  const requestItems = new Map(Object.entries(bundle.domains?.requests || {}));
  const bookingItems = new Map(Object.entries(bundle.domains?.bookings || {}));
  const requestedDays = buildLeaveDaysByEmployee(requestItems, bundle.period, 'requests');
  const bookedDays = buildLeaveDaysByEmployee(bookingItems, bundle.period, 'bookings');
  let requestedLeaveShifts = 0; let bookedLeaveShifts = 0; let requestedEmployees = 0; let bookedEmployees = 0;
  requestedDays.forEach((days, employeeId) => {
    if (!eligible.has(employeeId)) return;
    const shifts = leaveShiftsFromDays(days.size);
    if (shifts <= 0) return;
    requestedEmployees += 1; requestedLeaveShifts += shifts;
  });
  bookedDays.forEach((days, employeeId) => {
    if (!eligible.has(employeeId)) return;
    const shifts = leaveShiftsFromDays(days.size);
    if (shifts <= 0) return;
    bookedEmployees += 1; bookedLeaveShifts += shifts;
  });
  const requiredOperationalShifts = safeNumber((capacity as any)?.calculated?.requiredOperationalShifts);
  const baselineReady = String(plan.source || '') === 'plan_baseline' && String(plan.baselineStatus || '') === 'ready';
  const capacityConfirmed = (capacity as any)?.saved === true;
  return Object.freeze({
    periodLabel: bundle.period.label,
    periodCount: 1,
    requestedLeaveShifts,
    bookedLeaveShifts,
    requestedEmployees,
    bookedEmployees,
    utilizationPct: baselineReady && capacityConfirmed && requiredOperationalShifts > 0 ? (bookedLeaveShifts / requiredOperationalShifts) * 100 : null,
    bookingVsRequestedPct: requestedLeaveShifts > 0 ? (bookedLeaveShifts / requestedLeaveShifts) * 100 : null,
    requiredOperationalShifts,
    eligibleOperationalStaffCount: safeNumber(plan.baselineEligibleOperationalStaffCount),
    excludedNineCodeEmployeeCount: safeNumber(plan.excludedNineCodeEmployeeCount),
    baselineReady,
    capacityConfirmed,
  });
}

function summarizeLeaveBundles(bundles: readonly PulseReadModelBundle[]): PulseLeaveSummary {
  const summaries = bundles.map(summarizeLeave);
  const requestedLeaveShifts = summaries.reduce((sum, item) => sum + item.requestedLeaveShifts, 0);
  const bookedLeaveShifts = summaries.reduce((sum, item) => sum + item.bookedLeaveShifts, 0);
  const requiredOperationalShifts = summaries.reduce((sum, item) => sum + item.requiredOperationalShifts, 0);
  const baselineReady = summaries.length > 0 && summaries.every((item) => item.baselineReady);
  const capacityConfirmed = summaries.length > 0 && summaries.every((item) => item.capacityConfirmed);
  return Object.freeze({
    periodLabel: summaries.length === 1 ? summaries[0].periodLabel : `${summaries.length} periods`,
    periodCount: summaries.length,
    requestedLeaveShifts,
    bookedLeaveShifts,
    requestedEmployees: summaries.reduce((sum, item) => sum + item.requestedEmployees, 0),
    bookedEmployees: summaries.reduce((sum, item) => sum + item.bookedEmployees, 0),
    utilizationPct: baselineReady && capacityConfirmed && requiredOperationalShifts > 0
      ? (bookedLeaveShifts / requiredOperationalShifts) * 100
      : null,
    bookingVsRequestedPct: requestedLeaveShifts > 0 ? (bookedLeaveShifts / requestedLeaveShifts) * 100 : null,
    requiredOperationalShifts,
    eligibleOperationalStaffCount: summaries.reduce((sum, item) => sum + item.eligibleOperationalStaffCount, 0),
    excludedNineCodeEmployeeCount: summaries.reduce((sum, item) => sum + item.excludedNineCodeEmployeeCount, 0),
    baselineReady,
    capacityConfirmed,
  });
}

export function isPulseRangeCached(range: PulseRange) {
  let scope: string; try { scope=pulseCacheScope(); } catch { return false; }
  const keys = new Set<string>(); range.dates.forEach((date) => keys.add(periodIdentity(date).key));
  return [...keys].every((key) => periodCache.has(`${scope}:${key}`));
}

export async function loadOperationsPulse(input: { user: any; range: PulseRange; refresh?: boolean; retrySources?: boolean }): Promise<OperationsPulseData> {
  const { range } = input;
  const periods = new Map<string, { key: string; anchorDate: string }>();
  range.dates.forEach((date) => { const identity = periodIdentity(date); periods.set(identity.key, identity); });
  const anchorIdentity = periodIdentity(range.anchorDate);
  periods.set(anchorIdentity.key, anchorIdentity);
  const bundles = await Promise.all([...periods.values()].map((identity) => fetchPeriodBundle(identity.anchorDate, { bypassCache: input.refresh === true, retrySources: input.retrySources === true })));
  const anchorBundle = bundles.find((bundle) => bundle.period.key === anchorIdentity.key) || bundles[0];
  if (!anchorBundle) throw new Error('Operations Pulse reporting period is unavailable.');

  const daysByDate = new Map<string, PulseReadModelDay>();
  bundles.forEach((bundle) => (bundle.days || []).forEach((day) => daysByDate.set(String(day?.date || ''), day)));
  const coveragePoints: PulseCoveragePoint[] = [];
  const eventDriversByDate: Record<string, Readonly<Record<string, readonly PulseEventDriver[]>>> = {};
  const eventReportByDate: Record<string, readonly PulseEventReportItem[]> = {};
  const clinicsByDate: Record<string, PulseClinicSummary> = {};
  let rosterDocumentsFound = 0; let rosterDocumentsExpected = 0; let loadStatsSubmitted = 0; let loadStatsExpected = 0; let latestLoadStatsUpdatedAtMillis = 0;
  range.dates.forEach((date) => {
    const day = daysByDate.get(date); if (!day) return;
    coveragePoints.push(...((day.coveragePoints || []) as PulseCoveragePoint[]));
    eventDriversByDate[date] = Object.freeze({ ...(day.eventDrivers || {}) });
    eventReportByDate[date] = Object.freeze([...(day.eventReport || [])]);
    clinicsByDate[date] = Object.freeze({ pft: safeNumber(day.clinic?.pft), pr: safeNumber(day.clinic?.pr), bronchoscopy: safeNumber(day.clinic?.bronchoscopy), ambulatory: safeNumber(day.clinic?.ambulatory), total: safeNumber(day.clinic?.total), submitted: day.clinic?.submitted === true });
    rosterDocumentsFound += safeNumber(day.completeness?.rosterDocumentsFound);
    rosterDocumentsExpected += safeNumber(day.completeness?.rosterDocumentsExpected || 4);
    loadStatsSubmitted += safeNumber(day.completeness?.loadStatsSubmitted);
    loadStatsExpected += safeNumber(day.completeness?.loadStatsExpected || 6);
    latestLoadStatsUpdatedAtMillis = Math.max(latestLoadStatsUpdatedAtMillis, safeNumber(day.latestLoadStatsUpdatedAtMillis));
  });
  const requestItems = uniqueDomainItems(bundles, 'requests');
  const swapItems = uniqueDomainItems(bundles, 'swaps');
  const bookingItems = uniqueDomainItems(bundles, 'bookings');
  const educationItems = uniqueDomainItems(bundles, 'education');
  const allBaselinesReady = bundles.every((bundle) => bundle.plan?.source === 'plan_baseline' && bundle.plan?.baselineStatus === 'ready');
  const plan = Object.freeze({
    source: allBaselinesReady ? 'plan_baseline' : 'unavailable',
    baselineStatus: allBaselinesReady ? 'ready' : bundles.some((bundle) => bundle.plan?.source === 'plan_baseline') ? 'partial' : 'missing',
    baselineVersionId: allBaselinesReady ? bundles.map((bundle) => String(bundle.plan?.baselineVersionId || '')).filter(Boolean).join(',') : '',
    eligibleOperationalEmployeeIds: Object.freeze(Array.from(new Set(bundles.flatMap((bundle) => bundle.plan?.eligibleOperationalEmployeeIds || [])))),
    baselineEligibleOperationalStaffCount: bundles.reduce((sum, bundle) => sum + safeNumber(bundle.plan?.baselineEligibleOperationalStaffCount), 0),
    excludedNineCodeEmployeeCount: bundles.reduce((sum, bundle) => sum + safeNumber(bundle.plan?.excludedNineCodeEmployeeCount), 0),
  }) as PulsePlanState;
  const singlePeriod = bundles.length === 1;
  const capacity = Object.freeze({
    status: singlePeriod ? String(anchorBundle.capacity?.status || 'missing') : 'multiple_periods',
    saved: singlePeriod && anchorBundle.capacity?.saved === true,
    sourcePeriodKey: singlePeriod ? String(anchorBundle.capacity?.sourcePeriodKey || '') : '',
    config: singlePeriod ? anchorBundle.capacity?.config || null : null,
    calculated: (singlePeriod ? anchorBundle.capacity?.calculated || null : null) as any,
  }) as PulseCapacityState;
  return Object.freeze({
    range,
    periodLabel: singlePeriod ? anchorBundle.period.label : `${bundles.length} periods`,
    coveragePoints: Object.freeze(coveragePoints),
    eventDriversByDate: Object.freeze(eventDriversByDate),
    eventReportByDate: Object.freeze(eventReportByDate),
    requests: summarizeRequests(requestItems, range),
    swaps: summarizeSwaps(swapItems, range),
    bookings: summarizeBookings(bookingItems, range),
    education: summarizeEducation(educationItems, range),
    leave: summarizeLeaveBundles(bundles),
    plan,
    capacity,
    clinicsByDate: Object.freeze(clinicsByDate),
    sourceState: mergeSourceState(bundles),
    completeness: Object.freeze({ rosterDocumentsFound, rosterDocumentsExpected, loadStatsSubmitted, loadStatsExpected }),
    latestLoadStatsUpdatedAtMillis,
  });
}

export {
  selectPulseCoveragePoint,
  selectPulseEventDrivers,
  selectPulseEventReport,
  selectPulseGroupRangePoints,
} from './operationsPulseSelectors';
export function average(values: readonly number[]) { return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0; }
export function formatMetric(value: number | null | undefined, digits = 0) { return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—'; }
export function latestDataTimestamp(data: OperationsPulseData | null) { return data?.latestLoadStatsUpdatedAtMillis || 0; }
