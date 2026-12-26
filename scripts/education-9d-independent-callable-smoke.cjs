'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const { readOnlyEducationDatabase,createEducationCoverageCallable }=require('../functions/educationCoverageCallable');
const { normalizeCallableInvocation }=require('../functions/callableInvocation');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
let passed=0;async function test(name,fn){await fn();console.log('PASS '+(++passed)+' '+name);}
const forbidden=()=>{throw Error('Unexpected underlying database invocation');};
const snap={id:'synthetic',exists:true,data:()=>({authUid:'synthetic'}),ref:{set:forbidden}};
let gets=0;const reference={where(){return this;},limit(){return this;},doc(){return this;},async get(){gets++;return {...snap,size:1,empty:false,docs:[snap]};}};
const underlying={collection:()=>reference,runTransaction:forbidden,batch:forbidden};
async function main(){
 const db=readOnlyEducationDatabase(underlying,HttpsError);
 await test('No writable database, batch or transaction capability',()=>a.deepEqual(Object.keys(db),['collection']));
 await test('No collection writes',()=>{const c=db.collection('employees');for(const k of ['add','set','update','delete','create','bulkWriter'])a.equal(c[k],undefined);});
 await test('No document writes or subcollection traversal',()=>{const d=db.collection('employees').doc('synthetic');a.deepEqual(Object.keys(d),['get']);});
 await test('No snapshot reference write escape',async()=>a.equal((await db.collection('employees').doc('synthetic').get()).ref,undefined));
 await test('No query snapshot reference write escape',async()=>a.equal((await db.collection('employees').where('authUid','==','synthetic').limit(2).get()).docs[0].ref,undefined));
 await test('Education workflow collections inaccessible',()=>a.throws(()=>db.collection('educatorHub'),e=>e.code==='permission-denied'));
 await test('Notifications and private reviews inaccessible',()=>{for(const name of ['notifications','educatorQualityReviews','orienteeDirectory'])a.throws(()=>db.collection(name),e=>e.code==='permission-denied');});
 await test('Only coverage setting can be fetched',()=>a.throws(()=>db.collection('settings').doc('appVersionControl'),e=>e.code==='permission-denied'));
 await test('Reference path traversal rejected',()=>a.throws(()=>db.collection('employees').doc('a/b'),e=>e.code==='invalid-argument'));
 await test('Unbounded query fails before RPC',async()=>{const before=gets;await a.rejects(db.collection('employees').get(),e=>e.code==='resource-exhausted');a.equal(gets,before);});
 await test('Query bound cannot exceed321',()=>a.throws(()=>db.collection('bookings').limit(322),e=>e.code==='resource-exhausted'));
 await test('Aggregate budget stops excess queries before RPC',async()=>{const fresh=readOnlyEducationDatabase(underlying,HttpsError);for(let i=0;i<10;i++)await fresh.collection('bookings').limit(321).get();const before=gets;await a.rejects(fresh.collection('bookings').limit(321).get(),e=>e.code==='resource-exhausted');a.equal(gets,before);});
 const callable=createEducationCoverageCallable({db:underlying,HttpsError,normalizeCallableInvocation});
 await test('Signed-out request cannot forge payload auth',async()=>a.rejects(callable({auth:{uid:'synthetic'}},{auth:null}),e=>e.code==='unauthenticated'));
 await test('Preceptor actions rejected before database access',async()=>{const before=gets;for(const action of ['daily_progress_open','daily_progress_educator_decide','daily_progress_educator_decide_v2','daily_progress_educator_decide_v3','daily_progress_delete'])await a.rejects(callable({action},{auth:{uid:'synthetic'}}),e=>e.code==='invalid-argument');a.equal(gets,before);});
 await test('UID, role, employee and date cannot be supplied',async()=>{for(const key of ['uid','role','employeeId','dateKey','action','directoryId'])await a.rejects(callable({[key]:'forged'},{auth:{uid:'synthetic'}}),e=>e.code==='invalid-argument');});
 await test('Trusted transport context wins forged v2-shaped v1 payload',async()=>a.rejects(callable({rawRequest:{},data:{},auth:{uid:'synthetic'}},{auth:null}),e=>e.code==='unauthenticated'));
 await test('Array payload rejected',async()=>a.rejects(callable([],{auth:{uid:'synthetic'}}),e=>e.code==='invalid-argument'));
 const root=path.resolve(__dirname,'..'),service=fs.readFileSync(root+'/app/educatorHub/educatorHubService.ts','utf8');
 await test('Only coverage reader targets new callable without Preceptor fallback',()=>{const read=service.split('export async function loadEducatorHubEducationCoverageSnapshot')[1].split('const EDUCATOR_HUB_HOME_CACHE_MS')[0];a.ok(read.includes("'readEducation9DCoverage'"));a.ok(!read.includes('callEducatorHub<'));a.ok(service.includes("const API_NAME = 'educatorHubApi'"));});
 await test('Existing backend dispatcher and floor implementation remain present',()=>{const hub=fs.readFileSync(root+'/functions/educatorHub.js','utf8');a.ok(hub.includes('readDailyProgressApprovalContract'));a.ok(hub.includes('legacy_unrated'));a.ok(hub.includes('initialVersion: 3, minimumVersion: 3'));});
 console.log(JSON.stringify({passed,failed:0,productionAccess:false}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
