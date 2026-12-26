'use strict';
const crypto=require('node:crypto');
const keys=['notificationId','recipientEmployeeId','userId','employeeId','recipientAuthUid','recipientEmployeeDocumentId',
 'recipientEmployeeIdExact','recipientIdentitySchemaVersion','title','message','body','pushTitle','pushBody','eventKey',
 'type','entityType','entityId','targetRoute','targetType','targetId','relatedId','requestId','bookingId','status',
 'r3TrustedOutbox','r3OutboxActorUid','r3OutboxId','shouldPush','delivery'];
function stable(value){
 if(Array.isArray(value))return value.map(stable);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
 return value;
}
function notificationIntegrity(row){
 const payload=keys.map(k=>[k,stable(row[k]??null)]);
 return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
module.exports={notificationIntegrity};
