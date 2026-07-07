export interface OwnerDraftListItemPreview {
  draftId: string;
  title: string;
  status: "draft_review";
  ownerUidPreview: "OWNER_UID_REQUIRED_AT_RUNTIME";
  localOnly: true;
  fromFirebase: false;
}

export interface OwnerDraftListPreview {
  localOnly: true;
  previewOnly: true;
  ownerOnly: true;
  realFirebaseListEnabled: false;
  items: readonly OwnerDraftListItemPreview[];
}

export function buildOwnerDraftListPreview(): OwnerDraftListPreview {
  return {
    localOnly: true,
    previewOnly: true,
    ownerOnly: true,
    realFirebaseListEnabled: false,
    items: [
      {
        draftId: "draft-preview-controlled-001",
        title: "Controlled Draft Preview",
        status: "draft_review",
        ownerUidPreview: "OWNER_UID_REQUIRED_AT_RUNTIME",
        localOnly: true,
        fromFirebase: false,
      },
    ],
  };
}
