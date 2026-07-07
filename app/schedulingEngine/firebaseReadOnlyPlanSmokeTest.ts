import {
  getSchedulingFirebaseReadOnlyPlanSummary,
  isSchedulingFirebaseReadOnlyImplementationAllowed,
  SCHEDULING_FIREBASE_READ_ONLY_PLAN,
} from "./firebaseReadOnlyPlan";
import {
  canEnableFirebaseReadOnly,
  canEnableFirebaseWrites,
  createFirebaseReadOnlyApproval,
  DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE,
} from "./firebaseActivationApproval";
import { createReadOnlyProfileAdapterFromDataSource } from "./readOnlyProfileAdapterShape";
import {
  createSchedulingProfileListRequest,
  createSchedulingProfileReadRequest,
} from "./profileStoreContract";
import type { EmployeeSchedulingProfile } from "./types";
import { SchedulingProfileStoreDisabledError, ReadOnlySchedulingProfileStoreError } from "./profileStoreAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Firebase read-only plan smoke test failed: ${message}`);
  }
}

async function expectError(
  action: () => Promise<unknown>,
  ErrorType: new (...args: never[]) => Error,
  message: string,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    assert(error instanceof ErrorType, message);
    return;
  }

  throw new Error(`Firebase read-only plan smoke test failed: ${message}`);
}

function sampleProfile(): EmployeeSchedulingProfile {
  return {
    employeeId: "001306",
    employeeIdNormalized: "1306",
    createdFrom: "staffDirectory",
    homeGroup: "CC_SHIFTS",
    canWorkGroupsSuggested: ["CC_SHIFTS"],
    role: "Staff",
    scheduleType: "12H",
    defaultShift: null,
    quota: {
      targetMode: "default",
      targetHoursOverride: null,
      targetShiftsOverride: null,
    },
    eligibility: {
      mode: "all_except",
      excludedCodes: [],
      includedOnlyCodes: null,
      excludedGroups: [],
      excludedShifts: [],
      preferredCodes: [],
      avoidCodes: [],
    },
    deployment: {
      internalRequirementFirst: false,
      canDeployRemainingToBedside: false,
      canBedside: true,
      canCrossCover: true,
      targetBedsideGroups: ["CC_SHIFTS"],
      crossCoverPriority: 1,
    },
    shiftPattern: {
      useGroupDefault: true,
      preferredConsecutiveShifts: [2, 3],
      maxConsecutiveShifts: 4,
      minRestDaysAfterBlock: 2,
      avoidSingleShiftBlocks: true,
      weekendFairness: true,
    },
    overrides: {
      periodOverrides: [],
      manualRestrictions: [],
    },
    reviewStatus: "confirmed",
  };
}

export async function runFirebaseReadOnlyPlanSmokeTest(): Promise<void> {
  assert(
    SCHEDULING_FIREBASE_READ_ONLY_PLAN.allowedCollections.includes("schedulingV1_profiles"),
    "Read-only plan should allow schedulingV1_profiles only.",
  );

  assert(
    SCHEDULING_FIREBASE_READ_ONLY_PLAN.blockedCollections.includes("schedulingV1_employees"),
    "Read-only plan should block schedulingV1_employees.",
  );

  assert(!isSchedulingFirebaseReadOnlyImplementationAllowed(false), "Read-only implementation should require owner approval.");
  assert(isSchedulingFirebaseReadOnlyImplementationAllowed(true), "Owner approval should allow implementation planning.");

  const summary = getSchedulingFirebaseReadOnlyPlanSummary();
  assert(summary.includes("Blocked operations"), "Summary should include blocked operations.");

  assert(!canEnableFirebaseReadOnly(DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE), "Default approval should not enable read-only.");
  assert(!canEnableFirebaseWrites(DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE), "Default approval should not enable writes.");

  const readApproval = createFirebaseReadOnlyApproval("owner", "2026-07-07T00:00:00.000Z");
  assert(canEnableFirebaseReadOnly(readApproval), "Read-only approval should enable reads.");
  assert(!canEnableFirebaseWrites(readApproval), "Read-only approval should not enable writes.");

  const profile = sampleProfile();
  const adapter = createReadOnlyProfileAdapterFromDataSource(
    {
      async getProfileById(documentId: string): Promise<unknown | null> {
        return documentId === "001306" ? profile : null;
      },
      async listProfiles(): Promise<unknown[]> {
        return [profile];
      },
    },
    {
      enabled: true,
      readOnly: true,
      allowWrites: false,
    },
  );

  const found = await adapter.getProfile(createSchedulingProfileReadRequest("001306"));
  assert(found?.employeeId === "001306", "Read-only adapter shape should return valid profile.");

  const listed = await adapter.listProfiles(createSchedulingProfileListRequest());
  assert(listed.length === 1, "Read-only adapter shape should list valid profiles.");

  await expectError(
    () => adapter.saveProfile({
      collectionPath: "schedulingV1_profiles",
      documentId: "001306",
      profile,
      metadata: {
        writeMode: "manual_admin_edit",
        source: "manualEdit",
        preparedAt: "2026-07-07T00:00:00.000Z",
        validation: {
          isValid: true,
          errorCodes: [],
          warningCodes: [],
        },
      },
    }),
    ReadOnlySchedulingProfileStoreError,
    "Read-only adapter should block writes.",
  );

  const disabledAdapter = createReadOnlyProfileAdapterFromDataSource(
    {
      async getProfileById(): Promise<unknown | null> {
        return profile;
      },
      async listProfiles(): Promise<unknown[]> {
        return [profile];
      },
    },
  );

  await expectError(
    () => disabledAdapter.getProfile(createSchedulingProfileReadRequest("001306")),
    SchedulingProfileStoreDisabledError,
    "Default read-only adapter shape should remain disabled.",
  );
}
