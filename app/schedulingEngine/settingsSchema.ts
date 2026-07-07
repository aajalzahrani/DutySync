import {
  DEFAULT_SHIFT_PATTERN,
  RCA_DEFAULT_ORGANIZATION_PROFILE,
  SCHEDULING_HOME_GROUPS,
} from "./defaults";
import type {
  OrganizationProfile,
  ScheduleHomeGroup,
  ShiftName,
} from "./types";

export type SchedulingSettingsGroupType =
  | "bedside"
  | "supervisor"
  | "ambulatory"
  | "education"
  | "assistant"
  | "admin";

export interface SchedulingGroupSettings {
  homeGroup: ScheduleHomeGroup;
  displayName: string;
  groupType: SchedulingSettingsGroupType;

  defaultShiftNames: ShiftName[];

  targetHoursPerPeriod: number | null;
  targetShiftsPerPeriod: number | null;

  minStaffPerShift: number | null;
  maxStaffPerShift: number | null;

  allowCrossCoverIn: boolean;
  allowCrossCoverOut: boolean;

  defaultShiftPattern: typeof DEFAULT_SHIFT_PATTERN;

  isActive: boolean;
}

export interface SchedulingSettingsBundle {
  organization: OrganizationProfile;
  groups: SchedulingGroupSettings[];
  version: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface SchedulingSettingsValidationIssue {
  code:
    | "missing_group"
    | "duplicate_group"
    | "invalid_target_hours"
    | "invalid_target_shifts"
    | "invalid_min_staff"
    | "invalid_max_staff"
    | "min_staff_above_max_staff"
    | "invalid_shift_pattern"
    | "invalid_week_count"
    | "invalid_shift_length";
  message: string;
}

export interface SchedulingSettingsValidationResult {
  isValid: boolean;
  issues: SchedulingSettingsValidationIssue[];
}

export interface GroupDefaultInput {
  homeGroup: ScheduleHomeGroup;
  displayName: string;
  groupType: SchedulingSettingsGroupType;
  defaultShiftNames: ShiftName[];
  targetHoursPerPeriod?: number | null;
  targetShiftsPerPeriod?: number | null;
  minStaffPerShift?: number | null;
  maxStaffPerShift?: number | null;
  allowCrossCoverIn?: boolean;
  allowCrossCoverOut?: boolean;
}

const DEFAULT_12H_TARGET_HOURS = 276;
const DEFAULT_ADMIN_TARGET_HOURS_PER_PERIOD = 270;

function defaultTargetHoursForGroup(group: ScheduleHomeGroup): number | null {
  if (group === "ADMIN" || group === "AMBULATORY" || group === "RESPIRATORY_EDUCATION") {
    return DEFAULT_ADMIN_TARGET_HOURS_PER_PERIOD;
  }

  if (group === "RESPIRATORY_ASSISTANT") {
    return null;
  }

  return DEFAULT_12H_TARGET_HOURS;
}

function defaultShiftNamesForGroup(group: ScheduleHomeGroup): ShiftName[] {
  if (group === "ADMIN" || group === "AMBULATORY" || group === "RESPIRATORY_EDUCATION") {
    return ["Admin"];
  }

  if (group === "RESPIRATORY_ASSISTANT") {
    return ["Day", "Admin"];
  }

  return ["Day", "Night"];
}

function defaultGroupType(group: ScheduleHomeGroup): SchedulingSettingsGroupType {
  if (group === "ADMIN") {
    return "admin";
  }

  if (group === "CC_SUPERVISORS" || group === "GC_SUPERVISORS") {
    return "supervisor";
  }

  if (group === "AMBULATORY") {
    return "ambulatory";
  }

  if (group === "RESPIRATORY_EDUCATION") {
    return "education";
  }

  if (group === "RESPIRATORY_ASSISTANT") {
    return "assistant";
  }

  return "bedside";
}

function defaultDisplayName(group: ScheduleHomeGroup): string {
  switch (group) {
    case "CC_SHIFTS":
      return "Critical Care Shifts";
    case "GC_SHIFTS":
      return "General Care Shifts";
    case "CC_SUPERVISORS":
      return "Critical Care Supervisors";
    case "GC_SUPERVISORS":
      return "General Care Supervisors";
    case "AMBULATORY":
      return "Ambulatory";
    case "RESPIRATORY_EDUCATION":
      return "Respiratory Education";
    case "RESPIRATORY_ASSISTANT":
      return "Respiratory Assistant";
    case "ADMIN":
      return "Admin";
    default:
      return group;
  }
}

export function createScheduleGroupDefault(input: GroupDefaultInput): SchedulingGroupSettings {
  return {
    homeGroup: input.homeGroup,
    displayName: input.displayName,
    groupType: input.groupType,

    defaultShiftNames: input.defaultShiftNames,

    targetHoursPerPeriod: input.targetHoursPerPeriod ?? defaultTargetHoursForGroup(input.homeGroup),
    targetShiftsPerPeriod: input.targetShiftsPerPeriod ?? null,

    minStaffPerShift: input.minStaffPerShift ?? null,
    maxStaffPerShift: input.maxStaffPerShift ?? null,

    allowCrossCoverIn: input.allowCrossCoverIn ?? input.groupType === "bedside",
    allowCrossCoverOut: input.allowCrossCoverOut ?? input.groupType !== "admin",

    defaultShiftPattern: {
      ...DEFAULT_SHIFT_PATTERN,
      preferredConsecutiveShifts: [...DEFAULT_SHIFT_PATTERN.preferredConsecutiveShifts],
    },

    isActive: true,
  };
}

export function createDefaultScheduleGroups(): SchedulingGroupSettings[] {
  return SCHEDULING_HOME_GROUPS.map((homeGroup) =>
    createScheduleGroupDefault({
      homeGroup,
      displayName: defaultDisplayName(homeGroup),
      groupType: defaultGroupType(homeGroup),
      defaultShiftNames: defaultShiftNamesForGroup(homeGroup),
    }),
  );
}

export function createDefaultSchedulingSettingsBundle(
  updatedAt: string | null = null,
  updatedBy: string | null = null,
): SchedulingSettingsBundle {
  return {
    organization: RCA_DEFAULT_ORGANIZATION_PROFILE,
    groups: createDefaultScheduleGroups(),
    version: "scheduling-settings-v1",
    updatedAt,
    updatedBy,
  };
}

function pushIssue(
  issues: SchedulingSettingsValidationIssue[],
  code: SchedulingSettingsValidationIssue["code"],
  message: string,
): void {
  issues.push({
    code,
    message,
  });
}

function validateOrganizationShape(
  bundle: SchedulingSettingsBundle,
  issues: SchedulingSettingsValidationIssue[],
): void {
  const organization = bundle.organization as unknown as {
    scheduleWeeks?: number;
    schedulePeriod?: { weeks?: number };
    shiftLengths?: {
      Day?: number;
      Night?: number;
      Admin?: number;
      shift12?: number;
      shift9?: number;
      shift6?: number;
    };
  };

  const weeks = organization.scheduleWeeks ?? organization.schedulePeriod?.weeks ?? 6;
  if (weeks < 1) {
    pushIssue(issues, "invalid_week_count", "Schedule week count must be at least 1.");
  }

  const shift12 = organization.shiftLengths?.shift12 ?? organization.shiftLengths?.Day ?? 12;
  const shift9 = organization.shiftLengths?.shift9 ?? organization.shiftLengths?.Admin ?? 9;
  const shift6 = organization.shiftLengths?.shift6 ?? 6;

  if (shift12 <= 0 || shift9 <= 0 || shift6 <= 0) {
    pushIssue(issues, "invalid_shift_length", "Shift lengths must be positive numbers.");
  }
}

export function validateSchedulingSettingsBundle(
  bundle: SchedulingSettingsBundle,
): SchedulingSettingsValidationResult {
  const issues: SchedulingSettingsValidationIssue[] = [];

  validateOrganizationShape(bundle, issues);

  const groups = bundle.groups.map((group) => group.homeGroup);
  const uniqueGroups = new Set(groups);

  SCHEDULING_HOME_GROUPS.forEach((homeGroup) => {
    if (!uniqueGroups.has(homeGroup)) {
      pushIssue(issues, "missing_group", `Missing settings for group ${homeGroup}.`);
    }
  });

  if (uniqueGroups.size !== groups.length) {
    pushIssue(issues, "duplicate_group", "Duplicate schedule group settings found.");
  }

  bundle.groups.forEach((group) => {
    if (group.targetHoursPerPeriod !== null && group.targetHoursPerPeriod < 0) {
      pushIssue(issues, "invalid_target_hours", `${group.homeGroup} targetHoursPerPeriod must be zero or greater.`);
    }

    if (group.targetShiftsPerPeriod !== null && group.targetShiftsPerPeriod < 0) {
      pushIssue(issues, "invalid_target_shifts", `${group.homeGroup} targetShiftsPerPeriod must be zero or greater.`);
    }

    if (group.minStaffPerShift !== null && group.minStaffPerShift < 0) {
      pushIssue(issues, "invalid_min_staff", `${group.homeGroup} minStaffPerShift must be zero or greater.`);
    }

    if (group.maxStaffPerShift !== null && group.maxStaffPerShift < 0) {
      pushIssue(issues, "invalid_max_staff", `${group.homeGroup} maxStaffPerShift must be zero or greater.`);
    }

    if (
      group.minStaffPerShift !== null &&
      group.maxStaffPerShift !== null &&
      group.minStaffPerShift > group.maxStaffPerShift
    ) {
      pushIssue(issues, "min_staff_above_max_staff", `${group.homeGroup} minStaffPerShift cannot be greater than maxStaffPerShift.`);
    }

    if (group.defaultShiftPattern.maxConsecutiveShifts < 1 || group.defaultShiftPattern.minRestDaysAfterBlock < 0) {
      pushIssue(issues, "invalid_shift_pattern", `${group.homeGroup} has invalid shift pattern settings.`);
    }
  });

  return {
    isValid: issues.length === 0,
    issues,
  };
}

export function getScheduleGroupSettings(
  bundle: SchedulingSettingsBundle,
  homeGroup: ScheduleHomeGroup,
): SchedulingGroupSettings | undefined {
  return bundle.groups.find((item) => item.homeGroup === homeGroup);
}

export function patchScheduleGroupSettings(
  bundle: SchedulingSettingsBundle,
  homeGroup: ScheduleHomeGroup,
  patch: Partial<Omit<SchedulingGroupSettings, "homeGroup">>,
  updatedAt: string,
  updatedBy: string | null = null,
): SchedulingSettingsBundle {
  return {
    ...bundle,
    groups: bundle.groups.map((item) =>
      item.homeGroup === homeGroup
        ? {
            ...item,
            ...patch,
            homeGroup: item.homeGroup,
          }
        : item,
    ),
    updatedAt,
    updatedBy,
  };
}

