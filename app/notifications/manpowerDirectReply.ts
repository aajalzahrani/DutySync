/**
 * Authenticated server submission for numeric notification actions.
 * Never trusts notification data as authority; requestId and value are server
 * rechecked by submitManpowerNeededResponse inside a Firestore transaction.
 * No token is copied to notifications, SecureStore or the native payload.
 */
import {auth,cloudFunctions} from '../firebaseConfig';
import {httpsCallable} from '../viewAs/guardedFunctions';
import type {NativeManpowerDraft} from './manpowerNativeActions';
const policy=require('./manpowerNativeActionPolicy');
export async function sendNativeManpowerReply(input:NativeManpowerDraft):Promise<boolean> {
  if (!input || typeof input.recipientAuthUid!=='string' || !input.recipientAuthUid) return false;
  const valid=policy.parseNativeReply({
    actionIdentifier:policy.NUMERIC_ACTION,
    requestId:input.requestId,
    manpowerService:String(input.requestId||'').split('_').slice(2).join('_'),
    notificationId:input.notificationId,userText:String(input.value),
  });
  if (!valid || valid.value!==input.value) return false;
  // An OS action is untrusted. FirebaseAuth must be fully restored before
  // requesting a token, including headless Android cold start.
  if (typeof auth.authStateReady==='function') await auth.authStateReady();
  const account=auth.currentUser;
  if (!account || account.uid!==input.recipientAuthUid) return false;
  const callable=httpsCallable(cloudFunctions,'submitManpowerNeededResponse');
  const response=await callable({requestId:input.requestId,value:valid.value});
  if (auth.currentUser?.uid!==account.uid) return false;
  const result=response.data as any;
  return result?.ok===true && result.requestId===input.requestId
    && (result.state==='accepted'||result.state==='already_accepted');
}
