# Sprint 111-130 - Real Scheduling Data Bridge v1

## Goal

Create a safe bridge that maps structured app-side scheduling records into the local trial run executor.

## Added

- `schedulingRealDataBridge.ts`
  - maps employee records, demand records, availability blocks, and employee exceptions into `SchedulingLocalTrialRunInput`
  - executes a local read-only trial run
  - builds the preview view model from the local trial result
  - enforces read-only, save-locked, publish-locked safety
- `schedulingRealDataBridgeSmokeTest.ts`
  - validates mapping, employee ID preservation, local execution, preview output, and safety locks

## Safety

This sprint does not add Firebase writes, publish execution, current schedule mutation, or uncontrolled persistence.

## Next

Connect real read sources into this bridge behind owner-only preview mode.
