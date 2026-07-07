# Scheduling Preference Review Model

## Sprint

Sprint 11D/11E - Preference Review Model and Local Preview Data.

## What This Adds

```text
Preference review rows
Preference summary counts
Local preview preference data
Screen integration plan
Smoke test
```

## Safe Boundaries

```text
No Firebase reads
No Firebase writes
No editing UI
No schedule generation
No current schedule changes
No sync/publish changes
```

## Why This Matters

This converts raw scheduling preferences into owner-reviewable rows. It prepares the Scheduling Engine screen to show useful preference summaries before any scheduling logic is introduced.

## Local Preview Profiles

```text
000101 - Muslim - Day preferred / Night avoided
000202 - Non-Muslim - Admin preferred
000303 - Unknown - Mixed preferred
```

## Next Sprint

Sprint 11F should wire this model into the local Scheduling Engine preview screen only.

Sprint 12 should introduce scheduling rule definitions, still without schedule generation.
