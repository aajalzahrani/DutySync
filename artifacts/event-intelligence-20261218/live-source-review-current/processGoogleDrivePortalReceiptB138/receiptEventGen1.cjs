'use strict';
const H=/^[a-f0-9]{64}$/;
function toReceiptEvent(change,context){
 const id=context?.params?.receiptId,time=context?.timestamp;
 if(!H.test(id||'')||typeof time!=='string'||!Number.isFinite(Date.parse(time))||!change?.before||!change?.after||typeof change.before.data!=='function'||typeof change.after.data!=='function')return null;
 return {params:{receiptId:id},time,data:{before:change.before,after:change.after}};
}
function createGen1ReceiptHandler(handle,log){return async(change,context)=>{
 const event=toReceiptEvent(change,context);if(!event)return;
 const result=await handle(event);log('B138_PORTAL_RECEIPT_SYNC '+result.status);
 const data=change.after.data(),id=event.params.receiptId;
 if(result.status==='ignored'&&data?.status==='B138_DELIVERY_PROBE'&&data.proofNonce===id)log('B138_RECEIPT_GEN1_PROBE '+id+' ignored');
};}
module.exports={toReceiptEvent,createGen1ReceiptHandler};
