export type ScheduleShift = 'day' | 'night' | null;

export type ScheduleCodeClassification = {
  normalizedCode: string;
  recognized: boolean;
  classification: string;
  shift: ScheduleShift;
  area: string | null;
  category: string | null;
  durationHours: number | null;
  isWorking: boolean;
  isOrientee: boolean;
  isLeave: boolean;
  isOutOfService: boolean;
  isNineDuty: boolean;
  isEducationDuty: boolean;
  displayLabel: string;
  timingPolicy?: 'variable' | 'fixed' | 'marker';
  orientee?: ParsedCanonicalOrienteeCode;
};

export type ParsedCanonicalOrienteeCode = {
  isOrientee: boolean;
  normalizedCode: string;
  trainerNumber: string;
  targetArea: string;
  targetShift: string;
  isCrossArea: boolean;
  isUnassigned: boolean;
  valid: boolean;
  canonical: boolean;
  derivedTargetTrainerCode: string;
  targetResolutionType: 'numeric_trainer' | 'special_schedule_code' | 'self_attendance' | 'unassigned' | 'unsupported';
  specialTargetCode: 'AD' | 'DS' | 'PD' | 'BR1' | 'P1' | 'P7' | 'P11' | 'P15' | 'RH1' | 'C1' | '9P' | '9DA' | null;
  orienteeMetadataNumber: string;
  targetCategory: string | null;
  targetDurationHours: number | null;
  selfAttendanceAllowed: boolean;
  warnings: string[];
};

export type OrienteeTrainerTargetInput = {
  orienteeCode?: unknown;
  code?: unknown;
  sourceRosterType?: string;
  sourceRoster?: string;
  sourceArea?: string;
  rosterType?: string;
  sourceSheetName?: string;
  sheetName?: string;
  sourceShift?: string;
};

export type ResolvedOrienteeTrainerTarget = {
  normalizedOrienteeCode: string;
  valid: boolean;
  canonical: boolean;
  sourceRosterType: string;
  sourceShift: string;
  targetArea: string;
  targetShift: string;
  trainerNumber: string;
  derivedTargetTrainerCode: string;
  targetResolutionType: 'numeric_trainer' | 'special_schedule_code' | 'self_attendance' | 'unassigned' | 'unsupported';
  specialTargetCode: 'AD' | 'DS' | 'PD' | 'BR1' | 'P1' | 'P7' | 'P11' | 'P15' | 'RH1' | 'C1' | '9P' | '9DA' | null;
  orienteeMetadataNumber: string;
  targetCategory: string | null;
  targetDurationHours: number | null;
  usedAmbulatoryNightSyntax: boolean;
  selfAttendanceAllowed: boolean;
  warnings: string[];
};

export type AmbulatoryOperationalAssignment = {
  code: string;
  area: 'ambulatory';
  category: 'pft' | 'pr' | 'bronchoscopy' | 'racd';
  shift: 'day';
  durationHours: 9;
  label: string;
  displayLabel: string;
};

export type ScheduleCodeOptions = {
  rosterType?: string;
  sourceRosterType?: string;
  sourceArea?: string;
  currentShift?: string;
  selectedShift?: string;
  sourceShift?: string;
  sourceSheetName?: string;
  sheetName?: string;
};

export const EDUCATION_WEEKEND_MIN_9D_DAYS: 3;
export function normalizeScheduleCode(code: unknown): string;
export function educationWeekendWorkweekDateKeys(dateKey: string): string[];
export function classifyScheduleCode(code: unknown, options?: ScheduleCodeOptions): ScheduleCodeClassification;
export function isEducation9DCode(code: unknown): boolean;
export function isNineDutyCode(code: unknown): boolean;
export function isOrienteeCode(code: unknown): boolean;
export function parseOrienteeCode(code: unknown, context?: ScheduleCodeOptions): ParsedCanonicalOrienteeCode;
export function resolveOrienteeTrainerTarget(context: OrienteeTrainerTargetInput): ResolvedOrienteeTrainerTarget;
export function isOutOfServiceCode(code: unknown): boolean;
export function isCoverageCode(code: unknown, options?: ScheduleCodeOptions): boolean;
export function getShiftForCode(code: unknown, options?: ScheduleCodeOptions): ScheduleShift;
export function getAreaForCode(code: unknown, rosterType?: string): string | null;
export function getDutyDurationHours(code: unknown, options?: ScheduleCodeOptions): number | null;
export function getDisplayLabelForCode(code: unknown, options?: ScheduleCodeOptions): string;
export function getAmbulatoryOperationalAssignments(): readonly AmbulatoryOperationalAssignment[];
export function findFirstOutOfServiceDate(scheduleByDate: Record<string, unknown>): { effectiveDate: string; sourceCode: string } | null;
export function isDateOnOrAfterCutoff(date: string, cutoff: { effectiveDate?: string } | null): boolean;

export type WeekendEducationBridgeDateKeys = {
  thursdayDateKey: string;
  sundayDateKey: string;
};

export function weekendEducationBridgeDateKeys(dateKey: string): WeekendEducationBridgeDateKeys | null;
