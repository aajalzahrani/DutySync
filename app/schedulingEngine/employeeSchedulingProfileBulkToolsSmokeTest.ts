import {
  assertNoUndefinedSchedulingData,
  sanitizeSchedulingFirestoreData,
} from "../schedulingFirestoreSerialization";
import {
  autoFillMissingSchedulingProfile,
  markSchedulingProfileReady,
  mergeStaffDirectorySchedulingProfile,
  schedulingProfileDisplayReligion,
  schedulingProfileReligionGroup,
  setSchedulingProfileHomeGroup,
  setSchedulingProfileCategory,
  setSchedulingProfileCrossCoverage,
  setSchedulingProfileReligion,
  clearSchedulingProfileReligionOverride,
  summarizeSchedulingProfiles,
  suggestSchedulingProfileFromDirectory,
  setSchedulingProfilePeriodParticipation,
  withNormalizedSchedulingProfileReligion,
} from "./employeeSchedulingProfileBulkTools";
import type { EmployeeSchedulingProfile } from "./types";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Employee scheduling profile bulk tools smoke test failed: ${message}`);
  }
}

function baseProfile(): EmployeeSchedulingProfile {
  return {
    employeeId: "007838",
    employeeIdNormalized: "7838",
    homeGroup: "UNASSIGNED",
    homeScheduleArea: "Needs Review",
    schedulingCategory: "Needs Review",
    crossCoverageEligible: "Needs Review",
    firstWorkingDateOverride: null,
    canWorkGroupsSuggested: ["CC_SHIFTS"],
    role: "Staff",
    scheduleType: "mixed",
    defaultShift: null,
    religionGroup: "Unknown",
    religion: "Unknown",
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
      internalRequirementFirst: false,
      canDeployRemainingToBedside: false,
      canBedside: false,
      canCrossCover: false,
      targetBedsideGroups: [],
      crossCoverPriority: 1,
    },
    shiftPattern: {
      useGroupDefault: true,
      preferredConsecutiveShifts: [3, 4],
      maxConsecutiveShifts: 4,
      minRestDaysAfterBlock: 2,
      avoidSingleShiftBlocks: true,
      weekendFairness: true,
    },
    overrides: {
      periodOverrides: [],
      manualRestrictions: [],
    },
    reviewStatus: "needs_review",
    createdFrom: "staffDirectory",
  };
}

export function runEmployeeSchedulingProfileBulkToolsSmokeTest(): void {
  const row = {
    Status: "Active",
    "Employee ID": "007838",
    "E mail Display Name": "Owner User",
    "Working Areas": "(CC);#(GC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
  };

  const existing: EmployeeSchedulingProfile = {
    ...baseProfile(),
    homeGroup: "GC_SHIFTS",
    homeScheduleArea: "GC",
    schedulingCategory: "12-Hour Shift Staff",
    crossCoverageEligible: "No",
    firstWorkingDateOverride: "2026-07-01",
    periodParticipation: { status: "Excluded", reason: "Training", startDate: "2026-07-10", endDate: "2026-07-12", note: null },
    religion: "Non-Muslim",
    reviewStatus: "confirmed",
  };

  const merged = mergeStaffDirectorySchedulingProfile(row, existing);
  assert(merged.employeeId === "007838", "Employee ID must remain a string with leading zeros.");
  assert(merged.employeeIdNormalized === "7838", "Normalized ID remains separate from employeeId.");
  assert(merged.homeGroup === "GC_SHIFTS", "Existing confirmed homeGroup must not be overwritten by Staff Directory sync.");
  assert(merged.reviewStatus === "confirmed", "Existing confirmed reviewStatus must not be overwritten.");
  assert(merged.homeScheduleArea === "GC" && merged.schedulingCategory === "12-Hour Shift Staff" && merged.crossCoverageEligible === "No" && merged.firstWorkingDateOverride === "2026-07-01", "Staff Directory sync must preserve app-managed scheduling decisions.");
  assert(merged.periodParticipation?.status === "Excluded" && merged.periodParticipation.reason === "Training", "Staff Directory sync must preserve period participation decisions.");
  assert(merged.religionGroup === "Non-Muslim", "Existing explicit religionGroup must remain effective as a backward-compatible override.");
  assert(merged.sourceReligionGroup === "Muslim", "Staff Directory religion must remain visible as the source value.");
  assert(merged.religionOverride?.value === "Non-Muslim", "A legacy conflicting profile value must be preserved as an explicit override.");
  assert(merged.religion === "Non-Muslim", "Compatibility religion field should mirror religionGroup.");
  assert(schedulingProfileDisplayReligion(merged) === "Non-Muslim", "List view model must display canonical religionGroup.");
  assert(merged.canWorkGroupsSuggested.includes("CC_SHIFTS"), "Staff Directory suggestions should refresh.");

  const autoFilled = autoFillMissingSchedulingProfile(baseProfile());
  assert(autoFilled.homeGroup === "CC_SHIFTS", "Auto-fill should use first suggested Home Group when missing.");
  assert(autoFilled.scheduleType === "12H", "Auto-fill should update scheduleType from Home Group.");
  assert(autoFilled.reviewStatus === "needs_review", "Auto-fill should not silently mark profile ready.");

  const withReligion = setSchedulingProfileReligion({ ...baseProfile(), sourceReligionGroup: 'Unknown' }, "Muslim", 'Owner correction', 'owner-1');
  assert(withReligion.religionGroup === "Muslim", "Bulk religion should set canonical religionGroup.");
  assert(withReligion.religion === "Muslim", "Bulk religion should set selected religion.");
  assert(withReligion.sourceReligionGroup === 'Unknown' && withReligion.religionOverride?.reason === 'Owner correction', 'Religion override must preserve the source value and audit reason.');
  const clearedReligion = clearSchedulingProfileReligionOverride(withReligion);
  assert(clearedReligion.religionGroup === 'Unknown' && !clearedReligion.religionOverride, 'Removing the override must return to the Staff Directory source value.');

  const withHomeGroup = setSchedulingProfileHomeGroup(baseProfile(), "GC_SHIFTS");
  assert(withHomeGroup.homeGroup === "GC_SHIFTS", "Bulk Home Group should set selected group.");
  assert(withHomeGroup.scheduleType === "12H", "Bulk Home Group should update schedule type.");

  const ready = markSchedulingProfileReady(setSchedulingProfileCrossCoverage(setSchedulingProfileCategory(setSchedulingProfileHomeGroup(withReligion, "CC_SHIFTS"), "12-Hour Shift Staff"), "No"));
  assert(ready.reviewStatus === "confirmed", "Bulk review should mark complete profiles ready.");

  const blocked = markSchedulingProfileReady(baseProfile());
  assert(blocked.reviewStatus === "needs_review", "Bulk review should not confirm profiles with Unknown religion or missing Home Group.");
  const invalidOther = setSchedulingProfilePeriodParticipation(ready, { status: "Excluded", reason: "Other", startDate: null, endDate: null, note: null });
  assert(markSchedulingProfileReady(invalidOther).reviewStatus === "needs_review", "Other period exclusion must require a note before confirmation.");
  const suggestions = suggestSchedulingProfileFromDirectory({ employeeId: "001234", religionGroup: "Unknown", status: "active", department: "Respiratory Critical Care Department", position: "Respiratory Therapist", canWorkGroupsSuggested: ["CC_SHIFTS", "GC_SHIFTS"], source: "staffDirectory" });
  assert(suggestions.homeScheduleArea === "CC" && suggestions.schedulingCategory === "12-Hour Shift Staff" && suggestions.crossCoverageEligible === "Yes", "Directory fields should create reviewable CC, category, and Cross Coverage suggestions without confirming them.");

  const unknownReligionButComplete = markSchedulingProfileReady(setSchedulingProfileCrossCoverage(setSchedulingProfileCategory(setSchedulingProfileHomeGroup(baseProfile(), "CC_SHIFTS"), "12-Hour Shift Staff"), "No"));
  assert(unknownReligionButComplete.reviewStatus === "confirmed", "Unknown religion should warn but not block Mark Ready when required fields exist.");

  const summary = summarizeSchedulingProfiles([ready, blocked, unknownReligionButComplete]);
  assert(summary.totalProfiles === 3, "Summary should count profiles.");
  assert(summary.ready === 2, "Summary should count ready profiles.");
  assert(summary.unknownReligion === 2, "Summary should flag Unknown religion.");

  const missingReligionProfile: EmployeeSchedulingProfile = {
    ...baseProfile(),
    employeeId: "010044",
    employeeIdNormalized: "10044",
    religionGroup: undefined,
    religion: undefined,
  };
  const normalizedMissingReligion = withNormalizedSchedulingProfileReligion(missingReligionProfile);
  assert(normalizedMissingReligion.employeeId === "010044", "Employee ID 010044 should remain a string with leading zero.");
  assert(schedulingProfileReligionGroup(normalizedMissingReligion) === "Unknown", "Missing religion should normalize to Unknown.");
  assert(schedulingProfileDisplayReligion(normalizedMissingReligion) === "Unknown", "Missing religionGroup should display Unknown.");
  assert(normalizedMissingReligion.religionGroup === "Unknown", "Missing religion should write religionGroup Unknown.");
  assert(normalizedMissingReligion.religion === "Unknown", "Compatibility religion field should not be undefined.");

  const staleLegacyReligionProfile = withNormalizedSchedulingProfileReligion({
    ...baseProfile(),
    religionGroup: "Muslim",
    religion: "Non-Muslim",
  });
  assert(staleLegacyReligionProfile.religionGroup === "Muslim", "Canonical religionGroup should win over stale legacy religion.");
  assert(staleLegacyReligionProfile.religion === "Muslim", "Legacy religion mirror should match canonical religionGroup.");

  const sanitizedPayload = sanitizeSchedulingFirestoreData({
    ...normalizedMissingReligion,
    nested: {
      removeMe: undefined,
      keepMe: "value",
    },
    list: ["A", undefined, { child: undefined, ok: true }],
  });
  assertNoUndefinedSchedulingData(sanitizedPayload, "employeeSchedulingProfiles/010044");
  assert(!("removeMe" in (sanitizedPayload as any).nested), "Sanitizer should remove nested undefined fields.");
  assert((sanitizedPayload as any).list[1] === null, "Sanitizer should preserve arrays and replace undefined array entries with null.");
  assert((sanitizedPayload as any).employeeId === "010044", "Sanitized Firestore payload should preserve leading-zero employeeId.");
}
