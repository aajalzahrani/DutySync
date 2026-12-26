'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto');
// Pin and report the actual Emulator rules variant. Expectations stay identical.
const testedRulesFile=path.resolve(process.env.DUTYSYNC_TEST_RULES_FILE||path.resolve(__dirname,'../firestore.rules'));
const testedRulesSha256=crypto.createHash('sha256').update(fs.readFileSync(testedRulesFile)).digest('hex').toUpperCase();
const projectId=process.env.GCLOUD_PROJECT||'';
if(!/^demo-/.test(projectId)||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||''))throw Error('Local demo Firestore/Auth Emulator required');
const appSdk=require('firebase/app'),authSdk=require('firebase/auth'),dbSdk=require('firebase/firestore');
const admin=require(require.resolve('firebase-admin',{paths:[path.resolve(__dirname,'../functions')]}));
const {productionModule}=require('./helpers/production-source-harness.cjs');
const queryContract=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':dbSdk});
const routing=productionModule('app/notifications/notificationRouting.ts',{});
const notificationContract=productionModule('app/notifications/notificationDocument.ts',{'./notificationRouting':routing});
const adminApp=admin.initializeApp({projectId},'prospective-security'),server=admin.firestore(adminApp),apps=[],results=[];
const suffix=Date.now();
// The source harness runs in a VM realm; hand its unchanged field values to
// Firestore as host-realm records, retaining actual SDK Timestamp instances.
function sdkRecord(value){
  if(!value||typeof value!=='object'||value instanceof dbSdk.Timestamp)return value;
  return Array.isArray(value)?Array.from(value,sdkRecord):Object.fromEntries(Object.entries(value).map(([k,v])=>[k,sdkRecord(v)]));
}
async function record(label,expected,work,kind='security'){
  let allowed=true,code=null;try{await work();}catch(e){allowed=false;code=e.code||String(e);if(!/permission-denied|PERMISSION_DENIED/.test(code))throw e;}
  const pass=allowed===(expected==='ALLOW');results.push({label,kind,expected,actual:allowed?'ALLOW':'DENY',pass,code});console.log(`${pass?'PASS':'FAIL'} ${kind} ${label}: ${allowed?'ALLOW':'DENY'}`);
}
async function client(label,role,patch={}){
  const app=appSdk.initializeApp({projectId,apiKey:'fake'},label+'-'+suffix);apps.push(app);
  const auth=authSdk.getAuth(app);authSdk.connectAuthEmulator(auth,'http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
  const {user}=await authSdk.createUserWithEmailAndPassword(auth,label+'-'+suffix+'@example.test','SyntheticRules123!');
  const db=dbSdk.getFirestore(app),[host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');dbSdk.connectFirestoreEmulator(db,host,Number(port));
  const employeeId='E-'+label;
  await server.collection('employeeAccessPrincipals').doc(user.uid).set({uid:user.uid,employeeId,employeeDocumentId:employeeId,role,isActive:true,accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true,accessStartsAt:null,accessEndsAt:null,...patch});
  return {db,uid:user.uid,employeeId};
}
async function main(){
  // Rules are project-scoped in a directly launched Emulator. Explicitly load
  // the pinned bytes for this disposable project before testing any operation.
  const loaded=await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/emulator/v1/projects/'+projectId+':securityRules',{
    method:'PUT',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({rules:{files:[{name:'security.rules',content:fs.readFileSync(testedRulesFile,'utf8')}]}}),
  });
  assert.equal(loaded.ok,true,'Could not pin Emulator rules for the actual test project');
  const loadedRules=await loaded.json();
  assert.equal((loadedRules.issues||[]).some(issue=>issue.severity==='ERROR'),false,'Emulator rules compilation failed');
  const labels=[['employee','employee'],['orientee','orientee'],['supervisor','supervisor'],['line_manager','line_manager'],['operation','operation'],['owner','owner'],['chairperson','employee'],['acting','employee'],['educator','employee'],['preceptor','employee']];
  for(const [label,role] of labels){
    const c=await client(label,role),own='own-'+label,other='other-'+label;
    await server.doc('notifications/'+own).set({recipientAuthUid:c.uid,recipientEmployeeId:c.employeeId,isRead:false,createdAt:admin.firestore.Timestamp.now()});
    await server.doc('notifications/'+other).set({recipientAuthUid:'another-uid',recipientEmployeeId:'another-employee',isRead:false});
    await record(label+' own GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',own)));
    await record(label+' own UID query','ALLOW',()=>dbSdk.getDocs(dbSdk.query(dbSdk.collection(c.db,'notifications'),dbSdk.where('recipientAuthUid','==',c.uid))));
    await record(label+' cross-user GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',other)));
    await record(label+' global query','DENY',()=>dbSdk.getDocs(dbSdk.query(dbSdk.collection(c.db,'notifications'),dbSdk.limit(5))));
    await record(label+' own mark read','ALLOW',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'notifications',own),{isRead:true}));
    await record(label+' recipient mutation','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'notifications',own),{recipientAuthUid:'other'}));
    await record(label+' own DELETE','DENY',()=>dbSdk.deleteDoc(dbSdk.doc(c.db,'notifications',own)));
    await server.doc('requests/source-'+label).set({employeeId:c.employeeId,status:'Approved'});
    const linkedPayload=notificationContract.buildClientNotificationDocument({recipientEmployeeId:c.employeeId,title:'Request Approved',body:'Your request was approved.',type:'request',requestId:'source-'+label,status:'Approved',createdAt:dbSdk.Timestamp.now()});
    await record(label+' linked notification CREATE',role==='owner'||role==='operation'?'ALLOW':'DENY',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),sdkRecord(linkedPayload)));
    const history='history-'+label,conflict='conflict-'+label;
    await server.doc('notifications/'+history).set({recipientAuthUid:null,recipientEmployeeId:c.employeeId,isRead:false,createdAt:admin.firestore.Timestamp.fromMillis(1)});
    await server.doc('notifications/'+conflict).set({recipientAuthUid:'another-uid',recipientEmployeeId:c.employeeId,recipientEmployeeIdExact:c.employeeId,recipientEmployeeDocumentId:c.employeeId,createdAt:admin.firestore.Timestamp.now()});
    // UID bridge policy v2: this 1970 UID-less fixture has no seven-day
    // eligibility. Direct GET must deny it, not infer authority from an alias.
    // The original ALLOW baseline is retained externally; real current-client
    // bridge/ack paths are verified separately, not substituted with a mock.
    await record(label+' historical own GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',history)));
    await record(label+' conflicting UID wins over employee aliases','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',conflict)));
    await record(label+' employee-ID query cannot bypass conflicting UID','DENY',()=>dbSdk.getDocsFromServer(dbSdk.query(dbSdk.collection(c.db,'notifications'),dbSdk.where('recipientEmployeeId','==',c.employeeId))));
    for(const [kind,fields] of [['document',{recipientEmployeeDocumentId:'other-document'}],['exact',{recipientEmployeeIdExact:'OTHER-EXACT'}],['malformed-v2',{recipientIdentitySchemaVersion:2}]]){
      const id='identity-'+label+'-'+kind;
      await server.doc('notifications/'+id).set({recipientAuthUid:null,recipientEmployeeId:c.employeeId,...fields});
      await record(label+' '+kind+' identity cannot fall back to legacy','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',id)));
    }
    for(const settingId of ['coverage','loadStatsIdealHours','requestPolicy','resource_rcaDirectory','resource_leaveCommunication','resource_about']){
      await server.doc('settings/'+settingId).set({synthetic:true});
      await record(label+' settings '+settingId+' GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'settings',settingId)));
      await record(label+' settings '+settingId+' UPDATE',role==='owner'||role==='operation'?'ALLOW':'DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'settings',settingId),{synthetic:true}));
      await record(label+' settings '+settingId+' DELETE','DENY',()=>dbSdk.deleteDoc(dbSdk.doc(c.db,'settings',settingId)));
    }
    await server.doc('settings/oneDriveScheduleSync').set({webhookSecret:'SYNTHETIC_NOT_A_REAL_SECRET'});
    await record(label+' OneDrive private settings GET',role==='owner'||role==='operation'?'ALLOW':'DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'settings','oneDriveScheduleSync')));
    await record(label+' OneDrive server cursor cannot be overwritten','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'settings','oneDriveScheduleSync'),{lastFileHashByRosterType:{cc:'forged'}}));
    await record(label+' OneDrive reviewed configuration UPDATE',role==='owner'||role==='operation'?'ALLOW':'DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'settings','oneDriveScheduleSync'),{enabled:true}));
    await record(label+' protected settings WRITE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'settings','personnelFile'),{enabled:false}));
    await record(label+' unknown settings CREATE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'settings','unreviewed-'+label),{enabled:true}));
    await record(label+' coverage CREATE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'rosterDailyCoverage','forged-'+label),{coverageStaff:[]}));
    await server.doc('rosterDailyCoverage/protected-'+label).set({date:'2026-10-15',rosterType:'cc'});
    await record(label+' coverage GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'rosterDailyCoverage','protected-'+label)));
    await record(label+' coverage UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'rosterDailyCoverage','protected-'+label),{coverageStaff:[]}));
    await record(label+' coverage DELETE','DENY',()=>dbSdk.deleteDoc(dbSdk.doc(c.db,'rosterDailyCoverage','protected-'+label)));
    await record(label+' valid management coverage import',role==='owner'||role==='operation'?'ALLOW':'DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'rosterDailyCoverage','2026-10-15_cc'),{date:'2026-10-15',rosterType:'cc',totalRows:0,summaryHash:'SYNTHETIC',uploadedAt:dbSdk.serverTimestamp()}));
    await record(label+' protected Booking CREATE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'bookings','protected-'+label),{employeeId:c.employeeId,manpowerBookingManaged:true,manpowerDelegationRevision:1}));
    await server.doc('loadStatsShifts/protected-'+label).set({revision:1,serverAuthorized:true});
    await record(label+' Load Stats GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'loadStatsShifts','protected-'+label)));
    await record(label+' Load Stats CREATE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,'loadStatsShifts','forged-'+label),{serverAuthorized:true}));
    await record(label+' Load Stats UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'loadStatsShifts','protected-'+label),{revision:2}));
    await record(label+' Load Stats DELETE','DENY',()=>dbSdk.deleteDoc(dbSdk.doc(c.db,'loadStatsShifts','protected-'+label)));
    for(const collection of ['manpowerNeededRequests','manpowerActingDelegations','manpowerNeededAuditLogs','manpowerOfficialCalendar','manpowerOfficialCalendarAudits','manpowerNeededChairpersons','manpowerRosterAttestations','employeeAccessPrincipals',
      'notificationDevices','notificationIdentityRepairLogs','loadStatsShiftAttestations','loadStatsShiftAuditLogs','pushDeliveryReceipts','broadcasts','appControlDrafts','appControlPolicyHistory','appControlKnownReleases','appControlAdvertisementDrafts','appControlAdvertisementHistory','appControlAuditLogs']){
      await server.doc(collection+'/protected-'+label).set({serverAuthorized:true,recipientAuthUid:c.uid});
      await record(label+' '+collection+' CREATE','DENY',()=>dbSdk.setDoc(dbSdk.doc(c.db,collection,'forged-'+label),{serverAuthorized:true}));
      await record(label+' '+collection+' GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,collection,'protected-'+label)));
      await record(label+' '+collection+' LIST','DENY',()=>dbSdk.getDocs(dbSdk.query(dbSdk.collection(c.db,collection),dbSdk.where('recipientAuthUid','==',c.uid))));
      await record(label+' '+collection+' UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,collection,'protected-'+label),{serverAuthorized:false}));
      await record(label+' '+collection+' DELETE','DENY',()=>dbSdk.deleteDoc(dbSdk.doc(c.db,collection,'protected-'+label)));
    }
    await server.doc('accessRequests/protected-'+label).set({employeeId:c.employeeId,status:'pending'});
    await record(label+' Access Requests GET',role==='owner'?'ALLOW':'DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'accessRequests','protected-'+label)));
    await record(label+' Access Requests UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'accessRequests','protected-'+label),{status:'approved'}));
    await server.doc('appControlRuntime/current').set({status:'published',revision:1});
    await record(label+' published runtime GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'appControlRuntime','current')));
    await record(label+' published runtime UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'appControlRuntime','current'),{revision:2}));
    for(const audience of ['own','other','all']){
      const id='ad-'+label+'-'+audience;
      await server.doc('appControlAdvertisements/'+id).set({status:'published',allowedRoles:audience==='all'?[]:[audience==='own'?role:'unrelated-role']});
      await record(label+' '+audience+' published advertisement GET',audience==='other'?'DENY':'ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'appControlAdvertisements',id)));
      await record(label+' '+audience+' published advertisement UPDATE','DENY',()=>dbSdk.updateDoc(dbSdk.doc(c.db,'appControlAdvertisements',id),{status:'draft'}));
    }
    if(label==='employee'){
      const identity={authUid:c.uid,employeeDocumentId:c.employeeId,employeeIdExact:c.employeeId,employeeIdLegacyNormalized:c.employeeId,legacyUnique:true};
      await record('CURRENT actual canonical OR query','ALLOW',async()=>{
        const snapshot=await dbSdk.getDocsFromServer(queryContract.buildCanonicalNotificationQuery(c.db,identity,50));
        const proof=snapshot.docs.map(row=>({id:row.id,identityMatch:queryContract.notificationMatchesIdentity(row.data(),identity)}));
        const safe=proof.every(row=>row.identityMatch);
        results.push({label:'Canonical query never returns conflicting identity',kind:'security',expected:'SAFE',actual:safe?'SAFE':'UNSAFE',pass:safe});
        if(process.env.DUTYSYNC_SECURITY_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_SECURITY_EVIDENCE+'.query.json',JSON.stringify({count:snapshot.size,proof},null,2));
      },'compatibility');
      await server.doc('employeeAccessPrincipals/'+c.uid).update({manuallyDisabled:true});
      await record('session revocation blocks next server GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'notifications',own)));
    }
    if(label==='operation'){
      // Production RequestsScreen writes the approved source before its notification.
      await server.doc('requests/synthetic-request').set({employeeId:'E-target',status:'Approved'});
      const payload=notificationContract.buildClientNotificationDocument({recipientEmployeeId:'E-target',title:'Request Approved',body:'Your request was approved.',type:'request',requestId:'synthetic-request',status:'Approved',createdAt:dbSdk.Timestamp.now()});
      await record('CURRENT actual Operation client notification writer','ALLOW',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),sdkRecord(payload)),'compatibility');
      await record('Operation notification cannot forge recipient','DENY',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),{...sdkRecord(payload),employeeId:'wrong',userId:'wrong',recipientEmployeeId:'wrong'}));
      await record('Operation notification cannot forge UID binding','DENY',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),{...sdkRecord(payload),recipientAuthUid:'other'}));
      await record('Operation notification cannot forge source status','DENY',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),{...sdkRecord(payload),status:'Rejected'}));
      await record('Operation notification cannot invent source','DENY',()=>dbSdk.addDoc(dbSdk.collection(c.db,'notifications'),{...sdkRecord(payload),entityId:'absent',requestId:'absent',relatedId:'absent',targetId:'absent'}));
      await record('Operation Booking and linked notification atomic batch','ALLOW',async()=>{
        const batch=dbSdk.writeBatch(c.db),bookingId='linked-booking';
        batch.set(dbSdk.doc(c.db,'bookings',bookingId),{employeeId:'E-target',status:'Confirmation Sent'});
        const notification=notificationContract.buildClientNotificationDocument({recipientEmployeeId:'E-target',title:'Vacation Confirmation',body:'Your confirmation is ready.',type:'booking',bookingId,createdAt:dbSdk.Timestamp.now()});
        batch.set(dbSdk.doc(dbSdk.collection(c.db,'notifications')),sdkRecord(notification));
        await batch.commit();
      },'compatibility');
    }
    if(label==='owner'){
      await record('CURRENT Owner coverage-settings direct writer','ALLOW',()=>dbSdk.setDoc(dbSdk.doc(c.db,'settings','coverage'),{idealCCDay:10},{merge:true}),'compatibility');
      await record('CURRENT Owner OneDrive settings save','ALLOW',()=>dbSdk.setDoc(dbSdk.doc(c.db,'settings','oneDriveScheduleSync'),{enabled:true},{merge:true}),'compatibility');
      await record('CURRENT Owner manual roster coverage import','ALLOW',()=>dbSdk.setDoc(dbSdk.doc(c.db,'rosterDailyCoverage','2026-10-15_cc'),{date:'2026-10-15',rosterType:'cc',coverageStaff:[],totalRows:0,summaryHash:'SYNTHETIC',uploadedAt:dbSdk.serverTimestamp()}),'compatibility');
    }
  }
  const anonymousApp=appSdk.initializeApp({projectId,apiKey:'fake'},'anonymous-'+suffix);apps.push(anonymousApp);
  const anonymousDb=dbSdk.getFirestore(anonymousApp),[anonymousHost,anonymousPort]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
  dbSdk.connectFirestoreEmulator(anonymousDb,anonymousHost,Number(anonymousPort));
  await record('anonymous settings GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(anonymousDb,'settings','coverage')));
  await record('anonymous notification GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(anonymousDb,'notifications','own-owner')));
  for(const [label,patch] of [['disabled',{manuallyDisabled:true}],['expired',{accessEndsAt:admin.firestore.Timestamp.fromMillis(Date.now()-1000)}],['unverified',{accessApproved:false}]]){
    const c=await client(label,'employee',patch);await record(label+' coverage GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(c.db,'rosterDailyCoverage','any')));
  }
  const manager=await client('scope-manager','line_manager');
  for(const id of ['inside','outside']){await server.doc('employeeAccessScopes/'+id).set({managerIds:id==='inside'?[manager.employeeId]:[]});await server.doc('bookings/'+id).set({employeeId:id,status:'Confirmation Sent'});}
  await record('manager in-scope Booking GET','ALLOW',()=>dbSdk.getDocFromServer(dbSdk.doc(manager.db,'bookings','inside')));
  await record('manager out-of-scope Booking GET','DENY',()=>dbSdk.getDocFromServer(dbSdk.doc(manager.db,'bookings','outside')));
  for(const id of ['inside','outside']){
    const payload=notificationContract.buildClientNotificationDocument({recipientEmployeeId:id,title:'Vacation Confirmation',body:'Your confirmation is ready.',type:'booking',bookingId:id,createdAt:dbSdk.Timestamp.now()});
    await record('manager '+id+' source-linked Booking notification',id==='inside'?'ALLOW':'DENY',()=>dbSdk.addDoc(dbSdk.collection(manager.db,'notifications'),sdkRecord(payload)));
  }
  const finalRulesSha256=crypto.createHash('sha256').update(fs.readFileSync(testedRulesFile)).digest('hex').toUpperCase();
  assert.equal(finalRulesSha256,testedRulesSha256,'Rules changed during security tests; result must not certify different bytes');
  const result={policyVersion:'uid-bridge-seven-day-v2',legacyExpectedAllowBaselineCases:10,supportedDistributedBinariesVerified:false,testedRulesSha256,security:results.filter(x=>x.kind==='security'),compatibility:results.filter(x=>x.kind==='compatibility'),decision:results.every(x=>x.pass)?'TARGETED_CASES_ONLY_PASS':'HOLD',productionApproved:false};
  if(process.env.DUTYSYNC_SECURITY_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_SECURITY_EVIDENCE,JSON.stringify(result,null,2));
  console.log(JSON.stringify({securityPass:result.security.filter(x=>x.pass).length,securityTotal:result.security.length,compatibilityPass:result.compatibility.filter(x=>x.pass).length,compatibilityTotal:result.compatibility.length,decision:result.decision}));
  if(results.some(x=>!x.pass))process.exitCode=3;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all(apps.map(appSdk.deleteApp));await adminApp.delete();});
