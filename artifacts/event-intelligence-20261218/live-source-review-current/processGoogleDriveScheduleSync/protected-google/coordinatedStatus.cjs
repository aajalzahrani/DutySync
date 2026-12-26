'use strict';
const {policy,samePolicy}=require('./providerPolicy.cjs');
const TYPES=['cc','gc','ambulatory','admin','staff_data','personnel_file'];
function projectCoordinatedStatus({state,cutover,config,legacy,google,manifest}){
 const mode=cutover?.mode??'legacy';
 const matched=mode==='versioned'&&state?.releaseId&&state.releaseId===cutover.releaseId&&cutover.releaseId===config?.cutoverReadyReleaseId&&samePolicy(cutover.providerPolicy,config.providerPolicy)&&samePolicy(state.providerPolicy,config.providerPolicy);
 const configured=Boolean(matched&&config.unifiedEnabled===true&&legacy?.enabled===false&&google?.autoEnabled===false);
 const rows={},types={},arbitrationRows={};
 for(const type of TYPES){const w=manifest?.workbooks?.[type],f=w?.latestEvidence||w?.freshness;
 rows[type]=w?{source:f?.source??null,freshnessAt:f?.freshnessAt??null,year:f?.year??null,period:f?.period??null}:null;
 types[type]={status:configured?(f?'accepted':'not_synced'):'disabled',code:'',fileName:'',updatedAtMs:0,lastAcceptedAtMs:0,errorsCount:0,warningsCount:0,history:[]};
 if(f&&['google_drive','onedrive','manual_upload'].includes(f.source)){arbitrationRows[type]={activeSource:f.source,...(typeof f.freshnessAt==='string'?{sourceContentModifiedAt:f.freshnessAt}:{}),...(typeof w?.lastSuccessfulImportAt==='string'?{lastSuccessfulImportAt:w.lastSuccessfulImportAt}:{})};}
 }
 return {mode,sequence:manifest?.sequence??null,providerPolicy:policy(config?.providerPolicy),configured,autoEnabled:configured&&config.automatic===true,oneDriveEnabled:legacy?.enabled===true,types,rows,arbitration:{enabled:mode==='versioned'||mode==='draining',rows:arbitrationRows}};
}
module.exports={projectCoordinatedStatus};
