import type { EmployeeSchedulingProfile } from "./types";
import {
  createInitialSchedulingProfileFromStaffDirectory,
  isAdminLikeStaffMember,
  mapReligionGroup,
  mapWorkingAreasToSuggestedGroups,
  normalizeEmployeeIdForSearch,
  parseWorkingAreas,
  type StaffDirectoryRow,
} from "./staffDirectoryMapper";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling mapper smoke test failed: ${message}`);
  }
}

export function runStaffDirectoryMapperSmokeTest(): void {
  assert(normalizeEmployeeIdForSearch("001306") === "1306", "Employee ID normalization should remove leading zeros only for search.");
  assert(normalizeEmployeeIdForSearch("000000") === "0", "All-zero numeric comparison IDs should normalize to one zero without changing the official ID.");

  assert(mapReligionGroup("Muslim") === "Muslim", "Muslim religion should map to Muslim.");
  assert(mapReligionGroup("Non-Muslim") === "Non-Muslim", "Non-Muslim religion should map to Non-Muslim.");
  assert(mapReligionGroup("") === "Unknown", "Empty religion should map to Unknown.");

  const areas = parseWorkingAreas("(CC);#(GC);#(Education)");
  assert(areas.length === 3, "Working Areas parser should split SharePoint multi-choice values.");
  assert(areas.includes("CC"), "Working Areas parser should include CC.");
  assert(areas.includes("GC"), "Working Areas parser should include GC.");
  assert(areas.includes("Education"), "Working Areas parser should include Education.");

  const suggestedGroups = mapWorkingAreasToSuggestedGroups(areas);
  assert(suggestedGroups.includes("CC_SHIFTS"), "CC should suggest CC_SHIFTS.");
  assert(suggestedGroups.includes("GC_SHIFTS"), "GC should suggest GC_SHIFTS.");
  assert(suggestedGroups.includes("RESPIRATORY_EDUCATION"), "Education should suggest RESPIRATORY_EDUCATION.");

  const staffRow: StaffDirectoryRow = {
    Status: "Active",
    "Employee ID": "001306",
    Gender: "Male",
    Email: "employee@example.com",
    "E mail Display Name": "Employee One",
    "Working Areas": "(CC);#(GC)",
    Religion: "Muslim",
    Department: "Respiratory Critical Care Department",
    Section: "Adult Respiratory Critical Care Section",
    Position: "Respiratory Therapist",
    "Line Manager": "Manager One",
  };

  const result = createInitialSchedulingProfileFromStaffDirectory(staffRow);

  assert(result.employee.employeeId === "001306", "Employee ID must preserve leading zeros.");
  assert(result.employee.employeeIdNormalized === "1306", "Normalized ID should be separate.");
  assert(result.employee.religionGroup === "Muslim", "Religion should map from Staff Directory.");
  assert(result.profile.homeGroup === "UNASSIGNED", "Non-admin homeGroup must not be inferred from Department.");
  assert(result.profile.reviewStatus === "needs_review", "Non-admin initial profile should need review.");
  assert(result.profile.canWorkGroupsSuggested.includes("CC_SHIFTS"), "Suggested groups should include CC_SHIFTS.");
  assert(result.profile.canWorkGroupsSuggested.includes("GC_SHIFTS"), "Suggested groups should include GC_SHIFTS.");
  assert(result.warnings.includes("home_group_requires_review"), "Missing homeGroup should produce review warning.");

  const adminRow: StaffDirectoryRow = {
    Status: "Active",
    "Employee ID": "009999",
    "E mail Display Name": "Admin User",
    "Working Areas": "(Admin Support)",
    Religion: "Non-Muslim",
    Position: "Admin Support",
    Department: "Respiratory Care Administration",
  };

  assert(isAdminLikeStaffMember(adminRow), "Admin-like staff member should be detected.");

  const adminResult = createInitialSchedulingProfileFromStaffDirectory(adminRow);
  assert(adminResult.profile.homeGroup === "ADMIN", "Admin-like staff can be auto-mapped to ADMIN.");
  assert(adminResult.profile.reviewStatus === "auto_mapped", "Admin-like staff should be auto_mapped.");

  const existingProfile: EmployeeSchedulingProfile = {
    ...result.profile,
    homeGroup: "CC_SHIFTS",
    reviewStatus: "confirmed",
  };

  const existingResult = createInitialSchedulingProfileFromStaffDirectory(staffRow, existingProfile);
  assert(existingResult.profile.homeGroup === "CC_SHIFTS", "Existing confirmed profile should not be overwritten.");
  assert(existingResult.profile.reviewStatus === "confirmed", "Existing confirmed profile status should be preserved.");
}
