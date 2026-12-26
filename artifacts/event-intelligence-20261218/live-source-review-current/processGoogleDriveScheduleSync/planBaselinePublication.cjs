'use strict';
const AREAS=new Set(['cc','gc','ambulatory','admin']);
const VERSION=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PREFIX='__baseline_committed_';
function planBaselinePublicationRef(db,year,period,area){
  if(!AREAS.has(area)||!Number.isSafeInteger(year)||year<2000||year>9999||
    !Number.isSafeInteger(period)||period<1||period>9)return null;
  return db.collection('rosterUploads').doc(PREFIX+year+'_p'+period+'_'+area);
}
async function preparePlanBaselinePublication({db,tx,prepared,result}){
  if(prepared.family!=='roster')return null;
  const ref=planBaselinePublicationRef(db,result?.year,result?.period,prepared.type);
  if(!ref||result.rosterType!==prepared.type||!result.importId||!result.uploadKey||!VERSION.test(prepared.version||'')){
    throw Error('PLAN_BASELINE_PUBLICATION_IDENTITY_REQUIRED');
  }
  const proofRef=db.collection('planBaselinePublicationReceipts').doc(ref.id);
  const existing=await tx.get(proofRef);
  if(existing.exists)return null;
  return {ref,proofRef,document:{kind:'committed_plan_baseline',version:prepared.version,rosterType:prepared.type,
    importId:result.importId,uploadKey:result.uploadKey,sourceFile:prepared.fileName||'',year:result.year,period:result.period}};
}
async function validatePlanBaselineSignal({db,tx,signal,signalRef}){
  const mode=(await tx.get(db.doc('scheduleImportCutover/current'))).data()?.mode||'legacy';
  if(!signal)return mode==='legacy'||mode==='draining';
  if(mode!=='versioned'||!VERSION.test(signal.version||'')||signal.kind!=='committed_plan_baseline')return false;
  const refs=[
    db.collection('planBaselinePublicationReceipts').doc(signalRef.id),
    db.doc('scheduleDatasets/'+signal.version),db.doc('scheduleImportVersionActivations/'+signal.version),
    db.doc('scheduleImportManifests/current'),
  ];
  const [current,generation,receipt,head]=await tx.getAll(...refs);
  const recorded=current.data(),stage=generation.data(),fact=receipt.data(),manifest=head.data();
  if(!recorded||!stage||!fact||!manifest||manifest.schema!==1||
    recorded.version!==signal.version||recorded.importId!==signal.importId||recorded.uploadKey!==signal.uploadKey||
    recorded.year!==signal.year||recorded.period!==signal.period||recorded.rosterType!==signal.rosterType||
    recorded.sourceFile!==signal.sourceFile||
    stage.status!=='committed'||stage.family!=='roster'||fact.version!==signal.version||
    fact.family!=='roster'||fact.type!==signal.rosterType)return false;
  return true;
}
module.exports={PREFIX,planBaselinePublicationRef,preparePlanBaselinePublication,validatePlanBaselineSignal};
