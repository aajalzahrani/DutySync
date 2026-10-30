'use strict';
// Owner-authorized read-only metadata audit. No message fields, writes or migration.
const fs=require('node:fs'),cp=require('node:child_process');
const {decode}=require('./notification-historical-inventory-readonly.cjs');
const {principalHasCurrentAccess}=require('../functions/employeeDirectoryRead');
const {evaluateEmployeeAccess,todayIsoRiyadh}=require('../functions/employeeIdentity');
// Deliberately below the authorization ceiling. Reserve one extra planning
// unit per RPC for empty queries/index overhead; this is NOT billed telemetry.
const PROJECT='staff-request-app',CAP={notifications:5000,references:500,reads:6000,planningUnits:7000,authorizedCeiling:7502};
const text=v=>typeof v==='string'?v.trim():'';
const exact=v=>text(v).normalize('NFKC').replace(/\s+/g,'').toUpperCase();
const principalFields=['uid','employeeId','employeeIdExact','employeeDocumentId','role','isActive','accessApproved','manuallyDisabled','sourceAccessRequired','sourceRecordEligible','legacyAccessAllowed','accessStartsAt','accessEndsAt'];
const identityFields=['employeeIdNormalized','employeeIdExact','isActive','accessApproved','manuallyDisabled','accessStartsAt','accessEndsAt','sourceAccessRequired','sourceRecordEligible','legacyAccessAllowed','status','active','identitySyncVersion','staffActive','staffSourceActive','orienteeSourceActive','effectivePersonType','staffProfile.status','staffProfile.lastWorkingDate','orienteeProfileSummary.startDate','orienteeProfileSummary.finishDate','manualOverrides.lastWorkingDate','manualOverrides.startDate','manualOverrides.finishDate'];
const notificationFields=['recipientAuthUid','recipientEmployeeDocumentId','recipientEmployeeIdExact','recipientEmployeeId','employeeId','userId','recipientIdentitySchemaVersion','createdAt'];
const policyPaths=['appControlRuntime/current','settings/appVersionControl'];
const policyFields=['schemaVersion','status','mode','revision','forceUpdate','minimumIosBuildNumber','minimumAndroidVersionCode','managedByAppControl','appControlRevision','ios.minimumBuildNumber','android.minimumVersionCode'];
const keyOf=(kind,value)=>JSON.stringify([kind,value]);
const docId=doc=>doc.name.split('/').at(-1);
async function audit(request,{checkpoint=()=>{},now=Date.now()}={}){
 let readTime=null,cursor=null,reserved=0,requests=0,returned=0,scanned=0,reachedEnd=false,referenceCap=false;
 const refs=new Map(),rows=[],ledger=[];
 const counts={uidRows:0,legacyOnlyRows:0,noIdentityRows:0,protectedReferencesConsistentRows:0,conflictingReferenceRows:0,unresolvedRows:0,outsideReferenceBoundRows:0,invalidReferenceCount:0,ambiguousReferenceCount:0,legacyBothDatesInside7Days:0,legacyDateOutside7Days:0,legacyDateMissingOrInvalid:0};
 const receipt=()=>({project:PROJECT,mode:'READ_ONLY_AGGREGATE',limits:CAP,reservedDocumentReadUpperBound:reserved,requests,returnedDocuments:returned,scannedNotifications:scanned,distinctReferencesExamined:refs.size,enumerationReachedEnd:reachedEnd,referenceCapReached:referenceCap,readTime,snapshotPinned:!!readTime,counts:{...counts},ledger:ledger.map(x=>({...x})),productionWrites:0,rawDocumentsSaved:false,complete:false,decision:'HOLD',limitations:['Protected reference consistency does not prove original message authorship or intended historical recipient.','No signed distributed client/store/OTA equivalence is established by document reads.','No billed index-read or monetary cost claim.','A full page at the5000-row ceiling cannot prove enumeration ended.']});
 async function read(kind,limit,suffix,body,fields){
  if(reserved+limit>CAP.reads || reserved+limit+requests+1>CAP.planningUnits)throw Error('READ_BUDGET_STOP');
  reserved+=limit;requests++;
  const entry={n:requests,kind,reserved:limit,status:'RESERVED'};ledger.push(entry);checkpoint(receipt());
  try{
   const response=await request(suffix,body,fields,readTime);
   entry.status='SUCCESS';
   const docs=Array.isArray(response)?response.filter(r=>r.document||r.found).map(r=>r.document||r.found):response?[response]:[];
   if(docs.length>limit)throw Error('UNEXPECTED_RESPONSE_SIZE');
   returned+=docs.length;entry.returned=docs.length;
   if(!readTime&&Array.isArray(response))readTime=response.filter(r=>r.readTime).at(-1)?.readTime||null;
   checkpoint(receipt());return {response,docs};
  }catch(e){entry.status='FAILED';checkpoint(receipt());throw e;}
 }
 async function query(collection,field,value,limit,select,after){
  const structuredQuery={from:[{collectionId:collection}],limit,select:{fields:select.map(fieldPath=>({fieldPath}))}};
  if(field)structuredQuery.where={fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:{stringValue:value}}};
  if(collection==='notifications'){structuredQuery.orderBy=[{field:{fieldPath:'__name__'},direction:'ASCENDING'}];if(after)structuredQuery.startAt={before:false,values:[{referenceValue:after}]};}
  return (await read(collection,limit,':runQuery',{structuredQuery,...(readTime?{readTime}:{})})).docs;
 }
 async function point(collection,id,fields){return (await read(collection,1,':batchGet',{documents:['projects/'+PROJECT+'/databases/(default)/documents/'+collection+'/'+id],mask:{fieldPaths:fields},readTime})).docs[0]||null;}
 const validRef=value=>value&&!value.includes('/')&&!['.','..'].includes(value)&&Buffer.byteLength(value)<=1500;
 const activeIdentity=doc=>evaluateEmployeeAccess(decode(doc.fields),todayIsoRiyadh(new Date(now))).allowed;
 try{
  // Exactly the two authorized update-policy documents, not a calendar document.
  const policies=await read('updatePolicies',2,':batchGet',{documents:policyPaths.map(x=>'projects/'+PROJECT+'/databases/(default)/documents/'+x),mask:{fieldPaths:policyFields}});
  if(!readTime)throw Error('SNAPSHOT_READ_TIME_UNAVAILABLE');
  const policySummary=policyPaths.map(path=>{const doc=policies.docs.find(d=>d.name.endsWith('/'+path)),d=decode(doc?.fields);return {exists:!!doc,schemaVersion:Number(d.schemaVersion)||null,revision:Number(d.revision||d.appControlRevision)||null,mode:['off','recommended','mandatory_store','mandatory_ota','maintenance'].includes(d.mode)?d.mode:null,forceUpdate:d.forceUpdate===true,minimumIosBuild:Number(d.ios?.minimumBuildNumber||d.minimumIosBuildNumber)||null,minimumAndroidCode:Number(d.android?.minimumVersionCode||d.minimumAndroidVersionCode)||null};});
  while(scanned<CAP.notifications&&!referenceCap){
   const limit=Math.min(100,CAP.notifications-scanned),docs=await query('notifications',null,null,limit,notificationFields,cursor);
   for(const doc of docs){
    const d=decode(doc.fields),keys=[];let outside=false;scanned++;
    const pairs=[['uid',text(d.recipientAuthUid)],['documentId',text(d.recipientEmployeeDocumentId)],['exactId',text(d.recipientEmployeeIdExact)],...['recipientEmployeeId','userId','employeeId'].map(f=>['legacy',text(d[f])])].filter(([,v])=>v);
    if(text(d.recipientAuthUid))counts.uidRows++;else {
     if(pairs.length)counts.legacyOnlyRows++;else counts.noIdentityRows++;
     const stamps=[doc.fields?.createdAt?.timestampValue,doc.createTime];
     // Compare RFC3339 timestamps at nanosecond precision, not Date truncation.
     const nanos=s=>{if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(s))return null;const ms=Date.parse(s);if(!Number.isFinite(ms))return null;return BigInt(Math.floor(ms/1000))*1000000000n+BigInt((s.match(/\.(\d+)Z$/)?.[1]||'').padEnd(9,'0'));};
     const dates=stamps.map(nanos),upper=BigInt(now)*1000000n,lower=upper-604800000000000n;
     if(dates.some(x=>x===null))counts.legacyDateMissingOrInvalid++;
     else if(dates.every(x=>x>=lower&&x<=upper))counts.legacyBothDatesInside7Days++;
     else counts.legacyDateOutside7Days++;
    }
    for(const [kind,value] of pairs){const key=keyOf(kind,value);if(!refs.has(key)){if(refs.size>=CAP.references){outside=true;referenceCap=true;continue;}refs.set(key,{kind,value});}keys.push(key);}
    if(outside)counts.outsideReferenceBoundRows++;rows.push({keys:[...new Set(keys)],outside});
   }
   if(docs.length<limit){reachedEnd=true;break;}cursor=docs.at(-1).name;
  }
  const owners=new Map();
  for(const [key,ref] of refs){
   if(!validRef(ref.value)){counts.invalidReferenceCount++;continue;}
   let uid=null,principal=null,identities=[];
   if(ref.kind==='uid'){
    const doc=await point('employeeAccessPrincipals',ref.value,principalFields);
    principal=doc?decode(doc.fields):null;uid=ref.value;
    if(!principalHasCurrentAccess(principal,uid,now))continue;
    identities=await query('employeeNotificationIdentities','employeeIdNormalized',text(principal.employeeId),3,identityFields);
   }else if(ref.kind==='documentId'){
    const doc=await point('employeeNotificationIdentities',ref.value,identityFields);identities=doc?[doc]:[];
   }else identities=await query('employeeNotificationIdentities',ref.kind==='exactId'?'employeeIdExact':'employeeIdNormalized',ref.value,3,identityFields);
   const active=identities.filter(activeIdentity);
   if(identities.length>=3||active.length!==1){counts.ambiguousReferenceCount++;continue;}
   const identity=decode(active[0].fields),id=docId(active[0]);
   if(ref.kind!=='uid'){
    const principals=await query('employeeAccessPrincipals','employeeDocumentId',id,2,principalFields);
    if(principals.length!==1){counts.ambiguousReferenceCount++;continue;}
    uid=docId(principals[0]);principal=decode(principals[0].fields);
   }
   if(!principalHasCurrentAccess(principal,uid,now)||text(principal.employeeDocumentId)!==id||exact(principal.employeeIdExact||principal.employeeId)!==exact(identity.employeeIdExact))continue;
   owners.set(key,uid);
  }
  for(const row of rows){const resolved=row.keys.map(k=>owners.get(k)).filter(Boolean);if(new Set(resolved).size>1)counts.conflictingReferenceRows++;else if(row.keys.length&&resolved.length===row.keys.length&&!row.outside)counts.protectedReferencesConsistentRows++;else counts.unresolvedRows++;}
  const policiesAvailable=policySummary.every(p=>p.exists);
  const result={...receipt(),policies:policySummary,policyDocumentsAvailable:policiesAvailable,classificationComplete:true,plannedSafetyReadUnits:reserved+requests,complete:reachedEnd&&!referenceCap&&policiesAvailable,decision:'HOLD',documentEvidence:reachedEnd&&!referenceCap&&policiesAvailable?'PINNED_BOUNDED_ENUMERATION':'PARTIAL_BOUNDED_SAMPLE'};
  checkpoint(result);return result;
 }catch(e){const result={...receipt(),stopReason:['READ_BUDGET_STOP','SNAPSHOT_READ_TIME_UNAVAILABLE','UNEXPECTED_RESPONSE_SIZE'].includes(e.message)?e.message:'READ_FAILED_NO_RAW_CONTENT_LOGGED'};checkpoint(result);return result;}
}
async function main(){
 if(process.argv[2]!=='--owner-authorized-production-read-only'||process.argv.length!==4||!process.argv[3])throw Error('Explicit read-only mode and external output path required');
 if(process.version!=='v22.23.3')throw Error('Exact Node22 required');
 const path=require('node:path'),output=path.resolve(process.argv[3]);if(output.toLowerCase().startsWith(path.resolve(__dirname,'..').toLowerCase()+path.sep))throw Error('Output must remain outside project');
 if(fs.existsSync(output))throw Error('Existing receipt refused; do not repeat reads without reviewing consumed budget');
 const budgetFile=path.join(path.dirname(output),'production-identity-audit-budget.json');
 if(fs.existsSync(budgetFile))throw Error('Existing authorization budget refused; a new output name does not authorize another audit');
 const auth=cp.spawnSync('cmd.exe',['/d','/s','/c','gcloud auth print-access-token --quiet'],{encoding:'utf8',windowsHide:true});const token=auth.status===0?auth.stdout.trim():'';
 if(!token||/\s/.test(token))throw Error('Read-only authentication unavailable');
 // Exclusive creation also prevents concurrent invocations consuming the same
 // authorization directory. Never automatically reset or resume this ledger.
 fs.writeFileSync(budgetFile,JSON.stringify({state:'OPEN',limits:CAP,reservedDocumentReadUpperBound:0}),{flag:'wx'});
 const base='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents';
 const result=await audit(async(suffix,body,fields,readTime)=>{
  let url=base+suffix;const params=[];if(fields)params.push(...fields.map(f=>'mask.fieldPaths='+encodeURIComponent(f)));if(!body&&readTime)params.push('readTime='+encodeURIComponent(readTime));if(params.length)url+='?'+params.join('&');
  const response=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  if(response.status===404&&!body)return null;
  if(!response.ok)throw Error('HTTP_'+response.status);return response.json();
 },{checkpoint:r=>{
  fs.writeFileSync(output,JSON.stringify(r,null,2));
  fs.writeFileSync(budgetFile,JSON.stringify({state:'RESERVED_NO_AUTOMATIC_RESUME',limits:CAP,reservedDocumentReadUpperBound:r.reservedDocumentReadUpperBound,scannedNotifications:r.scannedNotifications,distinctReferencesExamined:r.distinctReferencesExamined},null,2));
 }});
 fs.writeFileSync(budgetFile,JSON.stringify({state:'CLOSED',limits:CAP,reservedDocumentReadUpperBound:result.reservedDocumentReadUpperBound,scannedNotifications:result.scannedNotifications,distinctReferencesExamined:result.distinctReferencesExamined,referenceCapReached:result.referenceCapReached,stopReason:result.stopReason||null},null,2));
 console.log(JSON.stringify({decision:result.decision,scannedNotifications:result.scannedNotifications,reservedDocumentReadUpperBound:result.reservedDocumentReadUpperBound,complete:result.complete,stopReason:result.stopReason}));
 if(result.stopReason)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={audit,CAP,notificationFields,principalFields,identityFields,policyFields};
