import { dateRange, overlapDateRange, parseIsoDate } from './schedulingLeave';
import type {
  EmployeeAvailabilityLedger,
  IsoDate,
  OtherPlan,
  PlannedBooking,
  SchedulingShift,
  WorkforceEmployee,
} from './schedulingBusinessTypes';

const DAY_MS = 86_400_000;

function consecutiveRuns(dates: string[]): number[] {
  const sorted = [...new Set(dates)].sort();
  const runs: number[] = [];
  let index = 0;
  while (index < sorted.length) {
    let length = 1;
    while (index + length < sorted.length) {
      const previous = parseIsoDate(sorted[index + length - 1]);
      const current = parseIsoDate(sorted[index + length]);
      if (!previous || !current || current.getTime() - previous.getTime() !== DAY_MS) break;
      length += 1;
    }
    runs.push(length);
    index += length;
  }
  return runs;
}

function leaveRequestedHours(dates: string[], weeklyTargetHours: number, plannedWorkingDays: number): number {
  return consecutiveRuns(dates).reduce((sum, length) => sum
    + Math.floor(length / 7) * weeklyTargetHours
    + (length % 7) * (weeklyTargetHours / plannedWorkingDays), 0);
}

function leaveRequestedHoursByDate(dates: string[], weeklyTargetHours: number, plannedWorkingDays: number): Map<string, number> {
  const sorted = [...new Set(dates)].sort();
  const result = new Map<string, number>();
  let index = 0;
  while (index < sorted.length) {
    let length = 1;
    while (index + length < sorted.length) {
      const previous = parseIsoDate(sorted[index + length - 1]);
      const current = parseIsoDate(sorted[index + length]);
      if (!previous || !current || current.getTime() - previous.getTime() !== DAY_MS) break;
      length += 1;
    }
    const completeDays = Math.floor(length / 7) * 7;
    for (let offset = 0; offset < length; offset += 1) result.set(sorted[index + offset], offset < completeDays ? weeklyTargetHours / 7 : weeklyTargetHours / plannedWorkingDays);
    index += length;
  }
  return result;
}

function segmentRequestedHours(segment: OtherPlan['segments'][number], shiftDurationHours: number): number {
  return Math.max(0, segment.deductedHours ?? (segment.deductedShifts ?? 0) * shiftDurationHours);
}

export function buildEmployeeAvailabilityLedger(input: {
  employee: WorkforceEmployee;
  bookings: PlannedBooking[];
  plans: OtherPlan[];
  startDate: IsoDate;
  endDate: IsoDate;
  weeklyTargetHours: number;
  plannedWorkingDays: number;
  shiftDurationHours: number;
}): EmployeeAvailabilityLedger {
  const { employee } = input;
  const allDates = dateRange(input.startDate, input.endDate);
  const activeDates = new Set(overlapDateRange(employee.activeStart, employee.activeEnd, input.startDate, input.endDate));
  const participationDates = new Set((employee.participationExcludedDates || []).filter((date) => activeDates.has(date)));
  const employeePlans = input.plans.filter((plan) => plan.active && plan.employeeId === employee.employeeId);
  const fullPlansByDate = new Map<string, Array<{ planId: string; title: string }>>();
  const restrictionsByDate = new Map<string, { shifts: Set<SchedulingShift>; codes: Set<string>; areas: Set<string>; reasons: string[] }>();
  const reductionsByDate = new Map<string, number>();
  let capacityReductionRequestedHours = 0;

  employeePlans.forEach((plan) => plan.segments.filter((segment) => segment.active).forEach((segment) => {
    const overlap = overlapDateRange(segment.startDate, segment.endDate, employee.activeStart > input.startDate ? employee.activeStart : input.startDate, employee.activeEnd < input.endDate ? employee.activeEnd : input.endDate);
    if (!overlap.length) return;
    if (segment.effectType === 'FULL_EXCLUSION') {
      overlap.forEach((date) => {
        const values = fullPlansByDate.get(date) || [];
        values.push({ planId: plan.planId, title: plan.title });
        fullPlansByDate.set(date, values);
      });
      return;
    }
    if (segment.effectType === 'CAPACITY_REDUCTION') {
      const requested = segmentRequestedHours(segment, input.shiftDurationHours);
      capacityReductionRequestedHours += requested;
      const daily = requested / overlap.length;
      overlap.forEach((date) => reductionsByDate.set(date, (reductionsByDate.get(date) || 0) + daily));
      return;
    }
    overlap.forEach((date) => {
      const value = restrictionsByDate.get(date) || { shifts: new Set<SchedulingShift>(), codes: new Set<string>(), areas: new Set<string>(), reasons: [] };
      if (segment.effectType === 'SHIFT_RESTRICTION') {
        if (segment.shift === 'Both' || segment.shift === 'Day') value.shifts.add('Day');
        if (segment.shift === 'Both' || segment.shift === 'Night') value.shifts.add('Night');
      }
      if (segment.effectType === 'CODE_RESTRICTION') {
        segment.affectedCodes.forEach((code) => value.codes.add(code));
        segment.affectedAreas.forEach((area) => value.areas.add(area));
      }
      value.reasons.push(`${plan.title}: ${segment.effectType}`);
      restrictionsByDate.set(date, value);
    });
  }));

  const leaveDates = new Set<string>();
  input.bookings.filter((booking) => booking.employeeId === employee.employeeId).forEach((booking) => {
    overlapDateRange(booking.startDate, booking.endDate, employee.activeStart, employee.activeEnd).forEach((date) => {
      if (date >= input.startDate && date <= input.endDate) leaveDates.add(date);
    });
  });

  const allLeaveDateValues = [...leaveDates];
  const effectiveLeaveDates = allLeaveDateValues.filter((date) => !participationDates.has(date) && !fullPlansByDate.has(date));
  const effectiveLeaveRequestedHours = leaveRequestedHours(effectiveLeaveDates, input.weeklyTargetHours, input.plannedWorkingDays);
  const rawLeaveRequestedByDate = leaveRequestedHoursByDate(allLeaveDateValues, input.weeklyTargetHours, input.plannedWorkingDays);
  const effectiveLeaveRequestedByDate = leaveRequestedHoursByDate(effectiveLeaveDates, input.weeklyTargetHours, input.plannedWorkingDays);
  const dailyEmploymentHours = input.weeklyTargetHours / 7;
  const baseEmploymentWindowHours = activeDates.size * dailyEmploymentHours;
  const periodParticipationHours = participationDates.size * dailyEmploymentHours;
  const fullExclusionDates = [...fullPlansByDate.keys()].filter((date) => !participationDates.has(date));
  const fullExclusionHours = fullExclusionDates.length * dailyEmploymentHours;
  const remainingAfterFullDays = Math.max(0, baseEmploymentWindowHours - periodParticipationHours - fullExclusionHours);
  const plannedLeaveAppliedHours = Math.min(effectiveLeaveRequestedHours, remainingAfterFullDays);
  const leaveApplyRatio = effectiveLeaveRequestedHours > 0 ? plannedLeaveAppliedHours / effectiveLeaveRequestedHours : 0;
  const remainingAfterLeave = Math.max(0, remainingAfterFullDays - plannedLeaveAppliedHours);
  const eligibleReductionRequested = [...reductionsByDate.entries()].reduce((sum, [date, hours]) => sum
    + (participationDates.has(date) || fullPlansByDate.has(date) || leaveDates.has(date) ? 0 : hours), 0);
  const reductionSuppressed = Math.max(0, capacityReductionRequestedHours - eligibleReductionRequested);
  const capacityReductionAppliedHours = Math.min(eligibleReductionRequested, remainingAfterLeave);
  const capacityReductionUnappliedHours = Math.max(0, capacityReductionRequestedHours - capacityReductionAppliedHours);
  const fullOverlapSuppressed = [...fullPlansByDate.entries()].reduce((sum, [date, owners]) => sum
    + (participationDates.has(date) ? dailyEmploymentHours : 0)
    + Math.max(0, owners.length - 1) * dailyEmploymentHours, 0);
  const leaveOverlapSuppressed = allLeaveDateValues
    .filter((date) => participationDates.has(date) || fullPlansByDate.has(date))
    .reduce((sum, date) => sum + (rawLeaveRequestedByDate.get(date) || 0), 0);
  const plannedLeaveRequestedHours = effectiveLeaveRequestedHours + leaveOverlapSuppressed;
  const overlapSuppressedHours = fullOverlapSuppressed + leaveOverlapSuppressed + reductionSuppressed;
  const finalExactTargetHours = Math.max(0, remainingAfterLeave - capacityReductionAppliedHours);
  const reductionApplyRatio = eligibleReductionRequested > 0 ? capacityReductionAppliedHours / eligibleReductionRequested : 0;

  const days = allDates.map((date) => {
    const activeEmployment = activeDates.has(date);
    const fullOwners = fullPlansByDate.get(date) || [];
    const restrictions = restrictionsByDate.get(date);
    const reductionRequested = reductionsByDate.get(date) || 0;
    const reasons: string[] = [];
    if (!activeEmployment) reasons.push('Outside active employment dates');
    if (participationDates.has(date)) reasons.push(employee.participationExclusionReason || 'Period Participation exclusion');
    fullOwners.forEach((owner) => reasons.push(`${owner.title}: FULL_EXCLUSION`));
    if (leaveDates.has(date)) reasons.push('Planned Leave');
    restrictions?.reasons.forEach((reason) => reasons.push(reason));
    if (reductionRequested > 0) reasons.push('Capacity reduction');

    let primaryAvailabilityState: EmployeeAvailabilityLedger['days'][number]['primaryAvailabilityState'] = 'AVAILABLE';
    if (!activeEmployment) primaryAvailabilityState = 'OUTSIDE_EMPLOYMENT_WINDOW';
    else if (participationDates.has(date)) primaryAvailabilityState = 'PERIOD_PARTICIPATION_EXCLUDED';
    else if (fullOwners.length) primaryAvailabilityState = 'OTHER_PLAN_FULL_EXCLUSION';
    else if (leaveDates.has(date)) primaryAvailabilityState = 'PLANNED_LEAVE';
    else if (restrictions?.shifts.has('Day') || restrictions?.shifts.has('Night')) primaryAvailabilityState = 'AVAILABLE_WITH_SHIFT_RESTRICTION';
    else if ((restrictions?.codes.size || 0) + (restrictions?.areas.size || 0) > 0) primaryAvailabilityState = 'AVAILABLE_WITH_CODE_RESTRICTION';
    else if (reductionRequested > 0) primaryAvailabilityState = 'AVAILABLE_WITH_CAPACITY_REDUCTION';

    const fullUnavailable = !activeEmployment || participationDates.has(date) || fullOwners.length > 0 || leaveDates.has(date);
    const dayEligible = !fullUnavailable && !restrictions?.shifts.has('Day');
    const nightEligible = !fullUnavailable && !restrictions?.shifts.has('Night');
    const fullDayRequested = ((participationDates.has(date) ? 1 : 0) + fullOwners.length) * dailyEmploymentHours;
    const fullDayApplied = participationDates.has(date) || (fullOwners.length > 0 && !participationDates.has(date)) ? dailyEmploymentHours : 0;
    const effectiveLeaveRequested = effectiveLeaveRequestedByDate.get(date) || 0;
    const leaveWasSuppressed = participationDates.has(date) || fullOwners.length > 0;
    const leaveRequested = leaveWasSuppressed ? (rawLeaveRequestedByDate.get(date) || 0) : effectiveLeaveRequested;
    const leaveApplied = effectiveLeaveRequested * leaveApplyRatio;
    const reductionApplied = fullUnavailable ? 0 : reductionRequested * reductionApplyRatio;
    const fullDaySuppressed = participationDates.has(date) ? fullOwners.length * dailyEmploymentHours : Math.max(0, fullOwners.length - 1) * dailyEmploymentHours;
    const leaveSuppressed = leaveWasSuppressed ? leaveRequested : 0;
    return {
      date,
      activeEmployment,
      primaryAvailabilityState,
      sourceReasons: reasons,
      assignmentEligible: dayEligible || nightEligible,
      dayEligible,
      nightEligible,
      codeRestrictions: [...(restrictions?.codes || [])],
      areaRestrictions: [...(restrictions?.areas || [])],
      fullExclusionOwner: fullOwners[0]?.planId || null,
      requestedDeductionHours: fullDayRequested + leaveRequested + reductionRequested,
      appliedDeductionHours: fullDayApplied + leaveApplied + reductionApplied,
      overlapSuppressedHours: fullDaySuppressed + leaveSuppressed + Math.max(0, reductionRequested - reductionApplied),
      fairnessEligible: dayEligible || nightEligible,
    };
  });

  const warnings = capacityReductionUnappliedHours > 1e-9
    ? [`${capacityReductionUnappliedHours.toFixed(2)} requested capacity-reduction hour(s) could not be applied because no target hours remained.`]
    : [];
  return {
    employeeId: employee.employeeId,
    startDate: input.startDate,
    endDate: input.endDate,
    weeklyTargetHours: input.weeklyTargetHours,
    shiftDurationHours: input.shiftDurationHours,
    days,
    baseEmploymentWindowHours,
    periodParticipationHours,
    fullExclusionHours,
    plannedLeaveRequestedHours,
    plannedLeaveAppliedHours,
    capacityReductionRequestedHours,
    capacityReductionAppliedHours,
    capacityReductionUnappliedHours,
    overlapSuppressedHours,
    finalExactTargetHours,
    warnings,
  };
}

export function ledgerBlocksAssignment(input: { ledger: EmployeeAvailabilityLedger | null | undefined; date: IsoDate; shift: SchedulingShift; code?: string; unit?: string }): string | null {
  if (!input.ledger) return null;
  const day = input.ledger.days.find((item) => item.date === input.date);
  if (!day) return 'No availability record exists for this date.';
  if (input.shift === 'Day' ? !day.dayEligible : !day.nightEligible) return day.sourceReasons[0] || `${input.shift} is unavailable.`;
  if (input.code && day.codeRestrictions.includes(input.code)) return `Code ${input.code} is restricted.`;
  if (input.unit && day.areaRestrictions.includes(input.unit)) return `${input.unit} is restricted.`;
  return null;
}

export function calculateLedgerWeekendFairness(input: { ledger: EmployeeAvailabilityLedger; workedDates: string[]; weekendDays: [number, number] }) {
  const worked = new Set(input.workedDates);
  let opportunities = 0;
  let full = 0;
  let half = 0;
  let neutral = 0;
  input.ledger.days.forEach((day) => {
    const parsed = parseIsoDate(day.date);
    if (!parsed || parsed.getUTCDay() !== input.weekendDays[0]) return;
    const secondDate = new Date(parsed.getTime() + DAY_MS).toISOString().slice(0, 10);
    const second = input.ledger.days.find((item) => item.date === secondDate);
    if (!day.fairnessEligible || !second?.fairnessEligible) { neutral += 1; return; }
    opportunities += 1;
    const firstWorked = worked.has(day.date);
    const secondWorked = worked.has(secondDate);
    if (!firstWorked && !secondWorked) full += 1;
    else if (!firstWorked || !secondWorked) half += 1;
  });
  return { score: full + half * 0.5, opportunities, earnedFullWeekends: full, earnedHalfWeekends: half, neutralWeekends: neutral };
}
