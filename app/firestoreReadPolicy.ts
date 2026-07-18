export type InitialSnapshotBatchOptions<TSource, TSnapshot> = {
  sources: readonly TSource[];
  subscribe: (
    source: TSource,
    onSnapshot: (snapshot: TSnapshot) => void,
    onError: (error: unknown) => void,
  ) => () => void;
  applySnapshot: (source: TSource, snapshot: TSnapshot) => void;
  onInitialComplete: () => void | Promise<void>;
  onChange: () => void;
  onError?: (source: TSource, error: unknown) => void;
};

export function subscribeInitialSnapshotBatch<TSource, TSnapshot>({
  sources,
  subscribe,
  applySnapshot,
  onInitialComplete,
  onChange,
  onError,
}: InitialSnapshotBatchOptions<TSource, TSnapshot>) {
  let active = true;
  let initialComplete = false;
  let initialSettled = false;
  let resolveInitial: () => void = () => undefined;
  const pending = new Set(sources.map((_, index) => index));
  const unsubscribers: Array<() => void> = [];
  const initial = new Promise<void>((resolve) => {
    resolveInitial = resolve;
  });

  const finishInitial = () => {
    if (!active || initialSettled || pending.size > 0) return;
    initialSettled = true;
    initialComplete = true;
    Promise.resolve().then(onInitialComplete).finally(resolveInitial);
  };

  sources.forEach((source, index) => {
    const settleSource = () => {
      if (pending.delete(index)) finishInitial();
    };
    try {
      const unsubscribe = subscribe(
        source,
        (snapshot) => {
          if (!active) return;
          applySnapshot(source, snapshot);
          if (pending.has(index)) settleSource();
          else if (initialComplete) onChange();
        },
        (error) => {
          if (!active) return;
          onError?.(source, error);
          settleSource();
        },
      );
      unsubscribers.push(unsubscribe);
    } catch (error) {
      onError?.(source, error);
      settleSource();
    }
  });

  finishInitial();

  return {
    initial,
    unsubscribe: () => {
      if (!active) return;
      active = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      if (!initialSettled) {
        initialSettled = true;
        resolveInitial();
      }
    },
  };
}

export type NotificationReadBatchOptions<T> = {
  includeCanonical?: boolean;
  readCanonical: () => Promise<T>;
  readLegacyUser: () => Promise<T>;
  readLegacyEmployee: () => Promise<T>;
};

export async function loadNotificationReadBatch<T>({
  includeCanonical = true,
  readCanonical,
  readLegacyUser,
  readLegacyEmployee,
}: NotificationReadBatchOptions<T>) {
  const [canonical, legacyUser, legacyEmployee] = await Promise.all([
    includeCanonical ? readCanonical() : Promise.resolve(undefined),
    readLegacyUser(),
    readLegacyEmployee(),
  ]);

  return { canonical, legacyUser, legacyEmployee };
}
