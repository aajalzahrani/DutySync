import type { SchedulingRunPreviewViewModel } from './schedulingRunPreviewViewModel';

export type SchedulingLocalTrialEmployeeStatus = 'active' | 'inactive';
export type SchedulingLocalTrialIssueSeverity = 'info' | 'warning' | 'blocking';

export interface SchedulingLocalTrialEmployeeInput {
  employeeId: string;
  displayName?: string;
  homeGroup?: string;
  status?: SchedulingLocalTrialEmployeeStatus;
  skillIds?: readonly string[];
  maxAssignments?: number;
}

export interface SchedulingLocalTrialDemandRequirementInput {
  id: string;
  date: string;
  shiftCode: string;
  requiredCount: number;
  minimumCount?: number;
  eligibleEmployeeIds?: readonly string[];
  requiredSkillIds?: readonly string[];
  label?: string;
}

export interface SchedulingLocalTrialAvailabilityBlockInput {
  employeeId: string;
  date: string;
  shiftCode?: string;
  reason: string;
}

export interface SchedulingLocalTrialEmployeeExceptionInput {
  employeeId: string;
  date?: string;
  shiftCode?: string;
  severity: Exclude<SchedulingLocalTrialIssueSeverity, 'info'>;
  reason: string;
}

export interface SchedulingLocalTrialRunInput {
  runId: string;
  generatedAt: string;
  employees: readonly SchedulingLocalTrialEmployeeInput[];
  demandRequirements: readonly SchedulingLocalTrialDemandRequirementInput[];
  availabilityBlocks?: readonly SchedulingLocalTrialAvailabilityBlockInput[];
  employeeExceptions?: readonly SchedulingLocalTrialEmployeeExceptionInput[];
}

export interface SchedulingLocalTrialAssignment {
  requirementId: string;
  employeeId: string;
  date: string;
  shiftCode: string;
  warnings: readonly string[];
}

export interface SchedulingLocalTrialGap {
  requirementId: string;
  date: string;
  shiftCode: string;
  requiredCount: number;
  assignedCount: number;
  missingCount: number;
}

export interface SchedulingLocalTrialConflict {
  requirementId: string;
  employeeId: string;
  severity: SchedulingLocalTrialIssueSeverity;
  reason: string;
}

export interface SchedulingLocalTrialWorkloadRow {
  employeeId: string;
  displayName: string;
  assignmentCount: number;
  warningCount: number;
}

export interface SchedulingLocalTrialRunResult {
  runId: string;
  generatedAt: string;
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  totalRequirements: number;
  totalRequiredAssignments: number;
  totalAssignments: number;
  assignments: readonly SchedulingLocalTrialAssignment[];
  gaps: readonly SchedulingLocalTrialGap[];
  conflicts: readonly SchedulingLocalTrialConflict[];
  workload: readonly SchedulingLocalTrialWorkloadRow[];
}

function matchesDateShift(date: string, shiftCode: string, value: { date?: string; shiftCode?: string }): boolean {
  const dateMatches = value.date === undefined || value.date === date;
  const shiftMatches = value.shiftCode === undefined || value.shiftCode === shiftCode;
  return dateMatches && shiftMatches;
}

function hasRequiredSkills(employee: SchedulingLocalTrialEmployeeInput, requirement: SchedulingLocalTrialDemandRequirementInput): boolean {
  const requiredSkillIds = requirement.requiredSkillIds ?? [];
  if (requiredSkillIds.length === 0) return true;

  const employeeSkills = new Set(employee.skillIds ?? []);
  return requiredSkillIds.every((skillId) => employeeSkills.has(skillId));
}

function isEligibleEmployee(employee: SchedulingLocalTrialEmployeeInput, requirement: SchedulingLocalTrialDemandRequirementInput): boolean {
  const eligibleEmployeeIds = requirement.eligibleEmployeeIds;
  if (!eligibleEmployeeIds || eligibleEmployeeIds.length === 0) return true;
  return eligibleEmployeeIds.includes(employee.employeeId);
}

export function executeSchedulingLocalTrialRun(input: SchedulingLocalTrialRunInput): SchedulingLocalTrialRunResult {
  const activeEmployees = input.employees.filter((employee) => employee.status !== 'inactive');
  const assignments: SchedulingLocalTrialAssignment[] = [];
  const gaps: SchedulingLocalTrialGap[] = [];
  const conflicts: SchedulingLocalTrialConflict[] = [];
  const workload = new Map<string, SchedulingLocalTrialWorkloadRow>();
  const bookedSlots = new Set<string>();

  for (const employee of activeEmployees) {
    workload.set(employee.employeeId, {
      employeeId: employee.employeeId,
      displayName: employee.displayName ?? employee.employeeId,
      assignmentCount: 0,
      warningCount: 0,
    });
  }

  for (const requirement of input.demandRequirements) {
    const requiredCount = Math.max(0, requirement.requiredCount);
    const candidates = activeEmployees
      .filter((employee) => isEligibleEmployee(employee, requirement))
      .filter((employee) => hasRequiredSkills(employee, requirement))
      .sort((left, right) => {
        const leftWorkload = workload.get(left.employeeId)?.assignmentCount ?? 0;
        const rightWorkload = workload.get(right.employeeId)?.assignmentCount ?? 0;
        return leftWorkload - rightWorkload || left.employeeId.localeCompare(right.employeeId);
      });

    let assignedForRequirement = 0;

    for (const employee of candidates) {
      if (assignedForRequirement >= requiredCount) break;

      const existingWorkload = workload.get(employee.employeeId);
      if (employee.maxAssignments !== undefined && existingWorkload && existingWorkload.assignmentCount >= employee.maxAssignments) {
        conflicts.push({
          requirementId: requirement.id,
          employeeId: employee.employeeId,
          severity: 'warning',
          reason: 'Employee max assignment limit reached for this local trial run.',
        });
        continue;
      }

      const slotKey = `${employee.employeeId}|${requirement.date}|${requirement.shiftCode}`;
      if (bookedSlots.has(slotKey)) {
        conflicts.push({
          requirementId: requirement.id,
          employeeId: employee.employeeId,
          severity: 'blocking',
          reason: 'Employee already assigned to the same date and shift in this trial run.',
        });
        continue;
      }

      const availabilityBlock = (input.availabilityBlocks ?? []).find(
        (block) => block.employeeId === employee.employeeId && matchesDateShift(requirement.date, requirement.shiftCode, block),
      );
      if (availabilityBlock) {
        conflicts.push({
          requirementId: requirement.id,
          employeeId: employee.employeeId,
          severity: 'blocking',
          reason: availabilityBlock.reason,
        });
        continue;
      }

      const matchingExceptions = (input.employeeExceptions ?? []).filter(
        (exception) => employee.employeeId === exception.employeeId && matchesDateShift(requirement.date, requirement.shiftCode, exception),
      );
      const blockingException = matchingExceptions.find((exception) => exception.severity === 'blocking');
      if (blockingException) {
        conflicts.push({
          requirementId: requirement.id,
          employeeId: employee.employeeId,
          severity: 'blocking',
          reason: blockingException.reason,
        });
        continue;
      }

      const warnings = matchingExceptions
        .filter((exception) => exception.severity === 'warning')
        .map((exception) => exception.reason);

      assignments.push({
        requirementId: requirement.id,
        employeeId: employee.employeeId,
        date: requirement.date,
        shiftCode: requirement.shiftCode,
        warnings,
      });
      bookedSlots.add(slotKey);
      assignedForRequirement += 1;

      if (existingWorkload) {
        existingWorkload.assignmentCount += 1;
        existingWorkload.warningCount += warnings.length;
      }
    }

    if (assignedForRequirement < requiredCount) {
      gaps.push({
        requirementId: requirement.id,
        date: requirement.date,
        shiftCode: requirement.shiftCode,
        requiredCount,
        assignedCount: assignedForRequirement,
        missingCount: requiredCount - assignedForRequirement,
      });
    }
  }

  return {
    runId: input.runId,
    generatedAt: input.generatedAt,
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    totalRequirements: input.demandRequirements.length,
    totalRequiredAssignments: input.demandRequirements.reduce((total, requirement) => total + Math.max(0, requirement.requiredCount), 0),
    totalAssignments: assignments.length,
    assignments,
    gaps,
    conflicts,
    workload: Array.from(workload.values()).sort((left, right) => right.assignmentCount - left.assignmentCount || left.employeeId.localeCompare(right.employeeId)),
  };
}

export function buildSchedulingLocalTrialRunPreviewViewModel(result: SchedulingLocalTrialRunResult): SchedulingRunPreviewViewModel {
  const blockingConflictCount = result.conflicts.filter((conflict) => conflict.severity === 'blocking').length;
  const warningConflictCount = result.conflicts.filter((conflict) => conflict.severity === 'warning').length;
  const hasGaps = result.gaps.length > 0;
  const primarySeverity = blockingConflictCount > 0 || hasGaps ? 'warning' : 'success';

  return {
    title: 'Scheduling Trial Run',
    subtitle: `Local read-only run ${result.runId} generated at ${result.generatedAt}.`,
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    primaryStatusLabel: hasGaps ? 'Coverage gaps need owner review' : 'Local trial run ready for review',
    primarySeverity,
    metrics: [
      { id: 'requirements', label: 'Requirements', value: String(result.totalRequirements), severity: 'info' },
      { id: 'assignments', label: 'Assignments', value: `${result.totalAssignments}/${result.totalRequiredAssignments}`, severity: hasGaps ? 'warning' : 'success' },
      { id: 'gaps', label: 'Coverage Gaps', value: String(result.gaps.length), severity: hasGaps ? 'warning' : 'success' },
      { id: 'conflicts', label: 'Conflicts', value: String(result.conflicts.length), severity: blockingConflictCount > 0 ? 'warning' : 'info' },
      { id: 'save', label: 'Draft Save', value: 'Locked', severity: 'info' },
      { id: 'publish', label: 'Publish', value: 'Locked', severity: 'info' },
    ],
    sections: [
      {
        id: 'coverage',
        title: 'Coverage Review',
        statusLabel: hasGaps ? 'Needs review' : 'Covered',
        severity: hasGaps ? 'warning' : 'success',
        items: result.gaps.length > 0
          ? result.gaps.map((gap) => ({
              id: gap.requirementId,
              label: `${gap.date} ${gap.shiftCode}`,
              value: `${gap.missingCount} missing`,
              severity: 'warning' as const,
            }))
          : [{ id: 'covered', label: 'Required assignments', value: 'Covered in local trial', severity: 'success' }],
      },
      {
        id: 'workload',
        title: 'Workload Summary',
        statusLabel: `${result.workload.filter((row) => row.assignmentCount > 0).length} assigned employees`,
        severity: 'info',
        items: result.workload.slice(0, 8).map((row) => ({
          id: row.employeeId,
          label: row.displayName,
          value: `${row.assignmentCount} assignment(s), ${row.warningCount} warning(s)`,
          severity: row.warningCount > 0 ? 'warning' as const : 'info' as const,
        })),
      },
      {
        id: 'conflicts',
        title: 'Conflict Review',
        statusLabel: `${blockingConflictCount} blocking / ${warningConflictCount} warning`,
        severity: blockingConflictCount > 0 ? 'warning' : 'info',
        items: result.conflicts.slice(0, 8).map((conflict, index) => ({
          id: `${conflict.requirementId}-${conflict.employeeId}-${index}`,
          label: `${conflict.employeeId} / ${conflict.requirementId}`,
          value: conflict.reason,
          severity: conflict.severity === 'blocking' ? 'warning' as const : 'info' as const,
        })),
      },
      {
        id: 'safetyLocks',
        title: 'Safety Locks',
        statusLabel: 'Locked',
        severity: 'info',
        items: [
          { id: 'readOnly', label: 'Read-only mode', value: result.isReadOnly ? 'Enabled' : 'Disabled', severity: 'info' },
          { id: 'save', label: 'Draft save', value: result.canSaveDraft ? 'Enabled' : 'Locked', severity: 'info' },
          { id: 'publish', label: 'Publish', value: result.canPublish ? 'Enabled' : 'Locked', severity: 'info' },
        ],
      },
    ],
    safetyNotes: [
      'This is a local trial run only.',
      'No Firebase write is executed by this adapter.',
      'Owner approval and persistence gates remain required before any save or publish action.',
    ],
  };
}
