import { guardLocalDraftLifecycleTransition } from "./localDraftLifecycleGuard";
import { buildLocalDraftLifecycleState, buildLocalDraftLifecycleTransitions } from "./localDraftLifecycleMachine";

export interface LocalDraftLifecycleSummary {
  localOnly: true;
  dryRunOnly: true;
  status: string;
  transitionCount: number;
  allowedLocalTransitionCount: number;
  readyForLifecycleReview: boolean;
  readyForRealSave: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
  transitionLines: readonly string[];
}

export function summarizeLocalDraftLifecycle(): LocalDraftLifecycleSummary {
  const state = buildLocalDraftLifecycleState();
  const transitions = buildLocalDraftLifecycleTransitions();
  const guarded = transitions.map((transition) => ({
    transition,
    guard: guardLocalDraftLifecycleTransition(state, transition),
  }));

  const allowedLocalTransitionCount = guarded.filter((item) => item.guard.transitionAllowedLocally).length;

  return {
    localOnly: true,
    dryRunOnly: true,
    status: state.status,
    transitionCount: transitions.length,
    allowedLocalTransitionCount,
    readyForLifecycleReview: state.localOnly && state.dryRunOnly,
    readyForRealSave: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: state.statusLines,
    transitionLines: guarded.map(
      (item) => `${item.transition.id}: ${item.guard.transitionAllowedLocally ? "allowed locally" : "not active"}`,
    ),
  };
}
