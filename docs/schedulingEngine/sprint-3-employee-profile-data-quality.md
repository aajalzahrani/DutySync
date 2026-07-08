# Sprint 3 — Employee Profile Data Quality Model

## Status
Ready to apply.

## Purpose
Add a real, reusable data quality model for Employee Scheduling Profiles before Booking, Exceptions, Demand, Analyzer, or Draft Scheduler work begins.

This sprint does not create scheduling logic and does not write to Firebase.

## Scope
Adds:

- `app/schedulingEngine/employeeProfileDataQuality.ts`
- `app/schedulingEngine/employeeProfileDataQualitySmokeTest.ts`
- Barrel export from `app/schedulingEngine/index.ts`
- Smoke registry entry
- This sprint document

## What the model measures

- Total profiles
- Active employees
- Inactive employees
- Confirmed profiles
- Needs review
- Auto mapped
- Ready for Demand
- Blocked for Demand
- Unassigned Home Group
- Unknown religion
- Missing role
- Missing schedule type
- Validation errors
- Validation warnings

## Workflow rules preserved

- Staff Directory remains the identity source.
- Scheduling Profile remains the scheduling decision source.
- Home Group is not inferred from Department or Section.
- Working Areas remain suggestions only.
- Religion stays limited to `Muslim`, `Non-Muslim`, or `Unknown`.
- Unknown religion remains visible because Ramadan rules need review.
- Demand remains blocked until active profiles are confirmed and valid.

## Safety

No Firebase write.
No scheduler.
No publish.
No change to current schedule behavior.
No dashboard entry.
Owner-only entry remains through Profile.

## Required validation

Run:

```powershell
npx tsc --noEmit
npm run scheduling:smoke
```

Expected:

- TypeScript PASS
- Scheduling smoke PASS
- Registered smoke tests increases by 1
