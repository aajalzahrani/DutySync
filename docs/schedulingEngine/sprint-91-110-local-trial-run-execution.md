# Sprint 91-110 - Local Trial Run Execution v1

## Purpose

Add a larger safe execution layer for scheduling trial runs. This sprint turns structured local input into a read-only trial result and preview view model.

## Safety boundaries

- No Firebase writes.
- No schedule publish.
- No current schedule mutation.
- Save remains locked.
- Publish remains locked.
- Output is read-only and intended for owner review.

## Added

- `schedulingLocalTrialRunExecution.ts`
- `schedulingLocalTrialRunExecutionSmokeTest.ts`

## What it does

- Consumes structured employees, demand requirements, availability blocks, and employee exceptions.
- Produces local assignments.
- Avoids inactive employees.
- Avoids blocked availability.
- Avoids blocking exceptions.
- Keeps warning exceptions visible.
- Tracks coverage gaps.
- Tracks conflict reasons.
- Tracks workload rows.
- Builds a read-only preview view model.

## What it does not do

- It does not save drafts.
- It does not publish schedules.
- It does not write to Firebase.
- It does not alter current schedule behavior.
