export type TraineeAttendanceAction = 'check_in' | 'check_out' | 'early_leave';
export type TraineeAttendanceStatus = 'NOT_CHECKED_IN' | 'CHECKED_IN' | 'CHECKED_OUT' | 'EARLY_LEAVE_APPROVED' | 'AUTO_CHECKED_OUT' | 'ABSENT' | 'EVENT_ADJUSTED';
export type TraineeAttendanceOutcome = 'PENDING' | 'PRESENT' | 'ABSENT' | 'EVENT_ADJUSTED';
export type EarlyLeaveRequestStatus = 'PENDING' | 'APPROVED_WAITING_SCAN' | 'REJECTED' | 'CANCELLED' | 'COMPLETED' | 'EXPIRED';
export type LatenessReviewStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'NOT_LATE';
export type CheckInAttemptStatus = 'NONE' | 'RECEIVED' | 'TECHNICAL_FAILURE' | 'RETRY_REQUIRED' | 'NOT_COMPLETED' | 'COMPLETED';
export type AttendanceVerificationMode = 'DIRECT' | 'QR' | 'RANDOM';
export type AttendanceVerificationMethod = 'DIRECT' | 'QR';

export type AttendanceVerificationSettings = {
  contractVersion?: number;
  mode: AttendanceVerificationMode;
  checkInMode?: AttendanceVerificationMode;
  checkOutMode?: AttendanceVerificationMode;
  qrRequired: boolean;
  revision: number;
  updatedAtMs: number;
  updatedByEmployeeId: string;
  updatedByName: string;
  canManage: boolean;
};


export type TraineeAttendanceBreak = {
  id: string;
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  endReason: string;
  autoEnded: boolean;
};

export type CheckInAttemptSummary = {
  status: CheckInAttemptStatus;
  attemptCount: number;
  lastAttemptAtMs: number;
  lastServerReceivedAtMs: number;
  failureKind: string;
  errorCode: string;
};

export type TraineeAttendanceEventContext = {
  id: string;
  eventType: string;
  eventTypeLabel: string;
  impactKind: string;
  revision: number;
  originalShiftCode: string;
  newShiftCode: string;
  shift: string;
  newShift: string;
  hours: number;
  reason: string;
};

export type EarlyLeaveRequest = {
  status: EarlyLeaveRequestStatus;
  revision: number;
  reason: string;
  requestedAtMs: number;
  requestedByEmployeeId: string;
  decisionAtMs: number;
  decisionByEmployeeId: string;
  decisionByName: string;
  approvedAtMs: number;
  completedAtMs: number;
  cancelledAtMs: number;
};

export type TraineeAttendanceSession = {
  sessionId: string;
  date: string;
  traineeEmployeeId: string;
  traineeName: string;
  area: string;
  shift: string;
  shiftCode: string;
  baseShiftCode: string;
  scheduledStart: string;
  scheduledEnd: string;
  scheduledStartMs: number;
  scheduledEndMs: number;
  lifecycleCutoffMs: number;
  checkInQrOpensAtMs: number;
  checkInQrClosesAtMs: number;
  normalCheckoutOpensAtMs: number;
  normalCheckoutClosesAtMs: number;
  startTime: string;
  endTime: string;
  trainerEmployeeId: string;
  trainerName: string;
  authorityStatus: string;
  selfAttendanceAllowed: boolean;
  attendanceExpected: boolean;
  attendanceOutcome: TraineeAttendanceOutcome;
  status: TraineeAttendanceStatus;
  revision: number;
  checkInAtMs: number;
  checkOutAtMs: number;
  attendanceVerificationMode: AttendanceVerificationMethod | '';
  checkInVerificationPolicy: AttendanceVerificationMode | '';
  checkInVerificationMethod: AttendanceVerificationMethod | '';
  checkOutVerificationPolicy: AttendanceVerificationMode | '';
  checkOutVerificationMethod: AttendanceVerificationMethod | '';
  checkInVerificationRequired?: AttendanceVerificationMethod | '';
  checkOutVerificationRequired?: AttendanceVerificationMethod | '';
  checkInMethod: string;
  checkoutMethod: string;
  autoCheckoutOccurred: boolean;
  autoCheckoutDueAtMs: number;
  autoCheckoutAtMs: number;
  autoCheckoutReason: string;
  breakAllowanceMs: number;
  breakUsedMs: number;
  breakRemainingMs: number;
  breakOnGoing: boolean;
  breakAvailable: boolean;
  activeBreakId: string;
  activeBreakStartedAtMs: number;
  activeBreakAutoEndAtMs: number;
  breaks: TraineeAttendanceBreak[];
  actualLateMinutes: number;
  countedLateMinutes: number;
  latenessReviewStatus: LatenessReviewStatus;
  lateJustification: string;
  latenessReviewedAtMs: number;
  latenessReviewedByEmployeeId: string;
  latenessReviewedByName: string;
  earlyLeaveMinutes: number;
  earlyLeaveNote: string;
  earlyLeaveRequest: EarlyLeaveRequest | null;
  eventContext: TraineeAttendanceEventContext | null;
  eventContexts: TraineeAttendanceEventContext[];
  eventAdjusted: boolean;
  lastManualCorrectionAtMs: number;
  lastManualCorrectionByEmployeeId: string;
  lastManualCorrectionByName: string;
  lastManualCorrectionNote: string;
  checkInAttempt: CheckInAttemptSummary;
};

export type TraineeAttendanceReportSummary = {
  expected: number;
  scheduled: number;
  present: number;
  absent: number;
  autoCheckout: number;
  eventAdjusted: number;
  checkedIn: number;
  completed: number;
  earlyLeave: number;
  pending: number;
  attempted: number;
  technicalFailures: number;
};

export type TraineeAttendanceDayReport = {
  dateKey: string;
  serverNowMs: number;
  accessReason: 'owner' | 'education_9d' | 'employee_8994';
  verificationSettings: AttendanceVerificationSettings;
  attemptMonitorAvailable: boolean;
  attemptMonitorTruncated: boolean;
  summary: TraineeAttendanceReportSummary;
  rows: TraineeAttendanceSession[];
};

export type TraineeAttendanceTrainerHome = {
  dateKey: string;
  serverNowMs: number;
  verificationSettings: AttendanceVerificationSettings;
  sessions: TraineeAttendanceSession[];
};

export type PreceptorChangeRequest = {
  id: string; date: string; area: string; shift: string; traineeName: string;
  preceptorName: string; preceptorEmployeeId: string; supervisorName: string;
  reason: string; status: 'available' | 'pending' | 'approved' | 'declined' | 'changed'; decisionReason: string; replacementName: string;
};
export type PreceptorChangeDetails = { request: PreceptorChangeRequest; canDecide: boolean; requiresEventAction?: boolean; eventId?: string;
  candidates: { employeeId: string; employeeName: string; shiftCode: string; shift: string; area: string }[] };

export type TraineeAttendanceTraineeHome = {
  dateKey: string;
  serverNowMs: number;
  verificationSettings: AttendanceVerificationSettings;
  session: TraineeAttendanceSession;
  preceptorChange?: PreceptorChangeRequest | null;
};

export type TraineeAttendanceQrBundle = {
  namespace: 'DSTA1';
  purpose: TraineeAttendanceAction;
  serverNowMs: number;
  actionClosesAtMs: number;
  bundleExpiresAtMs: number;
  tokens: Array<{ token: string; validFromMs: number; expiresAtMs: number }>;
};

export type TraineeAttendancePreview = TraineeAttendanceSession & {
  action: TraineeAttendanceAction;
  serverNow: string;
  serverNowMs: number;
  capturedCheckInAtMs: number;
  requiresLateJustification: boolean;
  confirmationExpiresAtMs: number;
};

export type AttendanceControlTraineeSearchResult = {
  employeeId: string;
  employeeName: string;
  department: string;
  level?: string;
};

export type TraineeAttendanceHistoryRow = {
  sessionId: string;
  date: string;
  traineeEmployeeId: string;
  traineeName: string;
  area: string;
  shift: string;
  shiftCode: string;
  baseShiftCode: string;
  scheduledStartMs: number;
  scheduledEndMs: number;
  checkInAtMs: number;
  checkOutAtMs: number;
  status: TraineeAttendanceStatus;
  attendanceOutcome: TraineeAttendanceOutcome;
  autoCheckoutOccurred: boolean;
  autoCheckoutDueAtMs: number;
  autoCheckoutAtMs: number;
  autoCheckoutReason: string;
  breakAllowanceMs: number;
  breakUsedMs: number;
  breaks: TraineeAttendanceBreak[];
  actualLateMinutes: number;
  countedLateMinutes: number;
  latenessReviewStatus: LatenessReviewStatus;
  lateJustification: string;
  earlyLeaveMinutes: number;
  earlyLeaveNote: string;
  eventContext: TraineeAttendanceEventContext | null;
  eventAdjusted: boolean;
  notes: string;
};

export type TraineeAttendanceHistorySummary = {
  scheduledShifts: number;
  present: number;
  absent: number;
  autoCheckouts: number;
  eventAdjustedShifts: number;
  attendedShifts: number;
  lateOccurrences: number;
  actualLateMinutes: number;
  acceptedLateness: number;
  rejectedLateness: number;
  pendingLateness: number;
  countedLateMinutes: number;
  earlyLeaveOccurrences: number;
  earlyLeaveMinutes: number;
};

export type TraineeAttendanceHistoryReport = {
  ok: true;
  accessReason: 'owner' | 'education_9d' | 'employee_8994';
  employeeId: string;
  fromDate: string;
  toDate: string;
  spanDays: number;
  summary: TraineeAttendanceHistorySummary;
  rows: TraineeAttendanceHistoryRow[];
};
