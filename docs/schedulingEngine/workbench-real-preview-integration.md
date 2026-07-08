# Workbench Real Preview Integration

This phase connects already-provided app read-source records to the real data bridge through `schedulingRealAppReadSourcesAdapter`.

Safety guarantees:

- owner-only contract
- read-only preview
- draft save locked
- publish locked
- no Firebase imports
- no Firebase writes
- readiness blockers are shown instead of crashing

The integration returns a preview view model with:

- employee count
- demand count
- assigned count from the local trial run
- warnings and blockers
- workload and safety notes from the existing local trial execution

If readiness has blocking issues, no trial package is executed.
