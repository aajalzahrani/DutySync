# Scheduling Engine Owner Decision Checklist

## Decision 1 â€” Codex Review

Status:

```text
Required now.
```

Approve only if:

```text
npx tsc --noEmit passes.
Codex verdict is PASS or PASS WITH MINOR FIXES.
No Firebase writes.
No Firebase imports in schedulingEngine.
No navigation exposure.
Feature flags false.
```

## Decision 2 â€” Hidden Route

Approve only if:

```text
Codex review passes.
Owner chooses where hidden route lives.
Route is gated by Owner/Admin/ScheduleOwner.
Feature flag remains false by default.
No public menu entry is added.
```

## Decision 3 â€” Firebase Read-only

Approve only if:

```text
Hidden preview is approved.
Firestore rules/read access are reviewed.
Adapter reads only schedulingV1_profiles.
No writes.
No schedulingV1_employees.
```

## Decision 4 â€” Guarded Writes

Approve only if:

```text
Read-only data is verified.
Profile review workflow is approved.
Writes go only to schedulingV1_profiles.
Every write is validated.
Audit metadata is included.
Existing employee collections are not written.
```

## Decision 5 â€” Scheduler Preview

Approve only if:

```text
Profiles are reviewed and clean.
Scheduling settings are approved.
Analyzer is built first.
Draft scheduler is review-only.
No publish behavior is active.
```

## Current Recommendation

```text
Do Codex review now.
Do not start Firebase or navigation changes before review.
```
