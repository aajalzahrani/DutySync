export interface ProductionDraftSaveRequirement {
  id: string;
  label: string;
  requiredBeforeProductionWrite: true;
  satisfiedInThisPhase: false;
  notes: readonly string[];
}

export function buildProductionDraftSaveRequirements(): readonly ProductionDraftSaveRequirement[] {
  return [
    {
      id: "security-rules-owner-create",
      label: "Security rules must allow only owner create",
      requiredBeforeProductionWrite: true,
      satisfiedInThisPhase: false,
      notes: ["Rules not modified in this phase."],
    },
    {
      id: "emulator-create-read-list-version-pass",
      label: "Emulator create/read/list/version tests must pass",
      requiredBeforeProductionWrite: true,
      satisfiedInThisPhase: false,
      notes: ["Adapter code exists, but execution remains test-only and closed by default."],
    },
    {
      id: "server-timestamps",
      label: "Server timestamp contract must be finalized",
      requiredBeforeProductionWrite: true,
      satisfiedInThisPhase: false,
      notes: ["No production timestamp write occurs here."],
    },
    {
      id: "rollback-plan-reviewed",
      label: "Rollback plan must be reviewed",
      requiredBeforeProductionWrite: true,
      satisfiedInThisPhase: false,
      notes: ["Rollback execution remains disabled."],
    },
    {
      id: "audit-plan-reviewed",
      label: "Audit plan must be reviewed",
      requiredBeforeProductionWrite: true,
      satisfiedInThisPhase: false,
      notes: ["Audit write remains disabled."],
    },
  ];
}
