# Scheduling Preview Screen Split - Foundation Section

## Sprint

Sprint 24A/24B/24C/24D/24E/24F - Scheduling Preview Screen Split Foundation.

## What This Adds

```text
SchedulingFoundationSection component
Scheduling foundation section model
Scheduling preview screen split audit
Smoke test
Batch Codex review prompt
```

## Why This Exists

The main scheduling preview screen has been growing. This sprint starts extracting foundation/closeout content into a dedicated section so future work can continue safely without making the main screen unmaintainable.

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

## Batch Plan

This is sprint 2 of 3 before the next Codex batch review.
