'use strict';
// Local fake data only. Existing red suites are not replaced by these cases.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Loopback demo Emulator required');
const admin=require('../functions/node_modules/firebase-admin');
let history;
if(process.env.DUTYSYNC_HISTORY_BASELINE){const m=new Module(path.resolve(__dirname,'../functions/notificationHistory.js'));m.filename=path.resolve(__dirname,'../functions/notificationHistory.js');m.paths=Module._nodeModulePaths(path.dirname(m.filename));m._compile(fs.readFileSync(process.env.DUTYSYNC_HISTORY_BASELINE,'utf8'),m.filename);history=m.exports;}else history=require('../functions/notificationHistory');
const app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'seven-day'),db=app.firestore(),T=admin.firestore.Timestamp,W=7*24*60*60*1000,key=Buffer.alloc(32,27),uid='synthetic-window-A',context={auth:{uid}},results=[];
let gets=0,returned=0;const metrics={};
function wrap(ref){return new Proxy(ref,{get(t,k){if(k==='get')return async()=>{gets++;const s=await t.get();returned+=s.size??(s.exists?1:0);return s;};if(['collection','doc','where','orderBy','startAfter','limit'].includes(k))return(...args)=>wrap(t[k](...args));return typeof t[k]==='function'?t[k].bind(t):t[k];}});}
const measured={collection:n=>wrap(db.collection(n))};
async function test(name,fn,delta=false){gets=returned=0;try{await fn();results.push({name,delta,pass:true,SDKGets:gets,returnedDocuments:returned});console.log('PASS '+name);}catch(e){results.push({name,delta,pass:false,error:e.message,SDKGets:gets,returnedDocuments:returned});console.log('FAIL '+name+' '+e.message);}}
const lookup=(id,now=Date.now(),extra={},ctx=context)=>history.readHistory({db:measured,context:ctx,payload:{version:2,notificationId:id,...extra},now,cursorKey:key});
async function main(){
 await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'701',employeeIdExact:'000701',employeeDocumentId:'synthetic-doc',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 await db.doc('employeeNotificationIdentities/synthetic-doc').set({employeeIdNormalized:'701',employeeIdExact:'000701',isActive:true,accessApproved:true,staffActive:true});
 const legacy={recipientEmployeeId:'701',userId:'000701',type:'booking',bookingId:'synthetic-window-booking'};
 await db.doc('notifications/legacy: original 001').set({...legacy,createdAt:admin.firestore.FieldValue.serverTimestamp()});
 const original=await db.doc('notifications/legacy: original 001').get(),created=original.data().createdAt;
 const fixtures={old:{...legacy,createdAt:T.fromMillis(Date.now()-W-1000)},missing:{...legacy},future:{...legacy,createdAt:T.fromMillis(Date.now()+W)},malformed:{...legacy,createdAt:'recent'},forged:{...legacy,createdAt:T.fromMillis(Date.now()-1000)},foreign:{...legacy,recipientAuthUid:'synthetic-B',createdAt:admin.firestore.FieldValue.serverTimestamp()},conflicting:{...legacy,employeeId:'999',createdAt:admin.firestore.FieldValue.serverTimestamp()},orphan:{createdAt:admin.firestore.FieldValue.serverTimestamp()},'old-UID':{recipientAuthUid:uid,userId:'701',createdAt:T.fromMillis(1)},'old-UID-conflict':{recipientAuthUid:uid,userId:'foreign',createdAt:T.fromMillis(1)},'conflicting-doc':{...legacy,recipientEmployeeDocumentId:'synthetic-doc',employeeId:'999',createdAt:admin.firestore.FieldValue.serverTimestamp()}};
 for(const[id,row]of Object.entries(fixtures))await db.doc('notifications/'+id).set(row);
 const before=JSON.stringify((await db.collection('notifications').get()).docs.map(d=>[d.id,d.data()]));
 await test('7d minus 1ms: old legacy hidden',async()=>assert.equal((await lookup(original.id,Math.ceil(created.toMillis())+W+1)).item,null),true);
 await test('Exactly 7d UID-less boundary remains quarantined',async()=>assert.equal((await lookup(original.id,Math.floor(created.toMillis())+W)).item,null));
 await test('Recent UID-less server timestamp remains quarantined',async()=>assert.equal((await lookup(original.id)).item,null));
 for(const id of ['old','missing','future','malformed','conflicting-doc'])await test('Unverified legacy hidden: '+id,async()=>assert.equal((await lookup(id)).item,null),true);
 await test('Client-chosen field and current alias are not authorship proof',async()=>assert.equal((await lookup('forged')).item,null));
 for(const id of ['foreign','conflicting','orphan'])await test('Ownership rejected: '+id,async()=>assert.equal((await lookup(id)).item,null));
 await test('Old UID-owned normal history unaffected',async()=>assert.equal((await lookup('old-UID')).item.id,'old-UID'));
 await test('Old UID with conflicting historical binding stays hidden',async()=>assert.equal((await lookup('old-UID-conflict')).item,null));
 await test('Client now/cutoff/timestamp/identity rejected before reads',async()=>{for(const extra of [{now:1},{cutoffMs:1},{createdAt:created},{uid}]){await assert.rejects(()=>lookup(original.id,Date.now(),extra),e=>e.code==='invalid-argument');assert.equal(gets,0);}});
 await test('Foreign tenant denied before reads',async()=>{await assert.rejects(()=>lookup(original.id,Date.now(),{}, {auth:{uid,token:{firebase:{tenant:'foreign'}}}}),e=>e.code==='permission-denied');assert.equal(gets,0);});
 await test('v2 quarantined lookup remains bounded at most 3 SDK gets and 5 returned docs',async()=>{assert.equal((await lookup(original.id)).item,null);assert(gets<=3&&returned<=5);});
 const batch=db.batch();for(let n=0;n<103;n++)batch.set(db.doc('notifications/page-'+String(n).padStart(3,'0')),{...legacy,createdAt:admin.firestore.FieldValue.serverTimestamp()});await batch.commit();
 const snapshot=JSON.stringify((await db.collection('notifications').get()).docs.map(d=>[d.id,d.data()]));
 let cursor=null,ids=[],pages=0,maxPageGets=0,maxReturned=0;const now=Date.now();
 await test('v1 pages return only UID-authoritative history with stable IDs and retries',async()=>{do{gets=returned=0;const payload={version:1,cursor},a=await history.readHistory({db:measured,context,payload,now,cursorKey:key});maxPageGets=Math.max(maxPageGets,gets);maxReturned=Math.max(maxReturned,returned);const b=await history.readHistory({db:measured,context,payload,now,cursorKey:key});assert.deepEqual(a.items.map(x=>x.id),b.items.map(x=>x.id));ids.push(...a.items.map(x=>x.id));cursor=a.nextCursor;assert(++pages<10);}while(cursor);assert.equal(new Set(ids).size,ids.length);assert(ids.includes('old-UID'));assert(!ids.includes(original.id));assert.equal(ids.filter(x=>x.startsWith('page-')).length,0);for(const id of ['old','missing','future','malformed','conflicting-doc','foreign','orphan','conflicting'])assert(!ids.includes(id),id);assert(maxPageGets<=3&&maxReturned<=55);},true);
 await test('Immutable creation proof is checked, no guessed identity or mutation',async()=>assert.equal(JSON.stringify((await db.collection('notifications').get()).docs.map(d=>[d.id,d.data()])),snapshot));
 await db.doc('employeeNotificationIdentities/duplicate').set({employeeIdNormalized:'701',employeeIdExact:'DIFFERENT',isActive:true,accessApproved:true,staffActive:true});
 await test('Ambiguous legacy hidden; UID history preserved',async()=>{assert.equal((await lookup(original.id)).item,null);assert.equal((await lookup('old-UID')).item.id,'old-UID');});
 await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});
 await test('Revoked principal denied',async()=>assert.rejects(()=>lookup(original.id),e=>e.code==='permission-denied'));
 // Pure timestamp edges supplement real SDK reads; no forged emulator metadata.
 const reader={uid,legacyUnique:true,documentId:'synthetic-doc',exactId:'000701',legacyId:'701'},at=Date.UTC(2026,0,15),row={...legacy,createdAt:T.fromMillis(at-W)};
 await test('Legacy recovery is fail-closed at cutoff, now, future and forged timestamps',async()=>{assert.equal(typeof history.legacyRecoveryEligible,'function');const eligible=history.legacyRecoveryEligible;assert(!eligible(row,reader,row.createdAt,at));assert(!eligible({...row,createdAt:T.fromMillis(at-W-1)},reader,T.fromMillis(at-W-1),at));assert(!eligible({...row,createdAt:T.fromMillis(at)},reader,T.fromMillis(at),at));assert(!eligible({...row,createdAt:T.fromMillis(at+1)},reader,T.fromMillis(at+1),at));assert(!eligible({...row,createdAt:T.fromMillis(at)},reader,T.fromMillis(at-W-1),at));assert(!eligible(row,reader,null,at));},true);
 Object.assign(metrics,{pages,maxPageGets,maxReturned,beforeRows:JSON.parse(before).length});
 console.log(JSON.stringify(metrics));
}
main().catch(e=>{results.push({name:'fatal fixture',pass:false,error:e.stack});console.error(e);}).finally(async()=>{const receipt={results,metrics,testSourceSHA256:require('node:crypto').createHash('sha256').update(fs.readFileSync(__filename)).digest('hex').toUpperCase(),passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0,notificationWritesByHistory:0,counts:'SDK gets and returned docs, not billed reads'};if(process.env.DUTYSYNC_WINDOW_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_WINDOW_EVIDENCE,JSON.stringify(receipt,null,2));console.log(JSON.stringify({passed:receipt.passed,failed:receipt.failed}));await app.delete();if(receipt.failed)process.exitCode=1;});
