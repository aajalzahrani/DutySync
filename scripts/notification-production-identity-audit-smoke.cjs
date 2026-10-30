'use strict';
const assert=require('node:assert/strict');
const {audit,notificationFields}=require('./notification-production-identity-audit.cjs');
const time='2026-10-16T10:00:00.000000Z',now=Date.parse(time);
function encode(data){return Object.fromEntries(Object.entries(data).map(([k,v])=>[k,typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:{stringValue:v}]))}
const document=(collection,id,data)=>({name:'projects/staff-request-app/databases/(default)/documents/'+collection+'/'+id,fields:encode(data)});
const principal=id=>({uid:'uid-'+id,employeeDocumentId:'doc-'+id,employeeId:id,employeeIdExact:'exact-'+id,role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
const identity=id=>({employeeIdNormalized:id,employeeIdExact:'exact-'+id,staffActive:true,isActive:true,accessApproved:true});
function transport(rows,{failure=false,noTime=false}={}){
 let offset=0;const calls=[];
 const request=async(suffix,body,fields,readTime)=>{
  calls.push({suffix,body,fields,readTime});
  if(suffix===':batchGet'){
   if(body.documents.length===1){assert.equal(readTime,time);assert.equal(body.readTime,time);const [collection,id]=body.documents[0].split('/documents/')[1].split('/');const value=collection==='employeeAccessPrincipals'?principal(id.replace(/^uid-/,'')):identity(id.replace(/^doc-/,''));return [{found:document(collection,id,value),readTime:time}];}
   assert.deepEqual(body.documents.map(x=>x.split('/documents/')[1]),['appControlRuntime/current','settings/appVersionControl']);
   return [{missing:body.documents[0],...(noTime?{}:{readTime:time})},{missing:body.documents[1],...(noTime?{}:{readTime:time})}];
  }
  assert.equal(readTime,time,'Every subsequent read pinned to policy snapshot');
  if(failure)throw Error('Sensitive raw error must not escape');
  if(body){const q=body.structuredQuery,collection=q.from[0].collectionId,selected=q.select.fields.map(x=>x.fieldPath);
   assert(!selected.some(f=>/body|name|email|token|message/i.test(f)));
   if(collection==='notifications'){assert.deepEqual(selected,notificationFields);assert.equal(body.readTime,time);const page=rows.slice(offset,offset+q.limit).map((d,i)=>({document:document(collection,'synthetic-'+(offset+i),d),readTime:time}));offset+=page.length;return page;}
   const field=q.where.fieldFilter.field.fieldPath,value=q.where.fieldFilter.value.stringValue;
   if(collection==='employeeNotificationIdentities'){assert.equal(q.limit,3);const id=field==='employeeIdExact'?value.replace(/^exact-/,''):value;return [{document:document(collection,'doc-'+id,identity(id)),readTime:time}];}
   assert.equal(collection,'employeeAccessPrincipals');assert.equal(q.limit,2);const id=value.replace(/^doc-/,'');return [{document:document(collection,'uid-'+id,principal(id)),readTime:time}];
  }
  const [collection,raw]=suffix.slice(1).split('/'),id=decodeURIComponent(raw);
  if(collection==='employeeAccessPrincipals')return document(collection,id,principal(id.replace(/^uid-/,'')));
  assert.equal(collection,'employeeNotificationIdentities');return document(collection,id,identity(id.replace(/^doc-/,'')));
 };
 return {request,calls};
}
async function main(){let passed=0;
 const worst=transport(Array.from({length:5000},(_,i)=>({userId:'p'+i%500})));
 const a=await audit(worst.request,{now});assert(a.reservedDocumentReadUpperBound<=6000);assert(a.reservedDocumentReadUpperBound+a.requests<=7000);assert.equal(a.stopReason,'READ_BUDGET_STOP');assert.equal(a.scannedNotifications,5000);assert.equal(a.distinctReferencesExamined,500);assert.equal(a.complete,false);assert.equal(a.productionWrites,0);assert(!JSON.stringify(a).includes('uid-p'));passed++;console.log('PASS Conservative document6000/planning7000 ceilings stop before authorized7502; partial scan never claims completion');
 const mixed=transport([{recipientAuthUid:'uid-a',userId:'b'},{recipientAuthUid:'uid-a',recipientEmployeeDocumentId:'doc-a',recipientEmployeeIdExact:'exact-a',userId:'a'},{}]);
 const b=await audit(mixed.request,{now});assert.equal(b.counts.conflictingReferenceRows,1);assert.equal(b.counts.protectedReferencesConsistentRows,1);assert.equal(b.counts.noIdentityRows,1);assert.equal(b.counts.unresolvedRows,1);assert.equal(b.enumerationReachedEnd,true);assert.equal(b.policyDocumentsAvailable,false);assert.equal(b.complete,false);passed++;console.log('PASS Identity enumeration complete but missing policy documents prevent a complete audit claim');
 const overflow=transport(Array.from({length:1000},(_,i)=>({userId:'p'+i})));
 const c=await audit(overflow.request,{now});assert.equal(c.distinctReferencesExamined,500);assert.equal(c.referenceCapReached,true);assert.equal(c.scannedNotifications,600);assert.equal(c.counts.outsideReferenceBoundRows,100);assert.equal(c.complete,false);assert(c.reservedDocumentReadUpperBound<=7502);passed++;console.log('PASS Stops enumeration at identity cap and labels out-of-scope rows');
 const failed=transport([{userId:'a'}],{failure:true});const checkpoints=[];const d=await audit(failed.request,{now,checkpoint:x=>checkpoints.push(x)});assert.equal(d.stopReason,'READ_FAILED_NO_RAW_CONTENT_LOGGED');assert.equal(d.reservedDocumentReadUpperBound,102);assert.equal(d.ledger.at(-1).status,'FAILED');assert(!JSON.stringify(checkpoints).includes('Sensitive raw'));passed++;console.log('PASS Failed request retains its reserved budget and anonymous checkpoint; no automatic retry');
 const notPinned=transport([],{noTime:true});const e=await audit(notPinned.request,{now});assert.equal(e.stopReason,'SNAPSHOT_READ_TIME_UNAVAILABLE');assert.equal(notPinned.calls.length,1);passed++;console.log('PASS No notification reads without pinned readTime');
 const timed=transport([{}, {}, {}, {}]),baseRequest=timed.request;let datePage=false;
 const dated=await audit(async(...args)=>{const response=await baseRequest(...args);if(args[1]?.structuredQuery?.from[0].collectionId==='notifications'&&!datePage){datePage=true;const docs=response.filter(x=>x.document);for(let i=0;i<docs.length;i++){docs[i].document.createTime=i===2?'2026-10-09T09:59:59.999999999Z':time;docs[i].document.fields.createdAt={timestampValue:i===1?'2026-10-16T10:00:00.000000001Z':time};}delete docs[3].document.createTime;}return response;},{now});
 assert.equal(dated.counts.legacyBothDatesInside7Days,1);assert.equal(dated.counts.legacyDateOutside7Days,2);assert.equal(dated.counts.legacyDateMissingOrInvalid,1);passed++;console.log('PASS Both immutable/create and supplied dates required; nanosecond future and expired values excluded without identities');
 const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'dutysync-read-budget-'));
 fs.writeFileSync(path.join(dir,'production-identity-audit-budget.json'),JSON.stringify({state:'CLOSED',reservedDocumentReadUpperBound:3390}));
 const denied=cp.spawnSync(process.execPath,[path.join(__dirname,'notification-production-identity-audit.cjs'),'--owner-authorized-production-read-only',path.join(dir,'another-name.json')],{encoding:'utf8',windowsHide:true});
 assert.notEqual(denied.status,0);assert.match(denied.stderr,/Existing authorization budget refused/);assert.equal(fs.existsSync(path.join(dir,'another-name.json')),false);passed++;console.log('PASS A second output name cannot reset an existing authorization budget; authentication is not invoked');
 console.log(`Production identity audit safety: ${passed}/${passed} scenarios PASS; synthetic only`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
