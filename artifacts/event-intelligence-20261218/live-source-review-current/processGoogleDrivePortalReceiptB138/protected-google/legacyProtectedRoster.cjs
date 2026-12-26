'use strict';
// Candidate for legacy collection compatibility. The entire workbook is one
// Firestore transaction: no partial batch commits. No provider activation.
const {isDeepStrictEqual}=require('node:util');
const {estimateSetOperationBytes,estimateDeleteOperationBytes}=require('./rosterImportBatchWriter');
const {assertOfficialPeriodDates}=require('./newEventOfficialPeriod');
const TYPES=new Set(['cc','gc','ambulatory','admin']);
const EDIT=['swapId','originalShift','scheduleUpdatedAt','scheduleUpdatedBy','swappedWith'];
const DOCEDIT=['lastScheduleChangeAt','lastScheduleChangeId','lastScheduleChangeType','updatedAt'];
const COLLECTIONS=new Set(['employeeRosters','rosterDailyCoverage','manpowerRosterAttestations','swapAvailabilityIndex','onCallDaily','rosterUploads','systemSignals']);
// Preserve the single transaction. Budget approximate wire bytes plus 25%
// overhead; the Firestore server still enforces its hard request/index limit.
// Reserve the remainder for proof writes and server-side overhead.
const MAX_OPS=450,MAX_BYTES=8*1024*1024;
const wireSize=(ref,data)=>Math.ceil(1.25*estimateSetOperationBytes(ref,data,1))+128;
const requireThat=(ok,code)=>{if(!ok)throw Error(code);};
const hasEdit=s=>!!s&&EDIT.some(k=>s[k]!==undefined&&s[k]!==null&&s[k]!=='');
const norm=s=>String(s??'').trim().toUpperCase();
const validId=s=>typeof s==='string'&&/^[A-Z0-9]{1,60}$/.test(s);
const scopeKey=s=>s.type+'_'+s.year+'_p'+s.period;
function scopeOK(s){return TYPES.has(s?.type)&&Number.isSafeInteger(s.year)&&Number.isSafeInteger(s.period)&&s.year>=2020&&s.period>=1&&s.period<=10;}
function buildOverlay(rows,docs,scope){
 requireThat(scopeOK(scope)&&Array.isArray(rows)&&rows.length>0&&Array.isArray(docs),'LEGACY_SCOPE_INVALID');
 const input=new Map(),byId=new Map();
 const docId=id=>scope.type+'_'+id+'_'+scope.year+'_p'+scope.period;
 const key=(id,date)=>id+'|'+date;
 for(const row of rows){requireThat(row.rosterType===scope.type&&row.year===scope.year&&row.period===scope.period&&validId(row.employeeIdNormalized)&&/^\d{4}-\d\d-\d\d$/.test(row.date)&&typeof row.shiftCode==='string','LEGACY_SOURCE_ROW_INVALID');const k=key(row.employeeIdNormalized,row.date);requireThat(!input.has(k),'LEGACY_SOURCE_ROW_DUPLICATE');input.set(k,row);}
 const seen=new Set();let protectedCells=0;
 for(const d of docs){const old=d.data(),id=old.employeeIdNormalized;requireThat(validId(id)&&d.id===docId(id)&&!seen.has(d.id)&&old.rosterType===scope.type&&old.year===scope.year&&old.period===scope.period&&old.shifts&&typeof old.shifts==='object'&&!Array.isArray(old.shifts),'LEGACY_ROSTER_IDENTITY_INVALID');seen.add(d.id);const shifts=new Map();
  for(const [date,shift] of Object.entries(old.shifts)){
   if(!hasEdit(shift))continue;
   requireThat(shift&&typeof shift.code==='string'&&/^\d{4}-\d\d-\d\d$/.test(date),'LEGACY_EDIT_TRACE_INVALID');
   const original=input.get(key(id,date));requireThat(original,'LEGACY_PROTECTED_ASSIGNMENT_MISSING');
   // The new workbook is authoritative for the underlying roster. Preserve
   // an existing app edit only when the new raw cell agrees with its original
   // or effective value. A contradictory assignment must not silently win.
   let initial=shift,depth=0;while(initial.originalShift&&typeof initial.originalShift==='object'){requireThat(++depth<=20,'LEGACY_EDIT_TRACE_DEPTH');initial=initial.originalShift;}
   requireThat(norm(original.shiftCode)===norm(shift.code)||typeof initial.code==='string'&&norm(original.shiftCode)===norm(initial.code),'LEGACY_PROTECTED_SOURCE_CONFLICT');
   requireThat(!shift.sourceRosterType||shift.sourceRosterType===scope.type,'LEGACY_CROSS_ROSTER_EDIT_REVIEW');
   requireThat(!['MS','GOODLUCK'].includes(norm(original.shiftCode))&&!['MS','GOODLUCK'].includes(norm(shift.code)),'LEGACY_SPECIAL_CODE_EDIT_REVIEW');
   // Preserve the exact stored shift payload. Coverage/index reconstruction
   // uses the effective code and source context, not the stale workbook cell.
   const next={...original,shiftCode:shift.code,shiftType:shift.type??original.shiftType,shiftLabel:shift.label??original.shiftLabel,startTime:shift.startTime??original.startTime,endTime:shift.endTime??original.endTime,effectiveRosterType:shift.rosterType??original.effectiveRosterType};
   for(const k of ['sourceSheetName','sourceShift','isOrientee','trainerNumber','trainerScope','trainerRosterType','trainerShift','targetArea','targetShift','derivedTargetTrainerCode','targetResolutionType','specialTargetCode','orienteeMetadataNumber','targetCategory','targetDurationHours'])if(Object.hasOwn(shift,k))next[k]=shift[k];
   input.set(key(id,date),next);shifts.set(date,shift);protectedCells++;
  }
  if(!shifts.size&&DOCEDIT.slice(0,3).some(k=>old[k]!=null&&old[k]!==''))throw Error('LEGACY_UNTRACED_OPERATIONAL_EDIT');
  if(shifts.size)byId.set(d.id,{shifts,metadata:Object.fromEntries(DOCEDIT.filter(k=>Object.hasOwn(old,k)).map(k=>[k,old[k]]))});
 }
 const effectiveRows=rows.map(r=>input.get(key(r.employeeIdNormalized,r.date)));return {effectiveRows,byId,protectedCells};
}
function preserveDocument(data,overlay){if(!overlay)return data;const shifts={...data.shifts};for(const [date,shift] of overlay.shifts){requireThat(Object.hasOwn(shifts,date),'LEGACY_PROTECTED_ASSIGNMENT_MISSING');shifts[date]=shift;}return {...data,...overlay.metadata,shifts};}
function assertPreserved(data,overlay){for(const [date,s] of overlay.shifts)requireThat(isDeepStrictEqual(data.shifts[date],s),'LEGACY_EDIT_NOT_PRESERVED');for(const [k,v] of Object.entries(overlay.metadata))requireThat(isDeepStrictEqual(data[k],v),'LEGACY_EDIT_METADATA_NOT_PRESERVED');}
function scopedPath(ref,scope,dates){const p=String(ref?.path||'').split('/');requireThat(p.length===2&&COLLECTIONS.has(p[0])&&p[1],'LEGACY_WRITE_PATH_FORBIDDEN');const [c,id]=p;const prefix=scope.type+'_',suffix='_'+scope.year+'_p'+scope.period;
 let ok=false;if(c==='employeeRosters')ok=id.startsWith(prefix)&&id.endsWith(suffix)&&validId(id.slice(prefix.length,-suffix.length));
 else if(c==='rosterDailyCoverage'||c==='manpowerRosterAttestations')ok=dates.some(d=>id===d+'_'+scope.type);
 else if(c==='swapAvailabilityIndex')ok=dates.some(d=>id.startsWith(d+'_'+scope.type+'_')&&/^[a-zA-Z0-9_-]+$/.test(id));
 else if(c==='onCallDaily')ok=scope.type==='admin'&&dates.includes(id);
 else if(c==='rosterUploads')ok=id===scopeKey(scope)||id===scope.type;
 else if(c==='systemSignals')ok=id==='scheduleChanges';requireThat(ok,'LEGACY_WRITE_SCOPE_FORBIDDEN');return c+'/'+id;
}
function replacementDelta(existing, desired) {
 if(!existing || Object.keys(existing).some(key=>!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) ||
    Object.keys(desired).some(key=>!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)))return null;
 const removed=Object.keys(existing).filter(key=>!Object.hasOwn(desired,key));
 const changed=Object.fromEntries(Object.entries(desired).filter(([key,value])=>!Object.hasOwn(existing,key)||!isDeepStrictEqual(existing[key],value)));
 return {changed,removed};
}
// Replacing a plain map via update masks is equivalent to set(merge:false)
// only if we also delete missing keys. Never descend into arrays or Firestore
// scalar wrappers. FieldPath preserves literal dates, dots and other keys.
const plain=v=>!!v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function fieldDelta(old,next,deleteField,FieldPath){
 if(!plain(old)||!plain(next)||typeof FieldPath!=='function')return null;
 const pairs=[];let overflow=false;
 function visit(a,b,path){
  if(overflow||isDeepStrictEqual(a,b))return;
  if(plain(a)&&plain(b)&&Object.keys(b).length&&path.length<15){
   for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
    const p=[...path,k];
    if(!k||/^__.*__$/.test(k)||Buffer.byteLength(k)>1500){overflow=true;return;}
    if(!Object.hasOwn(b,k))pairs.push({path:p,value:deleteField(),old:a[k],deleted:true});
    else if(!Object.hasOwn(a,k))pairs.push({path:p,value:b[k]});
    else visit(a[k],b[k],p);
    if(pairs.length>4000){overflow=true;return;}
   }
  }else{if(!path.length){overflow=true;return;}pairs.push({path,value:b});}
 }
 // Top level needs explicit removals even for an empty document.
 for(const k of new Set([...Object.keys(old),...Object.keys(next)])){
  if(!k||/^__.*__$/.test(k)||Buffer.byteLength(k)>1500)return null;
  if(!Object.hasOwn(next,k))pairs.push({path:[k],value:deleteField(),old:old[k],deleted:true});
  else if(!Object.hasOwn(old,k))pairs.push({path:[k],value:next[k]});
  else visit(old[k],next[k],[k]);
 }
 if(overflow||pairs.length>4000)return null;
 return pairs;
}
function createAtomicPort({db,tx,scope,dates,limits={},deleteField,FieldPath}){
 const pending=new Map(),readDeleteEstimates=new Map(),replacementSnapshots=new Map();let bytes=0,weightedBytes=0;const maxOps=Math.min(limits.ops??MAX_OPS,MAX_OPS),maxBytes=Math.min(limits.bytes??MAX_BYTES,MAX_BYTES);
 requireThat(Number.isSafeInteger(maxOps)&&maxOps>0&&Number.isSafeInteger(maxBytes)&&maxBytes>0,'LEGACY_ATOMIC_LIMIT_INVALID');
 const getQuery=async q=>{const result=await tx.get(q);for(const d of result.docs||[]){const p=d.ref.path;requireThat(!pending.has(p),'LEGACY_READ_AFTER_BUFFERED_WRITE');if(p.startsWith('employeeRosters/')||p.startsWith('rosterDailyCoverage/')||p.startsWith('swapAvailabilityIndex/')||p.startsWith('onCallDaily/'))replacementSnapshots.set(p,d.data());if(p.startsWith('employeeRosters/')||p.startsWith('swapAvailabilityIndex/')){const data=d.data();requireThat(data&&typeof data==='object','LEGACY_DELETE_SNAPSHOT_INVALID');const estimate=Math.max(4096,wireSize(d.ref,data));requireThat(Number.isSafeInteger(estimate)&&estimate>0,'LEGACY_DELETE_ESTIMATE_INVALID');const previous=readDeleteEstimates.get(p);requireThat(previous===undefined||previous===estimate,'LEGACY_DELETE_SNAPSHOT_CHANGED');readDeleteEstimates.set(p,estimate);}}return result;};
 function query(q){return {where:(...a)=>query(q.where(...a)),get:()=>getQuery(q)};}
 function collection(name){requireThat(COLLECTIONS.has(name),'LEGACY_COLLECTION_FORBIDDEN');const c=db.collection(name);return {...query(c),doc:id=>c.doc(id)};}
 function add(method,ref,data,options){const p=scopedPath(ref,scope,dates);requireThat(!pending.has(p),'LEGACY_DUPLICATE_WRITE');requireThat(method==='set'||method==='delete','LEGACY_WRITE_METHOD');if(method==='set')requireThat(data&&typeof data==='object'&&!Array.isArray(data)&&typeof options?.merge==='boolean','LEGACY_SET_OPTIONS');else requireThat(ref&&typeof ref.path==='string','LEGACY_DELETE_REF');
 // A delete must have been read in this same transaction. Use the existing
 // document's bounded size estimate plus a per-document floor, not the
 // unknown-document 256 KiB fallback for every stale index. The global
 // operation and byte limits are unchanged; unknown deletes fail closed.
 if(method==='delete')requireThat(readDeleteEstimates.has(p),'LEGACY_DELETE_NOT_READ');
 const previous=replacementSnapshots.get(p);
 let size=method==='set'?wireSize(ref,data):readDeleteEstimates.get(p),weighted=method==='set'?estimateSetOperationBytes(ref,data):size*4;
 if(method==='set'&&options.merge===false&&previous&&typeof deleteField==='function'){
  const pairs=fieldDelta(previous,data,deleteField,FieldPath);
  if(pairs){
   if(!pairs.length)return;
   // Include removed values (index work), field masks and path overhead.
   const shape=pairs.map(x=>({path:x.path,value:x.value,...(x.deleted?{removed:x.old}:{})}));
   const patchSize=wireSize(ref,{changes:shape});
   if(patchSize<size){method='updatePaths';data=pairs.flatMap(x=>[new FieldPath(...x.path),x.value]);size=patchSize;weighted=estimateSetOperationBytes(ref,{changes:shape});}
  }else{
   const delta=replacementDelta(previous,data);
   if(delta){
    const entries=Object.entries(delta.changed);if(!entries.length&&!delta.removed.length)return;
    const removed=Object.fromEntries(delta.removed.map(key=>[key,previous[key]]));
    const patch={...delta.changed,...Object.fromEntries(delta.removed.map(key=>[key,deleteField()]))};
    const patchSize=wireSize(ref,patch)+(delta.removed.length?wireSize(ref,removed):0);
    if(patchSize<size){method='update';data=patch;size=patchSize;weighted=estimateSetOperationBytes(ref,patch)+(delta.removed.length?estimateDeleteOperationBytes(ref,removed):0);}
   }
  }
 }
 requireThat(Number.isFinite(size)&&pending.size+1<=maxOps&&bytes+size<=maxBytes,'LEGACY_ATOMIC_LIMIT_EXCEEDED');
 bytes+=size;weightedBytes+=weighted;pending.set(p,{method,ref,data,options});}

 function batch(){let closed=false;const ops=[];return {set:(...a)=>{requireThat(!closed,'LEGACY_BATCH_CLOSED');ops.push(['set',...a]);},delete:(...a)=>{requireThat(!closed,'LEGACY_BATCH_CLOSED');ops.push(['delete',...a]);},async commit(){requireThat(!closed,'LEGACY_BATCH_CLOSED');closed=true;for(const op of ops)add(...op);return [];}};}
 const port={collection,batch,async runTransaction(fn){return fn({set:(...a)=>add('set',...a)});}};
 return {port,pending,summary:()=>({writes:pending.size,estimatedBytes:bytes,legacyWeightedEstimate:weightedBytes,limitBytes:maxBytes,limitWrites:maxOps}),flush(){for(const o of pending.values())o.method==='set'?tx.set(o.ref,o.data,o.options):o.method==='update'?tx.update(o.ref,o.data):o.method==='updatePaths'?tx.update(o.ref,...o.data):tx.delete(o.ref);}};
}
// Server integration must call this wrapper, not the raw legacy importer.
// No active pointer or provider switch is performed by this module.
async function atomicImport({db,admin,importer,payload,scope,dates,leaseId,limits,beforeCommit,commitProof}){
 requireThat(scopeOK(scope)&&Array.isArray(dates)&&dates.length===42&&new Set(dates).size===42&&typeof leaseId==='string'&&leaseId&&payload.source==='google_drive'&&payload.rosterTypeHint===scope.type&&typeof payload.importId==='string'&&payload.importId.length>8,'LEGACY_ATOMIC_INPUT');
 return db.runTransaction(async tx=>{
  assertOfficialPeriodDates(dates,{year:scope.year,period:scope.period,requireMetadata:true});
  const [control,provider,mode,latest]=await tx.getAll(db.doc('settings/oneDriveScheduleSync'),db.doc('googleDriveScheduleSync/control'),db.doc('scheduleImportCutover/current'),db.doc('rosterUploads/'+scope.type));
  const s=control.data(),g=provider.data(),m=mode.data();requireThat(s?.enabled===false&&s.importLockJobId===leaseId&&s.importLockUntil?.toMillis()>Date.now()&&g?.autoEnabled===true&&(!m||m.mode==='legacy'),'LEGACY_GOOGLE_LEASE_REQUIRED');
  const active=latest.data();requireThat(!active||active.rosterType===scope.type&&Number.isSafeInteger(active.year)&&Number.isSafeInteger(active.period),'LEGACY_LATEST_POINTER_INVALID');
  const publishLatest=!active||scope.year>active.year||scope.year===active.year&&scope.period>=active.period;
  const a=createAtomicPort({db,tx,scope,dates,limits,deleteField:()=>admin.firestore.FieldValue.delete(),FieldPath:admin.firestore.FieldPath});
  const result=await importer({db:a.port,admin,legacyProtectedScope:scope,legacyProtectedPublishLatest:publishLatest},{...payload,onProgress:null});
  requireThat(result?.rosterType===scope.type&&result.year===scope.year&&result.period===scope.period&&result.rowsCount>0&&isDeepStrictEqual(result.sourceRosterDates,dates),'LEGACY_RESULT_SCOPE_MISMATCH');
  const info={publishLatest,partial:false,result};
  const proof=beforeCommit?await beforeCommit(tx,info):null;
  a.flush();if(commitProof)commitProof(tx,info,proof);return {...result,atomic:a.summary(),sourceGeneration:proof?.generation??null,publishLatest};
 });
}
module.exports={buildOverlay,preserveDocument,assertPreserved,createAtomicPort,atomicImport,hasEdit,fieldDelta};
