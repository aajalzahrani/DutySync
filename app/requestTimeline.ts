export type RequestTimelineEvent = {
  step: string;
  label: string;
  at?: any;
  by?: string;
  note?: string;
};

export function makeTimelineEvent(step: string, label: string, by?: string, note?: string): RequestTimelineEvent {
  return {
    step,
    label,
    by: by || '',
    note: note || '',
    at: new Date().toISOString(),
  };
}

export function buildRequestTimeline(request: any): RequestTimelineEvent[] {
  const existing = Array.isArray(request?.timeline)
    ? request.timeline.filter((item: any) => item && item.step && item.label)
    : [];

  if (existing.length) return existing;

  const timeline: RequestTimelineEvent[] = [];
  const createdAt = request?.createdAt || request?.submittedOn || request?.submittedAt;
  const status = String(request?.status || 'Pending');
  const lower = status.toLowerCase();

  timeline.push({
    step: 'submitted',
    label: 'Submitted',
    at: createdAt || null,
    by: request?.employeeName || request?.employeeId || '',
  });

  if (lower.includes('pending')) {
    timeline.push({
      step: 'operation_review',
      label: 'Operation Review',
      at: null,
      by: '',
    });
    return timeline;
  }

  if (lower.includes('approved')) {
    timeline.push({
      step: 'approved',
      label: 'Approved',
      at: request?.decisionDate || request?.updatedAt || null,
      by: request?.decisionBy || 'Operation',
    });
    return timeline;
  }

  if (lower.includes('rejected')) {
    timeline.push({
      step: 'rejected',
      label: 'Rejected',
      at: request?.decisionDate || request?.updatedAt || null,
      by: request?.decisionBy || 'Operation',
      note: request?.rejectionReason || '',
    });
    return timeline;
  }

  timeline.push({
    step: 'updated',
    label: status,
    at: request?.updatedAt || null,
    by: request?.decisionBy || '',
  });

  return timeline;
}
