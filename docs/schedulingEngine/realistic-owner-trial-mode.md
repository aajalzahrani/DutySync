# Realistic Owner Trial Mode

## Scope

This mode allows the owner to try a realistic Scheduling Engine flow in an APK without publishing the final result.

## Trial Flow

```text
Trial Save Draft
Trial Load Draft
Trial Create Version
Trial Owner Review
Trial Publish Simulation
```

## Safety

```text
Production write disabled
Production read disabled
Real publish disabled
Approval execution disabled
Assignments disabled
Workspace mutation disabled
Current schedule mutation disabled
Firebase production access disabled
```

## Publish Simulation

The simulation shows what would change, but it never writes to production and never mutates the current schedule.
