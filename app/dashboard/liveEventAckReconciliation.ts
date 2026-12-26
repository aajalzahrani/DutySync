import type { DashboardEventImpact } from './coverage/coverageTypes';

export type DashboardPendingEventAck = Readonly<{
  impact: DashboardEventImpact;
  revision: number;
}>;
export type DashboardPendingDateAcks = Readonly<Record<string, DashboardPendingEventAck>>;

function eventRevision(event: DashboardEventImpact) {
  return Math.max(0, Number(event.operationalRevision) || 0);
}

export function upsertCommittedImpact(
  current: readonly DashboardEventImpact[],
  impact: DashboardEventImpact,
  applies: boolean,
): DashboardEventImpact[] {
  const withoutPrevious = current.filter((item) => item.id !== impact.id);
  return applies ? [...withoutPrevious, impact] : withoutPrevious;
}

/**
 * Server snapshots can arrive from a stale local Firestore cache after the
 * callable ACK. Preserve a newer acknowledged revision until an authoritative
 * server snapshot catches up. Reconcile independently for each affected date.
 */
export function reconcileServerEventImpacts(input: Readonly<{
  date: string;
  serverEvents: readonly DashboardEventImpact[];
  pending: DashboardPendingDateAcks;
  fromCache: boolean;
  applies: (event: DashboardEventImpact, date: string) => boolean;
}>) {
  const remaining: Record<string, DashboardPendingEventAck> = {};
  const byId = new Map(input.serverEvents.map((event) => [event.id, event]));
  for (const [eventId, ack] of Object.entries(input.pending)) {
    const serverEvent = byId.get(eventId);
    if (!input.fromCache && serverEvent && eventRevision(serverEvent) >= ack.revision) {
      continue;
    }
    // An amended/cancelled Event has left the old date's active query.
    if (!input.fromCache && !serverEvent && !input.applies(ack.impact, input.date)) {
      continue;
    }
    remaining[eventId] = ack;
    byId.delete(eventId);
    if (input.applies(ack.impact, input.date)) byId.set(eventId, ack.impact);
  }
  return {
    impacts: [...byId.values()],
    pending: remaining,
  };
}
