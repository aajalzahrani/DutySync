import {
  createLocalCoverageTargetEntryDraft,
  summarizeCoverageTargetDraft,
  type CoverageTargetDraft,
  type CoverageTargetDraftCell,
} from "./coverageTargetDraftModel";
import {
  reduceCoverageTargetDraft,
  type CoverageTargetDraftAction,
} from "./coverageTargetDraftReducer";
import { validateCoverageTargetEntryDraft } from "./coverageTargetEntryValidation";

export interface CoverageTargetEntrySession {
  localOnly: true;
  draft: CoverageTargetDraft;
  history: readonly CoverageTargetDraft[];
  canUndo: boolean;
  canCommitToFirebase: false;
  canApproveTargets: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
}

export function createCoverageTargetEntrySession(): CoverageTargetEntrySession {
  return {
    localOnly: true,
    draft: createLocalCoverageTargetEntryDraft(),
    history: [],
    canUndo: false,
    canCommitToFirebase: false,
    canApproveTargets: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
  };
}

export function applyCoverageTargetEntrySessionAction(
  session: CoverageTargetEntrySession,
  action: CoverageTargetDraftAction,
): CoverageTargetEntrySession {
  const nextDraft = reduceCoverageTargetDraft(session.draft, action);

  if (nextDraft === session.draft) {
    return session;
  }

  return {
    ...session,
    draft: nextDraft,
    history: [...session.history, session.draft],
    canUndo: true,
    canCommitToFirebase: false,
    canApproveTargets: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
  };
}

export function undoCoverageTargetEntrySession(
  session: CoverageTargetEntrySession,
): CoverageTargetEntrySession {
  const previous = session.history[session.history.length - 1];

  if (!previous) {
    return {
      ...session,
      canUndo: false,
    };
  }

  const nextHistory = session.history.slice(0, -1);

  return {
    ...session,
    draft: previous,
    history: nextHistory,
    canUndo: nextHistory.length > 0,
    canCommitToFirebase: false,
    canApproveTargets: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
  };
}

export function resetCoverageTargetEntrySession(): CoverageTargetEntrySession {
  return createCoverageTargetEntrySession();
}

export function getCoverageTargetEntrySessionCell(
  session: CoverageTargetEntrySession,
  dateIso: string,
  shiftName: CoverageTargetDraftCell["shiftName"],
): CoverageTargetDraftCell | undefined {
  return session.draft.cells.find((cell) => cell.dateIso === dateIso && cell.shiftName === shiftName);
}

export function summarizeCoverageTargetEntrySession(session: CoverageTargetEntrySession): {
  totalCells: number;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  changeCount: number;
  canUndo: boolean;
  validForLocalPreview: boolean;
  validForFirebaseWrite: false;
  validForManualPlanning: false;
} {
  const summary = summarizeCoverageTargetDraft(session.draft);
  const validation = validateCoverageTargetEntryDraft(session.draft);

  return {
    totalCells: summary.totalCells,
    requiredStaffTotal: summary.requiredStaffTotal,
    optionalStaffTotal: summary.optionalStaffTotal,
    changeCount: summary.changeCount,
    canUndo: session.canUndo,
    validForLocalPreview: validation.validForLocalPreview,
    validForFirebaseWrite: false,
    validForManualPlanning: false,
  };
}

