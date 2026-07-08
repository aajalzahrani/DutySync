import {
  buildSchedulingLocalTrialRunPreviewViewModel,
  executeSchedulingLocalTrialRun,
} from './schedulingLocalTrialRunExecution';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling local trial run execution smoke test failed: ${message}`);
  }
}

export function runSchedulingLocalTrialRunExecutionSmokeTest(): void {
  const result = executeSchedulingLocalTrialRun({
    runId: 'trial-001',
    generatedAt: '2026-07-08T10:00:00.000Z',
    employees: [
      { employeeId: '001', displayName: 'Employee 001', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
      { employeeId: '002', displayName: 'Employee 002', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
      { employeeId: '003', displayName: 'Employee 003', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
      { employeeId: '004', displayName: 'Employee 004', status: 'inactive', skillIds: ['respiratory'] },
    ],
    demandRequirements: [
      { id: 'req-day-1', date: '2026-07-12', shiftCode: 'D', requiredCount: 2, requiredSkillIds: ['respiratory'] },
      { id: 'req-day-2', date: '2026-07-12', shiftCode: 'N', requiredCount: 2, requiredSkillIds: ['respiratory'] },
      { id: 'req-day-3', date: '2026-07-13', shiftCode: 'D', requiredCount: 2, requiredSkillIds: ['respiratory'] },
    ],
    availabilityBlocks: [
      { employeeId: '003', date: '2026-07-12', shiftCode: 'D', reason: 'Approved unavailable block.' },
    ],
    employeeExceptions: [
      { employeeId: '003', date: '2026-07-12', shiftCode: 'N', severity: 'warning', reason: 'Prefer not to assign night shift.' },
      { employeeId: '003', date: '2026-07-13', shiftCode: 'D', severity: 'blocking', reason: 'Training day conflict.' },
    ],
  });

  assert(result.isReadOnly === true, 'Trial result must remain read-only.');
  assert(result.canSaveDraft === false, 'Trial result must not allow saving.');
  assert(result.canPublish === false, 'Trial result must not allow publishing.');
  assert(result.totalRequiredAssignments === 6, 'Trial result should count required assignments.');
  assert(result.assignments.length === 5, 'Trial result should assign all available safe slots.');
  assert(result.gaps.length === 1, 'Trial result should report the remaining coverage gap.');
  assert(result.conflicts.some((conflict) => conflict.severity === 'blocking'), 'Trial result should keep blocking conflicts visible.');
  assert(result.workload.some((row) => row.warningCount > 0), 'Trial result should keep warning workload visible.');

  const viewModel = buildSchedulingLocalTrialRunPreviewViewModel(result);
  assert(viewModel.isReadOnly === true, 'Preview view model must remain read-only.');
  assert(viewModel.canSaveDraft === false, 'Preview view model must keep save locked.');
  assert(viewModel.canPublish === false, 'Preview view model must keep publish locked.');
  assert(viewModel.metrics.some((metric) => metric.id === 'assignments'), 'Preview view model should expose assignment metrics.');
  assert(viewModel.sections.some((section) => section.id === 'coverage'), 'Preview view model should expose coverage review.');
}

