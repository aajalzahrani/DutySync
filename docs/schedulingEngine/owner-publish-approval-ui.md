# Owner Publish Approval UI

Status: UI contract updated for live issue when all gates pass.

The owner approval UI contract displays:
- Selected draft summary.
- Date range.
- Target path.
- Rollback readiness.
- Audit preview.
- Blockers.

The publish action remains locked unless all gates pass. When ready, the primary action is `Issue Schedule` and the warning says the schedule will be issued through the approved versioned publish path.
