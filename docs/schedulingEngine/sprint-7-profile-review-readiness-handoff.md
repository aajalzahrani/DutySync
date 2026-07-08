# Sprint 7 — Profile Review Readiness Handoff

## Purpose

Close the Profile Readiness phase by introducing a typed handoff contract from `SchedulingProfileReview` to `SchedulingEmployeeProfilesReadinessScreen`.

## Scope

This sprint adds a read-only navigation handoff model only.

It does not:

- write to Firebase,
- build schedules,
- publish schedules,
- change current schedule behavior,
- change roster import behavior,
- change Staff Directory ownership.

## Added files

- `app/schedulingEngine/profileReviewReadinessHandoff.ts`
- `app/schedulingEngine/profileReviewReadinessHandoffSmokeTest.ts`

## Contract

The handoff targets:

```ts
SchedulingEmployeeProfilesReadiness
```

and carries:

- `user`,
- `profileReview`,
- `sourceLabel`,
- `handoffSource: "profile_review"`,
- `handoffMode: "readiness_summary"`.

## Why this matters

Sprint 6 made the Employee Profiles readiness screen able to consume Profile Review from route params. Sprint 7 defines the safe producer-side contract so the Profile Review screen can open the readiness summary without depending on sample fallback.

## Next sprint

Sprint 8 should wire the actual visible Profile Review button/action once the current `SchedulingProfileReview` screen file is identified and patched in a small UI-only change.
