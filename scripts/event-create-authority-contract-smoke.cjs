'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{productionFunction}=require('./helpers/production-source-harness.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../functions/shiftEventMutation.js'),'utf8');
assert.match(source,/const CREATE_ROLES = new Set\(\["owner", "operation", "line_manager", "supervisor"\]\)/);
class MutationError extends Error { constructor(code,message){super(message);this.code=code;} }
let reads=0,slotChecks=0,scope=true,access={synthetic:true};
const actor={employeeId:'synthetic-employee',name:'SYNTHETIC'},event={startDate:'2026-10-20',shift:'NIGHT',area:'cc',dates:['2026-10-20']};
const db={collection(name){assert.equal(name,'employeeRosters');return{where(field,op,value){assert.deepEqual([field,op,value],['employeeIdNormalized','==',actor.employeeId]);return{limit(count){assert.equal(count,60);return{async get(){reads++;return{docs:[]};}};}};}};}};
const authorize=productionFunction('functions/shiftEventMutation.js','assertActorCanCreate',{
  CREATE_ROLES:new Set(['owner','operation','line_manager','supervisor']),ShiftEventMutationError:MutationError,
  resolveActingSupervisorEffectiveAccess:async()=>access,slotAllowed:()=>{slotChecks++;return scope;},
  normalizeShift:x=>x,normalizeGroup:x=>x,eventAffectedDates:x=>x.dates,
});
(async()=>{
 let cases=0;
 for(const role of ['owner','operation','line_manager','supervisor']){assert.equal(await authorize({db,actor,role,event,actingSupervisor:false}),null);cases++;}
 assert.equal(reads,0);
 for(const role of ['employee','orientee','disabled']){await assert.rejects(()=>authorize({db,actor,role,event,actingSupervisor:false}),e=>e.code==='not_allowed');cases++;}
 assert.deepEqual(await authorize({db,actor,role:'employee',event,actingSupervisor:true}),access);cases++;
 assert.equal(reads,1);assert.equal(slotChecks,2);
 scope=false;await assert.rejects(()=>authorize({db,actor,role:'employee',event,actingSupervisor:true}),e=>e.code==='scope_denied');cases++;
 scope=true;access=null;await assert.rejects(()=>authorize({db,actor,role:'employee',event,actingSupervisor:true}),e=>e.code==='scope_denied');cases++;
 console.log(JSON.stringify({status:'PASS',cases,sourceBacked:true,scope:'Create-role and Acting shift gate; synthetic unit I/O, not an Auth integration test'}));
})().catch(error=>{console.error(error);process.exitCode=1;});
