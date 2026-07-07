import { summarizeLocalScheduleBoard } from "./localScheduleBoardSummary";

export interface LocalScheduleBoardReadiness {
  localOnly: true;
  readyForLocalPreview: boolean;
  readyForPersistence: false;
  readyForAssignments: false;
  readyForPublish: false;
  readinessLines: readonly string[];
}

export function buildLocalScheduleBoardReadiness(): LocalScheduleBoardReadiness {
  const summary = summarizeLocalScheduleBoard();

  return {
    localOnly: true,
    readyForLocalPreview: summary.cellCount > 0 && summary.requiredStaffTotal > 0,
    readyForPersistence: false,
    readyForAssignments: false,
    readyForPublish: false,
    readinessLines: [
      summary.cellCount > 0 ? "Board grid exists." : "Board grid is missing.",
      summary.requiredStaffTotal > 0 ? "Coverage requirements exist." : "Coverage requirements are missing.",
      "Persistence remains disabled.",
      "Assignments remain disabled.",
      "Publish remains disabled.",
    ],
  };
}
