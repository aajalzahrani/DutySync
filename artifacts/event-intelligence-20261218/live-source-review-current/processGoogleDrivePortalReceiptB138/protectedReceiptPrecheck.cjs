'use strict';
const {RELEASE,scopeKey,receiptExpectation}=require('./protected-google/legacyProtectedProvider.cjs');
const H=/^[a-f0-9]{64}$/;
function protectedEvent(e,now=Date.now){
 const id=e?.params?.receiptId,b=e?.data?.before?.data(),a=e?.data?.after?.data(),stamp=Date.parse(e?.time||'');
 if(!H.test(id||'')||a?.id!==id||!Number.isFinite(stamp)||stamp-now()>60000||a.channel!=='web'||a.source!=='google_drive'||a.pendingFence!==true||!Number.isSafeInteger(a.acceptanceOrder)||a.acceptanceOrder<1||!H.test(a.sha256||''))return null;
 try{scopeKey(a);if(a.status==='ACCEPTED_PRIVATE'&&(b?.status!=='ACCEPTED_PRIVATE'||(Number.isSafeInteger(a.recoveryAttempt)&&a.recoveryAttempt>(b.recoveryAttempt??0))))return {id,before:b,after:a};if(a.status==='DRIVE_VERIFIED'&&b?.status!=='DRIVE_VERIFIED'&&a.canonicalReleaseId===RELEASE){receiptExpectation(id,a);return {id,before:b,after:a};}}catch(_){return null;}
 return null;
}
function combine(legacy){if(typeof legacy!=='function')throw Error('LEGACY_RECEIPT_PRECHECK_REQUIRED');return e=>protectedEvent(e)||legacy(e);}
module.exports={protectedEvent,combine};
