import { calculateLeaveImpact } from './schedulingLeave';
import { buildEmployeeAvailabilityLedger } from './schedulingAvailabilityLedger';
import { effectiveWeeklyTarget, resolveEmployeeSchedulingSettings } from './schedulingSettings';
import type { EmployeeAvailabilityLedger, EmployeeCapacity, LeaveImpact, OtherPlan, PlannedBooking, SchedulingSettings, WorkforceEmployee } from './schedulingBusinessTypes';

const DAY_MS = 86_400_000;

export function exactPeriodWeeks(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? ((end - start) / DAY_MS + 1) / 7 : 0;
}
export function calculateEmployeeCapacities(input: {
  employees: WorkforceEmployee[];
  settings: SchedulingSettings;
  bookings: PlannedBooking[];
  otherPlans: OtherPlan[];
  startDate: string;
  endDate: string;
}): { capacities: EmployeeCapacity[]; leaveImpacts: LeaveImpact[]; availabilityLedgers: Record<string, EmployeeAvailabilityLedger> } {
  const leaveImpacts: LeaveImpact[] = [];
  const availabilityLedgers: Record<string, EmployeeAvailabilityLedger> = {};
  const capacities = input.employees.map((employee) => {
    const areaKeys = [`AREA:${employee.workforceGroup}`, employee.workforceGroup];
    const effective = effectiveWeeklyTarget({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, religionGroup: employee.religionGroup, areaUnitKey: areaKeys, effectiveDate: input.startDate });
    const resolvedSettings = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: input.startDate });
    const plannedWorkingDays = Math.max(1, Number(resolvedSettings.plannedWorkingDays.value) || input.settings.plannedWorkingDays);
    const shiftDurationHours = Math.max(1, Number(resolvedSettings.shiftDurationHours.value) || input.settings.shiftDurationHours);
    const weeklyTarget = employee.targetHoursOverride ?? effective.value;
    const weeklyTargetSource = employee.targetHoursOverride == null ? effective.source : 'Employee override';
    const weeklyTargetSetting = employee.targetHoursOverride == null ? effective : { ...effective, value: employee.targetHoursOverride, source: 'Employee override' as const, sourceId: employee.employeeId };
    const exactPeriodHours = weeklyTarget * exactPeriodWeeks(input.startDate, input.endDate);
    const ledger = buildEmployeeAvailabilityLedger({ employee, bookings: input.bookings, plans: input.otherPlans, startDate: input.startDate, endDate: input.endDate, weeklyTargetHours: weeklyTarget, plannedWorkingDays, shiftDurationHours });
    availabilityLedgers[employee.employeeId] = ledger;
    const exactEmploymentWindowHours = ledger.baseEmploymentWindowHours;
    const availableCalendarDays = ledger.days.filter((day) => day.assignmentEligible).length;
    const periodExclusionHours = ledger.periodParticipationHours;
    const effectiveLeaveBookings = ledger.days.filter((day) => day.primaryAvailabilityState === 'PLANNED_LEAVE').map((day, index) => ({ bookingId: `ledger:${employee.employeeId}:${index}`, employeeId: employee.employeeId, status: 'Confirmed', leaveType: 'Planned leave', startDate: day.date, endDate: day.date }));
    const leave = calculateLeaveImpact({ bookings: effectiveLeaveBookings, employeeId: employee.employeeId, periodStart: employee.activeStart, periodEnd: employee.activeEnd, weeklyTargetHours: weeklyTarget, plannedWorkingDays, shiftDurationHours });
    leave.bookingIds = input.bookings.filter((item) => item.employeeId === employee.employeeId).map((item) => item.bookingId);
    leave.requestedHours = ledger.plannedLeaveRequestedHours;
    leave.appliedHours = ledger.plannedLeaveAppliedHours;
    leave.overlapSuppressedHours = ledger.overlapSuppressedHours;
    leave.deductedHours = ledger.plannedLeaveAppliedHours;
    leaveImpacts.push(leave);
    const otherPlanHours = ledger.fullExclusionHours + ledger.capacityReductionAppliedHours;
    const exactTargetHours = ledger.finalExactTargetHours;
    const exactTargetShifts = exactTargetHours / shiftDurationHours;
    const roundedTargetShifts = Math.ceil(exactTargetShifts - 1e-9);
    const warnings = [...employee.employmentWarnings, ...ledger.warnings, ...(employee.religionGroup === 'Unknown' && input.settings.ramadanActive ? ['Religion is Unknown while Ramadan working hours are active.'] : [])];
    return { employeeId: employee.employeeId, employeeName: employee.employeeName, workforceGroup: employee.workforceGroup, weeklyTargetHours: weeklyTarget, weeklyTargetSource, weeklyTargetSetting, resolvedSettings, plannedWorkingDays, shiftDurationHours, exactPeriodHours, activeStart: employee.activeStart, activeEnd: employee.activeEnd, activeCalendarDays: employee.activeCalendarDays, availableCalendarDays, exactEmploymentWindowHours, periodExclusionHours, fullExclusionHours: ledger.fullExclusionHours, plannedLeaveRequestedHours: ledger.plannedLeaveRequestedHours, plannedLeaveAppliedHours: ledger.plannedLeaveAppliedHours, capacityReductionRequestedHours: ledger.capacityReductionRequestedHours, capacityReductionAppliedHours: ledger.capacityReductionAppliedHours, capacityReductionUnappliedHours: ledger.capacityReductionUnappliedHours, overlapSuppressedHours: ledger.overlapSuppressedHours, leaveHours: leave.deductedHours, otherPlanHours, exactTargetHours, exactTargetShifts, roundedTargetShifts, roundingBalanceHours: roundedTargetShifts * shiftDurationHours - exactTargetHours, warnings };
  });
  return { capacities, leaveImpacts, availabilityLedgers };
}
