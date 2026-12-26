import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';

import { db } from '../firebaseConfig';
import type { EventDecisionRequest } from './eventTypes';
import {
  loadPendingReviewEventPage,
  loadRangeEventPage,
  type EventPageCursor,
  type EventQueryBoundary,
  type EventQueryDocument,
  type EventQueryPlan,
  type ScopedEventLoad,
} from './eventQueryPagination';
import { normalizeEvent } from './eventTypes';
import { EventDecisionError } from './eventWorkflow';
import {
  completeOperationalEventFollowUp,
  closeOperationalShiftEvent,
  decideOperationalShiftEvent,
  ShiftEventOperationalMutationError,
} from './shiftEventMutation';
import {
  NOOP_EVENT_OPERATION_RECORDER,
  type EventOperationRecorder,
} from './eventOperationBudget';

export {
  EVENT_PAGE_SIZE,
  EVENT_PENDING_PAGE_SIZE,
  EVENT_QUERY_CONCURRENCY_LIMIT,
  EVENT_STREAM_BATCH_SIZE,
  EVENT_STREAM_PRIME_SIZE,
  createPendingReviewQueryPlans,
  createRangeQueryPlans,
  executeEventQueryStreams,
} from './eventQueryPagination';
export type {
  EventLoadResult,
  EventPageCursor,
  EventPaginationState,
  EventQueryBoundary,
  EventQueryDocument,
  EventQueryFilter,
  EventQueryOrder,
  EventQueryPlan,
  EventStreamPagination,
  ScopedEventLoad,
} from './eventQueryPagination';

async function firestoreQueryBoundary(input: {
  plan: EventQueryPlan;
  cursor: EventPageCursor | null;
  pageSize: number;
}): Promise<EventQueryDocument[]> {
  const constraints: any[] = [
    ...input.plan.filters.map((filter) => where(filter.field, filter.operator as any, filter.value)),
    ...input.plan.order.map((entry) => orderBy(
      entry.field === '__name__' ? documentId() : entry.field,
      entry.direction,
    )),
  ];
  if (input.cursor?.values?.length) constraints.push(startAfter(...input.cursor.values));
  constraints.push(limit(input.pageSize));

  const snapshot = await getDocs(query(collection(db, 'shiftEvents'), ...constraints));
  return snapshot.docs.map((eventDoc: any) => ({
    id: eventDoc.id,
    data: eventDoc.data(),
    cursorValues: input.plan.order.map((entry) => (
      entry.field === '__name__' ? eventDoc.id : eventDoc.get(entry.field)
    )),
  }));
}

export function loadRangeEvents(
  input: ScopedEventLoad,
  boundary: EventQueryBoundary = firestoreQueryBoundary,
) {
  return loadRangeEventPage(input, boundary);
}

export function loadPendingReviewEvents(
  input: Omit<ScopedEventLoad, 'range'>,
  boundary: EventQueryBoundary = firestoreQueryBoundary,
) {
  return loadPendingReviewEventPage(input, boundary);
}

export async function loadEventById(
  eventId: string,
  recorder: EventOperationRecorder = NOOP_EVENT_OPERATION_RECORDER,
) {
  const cleanId = String(eventId || '').trim();
  if (!cleanId || cleanId.includes('/')) return null;
  recorder.record('direct_document_read');
  const snapshot = await getDoc(doc(db, 'shiftEvents', cleanId));
  return snapshot.exists() ? normalizeEvent(snapshot.id, snapshot.data()) : null;
}

export async function applyEventDecisionTransaction(
  request: EventDecisionRequest,
  recorder: EventOperationRecorder = NOOP_EVENT_OPERATION_RECORDER,
) {
  try {
    recorder.record('transaction_read');
    recorder.record('document_write');
    const result = await decideOperationalShiftEvent({
      eventId: request.eventId,
      expectedStatus: request.expectedStatus,
      expectedRevision: request.expectedRevision,
      decision: request.decision,
    });
    return { event: normalizeEvent(result.eventId, result.event), patch: result.event };
  } catch (error) {
    if (error instanceof ShiftEventOperationalMutationError) {
      if (error.mutationCode === 'stale_revision') throw new EventDecisionError('conflict');
      if (error.mutationCode === 'not_found') throw new EventDecisionError('not_found');
      if (error.mutationCode === 'not_allowed' || error.mutationCode === 'scope_denied') throw new EventDecisionError('not_allowed');
    }
    throw error;
  }
}


export async function closeEventOperationTransaction(input: {
  eventId: string;
  expectedStatus: string;
  expectedRevision: number;
}, recorder: EventOperationRecorder = NOOP_EVENT_OPERATION_RECORDER) {
  try {
    recorder.record('transaction_read');
    recorder.record('document_write', 2);
    const result = await closeOperationalShiftEvent(input);
    return { event: normalizeEvent(result.eventId, result.event), patch: result.event };
  } catch (error) {
    if (error instanceof ShiftEventOperationalMutationError) {
      if (error.mutationCode === 'stale_revision') throw new EventDecisionError('conflict');
      if (error.mutationCode === 'not_found') throw new EventDecisionError('not_found');
      if (['not_allowed', 'scope_denied', 'not_ready'].includes(error.mutationCode)) throw new EventDecisionError('not_allowed');
    }
    throw error;
  }
}

export async function completeEventFollowUpTransaction(input: {
  eventId: string;
  expectedRevision: number;
}, recorder: EventOperationRecorder = NOOP_EVENT_OPERATION_RECORDER) {
  try {
    recorder.record('transaction_read');
    recorder.record('document_write', 2);
    const result = await completeOperationalEventFollowUp(input);
    return { event: normalizeEvent(result.eventId, result.event), patch: result.event };
  } catch (error) {
    if (error instanceof ShiftEventOperationalMutationError) {
      if (error.mutationCode === 'stale_revision') throw new EventDecisionError('conflict');
      if (error.mutationCode === 'not_found') throw new EventDecisionError('not_found');
      if (error.mutationCode === 'not_allowed' || error.mutationCode === 'scope_denied') throw new EventDecisionError('not_allowed');
    }
    throw error;
  }
}
