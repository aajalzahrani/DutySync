export type ControlledDraftSchemaVersion = 1;

export interface ControlledDraftSchemaVersionContract {
  localOnly: true;
  designOnly: true;
  schemaVersion: ControlledDraftSchemaVersion;
  migrationRequiredBeforeWrite: true;
  firebaseWriteEnabled: false;
  schemaLines: readonly string[];
}

export function buildControlledDraftSchemaVersionContract(): ControlledDraftSchemaVersionContract {
  return {
    localOnly: true,
    designOnly: true,
    schemaVersion: 1,
    migrationRequiredBeforeWrite: true,
    firebaseWriteEnabled: false,
    schemaLines: [
      "schemaVersion=1 is design-only.",
      "Any future write must include schemaVersion.",
      "Future migrations must be reviewed before enabling writes.",
      "No write path is enabled in this phase.",
    ],
  };
}
