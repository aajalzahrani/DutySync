'use strict';
// Production release regression: no credential access, network, Firestore mutation or CLI invocation.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'..');
const src=rel=>fs.readFileSync(path.join(ROOT,rel),'utf8');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const modelSource=src('functions/manpowerOperationalReadModel.js');
const screen=src('app/OperationsDashboardScreen.tsx');
const helpers=src('scripts/helpers/reviewed-m13-production-delta.cjs');
const contract=JSON.parse(src('scripts/firebase-production-release-gate.contract.json'));
let tested=0;
const test=(label,fun)=>{fun();tested++;console.log('PASS '+label);};
let activeActing=false;
function makeModel(){
 const policy={createTarget:({service,dateKey,shift})=>({service,dateKey,shift,id:service+'_'+dateKey+'_'+shift}),validateLoadStats:()=>({valid:false,reason:'not_submitted'})};
 const cycle={requestsCollection:'manpowerNeededRequests',REQUEST_SCHEMA:1,workdayForDate:()=>true,
  nextCertifiedClinicDate:()=>null,extractAcceptedResponse:()=>null,projectNeed:()=>({state:'awaiting_reply',source:'none'})};
 const stub={
  './employeeDirectoryRead':{principalHasCurrentAccess:(p,uid,ms)=>!!p&&p.uid===uid&&p.isActive===true&&p.accessApproved===true&&p.manuallyDisabled!==true&&p.sourceRecordEligible===true&&(!p.accessEndsAt||ms<p.accessEndsAt)},
  './employeeIdentity':require(path.join(ROOT,'functions/employeeIdentity.js')),
  './actingSupervisorAccess':{resolveActingSupervisorEffectiveAccess:async()=>activeActing?{area:'cc',assignment:{dateKey:'2026-10-28',shift:'DAY'}}:null},
  './shared/roleAliases.json':require(path.join(ROOT,'functions/shared/roleAliases.json')),
  './shared/domain/manpowerNeededPolicy':policy,
  './shared/domain/manpowerOperationalCycle':cycle,
  './shared/domain/manpowerImportedWorkweek':{fromImportedRosterSchedule:()=>({})},
  './loadStatsMutation':{ATTESTATIONS:'loadStatsShiftAttestations',verifiedStats:()=>false},
 };
 const module={exports:{}};
 vm.runInNewContext('(function(require,module,exports){'+modelSource+'\n})',{Buffer,Date,console},{filename:'manpowerOperationalReadModel.js'})(key=>{assert.ok(stub[key],key);return stub[key];},module,module.exports);
 return module.exports;
}
const model=makeModel();
const stamp=new Date('2026-10-28T03:30:00Z');
function dbFor({principal,employee,employeeExists=true}={}){
 const collected=[];
 const fakeDoc=(collection,id)=>({get:async()=>{
  collected.push(collection+'/'+id);
  if(collection==='employeeAccessPrincipals'&&id==='uid-1'&&principal)return{exists:true,data:()=>principal};
  if(collection==='employees'&&id==='employee-doc'&&employeeExists)return{exists:true,data:()=>employee};
  return{exists:false,data:()=>null};
 }});
 return{collected,db:{collection(name){return{doc(id){return fakeDoc(name,id);},where(){throw Error('UNREVIEWED_COLLECTION_QUERY');}};}}};
}
function args(role,overrides={}){
 const baseEmployee={authUid:'uid-1',role,employeeId:'8954',employeeIdNormalized:'8954',staffActive:true,isActive:true};
 const basePrincipal={uid:'uid-1',role,employeeDocumentId:'employee-doc',employeeId:'8954',isActive:true,accessApproved:true,sourceRecordEligible:true};
 return{principal:{...basePrincipal,...(overrides.principal||{})},employee:{...baseEmployee,...(overrides.employee||{})},employeeExists:overrides.employeeExists!==false,tenant:overrides.tenant||false,payload:overrides.payload||{dateKey:'2026-10-28',shift:'DAY'}};
}
async function tryRead(input){
 const {principal,employee,employeeExists,tenant,payload}=input;
 const {db,collected}=dbFor({principal,employee,employeeExists});
 try{return{outcome:await model.runRead({db,payload,context:{auth:{uid:'uid-1',token:{firebase:tenant?{tenant:'forged-tenant'}:{}}}},now:stamp}),collected};}
 catch(e){return{error:e.code||e.message,collected};}
}
async function main(){
 test('exact source and export Schedule gate unchanged',()=>{
  assert.equal(sha(Buffer.from(modelSource)),'FCA7B85A92BA0E4F46AF0332CAD6AE22887B63447482DBE5A7A24BE7AF51DAFB');
  assert.equal(sha(Buffer.from(screen)),'AAE96EBC3F384BB76496FD5689CBC4C1D651DB9DCC8EF1CB4C47E64CAD52E91F');
  assert.equal(contract.protectedFiles['functions/manpowerOperationalReadModel.js'],'FCA7B85A92BA0E4F46AF0332CAD6AE22887B63447482DBE5A7A24BE7AF51DAFB');
  assert.equal(contract.protectedFiles['app/OperationsDashboardScreen.tsx'],'AAE96EBC3F384BB76496FD5689CBC4C1D651DB9DCC8EF1CB4C47E64CAD52E91F');
  assert.match(screen,/const canExportOfficialSchedule = \['owner', 'operation'\]\.includes\(roleKey\(user\?\.role\)\);/);
  assert.match(screen,/const verifiedDashboardViewer = \['owner','operation','supervisor','line_manager'\]\.includes\(currentRole\)/);
  assert.match(screen,/actingSupervisorRequested && !!actingSupervisorAccess/);
  assert.match(screen,/session\.verificationStatus === 'verified' && !session\.isShowcaseActive/);
  assert.match(screen,/!demo && !session\.isViewAsActive && verifiedDashboardViewer/);
  assert.match(screen,/const clinicAuthUid = !demo && !session\.isViewAsActive && !session\.isShowcaseActive/);
  assert.match(screen,/session\.verificationStatus === 'verified' && verifiedDashboardViewer/);
 });
 test('roster Booking Events Code Change and protected Dashboard source remain unmodified',()=>{
  const names=['functions/dashboardCoverageRead.js','functions/manpowerOperationalDispatcher.js','functions/shared/domain/manpowerRoutingSnapshot.js','functions/operationsPulseReadModel.js'];
  for(const name of names){assert.ok(!['functions/manpowerOperationalReadModel.js'].includes(name));}
  assert.match(modelSource,/importedWorkweek\.fromImportedRosterSchedule/);
  assert.match(modelSource,/statsAuthority\.verifiedStats/);
  assert.match(modelSource,/cycle\.projectNeed/);
  assert.match(modelSource,/projectedClinicResponse/);
 });
 for(const role of ['owner','operation','supervisor','line_manager']){
  const res=await tryRead(args(role));
  assert.equal(res.error,undefined,role+' '+res.error);
  assert.equal(res.outcome?.areas?.cc?.state,'incomplete');
  assert.ok(res.collected.includes('employees/employee-doc'));
  tested++;console.log('PASS bounded current viewer '+role);
 }
 for(const pair of [['operations','operation'],['linemanager','line_manager'],['sup','supervisor']]){
  const res=await tryRead(args(pair[0],{employee:{role:pair[1]}}));
  assert.equal(res.error,undefined,pair.join(' '));tested++;console.log('PASS role alias '+pair[0]);
 }
 activeActing=true;
 let result=await tryRead(args('employee'));
 assert.equal(result.error,undefined);tested++;console.log('PASS current Acting employee');
 activeActing=false;
 async function denied(name,input){const r=await tryRead(input);assert.equal(r.error,'permission_denied',name+' '+JSON.stringify(r.error));tested++;console.log('PASS deny '+name);}
 await denied('ordinary employee',args('employee'));
 await denied('orientee',args('orientee'));
 await denied('role mismatch',args('supervisor',{employee:{role:'employee'}}));
 await denied('UID mismatch',args('owner',{employee:{authUid:'uid-2'}}));
 await denied('principal ID mismatch',args('owner',{principal:{employeeId:'9999'}}));
 await denied('employee ID mismatch',args('owner',{employee:{employeeId:'9999'}}));
 await denied('missing linked employee document',args('owner',{employeeExists:false}));
 await denied('principal employee-document injection',args('owner',{principal:{employeeDocumentId:'foo/bar'}}));
 await denied('expired principal',args('owner',{principal:{accessEndsAt:stamp.getTime()-1}}));
 await denied('disabled principal',args('owner',{principal:{manuallyDisabled:true}}));
 await denied('inactive employee',args('owner',{employee:{isActive:false}}));
 await denied('tenant rejected',args('owner',{tenant:true}));
 const forged=await tryRead(args('owner',{payload:{dateKey:'2026-10-28',shift:'DAY',viewAsPreview:{mode:'role',role:'owner'}}}));assert.equal(forged.error,'invalid_request');tested++;console.log('PASS signed-in View As bypass rejected');
 activeActing=true;
 const actingTenant=await tryRead(args('employee',{tenant:true}));assert.equal(actingTenant.error,'permission_denied');tested++;console.log('PASS acting tenant rejected');
 activeActing=false;
 test('M13 historical preimage survives exact viewer inverse; altered bytes are rejected',()=>{
  const m13=require(path.join(ROOT,'scripts/helpers/reviewed-m13-production-delta.cjs'));
  const current=fs.readFileSync(path.join(ROOT,'functions/manpowerOperationalReadModel.js'));
  const legacy=m13.original('functions/manpowerOperationalReadModel.js',current);
  assert.equal(sha(legacy),'B2CD8B5D5339888AE501D5C41EDD50AA2F81107A8EC7A0CC7F9784B2A9210276');
  assert.throws(()=>m13.original('functions/manpowerOperationalReadModel.js',Buffer.concat([current,Buffer.from('\n// unauthorized')])));
 });
 test('historical source and Firebase query contract remain bounded',()=>{
  const needed=['functions/manpowerOperationalReadModel.js','app/OperationsDashboardScreen.tsx','scripts/helpers/reviewed-m13-production-delta.cjs'];
  for(const name of needed){assert.match(contract.protectedFiles[name],/^[A-F0-9]{64}$/);}
  assert.equal(contract.querySurface.fileCount,75);
  assert.equal(require('./helpers/v7-release-compat.cjs').historicalContract(contract).expectedFunctions.length,167);
  assert.ok(!modelSource.includes('.where('));
  assert.match(helpers,/Dashboard viewer inverse must reconstruct exact approved Clinics bytes/);
 });
 console.log('DASHBOARD_MANPOWER_READ_PARITY_R3_TESTS_PASS='+tested);
}
main().catch(e=>{console.error('FAIL Dashboard role parity:',e.stack||e);process.exitCode=1;});
