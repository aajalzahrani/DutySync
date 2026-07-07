import type { EmployeeSchedulingProfile } from "./types";
import type {
  SchedulingProfileListRequest,
  SchedulingProfileReadRequest,
  SchedulingProfileStoreAdapter,
} from "./profileStoreContract";
import {
  createReadOnlySchedulingProfileStoreAdapter,
  type SchedulingProfileAdapterOptions,
} from "./profileStoreAdapter";
import { guardSchedulingProfileEnums } from "./profileRuntimeGuards";
import { validateSchedulingProfile } from "./profileValidation";

export interface ReadOnlyProfileDataSource {
  getProfileById(documentId: string): Promise<unknown | null>;
  listProfiles(request: SchedulingProfileListRequest): Promise<unknown[]>;
}

export interface ReadOnlyProfileAdapterShapeOptions extends SchedulingProfileAdapterOptions {
  rejectInvalidRuntimeData?: boolean;
}

function coerceProfileOrNull(
  value: unknown,
  rejectInvalidRuntimeData: boolean,
): EmployeeSchedulingProfile | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const profile = value as EmployeeSchedulingProfile;
  const guards = guardSchedulingProfileEnums(profile);
  const validation = validateSchedulingProfile(profile);

  if (rejectInvalidRuntimeData && (!guards.ok || !validation.isValid)) {
    return null;
  }

  return profile;
}

export function createReadOnlyProfileAdapterFromDataSource(
  dataSource: ReadOnlyProfileDataSource,
  options: ReadOnlyProfileAdapterShapeOptions = {},
): SchedulingProfileStoreAdapter {
  const rejectInvalidRuntimeData = options.rejectInvalidRuntimeData ?? true;

  return createReadOnlySchedulingProfileStoreAdapter(
    {
      async getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
        const raw = await dataSource.getProfileById(request.documentId);
        return coerceProfileOrNull(raw, rejectInvalidRuntimeData);
      },

      async listProfiles(request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
        const rawProfiles = await dataSource.listProfiles(request);

        return rawProfiles
          .map((raw) => coerceProfileOrNull(raw, rejectInvalidRuntimeData))
          .filter((profile): profile is EmployeeSchedulingProfile => Boolean(profile));
      },
    },
    {
      ...options,
      enabled: options.enabled ?? false,
      readOnly: true,
      allowWrites: false,
    },
  );
}
