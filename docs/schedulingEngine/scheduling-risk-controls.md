# Scheduling Risk Controls

## Access Control

Scheduling Workbench and workflow screens are Owner-only. Non-owner roles cannot open operational scheduling tools.

## Confirmation Controls

Publishing requires exact typed confirmation:

`ISSUE SCHEDULE`

Rollback requires exact typed confirmation:

`ROLLBACK SCHEDULE`

## Data Safety

The new workflow writes only to versioned Scheduling Engine collections. It does not overwrite existing imported schedule collections.

## Draft Safety

Draft save is blocked when hard conflicts exist. Missing coverage must be acknowledged before saving.

## Ramadan Safety

During an active Ramadan override, Unknown religion is a hard readiness blocker for active profiles considered by the scheduling period.

## Rollback Safety

Publish creates a rollback snapshot before the active pointer changes. Versions are not deleted by rollback.
