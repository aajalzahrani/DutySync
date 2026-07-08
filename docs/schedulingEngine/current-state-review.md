# Scheduling Engine Current State Review

Status: Sprint 0B review against the locked real scheduling contract.
Input reviewed from uploaded archive: DutySync_scheduling_engine_review_20260708-094659.zip.
Scope: Review only. No production behavior change.

## High-Level Finding

The project already contains a large schedulingEngine domain with many safety gates, smoke tests, local-only models, dry-run save/publish boundaries, and owner trial work.

The main risk is direction: much of the existing work is named and shaped around Trial, Dry Run, Simulation, Emulator, and Local Preview flows. The approved direction is now Real Scheduling Engine Workflow. Existing safety work should be kept, but the user-facing path should be rebuilt around the real workflow:

1. Settings
2. Employee Profiles
3. Booking / Availability
4. Exceptions
5. Demand
6. Period Overrides
7. Analyzer
8. Draft Scheduler
9. Review Draft
10. Publish

## Files Reviewed

Key files reviewed:

- app/schedulingEngine/features.ts
- app/schedulingEngine/types.ts
- app/schedulingEngine/defaults.ts
- app/schedulingEngine/index.ts
- app/schedulingEngine/smokeTestRegistry.ts
- app/schedulingEngine/realisticOwnerTrialMode/*
- app/schedulingEngine/autoSchedulerDryRun/*
- app/schedulingEngine/publishSafety/*
- app/schedulingEngine/controlledDraftSaveReadiness/*
- app/schedulingEngine/hardGatedDraftWrite/*
- app/schedulingEngine/controlledPublishReadiness/*
- app/OperationsDashboardScreen.tsx
- app/EmployeeManagementScreen.tsx

Note: the uploaded archive flattened some app paths and appears to include the functions package.json as package.json, so full local typecheck/build could not be verified from the archive alone.

## Keep

Keep these pieces because they align with the safety-first real engine direction:

- Employee ID as string concept in types.
- ReligionGroup type: Muslim / Non-Muslim / Unknown.
- ScheduleHomeGroup values:
  - CC_SHIFTS
  - GC_SHIFTS
  - CC_SUPERVISORS
  - GC_SUPERVISORS
  - AMBULATORY
  - RESPIRATORY_EDUCATION
  - RESPIRATORY_ASSISTANT
  - ADMIN
- EmployeeSchedulingProfile as the source for Home Group, role, schedule type, eligibility, deployment, and review status.
- Comments that Staff Directory is identity source and Home Group is a scheduling decision.
- ScheduleGroup model.
- CodeRule model.
- LeaveRequest and CourseRequest models.
- PeriodOverride model with Ramadan support.
- ScheduleWarning type including unknown_religion_for_ramadan and home_group_unassigned.
- isSchedulingEngineExecutionEnabled(): false safety guard.
- Smoke test registry concept.
- Disabled/dry-run persistence safety boundaries.
- Publish readiness guard concepts.
- Rollback/audit planning concepts.
- Read-only Firebase planning concepts.

## Hide / Reclassify

These areas should not be the primary user flow anymore. They should be moved behind Developer Diagnostics or kept as internal safety/reference material:

- realisticOwnerTrialMode
- autoSchedulerDryRun
- dry-run save simulations
- emulator draft IO execution
- local preview/draft lifecycle screens if exposed as main owner workflow
- long technical reports
- phase/codex review history markdown in user-facing routes
- any UI wording that says Simulator, Trial Mode, Dry Run, or Simulation as the main Scheduling Engine experience

Recommended user-facing replacement wording:

- Scheduling Engine
- Draft Scheduler
- Analyzer
- Developer Diagnostics
- Local Safety Check
- Publish Readiness

## Fix Later

These are not Sprint 0 fixes, but should be queued:

1. Rename or wrap Trial/Dry-run user-facing concepts so the product flow feels real.
2. Add a Workbench Shell with the approved cards.
3. Add explicit Status model for each workbench card:
   - Not Started
   - Setup Needed
   - Needs Review
   - Ready
   - Blocked
   - Disabled
4. Add a contract type for Demand / Coverage Requirements if current coverage target models do not fully match the approved demand shape.
5. Add Code Exceptions model if not already represented separately from general code rules.
6. Add Employee Exceptions model or a clear adapter into EmployeeSchedulingProfile.eligibility.
7. Separate Developer Diagnostics from owner daily workflow.
8. Reduce barrel export risk in app/schedulingEngine/index.ts after features stabilize. It currently exports a very large surface area.
9. Confirm the actual root package.json scripts from the project, because the uploaded package.json appears to be functions package.json.

## Remove Later

Do not delete now.

Candidates for later cleanup after the real workflow is stable:

- obsolete phase markdown files
- old Codex review prompts that are no longer relevant
- redundant local preview models
- duplicate smoke tests for replaced flows
- unused simulator/trial naming after diagnostics migration

Removal should happen only after grep/import verification and a clean typecheck.

## Blocked / Needs Confirmation

The archive was enough for review, but not enough to safely modify and verify the app end-to-end because:

- Root package.json scripts were not available in the archive; package.json appears to be from functions.
- Some expected files from the requested list were not present in the extracted archive, likely due path flattening or missing files:
  - AdminDashboardScreen.tsx
  - ScheduleScreen.tsx
  - full docs/schedulingEngine path
- Full typecheck cannot be trusted from the archive alone.
- Full smoke test cannot be run without the real project install context.

## Recommended Next Sprint

Proceed with Sprint 1: Real Scheduling Workbench Shell.

Sprint 1 should be UI shell only and must not add scheduler logic, Firebase writes, importers, auto-scheduling, or publish behavior.

Required cards:

1. Settings
2. Employee Profiles
3. Booking / Availability
4. Exceptions
5. Demand
6. Period Overrides
7. Analyzer
8. Draft Scheduler
9. Review Draft
10. Publish

Publish card must be Disabled.
Draft Scheduler must be Disabled or Setup Needed until Settings, Profiles, Booking, Exceptions, Period Overrides, and Demand are ready.
Analyzer can be Setup Needed until prerequisite data exists.

## Sprint 0B Verdict

PASS WITH FIXES.

The safety layer is strong, but the product direction must be corrected before adding more scheduling behavior. The next safe move is a real Workbench Shell plus hiding/reclassifying trial/dry-run technical UI as Developer Diagnostics.
