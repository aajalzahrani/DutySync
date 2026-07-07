export interface DraftVersionHistoryItemPreview {
  version: number;
  status: "created_preview" | "updated_preview" | "reviewed_preview";
  localOnly: true;
  fromFirebase: false;
  notes: readonly string[];
}

export interface DraftVersionHistoryPreview {
  localOnly: true;
  previewOnly: true;
  realVersionReadEnabled: false;
  realVersionWriteEnabled: false;
  items: readonly DraftVersionHistoryItemPreview[];
}

export function buildDraftVersionHistoryPreview(): DraftVersionHistoryPreview {
  return {
    localOnly: true,
    previewOnly: true,
    realVersionReadEnabled: false,
    realVersionWriteEnabled: false,
    items: [
      {
        version: 1,
        status: "created_preview",
        localOnly: true,
        fromFirebase: false,
        notes: ["Initial version preview only."],
      },
      {
        version: 2,
        status: "reviewed_preview",
        localOnly: true,
        fromFirebase: false,
        notes: ["Owner review preview only."],
      },
    ],
  };
}
