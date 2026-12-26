import { doc, onSnapshot } from 'firebase/firestore';
import { auth, cloudFunctions, db } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { viewAsGeneration } from '../viewAs/viewAsRuntime';
import type { CoverageDay } from './coverage/coverageTypes';

export type DashboardProjectionSlot = Readonly<{date:string;shift:'DAY'|'NIGHT';area:'all'|'cc'|'gc'}>;
export type DashboardCoverageProjection = Readonly<{
 schemaVersion:1;scopeKey:string;authorizedSlots:DashboardProjectionSlot[];rosterVersion:string;
 eventRevision:Record<string,number>;sourceReadTime:string;generatedAt:string;completeness:'complete';
 coverage:Array<{slot:DashboardProjectionSlot;day:CoverageDay}>;validUntil:string|null;
 readBudget:{reserved:number;requests:number;documents:number};writeBudget:number;
 leaseDeadlineMonotonic?:number;
}>;
const monotonicNow=()=>typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():Date.now();
function withLease(data:DashboardCoverageProjection,elapsed:number):DashboardCoverageProjection{if(!data.validUntil)return data;const remaining=Date.parse(data.validUntil)-Date.parse(data.generatedAt)-Math.max(0,elapsed);if(remaining<=0)throw Object.assign(new Error('Dashboard data is temporarily unavailable.'),{code:'permission-denied'});return{...data,leaseDeadlineMonotonic:monotonicNow()+remaining};}
export function dashboardProjectionLeaseRemaining(data:DashboardCoverageProjection){return data.leaseDeadlineMonotonic==null?0:Math.max(0,data.leaseDeadlineMonotonic-monotonicNow());}
let epoch=0,previousUser=auth.currentUser;
let activeDashboardIdentity = "";
let activeViewAsGeneration = viewAsGeneration();
const pending=new Map<string,Promise<DashboardCoverageProjection>>();
const versions=new Map<string,{time:string;revisions:Record<string,number>}>();
let interestedSlots: DashboardProjectionSlot[] = [];
let interestedKind = '';
export function currentDashboardProjectionSlots(){return interestedSlots.map(slot=>({...slot}));}
export function setDashboardProjectionInterest(slots:readonly DashboardProjectionSlot[],kind:string){if(previousUser!==auth.currentUser)resetDashboardProjectionSession();interestedSlots=slots.map(slot=>({...slot}));interestedKind=kind;}
export function invalidateDashboardProjection(){epoch++;pending.clear();}
export function resetDashboardProjectionSession(){invalidateDashboardProjection();versions.clear();interestedSlots=[];interestedKind='';previousUser=auth.currentUser;activeDashboardIdentity='';activeViewAsGeneration=viewAsGeneration();}
/** Mounting a second Dashboard screen for the same verified viewer must not revoke in-flight work. */
export function ensureDashboardProjectionSession(identity:string){
 const generation=viewAsGeneration();
 if(previousUser===auth.currentUser&&activeViewAsGeneration===generation&&activeDashboardIdentity===identity)return;
 resetDashboardProjectionSession();
 activeDashboardIdentity=identity;
 activeViewAsGeneration=generation;
}
export class DashboardProjectionStaleError extends Error {code='dashboard/stale';constructor(){super('Dashboard data changed.');}}
function invalid():never{throw new Error('Dashboard data is temporarily unavailable.');}
const metrics=['dayShift','nightShift','ccDay','ccNight','gcDay','gcNight','erDay','erNight','ccStaff','gcStaff','erStaff','activePftClinic','activePrClinic','activeBronchoscopyClinic','activeAmbulatoryClinic','racdCoordinator','educator9D'];
const rowKeys=new Set(['employeeId','employeeIdNormalized','employeeName','rosterType','sourceRosterType','sourceSheetName','area','areaLabel','category','categoryLabel','shift','shiftCode','shiftLabel','date','isExcluded','adjustmentStatus','orienteeCode','targetArea','targetShift','sourceShift','trainerNumber','trainerScope','trainerRosterType','trainerShift','derivedTargetTrainerCode','targetCategory','targetResolutionType','specialTargetCode','orienteeMetadataNumber','targetDurationHours','orienteeUnassigned']);
export function validateDashboardProjection(raw:any,slots:readonly DashboardProjectionSlot[]):DashboardCoverageProjection{
 const topKeys=new Set(['schemaVersion','scopeKey','authorizedSlots','rosterVersion','eventRevision','sourceReadTime','generatedAt','completeness','coverage','validUntil','readBudget','writeBudget']);
 if(!raw||typeof raw!=='object'||Object.keys(raw).some(key=>!topKeys.has(key))||!raw.readBudget||Object.keys(raw.readBudget).some(key=>!['reserved','requests','documents'].includes(key))||['reserved','requests','documents'].some(key=>!Number.isSafeInteger(raw.readBudget[key])||raw.readBudget[key]<0)||raw.readBudget.reserved>2500||raw.readBudget.documents>raw.readBudget.reserved||raw.readBudget.requests>raw.readBudget.reserved||!Number.isSafeInteger(raw.writeBudget)||raw.writeBudget<0||raw.writeBudget>1)invalid();
 if(!raw||raw.schemaVersion!==1||raw.completeness!=='complete'||!/^[a-f0-9]{64}$/.test(raw.scopeKey)||!/^[a-f0-9]{64}$/.test(raw.rosterVersion)||!/^\d{16}:\d{9}$/.test(raw.sourceReadTime)||!Array.isArray(raw.coverage)||raw.coverage.length!==slots.length||JSON.stringify(raw.authorizedSlots)!==JSON.stringify(slots)||!Number.isFinite(Date.parse(raw.generatedAt)))invalid();
 const dates=new Set(slots.map(s=>s.date));if(!raw.eventRevision||Object.keys(raw.eventRevision).some(d=>!dates.has(d))||[...dates].some(d=>!Number.isSafeInteger(raw.eventRevision[d])||raw.eventRevision[d]<0))invalid();
 for(let i=0;i<slots.length;i++){const {slot,day}=raw.coverage[i]||{};if(JSON.stringify(slot)!==JSON.stringify(slots[i])||!day||day.date!==slot.date||day.activeShift!==slot.shift.toLowerCase()||day.projectionTotalsAuthoritative!==true||!['managed','acting','operational'].includes(day.detailsScope))invalid();
  const allowed=new Set(['date','activeShift','projectionTotalsAuthoritative','detailsScope','availableCodeKeys',...metrics,'onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff']);if(Object.keys(day).some(k=>!allowed.has(k)))invalid();
  if(day.availableCodeKeys&&(['day','night'].some(shift=>!Array.isArray(day.availableCodeKeys[shift])||day.availableCodeKeys[shift].length>200||day.availableCodeKeys[shift].some((key:any)=>typeof key!=='string'||!/^[a-z_]+\|[A-Z0-9]+$/.test(key)))))invalid();
  for(const key of metrics)if(Object.hasOwn(day,key)&&(!Number.isFinite(day[key])||day[key]<0))invalid();
  if(slot.area==='all'&&metrics.some(k=>!Number.isFinite(day[k])))invalid();
  if(slot.area!=='all'&&Object.keys(day).some(k=>metrics.includes(k)&&![slot.area+(slot.shift==='DAY'?'Day':'Night'),slot.area+'Staff'].includes(k)))invalid();
  for(const key of ['onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff']){if(!Array.isArray(day[key])||day[key].length>1000)invalid();for(const row of day[key]){if(!row||typeof row!=='object'||Object.keys(row).some(k=>!rowKeys.has(k))||typeof row.employeeName!=='string'||!String(row.employeeIdNormalized||row.employeeId||''))invalid();}}
 }
 if(raw.validUntil!==null&&(!Number.isFinite(Date.parse(raw.validUntil))||Date.parse(raw.validUntil)<=Date.parse(raw.generatedAt)))invalid();return raw;
}
export function loadDashboardCoverageProjection(slots:readonly DashboardProjectionSlot[],force=false,consumer:'dashboard'|'events'='dashboard'):Promise<DashboardCoverageProjection>{
 if(previousUser!==auth.currentUser)resetDashboardProjectionSession();
 // A forced Events read is independent; it must not cancel a Dashboard read.
 // Identity/lease invalidation remains explicit through reset/invalidate.
 const user=auth.currentUser,generation=viewAsGeneration(),captured=epoch;
 if(!user)return Promise.reject(Object.assign(new Error('Please sign in again.'),{code:'unauthenticated'}));
 const key=JSON.stringify([user.uid,generation,captured,consumer,slots]),existing=force?null:pending.get(key);if(existing)return existing;
 const startedAt=monotonicNow();
 const request=Promise.resolve(httpsCallable(cloudFunctions,'readDashboardEventCoverage')({slots})).then(response=>{
  if(user!==auth.currentUser||generation!==viewAsGeneration()||captured!==epoch)throw new DashboardProjectionStaleError();
  const data=withLease(validateDashboardProjection(response.data,slots),monotonicNow()-startedAt),versionKey=[consumer,user.uid,generation,data.scopeKey].join('|'),prior=versions.get(versionKey);
  if(prior&&(data.sourceReadTime<prior.time||Object.keys(data.eventRevision).some(d=>data.eventRevision[d]<(prior.revisions[d]||0))))throw new DashboardProjectionStaleError();
  versions.set(versionKey,{time:data.sourceReadTime,revisions:{...prior?.revisions,...data.eventRevision}});return data;
 }).finally(()=>{if(pending.get(key)===request)pending.delete(key);});if(!force)pending.set(key,request);return request;
}
export function acceptEmbeddedDashboardProjection(raw:unknown,requestElapsedMs=0):DashboardCoverageProjection{
 if(!auth.currentUser||!interestedSlots.length)throw new DashboardProjectionStaleError();
 const data=withLease(validateDashboardProjection(raw,interestedSlots),requestElapsedMs);
 if(data.coverage.some(item=>item.day.detailsScope!==interestedKind))throw new DashboardProjectionStaleError();
 const key=['dashboard',auth.currentUser.uid,viewAsGeneration(),data.scopeKey].join('|'),prior=versions.get(key);
 if(prior&&(data.sourceReadTime<prior.time||Object.keys(data.eventRevision).some(d=>data.eventRevision[d]<(prior.revisions[d]||0))))throw new DashboardProjectionStaleError();
 invalidateDashboardProjection();versions.set(key,{time:data.sourceReadTime,revisions:{...prior?.revisions,...data.eventRevision}});return data;
}
export function subscribeToDashboardCoverageRevisions(input:{dates:readonly string[];baseline:Record<string,number>;onChange:()=>void;onUnverified:(error?:any)=>void;onVerified:()=>void}){
 const user=auth.currentUser,generation=viewAsGeneration();if(!user)return()=>{};let active=true;const dates=[...new Set(input.dates)],seen={...input.baseline};
 if(dates.length>8||dates.some(date=>!/^\d{4}-\d{2}-\d{2}$/.test(date)))invalid();
 const unverified=new Set(dates);let grantVerified=false;
 const current=()=>active&&user===auth.currentUser&&generation===viewAsGeneration();
 const verified=()=>{if(!unverified.size&&grantVerified)input.onVerified();};
 const stops=dates.map(date=>onSnapshot(doc(db,'dashboardCoverageRevisions',date),{includeMetadataChanges:true},snapshot=>{if(!current())return;if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){unverified.add(date);input.onUnverified();return;}const revision=snapshot.exists()?Number(snapshot.data().revision):0;if(!Number.isSafeInteger(revision)||revision<0||revision<(seen[date]||0)){unverified.add(date);input.onUnverified();return;}unverified.delete(date);verified();if(revision>(seen[date]||0)){seen[date]=revision;input.onChange();}},error=>{if(current()){unverified.add(date);input.onUnverified(error);}}));
 stops.push(onSnapshot(doc(db,'dashboardCoverageActorGrants',user.uid),{includeMetadataChanges:true},snapshot=>{if(!current())return;if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){grantVerified=false;input.onUnverified();return;}if(!snapshot.exists()||snapshot.data().schemaVersion!==1||snapshot.data().revoked!==false){grantVerified=false;input.onUnverified({code:'dashboard/scope-changed'});return;}grantVerified=true;verified();},error=>{if(current()){grantVerified=false;input.onUnverified(error);}}));
 return()=>{active=false;stops.forEach(stop=>stop());};
}
