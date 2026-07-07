import type { CoverageTargetDraftCell } from "./coverageTargetDraftModel";

export type CoverageTargetPresetId =
  | "weekday_balanced"
  | "weekend_light"
  | "day_heavy"
  | "night_heavy"
  | "admin_only";

export interface CoverageTargetPresetShiftValue {
  shiftName: CoverageTargetDraftCell["shiftName"];
  requiredStaff: number;
  optionalStaff: number;
}

export interface CoverageTargetPreset {
  id: CoverageTargetPresetId;
  label: string;
  description: string;
  localOnly: true;
  firebasePersistenceEnabled: false;
  assignmentCreationEnabled: false;
  values: readonly CoverageTargetPresetShiftValue[];
}

export const COVERAGE_TARGET_PRESETS: readonly CoverageTargetPreset[] = [
  {
    id: "weekday_balanced",
    label: "Weekday balanced",
    description: "Balanced Day/Night/Admin local target draft.",
    localOnly: true,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
    values: [
      { shiftName: "Day", requiredStaff: 2, optionalStaff: 1 },
      { shiftName: "Night", requiredStaff: 2, optionalStaff: 1 },
      { shiftName: "Admin", requiredStaff: 1, optionalStaff: 0 },
    ],
  },
  {
    id: "weekend_light",
    label: "Weekend light",
    description: "Lower local targets for weekend-style previewing.",
    localOnly: true,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
    values: [
      { shiftName: "Day", requiredStaff: 1, optionalStaff: 1 },
      { shiftName: "Night", requiredStaff: 1, optionalStaff: 1 },
      { shiftName: "Admin", requiredStaff: 0, optionalStaff: 0 },
    ],
  },
  {
    id: "day_heavy",
    label: "Day heavy",
    description: "Higher local Day coverage target preview.",
    localOnly: true,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
    values: [
      { shiftName: "Day", requiredStaff: 3, optionalStaff: 1 },
      { shiftName: "Night", requiredStaff: 1, optionalStaff: 1 },
      { shiftName: "Admin", requiredStaff: 1, optionalStaff: 0 },
    ],
  },
  {
    id: "night_heavy",
    label: "Night heavy",
    description: "Higher local Night coverage target preview.",
    localOnly: true,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
    values: [
      { shiftName: "Day", requiredStaff: 1, optionalStaff: 1 },
      { shiftName: "Night", requiredStaff: 3, optionalStaff: 1 },
      { shiftName: "Admin", requiredStaff: 1, optionalStaff: 0 },
    ],
  },
  {
    id: "admin_only",
    label: "Admin only",
    description: "Local Admin-only target preview.",
    localOnly: true,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
    values: [
      { shiftName: "Day", requiredStaff: 0, optionalStaff: 0 },
      { shiftName: "Night", requiredStaff: 0, optionalStaff: 0 },
      { shiftName: "Admin", requiredStaff: 1, optionalStaff: 1 },
    ],
  },
] as const;

export function getCoverageTargetPreset(id: CoverageTargetPresetId): CoverageTargetPreset {
  const preset = COVERAGE_TARGET_PRESETS.find((item) => item.id === id);

  if (!preset) {
    throw new Error(`Unknown coverage target preset: ${id}`);
  }

  return preset;
}

export function listCoverageTargetPresetSummaries(): readonly string[] {
  return COVERAGE_TARGET_PRESETS.map(
    (preset) => `${preset.label}: ${preset.description}`,
  );
}
