/**
 * In-process, server-ACK-only invalidation for coverage screens.
 * Never cache Event contents or persist them in storage: changing the signed-in
 * or View As identity must not replay another viewer's Event data.
 */
export type CommittedShiftEventSignal = Readonly<{
  eventId: string;
  revision: number;
  event: Record<string, unknown>;
  sequence: number;
  coverageProjection?: unknown;
  coverageProjectionRequestElapsedMs?: number;
}>;

type Listener = (signal: CommittedShiftEventSignal) => void;
const listeners = new Set<Listener>();
let latestSequence = 0;

export function currentShiftEventCommitSequence() {
  return latestSequence;
}

export function subscribeToCommittedShiftEvents(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Call only after mutateShiftEventOperational returns its authoritative OK. */
export function publishCommittedShiftEvent(input: {
  eventId: string;
  revision: number;
  event: Record<string, unknown>;
  coverageProjection?: unknown;
  coverageProjectionRequestElapsedMs?: number;
}) {
  const eventId = String(input.eventId || '').trim();
  if (!eventId || !input.event || typeof input.event !== 'object') return;
  const signal: CommittedShiftEventSignal = {
    eventId,
    revision: Math.max(1, Number(input.revision) || 1),
    event: input.event,
    sequence: ++latestSequence,
    ...(input.coverageProjection ? { coverageProjection: input.coverageProjection } : {}),
    ...(Number.isFinite(input.coverageProjectionRequestElapsedMs) ? {coverageProjectionRequestElapsedMs:Math.max(0,input.coverageProjectionRequestElapsedMs!)} : {}),
  };
  // The save must remain successful even if an optional UI subscriber fails.
  for (const listener of [...listeners]) {
    try { listener(signal); }
    catch { console.warn('Event coverage update could not be delivered locally.'); }
  }
}
