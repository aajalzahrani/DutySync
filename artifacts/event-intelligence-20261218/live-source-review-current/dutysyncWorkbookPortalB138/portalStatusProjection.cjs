'use strict';
// Read-only projection of a protected, authenticated portal receipt.
const {receiptExpectation,scopeKey,activePath,ledgerPath,RELEASE}=require('./legacyProtectedProvider.cjs');
const TYPES=['cc','gc','ambulatory','admin','staff_data','personnel_file'];
const HASH=/^[a-f0-9]{64}$/;
const REV=/^[A-Za-z0-9_-]{1,200}$/;
function iso(value){try{const t=typeof value==='string'?Date.parse(value):value?.toMillis?.();return Number.isFinite(t)&&t>0?new Date(t).toISOString():undefined;}catch{return undefined;}}
function publicInfo(r){const a={id:r.id,type:r.type};if(typeof r.fileName==='string'&&r.fileName.length<=250&&!/[\x00-\x1f/\\]/.test(r.fileName)&&/\.xlsx$/i.test(r.fileName))a.fileName=r.fileName;if(Number.isInteger(r.year)&&Number.isInteger(r.period)){a.year=r.year;a.period=r.period;}const accepted=iso(r.acceptedAt);if(accepted)a.acceptedUtc=accepted;return a;}
function expectation(r){try{return receiptExpectation(r.id,r);}catch{return null;}}
function scopedActive(s,a){if(!a||a.sourceApplicationIncomplete===true||!HASH.test(a.sourceWorkbookSha256||'')||typeof a.importId!=='string'||!a.importId||a.lastWorkbookActivationId!==a.importId)return false;const roster=TYPES.slice(0,4).includes(s.type),source=roster?a.source:s.type==='staff_data'?a.lastSource:a.lastSyncSource;return source==='google_drive'&&(!roster||a.currentPhase==='completed'&&a.rosterType===s.type&&a.year===s.year&&a.period===s.period);}
function decide(r,a,l,o){
 const info=publicInfo(r),out=(status,extra={})=>({...info,status,validation:{name:true,content:true,period:Number.isInteger(r.year)?'verified':'not_applicable'},...extra});
 if(r.status==='SUPERSEDED')return out('STALE');
 if(r.status==='ACCEPTED_PRIVATE')return out('ACCEPTED_PRIVATE');
 if(r.status!=='DRIVE_VERIFIED')return out('REVIEW_REQUIRED');
 const e=expectation(r);if(!e)return out('REVIEW_REQUIRED');
 const c=r.canonical,s=e.scope,order=o?.lastCanonicalOrder;
 if(Number.isSafeInteger(order)&&order>e.order)return out('STALE');
 if(order!==e.order)return out('DRIVE_VERIFIED');
 const scopeOK=l?.releaseId===RELEASE&&l.scope?.type===s.type&&l.scope?.year===s.year&&l.scope?.period===s.period;
 const rawMatch=scopeOK&&typeof l.metadata?.id==='string'&&REV.test(l.metadata.id)&&l.metadata.sha256===e.sha256&&REV.test(l.metadata?.revision||'');
 const bytesMatch=rawMatch&&l.metadata.id===e.fileId;
 const exact=bytesMatch&&l.metadata.revision===e.revision;
 // The provider can select a different Drive item in this exact scope. Its
 // matching raw bytes are evidence about the dataset, not the receipt's ID.
 const sameVerifiedBytes=rawMatch&&(exact||c.unchanged===true||l.metadata.id!==e.fileId);
 const checkedActive=scopedActive(s,a)&&a.sourceWorkbookSha256===e.sha256;
 const ledgerTime=Date.parse(iso(l?.updatedAt)||'');
 const acceptedTime=Date.parse(info.acceptedUtc||'');
 const newerLedger=scopeOK&&Number.isFinite(ledgerTime)&&Number.isFinite(acceptedTime)&&ledgerTime>acceptedTime;
 const latestPartial=s.type==='personnel_file'&&newerLedger&&l.status==='partial'&&
   l.metadata?.id===e.fileId&&HASH.test(l.metadata?.sha256||'')&&a?.sourceApplicationIncomplete===true&&
   a.pendingWorkbookSHA256===l.metadata.sha256&&a.pendingWorkbookImportId===l.importId&&
   Number.isSafeInteger(l.unmappedReviewedDocsPreserved)&&l.unmappedReviewedDocsPreserved>0;
 if(!rawMatch&&latestPartial)return out('REVIEW_REQUIRED',{reviewCount:l.unmappedReviewedDocsPreserved,partial:true,reason:'NEWER_PERSONNEL_PARTIAL'});
 if(!rawMatch&&s.type==='personnel_file'&&newerLedger&&l.status==='imported'&&l.metadata?.id===e.fileId&&
   REV.test(l.metadata.revision||'')&&scopedActive(s,a)&&a.sourceWorkbookSha256===l.metadata.sha256&&a.importId===l.importId){
  const last=iso(a.lastSyncAt)||iso(l.updatedAt);
  return out('UNCHANGED',{activeSourceUpdatedAfterReceipt:true,...(last?{lastSyncUtc:last}:{}),
    ...(Number.isSafeInteger(a.lastSyncRows)?{verifiedRows:a.lastSyncRows}:{})});
 }
 if(sameVerifiedBytes){
  if(l.status==='partial'){
   const n=l.unmappedReviewedDocsPreserved;
   if(s.type==='personnel_file'&&a?.sourceApplicationIncomplete===true&&a.pendingWorkbookSHA256===e.sha256&&a.pendingWorkbookImportId===l.importId&&typeof l.importId==='string'&&l.importId&&Number.isSafeInteger(n)&&n>0&&(!Number.isSafeInteger(a.pendingWorkbookUnmappedReviews)||a.pendingWorkbookUnmappedReviews===n))return out('REVIEW_REQUIRED',{reviewCount:n,partial:true});
   return out('REVIEW_REQUIRED');
  }
    if(l.status==='review_required'){
   if(l.code==='GOOGLE_LEASE_LOST')return out('REVIEW_REQUIRED',{technicalFailure:true,reason:'GOOGLE_LEASE_LOST'});
   if(l.code==='LEGACY_ATOMIC_LIMIT_EXCEEDED')return out('REVIEW_REQUIRED',{technicalFailure:true,reason:'LEGACY_ATOMIC_LIMIT_EXCEEDED'});
   return out('REVIEW_REQUIRED',{reason:'IMPORT_REVIEW_REQUIRED'});
  }
  if(l.status==='committed_pending_readback')return out('VERIFYING_IMPORT');
  if(l.status==='imported'){
   if(!checkedActive||a.importId!==l.importId)return out('REVIEW_REQUIRED');
      const completed=Number.isSafeInteger(a.completedAtMs)&&a.completedAtMs>0&&a.completedAtMs<=8640000000000000
     ?new Date(a.completedAtMs).toISOString():undefined;
   const last=completed||iso(a.lastSyncAt)||iso(a.uploadedAt)||iso(l.updatedAt);
   const rows=Number.isSafeInteger(a.rowsCount)&&a.rowsCount>=0?a.rowsCount:
     Number.isSafeInteger(a.lastSyncRows)&&a.lastSyncRows>=0?a.lastSyncRows:undefined;
   return out(c.unchanged===true||!exact?'UNCHANGED':'IMPORTED',{
     ...(last?{lastSyncUtc:last}:{}),...(rows!==undefined?{verifiedRows:rows}:{})});
  }
 }
 // The existing provider skips re-import when the protected active bytes already match.
 // Do not mark an unconfirmed NEW import as successful on a bare receipt.
 if(c.unchanged===true&&checkedActive&&!l)return out('VERIFYING_IMPORT');
 return out('DRIVE_VERIFIED');
}
const revisionId=/^revision_[a-f0-9]{40}$/;
async function publication(db){
 const [state,manifest]=await db.getAll(db.doc('newEventSearchSourceState/event_global'),db.doc('newEventEmployeeSearchManifests/event_global'));
 const s=state.data(),m=manifest.data();
 if(s?.status!=='ready'||!Number.isSafeInteger(s.validUntilMs)||s.validUntilMs<=Date.now()||!revisionId.test(s.revisionId)||!HASH.test(s.sealDigest||'')||!HASH.test(s.sourceVersion||'')||
  m?.status!=='ready'||m.complete!==true||m.rosterCertified!==true||m.sourceRevisionId!==s.revisionId||m.sealDigest!==s.sealDigest||m.sourceVersion!==s.sourceVersion)return null;
 const [revision]=(await db.getAll(db.doc('newEventSearchSourceRevisions/'+s.revisionId))).map(x=>x.data());
 if(revision?.certified!==true||revision.sourceVersion!==s.sourceVersion||revision.sealDigest!==s.sealDigest||
   !Number.isSafeInteger(revision.validUntilMs)||!(revision.validUntilMs>Date.now())||revision.sourceContract!=='event_source_receipts_v4_verified_calendar_and_source')return null;
 return {revision,manifest:m};
}
function publicationCheck(db){
 let proof;
 return ()=>proof??=(publication(db));
}
async function describeLegacy(db,r,getPublication=publicationCheck(db)){
 const e=expectation(r);if(!e)return decide(r);
 const [a,l,o]=await db.getAll(db.doc(activePath(e.scope)),db.doc(ledgerPath(e.scope)),db.doc('scheduleImportFreshness/'+e.scopeKey));
 const active=a.data(),ledger=l.data(),result=decide(r,active,ledger,o.data()),type=e.scope.type;
 // An import is complete only under the existing, independent protected readback contract.
 // Event index certification is a different operation and cannot undo that result.
 if(!['IMPORTED','UNCHANGED'].includes(result.status))return result;
 const out=(publicationStatus)=>({...result,publicationStatus});
 if(type==='personnel_file')return out('NOT_REQUIRED');
 try{
  if(type!=='staff_data'){
   const [latest]=await db.getAll(db.doc('rosterUploads/'+type));const p=latest.data();
   if(!Number.isInteger(p?.year)||!Number.isInteger(p?.period)||p.year<2020||p.year>2100||p.period<1||p.period>10)return out('PENDING');
   if(p.year>e.scope.year||p.year===e.scope.year&&p.period>e.scope.period)return out('NOT_REQUIRED_HISTORICAL');
   if(p.year!==e.scope.year||p.period!==e.scope.period)return out('PENDING');
  }
  const proof=await getPublication();let ready=false;
  if(proof&&type==='staff_data'){
   const [staff]=await db.getAll(db.doc('newEventSourceImportReceipts/staff_data'));
   const receipt=staff.data();
   ready=receipt?.source==='google_drive'&&receipt.type==='staff_data'&&receipt.resultOk===true&&receipt.errorsCount===0&&receipt.readbackVerified===true&&receipt.activationId===active.lastWorkbookActivationId&&
     receipt.importId===active.importId&&Date.parse(iso(proof.manifest.publishedAt))>=Date.parse(iso(receipt.recordedAt));
  }else if(proof){
   ready=proof.revision.rosterSourceKinds?.[type]==='google_drive'&&
     proof.revision.rosterWorkbookHashes?.[type]===active.sourceWorkbookSha256&&proof.revision.rosterImportIds?.[type]===active.importId;
  }
  return out(ready?'VERIFIED':'PENDING');
 }catch(_){return out('UNAVAILABLE');}
}
function recentSelection(rows,actor){const by=new Map();for(const snap of rows){const r=snap.data();if(!r||r.actor!==actor||r.channel!=='web'||r.source!=='google_drive'||r.id!==snap.id||!HASH.test(r.id)||!TYPES.includes(r.type)||!iso(r.acceptedAt))continue;try{scopeKey(r);}catch{continue;}const old=by.get(r.type),t=Date.parse(iso(r.acceptedAt)),prev=old?Date.parse(iso(old.acceptedAt)):-1;if(!old||t>prev||t===prev&&r.id>old.id)by.set(r.type,r);}return TYPES.map(t=>by.get(t)).filter(Boolean);}
const SELECT=['id','type','actor','channel','source','status','fileName','acceptedAt','year','period','canonicalReleaseId','canonical','pendingFence','acceptanceOrder','sha256'];
async function readRecentLegacy(db,actor,describe=describeLegacy){
 const base=db.collection('scheduleWorkbookChannelReceipts').where('actor','==',actor);
 let rows,limited=false;
 try{const page=await base.orderBy('acceptedAt','desc').select(...SELECT).limit(60).get();rows=page.docs;limited=rows.length===60;}
 catch(e){if(![9,'9','failed-precondition','FAILED_PRECONDITION'].includes(e?.code))throw e;const page=await base.select(...SELECT).limit(201).get();if(page.docs.length>200)return {status:'RECENT_UNAVAILABLE'};rows=page.docs;}
 const selected=recentSelection(rows,actor);const getPublication=publicationCheck(db);const receipts=await Promise.all(selected.map(r=>describe(db,r,getPublication)));
 return {status:'RECENT_VERIFIED',receipts,limited};
}
module.exports={decide,describeLegacy,readRecentLegacy,recentSelection,publicInfo,expectation};

// Preserve the serving runtime's existing createPortalStatus/read/summary contract.
function createPortalStatus(db,{describe=describeLegacy}={}){
 const owned=(snap,actor,id)=>{const r=snap?.data();if(!r||r.actor!==actor||r.channel!=='web'||r.source!=='google_drive'||r.id!==id||snap.id!==id||!HASH.test(id)||!TYPES.includes(r.type))throw Error('UPLOADER_NOT_AUTHORIZED');return r;};
 const actorOK=actor=>{if(typeof actor!=='string'||!actor||actor.length>128||actor.includes('/'))throw Error('UPLOADER_NOT_AUTHORIZED');};
 const read=async(actor,id)=>{actorOK(actor);if(typeof id!=='string'||!HASH.test(id))throw Error('WORKBOOK_INPUT_INVALID');return describe(db,owned(await db.collection('scheduleWorkbookChannelReceipts').doc(id).get(),actor,id));};
 const summary=async(actor,ids)=>{actorOK(actor);if(ids===undefined)return readRecentLegacy(db,actor,describe);if(!Array.isArray(ids)||ids.length>6||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!HASH.test(id)))throw Error('WORKBOOK_INPUT_INVALID');if(!ids.length)return {status:'RECENT_VERIFIED',receipts:[],limited:false};const snaps=await db.getAll(...ids.map(id=>db.collection('scheduleWorkbookChannelReceipts').doc(id)));const rows=snaps.map((s,i)=>owned(s,actor,ids[i]));return {status:'RECENT_VERIFIED',receipts:await Promise.all(rows.map(r=>describe(db,r))),limited:false};};
 return {read,summary};
}
module.exports.createPortalStatus=createPortalStatus;


