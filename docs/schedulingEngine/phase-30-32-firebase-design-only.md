# Phase Patch 30-32 - Firebase Design Only

## Scope

This phase patch replaces three small sprints with one larger safe design patch.

```text
30 - Persistence schema design
31 - Disabled storage adapter contract
32 - Firestore security plan
```

## What This Adds

```text
Future scheduling persistence schema
Disabled storage adapter interface
Disabled adapter implementation
Firestore security plan model
Persistence design review section
Smoke test
Codex review prompt
```

## What This Does Not Add

```text
No Firebase SDK import
No Firebase reads
No Firebase writes
No delete path
No save button
No owner approval action
No assignment draft
No employee assignment
No workspace mutation
No manual planning enablement
No publish path
```

## Important

This is a design-only phase. The planned collection names are inert strings and must not be used for Firestore access yet.

## Collection Name Runtime Boundary

The planned collection names in this phase are inert design strings only.

```text
Do not use these collection names in runtime Firestore code yet.
Do not import Firebase SDKs for these names yet.
Do not create read/write/delete helpers for these names yet.
Do not add save buttons for these names yet.
```
