'use strict';
const {createCutoverControl}=require('./scheduleCutoverControl.cjs');
const {DUAL,GOOGLE,policy,samePolicy}=require('./providerPolicy.cjs');
const {createProtectedContinuityEvidence}=require('./protectedContinuityEvidence.cjs');
const {createVersionedPorts}=require('./versionedCoordinatorPorts.cjs');
const {createPrivateWorkbookBlobs}=require('./privateWorkbookBlobs.cjs');
const {createManualAcceptance}=require('./manualWorkbookAcceptance.cjs');
const {createWorkbookSourceRegistry}=require('./workbookSourceRegistry.cjs');
const {createUnifiedWorkbookSync}=require('./unifiedWorkbookSync.cjs');
const {scopeKey}=require('./versionedFreshnessFence.cjs');

function createUnifiedReleaseRuntime({
  db,admin,bucket,maxWorkbookBytes,importers,lease,classifyOneDriveFile,googleDrive,oneDrive,
  authorizedManual,validateWorkbook,observeOneDrive,readStatus,sourcePolicy=DUAL,
}){
  sourcePolicy=policy(sourcePolicy);
  if(typeof observeOneDrive!=='function'||typeof authorizedManual!=='function'||typeof validateWorkbook!=='function') {
    throw Error('RELEASE_PROVIDER_AUTHORIZATION_BINDINGS_REQUIRED');
  }
  const control=db.doc('scheduleImportCutover/current');
  const coordinator=db.doc('scheduleImportFreshnessControl/current');
  const legacy=db.doc('settings/oneDriveScheduleSync');
  const drive=db.doc('googleDriveScheduleSync/control');
  const blobs=createPrivateWorkbookBlobs({bucket,maxWorkbookBytes});
  const registry=createWorkbookSourceRegistry({db,admin,googleDrive,oneDrive,readPrivateBlob:blobs.readPrivateBlob,validateWorkbook,sourcePolicy});
  const acceptManualReceipt=createManualAcceptance({db,admin,privateBlobStore:blobs,assertCurrentUploadAccess:authorizedManual});
  const base=createVersionedPorts({db,admin,importers,lease,sourcePolicy,probeSources:registry.probeSources,validate:registry.validate,
    readWorkbook:registry.readWorkbook,verifyCoherentReaders:async scope=>{
      const [release,config]=await db.getAll(control,coordinator);
      return release.data()?.mode==='versioned'&&config.data()?.unifiedEnabled===true&&
        samePolicy(config.data()?.providerPolicy,sourcePolicy)&&samePolicy(release.data()?.providerPolicy,sourcePolicy)&&
        config.data()?.cutoverReadyReleaseId===release.data()?.releaseId&&
        config.data()?.officialScopes?.[scope.type]===scopeKey(scope);
    }});
  const ports={...base,withScopeLease:(scope,use)=>registry.withOperation(()=>base.withScopeLease(scope,use))};
  async function getControl(){
    const [cutover,configured,o,g]=await db.getAll(control,coordinator,legacy,drive);
    if(!samePolicy(configured.data()?.providerPolicy,sourcePolicy)||!samePolicy(cutover.data()?.providerPolicy,sourcePolicy))throw Error('FRESHNESS_PROVIDER_POLICY_CHANGED');
    if(sourcePolicy===GOOGLE&&cutover.data()?.mode==='versioned'){
      if(cutover.data()?.releaseId!==configured.data()?.cutoverReadyReleaseId)throw Error('FRESHNESS_CUTOVER_CHANGED');
      if(o.data()?.enabled!==false||g.data()?.autoEnabled!==false)throw Error('FRESHNESS_COMPETING_PROVIDER');
    }
    return {providerPolicy:sourcePolicy,mode:cutover.data()?.mode||'legacy',unifiedEnabled:cutover.data()?.mode==='versioned'&&configured.data()?.unifiedEnabled===true,
      automatic:configured.data()?.automatic===true,oneDriveIndependent:o.data()?.enabled===true,googleDriveIndependent:g.data()?.autoEnabled===true};
  }
  async function getOfficialScope(type){
    const configured=(await coordinator.get()).data()?.officialScopes?.[type];
    if(['staff_data','personnel_file'].includes(type)&&configured===type)return {type,year:null,period:null};
    const match=/^(cc|gc|ambulatory|admin)_(\d{4})_p([1-9]\d*)$/.exec(configured||'');
    if(!match||match[1]!==type)throw Error('OFFICIAL_SCOPE_REQUIRED');
    return {type,year:Number(match[2]),period:Number(match[3])};
  }
  const sync=createUnifiedWorkbookSync({
    ports,classifyOneDriveFile,getOfficialScope,getControl,requireManualAuthority:authorizedManual,
    validateManualWorkbook:async (scope,bytes,classified)=>{
      const parsed=await validateWorkbook(scope,{fileName:classified.fileName,source:'manual_upload',
        rosterType:scope.type,fileContentBase64:bytes.toString('base64')});
      return parsed;
    },
    acceptManualReceipt,getStatus:readStatus,
  });
  return {
    createReleaseControl({authorizeRelease,verifyStoreAvailability,allowContinuityOnly=false}){
      return createCutoverControl({db,admin,authorizeRelease,verifyStoreAvailability,allowContinuityOnly,
        prepareContinuityEvidence:createProtectedContinuityEvidence({db,validateWorkbookRevision:(scope,evidence)=>
          registry.withOperation(()=>registry.validate(scope,evidence))})});
    },
    getControl,googleScheduled:sync.scheduled,googleSync:sync.coordinated,googleStatus:sync.status,
    onOneDriveWebhook:observeOneDrive,manualUpload:sync.manualUpload,
  };
}
module.exports={createUnifiedReleaseRuntime};

