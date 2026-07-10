import { loadLatestSchedulingDraft, loadSchedulingWorkflowSnapshot } from './schedulingOwnerWorkflowRuntime';
import {
  getSchedulingMasterDataStatus,
  SCHEDULING_MASTER_DATA_DEFAULT_TOTALS,
} from './schedulingOwnerWorkflowService';
import { loadSchedulingProfileReadinessSnapshot } from './schedulingProfileService';
import {
  buildSchedulingWorkbenchReadiness,
  type SchedulingWorkbenchReadinessViewModel,
} from './schedulingEngine/schedulingWorkbenchReadiness';

export async function loadSchedulingWorkbenchReadiness(): Promise<SchedulingWorkbenchReadinessViewModel> {
  const [profiles, masterData, workflow, draft] = await Promise.all([
    loadSchedulingProfileReadinessSnapshot(),
    getSchedulingMasterDataStatus(),
    loadSchedulingWorkflowSnapshot(),
    loadLatestSchedulingDraft(),
  ]);

  return buildSchedulingWorkbenchReadiness({
    profiles: {
      totalProfiles: profiles.summary.totalProfiles,
      ready: profiles.summary.ready,
      needsReview: profiles.summary.needsReview,
      missingHomeGroup: profiles.summary.missingHomeGroup,
      missingScheduleType: profiles.summary.missingScheduleType,
      unknownReligion: profiles.summary.unknownReligion,
    },
    masterData: {
      codeCount: masterData.codeCount,
      codeTotal: SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.codes,
      groupCount: masterData.groupCount,
      groupTotal: SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.groups,
      workingAreaCount: masterData.workingAreaCount,
      workingAreaTotal: SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.workingAreas,
      ruleSetExists: masterData.ruleSetExists,
    },
    demand: {
      exists: Boolean(workflow.demandPlan),
      requirementCount: workflow.demandPlan?.requirements.length || 0,
      periodLabel: workflow.demandPlan?.label || workflow.demandPlan?.periodId || null,
    },
    draft: {
      exists: Boolean(draft),
      status: draft?.status || null,
      publishStatus: draft?.publishStatus || null,
    },
    activeSchedule: null,
  });
}
