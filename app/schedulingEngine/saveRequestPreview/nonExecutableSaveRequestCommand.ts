import type { NonExecutableSaveRequestCommand } from "./saveRequestPreviewTypes";

export function createNonExecutableSaveRequestCommand(): NonExecutableSaveRequestCommand {
  return {
    commandName: "nonExecutableSaveRequestPreview",
    localOnly: true,
    dryRunOnly: true,
    executable: false,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canPublish: false,
    reason: "Save request is preview-only until a separately reviewed Firebase persistence phase.",
  };
}

export function assertNonExecutableSaveRequestCommand(
  command: NonExecutableSaveRequestCommand,
): true {
  if (command.executable || command.canWriteFirebase || command.canCreateAssignments || command.canPublish) {
    throw new Error("Save request command must remain non-executable.");
  }

  return true;
}
