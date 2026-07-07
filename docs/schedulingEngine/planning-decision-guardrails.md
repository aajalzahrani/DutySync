# Planning Decision Guardrails + Explanation Layer

## Sprint

Sprint 17A/17B/17C/17D/17E/17F - Planning Decision Guardrails and Explanation Layer.

## What This Adds

```text
Local planning selection snapshot
Candidate explanation model
Planning decision guardrails
Planning decision safety audit
Planning decision preview model
Scheduling Engine preview panel
Smoke test
```

## What It Does

This layer explains candidate/shift signals and shows why actual assignment is still blocked.

## Safe Boundaries

```text
No assignment creation
No assignment draft creation
No workspace mutation
No Firebase reads
No Firebase writes
No schedule publishing
No auto scheduling
No optimizer
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
```

## Guardrails

```text
feature_not_ready
assignment_disabled
firebase_disabled
coverage_targets_missing
owner_review_required
no_publish_path
```

## Why This Matters

This gives the future planner professional explainability before allowing any actual scheduling action.
