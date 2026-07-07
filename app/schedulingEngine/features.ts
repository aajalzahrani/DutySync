export const SCHEDULING_FEATURES = {
  schedulingEngineV1: false,
  schedulingEngineOwnerPreview: true,
  employeeSchedulingProfile: false,
  scheduleAnalyzer: false,
  autoScheduler: false,
  schedulingSettings: false,
  periodOverrides: false,
} as const;
export function canOwnerPreviewSchedulingEngine(isOwner: boolean): boolean {
  return Boolean(
    isOwner &&
      (SCHEDULING_FEATURES.schedulingEngineV1 ||
        SCHEDULING_FEATURES.schedulingEngineOwnerPreview),
  );
}

export function isSchedulingEngineExecutionEnabled(): false {
  return false;
}

