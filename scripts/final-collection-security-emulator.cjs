'use strict';
// Boundary probes are not a substitute for every collection's legitimate workflow.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const project=process.env.GCLOUD_PROJECT,fire=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^demo-/.test(project||'')||!/^127\.0\.0\.1:\d+$/.test(fire||'')||!/^127\.0\.0\.1:\d+$/.test(authHost||''))throw Error('Loopback demo Auth/Firestore required');
const apps=require('firebase/app'),auth=require('firebase/auth'),sdk=require('firebase/firestore'),admin=require('../functions/node_modules/firebase-admin');
const serverApp=admin.initializeApp({projectId:project},'final-collection-boundary'),server=serverApp.firestore(),clients=[],results=[];
const authProject=process.env.DUTYSYNC_AUTH_EMULATOR_PROJECT||project;
if(!/^demo-/.test(authProject))throw Error('Demo Auth namespace required');
const authAdmin=authProject===project?serverApp:admin.initializeApp({projectId:authProject},'final-collection-auth');
if(process.env.DUTYSYNC_RULES_SOURCE&&!['current','isolated'].includes(process.env.DUTYSYNC_RULES_SOURCE))throw Error('Unreviewed Rules test input');
const root=path.resolve(__dirname,'..'),candidate=path.join(root,process.env.DUTYSYNC_RULES_SOURCE==='current'?'firestore.rules':'security/firestore.final-closure-candidate.rules');
const pinnedRules=Object.fromEntries([['before',path.join(root,'security/firestore.scheduling-settings-candidate.rules')],['candidate',candidate]].map(([name,file])=>{const content=fs.readFileSync(file,'utf8');return[name,{content,sha256:crypto.createHash('sha256').update(content).digest('hex').toUpperCase()}];}));
const readPublic=['onCallDaily','rosterUploads','swapAvailabilityIndex','respiratoryEquipmentDeviceTypes','respiratoryEquipmentStatuses','respiratoryEquipmentLocations','respiratoryEquipmentSoiledRooms','respiratoryEquipmentStores','shiftStaffAdjustments'];
const adminOperational=['rosterUploadDailyLimits','officialScheduleExports','oneDriveScheduleSyncEvents'];
const managerScheduling=['schedulingDrafts','scheduleVersions','schedulingDemandPlans','schedulingAvailabilityBlocks','schedulingPeriodOverrides','schedulingEmployeeExceptions','schedulingCodeExceptions','schedulingRuleSets','schedulingCodeCatalog','schedulingPublishes','schedulingRollbackSnapshots','employeeSchedulingProfiles'];
const serverOnly=['auditLogs','systemSignals','broadcastRecipientPreviews','scheduledBroadcasts','notificationSummaries','oneDriveScheduleSyncQueue','oneDriveScheduleSyncRequests','operationsCapacityPeriods','operationsPulseDays','operationsPulseDomains','operationsPulsePeriods','rosterPlanBaselineDays','rosterPlanBaselinePeriods','rosterPlanBaselineVersions','swapAcceptanceGuardStates','swapOpenDeadlines','traineeAttendancePolicyAudits','traineeAttendanceVerification','orienteeAssignmentReviewQueue','orienteeDataDirectory','orienteeDirectoryClaims','staffDataDirectory','unreviewedFutureCollection'];
const labels=['anonymous','expired','disabled','unapproved','employee','orientee','preceptor','line_manager','supervisor','educator','operation','owner','chairperson','acting','view-as','showcase','forged-owner-claim'];
const sourceSites={
  scheduling:'app/schedulingOwnerWorkflowRuntime.ts; app/schedulingRepository.ts; app/schedulingProfileService.ts',
  operational:'app/components/RosterImport.tsx; app/respiratoryEquipmentService.ts; app/officialScheduleExport.ts',
  signals:'app/scheduleChangeSignal.ts',
  serverOnly:'backend-only collection or unused audit reader; unknown collections deliberately denied',
};
async function check(variant,role,collection,method,expected,operation){let actual='ALLOW';try{await operation();}catch(e){if(e.code!=='permission-denied')throw e;actual='DENY';}results.push({variant,role,collection,method,expected,actual,pass:actual===expected});}
async function main(){for(const variant of ['before','candidate']){
 const response=await fetch(`http://${fire}/emulator/v1/projects/${project}:securityRules`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:pinnedRules[variant].content}]}})});assert(response.ok,await response.text());
 for(const label of labels){
  const app=apps.initializeApp({projectId:project,apiKey:'synthetic'},`${variant}-${label}-${process.pid}`);clients.push(app);const session=auth.getAuth(app);auth.connectAuthEmulator(session,'http://'+authHost,{disableWarnings:true});let uid=null;
  if(label!=='anonymous'){uid=(await auth.createUserWithEmailAndPassword(session,`${variant}-${label}-${process.pid}@example.test`,'SyntheticOnly123!')).user.uid;if(label==='forged-owner-claim'){await authAdmin.auth().setCustomUserClaims(uid,{role:'owner',employeeId:'SYNTHETIC-OWNER'});await session.currentUser.getIdToken(true);}const role=['owner','operation','line_manager','supervisor'].includes(label)?label:'employee';await server.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'SYNTHETIC-'+label,role,isActive:true,accessApproved:label!=='unapproved',sourceAccessRequired:false,legacyAccessAllowed:true,manuallyDisabled:label==='disabled',accessEndsAt:label==='expired'?admin.firestore.Timestamp.fromMillis(1):null});}
  const db=sdk.getFirestore(app),[host,port]=fire.split(':');sdk.connectFirestoreEmulator(db,host,Number(port));const active=!['anonymous','expired','disabled','unapproved'].includes(label),manage=active&&['owner','operation'].includes(label);
  for(const collection of [...readPublic,...adminOperational,...managerScheduling,...serverOnly,'scheduleActivePeriods']){
   const id='synthetic-'+variant+'-'+label+'-'+process.pid,ref=sdk.doc(db,collection,id);await server.doc(collection+'/'+id).set({synthetic:true,employeeId:'SYNTHETIC-OTHER',role:'owner'});
   const read=active&&(readPublic.includes(collection)||collection==='scheduleActivePeriods')||manage&&(adminOperational.includes(collection)||managerScheduling.includes(collection));const write=manage&&!serverOnly.includes(collection);
   await check(variant,label,collection,'GET',read?'ALLOW':'DENY',()=>sdk.getDocFromServer(ref));
   await check(variant,label,collection,'LIST',read?'ALLOW':'DENY',()=>sdk.getDocsFromServer(sdk.query(sdk.collection(db,collection),sdk.limit(1))));
   await check(variant,label,collection,'CREATE',write?'ALLOW':'DENY',()=>sdk.setDoc(sdk.doc(db,collection,'new-'+id),{synthetic:true,employeeId:'SYNTHETIC-OTHER',role:'owner'}));
   await check(variant,label,collection,'UPDATE',write?'ALLOW':'DENY',()=>sdk.updateDoc(ref,{role:'owner',synthetic:true}));
   await check(variant,label,collection,'DELETE','DENY',()=>sdk.deleteDoc(ref));
  }
  for(const collection of ['systemSignals','employeeAccessPrincipals','manpowerActingDelegations','schedulingDrafts']){const ref=sdk.doc(db,collection,'nested-'+label,'private','row');await server.doc(ref.path).set({secret:'SYNTHETIC',employeeId:'SYNTHETIC-OTHER'});const allowed=manage&&collection==='schedulingDrafts';await check(variant,label,collection+'/nested','GET',allowed?'ALLOW':'DENY',()=>sdk.getDocFromServer(ref));await check(variant,label,collection+'/nested','UPDATE',allowed?'ALLOW':'DENY',()=>sdk.updateDoc(ref,{role:'owner'}));}
  await server.doc('systemSignals/scheduleChanges').set({synthetic:true});await check(variant,label,'systemSignals/scheduleChanges','GET',active?'ALLOW':'DENY',()=>sdk.getDocFromServer(sdk.doc(db,'systemSignals','scheduleChanges')));
  const employee=sdk.doc(db,'employees','SYNTHETIC-SELF-'+variant+'-'+label);await server.doc(employee.path).set({authUid:uid||'SYNTHETIC-NO-UID',employeeId:'SYNTHETIC-'+label,leaveBalances:{annual:{remaining:1}}});
  await server.doc('employees/SYNTHETIC-FOREIGN').set({authUid:'SYNTHETIC-FOREIGN-UID',employeeId:'SYNTHETIC-OTHER'});
  await check(variant,label,'employees/self','GET',active?'ALLOW':'DENY',()=>sdk.getDocFromServer(employee));
  await check(variant,label,'employees/self','LIST',active?'ALLOW':'DENY',()=>sdk.getDocsFromServer(sdk.query(sdk.collection(db,'employees'),sdk.where('authUid','==',uid||'SYNTHETIC-NO-UID'),sdk.limit(1))));
  await check(variant,label,'employees/self','UPDATE policy',active?'ALLOW':'DENY',()=>sdk.updateDoc(employee,{policyAcceptedVersion:'SYNTHETIC'}));
  await check(variant,label,'employees/self','UPDATE forged leave balance','DENY',()=>sdk.updateDoc(employee,{leaveBalances:{annual:{remaining:99999}}}));
  await check(variant,label,'employees/self','UPDATE role escalation','DENY',()=>sdk.updateDoc(employee,{role:'owner'}));
  await check(variant,label,'employees/foreign','GET','DENY',()=>sdk.getDocFromServer(sdk.doc(db,'employees','SYNTHETIC-FOREIGN')));
  await check(variant,label,'employees/self','DELETE','DENY',()=>sdk.deleteDoc(employee));
  for(const collection of ['educationalActivityBookings','educationalActivityAttendanceRequests']){
   const ref=sdk.doc(db,collection,'own-'+variant+'-'+label+'-'+process.pid);await server.doc(ref.path).set({employeeAuthUid:uid||'SYNTHETIC-NO-UID',synthetic:true});
   await check(variant,label,collection,'GET own',active?'ALLOW':'DENY',()=>sdk.getDocFromServer(ref));
   await check(variant,label,collection,'LIST own',active?'ALLOW':'DENY',()=>sdk.getDocsFromServer(sdk.query(sdk.collection(db,collection),sdk.where('employeeAuthUid','==',uid||'SYNTHETIC-NO-UID'),sdk.limit(1))));
   await check(variant,label,collection,'CREATE forged UID','DENY',()=>sdk.setDoc(sdk.doc(db,collection,'forged-'+variant+'-'+label+'-'+process.pid),{employeeAuthUid:uid}));
  }
  await sdk.terminate(db);
 }
}}
main().catch(error=>{results.push({variant:'candidate',role:'fixture',method:'SETUP',pass:false,error:error.message});}).finally(async()=>{if(crypto.createHash('sha256').update(fs.readFileSync(candidate)).digest('hex').toUpperCase()!==pinnedRules.candidate.sha256)results.push({variant:'candidate',role:'fixture',method:'SOURCE DRIFT',pass:false});const summary=Object.fromEntries(['before','candidate'].map(v=>{const r=results.filter(x=>x.variant===v);return[v,{total:r.length,passed:r.filter(x=>x.pass).length,failed:r.filter(x=>!x.pass).length}];}));const receipt={checkedAt:new Date().toISOString(),summary,candidateSHA256:pinnedRules.candidate.sha256,beforeSHA256:pinnedRules.before.sha256,authEmulatorProject:authProject,collections:[...readPublic,...adminOperational,...managerScheduling,...serverOnly,'scheduleActivePeriods'],roles:labels,sourceSites,results,scope:'Reviewed wildcard roots, nested bypass, and role-claim boundary. Not all legitimate workflows; view-as/showcase probe real underlying employee permissions, never a server role. expired means expired principal, not a physical native token test.',productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_COLLECTION_SECURITY_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_COLLECTION_SECURITY_EVIDENCE,JSON.stringify(receipt,null,2));console.log(JSON.stringify(summary));console.log(JSON.stringify(results.filter(x=>x.variant==='candidate'&&!x.pass).slice(0,20)));if(summary.candidate.failed||!summary.candidate.total)process.exitCode=1;await Promise.all(clients.map(apps.deleteApp));if(authAdmin!==serverApp)await authAdmin.delete();await serverApp.delete();});
