export type SchedulingPreviewPanelGroup =
  | "foundation"
  | "planning"
  | "safety"
  | "governance"
  | "closeout";

export interface SchedulingPreviewPanelRegistration {
  id: string;
  title: string;
  group: SchedulingPreviewPanelGroup;
  localOnly: true;
  interactive: false;
  safeWhenFeatureLocked: true;
  notes: string[];
}

export function getSchedulingPreviewPanelRegistry(): readonly SchedulingPreviewPanelRegistration[] {
  return [
    {
      id: "profile-review",
      title: "Profile Review",
      group: "foundation",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Read-only preview."],
    },
    {
      id: "manual-sandbox",
      title: "Manual Sandbox",
      group: "planning",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Preview shell only."],
    },
    {
      id: "coverage-target-entry",
      title: "Owner Coverage Target Entry Foundation",
      group: "planning",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Local draft model only.", "No TextInput UI yet.", "No Firebase writes."],
    },
    {
      id: "candidate-matrix",
      title: "Candidate Matrix",
      group: "planning",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Informational scoring only."],
    },
    {
      id: "decision-guardrails",
      title: "Decision Guardrails",
      group: "safety",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Blocks assignments and persistence."],
    },
    {
      id: "governance",
      title: "Governance",
      group: "governance",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["NO_GO by design."],
    },
    {
      id: "closeout",
      title: "Foundation Closeout",
      group: "closeout",
      localOnly: true,
      interactive: false,
      safeWhenFeatureLocked: true,
      notes: ["Review checkpoint."],
    },
  ];
}

export function summarizeSchedulingPreviewPanelRegistry(): {
  total: number;
  interactive: 0;
  localOnly: number;
} {
  const panels = getSchedulingPreviewPanelRegistry();

  return {
    total: panels.length,
    interactive: 0,
    localOnly: panels.filter((panel) => panel.localOnly).length,
  };
}
