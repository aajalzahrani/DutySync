'use strict';
// Protected legacy collection provider. A new explicit release gate is required.
// No code in this module activates the release or changes the provider settings.
const {createHash,randomUUID}=require('node:crypto');
const ROSTERS=['cc','gc','ambulatory','admin'];
const TYPES=[...ROSTERS,'staff_data','personnel_file'];
const RELEASE='google-legacy-protected-b138-v1';
const REPAIR='legacy-delta-20261214-v1';
const FOLDER='1ZIjc9fsHH-RjWXbcTKmf0hKHSGrnCcGw';
const H=/^[a-f0-9]{64}$/;const ID=/^[A-Za-z0-9_-]{10,200}$/;const REV=/^[A-Za-z0-9_-]{1,200}$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const paths={control:'googleDriveScheduleSync/control',legacy:'settings/oneDriveScheduleSync',cutover:'scheduleImportCutover/current',gate:'googleDriveScheduleSync/legacyProtectedRelease',intent:'scheduleImportFreshnessControl/canonicalWriteIntent'};
function scopeKey(s){if(['staff_data','personnel_file'].includes(s?.type)&&s.year===null&&s.period===null)return s.type;need(ROSTERS.includes(s?.type)&&Number.isSafeInteger(s.year)&&s.year>=2020&&s.year<=2100&&Number.isSafeInteger(s.period)&&s.period>=1&&s.period<=10,'GOOGLE_SCOPE_INVALID');return `${s.type}_${s.year}_p${s.period}`;}
function activePath(s){return ROSTERS.includes(s.type)?'rosterUploads/'+scopeKey(s):s.type==='staff_data'?'settings/staffDataDirectory':'settings/personnelFile';}
function ledgerPath(s){return 'googleDriveScheduleSync/protected_'+scopeKey(s);}
function gateOK(g,c,l,m){return g?.releaseId===RELEASE&&g?.enabled===true&&g?.folderId===FOLDER&&g?.schema===1&&c?.autoEnabled===true&&l?.enabled===false&&(!m||m.mode==='legacy');}
function metadata(r){need(ID.test(r?.id||'')&&REV.test(r.headRevisionId||'')&&H.test(r.sha256Checksum||'')&&/^[a-f0-9]{32}$/.test(r.md5Checksum||'')&&/^[1-9]\d{0,25}$/.test(r.version||'')&&/^[1-9]\d{0,8}$/.test(r.size||'')&&r.parents?.length===1&&r.parents[0]===FOLDER&&r.trashed===false&&typeof r.name==='string','GOOGLE_METADATA_INVALID');return {id:r.id,revision:r.headRevisionId,sha256:r.sha256Checksum,md5:r.md5Checksum,version:r.version,size:r.size,fileName:r.name};}
function candidates(list,type){need(list?.folderId===FOLDER&&list.complete===true&&Array.isArray(list.inventory)&&list.inventory.length<=500,'GOOGLE_INVENTORY_INVALID');const seen=new Set(),out=[];for(const r of list.inventory){if(r.verified?.type!==type)continue;const s={type,year:r.verified.year,period:r.verified.period};const key=scopeKey(s);need(!seen.has(key),'GOOGLE_MULTIPLE_FILES_SAME_SCOPE');seen.add(key);need(r.verified.revision===r.headRevisionId&&r.verified.version===r.version&&r.verified.fileName===r.name&&H.test(r.verified.contentHash||''),'GOOGLE_SCOPE_UNVERIFIED');out.push({scope:s,key,meta:metadata(r),contentHash:r.verified.contentHash});}need(out.length>0,'GOOGLE_FILE_NOT_FOUND');return out.sort((a,b)=>Number(a.scope.year)-Number(b.scope.year)||Number(a.scope.period)-Number(b.scope.period));}
function equivalent(a,b){return a?.sha256===b?.sha256&&a?.id===b?.id&&a?.revision===b?.revision;}
function activePin(s,a){if(!a||typeof a.importId!=='string'||!a.importId||a.lastWorkbookActivationId!==a.importId)return null;const source=ROSTERS.includes(s.type)?a.source:s.type==='staff_data'?a.lastSource:a.lastSyncSource;if(source!=='google_drive')return null;if(ROSTERS.includes(s.type)){if(a.year!==s.year||a.period!==s.period||a.rosterType!==s.type||a.currentPhase!=='completed'||!H.test(a.sourceWorkbookSha256||'')||typeof a.importId!=='string')return null;return {sha256:a.sourceWorkbookSha256,importId:a.importId};}if(a.sourceApplicationIncomplete===true||!H.test(a.sourceWorkbookSha256||'')||typeof a.importId!=='string')return null;return {sha256:a.sourceWorkbookSha256,importId:a.importId};}
function disposition(s,a,ledger,m,force){if(s.type==='personnel_file'&&a?.legacyImportEnabled===false)return 'paused';if(ledger?.status==='committed_pending_readback'&&equivalent(ledger.metadata,m))return 'review_required';if(force)return 'changed';if(ledger?.status==='review_required'&&equivalent(ledger.metadata,m))return 'review_required';if(ledger?.status==='partial'&&equivalent(ledger.metadata,m)&&a?.sourceApplicationIncomplete===true&&a.pendingWorkbookSHA256===m.sha256)return 'partial';const p=activePin(s,a);if(p?.sha256===m.sha256){if(ledger?.importId===p.importId&&ledger.certification==='hold')return 'review_required';return 'unchanged';}return 'changed';}
function matchesReceipt(c,r){return r?.scopeKey===c.key&&r.fileId===c.meta.id&&r.revision===c.meta.revision&&r.sha256===c.meta.sha256;}
function receiptExpectation(id,r){const c=r?.canonical;need(H.test(id||'')&&r?.id===id&&r.status==='DRIVE_VERIFIED'&&r.channel==='web'&&r.source==='google_drive'&&r.canonicalReleaseId===RELEASE&&r.pendingFence===true&&Number.isSafeInteger(r.acceptanceOrder)&&r.acceptanceOrder>0&&c?.mode==='single_scope_v1'&&c.folderId===FOLDER&&c.receiptId===id&&c.order===r.acceptanceOrder&&ID.test(c.fileId||'')&&REV.test(c.revision||'')&&H.test(c.sha256||'')&&H.test(r.sha256||'')&&typeof c.unchanged==='boolean'&&(c.unchanged||c.sha256===r.sha256),'GOOGLE_RECEIPT_INVALID');const scope={type:r.type,year:r.year,period:r.period},key=scopeKey(scope);need(key===c.scopeKey,'GOOGLE_RECEIPT_SCOPE');return {scope,scopeKey:key,fileId:c.fileId,revision:c.revision,sha256:c.sha256,order:r.acceptanceOrder};}
function safeCode(e){const x=String(e?.message||'');if(/transaction.*(?:too (?:large|big)|exceed.*(?:size|bytes)|maximum.*size)|(?:request|transaction) size.*(?:exceed|limit)|maximum request size/i.test(x))return 'LEGACY_SERVER_TRANSACTION_LIMIT';return /^(?:GOOGLE|LEGACY|DIRECTORY|STAFF|PERSONNEL|IMPORT)_[A-Z0-9_]{1,100}$/.test(x)?x:'GOOGLE_IMPORT_UNCONFIRMED';}
function fenceValue(row) {
 return [row?.lastCanonicalOrder??0,row?.channelAcceptanceSequence??0,row?.channelPendingCount??0];
}
function fenceCurrent(row,initial,expected) {
 const live=fenceValue(row);
 return live.every(x=>Number.isSafeInteger(x)&&x>=0)&&live[2]===0&&
  live.every((x,i)=>x===initial[i])&&(!expected||expected.order===live[0]);
}
function recoveryEvidence(result) {
 const keys=['ok','rowsCount','employeesCount','errorsCount','warningsCount','rosterType','fileName','period','year',
  'sourceWorkbookSha256','sourceRosterDates','sourcePhysicalCalendarVerified','sourceAnchoredHeaderColumnsVerified',
  'sourceAnchoredCalendarVerified','sourceObservedNonemptyCodeDays','activationId','importId','newEventWarningProof','sourceDuplicateCount'];
 const proof=Object.fromEntries(keys.filter(k=>result?.[k]!==undefined).map(k=>[k,result[k]]));
 const statKeys=['sheetsScanned','anchoredDayColumnSheets','anchoredDayColumnLabels','anchoredExplicitDayLabels','anchoredMonthOnlyLabels'];
 if(result?.parseStats)proof.parseStats=Object.fromEntries(statKeys.filter(k=>result.parseStats[k]!==undefined).map(k=>[k,result.parseStats[k]]));
 if(result?.sourceAdminCalendarObservation){
  const {dutyDates,onCallDates,onCallDigest}=result.sourceAdminCalendarObservation;
  proof.sourceAdminCalendarObservation=Object.fromEntries(Object.entries({dutyDates,onCallDates,onCallDigest}).filter(([,value])=>value!==undefined));
 }
 return proof;
}
const transient=new Set(['GOOGLE_LEASE_LOST','LEGACY_GOOGLE_LEASE_REQUIRED','DIRECTORY_GOOGLE_LEASE_REQUIRED',
 'GOOGLE_FRESHNESS_FENCE','GOOGLE_FILE_CHANGED','GOOGLE_INVENTORY_CHANGED','GOOGLE_IMPORT_UNCONFIRMED','GOOGLE_CERTIFICATION_RETRY']);

function createProtectedGoogleProvider({db,admin,read,routing,verifyHead,importRoster,importDirectory,rosterRows,certify,verifyStaff,acquireLease,releaseLease,provenanceCaptureEnabled=true,now=Date.now}){
 const stamp=()=>admin.firestore.FieldValue.serverTimestamp(),ref=p=>db.doc(p),get=async p=>(await ref(p).get()).data();
 async function gate(tx){const a=await (tx?tx.getAll(...Object.values(paths).map(ref)):db.getAll(...Object.values(paths).map(ref)));const [c,l,m,g,i]=a.map(x=>x.data());return {ready:gateOK(g,c,l,m),gate:g,control:c,legacy:l,intent:i};}

 async function catalog(type){return candidates(await read({type,inventoryOnly:true,scopeResolver:routing.resolve}),type);}
 async function execute(c,{force=false,expected=null}={}){
  const s=c.scope,type=s.type,activeRef=ref(activePath(s)),ledgerRef=ref(ledgerPath(s));
  const freshness=ref('scheduleImportFreshness/'+c.key),eventState=ref('newEventSearchSourceState/event_global');
  const eventReceipt=ref('newEventSourceImportReceipts/'+type);
  const response=(status,extra={})=>({scopeKey:c.key,status,...extra});
  if(expected&&!matchesReceipt(c,expected))return response('superseded');
  const initial=await gate();
  if(!initial.ready)return response('disabled');
  if(initial.intent)return response('busy');
  const choose=(a,l,r,latest)=>{
   const pin=activePin(s,a),same=pin?.sha256===c.meta.sha256;
   // Retry old capacity failures once under this implementation. Do not turn
   // protected-data conflicts into unconditional retries.
   if(!same&&l?.status==='review_required'&&equivalent(l.metadata,c.meta)&&
      l.code==='LEGACY_ATOMIC_LIMIT_EXCEEDED'&&l.capacityRepairRevision!==REPAIR)return 'changed';
   // Latest active source only: regenerate a missing or incomplete certificate
   // through the real importer and verification path, never synthesize a receipt.
   const latestScope=type==='staff_data'||ROSTERS.includes(type)&&latest?.year===s.year&&latest?.period===s.period&&latest?.importId===pin?.importId;
   const matches=r?.source==='google_drive'&&r.type===type&&r.resultOk===true&&r.errorsCount===0&&r.importId===pin?.importId&&r.activationId===pin?.importId&&r.contentHash===c.contentHash&&(type==='staff_data'?r.readbackVerified===true:r.sourceWorkbookSha256===c.meta.sha256);
   if(same&&latestScope&&!matches&&l?.status!=='committed_pending_readback'&&
      !(l?.certRepairRevision===REPAIR&&equivalent(l.metadata,c.meta)))return 'changed';
   if(l?.status==='committed_pending_readback'&&l.metadata?.sha256===c.meta.sha256)
    return equivalent(l.metadata,c.meta)?'resume':'review_required';
   if(l?.status==='review_required'&&equivalent(l.metadata,c.meta)&&transient.has(l.code))
    return activePin(s,a)?.sha256===c.meta.sha256?'review_required':'changed';
   return disposition(s,a,l,c.meta,force);
  };
  const [firstActive,firstLedger]=await db.getAll(activeRef,ledgerRef);
  const [firstEvent,firstLatest]=await db.getAll(eventReceipt,ROSTERS.includes(type)?ref('rosterUploads/'+type):activeRef);
  const first=choose(firstActive.data(),firstLedger.data(),firstEvent.data(),firstLatest.data());
  if(!['changed','resume'].includes(first))return response(first);
  const jobId='google_'+randomUUID(),settingsRef=ref(paths.legacy);
  const lease=await acquireLease({db,admin,settingsRef,jobId,rosterType:type,fileName:c.meta.fileName,
   statusNeutral:true,automatic:true,protectedReleaseId:RELEASE,nowMs:now()});
  if(!lease.acquired)return response('busy');
  let order=null,importId=null;
  async function assertLease(tx,needIdle=true){
   const g=await gate(tx);
   need(g.ready&&(!needIdle||!g.intent)&&g.legacy?.importLockJobId===jobId&&
    g.legacy.importLockUntil?.toMillis()>now(),'GOOGLE_LEASE_LOST');
  }
  async function headMatches(metadata,category){
   try{return await verifyHead(metadata,category);}
   catch(error){throw Error('GOOGLE_IMPORT_UNCONFIRMED',{cause:error});}
  }
  async function payloadFor(id){
   const f=await read({type,freshnessScope:s,scopeResolver:routing.resolve});
   need(f?.freshness?.revision===c.meta.id+'/'+c.meta.revision&&f.sha256===c.meta.sha256&&
    Buffer.isBuffer(f.bytes)&&sha(f.bytes)===c.meta.sha256&&f.fileName===c.meta.fileName,'GOOGLE_FILE_CHANGED');
   const proof=await routing.resolve({fileName:f.fileName,bytes:f.bytes});
   need(scopeKey(proof)===c.key&&proof.contentHash===c.contentHash,'GOOGLE_SCOPE_CHANGED');
   return {bytes:f.bytes,payload:{source:'google_drive',rosterType:type,rosterTypeHint:type,fileName:f.fileName,
    fileContentBase64:f.bytes.toString('base64'),sourceWorkbookSha256:f.sha256,importId:id,
    uploadedByName:'Google Drive Sync',uploadedByEmployeeId:'google_drive'}};
  }
  async function finish(id,loaded){
   const [active,ledger,evt,rec]=await db.getAll(activeRef,ledgerRef,eventState,eventReceipt);
   const a=active.data(),l=ledger.data(),state=evt.data(),receipt=rec.data();
   need(l?.importId===id&&equivalent(l.metadata,c.meta),'GOOGLE_IMPORT_READBACK');
   if(l.status==='partial'){
    need(type==='personnel_file'&&a?.pendingWorkbookImportId===id&&a.pendingWorkbookSHA256===c.meta.sha256&&
      a.sourceApplicationIncomplete===true,'GOOGLE_PARTIAL_READBACK');
    return response('partial');
   }
   need(activePin(s,a)?.sha256===c.meta.sha256&&a.importId===id,'GOOGLE_IMPORT_READBACK');
   if(l.status==='imported')return response('imported',{certification:l.certification});
   need(l.status==='committed_pending_readback','GOOGLE_IMPORT_READBACK');
   let certification='not_applicable';
   if(l.sourceGeneration){
    const receiptMatches=receipt?.source==='google_drive'&&receipt.type===type&&receipt.resultOk===true&&
      receipt.importId===id&&receipt.activationId===id&&receipt.contentHash===c.contentHash&&
      (type==='staff_data'?receipt.readbackVerified===true:receipt.sourceWorkbookSha256===c.meta.sha256);
    if(receiptMatches)certification='pending_review';
    else if(state?.generation!==l.sourceGeneration)certification='hold';
    else if(state?.status==='pending_certification')certification='hold';
    else if(!l.recovery||l.recovery.contentHash!==c.contentHash)return response('review_required');
    else{
     need(state?.status==='importing'&&state.type===type,'GOOGLE_CERTIFICATION_RETRY');
     await assertLease();
     let result=l.recovery.result;
     // Proven by activePin and the exact committed import above; the directory
     // importer did not previously propagate its activation into commitProof.
     result={...result,activationId:id,importId:id};
     if(type==='staff_data'){
      const source=loaded||await payloadFor(id);
      result={...result,...await verifyStaff(source.payload),errorsCount:0,warningsCount:0};
     }
     const cert=await certify({source:'google_drive',type,contentHash:c.contentHash,result,importId:id,
      sourceGeneration:l.sourceGeneration,sourceWorkbookSha256:c.meta.sha256});
     certification=cert?.reason==='awaiting_full_source_readback'?'pending_review':'hold';
    }
   }
   await db.runTransaction(async tx=>{
    await assertLease(tx,false);
    const [current,entry]=await tx.getAll(activeRef,ledgerRef);
    const x=current.data(),y=entry.data();
    need(activePin(s,x)?.sha256===c.meta.sha256&&x.importId===id&&y?.importId===id&&
      y.status==='committed_pending_readback'&&equivalent(y.metadata,c.meta),'GOOGLE_IMPORT_READBACK');
    tx.set(ledgerRef,{status:'imported',certification,recovery:null,code:null,updatedAt:stamp()},{merge:true});
   });
   return response('imported',{certification});
  }
  try{
   await assertLease();
   const [active,ledger,fresh]=await db.getAll(activeRef,ledgerRef,freshness);
   const current=active.data(),last=ledger.data();
   const [currentEvent,currentLatest]=await db.getAll(eventReceipt,ROSTERS.includes(type)?ref('rosterUploads/'+type):activeRef);
   const mode=choose(current,last,currentEvent.data(),currentLatest.data());
   if(mode==='resume'){importId=last.importId;return await finish(importId);}
   if(mode!=='changed')return response(mode);
   order=fenceValue(fresh.data());
   need(fenceCurrent(fresh.data(),order,expected),'GOOGLE_FRESHNESS_FENCE');
   importId='gd_'+randomUUID().replace(/-/g,'');
   const source=await payloadFor(importId);
   const generation=randomUUID().replace(/-/g,'');
   async function beforeCommit(tx,info){
    const currentOrder=(await tx.get(freshness)).data();
    need(fenceCurrent(currentOrder,order,expected),'GOOGLE_FRESHNESS_FENCE');
    if(info.publishLatest||type==='staff_data'){
     const state=(await tx.get(eventState)).data();
     if(state?.status==='importing'&&state?.protectedScope&&state.protectedScope!==c.key){
      const other=(await tx.get(ref('googleDriveScheduleSync/protected_'+state.protectedScope))).data();
      if(other?.status==='committed_pending_readback'&&other.sourceGeneration===state.generation&&other.metadata){
       // Avoid stranding another workbook's proof while its current Drive head can still be recovered.
       const current=await headMatches(other.metadata,other.scope.type);
       need(!current,'GOOGLE_CERTIFICATION_RETRY');
      }
     }
    }
    need(await headMatches(c.meta,type),'GOOGLE_FILE_CHANGED');
    await assertLease(tx);
    return {generation:provenanceCaptureEnabled&&(info.publishLatest||type==='staff_data')?generation:null};
   }
   function commitProof(tx,info,check){
    if(check.generation){
     tx.delete(eventReceipt);
     tx.set(eventState,{status:'importing',type,source:'google_drive',generation:check.generation,
      protectedScope:c.key,invalidatedAt:new Date(now())},{merge:true});
    }
    tx.set(ledgerRef,{scope:s,releaseId:RELEASE,status:info.partial?'partial':'committed_pending_readback',
     metadata:c.meta,importId,sourceGeneration:check.generation,code:null,certification:null,capacityRepairRevision:REPAIR,certRepairRevision:REPAIR,
     ...(info.partial?{unmappedReviewedDocsPreserved:info.unmappedReviewedDocsPreserved,recovery:null}:
      {recovery:{contentHash:c.contentHash,result:recoveryEvidence(info.result)}}),updatedAt:stamp()},{merge:true});
   }
   if(ROSTERS.includes(type)){
    const dates=await rosterRows(source.bytes,c.meta.fileName,type);
    await importRoster({scope:s,dates,payload:source.payload,leaseId:jobId,beforeCommit,commitProof});
   }else await importDirectory({kind:type,payload:source.payload,leaseId:jobId,beforeCommit,commitProof});
   return await finish(importId,source);
  }catch(err){
   const code=safeCode(err);
   try{
    return await db.runTransaction(async tx=>{
     const [row,fresh]=await tx.getAll(ledgerRef,freshness);
     const ledger=row.data();
     if(importId&&equivalent(ledger?.metadata,c.meta)&&ledger?.importId===importId&&
      ['imported','partial','committed_pending_readback'].includes(ledger.status))
      return response('verify_pending',{code});
     if(!order||transient.has(code)||!fenceCurrent(fresh.data(),order,expected))return response('busy',{code});
     await assertLease(tx);
     tx.set(ledgerRef,{scope:s,releaseId:RELEASE,status:'review_required',metadata:c.meta,code,capacityRepairRevision:REPAIR,certRepairRevision:REPAIR,updatedAt:stamp()},{merge:true});
     return response('failed',{code});
    });
   }catch{return response('verify_pending',{code});}
  }finally{
   try{await releaseLease({db,admin,settingsRef,jobId});}
   catch(err){console.warn('GOOGLE_LEASE_RELEASE_UNCONFIRMED',safeCode(err));}
  }
 }

 async function sync({type,force=false,expected=null}={}){need(TYPES.includes(type)&&typeof force==='boolean','GOOGLE_INVALID_REQUEST');if(!(await gate()).ready)return {status:'disabled',type};let items=await catalog(type);if(expected)items=items.filter(c=>c.key===expected.scopeKey);if(!items.length)return {status:'superseded',type};const results=[];const begin=now();for(const c of items){if(now()-begin>100000)break;const r=await execute(c,{force,expected});results.push(r);if(['busy','verify_pending'].includes(r.status))break;}return {status:results.length===items.length?'complete':'pending',type,results};}
 async function scheduled(){if(!(await gate()).ready)return {status:'disabled'};const begin=now(),results=[];for(const t of TYPES){if(now()-begin>300000)break;try{results.push(await sync({type:t}));}catch(e){results.push({type:t,status:'failed',code:safeCode(e)});}}return {status:'complete',results};}
 async function portalReceipt(event){const id=event?.params?.receiptId,after=event?.data?.after?.data(),before=event?.data?.before?.data();if(after?.status!=='DRIVE_VERIFIED'||before?.status==='DRIVE_VERIFIED')return {status:'ignored'};if(!(await gate()).ready)return {status:'disabled'};let expected;try{expected=receiptExpectation(id,after);}catch{return {status:'ignored'};}const r=await get('scheduleWorkbookChannelReceipts/'+id),s=await get('scheduleImportFreshness/'+expected.scopeKey);need(JSON.stringify(receiptExpectation(id,r))===JSON.stringify(expected),'GOOGLE_RECEIPT_CHANGED');if(s?.lastCanonicalOrder>expected.order)return {status:'superseded'};need(s?.lastCanonicalOrder===expected.order,'GOOGLE_RECEIPT_ORDER');const result=await sync({type:expected.scope.type,expected});if(result.status!=='complete'||result.results.some(x=>['busy','failed','disabled','verify_pending'].includes(x.status)))throw Error('GOOGLE_RECEIPT_RETRY');return result;}
 async function status(){const g=await gate();const types={};for(const type of TYPES){const rows=await db.collection('googleDriveScheduleSync').where('scope.type','==',type).limit(50).get();types[type]={status:rows.docs.some(d=>(['review_required','partial'].includes(d.data().status)||d.data().certification==='hold'))?'review_required':rows.empty?'not_synced':'available',scopes:rows.docs.map(d=>({key:d.id.replace(/^protected_/,''),status:d.data().status}))};}return {configured:g.ready,autoEnabled:g.control?.autoEnabled===true,oneDriveEnabled:g.legacy?.enabled===true,schedule:'0 8-16/2 * * *',timeZone:'Asia/Riyadh',types:{...types,orientee_data:{status:'app_managed'}}};}
 return {gate,sync,scheduled,portalReceipt,status};
}
module.exports={createProtectedGoogleProvider,scopeKey,activePath,ledgerPath,gateOK,candidates,disposition,receiptExpectation,matchesReceipt,RELEASE,FOLDER};
