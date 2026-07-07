export interface DraftSaveDisabledCommand {
  commandName: "disabledDraftSave";
  localOnly: true;
  dryRunOnly: true;
  executable: false;
  firebaseWriteEnabled: false;
  reason: string;
}

export function createDraftSaveDisabledCommand(): DraftSaveDisabledCommand {
  return {
    commandName: "disabledDraftSave",
    localOnly: true,
    dryRunOnly: true,
    executable: false,
    firebaseWriteEnabled: false,
    reason: "Draft save is intentionally disabled until a separately reviewed persistence phase.",
  };
}

export function assertDraftSaveCommandDisabled(command: DraftSaveDisabledCommand): true {
  if (command.executable || command.firebaseWriteEnabled) {
    throw new Error("Draft save command must remain disabled.");
  }

  return true;
}
