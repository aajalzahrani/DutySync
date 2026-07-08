# Sprint 5 — Real Profile Review Data Adapter

## Goal

Prepare the Employee Profiles readiness screen to consume a real Profile Review source without changing production behavior.

## What changed

- Added `employeeProfileDataQualityAdapter.ts`.
- Added `employeeProfileDataQualityAdapterSmokeTest.ts`.
- Updated the Employee Profiles readiness screen to call the read-only adapter snapshot.
- Kept the current screen on an explicit sample fallback until a live Profile Review source is wired.
- Added smoke coverage for:
  - empty input fallback
  - Staff Directory rows input
  - Profile Review result input

## Safety rules

- No Firebase write.
- No schedule calculation.
- No auto-scheduling.
- No publish.
- No dashboard entry.
- No Staff Directory behavior change.
- Existing sample preview remains a declared fallback, not a hidden simulation.

## Done criteria

- `npx tsc --noEmit` passes.
- `npm run scheduling:smoke` passes.
- Smoke count increases from 55 to 56.
- `employeeProfileDataQualityAdapter` appears in smoke output.
