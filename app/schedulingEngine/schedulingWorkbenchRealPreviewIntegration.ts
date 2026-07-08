import {
  assertSchedulingRealDataBridgePackageIsSafe,
  executeSchedulingRealDataBridgeTrialRun,
  type SchedulingRealDataBridgeTrialRunPackage,
} from './schedulingRealDataBridge';
import {
  buildSchedulingRealAppReadSourcesBridgeInput,
  type SchedulingRealAppReadSourcesAdapterInput,
  type SchedulingRealAppReadinessReport,
} from './schedulingRealAppReadSourcesAdapter';
import type { SchedulingRunPreviewViewModel } from './schedulingRunPreviewViewModel';

export interface SchedulingWorkbenchRealPreviewIntegrationResult {
  source: 'real_app_read_sources_adapter_v1';
  isOwnerOnly: true;
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  realDataConnected: boolean;
  readiness: SchedulingRealAppReadinessReport;
  trialPackage: SchedulingRealDataBridgeTrialRunPackage | null;
  viewModel: SchedulingRunPreviewViewModel;
  safetyLabels: readonly string[];
}

function buildBlockedPreviewViewModel(readiness: SchedulingRealAppReadinessReport): SchedulingRunPreviewViewModel {
  const blockingIssues = readiness.issues.filter((issue) => issue.severity === 'blocking');
  const warnings = readiness.issues.filter((issue) => issue.severity === 'warning');

  return {
    title: 'Scheduling Preview',
    subtitle: 'Real data preview needs attention before a local trial can run.',
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    primaryStatusLabel: blockingIssues.length > 0 ? 'Preview blocked by readiness checks' : 'Preview available with warnings',
    primarySeverity: blockingIssues.length > 0 ? 'blocking' : 'warning',
    metrics: [
      { id: 'employees', label: 'Employees', value: String(readiness.employeeCount), severity: readiness.employeeCount > 0 ? 'info' : 'blocking' },
      { id: 'demand', label: 'Demand', value: String(readiness.demandCount), severity: readiness.demandCount > 0 ? 'info' : 'blocking' },
      { id: 'warnings', label: 'Warnings', value: String(warnings.length), severity: warnings.length > 0 ? 'warning' : 'success' },
      { id: 'blockers', label: 'Blockers', value: String(blockingIssues.length), severity: blockingIssues.length > 0 ? 'blocking' : 'success' },
    ],
    sections: [
      {
        id: 'readiness',
        title: 'Readiness',
        statusLabel: blockingIssues.length > 0 ? 'Blocked' : 'Needs review',
        severity: blockingIssues.length > 0 ? 'blocking' : 'warning',
        items: readiness.issues.map((issue, index) => ({
          id: `${issue.id}-${index}`,
          label: issue.employeeId ? `${issue.employeeId}: ${issue.message}` : issue.message,
          value: issue.severity === 'blocking' ? 'Blocking' : 'Warning',
          severity: issue.severity,
        })),
      },
    ],
    safetyNotes: [
      'Real data connected',
      'Preview only',
      'Draft not saved',
      'Publish locked',
      'No Firebase write is enabled by this preview integration.',
    ],
  };
}

function enrichPreviewViewModel(
  viewModel: SchedulingRunPreviewViewModel,
  readiness: SchedulingRealAppReadinessReport,
): SchedulingRunPreviewViewModel {
  const warnings = readiness.issues.filter((issue) => issue.severity === 'warning').length;
  const blockers = readiness.issues.filter((issue) => issue.severity === 'blocking').length;

  return {
    ...viewModel,
    subtitle: `${viewModel.subtitle} Real app read sources adapter connected.`,
    metrics: [
      { id: 'employees', label: 'Employees', value: String(readiness.employeeCount), severity: readiness.employeeCount > 0 ? 'info' : 'blocking' },
      { id: 'demand', label: 'Demand', value: String(readiness.demandCount), severity: readiness.demandCount > 0 ? 'info' : 'blocking' },
      ...viewModel.metrics,
      { id: 'readinessWarnings', label: 'Readiness warnings', value: String(warnings), severity: warnings > 0 ? 'warning' : 'success' },
      { id: 'readinessBlockers', label: 'Readiness blockers', value: String(blockers), severity: blockers > 0 ? 'blocking' : 'success' },
    ],
    safetyNotes: [
      'Real data connected',
      'Preview only',
      'Draft not saved',
      'Publish locked',
      ...viewModel.safetyNotes,
    ],
  };
}

export function buildSchedulingWorkbenchRealPreviewIntegration(
  input: SchedulingRealAppReadSourcesAdapterInput,
): SchedulingWorkbenchRealPreviewIntegrationResult {
  const adapterOutput = buildSchedulingRealAppReadSourcesBridgeInput(input);

  if (adapterOutput.readiness.hasBlockingIssues) {
    return {
      source: 'real_app_read_sources_adapter_v1',
      isOwnerOnly: true,
      isReadOnly: true,
      canSaveDraft: false,
      canPublish: false,
      realDataConnected: false,
      readiness: adapterOutput.readiness,
      trialPackage: null,
      viewModel: buildBlockedPreviewViewModel(adapterOutput.readiness),
      safetyLabels: ['Preview only', 'Draft not saved', 'Publish locked'],
    };
  }

  const trialPackage = executeSchedulingRealDataBridgeTrialRun(adapterOutput.bridgeInput);
  assertSchedulingRealDataBridgePackageIsSafe(trialPackage);

  return {
    source: 'real_app_read_sources_adapter_v1',
    isOwnerOnly: true,
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    realDataConnected: true,
    readiness: adapterOutput.readiness,
    trialPackage,
    viewModel: enrichPreviewViewModel(trialPackage.viewModel, adapterOutput.readiness),
    safetyLabels: ['Real data connected', 'Preview only', 'Draft not saved', 'Publish locked'],
  };
}

export function buildSchedulingWorkbenchRealPreviewSampleInput(): SchedulingRealAppReadSourcesAdapterInput {
  return {
    runId: 'workbench-real-preview-sample',
    generatedAt: '2026-07-08T12:00:00.000Z',
    employeeRecords: [
      { employeeId: '007838', fullName: 'Owner Staff', schedulingProfile: { homeGroup: 'CC_SHIFTS' }, religionGroup: 'Muslim', skillIds: ['CC_SHIFTS'], isActive: true },
      { employeeId: '001306', fullName: 'GC Staff', schedulingProfile: { homeGroup: 'GC_SHIFTS' }, religionGroup: 'Non-Muslim', skillIds: ['GC_SHIFTS'], isActive: true },
      { employeeId: '000555', fullName: 'Backup Staff', schedulingProfile: { homeGroup: 'CC_SHIFTS' }, religionGroup: 'Muslim', skillIds: ['CC_SHIFTS'], isActive: true },
    ],
    demandRecords: [
      { id: 'cc-day', date: '2026-07-12', shiftCode: 'D', requiredCount: 2, minimumCount: 1, requiredSkillIds: ['CC_SHIFTS'] },
      { id: 'gc-night', date: '2026-07-12', shiftCode: 'N', requiredCount: 1, minimumCount: 1, requiredSkillIds: ['GC_SHIFTS'] },
    ],
    availabilityRecords: [{ employeeId: '000555', date: '2026-07-12', shiftCode: 'N', reason: 'Unavailable' }],
    exceptionRecords: [{ employeeId: '001306', date: '2026-07-12', shiftCode: 'D', severity: 'warning', reason: 'Avoid day shift' }],
  };
}

export function buildSchedulingWorkbenchRealPreviewSampleViewModel(): SchedulingRunPreviewViewModel {
  return buildSchedulingWorkbenchRealPreviewIntegration(buildSchedulingWorkbenchRealPreviewSampleInput()).viewModel;
}
