'use strict';
const TYPES=['cc','gc','ambulatory','admin','staff_data','personnel_file'];
const {scopeKey,ledgerPath}=require('./legacyProtectedProvider.cjs');
const iso=v=>{const n=v?.toMillis?.()??(Number.isSafeInteger(v)?v:Date.parse(v||''));return Number.isFinite(n)&&n>0&&n<8640000000000000?new Date(n).toISOString():null;};
async function readOverview(db,jobs,now=Date.now){
 const phases=['PROCESSING','RECOVERING','RETRYING','NEEDS_ATTENTION'];
 const counts=await Promise.all([jobs.count().get(),...phases.map(phase=>jobs.where('phase','==',phase).count().get())]);
 const total=counts[0].data().count,byPhase=Object.fromEntries(phases.map((p,i)=>[p,counts[i+1].data().count]));
 const snapshots=await db.getAll(db.doc('scheduleImportCutover/current'),db.doc('scheduleImportManifests/current'),
  db.doc('newEventSearchSourceState/event_global'),...TYPES.map(type=>db.doc(['staff_data','personnel_file'].includes(type)?'settings/'+(type==='staff_data'?'staffDataDirectory':'personnelFile'):'rosterUploads/'+type)));
 const [cutover,head,events,...active]=snapshots.map(x=>x.data());
 const scopes=[];
 for(const [i,type]of TYPES.entries()){
  if(cutover?.mode==='versioned'){
   const entry=head?.workbooks?.[type],fresh=entry?.freshness;
   scopes.push({type,year:fresh?.year??null,period:fresh?.period??null,source:fresh?.source??null,
    state:entry?.version?'COMMITTED_MANIFEST_ENTRY':'UNAVAILABLE',generation:entry?.version??null,lastSuccessfulImport:iso(fresh?.lastSuccessfulImportAt)});
  }else{
   const a=active[i],scope={type,year:a?.year??null,period:a?.period??null};
   let ledger;try{scopeKey(scope);ledger=(await db.doc(ledgerPath(scope)).get()).data();}catch{}
   scopes.push({...scope,source:a?.source||a?.lastSource||a?.lastSyncSource||null,
    state:a?.sourceApplicationIncomplete===true?'PARTIAL':ledger?.status||'UNAVAILABLE',
    lastSuccessfulImport:iso(a?.completedAtMs)||iso(a?.lastSyncAt)||iso(a?.uploadedAt),
    verifiedRows:a?.rowsCount??a?.lastSyncRows??null,reviewCount:ledger?.unmappedReviewedDocsPreserved??null});
  }
 }
 return {observedAt:new Date(now()).toISOString(),totalPendingRecords:total,phaseRecords:byPhase,
  queuedOrLegacyRecords:Math.max(0,total-Object.values(byPhase).reduce((a,b)=>a+b,0)),
  countSemantics:'Recovery records, not inferred live worker instances; phase counts are independent read observations.',
  eventsSourceState:events?.status||'UNAVAILABLE',scopes};
}
module.exports={readOverview};
