export interface SchedulingDraftAcknowledgementInput {
  missingCoverageCount: number;
  conflictCount: number;
  warningCount: number;
  unknownReligionRamadanBlockerCount: number;
  blockedAssignmentCount: number;
  workloadImbalanceCount: number;
  acknowledgements: {
    missingCoverageAcknowledged: boolean;
    conflictsAcknowledged: boolean;
    warningsAcknowledged: boolean;
    exceptionsAcknowledged: boolean;
    workloadAcknowledged: boolean;
  };
}

export interface SchedulingDraftAcknowledgementResult {
  canProceedToSaveGate: boolean;
  hardBlockers: readonly string[];
  missingAcknowledgements: readonly string[];
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function evaluateSchedulingDraftAcknowledgement(input: SchedulingDraftAcknowledgementInput): SchedulingDraftAcknowledgementResult {
  const hardBlockers: string[] = [];
  const missingAcknowledgements: string[] = [];

  if (positive(input.unknownReligionRamadanBlockerCount)) hardBlockers.push("Unknown religion Ramadan blockers must be resolved.");
  if (positive(input.blockedAssignmentCount)) hardBlockers.push("Blocked assignments must be resolved.");

  if (positive(input.missingCoverageCount) && !input.acknowledgements.missingCoverageAcknowledged) missingAcknowledgements.push("missingCoverageAcknowledged");
  if (positive(input.conflictCount) && !input.acknowledgements.conflictsAcknowledged) missingAcknowledgements.push("conflictsAcknowledged");
  if (positive(input.warningCount) && !input.acknowledgements.warningsAcknowledged) missingAcknowledgements.push("warningsAcknowledged");
  if (!input.acknowledgements.exceptionsAcknowledged) missingAcknowledgements.push("exceptionsAcknowledged");
  if (positive(input.workloadImbalanceCount) && !input.acknowledgements.workloadAcknowledged) missingAcknowledgements.push("workloadAcknowledged");

  return {
    canProceedToSaveGate: hardBlockers.length === 0 && missingAcknowledgements.length === 0,
    hardBlockers,
    missingAcknowledgements,
  };
}
