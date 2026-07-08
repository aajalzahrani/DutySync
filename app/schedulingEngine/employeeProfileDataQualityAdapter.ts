import { buildEmployeeProfileDataQualityPreview } from "./employeeProfileDataQualityPreview";
import {
  buildEmployeeProfileDataQualitySummary,
  type EmployeeProfileDataQualitySummary,
} from "./employeeProfileDataQuality";
import { buildSchedulingProfileReview, type ProfileReviewResult } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";

export type EmployeeProfileDataQualitySourceKind =
  | "profile_review_result"
  | "staff_directory_rows"
  | "sample_fallback";

export interface EmployeeProfileDataQualityReadOnlySnapshotInput {
  review?: ProfileReviewResult | null;
  rows?: readonly StaffDirectoryRow[] | null;
  sourceLabel?: string;
}

export interface EmployeeProfileDataQualityReadOnlySnapshot {
  review: ProfileReviewResult;
  summary: EmployeeProfileDataQualitySummary;
  sampleRows: readonly StaffDirectoryRow[];
  sampleLabel: string;
  isSampleData: boolean;
  sourceKind: EmployeeProfileDataQualitySourceKind;
  sourceLabel: string;
  modeLabel: string;
  loadedProfileCount: number;
  warnings: readonly string[];
}

function hasReviewData(review: ProfileReviewResult | null | undefined): review is ProfileReviewResult {
  return Boolean(review && Array.isArray(review.items) && review.items.length > 0);
}

function hasRows(rows: readonly StaffDirectoryRow[] | null | undefined): rows is readonly StaffDirectoryRow[] {
  return Boolean(rows && rows.length > 0);
}

function countExistingProfiles(review: ProfileReviewResult): number {
  return review.items.filter((item) => item.hasExistingProfile).length;
}

export function buildEmployeeProfileDataQualityReadOnlySnapshot(
  input: EmployeeProfileDataQualityReadOnlySnapshotInput = {},
): EmployeeProfileDataQualityReadOnlySnapshot {
  if (hasReviewData(input.review)) {
    return {
      review: input.review,
      summary: buildEmployeeProfileDataQualitySummary(input.review),
      sampleRows: [],
      sampleLabel: input.sourceLabel ?? "Current Profile Review",
      isSampleData: false,
      sourceKind: "profile_review_result",
      sourceLabel: input.sourceLabel ?? "Current Profile Review",
      modeLabel: "read-only profile review",
      loadedProfileCount: countExistingProfiles(input.review),
      warnings: [],
    };
  }

  if (hasRows(input.rows)) {
    const review = buildSchedulingProfileReview([...input.rows]);

    return {
      review,
      summary: buildEmployeeProfileDataQualitySummary(review),
      sampleRows: input.rows,
      sampleLabel: input.sourceLabel ?? "Staff Directory rows",
      isSampleData: false,
      sourceKind: "staff_directory_rows",
      sourceLabel: input.sourceLabel ?? "Staff Directory rows",
      modeLabel: "read-only local rows",
      loadedProfileCount: countExistingProfiles(review),
      warnings: [
        "Existing scheduling profiles were not loaded. This snapshot is based on Staff Directory rows only.",
      ],
    };
  }

  const fallback = buildEmployeeProfileDataQualityPreview();

  return {
    ...fallback,
    isSampleData: true,
    sourceKind: "sample_fallback",
    sourceLabel: fallback.sampleLabel,
    modeLabel: "read-only fallback",
    loadedProfileCount: countExistingProfiles(fallback.review),
    warnings: [
      "No live Profile Review source is attached to this screen yet. Showing the owner preview sample.",
    ],
  };
}
