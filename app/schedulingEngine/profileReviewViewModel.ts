import type {
  ProfileReviewItem,
  ProfileReviewResult,
} from "./profileReview";
import {
  validateSchedulingProfile,
  type ProfileValidationIssue,
} from "./profileValidation";

export type ProfileReviewFilter =
  | "all"
  | "needs_action"
  | "ready_to_confirm"
  | "confirmed"
  | "admin_auto_mapped"
  | "unassigned"
  | "warnings"
  | "errors";

export type ProfileReviewSort = "priority" | "employeeId" | "displayName" | "homeGroup" | "reviewStatus";

export interface ProfileReviewRowViewModel {
  employeeId: string;
  employeeIdNormalized?: string;
  displayName: string;

  homeGroup: string;
  reviewStatus: string;
  religionGroup: string;
  role: string;
  scheduleType: string;

  suggestedGroupsText: string;
  issueText: string;
  warningText: string;
  errorText: string;

  hasExistingProfile: boolean;
  canConfirm: boolean;
  needsAction: boolean;
  priority: number;
}

export interface ProfileReviewViewModel {
  rows: ProfileReviewRowViewModel[];
  filteredRows: ProfileReviewRowViewModel[];
  counts: {
    total: number;
    needsAction: number;
    readyToConfirm: number;
    confirmed: number;
    adminAutoMapped: number;
    unassigned: number;
    withWarnings: number;
    withErrors: number;
  };
  activeFilter: ProfileReviewFilter;
  sort: ProfileReviewSort;
  searchText: string;
}

function issueCodes(issues: ProfileValidationIssue[]): string[] {
  return issues.map((issue) => issue.code);
}

function formatCodes(codes: string[]): string {
  return codes.length > 0 ? codes.join(", ") : "-";
}

export function getProfileReviewItemPriority(item: ProfileReviewItem): number {
  const validation = validateSchedulingProfile(item.profile, item.employee);

  if (validation.errors.length > 0) {
    return 100;
  }

  if (item.homeGroup === "UNASSIGNED") {
    return 90;
  }

  if (item.reviewStatus === "needs_review") {
    return 80;
  }

  if (validation.warnings.length > 0) {
    return 70;
  }

  if (item.reviewStatus === "auto_mapped") {
    return 50;
  }

  if (item.reviewStatus === "confirmed") {
    return 10;
  }

  return 0;
}

export function canConfirmProfileReviewItem(item: ProfileReviewItem): boolean {
  const validation = validateSchedulingProfile(item.profile, item.employee);

  return validation.isValid && item.homeGroup !== "UNASSIGNED" && item.reviewStatus !== "confirmed";
}

export function profileReviewItemToRowViewModel(item: ProfileReviewItem): ProfileReviewRowViewModel {
  const validation = validateSchedulingProfile(item.profile, item.employee);
  const warningCodes = issueCodes(validation.warnings);
  const errorCodes = issueCodes(validation.errors);

  return {
    employeeId: item.employeeId,
    employeeIdNormalized: item.employeeIdNormalized,
    displayName: item.displayName ?? item.employee.displayName ?? item.employeeId,

    homeGroup: item.homeGroup,
    reviewStatus: item.reviewStatus,
    religionGroup: item.employee.religionGroup,
    role: item.profile.role,
    scheduleType: item.profile.scheduleType,

    suggestedGroupsText: item.canWorkGroupsSuggested.length > 0 ? item.canWorkGroupsSuggested.join(", ") : "-",
    issueText: item.issues.length > 0 ? item.issues.join(", ") : "-",
    warningText: formatCodes(warningCodes),
    errorText: formatCodes(errorCodes),

    hasExistingProfile: item.hasExistingProfile,
    canConfirm: canConfirmProfileReviewItem(item),
    needsAction: item.reviewStatus !== "confirmed" || item.homeGroup === "UNASSIGNED" || validation.warnings.length > 0 || validation.errors.length > 0,
    priority: getProfileReviewItemPriority(item),
  };
}

export function filterProfileReviewRows(
  rows: ProfileReviewRowViewModel[],
  filter: ProfileReviewFilter,
  searchText = "",
): ProfileReviewRowViewModel[] {
  const normalizedSearch = searchText.trim().toLowerCase();

  return rows.filter((row) => {
    if (normalizedSearch) {
      const searchable = [
        row.employeeId,
        row.employeeIdNormalized,
        row.displayName,
        row.homeGroup,
        row.reviewStatus,
        row.role,
        row.scheduleType,
        row.suggestedGroupsText,
        row.issueText,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      if (!searchable.includes(normalizedSearch)) {
        return false;
      }
    }

    switch (filter) {
      case "needs_action":
        return row.needsAction;
      case "ready_to_confirm":
        return row.canConfirm;
      case "confirmed":
        return row.reviewStatus === "confirmed";
      case "admin_auto_mapped":
        return row.homeGroup === "ADMIN" && row.reviewStatus === "auto_mapped";
      case "unassigned":
        return row.homeGroup === "UNASSIGNED";
      case "warnings":
        return row.warningText !== "-";
      case "errors":
        return row.errorText !== "-";
      case "all":
      default:
        return true;
    }
  });
}

export function sortProfileReviewRows(
  rows: ProfileReviewRowViewModel[],
  sort: ProfileReviewSort,
): ProfileReviewRowViewModel[] {
  const sorted = [...rows];

  sorted.sort((a, b) => {
    if (sort === "priority") {
      return b.priority - a.priority || a.employeeId.localeCompare(b.employeeId);
    }

    if (sort === "employeeId") {
      return a.employeeId.localeCompare(b.employeeId);
    }

    if (sort === "displayName") {
      return a.displayName.localeCompare(b.displayName);
    }

    if (sort === "homeGroup") {
      return a.homeGroup.localeCompare(b.homeGroup) || a.employeeId.localeCompare(b.employeeId);
    }

    return a.reviewStatus.localeCompare(b.reviewStatus) || a.employeeId.localeCompare(b.employeeId);
  });

  return sorted;
}

export function buildProfileReviewViewModel(
  result: ProfileReviewResult,
  filter: ProfileReviewFilter = "needs_action",
  sort: ProfileReviewSort = "priority",
  searchText = "",
): ProfileReviewViewModel {
  const rows = result.items.map(profileReviewItemToRowViewModel);
  const filteredRows = sortProfileReviewRows(filterProfileReviewRows(rows, filter, searchText), sort);

  return {
    rows,
    filteredRows,
    counts: {
      total: rows.length,
      needsAction: rows.filter((row) => row.needsAction).length,
      readyToConfirm: rows.filter((row) => row.canConfirm).length,
      confirmed: rows.filter((row) => row.reviewStatus === "confirmed").length,
      adminAutoMapped: rows.filter((row) => row.homeGroup === "ADMIN" && row.reviewStatus === "auto_mapped").length,
      unassigned: rows.filter((row) => row.homeGroup === "UNASSIGNED").length,
      withWarnings: rows.filter((row) => row.warningText !== "-").length,
      withErrors: rows.filter((row) => row.errorText !== "-").length,
    },
    activeFilter: filter,
    sort,
    searchText,
  };
}
