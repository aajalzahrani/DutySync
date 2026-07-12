import { evaluateAssignmentExceptions } from './schedulingExceptions';
import { calculateLedgerWeekendFairness, ledgerBlocksAssignment } from './schedulingAvailabilityLedger';
import { dateRange } from './schedulingLeave';
import { planBlocksAssignment } from './schedulingPlans';
import { resolveEmployeeSchedulingSettings } from './schedulingSettings';
import type { CodeCatalogEntry, DailyCoverageRequirement, EmployeeAvailabilityLedger, LeaveImpact, PreviousScheduleContext, ScheduleAssignment, SchedulingException, SchedulingIssue, SchedulingSettings, WorkforceEmployee } from './schedulingBusinessTypes';

function daysBetween(left: string, right: string): number {
  return Math.round((Date.parse(`${right}T00:00:00Z`) - Date.parse(`${left}T00:00:00Z`)) / 86_400_000);
}

function issue(id: string, severity: SchedulingIssue['severity'], title: string, explanation: string, employeeId: string | null = null, date: string | null = null, unit: string | null = null): SchedulingIssue {
  return { issueId: id, severity, title, explanation, actionLabel: severity === 'blocker' ? 'Review Schedule' : null, step: 10, employeeId, date, shift: null, unit };
}

const NON_OVERRIDABLE_ISSUE_PREFIXES = ['identity:', 'duplicate:', 'employment-window:', 'catalog-assignment:', 'cross-eligibility:', 'exception:'];

export function isNonOverridableSchedulingIssue(value: Pick<SchedulingIssue, 'issueId' | 'severity'>): boolean {
  return value.severity === 'blocker' && NON_OVERRIDABLE_ISSUE_PREFIXES.some((prefix) => value.issueId.startsWith(prefix));
}

export function validateProductionSchedule(input: {
  assignments: ScheduleAssignment[];
  employees: WorkforceEmployee[];
  requirements: DailyCoverageRequirement[];
  leaveImpacts: LeaveImpact[];
  otherPlans: any[];
  exceptions: SchedulingException[];
  settings: SchedulingSettings;
  catalog: CodeCatalogEntry[];
  previousSchedule: PreviousScheduleContext;
  startDate: string;
  endDate: string;
  availabilityLedgers?: Record<string, EmployeeAvailabilityLedger>;
}): SchedulingIssue[] {
  const issues: SchedulingIssue[] = [];
  const assignmentKeys = new Set<string>();
  input.exceptions.filter((exception) => exception.active && exception.scope === 'code').forEach((exception) => {
    const missingGender = exception.requiredGender ? input.employees.filter((employee) => !String(employee.gender || '').trim()).length : 0;
    const missingQualification = exception.requiredQualification ? input.employees.filter((employee) => !(employee.qualifications || []).map((value) => String(value).toLowerCase()).includes(String(exception.requiredQualification).toLowerCase())).length : 0;
    const missingAgeGroup = exception.requiredPatientAgeGroup ? input.employees.filter((employee) => !(employee.patientAgeGroups || []).map((value) => String(value).toLowerCase()).includes(String(exception.requiredPatientAgeGroup).toLowerCase())).length : 0;
    const unresolved = Math.max(missingGender, missingQualification, missingAgeGroup);
    if (unresolved) issues.push(issue(`exception-data:${exception.exceptionId}`, 'warning', `${unresolved} employee(s) have unresolved mandatory eligibility data.`, `${exception.reason}: automatic, Cross Coverage, and manual placement remain blocked until the required gender, qualification, or patient age-group data is available.`));
  });
  input.assignments.forEach((assignment) => {
    const key = `${assignment.employeeId}:${assignment.date}`;
    if (assignmentKeys.has(key)) issues.push(issue(`duplicate:${key}`, 'blocker', `${assignment.employeeName} is assigned twice on ${assignment.date}.`, 'An employee can have only one assignment per calendar day.', assignment.employeeId, assignment.date, assignment.unit));
    assignmentKeys.add(key);
    const ledgerReason = ledgerBlocksAssignment({ ledger: input.availabilityLedgers?.[assignment.employeeId], date: assignment.date, shift: assignment.shift, code: assignment.code, unit: assignment.unit });
    if (ledgerReason) issues.push(issue(`availability:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is not available for this assignment.`, ledgerReason, assignment.employeeId, assignment.date, assignment.unit));
    if (!input.availabilityLedgers?.[assignment.employeeId]) {
      const leave = input.leaveImpacts.find((item) => item.employeeId === assignment.employeeId);
      if (leave?.dates.includes(assignment.date)) issues.push(issue(`leave:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is assigned during planned leave.`, 'Choose another employee or remove the leave conflict.', assignment.employeeId, assignment.date, assignment.unit));
      const planReason = planBlocksAssignment({ plans: input.otherPlans, employeeId: assignment.employeeId, date: assignment.date, shift: assignment.shift, code: assignment.code, unit: assignment.unit });
      if (planReason) issues.push(issue(`plan:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is blocked by an Other Plan.`, planReason, assignment.employeeId, assignment.date, assignment.unit));
    }
    const employee = input.employees.find((item) => item.employeeId === assignment.employeeId);
    if (!employee) issues.push(issue(`identity:${assignment.assignmentId}`, 'blocker', 'An assignment has no matching scheduling employee.', 'Link the assignment to one canonical Employee Directory record before continuing.', assignment.employeeId, assignment.date, assignment.unit));
    const catalogEntry = input.catalog.find((item) => item.workforceGroup === assignment.workforceGroup && item.unit === assignment.unit && (item.dayCode === assignment.code || item.nightCode === assignment.code));
    if (!catalogEntry || (assignment.shift === 'Day' ? catalogEntry?.dayCode : catalogEntry?.nightCode) !== assignment.code) issues.push(issue(`catalog-assignment:${assignment.assignmentId}`, 'blocker', `${assignment.code} is not valid for ${assignment.unit} ${assignment.shift}.`, 'Choose an active Code Catalog entry for the same workforce group, Unit, and shift.', assignment.employeeId, assignment.date, assignment.unit));
    if (employee) {
      if (assignment.date < employee.activeStart || assignment.date > employee.activeEnd) issues.push(issue(`employment-window:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is assigned outside active employment dates.`, `Assignments must remain between ${employee.activeStart} and ${employee.activeEnd}, inclusive.`, assignment.employeeId, assignment.date, assignment.unit));
      if (employee.participationExcludedDates?.includes(assignment.date)) issues.push(issue(`period-participation:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is assigned during a period exclusion.`, employee.participationExclusionReason || 'The employee is unavailable on this date.', assignment.employeeId, assignment.date, assignment.unit));
      if (assignment.isCrossCoverage && (employee.crossCoverageEligible !== 'Yes' || !employee.allowedCoverageAreas.includes(assignment.workforceGroup))) issues.push(issue(`cross-eligibility:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} is not eligible for this Cross Coverage assignment.`, 'Confirm Cross Coverage eligibility and the receiving area before assigning.', assignment.employeeId, assignment.date, assignment.unit));
      const exception = evaluateAssignmentExceptions({ exceptions: input.exceptions, employeeId: assignment.employeeId, employeeGender: employee.gender, employeeQualifications: employee.qualifications, employeePatientAgeGroups: employee.patientAgeGroups, workforceGroup: assignment.workforceGroup, date: assignment.date, shift: assignment.shift, code: assignment.code, unit: assignment.unit });
      if (exception.blocked) issues.push(issue(`exception:${assignment.assignmentId}`, 'blocker', `${assignment.employeeName} has a restriction for this assignment.`, exception.reason || 'An active restriction blocks this assignment.', assignment.employeeId, assignment.date, assignment.unit));
    }
  });

  input.employees.forEach((employee) => {
    const rows = input.assignments.filter((item) => item.employeeId === employee.employeeId).sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) return;
    const periodRules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: rows[0]?.date || input.startDate });
    const modes = new Set(rows.map((item) => item.shift));
    if (modes.size > 1) issues.push(issue(`mode:${employee.employeeId}`, 'blocker', `${employee.employeeName} changes between Day and Night inside one schedule.`, 'Keep one Day or Night mode for the schedule period unless an authorized manual override is required.', employee.employeeId));
    const blocks: ScheduleAssignment[][] = [];
    rows.forEach((row) => {
      const current = blocks[blocks.length - 1];
      if (current && daysBetween(current[current.length - 1].date, row.date) === 1) current.push(row); else blocks.push([row]);
    });
    blocks.forEach((block, index) => {
      const rules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, unit: block[0]?.unit, effectiveDate: block[0]?.date || input.startDate });
      const previousContext = index === 0 ? input.previousSchedule.employees[employee.employeeId] : null;
      const continuesPreviousBlock = Boolean(previousContext?.finalWorkingDate)
        && daysBetween(previousContext!.finalWorkingDate!, block[0].date) === 1;
      const previousTrailing = continuesPreviousBlock ? previousContext?.trailingWorkDays || 0 : 0;
      const effectiveLength = block.length + previousTrailing;
      if (effectiveLength < rules.workBlockMinimum.value || effectiveLength > rules.workBlockMaximum.value) issues.push(issue(`work-block:${employee.employeeId}:${block[0].date}`, block.some((item) => item.source === 'manual' || item.source === 'locked') ? 'warning' : 'blocker', `${employee.employeeName} has a ${effectiveLength}-shift work block.`, `Automatic work blocks must contain ${rules.workBlockMinimum.value}-${rules.workBlockMaximum.value} shifts.`, employee.employeeId, block[0].date));
      const codes = block.map((item) => item.code);
      if (new Set(codes).size > 1 && codes.length >= 3 && codes.slice(1, -1).some((code) => code !== codes[0])) issues.push(issue(`code-middle:${employee.employeeId}:${block[0].date}`, 'warning', `${employee.employeeName} changes code inside a work block.`, 'Code changes should occur only at a block edge and remain in the same patient age group.', employee.employeeId, block[0].date));
      if (index > 0) {
        const offDays = daysBetween(blocks[index - 1][blocks[index - 1].length - 1].date, block[0].date) - 1;
        if (offDays < rules.offBlockMinimum.value) issues.push(issue(`off-block:${employee.employeeId}:${block[0].date}`, 'blocker', `${employee.employeeName} has only ${offDays} Off day between blocks.`, `At least ${rules.offBlockMinimum.value} consecutive Off days are required.`, employee.employeeId, block[0].date));
      }
    });
    const previous = input.previousSchedule.employees[employee.employeeId];
    if (previous?.lastShift && previous.lastShift !== rows[0].shift) {
      const firstAssignmentRules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, unit: rows[0]?.unit, effectiveDate: rows[0]?.date || input.startDate });
      const required = previous.lastShift === 'Night' ? firstAssignmentRules.nightToDayRestDays.value : firstAssignmentRules.dayToNightRestDays.value;
      const daysBeforeFirst = dateRange(input.startDate, rows[0].date).length - 1 + previous.trailingOffDays;
      if (daysBeforeFirst < required) issues.push(issue(`transition:${employee.employeeId}`, 'blocker', `${employee.employeeName} does not have enough rest to change shift.`, `${previous.lastShift} to ${rows[0].shift} requires ${required} consecutive Off days.`, employee.employeeId, rows[0].date));
    }
    const ledger = input.availabilityLedgers?.[employee.employeeId];
    const workedDates = new Set(rows.map((item) => item.date));
    let weekendScore = ledger ? calculateLedgerWeekendFairness({ ledger, workedDates: [...workedDates], weekendDays: input.settings.weekendDays }).score : 0;
    if (!ledger) {
    for (let time = Date.parse(`${employee.activeStart}T00:00:00Z`); time <= Date.parse(`${employee.activeEnd}T00:00:00Z`); time += 86_400_000) {
      const date = new Date(time); if (date.getUTCDay() !== input.settings.weekendDays[0]) continue;
      const first = date.toISOString().slice(0, 10); const second = new Date(time + 86_400_000).toISOString().slice(0, 10);
      if (employee.participationExcludedDates?.includes(first) || employee.participationExcludedDates?.includes(second)) continue;
      if (!workedDates.has(first) && !workedDates.has(second)) weekendScore += 1; else if (!workedDates.has(first) || !workedDates.has(second)) weekendScore += 0.5;
    }
    }
    if (weekendScore < periodRules.minimumWeekendScore.value) issues.push(issue(`weekend:${employee.employeeId}`, 'warning', `${employee.employeeName} has a ${weekendScore} weekend-Off score.`, `The configured minimum is ${periodRules.minimumWeekendScore.value}. Review fairness before approval.`, employee.employeeId));
  });

  input.requirements.forEach((requirement) => {
    const assigned = input.assignments.filter((item) => item.date === requirement.date && item.shift === requirement.shift && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit).length;
    if (assigned < requirement.minimum) issues.push({ issueId: `coverage:${requirement.requirementId}`, severity: 'warning', title: `${requirement.unit} ${requirement.shift} on ${requirement.date} is short by ${requirement.minimum - assigned} staff.`, explanation: `Minimum needed is ${requirement.minimum}; ${assigned} are assigned. Availability, block rules, leave, plans, and restrictions limited safe assignments.`, actionLabel: 'Review Issues', step: 10, date: requirement.date, shift: requirement.shift, unit: requirement.unit, employeeId: null });
    if (assigned > requirement.maximum) issues.push(issue(`over:${requirement.requirementId}`, 'warning', `${requirement.unit} exceeds its configured maximum.`, `${assigned} staff are assigned against a maximum of ${requirement.maximum}.`, null, requirement.date, requirement.unit));
  });
  return issues;
}
