import type { ProfileReviewResult } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildEmployeeProfileDataQualityReadOnlySnapshot,
  type EmployeeProfileDataQualityReadOnlySnapshot,
} from "./employeeProfileDataQualityAdapter";

export interface EmployeeProfileDataQualityRouteSourceParams {
  profileReview?: ProfileReviewResult | null;
  review?: ProfileReviewResult | null;
  staffDirectoryRows?: readonly StaffDirectoryRow[] | null;
  rows?: readonly StaffDirectoryRow[] | null;
  sourceLabel?: string | null;
}

export type EmployeeProfileDataQualityRouteSourceKind =
  | "route_profile_review"
  | "route_staff_directory_rows"
  | "route_sample_fallback";

export interface EmployeeProfileDataQualityRouteSnapshot extends EmployeeProfileDataQualityReadOnlySnapshot {
  routeSourceKind: EmployeeProfileDataQualityRouteSourceKind;
  routeSourceLabel: string;
}

function getRouteSourceLabel(params: EmployeeProfileDataQualityRouteSourceParams | null | undefined): string | undefined {
  const label = params?.sourceLabel;

  if (typeof label !== "string") {
    return undefined;
  }

  const trimmed = label.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function getReviewFromRoute(
  params: EmployeeProfileDataQualityRouteSourceParams | null | undefined,
): ProfileReviewResult | null {
  return params?.profileReview ?? params?.review ?? null;
}

function getRowsFromRoute(
  params: EmployeeProfileDataQualityRouteSourceParams | null | undefined,
): readonly StaffDirectoryRow[] | null {
  return params?.staffDirectoryRows ?? params?.rows ?? null;
}

export function buildEmployeeProfileDataQualitySnapshotFromRouteParams(
  params: EmployeeProfileDataQualityRouteSourceParams | null | undefined,
): EmployeeProfileDataQualityRouteSnapshot {
  const sourceLabel = getRouteSourceLabel(params);
  const review = getReviewFromRoute(params);
  const rows = getRowsFromRoute(params);

  const snapshot = buildEmployeeProfileDataQualityReadOnlySnapshot({
    review,
    rows,
    sourceLabel,
  });

  if (snapshot.sourceKind === "profile_review_result") {
    return {
      ...snapshot,
      routeSourceKind: "route_profile_review",
      routeSourceLabel: snapshot.sourceLabel,
    };
  }

  if (snapshot.sourceKind === "staff_directory_rows") {
    return {
      ...snapshot,
      routeSourceKind: "route_staff_directory_rows",
      routeSourceLabel: snapshot.sourceLabel,
    };
  }

  return {
    ...snapshot,
    routeSourceKind: "route_sample_fallback",
    routeSourceLabel: snapshot.sourceLabel,
  };
}
