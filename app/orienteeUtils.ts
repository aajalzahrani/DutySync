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
  orienteeUnassigned?: boolean;
  sourceRosterType?: string;
  rosterType?: string;
};

export type ParsedOrienteeCode = {
  isOrientee: boolean;
  normalizedCode: string;
  trainerNumber: string;
  targetArea: OrienteeAreaKey;
  targetShift: OrienteeShiftKey;
  isCrossArea: boolean;
  isUnassigned: boolean;
};

export type ResolvedOrienteeTargetContext = {
  date: string;
  sourceArea: OrienteeAreaKey;
  sourceShift: OrienteeShiftKey;
  targetArea: OrienteeAreaKey;
  targetShift: OrienteeShiftKey;
  trainerNumber: string;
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
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

export function isOrienteeShiftCode(value: any) {
  const code = normalizeOrienteeCode(value);
  if (!code) return false;
  if (code === 'OFF' || code.startsWith('OFF')) return false;
  return code === 'O' || /^O[A-Z0-9]*$/.test(code);
}

export function parseOrienteeCode(value: any, sourceArea?: any, currentShift?: any): ParsedOrienteeCode {
  const code = normalizeOrienteeCode(value);
  const source = normalizeOrienteeAreaKey(sourceArea);
  const fallbackShift = normalizeOrienteeShiftKey(currentShift) || 'current';

  if (!isOrienteeShiftCode(code)) {
    return {
      isOrientee: false,
      normalizedCode: code,
      trainerNumber: '',
      targetArea: '',
      targetShift: '',
      isCrossArea: false,
      isUnassigned: false,
    };
  }

  const trainerNumber = (code.match(/\d+/g)?.join('') || '').replace(/^0+/, '') || '';
  const suffix = code.replace(/^O+/, '');
  const hasC = suffix.includes('C');
  const hasG = suffix.includes('G');
  const hasN = suffix.includes('N');
  const isAmbulatorySource = source === 'ambulatory';

  // Ambulatory orientee codes route to CC/GC trainers by the code letters:
  // OC21 -> Day CC trainer 21, OG21 -> Day GC trainer 21,
  // ONC21/OCN21 -> Night CC trainer 21, ONG21/OGN21 -> Night GC trainer 21.
  // Ambulatory itself is only the orientee source, not the trainer target group.
  if (isAmbulatorySource) {
    const ambiguousArea = hasC && hasG;
    const routedArea: OrienteeAreaKey = ambiguousArea ? 'unassigned' : hasC ? 'cc' : hasG ? 'gc' : '';
    const trainerCodeSuffix = suffix.replace(/[CGN]/g, '');
    const hasSpecificAmbulatoryTrainerCode = !routedArea && /[A-Z]/.test(trainerCodeSuffix) && /\d/.test(trainerCodeSuffix);
    const targetArea: OrienteeAreaKey = routedArea || (hasSpecificAmbulatoryTrainerCode ? 'ambulatory' : 'unassigned');
    return {
      isOrientee: true,
      normalizedCode: code || 'O',
      trainerNumber,
      targetArea,
      targetShift: hasN ? 'night' : 'day',
      isCrossArea: !!routedArea,
      isUnassigned: !trainerNumber || !targetArea || targetArea === 'unassigned' || ambiguousArea,
    };
  }

  return {
    isOrientee: true,
    normalizedCode: code || 'O',
    trainerNumber,
    targetArea: source,
    targetShift: hasN ? 'night' : fallbackShift,
    isCrossArea: false,
    isUnassigned: !trainerNumber,
  };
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

function orienteeTargetsSpecificTrainerCode(value: any) {
  const code = normalizeOrienteeCode(value);
  if (!isOrienteeShiftCode(code)) return false;
  const suffix = code.replace(/^O+/, '');
  // Routing letters C/G/N identify target area/shift for orientees; they should not
  // force an exact trainer shift-code match such as C21 or NC21. Match the trainer
  // by scoped target shift + target group + numeric suffix instead.
  const routingOnly = suffix.replace(/[CGN]/g, '');
  return /[A-Z]/.test(routingOnly);
}

export function resolveOrienteeTrainerArea(entry: OrienteeLike) {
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
  const sourceShift = normalizeOrienteeShiftKey(entry?.sourceShift || entry?.targetShift || entry?.trainerShift);
  const parsed = parseOrienteeCode(
    entry?.orienteeCode || entry?.shiftCode,
    sourceArea || cardArea,
    sourceShift || cardShift,
  );
  const resolvedArea = normalizeOrienteeAreaKey(
    resolveOrienteeTrainerArea(entry) || parsed.targetArea || sourceArea || cardArea,
  );
  const explicitShift = [entry?.targetShift, entry?.trainerShift, parsed.targetShift, sourceShift]
    .map(normalizeOrienteeShiftKey)
    .find((value) => value === 'day' || value === 'night');
  const targetShift = explicitShift || (cardShift === 'day' || cardShift === 'night' ? cardShift : '');

  return {
    date: String(selectedDate || '').trim(),
    sourceArea,
    sourceShift,
    targetArea: resolvedArea,
    targetShift,
    trainerNumber: String(entry?.trainerNumber || parsed.trainerNumber || '').replace(/^0+/, ''),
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

  const parsed = parseOrienteeCode(
    entry?.orienteeCode || entry?.shiftCode,
    entry?.sourceRosterType || entry?.rosterType || selectedArea,
    entry?.sourceShift || selectedShift,
  );
  const targetShift = resolveOrienteeTrainerShift(entry, selectedShift) || parsed.targetShift || normalizeOrienteeShiftKey(selectedShift);
  const orienteeCode = entry?.orienteeCode || entry?.shiftCode;
  const trainerCode = normalizeOrienteeCode(trainer?.shiftCode);
  const targetCodes = orienteeTrainerCodeCandidates(orienteeCode, targetShift);
  const hasExactCodeTarget = orienteeTargetsSpecificTrainerCode(orienteeCode);

  if (hasExactCodeTarget) {
    if (!targetCodes.includes(trainerCode)) return false;
  } else {
    const trainerNumber = extractTrainerNumber(trainer?.shiftCode);
    const orienteeNumber = parsed.trainerNumber || String(entry?.trainerNumber || '').replace(/^0+/, '') || '';
    if (!trainerNumber || !orienteeNumber || trainerNumber !== orienteeNumber) return false;
  }

  // Prefer the roster/group area over the physical sub-area when matching
  // orientees to trainers. CC schedule rows can carry a sub-area such as "er"
  // while their rosterType is still "cc"; OC44 should therefore match D44
  // from the CC roster even when the trainer row area is "er".
  const trainerRosterArea = normalizeOrienteeAreaKey(trainer?.rosterType || trainer?.category);
  const trainerSubArea = normalizeOrienteeAreaKey(trainer?.area);
  const trainerOwnArea = trainerRosterArea || trainerSubArea;
  const selected = normalizeOrienteeAreaKey(selectedArea);
  if (selected && trainerOwnArea && selected !== trainerOwnArea) return false;

  const trainerArea = selected || trainerOwnArea;
  if (!trainerArea) return false;

  const targetArea = resolveOrienteeTrainerArea(entry) || parsed.targetArea;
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
