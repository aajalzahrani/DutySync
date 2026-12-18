"use strict";
const {loadInboxReader,ownsInboxNotification}=require('./notificationInboxAccess');
const {assertNotificationAuthCurrent}=require('./notificationServerSession');
function createNotificationAckHandler({db,auth,functions}){
 return async(payload={},context={})=>{
  const deny=(code='permission-denied')=>{throw new functions.https.HttpsError(code,'This notification is unavailable.');};
  const id=String(payload.notificationId||payload.alertId||'').trim();
  if(!id||Buffer.byteLength(id,'utf8')>1500||id.includes('/')||['.','..'].includes(id)
    ||Object.keys(payload).some(k=>!['notificationId','alertId','idToken','authToken'].includes(k)))deny('invalid-argument');
  try{await assertNotificationAuthCurrent(auth,context);}catch{deny();}
  return db.runTransaction(async transaction=>{
   let reader;try{reader=await loadInboxReader(db,context.auth.uid,Date.now(),false,transaction);}catch{deny();}
   const ref=db.collection('notifications').doc(id),snapshot=await transaction.get(ref);
   if(!snapshot.exists||!ownsInboxNotification(snapshot.data(),reader))deny();
   const row=snapshot.data(),alreadyRead=row.isRead===true||row.read===true;
   reader.assertCurrent();
   try{await assertNotificationAuthCurrent(auth,context);}catch{deny();}
   if(!alreadyRead)transaction.update(ref,{isRead:true,read:true,readAt:require('firebase-admin/firestore').FieldValue.serverTimestamp()});
   return {ok:true,skipped:alreadyRead,reason:alreadyRead?'already_read':'marked_read'};
  });
 };
}
module.exports={createNotificationAckHandler};
