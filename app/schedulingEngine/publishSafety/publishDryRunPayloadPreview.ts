import { buildPublishSafetyContract } from "./publishSafetyContract";

export type PublishDryRunPayloadStatus =
  | "preview_only_not_executable"
  | "blocked_by_contract";

export interface PublishDryRunSlotPreview {
  slotId: string;
  dateIso: string;
  shiftName: "Day" | "Night" | "Admin";
  plannedEmployeeIds: readonly string[];
  mutationEnabled: false;
  publishEnabled: false;
  notes: readonly string[];
}

export interface PublishDryRunPayloadPreview {
  dryRunOnly: true;
  status: PublishDryRunPayloadStatus;
  target: "future_workspace_publish_preview";
  realPublishEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  slotPreviewCount: number;
  selectedEmployeeCount: 0;
  slots: readonly PublishDryRunSlotPreview[];
  payloadLines: readonly string[];
}

export function buildPublishDryRunPayloadPreview(): PublishDryRunPayloadPreview {
  const contract = buildPublishSafetyContract();

  const slots: PublishDryRunSlotPreview[] = [
    {
      slotId: "publish-preview-2026-01-01-day",
      dateIso: "2026-01-01",
      shiftName: "Day",
      plannedEmployeeIds: [],
      mutationEnabled: false,
      publishEnabled: false,
      notes: ["Preview slot only. No employee is assigned and no workspace mutation can occur."],
    },
    {
      slotId: "publish-preview-2026-01-01-night",
      dateIso: "2026-01-01",
      shiftName: "Night",
      plannedEmployeeIds: [],
      mutationEnabled: false,
      publishEnabled: false,
      notes: ["Preview slot only. No publish operation is connected."],
    },
  ];

  return {
    dryRunOnly: true,
    status: contract.realPublishEnabled ? "preview_only_not_executable" : "blocked_by_contract",
    target: "future_workspace_publish_preview",
    realPublishEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    slotPreviewCount: slots.length,
    selectedEmployeeCount: 0,
    slots,
    payloadLines: [
      "Dry-run publish payload preview only.",
      "No real schedule publish operation exists.",
      "No workspace mutation exists.",
      "No employee IDs are selected.",
      "No Firebase write exists.",
      "No assignment creation exists.",
    ],
  };
}
