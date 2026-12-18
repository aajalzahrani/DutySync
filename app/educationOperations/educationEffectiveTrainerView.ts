import { normalizeCoverageEmployeeId } from '../dashboard/coverage/coverageSelectors';
import type { OrienteeDetailRow } from '../dashboard/coverage/coverageTypes';

/** Verified attendance projection. Only the server decides Event/manual precedence. */
// The save API and these picker choices use exactly the same server-side pool.
export type VerifiedEducationTrainerCandidate = {
  employeeId: string;
  employeeName: string;
  shiftCode: string;
  shift: 'day' | 'night';
  area: string;
};

export type EffectiveEducationTrainerAuthority = {
  items: EffectiveEducationTrainerMatch[];
  eligibleTrainers: VerifiedEducationTrainerCandidate[];
};

export type EffectiveEducationTrainerMatch = {
  traineeEmployeeId: string;
  orienteeKey: string;
  baseOrienteeCode: string;
  effectiveOrienteeCode: string;
  targetArea: string;
  targetShift: string;
  status: string;
  attendanceExpected: boolean;
  selfAttendanceAllowed: boolean;
  eventCoverageApplied: boolean;
  eventCoverageActive?: boolean;
  educatorCanOverrideEvent?: boolean;
  educatorPriorityApplied?: boolean;
  eventCoverageFingerprint?: string;
  eventCoverageRevision: number;
  trainer: { employeeId: string; name: string; code: string } | null;
};

export type VerifiedEducationOrienteeRow = OrienteeDetailRow & {
  authorityVerified: boolean;
  attendanceExpected: boolean;
  selfAttendanceAllowed: boolean;
  eventCoverageApplied: boolean;
  eventCoverageActive: boolean;
  educatorCanOverrideEvent: boolean;
  educatorPriorityApplied: boolean;
  eventCoverageFingerprint: string;
  eventCoverageRevision: number;
};

function key(value: unknown) {
  return normalizeCoverageEmployeeId(String(value ?? ''));
}
function code(value: unknown) {
  return String(value ?? '').trim().replace(/\s+/g, '').toUpperCase();
}
function token(value: unknown) {
  return String(value ?? '').trim().toLowerCase();
}

export function applyEffectiveEducationTrainerMatches(
  rows: OrienteeDetailRow[],
  matches: readonly EffectiveEducationTrainerMatch[] | null,
): VerifiedEducationOrienteeRow[] {
  // On an unavailable/invalid read, do not display an unverified preceptor as current.
  const indexed = new Map<string, EffectiveEducationTrainerMatch[]>();
  for (const match of matches || []) {
    const id = key(match.traineeEmployeeId);
    if (!id) continue;
    const list = indexed.get(id) || [];
    list.push(match);
    indexed.set(id, list);
  }

  return rows.map((row) => {
    const employeeId = key(row.entry?.employeeIdNormalized || row.entry?.employeeId);
    const candidates = employeeId ? indexed.get(employeeId) || [] : [];
    const matchingContext = candidates.filter((item) => token(item.targetArea) === token(row.targetArea)
      && token(item.targetShift) === token(row.targetShift));
    const matchingCode = candidates.filter((item) => code(item.baseOrienteeCode) === code(row.orienteeCode));
    const resolved = candidates.length === 1 ? candidates[0]
      : matchingContext.length === 1 ? matchingContext[0]
        : matchingCode.length === 1 ? matchingCode[0] : null;
    if (!resolved) return {
      ...row, trainerName: 'Not verified', trainerCode: '', trainerEmployeeId: '',
      status: 'unmatched', hasTrainer: false, reason: 'Current preceptor could not be verified',
      authorityVerified: false, attendanceExpected: true,
      selfAttendanceAllowed: false, eventCoverageApplied: false, eventCoverageActive: false,
      educatorCanOverrideEvent: false, educatorPriorityApplied: false, eventCoverageRevision: 0, eventCoverageFingerprint: '', 
    };

    const hasTrainer = !!key(resolved.trainer?.employeeId)
      && resolved.status !== 'TRAINER_REASSIGNMENT_REQUIRED'
      && resolved.attendanceExpected !== false
      && resolved.selfAttendanceAllowed !== true;
    const isSelf = resolved.selfAttendanceAllowed === true;
    const unavailable = resolved.attendanceExpected === false;
    const verifiedStatus: OrienteeDetailRow['status'] = isSelf ? 'unassigned'
      : hasTrainer ? (resolved.status === 'manual' && !resolved.eventCoverageApplied ? 'manual' : 'matched')
        : 'unmatched';
    return {
      ...row,
      orienteeCode: code(resolved.effectiveOrienteeCode) || row.orienteeCode,
      trainerEmployeeId: hasTrainer ? String(resolved.trainer?.employeeId || '') : '',
      trainerName: isSelf ? 'Self attendance' : unavailable ? 'Not on duty'
        : hasTrainer ? String(resolved.trainer?.name || 'Current preceptor') : 'Not assigned',
      trainerCode: hasTrainer ? String(resolved.trainer?.code || '') : '',
      status: verifiedStatus,
      hasTrainer,
      reason: isSelf ? 'Self attendance' : unavailable ? 'Orientee event'
        : resolved.eventCoverageApplied ? 'Event replacement verified'
          : hasTrainer ? 'Verified by attendance authority' : 'Preceptor reassignment required',
      authorityVerified: true,
      attendanceExpected: !unavailable,
      selfAttendanceAllowed: isSelf,
      eventCoverageApplied: resolved.eventCoverageApplied === true,
      eventCoverageActive: resolved.eventCoverageActive === true,
      educatorCanOverrideEvent: resolved.educatorCanOverrideEvent === true
        && Number.isSafeInteger(resolved.eventCoverageRevision) && resolved.eventCoverageRevision >= 0
        && typeof resolved.eventCoverageFingerprint === 'string' && /^[a-f0-9]{64}$/.test(resolved.eventCoverageFingerprint),
      eventCoverageFingerprint: typeof resolved.eventCoverageFingerprint === 'string' ? resolved.eventCoverageFingerprint : '', 
      educatorPriorityApplied: resolved.educatorPriorityApplied === true,
      eventCoverageRevision: Number.isSafeInteger(resolved.eventCoverageRevision) && resolved.eventCoverageRevision >= 0
        ? resolved.eventCoverageRevision : 0,
    };
  });
}
