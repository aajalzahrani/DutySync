# Versioned Publish Design

Status: dry-run design only.

Planned order for future live publish:
1. Create rollback snapshot.
2. Create `scheduleVersions/{versionId}`.
3. Create publish audit record.
4. Update active pointer only after owner confirms active pointer path.

Current blocker:
- No verified active schedule version pointer exists in the current app.
- Current live readers still use `employeeRosters` and `rosterDailyCoverage` directly.

Live publish remains disabled.
