# Scheduling Local Preview UI Wiring

## Sprint

Sprint 12E/11F - Local Preview UI Wiring.

## What Changed

```text
SchedulingProfileReviewPreviewScreen now has a local-only preview layout.
It still shows a locked screen while schedulingEngineV1 is false.
When the flag is enabled locally, it displays:
- Safety status
- Preference summary
- Preference review rows
- Rule summary
- Rule readiness
```

## Safe Boundaries

```text
No Firebase reads
No Firebase writes
No schedule generation
No optimizer
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
```

## Production Safety

The default feature flag must remain false. With the flag false, the screen remains locked even though the route and owner Profile entry exist.

## Local Testing

For owner-only local preview, temporarily set:

```text
schedulingEngineV1: true
```

Then run:

```text
npx tsc --noEmit
```

Before any production build, restore:

```text
schedulingEngineV1: false
```
