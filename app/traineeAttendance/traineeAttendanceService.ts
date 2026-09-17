import { httpsCallable } from '../viewAs/guardedFunctions';
import { cloudFunctions } from '../firebaseConfig';
import type {
  TraineeAttendanceAction,
  TraineeAttendancePreview,
  TraineeAttendanceQrBundle,
  TraineeAttendanceSession,
  TraineeAttendanceDayReport,
  TraineeAttendanceTraineeHome,
  TraineeAttendanceTrainerHome,
} from './traineeAttendanceTypes';

const API_NAME = 'traineeAttendanceApi';

async function callAttendance<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const callable = httpsCallable(cloudFunctions, API_NAME);
  const result: any = await callable({ action, ...payload });
  return result?.data as T;
}

export function loadTrainerAttendanceHome(dateKey = '') {
  return callAttendance<TraineeAttendanceTrainerHome>('trainer_home', dateKey ? { dateKey } : {});
}

export function loadTraineeAttendanceHome(dateKey = '') {
  return callAttendance<TraineeAttendanceTraineeHome>('trainee_home', dateKey ? { dateKey } : {});
}

export function requestEarlyLeave(input: {
  dateKey: string;
  sessionId: string;
  reason: string;
  clientRequestId: string;
}) {
  return callAttendance<{ ok: true; idempotent: boolean; session: TraineeAttendanceSession }>('early_leave_request', input);
}

export function cancelEarlyLeaveRequest(input: {
  dateKey: string;
  sessionId: string;
  expectedRequestRevision: number;
  clientRequestId: string;
}) {
  return callAttendance<{ ok: true; idempotent: boolean; session: TraineeAttendanceSession }>('early_leave_cancel', input);
}

export function decideEarlyLeaveRequest(input: {
  dateKey: string;
  sessionId: string;
  expectedRequestRevision: number;
  decision: 'approve' | 'reject';
  clientRequestId: string;
}) {
  return callAttendance<{ ok: true; idempotent: boolean; session: TraineeAttendanceSession }>('early_leave_decide', input);
}

export function issueTraineeAttendanceQrBundle(input: {
  purpose: TraineeAttendanceAction;
  dateKey: string;
  sessionId?: string;
}) {
  return callAttendance<TraineeAttendanceQrBundle>('issue_qr_bundle', input);
}

export function previewTraineeAttendanceQr(qrToken: string, expectedPurpose: TraineeAttendanceAction) {
  return callAttendance<{ confirmationToken: string; preview: TraineeAttendancePreview }>('preview', { qrToken, expectedPurpose });
}

export function confirmTraineeAttendance(confirmationToken: string, clientRequestId: string) {
  return callAttendance<{ ok: true; idempotent: boolean; status: string; session: TraineeAttendanceSession }>('confirm', {
    confirmationToken,
    clientRequestId,
  });
}


export function loadTraineeAttendanceDayReport(dateKey: string) {
  return callAttendance<TraineeAttendanceDayReport>('attendance_report_day', { dateKey });
}

export function correctTraineeAttendance(input: {
  dateKey: string;
  sessionId: string;
  expectedRevision: number;
  checkInAtMs: number;
  checkOutAtMs?: number;
  note: string;
  clientRequestId: string;
}) {
  return callAttendance<{ ok: true; idempotent: boolean; accessReason: string; session: TraineeAttendanceSession }>('attendance_manual_correction', input);
}

export function attendanceActionLabel(action: TraineeAttendanceAction) {
  if (action === 'check_in') return 'Check In';
  if (action === 'check_out') return 'Check Out';
  return 'Early Leave';
}

export function attendanceStatusLabel(status: string) {
  if (status === 'CHECKED_IN') return 'Checked in';
  if (status === 'CHECKED_OUT') return 'Checked out';
  if (status === 'EARLY_LEAVE_APPROVED') return 'Early leave approved';
  return 'Pending';
}

export function formatAttendanceTime(value: string | number | null | undefined) {
  const date = typeof value === 'number' ? new Date(value) : new Date(String(value || ''));
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Riyadh' }).format(date);
}
