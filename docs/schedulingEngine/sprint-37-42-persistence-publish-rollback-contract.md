# Batch Sprint 37-42 — Persistence, Publish, and Rollback Contracts

## Goal

Prepare the safe contracts required before any draft save or publish implementation.

## Scope

- Draft persistence artifact contract.
- Draft-only save readiness decision.
- Publish preflight contract.
- Rollback readiness contract.
- Smoke test coverage.

## Safety

- No Firebase write.
- No UI.
- No live publish.
- `canPublish` is intentionally hard-disabled.
- No current schedule behavior changes.
