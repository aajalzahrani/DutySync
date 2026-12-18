import {
  extractTrainerNumber,
  formatOrienteeAreaLabel,
  formatOrienteeShiftLabel,
  isOrienteeShiftCode,
  normalizeOrienteeAreaKey,
  normalizeOrienteeCode,
  normalizeOrienteeShiftKey,
  orienteeMatchesTrainer,
  resolveOrienteeTargetContext,
  trainerMatchesOrienteeShift,
} from '../orienteeUtils';
import { selectEducationOrienteesForCoverageDay } from '../dashboard/educationCalendarContext';
import { coverageStaffKey } from '../dashboard/coverage/coverageSelectors';
import type {
  OnDutyStaffMember,
  OrienteeDetailRow,
  OrienteeManualAssignment,
  OrienteeStaffMember,
  SelectedCoverageTile,
} from '../dashboard/coverage/coverageTypes';
import type { EducatorDutyContext, EducatorOnDutyTraineeOption } from '../educatorHub/educatorHubTypes';
import type { VerifiedEducationTrainerCandidate } from './educationEffectiveTrainerView';

export type EducationTrainerCandidate = OnDutyStaffMember & {
  __suggestedTrainer?: boolean;
  __currentTrainer?: boolean;
};

function isIsoDate(value: any) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

export function educationSelectedAreaSupportsOrientees(area: any) {
  const text = String(area || '').toLowerCase();
  const normalized = normalizeOrienteeAreaKey(text);
  return ['cc', 'gc', 'ambulatory', 'educator9d', 'education', 'er', 'pft', 'pr', 'bronchoscopy'].includes(text)
    || ['cc', 'gc', 'ambulatory', 'education', 'er'].includes(normalized);
}

export function getEducationTrainerMatchingAreaForStaffMember(member: OnDutyStaffMember, fallbackArea: any) {
  return normalizeOrienteeAreaKey(member?.rosterType || member?.category || fallbackArea || member?.area)
    || normalizeOrienteeAreaKey(fallbackArea || member?.area);
}

export function getEducationTileDefaultShift(tile: SelectedCoverageTile | null): 'day' | 'night' {
  const selectedShift = normalizeOrienteeShiftKey(tile?.shift);
  if (selectedShift === 'day' || selectedShift === 'night') return selectedShift;
  const activeShift = tile?.coverageDay?.activeShift;
  if (activeShift === 'day' || activeShift === 'night') return activeShift;
  return 'day';
}

export function getEducationTileMatchingShift(tile: SelectedCoverageTile | null) {
  const rawArea = String(tile?.area || '').toLowerCase();
  const area = normalizeOrienteeAreaKey(rawArea);
  if (rawArea === 'educator9d' || area === 'education') return 'day';
  return getEducationTileDefaultShift(tile);
}

export function getEducationOrienteeTargetContext(entry: OrienteeStaffMember, tile: SelectedCoverageTile | null) {
  return resolveOrienteeTargetContext(
    entry,
    tile?.date,
    getEducationTileMatchingShift(tile),
    tile?.area,
  );
}

export function educationOrienteeMatchesTileContext(entry: OrienteeStaffMember, tile: SelectedCoverageTile | null) {
  if (!tile) return false;
  const rawArea = String(tile.area || '').toLowerCase();
  const tileArea = normalizeOrienteeAreaKey(rawArea);
  const isEducationTile = rawArea === 'educator9d' || tileArea === 'education';
  if (!isEducationTile && !educationSelectedAreaSupportsOrientees(tileArea)) return false;

  const tileShift = getEducationTileMatchingShift(tile);
  const context = getEducationOrienteeTargetContext(entry, tile);
  if (!context.targetShift || context.targetShift !== tileShift) return false;

  if (isEducationTile) return true;
  return context.targetArea === tileArea;
}

export function getRelevantEducationOrienteesForTile(tile: SelectedCoverageTile | null) {
  if (!tile) return [] as OrienteeStaffMember[];
  const rawArea = String(tile.area || '').toLowerCase();
  const tileArea = normalizeOrienteeAreaKey(rawArea);
  if (rawArea === 'educator9d' || tileArea === 'education') {
    if (!isIsoDate(tile.date)) return [] as OrienteeStaffMember[];
    const orienteeStaff = Array.isArray(tile.orienteeStaff)
      ? tile.orienteeStaff
      : Array.isArray(tile.coverageDay?.orienteeStaff)
        ? tile.coverageDay!.orienteeStaff
        : [];
    return [...selectEducationOrienteesForCoverageDay({ date: tile.date, orienteeStaff }, tile.date)] as OrienteeStaffMember[];
  }
  const orienteeStaff = Array.isArray(tile.orienteeStaff) ? tile.orienteeStaff : [];
  return orienteeStaff.filter((entry) => educationOrienteeMatchesTileContext(entry, tile));
}

export function educationOrienteeKeyForEntry(entry: OrienteeStaffMember, tile?: SelectedCoverageTile | null) {
  const context = getEducationOrienteeTargetContext(entry, tile || null);
  const date = String(context.date || tile?.date || '').trim();
  const code = String(entry?.orienteeCode || entry?.shiftCode || 'O').trim().toUpperCase();
  const person = String(entry?.employeeIdNormalized || entry?.employeeId || entry?.employeeName || '').trim().toLowerCase();
  return [date, context.targetArea || 'unknown', context.targetShift || 'unknown', code || 'O', person || 'unknown'].join('|');
}

export function educationOrienteeManualDocId(date: string, orienteeKey: string) {
  return `${date}_${String(orienteeKey || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || 'orientee'}`;
}

export function formatEducationTrainerAreaLabel(area: any) {
  const normalized = normalizeOrienteeAreaKey(area);
  if (normalized === 'cc') return 'CC';
  if (normalized === 'gc') return 'GC';
  if (normalized === 'ambulatory') return 'AMB';
  if (normalized === 'education') return 'Education';
  if (normalized === 'er') return 'ER';
  if (normalized === 'admin') return 'Admin';
  return String(area || 'Not assigned').toUpperCase();
}

export function getEducationTrainerPoolForTile(tile: SelectedCoverageTile | null, targetShift?: any) {
  if (!tile) return [] as OnDutyStaffMember[];
  const requiredShift = normalizeOrienteeShiftKey(targetShift);
  const selectedDate = String(tile.date || tile.coverageDay?.date || '').trim();
  const all = [
    ...(tile.coverageDay?.onDutyStaffDay || []),
    ...(tile.coverageDay?.onDutyStaffNight || []),
    ...(tile.coverageDay?.coverageStaff || []),
    ...(tile.allShiftStaff || []),
  ];
  const seen = new Set<string>();
  return all.filter((member) => {
    if (!member || member.isExcluded || isOrienteeShiftCode(member.shiftCode)) return false;
    const memberDate = String(member.date || '').trim();
    if (selectedDate && memberDate && memberDate !== selectedDate) return false;
    if (requiredShift && !trainerMatchesOrienteeShift(member, requiredShift)) return false;
    const memberArea = normalizeOrienteeAreaKey(member.area || member.category || member.rosterType);
    if (memberArea === 'admin') return false;
    const key = coverageStaffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function educationTrainerIdentity(member: OnDutyStaffMember | null | undefined) {
  return String(member?.employeeIdNormalized || member?.employeeId || member?.employeeName || '').trim().toLowerCase();
}

export function findUniqueEducationTrainerForOrientee(
  trainerPool: OnDutyStaffMember[],
  entry: OrienteeStaffMember,
  targetArea: string,
  targetShift: string,
) {
  const matches = trainerPool.filter((member) => orienteeMatchesTrainer(member, entry, targetArea, targetShift));
  const identities = new Map<string, OnDutyStaffMember>();
  for (const member of matches) {
    const identity = educationTrainerIdentity(member);
    if (identity && !identities.has(identity)) identities.set(identity, member);
  }
  return identities.size === 1 ? Array.from(identities.values())[0] : null;
}

export function getManualEducationAssignmentForEntry(
  entry: OrienteeStaffMember,
  tile: SelectedCoverageTile | null,
  manualAssignments: OrienteeManualAssignment[],
) {
  const key = educationOrienteeKeyForEntry(entry, tile);
  const date = String(tile?.date || '').trim();
  const context = getEducationOrienteeTargetContext(entry, tile);
  const activeAssignments = manualAssignments.filter((item) => item.status !== 'inactive' && String(item.date || '') === date);
  const exact = activeAssignments.find((item) => item.orienteeKey === key);
  if (exact) return exact;

  const entryId = String(entry.employeeIdNormalized || entry.employeeId || '').trim().toLowerCase();
  const entryCode = String(entry.orienteeCode || entry.shiftCode || '').trim().toUpperCase();
  const entryName = String(entry.employeeName || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return activeAssignments.find((item) => {
    const storedKeyParts = String(item.orienteeKey || '').split('|');
    const assignmentArea = normalizeOrienteeAreaKey(item.targetArea || item.sourceArea || storedKeyParts[1]);
    if (!assignmentArea || assignmentArea !== context.targetArea) return false;
    const storedShift = normalizeOrienteeShiftKey(item.targetShift || storedKeyParts[2]);
    const assignmentShift = storedShift === 'current' ? getEducationTileMatchingShift(tile) : storedShift;
    if (!assignmentShift || assignmentShift !== context.targetShift) return false;

    const assignmentId = String(item.orienteeEmployeeIdNormalized || item.orienteeEmployeeId || '').trim().toLowerCase();
    if (entryId && assignmentId) return entryId === assignmentId;
    return String(item.orienteeCode || '').trim().toUpperCase() === entryCode
      && String(item.orienteeName || '').trim().replace(/\s+/g, ' ').toLowerCase() === entryName;
  });
}

export function getMatchedEducationOrienteesForMember(
  member: OnDutyStaffMember,
  selectedArea: string,
  orienteeStaff: OrienteeStaffMember[],
  selectedShift?: string,
  manualAssignments: OrienteeManualAssignment[] = [],
  tile?: SelectedCoverageTile | null,
) {
  const matchArea = getEducationTrainerMatchingAreaForStaffMember(member, selectedArea);
  if (!educationSelectedAreaSupportsOrientees(matchArea) && !educationSelectedAreaSupportsOrientees(selectedArea)) return [];
  if (member?.isExcluded) return [];
  const trainerPool = tile ? getEducationTrainerPoolForTile(tile) : [];
  return orienteeStaff.filter((entry) => {
    const manual = getManualEducationAssignmentForEntry(entry, tile || null, manualAssignments);
    if (manual?.trainerEmployeeId || manual?.trainerEmployeeIdNormalized || manual?.trainerName) {
      const manualKey = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const trainerKey = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualKey && manualKey === trainerKey;
    }
    if (!tile) return orienteeMatchesTrainer(member, entry, matchArea || selectedArea, selectedShift);
    const context = getEducationOrienteeTargetContext(entry, tile);
    const unique = findUniqueEducationTrainerForOrientee(trainerPool, entry, context.targetArea, context.targetShift);
    return !!unique && educationTrainerIdentity(unique) === educationTrainerIdentity(member);
  }).map((entry) => {
    const manual = getManualEducationAssignmentForEntry(entry, tile || null, manualAssignments);
    return manual ? { ...entry, trainerNumber: extractTrainerNumber(manual.trainerShiftCode || entry.trainerNumber) } : entry;
  });
}

export function buildEducationMatchedOrienteesByStaffKey(
  members: OnDutyStaffMember[],
  selectedArea: string,
  orienteeStaff: OrienteeStaffMember[],
  selectedShift?: string,
  manualAssignments: OrienteeManualAssignment[] = [],
  tile?: SelectedCoverageTile | null,
) {
  const result = new Map<string, OrienteeStaffMember[]>();
  const selectedAreaSupports = educationSelectedAreaSupportsOrientees(selectedArea);
  const membersByIdentity = new Map<string, OnDutyStaffMember[]>();

  for (const member of members || []) {
    const memberKey = coverageStaffKey(member);
    if (!result.has(memberKey)) result.set(memberKey, []);
    const matchArea = getEducationTrainerMatchingAreaForStaffMember(member, selectedArea);
    if (member?.isExcluded || (!selectedAreaSupports && !educationSelectedAreaSupportsOrientees(matchArea))) continue;
    const identity = educationTrainerIdentity(member);
    if (!identity) continue;
    const list = membersByIdentity.get(identity) || [];
    list.push(member);
    membersByIdentity.set(identity, list);
  }

  if (!orienteeStaff.length || !membersByIdentity.size) return result;

  // Preserve the legacy no-tile fallback exactly. Dashboard staff cards always
  // provide a tile, but keeping this branch makes the helper behavior complete.
  if (!tile) {
    for (const member of members || []) {
      const memberKey = coverageStaffKey(member);
      result.set(memberKey, getMatchedEducationOrienteesForMember(
        member,
        selectedArea,
        orienteeStaff,
        selectedShift,
        manualAssignments,
        tile,
      ));
    }
    return result;
  }

  const trainerPool = getEducationTrainerPoolForTile(tile);

  for (const entry of orienteeStaff) {
    const manual = getManualEducationAssignmentForEntry(entry, tile, manualAssignments);
    const displayedEntry = manual
      ? { ...entry, trainerNumber: extractTrainerNumber(manual.trainerShiftCode || entry.trainerNumber) }
      : entry;

    let trainerIdentity = '';
    if (manual?.trainerEmployeeId || manual?.trainerEmployeeIdNormalized || manual?.trainerName) {
      trainerIdentity = String(
        manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '',
      ).trim().toLowerCase();
    } else {
      const context = getEducationOrienteeTargetContext(entry, tile);
      const unique = findUniqueEducationTrainerForOrientee(
        trainerPool,
        entry,
        context.targetArea,
        context.targetShift,
      );
      trainerIdentity = educationTrainerIdentity(unique);
    }

    if (!trainerIdentity) continue;
    const targetMembers = membersByIdentity.get(trainerIdentity) || [];
    const targetKeys = new Set(targetMembers.map((member) => coverageStaffKey(member)));
    for (const targetKey of targetKeys) {
      const rows = result.get(targetKey) || [];
      rows.push(displayedEntry);
      result.set(targetKey, rows);
    }
  }

  return result;
}

export function buildEducationOrienteeDetailsRows(
  tile: SelectedCoverageTile | null,
  manualAssignments: OrienteeManualAssignment[] = [],
): OrienteeDetailRow[] {
  if (!tile) return [];
  const orienteeStaff = getRelevantEducationOrienteesForTile(tile);
  const trainerPool = getEducationTrainerPoolForTile(tile);
  const tileShift = getEducationTileMatchingShift(tile);

  return orienteeStaff.map((entry) => {
    const context = getEducationOrienteeTargetContext(entry, tile);
    const sourceArea = context.sourceArea;
    const parsed = context.parsed;
    const targetArea = context.targetArea || sourceArea || normalizeOrienteeAreaKey(tile.area);
    const targetShift = context.targetShift || tileShift;
    const trainerNumber = context.trainerNumber;
    const derivedTargetTrainerCode = context.derivedTargetTrainerCode;
    const key = educationOrienteeKeyForEntry(entry, tile);
    const manual = getManualEducationAssignmentForEntry(entry, tile, manualAssignments);

    const automaticTrainer = findUniqueEducationTrainerForOrientee(
      trainerPool,
      entry,
      targetArea || sourceArea || tile.area,
      targetShift,
    );

    const manualTrainer = manual ? trainerPool.find((member) => {
      const manualId = String(manual.trainerEmployeeIdNormalized || manual.trainerEmployeeId || manual.trainerName || '').trim().toLowerCase();
      const memberId = String(member.employeeIdNormalized || member.employeeId || member.employeeName || '').trim().toLowerCase();
      return !!manualId && manualId === memberId && trainerMatchesOrienteeShift(member, targetShift);
    }) : null;

    const resolvedTrainer = manualTrainer || (manual ? null : automaticTrainer);
    const hasManualReference = !!manual?.trainerName || !!manual?.trainerEmployeeId || !!manual?.trainerEmployeeIdNormalized;
    const hasManualTrainer = !!manualTrainer;
    const hasTrainer = !!resolvedTrainer || hasManualTrainer;
    const trainerName = resolvedTrainer?.employeeName || manual?.trainerName || '';
    const trainerCode = resolvedTrainer?.shiftCode || manual?.trainerShiftCode
      || derivedTargetTrainerCode || (trainerNumber ? `#${trainerNumber}` : '');
    const status: OrienteeDetailRow['status'] = hasManualTrainer
      ? 'manual'
      : resolvedTrainer
        ? 'matched'
        : derivedTargetTrainerCode || trainerNumber || hasManualReference
          ? 'unmatched'
          : 'unassigned';
    const reason = status === 'matched'
      ? 'Matched from schedule code'
      : status === 'manual'
        ? 'Manually assigned'
        : status === 'unmatched'
          ? 'Preceptor unavailable'
          : 'No preceptor number in code';

    return {
      key,
      orienteeName: entry.employeeName,
      orienteeCode: parsed.normalizedCode || entry.orienteeCode || entry.shiftCode || 'O',
      sourceArea: sourceArea || 'education',
      areaLabel: formatOrienteeAreaLabel(entry),
      targetArea: targetArea || '',
      targetAreaLabel: formatEducationTrainerAreaLabel(targetArea),
      targetShift: targetShift || '',
      targetShiftLabel: formatOrienteeShiftLabel(targetShift),
      trainerNumber,
      trainerName: trainerName || 'Not assigned',
      trainerCode,
      trainerEmployeeId: resolvedTrainer?.employeeIdNormalized || resolvedTrainer?.employeeId
        || manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId,
      hasTrainer,
      status,
      reason,
      entry,
      manualAssignment: manual,
    };
  }).sort((a, b) => {
    const order = { unmatched: 0, unassigned: 1, manual: 2, matched: 3 } as Record<string, number>;
    return (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.orienteeName.localeCompare(b.orienteeName, 'en');
  });
}

export function buildEducationSummativeOnDutyOptions(tile: SelectedCoverageTile | null): EducatorOnDutyTraineeOption[] {
  if (!tile) return [];
  const rows = buildEducationOrienteeDetailsRows(tile);
  const trainerPool = getEducationTrainerPoolForTile(tile);
  return rows.map((row) => {
    const rosterIdentity = String(row.entry.employeeIdNormalized || row.entry.employeeId || '').trim();
    const preceptorCandidates = trainerPool.map((member) => ({
      employeeId: String(member.employeeIdNormalized || member.employeeId || '').trim(),
      displayName: String(member.employeeName || '').trim(),
      email: '',
      shift: String(member.shift || '').trim(),
      section: formatEducationTrainerAreaLabel(member.rosterType || member.category || member.area),
      category: String(member.category || '').trim(),
      unit: String(member.area || '').trim(),
      shiftCode: String(member.shiftCode || '').trim(),
    })).filter((member) => member.employeeId);
    const dutyContext: EducatorDutyContext = {
      dateKey: String(tile.date || ''),
      matched: true,
      shift: row.targetShiftLabel,
      section: row.targetAreaLabel,
      category: String(row.entry.targetCategory || ''),
      unit: '',
      shiftOptions: row.targetShiftLabel ? [row.targetShiftLabel] : [],
      sectionOptions: row.targetAreaLabel ? [row.targetAreaLabel] : [],
      categoryOptions: row.entry.targetCategory ? [String(row.entry.targetCategory)] : [],
      unitOptions: [],
      preceptorCandidates,
      preceptorEmployeeId: row.status === 'matched' ? String(row.trainerEmployeeId || '') : '',
      expectedTrainerCode: row.trainerCode,
      targetArea: row.targetArea,
      targetShift: row.targetShift,
      trainerMatchStatus: row.status === 'matched' ? 'matched' : row.status === 'unassigned' ? 'unassigned' : 'unmatched',
    };
    return {
      rosterIdentity,
      displayName: row.orienteeName || rosterIdentity,
      email: '',
      shiftCode: row.orienteeCode,
      dutyContext,
    };
  }).filter((item) => item.rosterIdentity);
}

export function selectAvailableEducationTrainersForOrientee(
  row: OrienteeDetailRow | null,
  tile: SelectedCoverageTile | null,
  verifiedTrainers: readonly VerifiedEducationTrainerCandidate[] | null,
): EducationTrainerCandidate[] {
  const verifiedRow = row as (OrienteeDetailRow & {
    authorityVerified?: boolean; eventCoverageActive?: boolean; educatorCanOverrideEvent?: boolean;
    selfAttendanceAllowed?: boolean; attendanceExpected?: boolean;
  }) | null;
  if (!row || !tile || !verifiedTrainers || verifiedRow?.authorityVerified !== true
    || (verifiedRow.eventCoverageActive === true && verifiedRow.educatorCanOverrideEvent !== true) || verifiedRow.selfAttendanceAllowed === true
    || verifiedRow.attendanceExpected === false) return [];
  const trainerPersonKey = (member: any) =>
    String(member?.employeeIdNormalized || member?.employeeId || '').trim().toLowerCase();
  const currentTrainerKeys = new Set(
    [row.trainerEmployeeId, row.trainerName === 'Not assigned' ? '' : row.trainerName]
      .map((value) => String(value || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const isCurrentTrainer = (member: OnDutyStaffMember) => {
    const memberKeys = [
      String(member.employeeIdNormalized || '').trim().toLowerCase(),
      String(member.employeeId || '').trim().toLowerCase(),
      String(member.employeeName || '').trim().toLowerCase(),
    ].filter(Boolean);
    return memberKeys.some((key) => currentTrainerKeys.has(key));
  };

  // IDs, codes and shifts come exclusively from the same server result
  // which the save transaction validates. Dashboard staff adjustments are
  // display-only and cannot silently grant clinical trainer authority.
  const all: OnDutyStaffMember[] = verifiedTrainers.map((member) => ({
    employeeId: member.employeeId,
    employeeIdNormalized: member.employeeId,
    employeeName: member.employeeName,
    shiftCode: member.shiftCode,
    shift: member.shift,
    rosterType: member.area,
    category: member.area,
    area: member.area,
  }));
  const orienteeCandidate: OrienteeStaffMember = {
    employeeName: row.orienteeName,
    orienteeCode: row.orienteeCode,
    shiftCode: row.orienteeCode,
    sourceRosterType: row.sourceArea,
    targetArea: row.targetArea,
    targetShift: row.targetShift,
    sourceShift: row.targetShift,
    trainerNumber: row.trainerNumber,
  };
  const targetShift = normalizeOrienteeShiftKey(row.targetShift || getEducationTileDefaultShift(tile));
  const targetArea = normalizeOrienteeAreaKey(row.targetArea || row.sourceArea || tile.area);
  // The server always authorizes by canonical employee ID and an exact duty
  // shift. Never offer a name-only or shift-code-guess candidate as verified.
  const sameShiftAvailable = all.filter((member) => {
    if (!trainerPersonKey(member)) return false;
    return !targetShift || trainerMatchesOrienteeShift(member, targetShift);
  });

  const withSuggestionFlag: EducationTrainerCandidate[] = sameShiftAvailable.map((member) => {
    const suggested = orienteeMatchesTrainer(member, orienteeCandidate, row.targetArea || row.sourceArea, targetShift);
    return { ...member, __suggestedTrainer: suggested, __currentTrainer: isCurrentTrainer(member) };
  });

  return withSuggestionFlag.sort((a, b) => {
    const aCurrent = a.__currentTrainer ? 1 : 0;
    const bCurrent = b.__currentTrainer ? 1 : 0;
    if (aCurrent !== bCurrent) return bCurrent - aCurrent;
    const aSuggested = a.__suggestedTrainer ? 1 : 0;
    const bSuggested = b.__suggestedTrainer ? 1 : 0;
    if (aSuggested !== bSuggested) return bSuggested - aSuggested;
    const aArea = normalizeOrienteeAreaKey(a.area || a.category || a.rosterType);
    const bArea = normalizeOrienteeAreaKey(b.area || b.category || b.rosterType);
    const aSameArea = targetArea && aArea === targetArea ? 1 : 0;
    const bSameArea = targetArea && bArea === targetArea ? 1 : 0;
    if (aSameArea !== bSameArea) return bSameArea - aSameArea;
    return String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en');
  });
}
