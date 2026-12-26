'use strict';
/* Read-only aggregate verification. Does not contain, fetch, or infer any UID. */
const fs=require('node:fs');
const path=require('node:path');
function verifyAudit(aggregate){
  const {categories={},checks={},notificationsInspected,readAccounting={}}=aggregate||{};
  const integer=(x)=>Number.isSafeInteger(x)&&x>=0;
  const numbers=[notificationsInspected,categories.canonicalUidBound,categories.employeeDocumentBound,
    categories.exactEmployeeIdBound,categories.legacyOnly,categories.missingRecipient,
    checks.confirmedConflictRows,checks.uidPrincipalConsistentRows,checks.ownershipUnresolvedRows];
  if(!numbers.every(integer))throw Error('Incomplete or negative audit counters; no ownership proof');
  const sum=categories.canonicalUidBound+categories.employeeDocumentBound+categories.exactEmployeeIdBound
    +categories.legacyOnly+categories.missingRecipient;
  if(sum!==notificationsInspected)throw Error('Audit categories do not balance');
  if(checks.uidPrincipalConsistentRows+checks.ownershipUnresolvedRows!==notificationsInspected)
    throw Error('Verified/unresolved counts do not balance');
  if(checks.confirmedConflictRows>checks.ownershipUnresolvedRows)
    throw Error('Conflicts cannot exceed unresolved rows');
  const completed=aggregate.collectionExhausted===true && aggregate.boundary==='COLLECTION_EXHAUSTED_AT_AUDIT_TIME';
  const unresolved=checks.ownershipUnresolvedRows;
  return {
    schemaVersion:1,exhaustiveAtAuditTime:completed,notificationsScanned:notificationsInspected,
    uidPrincipalConsistentRows:checks.uidPrincipalConsistentRows,unresolved,confirmedConflicts:checks.confirmedConflictRows,
    recipientAttributionAllowed:false,
    verdict:unresolved===0&&completed?'ROW_PROVENANCE_NOT_VERIFIED':'OWNERSHIP_HOLD',
    dataMutationAllowed:false,automaticBackfillAllowed:false,readOnly:true,
    reason:unresolved?'Unknown historical ownership cannot be proven by counts, alias agreement or a recent timestamp.':'Aggregate totals alone do not certify individual immutable provenance.',
    disclosure:'No employee identifiers, message text, or notification IDs are printed.',
  };
}
if(require.main===module){
  if(process.argv.length!==3)throw Error('Usage: node scripts/root-cause-ownership-gate.cjs /absolute/path/to/prior-aggregate.json');
  const supplied=path.resolve(process.argv[2]);
  const audit=JSON.parse(fs.readFileSync(supplied,'utf8'));
  const result=verifyAudit(audit);
  console.log(JSON.stringify(result,null,2));
  if(!result.recipientAttributionAllowed)process.exitCode=3;
}
module.exports={verifyAudit};
