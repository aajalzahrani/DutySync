# Sprint 8 — Profile Review Readiness Button

## Goal

Add a direct read-only handoff from `SchedulingProfileReviewScreen` to `SchedulingEmployeeProfilesReadinessScreen`.

## Scope

- Adds `View Readiness Summary` action inside Profile Review.
- Uses the Sprint 7 handoff contract.
- Passes the current `controllerState.review` through route params.
- Preserves the current local/sample Profile Review behavior.
- Does not write to Firebase.
- Does not run scheduling.
- Does not publish anything.

## Route handoff

The button opens:

`SchedulingEmployeeProfilesReadiness`

with:

- `profileReview`
- `sourceLabel`
- `handoffSource`
- `handoffMode`
- `user`

## Safety

This sprint is read-only UI wiring only.
