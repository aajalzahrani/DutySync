import type {
  OperationsPulseData,
  PulseCoveragePoint,
  PulseEventDriver,
  PulseEventReportRow,
  PulseGroup,
  PulseGroupFilter,
  PulseShift,
  PulseShiftFilter,
} from './operationsPulseData';

function safeNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function matchesPulseFilter(point: PulseCoveragePoint, group: PulseGroupFilter, shift: PulseShiftFilter) {
  return (group === 'all' || point.group === group) && (shift === 'all' || point.shift === shift);
}

function aggregateCoveragePoints(points: readonly PulseCoveragePoint[]) {
  if (!points.length) return null;
  const allLoadSubmitted = points.every((point) => point.loadStatus === 'submitted');
  const availableRosterPoints = points.filter((point) => point.rosterStatus !== 'missing');
  const rosterStatus = availableRosterPoints.length === 0
    ? 'missing'
    : availableRosterPoints.length === points.length && points.every((point) => point.rosterStatus === 'complete')
      ? 'complete'
      : 'partial';
  const plan = points.reduce((sum, point) => sum + safeNumber(point.plan), 0);
  const actual = points.reduce((sum, point) => sum + safeNumber(point.actual), 0);
  const need = points.reduce((sum, point) => sum + safeNumber(point.need), 0);
  return Object.freeze({
    date: points[0].date,
    group: points[0].group,
    shift: points[0].shift,
    need,
    minimumNeed: points.reduce((sum, point) => sum + safeNumber(point.minimumNeed), 0),
    loadNeed: allLoadSubmitted ? points.reduce((sum, point) => sum + safeNumber(point.loadNeed), 0) : null,
    loadHours: allLoadSubmitted ? points.reduce((sum, point) => sum + safeNumber(point.loadHours), 0) : null,
    plan,
    actual,
    planImpact: actual - plan,
    gap: actual - need,
    loadStatus: allLoadSubmitted ? 'submitted' : 'not_submitted',
    rosterDocuments: availableRosterPoints.length ? Math.min(...availableRosterPoints.map((point) => safeNumber(point.rosterDocuments))) : 0,
    rosterStatus,
  }) as PulseCoveragePoint;
}

export function selectPulseCoveragePoint(data: OperationsPulseData | null, date: string, group: PulseGroupFilter, shift: PulseShiftFilter) {
  return aggregateCoveragePoints((data?.coveragePoints || []).filter((point) => point.date === date && matchesPulseFilter(point, group, shift)));
}

export function selectPulseGroupRangePoints(data: OperationsPulseData | null, group: PulseGroupFilter, shift: PulseShiftFilter) {
  if (!data) return [];
  return data.range.dates
    .map((date) => aggregateCoveragePoints(data.coveragePoints.filter((point) => point.date === date && matchesPulseFilter(point, group, shift))))
    .filter(Boolean) as PulseCoveragePoint[];
}

function selectedBuckets(group: PulseGroupFilter, shift: PulseShiftFilter) {
  const groups: PulseGroup[] = group === 'all' ? ['cc', 'gc', 'er'] : [group];
  const shifts: PulseShift[] = shift === 'all' ? ['day', 'night'] : [shift];
  return groups.flatMap((groupKey) => shifts.map((shiftKey) => `${groupKey}_${shiftKey}`));
}

export function selectPulseEventDrivers(data: OperationsPulseData | null, group: PulseGroupFilter, shift: PulseShiftFilter, date?: string): PulseEventDriver[] {
  if (!data) return [];
  const dates = date ? [date] : [...data.range.dates];
  const buckets = selectedBuckets(group, shift);
  const merged = new Map<string, { key: string; label: string; eventType: string; value: number; negative: number; positive: number; count: number }>();
  dates.forEach((dateKey) => {
    buckets.forEach((bucket) => {
      const drivers = data.eventDriversByDate?.[dateKey]?.[bucket] || [];
      drivers.forEach((driver) => {
        const current = merged.get(driver.key) || { key: driver.key, label: driver.label, eventType: driver.eventType, value: 0, negative: 0, positive: 0, count: 0 };
        current.value += safeNumber(driver.value);
        current.negative += safeNumber(driver.negative);
        current.positive += safeNumber(driver.positive);
        current.count += safeNumber(driver.count);
        merged.set(driver.key, current);
      });
    });
  });
  return [...merged.values()].sort((left, right) => Math.abs(right.value) - Math.abs(left.value) || right.count - left.count).map((driver) => Object.freeze(driver));
}

export function selectPulseEventReport(data: OperationsPulseData | null, group: PulseGroupFilter, shift: PulseShiftFilter): PulseEventReportRow[] {
  if (!data) return [];
  const buckets = selectedBuckets(group, shift);
  const merged = new Map<string, any>();
  data.range.dates.forEach((date) => {
    (data.eventReportByDate?.[date] || []).forEach((item) => {
      const normalizedArea = String(item.area || '').toLowerCase();
      const normalizedShift = String(item.shift || '').toLowerCase();
      const impact = buckets.reduce((sum, bucket) => sum + safeNumber(item.impactByBucket?.[bucket]), 0);
      const matches = impact !== 0
        || buckets.some((bucket) => (item.buckets || []).includes(bucket))
        || ((group === 'all' || normalizedArea === group) && (shift === 'all' || !normalizedShift || normalizedShift === shift));
      if (!matches) return;
      const current = merged.get(item.id) || { ...item, impact: 0, dates: new Set<string>() };
      current.impact += impact;
      current.dates.add(date);
      merged.set(item.id, current);
    });
  });
  return [...merged.values()].map((item) => Object.freeze({
    id: item.id,
    employeeId: item.employeeId,
    employeeName: item.employeeName,
    eventType: item.eventType,
    eventTypeLabel: item.eventTypeLabel,
    status: item.status,
    shift: item.shift,
    area: item.area,
    startDate: item.startDate,
    endDate: item.endDate,
    affectsActual: item.affectsActual,
    impact: safeNumber(item.impact),
    operationalSlots: item.dates.size,
  })).sort((left, right) => (right.startDate || '').localeCompare(left.startDate || '') || left.eventTypeLabel.localeCompare(right.eventTypeLabel));
}
