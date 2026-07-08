# Controlled Versioned Publish Implementation

Status: live adapter added with dry-run support.

The adapter validates the planned write order and owner confirmation but does not write live data.

Live publish requires the publish readiness gate, owner approval, `ISSUE SCHEDULE`, rollback snapshot id, and approved paths.

Dry-run remains available through `buildSchedulingVersionedPublishDryRunResult`.
