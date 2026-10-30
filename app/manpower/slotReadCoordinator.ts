/** Coalesce concurrent reads only; never retain completed account data. */
export function createSlotReadCoordinator<T>(currentSession: () => object | null) {
  let observed: object | null = null;
  let epoch = 0;
  const pending = new Map<string, Promise<T>>();
  return (key: string, read: () => Promise<T>): Promise<T> => {
    const session = currentSession();
    if (session !== observed) { observed = session; epoch++; pending.clear(); }
    if (!session) return Promise.reject(new Error('Please sign in again.'));
    const generation = epoch;
    const existing = pending.get(key);
    if (existing) return existing;
    const task = Promise.resolve().then(read).then(value => {
      if (generation !== epoch || currentSession() !== session) throw new Error('Your session changed. Please try again.');
      return value;
    });
    pending.set(key, task);
    void task.finally(() => { if (pending.get(key) === task) pending.delete(key); }).catch(() => {});
    return task;
  };
}
