/**
 * Authenticated bounded Manpower Needs calls. The app never writes directly to
 * protected request, calendar, Acting or audit collections.
 */
import { auth, cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { isViewAsActive } from '../viewAs/viewAsRuntime';
import { isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';
import { createSlotReadCoordinator } from './slotReadCoordinator';
export const MANPOWER_OPERATIONAL_UI_ENABLED = true as boolean;
export type ManpowerService = 'critical_care' | 'general_care' | 'ambulatory_er' | 'ambulatory_clinics';
export type ManpowerReply = number | { PFT: number; PR: number; BRONCH: number };
export type ManpowerOperationalNeed = Readonly<{
  state: 'ready' | 'upcoming' | 'awaiting_reply' | 'incomplete' | 'unresolved';
  source: 'department_chairperson' | 'load_stats' | 'none';
  value?: number;
  reason?: string;
  hoursValue?: number;
}>;
export type ManpowerClinicNeed = Readonly<{
  dateKey: string;
  state: 'ready' | 'unresolved';
  source: 'department_chairperson' | 'none';
  value?: number;
  breakdown?: Readonly<{ PFT: number; PR: number; BRONCH: number }>;
}>;
export type ManpowerDailyCoverage = Readonly<{
  dateKey: string;
  shift: 'DAY' | 'NIGHT';
  calendarStatus: 'workday' | 'non_workday' | 'unknown';
  areas: Readonly<Record<'cc' | 'gc' | 'er', ManpowerOperationalNeed>>;
  /** Authoritative Clinics staffing reply for dateKey; present only on DAY reads. */
  clinicNeed?: ManpowerClinicNeed;
}>;

const coalescedRead = createSlotReadCoordinator<ManpowerDailyCoverage>(() => auth.currentUser);
export async function loadValidatedManpowerCoverage(input: {
  dateKey: string;
  shift: 'DAY' | 'NIGHT';
}): Promise<ManpowerDailyCoverage> {
  if (!MANPOWER_OPERATIONAL_UI_ENABLED) throw new Error('Manpower Needed is not available yet.');
  if (!auth.currentUser || isViewAsActive() || isExecutiveShowcaseRuntimeActive()) throw new Error('Staffing needs are unavailable.');
  return coalescedRead(`${input.dateKey}_${input.shift}`, async () => {
  // A bounded read action on the existing report callable does not activate dispatch.
  const call = httpsCallable(cloudFunctions, 'loadOperationsPulseReadModel');
  const response = await call({action:'operational_slot', ...input});
  const model = response.data as Partial<ManpowerDailyCoverage> | null;
  if (model?.dateKey !== input.dateKey || model?.shift !== input.shift
    || !model.areas || !model.areas.cc || !model.areas.gc || !model.areas.er) {
    throw new Error('Could not load staffing needs.');
  }
  return model as ManpowerDailyCoverage;
  });
}

export async function submitProtectedManpowerReply(requestId: string, value: ManpowerReply): Promise<{
  ok: true; changed: boolean; state: 'accepted' | 'already_accepted'; requestId: string;
}> {
  if (!MANPOWER_OPERATIONAL_UI_ENABLED) throw new Error('Manpower Needed is not available yet.');
  const call = httpsCallable(cloudFunctions, 'submitManpowerNeededResponse');
  const response = await call({requestId,value});
  const data = response.data as any;
  if (data?.ok !== true || data?.requestId !== requestId
    || !['accepted','already_accepted'].includes(data?.state)) {
    throw new Error('Could not send your response.');
  }
  return {ok:true,changed:data.changed===true,state:data.state,requestId};
}
