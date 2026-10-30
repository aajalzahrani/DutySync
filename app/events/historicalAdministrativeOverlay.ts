/**
 * Verified, bounded read-only History overlay for operational Events.
 * The canonical Event remains unmodified so Roster/Calendar/Time Balance
 * projections and historical approval records cannot be rewritten by display.
 * Missing/stale/invalid authorization never silently labels an Event Closed.
 */
import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import type { ShiftEvent } from './eventTypes';

export const ADMINISTRATIVE_OVERLAY_READ_LIMIT = 30;
export type AdministrativeClosureState = NonNullable<ShiftEvent['administrativeClosureState']>;

type ReadResult = {
  ok: boolean;
  checked: number;
  closures: Record<string, AdministrativeClosureState>;
};

export function applyAdministrativeClosureStates(
  events: ShiftEvent[],
  states: Record<string, AdministrativeClosureState>,
): ShiftEvent[] {
  return events.map((item) => {
    const state = Object.prototype.hasOwnProperty.call(states, item.id) ? states[item.id] : undefined;
    // This is a per-request fresh check. Never retain an outdated overlay.
    const { administrativeClosureState: _previous, ...canonical } = item;
    return state === 'closed' || state === 'review_required'
      ? { ...canonical, administrativeClosureState: state }
      : canonical as ShiftEvent;
  });
}

export async function loadAdministrativeClosureStates(
  events: ShiftEvent[],
): Promise<ShiftEvent[]> {
  if (!events.length) return events;
  const ids = Array.from(new Set(events.map((row) => row.id)));
  if (ids.some(id => !/^[a-zA-Z0-9_-]{1,180}$/.test(id))) {
    throw new Error('EVENT_ID_INVALID');
  }
  const callable = httpsCallable<{eventIds: string[]}, ReadResult>(
    cloudFunctions, 'readShiftEventAdministrativeClosures',
  );
  const states: Record<string, AdministrativeClosureState> = {};
  // Sequential, bounded calls avoid exploding reads when many old A Events
  // share a legacy Needs Action status. No implicit retries on uncertainty.
  for (let start = 0; start < ids.length; start += ADMINISTRATIVE_OVERLAY_READ_LIMIT) {
    const batch = ids.slice(start, start + ADMINISTRATIVE_OVERLAY_READ_LIMIT);
    const response = (await callable({eventIds: batch})).data;
    if (!response || response.ok !== true || response.checked !== batch.length
      || !response.closures || typeof response.closures !== 'object') {
      throw new Error('EVENT_CLOSURE_READ_UNVERIFIED');
    }
    for (const [id, state] of Object.entries(response.closures)) {
      if (!batch.includes(id) || (state !== 'closed' && state !== 'review_required')) {
        throw new Error('EVENT_CLOSURE_READ_UNVERIFIED');
      }
      states[id] = state;
    }
  }
  return applyAdministrativeClosureStates(events, states);
}
