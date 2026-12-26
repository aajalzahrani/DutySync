import {
  normalizeOrienteeAreaKey,
  normalizeOrienteeShiftKey,
  orienteeMatchesTrainer,
  resolveOrienteeTargetContext,
  trainerMatchesOrienteeShift,
  type OrienteeShiftKey,
  type OrienteeLike,
  type TrainerLike,
} from './orienteeUtils';
import { normalizeRosterEmployeeId } from './rosterIdentity';
import type { RosterItem, RosterType, ShiftType } from './useRoster';

export type HomeCoverageDocument = {
  id?: string;
  date?: string;
  rosterType?: string;
  coverageStaff?: TrainerLike[];
  onDutyStaffDay?: TrainerLike[];
  onDutyStaffNight?: TrainerLike[];
  orienteeStaff?: OrienteeLike[];
};

export type HomeOrienteeManualAssignment = {
  id?: string;
  date?: string;
  status?: string;
  orienteeKey?: string;
  orienteeName?: string;
  orienteeCode?: string;
  orienteeEmployeeId?: string;
  orienteeEmployeeIdNormalized?: string;
  sourceArea?: string;
  targetArea?: string;
  targetShift?: string;
  trainerEmployeeId?: string;
  trainerEmployeeIdNormalized?: string;
  trainerName?: string;
  trainerShiftCode?: string;
};

export type HomeTraineeSummary = {
  name: string;
  code: string;
  employeeId: string;
};

export type HomeOrienteeTrainerSummary = {
  status: 'matched' | 'manual' | 'not_assigned' | 'not_found';
  name: string;
  code: string;
  expectedCode: string;
};

export type HomeRosterLinkResult = {
  displayShift: RosterItem | null;
  trainees: HomeTraineeSummary[];
  orienteeEntry: OrienteeLike | null;
  orienteeArea: string;
  orienteeShift: string;
  trainer: HomeOrienteeTrainerSummary | null;
};

export function normalizeHomeRosterEmployeeId(value: unknown) {
  return normalizeRosterEmployeeId(value);
}

function normalizedName(value: unknown) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function memberIdentity(value: any) {
  return normalizeHomeRosterEmployeeId(value?.employeeIdNormalized || value?.employeeId);
}

function uniqueMembers(values: TrainerLike[]) {
  const seen = new Set<string>();
  return values.filter((member) => {
    const key = memberIdentity(member)
      || `${normalizedName(member.employeeName)}|${String(member.shiftCode || '').trim().toUpperCase()}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function collectHomeCoverageStaff(documents: HomeCoverageDocument[]) {
  return uniqueMembers(documents.flatMap((document) => [
    ...(Array.isArray(document.coverageStaff) ? document.coverageStaff : []),
    ...(Array.isArray(document.onDutyStaffDay) ? document.onDutyStaffDay : []),
    ...(Array.isArray(document.onDutyStaffNight) ? document.onDutyStaffNight : []),
  ]));
}

export function collectHomeOrientees(documents: HomeCoverageDocument[]) {
  const seen = new Set<string>();
  return documents.flatMap((document) =>
    (Array.isArray(document.orienteeStaff) ? document.orienteeStaff : []).filter((entry) => {
      const key = [
        memberIdentity(entry),
        String(entry.orienteeCode || entry.shiftCode || '').trim().toUpperCase(),
        String((entry as any).date || document.date || '').trim(),
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  );
}

function findOwnOrientee(
  entries: OrienteeLike[],
  employeeId: unknown,
  employeeName: unknown,
) {
  const employeeKey = normalizeHomeRosterEmployeeId(employeeId);
  if (employeeKey) {
    return entries.find((entry) => memberIdentity(entry) === employeeKey) || null;
  }
  const nameKey = normalizedName(employeeName);
  if (!nameKey) return null;
  return entries.find((entry) => !memberIdentity(entry) && normalizedName(entry.employeeName) === nameKey) || null;
}

function assignmentForOrientee(
  entry: OrienteeLike,
  assignments: HomeOrienteeManualAssignment[],
  date: string,
  area: string,
  shift: string,
) {
  const entryId = memberIdentity(entry);
  const entryCode = String(entry.orienteeCode || entry.shiftCode || '').trim().toUpperCase();
  const entryName = normalizedName(entry.employeeName);
  return assignments.find((assignment) => {
    if (String(assignment.status || 'active').toLowerCase() === 'inactive') return false;
    if (String(assignment.date || '') !== date) return false;
    const assignmentArea = normalizeOrienteeAreaKey(assignment.targetArea || assignment.sourceArea);
    if (assignmentArea && area && assignmentArea !== area) return false;
    const assignmentShift = normalizeOrienteeShiftKey(assignment.targetShift);
    if (assignmentShift && assignmentShift !== 'current' && shift && assignmentShift !== shift) return false;
    const assignmentId = normalizeHomeRosterEmployeeId(
      assignment.orienteeEmployeeIdNormalized || assignment.orienteeEmployeeId,
    );
    if (entryId && assignmentId) return entryId === assignmentId;
    return !entryId
      && !assignmentId
      && String(assignment.orienteeCode || '').trim().toUpperCase() === entryCode
      && normalizedName(assignment.orienteeName) === entryName;
  }) || null;
}

function findManualTrainer(
  assignment: HomeOrienteeManualAssignment,
  trainers: TrainerLike[],
  targetShift: OrienteeShiftKey,
) {
  const assignmentId = normalizeHomeRosterEmployeeId(
    assignment.trainerEmployeeIdNormalized || assignment.trainerEmployeeId,
  );
  if (assignmentId) {
    return trainers.find((trainer) =>
      memberIdentity(trainer) === assignmentId && trainerMatchesOrienteeShift(trainer, targetShift)) || null;
  }
  const name = normalizedName(assignment.trainerName);
  return name
    ? trainers.find((trainer) =>
      normalizedName(trainer.employeeName) === name && trainerMatchesOrienteeShift(trainer, targetShift)) || null
    : null;
}

function rosterTypeForArea(area: string, fallback: RosterType): RosterType {
  if (area === 'cc' || area === 'gc' || area === 'admin' || area === 'ambulatory') return area;
  return fallback;
}

function orienteeShiftType(shift: string): ShiftType {
  if (shift === 'day') return 'DAY_SHIFT';
  if (shift === 'night') return 'NIGHT_SHIFT';
  return 'OTHER';
}

function orienteeTimes(shift: string, durationHours?: number | null) {
  if (shift === 'night') return { startTime: '19:00', endTime: '07:00' };
  if (shift === 'day') {
    return durationHours === 9
      ? { startTime: '07:00', endTime: '16:00' }
      : { startTime: '07:00', endTime: '19:00' };
  }
  return { startTime: null, endTime: null };
}

export function projectOrienteeHomeShift(
  current: RosterItem | null,
  entry: OrienteeLike,
  date: string,
  targetArea: string,
  targetShift: string,
) {
  const code = String(entry.orienteeCode || entry.shiftCode || current?.shiftCode || 'O').trim();
  const durationHours = Number(entry.targetDurationHours || 0) || null;
  const times = orienteeTimes(targetShift, durationHours);
  const shiftLabel = targetShift === 'night'
    ? 'Orientee Night Shift'
    : targetShift === 'day'
      ? 'Orientee Day Shift'
      : 'Orientee Shift';
  const fallbackRosterType: RosterType = current?.rosterType || 'ambulatory';
  return {
    ...(current || {
      employeeId: String(entry.employeeId || entry.employeeIdNormalized || ''),
      employeeIdNormalized: String(entry.employeeIdNormalized || entry.employeeId || ''),
      employeeName: String(entry.employeeName || ''),
      period: undefined,
      year: undefined,
    }),
    id: current?.id || `orientee_${memberIdentity(entry)}_${date}`,
    date,
    shiftCode: code,
    shiftType: orienteeShiftType(targetShift),
    shiftLabel,
    startTime: current?.startTime || times.startTime,
    endTime: current?.endTime || times.endTime,
    rosterType: rosterTypeForArea(targetArea, fallbackRosterType),
    rosterSource: current?.rosterSource || 'Schedule',
    orienteeArea: targetArea,
    isOrientee: true,
  } as RosterItem;
}

export function resolveHomeRosterLink(input: {
  employeeId: unknown;
  employeeName?: unknown;
  isOrientee: boolean;
  todayShift: RosterItem | null;
  date: string;
  selectedShift: string;
  coverageDocuments: HomeCoverageDocument[];
  manualAssignments?: HomeOrienteeManualAssignment[];
}): HomeRosterLinkResult {
  const orienteeEntries = collectHomeOrientees(input.coverageDocuments);
  const trainers = collectHomeCoverageStaff(input.coverageDocuments);
  const assignments = input.manualAssignments || [];

  if (input.isOrientee) {
    const entry = findOwnOrientee(orienteeEntries, input.employeeId, input.employeeName);
    if (!entry) {
      return {
        displayShift: input.todayShift,
        trainees: [],
        orienteeEntry: null,
        orienteeArea: '',
        orienteeShift: '',
        trainer: null,
      };
    }
    const context = resolveOrienteeTargetContext(
      entry,
      input.date,
      entry.targetShift || entry.trainerShift || entry.sourceShift || input.selectedShift,
      entry.targetArea || entry.trainerRosterType || entry.rosterType,
    );
    const targetArea = context.targetArea || normalizeOrienteeAreaKey(entry.rosterType);
    const targetShift = context.targetShift === 'current'
      ? normalizeOrienteeShiftKey(input.selectedShift)
      : context.targetShift;
    const assignment = assignmentForOrientee(entry, assignments, input.date, targetArea, targetShift);
    const automaticTrainer = assignment
      ? null
      : trainers.find((trainer) => orienteeMatchesTrainer(trainer, entry, targetArea, targetShift)) || null;
    const manualTrainer = assignment ? findManualTrainer(assignment, trainers, targetShift) : null;
    const trainer = manualTrainer || automaticTrainer;
    const expectedCode = String(
      assignment?.trainerShiftCode || context.derivedTargetTrainerCode || entry.derivedTargetTrainerCode || '',
    ).trim();

    return {
      displayShift: projectOrienteeHomeShift(input.todayShift, entry, input.date, targetArea, targetShift),
      trainees: [],
      orienteeEntry: entry,
      orienteeArea: targetArea,
      orienteeShift: targetShift,
      trainer: trainer
        ? {
          status: manualTrainer ? 'manual' : 'matched',
          name: String(trainer.employeeName || '').trim(),
          code: String(trainer.shiftCode || expectedCode).trim(),
          expectedCode,
        }
        : {
          status: expectedCode || assignment ? 'not_found' : 'not_assigned',
          name: '',
          code: '',
          expectedCode,
        },
    };
  }

  if (!input.todayShift) {
    return {
      displayShift: null,
      trainees: [],
      orienteeEntry: null,
      orienteeArea: '',
      orienteeShift: '',
      trainer: null,
    };
  }

  const trainerIdentity = memberIdentity(input.todayShift);
  const trainerName = normalizedName(input.todayShift.employeeName);
  const trainerShift = normalizeOrienteeShiftKey(
    input.todayShift.shiftType === 'NIGHT_SHIFT' || input.todayShift.shiftType === 'SUPERVISOR_NIGHT'
      ? 'night'
      : 'day',
  );
  const trainees = orienteeEntries.filter((entry) => {
    const context = resolveOrienteeTargetContext(
      entry,
      input.date,
      entry.targetShift || entry.trainerShift || entry.sourceShift || trainerShift,
      entry.targetArea || entry.trainerRosterType || entry.rosterType,
    );
    const area = context.targetArea || normalizeOrienteeAreaKey(entry.rosterType);
    const shift = context.targetShift === 'current' ? trainerShift : context.targetShift;
    const assignment = assignmentForOrientee(entry, assignments, input.date, area, shift);
    if (assignment) {
      const assignmentId = normalizeHomeRosterEmployeeId(
        assignment.trainerEmployeeIdNormalized || assignment.trainerEmployeeId,
      );
      if (assignmentId && trainerIdentity) return assignmentId === trainerIdentity;
      return !assignmentId
        && !!trainerName
        && normalizedName(assignment.trainerName) === trainerName;
    }
    return orienteeMatchesTrainer(input.todayShift as TrainerLike, entry, area, shift);
  }).map((entry) => ({
    name: String(entry.employeeName || '').trim(),
    code: String(entry.orienteeCode || entry.shiftCode || 'O').trim(),
    employeeId: memberIdentity(entry),
  })).filter((entry) => entry.name);

  return {
    displayShift: input.todayShift,
    trainees,
    orienteeEntry: null,
    orienteeArea: '',
    orienteeShift: '',
    trainer: null,
  };
}
