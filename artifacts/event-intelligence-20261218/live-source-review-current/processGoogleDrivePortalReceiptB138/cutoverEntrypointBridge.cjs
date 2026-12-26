'use strict';
const {GOOGLE,policy}=require('./providerPolicy.cjs');

// Existing endpoint authorization runs before this bridge. Mode is always
// read from server-owned Firestore state; request versions and flags are ignored.
function createCutoverEntrypointBridge({db,loadRuntime,httpsError}){
  const gate=db.doc('scheduleImportCutover/current');
  async function phase(){
    const snap=await gate.get();
    const mode=snap.exists?snap.data()?.mode:'legacy';
    if(!['legacy','draining','versioned'].includes(mode))throw httpsError('failed-precondition','Workbook cutover state is unavailable.');
    return {mode,releaseId:snap.data()?.releaseId,providerPolicy:policy(snap.data()?.providerPolicy)};
  }
  async function ready(state) {
    const runtime=await loadRuntime(state);
    if(!runtime)throw httpsError('failed-precondition','The coordinated import service is unavailable.');
    return runtime;
  }
  const receiptSync=require('./portalReceiptSync.cjs').createPortalReceiptSync({db,loadRuntime});
  return {
    portalReceiptVerified:receiptSync,
    async webhook(body){
      const state=await phase();
      if(state.providerPolicy===GOOGLE&&state.mode==='draining')throw httpsError('unavailable','Schedule transition is draining; retry the delivery.');
      if(state.mode==='versioned'&&state.providerPolicy===GOOGLE)return {status:'onedrive_retired'};
      return state.mode==='legacy'?null:(await ready(state)).onOneDriveWebhook(body);
    },
    async legacyScheduled(){
      const state=await phase();
      // Legacy jobs drain before cutover. This existing schedule can recover
      // channel receipts after cutover without taking over business import.
      if(state.mode!=='versioned')return null;
      if(state.providerPolicy===GOOGLE)return {status:'legacy_worker_retired'};
      const runtime=await ready(state);
      const recovery=await runtime.recoverChannelReceipts?.();
      return {status:'legacy_worker_retired',...(recovery?{channelRecovery:recovery}:{})};
    },
    async manual(actor,readWorkbook){
      const state=await phase();
      return state.mode==='legacy'?null:(await ready(state)).manualUpload(actor,readWorkbook());
    },
    async googleCallable(payload){
      const state=await phase();
      if(state.mode==='legacy')return null;
      if(payload.action==='status')return (await ready(state)).googleStatus();
      if(state.mode==='draining')throw httpsError('failed-precondition','A schedule transition is draining existing work.');
      if(!['sync','syncLatest'].includes(payload.action)||payload.force===true)
        throw httpsError('invalid-argument','Use coordinated latest-workbook sync.');
      return (await ready(state)).googleSync(payload.type);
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


