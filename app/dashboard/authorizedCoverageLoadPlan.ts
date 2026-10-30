import type { DashboardCoverageProjection, DashboardProjectionSlot } from './dashboardCoverageService';

type ShiftSlot = Readonly<{ date: string; shift: 'DAY' | 'NIGHT' }>;
const key = (slot: ShiftSlot) => `${slot.date}|${slot.shift}`;

/** The first read must never wait for week, Load Stats or on-call enrichment. */
export function planAuthorizedCoverageReads(
  requested: readonly DashboardProjectionSlot[],
  current: ShiftSlot,
  next: ShiftSlot,
  selectedDetail?: ShiftSlot | null,
) {
  const important = new Set([key(current), key(next)]);
  if (selectedDetail && requested.some(slot => key(slot) === key(selectedDetail))) {
    important.add(key(selectedDetail));
  }
  const priority = requested.filter(slot => important.has(key(slot)));
  const supplementary = requested.filter(slot => !important.has(key(slot)));
  if (!priority.some(slot => key(slot) === key(current))
    || !priority.some(slot => key(slot) === key(next))) {
    throw new Error('Required coverage slot is unavailable.');
  }
  return { priority, supplementary };
}

/** A seven-day panel is shown only when all of its DAY slots are verified. */
export function completeAuthorizedCoverageWeek(
  dates: readonly string[],
  priority: DashboardCoverageProjection,
  supplementary: DashboardCoverageProjection | null,
) {
  if (supplementary && supplementary.scopeKey !== priority.scopeKey) {
    throw Object.assign(new Error('Dashboard authorization changed.'), { code: 'dashboard/scope-changed' });
  }
  if (dates.length !== 7 || new Set(dates).size !== 7) return [];
  const entries = [...priority.coverage, ...(supplementary?.coverage || [])];
  const days = dates.map(date => entries.find(entry => entry.slot.date === date && entry.slot.shift === 'DAY')?.day);
  return days.every(Boolean) ? days : [];
}

/** A prioritized open detail does not imply that the whole week is complete. */
export function selectAuthorizedCoverageDetail(
  projection: DashboardCoverageProjection,
  selected: ShiftSlot | null,
) {
  if (!selected) return undefined;
  return projection.coverage.find(entry => key(entry.slot) === key(selected))?.day;
}
