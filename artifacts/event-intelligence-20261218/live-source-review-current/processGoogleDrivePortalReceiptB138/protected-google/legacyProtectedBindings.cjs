'use strict';
const {createProtectedGoogleProvider}=require('./legacyProtectedProvider.cjs');
const {createLegacyNamedWorkbookRouting}=require('./legacyNamedWorkbookRouting.cjs');
const {createCanonicalWorkbookValidation}=require('./canonicalWorkbookValidation.cjs');
const {atomicImport}=require('./legacyProtectedRoster.cjs');
const {atomicDirectoryImport}=require('./legacyProtectedDirectories.cjs');
const {runtimeRead,verifyRuntimeHead}=require('./coordinatedGoogleDriveIntake.cjs');
const {assertOfficialPeriodDates}=require('./newEventOfficialPeriod');
const {hashWorkbookSemanticContent}=require('./oneDriveContentHash');
const {readDirectorySnapshot}=require('./newEventDirectoryFreshness');
const {recordTrustedImport}=require('./newEventTrustedImportPipeline');
const roster=require('./rosterSync'),staff=require('./staffDirectorySync'),personnel=require('./personnelFileSync'),xlsx=require('xlsx');
const {acquireOneDriveImportLease,releaseOneDriveImportLease}=require('./rosterImportLease');
function bind({db,admin,classify,provenanceCaptureEnabled}){
 const maxWorkbookBytes=8*1024*1024;
 const validateWorkbook=createCanonicalWorkbookValidation({xlsx,classify,roster:roster.__debug,staff,personnel,periodDates:assertOfficialPeriodDates,hashWorkbook:hashWorkbookSemanticContent,maxWorkbookBytes});
 const routing=createLegacyNamedWorkbookRouting({classifyOneDriveFile:classify,xlsx,roster:roster.__debug,assertOfficialPeriodDates,validateWorkbook,maxWorkbookBytes});
 return createProtectedGoogleProvider({db,admin,routing,provenanceCaptureEnabled,verifyHead:verifyRuntimeHead,read:params=>runtimeRead({...params,classify}),
  importRoster:params=>atomicImport({...params,db,admin,importer:roster.importScheduleFromBase64}),
  importDirectory:params=>atomicDirectoryImport({...params,db,admin}),
  rosterRows:async(bytes,name,type)=>[...new Set(roster.__debug.parseWorkbook(xlsx.read(bytes,{type:'buffer'}),type,name).map(r=>r.date))].sort(),
  certify:params=>recordTrustedImport({...params,db}),
  verifyStaff:async payload=>{const parsed=staff.parseStaffRows(payload.fileName,payload.fileContentBase64),p=await staff.verifyImportedDirectoryIdentityReadback(db,parsed.records,'staff_data'),d=await readDirectorySnapshot(db,'staff_data');return {...p,staffMemberIds:parsed.records.map(row=>row.employeeIdNormalized),directorySnapshotDigest:d.digest,directorySnapshotCount:d.rows};},
  acquireLease:acquireOneDriveImportLease,releaseLease:releaseOneDriveImportLease});
}
module.exports={bind};
