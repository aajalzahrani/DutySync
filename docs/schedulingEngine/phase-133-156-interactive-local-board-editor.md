# Phase Patch 133-156 - Interactive Local Board Editing UI

## Scope

This phase adds local-only interactive preview editing.

```text
Local editor state
Local reducer
Add preview placement
Remove preview placement
Clear preview placements
Duplicate same-day prevention
Eligibility rule check
Merged local board selector
Interactive preview section
Smoke test
```

## Safety

```text
No Firebase SDK import
No Firebase reads
No Firebase writes
No real save
No assignment draft
No employee assignment
No production employee selection
No workspace mutation
No publish
No current schedule behavior changes
```

## Important

The UI buttons only modify React local state in the preview section. They do not create assignments, save drafts, write Firebase, publish, or mutate the real schedule.
