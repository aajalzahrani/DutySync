'use strict';
// This digest is read from persisted documents. A saved import receipt cannot
// certify a later edit. IDs, names, role, source eligibility and source hashes
// participate; no employee fields are returned to a client.
const crypto=require('node:crypto');
const {canonicalEmployeeId,sortedJson}=require('./newEventRosterEvidenceV2');
const KINDS=new Set(['staff_data','orientee_data']);
const MAX_DOCS=20000;
function txt(x){return String(x??'').trim();}
function digest(v){return crypto.createHash('sha256').update(sortedJson(v)).digest('hex');}
function fail(c){const e=Error('directory_source_not_verified');e.code=c;throw e;}
function field(x,key){
  if(!x||typeof x!=='object'||!Object.prototype.hasOwnProperty.call(x,key))return {present:false};
  return {present:true,value:x[key]===undefined?null:x[key]};
}
function eligibilityProvenance(x){
  // All authoritative evaluateEmployeeAccess and resolveSourceAccess inputs.
  // Hash-only output: no personal profiles are returned to mobile clients.
  const overrides=field(x,'manualOverrides');
  return {
    schema:2,
    staffProfile:field(x,'staffProfile').present,
    staffStatus:field(x.staffProfile,'status'),
    staffLastWorkingDate:field(x.staffProfile,'lastWorkingDate'),
    orienteeProfile:field(x,'orienteeProfileSummary').present,
    orienteeStartDate:field(x.orienteeProfileSummary,'startDate'),
    orienteeFinishDate:field(x.orienteeProfileSummary,'finishDate'),
    manualOverrides:overrides,
    identitySyncVersion:field(x,'identitySyncVersion'),
    accessApproved:field(x,'accessApproved'),
    manuallyDisabled:field(x,'manuallyDisabled'),
    isActive:field(x,'isActive'),
    staffActive:field(x,'staffActive'),
  };
}
function summarizeDirectory(docs,kind){
 if(!KINDS.has(kind)||!Array.isArray(docs)||docs.length>MAX_DOCS)fail('directory_input_unbounded');
 const hashField=kind==='staff_data'?'staffDataHash':'orienteeDataHash';
 const rows=[],ids=new Set();
 for(const doc of docs){
   const x=doc&&typeof doc.data==='function'?doc.data()||{}:doc?.data||{};
   if(!txt(x[hashField]))continue;
   const key=txt(doc.id),id=canonicalEmployeeId(x.employeeIdNormalized||x.employeeId);
   if(!key||key.includes('/')||!id||ids.has(id))fail('directory_ambiguous_identity');
   ids.add(id);
   rows.push({key,id,exactId:txt(x.employeeIdRaw||x.employeeIdExact||x.employeeId||x.employeeIdNormalized),
     name:txt(x.fullName||x.employeeName),role:txt(x.role),
     staffDataHash:txt(x.staffDataHash),orienteeDataHash:txt(x.orienteeDataHash),
     staffSourceActive:x.staffSourceActive===true,orienteeSourceActive:x.orienteeSourceActive===true,
     effectiveAccessActive:x.effectiveAccessActive===true,staffActive:x.staffActive===true,
     isActive:x.isActive===true,personType:txt(x.effectivePersonType),
     accessStart:txt(x.effectiveAccessStartDate),accessEnd:txt(x.effectiveAccessEndDate),
     authUid:txt(x.authUid),eligibilityProvenance:eligibilityProvenance(x),
   });
 }
 rows.sort((a,b)=>a.key.localeCompare(b.key,'en'));
 return {rows:rows.length,digest:digest(rows)};
}
async function readDirectorySnapshot(db,kind){
 const snap=await db.collection('employees').limit(MAX_DOCS+1).get();
 if(snap.size>MAX_DOCS)fail('directory_unbounded');
 return summarizeDirectory(snap.docs,kind);
}
module.exports={summarizeDirectory,readDirectorySnapshot,MAX_DOCS};
