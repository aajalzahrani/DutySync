import type { EmployeeSchedulingProfile } from "./types";
import {
  bulkConfirmValidProfiles,
  confirmSchedulingProfile,
  createProfileAuditEntry,
  patchProfileDeployment,
  patchProfileEligibility,
  patchProfileQuota,
  patchProfileShiftPattern,
  resetSchedulingProfileToReview,
  setProfileHomeGroup,
} from "./profileActions";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling profile actions smoke test failed: ${message}`);
  }
}

function createSampleProfile(employeeId: string): EmployeeSchedulingProfile {
  return {
    employeeId,
    employeeIdNormalized: employeeId.replace(/^0+/, ""),

    createdFrom: "staffDirectory",

    homeGroup: "UNASSIGNED",
    canWorkGroupsSuggested: ["CC_SHIFTS", "GC_SHIFTS"],

    role: "Staff",
    scheduleType: "mixed",
    defaultShift: null,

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
      preferredConsecutiveShifts: [2, 3],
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
  };
}

export function runProfileActionsSmokeTest(): void {
  const base = createSampleProfile("001306");

  const cc = setProfileHomeGroup(base, "CC_SHIFTS").profile;
  assert(cc.homeGroup === "CC_SHIFTS", "setProfileHomeGroup should update homeGroup.");

  const confirmed = confirmSchedulingProfile(cc);
  assert(confirmed.profile.reviewStatus === "confirmed", "confirmSchedulingProfile should confirm assigned profile.");
  assert(confirmed.validation.isValid, "Confirmed assigned profile should be valid.");

  const unassignedConfirm = confirmSchedulingProfile(base);
  assert(unassignedConfirm.profile.reviewStatus === "needs_review", "Unassigned profile should not be confirmed.");

  const eligibility = patchProfileEligibility(confirmed.profile, {
    excludedCodes: ["AL", "AL", " TO "],
    preferredCodes: ["ER"],
  }).profile;

  assert(eligibility.reviewStatus === "needs_review", "Changing confirmed eligibility should reset profile to review.");
  assert(eligibility.eligibility.excludedCodes.length === 2, "Eligibility patch should clean duplicate codes.");

  const deployment = patchProfileDeployment({
    ...eligibility,
    homeGroup: "ADMIN",
  }, {
    canBedside: true,
    canCrossCover: true,
    targetBedsideGroups: ["CC_SHIFTS"],
    crossCoverPriority: 1,
  }).profile;

  assert(!deployment.deployment.canBedside, "ADMIN deployment should force canBedside false.");
  assert(!deployment.deployment.canCrossCover, "ADMIN deployment should force canCrossCover false.");
  assert(deployment.deployment.targetBedsideGroups.length === 0, "ADMIN deployment should clear bedside target groups.");
  assert(deployment.deployment.crossCoverPriority >= 999, "ADMIN deployment should keep low cross-cover priority.");

  const shiftPattern = patchProfileShiftPattern(cc, {
    preferredConsecutiveShifts: [3, 2, 2],
    maxConsecutiveShifts: 4,
  }).profile;

  assert(shiftPattern.shiftPattern.preferredConsecutiveShifts.join(",") === "2,3", "Shift pattern should sort and deduplicate preferred blocks.");

  const quota = patchProfileQuota(cc, {
    targetHoursOverride: 276,
  }).profile;

  assert(quota.quota.targetHoursOverride === 276, "Quota patch should update targetHoursOverride.");

  const reset = resetSchedulingProfileToReview(confirmed.profile).profile;
  assert(reset.reviewStatus === "needs_review", "Reset should mark profile as needs_review.");

  const bulk = bulkConfirmValidProfiles([cc, base]);
  assert(bulk.confirmed.length === 1, "Bulk confirm should confirm only assigned valid profiles.");
  assert(bulk.rejected.length === 1, "Bulk confirm should reject unassigned profile.");

  const audit = createProfileAuditEntry(cc, "confirm_profile", {
    nowIso: "2026-07-07T00:00:00.000Z",
    actorEmployeeId: "admin",
    actorEmail: "admin@example.com",
    reason: "smoke test",
  });

  assert(audit.employeeId === "001306", "Audit entry should keep employeeId.");
  assert(audit.action === "confirm_profile", "Audit entry should keep action.");
}
