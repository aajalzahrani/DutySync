import type { LoadStatsGroupSummary } from '../../loadStats/loadStatsTypes';

export type CoverageShiftKey = 'day' | 'night';

export type CoverageDay = {
  projectionTotalsAuthoritative?: boolean;
  availableCodeKeys?: {day:string[];night:string[]};
  detailsScope?: 'managed' | 'acting' | 'operational';
  date: string;
  activeShift: CoverageShiftKey;
  dayShift: number;
  nightShift: number;
  ccDay: number;
  ccNight: number;
  gcDay: number;
  gcNight: number;
  erDay: number;
  erNight: number;
  activePftClinic: number;
  activePrClinic: number;
  activeBronchoscopyClinic: number;
  activeAmbulatoryClinic: number;
  racdCoordinator: number;
  educator9D: number;
  ccStaff: number;
  gcStaff: number;
  erStaff: number;
  onDutyStaffDay: OnDutyStaffMember[];
  onDutyStaffNight: OnDutyStaffMember[];
  coverageStaff: OnDutyStaffMember[];
  orienteeStaff: OrienteeStaffMember[];
};

export type OnDutyStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  area: string;
  areaLabel?: string;
  category?: string;
  categoryLabel?: string;
  shift: string;
  shiftCode: string;
  shiftLabel?: string;
  date?: string;
  isExcluded?: boolean;
  adjustmentStatus?: 'excluded' | 'manual' | 'transferred';
};

export type OrienteeStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  sourceRosterType?: string;
  sourceCoverageDocId?: string;
  coverageDocumentId?: string;
  orienteeCode: string;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
  sourceShift?: string;
  date?: string;
  sourceSheetName?: string;
  derivedTargetTrainerCode?: string;
  targetResolutionType?: string;
  specialTargetCode?: string;
  orienteeMetadataNumber?: string;
  targetCategory?: string;
  targetDurationHours?: number | null;
  orienteeUnassigned?: boolean;
  shiftCode?: string;
  shiftLabel?: string;
};

export type OrienteeManualAssignment = {
  id?: string;
  date: string;
  status?: string;
  orienteeKey: string;
  orienteeName?: string;
  orienteeCode?: string;
  orienteeEmployeeId?: string;
  orienteeEmployeeIdNormalized?: string;
  sourceArea?: string;
  targetArea?: string;
  targetShift?: string;
  trainerEmployeeId?: string;
  trainerEmployeeIdNormalized?: string;
  trainerName?: string;
  trainerShiftCode?: string;
  trainerArea?: string;
  assignedBy?: string;
  assignedByName?: string;
  assignedAt?: unknown;
};

export type OrienteeDetailRow = {
  key: string;
  orienteeName: string;
  orienteeCode: string;
  sourceArea: string;
  areaLabel: string;
  targetArea: string;
  targetAreaLabel: string;
  targetShift: string;
  targetShiftLabel: string;
  trainerNumber?: string;
  trainerName: string;
  trainerCode: string;
  trainerEmployeeId?: string;
  hasTrainer: boolean;
  status: 'matched' | 'manual' | 'unmatched' | 'unassigned';
  reason: string;
  entry: OrienteeStaffMember;
  manualAssignment?: OrienteeManualAssignment;
};

export type DashboardEventImpact = {
  id: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  startDate: string;
  endDate: string;
  affectedDates: string[];
  shift: string;
  area: string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
  codeChangeSequence?: number;
  operationalRevision?: number;
  createdAt?: unknown;
};

export type StaffAdjustmentDoc = {
  rosterUploadId?: string;
  excluded?: Record<string, Record<string, any>>;
  added?: Record<string, Record<string, any>>;
  transfers?: Record<string, any>;
};

export type SelectedCoverageTile = {
  title: string;
  area: string;
  shift: string;
  value: number;
  ideal: number;
  icon?: string;
  date: string;
  staff: OnDutyStaffMember[];
  allShiftStaff?: OnDutyStaffMember[];
  coverageDay?: CoverageDay;
  orienteeStaff?: OrienteeStaffMember[];
  rosterCount?: number;
  adjustmentDelta?: number;
  loadStats?: LoadStatsGroupSummary | null;
  minimumCoverage?: number;
  needByHours?: number | null;
  finalNeed?: number | null;
  gap?: number | null;
  chairNeed?: number | null;
  needSource?: 'chair_acting' | 'load_stats' | 'unavailable';
  provisional?: boolean;
  pendingReply?: boolean;
  idealLabel?: string;
};

export type CoverageShiftBlock = {
  key: string;
  date: string;
  shift: CoverageShiftKey;
  title: string;
  total: number;
  items: SelectedCoverageTile[];
};

export type CoverageStatusSummary = Readonly<{
  matched: number;
  unmatched: number;
  unassigned: number;
}>;
