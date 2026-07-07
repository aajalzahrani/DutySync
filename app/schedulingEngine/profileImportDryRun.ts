import {
  buildSchedulingProfileReview,
  type ExistingProfilesByEmployeeId,
  type ProfileReviewResult,
} from "./profileReview";
import {
  buildProfileReviewExportPackage,
  type ProfileReviewExportPackage,
} from "./profileReviewExport";
import {
  prepareSchedulingProfileWritePayloads,
  getValidSchedulingProfilePayloads,
  getInvalidSchedulingProfilePayloads,
  type SchedulingProfilePayloadResult,
  type SchedulingProfileStoreContext,
  type SchedulingProfileWriteMode,
  type SchedulingProfileWritePayload,
} from "./profileStoreContract";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
} from "./types";

export interface SchedulingProfileImportDryRunInput {
  rows: StaffDirectoryRow[];
  existingProfiles?: ExistingProfilesByEmployeeId;
  employeesById?: Record<string, EmployeeMasterSnapshot | undefined>;
  context: SchedulingProfileStoreContext;
  writeMode?: SchedulingProfileWriteMode;
}

export interface SchedulingProfileImportDryRunSummary {
  totalRows: number;
  totalReviewItems: number;
  validPayloads: number;
  invalidPayloads: number;
  needsReview: number;
  confirmed: number;
  autoMapped: number;
  unassignedHomeGroup: number;
  unknownReligion: number;
  safeToWrite: boolean;
}

export interface SchedulingProfileImportDryRunResult {
  review: ProfileReviewResult;
  exportPackage: ProfileReviewExportPackage;
  payloadResults: SchedulingProfilePayloadResult[];
  validPayloads: SchedulingProfileWritePayload[];
  invalidPayloads: SchedulingProfilePayloadResult[];
  profiles: EmployeeSchedulingProfile[];
  summary: SchedulingProfileImportDryRunSummary;
}

export function buildSchedulingProfileImportDryRun(
  input: SchedulingProfileImportDryRunInput,
): SchedulingProfileImportDryRunResult {
  const existingProfiles = input.existingProfiles ?? {};
  const employeesById = input.employeesById ?? {};
  const writeMode = input.writeMode ?? "create_initial";

  const review = buildSchedulingProfileReview(input.rows, existingProfiles);
  const profiles = review.items.map((item) => item.profile);
  const payloadResults = prepareSchedulingProfileWritePayloads(
    profiles,
    input.context,
    writeMode,
    employeesById,
  );
  const validPayloads = getValidSchedulingProfilePayloads(payloadResults);
  const invalidPayloads = getInvalidSchedulingProfilePayloads(payloadResults);
  const exportPackage = buildProfileReviewExportPackage(review, input.context.nowIso);

  const summary: SchedulingProfileImportDryRunSummary = {
    totalRows: input.rows.length,
    totalReviewItems: review.items.length,
    validPayloads: validPayloads.length,
    invalidPayloads: invalidPayloads.length,
    needsReview: review.summary.needsReview,
    confirmed: review.summary.confirmed,
    autoMapped: review.summary.autoMapped,
    unassignedHomeGroup: review.summary.unassignedHomeGroup,
    unknownReligion: review.summary.unknownReligion,
    safeToWrite: invalidPayloads.length === 0,
  };

  return {
    review,
    exportPackage,
    payloadResults,
    validPayloads,
    invalidPayloads,
    profiles,
    summary,
  };
}

export function getDryRunProfilesNeedingReview(result: SchedulingProfileImportDryRunResult): EmployeeSchedulingProfile[] {
  return result.review.items
    .filter((item) => item.reviewStatus === "needs_review" || item.homeGroup === "UNASSIGNED")
    .map((item) => item.profile);
}

export function getDryRunProfilesReadyForPayload(result: SchedulingProfileImportDryRunResult): EmployeeSchedulingProfile[] {
  const validIds = new Set(result.validPayloads.map((payload) => payload.documentId));

  return result.profiles.filter((profile) => validIds.has(profile.employeeId));
}

export function getDryRunBlockingReasons(result: SchedulingProfileImportDryRunResult): string[] {
  const reasons: string[] = [];

  if (result.invalidPayloads.length > 0) {
    reasons.push(`${result.invalidPayloads.length} invalid payload(s).`);
  }

  if (result.summary.unassignedHomeGroup > 0) {
    reasons.push(`${result.summary.unassignedHomeGroup} profile(s) have UNASSIGNED homeGroup.`);
  }

  if (result.summary.unknownReligion > 0) {
    reasons.push(`${result.summary.unknownReligion} employee(s) have Unknown religion.`);
  }

  return reasons;
}
