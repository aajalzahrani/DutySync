import { buildSchedulingDryRunPersistencePayload } from "./schedulingDryRunPersistencePayload";

export type SchedulingDisabledPersistenceCommandType =
  | "preview_coverage_payload"
  | "simulate_coverage_save"
  | "blocked_write_attempt";

export interface SchedulingDisabledPersistenceCommand {
  type: SchedulingDisabledPersistenceCommandType;
  dryRunOnly: true;
  enabled: false;
  executionBlocked: true;
  firebaseWriteAllowed: false;
  approvalAllowed: false;
  assignmentAllowed: false;
  publishAllowed: false;
  reason: string;
}

export interface SchedulingDisabledPersistenceCommandPlan {
  dryRunOnly: true;
  commands: readonly SchedulingDisabledPersistenceCommand[];
  safeToShowInPreview: boolean;
  safeToExecute: false;
  lines: readonly string[];
}

export function buildSchedulingDisabledPersistenceCommandPlan(): SchedulingDisabledPersistenceCommandPlan {
  const payload = buildSchedulingDryRunPersistencePayload();

  return {
    dryRunOnly: true,
    safeToShowInPreview: payload.dryRunOnly && !payload.writeEnabled,
    safeToExecute: false,
    commands: [
      {
        type: "preview_coverage_payload",
        dryRunOnly: true,
        enabled: false,
        executionBlocked: true,
        firebaseWriteAllowed: false,
        approvalAllowed: false,
        assignmentAllowed: false,
        publishAllowed: false,
        reason: "Payload preview is display-only.",
      },
      {
        type: "simulate_coverage_save",
        dryRunOnly: true,
        enabled: false,
        executionBlocked: true,
        firebaseWriteAllowed: false,
        approvalAllowed: false,
        assignmentAllowed: false,
        publishAllowed: false,
        reason: "Save simulation cannot execute a write in this phase.",
      },
      {
        type: "blocked_write_attempt",
        dryRunOnly: true,
        enabled: false,
        executionBlocked: true,
        firebaseWriteAllowed: false,
        approvalAllowed: false,
        assignmentAllowed: false,
        publishAllowed: false,
        reason: "Any write attempt remains blocked until a separately reviewed phase.",
      },
    ],
    lines: [
      "Commands are not executable.",
      "No UI save button should call these commands.",
      "No Firebase write is allowed.",
      "No assignment, approval, or publish behavior is allowed.",
    ],
  };
}
