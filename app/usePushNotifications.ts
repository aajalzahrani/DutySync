import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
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
    shouldShowAlert: true,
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

    const tokenResult = await Notifications.getExpoPushTokenAsync();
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
  try {
    const { employeeDocId, title, body, eventType, data } = params;

    if (!employeeDocId) return;

    if (eventType === 'annual_leave' || eventType === 'leave_request') {
      return;
    }

    const snap = await getDoc(doc(db, 'employees', employeeDocId));
    if (!snap.exists()) return;

    const user = snap.data();

    if (user.notificationsEnabled === false) return;
    if (!user.pushToken) return;

    const safeData: Record<string, string | number | boolean | null> = {
      eventType,
      ...(data || {}),
    };

    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: String(user.pushToken),
        sound: 'default',
        title: String(title),
        body: String(body),
        data: safeData,
      }),
    });
  } catch (error) {
    console.log('sendPushNotificationToEmployee error:', error);
  }
}

export function useNotificationListener(navigation: any) {
  const notificationListener = useRef<any>(null);
  const responseListener = useRef<any>(null);

  useEffect(() => {
    notificationListener.current = Notifications.addNotificationReceivedListener(() => {});

    responseListener.current =
      Notifications.addNotificationResponseReceivedListener((response) => {
        const data = response?.notification?.request?.content?.data || {};

        const eventType = String(data.eventType || '');
        const requestId = data.requestId ? String(data.requestId) : '';
        const bookingId = data.bookingId ? String(data.bookingId) : '';

        if (eventType === 'booking' || bookingId) {
          navigation.navigate('VacationApprovals', { bookingId });
          return;
        }

        if (eventType === 'swap') {
          navigation.navigate('SwapInbox');
          return;
        }

        if (requestId) {
          navigation.navigate('RequestDetails', { requestId });
        }
      });

    return () => {
      if (notificationListener.current) {
        Notifications.removeNotificationSubscription(notificationListener.current);
      }

      if (responseListener.current) {
        Notifications.removeNotificationSubscription(responseListener.current);
      }
    };
  }, [navigation]);
}