export type EventOperationKind =
  | 'query_execution'
  | 'returned_document'
  | 'direct_document_read'
  | 'transaction_read'
  | 'document_write'
  | 'notification_write'
  | 'cache_hit'
  | 'coalescing_hit';

export type EventOperationSnapshot = Record<EventOperationKind, number>;

export type EventOperationRecorder = {
  record: (kind: EventOperationKind, count?: number) => void;
};

const EMPTY_SNAPSHOT: EventOperationSnapshot = {
  query_execution: 0,
  returned_document: 0,
  direct_document_read: 0,
  transaction_read: 0,
  document_write: 0,
  notification_write: 0,
  cache_hit: 0,
  coalescing_hit: 0,
};

export const NOOP_EVENT_OPERATION_RECORDER: EventOperationRecorder = {
  record: () => undefined,
};

export function createEventOperationRecorder() {
  const values: EventOperationSnapshot = { ...EMPTY_SNAPSHOT };
  return {
    recorder: {
      record(kind: EventOperationKind, count = 1) {
        values[kind] += Math.max(0, Number(count) || 0);
      },
    } satisfies EventOperationRecorder,
    snapshot(): EventOperationSnapshot {
      return { ...values };
    },
  };
}
