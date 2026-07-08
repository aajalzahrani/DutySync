import {
  buildSchedulingWorkbenchPreviewEntry,
  buildSchedulingWorkbenchPreviewRouteGate,
} from './schedulingWorkbenchPreviewRouteGate';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Scheduling workbench preview route gate smoke test failed: ${message}`);
  }
}

export function runSchedulingWorkbenchPreviewRouteGateSmokeTest(): void {
  const ownerGate = buildSchedulingWorkbenchPreviewRouteGate({
    isOwner: true,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(ownerGate.canEnter, 'Owner should be allowed to enter read-only preview when enabled.');
  assert(ownerGate.action?.routeName === 'SchedulingRunPreview', 'Owner route action should target SchedulingRunPreview.');
  assert(ownerGate.action?.screenName === 'SchedulingRunPreviewScreen', 'Owner route action should target preview screen.');
  assert(ownerGate.action?.params.canSaveDraft === false, 'Route action must keep draft save locked.');
  assert(ownerGate.action?.params.canPublish === false, 'Route action must keep publish locked.');
  assert(ownerGate.canSaveDraft === false, 'Gate must not allow draft save.');
  assert(ownerGate.canPublish === false, 'Gate must not allow publish.');

  const employeeGate = buildSchedulingWorkbenchPreviewRouteGate({
    isOwner: false,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(!employeeGate.canEnter, 'Non-owner should not enter scheduling preview.');
  assert(employeeGate.action === null, 'Blocked gate must not expose a route action.');
  assert(employeeGate.reasons.includes('owner_only'), 'Non-owner gate should include owner_only reason.');

  const disabledGate = buildSchedulingWorkbenchPreviewRouteGate({
    isOwner: true,
    isReadOnlyPreviewEnabled: false,
    hasPreviewScreen: true,
  });

  assert(!disabledGate.canEnter, 'Disabled preview should block owner entry.');
  assert(disabledGate.reasons.includes('preview_disabled'), 'Disabled gate should include preview_disabled reason.');

  const missingScreenGate = buildSchedulingWorkbenchPreviewRouteGate({
    isOwner: true,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: false,
  });

  assert(!missingScreenGate.canEnter, 'Missing screen registration should block owner entry.');
  assert(missingScreenGate.reasons.includes('screen_missing'), 'Missing screen gate should include screen_missing reason.');

  const ownerEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner: true,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(ownerEntry.isVisible, 'Owner entry should be visible.');
  assert(ownerEntry.isEnabled, 'Owner entry should be enabled when gate passes.');
  assert(ownerEntry.action?.params.mode === 'read_only_preview', 'Entry should preserve read-only preview mode.');

  const employeeEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner: false,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(!employeeEntry.isVisible, 'Employee entry should not be visible.');
  assert(!employeeEntry.isEnabled, 'Employee entry should not be enabled.');
}
