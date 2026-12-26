export type EventRole = 'owner' | 'operation' | 'line_manager' | 'supervisor' | string;
export type EventShift = 'day' | 'night' | string;
export type EventArea = 'all' | 'cc' | 'gc' | 'er' | 'cctt_bronch' | 'ambulatory' | 'admin' | 'education' | 'other' | string;

export type StoredEventStatus =
  | 'pending_operation_review'
  | 'approved_schedule_pending_update'
  | 'rejected_schedule_pending_update'
  | 'pending_line_manager_approval'
  | 'line_manager_approved'
  | 'line_manager_rejected'
  | 'rejected_by_operation'
  | 'schedule_updated_pending_line_manager_followup'
  | 'schedule_updated_pending_operation_closure'
  | 'schedule_updated_pending_line_manager_closure'
  | 'line_manager_followup_completed'
  | 'operation_closed'
  | 'line_manager_closed'
  | 'cancelled'
  | 'canceled';

export type PresentationStatus =
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'closed'
  | 'unknown';

export type EventSection = 'events' | 'pending' | 'review' | 'upcoming' | 'history';
export type EventRangePreset = 'today' | 'this_week' | 'next_7' | 'next_30' | 'this_month' | 'previous_30' | 'custom';

export type EventTraineeCoverageAssignment = {
  itemKey: string;
  date: string;
  orienteeKey: string;
  traineeEmployeeId: string;
  traineeName: string;
  coverageDocumentId: string;
  displacedTrainerEmployeeId: string;
  replacementTrainerEmployeeId: string;
  replacementTrainerName: string;
};
export type EventTypeFilter = 'all' | 'leave' | string;
export type DurationFilter = 'all' | '1' | '2_3' | '4_7' | '8_plus';

export type EventDateRange = {
  startDate: string;
  endDate: string;
  preset: EventRangePreset;
};

export type ShiftEvent = {
  id: string;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  employeeEmail?: string;
  lineManagerId?: string;
  lineManagerName?: string;
  eventType: string;
  eventTypeLabel: string;
  status: StoredEventStatus | string;
  startDate: string;
  endDate: string;
  durationDays: number;
  shift?: EventShift;
  area?: EventArea;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
  codeChangeSequence?: number;
  affectedDates?: string[];
  reason?: string;
  notes?: string;
  affectsCoverage?: boolean;
  requiresOperationApproval?: boolean;
  requiresHrEntry?: boolean;
  hrEntryStatus?: string;
  closurePath?: string;
  source?: string;
  coverageClaimId?: string;
  coverageOpportunityId?: string;
  coverageStartAt?: string;
  coverageEndAt?: string;
  timeBalanceCoverageType?: string;
  coverageLinkMode?: string;
  approvalSource?: string;
  scheduleLinkedAt?: any;
  scheduleLinkedBy?: string;
  scheduleLinkedByName?: string;
  lifecycleAutomationVersion?: string;
  lifecycleDueAt?: string | null;
  lifecycleStage?: string;
  followUpDueDate?: string;
  followUpDueAt?: string;
  followUpCompletedAt?: any;
  followUpCompletedBy?: string;
  followUpCompletedByName?: string;
  autoClosedAt?: any;
  lastAutomatedAction?: string;
  lastAutomatedAt?: any;
  lastAutomatedBy?: string;
  lastAutomatedByName?: string;
  lastAutomatedReason?: string;
  createdAt?: any;
  createdBy?: string;
  createdByName?: string;
  updatedAt?: any;
  updatedByName?: string;
  approvedAt?: any;
  approvedByName?: string;
  rejectedAt?: any;
  rejectedByName?: string;
  lineManagerApprovedAt?: any;
  lineManagerApprovedByName?: string;
  lineManagerRejectedAt?: any;
  lineManagerRejectedByName?: string;
  operationClosedAt?: any;
  operationClosedBy?: string;
  operationClosedByName?: string;
  lineManagerClosedAt?: any;
  lineManagerClosedBy?: string;
  lineManagerClosedByName?: string;
  cancelledAt?: any;
  cancelledByName?: string;
  // Verified sidecar display state; never persisted into shiftEvents.
  administrativeClosureState?: 'closed' | 'review_required';
  operationalRevision?: number;
  amendmentCount?: number;
  lastAmendedAt?: any;
  lastAmendedBy?: string;
  lastAmendedByName?: string;
  traineeCoverageRequired?: boolean;
  traineeCoverageAssignments?: EventTraineeCoverageAssignment[];
};

export type EventFilters = {
  eventType: EventTypeFilter;
  presentationStatus: PresentationStatus | 'all';
  employeeId: string;
  creator: string;
  shift: string;
  area: string;
  duration: DurationFilter;
  includeCancelled: boolean;
  search: string;
};

export type EventDecision = 'approve' | 'reject' | 'cancel';

export type EventDecisionActor = {
  employeeId: string;
  name: string;
  role: EventRole;
};

export type EventDecisionRequest = {
  eventId: string;
  expectedStatus: string;
  expectedRevision?: number;
  decision: EventDecision;
  actor: EventDecisionActor;
  managedEmployeeIds?: string[];
};

export const EVENT_TYPE_OPTIONS = [
  { key: 'sick_leave', label: 'Sick Leave', icon: 'medkit-outline' },
  { key: 'emergency_leave', label: 'Emergency Leave', icon: 'alert-circle-outline' },
  { key: 'annual_leave', label: 'Annual Leave', icon: 'calendar-outline' },
  { key: 'death_leave', label: 'Death Leave', icon: 'ribbon-outline' },
  { key: 'accompany_leave', label: 'Accompany Leave', icon: 'people-outline' },
  { key: 'absence', label: 'Absence', icon: 'person-remove-outline' },
  { key: 'code_change', label: 'Code Change', icon: 'swap-horizontal-outline' },
  { key: 'early_leave', label: 'Early Leave', icon: 'exit-outline' },
  { key: 'late_coming', label: 'Late Coming', icon: 'time-outline' },
  { key: 'overtime', label: 'Overtime', icon: 'add-circle-outline' },
  { key: 'time_owing', label: 'Time Owing', icon: 'hourglass-outline' },
] as const;

export const EVENT_RANGE_PRESET_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'next_7', label: 'Next 7 Days' },
  { key: 'next_30', label: 'Next 30 Days' },
  { key: 'this_month', label: 'This Month' },
  { key: 'previous_30', label: 'Previous 30 Days' },
  { key: 'custom', label: 'Custom' },
] as const;

export const EVENT_AREA_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'cc', label: 'CC' },
  { key: 'gc', label: 'GC' },
  { key: 'ambulatory', label: 'AMB' },
  { key: 'er', label: 'ER' },
  { key: 'admin', label: 'Admin' },
  { key: 'education', label: 'Education' },
  { key: 'other', label: 'Other' },
] as const;

export const EVENT_FILTER_AREA_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'cc', label: 'CC' },
  { key: 'gc', label: 'GC' },
  { key: 'ambulatory', label: 'AMB' },
  { key: 'er', label: 'ER' },
  { key: 'cctt_bronch', label: 'CCTT + Bronch' },
  { key: 'admin', label: 'Admin' },
  { key: 'education', label: 'Education' },
  { key: 'other', label: 'Other' },
] as const;

export const RECOGNIZED_EVENT_TYPES = new Set(EVENT_TYPE_OPTIONS.map((item) => item.key as string));
export const LEAVE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave']);
export const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);

export const ACTIVE_EVENT_IMPACT_STATUSES = new Set([
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
]);

export const DEFAULT_EVENT_FILTERS: EventFilters = {
  eventType: 'all',
  presentationStatus: 'all',
  employeeId: '',
  creator: '',
  shift: 'all',
  area: 'all',
  duration: 'all',
  includeCancelled: false,
  search: '',
};

export function normalizeEmployeeId(value: any) {
  const raw = String(value || '').trim();
  const normalized = raw.replace(/^0+/, '');
  return normalized || (raw ? '0' : '');
}

export function normalizeEventType(value: any) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeEventStatus(value: any) {
  return String(value || '').trim().toLowerCase();
}

export function labelForEventType(value: any) {
  const key = normalizeEventType(value);
  return EVENT_TYPE_OPTIONS.find((item) => item.key === key)?.label || 'Shift Event';
}

export function iconForEventType(value: any) {
  const key = normalizeEventType(value);
  return EVENT_TYPE_OPTIONS.find((item) => item.key === key)?.icon || 'calendar-outline';
}

export function normalizeEvent(id: string, raw: any): ShiftEvent {
  const originalEmployeeId = String(raw?.employeeId || '').trim();
  const startDate = String(raw?.startDate || raw?.date || '').trim();
  const rawDuration = Number(raw?.durationDays);
  return {
    id: String(id || '').trim(),
    employeeId: originalEmployeeId,
    employeeIdNormalized: String(raw?.employeeIdNormalized || normalizeEmployeeId(originalEmployeeId)).trim(),
    employeeName: String(raw?.employeeName || 'Employee').trim(),
    employeeEmail: String(raw?.employeeEmail || '').trim(),
    lineManagerId: String(raw?.lineManagerId || raw?.lineManagerEmployeeId || '').trim(),
    lineManagerName: String(raw?.lineManagerName || '').trim(),
    eventType: normalizeEventType(raw?.eventType),
    eventTypeLabel: String(raw?.eventTypeLabel || labelForEventType(raw?.eventType)).trim(),
    status: String(raw?.status || 'pending_operation_review').trim(),
    startDate,
    endDate: String(raw?.endDate || '').trim(),
    durationDays: Number.isFinite(rawDuration) && rawDuration > 0 ? Math.ceil(rawDuration) : 1,
    shift: String(raw?.shift || '').trim(),
    area: String(raw?.area || '').trim(),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
    codeChangeSequence: Math.max(0, Number(raw?.codeChangeSequence) || 0),
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((item: any) => String(item || '').trim()).filter(Boolean) : [],
    reason: String(raw?.reason || '').trim(),
    notes: String(raw?.notes || '').trim(),
    affectsCoverage: raw?.affectsCoverage !== false,
    requiresOperationApproval: raw?.requiresOperationApproval !== false,
    requiresHrEntry: raw?.requiresHrEntry === true,
    hrEntryStatus: String(raw?.hrEntryStatus || '').trim(),
    closurePath: String(raw?.closurePath || '').trim(),
    source: String(raw?.source || 'app').trim(),
    coverageClaimId: String(raw?.coverageClaimId || '').trim(),
    coverageOpportunityId: String(raw?.coverageOpportunityId || '').trim(),
    coverageStartAt: String(raw?.coverageStartAt || '').trim(),
    coverageEndAt: String(raw?.coverageEndAt || '').trim(),
    timeBalanceCoverageType: String(raw?.timeBalanceCoverageType || '').trim(),
    coverageLinkMode: String(raw?.coverageLinkMode || '').trim(),
    approvalSource: String(raw?.approvalSource || '').trim(),
    scheduleLinkedAt: raw?.scheduleLinkedAt,
    scheduleLinkedBy: String(raw?.scheduleLinkedBy || '').trim(),
    scheduleLinkedByName: String(raw?.scheduleLinkedByName || '').trim(),
    lifecycleAutomationVersion: String(raw?.lifecycleAutomationVersion || '').trim(),
    lifecycleDueAt: raw?.lifecycleDueAt == null ? null : String(raw.lifecycleDueAt).trim(),
    lifecycleStage: String(raw?.lifecycleStage || '').trim(),
    followUpDueDate: String(raw?.followUpDueDate || '').trim(),
    followUpDueAt: String(raw?.followUpDueAt || '').trim(),
    followUpCompletedAt: raw?.followUpCompletedAt,
    followUpCompletedBy: String(raw?.followUpCompletedBy || '').trim(),
    followUpCompletedByName: String(raw?.followUpCompletedByName || '').trim(),
    autoClosedAt: raw?.autoClosedAt,
    lastAutomatedAction: String(raw?.lastAutomatedAction || '').trim(),
    lastAutomatedAt: raw?.lastAutomatedAt,
    lastAutomatedBy: String(raw?.lastAutomatedBy || '').trim(),
    lastAutomatedByName: String(raw?.lastAutomatedByName || '').trim(),
    lastAutomatedReason: String(raw?.lastAutomatedReason || '').trim(),
    createdAt: raw?.createdAt,
    createdBy: String(raw?.createdBy || '').trim(),
    createdByName: String(raw?.createdByName || '').trim(),
    updatedAt: raw?.updatedAt,
    updatedByName: String(raw?.updatedByName || '').trim(),
    approvedAt: raw?.approvedAt,
    approvedByName: String(raw?.approvedByName || '').trim(),
    rejectedAt: raw?.rejectedAt,
    rejectedByName: String(raw?.rejectedByName || '').trim(),
    lineManagerApprovedAt: raw?.lineManagerApprovedAt,
    lineManagerApprovedByName: String(raw?.lineManagerApprovedByName || '').trim(),
    lineManagerRejectedAt: raw?.lineManagerRejectedAt,
    lineManagerRejectedByName: String(raw?.lineManagerRejectedByName || '').trim(),
    operationClosedAt: raw?.operationClosedAt,
    operationClosedBy: String(raw?.operationClosedBy || '').trim(),
    operationClosedByName: String(raw?.operationClosedByName || '').trim(),
    lineManagerClosedAt: raw?.lineManagerClosedAt,
    lineManagerClosedBy: String(raw?.lineManagerClosedBy || '').trim(),
    lineManagerClosedByName: String(raw?.lineManagerClosedByName || '').trim(),
    cancelledAt: raw?.cancelledAt,
    cancelledByName: String(raw?.cancelledByName || '').trim(),
    operationalRevision: Math.max(1, Number(raw?.operationalRevision) || 1),
    amendmentCount: Math.max(0, Number(raw?.amendmentCount) || 0),
    lastAmendedAt: raw?.lastAmendedAt,
    lastAmendedBy: String(raw?.lastAmendedBy || '').trim(),
    lastAmendedByName: String(raw?.lastAmendedByName || '').trim(),
    traineeCoverageRequired: raw?.traineeCoverageRequired === true,
    traineeCoverageAssignments: Array.isArray(raw?.traineeCoverageAssignments)
      ? raw.traineeCoverageAssignments.map((item: any) => ({
          itemKey: String(item?.itemKey || '').trim(),
          date: String(item?.date || '').trim(),
          orienteeKey: String(item?.orienteeKey || '').trim(),
          traineeEmployeeId: String(item?.traineeEmployeeId || '').trim(),
          traineeName: String(item?.traineeName || 'Orientee').trim(),
          coverageDocumentId: String(item?.coverageDocumentId || '').trim(),
          displacedTrainerEmployeeId: String(item?.displacedTrainerEmployeeId || '').trim(),
          replacementTrainerEmployeeId: String(item?.replacementTrainerEmployeeId || '').trim(),
          replacementTrainerName: String(item?.replacementTrainerName || '').trim(),
        })).filter((item: EventTraineeCoverageAssignment) => item.itemKey && item.date && item.replacementTrainerEmployeeId)
      : [],
  };
}
