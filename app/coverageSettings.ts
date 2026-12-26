export type CoverageShiftMode = 'day' | 'night';

export type AreaConfig = {
  idealHours: number;
  minDay: number;
  minNight: number;
};

export type ClinicConfig = {
  idealCount: number;
};

export type CoverageSettingsDoc = {
  version: number;
  ccAreas: Record<string, AreaConfig>;
  gcAreas: Record<string, AreaConfig>;
  erArea: AreaConfig;
  ccttBronchArea: AreaConfig;
  clinics: Record<string, ClinicConfig>;
  education: {
    educator9DIdealCount: number;
  };
  ccIdealCount: number;
  gcIdealCount: number;
  erIdealCount: number;
  activePftClinicIdealCount: number;
  activePrClinicIdealCount: number;
  activeBronchoscopyClinicIdealCount: number;
  activeAmbulatoryClinicIdealCount: number;
  educator9DIdealCount: number;
};

export const CC_AREA_ORDER = ['GICU', 'NCCU', 'CVICU', 'CCU', 'PCVICU', 'Old PICU', 'New PICU', 'NICU', 'ICU D'] as const;
export const GC_AREA_ORDER = ['MH', 'CH', 'WSH', 'RH', 'Adult CCRT', 'Peds CCRT'] as const;
export const CLINIC_AREA_ORDER = ['pft', 'pr', 'bronchoscopy', 'ambulatory'] as const;

export const DEFAULT_IDEAL_HOURS = 17;

const DEFAULT_CC_AREAS: Record<string, AreaConfig> = {
  GICU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 5, minNight: 5 },
  NCCU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  CVICU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
  CCU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
  PCVICU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
  'Old PICU': { idealHours: DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
  'New PICU': { idealHours: DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
  NICU: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 3, minNight: 3 },
  'ICU D': { idealHours: DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
};

const DEFAULT_GC_AREAS: Record<string, AreaConfig> = {
  MH: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  CH: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  WSH: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  RH: { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  'Adult CCRT': { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
  'Peds CCRT': { idealHours: DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
};

const DEFAULT_ER_AREA: AreaConfig = {
  idealHours: DEFAULT_IDEAL_HOURS,
  minDay: 2,
  minNight: 2,
};

const DEFAULT_CCTT_BRONCH_AREA: AreaConfig = {
  idealHours: DEFAULT_IDEAL_HOURS,
  minDay: 0,
  minNight: 0,
};

const DEFAULT_CLINICS: Record<string, ClinicConfig> = {
  pft: { idealCount: 4 },
  pr: { idealCount: 1 },
  bronchoscopy: { idealCount: 1 },
  ambulatory: { idealCount: 1 },
};

export function defaultCoverageSettings(): CoverageSettingsDoc {
  const base: CoverageSettingsDoc = {
    version: 2,
    ccAreas: cloneAreaMap(DEFAULT_CC_AREAS),
    gcAreas: cloneAreaMap(DEFAULT_GC_AREAS),
    erArea: { ...DEFAULT_ER_AREA },
    ccttBronchArea: { ...DEFAULT_CCTT_BRONCH_AREA },
    clinics: cloneClinicMap(DEFAULT_CLINICS),
    education: { educator9DIdealCount: 1 },
    ccIdealCount: 19,
    gcIdealCount: 14,
    erIdealCount: 3,
    activePftClinicIdealCount: 4,
    activePrClinicIdealCount: 1,
    activeBronchoscopyClinicIdealCount: 1,
    activeAmbulatoryClinicIdealCount: 1,
    educator9DIdealCount: 1,
  };
  return applyLegacyMirror(base);
}

export function normalizeCoverageSettings(raw: any, legacyLoadStatsRaw?: any): CoverageSettingsDoc {
  const defaults = defaultCoverageSettings();
  const normalized: CoverageSettingsDoc = {
    ...defaults,
    version: Number(raw?.version || defaults.version),
    ccAreas: normalizeAreaMap(raw?.ccAreas, defaults.ccAreas, legacyLoadStatsRaw?.cc),
    gcAreas: normalizeAreaMap(raw?.gcAreas, defaults.gcAreas, legacyLoadStatsRaw?.gc),
    erArea: normalizeArea(raw?.erArea, defaults.erArea),
    ccttBronchArea: normalizeArea(raw?.ccttBronchArea, defaults.ccttBronchArea),
    clinics: normalizeClinicMap(raw?.clinics, defaults.clinics, raw),
    education: {
      educator9DIdealCount: safeNumber(raw?.education?.educator9DIdealCount, safeNumber(raw?.educator9DIdealCount, defaults.education.educator9DIdealCount)),
    },
    ccIdealCount: safeNumber(raw?.ccIdealCount, defaults.ccIdealCount),
    gcIdealCount: safeNumber(raw?.gcIdealCount, defaults.gcIdealCount),
    erIdealCount: safeNumber(raw?.erIdealCount, defaults.erIdealCount),
    activePftClinicIdealCount: safeNumber(raw?.activePftClinicIdealCount, defaults.activePftClinicIdealCount),
    activePrClinicIdealCount: safeNumber(raw?.activePrClinicIdealCount, defaults.activePrClinicIdealCount),
    activeBronchoscopyClinicIdealCount: safeNumber(raw?.activeBronchoscopyClinicIdealCount, defaults.activeBronchoscopyClinicIdealCount),
    activeAmbulatoryClinicIdealCount: safeNumber(raw?.activeAmbulatoryClinicIdealCount, defaults.activeAmbulatoryClinicIdealCount),
    educator9DIdealCount: safeNumber(raw?.educator9DIdealCount, defaults.educator9DIdealCount),
  };

  return applyLegacyMirror(normalized, raw);
}

export function coverageSettingsToFirestore(settings: CoverageSettingsDoc) {
  const normalized = applyLegacyMirror(settings);
  return {
    version: 2,
    ccAreas: normalized.ccAreas,
    gcAreas: normalized.gcAreas,
    erArea: normalized.erArea,
    ccttBronchArea: normalized.ccttBronchArea,
    clinics: normalized.clinics,
    education: normalized.education,
    ccIdealCount: normalized.ccIdealCount,
    gcIdealCount: normalized.gcIdealCount,
    erIdealCount: normalized.erIdealCount,
    activePftClinicIdealCount: normalized.activePftClinicIdealCount,
    activePrClinicIdealCount: normalized.activePrClinicIdealCount,
    activeBronchoscopyClinicIdealCount: normalized.activeBronchoscopyClinicIdealCount,
    activeAmbulatoryClinicIdealCount: normalized.activeAmbulatoryClinicIdealCount,
    educator9DIdealCount: normalized.educator9DIdealCount,
  };
}

export function coverageSettingsToLegacyLoadStats(settings: CoverageSettingsDoc) {
  return {
    cc: Object.fromEntries(CC_AREA_ORDER.map((area) => [area, settings.ccAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS])),
    gc: Object.fromEntries(GC_AREA_ORDER.map((area) => [area, settings.gcAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS])),
    er: { ER: settings.erArea?.idealHours ?? DEFAULT_IDEAL_HOURS },
  };
}

export function getCoverageMinimumTotal(settings: CoverageSettingsDoc, group: 'cc' | 'gc' | 'er', shift: CoverageShiftMode) {
  if (group === 'er') {
    const minValue = shift === 'day' ? safeNumber(settings?.erArea?.minDay) : safeNumber(settings?.erArea?.minNight);
    return minValue > 0 ? minValue : safeNumber(settings?.erIdealCount, 3);
  }

  const source = group === 'cc' ? settings.ccAreas : settings.gcAreas;
  const sum = Object.values(source || {}).reduce((total, item) => total + (shift === 'day' ? safeNumber(item?.minDay) : safeNumber(item?.minNight)), 0);
  if (sum > 0) return sum;
  return safeNumber(group === 'cc' ? settings?.ccIdealCount : settings?.gcIdealCount, group === 'cc' ? 19 : 14);
}

export function getAreaMinimum(settings: CoverageSettingsDoc, group: 'cc' | 'gc' | 'er', area: string, shift: CoverageShiftMode) {
  if (group === 'er') {
    return shift === 'day' ? safeNumber(settings?.erArea?.minDay) : safeNumber(settings?.erArea?.minNight);
  }
  const item = group === 'cc' ? settings?.ccAreas?.[area] : settings?.gcAreas?.[area];
  return shift === 'day' ? safeNumber(item?.minDay) : safeNumber(item?.minNight);
}

export function getAreaIdealHours(settings: CoverageSettingsDoc, group: 'cc' | 'gc' | 'er', area: string) {
  if (group === 'er') return safeNumber(settings?.erArea?.idealHours, DEFAULT_IDEAL_HOURS);
  const item = group === 'cc' ? settings?.ccAreas?.[area] : settings?.gcAreas?.[area];
  return safeNumber(item?.idealHours, DEFAULT_IDEAL_HOURS);
}

export function getClinicIdealCount(settings: CoverageSettingsDoc, key: string) {
  return safeNumber(settings?.clinics?.[key]?.idealCount, safeNumber((settings as any)?.[clinicLegacyKey(key)], DEFAULT_CLINICS[key]?.idealCount || 0));
}

export function getEducationIdealCount(settings: CoverageSettingsDoc) {
  return safeNumber(settings?.education?.educator9DIdealCount, safeNumber(settings?.educator9DIdealCount, 1));
}

export function computeNeedByHours(totalHours: number, idealHours: number) {
  const hours = safeNumber(totalHours);
  const ideal = safeNumber(idealHours);
  if (ideal <= 0 || hours <= 0) return 0;
  return hours / ideal;
}

export function computeFinalNeed(totalHours: number, idealHours: number, minimumCoverage: number) {
  return Math.max(computeNeedByHours(totalHours, idealHours), safeNumber(minimumCoverage));
}

export function safeNumber(value: any, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function applyLegacyMirror(settings: CoverageSettingsDoc, raw?: any) {
  const next = {
    ...settings,
    ccAreas: cloneAreaMap(settings.ccAreas),
    gcAreas: cloneAreaMap(settings.gcAreas),
    erArea: { ...settings.erArea },
    ccttBronchArea: { ...settings.ccttBronchArea },
    clinics: cloneClinicMap(settings.clinics),
    education: { ...settings.education },
  };

  next.ccIdealCount = getCoverageMinimumTotal(next, 'cc', 'day');
  next.erIdealCount = safeNumber(raw?.erIdealCount, Math.max(next.erArea.minDay, next.erArea.minNight, next.erIdealCount));
  next.gcIdealCount = safeNumber(raw?.gcIdealCount, next.gcIdealCount);
  next.activePftClinicIdealCount = getClinicIdealCount(next, 'pft');
  next.activePrClinicIdealCount = getClinicIdealCount(next, 'pr');
  next.activeBronchoscopyClinicIdealCount = getClinicIdealCount(next, 'bronchoscopy');
  next.activeAmbulatoryClinicIdealCount = getClinicIdealCount(next, 'ambulatory');
  next.educator9DIdealCount = getEducationIdealCount(next);
  return next;
}

function normalizeAreaMap(raw: any, defaults: Record<string, AreaConfig>, legacyIdealRaw?: any) {
  const result: Record<string, AreaConfig> = {};
  Object.keys(defaults).forEach((key) => {
    const legacyIdeal = legacyIdealRaw?.[key];
    result[key] = {
      idealHours: safeNumber(raw?.[key]?.idealHours, safeNumber(legacyIdeal, defaults[key].idealHours)),
      minDay: safeNumber(raw?.[key]?.minDay, defaults[key].minDay),
      minNight: safeNumber(raw?.[key]?.minNight, defaults[key].minNight),
    };
  });
  return result;
}

function normalizeArea(raw: any, defaults: AreaConfig) {
  return {
    idealHours: safeNumber(raw?.idealHours, defaults.idealHours),
    minDay: safeNumber(raw?.minDay, defaults.minDay),
    minNight: safeNumber(raw?.minNight, defaults.minNight),
  };
}

function normalizeClinicMap(raw: any, defaults: Record<string, ClinicConfig>, legacyRaw?: any) {
  const result: Record<string, ClinicConfig> = {};
  Object.keys(defaults).forEach((key) => {
    result[key] = {
      idealCount: safeNumber(raw?.[key]?.idealCount, safeNumber(legacyRaw?.[clinicLegacyKey(key)], defaults[key].idealCount)),
    };
  });
  return result;
}

function clinicLegacyKey(key: string) {
  if (key === 'pft') return 'activePftClinicIdealCount';
  if (key === 'pr') return 'activePrClinicIdealCount';
  if (key === 'bronchoscopy') return 'activeBronchoscopyClinicIdealCount';
  return 'activeAmbulatoryClinicIdealCount';
}

function cloneAreaMap(map: Record<string, AreaConfig>) {
  return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, { ...value }]));
}

function cloneClinicMap(map: Record<string, ClinicConfig>) {
  return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, { ...value }]));
}
