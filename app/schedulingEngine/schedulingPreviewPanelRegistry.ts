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
  hasLocalInputs: boolean;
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
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["Read-only preview."],
    },
    {
      id: "manual-sandbox",
      title: "Manual Sandbox",
      group: "planning",
      localOnly: true,
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["Preview shell only."],
    },
    {
      id: "coverage-target-entry",
      title: "Owner Coverage Target Entry",
      group: "planning",
      localOnly: true,
      hasLocalInputs: true,
      safeWhenFeatureLocked: true,
      notes: [
        "Local TextInput shell only.",
        "No Firebase reads or writes.",
        "No approval action.",
        "No assignment draft or assignment.",
      ],
    },
    {
      id: "candidate-matrix",
      title: "Candidate Matrix",
      group: "planning",
      localOnly: true,
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["Informational scoring only."],
    },
    {
      id: "decision-guardrails",
      title: "Decision Guardrails",
      group: "safety",
      localOnly: true,
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["Blocks assignments and persistence."],
    },
    {
      id: "governance",
      title: "Governance",
      group: "governance",
      localOnly: true,
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["NO_GO by design."],
    },
    {
      id: "closeout",
      title: "Foundation Closeout",
      group: "closeout",
      localOnly: true,
      hasLocalInputs: false,
      safeWhenFeatureLocked: true,
      notes: ["Review checkpoint."],
    },
  ];
}

export function summarizeSchedulingPreviewPanelRegistry(): {
  total: number;
  localInputPanels: number;
  localOnly: number;
} {
  const panels = getSchedulingPreviewPanelRegistry();

  return {
    total: panels.length,
    localInputPanels: panels.filter((panel) => panel.hasLocalInputs).length,
    localOnly: panels.filter((panel) => panel.localOnly).length,
  };
}
