export type TraineeAttendanceAction = 'check_in' | 'check_out' | 'early_leave';
export type TraineeAttendanceStatus = 'NOT_CHECKED_IN' | 'CHECKED_IN' | 'CHECKED_OUT' | 'EARLY_LEAVE_APPROVED';
export type EarlyLeaveRequestStatus = 'PENDING' | 'APPROVED_WAITING_SCAN' | 'REJECTED' | 'CANCELLED' | 'COMPLETED' | 'EXPIRED';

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
  scheduledStart: string;
  scheduledEnd: string;
  scheduledStartMs: number;
  scheduledEndMs: number;
  checkInQrOpensAtMs: number;
  checkInQrClosesAtMs: number;
  normalCheckoutOpensAtMs: number;
  normalCheckoutClosesAtMs: number;
  startTime: string;
  endTime: string;
  trainerEmployeeId: string;
  trainerName: string;
  authorityStatus: string;
  status: TraineeAttendanceStatus;
  revision: number;
  checkInAtMs: number;
  checkOutAtMs: number;
  checkInMethod: string;
  checkoutMethod: string;
  earlyLeaveMinutes: number;
  earlyLeaveNote: string;
  earlyLeaveRequest: EarlyLeaveRequest | null;
  lastManualCorrectionAtMs: number;
  lastManualCorrectionByEmployeeId: string;
  lastManualCorrectionByName: string;
  lastManualCorrectionNote: string;
};

export type TraineeAttendanceReportSummary = {
  expected: number;
  checkedIn: number;
  completed: number;
  earlyLeave: number;
  pending: number;
};

export type TraineeAttendanceDayReport = {
  dateKey: string;
  serverNowMs: number;
  accessReason: 'owner' | 'education_9d' | 'employee_8994';
  summary: TraineeAttendanceReportSummary;
  rows: TraineeAttendanceSession[];
};

export type TraineeAttendanceTrainerHome = {
  dateKey: string;
  serverNowMs: number;
  sessions: TraineeAttendanceSession[];
};

export type TraineeAttendanceTraineeHome = {
  dateKey: string;
  serverNowMs: number;
  session: TraineeAttendanceSession;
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
};
