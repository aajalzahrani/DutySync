# Versioned Publish Design

Status: approved versioned publish design.

Planned order for future live publish:
1. Create rollback snapshot.
2. Create `scheduleVersions/{versionId}`.
3. Create publish audit record.
4. Update active pointer only after owner confirms active pointer path.

Approved activation:
- Write `scheduleVersions/{versionId}`.
- Update `scheduleActivePeriods/{periodId}` last.

Legacy readers still exist and are documented as legacy/current read paths. Future screens can move to the active version reader without changing import/sync.
