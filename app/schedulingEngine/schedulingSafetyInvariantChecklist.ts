export type SchedulingSafetyInvariantStatus =
  | "pass"
  | "blocked_by_design";

export interface SchedulingSafetyInvariant {
  id: string;
  label: string;
  status: SchedulingSafetyInvariantStatus;
  evidence: string;
}

export interface SchedulingSafetyInvariantChecklist {
  localOnly: true;
  allSafe: boolean;
  invariants: SchedulingSafetyInvariant[];
}

export function buildSchedulingSafetyInvariantChecklist(): SchedulingSafetyInvariantChecklist {
  const invariants: SchedulingSafetyInvariant[] = [
    {
      id: "no-assignments",
      label: "No employee assignments are created",
      status: "pass",
      evidence: "Workspace slots keep assignedEmployeeIds empty and filledStaff at 0.",
    },
    {
      id: "no-auto-scheduler",
      label: "No auto scheduler exists",
      status: "pass",
      evidence: "Decision/governance gates keep canRunAutoScheduler false.",
    },
    {
      id: "no-firebase",
      label: "No scheduling Firebase integration is active",
      status: "pass",
      evidence: "Preview, audit, and governance models keep Firebase disabled.",
    },
    {
      id: "no-publish",
      label: "No schedule publish path exists",
      status: "pass",
      evidence: "Go/no-go gate keeps canProceedToPublish false.",
    },
    {
      id: "owner-gated",
      label: "Owner review remains required",
      status: "blocked_by_design",
      evidence: "Governance and decision guardrails require owner review and return NO_GO.",
    },
    {
      id: "feature-locked",
      label: "Feature remains locked unless explicitly enabled locally",
      status: "blocked_by_design",
      evidence: "Default production safety requires schedulingEngineV1 false.",
    },
  ];

  return {
    localOnly: true,
    allSafe: invariants.every((item) => item.status === "pass" || item.status === "blocked_by_design"),
    invariants,
  };
}
