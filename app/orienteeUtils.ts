import {
  classifyScheduleCode,
  isOrienteeCode as isCanonicalOrienteeCode,
  normalizeScheduleCode,
  parseOrienteeCode as parseCanonicalOrienteeCode,
  resolveOrienteeTrainerTarget,
} from './scheduleCodeContract';

export type OrienteeAreaKey = 'cc' | 'gc' | 'ambulatory' | 'education' | 'er' | 'admin' | 'unassigned' | string;
export type OrienteeShiftKey = 'day' | 'night' | 'current' | '';

export type TrainerLike = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  shiftCode?: string;
  shift?: string;
  rosterType?: string;
  area?: string;
  category?: string;
  isExcluded?: boolean;
};

export type OrienteeLike = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  orienteeCode?: string;
  shiftCode?: string;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
  sourceShift?: string;
  sourceSheetName?: string;
  derivedTargetTrainerCode?: string;
  targetResolutionType?: string;
  specialTargetCode?: string;
  orienteeMetadataNumber?: string;
  targetCategory?: string;
  targetDurationHours?: number | null;
  orienteeUnassigned?: boolean;
  sourceRosterType?: string;
  rosterType?: string;
  originalDutyCode?: string;
};

export type ParsedOrienteeCode = {
  isOrientee: boolean;
  normalizedCode: string;
  trainerNumber: string;
  targetArea: OrienteeAreaKey;
  targetShift: OrienteeShiftKey;
  isCrossArea: boolean;
  isUnassigned: boolean;
  valid: boolean;
  canonical: boolean;
  derivedTargetTrainerCode: string;
  targetResolutionType: 'numeric_trainer' | 'special_schedule_code' | 'self_attendance' | 'unassigned' | 'unsupported';
  specialTargetCode: 'AD' | 'DS' | 'PD' | 'BR1' | 'P1' | 'P7' | 'P11' | 'P15' | 'RH1' | 'C1' | '9P' | '9DA' | null;
  orienteeMetadataNumber: string;
  targetCategory: string | null;
  targetDurationHours: number | null;
  warnings: string[];
};

export type ResolvedOrienteeTargetContext = {
  date: string;
  sourceArea: OrienteeAreaKey;
  sourceShift: OrienteeShiftKey;
  targetArea: OrienteeAreaKey;
  targetShift: OrienteeShiftKey;
  trainerNumber: string;
  derivedTargetTrainerCode: string;
  targetResolutionType: 'numeric_trainer' | 'special_schedule_code' | 'self_attendance' | 'unassigned' | 'unsupported';
  specialTargetCode: 'AD' | 'DS' | 'PD' | 'BR1' | 'P1' | 'P7' | 'P11' | 'P15' | 'RH1' | 'C1' | '9P' | '9DA' | null;
  orienteeMetadataNumber: string;
  targetCategory: string | null;
  targetDurationHours: number | null;
  parsed: ParsedOrienteeCode;
};

export function normalizeOrienteeAreaKey(value: any): OrienteeAreaKey {
  const text = String(value || '').trim().toLowerCase();
  if (!text || text === 'same') return '';
  if (text === 'educator9d' || text === 'edu') return 'education';
  if (text === 'amb' || text === 'ambulatoryclinic' || text === 'ambulatory_clinic') return 'ambulatory';
  if (text === 'critical care' || text === 'criticalcare') return 'cc';
  if (text === 'general care' || text === 'generalcare') return 'gc';
  if (['cc', 'gc', 'ambulatory', 'education', 'er', 'admin'].includes(text)) return text as OrienteeAreaKey;
  return text as OrienteeAreaKey;
}

export function normalizeOrienteeShiftKey(value: any): OrienteeShiftKey {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'day' || text === 'd' || text === 'day_shift') return 'day';
  if (text === 'night' || text === 'n' || text === 'night_shift') return 'night';
  if (text === 'current') return 'current';
  return '';
}

export function normalizeOrienteeCode(value: any) {
  return normalizeScheduleCode(value).replace(/[^A-Z0-9]/g, '');
}

export function isOrienteeShiftCode(value: any) {
  return isCanonicalOrienteeCode(value);
}

/**
 * Display-only override for a VERIFIED active preceptor/orientee link.
 * No roster or assignment keys are rewritten. The source schedule code remains
 * authoritative for historical events, attendance and scheduling mutations.
 * Route prefixes are deliberately preserved (OC/OG, ONC/ONG, OCN/OGN).
 */
export function linkedOrienteeDisplayCode(
  rosterOrienteeCode: unknown,
  activeTrainerCode: unknown,
  verifiedActiveLink: boolean,
): string {
  const original = String(rosterOrienteeCode || '').trim();
  if (!verifiedActiveLink) return original;
  const orientee = original.toUpperCase();
  const trainer = String(activeTrainerCode || '').trim().toUpperCase();
  const orienteeMatch = /^(O|OC|OG|ONC|ONG|OCN|OGN)(\d{1,3})$/.exec(orientee);
  const trainerMatch = /^([DN])(\d{1,3})$/.exec(trainer);
  if (!orienteeMatch || !trainerMatch) return original;
  const prefix = orienteeMatch[1];
  const nightCode = prefix === 'ONC' || prefix === 'ONG' || prefix === 'OCN' || prefix === 'OGN';
  // Never project a daytime preceptor code onto a night-specific trainee code.
  if (nightCode && trainerMatch[1] !== 'N') return original;
  if (!nightCode && prefix !== 'O' && trainerMatch[1] !== 'D') return original;
  return `${prefix}${trainerMatch[2]}`;
}


export function parseOrienteeCode(value: any, sourceArea?: any, currentShift?: any): ParsedOrienteeCode {
  const parsed = parseCanonicalOrienteeCode(value, {
    sourceArea: normalizeOrienteeAreaKey(sourceArea),
    currentShift: normalizeOrienteeShiftKey(currentShift),
  });
  return parsed as ParsedOrienteeCode;
}

export function extractTrainerNumber(value: any) {
  const text = String(value || '').trim().toUpperCase();
  const match = text.match(/(\d+)(?!.*\d)/);
  return match ? match[1].replace(/^0+/, '') || '0' : '';
}

export function orienteeTrainerCodeCandidates(value: any, targetShift?: any) {
  const code = normalizeOrienteeCode(value);
  if (!isOrienteeShiftCode(code)) return [];

  const suffix = code.replace(/^O+/, '');
  if (!suffix) return [];

  const shift = normalizeOrienteeShiftKey(targetShift);
  const trainerNumber = (code.match(/\d+/g)?.join('') || '').replace(/^0+/, '') || '';
  const candidates = new Set<string>();
  const add = (candidate: any) => {
    const normalized = normalizeOrienteeCode(candidate);
    if (normalized) candidates.add(normalized);
  };

  add(suffix);

  const suffixWithoutRoutingN = suffix.replace(/N/g, '');
  if (suffixWithoutRoutingN && suffixWithoutRoutingN !== suffix) add(suffixWithoutRoutingN);

  if (trainerNumber) add(trainerNumber);
  if (trainerNumber && shift) add(`${shift === 'night' ? 'N' : 'D'}${trainerNumber}`);

  return Array.from(candidates);
}

export function resolveOrienteeTrainerArea(entry: OrienteeLike) {
  const sourceArea = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType);
  const sourceShift = normalizeOrienteeShiftKey(entry?.sourceShift || entry?.targetShift || entry?.trainerShift);
  const resolved = resolveOrienteeTrainerTarget({
    orienteeCode: entry?.orienteeCode || entry?.shiftCode,
    sourceRosterType: sourceArea,
    sourceSheetName: entry?.sourceSheetName,
    sourceShift,
  });
  const derivedArea = normalizeOrienteeAreaKey(resolved.targetArea);
  if (resolved.valid && derivedArea && derivedArea !== 'unassigned') return derivedArea;

  const storedTargetArea = normalizeOrienteeAreaKey(entry?.targetArea);
  if (storedTargetArea && storedTargetArea !== 'unassigned') return storedTargetArea;

  const parsed = parseOrienteeCode(
    entry?.orienteeCode || entry?.shiftCode,
    entry?.sourceRosterType || entry?.rosterType,
    entry?.sourceShift || entry?.trainerShift || entry?.targetShift,
  );
  if (parsed.targetArea) return parsed.targetArea;

  const trainerRosterType = normalizeOrienteeAreaKey(entry?.trainerRosterType);
  if (trainerRosterType) return trainerRosterType;

  const trainerScope = normalizeOrienteeAreaKey(entry?.trainerScope);
  if (trainerScope && trainerScope !== 'unassigned') return trainerScope;

  if (trainerScope === 'unassigned') {
    return normalizeOrienteeAreaKey(entry?.sourceRosterType);
  }

  return normalizeOrienteeAreaKey(entry?.sourceRosterType);
}

export function resolveOrienteeTrainerShift(entry: OrienteeLike, currentShift?: any) {
  const selectedShift = normalizeOrienteeShiftKey(currentShift);
  const sourceArea = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType);
  const sourceShift = normalizeOrienteeShiftKey(entry?.sourceShift || entry?.targetShift || entry?.trainerShift);
  const resolved = resolveOrienteeTrainerTarget({
    orienteeCode: entry?.orienteeCode || entry?.shiftCode,
    sourceRosterType: sourceArea,
    sourceSheetName: entry?.sourceSheetName,
    sourceShift: sourceShift || selectedShift,
  });
  const derivedShift = normalizeOrienteeShiftKey(resolved.targetShift);
  if (resolved.valid && (derivedShift === 'day' || derivedShift === 'night')) return derivedShift;

  const storedTargetShift = normalizeOrienteeShiftKey(entry?.targetShift);
  if (storedTargetShift && storedTargetShift !== 'current') return storedTargetShift;

  const storedTrainerShift = normalizeOrienteeShiftKey(entry?.trainerShift);
  if (storedTrainerShift && storedTrainerShift !== 'current') return storedTrainerShift;

  if (storedTargetShift === 'current' && selectedShift) return selectedShift;
  if (storedTrainerShift === 'current' && selectedShift) return selectedShift;

  const parsed = parseOrienteeCode(
    entry?.orienteeCode || entry?.shiftCode,
    entry?.sourceRosterType || entry?.rosterType,
    entry?.sourceShift || currentShift,
  );
  if (parsed.targetShift === 'current' && selectedShift) return selectedShift;
  return parsed.targetShift || selectedShift;
}

export function resolveOrienteeTargetContext(
  entry: OrienteeLike,
  selectedDate?: any,
  selectedShift?: any,
  selectedArea?: any,
): ResolvedOrienteeTargetContext {
  const cardShift = normalizeOrienteeShiftKey(selectedShift);
  const cardArea = normalizeOrienteeAreaKey(selectedArea);
  const sourceArea = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType || cardArea);
  const sourceShift = normalizeOrienteeShiftKey(entry?.sourceShift || entry?.targetShift || entry?.trainerShift || cardShift);
  const resolved = resolveOrienteeTrainerTarget({
    orienteeCode: entry?.orienteeCode || entry?.shiftCode,
    sourceRosterType: sourceArea || cardArea,
    sourceSheetName: entry?.sourceSheetName,
    sourceShift,
  });
  const parsed = parseOrienteeCode(
    entry?.orienteeCode || entry?.shiftCode,
    sourceArea || cardArea,
    sourceShift || cardShift,
  );
  const resolvedArea = normalizeOrienteeAreaKey(
    (resolved.valid && resolved.targetArea !== 'unassigned' ? resolved.targetArea : '')
      || resolveOrienteeTrainerArea(entry) || parsed.targetArea || sourceArea || cardArea,
  );
  const explicitShift = [resolved.targetShift, entry?.targetShift, entry?.trainerShift, parsed.targetShift, sourceShift]
    .map(normalizeOrienteeShiftKey)
    .find((value) => value === 'day' || value === 'night');
  const targetShift = explicitShift || (cardShift === 'day' || cardShift === 'night' ? cardShift : '');
  const specialTarget = resolved.targetResolutionType === 'special_schedule_code';
  const trainerNumber = specialTarget
    ? ''
    : String(resolved.trainerNumber || entry?.trainerNumber || parsed.trainerNumber || '').replace(/^0+/, '');
  const derivedTargetTrainerCode = resolved.derivedTargetTrainerCode
    || String(entry?.derivedTargetTrainerCode || '')
    || (trainerNumber && (targetShift === 'day' || targetShift === 'night')
      ? `${targetShift === 'night' ? 'N' : 'D'}${trainerNumber}`
      : '');

  return {
    date: String(selectedDate || '').trim(),
    sourceArea,
    sourceShift,
    targetArea: resolvedArea,
    targetShift,
    trainerNumber,
    derivedTargetTrainerCode,
    targetResolutionType: resolved.targetResolutionType,
    specialTargetCode: resolved.specialTargetCode,
    orienteeMetadataNumber: resolved.orienteeMetadataNumber
      || (specialTarget ? String(entry?.orienteeMetadataNumber || '') : ''),
    targetCategory: resolved.targetCategory,
    targetDurationHours: resolved.targetDurationHours,
    parsed,
  };
}

export function orienteeMatchesArea(entry: OrienteeLike, selectedArea: any) {
  const selected = normalizeOrienteeAreaKey(selectedArea);
  if (!selected) return false;
  const target = resolveOrienteeTrainerArea(entry);
  return target === selected;
}

export function trainerMatchesOrienteeShift(trainer: TrainerLike, targetShift: OrienteeShiftKey) {
  const shift = normalizeOrienteeShiftKey(trainer?.shift);
  if (!targetShift || targetShift === 'current') return true;
  if (shift) return shift === targetShift;

  const code = normalizeOrienteeCode(trainer?.shiftCode);
  if (!code) return targetShift === 'day';

  if (targetShift === 'night') {
    return /^N/.test(code) || code.includes('NIGHT');
  }

  // Day matching must include non-night clinic/ambulatory trainer codes such as
  // P1, BR1, RH1, and PBR1. These codes do not always carry an explicit Day
  // marker, so treat any non-night trainer code as Day when no shift field exists.
  return !/^N/.test(code) && !code.includes('NIGHT');
}

export function orienteeMatchesTrainer(trainer: TrainerLike, entry: OrienteeLike, selectedArea?: any, selectedShift?: any) {
  if (trainer?.isExcluded || isOrienteeShiftCode(trainer?.shiftCode)) return false;
  const context = resolveOrienteeTargetContext(entry, '', selectedShift, selectedArea);
  const targetShift = context.targetShift;
  const trainerCode = normalizeOrienteeCode(trainer?.shiftCode);
  const derivedTargetTrainerCode = normalizeOrienteeCode(
    context.derivedTargetTrainerCode || entry?.derivedTargetTrainerCode,
  );
  if (!derivedTargetTrainerCode || trainerCode !== derivedTargetTrainerCode) return false;

  // Prefer the roster/group area over the physical sub-area when matching
  // orientees to trainers. CC schedule rows can carry a sub-area such as "er"
  // while their rosterType is still "cc"; OC44 should therefore match D44
  // from the CC roster even when the trainer row area is "er".
  const trainerRosterArea = normalizeOrienteeAreaKey(trainer?.rosterType || trainer?.category);
  const trainerSubArea = normalizeOrienteeAreaKey(trainer?.area);
  const specialTrainerClassification = context.targetResolutionType === 'special_schedule_code'
    ? classifyScheduleCode(trainer?.shiftCode, { rosterType: trainer?.rosterType || trainer?.category })
    : null;
  const trainerOwnArea = normalizeOrienteeAreaKey(specialTrainerClassification?.area)
    || trainerRosterArea || trainerSubArea;
  const selected = normalizeOrienteeAreaKey(selectedArea);
  if (selected && trainerOwnArea && selected !== trainerOwnArea) return false;

  const trainerArea = selected || trainerOwnArea;
  if (!trainerArea) return false;

  const targetArea = context.targetArea || resolveOrienteeTrainerArea(entry);
  if (targetArea && targetArea !== trainerArea) return false;
  if (!targetArea && !orienteeMatchesArea(entry, trainerArea)) return false;

  return trainerMatchesOrienteeShift(trainer, targetShift);
}

export function formatOrienteeAreaLabel(entry: OrienteeLike) {
  const area = resolveOrienteeTrainerArea(entry);
  if (area === 'cc') return 'CC';
  if (area === 'gc') return 'GC';
  if (area === 'ambulatory') return 'AMB';
  if (area === 'education') return 'EDU';
  if (area === 'er') return 'ER';
  if (area === 'admin') return 'ADMIN';
  return (String(entry?.sourceRosterType || entry?.trainerScope || 'Other').trim() || 'Other').toUpperCase();
}

export function formatOrienteeShiftLabel(value: any) {
  const shift = normalizeOrienteeShiftKey(value);
  if (shift === 'day') return 'Day';
  if (shift === 'night') return 'Night';
  if (shift === 'current') return 'Current shift';
  return 'Not assigned';
}
