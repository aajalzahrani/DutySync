import type { SchedulingRunPreviewViewModel } from './schedulingRunPreviewViewModel';
import {
  buildSchedulingLocalTrialRunPreviewViewModel,
  executeSchedulingLocalTrialRun,
  type SchedulingLocalTrialRunInput,
  type SchedulingLocalTrialRunResult,
} from './schedulingLocalTrialRunExecution';

export type SchedulingRealDataBridgeEmployeeStatus = 'active' | 'inactive';
export type SchedulingRealDataBridgeExceptionSeverity = 'warning' | 'blocking';

export interface SchedulingRealDataBridgeEmployeeRecord {
  employeeId: string;
  displayName?: string;
  homeGroup?: string;
  status?: SchedulingRealDataBridgeEmployeeStatus;
  skillIds?: readonly string[];
  maxAssignments?: number;
}

export interface SchedulingRealDataBridgeDemandRecord {
  id: string;
  date: string;
  shiftCode: string;
  requiredCount: number;
  minimumCount?: number;
  eligibleEmployeeIds?: readonly string[];
  requiredSkillIds?: readonly string[];
  label?: string;
}

export interface SchedulingRealDataBridgeAvailabilityRecord {
  employeeId: string;
  date: string;
  shiftCode?: string;
  reason: string;
}

export interface SchedulingRealDataBridgeExceptionRecord {
  employeeId: string;
  date?: string;
  shiftCode?: string;
  severity: SchedulingRealDataBridgeExceptionSeverity;
  reason: string;
}

export interface SchedulingRealDataBridgeInput {
  runId: string;
  generatedAt: string;
  employeeRecords: readonly SchedulingRealDataBridgeEmployeeRecord[];
  demandRecords: readonly SchedulingRealDataBridgeDemandRecord[];
  availabilityRecords?: readonly SchedulingRealDataBridgeAvailabilityRecord[];
  exceptionRecords?: readonly SchedulingRealDataBridgeExceptionRecord[];
}

export interface SchedulingRealDataBridgeSafetyState {
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  connectedToFirebaseWrite: false;
  connectedToCurrentSchedulePublish: false;
}

export interface SchedulingRealDataBridgeTrialRunPackage {
  source: 'real_data_bridge_v1';
  safety: SchedulingRealDataBridgeSafetyState;
  localInput: SchedulingLocalTrialRunInput;
  result: SchedulingLocalTrialRunResult;
  viewModel: SchedulingRunPreviewViewModel;
}

function normalizeEmployeeId(employeeId: string): string {
  return String(employeeId).trim();
}

function keepStringArray(values: readonly string[] | undefined): readonly string[] | undefined {
  if (!values) return undefined;
  const cleanValues = values.map((value) => String(value).trim()).filter(Boolean);
  return cleanValues.length > 0 ? cleanValues : undefined;
}

export function buildSchedulingLocalTrialRunInputFromRealDataBridge(
  input: SchedulingRealDataBridgeInput,
): SchedulingLocalTrialRunInput {
  return {
    runId: input.runId,
    generatedAt: input.generatedAt,
    employees: input.employeeRecords.map((employee) => ({
      employeeId: normalizeEmployeeId(employee.employeeId),
      displayName: employee.displayName,
      homeGroup: employee.homeGroup,
      status: employee.status ?? 'active',
      skillIds: keepStringArray(employee.skillIds),
      maxAssignments: employee.maxAssignments,
    })),
    demandRequirements: input.demandRecords.map((requirement) => ({
      id: requirement.id,
      date: requirement.date,
      shiftCode: requirement.shiftCode,
      requiredCount: requirement.requiredCount,
      minimumCount: requirement.minimumCount,
      eligibleEmployeeIds: keepStringArray(requirement.eligibleEmployeeIds),
      requiredSkillIds: keepStringArray(requirement.requiredSkillIds),
      label: requirement.label,
    })),
    availabilityBlocks: (input.availabilityRecords ?? []).map((block) => ({
      employeeId: normalizeEmployeeId(block.employeeId),
      date: block.date,
      shiftCode: block.shiftCode,
      reason: block.reason,
    })),
    employeeExceptions: (input.exceptionRecords ?? []).map((exception) => ({
      employeeId: normalizeEmployeeId(exception.employeeId),
      date: exception.date,
      shiftCode: exception.shiftCode,
      severity: exception.severity,
      reason: exception.reason,
    })),
  };
}

export function executeSchedulingRealDataBridgeTrialRun(
  input: SchedulingRealDataBridgeInput,
): SchedulingRealDataBridgeTrialRunPackage {
  const localInput = buildSchedulingLocalTrialRunInputFromRealDataBridge(input);
  const result = executeSchedulingLocalTrialRun(localInput);
  const viewModel = buildSchedulingLocalTrialRunPreviewViewModel(result);

  return {
    source: 'real_data_bridge_v1',
    safety: {
      isReadOnly: true,
      canSaveDraft: false,
      canPublish: false,
      connectedToFirebaseWrite: false,
      connectedToCurrentSchedulePublish: false,
    },
    localInput,
    result,
    viewModel: {
      ...viewModel,
      subtitle: `${viewModel.subtitle} Source: real data bridge v1.`,
      safetyNotes: [
        ...viewModel.safetyNotes,
        'Real data bridge v1 only maps read data into a local trial run.',
        'No Firebase write, draft save, publish, or current schedule mutation is enabled by this bridge.',
      ],
    },
  };
}

export function buildSchedulingRealDataBridgePreviewViewModel(
  input: SchedulingRealDataBridgeInput,
): SchedulingRunPreviewViewModel {
  return executeSchedulingRealDataBridgeTrialRun(input).viewModel;
}

export function assertSchedulingRealDataBridgePackageIsSafe(
  trialPackage: SchedulingRealDataBridgeTrialRunPackage,
): void {
  if (!trialPackage.safety.isReadOnly || !trialPackage.result.isReadOnly || !trialPackage.viewModel.isReadOnly) {
    throw new Error('Real data bridge trial package must remain read-only.');
  }

  if (trialPackage.safety.canSaveDraft || trialPackage.result.canSaveDraft || trialPackage.viewModel.canSaveDraft) {
    throw new Error('Real data bridge trial package must not enable draft save.');
  }

  if (trialPackage.safety.canPublish || trialPackage.result.canPublish || trialPackage.viewModel.canPublish) {
    throw new Error('Real data bridge trial package must not enable publish.');
  }

  if (trialPackage.safety.connectedToFirebaseWrite || trialPackage.safety.connectedToCurrentSchedulePublish) {
    throw new Error('Real data bridge trial package must not connect write or publish paths.');
  }
}

export function buildSchedulingRealDataBridgeSampleInput(): SchedulingRealDataBridgeInput {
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

export function buildSchedulingRealDataBridgeSamplePreviewViewModel(): SchedulingRunPreviewViewModel {
  return buildSchedulingRealDataBridgePreviewViewModel(buildSchedulingRealDataBridgeSampleInput());
}
