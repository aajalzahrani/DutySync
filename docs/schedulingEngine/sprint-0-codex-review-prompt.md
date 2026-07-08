# Codex Review Prompt - Sprint 0 Scheduling Engine Contract Lock

You are reviewing DutySync / Staff Requests React Native Expo app.

Sprint name:
Sprint 0 - Scheduling Engine Contract Lock + Current State Review

Review only these files:

- docs/schedulingEngine/scheduling-engine-contract.md
- docs/schedulingEngine/current-state-review.md

Goal:
Lock the official real scheduling engine contract and document the current state review against that contract.

Critical rules:

- Do not build the scheduler.
- Do not add auto-scheduling.
- Do not add calculation logic.
- Do not add Book1 importer.
- Do not add Firebase write logic.
- Do not add UI screens.
- Do not modify current schedule behavior.
- Do not modify roster import behavior.
- Do not modify publish behavior.
- Do not write to existing Firebase collections.
- Do not refactor unrelated code.
- Employee ID must remain string-safe.
- Religion must remain Muslim / Non-Muslim / Unknown.
- Unknown religion must be warning / needs review when Ramadan rules apply.

Check:

1. Contract matches the approved real workflow.
2. Staff Directory is identity source only.
3. Scheduling Profile is scheduling decision source.
4. Book1 is migration/helper only.
5. Demand exists as required before Draft Scheduler.
6. Analyzer comes before Draft Scheduler.
7. Draft Scheduler is draft-only and does not mutate current schedule.
8. Publish remains final and requires explicit readiness/approval.
9. Current state review correctly keeps safety layers but flags Trial/Dry-run/Simulation as diagnostics, not main product flow.
10. No code behavior changes are included in this sprint.

Verdict format:

PASS / PASS WITH FIXES / FAIL

Then list blocking issues only. If no blockers, say ready for Sprint 1 - Real Scheduling Workbench Shell.
