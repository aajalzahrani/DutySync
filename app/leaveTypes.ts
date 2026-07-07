export const BOOKING_LEAVE_TYPES = [
  'Eid AlFitr',
  'Eid Aladha',
  'Annual Leave',
  'National Day',
  'Saudi Foundation Day',
  'Professional Leave',
  'Marriage Leave',
  'Paternity Leave',
  'Maternity Leave',
  'Maternity Extended Leave',
  'Study Examination Leave',
  'Business Leave',
  'Hajj Leave',
  'Unpaid Leave',
  'Deputation Leave',
] as const;

export type BookingLeaveType = typeof BOOKING_LEAVE_TYPES[number];

const LEAVE_ABBREVIATIONS: Record<BookingLeaveType, string> = {
  'Eid AlFitr': 'EF',
  'Eid Aladha': 'EA',
  'Annual Leave': 'V',
  'National Day': 'ND',
  'Saudi Foundation Day': 'FD',
  'Professional Leave': 'PL',
  'Marriage Leave': 'ML',
  'Paternity Leave': 'PTL',
  'Maternity Leave': 'MTL',
  'Maternity Extended Leave': 'MTEL',
  'Study Examination Leave': 'EXL',
  'Business Leave': 'BL',
  'Hajj Leave': 'HL',
  'Unpaid Leave': 'UL',
  'Deputation Leave': 'DL',
};

const NORMALIZED_LEAVE_LOOKUP = new Map<string, BookingLeaveType>();

BOOKING_LEAVE_TYPES.forEach((type) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(type), type);
});

[
  ['eid fitr', 'Eid AlFitr'],
  ['eid al fitr', 'Eid AlFitr'],
  ['eid alfitr', 'Eid AlFitr'],
  ['eid holiday leave', 'Eid AlFitr'],
  ['eid adha', 'Eid Aladha'],
  ['eid al adha', 'Eid Aladha'],
  ['eid aladha', 'Eid Aladha'],
  ['annual', 'Annual Leave'],
  ['annual vacation', 'Annual Leave'],
  ['vacation', 'Annual Leave'],
  ['national', 'National Day'],
  ['founding day', 'Saudi Foundation Day'],
  ['foundation day', 'Saudi Foundation Day'],
  ['saudi founding day', 'Saudi Foundation Day'],
  ['study leave', 'Study Examination Leave'],
  ['exam leave', 'Study Examination Leave'],
  ['examination leave', 'Study Examination Leave'],
  ['educational day', 'Study Examination Leave'],
  ['unpaid', 'Unpaid Leave'],
  ['unpaid leave', 'Unpaid Leave'],
  ['deputation', 'Deputation Leave'],
  ['business', 'Business Leave'],
  ['hajj', 'Hajj Leave'],
].forEach(([alias, official]) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(alias), official as BookingLeaveType);
});

Object.entries(LEAVE_ABBREVIATIONS).forEach(([type, code]) => {
  NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey(code), type as BookingLeaveType);
});
NORMALIZED_LEAVE_LOOKUP.set(normalizeLeaveKey('STL'), 'Study Examination Leave');

export const MISSING_BOOKING_LEAVE_ABBREVIATIONS = BOOKING_LEAVE_TYPES.filter((type) => !LEAVE_ABBREVIATIONS[type]);

export function normalizeLeaveTypeName(value: any): BookingLeaveType | '' {
  const key = normalizeLeaveKey(value);
  return NORMALIZED_LEAVE_LOOKUP.get(key) || '';
}

export function getLeaveAbbreviation(value: any) {
  const official = normalizeLeaveTypeName(value);
  return official ? LEAVE_ABBREVIATIONS[official] : '';
}

export function isScheduleImpactingBookingLeave(value: any) {
  return Boolean(normalizeLeaveTypeName(value));
}

function normalizeLeaveKey(value: any) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}
