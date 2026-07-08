# Sprint 2 — Employee Profiles Readiness Entry

## Goal

Add the first real workflow step under the owner-only Scheduling Engine Workbench:

```text
Scheduling Engine
  -> Employee Profiles
      -> Profile readiness control center
      -> Existing Scheduling Profile Review
```

## Scope

This sprint is a professional UI and workflow package only.

Allowed changes:

- Add a shared real workflow card model.
- Upgrade the Workbench card list to use the shared model.
- Make Employee Profiles the first open step.
- Add an owner-only Employee Profiles readiness screen.
- Link from the readiness screen to the existing Scheduling Profile Review screen.
- Keep all Firebase writes disabled.
- Keep Operations hidden until the idea is validated.

Forbidden changes:

- No production schedule writes.
- No Firebase write adapter activation.
- No auto-scheduler.
- No publish.
- No roster import changes.
- No dashboard entry point.
- No changes to current schedule behavior.

## Owner-only rule

The entry remains restricted to:

```text
roleKey(user.role) === owner
AND canOwnerPreviewSchedulingEngine(ownerOnly) === true
```

Operations access is intentionally deferred.

## Why Employee Profiles first

Employee Profiles are the first real dependency for every later scheduling step:

- Staff Directory identifies employees.
- Scheduling Profile decides Home Group, Role, Schedule Type, and Religion Group.
- Working Areas are suggestions only.
- Unknown religion remains a Ramadan warning.
- Confirmed profiles become the future source for scheduling decisions.

## Safety result

This sprint is still safe because it only adds navigation and readiness UI. It does not write to Firebase, generate draft assignments, publish schedules, or replace the current schedule.
