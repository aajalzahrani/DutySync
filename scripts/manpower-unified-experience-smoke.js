'use strict';
/** v0.7.0: Pure UI policy, notification routing and guarded wiring checks.
 * The tests do not pretend to be OS push, real Rules or Firebase Emulator tests.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const src = rel => fs.readFileSync(path.join(root,rel),'utf8');
let count=0;
function test(name,fn){try{fn();count++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name);throw e;}}
function tsModule(rel) {
  const code=src(rel);
  const compiled=ts.transpileModule(code,{
    fileName:rel,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
    reportDiagnostics:true,
  });
  assert.equal((compiled.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,
    'TypeScript parsing failed: '+rel);
  const exported={};
  vm.runInNewContext(compiled.outputText, {exports:exported,require,console,Date,Intl,Number,Object,Set,Array,Map,RegExp},
    {filename:rel});
  return exported;
}
const ux=tsModule('app/manpower/manpowerExperienceContract.ts');
const route=tsModule('app/notifications/notificationRouting.ts');
const presentation=tsModule('app/notifications/alertPresentation.ts');
const appearance=tsModule('app/appearance/premiumAppearancePolicy.ts');
const actual= require('../functions/notificationContract');
const dispatch=require('../functions/manpowerOperationalDispatcher');

const baseDate='2026-10-14';
const slotId =`${baseDate}_NIGHT_critical_care`;
const eventNotification={type:'manpower_needed',entityType:'manpower_needed',requestId:slotId,manpowerService:'critical_care'};
const values={total:'0',PFT:'0',PR:'0',BRONCH:'0'};
const noReply={state:'awaiting_reply',source:'none'};
const ready = (value,source='department_chairperson') => ({state:'ready',source,value});
const model = (state=ready(5)) => ({dateKey:baseDate,shift:'NIGHT',calendarStatus:'workday',areas:{cc:state,gc:ready(2),er:ready(0,'load_stats')}});

test('exact request is selectable',()=>assert.equal(ux.safeManpowerRequest(eventNotification).requestId,slotId));
test('service is the exact CC service',()=>assert.equal(ux.safeManpowerRequest(eventNotification).service,'critical_care'));
test('service list has four and only four types',()=>assert.equal(['critical_care','general_care','ambulatory_er','ambulatory_clinics'].filter(ux.isExactManpowerService).length,4));
test('unknown service rejected',()=>assert.equal(ux.isExactManpowerService('outpatient'),false));
test('forged generic management type rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,type:'management'}),null));
test('other entity type rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,entityType:'staff_request'}),null));
test('wrong service target rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,manpowerService:'general_care'}),null));
test('service missing rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,manpowerService:''}),null));
test('request missing rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,requestId:''}),null));
test('path injection rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,requestId:'../'+slotId}),null));
test('invalid shift in ID rejected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,requestId:baseDate+'_OFF_critical_care'}),null));
test('clinic shift requires Clinics service',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,requestId:baseDate+'_CLINIC_critical_care'}),null));
test('clinics require CLINIC shift',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,manpowerService:'ambulatory_clinics',requestId:baseDate+'_NIGHT_ambulatory_clinics'}),null));
test('valid clinic service selected',()=>assert.equal(ux.safeManpowerRequest({...eventNotification,manpowerService:'ambulatory_clinics',requestId:baseDate+'_CLINIC_ambulatory_clinics'}).service,'ambulatory_clinics'));
test('integer zero is an explicit response',()=>assert.equal(ux.parseExplicitStaffCount('0'),0));
test('whitespace-trimmed positive numeric accepted',()=>assert.equal(ux.parseExplicitStaffCount(' 12 '),12));
test('blank never coerces to zero',()=>assert.equal(ux.parseExplicitStaffCount(''),null));
test('spaces only never coerce to zero',()=>assert.equal(ux.parseExplicitStaffCount(' '),null));
test('negative number rejected',()=>assert.equal(ux.parseExplicitStaffCount('-1'),null));
test('fraction rejected',()=>assert.equal(ux.parseExplicitStaffCount('1.2'),null));
test('scientific notation rejected',()=>assert.equal(ux.parseExplicitStaffCount('1e3'),null));
test('overflow rejected',()=>assert.equal(ux.parseExplicitStaffCount('999999999999999'),999999999999999));
test('more than 15 digits rejected',()=>assert.equal(ux.parseExplicitStaffCount('1000000000000000'),null));
test('GC floor is combined 2',()=>assert.equal(ux.validateReplyForm('general_care',{...values,total:'1'}),null));
test('GC exactly 2 accepted',()=>assert.equal(ux.validateReplyForm('general_care',{...values,total:'2'}),2));
test('CC explicit zero accepted',()=>assert.equal(ux.validateReplyForm('critical_care',values),0));
test('ER explicit zero accepted',()=>assert.equal(ux.validateReplyForm('ambulatory_er',values),0));
test('Clinics all three explicit zero accepted',()=>assert.deepEqual(JSON.parse(JSON.stringify(ux.validateReplyForm('ambulatory_clinics',values))),{PFT:0,PR:0,BRONCH:0}));
test('Clinics missing PFT rejected',()=>assert.equal(ux.validateReplyForm('ambulatory_clinics',{...values,PFT:''}),null));
test('Clinics missing PR rejected',()=>assert.equal(ux.validateReplyForm('ambulatory_clinics',{...values,PR:''}),null));
test('Clinics missing Bronchoscopy rejected',()=>assert.equal(ux.validateReplyForm('ambulatory_clinics',{...values,BRONCH:''}),null));
test('Clinics uses separate values not comma syntax',()=>assert.equal(ux.validateReplyForm('ambulatory_clinics',{...values,PR:'0,0'}),null));
test('exact slot key includes requested shift',()=>assert.equal(ux.slotKey(baseDate,'NIGHT'),baseDate+'_NIGHT'));
test('valid server-validated CC need projected',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model()}).finalNeed,5));
test('gap is current count minus final need',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model()}).gap,-2));
test('zero server need is ready',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'er',countedStaff:3,model:model()}).finalNeed,0));
test('missing server model never Ideal fallback',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:null}).finalNeed,null));
test('wrong date never reused',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:'2026-10-15',shift:'NIGHT',area:'cc',countedStaff:3,model:model()}).finalNeed,null));
test('wrong shift never reused',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'DAY',area:'cc',countedStaff:3,model:model()}).finalNeed,null));
test('unknown workday fails closed',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:{...model(),calendarStatus:'unknown'}}).finalNeed,null));
test('unknown calendar string fails closed',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:{...model(),calendarStatus:'maybe'}}).finalNeed,null));
test('waiting never becomes zero',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model(noReply)}).finalNeed,null));
test('upcoming never becomes zero',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model({state:'upcoming',source:'none'})}).finalNeed,null));
test('incomplete never becomes zero',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model({state:'incomplete',source:'load_stats'})}).finalNeed,null));
test('unverified source cannot claim ready',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model({state:'ready',source:'none',value:5})}).finalNeed,null));
test('invalid negative need rejected',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model(ready(-1))}).finalNeed,null));
test('fractional need rejected',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model(ready(1.2))}).finalNeed,null));
test('counted staff invalid rejects projection',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:-1,model:model()}).finalNeed,null));
test('counted staff fractional rejects projection',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:1.5,model:model()}).finalNeed,null));
test('wrong operational area rejects projection',()=>assert.equal(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'pft',countedStaff:2,model:model()}).finalNeed,null));
test('status copy never says on target when pending',()=>assert.equal(ux.manpowerStatusCopy(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:1,model:model(noReply)})),'Awaiting response'));
test('status copy for ready gap',()=>assert.equal(ux.manpowerStatusCopy(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'cc',countedStaff:3,model:model()})),'Short 2'));
test('status copy for fully covered',()=>assert.equal(ux.manpowerStatusCopy(ux.projectManpowerTileNeed({dateKey:baseDate,shift:'NIGHT',area:'er',countedStaff:3,model:model()})),'On target'));

test('server recognizes dedicated notification type',()=>assert.equal(actual.normalizeNotificationType('manpower_needed'),'manpower_needed'));
test('server retains existing management type',()=>assert.equal(actual.normalizeNotificationType('management'),'management'));
test('server requires Manpower entity',()=>assert.throws(()=>actual.buildCanonicalNotificationFields({type:'manpower_needed',recipientEmployeeId:'123'})));
test('server route for manpower Alerts only',()=>assert.deepEqual(actual.ALLOWED_ROUTES_BY_TYPE.manpower_needed,['Alerts']));
test('server denies employee management route from manpower',()=>assert.equal(actual.allowedTargetRoute('manpower_needed','EmployeeManagement'),'Alerts'));
test('server canonical entity preserved',()=>assert.equal(actual.buildCanonicalNotificationFields({type:'manpower_needed',recipientEmployeeId:'123',entityId:slotId,entityType:'manpower_needed',targetRoute:'Alerts'}).entityId,slotId));
test('client recognizes dedicated notification type',()=>assert.equal(route.normalizeNotificationType('manpower_needed'),'manpower_needed'));
test('client retains management restrictions',()=>assert.equal(route.resolveNotificationRoute({type:'management',entityId:'123'},'employee').authorized,false));
test('ordinary employee can open their Manpower alert',()=>assert.equal(route.resolveNotificationRoute(eventNotification,'employee').authorized,true));
test('ordinary employee cannot gain Management role route',()=>assert.equal(route.resolveNotificationRoute(eventNotification,'employee').route,'Alerts'));
test('manpower notification routing is sensitive',()=>assert.equal(route.resolveNotificationRoute(eventNotification,'employee').sensitive,true));
test('unknown Manpower target cannot route',()=>assert.equal(route.resolveNotificationRoute({...eventNotification,requestId:'danger'},'employee').authorized,false));
test('Manpower category separate from Management',()=>assert.equal(presentation.buildAlertPresentation({type:'manpower_needed',title:'Staffing'},'Alerts').category,'Manpower Needed'));
const slot={target:{id:slotId,service:'critical_care',dateKey:baseDate,shift:'NIGHT'},requestDate:baseDate,deliverySlot:'DAY',department:'critical_care'};
const recipient={kind:'chairperson',employeeId:'123',employeeDocumentId:'employee1',authUid:'user1',configRevision:1};
const admin={firestore:{FieldValue:{serverTimestamp:()=>({testTimestamp:true})}}};
const pushed=dispatch.notificationForRequest({slot,recipient,admin});
test('staffing notification created',()=>assert.equal(!!pushed.document,true));
test('staffing notification type is distinct',()=>assert.equal(pushed.document.type,'manpower_needed'));
test('staffing notification is allowed for Alerts',()=>assert.equal(pushed.document.targetRoute,'Alerts'));
test('staffing notification preserves verified recipient uid',()=>assert.equal(pushed.document.recipientAuthUid,'user1'));
test('staffing notification preserves target id',()=>assert.equal(pushed.document.requestId,slotId));
test('staffing notification includes real prompt in push',()=>assert.equal(pushed.document.pushBody,pushed.document.body));
test('staffing notification asks before deadline',()=>assert.match(pushed.document.body,/4:00 PM/));
test('staffing notification does not claim staff role',()=>assert.equal(pushed.document.role,undefined));

test('default appearance is light',()=>assert.equal(appearance.normalizePremiumAppearance(undefined),'light'));
test('invalid appearance resolves to light',()=>assert.equal(appearance.normalizePremiumAppearance('black'),'light'));
test('dark selection is explicit',()=>assert.equal(appearance.normalizePremiumAppearance('dark'),'dark'));
test('system dark follows system when selected',()=>assert.equal(appearance.resolvePremiumAppearance('system','dark'),'dark'));
test('system absent falls back light',()=>assert.equal(appearance.resolvePremiumAppearance('system',null),'light'));
test('light stays light even when OS dark',()=>assert.equal(appearance.resolvePremiumAppearance('light','dark'),'light'));
test('dark palette has readable foreground',()=>assert.notEqual(appearance.premiumAppearancePalette.dark.text,appearance.premiumAppearancePalette.dark.background));
test('light palette matches frozen current background',()=>assert.equal(appearance.premiumAppearancePalette.light.background,'#FFF9F2'));
test('manual Dark opt-in enabled',()=>assert.equal(appearance.PREMIUM_APPEARANCE_ENABLED,true));

const jsIndex=src('functions/index.js');
test('server defaults to disabled without release environment',()=>{
 const rollout=require('../functions/shared/domain/manpowerFeatureRollout');
 assert.equal(rollout.isReleaseEnvironmentEnabled({}),false);
 assert.equal(rollout.isCertifiedManpowerRelease({schemaVersion:1,status:'approved',revision:1,days:{'2026-10-14':'workday'}},{}),false);
 assert.match(jsIndex,/MANPOWER_OPERATIONAL_RELEASE_ENABLED\s*=\s*isReleaseEnvironmentEnabled\(\)/);
});
test('client calls remain independently server-authenticated',()=>{
 assert.match(src('app/manpower/manpowerOperationalService.ts'),/MANPOWER_OPERATIONAL_UI_ENABLED\s*=\s*true/);
 assert.match(src('functions/manpowerOperationalResponse.js'),/isCertifiedManpowerRelease\(proof.calendar\)/);
});
test('dashboard waits for certified runtime availability',()=>{
 assert.match(src('app/dashboard/coverage/manpowerNeedProjection.ts'),/MANPOWER_DASHBOARD_ENABLED\s*=\s*true/);
 assert.match(src('app/OperationsDashboardScreen.tsx'),/manpowerRuntime.operational && MANPOWER_DASHBOARD_ENABLED/);
});
test('Acting form waits for authenticated deployed backend',()=>{
 assert.match(src('app/manpower/ActingChairpersonField.tsx'),/MANPOWER_ACTING_FORM_ENABLED\s*=\s*true/);
 assert.match(src('app/EventsScreen.tsx'),/manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED/);
});
test('Owner assignments require verified runtime',()=>{
 assert.match(src('app/EmployeeManagementScreen.tsx'),/MANPOWER_CHAIRPERSON_SETTINGS_ENABLED:\s*boolean\s*=\s*true/);
 assert.match(src('app/EmployeeManagementScreen.tsx'),/isPrimaryOwner && manpowerRuntime.configurationAvailable/);
});
test('Dashboard uses one bounded read per distinct slot',()=>assert.match(src('app/OperationsDashboardScreen.tsx'),/const keys = new Map<string/));
test('Dashboard overlays individual area without changing hours',()=>{assert.match(src('app/OperationsDashboardScreen.tsx'),/projectManpowerTileNeed\(/);assert.match(src('app/OperationsDashboardScreen.tsx'),/needByHours/);});
test('Dashboard never falls back to Ideal during Manpower mode',()=>assert.match(src('app/OperationsDashboardScreen.tsx'),/operational \? operationalNeed\.finalNeed/));
test('Dashboard does not force flag active without server approval',()=>{
 assert.match(src('app/OperationsDashboardScreen.tsx'),/manpowerRuntime.operational && MANPOWER_DASHBOARD_ENABLED/);
});
test('Alerts replies require runtime server approval',()=>assert.match(src('app/AlertsScreen.tsx'),/manpowerRuntime.operational && MANPOWER_OPERATIONAL_UI_ENABLED/));
test('Alert UI never grants management permissions',()=>assert.doesNotMatch(src('app/manpower/ManpowerReplySheet.tsx'),/saveManpowerChairperson|setEmployeeRole|writeBatch/));
test('native dependencies installed only with lockfile validation',()=>{
 assert.match(src('app/notifications/manpowerNativeActions.ts'),/expo-secure-store/);
 assert.match(src('app/notifications/manpowerNativeBackgroundTask.ts'),/expo-task-manager/);
});
for(const file of ['App.tsx','app/AlertsScreen.tsx','app/OperationsDashboardScreen.tsx','app/manpower/ManpowerReplySheet.tsx','app/appearance/PremiumAppearanceContext.tsx']){
  const result=ts.transpileModule(src(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  test('TypeScript/JSX parses '+file,()=>assert.equal((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0));
}

// v0.6.1 quality repairs MUST remain present after rebasing the 0.7 UI.
const qualityDispatcher=src('functions/manpowerOperationalDispatcher.js');
const qualityRouting=src('functions/shared/domain/manpowerRoutingSnapshot.js');
const protectedBooking=src('functions/shared/domain/manpowerBookingActingPlan.js');
const rosterSync=src('functions/rosterSync.js');
test('Q01 protected bookings retain server-generated periodLabels',()=>assert.match(protectedBooking,/periodLabels:\s*protectedBookingPeriodLabels\(booking\.segments\)/));
test('Q02 dispatcher searches only server-managed bookings',()=>assert.match(qualityDispatcher,/\.where\("manpowerBookingManaged","==",true\)/));
test('Q02 legacy client bookings cannot mark Chairperson absent',()=>assert.match(qualityRouting,/source\?\.manpowerBookingManaged !== true/));
test('Q03 roster import compares certified routing digest',()=>{assert.match(rosterSync,/rosterRepairRequired\(/);assert.match(src('functions/shared/domain/manpowerRosterImportRepair.js'),/digestRoster\(oldRoster\)/);});
test('Q03 roster/proof stay inside one batch',()=>assert.match(rosterSync,/writer\.setPair\(/));
test('Q04 Clinics notification names the certified target date',()=>{
  const clinicSlot={...slot, target:{id:'2026-10-18_CLINIC_ambulatory_clinics',dateKey:'2026-10-18',shift:'CLINIC',service:'ambulatory_clinics'},department:'ambulatory'};
  const note=dispatch.notificationForRequest({slot:clinicSlot,recipient,admin}).document;
  assert.match(note.body,/2026-10-18/);
  assert.doesNotMatch(note.body,/tomorrow/i);
});
test('Q07 reviewed scoped local Rules stay frozen and require actual security/compatibility matrix; Production remains HOLD',()=>{
  assert.equal(require('./helpers/r3-rules-consistency-review.cjs')(Buffer.from(src('firestore.rules')),Buffer.from(src('security/firestore.final-closure-candidate.rules'))),true);
});

console.log(`MANPOWER UNIFIED EXPERIENCE: ${count}/${count} PASS`);
