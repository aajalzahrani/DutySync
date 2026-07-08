# Sprint 6 — Profile Review Route Source Bridge

## Status
Prepared as a safe read-only bridge.

## Purpose
Connect the Employee Profiles readiness screen to route-provided Profile Review data without adding Firebase writes, scheduling, publish logic, or changing existing Staff Directory behavior.

## What changed
- Added `employeeProfileDataQualityRouteSource.ts`.
- Added `employeeProfileDataQualityRouteSourceSmokeTest.ts`.
- The Employee Profiles screen can now consume route params in this order:
  1. `profileReview` / `review`
  2. `staffDirectoryRows` / `rows`
  3. explicit sample fallback

## Safety boundaries
- Read-only only.
- No Firebase write.
- No scheduler.
- No publish.
- No Dashboard entry.
- Existing fallback remains visible when no real source is provided.

## Validation
Expected smoke count after this sprint: 57.
Expected new smoke test: `employeeProfileDataQualityRouteSource`.
