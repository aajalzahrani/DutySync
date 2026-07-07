# Goal 6A - Emulator Draft IO + Production Draft Save Design + Owner Read Design

## Scope

```text
Emulator-only create/read/list/version functions behind explicit test-only override
Production draft save design only
Owner draft read/list/version design only
Preview section
Smoke test
```

## Safety

```text
Production writes disabled
Production reads disabled
Visible Save button disabled
Approval disabled
Assignments disabled
Workspace mutation disabled
Publish disabled
```

## Emulator IO

The emulator IO functions can only attempt Firestore when:
```text
db is provided
explicitTestOnly is true
useEmulatorOnly is true
operation-specific allow flag is true
```

Default path remains blocked.

## Production

Production draft save and owner read are design-only and disabled.
