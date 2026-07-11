import {
  DEFAULT_SHIFT_PATTERN,
} from "./defaults";
import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
  EmployeeRole,
  ReligionGroup,
  ScheduleHomeGroup,
  ScheduleType,
} from "./types";

export interface StaffDirectoryRow {
  Status?: string | null;
  "HHC Employee ID"?: string | number | null;
  "Employee ID"?: string | number | null;
  Gender?: string | null;
  Mobile?: string | number | null;
  Email?: string | null;
  "E mail Display Name"?: string | null;
  "Respiratory Hiring Date"?: string | Date | null;
  Position?: string | null;
  "Job Category/ Leadership Position"?: string | null;
  Department?: string | null;
  Section?: string | null;
  "Line Manager"?: string | null;
  "2nd Level Line Manager"?: string | null;
  "Working Areas"?: string | null;
  Religion?: string | null;
  "Last Working Date"?: string | Date | null;
  "Item Type"?: string | null;
  Path?: string | null;
  [key: string]: unknown;
}

export interface InitialProfileResult {
  employee: EmployeeMasterSnapshot;
  profile: EmployeeSchedulingProfile;
  warnings: string[];
}

export function toOptionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }

  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

export function normalizeEmployeeIdForSearch(employeeId: unknown): string {
  const raw = (toOptionalString(employeeId) ?? "").replace(/\s+/g, "");
  if (!raw) return "";
  if (/^\d+$/.test(raw)) return raw.replace(/^0+(?=\d)/, "") || "0";
  return raw.toUpperCase();
}

export function mapReligionGroup(value: unknown): ReligionGroup {
  const raw = (toOptionalString(value) ?? "").toLowerCase();

  if (!raw) {
    return "Unknown";
  }

  if (raw === "muslim" || raw === "islam" || raw === "islamic") {
    return "Muslim";
  }

  if (raw === "non-muslim" || raw === "non muslim" || raw === "nonmuslim") {
    return "Non-Muslim";
  }

  return "Unknown";
}

export function mapStatus(value: unknown): EmployeeMasterSnapshot["status"] {
  const raw = (toOptionalString(value) ?? "").toLowerCase();

  if (raw === "active") {
    return "active";
  }

  if (raw === "inactive" || raw === "terminated" || raw === "resigned") {
    return "inactive";
  }

  return "unknown";
}

export function parseWorkingAreas(value: unknown): string[] {
  const raw = toOptionalString(value);
  if (!raw) {
    return [];
  }

  return raw
    .replace(/\);#\(/g, "|")
    .replace(/^\(/, "")
    .replace(/\)$/, "")
    .split("|")
    .map((item) => item.replace(/[()]/g, "").trim())
    .filter(Boolean);
}

export function normalizeWorkingAreaLabel(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*\(\s*/g, " ")
    .replace(/\s*\)\s*/g, " ")
    .trim()
    .toLowerCase();
}

export function mapWorkingAreaToSuggestedGroup(area: string): ScheduleHomeGroup | null {
  const normalized = normalizeWorkingAreaLabel(area);

  if (normalized === "cc") {
    return "CC_SHIFTS";
  }

  if (normalized === "gc") {
    return "GC_SHIFTS";
  }

  if (normalized.includes("cc super") || normalized.includes("cc head") || normalized.includes("cc chair")) {
    return "CC_SUPERVISORS";
  }

  if (normalized.includes("gc super") || normalized.includes("gc head") || normalized.includes("gc chair")) {
    return "GC_SUPERVISORS";
  }

  if (normalized.includes("rcl") || normalized.includes("ambulatory") || normalized.includes("er head")) {
    return "AMBULATORY";
  }

  if (normalized.includes("education") || normalized.includes("quality")) {
    return "RESPIRATORY_EDUCATION";
  }

  if (normalized === "rta" || normalized.includes("assistant")) {
    return "RESPIRATORY_ASSISTANT";
  }

  if (normalized.includes("admin") || normalized.includes("operation")) {
    return "ADMIN";
  }

  return null;
}

export function mapWorkingAreasToSuggestedGroups(workingAreas: string[]): ScheduleHomeGroup[] {
  const groups = workingAreas
    .map(mapWorkingAreaToSuggestedGroup)
    .filter((group): group is ScheduleHomeGroup => Boolean(group));

  return Array.from(new Set(groups));
}

export function isAdminLikeStaffMember(row: StaffDirectoryRow): boolean {
  const strongFields = [
    row["Working Areas"],
    row.Position,
    row["Job Category/ Leadership Position"],
  ]
    .map((value) => (toOptionalString(value) ?? "").toLowerCase())
    .join(" ");

  return (
    strongFields.includes("admin support") ||
    strongFields.includes("rca management") ||
    strongFields.includes("operation")
  );
}

export function suggestRole(row: StaffDirectoryRow, suggestedGroups: ScheduleHomeGroup[]): EmployeeRole {
  const combined = [
    row.Position,
    row["Job Category/ Leadership Position"],
    row["Working Areas"],
  ]
    .map((value) => (toOptionalString(value) ?? "").toLowerCase())
    .join(" ");

  if (isAdminLikeStaffMember(row)) {
    return combined.includes("support") ? "AdminSupport" : "Admin";
  }

  if (combined.includes("super")) {
    return "Supervisor";
  }

  if (combined.includes("head") || combined.includes("chair")) {
    return "SectionHead";
  }

  if (suggestedGroups.includes("RESPIRATORY_EDUCATION")) {
    if (combined.includes("quality")) {
      return "Quality";
    }

    return "Educator";
  }

  if (suggestedGroups.includes("RESPIRATORY_ASSISTANT")) {
    return "Assistant";
  }

  if (suggestedGroups.includes("AMBULATORY")) {
    return "Ambulatory";
  }

  if (suggestedGroups.includes("CC_SHIFTS") || suggestedGroups.includes("GC_SHIFTS")) {
    return "Staff";
  }

  return "Unknown";
}

export function suggestScheduleType(homeGroup: EmployeeSchedulingProfile["homeGroup"], role: EmployeeRole): ScheduleType {
  if (homeGroup === "ADMIN" || role === "Admin" || role === "AdminSupport" || role === "Operation") {
    return "9H";
  }

  if (homeGroup === "CC_SUPERVISORS" || homeGroup === "GC_SUPERVISORS") {
    return "mixed";
  }

  if (homeGroup === "AMBULATORY" || homeGroup === "RESPIRATORY_EDUCATION") {
    return "9H";
  }

  if (homeGroup === "RESPIRATORY_ASSISTANT") {
    return "mixed";
  }

  if (homeGroup === "CC_SHIFTS" || homeGroup === "GC_SHIFTS") {
    return "12H";
  }

  return "mixed";
}

export function mapStaffDirectoryRowToEmployeeMaster(row: StaffDirectoryRow): EmployeeMasterSnapshot {
  const employeeId = toOptionalString(row["Employee ID"]) ?? "";
  const lastWorkingDate = toOptionalString(row["Last Working Date"]);

  return {
    employeeId,
    employeeIdNormalized: normalizeEmployeeIdForSearch(employeeId),


    displayName: toOptionalString(row["E mail Display Name"]),
    email: toOptionalString(row.Email),
    mobile: toOptionalString(row.Mobile),

    gender: toOptionalString(row.Gender),
    religionGroup: mapReligionGroup(row.Religion),

    status: mapStatus(row.Status),

    department: toOptionalString(row.Department),
    section: toOptionalString(row.Section),
    position: toOptionalString(row.Position),
    leadershipPosition: toOptionalString(row["Job Category/ Leadership Position"]),

    workingAreasRaw: toOptionalString(row["Working Areas"]),
    canWorkGroupsSuggested: mapWorkingAreasToSuggestedGroups(parseWorkingAreas(row["Working Areas"])),

    lineManagerName: toOptionalString(row["Line Manager"]),
    secondLevelManagerName: toOptionalString(row["2nd Level Line Manager"]),

    respiratoryHiringDate: toOptionalString(row["Respiratory Hiring Date"]),
    lastWorkingDate: lastWorkingDate ?? null,
    validFrom: toOptionalString(row["Respiratory Hiring Date"]),
    validTo: lastWorkingDate ?? null,

    source: "staffDirectory",
  };
}

export function createInitialSchedulingProfileFromStaffDirectory(
  row: StaffDirectoryRow,
  existingProfile?: EmployeeSchedulingProfile | null,
): InitialProfileResult {
  const employee = mapStaffDirectoryRowToEmployeeMaster(row);
  const warnings: string[] = [];

  if (existingProfile) {
    return {
      employee,
      profile: existingProfile,
      warnings,
    };
  }

  if (!employee.employeeId) {
    warnings.push("missing_employee_id");
  }

  if (employee.religionGroup === "Unknown") {
    warnings.push("unknown_religion");
  }

  const workingAreas = parseWorkingAreas(row["Working Areas"]);
  const canWorkGroupsSuggested = mapWorkingAreasToSuggestedGroups(workingAreas);
  const adminLike = isAdminLikeStaffMember(row);

  let homeGroup: EmployeeSchedulingProfile["homeGroup"] = "UNASSIGNED";
  let reviewStatus: EmployeeSchedulingProfile["reviewStatus"] = "needs_review";

  if (adminLike) {
    homeGroup = "ADMIN";
    reviewStatus = "auto_mapped";
  } else {
    warnings.push("home_group_requires_review");
  }

  if (canWorkGroupsSuggested.length === 0 && !adminLike) {
    warnings.push("no_suggested_work_groups");
  }

  const role = suggestRole(row, canWorkGroupsSuggested);
  const scheduleType = suggestScheduleType(homeGroup, role);

  const canBedside = homeGroup !== "ADMIN" && homeGroup !== "UNASSIGNED";
  const canCrossCover = canBedside;
  const internalRequirementFirst = false;

  const profile: EmployeeSchedulingProfile = {
    employeeId: employee.employeeId,
    employeeIdNormalized: employee.employeeIdNormalized,

    createdFrom: "staffDirectory",

    homeGroup,
    homeScheduleArea: adminLike ? "None" : "Needs Review",
    schedulingCategory: "Needs Review",
    crossCoverageEligible: "Needs Review",
    firstWorkingDateOverride: null,
    periodParticipation: {
      status: "Automatic",
      reason: null,
      startDate: null,
      endDate: null,
      note: null,
    },
    canWorkGroupsSuggested,

    role,
    scheduleType,
    defaultShift: null,
    religionGroup: employee.religionGroup,
    religion: employee.religionGroup,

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
      internalRequirementFirst,
      canDeployRemainingToBedside: internalRequirementFirst,
      canBedside,
      canCrossCover,
      targetBedsideGroups: canBedside ? canWorkGroupsSuggested.filter(
        (group) => group === "CC_SHIFTS" || group === "GC_SHIFTS",
      ) : [],
      crossCoverPriority: adminLike ? 999 : 1,
    },

    shiftPattern: {
      useGroupDefault: true,
      preferredConsecutiveShifts: [...DEFAULT_SHIFT_PATTERN.preferredConsecutiveShifts],
      maxConsecutiveShifts: DEFAULT_SHIFT_PATTERN.maxConsecutiveShifts,
      minRestDaysAfterBlock: DEFAULT_SHIFT_PATTERN.minRestDaysAfterBlock,
      avoidSingleShiftBlocks: DEFAULT_SHIFT_PATTERN.avoidSingleShiftBlocks,
      weekendFairness: DEFAULT_SHIFT_PATTERN.weekendFairness,
    },

    overrides: {
      periodOverrides: [],
      manualRestrictions: [],
    },

    reviewStatus,
  };

  return {
    employee,
    profile,
    warnings,
  };
}



