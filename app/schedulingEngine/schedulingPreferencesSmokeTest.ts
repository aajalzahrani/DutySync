import { createDefaultEmployeeSchedulingPreferences } from "./schedulingPreferenceDefaults";
import {
  assertValidEmployeeSchedulingPreferences,
  validateEmployeeSchedulingPreferences,
} from "./schedulingPreferenceValidation";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling preferences smoke test failed: ${message}`);
  }
}

export function runSchedulingPreferencesSmokeTest(): void {
  const defaultPreferences = createDefaultEmployeeSchedulingPreferences({
    employeeId: "000123",
    employeeIdNormalized: "123",
    religionGroup: "Muslim",
  });

  assert(defaultPreferences.employeeId === "000123", "Employee ID should preserve leading zeros.");
  assert(defaultPreferences.ramadanPreference.religionGroup === "Muslim", "Religion group should be preserved.");
  assert(defaultPreferences.ramadanPreference.requiresRamadanReview, "Muslim profiles should require Ramadan review.");
  assert(defaultPreferences.shiftPreferences.length === 4, "Default shift preference shell should include four shift names.");

  const validResult = validateEmployeeSchedulingPreferences(defaultPreferences);
  assert(validResult.valid, "Default preferences should validate.");
  assertValidEmployeeSchedulingPreferences(defaultPreferences);

  const invalidPreferences = {
    ...defaultPreferences,
    employeeId: "",
    workloadPreference: {
      ...defaultPreferences.workloadPreference,
      minShiftsPerPeriod: 5,
      maxShiftsPerPeriod: 2,
    },
  };

  const invalidResult = validateEmployeeSchedulingPreferences(invalidPreferences);
  assert(!invalidResult.valid, "Invalid preferences should fail validation.");
  assert(
    invalidResult.issues.some((issue) => issue.field === "employeeId"),
    "Invalid result should include employeeId issue.",
  );
}
