import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc } from 'firebase/firestore';
import { auth, cloudFunctions, db } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';

export type WorkflowAction = 'booking.create' | 'booking.confirm' | 'booking.cancel' | 'booking.resend' | 'request.approve' | 'request.reject';
type Input = { action: WorkflowAction; entityId?: string; expectedRevision?: number; expectedUpdatedAt?: number;
  employeeDocumentId?: string; segments?: {vacationType:string;from:string;to:string}[];
  officialSystemEntryDeadline?: string; periodLabels?: string[] };
type Result = {ok:true;entityId:string;revision:number;notificationState:'queued'|'blocked_identity'|'blocked_collision'|'blocked_notification'};
let epoch = 0;
onAuthStateChanged(auth, () => { epoch += 1; });
const inFlight = new Map<string, Promise<Result>>();
let storageQueue: Promise<unknown> = Promise.resolve();
function storage<T>(work: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(work, work); storageQueue = next.catch(() => undefined); return next;
}
export function workflowVersion(item: {r3Revision?:number;updatedAt?:any}) {
  const value = item.updatedAt;
  const ms = typeof value?.toMillis === 'function' ? value.toMillis() : value == null ? 0 : Date.parse(value);
  return {expectedRevision:item.r3Revision || 0, expectedUpdatedAt:Number.isFinite(ms) ? ms : -1};
}
export async function mutateTrustedWorkflow(expectedActorUid: string, input: Input): Promise<Result> {
  const uid = auth.currentUser?.uid;
  const generation = epoch;
  if (!uid || uid !== expectedActorUid) throw new Error('Please sign in again.');
  const signature = JSON.stringify(Object.keys(input).sort().map(k => [k,input[k as keyof Input]]));
  const key = `${uid}:${signature}`;
  const active = inFlight.get(key); if (active) return active;
  const work = (async () => {
    const storageKey = `dutysync:r3:workflow-pending:v1:${uid}`;
    const operationId = await storage(async () => {
      const raw = await AsyncStorage.getItem(storageKey);
      const pending: Record<string,string> = raw ? JSON.parse(raw) : {};
      if (!pending[signature]) {
        // Firestore's random local document ID allocates no remote document.
        // This is an idempotency key, NOT identity or authorization evidence.
        pending[signature] = doc(collection(db,'r3LocalOperationIds')).id;
        await AsyncStorage.setItem(storageKey, JSON.stringify(pending));
      }
      return pending[signature];
    });
    if (epoch !== generation || auth.currentUser?.uid !== uid) throw new Error('Please sign in again.');
    // No direct-Firestore fallback. Unknown network outcomes retain the same
    // operation ID until an authenticated user explicitly retries the action.
    const response = await httpsCallable<Input & {operationId:string;expectedActorUid:string},Result>(
      cloudFunctions,'r3MutateClientWorkflow')({...input,operationId,expectedActorUid:uid});
    if (epoch !== generation || auth.currentUser?.uid !== uid) throw new Error('Please sign in again.');
    await storage(async () => {
      const pending = JSON.parse(await AsyncStorage.getItem(storageKey) || '{}');
      if (pending[signature] === operationId) { delete pending[signature]; await AsyncStorage.setItem(storageKey,JSON.stringify(pending)); }
    });
    return response.data;
  })();
  inFlight.set(key,work);
  try { return await work; } finally { if (inFlight.get(key) === work) inFlight.delete(key); }
}
