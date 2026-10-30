export const EXPECTED_EVENTS_DIAGNOSTIC_UPDATE_ID = '019fb245-f4c0-7c33-ad6c-fad5fe603743';
export const EVENT_DIAGNOSTIC_TRACE_LIMIT = 120;

export type EventDiagnosticAction = 'approve' | 'reject' | 'cancel' | 'follow_up' | 'operation_close' | '';

export type EventDiagnosticTraceEntry = {
  sequence: number;
  at: string;
  event: string;
  action: EventDiagnosticAction;
  detail: string;
};

export type EventDiagnosticRecorder = (
  event: string,
  detail?: string,
  action?: EventDiagnosticAction,
) => void;

export function appendEventDiagnosticTrace(
  current: EventDiagnosticTraceEntry[],
  entry: EventDiagnosticTraceEntry,
) {
  return [...current, entry].slice(-EVENT_DIAGNOSTIC_TRACE_LIMIT);
}
