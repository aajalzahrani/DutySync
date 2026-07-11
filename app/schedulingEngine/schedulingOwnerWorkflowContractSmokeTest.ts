import {
  SCHEDULING_OWNER_APPROVED_WRITE_COLLECTIONS,
  SCHEDULING_OWNER_CONFIRMATION_TEXT,
  SCHEDULING_OWNER_FORBIDDEN_LEGACY_WRITE_COLLECTIONS,
  SCHEDULING_OWNER_WORKFLOW_MODES,
  isSchedulingOwnerApprovedWriteCollection,
  isSchedulingOwnerForbiddenLegacyWriteCollection,
} from "./schedulingOwnerWorkflowContract";

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

export function runSchedulingOwnerWorkflowContractSmokeTest(): void {
  const requiredModes = [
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
  ];

  requiredModes.forEach((mode) => {
    assert(SCHEDULING_OWNER_WORKFLOW_MODES.includes(mode as any), `Missing workflow mode: ${mode}`);
  });

  [
    "employeeSchedulingProfiles",
    "schedulingRuleSets",
    "schedulingCodeCatalog",
    "schedulingGroups",
    "schedulingWorkingAreas",
    "schedulingDemandPlans",
    "schedulingDrafts",
    "scheduleVersions",
    "scheduleActivePeriods",
    "schedulingRollbackSnapshots",
    "schedulingPublishes",
  ].forEach((path) => {
    assert(isSchedulingOwnerApprovedWriteCollection(path), `Approved write path missing: ${path}`);
  });

  SCHEDULING_OWNER_FORBIDDEN_LEGACY_WRITE_COLLECTIONS.forEach((path) => {
    assert(isSchedulingOwnerForbiddenLegacyWriteCollection(path), `Legacy write path not blocked: ${path}`);
    assert(!SCHEDULING_OWNER_APPROVED_WRITE_COLLECTIONS.includes(path as any), `Legacy path incorrectly approved: ${path}`);
  });

  assert(SCHEDULING_OWNER_CONFIRMATION_TEXT.publish === "ISSUE SCHEDULE", "Publish confirmation text changed.");
  assert(SCHEDULING_OWNER_CONFIRMATION_TEXT.rollback === "ROLLBACK SCHEDULE", "Rollback confirmation text changed.");
}
