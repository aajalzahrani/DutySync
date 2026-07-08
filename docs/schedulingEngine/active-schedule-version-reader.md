# Active Schedule Version Reader

Status: read-only adapter added.

Read order:
1. `scheduleActivePeriods/{periodId}`
2. `scheduleVersions/{versionId}`

If the pointer or version is missing, the adapter returns `legacy_fallback` so existing schedule screens can keep using legacy data until migration is intentionally wired.
