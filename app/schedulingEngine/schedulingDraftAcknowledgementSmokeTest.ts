import { evaluateSchedulingDraftAcknowledgement } from "./schedulingDraftAcknowledgement";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft acknowledgement smoke test failed: ${message}`);
  }
}

export function runSchedulingDraftAcknowledgementSmokeTest(): void {
  const ready = evaluateSchedulingDraftAcknowledgement({
    missingCoverageCount: 1,
    conflictCount: 1,
    warningCount: 1,
    unknownReligionRamadanBlockerCount: 0,
    blockedAssignmentCount: 0,
    workloadImbalanceCount: 1,
    acknowledgements: {
      missingCoverageAcknowledged: true,
      conflictsAcknowledged: true,
      warningsAcknowledged: true,
      exceptionsAcknowledged: true,
      workloadAcknowledged: true,
    },
  });

  assert(ready.canProceedToSaveGate === true, "Acknowledged warnings should pass to save gate.");

  const blocked = evaluateSchedulingDraftAcknowledgement({
    ...ready,
    missingCoverageCount: 0,
    conflictCount: 0,
    warningCount: 0,
    unknownReligionRamadanBlockerCount: 1,
    blockedAssignmentCount: 1,
    workloadImbalanceCount: 0,
    acknowledgements: {
      missingCoverageAcknowledged: true,
      conflictsAcknowledged: true,
      warningsAcknowledged: true,
      exceptionsAcknowledged: true,
      workloadAcknowledged: true,
    },
  });

  assert(blocked.canProceedToSaveGate === false, "Hard blockers must not be bypassed by acknowledgement.");
  assert(blocked.hardBlockers.length === 2, "Hard blockers should be listed.");
}
