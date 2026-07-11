import type { CodeCatalogEntry, WorkforceGroup } from './schedulingBusinessTypes';

type UnitRange = {
  group: WorkforceGroup;
  unit: string;
  start: number;
  end: number;
  age: CodeCatalogEntry['patientAgeGroup'];
  hospital: string;
  transitionGroup: string;
};

const UNIT_RANGES: UnitRange[] = [
  { group: 'CC', unit: 'AICU', start: 1, end: 12, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'CC_ADULT' },
  { group: 'CC', unit: 'PICU', start: 13, end: 18, age: 'Pediatric', hospital: 'Children Specialized Hospital', transitionGroup: 'CC_PEDIATRIC' },
  { group: 'CC', unit: 'NICU', start: 19, end: 24, age: 'Neonatal', hospital: 'Women Specialized Hospital', transitionGroup: 'CC_NEONATAL' },
  { group: 'CC', unit: 'NCCU', start: 25, end: 27, age: 'Neonatal', hospital: 'Women Specialized Hospital', transitionGroup: 'CC_NEONATAL' },
  { group: 'CC', unit: 'CCU', start: 28, end: 30, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'CC_ADULT' },
  { group: 'CC', unit: 'CVICU', start: 31, end: 34, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'CC_ADULT' },
  { group: 'CC', unit: 'PCVICU', start: 35, end: 38, age: 'Pediatric', hospital: 'Children Specialized Hospital', transitionGroup: 'CC_PEDIATRIC' },
  { group: 'CC', unit: 'ICU D', start: 39, end: 39, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'CC_ADULT' },
  { group: 'CC', unit: 'Adult ED / OPD', start: 40, end: 43, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'CC_ADULT' },
  { group: 'CC', unit: 'Pediatric ED', start: 44, end: 47, age: 'Pediatric', hospital: 'Children Specialized Hospital', transitionGroup: 'CC_PEDIATRIC' },
  { group: 'GC', unit: 'Children Specialized Hospital', start: 1, end: 10, age: 'Pediatric', hospital: 'Children Specialized Hospital', transitionGroup: 'GC_PEDIATRIC' },
  { group: 'GC', unit: 'Main Hospital', start: 11, end: 20, age: 'Adult', hospital: 'Main Hospital', transitionGroup: 'GC_ADULT' },
  { group: 'GC', unit: 'Rehabilitation Hospital', start: 21, end: 22, age: 'Mixed', hospital: 'Rehabilitation Hospital', transitionGroup: 'GC_MIXED' },
  { group: 'GC', unit: 'Women Specialized Hospital / Wards & ER', start: 23, end: 24, age: 'Adult', hospital: 'Women Specialized Hospital', transitionGroup: 'GC_ADULT' },
  { group: 'GC', unit: 'Adult CCRT', start: 25, end: 25, age: 'Adult', hospital: 'All Hospitals', transitionGroup: 'GC_ADULT' },
  { group: 'GC', unit: 'Pediatric CCRT', start: 28, end: 28, age: 'Pediatric', hospital: 'Children Specialized Hospital', transitionGroup: 'GC_PEDIATRIC' },
];

export function buildRecommendedCodeCatalog(): CodeCatalogEntry[] {
  return UNIT_RANGES.flatMap((range) => {
    const entries: CodeCatalogEntry[] = [];
    for (let codeNumber = range.start; codeNumber <= range.end; codeNumber += 1) {
      entries.push({
        catalogEntryId: `${range.group}-${String(codeNumber).padStart(2, '0')}`,
        workforceGroup: range.group,
        codeNumber,
        dayCode: `D${codeNumber}`,
        nightCode: `N${codeNumber}`,
        unit: range.unit,
        patientAgeGroup: range.age,
        hospital: range.hospital,
        active: true,
        roleType: 'normal_coverage',
        seasonalStatus: 'all_year',
        transitionGroup: range.transitionGroup,
        notes: null,
      });
    }
    return entries;
  });
}
export function normalizeCodeCatalogRecord(id: string, value: Record<string, unknown>): CodeCatalogEntry | null {
  const group = String(value.workforceGroup || '').toUpperCase();
  const codeNumber = Number(value.codeNumber);
  if ((group !== 'CC' && group !== 'GC') || !Number.isInteger(codeNumber) || codeNumber < 1) return null;
  return {
    catalogEntryId: String(value.catalogEntryId || id),
    workforceGroup: group,
    codeNumber,
    dayCode: String(value.dayCode || `D${codeNumber}`).toUpperCase(),
    nightCode: String(value.nightCode || `N${codeNumber}`).toUpperCase(),
    unit: String(value.unit || value.area || '').trim(),
    patientAgeGroup: (['Adult', 'Pediatric', 'Neonatal', 'Mixed'].includes(String(value.patientAgeGroup)) ? value.patientAgeGroup : 'Mixed') as CodeCatalogEntry['patientAgeGroup'],
    hospital: String(value.hospital || value.building || '').trim(),
    active: value.active !== false,
    roleType: value.roleType === 'special_role' ? 'special_role' : 'normal_coverage',
    seasonalStatus: value.seasonalStatus === 'seasonal' ? 'seasonal' : 'all_year',
    transitionGroup: String(value.transitionGroup || value.allowedTransitionGroup || `${group}_GENERAL`),
    notes: value.notes == null ? null : String(value.notes),
  };
}

export function validateCodeCatalog(catalog: CodeCatalogEntry[]): string[] {
  const expected = buildRecommendedCodeCatalog();
  const activeKeys = new Set(catalog.filter((item) => item.active && item.roleType === 'normal_coverage').map((item) => `${item.workforceGroup}:${item.codeNumber}`));
  const missing = expected.filter((item) => !activeKeys.has(`${item.workforceGroup}:${item.codeNumber}`));
  return missing.length ? [`The Code Catalog is missing ${missing.length} accepted CC/GC coverage codes.`] : [];
}

export function catalogUnits(catalog: CodeCatalogEntry[]): Array<{ workforceGroup: WorkforceGroup; unit: string }> {
  const values = new Map<string, { workforceGroup: WorkforceGroup; unit: string }>();
  catalog.filter((item) => item.active && item.roleType === 'normal_coverage').forEach((item) => values.set(`${item.workforceGroup}:${item.unit}`, { workforceGroup: item.workforceGroup, unit: item.unit }));
  return [...values.values()].sort((a, b) => `${a.workforceGroup}:${a.unit}`.localeCompare(`${b.workforceGroup}:${b.unit}`));
}
