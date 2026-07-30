export type MarkReadDependencies = {
  authUid: () => string;
  getIdToken: () => Promise<string>;
  invoke: (payload: { notificationId: string; idToken: string }) => Promise<unknown>;
  now: () => number;
};

const COMPLETED_TTL_MS = 10 * 60 * 1000;

export function createNotificationReadCoordinator() {
  const inFlight = new Map<string, Promise<boolean>>();
  const completed = new Map<string, number>();

  function clear() {
    inFlight.clear();
    completed.clear();
  }

  async function request(notificationId: string, dependencies: MarkReadDependencies) {
    const cleanId = String(notificationId || '').trim();
    const uid = String(dependencies.authUid() || '').trim();
    if (!cleanId || !uid) return false;

    const key = `${uid}:${cleanId}`;
    const now = dependencies.now();
    const completedAt = Number(completed.get(key) || 0);
    if (completedAt && now - completedAt < COMPLETED_TTL_MS) return true;

    const active = inFlight.get(key);
    if (active) return active;

    let operation: Promise<boolean>;
    operation = (async () => {
      const idToken = await dependencies.getIdToken();
      if (String(dependencies.authUid() || '').trim() !== uid) return false;
      await dependencies.invoke({ notificationId: cleanId, idToken });
      if (String(dependencies.authUid() || '').trim() !== uid) return false;
      completed.set(key, dependencies.now());
      return true;
    })().finally(() => {
      if (inFlight.get(key) === operation) inFlight.delete(key);
    });

    inFlight.set(key, operation);
    return operation;
  }

  return { clear, request };
}

