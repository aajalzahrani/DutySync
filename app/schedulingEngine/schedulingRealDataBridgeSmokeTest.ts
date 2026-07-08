import {
  assertSchedulingRealDataBridgePackageIsSafe,
  buildSchedulingLocalTrialRunInputFromRealDataBridge,
  buildSchedulingRealDataBridgePreviewViewModel,
  buildSchedulingRealDataBridgeSampleInput,
  executeSchedulingRealDataBridgeTrialRun,
} from './schedulingRealDataBridge';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling real data bridge smoke test failed: ${message}`);
  }
}

export function runSchedulingRealDataBridgeSmokeTest(): void {
  const bridgeInput = buildSchedulingRealDataBridgeSampleInput();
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
