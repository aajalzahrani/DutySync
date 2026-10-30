/**
 * B-first pending workflow pagination, with an exhaustive legacy fallback.
 *
 * The recent lane is a query PERFORMANCE HINT, not an authority filter.
 * Every record outside it (including 14->15 night shifts, linked coverage,
 * or missing endDate) remains reachable in the original server query.
 * No client-side administrative closure is inferred from a date or status.
 */
import type { ShiftEvent } from './eventTypes';
import type {
  EventPaginationState,
  PendingQueryLane,
} from './eventQueryPagination';

export type PendingFeedPage = {
  events: ShiftEvent[];
  pagination: EventPaginationState;
  canLoadMore: boolean;
};

export type ProgressivePendingInput = {
  previousPagination?: EventPaginationState | null;
  knownEventIds?: string[];
  pageSize: number;
  maxPages: number;
  load: (lane: PendingQueryLane, pagination: EventPaginationState | null) => Promise<PendingFeedPage>;
  select: (events: ShiftEvent[]) => Promise<ShiftEvent[]>;
};

export async function loadProgressivePendingFeed(input: ProgressivePendingInput): Promise<PendingFeedPage> {
  if (!Number.isInteger(input.pageSize) || input.pageSize < 1 || input.pageSize > 100
    || !Number.isInteger(input.maxPages) || input.maxPages < 1 || input.maxPages > 5) {
    throw new Error('PENDING_PAGINATION_LIMIT_INVALID');
  }
  let lane: PendingQueryLane = input.previousPagination?.pendingLane === 'all' ? 'all' : 'recent';
  let pagination: EventPaginationState | null = input.previousPagination?.pendingLane === lane
    ? input.previousPagination : null;
  let canLoadMore = true;
  const seen = new Set(input.knownEventIds || []);
  const visible: ShiftEvent[] = [];

  for (let page = 0; page < input.maxPages && canLoadMore && visible.length < input.pageSize; page++) {
    let result: PendingFeedPage;
    try {
      result = await input.load(lane, pagination);
    } catch (error) {
      // A newly installed client must not make Needs Action unusable while
      // the corresponding composite indexes are being built. Retry only a
      // verifiable missing-index error; permission failures remain errors.
      const code = String((error as { code?: unknown })?.code || '');
      const message = String((error as { message?: unknown })?.message || '');
      if (lane === 'recent' && code.includes('failed-precondition') && /index/i.test(message)) {
        lane = 'all';
        pagination = { streams: {}, pendingLane: 'all' };
        continue;
      }
      throw error;
    }
    if (!result || !result.pagination || !result.pagination.streams || !Array.isArray(result.events)) {
      throw new Error('PENDING_QUERY_RESPONSE_INVALID');
    }
    const verified = await input.select(result.events);
    for (const event of verified) {
      if (!event?.id || seen.has(event.id)) continue;
      seen.add(event.id);
      visible.push(event);
    }
    if (lane === 'recent' && !result.canLoadMore) {
      // Exhaustion of a fast lane is not proof that no actionable Events
      // remain. Switch to the full legacy stream; never hide old unsealed A.
      lane = 'all';
      pagination = { streams: {}, pendingLane: 'all' };
      canLoadMore = true;
      // Avoid wasting a second query when the first lane already supplied
      // useful actions. Legacy results remain one Load-more away.
      if (visible.length) break;
    } else {
      pagination = { ...result.pagination, pendingLane: lane };
      canLoadMore = result.canLoadMore;
    }
  }
  return {
    events: visible,
    pagination: pagination || { streams: {}, pendingLane: lane },
    canLoadMore,
  };
}
