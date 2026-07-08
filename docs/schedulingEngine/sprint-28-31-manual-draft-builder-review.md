# Batch Sprint 28-31 — Manual Draft Builder + Guardrails + Review

## Goal

Enter the core scheduling layer safely by creating a local manual draft builder and review summary.

## Scope

- Create local draft schedule objects.
- Apply manual assignments from preflight candidate pools.
- Block assignment for blocked candidates.
- Allow warning candidates while preserving warnings.
- Prevent duplicate employee assignment on the same date and shift.
- Summarize draft coverage and review status.
- Smoke test coverage.

## Safety

- No Firebase write.
- No UI.
- No auto-scheduler.
- No publish.
- No current schedule behavior changes.
