import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';

export type NotificationHistoryCursor = string;
type HistoryPage = {
  version: number;
  items: any[];
  nextCursor: NotificationHistoryCursor | null;
  legacyStatus: 'verified' | 'unresolved';
  historyScope?: 'uid-only';
};
type PageReader = (cursor: NotificationHistoryCursor | null) => Promise<HistoryPage>;
type HistoryResult = { rows: any[]; hasMore: boolean; historyScope?: 'uid-only' };

export function createNotificationHistoryPager(readPage: PageReader) {
  let account = '';
  let generation = 0;
  let rows: any[] = [];
  let cursor: NotificationHistoryCursor | null = null;
  let loaded = false;
  let historyScope: 'uid-only' | undefined;
  const acknowledged = new Set<string>();
  let inFlight: Promise<HistoryResult> | null = null;
  let inFlightRefresh = false;
  let queuedRefresh: Promise<HistoryResult> | null = null;
  function reset(nextAccount: string) {
    account = nextAccount;
    generation += 1;
    rows = [];
    cursor = null;
    loaded = false;
    historyScope = undefined;
    acknowledged.clear();
    inFlight = null;
    queuedRefresh = null;
  }
  const result = (): HistoryResult => ({ rows, hasMore: cursor !== null, ...(historyScope ? { historyScope } : {}) });
  async function load(uid: string, refresh = false): Promise<HistoryResult> {
    if (!uid) throw new Error('Sign in required.');
    if (account !== uid) reset(uid);
    if (inFlight) {
      if (!refresh || inFlightRefresh) return inFlight;
      if (queuedRefresh) return queuedRefresh;
      const previous = inFlight, queuedGeneration = generation;
      const queued = (async () => {
        await previous.catch(() => undefined);
        if (queuedGeneration !== generation || account !== uid) throw new Error('Notification session changed.');
        return load(uid,true);
      })();
      queuedRefresh = queued;
      try {return await queued;} finally {if (queuedRefresh === queued) queuedRefresh = null;}
    }
    if (loaded && !cursor) refresh = true; // Revalidate at the server, even at EOF.
    const requestGeneration = generation;
    const task = (async () => {
      const page = await readPage(refresh ? null : cursor);
      if (requestGeneration !== generation || account !== uid) throw new Error('Notification session changed.');
      if (page.version !== 1 || !Array.isArray(page.items)) throw new Error('Notifications are unavailable.');
      const merged = new Map((refresh ? [] : rows).map(row => [row.id, row]));
      for (const row of page.items) if (typeof row?.id === 'string') merged.set(row.id,
        acknowledged.has(row.id) ? { ...row, isRead: true, read: true } : row);
      rows = [...merged.values()];
      cursor = page.nextCursor;
      historyScope = page.historyScope;
      loaded = true;
      return result();
    })();
    inFlight = task;
    inFlightRefresh = refresh;
    try { return await task; }
    finally { if (inFlight === task) inFlight = null; }
  }
  function markRead(id: string) {
    acknowledged.add(id);
    rows = rows.map(row => row.id === id ? { ...row, isRead: true, read: true } : row);
  }
  return { load, reset, markRead };
}

export function createServerNotificationHistoryPager() {
  const read = httpsCallable<{ version: number; cursor: NotificationHistoryCursor | null }, HistoryPage>(
    cloudFunctions, 'getMyNotificationHistory',
  );
  // No direct Firestore fallback: it would re-open F-03/F-06 for older or
  // partially deployed backends. Missing server capability fails closed.
  return createNotificationHistoryPager(async cursor => (await read({ version: 1, cursor })).data);
}

/** Bounded server-owned legacy tap lookup; never a client alias LIST. */
export async function resolveNotificationResponseRecord(notificationId: string): Promise<any | null> {
  const read = httpsCallable<{version:2;notificationId:string},{version:number;item:any|null}>(
    cloudFunctions, 'getMyNotificationHistory',
  );
  // A missing callable is a deployment mismatch, never authorization to read
  // the raw notifications collection from a mobile SDK.
  const result = (await read({version:2,notificationId})).data;
  if (result.version !== 2 || (result.item !== null && result.item?.id !== notificationId)) {
    throw new Error('Notifications are unavailable.');
  }
  return result.item;
}
