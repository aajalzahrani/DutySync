'use strict';

// Educator Hub's server-authorized, date-bounded read model for the existing
// Education 9D coverage selector. Never return raw Firestore documents.
const { periodLabelForDate } = require('./shiftEventMutation');
const { isEducation9DCode } = require('./shared/domain/scheduleCodes');
const { canonicalEmployeeId } = require('./employeeIdentity');

const COVERAGE_TYPES = Object.freeze(['cc', 'gc', 'admin', 'ambulatory']);
const ACTIVE_STATUSES = Object.freeze([
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
]);
const APPROVED_BOOKINGS = new Set(['approved', 'confirmed', 'accepted', 'completed']);
const REJECTED_BOOKINGS = new Set(['pending', 'rejected', 'cancelled', 'canceled', 'withdrawn', 'draft', 'deleted', 'confirmationsent']);
const LIMIT_EVENT = 120;
const LIMIT_BOOKING = 300;
const MAX_MEMBERS_PER_FIELD = 700;

const STAFF_FIELDS = Object.freeze([
  'employeeId', 'employeeIdNormalized', 'employeeName', 'rosterType',
  'area', 'areaLabel', 'category', 'categoryLabel', 'shift',
  'shiftCode', 'shiftLabel', 'date', 'isExcluded', 'adjustmentStatus',
]);
const ORIENTEE_FIELDS = Object.freeze([
  'employeeId', 'employeeIdNormalized', 'employeeName', 'rosterType',
  'sourceRosterType', 'sourceCoverageDocId', 'coverageDocumentId',
  'orienteeCode', 'trainerNumber', 'trainerScope', 'trainerRosterType',
  'trainerShift', 'targetArea', 'targetShift', 'sourceShift', 'date',
  'sourceSheetName', 'derivedTargetTrainerCode', 'targetResolutionType',
  'specialTargetCode', 'orienteeMetadataNumber', 'targetCategory',
  'targetDurationHours', 'orienteeUnassigned', 'shiftCode', 'shiftLabel',
]);
const TOTAL_FIELDS = Object.freeze([
  'ccDay', 'ccNight', 'gcDay', 'gcNight', 'erDay', 'erNight',
  'activePftClinic', 'activePrClinic', 'activeBronchoscopyClinic',
  'activeAmbulatoryClinic', 'racdCoordinator', 'educator9D',
]);
const LEAVE_CODES = Object.freeze({
  eidalfitr: 'EF', eidfitr: 'EF', eidholidayleave: 'EF',
  eidaladha: 'EA', eidadha: 'EA',
  annualleave: 'V', annual: 'V', annualvacation: 'V', vacation: 'V',
  nationalday: 'ND', national: 'ND',
  saudifoundationday: 'FD', saudifoundingday: 'FD', foundationday: 'FD', foundingday: 'FD',
  professionalleave: 'PL', marriageleave: 'ML',
  paternityleave: 'PTL', maternityleave: 'MTL', maternityextendedleave: 'MTEL',
  studyexaminationleave: 'EXL', studyleave: 'EXL', examleave: 'EXL',
  examinationleave: 'EXL', educationalday: 'EXL', stl: 'EXL',
  businessleave: 'BL', business: 'BL',
  hajjleave: 'HL', hajj: 'HL',
  unpaidleave: 'UL', unpaid: 'UL',
  deputationleave: 'DL', deputation: 'DL',
  ef: 'EF', ea: 'EA', v: 'V', nd: 'ND', fd: 'FD', pl: 'PL', ml: 'ML',
  ptl: 'PTL', mtl: 'MTL', mtel: 'MTEL', exl: 'EXL', bl: 'BL', hl: 'HL', ul: 'UL', dl: 'DL',
});

const text = (value, max = 200) => String(value == null ? '' : value).trim().slice(0, max);
const dateOk = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
function nextDate(dateKey, offset) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
function pick(record, keys) {
  const obj = record && typeof record === 'object' && !Array.isArray(record) ? record : {};
  const output = {};
  for (const key of keys) {
    const value = obj[key];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') output[key] = text(value, 250);
    else if (typeof value === 'boolean') output[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) output[key] = value;
  }
  return output;
}
function projectMembers(raw, keys, HttpsError) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_MEMBERS_PER_FIELD) {
    throw new HttpsError('resource-exhausted', 'Education coverage data exceeds the verified bounds.');
  }
  return raw.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpsError('unavailable', 'Education roster data is incomplete.');
    return pick(item, keys);
  });
}
function projectDocument(type, dateKey, snap, HttpsError) {
  const raw = snap.exists ? (snap.data() || {}) : {};
  const projected = { rosterType: type, date: dateKey, coverageDocumentId: `${dateKey}_${type}` };
  for (const key of TOTAL_FIELDS) {
    const value = typeof raw[key] === 'number' ? raw[key] : NaN;
    if (Number.isFinite(value) && value >= 0) projected[key] = value;
  }
  for (const field of ['onDutyStaffDay', 'onDutyStaffNight', 'coverageStaff']) {
    projected[field] = projectMembers(raw[field], STAFF_FIELDS, HttpsError);
  }
  projected.orienteeStaff = projectMembers(raw.orienteeStaff, ORIENTEE_FIELDS, HttpsError);
  return projected;
}
function normalizedId(value) {
  try { return canonicalEmployeeId(value); } catch { return ''; }
}
function relevantIds(docs) {
  const ids = new Set();
  for (const doc of docs) {
    for (const key of ['onDutyStaffDay', 'onDutyStaffNight', 'coverageStaff', 'orienteeStaff']) {
      for (const member of doc[key] || []) {
        const id = normalizedId(member.employeeIdNormalized || member.employeeId);
        if (id) ids.add(id);
      }
    }
  }
  return ids;
}
function ms(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis() || 0;
  if (value.seconds != null) return Number(value.seconds) * 1000;
  if (typeof value === 'number') return value;
  return Date.parse(String(value)) || 0;
}
function eventProjection(id, raw) {
  const start = text(raw.startDate, 20);
  // Authorize schedule impact, never disclose the reason for a colleague's absence.
  const sourceType = text(raw.eventType, 80);
  const absence = sourceType.endsWith('_leave') || sourceType === 'absence';
  const safeLabels = { code_change: 'Code Change', early_leave: 'Early Leave', late_coming: 'Late Coming', overtime: 'Overtime', time_owing: 'Time Owing' };
  return {
    id: text(id, 160),
    employeeId: text(raw.employeeId, 120),
    employeeIdNormalized: normalizedId(raw.employeeIdNormalized || raw.employeeId),
    employeeName: text(raw.employeeName || 'Employee', 180),
    eventType: absence ? 'absence' : sourceType,
    eventTypeLabel: absence ? 'Unavailable' : (safeLabels[sourceType] || 'Event'),
    status: text(raw.status, 100),
    startDate: start,
    endDate: text(raw.endDate || start, 20),
    affectedDates: Array.isArray(raw.affectedDates) ? raw.affectedDates.map((d) => text(d, 20)).filter(dateOk) : [],
    shift: text(raw.shift, 25).toLowerCase(),
    area: text(raw.area, 100).toLowerCase(),
    originalShiftCode: absence ? '' : text(raw.originalShiftCode, 80),
    newShiftCode: absence ? '' : text(raw.newShiftCode, 80),
    code: absence ? '' : text(raw.code, 80),
    hours: Number.isFinite(Number(raw.hours)) ? Number(raw.hours) : 0,
    codeChangeSequence: Math.max(0, Number(raw.codeChangeSequence) || 0),
    createdAt: ms(raw.createdAt) ? new Date(ms(raw.createdAt)).toISOString() : null,
  };
}
function approvedStatus(value) {
  const status = text(value, 100).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!status || REJECTED_BOOKINGS.has(status)) return false;
  return APPROVED_BOOKINGS.has(status);
}
function normalizeDate(value) {
  if (!value) return '';
  if (typeof value === 'string') return text(value, 20).slice(0, 10);
  if (typeof value.toDate === 'function') return value.toDate().toISOString().slice(0, 10);
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}
function normalizeShift(value) {
  const input = text(value, 30).toLowerCase();
  return input === 'day' || input === 'd' ? 'day' : input === 'night' || input === 'n' ? 'night' : '';
}
function normalizeArea(value) {
  const area = text(value, 100).toLowerCase();
  if (area === 'critical_care' || area === 'critical care') return 'cc';
  if (area === 'general_care' || area === 'general care') return 'gc';
  if (area === 'clinic' || area === 'clinics' || area === 'amb') return 'ambulatory';
  return area;
}
function bookingProjection(id, raw, dateKey, allowedIds, HttpsError = Error) {
  if (!approvedStatus(raw.status)) return [];
  const employeeId = text(raw.employeeId || raw.targetEmployeeId, 120);
  const canonical = normalizedId(raw.employeeIdNormalized || employeeId);
  if (!canonical || !allowedIds.has(canonical)) return [];
  const segments = Array.isArray(raw.segments) ? raw.segments : Array.isArray(raw.vacationDetails) ? raw.vacationDetails : [];
  if (segments.length > 48) throw new HttpsError('resource-exhausted', 'Education booking data exceeds the verified bounds.');
  const impacts = [];
  segments.forEach((part, index) => {
    const leave = text(part?.vacationType || part?.type || raw.vacationType || raw.requestType, 100);
    const code = LEAVE_CODES[leave.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '')];
    const start = normalizeDate(part?.from || part?.startDate || raw.startDate || raw.from);
    const end = normalizeDate(part?.to || part?.endDate || raw.endDate || raw.to || part?.from || part?.startDate);
    if (!code || !dateOk(start) || !dateOk(end) || dateKey < start || dateKey > end) return;
    impacts.push({
      id: `booking_${id}_${index}`, employeeId, employeeIdNormalized: canonical,
      employeeName: text(raw.employeeName || raw.employee || raw.fullName || 'Employee', 180),
      // The existing Coverage selector consumes 'absence', not 'booking_leave'.
      // Keep the private leave subtype/code out of the read model.
      eventType: 'absence', eventTypeLabel: 'Unavailable', status: 'operation_closed',
      startDate: start, endDate: end, affectedDates: [dateKey],
      shift: normalizeShift(part.shift || part.shiftType || raw.shift),
      area: normalizeArea(raw.area || raw.rosterType || raw.scheduleArea),
      originalShiftCode: '', newShiftCode: '', code: '', hours: 0,
    });
  });
  return impacts;
}
function education9DCode(value) {
  return isEducation9DCode(value);
}
function isEventRelevant(event, ids) {
  if (event.employeeIdNormalized && ids.has(event.employeeIdNormalized)) return true;
  // An eligible 9D overtime source may not yet be present in the imported roster.
  return ['overtime', 'time_owing'].includes(event.eventType) && education9DCode(event.code || event.newShiftCode);
}

async function loadEducationCoverageSnapshot({ db, todayDateKey, HttpsError, dutyView }) {
  const collection = dutyView ? dutyView.collection : name => db.collection(name);
  const get = dutyView ? dutyView.get : ref => ref.get();
  if (!dateOk(todayDateKey)) throw new HttpsError('failed-precondition', 'Education date is unavailable.');
  const dates = [todayDateKey, nextDate(todayDateKey, 1), nextDate(todayDateKey, 2)];
  const docsByDate = {};
  const impactMap = {};
  const availabilityByDate = {};
  const uniqueBookingLabels = Array.from(new Set(dates.map(periodLabelForDate)));
  const [coverageSnaps, settingsSnap, bookingSnaps, eventSnaps] = await Promise.all([
    Promise.all(dates.flatMap((date) => COVERAGE_TYPES.map((type) => get(collection('rosterDailyCoverage').doc(`${date}_${type}`))))),
    get(collection('settings').doc('coverage')),
    Promise.all(uniqueBookingLabels.map((label) => get(collection('bookings').where('periodLabels', 'array-contains', label).limit(LIMIT_BOOKING + 1)))),
    // Single-field array index already used by the application. Filter status
    // only AFTER enforcing the entire result bound; never truncate evidence.
    Promise.all(dates.map((date) => get(collection('shiftEvents').where('affectedDates', 'array-contains', date).limit(LIMIT_EVENT + 1)))),
  ]);
  const bookings = new Map();
  bookingSnaps.forEach((snap) => {
    if (snap.size > LIMIT_BOOKING) throw new HttpsError('resource-exhausted', 'Education coverage booking data exceeds the verified bounds.');
    snap.docs.forEach((entry) => bookings.set(entry.id, entry.data() || {}));
  });
  dates.forEach((date, index) => {
    const snaps = coverageSnaps.slice(index * COVERAGE_TYPES.length, (index + 1) * COVERAGE_TYPES.length);
    const available = snaps.some((snap) => snap.exists);
    for (const snap of snaps.filter((item) => item.exists)) {
      const raw = snap.data() || {};
      if (!['onDutyStaffDay', 'onDutyStaffNight', 'coverageStaff', 'orienteeStaff'].every((field) => Array.isArray(raw[field]))) {
        throw new HttpsError('unavailable', 'Education roster data is incomplete.');
      }
    }
    availabilityByDate[date] = available;
    if (!available && index === 0) {
      throw new HttpsError('unavailable', 'Education coverage has no verified roster data for today.');
    }
    const docs = COVERAGE_TYPES.map((type, n) => projectDocument(type, date, snaps[n], HttpsError));
    const ids = relevantIds(docs);
    docsByDate[date] = docs;
    const eventSnap = eventSnaps[index];
    if (eventSnap.size > LIMIT_EVENT) throw new HttpsError('resource-exhausted', 'Education coverage events exceed the verified bounds.');
    const events = eventSnap.docs.filter((entry) => ACTIVE_STATUSES.includes((entry.data() || {}).status)).map((entry) => eventProjection(entry.id, entry.data() || {}))
      .filter((event) => isEventRelevant(event, ids));
    const bookingImpacts = [];
    for (const [bookingId, raw] of bookings) bookingImpacts.push(...bookingProjection(bookingId, raw, date, ids, HttpsError));
    impactMap[date] = [...events, ...bookingImpacts];
  });
  const rawSettings = settingsSnap.exists ? settingsSnap.data() || {} : {};
  const count = rawSettings.education?.educator9DIdealCount ?? rawSettings.educator9DIdealCount;
  const verifiedCount = typeof count === 'number' ? count : NaN;
  const settings = Number.isFinite(verifiedCount) && verifiedCount >= 0
    ? { education: { educator9DIdealCount: verifiedCount }, educator9DIdealCount: verifiedCount }
    : {};
  const result = { contextDateKey: todayDateKey, docsByDate, impactMap, availabilityByDate, settings };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 2 * 1024 * 1024) throw new HttpsError('resource-exhausted', 'Education coverage exceeds the verified response bounds.');
  return result;
}

module.exports = { loadEducationCoverageSnapshot, _tested: {
  projectDocument, eventProjection, bookingProjection, approvedStatus, education9DCode, relevantIds,
} };
