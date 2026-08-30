import { normalizeScheduleCode } from '../scheduleCodeContract';
import {
  resolveOperationalCodeIdentity,
  type OperationalCodeIdentity,
  type OperationalCoverageGroup,
  type OperationalShift,
} from './operationalCodeCatalog';

export type OperationalMutationKind = 'remove' | 'move' | 'add' | 'neutral';

export type OperationalAssignment = Readonly<{
  code: string;
  group: OperationalCoverageGroup | '';
  shift: OperationalShift | '';
  isWorking: boolean;
  isOff: boolean;
  isUnavailable: boolean;
  source: 'base' | 'move_event' | 'add_event' | 'remove_event' | 'missing';
  sourceEventId: string;
  identity: OperationalCodeIdentity;
}>;

export type OperationalEventImpactInput = Readonly<{
  id?: unknown;
  eventType?: unknown;
  shift?: unknown;
  area?: unknown;
  originalShiftCode?: unknown;
  newShiftCode?: unknown;
  code?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  codeChangeSequence?: unknown;
}>;

export type OperationalAssignmentConflict = Readonly<{
  code:
    | 'multiple_move_impacts'
    | 'multiple_add_impacts'
    | 'multiple_remove_impacts'
    | 'move_requires_working_base'
    | 'add_requires_nonworking_base'
    | 'target_code_missing'
    | 'target_shift_mismatch';
  eventIds: readonly string[];
}>;

export type EffectiveOperationalAssignmentResult = Readonly<{
  base: OperationalAssignment;
  underlying: OperationalAssignment;
  effective: OperationalAssignment;
  releasedCode: string;
  underlyingReservedCode: string;
  reservedCode: string;
  appliedEventIds: readonly string[];
  suppressedEventIds: readonly string[];
  conflicts: readonly OperationalAssignmentConflict[];
  hasConflict: boolean;
}>;

const REMOVE_EVENT_TYPES = new Set([
  'sick_leave',
  'emergency_leave',
  'annual_leave',
  'death_leave',
  'accompany_leave',
  'absence',
  'booking_leave',
  'eid_alfitr_leave',
  'eid_al_fitr_leave',
  'eid_fitr_leave',
  'eid_aladha_leave',
  'eid_al_adha_leave',
  'eid_adha_leave',
  'national_day_leave',
  'saudi_foundation_day_leave',
  'foundation_day_leave',
  'professional_leave',
  'marriage_leave',
  'paternity_leave',
  'maternity_leave',
  'maternity_extended_leave',
  'business_leave',
  'hajj_leave',
  'unpaid_leave',
]);
const ADD_EVENT_TYPES = new Set(['overtime', 'time_owing']);

function normalizeEventType(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function normalizeShift(value: unknown): OperationalShift | '' {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'day' || shift === 'd') return 'day';
  if (shift === 'night' || shift === 'n') return 'night';
  return '';
}

function normalizeGroup(value: unknown): OperationalCoverageGroup | '' {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'cc' || area === 'critical_care' || area === 'critical care') return 'cc';
  if (area === 'gc' || area === 'general_care' || area === 'general care') return 'gc';
  if (area === 'er' || area === 'cctt_bronch' || area === 'cctt bronch' || area === 'cctt+bronch' || area === 'cctt + bronch') return 'er';
  return '';
}

function eventId(event: OperationalEventImpactInput, index: number) {
  return String(event.id || '').trim() || `event_${index + 1}`;
}

function readMillis(value: unknown) {
  if (!value) return 0;
  const candidate = value as any;
  if (typeof candidate?.toMillis === 'function') return Number(candidate.toMillis()) || 0;
  if (typeof candidate?.seconds === 'number') return Number(candidate.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function eventSortTime(event: OperationalEventImpactInput) {
  return Math.max(readMillis(event.updatedAt), readMillis(event.createdAt));
}

export function operationalMutationKind(eventType: unknown): OperationalMutationKind {
  const type = normalizeEventType(eventType);
  if (REMOVE_EVENT_TYPES.has(type)) return 'remove';
  if (type === 'code_change') return 'move';
  if (ADD_EVENT_TYPES.has(type)) return 'add';
  return 'neutral';
}

export function operationalMutationPrecedence(kind: OperationalMutationKind) {
  if (kind === 'remove') return 300;
  if (kind === 'move') return 200;
  if (kind === 'add') return 100;
  return 0;
}

export function createBaseOperationalAssignment(input: Readonly<{
  code?: unknown;
  group?: unknown;
  shift?: unknown;
  isWorking?: boolean;
  isOff?: boolean;
}>): OperationalAssignment {
  const group = normalizeGroup(input.group);
  const identity = resolveOperationalCodeIdentity(input.code, { sourceGroup: group });
  const shift = normalizeShift(input.shift) || identity.shift;
  const code = normalizeScheduleCode(input.code);
  const isOff = input.isOff === true || identity.classification === 'off' || !code;
  const isWorking = input.isWorking == null ? identity.isWorking : input.isWorking === true;
  return Object.freeze({
    code: code || (isOff ? 'OFF' : ''),
    group: identity.group || group,
    shift,
    isWorking,
    isOff,
    isUnavailable: false,
    source: code || isOff ? 'base' : 'missing',
    sourceEventId: '',
    identity,
  });
}

function eventTarget(event: OperationalEventImpactInput, kind: OperationalMutationKind) {
  const code = kind === 'move'
    ? normalizeScheduleCode(event.newShiftCode || event.code)
    : kind === 'add'
      ? normalizeScheduleCode(event.code || event.newShiftCode)
      : '';
  const group = normalizeGroup(event.area);
  const identity = resolveOperationalCodeIdentity(code, { sourceGroup: group });
  const eventShift = normalizeShift(event.shift);
  const shift = identity.shift || eventShift;
  return { code, group: identity.group || group, shift, eventShift, identity } as const;
}

function deterministicEventOrder<T extends { event: OperationalEventImpactInput; id: string; index: number }>(
  entries: T[],
): T[] {
  return [...entries].sort((left, right) =>
    eventSortTime(right.event) - eventSortTime(left.event)
    || right.id.localeCompare(left.id, 'en')
    || right.index - left.index);
}

function codeChangeSequence(value: unknown) {
  const sequence = Number(value);
  return Number.isInteger(sequence) && sequence > 0 ? sequence : 0;
}

function chronologicalMoveOrder<T extends { event: OperationalEventImpactInput; id: string; index: number }>(
  entries: T[],
): T[] {
  return [...entries].sort((left, right) => {
    const leftSequence = codeChangeSequence(left.event.codeChangeSequence);
    const rightSequence = codeChangeSequence(right.event.codeChangeSequence);
    if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
    if (leftSequence && !rightSequence) return 1;
    if (!leftSequence && rightSequence) return -1;
    return readMillis(left.event.createdAt) - readMillis(right.event.createdAt)
      || eventSortTime(left.event) - eventSortTime(right.event)
      || left.id.localeCompare(right.id, 'en')
      || left.index - right.index;
  });
}

function conflict(
  code: OperationalAssignmentConflict['code'],
  entries: Array<{ id: string }>,
): OperationalAssignmentConflict {
  return Object.freeze({ code, eventIds: Object.freeze(entries.map((entry) => entry.id)) });
}

export function resolveEffectiveOperationalAssignment(input: Readonly<{
  base: OperationalAssignment;
  events: readonly OperationalEventImpactInput[];
  operationalShift?: OperationalShift;
}>): EffectiveOperationalAssignmentResult {
  const relevant = input.events.map((event, index) => ({
    event,
    id: eventId(event, index),
    index,
    kind: operationalMutationKind(event.eventType),
  })).filter((entry) => entry.kind !== 'neutral');

  const moves = chronologicalMoveOrder(relevant.filter((entry) => entry.kind === 'move'));
  const adds = deterministicEventOrder(relevant.filter((entry) => entry.kind === 'add'));
  const removes = deterministicEventOrder(relevant.filter((entry) => entry.kind === 'remove'));
  const conflicts: OperationalAssignmentConflict[] = [];

  if (adds.length > 1) conflicts.push(conflict('multiple_add_impacts', adds));
  if (removes.length > 1) conflicts.push(conflict('multiple_remove_impacts', removes));

  let underlying = input.base;
  const appliedEventIds: string[] = [];
  const suppressedEventIds: string[] = [];
  let releasedCode = '';
  let underlyingReservedCode = '';
  let reservedCode = '';

  if (input.base.isWorking) {
    if (adds.length) {
      conflicts.push(conflict('add_requires_nonworking_base', adds));
      suppressedEventIds.push(...adds.map((entry) => entry.id));
    }

    for (const move of moves) {
      const target = eventTarget(move.event, move.kind);
      if (!target.code) {
        conflicts.push(conflict('target_code_missing', [move]));
        suppressedEventIds.push(move.id);
        continue;
      }
      if (input.operationalShift && target.identity.shift && target.identity.shift !== input.operationalShift) {
        conflicts.push(conflict('target_shift_mismatch', [move]));
        suppressedEventIds.push(move.id);
        continue;
      }
      if (!releasedCode) releasedCode = underlying.isWorking ? underlying.code : input.base.code;
      underlyingReservedCode = target.code;
      reservedCode = target.code;
      underlying = Object.freeze({
        code: target.code,
        group: target.group,
        shift: target.shift || input.operationalShift || underlying.shift || input.base.shift,
        isWorking: true,
        isOff: false,
        isUnavailable: false,
        source: 'move_event',
        sourceEventId: move.id,
        identity: target.identity,
      });
      appliedEventIds.push(move.id);
    }
  } else {
    if (moves.length) {
      conflicts.push(conflict('move_requires_working_base', moves));
      suppressedEventIds.push(...moves.map((entry) => entry.id));
    }

    const add = adds[0];
    if (add) {
      const target = eventTarget(add.event, add.kind);
      if (!target.code) {
        conflicts.push(conflict('target_code_missing', [add]));
        suppressedEventIds.push(add.id);
      } else if (input.operationalShift && target.identity.shift && target.identity.shift !== input.operationalShift) {
        conflicts.push(conflict('target_shift_mismatch', [add]));
        suppressedEventIds.push(add.id);
      } else {
        underlyingReservedCode = target.code;
        reservedCode = target.code;
        underlying = Object.freeze({
          code: target.code,
          group: target.group,
          shift: target.shift || input.operationalShift || input.base.shift,
          isWorking: true,
          isOff: false,
          isUnavailable: false,
          source: 'add_event',
          sourceEventId: add.id,
          identity: target.identity,
        });
        appliedEventIds.push(add.id);
      }
      suppressedEventIds.push(...adds.slice(1).map((entry) => entry.id));
    }
  }

  let effective = underlying;
  if (removes.length) {
    const remove = removes[0];
    if (underlying.isWorking) releasedCode = underlying.code;
    reservedCode = '';
    effective = Object.freeze({
      code: '',
      group: underlying.group,
      shift: normalizeShift(remove.event.shift) || input.operationalShift || underlying.shift,
      isWorking: false,
      isOff: false,
      isUnavailable: true,
      source: 'remove_event',
      sourceEventId: remove.id,
      identity: resolveOperationalCodeIdentity('', { sourceGroup: underlying.group }),
    });
    appliedEventIds.push(remove.id);
    suppressedEventIds.push(...removes.slice(1).map((entry) => entry.id));
  }

  const uniqueApplied = Object.freeze(Array.from(new Set(appliedEventIds)));
  const uniqueSuppressed = Object.freeze(Array.from(new Set(suppressedEventIds.filter((id) => !uniqueApplied.includes(id)))));
  const frozenConflicts = Object.freeze(conflicts);

  return Object.freeze({
    base: input.base,
    underlying,
    effective,
    releasedCode,
    underlyingReservedCode,
    reservedCode,
    appliedEventIds: uniqueApplied,
    suppressedEventIds: uniqueSuppressed,
    conflicts: frozenConflicts,
    hasConflict: frozenConflicts.length > 0,
  });
}
