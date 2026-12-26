'use strict';
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');
const {hasAsciiControl}=require('./shared/asciiControls');
const MAX_POINTERS=200,MAX_VERSIONS=32,MAX_ASSIGNMENTS=732;
const fail=(code)=>Object.assign(new Error('The requested calendar is unavailable.'),{code});
function validId(value){return typeof value==='string'&&value.length>0&&value.length<=200&&!value.includes('/')&&!value.includes('\\')&&!hasAsciiControl(value);}
function validDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(value+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
function active(pointer){return Boolean(pointer.activeVersionId)&&pointer.inactive!==true&&!['superseded','inactive','rolledback','rolled_back'].includes(String(pointer.status||'').trim().toLowerCase());}
const assignmentKeys=['employeeId','assignmentId','status','date','shift','homeArea','assignedArea','workforceGroup','homeGroup','employeeName','displayName','code','unit','area','isCrossCoverage'];
function publicAssignment(row,employeeId){const output={};if(!row||row.employeeId!==employeeId)return null;for(const key of assignmentKeys)if(typeof row[key]==='string'||typeof row[key]==='boolean')output[key]=row[key];return output;}
async function readPublishedSchedulingCalendar({db,payload,context}){
 const uid=context?.auth?.uid;if(!validId(uid))throw fail('unauthenticated');if(context?.auth?.token?.firebase?.tenant)throw fail('permission-denied');
 if(!payload||Object.keys(payload).some(k=>!['employeeId','startDate','endDate'].includes(k))||!validId(payload.employeeId)||!validDate(payload.startDate)||!validDate(payload.endDate)||payload.startDate>payload.endDate||Date.parse(payload.endDate)-Date.parse(payload.startDate)>370*86400000)throw fail('invalid-argument');
 return db.runTransaction(async tx=>{
  const principalSnap=await tx.get(db.doc('employeeAccessPrincipals/'+uid));const principal=principalSnap.exists?principalSnap.data():null;if(!principalHasCurrentAccess(principal,uid))throw fail('permission-denied');
  const target=payload.employeeId;let own=target===principal.employeeId||target===principal.employeeIdExact;
  // Raw/padded identifiers are accepted only when explicitly present on the
  // employee record bound to this UID, never by numeric/name similarity.
  if(!own&&validId(principal.employeeDocumentId)){
   const employee=await tx.get(db.doc('employees/'+principal.employeeDocumentId));
   if(employee.exists&&employee.data().authUid===uid){const row=employee.data();own=[row.employeeId,row.employeeIdRaw,row.employeeIdExact,row.employeeIdNormalized,row.staffProfile?.employeeId].includes(target);}
  }
  if(!own&&!['owner','operation'].includes(principal.role)){
   if(principal.role!=='line_manager')throw fail('permission-denied');
   const scope=await tx.get(db.doc('employeeAccessScopes/'+target));if(!scope.exists||!Array.isArray(scope.data().managerIds)||!scope.data().managerIds.includes(principal.employeeId))throw fail('permission-denied');
  }
  const pointers=await tx.get(db.collection('scheduleActivePeriods').limit(MAX_POINTERS+1));if(pointers.size>MAX_POINTERS)throw fail('resource-exhausted');
  const selected=pointers.docs.map(s=>({...s.data(),periodId:s.id})).filter(p=>active(p)&&(!p.startDate||p.startDate<=payload.endDate)&&(!p.endDate||p.endDate>=payload.startDate));if(selected.length>MAX_VERSIONS)throw fail('resource-exhausted');
  const entries=[];
  for(const pointer of selected){
   if(!validId(pointer.activeVersionId))throw fail('failed-precondition');
   const version=await tx.get(db.doc('scheduleVersions/'+pointer.activeVersionId));if(!version.exists||String(version.data().status||'').trim().toLowerCase()!=='published')continue;
   const main=version.data(),startDate=pointer.startDate||main.startDate,endDate=pointer.endDate||main.endDate;
   if(!validDate(startDate)||!validDate(endDate)||startDate>endDate||Date.parse(endDate)-Date.parse(startDate)>370*86400000)throw fail('failed-precondition');
   const projectionId=encodeURIComponent(target).replace(/\./g,'%2E');const projection=await tx.get(version.ref.collection('employees').doc(projectionId));if(!projection.exists)continue;
   const employee=projection.data();if(employee.employeeId!==target||employee.versionId!==version.id)throw fail('failed-precondition');
   if(!Array.isArray(employee.assignments)||employee.assignments.length>MAX_ASSIGNMENTS)throw fail('failed-precondition');
   const assignments=employee.assignments.map(a=>publicAssignment(a,target));if(assignments.some(a=>a===null))throw fail('failed-precondition');
   const publishedAt=typeof main.publishedAt?.toMillis==='function'?main.publishedAt.toMillis():0,updatedAt=typeof pointer.updatedAt?.toMillis==='function'?pointer.updatedAt.toMillis():0;
   entries.push({pointer:{periodId:pointer.periodId,activeVersionId:version.id,startDate,endDate,status:pointer.status||'active',inactive:false,updatedAt},version:{versionId:version.id,status:'published',publishedAt,assignments,inputSnapshot:{workforce:{included:[{employeeId:target,workforceGroup:typeof employee.workforceGroup==='string'?employee.workforceGroup:null}]}}}});
  }
  return {version:1,employeeId:target,entries};
 },{readOnly:true});
}
function createPublishedSchedulingCalendarHandler({db,functions}){return async(payload,context)=>{try{return await readPublishedSchedulingCalendar({db,payload,context});}catch(e){const code=['unauthenticated','permission-denied','invalid-argument','resource-exhausted','failed-precondition'].includes(e.code)?e.code:'unavailable';throw new functions.https.HttpsError(code,'The requested calendar is unavailable.');}};}
module.exports={MAX_POINTERS,MAX_VERSIONS,MAX_ASSIGNMENTS,readPublishedSchedulingCalendar,createPublishedSchedulingCalendarHandler};
