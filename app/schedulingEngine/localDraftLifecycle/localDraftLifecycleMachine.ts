import { summarizeLocalDraftReviewPackage } from "../localDraftReviewPackage";
import { summarizeDraftPersistenceBoundary } from "../draftPersistenceBoundary";
import type {
  LocalDraftLifecycleState,
  LocalDraftLifecycleStatus,
  LocalDraftLifecycleTransition,
} from "./localDraftLifecycleTypes";

export function buildLocalDraftLifecycleTransitions(): readonly LocalDraftLifecycleTransition[] {
  return [
    {
      id: "editing-to-review-ready",
      from: "editing_local",
      to: "review_ready_local",
      title: "Mark local draft ready for review",
      allowedLocally: true,
      canExecuteRealSave: false,
      canWriteFirebase: false,
      canCreateAssignments: false,
      canPublish: false,
    },
    {
      id: "review-ready-to-persistence-blocked",
      from: "review_ready_local",
      to: "persistence_blocked",
      title: "Request persistence boundary review",
      allowedLocally: true,
      canExecuteRealSave: false,
      canWriteFirebase: false,
      canCreateAssignments: false,
      canPublish: false,
    },
    {
      id: "persistence-blocked-to-publish-blocked",
      from: "persistence_blocked",
      to: "publish_blocked",
      title: "Confirm publish remains blocked",
      allowedLocally: true,
      canExecuteRealSave: false,
      canWriteFirebase: false,
      canCreateAssignments: false,
      canPublish: false,
    },
  ];
}

function resolveLifecycleStatus(): LocalDraftLifecycleStatus {
  const review = summarizeLocalDraftReviewPackage();
  const boundary = summarizeDraftPersistenceBoundary();

  if (!review.readyForLocalReview) {
    return "editing_local";
  }

  if (review.readyForLocalReview && boundary.readyForBoundaryReview) {
    return "persistence_blocked";
  }

  return "review_ready_local";
}

export function buildLocalDraftLifecycleState(): LocalDraftLifecycleState {
  const review = summarizeLocalDraftReviewPackage();
  const boundary = summarizeDraftPersistenceBoundary();
  const status = resolveLifecycleStatus();

  return {
    id: "local-draft-lifecycle-state",
    status,
    localOnly: true,
    dryRunOnly: true,
    realSaveEnabled: false,
    firebaseReadEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    workspaceMutationEnabled: false,
    publishEnabled: false,
    statusLines: [
      `Lifecycle status: ${status}`,
      `Local review ready: ${review.readyForLocalReview ? "yes" : "no"}`,
      `Persistence boundary review ready: ${boundary.readyForBoundaryReview ? "yes" : "no"}`,
      "Real save remains disabled.",
      "Firebase reads and writes remain disabled.",
      "Assignments and publish remain disabled.",
    ],
  };
}
