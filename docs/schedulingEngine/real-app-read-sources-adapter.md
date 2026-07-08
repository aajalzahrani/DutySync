# Real App Read Sources Adapter

## Purpose

`schedulingRealAppReadSourcesAdapter` is the first safe bridge between existing DutySync read models and the local scheduling trial run bridge.

It is intentionally pure TypeScript:

- no Firebase imports
- no Firestore reads
- no Firestore writes
- no publish path
- no draft persistence
- no UI behavior changes

## Input Boundary

The adapter accepts plain records that can be built later from existing app sources:

- employee records
- demand records
- availability records
- exception records

The adapter does not fetch those sources itself. It only normalizes already-provided data into `SchedulingRealDataBridgeInput`.

## Safety Rules

- Employee IDs are preserved as strings, including leading zeros.
- `employeeIdNormalized` is not used as the primary scheduling ID.
- Home Group is read only from explicit scheduling fields such as `schedulingProfile.homeGroup`, not from Department or Section.
- Missing Home Group maps to `UNASSIGNED` and creates a readiness warning.
- Religion is normalized to `Muslim`, `Non-Muslim`, or `Unknown`.
- Unknown religion becomes a blocking issue when Ramadan rules are active.
- Missing demand creates a blocking issue.
- Missing availability or exceptions creates a readiness warning, not a Firebase call.

## Output Boundary

The output has two parts:

- `bridgeInput`: input for the existing read-only real data bridge.
- `readiness`: deterministic issues and counts for owner review.

The bridge remains locked:

- draft save disabled
- publish disabled
- Firebase write disconnected
- current schedule publish disconnected

## Smoke Coverage

`schedulingRealAppReadSourcesAdapterSmokeTest` verifies:

- employee ID string preservation
- Home Group normalization
- religion normalization
- Ramadan unknown-religion blocking readiness
- demand date normalization
- availability and exception mapping
- read-only bridge execution safety
