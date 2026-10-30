/** Android-only headless action: authenticated server submission or a UID-scoped draft; never trusts payload identity as authority. */
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { stageNativeManpowerDraft } from './manpowerNativeActions';
import { sendNativeManpowerReply } from './manpowerDirectReply';
const TASK = 'DUTYSYNC_MANPOWER_REPLY_CAPTURE';
const policy = require('./manpowerNativeActionPolicy');
if (Platform.OS === 'android' && !TaskManager.isTaskDefined(TASK)) {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({data,error}) => {
    if (error || !data || typeof data !== 'object') return;
    const response = data as any;
    // The exact payload shape varies by OS: only explicitly matched IDs are accepted.
    const content = response.notification?.request?.content?.data || response.notification?.data || response.data || {};
    const draft=policy.parseNativeReply({
      actionIdentifier:response.actionIdentifier,userText:response.userText,
      requestId:content.requestId || content.entityId,
      manpowerService:content.manpowerService,notificationId:content.notificationId,
    });
    if (draft && typeof content.recipientAuthUid === 'string' && content.recipientAuthUid) {
      const boundDraft={...draft,recipientAuthUid:content.recipientAuthUid};
      const submitted=await sendNativeManpowerReply(boundDraft).catch(()=>false);
      if (!submitted) await stageNativeManpowerDraft(boundDraft).catch(()=>false);
    }
  });
}
export async function registerManpowerBackgroundTask() {
  if (Platform.OS !== 'android' || !TaskManager.isTaskDefined(TASK)) return false;
  const available=await TaskManager.isAvailableAsync().catch(()=>false);
  if (!available) return false;
  const registered=await TaskManager.isTaskRegisteredAsync(TASK).catch(()=>false);
  if (!registered) await Notifications.registerTaskAsync(TASK);
  return true;
}
