import {
  buildSchedulingWorkbenchPreviewEntry,
  buildSchedulingWorkbenchPreviewRouteGate,
} from './schedulingWorkbenchPreviewRouteGate';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Scheduling workbench preview button integration smoke test failed: ${message}`);
  }
}

export function runSchedulingWorkbenchPreviewButtonIntegrationSmokeTest(): void {
  const ownerGate = buildSchedulingWorkbenchPreviewRouteGate({
    isOwner: true,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(ownerGate.canEnter, 'Owner should be allowed into read-only scheduling preview.');
  assert(ownerGate.action?.routeName === 'SchedulingRunPreview', 'Owner action should target the preview route.');
  assert(ownerGate.action.params.canSaveDraft === false, 'Preview route must keep draft save locked.');
  assert(ownerGate.action.params.canPublish === false, 'Preview route must keep publish locked.');
  assert(ownerGate.action.params.mode === 'read_only_preview', 'Preview route should use read-only mode.');

  const employeeEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner: false,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  assert(employeeEntry.isVisible === false, 'Non-owner preview entry should not be visible.');
  assert(employeeEntry.isEnabled === false, 'Non-owner preview entry should not be enabled.');
  assert(employeeEntry.action === null, 'Non-owner preview entry should not expose an action.');

  const missingScreenEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner: true,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: false,
  });

  assert(missingScreenEntry.isVisible, 'Owner should still see the locked entry when the screen is missing.');
  assert(missingScreenEntry.isEnabled === false, 'Missing screen entry should be disabled.');
  assert(missingScreenEntry.badgeLabel === 'Locked', 'Missing screen entry should show locked badge.');
}
