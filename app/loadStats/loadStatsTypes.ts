export type LoadStatsShift = 'DAY' | 'NIGHT' | 'CLINIC';

export type LoadStatsSelection = Readonly<{
  dateKey: string;
  shift: LoadStatsShift;
  group: string;
}>;

export type LoadStatsAreaValues = {
  hours?: number;
  actualHours?: number;
  requiredStaff?: number;
  patientCount?: number;
};

export type LoadStatsPersistedData = {
  date?: unknown;
  shift?: unknown;
  group?: unknown;
  areas?: Record<string, LoadStatsAreaValues | null | undefined>;
  totalHours?: unknown;
  totalRequiredStaff?: unknown;
  totalPatients?: unknown;
  updatedAt?: unknown;
  updatedBy?: unknown;
  updatedByName?: unknown;
  [field: string]: unknown;
};

export type LoadStatsGroupSummary = {
  group: string;
  date: string;
  shift: LoadStatsShift;
  totalHours: number;
  totalRequiredStaff: number;
  totalPatients?: number;
  updatedAt?: unknown;
  updatedBy?: string;
  updatedByName?: string;
  areas: Record<string, {
    hours?: number;
    requiredStaff?: number;
    patientCount?: number;
  }>;
};

export type LoadStatsEditableValues = Readonly<Record<string, string>>;

export type LoadStatsReadStatus = 'loading' | 'submitted' | 'not_submitted' | 'error';

type LoadStatsReadBase = {
  selection: LoadStatsSelection;
  documentId: string;
  summary: LoadStatsGroupSummary;
};

export type LoadStatsReadResult =
  | (LoadStatsReadBase & {
      status: 'submitted';
      documentData: LoadStatsPersistedData;
      error: null;
    })
  | (LoadStatsReadBase & {
      status: 'not_submitted';
      documentData: null;
      error: null;
    })
  | (LoadStatsReadBase & {
      status: 'error';
      documentData: null;
      error: Error;
    });

export type LoadStatsActor = Readonly<{
  employeeId?: string;
  email?: string;
  fullName?: string;
  name?: string;
}>;

export type LoadStatsSaveInput = Readonly<{
  selection: LoadStatsSelection;
  areas: readonly string[];
  values: LoadStatsEditableValues;
  ideals: Readonly<Record<string, number>>;
  actor: LoadStatsActor;
}>;

export type LoadStatsSaveResult = Readonly<{
  selection: LoadStatsSelection;
  documentId: string;
}>;
