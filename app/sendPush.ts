// app/sendPush.ts
import { getDoc, doc } from 'firebase/firestore';
import { db } from './firebaseConfig';

interface PushPayload {
  title: string;
  body:  string;
  data?: Record<string, any>;
}

//  Send to a single token 
export async function sendPush(pushToken: string, payload: PushPayload) {
  if (!pushToken || !pushToken.startsWith('ExponentPushToken')) return;

  await fetch('https://exp.host/--/api/v2/push/send', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to:    pushToken,
      title: payload.title,
      body:  payload.body,
      data:  payload.data ?? {},
      sound: 'default',
      badge: 1,
    }),
  });
}

//  Send to an employee by their Firestore doc ID 
export async function sendPushToEmployee(
  employeeId: string,   // the employeeId field (e.g. "007838")
  payload: PushPayload,
  employeeDocId?: string // Firestore document ID  optional optimisation
) {
  try {
    let pushToken: string | undefined;

    if (employeeDocId) {
      const snap = await getDoc(doc(db, 'employees', employeeDocId));
      pushToken = snap.data()?.pushToken;
    } else {
      // Fallback: query by employeeId field is not ideal here;
      // caller should pass employeeDocId when available.
      // For now we skip silently  Firestore notification already sent.
    }

    if (pushToken) await sendPush(pushToken, payload);
  } catch (e) {
    console.log('sendPushToEmployee error:', e);
  }
}

//  Send to multiple tokens at once 
export async function sendPushToMany(
  pushTokens: string[],
  payload: PushPayload
) {
  const valid = pushTokens.filter(t => t?.startsWith('ExponentPushToken'));
  if (valid.length === 0) return;

  // Expo push API accepts up to 100 messages per request
  const messages = valid.map(to => ({
    to, title: payload.title, body: payload.body,
    data: payload.data ?? {}, sound: 'default', badge: 1,
  }));

  await fetch('https://exp.host/--/api/v2/push/send', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(messages),
  });
}
