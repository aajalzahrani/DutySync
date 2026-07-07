import type {
  ProfileReviewItem,
  ProfileReviewResult,
  ProfileReviewSummary,
} from "./profileReview";
import {
  validateSchedulingProfile,
  type ProfileValidationIssue,
  type ProfileValidationResult,
} from "./profileValidation";

export interface ProfileReviewExportRow {
  employeeId: string;
  employeeIdNormalized?: string;
  displayName?: string;
  homeGroup: string;
  reviewStatus: string;
  religionGroup: string;
  role: string;
  scheduleType: string;
  suggestedGroups: string;
  issues: string;
  validationErrors: string;
  validationWarnings: string;
  hasExistingProfile: string;
}

export interface ProfileReviewDiagnostics {
  summary: ProfileReviewSummary;
  generatedAt: string;
  totalValidationErrors: number;
  totalValidationWarnings: number;
  rowsWithErrors: number;
  rowsWithWarnings: number;
  rowsReadyToConfirm: number;
  rowsNeedingAction: number;
  issueCounts: Record<string, number>;
  validationErrorCounts: Record<string, number>;
  validationWarningCounts: Record<string, number>;
}

export interface ProfileReviewExportPackage {
  generatedAt: string;
  diagnostics: ProfileReviewDiagnostics;
  rows: ProfileReviewExportRow[];
  csv: string;
  json: string;
}

function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const escaped = text.replace(/"/g, '""');

  if (escaped.includes(",") || escaped.includes('"') || escaped.includes("\n") || escaped.includes("\r")) {
    return `"${escaped}"`;
  }

  return escaped;
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((acc, value) => {
    acc[value] = (acc[value] ?? 0) + 1;
    return acc;
  }, {});
}

function validationCodes(issues: ProfileValidationIssue[]): string[] {
  return issues.map((issue) => issue.code);
}

export function profileReviewItemToExportRow(item: ProfileReviewItem): ProfileReviewExportRow {
  const validation = validateSchedulingProfile(item.profile, item.employee);

  return {
    employeeId: item.employeeId,
    employeeIdNormalized: item.employeeIdNormalized,
    displayName: item.displayName,
    homeGroup: item.homeGroup,
    reviewStatus: item.reviewStatus,
    religionGroup: item.employee.religionGroup,
    role: item.profile.role,
    scheduleType: item.profile.scheduleType,
    suggestedGroups: item.canWorkGroupsSuggested.join(";"),
    issues: item.issues.join(";"),
    validationErrors: validation.errors.map((issue) => issue.code).join(";"),
    validationWarnings: validation.warnings.map((issue) => issue.code).join(";"),
    hasExistingProfile: item.hasExistingProfile ? "yes" : "no",
  };
}

export function profileReviewRowsToCsv(rows: ProfileReviewExportRow[]): string {
  const headers: (keyof ProfileReviewExportRow)[] = [
    "employeeId",
    "employeeIdNormalized",
    "displayName",
    "homeGroup",
    "reviewStatus",
    "religionGroup",
    "role",
    "scheduleType",
    "suggestedGroups",
    "issues",
    "validationErrors",
    "validationWarnings",
    "hasExistingProfile",
  ];

  const lines = [
    headers.join(","),
    ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(",")),
  ];

  return lines.join("\r\n");
}

export function buildProfileReviewDiagnostics(
  result: ProfileReviewResult,
  generatedAt: string,
): ProfileReviewDiagnostics {
  const validations: ProfileValidationResult[] = result.items.map((item) =>
    validateSchedulingProfile(item.profile, item.employee),
  );

  const allIssues = result.items.flatMap((item) => item.issues);
  const allValidationErrors = validations.flatMap((validation) => validationCodes(validation.errors));
  const allValidationWarnings = validations.flatMap((validation) => validationCodes(validation.warnings));

  return {
    summary: result.summary,
    generatedAt,
    totalValidationErrors: allValidationErrors.length,
    totalValidationWarnings: allValidationWarnings.length,
    rowsWithErrors: validations.filter((validation) => validation.errors.length > 0).length,
    rowsWithWarnings: validations.filter((validation) => validation.warnings.length > 0).length,
    rowsReadyToConfirm: result.items.filter((item) =>
      item.reviewStatus !== "confirmed" &&
      item.homeGroup !== "UNASSIGNED" &&
      validateSchedulingProfile(item.profile, item.employee).isValid
    ).length,
    rowsNeedingAction: result.items.filter((item) =>
      item.reviewStatus !== "confirmed" || item.homeGroup === "UNASSIGNED"
    ).length,
    issueCounts: countBy(allIssues),
    validationErrorCounts: countBy(allValidationErrors),
    validationWarningCounts: countBy(allValidationWarnings),
  };
}

export function buildProfileReviewExportPackage(
  result: ProfileReviewResult,
  generatedAt: string,
): ProfileReviewExportPackage {
  const rows = result.items.map(profileReviewItemToExportRow);
  const diagnostics = buildProfileReviewDiagnostics(result, generatedAt);
  const csv = profileReviewRowsToCsv(rows);
  const json = JSON.stringify({
    generatedAt,
    diagnostics,
    rows,
  }, null, 2);

  return {
    generatedAt,
    diagnostics,
    rows,
    csv,
    json,
  };
}

export function getProfileReviewRowsWithValidationErrors(result: ProfileReviewResult): ProfileReviewItem[] {
  return result.items.filter((item) => !validateSchedulingProfile(item.profile, item.employee).isValid);
}

export function getProfileReviewRowsWithWarnings(result: ProfileReviewResult): ProfileReviewItem[] {
  return result.items.filter((item) => validateSchedulingProfile(item.profile, item.employee).warnings.length > 0);
}

export function getProfileReviewRowsReadyToConfirm(result: ProfileReviewResult): ProfileReviewItem[] {
  return result.items.filter((item) => {
    const validation = validateSchedulingProfile(item.profile, item.employee);
    return validation.isValid && item.homeGroup !== "UNASSIGNED" && item.reviewStatus !== "confirmed";
  });
}
