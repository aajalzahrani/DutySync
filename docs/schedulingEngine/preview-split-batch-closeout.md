# Preview Split Batch Closeout

## Sprint

Sprint 25A/25B/25C/25D/25E/25F - Preview Split Batch Closeout and Review Readiness.

## What This Adds

```text
Scheduling preview batch checklist
Scheduling preview batch closeout audit
Scheduling preview batch review model
SchedulingPreviewBatchReviewSection component
Smoke test
Final Codex review prompt update
```

## Batch Covered

```text
Sprint 23 - Coverage target entry UI hardening and section grouping
Sprint 24 - Foundation preview section split
Sprint 25 - Batch closeout and review readiness
```

## Safe Boundaries

```text
No Firebase reads
No Firebase writes
No owner approval action
No assignment draft
No employee assignment
No workspace mutation
No manual planning enablement
No auto scheduler
No optimizer
No publish path
No roster/sync/publish changes
```

## Stop Rule

After this sprint, stop and run Codex review before starting Sprint 26.

## Duplicate Panel Cleanup

Sprint 23-25 initially created split sections additively. The follow-up cleanup makes the split sections canonical and prevents duplicate legacy inline coverage/foundation panels from being shown alongside the new sections.
