import { SCHEDULING_FIRESTORE_PATH_DESIGN } from "./schedulingFirestorePathDesign";

export interface SchedulingVersionedPublishDesign {
  mode: "design_locked";
  versionCollectionPath: string;
  publishCollectionPath: string;
  rollbackSnapshotCollectionPath: string;
  activePointerPath: string | null;
  livePublishEnabled: false;
  livePublishPathVerified: boolean;
  writeOrder: readonly string[];
  blockers: readonly string[];
}

export function buildSchedulingVersionedPublishDesign(): SchedulingVersionedPublishDesign {
  return {
    mode: "design_locked",
    versionCollectionPath: SCHEDULING_FIRESTORE_PATH_DESIGN.proposedScheduleVersionCollectionPath,
    publishCollectionPath: SCHEDULING_FIRESTORE_PATH_DESIGN.publishCollectionPath,
    rollbackSnapshotCollectionPath: SCHEDULING_FIRESTORE_PATH_DESIGN.rollbackSnapshotCollectionPath,
    activePointerPath: null,
    livePublishEnabled: false,
    livePublishPathVerified: SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishPathVerified,
    writeOrder: [
      "create rollback snapshot",
      "create schedule version document",
      "create publish audit record",
      "update active pointer only after owner confirms the active pointer path",
    ],
    blockers: SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishPathVerified
      ? []
      : ["Active schedule version pointer path is not verified.", "Live app readers still use employeeRosters and rosterDailyCoverage directly."],
  };
}
