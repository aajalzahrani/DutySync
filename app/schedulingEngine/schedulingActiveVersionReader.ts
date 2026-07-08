export interface SchedulingActiveVersionReaderStore {
  getDocument(path: string): Promise<unknown | null>;
}

export interface SchedulingActiveVersionViewModel {
  periodId: string;
  activeVersionId: string | null;
  source: "versioned" | "legacy_fallback";
  schedule: unknown | null;
  missingReason: string | null;
}

export class SchedulingActiveVersionReader {
  constructor(private readonly store: SchedulingActiveVersionReaderStore) {}

  async readActivePeriod(periodId: string): Promise<SchedulingActiveVersionViewModel> {
    const pointer = (await this.store.getDocument(`scheduleActivePeriods/${periodId}`)) as { activeVersionId?: string } | null;
    const activeVersionId = pointer?.activeVersionId ? String(pointer.activeVersionId) : null;

    if (!activeVersionId) {
      return {
        periodId,
        activeVersionId: null,
        source: "legacy_fallback",
        schedule: null,
        missingReason: "Active schedule version pointer is missing.",
      };
    }

    const version = await this.store.getDocument(`scheduleVersions/${activeVersionId}`);
    if (!version) {
      return {
        periodId,
        activeVersionId,
        source: "legacy_fallback",
        schedule: null,
        missingReason: "Active schedule version document is missing.",
      };
    }

    return {
      periodId,
      activeVersionId,
      source: "versioned",
      schedule: version,
      missingReason: null,
    };
  }
}
