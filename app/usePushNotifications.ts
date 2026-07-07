import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebaseConfig';

type PushEventType =
  | 'day_off_request'
  | 'swap'
  | 'booking'
  | 'approval'
  | 'rejection'
  | 'system'
  | 'annual_leave'
  | 'leave_request';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(employeeDocId: string) {
  try {
    if (!employeeDocId) return null;
    if (!Device.isDevice) return null;

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;

    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') return null;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ||
      (Constants as any).easConfig?.projectId;
    const tokenResult = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    const pushToken = tokenResult.data;

    if (!pushToken) return null;

    const snap = await getDoc(doc(db, 'employees', employeeDocId));
    const current = snap.exists() ? snap.data() : {};

    const payload: any = {
      pushToken,
      pushTokenUpdatedAt: new Date().toISOString(),
    };

    if (current.notificationsEnabled === undefined) {
      payload.notificationsEnabled = true;
    }

    await setDoc(doc(db, 'employees', employeeDocId), payload, { merge: true });

    return pushToken;
  } catch (error) {
    console.log('registerForPushNotifications error:', error);
    return null;
  }
}

export async function sendPushNotificationToEmployee(params: {
  employeeDocId: string;
  title: string;
  body: string;
  eventType: PushEventType;
  data?: Record<string, string | number | boolean | null>;
}) {
  // Push delivery is centralized in the notifications/{id} Cloud Function.
  // Screens should create a notification document only; keeping this no-op
  // prevents duplicate pushes and avoids extra client-side Firestore reads.
  void params;
}

export function useNotificationListener(navigation: any, user?: any) {
  const notificationListener = useRef<any>(null);
  const responseListener = useRef<any>(null);
  const handledResponseId = useRef<string>('');

  useEffect(() => {
    const role = String(user?.role || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (Platform.OS === 'web' || role === 'orientee' || role === 'trainee' || user?.notificationsDisabled === true) {
      return;
    }

    function openAlertFromResponse(response: any) {
      const request = response?.notification?.request;
      const responseKey = String(request?.identifier || request?.content?.data?.notificationId || request?.content?.data?.id || response?.notification?.date || '');
      if (responseKey && handledResponseId.current === responseKey) return;
      handledResponseId.current = responseKey;

      const data = request?.content?.data || {};
      const eventType = String(data.eventType || data.type || '');
      const alertId = data.notificationId ? String(data.notificationId) : '';
      const requestId = data.requestId ? String(data.requestId) : '';
      const bookingId = data.bookingId ? String(data.bookingId) : '';
      const swapId = data.swapId || data.targetId ? String(data.swapId || data.targetId) : '';

      const parent = navigation.getParent?.();
      const target = parent || navigation;
      target.navigate('Alerts', { user, alertId, notificationId: alertId, requestId, bookingId, swapId, type: eventType });
      (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => {});
    }

    notificationListener.current = Notifications.addNotificationReceivedListener(() => {});

    responseListener.current =
      Notifications.addNotificationResponseReceivedListener(openAlertFromResponse);

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }

      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, [navigation, user?.employeeId, user?.role]);
}
