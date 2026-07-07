# Phase Fix - Engine Index UI/Domain Crossover

## Scope

Codex found that app/schedulingEngine/index.ts re-exported a scheduling preview section registry from UI space.

## Fix

Removed UI preview exports from app/schedulingEngine/index.ts.

## Safety

```text
No behavior change
No Firebase
No assignments
No publish
```
