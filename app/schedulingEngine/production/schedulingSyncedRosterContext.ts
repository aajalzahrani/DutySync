import { parsePreviousScheduleRows } from './schedulingPreviousContext';
import type { PreviousScheduleContext, SchedulingShift } from './schedulingBusinessTypes';

export type SyncedRosterUploadSummary = {
  rosterType: 'cc' | 'gc';
  uploadKey: string;
  sourceFile: string;
  startDate: string;
  endDate: string;
  uploadedAtIso: string | null;
};

export type SyncedEmployeeRosterDocument = {
  employeeId: string;
  employeeName?: string;
  shifts?: Record<string, { code?: string; type?: string; label?: string; rosterType?: string } | string | null>;
};

function previousDate(date: string): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function shiftHint(value: unknown): SchedulingShift | null {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized.includes('night')) return 'Night';
  if (normalized.includes('day')) return 'Day';
  return null;
}

export function buildPreviousContextFromSyncedRosters(input: {
  documents: SyncedEmployeeRosterDocument[];
  uploads: SyncedRosterUploadSummary[];
  workforceEmployeeIds: string[];
  scheduleStartDate: string;
  scheduleEndDate: string;
}): PreviousScheduleContext {
  const rows: Array<Record<string, unknown>> = [];
  const usedDates = new Set<string>();

  input.documents.forEach((document) => {
    const row: Record<string, unknown> = {
      employeeId: String(document.employeeId || '').trim(),
      __employeeName: String(document.employeeName || '').trim(),
    };
    Object.entries(document.shifts || {}).forEach(([date, shift]) => {
      const isoDate = String(date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || isoDate >= input.scheduleStartDate) return;
      const raw = typeof shift === 'string' ? shift : shift?.code;
      const type = typeof shift === 'object' && shift ? String(shift.type || '').trim().toUpperCase() : '';
      const label = typeof shift === 'object' && shift ? String(shift.label || '').trim().toUpperCase() : '';
      const explicitCode = String(raw || '').trim();
      const code = explicitCode || (type === 'OFF' || label.includes('OFF DUTY') ? 'OFF' : '');
      if (!code) return;
      row[isoDate] = code;
      usedDates.add(isoDate);
      if (!row.__sheetShift && typeof shift === 'object') row.__sheetShift = shiftHint(shift?.type);
    });
    if (Object.keys(row).some((key) => /^\d{4}-\d{2}-\d{2}$/.test(key))) rows.push(row);
  });

  const sourceStartDate = input.uploads.map((item) => item.startDate).filter(Boolean).sort()[0] || null;
  const sourceEndDates = input.uploads.map((item) => item.endDate).filter(Boolean).sort();
  const sourceEndDate = sourceEndDates[sourceEndDates.length - 1] || null;
  const overlapDetected = Boolean(sourceStartDate && sourceEndDate && sourceStartDate <= input.scheduleEndDate && sourceEndDate >= input.scheduleStartDate);
  const overlapStartDate = overlapDetected && sourceStartDate ? (sourceStartDate > input.scheduleStartDate ? sourceStartDate : input.scheduleStartDate) : null;
  const overlapEndDate = overlapDetected && sourceEndDate ? (sourceEndDate < input.scheduleEndDate ? sourceEndDate : input.scheduleEndDate) : null;
  const uploadedAtValues = input.uploads.map((item) => item.uploadedAtIso || '').filter(Boolean).sort();
  const uploadedAtIso = uploadedAtValues[uploadedAtValues.length - 1] || null;
  const sourceUploadKeys = input.uploads.map((item) => item.uploadKey).filter(Boolean).sort();
  const fingerprint = input.uploads
    .map((item) => `${item.uploadKey}:${item.uploadedAtIso || 'unknown'}`)
    .sort()
    .join('|');
  const labelParts = input.uploads.map((item) => `${item.rosterType.toUpperCase()} ${item.sourceFile || item.uploadKey}`);
  const context = parsePreviousScheduleRows({
    rows,
    workforceEmployeeIds: input.workforceEmployeeIds,
    sourceLabel: `Synced OneDrive schedule - ${labelParts.join(' + ')}`,
  });
  Object.values(context.employees).forEach((employee) => {
    employee.historyConfidence = 'active_schedule';
  });

  return {
    ...context,
    source: 'onedrive_sync',
    sourceFingerprint: fingerprint || null,
    sourceStartDate,
    sourceEndDate,
    sourceUpdatedAt: uploadedAtIso,
    sourceRecordCount: rows.length,
    sourceUploadKeys,
    overlap: overlapDetected ? {
      detected: true,
      overlapStartDate,
      overlapEndDate,
      usedThroughDate: previousDate(input.scheduleStartDate),
      excludedOverlappingDates: true,
    } : null,
    connectedAt: new Date().toISOString(),
  };
}
