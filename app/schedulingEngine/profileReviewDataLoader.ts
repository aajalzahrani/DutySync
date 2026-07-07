import {
  buildProfileReviewControllerState,
  type ProfileReviewControllerState,
} from "./profileReviewController";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import type { EmployeeSchedulingProfile } from "./types";
import type { SchedulingProfileStoreAdapter } from "./profileStoreContract";
import { createSchedulingProfileReadRequest } from "./profileStoreContract";

export type SchedulingProfileReviewDataMode =
  | "local_only"
  | "read_only_adapter"
  | "read_only_adapter_disabled";

export interface ProfileReviewDataLoaderInput {
  rows: StaffDirectoryRow[];
  adapter?: SchedulingProfileStoreAdapter | null;
  mode?: SchedulingProfileReviewDataMode;
}

export interface ProfileReviewDataLoaderResult {
  mode: SchedulingProfileReviewDataMode;
  controllerState: ProfileReviewControllerState;
  loadedExistingProfileCount: number;
  skippedProfileCount: number;
  errors: string[];
}

function getRawEmployeeId(row: StaffDirectoryRow): string {
  const value = row["Employee ID"];
  return value === null || value === undefined ? "" : String(value).trim();
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export async function loadExistingProfilesReadOnly(
  rows: StaffDirectoryRow[],
  adapter: SchedulingProfileStoreAdapter,
): Promise<{
  profilesById: Record<string, EmployeeSchedulingProfile | undefined>;
  loadedCount: number;
  skippedCount: number;
  errors: string[];
}> {
  const profilesById: Record<string, EmployeeSchedulingProfile | undefined> = {};
  const errors: string[] = [];
  let loadedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    const employeeId = getRawEmployeeId(row);

    if (!employeeId) {
      skippedCount += 1;
      continue;
    }

    try {
      const profile = await adapter.getProfile(createSchedulingProfileReadRequest(employeeId));

      if (profile) {
        profilesById[employeeId] = profile;
        loadedCount += 1;
      }
    } catch (error) {
      skippedCount += 1;
      errors.push(`${employeeId}: ${getErrorMessage(error)}`);
    }
  }

  return {
    profilesById,
    loadedCount,
    skippedCount,
    errors,
  };
}

export async function buildProfileReviewDataLoaderResult(
  input: ProfileReviewDataLoaderInput,
): Promise<ProfileReviewDataLoaderResult> {
  const mode = input.mode ?? (input.adapter ? "read_only_adapter" : "local_only");

  if (!input.adapter || mode === "local_only" || mode === "read_only_adapter_disabled") {
    return {
      mode,
      controllerState: buildProfileReviewControllerState(input.rows),
      loadedExistingProfileCount: 0,
      skippedProfileCount: 0,
      errors: [],
    };
  }

  const readResult = await loadExistingProfilesReadOnly(input.rows, input.adapter);

  return {
    mode,
    controllerState: buildProfileReviewControllerState(input.rows, readResult.profilesById),
    loadedExistingProfileCount: readResult.loadedCount,
    skippedProfileCount: readResult.skippedCount,
    errors: readResult.errors,
  };
}
