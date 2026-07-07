import { SCHEDULING_COLLECTIONS } from "./defaults";

export type FirebaseReadOnlyPlanStatus =
  | "not_started"
  | "blocked_until_owner_approval"
  | "ready_for_implementation"
  | "implemented_read_only";

export interface FirebaseReadOnlyPlan {
  status: FirebaseReadOnlyPlanStatus;
  allowedCollections: readonly string[];
  blockedCollections: readonly string[];
  allowedOperations: readonly string[];
  blockedOperations: readonly string[];
  requiredGuards: readonly string[];
}

export const SCHEDULING_FIREBASE_READ_ONLY_PLAN: FirebaseReadOnlyPlan = {
  status: "blocked_until_owner_approval",
  allowedCollections: [
    SCHEDULING_COLLECTIONS.profiles,
  ],
  blockedCollections: [
    "employees",
    "employeeRosters",
    "rosterUploads",
    "rosterDailyCoverage",
    "swapAvailability",
    "schedulingV1_employees",
  ],
  allowedOperations: [
    "getProfile",
    "listProfiles",
    "read-only profile review",
  ],
  blockedOperations: [
    "setDoc",
    "updateDoc",
    "addDoc",
    "deleteDoc",
    "onSnapshot live subscription",
    "current roster modification",
    "publish modification",
  ],
  requiredGuards: [
    "schedulingEngineV1 feature flag",
    "Owner/Admin/ScheduleOwner access",
    "readOnly adapter mode",
    "no writes",
    "runtime enum validation",
  ],
} as const;

export function isSchedulingFirebaseReadOnlyImplementationAllowed(
  ownerApproved: boolean,
): boolean {
  return ownerApproved && SCHEDULING_FIREBASE_READ_ONLY_PLAN.status !== "implemented_read_only";
}

export function getSchedulingFirebaseReadOnlyPlanSummary(): string {
  return [
    `Status: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.status}`,
    `Allowed collections: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.allowedCollections.join(", ")}`,
    `Blocked collections: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.blockedCollections.join(", ")}`,
    `Allowed operations: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.allowedOperations.join(", ")}`,
    `Blocked operations: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.blockedOperations.join(", ")}`,
    `Required guards: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.requiredGuards.join(", ")}`,
  ].join("\n");
}
