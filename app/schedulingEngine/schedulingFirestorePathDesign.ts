export type SchedulingLivePublishPathStatus = "verified" | "unverified";

export interface SchedulingFirestorePathDesign {
  readonly draftCollectionPath: "schedulingDrafts";
  readonly draftAuditSubcollection: "audit";
  readonly draftSnapshotSubcollection: "snapshots";
  readonly publishCollectionPath: "schedulingPublishes";
  readonly publishAuditSubcollection: "audit";
  readonly rollbackSnapshotCollectionPath: "schedulingRollbackSnapshots";
  readonly proposedScheduleVersionCollectionPath: "scheduleVersions";
  readonly existingLiveScheduleCollections: readonly string[];
  readonly liveScheduleTargetPathStatus: SchedulingLivePublishPathStatus;
  readonly livePublishPathVerified: boolean;
  readonly livePublishEnabled: false;
  readonly draftPathVerified: true;
  readonly warnings: readonly string[];
}

export const SCHEDULING_FIRESTORE_PATH_DESIGN: SchedulingFirestorePathDesign = {
  draftCollectionPath: "schedulingDrafts",
  draftAuditSubcollection: "audit",
  draftSnapshotSubcollection: "snapshots",
  publishCollectionPath: "schedulingPublishes",
  publishAuditSubcollection: "audit",
  rollbackSnapshotCollectionPath: "schedulingRollbackSnapshots",
  proposedScheduleVersionCollectionPath: "scheduleVersions",
  existingLiveScheduleCollections: [
    "employeeRosters",
    "rosterDailyCoverage",
    "rosterUploads",
    "swapAvailabilityIndex",
    "onCallDaily",
  ],
  liveScheduleTargetPathStatus: "unverified",
  livePublishPathVerified: false,
  livePublishEnabled: false,
  draftPathVerified: true,
  warnings: [
    "Existing app schedule reads use employeeRosters and rosterDailyCoverage, but no active scheduleVersions pointer was found.",
    "Live publish must stay disabled until the owner confirms the versioned publish path and active pointer behavior.",
    "Drafts must use schedulingDrafts only and must never write to employeeRosters or rosterDailyCoverage.",
  ],
};

export function getSchedulingDraftDocumentPath(draftId: string): string {
  if (!draftId.trim()) {
    throw new Error("Draft id is required.");
  }

  return `${SCHEDULING_FIRESTORE_PATH_DESIGN.draftCollectionPath}/${draftId}`;
}

export function getSchedulingDraftAuditPath(draftId: string, auditId: string): string {
  if (!auditId.trim()) {
    throw new Error("Audit id is required.");
  }

  return `${getSchedulingDraftDocumentPath(draftId)}/${SCHEDULING_FIRESTORE_PATH_DESIGN.draftAuditSubcollection}/${auditId}`;
}

export function getSchedulingDraftSnapshotPath(draftId: string, snapshotId: string): string {
  if (!snapshotId.trim()) {
    throw new Error("Snapshot id is required.");
  }

  return `${getSchedulingDraftDocumentPath(draftId)}/${SCHEDULING_FIRESTORE_PATH_DESIGN.draftSnapshotSubcollection}/${snapshotId}`;
}

export function getSchedulingPublishDocumentPath(publishId: string): string {
  if (!publishId.trim()) {
    throw new Error("Publish id is required.");
  }

  return `${SCHEDULING_FIRESTORE_PATH_DESIGN.publishCollectionPath}/${publishId}`;
}

export function getSchedulingRollbackSnapshotPath(snapshotId: string): string {
  if (!snapshotId.trim()) {
    throw new Error("Rollback snapshot id is required.");
  }

  return `${SCHEDULING_FIRESTORE_PATH_DESIGN.rollbackSnapshotCollectionPath}/${snapshotId}`;
}

export function assertSchedulingPathIsDraftOnly(path: string): void {
  if (!path.startsWith(`${SCHEDULING_FIRESTORE_PATH_DESIGN.draftCollectionPath}/`)) {
    throw new Error(`Scheduling path is not draft-only: ${path || "empty"}`);
  }

  if (SCHEDULING_FIRESTORE_PATH_DESIGN.existingLiveScheduleCollections.some((livePath) => path.startsWith(livePath))) {
    throw new Error(`Scheduling draft path must not target live schedule collection: ${path}`);
  }
}

export function assertSchedulingLivePublishPathVerified(): void {
  if (!SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishPathVerified) {
    throw new Error("Live scheduling publish path is not verified. Keep publish in dry-run mode.");
  }
}
