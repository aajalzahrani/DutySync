'use strict';
// Google is an additional transport. Workbook decisions and writes use the
// original shared dispatcher and semantic hash; no new business collections.
const crypto=require('node:crypto');
const {TYPES,runtimeRead,folderFor}=require('./googleDriveIntake');
const SCHEDULE='0 8-16/2 * * *', TIMEZONE='Asia/Riyadh';
const DIR=Object.freeze({staff_data:'staffDataDirectory',orientee_data:'orienteeDataDirectory',personnel_file:'personnelFile'});
const need=(x,c)=>{if(!x)throw Error(c);};
const sha=(b,a='sha256')=>crypto.createHash(a).update(b).digest('hex');
const text=x=>typeof x==='string'?x.slice(0,240):'';
const ms=x=>typeof x?.toMillis==='function'?x.toMillis():x instanceof Date?x.getTime():0;
const timeKey=x=>typeof x?.seconds==='number'&&typeof x?.nanoseconds==='number'?`${x.seconds}:${x.nanoseconds}`:String(ms(x)||'');
const sameMeta=(a,b)=>!!a&&!!b&&['id','fileName','version','size','md5','sha256'].every(k=>a[k]===b[k]);
const sameBytes=(a,b)=>sameMeta(a,b)||!!a&&!!b&&a.id===b.id&&a.fileName===b.fileName&&a.size===b.size&&!!a.sha256&&a.sha256===b.sha256&&a.md5===b.md5;
function activeKey(type,a){const ts=timeKey(DIR[type]?a.lastSyncAt:a.uploadedAt);if(!ts)return '';
 if(DIR[type])return JSON.stringify([ts,type==='personnel_file'?a.lastSyncSource||'':a.lastSource||'',a.lastSyncFileName||'',a.lastSyncRows??null,a.lastSyncEmployees??null]);
 if(a.currentPhase!=='completed'||!a.importId||!a.sourceWorkbookSha256)return '';
 return JSON.stringify([ts,a.importId,a.sourceWorkbookSha256,a.source||'']);}
function blocked(type,a){return type==='orientee_data'&&a.appAuthorityCutoverComplete===true?'retired':type==='personnel_file'&&a.legacyImportEnabled===false?'paused':'';}
function safeError(e){const c=String(e?.message||'');return /^(GOOGLE_[A-Z0-9_]{1,100}|IMPORT_[A-Z0-9_]{1,100}|ONE_DRIVE_AUTO_ACTIVE|SYNC_DISABLED|SYNC_BUSY|REVIEW_REQUIRED)$/.test(c)?c:'IMPORT_FAILED';}
function isDeadline(e){return /deadline[_ ]exceeded/i.test(String(e?.code||'')+' '+String(e?.message||''));}
function createGoogleDriveScheduleSync({ recordImportReceipt, db,admin,classify,dispatch,hashWorkbook,matchProcessed,decideImport,makeImportId,acquireLease,releaseLease,enabled=()=>process.env.DUTYSYNC_GOOGLE_DRIVE_ENABLED==='true',read=runtimeRead,notify=async()=>{},checkFolders=() => {
    const rosterIds = ["cc", "gc", "ambulatory", "admin"].map(t => folderFor(t));
    const validId = id => typeof id === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(id);
    if (!rosterIds.every(validId) || new Set(rosterIds).size !== 1) throw Error("V75_ROSTER_FOLDER_MAPPING_INVALID");
    const folders = [rosterIds[0], folderFor("staff_data"), folderFor("personnel_file")];
    if (!folders.every(validId) || new Set(folders).size !== 3) throw Error("V75_DIRECTORY_FOLDER_MAPPING_INVALID");
  },now=Date.now}){
 const cfg=db.collection('googleDriveScheduleSync').doc('control'),legacy=db.collection('settings').doc('oneDriveScheduleSync'),record=t=>db.collection('googleDriveScheduleSync').doc(t),active=t=>DIR[t]?db.collection('settings').doc(DIR[t]):db.collection('rosterUploads').doc(t);
 const get=async r=>(await r.get()).data()||{},stamp=()=>admin.firestore.FieldValue.serverTimestamp();
 const stateKey=r=>JSON.stringify([r.status||'',r.jobId||'',r.acceptedKey||'',r.pending||null,r.pendingForce===true,r.attempts||0,r.nextAttemptAtMs||0,r.code||'',ms(r.updatedAt)]);
 const history=(r,status,code,fileName)=>[{status,code,fileName:text(fileName),atMs:now()},...(Array.isArray(r.history)?r.history:[])].slice(0,12);
 const put=async(r,old,patch,event=true)=>r.set({...patch,updatedAt:stamp(),...(event?{history:history(old,patch.status,patch.code||'',patch.fileName||old.fileName)}:{})},{merge:true});
 const notifyFailure=async(owner,type,code)=>{if(owner)try{await notify(owner,type,code);}catch{/* preserve import outcome */}};
 const accepted=(r,t,a,m)=>!['importing','review_required','queued','retry_queued','failed','paused','retired'].includes(r.status)&&!!r.acceptedKey&&r.acceptedKey===activeKey(t,a)&&sameBytes(r.acceptedMetadata,m);
 const exactActive=(t,a,m)=>!DIR[t]&&!!activeKey(t,a)&&!!m.sha256&&m.sha256===a.sourceWorkbookSha256;
 const stateView=r=>({status:text(r.status)||'Not synced',code:text(r.code),sourceCertificationStatus:text(r.sourceCertificationStatus),sourceCertificationCode:text(r.sourceCertificationCode),fileName:text(r.fileName),updatedAtMs:ms(r.updatedAt),lastAcceptedAtMs:ms(r.lastAcceptedAt),errorsCount:Number.isSafeInteger(r.errorsCount)?r.errorsCount:0,warningsCount:Number.isSafeInteger(r.warningsCount)?r.warningsCount:0,history:(Array.isArray(r.history)?r.history:[]).slice(0,12).map(x=>({status:text(x.status),code:text(x.code),fileName:text(x.fileName),atMs:Number(x.atMs)||0}))});
 async function status(){const [c,l,...rows]=await Promise.all([get(cfg),get(legacy),...TYPES.map(t=>get(record(t)))]);return {configured:enabled(),autoEnabled:c.autoEnabled===true,oneDriveEnabled:l.enabled===true,schedule:SCHEDULE,timeZone:TIMEZONE,types:Object.fromEntries(TYPES.map((t,i)=>[t,(t === "orientee_data" ? { ...stateView(rows[i]), status: "app_managed", code: "ORIENTEE_APP_MANAGED" } : stateView(rows[i]))]))};}
 async function configure(autoEnabled,owner=''){need(typeof autoEnabled==='boolean','GOOGLE_INVALID_SETTING');if(autoEnabled){need(enabled(),'SYNC_DISABLED');checkFolders();}await db.runTransaction(async tx=>{const l=(await tx.get(legacy)).data()||{};need(!autoEnabled||l.enabled!==true,'ONE_DRIVE_AUTO_ACTIVE');tx.set(cfg,{autoEnabled,ownerId:text(owner),updatedAt:stamp()},{merge:true});});return status();}
 function validMeta(t,m){need(m&&typeof m.id==='string'&&typeof m.fileName==='string'&&classify({fileName:m.fileName}).rosterType===t&&typeof m.version==='string'&&typeof m.size==='string'&&/^[a-f0-9]{32}$/.test(m.md5)&&(!m.sha256||/^[a-f0-9]{64}$/.test(m.sha256)),'GOOGLE_FILE_METADATA');return m;}
 async function probe(t){
    if (t === "orientee_data") return { type: t, status: "app_managed", r: {} };const [r,a]=await Promise.all([get(record(t)),get(active(t))]);const b=blocked(t,a);if(b)return {type:t,status:b,r};if(['importing','review_required'].includes(r.status))return {type:t,status:'review_required',r};
  try{const m=validMeta(t,(await read({type:t,classify,metadataOnly:true})).metadata);if(accepted(r,t,a,m)||(!['queued','retry_queued','failed','paused','retired'].includes(r.status)&&exactActive(t,a,m)))return {type:t,status:'unchanged',r};return {type:t,status:'changed',r,m};}catch(e){return {type:t,status:'failed',r,code:safeError(e)};}}
 // Persistent per-type queue: latest observed candidate only; no workbook or
 // personnel records stored here. Unchanged probes perform no Firestore writes.
 async function enqueue(p,owner){
    if (p.type === "orientee_data") return "app_managed";if(['unchanged','review_required'].includes(p.status))return p.status;
  const result=await db.runTransaction(async tx=>{const ref=record(p.type),r=(await tx.get(ref)).data()||{};if(stateKey(r)!==stateKey(p.r))return 'changed_concurrently';
   if(p.status==='changed'){if(['queued','retry_queued'].includes(r.status)&&sameMeta(r.pending,p.m))return 'queued';tx.set(ref,{status:'queued',code:'',fileName:p.m.fileName,pending:p.m,pendingForce:false,attempts:0,nextAttemptAtMs:0,queuedAtMs:now(),updatedAt:stamp(),history:history(r,'queued','',p.m.fileName)},{merge:true});return 'queued';}
   if(p.status==='failed'&&r.status==='retry_queued'){if(r.code!==p.code)tx.set(ref,{code:p.code||'',updatedAt:stamp()},{merge:true});return 'retry_queued';}if(r.status===p.status&&(r.code||'')===(p.code||''))return p.status;tx.set(ref,{status:p.status,code:p.code||'',updatedAt:stamp(),history:history(r,p.status,p.code||'',r.fileName)},{merge:true});return p.status==='failed'?'new_failure':p.status;});
  if(result==='new_failure')await notifyFailure(owner,p.type,p.code);return result;}
 async function sync({type,force=false,automatic=false,uploadedByName='Google Drive Sync',uploadedByEmployeeId='google_drive'}){
  need(TYPES.includes(type)&&typeof force==='boolean'&&typeof automatic==='boolean'&&(!automatic||!force),'GOOGLE_INVALID_REQUEST');need(enabled(),'SYNC_DISABLED');
    if (type === "orientee_data") return { status: "app_managed", type };
  const c=await get(cfg);if(automatic&&!c.autoEnabled)return {status:'disabled',type};const owner=automatic?c.ownerId:uploadedByEmployeeId;
  const pre=await probe(type);if(['paused','retired'].includes(pre.status)){await enqueue(pre,owner);return {status:pre.status,type};}
  if(!force&&pre.status==='review_required')return {status:'review_required',type};if(!force&&pre.status==='unchanged')return {status:'unchanged',type};
  if(pre.status==='failed'){await enqueue(pre,owner);return {status:'failed',code:pre.code,type};}
  const ref=record(type),jobId='google_'+crypto.randomUUID(),lease=await acquireLease({db,admin,settingsRef:legacy,jobId,fileName:'',rosterType:type,eventId:'',statusNeutral:true,automatic,nowMs:now()});
  if(!lease.acquired)return {status:lease.reason==='one_drive_auto_active'?'onedrive_auto_active':'busy',type};
  let entered=false,old={},f,attempts=0;
  try{old=await get(ref);const a=await get(active(type)),b=blocked(type,a);if(b)return {status:b,type};if(!force&&['importing','review_required'].includes(old.status))return {status:'review_required',type};if(automatic&&old.nextAttemptAtMs>now())return {status:'retry_queued',type};
   if(automatic&&(!(await get(cfg)).autoEnabled||!enabled()))return {status:'disabled',type};
   const meta=validMeta(type,(await read({type,classify,metadataOnly:true})).metadata);const effectiveForce=force||(old.pendingForce===true&&sameMeta(old.pending,meta)&&old.status==='retry_queued');if(!effectiveForce&&(accepted(old,type,a,meta)||exactActive(type,a,meta))){if(['queued','retry_queued','failed','paused','retired'].includes(old.status))await put(ref,old,{status:'unchanged',code:'',fileName:meta.fileName,acceptedKey:activeKey(type,a),acceptedMetadata:meta,pending:null,pendingForce:false,attempts:0,nextAttemptAtMs:0,lastAcceptedAt:stamp()});return {status:'unchanged',type};}
   f=await read({type,classify,expectedMetadata:meta});need(sameMeta(meta,f.metadata)&&Buffer.isBuffer(f.bytes)&&f.bytes.length>0&&f.sha256===sha(f.bytes)&&f.fileName===meta.fileName,'GOOGLE_MEDIA_HASH');
   const base64=f.bytes.toString('base64'),raw=sha(f.bytes,'sha1'),contentHash=hashWorkbook(base64),key=activeKey(type,a);
   // Only trust a provider's accepted baseline while its active receipt is still
   // current. Otherwise a previous source may have replaced the workbook.
   const legacySource=DIR[type]?(type==='personnel_file'?a.lastSyncSource:a.lastSource):a.source;
   const previousAt=ms(lease.settings?.lastProcessedAtByRosterType?.[type]),activeAt=ms(DIR[type]?a.lastSyncAt:a.uploadedAt);
   const legacyMatches=!!key&&legacySource==='onedrive'&&activeAt>0&&previousAt>=activeAt&&matchProcessed(lease.settings,type,raw,contentHash);
   const priorMatches=!!key&&old.acceptedKey===key&&matchProcessed(old,type,raw,contentHash);
   const baseline={lastFileHashByRosterType:{[type]:raw},lastContentHashByRosterType:{[type]:contentHash||''},acceptedMetadata:meta,lastAcceptedAt:stamp(),pending:null,pendingForce:false,attempts:0,nextAttemptAtMs:0};
   if(!decideImport({forceSync:effectiveForce,matchesProcessed:priorMatches||legacyMatches||(!DIR[type]&&!!key&&a.sourceWorkbookSha256===f.sha256)}).shouldImport){await put(ref,old,{...baseline,acceptedKey:key,status:'unchanged',code:'',fileName:f.fileName});return {status:'unchanged',type};}
   need(enabled(),'SYNC_DISABLED');const lock=await get(legacy);need(lock.importLockJobId===jobId&&ms(lock.importLockUntil)>now(),'IMPORT_LEASE_LOST');if(automatic&&((await get(cfg)).autoEnabled!==true||lock.enabled===true))return {status:'disabled',type};
   attempts=(force?0:sameMeta(old.pending,meta)?Number(old.attempts||0):0)+1;const importId=makeImportId(type,contentHash);
   await put(ref,old,{status:'importing',code:'',jobId,fileName:f.fileName,pending:meta,pendingForce:effectiveForce,attempts,nextAttemptAtMs:0},false);entered=true;
   const result=await dispatch({fileName:f.fileName,fileContentBase64:base64,rosterType:type,source:'google_drive',uploadedByName,uploadedByEmployeeId,importId});
   need(result&&result.ok!==false&&TYPES.includes(result.rosterType)&&Number.isSafeInteger(result.rowsCount)&&result.rowsCount>0,'IMPORT_RESULT_UNCONFIRMED');
   const actual=await get(active(result.rosterType)),actualKey=activeKey(result.rosterType,actual);need(!!actualKey,'IMPORT_READBACK_UNCONFIRMED');
   if(DIR[result.rosterType])need((result.rosterType==='personnel_file'?actual.lastSyncSource:actual.lastSource)==='google_drive'&&actual.lastSyncFileName===f.fileName&&actual.lastSyncRows===result.rowsCount,'IMPORT_READBACK_UNCONFIRMED');
   else need(actual.source==='google_drive'&&actual.importId===result.importId&&actual.sourceWorkbookSha256===f.sha256&&result.sourceWorkbookSha256===f.sha256&&actual.currentPhase==='completed','IMPORT_READBACK_UNCONFIRMED');
   const mismatch=result.rosterType!==type;
   let sourceCertificationStatus=mismatch?'hold':'not_applicable',sourceCertificationCode=mismatch?'IMPORT_TYPE_REVIEW':'';
   if(!mismatch && type!=="personnel_file" && type!=="orientee_data"){
     try{
       if(typeof recordImportReceipt!=="function")throw Error("IMPORT_SOURCE_CERTIFICATION_HOLD");
       const receipt=await recordImportReceipt({source:"google_drive",type,contentHash,result,importId,sourceGeneration:result.newEventSourceGeneration,sourceWorkbookSha256:f.sha256});
       if(receipt===undefined){sourceCertificationStatus='disabled';}
       else if(receipt?.certified===false&&receipt.reason==='awaiting_full_source_readback'){sourceCertificationStatus='pending_review';}
       else {sourceCertificationStatus='hold';sourceCertificationCode='IMPORT_SOURCE_CERTIFICATION_HOLD';}
     }catch{sourceCertificationStatus='hold';sourceCertificationCode='IMPORT_SOURCE_CERTIFICATION_HOLD';}
   }
   // Import readback has succeeded. Receipt failure must remain visible but
   // cannot queue a duplicate import or mark the completed workbook failed.
await put(ref,old,{status:mismatch?'review_required':'imported',code:mismatch?'IMPORT_TYPE_REVIEW':'',sourceCertificationStatus,sourceCertificationCode,fileName:f.fileName,actualType:result.rosterType,errorsCount:Number(result.errorsCount||0),warningsCount:Number(result.warningsCount||0),...(mismatch?{}:{...baseline,acceptedKey:actualKey})});if(!mismatch&&sourceCertificationStatus==='hold')await notifyFailure(owner,type,sourceCertificationCode);return {status:mismatch?'review_required':'imported',type:result.rosterType,sourceCertificationStatus,sourceCertificationCode};
  }catch(e){const code=safeError(e),paused=String(e?.code||'').toLowerCase()==='personnel_file_import_paused',retired=String(e?.code||'')==='ORIENTEE_DATA_RETIRED';const retry=entered&&isDeadline(e)&&attempts<3;
   const status=paused?'paused':retired?'retired':retry?'retry_queued':entered?'review_required':'failed';await put(ref,old,{status,code:paused?'':retired?'':code,nextAttemptAtMs:retry?now()+300000:0}).catch(()=>{});if(!retry&&!paused&&!retired)await notifyFailure(owner,type,code);return {status,code,type};
  }finally{await releaseLease({db,admin,settingsRef:legacy,jobId});}
 }
 async function scheduled(){if(!enabled())return {status:'disabled'};const start=now(),[c,l]=await Promise.all([get(cfg),get(legacy)]);if(c.autoEnabled!==true)return {status:'disabled'};checkFolders();if(l.enabled===true)return {status:'onedrive_auto_active'};
  // Same two-hour discovery/queue cadence as the existing worker. Probe ALL
  // seven; only changed candidates queue. Legacy max four imports per tick.
  const probes=await Promise.all(TYPES.map(probe));const reports=[];for(const p of probes)reports.push({type:p.type,status:await enqueue(p,c.ownerId)});
  const pending=(await Promise.all(probes.filter(p=>p.status==='changed').map(async p=>({type:p.type,r:await get(record(p.type))})))).filter(p=>['queued','retry_queued'].includes(p.r.status)&&!(p.r.nextAttemptAtMs>now())).sort((a,b)=>Number(a.r.queuedAtMs||0)-Number(b.r.queuedAtMs||0));
  const results=[];for(const p of pending){if(results.length>=4||now()-start>120000)break;const result=await sync({type:p.type,automatic:true});results.push(result);if(['busy','onedrive_auto_active','disabled'].includes(result.status))break;}return {status:'complete',probed:reports,results};
 }
 return Object.freeze({status,configure,sync,scheduled});
}
module.exports={createGoogleDriveScheduleSync,SCHEDULE,TIMEZONE,activeKey,sameMeta,sameBytes};
