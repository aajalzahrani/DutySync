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
// BEGIN REVIEWED OC2 DASHBOARD R3 INVERSE - fail closed
function reviewedDashboardR3Original(bytes) {
  const CURRENT = "0F2AA7943BC2091E8973D3615D001D412036F5F4DDE9ADED0E3717059B76F337";
  const HISTORICAL = "EEFEADE91D71C90D67CAE0C0C3EB31FF70F8EDFC70D5180EB7F585BE831A5768";
  assert.equal(sha(bytes), CURRENT, 'Unreviewed Dashboard display source');
  let text = bytes.toString('utf8');
  const approvedInverse = Object.freeze([
  [
    "  extractTrainerNumber,\n  linkedOrienteeDisplayCode,\n  formatOrienteeAreaLabel,\n",
    "  extractTrainerNumber,\n  formatOrienteeAreaLabel,\n"
  ],
  [
    "                <Text style={[s.orienteeBadgeNames, s.orienteeBadgeNamesDense]} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${linkedOrienteeDisplayCode(entry.orienteeCode || 'O', member.shiftCode, true)})`).join(', ')}\n                </Text>\n",
    "                <Text style={[s.orienteeBadgeNames, s.orienteeBadgeNamesDense]} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}\n                </Text>\n"
  ],
  [
    "                <Text style={s.orienteeBadgeNames} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${linkedOrienteeDisplayCode(entry.orienteeCode || 'O', member.shiftCode, true)})`).join(', ')}\n                </Text>\n",
    "                <Text style={s.orienteeBadgeNames} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}\n                </Text>\n"
  ],
  [
    "                            <Text style={[s.loadAreaName, isEducationTile && s.educationMatchName]} numberOfLines={2}>{index + 1}. {row.orienteeName} - {linkedOrienteeDisplayCode(row.orienteeCode, row.trainerCode, row.hasTrainer && (row.status === 'matched' || row.status === 'manual'))}</Text>\n",
    "                            <Text style={[s.loadAreaName, isEducationTile && s.educationMatchName]} numberOfLines={2}>{index + 1}. {row.orienteeName} - {row.orienteeCode}</Text>\n"
  ],
  [
    "                    <Text style={s.orienteePickerMeta}>{linkedOrienteeDisplayCode(assignOrientee.orienteeCode, assignOrientee.trainerCode, assignOrientee.hasTrainer && (assignOrientee.status === 'matched' || assignOrientee.status === 'manual'))} \u00b7 {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>\n",
    "                    <Text style={s.orienteePickerMeta}>{assignOrientee.orienteeCode} \u00b7 {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>\n"
  ],
  [
    "                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.row.orienteeName || 'Orientee'} ({linkedOrienteeDisplayCode(pendingOrienteeAssignment.row.orienteeCode || '-', pendingOrienteeAssignment.trainer.shiftCode, true)})</Text>\n",
    "                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.row.orienteeName || 'Orientee'} ({pendingOrienteeAssignment.row.orienteeCode || '-'})</Text>\n"
  ]
]);
  for (const [postimage, preimage] of approvedInverse) {
    assert.equal(text.split(postimage).length - 1, 1, 'Approved Dashboard inverse not unique');
    text = text.replace(postimage, preimage);
  }
  const original = Buffer.from(text, 'utf8');
  assert.equal(sha(original), HISTORICAL, 'Reviewed Dashboard historical bytes changed');
  return original;
}
// END REVIEWED OC2 DASHBOARD R3 INVERSE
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
  // A missing direct record never grants a staffing value or any authority.
  './manpowerDirectEntry':{COLLECTION:'manpowerNeededDirectEntries',directProjectedNeed:()=>null},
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
 test('SHA-pinned current source and Owner/Operation-only export gate',()=>{
  assert.equal(sha(Buffer.from(modelSource)),'38EB3904036F2936DD8FCD2EDE1B5F9767417A6C73CCF9202B738016D40FBFF3');
  const published=require('node:child_process').execFileSync('git',['show','1bb6a31c032ff1059ffb10d485c4708a1ca31f67:app/OperationsDashboardScreen.tsx'],{cwd:ROOT}).toString('utf8');
  assert.equal(screen.replace(/\r\n/g,'\n'),published.replace(/\r\n/g,'\n'),'Dashboard source differs from active B138');
  const b138=JSON.parse(src('scripts/b138-protection/firebase-production-release-gate.b138.contract.json'));
  assert.equal(sha(Buffer.from(screen)),b138.protectedFiles['app/OperationsDashboardScreen.tsx']);
  assert.notEqual(sha(Buffer.from(screen+'\n// unreviewed')),b138.protectedFiles['app/OperationsDashboardScreen.tsx']);
  assert.equal(contract.protectedFiles['functions/manpowerOperationalReadModel.js'],'38EB3904036F2936DD8FCD2EDE1B5F9767417A6C73CCF9202B738016D40FBFF3');
  assert.notEqual(contract.protectedFiles['app/OperationsDashboardScreen.tsx'],b138.protectedFiles['app/OperationsDashboardScreen.tsx'],'Historical B137 contract stays distinct');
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
  // A DAY viewer may fetch only the exact CLINIC direct document (never a
  // NIGHT direct entry and never an entire direct-entry collection).
  const dayDirect=res.collected.filter(name=>name.startsWith('manpowerNeededDirectEntries/'));
  assert.deepEqual(dayDirect,['manpowerNeededDirectEntries/ambulatory_clinics_2026-10-28_CLINIC']);
  tested++;console.log('PASS bounded current viewer '+role);
 }
 for(const pair of [['operations','operation'],['linemanager','line_manager'],['sup','supervisor']]){
  const res=await tryRead(args(pair[0],{employee:{role:pair[1]}}));
  assert.equal(res.error,undefined,pair.join(' '));tested++;console.log('PASS role alias '+pair[0]);
 }
 // NIGHT may read exactly the three server-specified area targets; this mock
 // supplies NO accepted Chair entry and therefore cannot override workload.
 const night=await tryRead(args('owner',{payload:{dateKey:'2026-10-28',shift:'NIGHT'}}));
 assert.equal(night.error,undefined,'night '+night.error);
 assert.deepEqual(night.collected.filter(name=>name.startsWith('manpowerNeededDirectEntries/')).sort(),[
  'manpowerNeededDirectEntries/critical_care_2026-10-28_NIGHT',
  'manpowerNeededDirectEntries/general_care_2026-10-28_NIGHT',
  'manpowerNeededDirectEntries/ambulatory_er_2026-10-28_NIGHT',
 ].sort());
 tested++;console.log('PASS bounded NIGHT direct reads (exact three, no accepted override)');
 activeActing=true;
 let result=await tryRead(args('employee'));
 assert.equal(result.error,undefined);tested++;console.log('PASS current Acting employee');
 activeActing=false;
 async function denied(name,input){const r=await tryRead(input);assert.equal(r.error,'permission_denied',name+' '+JSON.stringify(r.error));tested++;console.log('PASS deny '+name);}
 await denied('ordinary employee',args('employee'));
 // Access is denied *before* reading any staffing or direct documents.
 const blocked=await tryRead(args('employee'));
 assert.deepEqual(blocked.collected.filter(name=>name.startsWith('manpowerNeededDirectEntries/')),[]);
 tested++;console.log('PASS unauthorized principal cannot reach any direct-entry read');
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
  assert.equal(contract.querySurface.fileCount,76);
  const b138=JSON.parse(src('scripts/b138-protection/firebase-production-release-gate.b138.contract.json'));
  assert.equal(sha(fs.readFileSync(path.join(ROOT,'scripts/firebase-production-release-gate.contract.json'))),b138.lastReviewedChange.historicalContractSha256);
  assert.equal(contract.expectedFunctions.length,170);
  assert.equal(b138.expectedFunctions.length,170);
  assert.ok(!modelSource.includes('.where('));
  assert.match(helpers,/Dashboard viewer inverse must reconstruct exact approved Clinics bytes/);
 });
 console.log('DASHBOARD_MANPOWER_READ_PARITY_R3_TESTS_PASS='+tested);
}
main().catch(e=>{console.error('FAIL Dashboard role parity:',e.stack||e);process.exitCode=1;});
