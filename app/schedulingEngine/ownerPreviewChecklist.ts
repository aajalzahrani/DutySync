export interface SchedulingOwnerPreviewChecklist {
  title: string;
  readyForOwnerPreview: boolean;
  mustConfirm: readonly string[];
  mustNotDo: readonly string[];
  previewSteps: readonly string[];
}

export function buildSchedulingOwnerPreviewChecklist(): SchedulingOwnerPreviewChecklist {
  return {
    title: "Scheduling Hidden Preview Checklist",
    readyForOwnerPreview: false,
    mustConfirm: [
      "Feature flag remains false before normal users can see anything.",
      "No public menu entry exists.",
      "Route is registered only for future hidden testing.",
      "No Firebase reads exist.",
      "No Firebase writes exist.",
      "Staff Directory remains source of truth.",
    ],
    mustNotDo: [
      "Do not enable production feature flag.",
      "Do not add public entry point.",
      "Do not connect Firebase writes.",
      "Do not modify roster/sync/publish flow.",
      "Do not build auto scheduler yet.",
    ],
    previewSteps: [
      "Choose hidden entry location.",
      "Add gated entry point in a separate sprint.",
      "Run npx tsc --noEmit.",
      "Owner opens hidden preview.",
      "Collect feedback before Firebase read-only.",
    ],
  };
}

export function formatSchedulingOwnerPreviewChecklist(
  checklist: SchedulingOwnerPreviewChecklist = buildSchedulingOwnerPreviewChecklist(),
): string {
  return [
    checklist.title,
    `Ready for owner preview: ${checklist.readyForOwnerPreview ? "yes" : "no"}`,
    "Must confirm:",
    ...checklist.mustConfirm.map((item) => `- ${item}`),
    "Must not do:",
    ...checklist.mustNotDo.map((item) => `- ${item}`),
    "Preview steps:",
    ...checklist.previewSteps.map((item) => `- ${item}`),
  ].join("\n");
}
