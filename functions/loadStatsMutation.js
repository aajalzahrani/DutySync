'use strict';
const { createRosterOperationScope } = require('./rosterOperationScope.cjs');
const {FieldValue} = require('firebase-admin/firestore');
const crypto=require('node:crypto');
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');
const identity=require('./employeeIdentity');
const {normalizeRole}=require('./roles');
const coverage=require('./shared/domain/coverageSettings');
const policy=require('./shared/domain/manpowerNeededPolicy');
const rosterAuthority=require('./shared/domain/manpowerRosterAuthority');
const acting=require('./actingSupervisorAccess');
const ATTESTATIONS='loadStatsShiftAttestations';
const SERVICES={cc:'critical_care',gc:'general_care',er:'ambulatory_er',clinics:'ambulatory_clinics'};
function fail(code){const e=new Error(code);e.code=code;throw e;}
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));return value;}
function digest(data){return crypto.createHash('sha256').update(JSON.stringify(stable({date:data.date,shift:data.shift,group:data.group,
  areas:data.areas,submissionStatus:data.submissionStatus,explicitAreas:data.explicitAreas||[],explicitInputSchemaVersion:data.explicitInputSchemaVersion||0,revision:data.revision,
  ...(Array.isArray(data.verifiedInputAreas)?{verifiedInputAreas:data.verifiedInputAreas}:{})}))).digest('hex');}
function verifiedStats(data,proof,id){return !!data&&!!proof&&proof.schemaVersion===1&&proof.source==='authenticated_load_stats_save'
  &&proof.documentId===id&&Number.isSafeInteger(data.revision)&&data.revision>0&&proof.revision===data.revision
  &&typeof proof.actorUid==='string'&&!!proof.actorUid&&proof.digest===digest(data);}
function normalizeInput(data,settings){
  if(!data||!SERVICES[data.group]||!data.areas||typeof data.areas!=='object'||Array.isArray(data.areas))fail('invalid-argument');
  try{policy.createTarget({service:SERVICES[data.group],dateKey:data.date,shift:data.shift});}catch{fail('invalid-argument');}
  const expected=policy.AREA_ORDER[data.group];
  if(Object.keys(data.areas).some(area=>!expected.includes(area)))fail('invalid-argument');
  const areas={};
  for(const area of expected){const row=data.areas[area];if(row==null)continue;
    if(data.group==='clinics'){
      if(!Number.isSafeInteger(row.patientCount)||row.patientCount<0)fail('invalid-argument');
      areas[area]={patientCount:row.patientCount};
    }else{
      if(!['active','closed','no_patients'].includes(row.operationalStatus)||typeof row.hours!=='number'||!Number.isFinite(row.hours)||row.hours<0)fail('invalid-argument');
      if(row.operationalStatus==='active'?row.hours<=0:row.hours!==0)fail('invalid-argument');
      const ideal=coverage.getAreaIdealHours(settings,data.group,area);
      areas[area]={hours:row.hours,requiredStaff:coverage.computeNeedByHours(row.hours,ideal),operationalStatus:row.operationalStatus};
    }
  }
  return{date:data.date,shift:data.shift,group:data.group,areas,schemaVersion:2,
    submissionStatus:Object.keys(areas).length===expected.length?'complete':'in_progress',
    ...(data.group==='clinics'?{explicitInputSchemaVersion:1,explicitAreas:Object.keys(areas)}:{})};
}

/** Preserve existing displayed progress, but never certify a historical row
 * without an authenticated save. Completion is evaluated AFTER the merge. */
function mergeLoadStatsRows({group, current, input, previousVerified}) {
  const expected=policy.AREA_ORDER[group];
  if (!expected) fail('invalid-argument');
  const currentAreas=current?.areas && typeof current.areas==='object' && !Array.isArray(current.areas)?current.areas:{};
  const areas={...currentAreas,...input.areas};
  const previouslyVerified=new Set(previousVerified
    ? (Array.isArray(current.verifiedInputAreas)?current.verifiedInputAreas:
       expected.filter(area=>Object.prototype.hasOwnProperty.call(currentAreas,area))) : []);
  const verifiedInputAreas=expected.filter(area=>Object.prototype.hasOwnProperty.call(input.areas,area)||previouslyVerified.has(area));
  const fullArea=area=>{
    if (!verifiedInputAreas.includes(area)) return false;
    const row=areas[area];
    if (!row || typeof row!=='object') return false;
    if (group==='clinics') return Number.isSafeInteger(row.patientCount)&&row.patientCount>=0;
    if (!['active','closed','no_patients'].includes(row.operationalStatus)
      || typeof row.hours!=='number'||!Number.isFinite(row.hours)||row.hours<0
      || typeof row.requiredStaff!=='number'||!Number.isFinite(row.requiredStaff)||row.requiredStaff<0) return false;
    return row.operationalStatus==='active' ? row.hours>0 : row.hours===0&&row.requiredStaff===0;
  };
  const complete=expected.every(fullArea);
  const clinicExplicit=group==='clinics'
    ? expected.filter(area=>verifiedInputAreas.includes(area)&&fullArea(area)) : [];
  return {
    areas,verifiedInputAreas,
    submissionStatus:complete?'complete':'in_progress',
    ...(group==='clinics'?{explicitInputSchemaVersion:1,explicitAreas:clinicExplicit}:{}),
    complete,
  };
}
async function actingAccess(tx,db,principal,employeeName,now){
  const schedule = await createRosterOperationScope({ db }).transactionCollections(tx);
  const docs=[];const dates=[...new Set(acting.activeWindowSlots(now).map(s=>s.dateKey))];
  for(const date of dates)for(const group of ['cc','gc','admin']){
    const id=date+'_'+group;const raw=await tx.get(schedule('rosterDailyCoverage').doc(id));
    const proof=await tx.get(schedule(rosterAuthority.COLLECTION).doc(id));
    const row=raw.exists?raw.data():null;
    if(!rosterAuthority.verifiedRoster(row,proof.exists?proof.data():null,id))continue;
    // Only fields covered by the current protected roster digest are authority.
    for(const member of [...row.onDutyStaffDay,...row.coverageStaff]){
      let employeeId;try{employeeId=identity.canonicalEmployeeId(member.employeeIdNormalized||member.employeeId);}catch{continue;}
      if(employeeId!==principal.employeeId)continue;
      docs.push({rosterType:group,shifts:{[date]:{code:member.shiftCode,rosterType:group}}});
    }
  }
  const txDb={collection:name=>({doc:id=>({get:()=>tx.get(db.collection(name).doc(id))})})};
  return acting.resolveActingSupervisorEffectiveAccess({db:txDb,employeeId:principal.employeeId,employeeName,docs,now});
}
async function saveLoadStatsShift({db,payload,context,clock=()=>new Date()}){
  const uid=context?.auth?.uid;
  if(typeof uid!=='string'||!uid||uid.includes('/')||context?.auth?.token?.firebase?.tenant!=null)fail('permission-denied');
  if(payload?.viewAsPreview||payload?.showcase||payload?.simulated||!Number.isSafeInteger(payload?.expectedRevision)||payload.expectedRevision<0)fail('invalid-argument');
  if(Buffer.byteLength(JSON.stringify(payload.data||{}))>64000)fail('invalid-argument');
  return db.runTransaction(async tx=>{
    const now=clock(),principalSnap=await tx.get(db.collection('employeeAccessPrincipals').doc(uid));
    const principal=principalSnap.exists?principalSnap.data():null;
    if(!principalHasCurrentAccess(principal,uid,now.getTime()))fail('permission-denied');
    const employeeSnap=await tx.get(db.collection('employees').doc(principal.employeeDocumentId));
    const employee=employeeSnap.exists?employeeSnap.data():null;
    const principalRole=normalizeRole(principal.role);
    // A principal's role remains authoritative; never promote an unknown raw role
    // through normalizeRole's fallback-to-employee behavior.
    if((principalRole==='employee'||principalRole==='orientee')&&principal.role!==principalRole)fail('permission-denied');
    if(!employee||employee.authUid!==uid||normalizeRole(employee.role)!==principalRole
      ||identity.canonicalEmployeeId(employee.employeeIdNormalized||employee.employeeId)!==principal.employeeId
      ||!identity.evaluateEmployeeAccess(employee,identity.todayIsoRiyadh(now)).allowed)fail('permission-denied');
    const settingsSnap=await tx.get(db.collection('settings').doc('coverage'));
    const row=normalizeInput(payload.data,coverage.normalizeCoverageSettings(settingsSnap.exists?settingsSnap.data():null,null));
    const id=row.date+'_'+row.shift+'_'+row.group.toUpperCase();
    if(payload.documentId!==id)fail('invalid-argument');
    if(!['owner','operation','line_manager','supervisor'].includes(principalRole)){
      const access=await actingAccess(tx,db,principal,String(employee.fullName||employee.employeeName||''),now);
      if(!acting.slotAllowed(access,{targetDate:row.date,targetShift:row.shift,targetArea:row.group}))fail('permission-denied');
    }
    const ref=db.collection('loadStatsShifts').doc(id),snap=await tx.get(ref),current=snap.exists?snap.data():{};
    const previousProofSnap=await tx.get(db.collection(ATTESTATIONS).doc(id));
    const previousVerified=verifiedStats(current,previousProofSnap.exists?previousProofSnap.data():null,id);
    const operationHash=crypto.createHash('sha256').update(JSON.stringify(stable({uid,id,expectedRevision:payload.expectedRevision,row}))).digest('hex');
    const auditRef=db.collection('loadStatsShiftAuditLogs').doc(operationHash),audit=await tx.get(auditRef);
    if(audit.exists)return{ok:true,idempotent:true,revision:audit.data().revision};
    const revision=current.revision==null?0:current.revision;
    if(!Number.isSafeInteger(revision)||revision!==payload.expectedRevision)fail('aborted');
    const merged=mergeLoadStatsRows({group:row.group,current,input:row,previousVerified});
    const {areas,verifiedInputAreas,submissionStatus,explicitAreas,explicitInputSchemaVersion}=merged;
    const relevant=policy.AREA_ORDER[row.group].map(area=>areas[area]).filter(Boolean);
    const next={...current,...row,areas,verifiedInputAreas,submissionStatus,
      ...(row.group==='clinics'?{explicitAreas,explicitInputSchemaVersion}:{}),
      revision:revision+1,updatedAt:FieldValue.serverTimestamp(),updatedBy:principal.employeeId,
      updatedByName:String(employee.fullName||employee.employeeName||''),
      totalHours:row.group==='clinics'?0:relevant.reduce((n,a)=>n+(Number(a.hours)||0),0),
      totalRequiredStaff:row.group==='clinics'?0:relevant.reduce((n,a)=>n+(Number(a.requiredStaff)||0),0),
      totalPatients:row.group==='clinics'?relevant.reduce((n,a)=>n+(Number(a.patientCount)||0),0):0};
    if(merged.complete)next.submittedAt=FieldValue.serverTimestamp();
    else delete next.submittedAt;
    tx.set(ref,next);
    tx.set(db.collection(ATTESTATIONS).doc(id),{schemaVersion:1,source:'authenticated_load_stats_save',documentId:id,revision:next.revision,digest:digest(next),actorUid:uid});
    tx.create(auditRef,{schemaVersion:1,documentId:id,revision:next.revision,actorUid:uid,at:FieldValue.serverTimestamp()});
    return{ok:true,idempotent:false,revision:next.revision};
  });
}
function createLoadStatsMutationHandler({db,admin,functions}){return async(payload,context)=>{try{return await saveLoadStatsShift({db,admin,payload,context});}catch(e){throw new functions.https.HttpsError(['permission-denied','invalid-argument','aborted'].includes(e.code)?e.code:'failed-precondition','Shift stats could not be saved. Refresh and try again.');}};}
module.exports={ATTESTATIONS,digest,verifiedStats,normalizeInput,mergeLoadStatsRows,saveLoadStatsShift,createLoadStatsMutationHandler};
