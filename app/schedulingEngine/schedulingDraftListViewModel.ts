import type { SchedulingDraftPersistenceSavedDraft } from "./schedulingDraftPersistenceAdapter";

export interface SchedulingDraftListViewModelInput {
  isOwner: boolean;
  drafts: readonly SchedulingDraftPersistenceSavedDraft[];
  persistenceMode: "disabled" | "dry_run" | "firebase_isolated";
}

export interface SchedulingDraftListItemViewModel {
  id: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  canOpen: boolean;
}

export interface SchedulingDraftListViewModel {
  ownerOnly: true;
  canReadDrafts: boolean;
  persistenceMode: string;
  emptyState: string | null;
  items: readonly SchedulingDraftListItemViewModel[];
}

export function buildSchedulingDraftListViewModel(input: SchedulingDraftListViewModelInput): SchedulingDraftListViewModel {
  const canReadDrafts = input.isOwner;
  const items = canReadDrafts
    ? input.drafts.map((draft) => ({
        id: draft.draftId,
        title: `Draft ${draft.version}`,
        subtitle: `${draft.assignmentCount} assignments · ${draft.requirementCount} requirements`,
        statusLabel: input.persistenceMode === "disabled" ? "Draft persistence disabled" : "Ready for owner review",
        canOpen: true,
      }))
    : [];

  return {
    ownerOnly: true,
    canReadDrafts,
    persistenceMode: input.persistenceMode,
    emptyState: canReadDrafts && items.length === 0 ? "No saved scheduling drafts yet." : canReadDrafts ? null : "Owner role is required.",
    items,
  };
}
