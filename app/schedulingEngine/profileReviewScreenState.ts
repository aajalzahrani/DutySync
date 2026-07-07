import {
  buildProfileReviewDataLoaderResult,
  type ProfileReviewDataLoaderInput,
  type ProfileReviewDataLoaderResult,
} from "./profileReviewDataLoader";
import {
  getSchedulingReviewNavigationGate,
  type SchedulingNavigationGateInput,
} from "./navigationGate";

export type SchedulingProfileReviewScreenLoadStatus =
  | "blocked"
  | "ready"
  | "ready_with_loader_errors";

export interface SchedulingProfileReviewScreenState {
  status: SchedulingProfileReviewScreenLoadStatus;
  blockedReason: string | null;
  data: ProfileReviewDataLoaderResult | null;
  warningMessages: string[];
}

export interface BuildSchedulingProfileReviewScreenStateInput extends ProfileReviewDataLoaderInput {
  navigationGate?: SchedulingNavigationGateInput;
}

export async function buildSchedulingProfileReviewScreenState(
  input: BuildSchedulingProfileReviewScreenStateInput,
): Promise<SchedulingProfileReviewScreenState> {
  const gate = getSchedulingReviewNavigationGate(input.navigationGate ?? { role: "Owner" });

  if (!gate.allowed) {
    return {
      status: "blocked",
      blockedReason: gate.reason,
      data: null,
      warningMessages: [],
    };
  }

  const data = await buildProfileReviewDataLoaderResult(input);

  return {
    status: data.errors.length > 0 ? "ready_with_loader_errors" : "ready",
    blockedReason: null,
    data,
    warningMessages: data.errors,
  };
}

export function summarizeSchedulingProfileReviewScreenState(
  state: SchedulingProfileReviewScreenState,
): string {
  if (state.status === "blocked") {
    return `Blocked: ${state.blockedReason ?? "unknown reason"}`;
  }

  const data = state.data;

  if (!data) {
    return "No data loaded.";
  }

  return [
    `Status: ${state.status}`,
    `Mode: ${data.mode}`,
    `Rows: ${data.controllerState.viewModel.counts.total}`,
    `Loaded existing profiles: ${data.loadedExistingProfileCount}`,
    `Skipped profiles: ${data.skippedProfileCount}`,
    `Warnings: ${state.warningMessages.length}`,
  ].join("\n");
}
