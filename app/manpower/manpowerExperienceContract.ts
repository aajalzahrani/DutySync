/**
 * Read-only UX contracts. The server remains authoritative.
 * Never infer missing staffing need from Ideal Coverage or a client cache.
 * This module intentionally has no Firebase, React or network dependencies.
 */
import type { ManpowerDailyCoverage, ManpowerOperationalNeed, ManpowerService, ManpowerReply } from './manpowerOperationalService';

export type ManpowerCoverageArea = 'cc' | 'gc' | 'er';
export type OperationalTileNeed = Readonly<{
  active: true;
  state: ManpowerOperationalNeed['state'];
  source: ManpowerOperationalNeed['source'];
  finalNeed: number | null;
  gap: number | null;
}>;

const AREAS: ReadonlyArray<ManpowerCoverageArea> = ['cc', 'gc', 'er'];
const SERVICES: ReadonlyArray<ManpowerService> = [
  'critical_care', 'general_care', 'ambulatory_er', 'ambulatory_clinics',
];
const STATES: ReadonlyArray<ManpowerOperationalNeed['state']> = [
  'ready', 'upcoming', 'awaiting_reply', 'incomplete', 'unresolved',
];
export function slotKey(dateKey: string, shift: 'DAY' | 'NIGHT') {
  return `${dateKey}_${shift}`;
}
export function isExactManpowerService(value: unknown): value is ManpowerService {
  return typeof value === 'string' && SERVICES.includes(value as ManpowerService);
}
export function safeManpowerRequest(notification: {
  type?: string; entityType?: string; requestId?: string; manpowerService?: string;
} | null | undefined) {
  if (!notification || notification.type !== 'manpower_needed'
    || notification.entityType !== 'manpower_needed'
    || !isExactManpowerService(notification.manpowerService)) return null;
  const requestId = notification.requestId;
  if (typeof requestId !== 'string'
    || !/^\d{4}-\d{2}-\d{2}_(DAY|NIGHT|CLINIC)_(critical_care|general_care|ambulatory_er|ambulatory_clinics)$/.test(requestId)
    || !requestId.endsWith(`_${notification.manpowerService}`)) return null;
  const shift = requestId.split('_')[1];
  if ((notification.manpowerService === 'ambulatory_clinics') !== (shift === 'CLINIC')) return null;
  return Object.freeze({requestId, service:notification.manpowerService});
}
export function parseExplicitStaffCount(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value.trim())) return null;
  const count = Number(value.trim());
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}
export function validateReplyForm(service: ManpowerService, values: {total:string;PFT:string;PR:string;BRONCH:string}): ManpowerReply | null {
  if (service === 'ambulatory_clinics') {
    const PFT = parseExplicitStaffCount(values.PFT);
    const PR = parseExplicitStaffCount(values.PR);
    const BRONCH = parseExplicitStaffCount(values.BRONCH);
    return PFT === null || PR === null || BRONCH === null ? null : {PFT,PR,BRONCH};
  }
  const total = parseExplicitStaffCount(values.total);
  if (total === null || (service === 'general_care' && total < 2)) return null;
  return total;
}
const unavailable = (state: ManpowerOperationalNeed['state'] = 'unresolved'): OperationalTileNeed =>
  Object.freeze({ active:true, state, source:'none' as const, finalNeed:null, gap:null });

export function projectManpowerTileNeed(input: {
  dateKey:string; shift:'DAY'|'NIGHT'; area:ManpowerCoverageArea; countedStaff:number;
  model?:ManpowerDailyCoverage|null;
}): OperationalTileNeed {
  const {dateKey,shift,area,countedStaff,model} = input;
  if (!AREAS.includes(area) || !model || model.dateKey !== dateKey || model.shift !== shift
    || !['workday','non_workday'].includes(model.calendarStatus)) return unavailable();
  const need = model.areas?.[area];
  if (!need || !STATES.includes(need.state)) return unavailable();
  if (need.state !== 'ready') return unavailable(need.state);
  if (!['department_chairperson','load_stats'].includes(need.source)
    || typeof need.value !== 'number' || !Number.isSafeInteger(need.value)
    || need.value < 0 || !Number.isSafeInteger(countedStaff) || countedStaff < 0) {
    return unavailable();
  }
  return Object.freeze({active:true,state:'ready',source:need.source,finalNeed:need.value,
    gap:countedStaff-need.value});
}
export function manpowerStatusCopy(need: OperationalTileNeed): string {
  if (need.state === 'ready' && need.finalNeed !== null) return need.gap !== null && need.gap < 0
    ? `Short ${Math.abs(need.gap)}` : 'On target';
  if (need.state === 'awaiting_reply') return 'Awaiting response';
  if (need.state === 'upcoming') return 'Upcoming';
  return 'Need unavailable';
}
