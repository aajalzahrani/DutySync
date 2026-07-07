import type { LocalDraftLifecycleState, LocalDraftLifecycleTransition } from "./localDraftLifecycleTypes";

export interface LocalDraftLifecycleGuardResult {
  localOnly: true;
  dryRunOnly: true;
  transitionAllowedLocally: boolean;
  realSaveBlocked: true;
  firebaseBlocked: true;
  assignmentsBlocked: true;
  publishBlocked: true;
  reasonLines: readonly string[];
}

export function guardLocalDraftLifecycleTransition(
  state: LocalDraftLifecycleState,
  transition: LocalDraftLifecycleTransition,
): LocalDraftLifecycleGuardResult {
  const transitionMatches = state.status === transition.from;

  return {
    localOnly: true,
    dryRunOnly: true,
    transitionAllowedLocally: transitionMatches && transition.allowedLocally,
    realSaveBlocked: true,
    firebaseBlocked: true,
    assignmentsBlocked: true,
    publishBlocked: true,
    reasonLines: [
      transitionMatches ? "Transition source matches current local state." : "Transition source does not match current local state.",
      transition.allowedLocally ? "Transition is allowed for local lifecycle preview." : "Transition is not allowed locally.",
      "Real save remains blocked.",
      "Firebase remains blocked.",
      "Assignments remain blocked.",
      "Publish remains blocked.",
    ],
  };
}
