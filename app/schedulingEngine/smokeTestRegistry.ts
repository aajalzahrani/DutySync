import { runRealisticOwnerTrialModeSmokeTest } from "./realisticOwnerTrialModeSmokeTest";
import { runSchedulingOwnerWorkflowContractSmokeTest } from "./schedulingOwnerWorkflowContractSmokeTest";
import { runEmulatorIoProductionDesignSmokeTest } from "./emulatorIoProductionDesignSmokeTest";
import { runIsolatedEmulatorDraftAdapterSmokeTest } from "./isolatedEmulatorDraftAdapterSmokeTest";
import { runPublishReadinessAndControlledExecutionSmokeTest } from "./publishReadinessAndControlledExecutionSmokeTest";
import { runHardGatedDraftWriteAndOwnerReviewSmokeTest } from "./hardGatedDraftWriteAndOwnerReviewSmokeTest";
import { runControlledDraftSaveReadinessSmokeTest } from "./controlledDraftSaveReadinessSmokeTest";
import { runControlledPersistenceDesignAndGoalOneSmokeTest } from "./controlledPersistenceDesignAndGoalOneSmokeTest";
import { runLifecycleSavePreflightSmokeTest } from "./lifecycleSavePreflightSmokeTest";
import { runLocalConflictAndPersistenceBoundarySmokeTest } from "./localConflictAndPersistenceBoundarySmokeTest";
import { runLocalCandidateAndReviewPackageSmokeTest } from "./localCandidateAndReviewPackageSmokeTest";
import { runInteractiveLocalBoardEditorSmokeTest } from "./interactiveLocalBoardEditorSmokeTest";
import { runLocalScheduleValidationAndSaveGateSmokeTest } from "./localScheduleValidationAndSaveGateSmokeTest";
import { runLocalScheduleBoardAndPlacementSmokeTest } from "./localScheduleBoardAndPlacementSmokeTest";
import { runSchedulingDomainBarrelCleanupSmokeTest } from "./schedulingDomainBarrelCleanupSmokeTest";
import { runSchedulingPreviewSectionRegistrySmokeTest } from "./schedulingPreviewSectionRegistrySmokeTest";
import { runSchedulingPhaseGovernanceSmokeTest } from "./governance/schedulingPhaseGovernanceSmokeTest";
import { runAutoSchedulerDryRunSmokeTest } from "./autoSchedulerDryRun/autoSchedulerDryRunSmokeTest";
import { runPublishSafetyDryRunSmokeTest } from "./publishSafety/publishSafetyDryRunSmokeTest";
import { runManualPlanningLocalDraftPrepSmokeTest } from "./manualPlanningLocalDraftPrepSmokeTest";
import { runSchedulingSafePersistencePrepSmokeTest } from "./schedulingSafePersistencePrepSmokeTest";
import { runSchedulingPersistenceDesignSmokeTest } from "./schedulingPersistenceDesignSmokeTest";
import { runCoverageTargetLocalUxCompletionSmokeTest } from "./coverageTargetLocalUxCompletionSmokeTest";
import { runSchedulingPreviewBatchCloseoutSmokeTest } from "./schedulingPreviewBatchCloseoutSmokeTest";
import { runSchedulingPreviewScreenSplitSmokeTest } from "./schedulingPreviewScreenSplitSmokeTest";
import { runCoverageTargetEntryUiHardeningSmokeTest } from "./coverageTargetEntryUiHardeningSmokeTest";
import { runCoverageTargetEntryReviewSummarySmokeTest } from "./coverageTargetEntryReviewSummarySmokeTest";
import { runCoverageTargetEntryUiShellSmokeTest } from "./coverageTargetEntryUiShellSmokeTest";
import { runCoverageTargetEntryFoundationSmokeTest } from "./coverageTargetEntryFoundationSmokeTest";
import { runSchedulingFoundationCloseoutSmokeTest } from "./schedulingFoundationCloseoutSmokeTest";
import { runPlanningGovernanceSmokeTest } from "./planningGovernanceSmokeTest";
import { runPlanningDecisionGuardrailsSmokeTest } from "./planningDecisionGuardrailsSmokeTest";
import { runManualPlanningWorkspaceSmokeTest } from "./manualPlanningWorkspaceSmokeTest";
import { runCandidatePoolPlanningSmokeTest } from "./candidatePoolPlanningSmokeTest";
import { runCoverageTargetPlanningSmokeTest } from "./coverageTargetPlanningSmokeTest";
import { runManualPlanningSandboxPreviewModelSmokeTest } from "./manualPlanningSandboxPreviewModelSmokeTest";
import { runManualPlanningSandboxSmokeTest } from "./manualPlanningSandboxSmokeTest";
import { runSchedulingLocalPreviewUiAuditSmokeTest } from "./schedulingLocalPreviewUiAuditSmokeTest";
import { runSchedulingRulesSmokeTest } from "./schedulingRulesSmokeTest";
import { runSchedulingPreferenceReviewModelSmokeTest } from "./schedulingPreferenceReviewModelSmokeTest";
import { runSchedulingPreferencesSmokeTest } from "./schedulingPreferencesSmokeTest";
import { runPostHiddenRouteAuditSmokeTest } from "./postHiddenRouteAuditSmokeTest";
import { runHiddenRouteContractSmokeTest } from "./hiddenRouteContractSmokeTest";
import { runSafetyAuditManifestSmokeTest } from "./safetyAuditManifestSmokeTest";
import { runQualityGateSmokeTest } from "./qualityGateSmokeTest";
import { runMilestoneReportSmokeTest } from "./milestoneReportSmokeTest";
import { runReadOnlyIntegrationOrchestratorSmokeTest } from "./readOnlyIntegrationOrchestratorSmokeTest";
import { runStaffDirectoryMapperSmokeTest } from "./staffDirectoryMapperSmokeTest";
import { runProfileActionsSmokeTest } from "./profileActionsSmokeTest";
import { runProfileReviewExportSmokeTest } from "./profileReviewExportSmokeTest";
import { runProfileReviewViewModelSmokeTest } from "./profileReviewViewModelSmokeTest";
import { runSchedulingSettingsSmokeTest } from "./settingsSchemaSmokeTest";
import { runSchedulingNavigationGateSmokeTest } from "./navigationGateSmokeTest";
import { runProfileStoreAdapterSmokeTest } from "./profileStoreAdapterSmokeTest";

import { runEmployeeProfileDataQualitySmokeTest } from './employeeProfileDataQualitySmokeTest';
import { runEmployeeProfileDataQualityPreviewSmokeTest } from './employeeProfileDataQualityPreviewSmokeTest';
import { runEmployeeProfileDataQualityAdapterSmokeTest } from './employeeProfileDataQualityAdapterSmokeTest';
import { runEmployeeProfileDataQualityRouteSourceSmokeTest } from './employeeProfileDataQualityRouteSourceSmokeTest';
import { runProfileReviewReadinessHandoffSmokeTest } from './profileReviewReadinessHandoffSmokeTest';
import { runAvailabilityBookingTypesSmokeTest } from './availabilityBookingTypesSmokeTest';
import { runAvailabilityBlocksEvaluatorSmokeTest } from './availabilityBlocksEvaluatorSmokeTest';
import { runAvailabilityRangeReadinessSmokeTest } from './availabilityRangeReadinessSmokeTest';
import { runSchedulingExceptionsSmokeTest } from './schedulingExceptionsSmokeTest';
import { runSchedulingPeriodOverridesSmokeTest } from './schedulingPeriodOverridesSmokeTest';
import { runSchedulingDemandSmokeTest } from './schedulingDemandSmokeTest';
import { runSchedulingAnalyzerSmokeTest } from './schedulingAnalyzerSmokeTest';
import { runSchedulingDraftFoundationSmokeTest } from './schedulingDraftFoundationSmokeTest';
import { runSchedulingManualDraftSmokeTest } from './schedulingManualDraftSmokeTest';
import { runSchedulingAutoFillDraftSmokeTest } from './schedulingAutoFillDraftSmokeTest';
import { runSchedulingPublishContractSmokeTest } from './schedulingPublishContractSmokeTest';
import { runSchedulingRunPackageSmokeTest } from './schedulingRunPackageSmokeTest';
import { runSchedulingRunPreviewViewModelSmokeTest } from './schedulingRunPreviewViewModelSmokeTest';
import { runSchedulingRunPreviewScreenContractSmokeTest } from './schedulingRunPreviewScreenContractSmokeTest';
import { runSchedulingWorkbenchPreviewRouteGateSmokeTest } from './schedulingWorkbenchPreviewRouteGateSmokeTest';
import { runSchedulingWorkbenchPreviewButtonIntegrationSmokeTest } from './schedulingWorkbenchPreviewButtonIntegrationSmokeTest';
import { runSchedulingOwnerTrialRunPreviewAdapterSmokeTest } from './schedulingOwnerTrialRunPreviewAdapterSmokeTest';
import { runSchedulingLocalTrialRunExecutionSmokeTest } from './schedulingLocalTrialRunExecutionSmokeTest';
import { runSchedulingRealDataBridgeSmokeTest } from './schedulingRealDataBridgeSmokeTest';
import { runSchedulingRealAppReadSourcesAdapterSmokeTest } from './schedulingRealAppReadSourcesAdapterSmokeTest';
import { runSchedulingWorkbenchRealPreviewIntegrationSmokeTest } from './schedulingWorkbenchRealPreviewIntegrationSmokeTest';
import { runSchedulingOwnerTrialRunUxContractSmokeTest } from './schedulingOwnerTrialRunUxContractSmokeTest';
import { runSchedulingWorkbenchRealDataLoaderSmokeTest } from './schedulingWorkbenchRealDataLoaderSmokeTest';
import { runSchedulingRunPreviewNoSampleRuntimeSmokeTest } from './schedulingRunPreviewNoSampleRuntimeSmokeTest';
import { runSchedulingDraftSaveReadinessGateSmokeTest } from './schedulingDraftSaveReadinessGateSmokeTest';
import { runSchedulingDraftPersistenceAdapterSmokeTest } from './schedulingDraftPersistenceAdapterSmokeTest';
import { runSchedulingDraftReviewScreenContractSmokeTest } from './schedulingDraftReviewScreenContractSmokeTest';
import { runSchedulingPublishReadinessGateSmokeTest } from './schedulingPublishReadinessGateSmokeTest';
import { runSchedulingPublishAdapterSmokeTest } from './schedulingPublishAdapterSmokeTest';
import { runSchedulingOwnerPublishApprovalContractSmokeTest } from './schedulingOwnerPublishApprovalContractSmokeTest';
import { runSchedulingFirestorePathDesignSmokeTest } from './schedulingFirestorePathDesignSmokeTest';
import { runSchedulingDraftFirestorePersistenceAdapterSmokeTest } from './schedulingDraftFirestorePersistenceAdapterSmokeTest';
import { runSchedulingDraftReviewUiSmokeTest } from './schedulingDraftReviewUiSmokeTest';
import { runSchedulingNextPeriodSetupSmokeTest } from './schedulingNextPeriodSetupSmokeTest';
import { runSchedulingDraftAcknowledgementSmokeTest } from './schedulingDraftAcknowledgementSmokeTest';
import { runSchedulingVersionedPublishDesignSmokeTest } from './schedulingVersionedPublishDesignSmokeTest';
import { runSchedulingVersionedPublishAdapterSmokeTest } from './schedulingVersionedPublishAdapterSmokeTest';
import { runSchedulingRollbackFlowSmokeTest } from './schedulingRollbackFlowSmokeTest';
import { runSchedulingPublishApprovalUiSmokeTest } from './schedulingPublishApprovalUiSmokeTest';
import { runSchedulingFinalReleaseReadinessReportSmokeTest } from './schedulingFinalReleaseReadinessReportSmokeTest';
import { runSchedulingSaveDraftUiContractSmokeTest } from './schedulingSaveDraftUiContractSmokeTest';
import { runSchedulingDraftFirestoreReaderSmokeTest } from './schedulingDraftFirestoreReaderSmokeTest';
import { runSchedulingRollbackLiveAdapterSmokeTest } from './schedulingRollbackLiveAdapterSmokeTest';
import { runSchedulingRollbackApprovalUiSmokeTest } from './schedulingRollbackApprovalUiSmokeTest';
import { runSchedulingActiveVersionReaderSmokeTest } from './schedulingActiveVersionReaderSmokeTest';
import { runSchedulingFirestoreSerializationSmokeTest } from './schedulingFirestoreSerializationSmokeTest';
import { runEmployeeSchedulingProfileBulkToolsSmokeTest } from './employeeSchedulingProfileBulkToolsSmokeTest';
import { runRealWorkbenchWorkflowSmokeTest } from './realWorkbenchWorkflowSmokeTest';
import { runPrepareStaffRepairModelSmokeTest } from './prepareStaffRepairModelSmokeTest';
import { runSchedulingWorkbenchReadinessSmokeTest } from './schedulingWorkbenchReadinessSmokeTest';
import { runSchedulingProductionEngineSmokeTest } from './schedulingProductionEngineSmokeTest';
import { runScheduleBuilderModelSmokeTest } from './scheduleBuilderModelSmokeTest';
import { runSchedulingProductionV2SmokeTest } from './schedulingProductionV2SmokeTest';
import { runSchedulingFinalIntegritySmokeTest } from './schedulingFinalIntegritySmokeTest';
export type SchedulingSmokeTestStatus = "passed" | "failed";

export interface SchedulingSmokeTestResult {
  name: string;
  status: SchedulingSmokeTestStatus;
  errorMessage: string | null;
}

export interface SchedulingSmokeTestReport {
  passed: boolean;
  total: number;
  passedCount: number;
  failedCount: number;
  results: SchedulingSmokeTestResult[];
}

export interface SchedulingSmokeTestDefinition {
  name: string;
  run: () => void | Promise<void>;
}

export const SCHEDULING_SMOKE_TESTS: readonly SchedulingSmokeTestDefinition[] = [
  {
    name: "schedulingFinalIntegrity",
    run: runSchedulingFinalIntegritySmokeTest,
  },
  {
    name: "schedulingProductionV2",
    run: runSchedulingProductionV2SmokeTest,
  },
  {
    name: "schedulingProductionEngine",
    run: runSchedulingProductionEngineSmokeTest,
  },
  {
    name: "scheduleBuilderModel",
    run: runScheduleBuilderModelSmokeTest,
  },
  {
    name: "employeeProfileDataQuality",
    run: runEmployeeProfileDataQualitySmokeTest,
  },
  {
    name: "employeeProfileDataQualityPreview",
    run: runEmployeeProfileDataQualityPreviewSmokeTest,
  },
  {
    name: "employeeProfileDataQualityAdapter",
    run: runEmployeeProfileDataQualityAdapterSmokeTest,
  },
  {
    name: "employeeProfileDataQualityRouteSource",
    run: runEmployeeProfileDataQualityRouteSourceSmokeTest,
  },
  {
    name: "profileReviewReadinessHandoff",
    run: runProfileReviewReadinessHandoffSmokeTest,
  },
  {
    name: "availabilityBookingTypes",
    run: runAvailabilityBookingTypesSmokeTest,
  },
  {
    name: "availabilityBlocksEvaluator",
    run: runAvailabilityBlocksEvaluatorSmokeTest,
  },
  {
    name: "availabilityRangeReadiness",
    run: runAvailabilityRangeReadinessSmokeTest,
  },
  {
    name: "schedulingExceptions",
    run: runSchedulingExceptionsSmokeTest,
  },
  {
    name: "schedulingPeriodOverrides",
    run: runSchedulingPeriodOverridesSmokeTest,
  },
  {
    name: "schedulingDemand",
    run: runSchedulingDemandSmokeTest,
  },
  {
    name: "schedulingAnalyzer",
    run: runSchedulingAnalyzerSmokeTest,
  },
  {
    name: "schedulingDraftFoundation",
    run: runSchedulingDraftFoundationSmokeTest,
  },
  {
    name: "schedulingManualDraft",
    run: runSchedulingManualDraftSmokeTest,
  },
  {
    name: "schedulingAutoFillDraft",
    run: runSchedulingAutoFillDraftSmokeTest,
  },
  {
    name: "schedulingPublishContract",
    run: runSchedulingPublishContractSmokeTest,
  },
  {
    name: "schedulingRunPackage",
    run: runSchedulingRunPackageSmokeTest,
  },
  {
    name: "schedulingRunPreviewViewModel",
    run: runSchedulingRunPreviewViewModelSmokeTest,
  },
  {
    name: "schedulingRunPreviewScreenContract",
    run: runSchedulingRunPreviewScreenContractSmokeTest,
  },
  {
    name: "schedulingWorkbenchPreviewRouteGate",
    run: runSchedulingWorkbenchPreviewRouteGateSmokeTest,
  },
  {
    name: "realWorkbenchWorkflow",
    run: runRealWorkbenchWorkflowSmokeTest,
  },
  {
    name: "prepareStaffRepairModel",
    run: runPrepareStaffRepairModelSmokeTest,
  },
  {
    name: "schedulingWorkbenchReadiness",
    run: runSchedulingWorkbenchReadinessSmokeTest,
  },
  {
    name: "schedulingWorkbenchPreviewButtonIntegration",
    run: runSchedulingWorkbenchPreviewButtonIntegrationSmokeTest,
  },
  {
    name: "schedulingOwnerTrialRunPreviewAdapter",
    run: runSchedulingOwnerTrialRunPreviewAdapterSmokeTest,
  },  {
    name: "schedulingLocalTrialRunExecution",
    run: runSchedulingLocalTrialRunExecutionSmokeTest,
  },  {
    name: "schedulingRealDataBridge",
    run: runSchedulingRealDataBridgeSmokeTest,
  },  {
    name: "schedulingRealAppReadSourcesAdapter",
    run: runSchedulingRealAppReadSourcesAdapterSmokeTest,
  },  {
    name: "schedulingWorkbenchRealPreviewIntegration",
    run: runSchedulingWorkbenchRealPreviewIntegrationSmokeTest,
  },  {
    name: "schedulingWorkbenchRealDataLoader",
    run: runSchedulingWorkbenchRealDataLoaderSmokeTest,
  },  {
    name: "schedulingRunPreviewNoSampleRuntime",
    run: runSchedulingRunPreviewNoSampleRuntimeSmokeTest,
  },  {
    name: "schedulingOwnerTrialRunUxContract",
    run: runSchedulingOwnerTrialRunUxContractSmokeTest,
  },  {
    name: "schedulingDraftSaveReadinessGate",
    run: runSchedulingDraftSaveReadinessGateSmokeTest,
  },  {
    name: "schedulingDraftPersistenceAdapter",
    run: runSchedulingDraftPersistenceAdapterSmokeTest,
  },  {
    name: "schedulingDraftReviewScreenContract",
    run: runSchedulingDraftReviewScreenContractSmokeTest,
  },  {
    name: "schedulingPublishReadinessGate",
    run: runSchedulingPublishReadinessGateSmokeTest,
  },  {
    name: "schedulingPublishAdapter",
    run: runSchedulingPublishAdapterSmokeTest,
  },  {
    name: "schedulingOwnerPublishApprovalContract",
    run: runSchedulingOwnerPublishApprovalContractSmokeTest,
  },
  {
    name: "schedulingFirestorePathDesign",
    run: runSchedulingFirestorePathDesignSmokeTest,
  },
  {
    name: "schedulingFirestoreSerialization",
    run: runSchedulingFirestoreSerializationSmokeTest,
  },
  {
    name: "employeeSchedulingProfileBulkTools",
    run: runEmployeeSchedulingProfileBulkToolsSmokeTest,
  },
  {
    name: "schedulingDraftFirestorePersistenceAdapter",
    run: runSchedulingDraftFirestorePersistenceAdapterSmokeTest,
  },
  {
    name: "schedulingDraftReviewUi",
    run: runSchedulingDraftReviewUiSmokeTest,
  },
  {
    name: "schedulingNextPeriodSetup",
    run: runSchedulingNextPeriodSetupSmokeTest,
  },
  {
    name: "schedulingDraftAcknowledgement",
    run: runSchedulingDraftAcknowledgementSmokeTest,
  },
  {
    name: "schedulingVersionedPublishDesign",
    run: runSchedulingVersionedPublishDesignSmokeTest,
  },
  {
    name: "schedulingVersionedPublishAdapter",
    run: runSchedulingVersionedPublishAdapterSmokeTest,
  },
  {
    name: "schedulingRollbackFlow",
    run: runSchedulingRollbackFlowSmokeTest,
  },
  {
    name: "schedulingPublishApprovalUi",
    run: runSchedulingPublishApprovalUiSmokeTest,
  },
  {
    name: "schedulingFinalReleaseReadinessReport",
    run: runSchedulingFinalReleaseReadinessReportSmokeTest,
  },
  {
    name: "schedulingSaveDraftUiContract",
    run: runSchedulingSaveDraftUiContractSmokeTest,
  },
  {
    name: "schedulingDraftFirestoreReader",
    run: runSchedulingDraftFirestoreReaderSmokeTest,
  },
  {
    name: "schedulingRollbackLiveAdapter",
    run: runSchedulingRollbackLiveAdapterSmokeTest,
  },
  {
    name: "schedulingRollbackApprovalUi",
    run: runSchedulingRollbackApprovalUiSmokeTest,
  },
  {
    name: "schedulingActiveVersionReader",
    run: runSchedulingActiveVersionReaderSmokeTest,
  },
  {
    name: "staffDirectoryMapper",
    run: runStaffDirectoryMapperSmokeTest,
  },
  {
    name: "profileStoreAdapter",
    run: runProfileStoreAdapterSmokeTest,
  },
  {
    name: "profileActions",
    run: runProfileActionsSmokeTest,
  },
  {
    name: "profileReviewExport",
    run: runProfileReviewExportSmokeTest,
  },
  {
    name: "profileReviewViewModel",
    run: runProfileReviewViewModelSmokeTest,
  },
  {
    name: "settingsSchema",
    run: runSchedulingSettingsSmokeTest,
  },
  {
    name: "navigationGate",
    run: runSchedulingNavigationGateSmokeTest,
  },

  {
    name: "readOnlyIntegrationOrchestrator",
    run: runReadOnlyIntegrationOrchestratorSmokeTest,
  },
  {
    name: "milestoneReport",
    run: runMilestoneReportSmokeTest,
  },
  {
    name: "qualityGate",
    run: runQualityGateSmokeTest,
  },
  {
    name: "safetyAuditManifest",
    run: runSafetyAuditManifestSmokeTest,
  },

  {
    name: "hiddenRouteContract",
    run: runHiddenRouteContractSmokeTest,
  },
  {
    name: "postHiddenRouteAudit",
    run: runPostHiddenRouteAuditSmokeTest,
  },
  {
    name: "schedulingPreferences",
    run: runSchedulingPreferencesSmokeTest,
  },
  {
    name: "schedulingPreferenceReviewModel",
    run: runSchedulingPreferenceReviewModelSmokeTest,
  },
  {
    name: "schedulingRules",
    run: runSchedulingRulesSmokeTest,
  },
  {
    name: "schedulingLocalPreviewUiAudit",
    run: runSchedulingLocalPreviewUiAuditSmokeTest,
  },
  {
    name: "manualPlanningSandbox",
    run: runManualPlanningSandboxSmokeTest,
  },

  {
    name: "manualPlanningSandboxPreviewModel",
    run: runManualPlanningSandboxPreviewModelSmokeTest,
  },

  {
    name: "coverageTargetPlanning",
    run: runCoverageTargetPlanningSmokeTest,
  },

  {
    name: "candidatePoolPlanning",
    run: runCandidatePoolPlanningSmokeTest,
  },

  {
    name: "manualPlanningWorkspace",
    run: runManualPlanningWorkspaceSmokeTest,
  },

  {
    name: "planningDecisionGuardrails",
    run: runPlanningDecisionGuardrailsSmokeTest,
  },

  {
    name: "planningGovernance",
    run: runPlanningGovernanceSmokeTest,
  },

  {
    name: "schedulingFoundationCloseout",
    run: runSchedulingFoundationCloseoutSmokeTest,
  },

  {
    name: "coverageTargetEntryFoundation",
    run: runCoverageTargetEntryFoundationSmokeTest,
  },

  {
    name: "coverageTargetEntryUiShell",
    run: runCoverageTargetEntryUiShellSmokeTest,
  },

  {
    name: "coverageTargetEntryReviewSummary",
    run: runCoverageTargetEntryReviewSummarySmokeTest,
  },

  {
    name: "coverageTargetEntryUiHardening",
    run: runCoverageTargetEntryUiHardeningSmokeTest,
  },

  {
    name: "schedulingPreviewScreenSplit",
    run: runSchedulingPreviewScreenSplitSmokeTest,
  },

  {
    name: "schedulingPreviewBatchCloseout",
    run: runSchedulingPreviewBatchCloseoutSmokeTest,
  },

  {
    name: "coverageTargetLocalUxCompletion",
    run: runCoverageTargetLocalUxCompletionSmokeTest,
  },

  {
    name: "schedulingPersistenceDesign",
    run: runSchedulingPersistenceDesignSmokeTest,
  },

  {
    name: "schedulingSafePersistencePrep",
    run: runSchedulingSafePersistencePrepSmokeTest,
  },

  {
    name: "manualPlanningLocalDraftPrep",
    run: runManualPlanningLocalDraftPrepSmokeTest,
  },

  {
    name: "publishSafetyDryRun",
    run: runPublishSafetyDryRunSmokeTest,
  },

  {
    name: "autoSchedulerDryRun",
    run: runAutoSchedulerDryRunSmokeTest,
  },

  {
    name: "schedulingPhaseGovernance",
    run: runSchedulingPhaseGovernanceSmokeTest,
  },

  {
    name: "schedulingPreviewSectionRegistry",
    run: runSchedulingPreviewSectionRegistrySmokeTest,
  },

  {
    name: "schedulingDomainBarrelCleanup",
    run: runSchedulingDomainBarrelCleanupSmokeTest,
  },

  {
    name: "localScheduleBoardAndPlacement",
    run: runLocalScheduleBoardAndPlacementSmokeTest,
  },

  {
    name: "localScheduleValidationAndSaveGate",
    run: runLocalScheduleValidationAndSaveGateSmokeTest,
  },

  {
    name: "interactiveLocalBoardEditor",
    run: runInteractiveLocalBoardEditorSmokeTest,
  },

  {
    name: "localCandidateAndReviewPackage",
    run: runLocalCandidateAndReviewPackageSmokeTest,
  },

  {
    name: "localConflictAndPersistenceBoundary",
    run: runLocalConflictAndPersistenceBoundarySmokeTest,
  },

  {
    name: "lifecycleSavePreflight",
    run: runLifecycleSavePreflightSmokeTest,
  },

  {
    name: "controlledPersistenceDesignAndGoalOne",
    run: runControlledPersistenceDesignAndGoalOneSmokeTest,
  },

  {
    name: "controlledDraftSaveReadiness",
    run: runControlledDraftSaveReadinessSmokeTest,
  },

  {
    name: "hardGatedDraftWriteAndOwnerReview",
    run: runHardGatedDraftWriteAndOwnerReviewSmokeTest,
  },

  {
    name: "publishReadinessAndControlledExecution",
    run: runPublishReadinessAndControlledExecutionSmokeTest,
  },

  {
    name: "isolatedEmulatorDraftAdapter",
    run: runIsolatedEmulatorDraftAdapterSmokeTest,
  },

  {
    name: "emulatorIoProductionDesign",
    run: runEmulatorIoProductionDesignSmokeTest,
  },

  {
    name: "realisticOwnerTrialMode",
    run: runRealisticOwnerTrialModeSmokeTest,
  },
  {
    name: "schedulingOwnerWorkflowContract",
    run: runSchedulingOwnerWorkflowContractSmokeTest,
  },
] as const;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export async function runSchedulingSmokeTestDefinition(
  test: SchedulingSmokeTestDefinition,
): Promise<SchedulingSmokeTestResult> {
  try {
    await test.run();

    return {
      name: test.name,
      status: "passed",
      errorMessage: null,
    };
  } catch (error) {
    return {
      name: test.name,
      status: "failed",
      errorMessage: getErrorMessage(error),
    };
  }
}

export async function runSchedulingEngineSmokeTestReport(): Promise<SchedulingSmokeTestReport> {
  const results: SchedulingSmokeTestResult[] = [];

  for (const test of SCHEDULING_SMOKE_TESTS) {
    results.push(await runSchedulingSmokeTestDefinition(test));
  }

  const failedCount = results.filter((result) => result.status === "failed").length;
  const passedCount = results.length - failedCount;

  return {
    passed: failedCount === 0,
    total: results.length,
    passedCount,
    failedCount,
    results,
  };
}

export function assertSchedulingSmokeTestReportPassed(report: SchedulingSmokeTestReport): void {
  if (report.passed) {
    return;
  }

  const failed = report.results
    .filter((result) => result.status === "failed")
    .map((result) => `${result.name}: ${result.errorMessage ?? "unknown error"}`)
    .join("\n");

  throw new Error(`Scheduling engine smoke tests failed:\n${failed}`);
}










































































