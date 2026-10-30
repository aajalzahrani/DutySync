import type { DashboardContext } from './dashboardTypes';
import type {
  CoverageDay,
  DashboardEventImpact,
  OnDutyStaffMember,
  SelectedCoverageTile,
} from './coverage/coverageTypes';
import {
  countCoverageCategory,
  countCoverageDutyArea,
  normalizeCoverageShift,
  selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts,
} from './coverage/coverageSelectors';

export type CoverageDocumentInput = Readonly<Record<string, any>>;

export type DashboardCoverageDatePatchInput = Readonly<{
  summary: any;
  context: DashboardContext;
  date: string;
  docs: readonly CoverageDocumentInput[];
  impacts: readonly DashboardEventImpact[];
}>;

function toOperationalSlot(context: DashboardContext) {
  return {
    date: context.currentSlot.dateKey,
    shift: context.currentSlot.shift === 'night' ? 'NIGHT' as const : 'DAY' as const,
  };
}

function forcedShiftForDay(day: any): 'DAY' | 'NIGHT' | undefined {
  const shift = normalizeCoverageShift(day?.activeShift);
  if (shift === 'night') return 'NIGHT';
  if (shift === 'day') return 'DAY';
  return undefined;
}

function rebuildSurfaceDay(
  existingDay: any,
  date: string,
  docs: readonly CoverageDocumentInput[],
  impacts: readonly DashboardEventImpact[],
  context: DashboardContext,
) {
  if (!existingDay || String(existingDay?.date || '') !== date) return existingDay;
  const base = selectCoverageDayFromDocuments({
    date,
    docs,
    forcedShift: forcedShiftForDay(existingDay),
    currentSlot: toOperationalSlot(context),
  });
  return selectCoverageDayWithEventImpacts(base, impacts);
}

export function patchDashboardCoverageDate(input: DashboardCoverageDatePatchInput) {
  const { summary, context, date, docs, impacts } = input;
  if (!summary || !date || !Array.isArray(docs)) return summary;

  const todayCoverage = rebuildSurfaceDay(summary.todayCoverage, date, docs, impacts, context);
  const nextCoverage = rebuildSurfaceDay(summary.nextCoverage, date, docs, impacts, context);
  const weeklyCoverage = Array.isArray(summary.weeklyCoverage)
    ? summary.weeklyCoverage.map((day: any) => rebuildSurfaceDay(day, date, docs, impacts, context))
    : summary.weeklyCoverage;

  return {
    ...summary,
    todayCoverage,
    nextCoverage,
    weeklyCoverage,
  };
}

export function selectCoverageDayForSelectedTile(summary: any, selected: SelectedCoverageTile | null) {
  if (!summary || !selected?.date) return null;
  const selectedDate = String(selected.date || '');
  const selectedShift = normalizeCoverageShift(selected.shift || selected.coverageDay?.activeShift);
  const candidates: CoverageDay[] = [
    summary.todayCoverage,
    summary.nextCoverage,
    ...(Array.isArray(summary.weeklyCoverage) ? summary.weeklyCoverage : []),
  ].filter((day: any) => day && String(day.date || '') === selectedDate);

  if (!candidates.length) return null;
  if (selectedShift) {
    const exact = candidates.find((day) => normalizeCoverageShift(day.activeShift) === selectedShift);
    if (exact) return exact;
  }
  return candidates[0];
}

function normalizedTileArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'educator9d') return 'education';
  if (area === 'amb') return 'ambulatory';
  return area;
}

function coverageCategoryMatches(member: OnDutyStaffMember, area: string) {
  return normalizedTileArea(member.category || member.area) === area;
}

export function refreshSelectedCoverageTileFromDay(
  selected: SelectedCoverageTile | null,
  day: CoverageDay | null,
): SelectedCoverageTile | null {
  if (!selected || !day || String(selected.date || '') !== String(day.date || '')) return selected;

  const area = normalizedTileArea(selected.area);
  const shift = normalizeCoverageShift(selected.shift || selected.coverageDay?.activeShift) || day.activeShift;
  const allShiftStaff = [
    ...(day.onDutyStaffDay || []),
    ...(day.onDutyStaffNight || []),
    ...(day.coverageStaff || []),
  ];

  let staff: OnDutyStaffMember[];
  let value: number;

  if (['cc', 'gc', 'er'].includes(area)) {
    const source = shift === 'night' ? day.onDutyStaffNight : day.onDutyStaffDay;
    staff = (source || []).filter((member) => normalizedTileArea(member.area) === area);
    value = countCoverageDutyArea(staff, area);
  } else {
    staff = (day.coverageStaff || []).filter((member) => coverageCategoryMatches(member, area));
    value = countCoverageCategory(staff, area);
  }

  const finalNeed = typeof selected.finalNeed === 'number' && Number.isFinite(selected.finalNeed)
    ? selected.finalNeed : null;

  // Authorized global totals must not be recalculated from a Manager's
  // deliberately scoped detail list.
  if (day.projectionTotalsAuthoritative) {
    const metric = ['cc','gc','er'].includes(area)
      ? `${area}${shift === 'night' ? 'Night' : 'Day'}`
      : ({pft:'activePftClinic',pr:'activePrClinic',bronchoscopy:'activeBronchoscopyClinic',ambulatory:'activeAmbulatoryClinic',education:'educator9D',racd:'racdCoordinator'} as Record<string,string>)[area];
    const total = metric ? (day as any)[metric] : undefined;
    if (typeof total !== 'number' || !Number.isFinite(total)) return null;
    value = total;
  }

  return {
    ...selected,
    value,
    staff,
    allShiftStaff,
    coverageDay: day,
    orienteeStaff: day.orienteeStaff || [],
    rosterCount: value,
    adjustmentDelta: 0,
    gap: finalNeed === null ? null : value - finalNeed,
  };
}
