import { classifyScheduleCode, normalizeScheduleCode } from '../scheduleCodeContract';
import { addIsoDateDays } from '../shiftTiming';
import type { RosterItem } from '../useRoster';

export const ACTING_SUPERVISOR_BUFFER_MINUTES = 30;
export const ACTING_SUPERVISOR_CODES = Object.freeze(['DS', 'NS', 'GDS', 'GNS'] as const);

export type ActingSupervisorCode = typeof ACTING_SUPERVISOR_CODES[number];
export type ActingSupervisorArea = 'cc' | 'gc';
export type ActingSupervisorShift = 'DAY' | 'NIGHT';
export type ActingSupervisorPhase = 'pre_shift' | 'active' | 'handover';

export type ActingSupervisorSlot = Readonly<{
  dateKey: string;
  shift: ActingSupervisorShift;
}>;

export type ActingSupervisorAccess = Readonly<{
  employeeId: string;
  employeeName: string;
  code: ActingSupervisorCode;
  area: ActingSupervisorArea;
  sourceRosterType: string;
  assignment: ActingSupervisorSlot;
  nextSlot: ActingSupervisorSlot;
  phase: ActingSupervisorPhase;
  shiftStartsAtIso: string;
  shiftEndsAtIso: string;
  accessStartsAtIso: string;
  expiresAtIso: string;
}>;

type RosterLike = Pick<
  RosterItem,
  'employeeId' | 'employeeIdNormalized' | 'employeeName' | 'date' | 'shiftCode' | 'rosterType' | 'sourceRosterType'
>;

const PHASE_PRIORITY: Record<ActingSupervisorPhase, number> = {
  active: 3,
  pre_shift: 2,
  handover: 1,
};

function normalizeEmployeeId(value: unknown) {
  return String(value || '').trim();
}

function isActingSupervisorCode(value: unknown): value is ActingSupervisorCode {
  return (ACTING_SUPERVISOR_CODES as readonly string[]).includes(normalizeScheduleCode(value));
}

function riyadhTimestamp(dateKey: string, hour: number, minute = 0) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || '').trim());
  if (!match) return Number.NaN;
  // Riyadh is permanently UTC+03:00 and has no daylight-saving transitions.
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hour - 3, minute, 0, 0);
}

function assignmentWindow(dateKey: string, shift: ActingSupervisorShift) {
  const shiftStartsAt = riyadhTimestamp(dateKey, shift === 'DAY' ? 7 : 19);
  const shiftEndsAt = shift === 'DAY'
    ? riyadhTimestamp(dateKey, 19)
    : riyadhTimestamp(addIsoDateDays(dateKey, 1), 7);
  const bufferMs = ACTING_SUPERVISOR_BUFFER_MINUTES * 60_000;
  return {
    shiftStartsAt,
    shiftEndsAt,
    accessStartsAt: shiftStartsAt - bufferMs,
    expiresAt: shiftEndsAt + bufferMs,
  };
}

function nextOperationalSlot(assignment: ActingSupervisorSlot): ActingSupervisorSlot {
  if (assignment.shift === 'DAY') return Object.freeze({ dateKey: assignment.dateKey, shift: 'NIGHT' as const });
  return Object.freeze({ dateKey: addIsoDateDays(assignment.dateKey, 1), shift: 'DAY' as const });
}

function phaseForWindow(nowMs: number, window: ReturnType<typeof assignmentWindow>): ActingSupervisorPhase | null {
  if (!Number.isFinite(window.shiftStartsAt) || nowMs < window.accessStartsAt || nowMs >= window.expiresAt) return null;
  if (nowMs < window.shiftStartsAt) return 'pre_shift';
  if (nowMs < window.shiftEndsAt) return 'active';
  return 'handover';
}

function toCandidate(row: RosterLike, now: Date): ActingSupervisorAccess | null {
  const code = normalizeScheduleCode(row.shiftCode);
  if (!isActingSupervisorCode(code)) return null;

  const sourceRosterType = String(row.sourceRosterType || row.rosterType || '').trim().toLowerCase();
  const classification = classifyScheduleCode(code, {
    rosterType: String(row.rosterType || sourceRosterType || '').trim().toLowerCase(),
    sourceRosterType,
  });
  if (classification.classification !== 'supervisor') return null;

  const area = String(classification.area || '').trim().toLowerCase();
  if (area !== 'cc' && area !== 'gc') return null;

  const shift: ActingSupervisorShift = classification.shift === 'night' ? 'NIGHT' : 'DAY';
  const dateKey = String(row.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;

  const window = assignmentWindow(dateKey, shift);
  const phase = phaseForWindow(now.getTime(), window);
  if (!phase) return null;

  const assignment = Object.freeze({ dateKey, shift });
  return Object.freeze({
    employeeId: normalizeEmployeeId(row.employeeIdNormalized || row.employeeId),
    employeeName: String(row.employeeName || '').trim() || 'Employee',
    code,
    area,
    sourceRosterType,
    assignment,
    nextSlot: nextOperationalSlot(assignment),
    phase,
    shiftStartsAtIso: new Date(window.shiftStartsAt).toISOString(),
    shiftEndsAtIso: new Date(window.shiftEndsAt).toISOString(),
    accessStartsAtIso: new Date(window.accessStartsAt).toISOString(),
    expiresAtIso: new Date(window.expiresAt).toISOString(),
  });
}

export function resolveActingSupervisorAccess(
  rows: readonly RosterLike[] | null | undefined,
  now = new Date(),
): ActingSupervisorAccess | null {
  if (!Array.isArray(rows) || Number.isNaN(now.getTime())) return null;
  const candidates = rows
    .map((row) => toCandidate(row, now))
    .filter(Boolean) as ActingSupervisorAccess[];

  candidates.sort((left, right) => {
    const phaseDelta = PHASE_PRIORITY[right.phase] - PHASE_PRIORITY[left.phase];
    if (phaseDelta) return phaseDelta;
    return Math.abs(new Date(left.shiftStartsAtIso).getTime() - now.getTime())
      - Math.abs(new Date(right.shiftStartsAtIso).getTime() - now.getTime());
  });
  return candidates[0] || null;
}

export function isActingSupervisorSlotAllowed(
  access: ActingSupervisorAccess | null | undefined,
  input: Readonly<{ dateKey: string; shift: string; area: string }>,
) {
  if (!access) return false;
  const area = String(input.area || '').trim().toLowerCase();
  if (area !== access.area) return false;
  const shift = String(input.shift || '').trim().toUpperCase();
  const dateKey = String(input.dateKey || '').trim();
  return [access.assignment, access.nextSlot].some((slot) => slot.dateKey === dateKey && slot.shift === shift);
}

export function actingSupervisorPhaseLabel(phase: ActingSupervisorPhase) {
  if (phase === 'pre_shift') return 'Pre-shift access';
  if (phase === 'handover') return 'Handover window';
  return 'On duty';
}

export function actingSupervisorAreaLabel(area: ActingSupervisorArea) {
  return area === 'gc' ? 'GC' : 'CC';
}

export function actingSupervisorShiftLabel(shift: ActingSupervisorShift) {
  return shift === 'NIGHT' ? 'Night' : 'Day';
}

export function formatActingSupervisorExpiry(access: ActingSupervisorAccess) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Riyadh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(access.expiresAtIso));
}

export function actingSupervisorMinutesRemaining(access: ActingSupervisorAccess, now = new Date()) {
  return Math.max(0, Math.ceil((new Date(access.expiresAtIso).getTime() - now.getTime()) / 60_000));
}
