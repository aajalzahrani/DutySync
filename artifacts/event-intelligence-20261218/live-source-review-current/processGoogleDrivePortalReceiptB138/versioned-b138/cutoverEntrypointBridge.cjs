'use strict';

// Existing endpoint authorization runs before this bridge. Mode is always
// read from server-owned Firestore state; request versions and flags are ignored.
function createCutoverEntrypointBridge({db,loadRuntime,httpsError}){
  const gate=db.doc('scheduleImportCutover/current');
  async function phase(){
    const snap=await gate.get();
    const mode=snap.exists?snap.data()?.mode:'legacy';
    if(!['legacy','draining','versioned'].includes(mode))throw httpsError('failed-precondition','Workbook cutover state is unavailable.');
    return {mode,releaseId:snap.data()?.releaseId,providerPolicy:snap.data()?.providerPolicy};
  }
  async function ready(state) {
    const runtime=await loadRuntime(state);
    if(!runtime)throw httpsError('failed-precondition','The coordinated import service is unavailable.');
    return runtime;
  }
  return {
    async webhook(body){
      const state=await phase();
      return state.mode==='legacy'?null:(await ready(state)).onOneDriveWebhook(body);
    },
    async legacyScheduled(){
      const state=await phase();
      // Legacy jobs drain before cutover. This existing schedule can recover
      // channel receipts after cutover without taking over business import.
      if(state.mode!=='versioned')return null;
      const runtime=await ready(state);
      const recovery=await runtime.recoverChannelReceipts?.();
      return {status:'legacy_worker_retired',...(recovery?{channelRecovery:recovery}:{})};
    },
    async manual(actor,readWorkbook){
      const state=await phase();
      if(state.mode==='legacy')return null;
      const runtime=await ready(state);
      return runtime.manualUpload(actor,state.providerPolicy==='google_only_v1'?undefined:readWorkbook());
    },
    async googleCallable(payload){
      const state=await phase();
      if(state.mode==='legacy')return null;
      if(payload.action==='status')return (await ready(state)).googleStatus();
      if(state.mode==='draining')throw httpsError('failed-precondition','A schedule transition is draining existing work.');
      if(!['sync','syncLatest'].includes(payload.action)||payload.force===true)
        throw httpsError('invalid-argument','Use coordinated latest-workbook sync.');
      const runtime=await ready(state);
      const result=await runtime.googleSync(payload.type);
      const scope=await runtime.getOfficialScope(payload.type);
      const committed=['imported','unchanged'].includes(result.status);
      return {type:payload.type,status:committed?'complete':'pending',
        results:[{scopeKey:require('./versionedFreshnessFence.cjs').scopeKey(scope),status:result.status}]};
    },
    async googleScheduled(){
      const state=await phase();
      if(state.mode==='legacy')return null;
      if(state.mode==='draining')return {status:'draining'};
      return (await ready(state)).googleScheduled();
    },
  };
}
module.exports={createCutoverEntrypointBridge};


