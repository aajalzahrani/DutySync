import {
  createDefaultScheduleGroups,
  createDefaultSchedulingSettingsBundle,
  getScheduleGroupSettings,
  patchScheduleGroupSettings,
  validateSchedulingSettingsBundle,
} from "./settingsSchema";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling settings smoke test failed: ${message}`);
  }
}

export function runSchedulingSettingsSmokeTest(): void {
  const groups = createDefaultScheduleGroups();
  assert(groups.length === 8, "Default settings should include all scheduling home groups.");

  const bundle = createDefaultSchedulingSettingsBundle("2026-07-07T00:00:00.000Z", "admin");
  const validation = validateSchedulingSettingsBundle(bundle);

  assert(validation.isValid, "Default scheduling settings should be valid.");

  const cc = getScheduleGroupSettings(bundle, "CC_SHIFTS");
  assert(cc?.groupType === "bedside", "CC_SHIFTS should default to bedside group type.");
  assert(cc?.defaultShiftNames.includes("Day"), "CC_SHIFTS should include Day shift.");
  assert(cc?.defaultShiftNames.includes("Night"), "CC_SHIFTS should include Night shift.");

  const admin = getScheduleGroupSettings(bundle, "ADMIN");
  assert(admin?.groupType === "admin", "ADMIN should default to admin group type.");
  assert(admin?.defaultShiftNames.length === 1 && admin.defaultShiftNames[0] === "Admin", "ADMIN should only default to Admin shift.");

  const patched = patchScheduleGroupSettings(
    bundle,
    "CC_SHIFTS",
    {
      minStaffPerShift: 3,
      maxStaffPerShift: 2,
    },
    "2026-07-08T00:00:00.000Z",
    "admin2",
  );

  const patchedValidation = validateSchedulingSettingsBundle(patched);
  assert(!patchedValidation.isValid, "Invalid min/max staff should fail validation.");
  assert(
    patchedValidation.issues.some((issue) => issue.code === "min_staff_above_max_staff"),
    "Validation should detect min staff above max staff.",
  );

  const fixed = patchScheduleGroupSettings(
    patched,
    "CC_SHIFTS",
    {
      maxStaffPerShift: 4,
    },
    "2026-07-09T00:00:00.000Z",
    "admin3",
  );

  assert(validateSchedulingSettingsBundle(fixed).isValid, "Fixed settings should become valid.");
}
