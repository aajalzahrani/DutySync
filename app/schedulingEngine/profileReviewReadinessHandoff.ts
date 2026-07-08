import type { ProfileReviewResult } from "./profileReview";

export const PROFILE_REVIEW_READINESS_ROUTE_NAME = "SchedulingEmployeeProfilesReadiness" as const;

export type ProfileReviewReadinessHandoffSource = "profile_review";
export type ProfileReviewReadinessHandoffMode = "readiness_summary";

export interface ProfileReviewReadinessHandoffParams {
  user?: unknown;
  profileReview: ProfileReviewResult;
  sourceLabel: string;
  handoffSource: ProfileReviewReadinessHandoffSource;
  handoffMode: ProfileReviewReadinessHandoffMode;
}

export interface ProfileReviewReadinessHandoffArgs {
  user?: unknown;
  profileReview: ProfileReviewResult | null | undefined;
  sourceLabel?: string | null;
}

export interface ProfileReviewReadinessNavigationAction {
  routeName: typeof PROFILE_REVIEW_READINESS_ROUTE_NAME;
  params: ProfileReviewReadinessHandoffParams | null;
  disabledReason: string | null;
}

function getProfileReviewItemCount(profileReview: ProfileReviewResult | null | undefined): number {
  return Array.isArray(profileReview?.items) ? profileReview.items.length : 0;
}

function normalizeSourceLabel(sourceLabel: string | null | undefined): string {
  const trimmed = typeof sourceLabel === "string" ? sourceLabel.trim() : "";
  return trimmed.length > 0 ? trimmed : "Profile Review handoff";
}

export function getProfileReviewReadinessHandoffDisabledReason(
  profileReview: ProfileReviewResult | null | undefined,
): string | null {
  if (!profileReview) {
    return "Profile Review result is not available yet.";
  }

  if (getProfileReviewItemCount(profileReview) === 0) {
    return "Profile Review result has no employee profiles to summarize.";
  }

  return null;
}

export function canOpenProfileReviewReadinessSummary(
  profileReview: ProfileReviewResult | null | undefined,
): boolean {
  return getProfileReviewReadinessHandoffDisabledReason(profileReview) === null;
}

export function buildProfileReviewReadinessHandoffParams(
  args: ProfileReviewReadinessHandoffArgs,
): ProfileReviewReadinessHandoffParams {
  const disabledReason = getProfileReviewReadinessHandoffDisabledReason(args.profileReview);

  if (disabledReason) {
    throw new Error(`Cannot build Profile Review readiness handoff: ${disabledReason}`);
  }

  return {
    user: args.user,
    profileReview: args.profileReview as ProfileReviewResult,
    sourceLabel: normalizeSourceLabel(args.sourceLabel),
    handoffSource: "profile_review",
    handoffMode: "readiness_summary",
  };
}

export function buildProfileReviewReadinessNavigationAction(
  args: ProfileReviewReadinessHandoffArgs,
): ProfileReviewReadinessNavigationAction {
  const disabledReason = getProfileReviewReadinessHandoffDisabledReason(args.profileReview);

  if (disabledReason) {
    return {
      routeName: PROFILE_REVIEW_READINESS_ROUTE_NAME,
      params: null,
      disabledReason,
    };
  }

  return {
    routeName: PROFILE_REVIEW_READINESS_ROUTE_NAME,
    params: buildProfileReviewReadinessHandoffParams(args),
    disabledReason: null,
  };
}
