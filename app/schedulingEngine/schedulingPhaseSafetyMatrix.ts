import { buildSchedulingPhaseCatalog } from "./schedulingPhaseCatalog";

export interface SchedulingPhaseSafetyMatrixRow {
  phaseRange: string;
  title: string;
  safe: boolean;
  firebaseBlocked: true;
  assignmentsBlocked: true;
  workspaceMutationBlocked: true;
  publishBlocked: true;
  autoSchedulerExecutionBlocked: true;
  behaviorChangeBlocked: true;
}

export interface SchedulingPhaseSafetyMatrix {
  localOnly: true;
  allSafetyRowsPass: boolean;
  rows: readonly SchedulingPhaseSafetyMatrixRow[];
  safetyLines: readonly string[];
}

export function buildSchedulingPhaseSafetyMatrix(): SchedulingPhaseSafetyMatrix {
  const catalog = buildSchedulingPhaseCatalog();

  const rows = catalog.items.map((item): SchedulingPhaseSafetyMatrixRow => ({
    phaseRange: item.phaseRange,
    title: item.title,
    safe:
      !item.firebaseAllowed &&
      !item.assignmentsAllowed &&
      !item.workspaceMutationAllowed &&
      !item.publishAllowed &&
      !item.autoSchedulerExecutionAllowed &&
      !item.behaviorChangeAllowed,
    firebaseBlocked: true,
    assignmentsBlocked: true,
    workspaceMutationBlocked: true,
    publishBlocked: true,
    autoSchedulerExecutionBlocked: true,
    behaviorChangeBlocked: true,
  }));

  return {
    localOnly: true,
    allSafetyRowsPass: rows.every((row) => row.safe),
    rows,
    safetyLines: [
      "No Firebase read/write path is allowed by this batch.",
      "No assignment draft or employee assignment is allowed by this batch.",
      "No workspace mutation is allowed by this batch.",
      "No real publish execution is allowed by this batch.",
      "No real auto-scheduler execution is allowed by this batch.",
      "No existing sync/publish behavior is changed by this batch.",
    ],
  };
}
