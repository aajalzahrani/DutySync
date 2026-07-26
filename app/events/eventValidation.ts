import {
  REASON_REQUIRED_EVENT_TYPES,
  RECOGNIZED_EVENT_TYPES,
  SUPPORT_EVENT_TYPES,
  normalizeEmployeeId,
  normalizeEventType,
} from './eventTypes';
import { addIsoDays, isCanonicalIsoDate } from './eventDateRange';

export type EventDraftInput = {
  employeeId?: any;
  eventType?: any;
  startDate?: any;
  durationDays?: any;
  reason?: any;
  notes?: any;
  code?: any;
  hours?: any;
  shift?: any;
  area?: any;
};

export type EventValidationResult = {
  valid: boolean;
  errors: Record<string, string>;
  normalized?: {
    employeeId: string;
    employeeIdNormalized: string;
    eventType: string;
    startDate: string;
    endDate: string;
    durationDays: number;
    reason: string;
    notes: string;
    code: string;
    hours: number;
    shift: string;
    area: string;
  };
};

export function defaultDurationForEventType(eventType: any) {
  return normalizeEventType(eventType) === 'death_leave' ? 5 : 1;
}

export function validateEventDraft(input: EventDraftInput): EventValidationResult {
  const errors: Record<string, string> = {};
  const employeeId = String(input.employeeId || '').trim();
  const eventType = normalizeEventType(input.eventType);
  const startDate = String(input.startDate || '').trim();
  const durationText = String(input.durationDays ?? '').trim();
  const durationDays = Number(durationText);
  const reason = String(input.reason || '').trim();
  const code = String(input.code || '').trim();
  const hoursText = String(input.hours ?? '').trim();
  const hours = Number(hoursText);

  if (!employeeId) errors.employeeId = 'Choose an employee before saving.';
  if (!RECOGNIZED_EVENT_TYPES.has(eventType)) errors.eventType = 'Choose a recognized Event Type.';
  if (!isCanonicalIsoDate(startDate)) errors.startDate = 'Choose a valid Event date.';
  if (!durationText || !Number.isInteger(durationDays) || durationDays <= 0) errors.durationDays = 'Duration must be a positive whole number.';
  if (REASON_REQUIRED_EVENT_TYPES.has(eventType) && !reason) errors.reason = 'Add a short reason before saving.';
  if (SUPPORT_EVENT_TYPES.has(eventType)) {
    if (!code) errors.code = 'Support code is required.';
    if (!hoursText || !Number.isFinite(hours) || hours <= 0) errors.hours = 'Hours must be a positive number.';
  }

  if (Object.keys(errors).length) return { valid: false, errors };

  return {
    valid: true,
    errors,
    normalized: {
      employeeId,
      employeeIdNormalized: normalizeEmployeeId(employeeId),
      eventType,
      startDate,
      endDate: addIsoDays(startDate, durationDays - 1),
      durationDays,
      reason,
      notes: String(input.notes || '').trim(),
      code,
      hours: SUPPORT_EVENT_TYPES.has(eventType) ? hours : 0,
      shift: String(input.shift || 'day').trim().toLowerCase() || 'day',
      area: String(input.area || 'all').trim().toLowerCase() || 'all',
    },
  };
}
