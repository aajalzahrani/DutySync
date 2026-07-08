import {
  assertSchedulingRealDataBridgePackageIsSafe,
  buildSchedulingLocalTrialRunInputFromRealDataBridge,
  buildSchedulingRealDataBridgePreviewViewModel,
  executeSchedulingRealDataBridgeTrialRun,
  type SchedulingRealDataBridgeInput,
} from './schedulingRealDataBridge';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling real data bridge smoke test failed: ${message}`);
  }
}

function buildSchedulingRealDataBridgeSmokeInput(): SchedulingRealDataBridgeInput {
  return {
    runId: 'real-bridge-preview-001',
    generatedAt: '2026-07-08T12:00:00.000Z',
    employeeRecords: [
      { employeeId: '001', displayName: 'Employee 001', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
      { employeeId: '002', displayName: 'Employee 002', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
      { employeeId: '003', displayName: 'Employee 003', status: 'active', skillIds: ['respiratory'], maxAssignments: 2 },
    ],
    demandRecords: [
      { id: 'bridge-day-1', date: '2026-07-12', shiftCode: 'D', requiredCount: 2, requiredSkillIds: ['respiratory'] },
      { id: 'bridge-night-1', date: '2026-07-12', shiftCode: 'N', requiredCount: 2, requiredSkillIds: ['respiratory'] },
    ],
    availabilityRecords: [
      { employeeId: '003', date: '2026-07-12', shiftCode: 'D', reason: 'Approved unavailable block.' },
    ],
    exceptionRecords: [
      { employeeId: '003', date: '2026-07-12', shiftCode: 'N', severity: 'warning', reason: 'Prefer not to assign night shift.' },
    ],
  };
}

export function runSchedulingRealDataBridgeSmokeTest(): void {
  const bridgeInput = buildSchedulingRealDataBridgeSmokeInput();
  const localInput = buildSchedulingLocalTrialRunInputFromRealDataBridge(bridgeInput);

  assert(localInput.employees.length === 3, 'Bridge should map employee records.');
  assert(localInput.demandRequirements.length === 2, 'Bridge should map demand records.');
  assert(localInput.availabilityBlocks?.length === 1, 'Bridge should map availability records.');
  assert(localInput.employeeExceptions?.length === 1, 'Bridge should map exception records.');
  assert(localInput.employees.every((employee) => employee.employeeId.length === 3), 'Bridge should preserve string employee IDs.');

  const trialPackage = executeSchedulingRealDataBridgeTrialRun(bridgeInput);
  assertSchedulingRealDataBridgePackageIsSafe(trialPackage);

  assert(trialPackage.source === 'real_data_bridge_v1', 'Trial package should identify bridge source.');
  assert(trialPackage.result.totalRequirements === 2, 'Trial result should include mapped requirements.');
  assert(trialPackage.result.totalAssignments > 0, 'Trial result should produce local assignments.');
  assert(trialPackage.result.workload.length === 3, 'Trial result should keep workload rows visible.');
  assert(trialPackage.result.workload.some((row) => row.warningCount > 0), 'Trial result should keep warning workload visible.');
  assert(trialPackage.viewModel.metrics.some((metric) => metric.id === 'assignments'), 'Preview should expose assignment metrics.');
  assert(trialPackage.viewModel.sections.some((section) => section.id === 'safetyLocks'), 'Preview should expose safety locks.');

  const viewModel = buildSchedulingRealDataBridgePreviewViewModel(bridgeInput);
  assert(viewModel.isReadOnly === true, 'Bridge preview must remain read-only.');
  assert(viewModel.canSaveDraft === false, 'Bridge preview must keep draft save locked.');
  assert(viewModel.canPublish === false, 'Bridge preview must keep publish locked.');
}
