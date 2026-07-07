export interface ControlledDraftSecurityRulesChecklistItem {
  id: string;
  label: string;
  required: true;
  satisfiedInThisPhase: false;
  notes: readonly string[];
}

export interface ControlledDraftSecurityRulesChecklist {
  localOnly: true;
  designOnly: true;
  readyForRealWrite: false;
  items: readonly ControlledDraftSecurityRulesChecklistItem[];
}

export function buildControlledDraftSecurityRulesChecklist(): ControlledDraftSecurityRulesChecklist {
  return {
    localOnly: true,
    designOnly: true,
    readyForRealWrite: false,
    items: [
      {
        id: "owner-only-create",
        label: "Owner-only draft create",
        required: true,
        satisfiedInThisPhase: false,
        notes: ["Rules not changed in this phase."],
      },
      {
        id: "owner-only-read",
        label: "Owner-only draft read",
        required: true,
        satisfiedInThisPhase: false,
        notes: ["Read path is not enabled."],
      },
      {
        id: "schema-validation",
        label: "Schema validation",
        required: true,
        satisfiedInThisPhase: false,
        notes: ["Rules schema checks must be designed before write."],
      },
      {
        id: "no-employee-collection",
        label: "No schedulingV1_employees writes",
        required: true,
        satisfiedInThisPhase: false,
        notes: ["Collection remains forbidden."],
      },
    ],
  };
}
