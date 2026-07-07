import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import type { EmployeeSchedulingProfile } from "./types";
import {
  buildProfileReviewDataLoaderResult,
  loadExistingProfilesReadOnly,
} from "./profileReviewDataLoader";
import {
  buildSchedulingProfileReviewScreenState,
  summarizeSchedulingProfileReviewScreenState,
} from "./profileReviewScreenState";
import {
  getBlockedReadOnlyIntegrationSteps,
  isReadOnlyIntegrationReadyForOwnerReview,
} from "./readOnlyIntegrationPlan";
import type {
  SchedulingProfileListRequest,
  SchedulingProfileReadRequest,
  SchedulingProfileStoreAdapter,
  SchedulingProfileWritePayload,
} from "./profileStoreContract";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Read-only integration orchestrator smoke test failed: ${message}`);
  }
}

function sampleRows(): StaffDirectoryRow[] {
  return [
    {
      Status: "Active",
      "Employee ID": "001306",
      "E mail Display Name": "Employee One",
      "Working Areas": "(CC);#(GC)",
      Religion: "Muslim",
      Position: "Respiratory Therapist",
      Department: "Respiratory",
      Section: "Critical Care",
    },
    {
      Status: "Active",
      "Employee ID": "009999",
      "E mail Display Name": "Admin User",
      "Working Areas": "(Admin Support)",
      Religion: "Non-Muslim",
      Position: "Admin Support",
      Department: "Respiratory Administration",
    },
  ];
}

function sampleProfile(employeeId: string): EmployeeSchedulingProfile {
  return {
    employeeId,
    employeeIdNormalized: employeeId.replace(/^0+/, ""),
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

function createAdapter(): SchedulingProfileStoreAdapter {
  return {
    async getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
      if (request.documentId === "001306") {
        return sampleProfile("001306");
      }

      return null;
    },

    async listProfiles(_request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
      return [sampleProfile("001306")];
    },

    async saveProfile(_payload: SchedulingProfileWritePayload): Promise<void> {
      throw new Error("Writes must not be called in read-only smoke test.");
    },

    async saveProfiles(_payloads: SchedulingProfileWritePayload[]): Promise<void> {
      throw new Error("Writes must not be called in read-only smoke test.");
    },
  };
}

export async function runReadOnlyIntegrationOrchestratorSmokeTest(): Promise<void> {
  const rows = sampleRows();
  const adapter = createAdapter();

  const read = await loadExistingProfilesReadOnly(rows, adapter);
  assert(read.loadedCount === 1, "Read-only loader should load one existing profile.");
  assert(read.profilesById["001306"]?.reviewStatus === "confirmed", "Loaded profile should be kept by raw employeeId.");

  const local = await buildProfileReviewDataLoaderResult({
    rows,
    mode: "local_only",
  });

  assert(local.loadedExistingProfileCount === 0, "Local mode should not load existing profiles.");
  assert(local.controllerState.viewModel.counts.total === 2, "Local mode should still build review state.");

  const readOnly = await buildProfileReviewDataLoaderResult({
    rows,
    adapter,
    mode: "read_only_adapter",
  });

  assert(readOnly.loadedExistingProfileCount === 1, "Read-only adapter mode should load existing profiles.");
  assert(readOnly.controllerState.existingProfiles["001306"]?.reviewStatus === "confirmed", "Controller state should include loaded profile.");

  const blockedScreenState = await buildSchedulingProfileReviewScreenState({
    rows,
    adapter,
    mode: "read_only_adapter",
    navigationGate: { role: "Owner" },
  });

  assert(blockedScreenState.status === "blocked", "Screen state should remain blocked while feature flag is false.");
  assert(summarizeSchedulingProfileReviewScreenState(blockedScreenState).includes("Blocked"), "Blocked screen summary should say Blocked.");

  assert(isReadOnlyIntegrationReadyForOwnerReview(), "Read-only integration should be ready for owner review.");
  assert(getBlockedReadOnlyIntegrationSteps().length >= 1, "Actual Firebase steps should remain blocked.");
}
