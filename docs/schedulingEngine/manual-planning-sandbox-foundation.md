# Manual Planning Sandbox Foundation

## Sprint

Sprint 13A/13B/13C/13D - Manual Planning Sandbox Foundation.

## What This Adds

```text
Planning period model
Shift demand placeholder model
Manual planning eligibility checks
Manual planning sandbox readiness
Smoke test
```

## Safe Boundaries

```text
No automatic schedule generation
No optimizer
No Firebase reads
No Firebase writes
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
No assignment output
```

## Why This Is Safe

This sprint only prepares local-only models for a future manual planning sandbox. It does not assign any employee to any shift.

## Important Behavior

```text
Planning periods are local-only.
Demand cells are placeholders with zero coverage targets.
Coverage targets must be owner-entered later.
Eligibility only returns eligible / needs_owner_review / blocked.
Eligibility does not create assignments.
Ramadan-sensitive profiles remain needs_owner_review.
```

## Next Sprint

Sprint 13E can show sandbox readiness inside the local preview screen.

Do not build auto-scheduling yet.
