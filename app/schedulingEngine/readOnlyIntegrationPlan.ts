export type ReadOnlyIntegrationStepStatus =
  | "done"
  | "ready"
  | "blocked"
  | "not_started";

export interface ReadOnlyIntegrationStep {
  id: string;
  title: string;
  status: ReadOnlyIntegrationStepStatus;
  safetyRule: string;
}

export const SCHEDULING_READ_ONLY_INTEGRATION_STEPS: readonly ReadOnlyIntegrationStep[] = [
  {
    id: "adapter-shape",
    title: "Read-only adapter shape exists",
    status: "done",
    safetyRule: "No Firebase imports and no writes.",
  },
  {
    id: "data-loader",
    title: "Data loader orchestrates read-only profiles",
    status: "ready",
    safetyRule: "Adapter is optional; local mode remains default.",
  },
  {
    id: "screen-state",
    title: "Screen state can be built behind gates",
    status: "ready",
    safetyRule: "Blocked by feature flag/navigation gate.",
  },
  {
    id: "firebase-implementation",
    title: "Actual Firebase read implementation",
    status: "blocked",
    safetyRule: "Requires owner approval before imports or reads.",
  },
  {
    id: "firebase-writes",
    title: "Firebase profile writes",
    status: "blocked",
    safetyRule: "Separate explicit approval; schedulingV1_profiles only.",
  },
];

export function getBlockedReadOnlyIntegrationSteps(): ReadOnlyIntegrationStep[] {
  return SCHEDULING_READ_ONLY_INTEGRATION_STEPS.filter((step) => step.status === "blocked");
}

export function isReadOnlyIntegrationReadyForOwnerReview(): boolean {
  return SCHEDULING_READ_ONLY_INTEGRATION_STEPS
    .filter((step) => step.id !== "firebase-implementation" && step.id !== "firebase-writes")
    .every((step) => step.status === "done" || step.status === "ready");
}
