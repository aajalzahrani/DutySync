import { canAddLocalPreviewPlacement } from "./localBoardEditorRules";
import type { LocalBoardEditorState } from "./localBoardEditorTypes";

export interface LocalBoardEditorValidationIssue {
  id: string;
  severity: "info" | "warning" | "blocked";
  message: string;
}

export interface LocalBoardEditorValidation {
  localOnly: true;
  dryRunOnly: true;
  validForLocalEditing: boolean;
  validForAssignments: false;
  validForPersistence: false;
  validForPublish: false;
  issues: readonly LocalBoardEditorValidationIssue[];
}

export function validateLocalBoardEditorState(
  state: LocalBoardEditorState,
): LocalBoardEditorValidation {
  const issues: LocalBoardEditorValidationIssue[] = [];

  state.placements.forEach((placement) => {
    const result = canAddLocalPreviewPlacement(
      {
        ...state,
        placements: state.placements.filter((item) => item.id !== placement.id),
      },
      placement,
    );

    if (!result.allowed) {
      issues.push({
        id: `blocked-${placement.id}`,
        severity: "blocked",
        message: result.reason ?? "Preview placement is blocked.",
      });
    }
  });

  issues.push({
    id: "local-only-editor",
    severity: "info",
    message: "Interactive editor state is local-only and cannot save, assign, publish, or mutate workspace.",
  });

  return {
    localOnly: true,
    dryRunOnly: true,
    validForLocalEditing: !issues.some((issue) => issue.severity === "blocked"),
    validForAssignments: false,
    validForPersistence: false,
    validForPublish: false,
    issues,
  };
}
