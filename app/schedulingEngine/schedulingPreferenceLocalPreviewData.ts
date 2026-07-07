import { createDefaultEmployeeSchedulingPreferences } from "./schedulingPreferenceDefaults";
import type { EmployeeSchedulingPreferences } from "./schedulingPreferences";

export function buildLocalSchedulingPreferencePreviewData(): EmployeeSchedulingPreferences[] {
  const chargeCare = createDefaultEmployeeSchedulingPreferences({
    employeeId: "000101",
    employeeIdNormalized: "101",
    religionGroup: "Muslim",
    source: "owner_input",
    reviewStatus: "needs_review",
  });

  chargeCare.shiftPreferences = [
    { shiftName: "Day", strength: "preferred", reason: "Primary coverage preference." },
    { shiftName: "Night", strength: "avoid", reason: "Needs review before assignment." },
    { shiftName: "Admin", strength: "neutral" },
    { shiftName: "Mixed", strength: "neutral" },
  ];
  chargeCare.dayPreferences = [
    {
      dayOfWeek: "Friday",
      strength: "avoid",
      timeBlock: "full_day",
      reason: "Local preview example only.",
    },
  ];
  chargeCare.workloadPreference = {
    ...chargeCare.workloadPreference,
    targetHoursPerPeriod: 276,
    maxConsecutiveShifts: 4,
    minRestDaysAfterBlock: 2,
  };

  const admin = createDefaultEmployeeSchedulingPreferences({
    employeeId: "000202",
    employeeIdNormalized: "202",
    religionGroup: "Non-Muslim",
    source: "owner_input",
    reviewStatus: "reviewed",
  });

  admin.shiftPreferences = [
    { shiftName: "Day", strength: "neutral" },
    { shiftName: "Night", strength: "avoid" },
    { shiftName: "Admin", strength: "preferred" },
    { shiftName: "Mixed", strength: "neutral" },
  ];
  admin.workloadPreference = {
    ...admin.workloadPreference,
    targetHoursPerPeriod: 270,
    maxConsecutiveShifts: 5,
    minRestDaysAfterBlock: 1,
  };
  admin.weekendPreference = {
    ...admin.weekendPreference,
    maxWeekendsPerPeriod: 1,
  };

  const unknown = createDefaultEmployeeSchedulingPreferences({
    employeeId: "000303",
    employeeIdNormalized: "303",
    religionGroup: "Unknown",
    source: "staff_directory",
    reviewStatus: "needs_review",
  });

  unknown.shiftPreferences = [
    { shiftName: "Day", strength: "neutral" },
    { shiftName: "Night", strength: "neutral" },
    { shiftName: "Admin", strength: "neutral" },
    { shiftName: "Mixed", strength: "preferred" },
  ];

  return [chargeCare, admin, unknown];
}
