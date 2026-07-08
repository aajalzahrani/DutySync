# Scheduling Manual QA Checklist

Use a safe future period first.

## Setup

- Open Scheduling Engine as Owner.
- Confirm non-owner accounts cannot open Owner workflow tools.
- Seed/update master data.
- Search and repair at least one Employee Scheduling Profile from Staff Directory.

## Demand and Inputs

- Create a demand plan for a future period.
- Add an availability hard block for one employee/date.
- Add an employee or code exception.
- Add Ramadan override and confirm Unknown religion creates a blocker.

## Analyzer and Draft

- Run Analyzer.
- Resolve profile/demand blockers.
- Generate a draft.
- Confirm hard-blocked employee is not assigned.
- Confirm missing coverage is visible if no candidate exists.
- Acknowledge missing coverage only when intentionally accepted.

## Save and Publish

- Save valid draft.
- Try publish with wrong text and confirm it fails.
- Type `ISSUE SCHEDULE` and publish.
- Confirm active schedule pointer points to new version.

## Rollback

- Open Rollback / Safety.
- Try rollback with wrong text and confirm it fails.
- Type `ROLLBACK SCHEDULE` and confirm previous version is restored.

## Regression

- Confirm current schedule import/sync still works.
- Confirm Home, Schedule Calendar, Dashboard, Requests, Bookings, and Events still open.
