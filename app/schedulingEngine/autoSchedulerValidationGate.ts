import { buildAutoSchedulerDraftGeneratorBlocker } from "./autoSchedulerDraftGeneratorBlocker";
import { buildAutoSchedulerInputContract } from "./autoSchedulerInputContract";

export interface AutoSchedulerValidationGateItem {
  id: string;
  label: string;
  requiredBeforeExecution: true;
  passedForDryRun: boolean;
  passedForExecution: false;
  notes: readonly string[];
}

export interface AutoSchedulerValidationGate {
  dryRunOnly: true;
  readyForDryRunReview: boolean;
  readyForExecution: false;
  executionBlocked: true;
  items: readonly AutoSchedulerValidationGateItem[];
}

export function buildAutoSchedulerValidationGate(): AutoSchedulerValidationGate {
  const contract = buildAutoSchedulerInputContract();
  const blocker = buildAutoSchedulerDraftGeneratorBlocker();

  const items: AutoSchedulerValidationGateItem[] = [
    {
      id: "feature-locked",
      label: "Feature remains locked",
      requiredBeforeExecution: true,
      passedForDryRun: true,
      passedForExecution: false,
      notes: ["Scheduling feature flag must remain disabled by default."],
    },
    {
      id: "inputs-documented",
      label: "Inputs are documented",
      requiredBeforeExecution: true,
      passedForDryRun: contract.requiredInputLines.length > 0,
      passedForExecution: false,
      notes: ["Input contract is documentation only."],
    },
    {
      id: "generator-blocked",
      label: "Generator is blocked",
      requiredBeforeExecution: true,
      passedForDryRun: blocker.generatorBlocked,
      passedForExecution: false,
      notes: ["No draft generation exists."],
    },
    {
      id: "no-assignment",
      label: "Assignments are blocked",
      requiredBeforeExecution: true,
      passedForDryRun: !blocker.assignmentDraftCreationEnabled,
      passedForExecution: false,
      notes: ["No assignment draft or assignment creation path exists."],
    },
    {
      id: "no-publish",
      label: "Publish is blocked",
      requiredBeforeExecution: true,
      passedForDryRun: !blocker.publishEnabled,
      passedForExecution: false,
      notes: ["No publish execution exists."],
    },
  ];

  return {
    dryRunOnly: true,
    readyForDryRunReview: items.every((item) => item.passedForDryRun),
    readyForExecution: false,
    executionBlocked: true,
    items,
  };
}
