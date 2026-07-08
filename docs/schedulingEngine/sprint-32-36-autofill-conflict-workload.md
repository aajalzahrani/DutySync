# Batch Sprint 32-36 — Local Auto-Fill + Conflict + Workload Review

## Goal

Add a local-only draft auto-fill layer and review outputs without saving or publishing.

## Scope

- Local deterministic auto-fill v1.
- Candidate priority: eligible before warning.
- Manual assignment guardrails reused by auto-fill.
- Draft conflict detector.
- Draft workload summary.
- Smoke test coverage.

## Safety

- No Firebase write.
- No UI.
- No publish.
- No current schedule behavior changes.
- No production schedule collection writes.
