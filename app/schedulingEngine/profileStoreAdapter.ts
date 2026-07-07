import { SCHEDULING_FEATURES } from "./features";
import type { EmployeeSchedulingProfile } from "./types";
import type {
  SchedulingProfileListRequest,
  SchedulingProfileReadRequest,
  SchedulingProfileStoreAdapter,
  SchedulingProfileWritePayload,
} from "./profileStoreContract";

export class SchedulingProfileStoreDisabledError extends Error {
  constructor(operation: string) {
    super(`Scheduling profile store is disabled. Operation blocked: ${operation}`);
    this.name = "SchedulingProfileStoreDisabledError";
  }
}

export class ReadOnlySchedulingProfileStoreError extends Error {
  constructor(operation: string) {
    super(`Scheduling profile store is read-only. Write operation blocked: ${operation}`);
    this.name = "ReadOnlySchedulingProfileStoreError";
  }
}

export interface SchedulingProfileAdapterOptions {
  enabled?: boolean;
  readOnly?: boolean;
  allowWrites?: boolean;
}

export interface SchedulingProfileAdapterRuntime {
  adapter: SchedulingProfileStoreAdapter;
  options: Required<SchedulingProfileAdapterOptions>;
}

export const DEFAULT_SCHEDULING_PROFILE_ADAPTER_OPTIONS: Required<SchedulingProfileAdapterOptions> = {
  enabled: SCHEDULING_FEATURES.schedulingEngineV1,
  readOnly: true,
  allowWrites: false,
};

function resolveOptions(options: SchedulingProfileAdapterOptions = {}): Required<SchedulingProfileAdapterOptions> {
  return {
    ...DEFAULT_SCHEDULING_PROFILE_ADAPTER_OPTIONS,
    ...options,
  };
}

function assertReadAllowed(options: Required<SchedulingProfileAdapterOptions>, operation: string): void {
  if (!options.enabled) {
    throw new SchedulingProfileStoreDisabledError(operation);
  }
}

function assertWriteAllowed(options: Required<SchedulingProfileAdapterOptions>, operation: string): void {
  if (!options.enabled) {
    throw new SchedulingProfileStoreDisabledError(operation);
  }

  if (options.readOnly || !options.allowWrites) {
    throw new ReadOnlySchedulingProfileStoreError(operation);
  }
}

export function createDisabledSchedulingProfileStoreAdapter(): SchedulingProfileStoreAdapter {
  return {
    async getProfile(_request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
      throw new SchedulingProfileStoreDisabledError("getProfile");
    },

    async listProfiles(_request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
      throw new SchedulingProfileStoreDisabledError("listProfiles");
    },

    async saveProfile(_payload: SchedulingProfileWritePayload): Promise<void> {
      throw new SchedulingProfileStoreDisabledError("saveProfile");
    },

    async saveProfiles(_payloads: SchedulingProfileWritePayload[]): Promise<void> {
      throw new SchedulingProfileStoreDisabledError("saveProfiles");
    },
  };
}

export function createReadOnlySchedulingProfileStoreAdapter(
  readAdapter: Pick<SchedulingProfileStoreAdapter, "getProfile" | "listProfiles">,
  options: SchedulingProfileAdapterOptions = {},
): SchedulingProfileStoreAdapter {
  const resolved = resolveOptions({
    ...options,
    readOnly: true,
    allowWrites: false,
  });

  return {
    async getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
      assertReadAllowed(resolved, "getProfile");
      return readAdapter.getProfile(request);
    },

    async listProfiles(request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
      assertReadAllowed(resolved, "listProfiles");
      return readAdapter.listProfiles(request);
    },

    async saveProfile(_payload: SchedulingProfileWritePayload): Promise<void> {
      assertWriteAllowed(resolved, "saveProfile");
    },

    async saveProfiles(_payloads: SchedulingProfileWritePayload[]): Promise<void> {
      assertWriteAllowed(resolved, "saveProfiles");
    },
  };
}

export function createGuardedSchedulingProfileStoreAdapter(
  adapter: SchedulingProfileStoreAdapter,
  options: SchedulingProfileAdapterOptions = {},
): SchedulingProfileStoreAdapter {
  const resolved = resolveOptions(options);

  return {
    async getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
      assertReadAllowed(resolved, "getProfile");
      return adapter.getProfile(request);
    },

    async listProfiles(request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
      assertReadAllowed(resolved, "listProfiles");
      return adapter.listProfiles(request);
    },

    async saveProfile(payload: SchedulingProfileWritePayload): Promise<void> {
      assertWriteAllowed(resolved, "saveProfile");
      return adapter.saveProfile(payload);
    },

    async saveProfiles(payloads: SchedulingProfileWritePayload[]): Promise<void> {
      assertWriteAllowed(resolved, "saveProfiles");
      return adapter.saveProfiles(payloads);
    },
  };
}

export function createInMemorySchedulingProfileStoreAdapter(
  initialProfiles: EmployeeSchedulingProfile[] = [],
  options: SchedulingProfileAdapterOptions = {},
): SchedulingProfileStoreAdapter {
  const resolved = resolveOptions(options);
  const profilesById = new Map<string, EmployeeSchedulingProfile>();

  initialProfiles.forEach((profile) => {
    profilesById.set(profile.employeeId, profile);
  });

  const rawAdapter: SchedulingProfileStoreAdapter = {
    async getProfile(request: SchedulingProfileReadRequest): Promise<EmployeeSchedulingProfile | null> {
      return profilesById.get(request.documentId) ?? null;
    },

    async listProfiles(request: SchedulingProfileListRequest): Promise<EmployeeSchedulingProfile[]> {
      let profiles = Array.from(profilesById.values());

      if (request.employeeIds && request.employeeIds.length > 0) {
        const wanted = new Set(request.employeeIds);
        profiles = profiles.filter((profile) => wanted.has(profile.employeeId));
      }

      if (request.reviewStatus) {
        profiles = profiles.filter((profile) => profile.reviewStatus === request.reviewStatus);
      }

      if (request.homeGroup) {
        profiles = profiles.filter((profile) => profile.homeGroup === request.homeGroup);
      }

      if (request.limit !== undefined) {
        profiles = profiles.slice(0, request.limit);
      }

      return profiles;
    },

    async saveProfile(payload: SchedulingProfileWritePayload): Promise<void> {
      profilesById.set(payload.documentId, payload.profile);
    },

    async saveProfiles(payloads: SchedulingProfileWritePayload[]): Promise<void> {
      payloads.forEach((payload) => {
        profilesById.set(payload.documentId, payload.profile);
      });
    },
  };

  return createGuardedSchedulingProfileStoreAdapter(rawAdapter, resolved);
}
