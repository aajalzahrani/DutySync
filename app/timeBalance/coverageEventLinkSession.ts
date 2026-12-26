export type CoverageEventLinkResult = Readonly<{
  claimId: string;
  eventId: string;
  eventRevision: number;
}>;

let pendingCoverageEventLink: CoverageEventLinkResult | null = null;

export function publishCoverageEventLinkResult(result: CoverageEventLinkResult) {
  const claimId = String(result?.claimId || '').trim();
  const eventId = String(result?.eventId || '').trim();
  if (!claimId || !eventId) return;
  pendingCoverageEventLink = {
    claimId,
    eventId,
    eventRevision: Math.max(1, Number(result?.eventRevision) || 1),
  };
}

export function consumeCoverageEventLinkResult() {
  const result = pendingCoverageEventLink;
  pendingCoverageEventLink = null;
  return result;
}

export function clearCoverageEventLinkResult() {
  pendingCoverageEventLink = null;
}
