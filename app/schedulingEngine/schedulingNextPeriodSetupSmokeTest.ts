import { evaluateSchedulingNextPeriodSetup } from "./schedulingNextPeriodSetup";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling next period setup smoke test failed: ${message}`);
  }
}

export function runSchedulingNextPeriodSetupSmokeTest(): void {
  const ready = evaluateSchedulingNextPeriodSetup({
    isOwner: true,
    periodLabel: "Period 5",
    startDate: "2026-07-12",
    endDate: "2026-08-22",
    demandSourceSelected: true,
    employeesAvailable: true,
    availabilityLoaded: true,
    exceptionsLoaded: true,
    isRamadanPeriod: false,
    unknownReligionCount: 0,
    includedGroups: ["CC", "GC"],
  });

  assert(ready.canPreviewTrialSchedule === true, "Valid setup should allow trial preview.");
  assert(ready.canSaveDraft === false, "Setup should not directly save drafts.");
  assert(ready.publishLocked === true, "Setup should keep publish locked.");

  const ramadanBlocked = evaluateSchedulingNextPeriodSetup({
    ...ready.trialInput!,
    isOwner: true,
    demandSourceSelected: true,
    employeesAvailable: true,
    availabilityLoaded: true,
    exceptionsLoaded: true,
    isRamadanPeriod: true,
    unknownReligionCount: 2,
  });
  assert(ramadanBlocked.canPreviewTrialSchedule === false, "Unknown religion should block Ramadan setup.");
}
