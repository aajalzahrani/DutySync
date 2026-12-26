'use strict';
const {createCanonicalWorkbookValidation}=require('./canonicalWorkbookValidation.cjs');
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');
const {normalizeRole}=require('./roles');
const {classifyOneDriveFile}=require('./portal-classifier.cjs');
const {folderFor,runtimeRead}=require('./coordinatedGoogleDriveIntake.cjs');
const {createPlanFactory}=require('./canonicalInPlace.cjs');
const {createLegacyNamedWorkbookRouting}=require('./legacyNamedWorkbookRouting.cjs');
const {hashWorkbookSemanticContent}=require('./oneDriveContentHash');
const roster=require('./rosterSync'),staff=require('./staffDirectorySync'),personnel=require('./personnelFileSync');
const xlsx=require('xlsx');
const {assertOfficialPeriodDates}=require('./newEventOfficialPeriod');
const {createPeriodScopeProofs}=require('./periodScopeProofs.cjs');

const {createGoogleOnlyPortalChannel}=require('./googleOnlyPortalChannel.cjs');
const {LIMIT}=require('./gen1-transport.cjs');
const {PRIVATE_BUCKET:BUCKET}=require('./privateWorkbookBlobs.cjs');
function bind({db,admin}){const firebaseAuth=admin.auth(),bucket=admin.storage().bucket(BUCKET),canonicalFolder=folderFor('cc');
async function readControl(){
 const paths=['scheduleImportCutover/current','scheduleImportFreshnessControl/current','scheduleImportFreshnessControl/workbookChannels','settings/oneDriveScheduleSync','googleDriveScheduleSync/control','googleDriveScheduleSync/legacyProtectedRelease'];
 const rows=await db.getAll(...paths.map(p=>db.doc(p)));
 const [cutover,coordinator,channels,oneDrive,googleDrive,legacyProtected]=rows.map(x=>x.data());return {cutover,coordinator,channels,oneDrive,googleDrive,legacyProtected,canonicalFolder};
}
async function runtimeFor(state){
 const maxWorkbookBytes=Math.min(require('./googleOnlyPortalChannel.cjs').readQualifiedRelease(state).limit,LIMIT);
 const scopeProofs=createPeriodScopeProofs({db,maxWorkbookBytes});
 const classify=classifyOneDriveFile;
 const validateWorkbook=createCanonicalWorkbookValidation({xlsx,classify,roster:roster.__debug,staff,personnel,periodDates:assertOfficialPeriodDates,hashWorkbook:hashWorkbookSemanticContent,maxWorkbookBytes});
 const routing=createLegacyNamedWorkbookRouting({classifyOneDriveFile:classify,xlsx,roster:roster.__debug,assertOfficialPeriodDates,validateWorkbook,maxWorkbookBytes});
 return createGoogleOnlyPortalChannel({db,admin,firebaseAuth,bucket,expectedState:state,maxTransportBytes:LIMIT,
   resolveScope:async (fileName,bytes)=>{try{return await routing.resolve({fileName,bytes});}catch(_){return null;}},
   makeCanonicalPlan:createPlanFactory({routing,inventoryFor:type=>runtimeRead({type,classify,inventoryOnly:true,scopeResolver:routing.resolve,scopeProofs})}),
   validateWorkbook,principalHasCurrentAccess,normalizeRole});
}
return {readControl,runtimeFor};}
module.exports={bind};
