import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
// The category strings are validated as protocol constants on both platforms.
const policy = require('./manpowerNativeActionPolicy');
// Unbound v1 drafts cannot establish whose response intent should be replayed.
const DRAFT_KEY = 'dutysync:manpower:native-reply:v2';
export type NativeManpowerDraft = Readonly<{ requestId:string;notificationId:string;value:number;createdAt:number;recipientAuthUid:string }>;
let once: Promise<boolean> | null = null;
/** Native category registration is idempotent and never asks for push permission. */
export function registerManpowerNativeActions(): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(false);
  if (!once) once = (async () => {
    await Notifications.setNotificationCategoryAsync(policy.NUMERIC_CATEGORY,[{
      identifier:policy.NUMERIC_ACTION,buttonTitle:'Reply',
      textInput:{placeholder:'Enter staffing count',submitButtonTitle:'Send'},
      options:{opensAppToForeground:false,isAuthenticationRequired:false},
    }]);
    await Notifications.setNotificationCategoryAsync(policy.CLINICS_CATEGORY,[{
      identifier:policy.OPEN_ACTION,buttonTitle:'Enter PFT, PR and Bronchoscopy',
      options:{opensAppToForeground:true,isAuthenticationRequired:true},
    }]);
    return true;
  })().catch(() => {once=null;return false;});
  return once;
}
/** The UID scopes an untrusted intent, not authority. No token/profile is stored. */
export async function stageNativeManpowerDraft(value:NativeManpowerDraft) {
  if (Platform.OS === 'web' || typeof value.recipientAuthUid !== 'string'
    || !value.recipientAuthUid || value.recipientAuthUid.length > 128) return false;
  const valid = policy.parseNativeReply({
    actionIdentifier:policy.NUMERIC_ACTION,userText:String(value.value),
    requestId:value.requestId,manpowerService:value.requestId.split('_').slice(2).join('_'),
    notificationId:value.notificationId,
  },value.createdAt);
  if (!valid) return false;
  await SecureStore.setItemAsync(DRAFT_KEY, JSON.stringify({...valid,recipientAuthUid:value.recipientAuthUid}),{
    keychainAccessible:SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return true;
}
export async function takeNativeManpowerDraft(): Promise<NativeManpowerDraft|null> {
  if (Platform.OS === 'web') return null;
  const stored=await SecureStore.getItemAsync(DRAFT_KEY).catch(()=>null);
  if (!stored) return null;
  const parsed=(()=>{try{return JSON.parse(stored);}catch{return null;}})();
  if (!parsed) {await clearNativeManpowerDraft();return null;}
  const valid=policy.parseNativeReply({actionIdentifier:policy.NUMERIC_ACTION,
    requestId:parsed.requestId,manpowerService:String(parsed.requestId||'').split('_').slice(2).join('_'),
    notificationId:parsed.notificationId,userText:String(parsed.value),
  },Date.now());
  if (!valid || typeof parsed.recipientAuthUid !== 'string' || !parsed.recipientAuthUid
    || parsed.recipientAuthUid.length > 128 || !Number.isFinite(parsed.createdAt)
    || parsed.createdAt > Date.now()+60000 || Date.now()-parsed.createdAt>3*3600*1000) {
    await clearNativeManpowerDraft();return null;
  }
  return {...valid,createdAt:parsed.createdAt,recipientAuthUid:parsed.recipientAuthUid};
}
export async function clearNativeManpowerDraft() {
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(DRAFT_KEY).catch(()=>undefined);
}
export function parseNativeNotificationResponse(response: any) {
  const data=response?.notification?.request?.content?.data || {};
  const draft = policy.parseNativeReply({actionIdentifier:response?.actionIdentifier,
    userText:response?.userText,requestId:data.requestId || data.entityId,
    manpowerService:data.manpowerService,notificationId:data.notificationId});
  return draft && typeof data.recipientAuthUid === 'string' && data.recipientAuthUid
    ? {...draft,recipientAuthUid:data.recipientAuthUid} : null;
}
