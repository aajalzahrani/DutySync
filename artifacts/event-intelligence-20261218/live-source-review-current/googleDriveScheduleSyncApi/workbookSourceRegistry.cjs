'use strict';

const {createHash}=require('node:crypto');
const {DUAL,GOOGLE,policy}=require('./providerPolicy.cjs');
const {AsyncLocalStorage}=require('node:async_hooks');
const {scopeKey}=require('./versionedFreshnessFence.cjs');
const {bindManualAcceptance}=require('./sourceFreshnessEvidence.cjs');
const hash=x=>createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)])):x;
const sameRevision=(a,b)=>a?.source===b.source&&a.revision===b.revision&&a.sha256===b.sha256&&a.freshnessAt===b.freshnessAt;

function timestampString(t) {
  if(!Number.isInteger(t?.seconds)||!Number.isInteger(t?.nanoseconds)) throw Error('MANUAL_ACCEPTANCE_TIME_UNVERIFIED');
  return new Date(t.seconds*1000).toISOString().slice(0,19)+'.'+String(t.nanoseconds).padStart(9,'0')+'Z';
}
function createWorkbookSourceRegistry({db,admin,googleDrive,oneDrive,readPrivateBlob,validateWorkbook,sourcePolicy=DUAL}) {
  sourcePolicy=policy(sourcePolicy);
  if(typeof googleDrive!=='function'||(sourcePolicy!==GOOGLE&&typeof oneDrive!=='function')||typeof readPrivateBlob!=='function') {
    throw Error('PROVIDER_BINDINGS_REQUIRED');
  }
  const scopeRef=scope=>db.doc('scheduleImportFreshness/'+scopeKey(scope));
  const manual=scope=>scopeRef(scope).collection('manualAcceptances');
  const channel=scope=>scopeRef(scope).collection('channelDriveCandidates');
  const cloud=sourcePolicy===GOOGLE?{google_drive:googleDrive}:{google_drive:googleDrive,onedrive:oneDrive};
  const operationCache=new AsyncLocalStorage();
  function verified(scope,row) {
    if(row.type!==scope.type||row.period!==scope.period||row.year!==scope.year||!row.contentHash) {
      throw Error('MANUAL_ACCEPTANCE_SCOPE_UNVERIFIED');
    }
    const evidence=bindManualAcceptance(scope,{...row,acceptedAt:timestampString(row.acceptedAt)});
    return {...evidence,validation:'valid',contentHash:row.contentHash};
  }
  async function probeSources(scope,validated=[]){
    const observations={};
    await Promise.all(Object.entries(cloud).map(async ([source,inspect])=>{
      try {
        const observed=await inspect(scope);
        if(!['verified','verified_empty'].includes(observed.status)||!Array.isArray(observed.candidates)) {
          throw Error('SOURCE_METADATA_UNVERIFIED');
        }
        observations[source]={status:observed.status,candidates:observed.candidates.map(candidate=>{
          const evidence=validated.find(item=>sameRevision(item,candidate));
          return evidence?{...candidate,contentHash:evidence.contentHash,validation:'valid'}:candidate;
        })};
      }catch(error){
        const code=String(error?.message||'');
        observations[source]={status:'unavailable',code:/^(?:GOOGLE|GRAPH|SOURCE)_[A-Z0-9_]{2,70}$/.test(code)?code:'SOURCE_READ_FAILED'};
      }
    }));
    return db.runTransaction(async tx=>{
      const [state,last]=await Promise.all([tx.get(scopeRef(scope)),
        tx.get(manual(scope).where('status','==','accepted').orderBy('acceptedAt','desc').limit(1))]);
      if(last.empty){
        observations.manual_upload={status:'verified_empty',candidates:[]};
      }else{
        const timestamp=last.docs[0].data().acceptedAt;
        const ties=await tx.get(manual(scope).where('status','==','accepted').where('acceptedAt','==',timestamp));
        observations.manual_upload={status:'verified',candidates:ties.docs.map(item=>verified(scope,item.data()))};
      }
      const latestChannel=await tx.get(channel(scope).orderBy('freshnessAt','desc').limit(1));
      if(sourcePolicy!==GOOGLE && !latestChannel.empty && ['verified','verified_empty'].includes(observations.google_drive.status)) {
        const freshnessAt=latestChannel.docs[0].data().freshnessAt;
        const ties=await tx.get(channel(scope).where('freshnessAt','==',freshnessAt));
        const candidates=ties.docs.map(doc=>{
          const {fileName,blob,id,...candidate}=doc.data();
          if(id!==doc.id||candidate.type!==scope.type||candidate.year!==scope.year||candidate.period!==scope.period){
            throw Error('GOOGLE_CHANNEL_CANDIDATE_SCOPE_CHANGED');
          }
          const evidence=validated.find(item=>sameRevision(item,candidate));
          return evidence?{...candidate,contentHash:evidence.contentHash,validation:'valid'}:candidate;
        });
        observations.google_drive={status:'verified',candidates:[...observations.google_drive.candidates,...candidates]};
      }
      const pending=state.data()?.channelPendingCount??0;
      if(!Number.isSafeInteger(pending)||pending!==0){
        observations.google_drive={status:'unavailable',code:'GOOGLE_CHANNEL_VERIFICATION_PENDING'};
      }
      const observedChannelAcceptanceSequence=state.data()?.channelAcceptanceSequence ?? 0;
      const observedManualAcceptanceSequence=state.data()?.manualAcceptanceSequence ?? 0;
      const epoch=hash(JSON.stringify(stable({providerPolicy:sourcePolicy,observations,observedManualAcceptanceSequence,observedChannelAcceptanceSequence})));
      if(state.data()?.epoch!==epoch){
        const update={epoch,providerPolicy:sourcePolicy,observations,observedManualAcceptanceSequence,observedChannelAcceptanceSequence,checkedAt:admin.firestore.FieldValue.serverTimestamp()};
        // Replace the observations map, rather than recursively merging a retired source.
        if(state.exists)tx.update(scopeRef(scope),update);else tx.set(scopeRef(scope),update);
      }
      return {epoch,providerPolicy:sourcePolicy};
    });
  }
  async function readWorkbook(scope,winner){
    const cache=operationCache.getStore();
    const identity=JSON.stringify([scopeKey(scope),winner.source,winner.revision,winner.sha256,winner.freshnessAt]);
    if(cache?.has(identity))return cache.get(identity);
    let bytes,fileName;
    if(winner.source==='manual_upload'){
      const row=(await manual(scope).doc(winner.revision).get()).data();
      if(!row||!sameRevision(verified(scope,row),winner))throw Error('MANUAL_WINNER_CHANGED');
      bytes=await readPrivateBlob(row.blob,winner.sha256);
      fileName=row.fileName;
    }else if(winner.source==='google_drive'&&winner.evidenceKind==='drive_verified_channel_receipt'){
      if(sourcePolicy===GOOGLE)throw Error('GOOGLE_CANONICAL_HEAD_REQUIRED');
      const [,id]=winner.revision.split('/');
      if(!/^[a-f0-9]{64}$/.test(id||''))throw Error('GOOGLE_CHANNEL_CANDIDATE_INVALID');
      const row=(await channel(scope).doc(id).get()).data();
      if(!sameRevision(row,winner))throw Error('GOOGLE_CHANNEL_WINNER_CHANGED');
      bytes=await readPrivateBlob(row.blob,winner.sha256);
      fileName=row.fileName;
    }else{
      const read=cloud[winner.source];
      if(!read)throw Error('UNKNOWN_PROVIDER');
      const result=await read(scope,{wantBytes:true,expected:winner});
      if(!result.candidates.some(row=>sameRevision(row,winner)))throw Error('CLOUD_WINNER_CHANGED');
      bytes=result.bytes;fileName=result.fileName;
    }
    if(!Buffer.isBuffer(bytes)||hash(bytes)!==winner.sha256||typeof fileName!=='string')throw Error('WORKBOOK_DIGEST_UNVERIFIED');
    const workbook={fileName,source:winner.source,rosterType:scope.type,fileContentBase64:bytes.toString('base64')};
    cache?.set(identity,workbook);
    return workbook;
  }
  async function validate(scope,winner) {
    const workbook=await readWorkbook(scope,winner);
    const parsed=await validateWorkbook(scope,workbook);
    return parsed?.valid===true&&parsed.type===scope.type&&parsed.year===scope.year&&parsed.period===scope.period&&typeof parsed.contentHash==='string'
      ?{...winner,validation:'valid',contentHash:parsed.contentHash}:{...winner,validation:'invalid'};
  }
  return {readWorkbook,validate,probeSources,withOperation:run=>operationCache.run(new Map(),run)};
}
module.exports={createWorkbookSourceRegistry,timestampString};



