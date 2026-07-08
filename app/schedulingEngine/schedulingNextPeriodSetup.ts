export interface SchedulingNextPeriodSetupInput {
  isOwner: boolean;
  periodLabel: string;
  startDate: string;
  endDate: string;
  demandSourceSelected: boolean;
  employeesAvailable: boolean;
  availabilityLoaded: boolean;
  exceptionsLoaded: boolean;
  isRamadanPeriod: boolean;
  unknownReligionCount: number;
  includedGroups: readonly string[];
}

export interface SchedulingNextPeriodSetupResult {
  canPreviewTrialSchedule: boolean;
  canSaveDraft: false;
  publishLocked: true;
  blockers: readonly string[];
  warnings: readonly string[];
  trialInput: {
    periodLabel: string;
    startDate: string;
    endDate: string;
    includedGroups: readonly string[];
  } | null;
}

export function evaluateSchedulingNextPeriodSetup(input: SchedulingNextPeriodSetupInput): SchedulingNextPeriodSetupResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!input.isOwner) blockers.push("Owner role is required.");
  if (!input.periodLabel.trim()) blockers.push("Period label is required.");
  if (!input.startDate || !input.endDate) blockers.push("Start and end date are required.");
  if (input.startDate && input.endDate && input.startDate > input.endDate) blockers.push("Start date must be before or equal to end date.");
  if (!input.demandSourceSelected) blockers.push("Demand source is required.");
  if (!input.employeesAvailable) blockers.push("Employees must be available for selected range.");
  if (!input.availabilityLoaded) blockers.push("Availability must be loaded.");
  if (!input.exceptionsLoaded) blockers.push("Exceptions must be loaded.");
  if (input.includedGroups.length === 0) blockers.push("At least one scheduling group is required.");
  if (input.isRamadanPeriod && input.unknownReligionCount > 0) blockers.push("Unknown religion must be resolved before Ramadan scheduling approval.");

  if (input.isRamadanPeriod) warnings.push("Ramadan period override is active.");

  const canPreviewTrialSchedule = blockers.length === 0;

  return {
    canPreviewTrialSchedule,
    canSaveDraft: false,
    publishLocked: true,
    blockers,
    warnings,
    trialInput: canPreviewTrialSchedule
      ? {
          periodLabel: input.periodLabel,
          startDate: input.startDate,
          endDate: input.endDate,
          includedGroups: input.includedGroups,
        }
      : null,
  };
}
