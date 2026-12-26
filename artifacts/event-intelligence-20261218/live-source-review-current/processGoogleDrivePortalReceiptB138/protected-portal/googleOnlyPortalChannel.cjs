'use strict';
const {GOOGLE,policy,writerBinding}=require('./providerPolicy.cjs');
const {readLegacyQualifiedRelease}=require('./legacyProtectedPortalGate.cjs');
const {MODE}=require('./canonicalInPlace.cjs');
const {createOwnerDriveWriter}=require('./ownerDriveWriter.cjs');
const {createWorkbookChannelRuntime}=require('./workbookChannelRuntime.cjs');
const {PRIVATE_BUCKET}=require('./privateWorkbookBlobs.cjs');
const ORIGIN='https://dutysync-upload-440521834388.web.app',CANONICAL='1ZIjc9fsHH-RjWXbcTKmf0hKHSGrnCcGw';
const STAGE='1QttpqPRawRFD1MDJTwJItsHibiny-Dyj';
const TYPES=['cc','gc','ambulatory','admin','staff_data','personnel_file'];
function readQualifiedRelease(state){return readLegacyQualifiedRelease(state);}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function createGoogleOnlyPortalChannel({db,admin,firebaseAuth,bucket,expectedState,resolveScope,validateWorkbook,makeCanonicalPlan,principalHasCurrentAccess,normalizeRole,ownerWriterFactory=createOwnerDriveWriter,maxTransportBytes=8*1024*1024}){
 const refs=['scheduleImportCutover/current','scheduleImportFreshnessControl/current','settings/oneDriveScheduleSync','googleDriveScheduleSync/control','scheduleImportFreshnessControl/workbookChannels','googleDriveScheduleSync/legacyProtectedRelease'].map(p=>db.doc(p));
 const expected=readQualifiedRelease(expectedState);
 if(bucket?.name!==PRIVATE_BUCKET||!Number.isSafeInteger(maxTransportBytes)||maxTransportBytes<1||maxTransportBytes>8*1024*1024)throw Error('INTAKE_UNAVAILABLE');
 async function assertLiveRelease(tx){
  const rows=await (tx?tx.getAll(...refs):db.getAll(...refs));
  const [cutover,coordinator,oneDrive,googleDrive,channels,legacyProtected]=rows.map(r=>r.data());
  const live=readQualifiedRelease({cutover,coordinator,oneDrive,googleDrive,channels,legacyProtected,canonicalFolder:CANONICAL});
  if(!equal(live,expected))throw Error('INTAKE_UNAVAILABLE');
 }
 await assertLiveRelease();
 const maxWorkbookBytes=Math.min(expected.limit,maxTransportBytes);
 const writer=ownerWriterFactory({binding:expected.binding,maxWorkbookBytes});
 return createWorkbookChannelRuntime({db,admin,firebaseAuth,bucket,maxWorkbookBytes,origin:ORIGIN,resolveScope,validateWorkbook,makeCanonicalPlan,principalHasCurrentAccess,normalizeRole,
  mailbox:null,driveStaging:{writer,canonicalFolderId:CANONICAL},assertLiveRelease,googleOnlyRelease:expected});
}
module.exports={createGoogleOnlyPortalChannel,readQualifiedRelease};
