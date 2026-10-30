'use strict';
const assert=require('node:assert/strict');
const {inventory}=require('./notification-historical-inventory-readonly.cjs');
const {principalHasCurrentAccess}=require('../functions/employeeDirectoryRead');
const stringValue=value=>({stringValue:value});
async function main(){
  let pages=0, calls=0;
  const result=await inventory(async(suffix,body)=>{
    calls++;
    if(!body)return null;
    const q=body.structuredQuery,collection=q.from[0].collectionId;
    if(collection==='notifications'){
      assert.deepEqual(q.select.fields.map(x=>x.fieldPath).filter(f=>/body|email|name|token/i.test(f)),[]);
      const page=pages++;return Array.from({length:100},(_,i)=>({document:{name:'projects/demo/documents/notifications/'+(page*100+i),fields:{recipientEmployeeId:stringValue('synthetic-'+((page*100+i)%600))}}}));
    }
    if(collection==='employeeNotificationIdentities')return [];
    throw Error('Unexpected read');
  });
  assert.equal(result.scannedNotifications,5000);assert.equal(result.identityReferencesExamined,500);
  assert.equal(result.evidence,'PARTIAL EVIDENCE');assert(result.reservedDocumentReadUpperBound<=7502);
  assert.equal(result.productionWrites,0);assert.equal(result.rawDocumentsSaved,false);
  assert.equal(JSON.stringify(result).includes('synthetic-'),false);assert.equal(calls,552);
  const principal={uid:'test',isActive:true,accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true};
  const now=Date.parse('2026-10-16T10:00:00Z');
  assert.equal(principalHasCurrentAccess(principal,'test',now),true);
  assert.equal(principalHasCurrentAccess({...principal,accessEndsAt:new Date(now)},'test',now),false,'Legacy principals cannot bypass expiry');
  assert.equal(principalHasCurrentAccess({...principal,accessStartsAt:new Date(now+1)},'test',now),false);
  assert.equal(principalHasCurrentAccess({...principal,accessEndsAt:'not-a-date'},'test',now),false);
  console.log('PASS Bounded inventory: 5000 records, 500-reference cap, no PII export; legacy principal expiry fails closed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
