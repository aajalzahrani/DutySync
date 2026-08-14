import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import {
  assertApprovedSchedulingSetupPath,
  assertNoUndefinedSchedulingData,
  sanitizeSchedulingFirestoreData,
} from './schedulingFirestoreSerialization';
import { createDefaultSchedulingRuleSet } from './schedulingEngine/schedulingRuleDefaults';
import type { SchedulingRuleSet } from './schedulingEngine/schedulingRules';
import { createDefaultScheduleGroups, type SchedulingGroupSettings } from './schedulingEngine/settingsSchema';
import { buildRecommendedCodeCatalog } from './schedulingEngine/production/schedulingCodeCatalog';
import { setDoc } from './viewAs/guardedFirestore';

export type SchedulingShiftCodeType = 'day' | 'evening' | 'night' | 'off' | 'admin' | 'onCall' | 'custom';

export type SchedulingCodeCatalogRecord = {
  code: string;
  label: string;
  type: SchedulingShiftCodeType;
  startTime?: string;
  endTime?: string;
  countsAsWorkDay: boolean;
  countsAsNight: boolean;
  countsAsWeekend: boolean;
  minRestHoursAfter: number;
  allowedForGroups?: string[];
  active: boolean;
  updatedAt?: any;
  updatedBy?: string | null;
  catalogEntryId?: string;
  workforceGroup?: 'CC' | 'GC';
  codeNumber?: number;
  dayCode?: string;
  nightCode?: string;
  unit?: string;
  patientAgeGroup?: string;
  hospital?: string;
  roleType?: 'normal_coverage' | 'special_role';
  seasonalStatus?: 'all_year' | 'seasonal';
  transitionGroup?: string;
  notes?: string | null;
};

export type SchedulingWorkingAreaCatalogRecord = {
  areaId: string;
  label: string;
  active: boolean;
  notes?: string;
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingMasterDataStatus = {
  codeCount: number;
  groupCount: number;
  workingAreaCount: number;
  ruleSetExists: boolean;
};

const DEFAULT_CODES: SchedulingCodeCatalogRecord[] = buildRecommendedCodeCatalog().map((item) => ({
  code: item.catalogEntryId,
  label: `${item.workforceGroup} ${item.unit} ${item.codeNumber}`,
  type: 'custom',
  countsAsWorkDay: true,
  countsAsNight: true,
  countsAsWeekend: true,
  minRestHoursAfter: 12,
  allowedForGroups: [`${item.workforceGroup}_SHIFTS`],
  active: item.active,
  ...item,
}));

const DEFAULT_AREAS: SchedulingWorkingAreaCatalogRecord[] = [
  { areaId: 'CC', label: 'Critical Care', active: true },
  { areaId: 'GC', label: 'General Care', active: true },
  { areaId: 'ER', label: 'Emergency Coverage', active: true },
  { areaId: 'AMB', label: 'Ambulatory', active: true },
  { areaId: 'EDU', label: 'Education', active: true },
  { areaId: 'ADMIN', label: 'Admin', active: true },
];

async function docExists(path: string, id: string) {
  return (await getDoc(doc(db, path, id))).exists();
}

function setSchedulingSetupDoc(collectionPath: string, documentId: string, payload: Record<string, unknown>) {
  assertApprovedSchedulingSetupPath(collectionPath, documentId);
  const cleanPayload = sanitizeSchedulingFirestoreData(payload);
  assertNoUndefinedSchedulingData(cleanPayload, `${collectionPath}/${documentId}`);
  return setDoc(doc(db, collectionPath, documentId), cleanPayload, { merge: true });
}

export async function getSchedulingMasterDataStatus(): Promise<SchedulingMasterDataStatus> {
  const codeChecks = await Promise.all(DEFAULT_CODES.map((item) => docExists('schedulingCodeCatalog', item.code)));
  const groupDefaults = createDefaultScheduleGroups();
  const groupChecks = await Promise.all(groupDefaults.map((item) => docExists('schedulingGroups', item.homeGroup)));
  const areaChecks = await Promise.all(DEFAULT_AREAS.map((item) => docExists('schedulingWorkingAreas', item.areaId)));
  const ruleSetExists = await docExists('schedulingRuleSets', 'rca-default');

  return {
    codeCount: codeChecks.filter(Boolean).length,
    groupCount: groupChecks.filter(Boolean).length,
    workingAreaCount: areaChecks.filter(Boolean).length,
    ruleSetExists,
  };
}

export async function seedSchedulingMasterDataDefaults(updatedBy: string | null) {
  const timestamp = serverTimestamp();
  const groups: SchedulingGroupSettings[] = createDefaultScheduleGroups();
  const ruleSet: SchedulingRuleSet = createDefaultSchedulingRuleSet();

  await Promise.all([
    ...DEFAULT_CODES.map((item) =>
      setSchedulingSetupDoc('schedulingCodeCatalog', item.code, { ...item, updatedAt: timestamp, updatedBy }),
    ),
    ...groups.map((item) =>
      setSchedulingSetupDoc('schedulingGroups', item.homeGroup, { ...item, groupId: item.homeGroup, active: item.isActive, updatedAt: timestamp, updatedBy }),
    ),
    ...DEFAULT_AREAS.map((item) =>
      setSchedulingSetupDoc('schedulingWorkingAreas', item.areaId, { ...item, updatedAt: timestamp, updatedBy }),
    ),
    setSchedulingSetupDoc('schedulingRuleSets', 'rca-default', { ...ruleSet, id: 'rca-default', localOnly: false, updatedAt: timestamp, updatedBy }),
  ]);

  return getSchedulingMasterDataStatus();
}

export const SCHEDULING_MASTER_DATA_DEFAULT_TOTALS = {
  codes: DEFAULT_CODES.length,
  groups: createDefaultScheduleGroups().length,
  workingAreas: DEFAULT_AREAS.length,
  ruleSets: 1,
};
