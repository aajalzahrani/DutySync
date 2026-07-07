# Owner Trial Access Hardening

## Scope

This patch adds defense-in-depth owner access inside `SchedulingProfileReviewPreviewScreen`.

## Why

The Profile screen already controls owner navigation visibility, but the Scheduling Engine screen now also checks owner access directly if reached programmatically.

## Behavior

```text
Owner:
  can view owner preview/trial mode when owner preview flag is enabled

Non-owner/staff:
  sees Owner access required
  cannot reach trial buttons
```

## Safety

```text
schedulingEngineV1 remains false
production write disabled
production read disabled
real publish disabled
approval disabled
assignments disabled
workspace mutation disabled
current schedule mutation disabled
```
