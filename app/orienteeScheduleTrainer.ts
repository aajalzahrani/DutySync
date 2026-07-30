import {
  normalizeOrienteeAreaKey,
  normalizeOrienteeShiftKey,
  resolveOrienteeTargetContext,
  type OrienteeLike,
} from './orienteeUtils';
import {
  resolveHomeRosterLink,
  type HomeCoverageDocument,
  type HomeOrienteeManualAssignment,
  type HomeOrienteeTrainerSummary,
} from './homeRosterLink';
import { normalizeRosterEmployeeId } from './rosterIdentity';
import type { RosterItem, RosterType } from './useRoster';

const WORK_SHIFT_TYPES = new Set([
  'DAY_SHIFT',
  'NIGHT_SHIFT',
  'SHORT_DAY',
  'ADMIN_DAY',
  'SUPERVISOR_DAY',
  'SUPERVISOR_NIGHT',
]);

export type OrienteeScheduleTrainerInput = {
  employeeId: string;
  isOrientee: boolean;
  item: RosterItem;
  uploadFreshness?: string;
};

export type OrienteeScheduleTrainerResult = HomeOrienteeTrainerSummary & {
  area: string;
  shift: string;
  cacheKey: string;
};

export type OrienteeScheduleTrainerRequest = {
  cacheKey: string;
  coverageDocumentId: string;
  manualDocumentId: string;
  entry: OrienteeLike;
  date: string;
  employeeId: string;
  targetArea: string;
  targetShift: string;
  uploadFreshness: string;
  item: RosterItem;
};

export type OrienteeScheduleTrainerReads = {
  readCoverageDocument: (documentId: string) => Promise<HomeCoverageDocument | null>;
  readManualAssignmentDocument: (documentId: string) => Promise<HomeOrienteeManualAssignment | null>;
};

function normalizedCode(value: unknown) {
  return String(value || '').trim().toUpperCase();
}

function selectedShiftForItem(item: RosterItem) {
  if (item.shiftType === 'NIGHT_SHIFT' || item.shiftType === 'SUPERVISOR_NIGHT') return 'night';
  if (WORK_SHIFT_TYPES.has(item.shiftType)) return 'day';
  return '';
}

function rosterTypeForCoverageArea(area: string, fallback: RosterType): RosterType {
  const normalized = normalizeOrienteeAreaKey(area);
  if (normalized === 'gc') return 'gc';
  if (normalized === 'ambulatory') return 'ambulatory';
  if (normalized === 'admin' || normalized === 'education') return 'admin';
  if (normalized === 'cc' || normalized === 'er') return 'cc';
  return fallback;
}

function entryForRosterItem(item: RosterItem): OrienteeLike {
  return {
    employeeId: item.employeeId,
    employeeIdNormalized: item.employeeIdNormalized,
    employeeName: item.employeeName,
    orienteeCode: item.shiftCode,
    shiftCode: item.shiftCode,
    rosterType: item.rosterType,
    sourceRosterType: item.sourceRosterType || item.rosterType,
    sourceSheetName: item.sourceSheetName,
    sourceShift: item.sourceShift,
    trainerNumber: item.trainerNumber,
    trainerScope: item.trainerScope,
    trainerRosterType: item.trainerRosterType,
    trainerShift: item.trainerShift,
    targetArea: item.targetArea || item.orienteeArea,
    targetShift: item.targetShift,
    derivedTargetTrainerCode: item.derivedTargetTrainerCode,
    targetResolutionType: item.targetResolutionType,
    specialTargetCode: item.specialTargetCode,
    orienteeMetadataNumber: item.orienteeMetadataNumber,
    targetCategory: item.targetCategory,
    targetDurationHours: item.targetDurationHours,
  };
}

export function isOrienteeScheduleWorkItem(item?: RosterItem | null) {
  return !!item && WORK_SHIFT_TYPES.has(item.shiftType);
}

export function shouldCommitOrienteeTrainerResult(input: {
  requestId: number;
  latestRequestId: number;
  requestedDate: string;
  selectedDate: string;
}) {
  return input.requestId === input.latestRequestId
    && input.requestedDate === input.selectedDate;
}

export function orienteeKeyForEntry(
  entry: OrienteeLike,
  date: string,
  targetArea: string,
  targetShift: string,
) {
  const code = normalizedCode(entry.orienteeCode || entry.shiftCode || 'O');
  const person = String(
    entry.employeeIdNormalized || entry.employeeId || entry.employeeName || '',
  ).trim().toLowerCase();
  return [
    String(date || '').trim(),
    normalizeOrienteeAreaKey(targetArea) || 'unknown',
    normalizeOrienteeShiftKey(targetShift) || 'unknown',
    code || 'O',
    person || 'unknown',
  ].join('|');
}

export function orienteeManualDocId(date: string, orienteeKey: string) {
  const safeKey = String(orienteeKey || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120) || 'orientee';
  return `${date}_${safeKey}`;
}

export function buildOrienteeScheduleTrainerRequest(
  input: OrienteeScheduleTrainerInput,
): OrienteeScheduleTrainerRequest | null {
  if (!input.isOrientee || !isOrienteeScheduleWorkItem(input.item)) return null;

  const employeeId = normalizeRosterEmployeeId(input.employeeId);
  if (!employeeId) return null;

  const entry = entryForRosterItem(input.item);
  const selectedShift = selectedShiftForItem(input.item);
  const context = resolveOrienteeTargetContext(
    entry,
    input.item.date,
    selectedShift,
    input.item.rosterType,
  );
  const targetArea = normalizeOrienteeAreaKey(
    context.targetArea || input.item.orienteeArea || input.item.targetArea || input.item.rosterType,
  );
  const targetShift = normalizeOrienteeShiftKey(context.targetShift || selectedShift);
  const key = orienteeKeyForEntry(entry, input.item.date, targetArea, targetShift);
  const uploadFreshness = String(
    input.uploadFreshness
      || input.item.uploadKey
      || input.item.sourceDocId
      || input.item.sourceFile
      || 'unknown',
  ).trim();
  const scheduleFreshness = `${uploadFreshness}:${Number(input.item.scheduleSortTime || 0)}`;
  const cacheKey = [
    employeeId,
    input.item.date,
    normalizedCode(input.item.shiftCode),
    targetArea || 'unknown',
    targetShift || 'unknown',
    scheduleFreshness,
  ].join('|');
  const coverageRosterType = rosterTypeForCoverageArea(targetArea, input.item.rosterType);

  return {
    cacheKey,
    coverageDocumentId: `${input.item.date}_${coverageRosterType}`,
    manualDocumentId: orienteeManualDocId(input.item.date, key),
    entry,
    date: input.item.date,
    employeeId,
    targetArea,
    targetShift,
    uploadFreshness: scheduleFreshness,
    item: input.item,
  };
}

function resolveRequest(
  request: OrienteeScheduleTrainerRequest,
  coverage: HomeCoverageDocument | null,
  manualAssignment: HomeOrienteeManualAssignment | null,
): OrienteeScheduleTrainerResult {
  const resolved = resolveHomeRosterLink({
    employeeId: request.employeeId,
    employeeName: request.item.employeeName,
    isOrientee: true,
    todayShift: request.item,
    date: request.date,
    selectedShift: request.targetShift,
    coverageDocuments: [
      {
        id: `selected_${request.date}`,
        date: request.date,
        rosterType: request.item.rosterType,
        orienteeStaff: [request.entry],
      },
      ...(coverage ? [coverage] : []),
    ],
    manualAssignments: manualAssignment ? [manualAssignment] : [],
  });
  const trainer = resolved.trainer || {
    status: 'not_assigned' as const,
    name: '',
    code: '',
    expectedCode: '',
  };
  return {
    ...trainer,
    area: request.targetArea,
    shift: request.targetShift,
    cacheKey: request.cacheKey,
  };
}

export function createOrienteeScheduleTrainerCoordinator(reads: OrienteeScheduleTrainerReads) {
  const cache = new Map<string, OrienteeScheduleTrainerResult>();
  const inFlight = new Map<string, Promise<OrienteeScheduleTrainerResult>>();

  const load = (input: OrienteeScheduleTrainerInput) => {
    const request = buildOrienteeScheduleTrainerRequest(input);
    if (!request) return Promise.resolve<OrienteeScheduleTrainerResult | null>(null);

    const cached = cache.get(request.cacheKey);
    if (cached) return Promise.resolve(cached);

    const existing = inFlight.get(request.cacheKey);
    if (existing) return existing;

    const operation = Promise.all([
      reads.readCoverageDocument(request.coverageDocumentId),
      reads.readManualAssignmentDocument(request.manualDocumentId),
    ]).then(([coverage, manualAssignment]) => {
      const result = resolveRequest(request, coverage, manualAssignment);
      cache.set(request.cacheKey, result);
      return result;
    }).finally(() => {
      if (inFlight.get(request.cacheKey) === operation) inFlight.delete(request.cacheKey);
    });
    inFlight.set(request.cacheKey, operation);
    return operation;
  };

  const prime = (
    input: OrienteeScheduleTrainerInput,
    trainer: HomeOrienteeTrainerSummary,
  ) => {
    const request = buildOrienteeScheduleTrainerRequest(input);
    if (!request) return false;
    cache.set(request.cacheKey, {
      ...trainer,
      area: request.targetArea,
      shift: request.targetShift,
      cacheKey: request.cacheKey,
    });
    return true;
  };

  return {
    load,
    prime,
    peek(input: OrienteeScheduleTrainerInput) {
      const request = buildOrienteeScheduleTrainerRequest(input);
      return request ? cache.get(request.cacheKey) || null : null;
    },
    clear() {
      cache.clear();
      inFlight.clear();
    },
  };
}
