export const SCHEDULING_OWNER_WORKFLOW_MODES = [
  "availability",
  "exceptions",
  "periodOverrides",
  "demand",
  "analyzer",
  "draftScheduler",
  "reviewDraft",
  "publish",
  "activeSchedule",
  "rollback",
] as const;

export const SCHEDULING_OWNER_APPROVED_WRITE_COLLECTIONS = [
  "employeeSchedulingProfiles",
  "schedulingRuleSets",
  "schedulingCodeCatalog",
  "schedulingGroups",
  "schedulingWorkingAreas",
  "schedulingDemandPlans",
  "schedulingAvailabilityBlocks",
  "schedulingEmployeeExceptions",
  "schedulingCodeExceptions",
  "schedulingPeriodOverrides",
  "schedulingDrafts",
  "scheduleVersions",
  "scheduleActivePeriods",
  "schedulingRollbackSnapshots",
  "schedulingPublishes",
] as const;

export const SCHEDULING_OWNER_FORBIDDEN_LEGACY_WRITE_COLLECTIONS = [
  "employeeRosters",
  "rosterDailyCoverage",
  "rosterUploads",
  "swapAvailabilityIndex",
  "onCallDaily",
] as const;

export const SCHEDULING_OWNER_CONFIRMATION_TEXT = {
  publish: "ISSUE SCHEDULE",
  rollback: "ROLLBACK SCHEDULE",
} as const;

export function isSchedulingOwnerApprovedWriteCollection(collectionName: string): boolean {
  return SCHEDULING_OWNER_APPROVED_WRITE_COLLECTIONS.includes(collectionName as any);
}

export function isSchedulingOwnerForbiddenLegacyWriteCollection(collectionName: string): boolean {
  return SCHEDULING_OWNER_FORBIDDEN_LEGACY_WRITE_COLLECTIONS.includes(collectionName as any);
}
