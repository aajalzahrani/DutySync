import { SCHEDULING_COLLECTIONS } from "./defaults";
import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
} from "./types";
import {
  validateSchedulingProfile,
  type ProfileValidationResult,
} from "./profileValidation";

export type SchedulingProfileDocumentId = string;

export type SchedulingProfileWriteMode =
  | "create_initial"
  | "update_review"
  | "confirm_profile"
  | "manual_admin_edit";

export interface SchedulingProfileStoreContext {
  actorEmployeeId?: string | null;
  actorEmail?: string | null;
  source: "staffDirectoryMapper" | "profileReview" | "adminReview" | "manualEdit" | "migration";
  nowIso: string;
}

export interface SchedulingProfilePayloadMetadata {
  writeMode: SchedulingProfileWriteMode;
  source: SchedulingProfileStoreContext["source"];
  actorEmployeeId?: string | null;
  actorEmail?: string | null;
  preparedAt: string;
  validation: {
    isValid: boolean;
    errorCodes: string[];
    warningCodes: string[];
  };
}

export interface SchedulingProfileWritePayload {
  collectionPath: typeof SCHEDULING_COLLECTIONS.profiles;
  documentId: SchedulingProfileDocumentId;
  profile: EmployeeSchedulingProfile;
  metadata: SchedulingProfilePayloadMetadata;
}

export interface SchedulingProfileReadRequest {
  collectionPath: typeof SCHEDULING_COLLECTIONS.profiles;
  documentId: SchedulingProfileDocumentId;
}

export interface SchedulingProfileListRequest {
  collectionPath: typeof SCHEDULING_COLLECTIONS.profiles;
  employeeIds?: string[];
  reviewStatus?: EmployeeSchedulingProfile["reviewStatus"];
  homeGroup?: EmployeeSchedulingProfile["homeGroup"];
  limit?: number;
}

export interface SchedulingProfileStoreAdapter {
  getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null>;
  listProfiles(request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]>;
  saveProfile(payload: SchedulingProfileWritePayload): Promise<void>;
  saveProfiles(payloads: SchedulingProfileWritePayload[]): Promise<void>;
}

export interface SchedulingProfilePayloadResult {
  payload: SchedulingProfileWritePayload;
  validation: ProfileValidationResult;
}

export function getSchedulingProfileDocumentId(profileOrEmployeeId: EmployeeSchedulingProfile | string): SchedulingProfileDocumentId {
  const employeeId = typeof profileOrEmployeeId === "string" ? profileOrEmployeeId : profileOrEmployeeId.employeeId;
  return employeeId.trim();
}

export function createSchedulingProfileReadRequest(employeeId: string): SchedulingProfileReadRequest {
  return {
    collectionPath: SCHEDULING_COLLECTIONS.profiles,
    documentId: getSchedulingProfileDocumentId(employeeId),
  };
}

export function createSchedulingProfileListRequest(
  filters: Omit<SchedulingProfileListRequest, "collectionPath"> = {},
): SchedulingProfileListRequest {
  return {
    collectionPath: SCHEDULING_COLLECTIONS.profiles,
    ...filters,
  };
}

export function prepareSchedulingProfileWritePayload(
  profile: EmployeeSchedulingProfile,
  context: SchedulingProfileStoreContext,
  writeMode: SchedulingProfileWriteMode,
  employee?: EmployeeMasterSnapshot | null,
): SchedulingProfilePayloadResult {
  const validation = validateSchedulingProfile(profile, employee);
  const documentId = getSchedulingProfileDocumentId(profile);

  const payload: SchedulingProfileWritePayload = {
    collectionPath: SCHEDULING_COLLECTIONS.profiles,
    documentId,
    profile,
    metadata: {
      writeMode,
      source: context.source,
      actorEmployeeId: context.actorEmployeeId ?? null,
      actorEmail: context.actorEmail ?? null,
      preparedAt: context.nowIso,
      validation: {
        isValid: validation.isValid,
        errorCodes: validation.errors.map((item) => item.code),
        warningCodes: validation.warnings.map((item) => item.code),
      },
    },
  };

  return {
    payload,
    validation,
  };
}

export function prepareSchedulingProfileWritePayloads(
  profiles: EmployeeSchedulingProfile[],
  context: SchedulingProfileStoreContext,
  writeMode: SchedulingProfileWriteMode,
  employeesById: Record<string, EmployeeMasterSnapshot | undefined> = {},
): SchedulingProfilePayloadResult[] {
  return profiles.map((profile) =>
    prepareSchedulingProfileWritePayload(
      profile,
      context,
      writeMode,
      employeesById[profile.employeeId],
    ),
  );
}

export function getValidSchedulingProfilePayloads(results: SchedulingProfilePayloadResult[]): SchedulingProfileWritePayload[] {
  return results
    .filter((result) => result.validation.isValid)
    .map((result) => result.payload);
}

export function getInvalidSchedulingProfilePayloads(results: SchedulingProfilePayloadResult[]): SchedulingProfilePayloadResult[] {
  return results.filter((result) => !result.validation.isValid);
}

export async function dryRunSaveSchedulingProfiles(
  profiles: EmployeeSchedulingProfile[],
  context: SchedulingProfileStoreContext,
  writeMode: SchedulingProfileWriteMode,
  employeesById: Record<string, EmployeeMasterSnapshot | undefined> = {},
): Promise<{
  payloads: SchedulingProfileWritePayload[];
  invalid: SchedulingProfilePayloadResult[];
}> {
  const results = prepareSchedulingProfileWritePayloads(profiles, context, writeMode, employeesById);

  return {
    payloads: getValidSchedulingProfilePayloads(results),
    invalid: getInvalidSchedulingProfilePayloads(results),
  };
}
