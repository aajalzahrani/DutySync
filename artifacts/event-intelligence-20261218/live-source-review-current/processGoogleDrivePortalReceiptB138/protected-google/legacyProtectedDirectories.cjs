'use strict';
// Legacy-compatible candidate. No implicit policy change or deletion.
const {isDeepStrictEqual}=require('node:util');
const {canonicalEmployeeId,selectExistingIdentityDocument,identityRecordIsCurrent}=require('./employeeIdentity');
const {effectiveIdentityPayload,todayIsoRiyadh,parseStaffRows}=require('./staffDirectorySync');
const {scanPersonnelWorkbookFromBase64}=require('./personnelFileSync');
const {requirementKey,canonicalRequirementAlias,normalizeStatus,mergeSettings,applyBlocking,BUILTIN_REQUIREMENTS}=require('./legacyPersonnelPolicy.cjs');
const {estimateSetOperationBytes}=require('./rosterImportBatchWriter');
const need=(x,c)=>{if(!x)throw Error(c);};
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const keyFor=x=>canonicalRequirementAlias(x,requirementKey);
const own=(o,k)=>Object.hasOwn(o||{},k);
const safeSourceId=(r)=>String(r.employeeIdRaw||r.employeeIdNormalized||'').trim();
const hashOK=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
// The legacy staff parser has always used SHA-1 for per-record change detection.
// This is not the cryptographic workbook identity, which remains SHA-256.
const staffHash=r=>require('crypto').createHash('sha1').update(JSON.stringify({staffProfile:r.staffProfile,staffActive:r.staffActive,staffSearchTokens:r.staffSearchTokens})).digest('hex');
const safeStaffRaw=(raw,id)=>{try{return typeof raw==='string'&&raw.length>=1&&raw.length<=100&&!/[\/\x00-\x1f\x7f]/.test(raw)&&!['__proto__','constructor','prototype','.','..'].includes(raw)&&canonicalEmployeeId(raw)===id;}catch{return false;}};
const staffDocId=x=>{try{return safeStaffRaw(x,canonicalEmployeeId(x))&&safeId(canonicalEmployeeId(x));}catch{return false;}};

const authority=['authUid','accountStatus','mustChangePassword','accessApproved','isActive','manuallyDisabled','customClaims','permissions','roleOverrides','accessScope','roleAssignment','deviceBinding'];
const privileged=new Set(['owner','operation','line_manager','supervisor']);
function staffPlan(records,existing,today,stamp){
 need(Array.isArray(records)&&records.length&&existing instanceof Map,'STAFF_INPUT');
 const seen=new Set(),docs=new Set(),writes=[];let skipped=0,linked=0,protectedRole=0,manual=0;
 for(const r of records){const id=r.employeeIdNormalized,raw=safeSourceId(r);need(safeId(id)&&canonicalEmployeeId(id)===id&&safeStaffRaw(raw,id)&&!seen.has(id),'STAFF_IDENTITY_INVALID');need(r.staffProfile&&typeof r.staffProfile==='object'&&typeof r.staffActive==='boolean'&&Array.isArray(r.staffSearchTokens),'STAFF_RECORD_SHAPE_INVALID');need(/^[a-f0-9]{40}$/.test(r.staffDataHash||'')&&r.staffDataHash===staffHash(r),'STAFF_RECORD_SHA1_MISMATCH');seen.add(id);
  let located;try{located=selectExistingIdentityDocument(existing,id,raw,'employees');}catch(_){throw Error('STAFF_DUPLICATE_IDENTITY');}const old=located.data;need(staffDocId(located.docId)&&!docs.has(located.docId),'STAFF_DUPLICATE_TARGET');docs.add(located.docId);
  if(old)need(canonicalEmployeeId(old.employeeIdNormalized||old.employeeId||located.docId)===id,'STAFF_EXISTING_IDENTITY_MISMATCH');
  const identity=effectiveIdentityPayload(old,{importKind:'staff',staffProfile:r.staffProfile,todayIso:today});
  const value={employeeId:id,employeeIdNormalized:id,employeeIdRaw:raw,...identity,staffProfile:r.staffProfile,staffSearchTokens:r.staffSearchTokens,staffDataHash:r.staffDataHash,...(old?{}:{accountStatus:'not_activated',mustChangePassword:false})};
  if(old){for(const k of authority)need(!own(value,k)||isDeepStrictEqual(value[k],old[k]),'STAFF_ACCOUNT_AUTHORITY_CHANGED');if(old.role&&String(old.role).toLowerCase()!=='orientee')need(value.role===old.role,'STAFF_EXISTING_ROLE_CHANGED');if(privileged.has(String(old.role||'').toLowerCase())){need(value.role===old.role,'STAFF_PRIVILEGED_ROLE_CHANGED');protectedRole++;}if(old.authUid||String(old.accountStatus||'').toLowerCase()==='activated'){need(!old.email||String(old.email).trim().toLowerCase()===value.email,'STAFF_LINKED_EMAIL_CHANGED');linked++;}for(const [k,v] of Object.entries(old.manualOverrides||{}))need(isDeepStrictEqual(value.manualOverrides?.[k],v),'STAFF_MANUAL_OVERRIDE_CHANGED');manual+=Object.keys(old.manualOverrides||{}).length;
   if(old.staffDataHash===r.staffDataHash&&identityRecordIsCurrent(old,value)){skipped++;continue;}}
  writes.push({path:'employees/'+located.docId,data:{...value,staffDataSyncedAt:stamp}});
 }
 return {writes,summary:{employees:seen.size,updated:writes.length,skipped,linkedAccountsProtected:linked,privilegedRolesProtected:protectedRole,manualOverridesProtected:manual}};
}
const sourceFields=new Set(['certificateKey','certificateName','certificate','status','employeeVisibleStatus','expiryDate','bookingDate','itemType','required','blocksSwap','blocksDaysOff','blocksBooking']);
// Preserve any non-workbook evidence/metadata, even if a new field was added
// by a later application revision. Do not infer that absence means revocation.
function appItem(x){return Object.keys(x).some(k=>!sourceFields.has(k));}
function itemKey(x){const k=keyFor(x?.certificateKey||x?.certificateName||x?.certificate);need(/^[a-z0-9_]{1,100}$/.test(k)&&!['constructor','prototype','__proto__'].includes(k),'PERSONNEL_KEY_INVALID');return k;}
function mapItems(items){need(Array.isArray(items),'PERSONNEL_ITEMS_INVALID');const m=new Map();for(const i of items){need(i&&typeof i==='object'&&!Array.isArray(i),'PERSONNEL_ITEM_INVALID');const k=itemKey(i);need(!m.has(k),'PERSONNEL_ALIAS_COLLISION');m.set(k,i);}return m;}
function mergeCatalog(rows){need(Array.isArray(rows)&&rows.length<=200,'PERSONNEL_CATALOG_LIMIT');const m=new Map(Object.entries(BUILTIN_REQUIREMENTS));const seen=new Set();for(const r of rows){const k=requirementKey(r.key||r.id);need(k&&!seen.has(k),'PERSONNEL_CATALOG_DUPLICATE');seen.add(k);m.set(k,{...m.get(k),...r,key:k});}return [...m.values()];}
function reviewTime(value){
 if(!Number.isSafeInteger(value?.seconds)||!Number.isSafeInteger(value.nanoseconds)||value.nanoseconds<0||value.nanoseconds>999999999)return null;
 return value.seconds+':'+value.nanoseconds;
}
function needsHistoricalReview(data){
 if(!data?.lastPersonnelReviewAt&&!data?.lastSelfServiceReviewAt)return false;
 return ![...mapItems(data.items||[]).values()].some(appItem);
}
function protectedHistoricalKeys(employeeId,old,submissions){
 const items=mapItems(old.items||[]);
 const markers=new Set([reviewTime(old.lastPersonnelReviewAt),reviewTime(old.lastSelfServiceReviewAt)].filter(Boolean));
 if(!markers.size||!Array.isArray(submissions))return null;
 const applicable=submissions.filter(s=>s.employeeId===employeeId&&markers.has(reviewTime(s.reviewedAt)));
 if(!applicable.length||new Set(applicable.map(s=>reviewTime(s.reviewedAt))).size!==applicable.length||
     applicable.some(s=>s.status!=='approved'))return null;
 const accepted=submissions.filter(s=>s.employeeId===employeeId&&s.status==='approved'&&reviewTime(s.reviewedAt));
 const keys=new Set();
 for(const submission of accepted){
  const key=keyFor(submission.certificateKey||submission.requirementKey||'');
  if(!key||!items.has(key))return null;
  keys.add(key);
 }
 return keys.size?keys:null;
}
async function loadHistoricalReviews(db,tx,existing){
 const ids=[...existing].filter(([,data])=>needsHistoricalReview(data)).map(([id])=>id);
 const results=new Map(ids.map(id=>[id,[]]));
 for(let i=0;i<ids.length;i+=25){
  const batch=ids.slice(i,i+25);
  for(const name of ['personnelCredentialSubmissions','personnelBookingSubmissions']){
   const q=db.collection(name).where('employeeId','in',batch).select('employeeId','certificateKey','requirementKey','status','reviewedAt').limit(601);
   const found=await tx.get(q);need(found.size<=600,'PERSONNEL_REVIEW_HISTORY_LIMIT');
   for(const row of found.docs){const review=row.data();if(results.has(review.employeeId))results.get(review.employeeId).push(review);}
  }
 }
 return results;
}
function personnelPlan(employees,existing,settingsRaw,catalogRows,stamp,historicalReviews=new Map()){
 need(Array.isArray(employees)&&employees.length&&existing instanceof Map,'PERSONNEL_INPUT');
 need(settingsRaw&&settingsRaw.legacyImportEnabled!==false,'PERSONNEL_LEGACY_IMPORT_PAUSED');
 const settings=mergeSettings(settingsRaw),catalog=mergeCatalog(catalogRows),writes=[];let protectedItems=0,protectedDocs=0,skipped=0,unmappedReviewedDocsPreserved=0;
 const seen=new Set();for(const e of employees){const id=e.employeeIdNormalized;need(safeId(id)&&!seen.has(id),'PERSONNEL_IDENTITY_INVALID');seen.add(id);const old=existing.get(id);if(old)need(String(old.employeeIdNormalized||old.employeeId||id)===id,'PERSONNEL_EXISTING_IDENTITY_MISMATCH');
  const incoming=mapItems(e.items),prior=mapItems(old?.items||[]),protectedByKey=new Map();
  for(const [k,x] of prior){if(appItem(x)){protectedByKey.set(k,x);incoming.set(k,x);}}
  // Protected review history establishes requirement ownership. Keep the current
  // item and its stored state. Never recreate an approval or overwrite newer evidence.
  if(needsHistoricalReview(old)){
   const keys=protectedHistoricalKeys(id,old,historicalReviews.get(id));
   if(!keys){unmappedReviewedDocsPreserved++;skipped++;continue;}
   for(const key of keys){const value=prior.get(key);protectedByKey.set(key,value);incoming.set(key,value);}
  }
  if(protectedByKey.size)protectedDocs++;
  const calculated=applyBlocking([...incoming.values()],settings,requirementKey,catalog);const after=mapItems(calculated.items);
  for(const [k,x] of protectedByKey){const y=after.get(k);need(y,'PERSONNEL_PROTECTED_ITEM_MISSING');for(const [f,v] of Object.entries(x))if(!['certificateKey','blocksSwap','blocksDaysOff','blocksBooking'].includes(f))need(isDeepStrictEqual(y[f],v),'PERSONNEL_REVIEW_FIELD_CHANGED');protectedItems++;}
  for(const item of calculated.items)need(['active','nearly_expired','expired','booked','missing_required','missing'].includes(normalizeStatus(item.status||item.employeeVisibleStatus)),'PERSONNEL_STATUS_UNRECOGNIZED');
  const value={employeeId:id,employeeIdNormalized:id,employeeIdRaw:e.employeeIdRaw||id,staffName:e.staffName||old?.staffName||id,lineManager1:e.lineManager1??'',lineManager2:e.lineManager2??'',items:calculated.items,summary:calculated.summary,restrictions:calculated.restrictions};
  if(old&&Object.entries(value).every(([k,v])=>isDeepStrictEqual(old[k],v))){skipped++;continue;}
  writes.push({path:'personnelFiles/'+id,data:{...value,lastSyncedAt:stamp,updatedAt:stamp}});
 }
 return {writes,summary:{employees:seen.size,updated:writes.length,skipped,appReviewedItemsProtected:protectedItems,appReviewedEmployeesProtected:protectedDocs,unmappedReviewedDocsPreserved,completeWorkbookApplication:unmappedReviewedDocsPreserved===0}};
}
function validateWrites(writes,kind){const paths=new Set();let bytes=0;for(const w of writes){const [c,id,...rest]=w.path.split('/');need(!rest.length&&(c==='employees'&&kind==='staff_data'?staffDocId(id):safeId(id))&&!paths.has(w.path)&&(kind==='staff_data'?c==='employees'||w.path==='settings/staffDataDirectory':c==='personnelFiles'||c==='personnelFileSyncRuns'||w.path==='settings/personnelFile'),'DIRECTORY_WRITE_SCOPE');paths.add(w.path);bytes+=Math.ceil(1.25*estimateSetOperationBytes({path:w.path},w.data,1))+128;}need(writes.length<=450&&bytes<=8*1024*1024,'DIRECTORY_ATOMIC_LIMIT');return {writes:writes.length,estimatedBytes:bytes};}
async function atomicDirectoryImport({db,admin,kind,payload,leaseId,beforeCommit,commitProof}){
 need(['staff_data','personnel_file'].includes(kind)&&payload?.source==='google_drive'&&hashOK(payload.sourceWorkbookSha256)&&typeof payload.importId==='string'&&safeId(payload.importId)&&typeof leaseId==='string'&&leaseId,'DIRECTORY_IMPORT_INPUT');
 const {fileName,fileContentBase64,sourceWorkbookSha256,importId}=payload;need(typeof fileName==='string'&&fileName.length>0&&fileName.length<=240&&typeof fileContentBase64==='string'&&require('crypto').createHash('sha256').update(Buffer.from(fileContentBase64,'base64')).digest('hex')===sourceWorkbookSha256,'DIRECTORY_BYTES_HASH');
 return db.runTransaction(async tx=>{const p=kind==='staff_data'?'settings/staffDataDirectory':'settings/personnelFile';const refs=['settings/oneDriveScheduleSync','googleDriveScheduleSync/control','scheduleImportCutover/current',p].map(x=>db.doc(x));const [l,g,m,settingsSnap]=await tx.getAll(...refs);const s=l.data(),mode=m.data();need(s?.enabled===false&&s.importLockJobId===leaseId&&s.importLockUntil?.toMillis()>Date.now()&&g.data()?.autoEnabled===true&&(!mode||mode.mode==='legacy'),'DIRECTORY_GOOGLE_LEASE_REQUIRED');const settings=settingsSnap.data();need(settings,'DIRECTORY_SETTINGS_MISSING');const stamp=admin.firestore.FieldValue.serverTimestamp();let plan,metadata;
  const getMap=async(c,ids)=>{need(ids.length<=900,'DIRECTORY_READ_LIMIT');const result=new Map();for(let i=0;i<ids.length;i+=200){const snaps=await tx.getAll(...ids.slice(i,i+200).map(id=>db.doc(c+'/'+id)));for(const d of snaps)result.set(d.id,d.exists?d.data():null);}return result;};
  if(kind==='staff_data'){const parsed=parseStaffRows(fileName,fileContentBase64),ids=[...new Set(parsed.records.flatMap(r=>[r.employeeIdNormalized,safeSourceId(r)]))];need(ids.every(staffDocId),'STAFF_IDENTITY_INVALID');plan=staffPlan(parsed.records,await getMap('employees',ids),todayIsoRiyadh(),stamp);metadata={lastSource:'google_drive',lastSyncRows:parsed.records.length,lastSyncEmployees:plan.summary.employees,lastSelectedSheet:parsed.selectedSheet};}
  else{need(settings.legacyImportEnabled!==false,'PERSONNEL_LEGACY_IMPORT_PAUSED');const scanned=scanPersonnelWorkbookFromBase64(fileContentBase64,fileName,mergeSettings(settings)),ids=scanned.employees.map(e=>e.employeeIdNormalized);need(ids.every(safeId),'PERSONNEL_IDENTITY_INVALID');const catalog=await tx.get(db.collection('personnelRequirementCatalog').limit(201));const existing=await getMap('personnelFiles',[...new Set(ids)]);const historicalReviews=await loadHistoricalReviews(db,tx,existing);plan=personnelPlan(scanned.employees,existing,settings,catalog.docs.map(d=>({id:d.id,...d.data()})),stamp,historicalReviews);for(const w of plan.writes){w.data.sourceFile=fileName;w.data.source='google_drive';}metadata={lastSyncSource:'google_drive',lastSyncRows:scanned.validRows+scanned.skippedRows,lastSyncEmployees:scanned.groupedEmployees,lastSelectedSheet:scanned.selectedSheetName,lastHeaderRowIndex:scanned.headerRowIndex+1};metadata.unmappedReviewedDocsPreserved=plan.summary.unmappedReviewedDocsPreserved;metadata.completeWorkbookApplication=plan.summary.completeWorkbookApplication;plan.writes.push({path:'personnelFileSyncRuns/'+importId,data:{source:'google_drive',fileName,rowsCount:metadata.lastSyncRows,employeesCount:metadata.lastSyncEmployees,docsWritten:plan.summary.updated,unmappedReviewedDocsPreserved:plan.summary.unmappedReviewedDocsPreserved,completeWorkbookApplication:plan.summary.completeWorkbookApplication,createdAt:stamp}});}
  const incomplete=kind==='personnel_file'&&!plan.summary.completeWorkbookApplication;
 const statusPatch=incomplete?{pendingWorkbookSHA256:sourceWorkbookSha256,pendingWorkbookFileName:fileName,pendingWorkbookImportId:importId,pendingWorkbookUnmappedReviews:plan.summary.unmappedReviewedDocsPreserved,pendingWorkbookAttemptAt:stamp,sourceApplicationIncomplete:true}:{...metadata,lastSyncAt:stamp,lastSyncFileName:fileName,sourceWorkbookSha256,sourceApplicationIncomplete:false,pendingWorkbookSHA256:null,pendingWorkbookFileName:null,pendingWorkbookImportId:null,pendingWorkbookUnmappedReviews:0,pendingWorkbookAttemptAt:null,importId,lastWorkbookActivationId:importId,updatedAt:stamp};
 plan.writes.push({path:p,data:statusPatch});const bounds=validateWrites(plan.writes,kind);const info={publishLatest:false,partial:incomplete,unmappedReviewedDocsPreserved:plan.summary.unmappedReviewedDocsPreserved,result:{rosterType:kind,rowsCount:metadata.lastSyncRows,employeesCount:metadata.lastSyncEmployees}};const proof=beforeCommit?await beforeCommit(tx,info):null;for(const w of plan.writes)tx.set(db.doc(w.path),w.data,{merge:true});if(commitProof)commitProof(tx,info,proof);return {...plan.summary,...bounds,rosterType:kind,rowsCount:metadata.lastSyncRows,employeesCount:metadata.lastSyncEmployees,sourceGeneration:proof?.generation??null,...(incomplete?{}:{activationId:importId,importId})};
 });
}
module.exports={protectedHistoricalKeys,needsHistoricalReview,staffPlan,personnelPlan,appItem,keyFor,mergeCatalog,validateWrites,atomicDirectoryImport,staffHash,safeStaffRaw,staffDocId};


