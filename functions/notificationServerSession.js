"use strict";
// Callable context is authenticated by Firebase, never by a payload UID/token.
// Also reject Auth disable/revocation without waiting for a principal trigger.
async function assertNotificationAuthCurrent(auth,context){
 const denied=()=>{const e=Error('notification_session_unavailable');e.code='permission-denied';throw e;};
 const uid=context?.auth?.uid,token=context?.auth?.token;
 if(!uid||token?.firebase?.tenant||!auth||typeof auth.getUser!=='function')denied();
 const user=await auth.getUser(uid).catch(()=>null);
 const authenticatedAt=Number(token?.auth_time);
 const validAfter=user?.tokensValidAfterTime?Date.parse(user.tokensValidAfterTime):0;
 if(!user||user.disabled||user.uid!==uid||!Number.isSafeInteger(authenticatedAt)||authenticatedAt<=0
   ||!Number.isFinite(validAfter)||authenticatedAt*1000<validAfter)denied();
}
module.exports={assertNotificationAuthCurrent};
