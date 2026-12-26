"use strict";
const crypto=require('node:crypto');
const {Timestamp}=require('firebase-admin/firestore');
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');
const {canonicalEmployeeId,evaluateEmployeeAccess}=require('./employeeIdentity');
const {resolveActingSupervisorEffectiveAccess,slotAllowed}=require('./actingSupervisorAccess');
const aliases=require('./shared/roleAliases.json'),previewConfig=require('./shared/viewAsConfig.json');
const pure=require('./dashboardCoveragePure.generated');
const {resolveOrienteeTrainerTarget}=require('./shared/domain/scheduleCodes');
const TYPES=['cc','gc','admin','ambulatory'];
const ACTIVE=['pending_operation_review','approved_schedule_pending_update','pending_line_manager_approval','line_manager_approved','schedule_updated_pending_line_manager_followup','schedule_updated_pending_operation_closure','schedule_updated_pending_line_manager_closure','line_manager_followup_completed','operation_closed','line_manager_closed'];
const NUMBERS=['dayShift','nightShift','ccDay','ccNight','gcDay','gcNight','erDay','erNight','ccStaff','gcStaff','erStaff','activePftClinic','activePrClinic','activeBronchoscopyClinic','activeAmbulatoryClinic','racdCoordinator','educator9D'];
const ROW_FIELDS=['employeeId','employeeIdNormalized','employeeName','rosterType','area','areaLabel','category','categoryLabel','shift','shiftCode','shiftLabel','date','isExcluded','adjustmentStatus'];
const ORIENTEE_FIELDS=['employeeId','employeeIdNormalized','employeeName','rosterType','sourceRosterType','orienteeCode','targetArea','targetShift','sourceShift','date','shiftCode','trainerNumber','trainerScope','trainerRosterType','trainerShift','derivedTargetTrainerCode','targetCategory','targetResolutionType','specialTargetCode','orienteeMetadataNumber','targetDurationHours','orienteeUnassigned'];
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const role=v=>{const k=String(v||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');return Object.keys(aliases).find(r=>aliases[r].includes(k))||'';};
const dateNow=d=>new Date(d.getTime()+10800000).toISOString().slice(0,10);
const {readSchedulePin}=require('./scheduleOperationGuard.cjs');
function id(v){try{return canonicalEmployeeId(v);}catch{return '';}}
function validDate(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
function readVersion(t){return String(t?.seconds||t?._seconds||0).padStart(16,'0')+':'+String(t?.nanoseconds||t?._nanoseconds||0).padStart(9,'0');}
function boundaryMs(value){if(value==null)return null;if(typeof value.toMillis==='function')return value.toMillis();if(typeof value.seconds==='number')return value.seconds*1000;return new Date(value).getTime();}
function safeRow(row,orientee=false){const out={};for(const key of orientee?ORIENTEE_FIELDS:ROW_FIELDS){const value=row[key];if(typeof value==='string')out[key]=value.slice(0,200);else if(typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value))||(key==='targetDurationHours'&&value===null))out[key]=value;}const key=id(row.employeeIdNormalized||row.employeeId);out.employeeId=key;out.employeeIdNormalized=key;if(!orientee){out.areaLabel=String(out.area||'').toUpperCase();out.categoryLabel=String(out.category||out.area||'').toUpperCase();out.shiftLabel=String(out.shiftCode||'');}else{const shift=resolveOrienteeTrainerTarget({orienteeCode:'O1',sourceRosterType:'cc',sourceSheetName:row.sourceSheetName}).sourceShift;if(shift==='day'||shift==='night')out.sourceSheetName=shift==='night'?'Night':'Day';}return out;}

function createDashboardCoverageReadHandler({db,admin,HttpsError,now=()=>new Date()}){
 const fail=(code='permission-denied')=>{throw new HttpsError(code,'Dashboard data is temporarily unavailable.',{completeness:'unavailable'});};
 function identity(data,fallback=''){const normalized=id(data?.employeeIdNormalized),raw=id(data?.employeeId);if(normalized&&raw&&normalized!==raw)fail('failed-precondition');return normalized||raw||id(fallback);}
 function validate(payload){if(!payload||typeof payload!=='object'||Array.isArray(payload)||Buffer.byteLength(JSON.stringify(payload))>4096||Object.keys(payload).some(k=>!['slots','viewAsPreview'].includes(k)))fail('invalid-argument');
  if(!Array.isArray(payload.slots)||!payload.slots.length||payload.slots.length>16)fail('invalid-argument');
  const seen=new Set(),today=dateNow(now());const slots=payload.slots.map(s=>{if(!s||Object.keys(s).some(k=>!['date','shift','area'].includes(k))||!validDate(s.date)||!['DAY','NIGHT'].includes(s.shift)||!['all','cc','gc'].includes(s.area)||Math.abs(Date.parse(s.date)-Date.parse(today))>7*86400000)fail('invalid-argument');const key=[s.date,s.shift,s.area].join('|');if(seen.has(key))fail('invalid-argument');seen.add(key);return{date:s.date,shift:s.shift,area:s.area};});if(new Set(slots.map(s=>s.date)).size>8)fail('invalid-argument');return slots;
 }
 async function rosterReadPin(database){
  try {
   return await readSchedulePin(database,{get:ref=>ref.get()},['roster']);
  } catch(error) {
   if(['SCHEDULE_MODE_UNAVAILABLE','SCHEDULE_GENERATION_UNAVAILABLE'].includes(error?.code))fail('failed-precondition');
   throw error;
  }
 }
 function boundedFacade(transaction,cost,pin=null){
  const wrap=(target,bound)=>new Proxy(target,{get(t,k){if(k==='get')return async()=>{if(!bound||cost.reserved+bound>2500)fail('resource-exhausted');cost.reserved+=bound;const snap=await transaction.get(t);cost.requests++;cost.documents+=Array.isArray(snap.docs)?snap.docs.length:(snap.exists?1:0);if(Array.isArray(snap.docs)&&snap.size>=bound)fail('resource-exhausted');return snap;};if(['collection','doc','where','limit','orderBy'].includes(k))return(...args)=>wrap(t[k](...args),k==='doc'?1:k==='limit'?Number(args[0]):bound);return typeof t[k]==='function'?t[k].bind(t):t[k];}});
  const source=wrap(db,null);
  if(pin?.mode!=='versioned')return source;
  const rosterCollections=new Set(['rosterDailyCoverage','employeeRosters','rosterUploads','onCallDaily',
    'swapAvailabilityIndex','manpowerRosterAttestations']);
  return new Proxy(source,{get(target,key){
    if(key==='collection')return name=>target.collection(
      rosterCollections.has(name)?'scheduleDatasets/'+pin.versions.roster+'/'+name:name);
    return target[key];
  }});
 }
 async function linkedById(database,employeeId){const q=await database.collection('employees').where('employeeIdNormalized','==',employeeId).limit(2).get();if(q.size===1){if(identity(q.docs[0].data(),q.docs[0].id)!==employeeId)fail();return{id:q.docs[0].id,data:q.docs[0].data()||{}};}if(q.size>1)fail();const d=await database.collection('employees').doc(employeeId).get();return d.exists&&identity(d.data(),d.id)===employeeId?{id:d.id,data:d.data()||{}}:null;}
 async function actor(database,context,payload,slots){const uid=context?.auth?.uid;if(typeof uid!=='string'||!uid||uid.length>128||context.auth.token?.firebase?.tenant!=null)fail('unauthenticated');
  const [p,q]=await Promise.all([database.collection('employeeAccessPrincipals').doc(uid).get(),database.collection('employees').where('authUid','==',uid).limit(2).get()]);
  if(!p.exists||q.size!==1)fail();const principal=p.data()||{},real=q.docs[0].data()||{},realRole=role(real.role),realId=identity(real,q.docs[0].id);
  if(!principalHasCurrentAccess(principal,uid,now().getTime())||principal.employeeDocumentId!==q.docs[0].id||principal.employeeId!==realId||role(principal.role)!==realRole||!evaluateEmployeeAccess(real,dateNow(now())).allowed)fail();
  let employee=real,employeeId=realId,employeeDocumentId=q.docs[0].id,viewerRole=realRole,preview=false;
  if(payload.viewAsPreview!=null){const v=payload.viewAsPreview,configured=String(previewConfig.ownerEmail||'').toLowerCase();if(!configured||realRole!=='owner'||String(context.auth.token?.email||'').toLowerCase()!==configured||String(real.email||'').toLowerCase()!==configured||!v||typeof v!=='object')fail();preview=true;
   if(v.mode==='employee'&&typeof v.employeeDocumentId==='string'&&/^[^/]{1,200}$/.test(v.employeeDocumentId)){const d=await database.collection('employees').doc(v.employeeDocumentId).get();if(!d.exists)fail();employee=d.data()||{};employeeDocumentId=d.id;employeeId=identity(employee,d.id);viewerRole=role(employee.role);if(!employeeId||!evaluateEmployeeAccess(employee,dateNow(now())).allowed)fail();}
   else if(v.mode==='role'&&['owner','operation','supervisor','line_manager'].includes(role(v.role))){viewerRole=role(v.role);}else fail();
  }
  let acting=null,managerIds=[];
  if(viewerRole==='employee'){acting=await resolveActingSupervisorEffectiveAccess({db:database,employeeId,employeeName:'',now:now()});if(!acting||slots.some(s=>s.area!=='all'&&!slotAllowed(acting,{targetDate:s.date,targetShift:s.shift,targetArea:s.area})))fail();}
  else if(viewerRole==='line_manager'){/* Dashboard visibility is role-wide; management mutations retain independent employee scope. */}
  else if(!['owner','operation','supervisor'].includes(viewerRole))fail();
  if(!acting&&slots.some(s=>s.area!=='all'))fail('invalid-argument');
  const scopeKey=hash([uid,realId,employeeDocumentId,employeeId,viewerRole,preview,managerIds,acting&&[acting.area,acting.assignment,acting.nextSlot,acting.expiresAtIso]]);
  const ends=[boundaryMs(principal.accessEndsAt),acting?Date.parse(acting.expiresAtIso):null];
  for(const person of [real,employee]){const access=evaluateEmployeeAccess(person,dateNow(now()));if(validDate(access.effectiveAccessEndDate))ends.push(Date.parse(access.effectiveAccessEndDate+'T21:00:00Z'));}
  const finiteEnds=ends.filter(value=>value!==null&&Number.isFinite(value));
  return{uid,realId,employeeId,employeeDocumentId,displayName:String(employee.fullName||employee.employeeName||'Employee').slice(0,200),role:viewerRole,preview,acting,managerIds,scopeKey,validUntil:finiteEnds.length?new Date(Math.min(...finiteEnds)).toISOString():null,principalVersion:readVersion(p.updateTime),readAt:readVersion(p.readTime)};
 }
 async function managerCanName(database,who,targetId,cache,names=new Map()){if(targetId===who.employeeId){names.set(targetId,who.displayName);return true;}if(!who.managerIds.includes(targetId))return false;if(cache.has(targetId))return cache.get(targetId);if(cache.size>=200)fail('resource-exhausted');
  const person=await linkedById(database,targetId);if(!person||person.data.isActive===false){cache.set(targetId,false);return false;}
  const first=x=>id(x?.lineManagerId||x?.lineManagerEmployeeId||x?.lineManager);const direct=first(person.data);let allowed=direct===who.employeeId;if(!allowed&&direct){const parent=await linkedById(database,direct);allowed=!!parent&&parent.data.isActive!==false&&first(parent.data)===who.employeeId;}cache.set(targetId,allowed);if(allowed)names.set(targetId,String(person.data.fullName||person.data.employeeName||'Employee').slice(0,200));return allowed;
 }
 async function read(payload,context){const slots=validate(payload),cost={reserved:0,requests:0,documents:0};
  const result=await db.runTransaction(async tx=>{
   const pin=await rosterReadPin(boundedFacade(tx,cost));
   const database=boundedFacade(tx,cost,pin),who=await actor(database,context,payload,slots),dates=[...new Set(slots.map(s=>s.date))].sort(),sources=[],versions={},rosters={},events={},bookings=new Map();
   // R5.1: Independent, read-only Firestore calls run concurrently in bounded
   // two-date waves. Promise.all preserves date/type order for rosterVersion.
   // All reads still belong to the SAME consistent read-only transaction.
   const types=who.acting&&slots.every(s=>s.area!=='all')?[who.acting.area]:TYPES;
   const fetchDate=async date=>{
    const [revision,documents,eventQuery]=await Promise.all([
     database.collection('dashboardCoverageRevisions').doc(date).get(),
     Promise.all(types.map(type=>database.collection('rosterDailyCoverage').doc(date+'_'+type).get())),
     database.collection('shiftEvents').where('affectedDates','array-contains',date).where('status','in',ACTIVE).limit(120).get(),
    ]);
    const value=revision.exists?Number(revision.data()?.revision||0):0;
    if(!Number.isSafeInteger(value)||value<0)fail('failed-precondition');
    const rosterDocs=documents.map((d,index)=>{
     const type=types[index];if(!d.exists)fail('failed-precondition');
     const raw=d.data()||{};
     if(raw.date!==date||raw.rosterType!==type||!Array.isArray(raw.onDutyStaffDay)||!Array.isArray(raw.onDutyStaffNight)||!Array.isArray(raw.coverageStaff)||!Array.isArray(raw.orienteeStaff))fail('failed-precondition');
     return{raw,version:[d.id,readVersion(d.updateTime)]};
    });
    const normalizedEvents=eventQuery.docs.map(d=>{const e=d.data()||{};const eid=identity(e);if(!eid)fail('failed-precondition');return{id:d.id,employeeId:eid,employeeIdNormalized:eid,employeeName:'Employee',eventType:String(e.eventType||''),eventTypeLabel:'Event',status:e.status,startDate:e.startDate||'',endDate:e.endDate||'',affectedDates:Array.isArray(e.affectedDates)?e.affectedDates:[],shift:e.shift||'',area:e.area||'',originalShiftCode:e.originalShiftCode||'',newShiftCode:e.newShiftCode||'',code:e.code||'',hours:Number(e.hours)||0,codeChangeSequence:Number(e.codeChangeSequence)||0,operationalRevision:Number(e.operationalRevision)||0,createdAt:e.createdAt};});
    return{date,value,rosterDocs,normalizedEvents};
   };
   for(let start=0;start<dates.length;start+=2){
    const batch=await Promise.all(dates.slice(start,start+2).map(fetchDate));
    for(const item of batch){
     versions[item.date]=item.value;
     rosters[item.date]=item.rosterDocs.map(doc=>doc.raw);
     for(const doc of item.rosterDocs)sources.push(doc.version);
     events[item.date]=item.normalizedEvents;
    }
   }
   for(const label of new Set(dates.map(d=>pure.getPeriodForDate(d).label))){const q=await database.collection('bookings').where('periodLabels','array-contains',label).limit(300).get();for(const d of q.docs)bookings.set(d.id,d.data()||{});}
   const bookingImpacts=[...bookings].flatMap(([key,raw])=>{const impacts=pure.normalizeBookingLeaveImpacts(key,raw);if(impacts.length)identity(raw);return impacts;}),detailProofs=new Map(),detailNames=new Map(),identityCache=new Map(),coverage=[];
   for(const slot of slots){const docs=rosters[slot.date];for(const raw of docs)for(const field of ['onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff']){if(raw[field].length>1000)fail('resource-exhausted');for(const row of raw[field])if(!identity(row))fail('failed-precondition');}const base=pure.selectCoverageDayFromDocuments({date:slot.date,docs,forcedShift:slot.shift,currentSlot:{date:slot.date,shift:slot.shift}});
    // The shared selector's legacy aggregate-only case is not proof of zero.
    const recounted=pure.selectCoverageDayWithEventImpacts(base,[{id:'completeness',eventType:'early_leave',status:'operation_closed',affectedDates:[slot.date],startDate:slot.date,endDate:slot.date}]);
    for(const k of NUMBERS)if(k!=='racdCoordinator'&&Number(base[k])!==Number(recounted[k]))fail('failed-precondition');
    const allRows=[...base.onDutyStaffDay,...base.onDutyStaffNight,...base.coverageStaff,...base.orienteeStaff];if(allRows.some(r=>!identity(r)))fail('failed-precondition');
    const known=new Set(allRows.map(r=>id(r.employeeIdNormalized||r.employeeId)));const impacts=[...events[slot.date],...bookingImpacts.filter(e=>e.affectedDates.includes(slot.date))];
    for(const impact of impacts){const key=id(impact.employeeIdNormalized||impact.employeeId);if(!key)fail('failed-precondition');if(!known.has(key)){if(!identityCache.has(key))identityCache.set(key,await linkedById(database,key));const person=identityCache.get(key);if(!person)fail('failed-precondition');impact.employeeName=String(person.data.fullName||person.data.employeeName||'Employee').slice(0,200);}}
    const day=pure.selectCoverageDayWithEventImpacts(base,impacts),out={date:slot.date,activeShift:slot.shift.toLowerCase(),projectionTotalsAuthoritative:true,detailsScope:slot.area==='all'?'operational':who.acting?'acting':'operational'};
    if(!who.acting||slot.area==='all')out.availableCodeKeys={day:pure.selectAvailableShiftCodeTargets({days:[day],shift:'day',includeSupervisor:true,includeAmbulatoryCodeChange:true}).map(t=>t.key),night:pure.selectAvailableShiftCodeTargets({days:[day],shift:'night',includeSupervisor:true,includeAmbulatoryCodeChange:true}).map(t=>t.key)};
    const rows=async(list,orientee=false)=>{const accepted=[];for(const r of list){const rid=id(r.employeeIdNormalized||r.employeeId);if(!rid)fail('failed-precondition');if(who.acting&&slot.area!=='all'&&(String(r.area||r.targetArea||'').toLowerCase()!==who.acting.area||String(r.shift||r.targetShift||r.sourceShift||'').toUpperCase()!==slot.shift))continue;/* Verified Dashboard viewers receive the same roster staff rows; no Line Manager name filter. */const clean=safeRow(r,orientee);/* Keep the source-derived name for every verified Dashboard viewer. */accepted.push(clean);}return accepted;};
    for(const k of NUMBERS){if(!Number.isFinite(day[k])||day[k]<0)fail('failed-precondition');if(!who.acting||slot.area==='all'||k===who.acting.area+(slot.shift==='NIGHT'?'Night':'Day')||k===who.acting.area+'Staff')out[k]=day[k];}
    out.onDutyStaffDay=slot.shift==='DAY'||!who.acting||slot.area==='all'?await rows(day.onDutyStaffDay):[];out.onDutyStaffNight=slot.shift==='NIGHT'||!who.acting||slot.area==='all'?await rows(day.onDutyStaffNight):[];out.coverageStaff=await rows(day.coverageStaff);out.orienteeStaff=await rows(day.orienteeStaff,true);coverage.push({slot,day:out});
    if(['onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff'].some(key=>out[key].length>1000))fail('resource-exhausted');
   }
   return{schemaVersion:1,scopeKey:who.scopeKey,authorizedSlots:slots,rosterVersion:hash(pin.mode==='versioned'?[pin,sources]:sources),_scheduleReadPin:pin,eventRevision:versions,sourceReadTime:who.readAt,generatedAt:now().toISOString(),completeness:'complete',coverage,validUntil:who.validUntil,_actor:who,_detailChecks:[...detailProofs.entries()]};
  },{readOnly:true});
  // Check live access again after the consistent source snapshot, before output.
  let writes=0;
  await db.runTransaction(async tx=>{
   const pin=await rosterReadPin(boundedFacade(tx,cost));
   if(hash(pin)!==hash(result._scheduleReadPin))fail('failed-precondition');
   const database=boundedFacade(tx,cost,pin),a=await actor(database,context,payload,slots),checks=new Map();for(const [target,allowed]of result._detailChecks)if(await managerCanName(database,a,target,checks)!==allowed)fail();
   if(a.scopeKey!==result.scopeKey||a.principalVersion!==result._actor.principalVersion)fail();
   if(cost.reserved+1>2500)fail('resource-exhausted');cost.reserved++;
   const ref=db.collection('dashboardCoverageActorGrants').doc(a.uid),prior=await tx.get(ref);cost.requests++;cost.documents+=prior.exists?1:0;
   const grant={schemaVersion:1,employeeId:a.realId,revoked:false,dates:a.acting&&!a.preview?[...new Set(slots.map(s=>s.date))].sort():[],expiresAt:a.acting&&!a.preview?Timestamp.fromDate(new Date(a.acting.expiresAtIso)):null};
   if(!prior.exists||hash(prior.data())!==hash(grant)){tx.set(ref,grant,{merge:false});writes=1;}
  });
  delete result._actor;delete result._detailChecks;delete result._scheduleReadPin;result.readBudget={...cost};result.writeBudget=writes;return result;
 }
 return read;
}
module.exports={createDashboardCoverageReadHandler,ACTIVE,NUMBERS,readVersion};
