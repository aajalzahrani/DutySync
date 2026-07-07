import {
  buildSchedulingProfileReview,
  type ExistingProfilesByEmployeeId,
  type ProfileReviewResult,
} from "./profileReview";
import {
  buildProfileReviewViewModel,
  type ProfileReviewFilter,
  type ProfileReviewSort,
  type ProfileReviewViewModel,
} from "./profileReviewViewModel";
import {
  bulkConfirmValidProfiles,
  confirmSchedulingProfile,
  resetSchedulingProfileToReview,
  setProfileHomeGroup,
} from "./profileActions";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import type {
  EmployeeSchedulingProfile,
  SchedulingHomeGroupValue,
} from "./types";

export interface ProfileReviewControllerState {
  rows: StaffDirectoryRow[];
  existingProfiles: ExistingProfilesByEmployeeId;
  review: ProfileReviewResult;
  viewModel: ProfileReviewViewModel;
  lastMessage: string | null;
}

export interface BuildProfileReviewControllerStateOptions {
  filter?: ProfileReviewFilter;
  sort?: ProfileReviewSort;
  searchText?: string;
}

export interface ProfileReviewControllerResult {
  state: ProfileReviewControllerState;
  changed: boolean;
  message: string;
}

function cloneExistingProfiles(
  existingProfiles: ExistingProfilesByEmployeeId = {},
): ExistingProfilesByEmployeeId {
  return {
    ...existingProfiles,
  };
}

function getProfileByEmployeeId(
  state: ProfileReviewControllerState,
  employeeId: string,
): EmployeeSchedulingProfile | undefined {
  const existing = state.existingProfiles[employeeId];

  if (existing) {
    return existing;
  }

  return state.review.items.find((item) => item.employeeId === employeeId)?.profile;
}

function putProfile(
  existingProfiles: ExistingProfilesByEmployeeId,
  profile: EmployeeSchedulingProfile,
): ExistingProfilesByEmployeeId {
  return {
    ...existingProfiles,
    [profile.employeeId]: profile,
  };
}

export function buildProfileReviewControllerState(
  rows: StaffDirectoryRow[],
  existingProfiles: ExistingProfilesByEmployeeId = {},
  options: BuildProfileReviewControllerStateOptions = {},
): ProfileReviewControllerState {
  const review = buildSchedulingProfileReview(rows, existingProfiles);
  const viewModel = buildProfileReviewViewModel(
    review,
    options.filter ?? "needs_action",
    options.sort ?? "priority",
    options.searchText ?? "",
  );

  return {
    rows,
    existingProfiles: cloneExistingProfiles(existingProfiles),
    review,
    viewModel,
    lastMessage: null,
  };
}

export function rebuildProfileReviewControllerState(
  state: ProfileReviewControllerState,
  options: BuildProfileReviewControllerStateOptions = {},
  lastMessage: string | null = state.lastMessage,
): ProfileReviewControllerState {
  const review = buildSchedulingProfileReview(state.rows, state.existingProfiles);
  const viewModel = buildProfileReviewViewModel(
    review,
    options.filter ?? state.viewModel.activeFilter,
    options.sort ?? state.viewModel.sort,
    options.searchText ?? state.viewModel.searchText,
  );

  return {
    ...state,
    review,
    viewModel,
    lastMessage,
  };
}

export function controllerSetHomeGroup(
  state: ProfileReviewControllerState,
  employeeId: string,
  homeGroup: SchedulingHomeGroupValue,
): ProfileReviewControllerResult {
  const profile = getProfileByEmployeeId(state, employeeId);

  if (!profile) {
    return {
      state,
      changed: false,
      message: `Profile not found for employee ${employeeId}.`,
    };
  }

  const result = setProfileHomeGroup(profile, homeGroup);
  const nextProfiles = putProfile(state.existingProfiles, result.profile);
  const nextState = rebuildProfileReviewControllerState(
    {
      ...state,
      existingProfiles: nextProfiles,
    },
    {},
    `Home group updated for ${employeeId}.`,
  );

  return {
    state: nextState,
    changed: true,
    message: nextState.lastMessage ?? "",
  };
}

export function controllerConfirmProfile(
  state: ProfileReviewControllerState,
  employeeId: string,
): ProfileReviewControllerResult {
  const profile = getProfileByEmployeeId(state, employeeId);

  if (!profile) {
    return {
      state,
      changed: false,
      message: `Profile not found for employee ${employeeId}.`,
    };
  }

  const result = confirmSchedulingProfile(profile);

  if (!result.validation.isValid || result.profile.reviewStatus !== "confirmed") {
    return {
      state,
      changed: false,
      message: `Profile ${employeeId} cannot be confirmed yet.`,
    };
  }

  const nextProfiles = putProfile(state.existingProfiles, result.profile);
  const nextState = rebuildProfileReviewControllerState(
    {
      ...state,
      existingProfiles: nextProfiles,
    },
    {},
    `Profile confirmed for ${employeeId}.`,
  );

  return {
    state: nextState,
    changed: true,
    message: nextState.lastMessage ?? "",
  };
}

export function controllerResetProfileToReview(
  state: ProfileReviewControllerState,
  employeeId: string,
): ProfileReviewControllerResult {
  const profile = getProfileByEmployeeId(state, employeeId);

  if (!profile) {
    return {
      state,
      changed: false,
      message: `Profile not found for employee ${employeeId}.`,
    };
  }

  const result = resetSchedulingProfileToReview(profile);
  const nextProfiles = putProfile(state.existingProfiles, result.profile);
  const nextState = rebuildProfileReviewControllerState(
    {
      ...state,
      existingProfiles: nextProfiles,
    },
    {},
    `Profile reset to review for ${employeeId}.`,
  );

  return {
    state: nextState,
    changed: true,
    message: nextState.lastMessage ?? "",
  };
}

export function controllerBulkConfirmReadyProfiles(
  state: ProfileReviewControllerState,
): ProfileReviewControllerResult {
  const profiles = state.review.items.map((item) => item.profile);
  const result = bulkConfirmValidProfiles(profiles);

  if (result.confirmed.length === 0) {
    return {
      state,
      changed: false,
      message: "No profiles are ready to confirm.",
    };
  }

  const nextProfiles = result.confirmed.reduce<ExistingProfilesByEmployeeId>(
    (acc, profile) => putProfile(acc, profile),
    state.existingProfiles,
  );

  const nextState = rebuildProfileReviewControllerState(
    {
      ...state,
      existingProfiles: nextProfiles,
    },
    {},
    `${result.confirmed.length} profile(s) confirmed. ${result.rejected.length} rejected.`,
  );

  return {
    state: nextState,
    changed: true,
    message: nextState.lastMessage ?? "",
  };
}
