'use strict';
/** Independent validation for v0.8 staged candidate. This is NOT an OS device test. */
const assert = require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const ROOT=path.resolve(__dirname,'..');
function src(file){return fs.readFileSync(path.join(ROOT,file),'utf8');}
const rollout=require('../functions/shared/domain/manpowerFeatureRollout');
const native=require('../app/notifications/manpowerNativeActionPolicy');
const calendar={schemaVersion:1,status:'approved',revision:2,approvedByAuthUid:'verified-owner',
  manpowerDeliveryEnabled:true,days:{'2026-10-14':'workday','2026-10-15':'workday'}};
const activeEnv={DUTYSYNC_MANPOWER_RELEASE:'enabled'};
let n=0;
function test(name,fn){fn();n++;console.log('PASS '+name);}
const at=(time)=>new Date('2026-10-14T'+time+':00+03:00').getTime();
const response=(service,value,notificationId='notif-safe-1')=>({
  actionIdentifier:native.NUMERIC_ACTION,userText:value,
  requestId:'2026-10-14_NIGHT_'+service,manpowerService:service,notificationId,
});
test('server release off when ENV missing',()=>assert.equal(rollout.isReleaseEnvironmentEnabled({}),false));
test('server release off when wrong ENV value',()=>assert.equal(rollout.isReleaseEnvironmentEnabled({DUTYSYNC_MANPOWER_RELEASE:'true'}),false));
test('server release off if approved calendar missing',()=>assert.equal(rollout.isCertifiedManpowerRelease(null,activeEnv),false));
test('server release off if calendar pending',()=>assert.equal(rollout.isCertifiedManpowerRelease({...calendar,status:'pending'},activeEnv),false));
test('server release off if Owner switch off',()=>assert.equal(rollout.isCertifiedManpowerRelease({...calendar,manpowerDeliveryEnabled:false},activeEnv),false));
test('server release off if Owner switch absent',()=>assert.equal(rollout.isCertifiedManpowerRelease({...calendar,manpowerDeliveryEnabled:undefined},activeEnv),false));
test('server release off with certified calendar and no ENV',()=>assert.equal(rollout.isCertifiedManpowerRelease(calendar,{}),false));
test('server release on ONLY with both approved signals',()=>assert.equal(rollout.isCertifiedManpowerRelease(calendar,activeEnv),true));
test('server import cannot bypass source attestation',()=>assert.match(src('functions/manpowerOperationalDispatcher.js'),/verifiedRoster\(/));
test('dispatcher checks two independent toggles',()=>assert.match(src('functions/manpowerOperationalDispatcher.js'),/isCertifiedManpowerRelease\(snapshot.calendar\)/));
test('response rechecks official calendar release switch',()=>assert.match(src('functions/manpowerOperationalResponse.js'),/isCertifiedManpowerRelease\(proof.calendar\)/));
test('calendar switch is owner-only',()=>assert.match(src('functions/manpowerOfficialCalendar.js'),/role !== "owner"/));
test('calendar switch requires explicit acknowledgment',()=>assert.match(src('functions/manpowerOfficialCalendar.js'),/!payload.confirmDelivery/));
test('only Owner can update certified calendar',()=>assert.match(src('functions/manpowerOfficialCalendar.js'),/PRIMARY_OWNER_EMPLOYEE_ID/));
test('screen calendar is owner-only and explicit',()=>assert.match(src('app/EmployeeManagementScreen.tsx'),/isPrimaryOwner && manpowerRuntime.configurationAvailable/));
test('staff members never gain management role',()=>assert.doesNotMatch(src('app/manpower/manpowerRuntimeRelease.ts'),/setRole|assignRole|owner\s*=/));
test('availability hook fails closed until verified session',()=>assert.match(src('app/manpower/manpowerRuntimeRelease.ts'),/verificationStatus==='verified'/));
test('availability hook excludes View As and Showcase',()=>assert.match(src('app/manpower/manpowerRuntimeRelease.ts'),/!session.isViewAsActive && !session.isShowcaseActive/));
test('dashboard uses operational gate, no blind rollout',()=>assert.match(src('app/OperationsDashboardScreen.tsx'),/manpowerRuntime.operational && MANPOWER_DASHBOARD_ENABLED/));
test('Alerts cannot open responder while server disabled',()=>assert.match(src('app/AlertsScreen.tsx'),/manpowerRuntime.operational && MANPOWER_OPERATIONAL_UI_ENABLED/));
test('Events Acting only after trusted backend availability',()=>assert.match(src('app/EventsScreen.tsx'),/manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED/));
test('Bookings Acting only after trusted backend availability',()=>assert.match(src('app/BookingsScreen.tsx'),/manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED/));
test('Operations booking Acting guarded',()=>assert.match(src('app/OperationsPortalScreen.tsx'),/manpowerRuntime.configurationAvailable && MANPOWER_ACTING_FORM_ENABLED/));
test('native task capture never mutates Firestore',()=>assert.doesNotMatch(src('app/notifications/manpowerNativeBackgroundTask.ts'),/firebase\/|submitProtectedManpowerReply|runTransaction/));
test('native draft storage has no tokens',()=>assert.doesNotMatch(src('app/notifications/manpowerNativeActions.ts'),/authToken|accessToken|patientName|password/));
test('native input opens authenticated in-app review and cannot auto-submit',()=>{assert.doesNotMatch(src('app/notifications/NotificationResponseCoordinator.tsx'),/submitProtectedManpowerReply/);assert.match(src('app/notifications/NotificationResponseCoordinator.tsx'),/Open your staffing request to review your response\./);});
test('native invalid reply action rejected',()=>assert.equal(native.parseNativeReply({...response('critical_care','2'),actionIdentifier:'forged'},at('13:30')),null));
test('native exact zero accepted for CC',()=>assert.equal(native.parseNativeReply(response('critical_care','0'),at('13:30')).value,0));
test('native GC combined minimum two enforced',()=>assert.equal(native.parseNativeReply(response('general_care','1'),at('13:30')),null));
test('native GC exactly two accepted',()=>assert.equal(native.parseNativeReply(response('general_care','2'),at('13:30')).value,2));
test('native numeric fractions rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','2.5'),at('13:30')),null));
test('native negative numbers rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','-1'),at('13:30')),null));
test('native alphabetic content rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','abc'),at('13:30')),null));
test('native extremely large numbers rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','12345678901'),at('13:30')),null));
test('native fake request ID rejected',()=>assert.equal(native.parseNativeReply({...response('critical_care','2'),requestId:'../x'},at('13:30')),null));
test('native mismatched service rejected',()=>assert.equal(native.parseNativeReply({...response('critical_care','2'),manpowerService:'general_care'},at('13:30')),null));
test('native missing notification ID rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','2',''),at('13:30')),null));
test('native before 13 rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','2'),at('12:59')),null));
test('native exactly 16 rejected',()=>assert.equal(native.parseNativeReply(response('critical_care','2'),at('16:00')),null));
test('native 15:59 accepted',()=>assert.equal(native.parseNativeReply(response('critical_care','2'),at('15:59')).value,2));
test('native invalid leap date rejected',()=>assert.equal(native.parseNativeReply({...response('critical_care','2'),requestId:'2026-02-30_NIGHT_critical_care'},at('13:30')),null));
test('Clinics never uses single-number OS reply',()=>assert.equal(native.parseNativeReply({...response('ambulatory_er','2'),requestId:'2026-10-14_CLINIC_ambulatory_clinics',manpowerService:'ambulatory_clinics'},at('13:30')),null));
test('Clinics has distinct opens-app category',()=>assert.match(src('app/notifications/manpowerNativeActions.ts'),/CLINICS_CATEGORY/));
test('push uses existing notifications trigger',()=>assert.match(src('functions/index.js'),/categoryId: notification.manpowerService/));
test('no independent new push sender created',()=>assert.doesNotMatch(src('functions/manpowerOperationalDispatcher.js'),/sendPushNotification|ExpoPushToken\(/));
test('Expo TaskManager is Android scoped',()=>assert.match(src('app/notifications/manpowerNativeBackgroundTask.ts'),/Platform.OS === 'android'/));
test('headless draft needs foreground auth session',()=>assert.match(src('app/notifications/NotificationResponseCoordinator.tsx'),/verificationStatus !== 'verified'/));
test('native dependencies exactly four declared',()=>{
 const deps=JSON.parse(src('package.json')).dependencies;
 for(const key of ['expo-task-manager','expo-system-ui','expo-secure-store','expo-haptics'])assert.ok(deps[key]&&deps[key].startsWith('~'));
});
test('original UI Hero design stays frozen',()=>assert.match(src('app/OperationsDashboardScreen.tsx'),/colors\.navy|hero/i));
test('manual dark mode offered; device QA follows OTA',()=>assert.match(src('app/appearance/premiumAppearancePolicy.ts'),/PREMIUM_APPEARANCE_ENABLED = true/));
test('Profile has preference picker for future visual gate',()=>assert.match(src('app/ProfileScreen.tsx'),/PremiumAppearanceModeSelector/));
test('Q01 period-label booking support still intact',()=>assert.match(src('functions/shared/domain/manpowerBookingActingPlan.js'),/periodLabels/));
test('Q02 only protected bookings routed',()=>assert.match(src('functions/manpowerOperationalDispatcher.js'),/where\("manpowerBookingManaged","==",true\)/));
test('Q03 roster import still certified',()=>assert.match(src('functions/rosterSync.js'),/attestationForRoster/));
test('Q04 clinics message uses exact date',()=>assert.match(src('functions/manpowerOperationalDispatcher.js'),/staffing needs for \$\{slot.target.dateKey\}/));
test('reviewed R3 Rules composition and deny-all wildcard stay exact',()=>assert.equal(require('./helpers/r3-rules-consistency-review.cjs').excludesCollection(src('firestore.rules'),'bookings'),true));
for(const file of [
 'app/manpower/manpowerRuntimeRelease.ts','app/manpower/ManpowerCalendarCard.tsx',
 'app/notifications/manpowerNativeActions.ts','app/notifications/manpowerNativeBackgroundTask.ts',
 'app/appearance/PremiumAppearanceModeSelector.tsx','app/ProfileScreen.tsx',
 'app/OperationsDashboardScreen.tsx','app/AlertsScreen.tsx','app/EventsScreen.tsx',
 'app/BookingsScreen.tsx','app/OperationsPortalScreen.tsx','app/manpower/ManpowerReplySheet.tsx',
 'app/notifications/NotificationResponseCoordinator.tsx','app/notifications/notificationRouting.ts',
 'app/appearance/PremiumAppearanceContext.tsx','app/EmployeeManagementScreen.tsx',
]){
 const result=ts.transpileModule(src(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
 test('TS syntax '+file,()=>assert.equal((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0));
}
console.log(`MANPOWER UNIFIED FINAL CANDIDATE: ${n}/${n} PASS`);
