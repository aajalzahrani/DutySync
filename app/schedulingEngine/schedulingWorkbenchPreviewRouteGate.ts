export type SchedulingWorkbenchPreviewRouteName = "SchedulingRunPreview";

export type SchedulingWorkbenchPreviewGateReason =
  | "owner_only"
  | "preview_disabled"
  | "screen_missing"
  | "safe_read_only_preview";

export interface SchedulingWorkbenchPreviewRouteGateInput {
  isOwner: boolean;
  isReadOnlyPreviewEnabled: boolean;
  hasPreviewScreen: boolean;
}

export interface SchedulingWorkbenchPreviewRouteAction {
  routeName: SchedulingWorkbenchPreviewRouteName;
  screenName: "SchedulingRunPreviewScreen";
  params: {
    mode: "read_only_preview";
    canSaveDraft: false;
    canPublish: false;
  };
}

export interface SchedulingWorkbenchPreviewRouteGateResult {
  canEnter: boolean;
  isOwnerOnly: true;
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  label: string;
  description: string;
  disabledReason: string | null;
  reasons: SchedulingWorkbenchPreviewGateReason[];
  action: SchedulingWorkbenchPreviewRouteAction | null;
}

export interface SchedulingWorkbenchPreviewEntryViewModel {
  id: "schedulingRunPreview";
  title: string;
  subtitle: string;
  isVisible: boolean;
  isEnabled: boolean;
  badgeLabel: "Owner only" | "Locked";
  action: SchedulingWorkbenchPreviewRouteAction | null;
}

const PREVIEW_ROUTE_ACTION: SchedulingWorkbenchPreviewRouteAction = {
  routeName: "SchedulingRunPreview",
  screenName: "SchedulingRunPreviewScreen",
  params: {
    mode: "read_only_preview",
    canSaveDraft: false,
    canPublish: false,
  },
};

export function buildSchedulingWorkbenchPreviewRouteGate(
  input: SchedulingWorkbenchPreviewRouteGateInput,
): SchedulingWorkbenchPreviewRouteGateResult {
  const reasons: SchedulingWorkbenchPreviewGateReason[] = ["safe_read_only_preview"];
  let disabledReason: string | null = null;

  if (!input.isOwner) {
    reasons.push("owner_only");
    disabledReason = "Only owners can open the scheduling preview.";
  }

  if (!input.isReadOnlyPreviewEnabled) {
    reasons.push("preview_disabled");
    disabledReason = disabledReason ?? "Scheduling preview is disabled.";
  }

  if (!input.hasPreviewScreen) {
    reasons.push("screen_missing");
    disabledReason = disabledReason ?? "Scheduling preview screen is not registered.";
  }

  const canEnter = input.isOwner && input.isReadOnlyPreviewEnabled && input.hasPreviewScreen;

  return {
    canEnter,
    isOwnerOnly: true,
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    label: "Open Scheduling Preview",
    description: "Review a read-only scheduling run summary without saving or publishing.",
    disabledReason,
    reasons,
    action: canEnter ? PREVIEW_ROUTE_ACTION : null,
  };
}

export function buildSchedulingWorkbenchPreviewEntry(
  input: SchedulingWorkbenchPreviewRouteGateInput,
): SchedulingWorkbenchPreviewEntryViewModel {
  const gate = buildSchedulingWorkbenchPreviewRouteGate(input);

  return {
    id: "schedulingRunPreview",
    title: "Scheduling Preview",
    subtitle: gate.disabledReason ?? gate.description,
    isVisible: input.isOwner,
    isEnabled: gate.canEnter,
    badgeLabel: gate.canEnter ? "Owner only" : "Locked",
    action: gate.action,
  };
}
