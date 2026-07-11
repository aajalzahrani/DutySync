import { calculateLeaveImpact } from './schedulingLeave';
import { calculateOtherPlanHours } from './schedulingPlans';
import { effectiveWeeklyTarget } from './schedulingSettings';
import type { EmployeeCapacity, LeaveImpact, OtherPlan, PlannedBooking, SchedulingSettings, WorkforceEmployee } from './schedulingBusinessTypes';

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
}): { capacities: EmployeeCapacity[]; leaveImpacts: LeaveImpact[] } {
  const leaveImpacts: LeaveImpact[] = [];
  const capacities = input.employees.map((employee) => {
    const effective = effectiveWeeklyTarget({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, religionGroup: employee.religionGroup });
    const weeklyTarget = employee.targetHoursOverride ?? effective.value;
    const weeklyTargetSource = employee.targetHoursOverride == null ? effective.source : 'Employee override';
    const exactPeriodHours = weeklyTarget * exactPeriodWeeks(input.startDate, input.endDate);
    const exactEmploymentWindowHours = weeklyTarget * employee.activeCalendarDays / 7;
    const excludedCalendarDays = employee.participationExcludedDates?.length || 0;
    const availableCalendarDays = Math.max(0, employee.activeCalendarDays - excludedCalendarDays);
    const periodExclusionHours = weeklyTarget * excludedCalendarDays / 7;
    const leave = calculateLeaveImpact({ bookings: input.bookings, employeeId: employee.employeeId, periodStart: employee.activeStart, periodEnd: employee.activeEnd, weeklyTargetHours: weeklyTarget, plannedWorkingDays: input.settings.plannedWorkingDays, shiftDurationHours: input.settings.shiftDurationHours });
    leaveImpacts.push(leave);
    const otherPlanHours = calculateOtherPlanHours({ plans: input.otherPlans, employeeId: employee.employeeId, periodStart: employee.activeStart, periodEnd: employee.activeEnd, dailyTargetHours: weeklyTarget / input.settings.plannedWorkingDays, shiftDurationHours: input.settings.shiftDurationHours });
    const exactTargetHours = Math.max(0, exactEmploymentWindowHours - periodExclusionHours - leave.deductedHours - otherPlanHours);
    const exactTargetShifts = exactTargetHours / input.settings.shiftDurationHours;
    const roundedTargetShifts = Math.ceil(exactTargetShifts - 1e-9);
    const warnings = [...employee.employmentWarnings, ...(employee.religionGroup === 'Unknown' && input.settings.ramadanActive ? ['Religion is Unknown while Ramadan working hours are active.'] : [])];
    return { employeeId: employee.employeeId, employeeName: employee.employeeName, workforceGroup: employee.workforceGroup, weeklyTargetHours: weeklyTarget, weeklyTargetSource, exactPeriodHours, activeStart: employee.activeStart, activeEnd: employee.activeEnd, activeCalendarDays: employee.activeCalendarDays, availableCalendarDays, exactEmploymentWindowHours, periodExclusionHours, leaveHours: leave.deductedHours, otherPlanHours, exactTargetHours, exactTargetShifts, roundedTargetShifts, roundingBalanceHours: roundedTargetShifts * input.settings.shiftDurationHours - exactTargetHours, warnings };
  });
  return { capacities, leaveImpacts };
}
