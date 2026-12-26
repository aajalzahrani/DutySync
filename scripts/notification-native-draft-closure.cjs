'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),policy=require('../app/notifications/manpowerNativeActionPolicy');
const at=new Date('2026-10-17T14:00:00+03:00').getTime();let now=at;class Clock extends Date{static now(){return now;}}
let stored=null,lastKey='',writes=0;const secure={setItemAsync:async(key,value)=>{lastKey=key;stored=value;writes++;},getItemAsync:async()=>stored,deleteItemAsync:async()=>{stored=null;},AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY:1};
// Keep the production validator; only the clock and native storage are synthetic.
// Execute the exact source with a deterministic clock, retaining its validator.
const ts=require('typescript'),vm=require('vm'),source=fs.readFileSync(require('path').resolve(__dirname,'../app/notifications/manpowerNativeActions.ts'),'utf8'),code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,globals={exports:{},Date:Clock,require:name=>({'expo-notifications':{},'expo-secure-store':secure,'react-native':{Platform:{OS:'android'}},'./manpowerNativeActionPolicy':policy}[name])};
vm.runInNewContext(code,globals);const actions=globals.exports,results=[],draft={requestId:'2026-10-17_NIGHT_critical_care',notificationId:'synthetic-notification',value:0,createdAt:at,recipientAuthUid:'synthetic-A'};
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.message});console.error(e);}}
async function main(){
 await test('Unbound old intent cannot be staged',async()=>{const d={...draft};delete d.recipientAuthUid;assert.equal(await actions.stageNativeManpowerDraft(d),false);assert.equal(writes,0);});
 await test('UID bound zero intent is stored only in v2 scope, without token or profile',async()=>{assert.equal(await actions.stageNativeManpowerDraft(draft),true);assert.ok(lastKey.endsWith(':v2'));assert.equal(JSON.parse(stored).recipientAuthUid,'synthetic-A');assert.equal(Object.keys(JSON.parse(stored)).sort().join(','),'createdAt,notificationId,recipientAuthUid,requestId,value');});
 await test('Storage read preserves original creation timestamp instead of renewing deadline',async()=>{now=at+60000;const d=await actions.takeNativeManpowerDraft();assert.equal(d.createdAt,at);assert.equal(d.value,0);assert.equal(d.recipientAuthUid,'synthetic-A');});
 await test('Malformed UID does not become a current-account draft',async()=>{stored=JSON.stringify({...draft,recipientAuthUid:42});assert.equal(await actions.takeNativeManpowerDraft(),null);});
 await test('Future creation time is rejected and removed',async()=>{stored=JSON.stringify({...draft,createdAt:now+120000});assert.equal(await actions.takeNativeManpowerDraft(),null);assert.equal(stored,null);});
 await test('Expired response deadline cannot be renewed by reading storage',async()=>{stored=JSON.stringify(draft);now=new Date('2026-10-17T16:00:00+03:00').getTime();assert.equal(await actions.takeNativeManpowerDraft(),null);});
 await test('Clinics cannot be staged as one numeric OS response',async()=>{now=at;assert.equal(await actions.stageNativeManpowerDraft({...draft,requestId:'2026-10-17_CLINIC_ambulatory_clinics'}),false);});
 await test('Parser refuses missing UID instead of guessing from the active user',async()=>{const response={actionIdentifier:policy.NUMERIC_ACTION,userText:'0',notification:{request:{content:{data:{requestId:draft.requestId,notificationId:draft.notificationId,manpowerService:'critical_care'}}}}};assert.equal(actions.parseNativeNotificationResponse(response),null);});
 const receipt={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,scope:'Actual native module source with synthetic clock/storage; NOT OS/device validation'};if(process.env.DUTYSYNC_NATIVE_DRAFT_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_NATIVE_DRAFT_EVIDENCE,JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
