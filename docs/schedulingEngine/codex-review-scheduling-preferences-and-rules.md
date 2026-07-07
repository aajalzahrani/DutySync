# Codex Review Request - Scheduling Preferences and Rules

## Scope

Review the safe Scheduling Engine foundation after Sprint 11 and Sprint 12.

## Files to Review

```text
app/schedulingEngine/schedulingPreferences.ts
app/schedulingEngine/schedulingPreferenceDefaults.ts
app/schedulingEngine/schedulingPreferenceValidation.ts
app/schedulingEngine/schedulingPreferenceReviewModel.ts
app/schedulingEngine/schedulingPreferenceLocalPreviewData.ts
app/schedulingEngine/schedulingPreferenceScreenPlan.ts
app/schedulingEngine/schedulingRules.ts
app/schedulingEngine/schedulingRuleDefaults.ts
app/schedulingEngine/schedulingRuleValidation.ts
app/schedulingEngine/schedulingRuleSummary.ts
app/schedulingEngine/schedulingRuleReadiness.ts
app/schedulingEngine/smokeTestRegistry.ts
app/ProfileScreen.tsx
App.tsx
```

## Review Goals

```text
Confirm employeeId remains string-safe and preserves leading zeros.
Confirm religion values are only Muslim / Non-Muslim / Unknown.
Confirm no Firebase writes were introduced.
Confirm no schedule generation was introduced.
Confirm no existing roster/sync/publish behavior changed.
Confirm owner-only Profile entry is safe.
Confirm rules are local-only and coverage targets remain disabled until approval.
```

## Known Intentional Design

```text
Scheduling Engine preview can be enabled locally.
Coverage rules are defined but disabled.
Rules and preferences are models only.
No auto scheduler exists yet.
```

## Please Flag

```text
Any accidental Firebase import or write path.
Any unsafe assumption from Department/Section to schedule home group.
Any enum mismatch, especially Day/Night/Admin/Mixed.
Any type narrowing issue from feature flags as const.
Any screen visibility issue that would expose Scheduling Engine beyond Owner.
```
