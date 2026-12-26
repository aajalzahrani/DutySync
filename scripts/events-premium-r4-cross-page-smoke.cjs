'use strict';
// Immutable cross-page status-contract check, NOT a substitute for integration QA.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
let checks=0;function ok(v,why){assert.ok(v,why);checks++;}
function read(name){return fs.readFileSync(path.join(root,name),'utf8');}
const files=[
 'app/useRoster.ts', 'app/useRosterCalendar.ts', 'app/officialScheduleExport.ts',
 'app/OperationsDashboardScreen.tsx', 'functions/shiftEventMutation.js',
 'functions/operationsPulseReadModel.js', 'functions/educationCoverageRead.js',
 'functions/educatorHub.js', 'functions/dashboardCoverageRead.js',
 'app/events/eventTypes.ts',
];
for(const file of files){
 const src=read(file);
 for(const status of ['approved_schedule_pending_update','operation_closed','line_manager_followup_completed']){
  ok(src.includes(status),`${file} retains effective schedule impact for ${status}`);
 }
}
const eventMutation=read('functions/shiftEventMutation.js');
const start=eventMutation.indexOf('if (action === "operation_close") {');
ok(start>=0,'Operation Close remains server-authoritative');
const local=eventMutation.slice(start,start+2800);
const match=local.match(/const patch = \{([\s\S]*?)\n\s*\};/);
ok(Boolean(match),'close has a bounded isolated patch');
ok(!match[1].includes('updatedAt:'),'administrative close never changes event precedence timestamp');
ok(local.includes('operationClosedAt'),'close records real closure');
ok(!local.includes('transaction.delete('),'close does not delete Event');
const app=read('app/EventsScreen.tsx');
const heroStart=app.indexOf('function EventWorkspaceHero('),heroEnd=app.indexOf('function ShiftIdentityChip(');
ok(heroStart>0&&heroEnd>heroStart,'Frozen Hero found');
const hero=app.slice(heroStart,heroEnd);
ok(hero.includes('goBackOrFallback(navigation, APP_HOME_FALLBACK)') && hero.includes('accessibilityLabel="Go back"'),'Hero retains accessible back navigation and fallback');
ok(hero.includes('canCreate ?') && hero.includes('onPress={onNewEvent}'),'Hero creation action stays permission gated');
ok(hero.includes('useScreenAppearance(') && hero.includes('colors.navy3') && hero.includes('colors.navy'),'Hero retains DutySync theme and palette');
ok(hero.includes('operationalContext.serviceDate') && hero.includes('operationalContext.shift'),'Hero follows the current operational date and shift');
ok(app.includes('resolveDeepLinkedEvent') && app.includes('failedDeepLinkId && void openDeepLinkedEvent'),'notification deep-link recovery stays available');
const rules=read('firestore.rules');
ok(rules.includes("match /shiftEvents/{eventId}")&&rules.includes("allow write: if false;"),'direct Event writes remain blocked');
const manifest=JSON.parse(read('firebase.json'));
ok(manifest.firestore.rules==='firestore.rules','deployment must target approved Rules');
console.log('EVENTS PREMIUM R4 CROSS-PAGE CONTRACT: '+checks+' static checks PASS (Emulator and functional parity still mandatory)');
