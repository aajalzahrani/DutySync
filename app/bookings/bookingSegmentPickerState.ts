export type BookingSegmentPickerField = 'from' | 'to';

export type BookingSegmentPickerTarget =
  | { kind: 'segment'; segmentId: string; field: BookingSegmentPickerField }
  | { kind: 'deadline' }
  | null;

export type BookingSegmentPickerAction =
  | { type: 'open-segment'; segmentId: string; field: BookingSegmentPickerField }
  | { type: 'open-deadline' }
  | { type: 'remove-segment'; segmentId: string }
  | { type: 'close' };

export function bookingSegmentPickerReducer(
  current: BookingSegmentPickerTarget,
  action: BookingSegmentPickerAction,
): BookingSegmentPickerTarget {
  switch (action.type) {
    case 'open-segment':
      return { kind: 'segment', segmentId: action.segmentId, field: action.field };
    case 'open-deadline':
      return { kind: 'deadline' };
    case 'remove-segment':
      return current?.kind === 'segment' && current.segmentId === action.segmentId ? null : current;
    case 'close':
      return null;
    default:
      return current;
  }
}

export function isBookingSegmentPickerActive(
  current: BookingSegmentPickerTarget,
  segmentId: string,
  field: BookingSegmentPickerField,
) {
  return current?.kind === 'segment' && current.segmentId === segmentId && current.field === field;
}

export function createBookingSegmentId(sequence: number) {
  return `vacation-segment-${sequence}`;
}
