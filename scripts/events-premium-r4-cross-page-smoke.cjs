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
const heroSha=crypto.createHash('sha256').update(app.slice(heroStart,heroEnd)).digest('hex').toUpperCase();
ok(heroSha==='C24CB3B4FF79A3931F1AA6417291A035753BA7AC78619A874D08816164387EF7','Hero unchanged byte-for-byte');
const rules=read('firestore.rules');
ok(rules.includes("match /shiftEvents/{eventId}")&&rules.includes("allow write: if false;"),'direct Event writes remain blocked');
const manifest=JSON.parse(read('firebase.json'));
ok(manifest.firestore.rules==='firestore.rules','deployment must target approved Rules');
console.log('EVENTS PREMIUM R4 CROSS-PAGE CONTRACT: '+checks+' static checks PASS (Emulator and functional parity still mandatory)');
