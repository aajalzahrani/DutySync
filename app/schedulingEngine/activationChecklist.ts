export type SchedulingActivationChecklistStatus =
  | "not_started"
  | "ready"
  | "blocked"
  | "approved";

export interface SchedulingActivationChecklistItem {
  id: string;
  title: string;
  status: SchedulingActivationChecklistStatus;
  requiredBefore: "hidden_preview" | "firebase_read" | "firebase_write" | "scheduler";
  notes: string;
}

export const SCHEDULING_ACTIVATION_CHECKLIST: readonly SchedulingActivationChecklistItem[] = [
  {
    id: "feature-flags-off",
    title: "Feature flags remain false by default",
    status: "ready",
    requiredBefore: "hidden_preview",
    notes: "schedulingEngineV1 must stay false until owner-approved preview.",
  },
  {
    id: "no-firebase-writes",
    title: "Firebase writes remain disabled",
    status: "ready",
    requiredBefore: "firebase_write",
    notes: "Do not enable writes until review UI and validation are approved.",
  },
  {
    id: "staff-directory-source",
    title: "Staff Directory remains source of truth",
    status: "ready",
    requiredBefore: "firebase_read",
    notes: "Do not add schedulingV1_employees.",
  },
  {
    id: "profile-review-approved",
    title: "Profile Review workflow approved",
    status: "not_started",
    requiredBefore: "firebase_write",
    notes: "Owner must approve Home Group review workflow before saving profiles.",
  },
  {
    id: "smoke-tests-command",
    title: "Smoke tests command available",
    status: "not_started",
    requiredBefore: "hidden_preview",
    notes: "Current smoke tests are exported in code but not wired to package.json.",
  },
  {
    id: "firebase-read-adapter",
    title: "Firebase read adapter implemented",
    status: "not_started",
    requiredBefore: "firebase_read",
    notes: "Read only from schedulingV1_profiles when approved.",
  },
  {
    id: "firebase-write-adapter",
    title: "Firebase write adapter implemented and guarded",
    status: "not_started",
    requiredBefore: "firebase_write",
    notes: "Writes must be explicit, feature-gated, and validated.",
  },
  {
    id: "scheduler-disabled",
    title: "Auto scheduler remains disabled",
    status: "ready",
    requiredBefore: "scheduler",
    notes: "No scheduling calculation or publish behavior is active.",
  },
] as const;

export function getSchedulingActivationChecklistByStage(
  requiredBefore: SchedulingActivationChecklistItem["requiredBefore"],
): SchedulingActivationChecklistItem[] {
  return SCHEDULING_ACTIVATION_CHECKLIST.filter((item) => item.requiredBefore === requiredBefore);
}

export function getBlockedSchedulingActivationItems(): SchedulingActivationChecklistItem[] {
  return SCHEDULING_ACTIVATION_CHECKLIST.filter((item) => item.status === "blocked" || item.status === "not_started");
}

export function isSchedulingActivationStageReady(
  requiredBefore: SchedulingActivationChecklistItem["requiredBefore"],
): boolean {
  return getSchedulingActivationChecklistByStage(requiredBefore).every((item) =>
    item.status === "ready" || item.status === "approved",
  );
}
