# First Isolated Emulator Draft Adapter

## Scope

This phase introduces the first isolated Firebase SDK import boundary for Scheduling Engine V1.

```text
isolated Firebase import file
adapter flags
runtime guard
collection path contract
request factory
blocked create/read/list/version adapter methods
summary
preview section
smoke test
npm run scheduling:smoke
```

## Safety

```text
Production writes disabled
Production reads disabled
Emulator writes disabled by default
Emulator reads disabled by default
No visible Save button
No approval execution
No assignments
No workspace mutation
No publish
```

## Firebase Import Boundary

Only this file is allowed to import `firebase/firestore` in this phase:

```text
app/schedulingEngine/isolatedEmulatorDraftAdapter/isolatedFirebaseDraftImports.ts
```

## Next Step After Review

If Codex passes, the next phase may enable emulator-only create/read/list/version methods behind explicit test-only flags.

Production write must remain disabled.
