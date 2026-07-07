import type { EmployeeSchedulingProfile } from "./types";
import {
  createDisabledSchedulingProfileStoreAdapter,
  createInMemorySchedulingProfileStoreAdapter,
  ReadOnlySchedulingProfileStoreError,
  SchedulingProfileStoreDisabledError,
} from "./profileStoreAdapter";
import {
  createSchedulingProfileListRequest,
  createSchedulingProfileReadRequest,
  prepareSchedulingProfileWritePayload,
} from "./profileStoreContract";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling profile store smoke test failed: ${message}`);
  }
}

async function expectError<TError extends Error>(
  action: () => Promise<unknown>,
  ErrorType: new (...args: never[]) => TError,
  message: string,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    assert(error instanceof ErrorType, message);
    return;
  }

  throw new Error(`Scheduling profile store smoke test failed: ${message}`);
}

function createSampleProfile(employeeId: string): EmployeeSchedulingProfile {
  return {
    employeeId,
    employeeIdNormalized: employeeId.replace(/^0+/, ""),

    createdFrom: "staffDirectory",

    homeGroup: "UNASSIGNED",
    canWorkGroupsSuggested: ["CC_SHIFTS"],

    role: "Staff",
    scheduleType: "mixed",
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
      canBedside: false,
      canCrossCover: false,
      targetBedsideGroups: [],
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

    reviewStatus: "needs_review",
  };
}

export async function runProfileStoreAdapterSmokeTest(): Promise<void> {
  const disabledStore = createDisabledSchedulingProfileStoreAdapter();

  await expectError(
    () => disabledStore.getProfile(createSchedulingProfileReadRequest("001306")),
    SchedulingProfileStoreDisabledError,
    "Disabled store should block reads.",
  );

  await expectError(
    () => disabledStore.listProfiles(createSchedulingProfileListRequest()),
    SchedulingProfileStoreDisabledError,
    "Disabled store should block list operations.",
  );

  const profile = createSampleProfile("001306");
  const prepared = prepareSchedulingProfileWritePayload(
    profile,
    {
      source: "profileReview",
      nowIso: "2026-07-07T00:00:00.000Z",
      actorEmployeeId: "admin",
      actorEmail: "admin@example.com",
    },
    "create_initial",
  );

  await expectError(
    () => disabledStore.saveProfile(prepared.payload),
    SchedulingProfileStoreDisabledError,
    "Disabled store should block writes.",
  );

  const readOnlyStore = createInMemorySchedulingProfileStoreAdapter([profile], {
    enabled: true,
    readOnly: true,
    allowWrites: false,
  });

  const found = await readOnlyStore.getProfile(createSchedulingProfileReadRequest("001306"));
  assert(found?.employeeId === "001306", "Read-only in-memory store should allow reads when enabled.");

  await expectError(
    () => readOnlyStore.saveProfile(prepared.payload),
    ReadOnlySchedulingProfileStoreError,
    "Read-only store should block writes.",
  );

  const writableStore = createInMemorySchedulingProfileStoreAdapter([], {
    enabled: true,
    readOnly: false,
    allowWrites: true,
  });

  await writableStore.saveProfile(prepared.payload);

  const saved = await writableStore.getProfile(createSchedulingProfileReadRequest("001306"));
  assert(saved?.employeeId === "001306", "Writable in-memory store should save when explicitly enabled.");

  const listed = await writableStore.listProfiles(createSchedulingProfileListRequest({
    reviewStatus: "needs_review",
  }));
  assert(listed.length === 1, "Writable in-memory store should list saved profiles.");
}
