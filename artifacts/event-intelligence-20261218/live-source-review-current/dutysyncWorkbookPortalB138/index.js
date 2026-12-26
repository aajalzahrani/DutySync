'use strict';
const fs=require('node:fs'),path=require('node:path');
const admin=require('firebase-admin');
const {createHandler,ORIGIN,BUCKET,MAX}=require('./portal-handler.cjs');
const {createPortalPrincipal}=require('./channelIntake.cjs');
const {createPortalUploaderResolver}=require('./resolvePortalUploader.cjs');
const {createGoogleOnlyPortalChannel}=require('./googleOnlyPortalChannel.cjs');
const {createGen1,LIMIT}=require('./gen1-transport.cjs');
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
const PROJECT='staff-request-app';
const app=admin.initializeApp({projectId:PROJECT}), db=app.firestore(), firebaseAuth=app.auth();
const bucket=app.storage().bucket(BUCKET);
const canonicalFolder=folderFor('cc');
const names=['aajalzahrani','sulalshehri','salwateid','aligaya','rboter','malobaisy','mmalgahtani'];
const emails=new Set(names.map(n=>n+'@kfmc.med.sa'));
const identities={async get(email){if(!emails.has(email))return undefined;try{const u=await firebaseAuth.getUserByEmail(email);return !u.disabled&&!u.tenantId&&u.email?.toLowerCase()===email?u.uid:undefined}catch(e){if(e.code==='auth/user-not-found')return undefined;throw e}}};
const principal=createPortalPrincipal({firebaseAuth,identities,resolveUploader:createPortalUploaderResolver({db,principalHasCurrentAccess,normalizeRole})});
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
const files={};for(const [routes,name,type] of [[['/','/upload','/upload/'],'index.html','html'],[['/portal.js'],'portal.js','application/javascript'],[['/portal.css'],'portal.css','text/css'],[['/config.json'],'config.json','application/json']]){
 const body=fs.readFileSync(path.join(__dirname,'public',name));for(const route of routes)files[route]={body,type};
}
exports.portalUpload=createHandler({files,principal,readControl,runtimeFor,liveEnabled:true,maxTransportBytes:LIMIT});
const {createRecoveryEndpoint,PATH:recoveryPath}=require('./asyncRecoveryEndpoint.cjs');
const recovery=createRecoveryEndpoint({db,readControl,qualified:require('./portal-handler.cjs').qualified});
const upload=createGen1(exports.portalUpload);
exports.portalGen1=(req,res)=>req.path===recoveryPath?recovery(req,res):upload(req,res);
