# Batch Sprint 43-47 — Scheduling Run Package Preview Integration

## Goal

Create one local preview package that connects the safe scheduling engine layers into a single owner-review result.

## Scope

- Feasibility analyzer.
- Draft preflight.
- Local auto-fill.
- Draft review.
- Conflict detection.
- Workload summary.
- Draft persistence decision.
- Publish preflight contract.
- One smoke test for a warning-ready package and a blocked package.

## Safety

- No Firebase write.
- No publish execution.
- No current schedule mutation.
- No production data migration.
- `canPublish` remains hard-disabled.
- The output is a preview package only.

## Next Step

Connect this package to the owner-only workbench preview UI with read-only output and explicit save/publish locks.
