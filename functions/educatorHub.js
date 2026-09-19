'use strict';

const crypto = require('crypto');
const { findUniqueTrainerMatch, resolveTargetContext } = require('./orienteeMatching');
const { isOrienteeCode, resolveOrienteeTrainerTarget } = require('./shared/domain/scheduleCodes');
const viewAsConfig = require('./shared/viewAsConfig.json');
const { TRAINER_REVIEW_LIST_LIMIT, trainerItemsRef, trainerReviewItemRef, trainerReviewProjectionId, writeTrainerReviewProjection } = require('./traineeReviewProjection');
const {
  TEMPLATE_VERSION,
  DOMAIN_ITEMS,
  ITEM_TO_DOMAIN,
  ALL_ITEM_ID_SET,
} = require('./educatorHubTemplateV1');

const HUB_ROOT_COLLECTION = 'educatorHub';
const HUB_ROOT_DOCUMENT = 'spotChecks';
const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 25;
const ON_DUTY_TRAINEE_LIMIT = 30;
const HISTORY_LIMIT = 10;
const MAX_TEXT = 4000;
const PRIVILEGED_EMPLOYEE_ID = '8994';
const WEEKEND_EDUCATOR_HUB_CODES = new Set(['DS', 'NS', 'AD', 'GDS', 'GNS', 'PD', 'PN', 'AN']);
const DUTY_CONTEXT_VERSION = 1;
const MY_SPOT_LIST_LIMIT = 40;
const SPOT_WORKFLOW_VERSION = 2;
const SPOT_PROGRESS_LIMIT = 80;
const SPOT_DELETE_REBUILD_LIMIT = 500;
const TRAINEE_EVENT_LIST_LIMIT = 500;
const TRAINEE_EVENT_DAY_LIMIT = 200;
const TRAINEE_EVENT_MAX_DAYS = 120;
const TRAINEE_EVENT_MAX_REPORT_PERIODS = 8;
const TRAINEE_EVENT_MAX_REPORT_DAYS = 366;
const TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT = 500;
const TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT = 5000;
const TRAINEE_EVENT_TYPES = Object.freeze({
  sick_leave: 'Sick Leave', emergency_leave: 'Emergency Leave', death_leave: 'Death Leave', absence: 'Absence',
  code_change: 'Code Change', early_leave: 'Early Leave', late_coming: 'Late Coming',
});
const TRAINEE_EVENT_UNAVAILABLE_TYPES = new Set(['sick_leave','emergency_leave','death_leave','absence']);
const TRAINEE_EVENT_SUPPORT_TYPES = new Set();
const TRAINEE_EVENT_TIMING_TYPES = new Set(['early_leave','late_coming']);
const ACTIVE_OPERATIONAL_EVENT_STATUSES = new Set([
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
const UNAVAILABLE_OPERATIONAL_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
const SUPPORT_OPERATIONAL_EVENT_TYPES = new Set(['overtime', 'time_owing']);
const OPERATIONAL_EVENT_LIMIT = 120;
const DUTY_OPERATIONAL_LOCK_LIMIT = 320;
const SPOT_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const SPOT_STATUS = Object.freeze({
  PENDING_TRAINEE: 'pending_trainee_review',
  PENDING_FINAL: 'pending_final_approval',
  FINALIZED: 'finalized',
});

function clean(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanEmail(value) {
  return clean(value, 320).toLowerCase();
}

const VIEW_AS_OWNER_EMAIL = cleanEmail(viewAsConfig.ownerEmail);
const VIEW_AS_READ_ACTIONS = new Set(['access','home','recent','search_orientee','duty_context','trainee','history','details','my_spot_list','my_spot_details','trainer_reviews_home','trainer_reviews_list','trainer_review_details','trainee_event_home','trainee_event_list','trainee_event_day_status','trainee_event_form_context','trainee_event_report','trainee_event_overview_report']);

function clampInteger(value, minimum, maximum, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(parsed)));
}

function isValidIsoDate(value) {
  const match = clean(value, 20).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function stableTraineeKey(directoryId) {
  const raw = clean(directoryId, 300);
  if (!raw) return '';
  return `t_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function traineeEventImpactKind(eventType) {
  const type = clean(eventType, 80).toLowerCase();
  if (TRAINEE_EVENT_UNAVAILABLE_TYPES.has(type)) return 'unavailable';
  if (type === 'code_change') return 'code_change';
  if (TRAINEE_EVENT_TIMING_TYPES.has(type)) return 'timing';
  if (TRAINEE_EVENT_SUPPORT_TYPES.has(type)) return 'support';
  return 'other';
}

function addIsoDays(dateKey, offset) {
  if (!isValidIsoDate(dateKey)) return '';
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(offset || 0)));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function isoDateDiffDays(startDate, endDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return -1;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86400000);
}

function elapsedTrainingMonths(startDate, asOfDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(asOfDate) || startDate > asOfDate) return 0;
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = asOfDate.split('-').map(Number);
  let months = (endYear - startYear) * 12 + (endMonth - startMonth);
  if (endDay < startDay) months -= 1;
  return clampInteger(months, 0, 240, 0);
}

function enumerateIsoDates(startDate, endDate, maximum = TRAINEE_EVENT_MAX_DAYS) {
  const diff = isoDateDiffDays(startDate, endDate);
  if (diff < 0 || diff + 1 > maximum) return [];
  return Array.from({ length: diff + 1 }, (_, index) => addIsoDays(startDate, index));
}

function deterministicTraineeEventId(actorUid, clientRequestId) {
  const raw = `${clean(actorUid, 200)}|${clean(clientRequestId, 200)}`;
  return `te_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function traineeEventCodeSuggestions(currentCode, sourceArea, sourceShift) {
  const code = clean(currentCode, 80).toUpperCase().replace(/\s+/g, '');
  const suggestions = new Set(code ? [code] : []);
  if (!code || !isOrienteeCode(code)) return Array.from(suggestions);
  const resolved = resolveOrienteeTrainerTarget({ orienteeCode: code, sourceRosterType: sourceArea, sourceShift });
  const number = clean(resolved?.trainerNumber, 20);
  if (number) {
    [`O${number}`, `OC${number}`, `OG${number}`, `ONC${number}`, `ONG${number}`].forEach((value) => suggestions.add(value));
  }
  return Array.from(suggestions).slice(0, 8);
}

function traineeEventDto(id, raw) {
  return {
    id: clean(id, 120),
    directoryId: clean(raw?.directoryId, 300),
    stableKey: clean(raw?.stableKey, 120),
    orienteeId: clean(raw?.orienteeId, 120),
    traineeName: clean(raw?.traineeName, 250),
    traineeEmail: cleanEmail(raw?.traineeEmail),
    eventType: clean(raw?.eventType, 80).toLowerCase(),
    eventTypeLabel: clean(raw?.eventTypeLabel, 120),
    impactKind: clean(raw?.impactKind, 40),
    status: clean(raw?.status, 40).toLowerCase() || 'active',
    startDate: clean(raw?.startDate, 20),
    endDate: clean(raw?.endDate, 20),
    durationDays: Math.max(1, Number(raw?.durationDays || 1)),
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((value) => clean(value, 20)).filter(Boolean) : [],
    originalShiftCode: clean(raw?.originalShiftCode, 80),
    newShiftCode: clean(raw?.newShiftCode, 80),
    shift: clean(raw?.shift, 40),
    newShift: clean(raw?.newShift, 40).toLowerCase(),
    area: clean(raw?.area, 80),
    code: clean(raw?.code, 80),
    hours: Math.max(0, Number(raw?.hours || 0)),
    reason: clean(raw?.reason, MAX_TEXT),
    notes: clean(raw?.notes, MAX_TEXT),
    createdAtMs: Math.max(0, Number(raw?.createdAtMs || 0)),
    createdByEmployeeId: clean(raw?.createdByEmployeeId, 120),
    createdByName: clean(raw?.createdByName, 250),
    updatedAtMs: Math.max(0, Number(raw?.updatedAtMs || 0)),
    updatedByEmployeeId: clean(raw?.updatedByEmployeeId, 120),
    updatedByName: clean(raw?.updatedByName, 250),
    cancelledAtMs: Math.max(0, Number(raw?.cancelledAtMs || 0)),
    cancelledByName: clean(raw?.cancelledByName, 250),
    revision: Math.max(1, Number(raw?.revision || 1)),
  };
}

function traineeEventMatchesIdentity(raw, values, canonicalEmployeeId) {
  const wanted = new Set((values || []).map((value) => clean(value, 320).toLowerCase()).filter(Boolean));
  const canonicalWanted = new Set((values || []).map((value) => normalizeEmployeeId(value, canonicalEmployeeId)).filter(Boolean));
  if (wanted.has(clean(raw?.directoryId, 300).toLowerCase())) return true;
  if (wanted.has(cleanEmail(raw?.traineeEmail))) return true;
  const eventOrienteeId = normalizeEmployeeId(raw?.orienteeId, canonicalEmployeeId);
  return !!eventOrienteeId && canonicalWanted.has(eventOrienteeId);
}

function primaryTraineeEvent(items) {
  const priority = { unavailable: 4, code_change: 3, timing: 2, support: 1, other: 0 };
  return [...(items || [])].sort((left, right) => {
    const leftPriority = priority[clean(left?.impactKind, 40)] || 0;
    const rightPriority = priority[clean(right?.impactKind, 40)] || 0;
    return rightPriority - leftPriority || Number(right?.updatedAtMs || right?.createdAtMs || 0) - Number(left?.updatedAtMs || left?.createdAtMs || 0);
  })[0] || null;
}

function applyTraineeEventsToDutySnapshot(snapshot, events, canonicalEmployeeId) {
  const trainees = (snapshot?.trainees || []).map((row) => {
    const matching = (events || []).filter((event) => event?.status === 'active' && traineeEventMatchesIdentity(event, [row?.employeeId, ...(row?.identities || []), row?.email], canonicalEmployeeId));
    const activeEvent = primaryTraineeEvent(matching);
    if (!activeEvent) return row;
    if (activeEvent.impactKind !== 'code_change' || !activeEvent.newShiftCode) return { ...row, activeTraineeEvent: activeEvent };
    const effectiveShift = ['day', 'night'].includes(clean(activeEvent.newShift, 40).toLowerCase())
      ? clean(activeEvent.newShift, 40).toLowerCase()
      : clean(row?.shift, 40).toLowerCase();
    return {
      ...row,
      shift: effectiveShift || row?.shift,
      shiftCode: activeEvent.newShiftCode,
      activeTraineeEvent: activeEvent,
      sourceMember: {
        ...(row?.sourceMember || {}),
        orienteeCode: activeEvent.newShiftCode,
        shiftCode: activeEvent.newShiftCode,
        code: activeEvent.newShiftCode,
        ...(effectiveShift ? { shift: effectiveShift, sourceShift: effectiveShift } : {}),
      },
    };
  });
  return { ...(snapshot || {}), trainees };
}

function deterministicSpotCheckId(actorUid, clientRequestId) {
  const raw = `${clean(actorUid, 200)}|${clean(clientRequestId, 200)}`;
  return `sc_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function historySortKey(submittedAtMs, spotCheckId) {
  const timestamp = String(Math.max(0, Math.trunc(Number(submittedAtMs) || 0))).padStart(13, '0');
  return `${timestamp}_${clean(spotCheckId, 120)}`;
}

function stableObject(value) {
  if (Array.isArray(value)) return value.map(stableObject);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value).sort().reduce((result, key) => {
    result[key] = stableObject(value[key]);
    return result;
  }, {});
}

function submitFingerprint(validated, payload) {
  const canonical = stableObject({
    templateVersion: TEMPLATE_VERSION,
    directoryId: validated.directoryId,
    dateKey: validated.dateKey,
    shift: clean(payload?.shift, 100),
    section: clean(payload?.section, 150),
    category: clean(payload?.category, 150),
    unit: clean(payload?.unit, 200),
    preceptorEmployeeId: clean(payload?.preceptorEmployeeId, 120),
    preceptorName: clean(payload?.preceptorName, 250),
    preceptorEmail: cleanEmail(payload?.preceptorEmail),
    workflowVersion: validated.workflowVersion,
    workloadHandled: validated.workloadHandled,
    workloadTotal: validated.workloadTotal,
    totalMonths: validated.totalMonths,
    level: validated.level,
    responses: validated.responses,
    additionalObservedActivity: clean(payload?.additionalObservedActivity, MAX_TEXT),
    educatorComments: clean(payload?.educatorComments, MAX_TEXT),
    assignments: clean(payload?.assignments, MAX_TEXT),
    preceptorRecommendations: clean(payload?.preceptorRecommendations, MAX_TEXT),
    precepteeReflectionStatus: clean(payload?.precepteeReflectionStatus, MAX_TEXT),
    decision: validated.decision,
  });
  return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

function normalizeEmployeeId(value, canonicalEmployeeId) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return '';
  }
}

function toMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value === 'number') return Number(value) || 0;
  if (value.seconds) return Number(value.seconds) * 1000;
  return Number(Date.parse(value)) || 0;
}

function toOrienteeDto(document) {
  const data = document?.data?.() || {};
  const profile = data.orienteeProfile || {};
  return {
    directoryId: clean(document?.id, 300),
    displayName: clean(data.displayName || profile.displayName || profile.emailDisplayName, 250),
    orienteeId: clean(data.orienteeId || profile.orienteeId || document?.id, 120),
    kfmcEmail: cleanEmail(data.kfmcEmail || profile.kfmcEmail || profile.email),
    level: clean(data.level || profile.level, 120),
    startDate: clean(data.startDate || profile.startDate, 20),
    finishDate: clean(data.finishDate || profile.finishDate, 20),
    orienteeActive: data.orienteeActive !== false,
  };
}

function coverageMemberCode(member) {
  return clean(member?.shiftCode || member?.code || member?.scheduleAssignment || member?.assignment, 80).toUpperCase();
}

function coverageMemberEmployeeId(member, canonicalEmployeeId) {
  return normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId || member?.id, canonicalEmployeeId);
}

function coverageArray(coverage, keys) {
  for (const key of keys) {
    if (Array.isArray(coverage?.[key])) return coverage[key];
  }
  return [];
}

function collectEducation9DIds(coverageDocs, canonicalEmployeeId, isEducation9DCode) {
  const ids = new Set();
  (coverageDocs || []).forEach((coverage) => {
    const lists = [
      ...coverageArray(coverage, ['onDutyStaffDay', 'dayStaff', 'staffDay', 'staff']),
      ...coverageArray(coverage, ['onDutyStaffNight', 'nightStaff', 'staffNight']),
      ...coverageArray(coverage, ['coverageStaff', 'educationStaff']),
    ];
    lists.forEach((member) => {
      if (!isEducation9DCode(coverageMemberCode(member))) return;
      const id = coverageMemberEmployeeId(member, canonicalEmployeeId);
      if (id) ids.add(id);
    });
  });
  return ids;
}

function coverageAreaKey(coverage) {
  const id = clean(coverage?.id, 120).toLowerCase();
  const match = id.match(/_(cc|gc|ambulatory|admin)$/);
  return match ? match[1] : clean(coverage?.rosterType || coverage?.area, 80).toLowerCase();
}

function coverageAreaLabel(areaKey) {
  const normalized = clean(areaKey, 80).toLowerCase();
  if (normalized === 'cc') return 'Critical Care';
  if (normalized === 'gc') return 'General Care';
  if (normalized === 'ambulatory') return 'Ambulatory';
  if (normalized === 'admin') return 'Admin';
  return clean(areaKey, 80);
}

function dutyIdentityCandidates(member) {
  return Array.from(new Set([
    member?.orienteeId,
    member?.employeeIdNormalized,
    member?.employeeId,
    member?.staffId,
    member?.badgeNumber,
    member?.id,
    member?.kfmcEmail,
    member?.email,
    member?.workEmail,
  ].map((value) => clean(value, 320).toLowerCase()).filter(Boolean)));
}

function dutyPrimaryIdentity(member) {
  return clean(
    member?.orienteeId
      || member?.employeeIdNormalized
      || member?.employeeId
      || member?.staffId
      || member?.badgeNumber
      || member?.id,
    120,
  );
}

function dutyDisplayName(member) {
  return clean(member?.orienteeName || member?.traineeName || member?.fullName || member?.employeeName || member?.displayName || member?.name, 250);
}

function dutyEmail(member) {
  return cleanEmail(member?.kfmcEmail || member?.email || member?.workEmail || member?.staffProfile?.email);
}

function normalizeDutyShift(value) {
  const normalized = clean(value, 80).toLowerCase();
  if (normalized === 'night' || normalized === 'night shift') return 'Night';
  if (normalized === 'day' || normalized === 'day shift') return 'Day';
  return '';
}

function shiftFromStaffCode(member) {
  const code = coverageMemberCode(member);
  if (/^N/.test(code)) return 'Night';
  if (/^D/.test(code) || /^9D\d+$/.test(code)) return 'Day';
  return '';
}

function orienteeDutyShift(member) {
  const explicit = normalizeDutyShift(member?.sourceShift || member?.shift || member?.selectedShift);
  if (explicit) return explicit;
  const target = normalizeDutyShift(member?.targetShift);
  if (target) return target;
  const code = coverageMemberCode(member) || clean(member?.orienteeCode, 80).toUpperCase();
  if (/^(ONC|ONG|OCN|OGN)/.test(code)) return 'Night';
  if (/^(OC|OG)/.test(code)) return 'Day';
  return '';
}

function explicitPreceptor(member) {
  const nested = member?.preceptor && typeof member.preceptor === 'object'
    ? member.preceptor
    : member?.trainer && typeof member.trainer === 'object'
      ? member.trainer
      : {};
  return {
    employeeId: clean(member?.preceptorEmployeeId || member?.trainerEmployeeId || member?.preceptorId || member?.trainerId || nested?.employeeIdNormalized || nested?.employeeId || nested?.id, 120),
    displayName: clean(member?.preceptorName || member?.trainerName || nested?.fullName || nested?.employeeName || nested?.name, 250),
    email: cleanEmail(member?.preceptorEmail || member?.trainerEmail || nested?.email || nested?.workEmail),
  };
}

function dutySection(member, coverage) {
  const explicit = clean(member?.section || member?.service || member?.department, 150);
  if (explicit) return explicit;
  const area = clean(member?.targetArea || member?.sourceRosterType || member?.rosterType || coverageAreaKey(coverage), 80);
  return coverageAreaLabel(area);
}

function dutyUnit(member) {
  const explicit = clean(member?.unit || member?.location || member?.subArea || member?.bedArea, 200);
  if (explicit) return explicit;
  const area = clean(member?.area, 200);
  if (!area) return '';
  const normalized = area.toLowerCase().replace(/[ _-]+/g, '');
  if (['cc', 'criticalcare', 'gc', 'generalcare', 'ambulatory', 'admin', 'education'].includes(normalized)) return '';
  return area;
}

function orienteeRowsForCoverage(coverage) {
  return coverageArray(coverage, ['orienteeStaff']).map((member) => {
    const employeeId = dutyPrimaryIdentity(member);
    const preceptor = explicitPreceptor(member);
    return {
      employeeId,
      identities: dutyIdentityCandidates(member),
      displayName: dutyDisplayName(member) || employeeId,
      email: dutyEmail(member),
      shift: orienteeDutyShift(member),
      section: dutySection(member, coverage),
      category: clean(member?.targetCategory || member?.category || member?.assignmentCategory || member?.coverageCategory, 150),
      unit: dutyUnit(member),
      shiftCode: clean(member?.orienteeCode || coverageMemberCode(member), 80),
      preceptorEmployeeId: preceptor.employeeId,
      preceptorName: preceptor.displayName,
      preceptorEmail: preceptor.email,
      sourceMember: member,
      coverageArea: coverageAreaKey(coverage),
    };
  }).filter((row) => row.employeeId);
}

function staffRowsForCoverage(coverage) {
  const rows = [];
  const append = (members, forcedShift) => {
    (members || []).forEach((member) => {
      const employeeId = dutyPrimaryIdentity(member);
      if (!employeeId) return;
      rows.push({
        employeeId,
        identities: dutyIdentityCandidates(member),
        displayName: dutyDisplayName(member) || employeeId,
        email: dutyEmail(member),
        shift: forcedShift || normalizeDutyShift(member?.shift || member?.sourceShift || member?.selectedShift) || shiftFromStaffCode(member),
        section: dutySection(member, coverage),
        category: clean(member?.category || member?.assignmentCategory || member?.coverageCategory, 150),
        unit: dutyUnit(member),
        shiftCode: coverageMemberCode(member),
        sourceMember: member,
        coverageArea: coverageAreaKey(coverage),
      });
    });
  };
  append(coverageArray(coverage, ['onDutyStaffDay']), 'Day');
  append(coverageArray(coverage, ['onDutyStaffNight']), 'Night');
  append(coverageArray(coverage, ['coverageStaff']), '');
  append(coverageArray(coverage, ['allShiftStaff']), '');
  return rows;
}

function uniqueStrings(values) {
  return Array.from(new Set((values || []).map((value) => clean(value, 200)).filter(Boolean)));
}

function dedupeRows(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    const identity = clean(row?.employeeId, 120).toLowerCase();
    if (!identity) return;
    const key = [identity, clean(row?.shift, 80), clean(row?.section, 150), clean(row?.unit, 200)].join('|');
    if (!map.has(key)) map.set(key, row);
  });
  return Array.from(map.values());
}

function buildDutyRosterSnapshot(coverageDocs) {
  return {
    trainees: dedupeRows((coverageDocs || []).flatMap(orienteeRowsForCoverage)),
    staff: dedupeRows((coverageDocs || []).flatMap(staffRowsForCoverage)),
  };
}

function operationalLockShift(value) {
  const shift = clean(value, 40).toLowerCase();
  if (shift === 'night' || shift === 'n') return 'Night';
  if (shift === 'day' || shift === 'd') return 'Day';
  return '';
}

function operationalLockArea(value) {
  const area = clean(value, 80).toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  return area;
}

function applyOperationalLocksToDutySnapshot(snapshot, locks, canonicalEmployeeId) {
  let staff = Array.isArray(snapshot?.staff) ? snapshot.staff.map((row) => ({ ...row })) : [];
  const trainees = Array.isArray(snapshot?.trainees) ? snapshot.trainees.map((row) => ({ ...row })) : [];
  const normalizedLocks = (locks || [])
    .filter((lock) => clean(lock?.kind, 40).toLowerCase() === 'employee')
    .map((lock) => ({
      employeeId: normalizeEmployeeId(lock?.employeeIdNormalized, canonicalEmployeeId),
      shift: operationalLockShift(lock?.shift),
      reservedCode: clean(lock?.reservedCode, 80).toUpperCase(),
      reservedGroup: operationalLockArea(lock?.reservedGroup),
      removeEventId: clean(lock?.removeEventId, 180),
      conflicted: lock?.conflicted === true,
    }))
    .filter((lock) => lock.employeeId && lock.shift);

  for (const lock of normalizedLocks) {
    const index = staff.findIndex((row) => {
      const rowId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
      return rowId && rowId === lock.employeeId && clean(row?.shift, 40) === lock.shift;
    });
    if (index < 0) continue; // Never synthesize a trainer identity from a lock alone.
    if (lock.conflicted || lock.removeEventId || !lock.reservedCode) {
      staff.splice(index, 1); // Fail closed for unavailable/conflicted operational state.
      continue;
    }
    const current = staff[index];
    const nextArea = lock.reservedGroup || current.coverageArea || current.category;
    const sourceMember = {
      ...(current.sourceMember || {}),
      employeeId: current.employeeId,
      employeeIdNormalized: current.employeeId,
      shift: lock.shift.toLowerCase(),
      sourceShift: lock.shift.toLowerCase(),
      area: nextArea,
      category: nextArea,
      rosterType: nextArea,
      sourceRosterType: nextArea,
      shiftCode: lock.reservedCode,
      code: lock.reservedCode,
    };
    staff[index] = {
      ...current,
      shift: lock.shift,
      section: nextArea ? coverageAreaLabel(nextArea) : current.section,
      category: nextArea || current.category,
      shiftCode: lock.reservedCode,
      coverageArea: nextArea || current.coverageArea,
      sourceMember,
    };
  }
  return { trainees, staff: dedupeRows(staff) };
}

function collectEducation9DIdsFromDutySnapshot(snapshot, canonicalEmployeeId, isEducation9DCode) {
  const ids = new Set();
  (snapshot?.staff || []).forEach((row) => {
    if (!isEducation9DCode(clean(row?.shiftCode, 80))) return;
    const id = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
    if (id) ids.add(id);
  });
  return ids;
}

function isRiyadhWeekendDate(dateKey) {
  if (!isValidIsoDate(dateKey)) return false;
  const day = new Date(`${dateKey}T12:00:00+03:00`).getUTCDay();
  return day === 5 || day === 6;
}

function collectWeekendDutyIdsFromDutySnapshot(snapshot, canonicalEmployeeId) {
  const ids = new Set();
  (snapshot?.staff || []).forEach((row) => {
    const code = clean(row?.shiftCode, 80).toUpperCase();
    if (!WEEKEND_EDUCATOR_HUB_CODES.has(code)) return;
    const id = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
    if (id) ids.add(id);
  });
  return ids;
}

function operationalEventMillis(value) {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value?.seconds === 'number') return Number(value.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function operationalEventIdentity(value) {
  return clean(value, 160).toLowerCase().replace(/\s+/g, '');
}

function operationalEventApplies(event, dateKey) {
  const status = clean(event?.status, 100).toLowerCase();
  if (!ACTIVE_OPERATIONAL_EVENT_STATUSES.has(status)) return false;
  const affectedDates = Array.isArray(event?.affectedDates) ? event.affectedDates.map((item) => clean(item, 20)) : [];
  if (affectedDates.includes(dateKey)) return true;
  const startDate = clean(event?.startDate, 20);
  const endDate = clean(event?.endDate || startDate, 20);
  return !!startDate && !!endDate && startDate <= dateKey && endDate >= dateKey;
}

function operationalEventShift(event) {
  const shift = clean(event?.shift, 40).toLowerCase();
  if (shift === 'night' || shift === 'n') return 'Night';
  if (shift === 'day' || shift === 'd') return 'Day';
  return '';
}

function operationalEventArea(value) {
  const area = clean(value, 100).toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  if (['cctt_bronch', 'cctt bronch', 'cctt+bronch', 'cctt + bronch'].includes(area)) return 'er';
  return area;
}

function operationalEventMatchesRow(row, event) {
  const eventId = operationalEventIdentity(event?.employeeIdNormalized || event?.employeeId);
  const rowIds = normalizeIdentityList([row?.employeeId, ...(row?.identities || []), row?.email]);
  if (eventId && rowIds.some((value) => operationalEventIdentity(value) === eventId)) return true;
  if (eventId) return false;
  const originalCode = clean(event?.originalShiftCode, 80).toUpperCase();
  return !!originalCode && clean(row?.shiftCode, 80).toUpperCase() === originalCode;
}

function operationalEventSequence(event) {
  const value = Number(event?.codeChangeSequence);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function orderedOperationalEvents(events) {
  return [...(events || [])].sort((left, right) => {
    const leftUnavailable = UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(clean(left?.eventType, 80).toLowerCase()) ? 1 : 0;
    const rightUnavailable = UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(clean(right?.eventType, 80).toLowerCase()) ? 1 : 0;
    if (leftUnavailable !== rightUnavailable) return leftUnavailable - rightUnavailable;
    if (clean(left?.eventType, 80).toLowerCase() === 'code_change' && clean(right?.eventType, 80).toLowerCase() === 'code_change') {
      const leftSequence = operationalEventSequence(left);
      const rightSequence = operationalEventSequence(right);
      if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      if (leftSequence && !rightSequence) return 1;
      if (!leftSequence && rightSequence) return -1;
    }
    return operationalEventMillis(left?.createdAt) - operationalEventMillis(right?.createdAt)
      || clean(left?.id, 160).localeCompare(clean(right?.id, 160), 'en');
  });
}

function applyOperationalEventsToDutySnapshot(snapshot, events, dateKey) {
  let staff = Array.isArray(snapshot?.staff) ? snapshot.staff.map((row) => ({ ...row })) : [];
  const trainees = Array.isArray(snapshot?.trainees) ? snapshot.trainees.map((row) => ({ ...row })) : [];
  const consumedUnavailable = new Set();

  orderedOperationalEvents(events).forEach((event) => {
    if (!operationalEventApplies(event, dateKey)) return;
    const eventType = clean(event?.eventType, 80).toLowerCase();
    const shift = operationalEventShift(event);
    if (!shift && (eventType === 'code_change' || SUPPORT_OPERATIONAL_EVENT_TYPES.has(eventType))) return;

    if (UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(eventType)) {
      const eventId = operationalEventIdentity(event?.employeeIdNormalized || event?.employeeId) || clean(event?.originalShiftCode || event?.id, 160).toLowerCase();
      const key = `${dateKey}|${shift || 'any'}|${eventId}`;
      if (consumedUnavailable.has(key)) return;
      consumedUnavailable.add(key);
      let removed = false;
      staff = staff.filter((row) => {
        if (removed || !operationalEventMatchesRow(row, event)) return true;
        if (shift && clean(row?.shift, 40) && clean(row.shift, 40) !== shift) return true;
        removed = true;
        return false;
      });
      return;
    }

    if (eventType === 'code_change') {
      const index = staff.findIndex((row) => operationalEventMatchesRow(row, event));
      if (index < 0) return;
      const current = staff[index];
      const nextCode = clean(event?.newShiftCode || event?.code || current.shiftCode, 80).toUpperCase();
      const nextArea = operationalEventArea(event?.area || current.coverageArea || current.category);
      const sourceMember = {
        ...(current.sourceMember || {}),
        employeeId: current.employeeId,
        employeeIdNormalized: current.employeeId,
        shift: shift ? shift.toLowerCase() : clean(current?.sourceMember?.shift, 40),
        sourceShift: shift ? shift.toLowerCase() : clean(current?.sourceMember?.sourceShift, 40),
        area: nextArea || current?.sourceMember?.area,
        category: nextArea || current?.sourceMember?.category,
        shiftCode: nextCode,
        code: nextCode,
      };
      staff[index] = {
        ...current,
        shift: shift || current.shift,
        section: nextArea ? coverageAreaLabel(nextArea) : current.section,
        category: nextArea || current.category,
        shiftCode: nextCode,
        coverageArea: nextArea || current.coverageArea,
        sourceMember,
      };
      return;
    }

    if (SUPPORT_OPERATIONAL_EVENT_TYPES.has(eventType)) {
      const employeeId = clean(event?.employeeIdNormalized || event?.employeeId, 120);
      if (!employeeId || staff.some((row) => operationalEventMatchesRow(row, event))) return;
      const nextArea = operationalEventArea(event?.area);
      const nextCode = clean(event?.code || event?.newShiftCode || event?.eventTypeLabel, 80).toUpperCase();
      const sourceMember = {
        employeeId,
        employeeIdNormalized: employeeId,
        employeeName: clean(event?.employeeName || employeeId, 250),
        shift: shift.toLowerCase(),
        sourceShift: shift.toLowerCase(),
        area: nextArea,
        category: nextArea,
        shiftCode: nextCode,
        code: nextCode,
      };
      staff.push({
        employeeId,
        identities: dutyIdentityCandidates(sourceMember),
        displayName: sourceMember.employeeName,
        email: '',
        shift,
        section: nextArea ? coverageAreaLabel(nextArea) : '',
        category: nextArea,
        unit: '',
        shiftCode: nextCode,
        sourceMember,
        coverageArea: nextArea,
      });
    }
  });

  return { trainees: dedupeRows(trainees), staff: dedupeRows(staff) };
}

function normalizeIdentityList(values) {
  return Array.from(new Set((Array.isArray(values) ? values : [values])
    .map((value) => clean(value, 320).toLowerCase())
    .filter(Boolean)));
}

function rowMatchesIdentities(row, identities) {
  const wanted = normalizeIdentityList(identities);
  if (!wanted.length) return false;
  const rowIds = normalizeIdentityList([row?.employeeId, ...(row?.identities || []), row?.email]);
  return wanted.some((value) => rowIds.includes(value));
}

function publicDutyStaff(row) {
  return {
    employeeId: clean(row?.employeeId, 120),
    displayName: clean(row?.displayName, 250),
    email: cleanEmail(row?.email),
    shift: clean(row?.shift, 80),
    section: clean(row?.section, 150),
    category: clean(row?.category, 150),
    unit: clean(row?.unit, 200),
    shiftCode: clean(row?.shiftCode, 80),
  };
}

function preceptorScore(row, preferred) {
  let score = 0;
  if (preferred?.shift && row?.shift === preferred.shift) score += 8;
  if (preferred?.section && row?.section === preferred.section) score += 4;
  if (preferred?.unit && row?.unit === preferred.unit) score += 2;
  if (row?.email) score += 1;
  return score;
}

function buildDutyContextForTrainee(snapshot, identities, dateKey) {
  const traineeRows = Array.isArray(snapshot?.trainees) ? snapshot.trainees : [];
  const staffRows = Array.isArray(snapshot?.staff) ? snapshot.staff : [];
  const wanted = normalizeIdentityList(identities);
  const matches = traineeRows.filter((row) => rowMatchesIdentities(row, wanted));
  const preferred = matches[0] || null;
  const shiftOptions = uniqueStrings(matches.map((row) => row.shift));
  const sectionOptions = uniqueStrings(matches.map((row) => row.section));
  const categoryOptions = uniqueStrings(matches.map((row) => row.category));
  const unitOptions = uniqueStrings(matches.map((row) => row.unit));
  const preceptorCandidates = staffRows
    .filter((row) => !rowMatchesIdentities(row, wanted))
    .slice()
    .sort((left, right) => {
      const score = preceptorScore(right, preferred) - preceptorScore(left, preferred);
      if (score) return score;
      return clean(left?.displayName || left?.employeeId, 250).localeCompare(clean(right?.displayName || right?.employeeId, 250), 'en');
    });
  const dedupedCandidates = [];
  const seen = new Set();
  for (const row of preceptorCandidates) {
    const key = clean(row?.employeeId, 120).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dedupedCandidates.push(publicDutyStaff(row));
    if (dedupedCandidates.length >= 40) break;
  }
  const explicitPreceptorId = clean(preferred?.preceptorEmployeeId, 120);
  const canonicalContext = preferred?.sourceMember
    ? resolveTargetContext(preferred.sourceMember, dateKey, clean(preferred.shift, 80).toLowerCase() || 'day', preferred.coverageArea || '')
    : null;
  const canonicalPreceptor = canonicalContext
    ? findUniqueTrainerMatch(
        preceptorCandidates.map((row) => row?.sourceMember).filter(Boolean),
        preferred.sourceMember,
        canonicalContext.targetArea,
        canonicalContext.targetShift,
      )
    : null;
  const canonicalPreceptorId = dutyPrimaryIdentity(canonicalPreceptor).toLowerCase();
  const selectedPreceptor = explicitPreceptorId
    ? dedupedCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === explicitPreceptorId.toLowerCase())
    : canonicalPreceptorId
      ? dedupedCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === canonicalPreceptorId)
      : null;
  return {
    dateKey: clean(dateKey, 20),
    matched: matches.length > 0,
    shift: clean(preferred?.shift, 80),
    section: clean(preferred?.section, 150),
    category: clean(preferred?.category, 150),
    unit: clean(preferred?.unit, 200),
    shiftOptions,
    sectionOptions,
    categoryOptions,
    unitOptions,
    preceptorCandidates: dedupedCandidates.map((row) => ({
      employeeId: row.employeeId, displayName: row.displayName, email: row.email, shift: row.shift,
      section: row.section, category: row.category, unit: row.unit, shiftCode: row.shiftCode,
    })),
    preceptorEmployeeId: selectedPreceptor?.employeeId || '',
    expectedTrainerCode: clean(canonicalContext?.derivedTargetTrainerCode, 80),
    targetArea: clean(canonicalContext?.targetArea, 80),
    targetShift: clean(canonicalContext?.targetShift, 80),
    trainerMatchStatus: canonicalPreceptorId ? 'matched' : canonicalContext?.derivedTargetTrainerCode ? 'unmatched' : 'unassigned',
  };
}

function buildOnDutyTraineeOptions(snapshot, dateKey) {
  const rows = Array.isArray(snapshot?.trainees) ? snapshot.trainees : [];
  const result = [];
  const seen = new Set();
  for (const row of rows) {
    const identity = clean(row?.employeeId, 120);
    const key = identity.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const identities = [identity, ...(row?.identities || []), row?.email];
    result.push({
      rosterIdentity: identity,
      displayName: clean(row?.displayName || identity, 250),
      email: cleanEmail(row?.email),
      shiftCode: clean(row?.shiftCode, 80),
      dutyContext: buildDutyContextForTrainee(snapshot, identities, dateKey),
    });
    if (result.length >= ON_DUTY_TRAINEE_LIMIT) break;
  }
  return result;
}

function resolveControlledDutyChoice({ value, options, preferred, strict, fieldLabel, HttpsError }) {
  const selected = clean(value, 200);
  const allowed = uniqueStrings(Array.isArray(options) ? options : []);
  if (!selected) return '';
  if (allowed.includes(selected)) return selected;
  if (strict) throw new HttpsError('invalid-argument', `${fieldLabel} must match today's roster options.`);

  // Backward compatibility for already-published V1 clients that submitted free-text duty fields.
  // Prefer a server-derived roster value whenever one is available. If the trainee has no
  // authoritative same-day roster match, keep the legacy value rather than breaking an old client.
  const trustedPreferred = clean(preferred, 200);
  if (trustedPreferred && allowed.includes(trustedPreferred)) return trustedPreferred;
  if (allowed.length === 1) return allowed[0];
  if (!allowed.length) return selected;
  return '';
}

function resolveAccessDecision({ actorRole, actorEmployeeId, education9DIds, weekendDutyIds, weekend }) {
  if (actorRole === 'owner') return { allowed: true, reason: 'owner' };
  if (actorEmployeeId === PRIVILEGED_EMPLOYEE_ID) return { allowed: true, reason: 'employee_8994' };
  if (education9DIds?.has(actorEmployeeId)) return { allowed: true, reason: 'education_9d' };
  if (weekend === true && weekendDutyIds?.has(actorEmployeeId)) return { allowed: true, reason: 'weekend_duty' };
  return { allowed: false, reason: 'not_authorized' };
}

function sanitizeResponses(source) {
  const input = source && typeof source === 'object' ? source : {};
  const result = {};
  Object.entries(input).forEach(([itemId, raw]) => {
    if (!ALL_ITEM_ID_SET.has(itemId)) return;
    const state = clean(raw?.state, 20).toLowerCase();
    if (state !== 'done' && state !== 'review') return;
    result[itemId] = {
      state,
      note: state === 'review' ? clean(raw?.note, 500) : '',
    };
  });
  return result;
}

function buildDomainCoverage(latestItemStates) {
  const result = {};
  Object.entries(DOMAIN_ITEMS).forEach(([domainId, itemIds]) => {
    const observed = itemIds.filter((itemId) => latestItemStates[itemId]).length;
    result[domainId] = {
      observed,
      total: itemIds.length,
      percent: itemIds.length ? Math.round((observed / itemIds.length) * 100) : 0,
    };
  });
  return result;
}

function appendTrend(source, next, limit = 8) {
  const rows = Array.isArray(source) ? source.filter((item) => item && typeof item === 'object') : [];
  return [...rows, next].slice(-limit);
}

function buildNextSummaryState({ current = {}, responses, dateKey, spotCheckId, observedAtMs, workloadPercent }) {
  const latestItemStates = { ...(current.latestItemStates || {}) };
  Object.entries(responses).forEach(([itemId, response]) => {
    latestItemStates[itemId] = {
      state: response.state,
      note: response.note || '',
      dateKey,
      spotCheckId,
      observedAtMs,
    };
  });
  const observedItemCount = Object.keys(latestItemStates).length;
  const needsReviewCount = Object.values(latestItemStates).filter((item) => item?.state === 'review').length;
  const domainCoverage = buildDomainCoverage(latestItemStates);
  const coveragePercent = ALL_ITEM_ID_SET.size ? Math.round((observedItemCount / ALL_ITEM_ID_SET.size) * 100) : 0;
  return {
    latestItemStates,
    observedItemCount,
    needsReviewCount,
    domainCoverage,
    coveragePercent,
    recentNeedsReviewTrend: appendTrend(current.recentNeedsReviewTrend, { dateKey, value: needsReviewCount }),
    recentWorkloadTrend: appendTrend(current.recentWorkloadTrend, { dateKey, value: workloadPercent }),
  };
}

function normalizeSpotStatus(raw) {
  const status = clean(raw?.status, 60).toLowerCase();
  if (status === SPOT_STATUS.PENDING_TRAINEE || status === SPOT_STATUS.PENDING_FINAL || status === SPOT_STATUS.FINALIZED) return status;
  return SPOT_STATUS.FINALIZED;
}

function spotStatusLabel(status) {
  if (status === SPOT_STATUS.PENDING_TRAINEE) return 'Awaiting Trainee';
  if (status === SPOT_STATUS.PENDING_FINAL) return 'Final Approval';
  if (status === SPOT_STATUS.FINALIZED) return 'Approved';
  return 'Spot Check';
}

function spotWorkflowCounterState(current) {
  return {
    workflowV2SpotCheckCount: Math.max(0, Number(current?.workflowV2SpotCheckCount || 0)),
    pendingTraineeReviewCount: Math.max(0, Number(current?.pendingTraineeReviewCount || 0)),
    pendingFinalApprovalCount: Math.max(0, Number(current?.pendingFinalApprovalCount || 0)),
    finalizedCount: Math.max(0, Number(current?.finalizedCount || 0)),
  };
}

function nextSpotWorkflowCounterState(current, fromStatus, toStatus) {
  const next = spotWorkflowCounterState(current || {});
  const field = (status) => status === SPOT_STATUS.PENDING_TRAINEE
    ? 'pendingTraineeReviewCount'
    : status === SPOT_STATUS.PENDING_FINAL
      ? 'pendingFinalApprovalCount'
      : status === SPOT_STATUS.FINALIZED
        ? 'finalizedCount'
        : '';
  const fromField = field(fromStatus);
  const toField = field(toStatus);
  if (fromField) next[fromField] = Math.max(0, next[fromField] - 1);
  if (toField) next[toField] += 1;
  if (!fromStatus && toStatus) next.workflowV2SpotCheckCount += 1;
  return next;
}

function latestSpotWorkflowPatch(current, spotCheckId, dateKey, status, updatedAtMs, force = false) {
  const currentId = clean(current?.latestSpotCheckId, 120);
  if (!force && currentId && currentId !== clean(spotCheckId, 120)) return {};
  return {
    latestSpotCheckId: clean(spotCheckId, 120),
    latestSpotCheckDateKey: clean(dateKey || current?.latestSpotCheckDateKey, 20),
    latestSpotCheckStatus: clean(status, 60),
    latestSpotCheckUpdatedAtMs: Math.max(0, Number(updatedAtMs || 0)),
  };
}

function rebuildSpotDerivedStateAfterDelete(currentParent, remainingRecords) {
  const records = (Array.isArray(remainingRecords) ? remainingRecords : [])
    .map((entry) => ({ id: clean(entry?.id, 120), raw: entry?.raw || {} }))
    .filter((entry) => entry.id)
    .sort((left, right) => {
      const leftKey = clean(left.raw?.historySortKey, 180) || historySortKey(left.raw?.submittedAtMs || toMs(left.raw?.submittedAt), left.id);
      const rightKey = clean(right.raw?.historySortKey, 180) || historySortKey(right.raw?.submittedAtMs || toMs(right.raw?.submittedAt), right.id);
      return leftKey.localeCompare(rightKey);
    });

  let legacy = {
    observedItemCount: 0,
    needsReviewCount: 0,
    domainCoverage: {},
    coveragePercent: 0,
    latestItemStates: {},
    recentNeedsReviewTrend: [],
    recentWorkloadTrend: [],
  };
  const workflow = { workflowV2SpotCheckCount: 0, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, finalizedCount: 0 };
  let latestWorkflow = null;
  let latestAny = null;

  for (const entry of records) {
    const raw = entry.raw || {};
    latestAny = entry;
    if (Number(raw.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION) {
      const status = clean(raw.status, 60).toLowerCase();
      if (![SPOT_STATUS.PENDING_TRAINEE, SPOT_STATUS.PENDING_FINAL, SPOT_STATUS.FINALIZED].includes(status)) {
        throw new Error(`Unsupported Spot Check workflow status during delete rebuild: ${status || 'missing'}`);
      }
      workflow.workflowV2SpotCheckCount += 1;
      if (status === SPOT_STATUS.PENDING_TRAINEE) workflow.pendingTraineeReviewCount += 1;
      else if (status === SPOT_STATUS.PENDING_FINAL) workflow.pendingFinalApprovalCount += 1;
      else workflow.finalizedCount += 1;
      latestWorkflow = entry;
      continue;
    }

    const submittedAtMs = Number(raw.submittedAtMs || toMs(raw.submittedAt)) || 0;
    const workloadTotal = clampInteger(raw.workloadTotal, 0, 1000, 0);
    const workloadHandled = clampInteger(raw.workloadHandled, 0, 1000, 0);
    const workloadPercent = workloadTotal > 0 ? Math.round((Math.min(workloadHandled, workloadTotal) / workloadTotal) * 100) : 0;
    legacy = {
      ...legacy,
      ...buildNextSummaryState({
        current: legacy,
        responses: sanitizeResponses(raw.responses),
        dateKey: clean(raw.dateKey, 20),
        spotCheckId: entry.id,
        observedAtMs: submittedAtMs,
        workloadPercent,
      }),
    };
  }

  const latestWorkflowRaw = latestWorkflow?.raw || {};
  const latestAnyRaw = latestAny?.raw || {};
  const latestAnyMs = latestAny ? (Number(latestAnyRaw.submittedAtMs || toMs(latestAnyRaw.submittedAt)) || 0) : 0;
  return {
    spotCheckCount: records.length,
    ...workflow,
    latestSpotCheckId: latestWorkflow?.id || '',
    latestSpotCheckDateKey: latestWorkflow ? clean(latestWorkflowRaw.dateKey, 20) : '',
    latestSpotCheckStatus: latestWorkflow ? clean(latestWorkflowRaw.status, 60).toLowerCase() : '',
    latestSpotCheckUpdatedAtMs: latestWorkflow ? Math.max(0, Number(latestWorkflowRaw.updatedAtMs || latestWorkflowRaw.submittedAtMs || toMs(latestWorkflowRaw.submittedAt)) || 0) : 0,
    lastSpotCheckAtMs: latestAnyMs,
    ...legacy,
  };
}

function isSpotHubAdmin(actor) {
  return actor?.role === 'owner' || actor?.employeeId === PRIVILEGED_EMPLOYEE_ID;
}

function canFinalizeSpot(actor, raw) {
  return normalizeSpotStatus(raw) === SPOT_STATUS.PENDING_FINAL
    && (isSpotHubAdmin(actor) || (!!actor?.employeeId && clean(raw?.educatorEmployeeId, 120) === actor.employeeId));
}

function safeSpotOrienteeRecord(id, raw) {
  const status = normalizeSpotStatus(raw);
  return {
    id,
    status,
    statusLabel: spotStatusLabel(status),
    dateKey: clean(raw?.dateKey, 20),
    shift: clean(raw?.shift, 100),
    section: clean(raw?.section, 150),
    category: clean(raw?.category, 150),
    unit: clean(raw?.unit, 200),
    totalMonths: clampInteger(raw?.totalMonths, 0, 240, 0),
    level: SPOT_LEVELS.has(clean(raw?.level, 40).toLowerCase()) ? clean(raw?.level, 40).toLowerCase() : '',
    educatorName: clean(raw?.educatorName, 250),
    preceptorEmployeeId: clean(raw?.preceptorEmployeeId, 120),
    preceptorName: clean(raw?.preceptorName, 250),
    educatorComments: clean(raw?.educatorComments, MAX_TEXT),
    preceptorRecommendations: clean(raw?.preceptorRecommendations, MAX_TEXT),
    precepteeRecommendations: clean(raw?.precepteeReflectionStatus, MAX_TEXT),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    submittedAtMs: Number(raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    updatedAtMs: Number(raw?.updatedAtMs || raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByName: clean(raw?.finalizedByName, 250),
  };
}

function spotCheckSummary(id, raw) {
  const status = normalizeSpotStatus(raw);
  return {
    id,
    workflowVersion: Number(raw?.workflowVersion || 0),
    status,
    statusLabel: spotStatusLabel(status),
    dateKey: clean(raw?.dateKey, 20),
    shift: clean(raw?.shift, 100),
    section: clean(raw?.section, 150),
    category: clean(raw?.category, 150),
    unit: clean(raw?.unit, 200),
    totalMonths: clampInteger(raw?.totalMonths, 0, 240, 0),
    level: SPOT_LEVELS.has(clean(raw?.level, 40).toLowerCase()) ? clean(raw?.level, 40).toLowerCase() : '',
    workloadHandled: clampInteger(raw?.workloadHandled, 0, 1000, 0),
    workloadTotal: clampInteger(raw?.workloadTotal, 0, 1000, 0),
    workloadPercent: clampInteger(raw?.workloadPercent, 0, 100, 0),
    doneCount: clampInteger(raw?.doneCount, 0, 1000, 0),
    reviewCount: clampInteger(raw?.reviewCount, 0, 1000, 0),
    decision: raw?.decision === 'rejected' ? 'rejected' : 'approved',
    educatorName: clean(raw?.educatorName, 250),
    preceptorEmployeeId: clean(raw?.preceptorEmployeeId, 120),
    preceptorName: clean(raw?.preceptorName, 250),
    preceptorEmail: cleanEmail(raw?.preceptorEmail),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByName: clean(raw?.finalizedByName, 250),
    submittedAtMs: Number(raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    updatedAtMs: Number(raw?.updatedAtMs || raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
  };
}

function summaryDto(document) {
  const data = document?.data?.() || {};
  return {
    directoryId: clean(data.directoryId, 300),
    stableKey: clean(document?.id, 100),
    displayName: clean(data.displayName, 250),
    orienteeId: clean(data.orienteeId, 120),
    kfmcEmail: cleanEmail(data.kfmcEmail),
    level: clean(data.level, 120),
    startDate: clean(data.startDate, 20),
    finishDate: clean(data.finishDate, 20),
    spotCheckCount: clampInteger(data.spotCheckCount, 0, 100000, 0),
    workflowV2SpotCheckCount: clampInteger(data.workflowV2SpotCheckCount, 0, 100000, 0),
    pendingTraineeReviewCount: clampInteger(data.pendingTraineeReviewCount, 0, 100000, 0),
    pendingFinalApprovalCount: clampInteger(data.pendingFinalApprovalCount, 0, 100000, 0),
    finalizedCount: clampInteger(data.finalizedCount, 0, 100000, 0),
    latestSpotCheckId: clean(data.latestSpotCheckId, 120),
    latestSpotCheckDateKey: clean(data.latestSpotCheckDateKey, 20),
    latestSpotCheckStatus: clean(data.latestSpotCheckStatus, 60),
    latestSpotCheckUpdatedAtMs: Number(data.latestSpotCheckUpdatedAtMs || 0),
    lastSpotCheckAtMs: Number(data.lastSpotCheckAtMs || toMs(data.lastSpotCheckAt)) || 0,
    observedItemCount: clampInteger(data.observedItemCount, 0, 1000, 0),
    needsReviewCount: clampInteger(data.needsReviewCount, 0, 1000, 0),
    coveragePercent: clampInteger(data.coveragePercent, 0, 100, 0),
    domainCoverage: data.domainCoverage || {},
    latestItemStates: data.latestItemStates || {},
    recentNeedsReviewTrend: Array.isArray(data.recentNeedsReviewTrend) ? data.recentNeedsReviewTrend : [],
    recentWorkloadTrend: Array.isArray(data.recentWorkloadTrend) ? data.recentWorkloadTrend : [],
  };
}

function detailsDto(id, raw) {
  return {
    ...spotCheckSummary(id, raw),
    workflowVersion: Number(raw?.workflowVersion || 0),
    templateVersion: Number(raw?.templateVersion || 0),
    precepteeEmail: cleanEmail(raw?.precepteeEmail),
    educatorEmail: cleanEmail(raw?.educatorEmail),
    responses: sanitizeResponses(raw?.responses),
    additionalObservedActivity: clean(raw?.additionalObservedActivity, MAX_TEXT),
    educatorComments: clean(raw?.educatorComments, MAX_TEXT),
    assignments: clean(raw?.assignments, MAX_TEXT),
    preceptorRecommendations: clean(raw?.preceptorRecommendations, MAX_TEXT),
    precepteeReflectionStatus: clean(raw?.precepteeReflectionStatus, MAX_TEXT),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByEmployeeId: clean(raw?.finalizedByEmployeeId, 120),
    finalizedByName: clean(raw?.finalizedByName, 250),
  };
}

function createEducatorHubCallable({ handler, normalizeCallableInvocation }) {
  if (typeof handler !== 'function' || typeof normalizeCallableInvocation !== 'function') {
    throw new Error('Educator Hub callable requires its handler and invocation normalizer.');
  }
  return async function educatorHubCallable(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  };
}

function createEducatorHubHandler({
  admin,
  db,
  HttpsError,
  canonicalEmployeeId,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  isEducation9DCode,
  createNotification,
}) {
  if (typeof HttpsError !== 'function') throw new Error('Educator Hub requires the production HttpsError constructor.');
  const hubRoot = () => db.collection(HUB_ROOT_COLLECTION).doc(HUB_ROOT_DOCUMENT);
  const trainees = () => hubRoot().collection('trainees');
  const traineeRef = (directoryId) => trainees().doc(stableTraineeKey(directoryId));
  const traineeEventsRoot = () => db.collection(HUB_ROOT_COLLECTION).doc('traineeEvents');
  const traineeEvents = () => traineeEventsRoot().collection('events');
  const traineeEventAudits = () => traineeEventsRoot().collection('audits');
  const traineeEventLocks = () => traineeEventsRoot().collection('locks');


  async function notifySpot({ eventKey, recipientEmployeeId, title, body, spotCheckId, directoryId, status }) {
    const recipient = clean(recipientEmployeeId, 120);
    if (!recipient) return { created: false, reason: 'missing_recipient' };
    try {
      let writer = createNotification;
      if (typeof writer !== 'function') {
        const { createNotificationOnce } = require('./notificationReliability');
        writer = (input) => createNotificationOnce({ db, admin, ...input });
      }
      return await writer({
        eventKey,
        recipientEmployeeId: recipient,
        type: 'management',
        title,
        body,
        pushTitle: title,
        pushBody: body,
        entityType: 'spot_check',
        entityId: spotCheckId,
        targetRoute: 'Alerts',
        data: { spotCheckId, directoryId, relatedId: spotCheckId, status, category: 'spot_check', delivery: { inApp: true, push: true }, shouldPush: true },
      });
    } catch (error) {
      console.error('Spot Check notification failed:', clean(error?.message || error, 300));
      return { created: false, reason: 'notification_failed' };
    }
  }

  async function resolveActor(context) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required.');
    let snapshot = await db.collection('employees').where('authUid', '==', uid).limit(1).get();
    if (snapshot.empty) {
      const tokenEmail = cleanEmail(context?.auth?.token?.email);
      if (tokenEmail) snapshot = await db.collection('employees').where('email', '==', tokenEmail).limit(1).get();
    }
    if (snapshot.empty) throw new HttpsError('permission-denied', 'Employee profile is not linked to this account.');
    const document = snapshot.docs[0];
    const data = document.data() || {};
    const todayDateKey = todayIsoRiyadh();
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, todayDateKey).allowed) {
      throw new HttpsError('permission-denied', 'This employee account is not currently active.');
    }
    return {
      uid,
      id: document.id,
      data,
      role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document.id, canonicalEmployeeId),
      todayDateKey,
      name: clean(data.fullName || data.employeeName || data.name || document.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email),
    };
  }

  async function resolvePreviewActor(payload, context, realActor, action) {
    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === 'object' ? payload.viewAsPreview : null;
    if (!preview) return realActor;
    if (!VIEW_AS_READ_ACTIONS.has(action)) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to perform this action.');
    const tokenEmail = cleanEmail(context?.auth?.token?.email);
    if (realActor.role !== 'owner' || !VIEW_AS_OWNER_EMAIL || tokenEmail !== VIEW_AS_OWNER_EMAIL) throw new HttpsError('permission-denied', 'View As is restricted to the configured Owner account.');
    if (clean(preview.mode, 40).toLowerCase() !== 'employee') throw new HttpsError('permission-denied', 'Educator Hub preview requires a selected employee.');
    const employeeDocumentId = clean(preview.employeeDocumentId, 300);
    if (!employeeDocumentId) throw new HttpsError('invalid-argument', 'Select an employee to preview.');
    const targetDocument = await db.collection('employees').doc(employeeDocumentId).get();
    if (!targetDocument.exists) throw new HttpsError('not-found', 'Preview employee was not found.');
    const data = targetDocument.data() || {};
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, realActor.todayDateKey).allowed) throw new HttpsError('permission-denied', 'This employee account is not currently active.');
    return { uid: realActor.uid, id: targetDocument.id, data, role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || targetDocument.id, canonicalEmployeeId),
      todayDateKey: realActor.todayDateKey, name: clean(data.fullName || data.employeeName || data.name || targetDocument.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email), viewAsPreview: true, realActorId: realActor.id };
  }

  async function loadTodayCoverageDocs(dateKey) {
    const ids = ['cc', 'gc', 'ambulatory', 'admin'].map((type) => `${dateKey}_${type}`);
    const documents = await Promise.all(ids.map((id) => db.collection('rosterDailyCoverage').doc(id).get()));
    return documents.filter((document) => document.exists).map((document) => ({ id: document.id, ...(document.data() || {}) }));
  }

  async function assertAccess(context, payload, action) {
    const realActor = await resolveActor(context);
    const actor = await resolvePreviewActor(payload, context, realActor, action);
    let coverageDocs = null;
    let education9DIds = new Set();
    let weekendDutyIds = new Set();
    const needsCoverage = actor.employeeId !== PRIVILEGED_EMPLOYEE_ID
      && (actor.viewAsPreview || actor.role !== 'owner');
    let operationalLocks = null;
    if (needsCoverage) {
      [coverageDocs, operationalLocks] = await Promise.all([
        loadTodayCoverageDocs(actor.todayDateKey),
        loadDutyOperationalLocks(actor.todayDateKey),
      ]);
      const effectiveDutySnapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), operationalLocks, canonicalEmployeeId);
      education9DIds = collectEducation9DIdsFromDutySnapshot(effectiveDutySnapshot, canonicalEmployeeId, isEducation9DCode);
      if (isRiyadhWeekendDate(actor.todayDateKey)) weekendDutyIds = collectWeekendDutyIdsFromDutySnapshot(effectiveDutySnapshot, canonicalEmployeeId);
    }
    const decision = resolveAccessDecision({
      actorRole: actor.viewAsPreview ? '' : actor.role,
      actorEmployeeId: actor.employeeId,
      education9DIds,
      weekendDutyIds,
      weekend: isRiyadhWeekendDate(actor.todayDateKey),
    });
    if (!decision.allowed) throw new HttpsError('permission-denied', 'Educator Hub is available to today\'s 9D Education staff, Owner, employee 8994, and approved weekend duty codes.');
    return { ...actor, accessReason: decision.reason, coverageDocs, operationalLocks };
  }

  async function coverageForActor(actor) {
    if (Array.isArray(actor.coverageDocs)) return actor.coverageDocs;
    return loadTodayCoverageDocs(actor.todayDateKey);
  }

  async function loadDutyOperationalLocks(dateKey) {
    const snapshot = await db.collection('shiftEventOperationalLocks')
      .where('date', '==', dateKey)
      .limit(DUTY_OPERATIONAL_LOCK_LIMIT + 1)
      .get();
    if (snapshot.size > DUTY_OPERATIONAL_LOCK_LIMIT) throw new HttpsError('resource-exhausted', 'Operational duty projection exceeded the reviewed safety bound.');
    return snapshot.docs
      .map((document) => ({ id: document.id, ...(document.data() || {}) }))
      .filter((lock) => clean(lock?.kind, 40).toLowerCase() === 'employee');
  }

  async function operationalDutySnapshot(actor, dateKey = actor.todayDateKey) {
    const coveragePromise = dateKey === actor.todayDateKey ? coverageForActor(actor) : loadTodayCoverageDocs(dateKey);
    const locksPromise = dateKey === actor.todayDateKey && Array.isArray(actor.operationalLocks)
      ? Promise.resolve(actor.operationalLocks)
      : loadDutyOperationalLocks(dateKey);
    const [coverageDocs, locks] = await Promise.all([coveragePromise, locksPromise]);
    return applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  }

  async function getOrientee(directoryId) {
    const id = clean(directoryId, 300);
    if (!id) throw new HttpsError('invalid-argument', 'Trainee directory ID is required.');
    const document = await db.collection('orienteeDirectory').doc(id).get();
    if (!document.exists) throw new HttpsError('not-found', 'Trainee was not found in the Orientee Directory.');
    const trainee = toOrienteeDto(document);
    if (!trainee.orienteeActive) throw new HttpsError('failed-precondition', 'This trainee is not active in the Orientee Directory.');
    return { document, trainee };
  }

  function assertOrienteeActor(actor) {
    const effective = normalizeRole(actor?.data?.effectivePersonType);
    if (actor?.role !== 'orientee' && effective !== 'orientee') throw new HttpsError('permission-denied', 'My Evaluations is available to trainees only.');
  }

  async function resolveOwnTrainee(actor) {
    assertOrienteeActor(actor);
    const refPath = clean(actor?.data?.orienteeProfileRef, 350);
    const candidateIds = [];
    if (/^orienteeDirectory\/[A-Za-z0-9_-]+$/.test(refPath)) candidateIds.push(refPath.split('/')[1]);
    if (actor?.employeeId) candidateIds.push(actor.employeeId);
    for (const id of Array.from(new Set(candidateIds))) {
      const document = await db.collection('orienteeDirectory').doc(id).get();
      if (document.exists) return { trainee: toOrienteeDto(document), stableKey: stableTraineeKey(document.id) };
    }
    if (actor?.employeeId) {
      const snap = await db.collection('orienteeDirectory').where('orienteeId', '==', actor.employeeId).limit(1).get();
      if (!snap.empty) {
        const document = snap.docs[0];
        return { trainee: toOrienteeDto(document), stableKey: stableTraineeKey(document.id) };
      }
    }
    throw new HttpsError('not-found', 'Your trainee profile could not be resolved.');
  }

  function trainerProjectionDto(document) {
    const data = document?.data?.() || {};
    return {
      id: clean(document?.id, 120),
      reviewType: clean(data.reviewType, 40),
      sourceId: clean(data.sourceId, 180),
      directoryId: clean(data.directoryId, 300),
      traineeName: clean(data.traineeName, 250),
      orienteeId: clean(data.orienteeId, 120),
      traineeFinishDate: clean(data.traineeFinishDate, 20),
      dateKey: clean(data.dateKey, 20),
      evaluatorName: clean(data.evaluatorName, 250),
      createdAtMs: Number(data.createdAtMs || 0),
      expiresAtMs: Number(data.expiresAtMs || 0),
      viewedAtMs: Number(data.viewedAtMs || 0),
    };
  }

  function assertTrainerProjection(actor, raw, nowMs = Date.now()) {
    const ownerId = normalizeEmployeeId(raw?.trainerEmployeeId, canonicalEmployeeId);
    if (!actor?.employeeId || ownerId !== actor.employeeId) throw new HttpsError('permission-denied', 'This review belongs to another trainer.');
    if (Number(raw?.expiresAtMs || 0) < nowMs) throw new HttpsError('not-found', 'This trainee review is no longer available.');
  }

  async function handleTrainerReviewsList(actor) {
    if (!actor?.employeeId) return { items: [] };
    const items = trainerItemsRef(db, actor.employeeId);
    if (!items) return { items: [] };
    const [snap, activeEvents] = await Promise.all([
      items.where('expiresAtMs', '>=', Date.now()).orderBy('expiresAtMs', 'asc').limit(TRAINER_REVIEW_LIST_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const visible = snap.docs.map(trainerProjectionDto).sort((a, b) => b.createdAtMs - a.createdAtMs).map((item) => ({
      ...item,
      activeEvent: primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [item.directoryId, item.orienteeId], canonicalEmployeeId))),
    }));
    return { items: visible };
  }

  async function handleTrainerReviewsHome(actor) {
    if (!actor?.employeeId) return { hasReviews: false, availableUntilMs: 0 };
    const items = trainerItemsRef(db, actor.employeeId);
    if (!items) return { hasReviews: false, availableUntilMs: 0 };
    const snap = await items.where('expiresAtMs', '>=', Date.now()).orderBy('expiresAtMs', 'desc').limit(1).get();
    if (snap.empty) return { hasReviews: false, availableUntilMs: 0 };
    return { hasReviews: true, availableUntilMs: Number(snap.docs[0].data()?.expiresAtMs || 0) };
  }

  async function loadTrainerReviewSource(projection, actor) {
    let sourceRef = null;
    if (projection.reviewType === 'spot_check') {
      sourceRef = traineeRef(projection.directoryId).collection('spotChecks').doc(projection.sourceId);
    } else if (projection.reviewType === 'summative') {
      sourceRef = db.collection(HUB_ROOT_COLLECTION).doc('training').collection('summativeEvaluations').doc(projection.sourceId);
    }
    if (!sourceRef) throw new HttpsError('failed-precondition', 'This review type is not supported.');
    const source = await sourceRef.get();
    if (!source.exists) throw new HttpsError('not-found', 'The source evaluation is no longer available.');
    const raw = source.data() || {};
    const sourceTrainerId = normalizeEmployeeId(raw.preceptorEmployeeId, canonicalEmployeeId);
    if (!sourceTrainerId || sourceTrainerId !== actor.employeeId) throw new HttpsError('permission-denied', 'Trainer assignment no longer matches this review.');
    if (projection.reviewType === 'spot_check') {
      return { reviewType: 'spot_check', ...safeSpotOrienteeRecord(source.id, raw) };
    }
    return {
      reviewType: 'summative',
      id: source.id,
      status: clean(raw.status, 60),
      statusLabel: raw.status === 'pending_trainee_review' ? 'Awaiting Trainee' : raw.status === 'pending_final_approval' ? 'Final Approval' : raw.status === 'review_requested' ? 'Review Requested' : raw.status === 'finalized' ? 'Approved' : raw.status === 'rejected' ? 'Rejected' : 'Evaluation',
      dateKey: clean(raw.dateKey, 20), level: clean(raw.level, 40), shift: clean(raw.shift, 100), section: clean(raw.section, 150), category: clean(raw.category, 150), unit: clean(raw.unit, 200),
      totalMonths: Math.max(0, Number(raw.totalMonths || 0)),
      evaluatorName: clean(raw.evaluatorName, 250), preceptorName: clean(raw.preceptorName, 250),
      responses: raw.responses && typeof raw.responses === 'object' ? raw.responses : {},
      criterionComments: raw.criterionComments && typeof raw.criterionComments === 'object' ? raw.criterionComments : {},
      educatorNoteAssignment: clean(raw.educatorNoteAssignment, MAX_TEXT), preceptorRecommendations: clean(raw.preceptorRecommendations, MAX_TEXT), precepteeRecommendations: clean(raw.precepteeRecommendations, MAX_TEXT),
      traineeDecision: clean(raw.traineeDecision, 40), traineeReflection: clean(raw.traineeReflection, MAX_TEXT), traineeRespondedAtMs: Number(raw.traineeRespondedAtMs || 0),
      submittedAtMs: Number(raw.submittedAtMs || 0), updatedAtMs: Number(raw.updatedAtMs || 0), finalizedAtMs: Number(raw.finalizedAtMs || 0), finalizedByName: clean(raw.finalizedByName, 250),
    };
  }

  async function handleTrainerReviewDetails(payload, actor) {
    const id = clean(payload?.trainerReviewId, 120);
    if (!id) throw new HttpsError('invalid-argument', 'Trainee Review is required.');
    const ref = trainerReviewItemRef(db, actor.employeeId, id);
    if (!ref) throw new HttpsError('invalid-argument', 'Trainee Review is invalid.');
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Trainee Review was not found.');
    const raw = snap.data() || {};
    assertTrainerProjection(actor, raw);
    const projection = trainerProjectionDto(snap);
    const [content, activeEvents] = await Promise.all([
      loadTrainerReviewSource(projection, actor),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const activeEvent = primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [projection.directoryId, projection.orienteeId], canonicalEmployeeId)));
    return { item: { ...projection, activeEvent, content } };
  }

  async function handleTrainerReviewView(payload, actor) {
    const id = clean(payload?.trainerReviewId, 120);
    const ref = trainerReviewItemRef(db, actor.employeeId, id);
    if (!ref) throw new HttpsError('invalid-argument', 'Trainee Review is required.');
    let viewedAtMs = 0;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Trainee Review was not found.');
      const raw = snap.data() || {};
      assertTrainerProjection(actor, raw);
      viewedAtMs = Number(raw.viewedAtMs || 0);
      if (!viewedAtMs) {
        viewedAtMs = Date.now();
        transaction.set(ref, { viewedAtMs }, { merge: true });
      }
    });
    return { ok: true, viewedAtMs };
  }

  async function handleMySpotList(actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const snap = await traineeRef(trainee.directoryId).collection('spotChecks').orderBy('historySortKey', 'desc').limit(MY_SPOT_LIST_LIMIT).get();
    const items = snap.docs.filter((document) => Number(document.data()?.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION).slice(0, 20).map((document) => safeSpotOrienteeRecord(document.id, document.data() || {}));
    return { items };
  }

  async function handleMySpotDetails(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const id = clean(payload?.spotCheckId, 120);
    if (!id) throw new HttpsError('invalid-argument', 'Spot Check is required.');
    const snap = await traineeRef(trainee.directoryId).collection('spotChecks').doc(id).get();
    if (!snap.exists || Number(snap.data()?.workflowVersion || 0) < SPOT_WORKFLOW_VERSION) throw new HttpsError('not-found', 'Spot Check was not found.');
    return { item: safeSpotOrienteeRecord(snap.id, snap.data() || {}) };
  }

  async function handleRespondSpot(payload, actor) {
    const { trainee, stableKey } = await resolveOwnTrainee(actor);
    const id = clean(payload?.spotCheckId, 120);
    const comment = clean(payload?.comment, MAX_TEXT);
    if (!id) throw new HttpsError('invalid-argument', 'Spot Check is required.');
    if (comment.length < 10) throw new HttpsError('invalid-argument', 'Add a brief comment before acknowledging this Spot Check.');
    const ref = traineeRef(trainee.directoryId).collection('spotChecks').doc(id);
    const parentRef = trainees().doc(stableKey);
    const nowMs = Date.now();
    let educatorEmployeeId = '';
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const parentSnap = await transaction.get(parentRef);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      const current = snap.data() || {};
      educatorEmployeeId = normalizeEmployeeId(current.educatorEmployeeId, canonicalEmployeeId);
      if (normalizeSpotStatus(current) !== SPOT_STATUS.PENDING_TRAINEE) throw new HttpsError('failed-precondition', 'This Spot Check is no longer awaiting your acknowledgement.');
      const parent = parentSnap.exists ? (parentSnap.data() || {}) : {};
      transaction.set(ref, { status: SPOT_STATUS.PENDING_FINAL, traineeComment: comment, traineeAcknowledgedAtMs: nowMs, updatedAtMs: nowMs }, { merge: true });
      transaction.set(parentRef, {
        ...nextSpotWorkflowCounterState(parent, SPOT_STATUS.PENDING_TRAINEE, SPOT_STATUS.PENDING_FINAL),
        ...latestSpotWorkflowPatch(parent, id, current.dateKey, SPOT_STATUS.PENDING_FINAL, nowMs),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    await Promise.all([
      notifySpot({ eventKey: `spot:${id}:trainee_response:educator`, recipientEmployeeId: educatorEmployeeId, title: 'Trainee responded to Spot Check', body: 'The trainee acknowledged the Spot Check and added a comment. Final approval is ready.', spotCheckId: id, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_FINAL }),
      notifySpot({ eventKey: `spot:${id}:trainee_response:trainee`, recipientEmployeeId: actor.employeeId, title: 'Spot Check response submitted', body: 'Your response was submitted. The Spot Check is awaiting final approval.', spotCheckId: id, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_FINAL }),
    ]);
    return { ok: true, status: SPOT_STATUS.PENDING_FINAL };
  }

  async function loadActiveTraineeEventsForDate(dateKey) {
    if (!isValidIsoDate(dateKey)) return [];
    const snap = await traineeEvents().where('affectedDates', 'array-contains', dateKey).limit(TRAINEE_EVENT_DAY_LIMIT + 1).get();
    if (snap.size > TRAINEE_EVENT_DAY_LIMIT) throw new HttpsError('resource-exhausted', 'Trainee Event day view exceeded the reviewed safety bound.');
    return snap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .filter((item) => item.status === 'active');
  }

  async function loadTraineeScheduleContext(trainee, dateKey) {
    const coverageDocs = await loadTodayCoverageDocs(dateKey);
    const snapshot = buildDutyRosterSnapshot(coverageDocs);
    const row = (snapshot.trainees || []).find((candidate) => rowMatchesIdentities(candidate, [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail])) || null;
    const code = clean(row?.shiftCode, 80).toUpperCase();
    return {
      matched: !!row,
      dateKey,
      shiftCode: code,
      shift: clean(row?.shift, 40),
      area: clean(row?.coverageArea || row?.category, 80),
      section: clean(row?.section, 150),
      unit: clean(row?.unit, 200),
      codeSuggestions: traineeEventCodeSuggestions(code, row?.coverageArea || row?.category, row?.shift),
    };
  }

  function validateTraineeEventPayload(payload, trainee, schedule) {
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, eventType)) throw new HttpsError('invalid-argument', 'Choose a recognized Trainee Event type.');
    const startDate = clean(payload?.startDate, 20);
    const endDate = clean(payload?.endDate || startDate, 20);
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) throw new HttpsError('invalid-argument', 'Choose a valid Trainee Event date range.');
    const affectedDates = enumerateIsoDates(startDate, endDate);
    if (!affectedDates.length) throw new HttpsError('invalid-argument', `Trainee Event duration must be between 1 and ${TRAINEE_EVENT_MAX_DAYS} days.`);
    if (eventType === 'code_change' && affectedDates.length !== 1) throw new HttpsError('invalid-argument', 'Code Change is limited to one day.');
    const rawReason = String(payload?.reason ?? '').trim();
    const rawNotes = String(payload?.notes ?? '').trim();
    if (rawReason.length > MAX_TEXT || rawNotes.length > MAX_TEXT) throw new HttpsError('invalid-argument', `Reason and notes cannot exceed ${MAX_TEXT} characters.`);
    const newShiftCode = clean(payload?.newShiftCode, 80).toUpperCase().replace(/\s+/g, '');
    const requestedNewShift = clean(payload?.newShift || schedule?.shift, 40).toLowerCase();
    if (eventType === 'code_change') {
      if (!newShiftCode || !isOrienteeCode(newShiftCode)) throw new HttpsError('invalid-argument', 'Choose a valid orientee schedule code for Code Change.');
      if (!['day', 'night'].includes(requestedNewShift)) throw new HttpsError('invalid-argument', 'Choose Day or Night for the effective Code Change shift.');
      const currentShift = clean(schedule?.shift, 40).toLowerCase();
      if (schedule?.shiftCode && newShiftCode === clean(schedule.shiftCode, 80).toUpperCase() && requestedNewShift === currentShift) {
        throw new HttpsError('invalid-argument', 'Choose a different code or effective shift.');
      }
    }
    const numericHours = Number(payload?.hours || 0);
    const requiresHours = TRAINEE_EVENT_SUPPORT_TYPES.has(eventType) || TRAINEE_EVENT_TIMING_TYPES.has(eventType);
    if (requiresHours && (!Number.isFinite(numericHours) || numericHours <= 0 || numericHours > 24)) throw new HttpsError('invalid-argument', 'Hours must be greater than 0 and no more than 24.');
    const hours = requiresHours ? Math.round(numericHours * 4) / 4 : 0;
    const impactKind = traineeEventImpactKind(eventType);
    return {
      eventType,
      eventTypeLabel: TRAINEE_EVENT_TYPES[eventType],
      impactKind,
      startDate,
      endDate,
      durationDays: affectedDates.length,
      affectedDates,
      reason: rawReason,
      notes: rawNotes,
      newShiftCode: eventType === 'code_change' ? newShiftCode : '',
      originalShiftCode: clean(schedule?.shiftCode, 80),
      shift: clean(schedule?.shift, 40).toLowerCase(),
      newShift: eventType === 'code_change' ? requestedNewShift : '',
      area: clean(schedule?.area, 80),
      code: clean(payload?.code, 80),
      hours,
      stableKey: stableTraineeKey(trainee.directoryId),
    };
  }

  function traineeEventLockRefs(stableKey, affectedDates, impactKind) {
    if (!['unavailable', 'code_change'].includes(impactKind)) return [];
    return affectedDates.map((dateKey) => traineeEventLocks().doc(`${stableKey}_${dateKey}_schedule`));
  }

  async function handleTraineeEventFormContext(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const dateKey = isValidIsoDate(payload?.dateKey) ? clean(payload.dateKey, 20) : todayIsoRiyadh();
    const [schedule, activeEvents] = await Promise.all([
      loadTraineeScheduleContext(trainee, dateKey),
      loadActiveTraineeEventsForDate(dateKey),
    ]);
    return {
      trainee,
      schedule,
      activeEvents: activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId)),
    };
  }

  async function loadEventsForTrainee(directoryId) {
    const snap = await traineeEvents().where('directoryId', '==', clean(directoryId, 300)).limit(TRAINEE_EVENT_LIST_LIMIT + 1).get();
    if (snap.size > TRAINEE_EVENT_LIST_LIMIT) throw new HttpsError('resource-exhausted', 'Trainee Event history exceeded the reviewed safety bound.');
    return snap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .sort((left, right) => right.startDate.localeCompare(left.startDate) || right.updatedAtMs - left.updatedAtMs);
  }

  async function handleTraineeEventList(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const items = await loadEventsForTrainee(trainee.directoryId);
    const startDate = clean(payload?.startDate, 20);
    const endDate = clean(payload?.endDate, 20);
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    const status = clean(payload?.status, 40).toLowerCase();
    return {
      trainee,
      items: items.filter((item) => {
        if (eventType && eventType !== 'all' && item.eventType !== eventType) return false;
        if (status && status !== 'all' && item.status !== status) return false;
        if (startDate && item.endDate < startDate) return false;
        if (endDate && item.startDate > endDate) return false;
        return true;
      }),
    };
  }

  async function handleTraineeEventDayStatus(payload) {
    const dateKey = isValidIsoDate(payload?.dateKey) ? clean(payload.dateKey, 20) : todayIsoRiyadh();
    const items = await loadActiveTraineeEventsForDate(dateKey);
    return { dateKey, items };
  }

  async function handleSaveTraineeEvent(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to manage Trainee Events.');
    const { trainee } = await getOrientee(payload?.directoryId);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError('invalid-argument', 'Trainee Event request ID is required.');
    const requestedEventId = clean(payload?.eventId, 120);
    const dateForSchedule = clean(payload?.startDate, 20);
    const schedule = await loadTraineeScheduleContext(trainee, dateForSchedule);
    const validated = validateTraineeEventPayload(payload, trainee, schedule);
    const eventId = requestedEventId || deterministicTraineeEventId(actor.uid, clientRequestId);
    const ref = traineeEvents().doc(eventId);
    const nowMs = Date.now();

    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(ref);
      const current = existing.exists ? (existing.data() || {}) : null;
      if (requestedEventId && !existing.exists) throw new HttpsError('not-found', 'Trainee Event was not found.');
      if (clean(current?.source, 80) === 'trainee_attendance' || current?.immutableProjection === true) throw new HttpsError('failed-precondition', 'Attendance-linked Early Leave is managed from Trainee Attendance.');
      if (current && clean(current.directoryId, 300) !== trainee.directoryId) throw new HttpsError('permission-denied', 'Trainee Event belongs to another trainee.');
      if (current && clean(current.status, 40).toLowerCase() === 'cancelled') throw new HttpsError('failed-precondition', 'Cancelled Trainee Events cannot be edited.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (current && expectedRevision && Number(current.revision || 1) !== expectedRevision) throw new HttpsError('aborted', 'Trainee Event changed. Refresh before saving again.');
      if (!requestedEventId && current) {
        if (clean(current.clientRequestId, 200) === clientRequestId) return;
        throw new HttpsError('already-exists', 'Trainee Event request ID already exists.');
      }
      const oldImpact = current ? traineeEventImpactKind(current.eventType) : 'other';
      const oldDates = current && clean(current.status, 40).toLowerCase() === 'active' ? (Array.isArray(current.affectedDates) ? current.affectedDates : []) : [];
      const oldLocks = traineeEventLockRefs(validated.stableKey, oldDates, oldImpact);
      const newLocks = traineeEventLockRefs(validated.stableKey, validated.affectedDates, validated.impactKind);
      const lockMap = new Map([...oldLocks, ...newLocks].map((lockRef) => [lockRef.path, lockRef]));
      const lockSnaps = await Promise.all(Array.from(lockMap.values()).map((lockRef) => transaction.get(lockRef)));
      for (const lockSnap of lockSnaps) {
        const owner = lockSnap.exists ? clean(lockSnap.data()?.eventId, 120) : '';
        if (owner && owner !== eventId && newLocks.some((lockRef) => lockRef.path === lockSnap.ref.path)) {
          throw new HttpsError('already-exists', 'Another schedule-impacting Trainee Event already exists on one of the selected dates.');
        }
      }
      const revision = current ? Math.max(1, Number(current.revision || 1)) + 1 : 1;
      const record = {
        schemaVersion: 1,
        directoryId: trainee.directoryId,
        stableKey: validated.stableKey,
        orienteeId: trainee.orienteeId,
        traineeName: trainee.displayName,
        traineeEmail: trainee.kfmcEmail,
        eventType: validated.eventType,
        eventTypeLabel: validated.eventTypeLabel,
        impactKind: validated.impactKind,
        status: 'active',
        startDate: validated.startDate,
        endDate: validated.endDate,
        durationDays: validated.durationDays,
        affectedDates: validated.affectedDates,
        originalShiftCode: validated.originalShiftCode,
        newShiftCode: validated.newShiftCode,
        shift: validated.shift,
        newShift: validated.newShift,
        area: validated.area,
        code: validated.code,
        hours: validated.hours,
        reason: validated.reason,
        notes: validated.notes,
        clientRequestId,
        revision,
        createdAtMs: current ? Number(current.createdAtMs || nowMs) : nowMs,
        createdByUid: current ? clean(current.createdByUid, 200) : actor.uid,
        createdByEmployeeId: current ? clean(current.createdByEmployeeId, 120) : actor.employeeId,
        createdByName: current ? clean(current.createdByName, 250) : actor.name,
        updatedAtMs: nowMs,
        updatedByUid: actor.uid,
        updatedByEmployeeId: actor.employeeId,
        updatedByName: actor.name,
        cancelledAtMs: 0,
        cancelledByUid: '',
        cancelledByEmployeeId: '',
        cancelledByName: '',
        createdAt: current?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (current) transaction.set(ref, record, { merge: false }); else transaction.create(ref, record);
      transaction.create(traineeEventAudits().doc(`${eventId}_${String(revision).padStart(4, '0')}`), {
        schemaVersion: 1, recordType: 'trainee_event_audit', action: current ? 'update' : 'create', eventId, revision,
        directoryId: trainee.directoryId, orienteeId: trainee.orienteeId, eventType: validated.eventType,
        startDate: validated.startDate, endDate: validated.endDate, status: 'active', changedAtMs: nowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(), changedByUid: actor.uid,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name,
      });
      for (const lockRef of oldLocks) {
        if (!newLocks.some((candidate) => candidate.path === lockRef.path)) transaction.delete(lockRef);
      }
      for (const lockRef of newLocks) {
        transaction.set(lockRef, { schemaVersion: 1, eventId, directoryId: trainee.directoryId, dateKey: lockRef.id.split('_').slice(-2, -1)[0] || '', impactKind: validated.impactKind, updatedAtMs: nowMs }, { merge: false });
      }
    });
    return { ok: true, eventId };
  }

  async function handleCancelTraineeEvent(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to manage Trainee Events.');
    const eventId = clean(payload?.eventId, 120);
    const rawReason = String(payload?.reason ?? '').trim();
    if (!eventId) throw new HttpsError('invalid-argument', 'Trainee Event is required.');
    if (rawReason.length < 5 || rawReason.length > MAX_TEXT) throw new HttpsError('invalid-argument', 'Cancellation reason must be 5 to 4000 characters.');
    const ref = traineeEvents().doc(eventId);
    const nowMs = Date.now();
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Trainee Event was not found.');
      const current = snap.data() || {};
      if (clean(current.source, 80) === 'trainee_attendance' || current.immutableProjection === true) throw new HttpsError('failed-precondition', 'Attendance-linked Early Leave is managed from Trainee Attendance.');
      if (clean(current.status, 40).toLowerCase() === 'cancelled') throw new HttpsError('failed-precondition', 'Trainee Event is already cancelled.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && Number(current.revision || 1) !== expectedRevision) throw new HttpsError('aborted', 'Trainee Event changed. Refresh before cancelling.');
      const revision = Math.max(1, Number(current.revision || 1)) + 1;
      const locks = traineeEventLockRefs(clean(current.stableKey, 120), Array.isArray(current.affectedDates) ? current.affectedDates : [], traineeEventImpactKind(current.eventType));
      await Promise.all(locks.map((lockRef) => transaction.get(lockRef)));
      transaction.set(ref, {
        status: 'cancelled', revision, cancellationReason: rawReason, cancelledAtMs: nowMs,
        cancelledAt: admin.firestore.FieldValue.serverTimestamp(), cancelledByUid: actor.uid,
        cancelledByEmployeeId: actor.employeeId, cancelledByName: actor.name,
        updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedByUid: actor.uid, updatedByEmployeeId: actor.employeeId, updatedByName: actor.name,
      }, { merge: true });
      transaction.create(traineeEventAudits().doc(`${eventId}_${String(revision).padStart(4, '0')}`), {
        schemaVersion: 1, recordType: 'trainee_event_audit', action: 'cancel', eventId, revision,
        directoryId: clean(current.directoryId, 300), orienteeId: clean(current.orienteeId, 120), eventType: clean(current.eventType, 80),
        startDate: clean(current.startDate, 20), endDate: clean(current.endDate, 20), status: 'cancelled', cancellationReason: rawReason,
        changedAtMs: nowMs, changedAt: admin.firestore.FieldValue.serverTimestamp(), changedByUid: actor.uid,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name,
      });
      for (const lockRef of locks) transaction.delete(lockRef);
    });
    return { ok: true, cancelled: true };
  }

  function normalizeReportPeriods(payload) {
    const input = Array.isArray(payload?.periods) ? payload.periods.slice(0, TRAINEE_EVENT_MAX_REPORT_PERIODS) : [];
    if (!input.length) throw new HttpsError('invalid-argument', 'Add at least one report period.');
    return input.map((period, index) => {
      const startDate = clean(period?.startDate, 20);
      const endDate = clean(period?.endDate, 20);
      const diff = isoDateDiffDays(startDate, endDate);
      if (diff < 0 || diff + 1 > TRAINEE_EVENT_MAX_REPORT_DAYS) throw new HttpsError('invalid-argument', `Report period ${index + 1} must be between 1 and ${TRAINEE_EVENT_MAX_REPORT_DAYS} days.`);
      return { id: clean(period?.id, 80) || `period_${index + 1}`, startDate, endDate };
    });
  }

  async function handleTraineeEventReport(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const periods = normalizeReportPeriods(payload);
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    if (eventType && eventType !== 'all' && !Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, eventType)) {
      throw new HttpsError('invalid-argument', 'Choose a recognized Trainee Event type.');
    }
    const includeCancelled = payload?.includeCancelled === true;
    const allItems = await loadEventsForTrainee(trainee.directoryId);
    const items = allItems.filter((item) => {
      if (!includeCancelled && item.status === 'cancelled') return false;
      if (eventType && eventType !== 'all' && item.eventType !== eventType) return false;
      return periods.some((period) => item.endDate >= period.startDate && item.startDate <= period.endDate);
    });
    const periodSummaries = periods.map((period) => {
      const periodItems = items.filter((item) => item.endDate >= period.startDate && item.startDate <= period.endDate);
      const affectedDays = new Set(periodItems.flatMap((item) => (item.affectedDates || []).filter((dateKey) => dateKey >= period.startDate && dateKey <= period.endDate)));
      return {
        ...period,
        eventCount: periodItems.length,
        affectedDayCount: affectedDays.size,
        unavailableDayCount: new Set(periodItems.filter((item) => item.impactKind === 'unavailable').flatMap((item) => (item.affectedDates || []).filter((dateKey) => dateKey >= period.startDate && dateKey <= period.endDate))).size,
      };
    });
    const typeTotals = {};
    items.forEach((item) => { typeTotals[item.eventType] = Number(typeTotals[item.eventType] || 0) + 1; });
    return {
      trainee,
      periods,
      items,
      summary: {
        eventCount: items.length,
        activeCount: items.filter((item) => item.status === 'active').length,
        cancelledCount: items.filter((item) => item.status === 'cancelled').length,
        totalAffectedDays: new Set(items.flatMap((item) => item.affectedDates || [])).size,
        unavailableDays: new Set(items.filter((item) => item.impactKind === 'unavailable').flatMap((item) => item.affectedDates || [])).size,
        typeTotals,
      },
      periodSummaries,
      generatedAtMs: Date.now(),
    };
  }

  async function handleTraineeEventOverviewReport(payload, actor) {
    const periods = normalizeReportPeriods(payload);
    const directorySnap = await db.collection('orienteeDirectory').limit(TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT + 1).get();
    if (directorySnap.size > TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT) throw new HttpsError('resource-exhausted', 'Active trainee directory exceeded the reviewed report safety bound.');
    const trainees = directorySnap.docs
      .map((document) => toOrienteeDto(document))
      .filter((trainee) => trainee.orienteeActive)
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.orienteeId.localeCompare(right.orienteeId));

    const minStart = periods.reduce((value, period) => value && value < period.startDate ? value : period.startDate, '');
    const maxEnd = periods.reduce((value, period) => value && value > period.endDate ? value : period.endDate, '');
    const earliestPossibleStart = addIsoDays(minStart, -(TRAINEE_EVENT_MAX_DAYS - 1));
    const eventSnap = await traineeEvents()
      .where('startDate', '>=', earliestPossibleStart)
      .where('startDate', '<=', maxEnd)
      .limit(TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT + 1)
      .get();
    if (eventSnap.size > TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT) throw new HttpsError('resource-exhausted', 'Trainee Event report exceeded the reviewed event safety bound.');

    const eventTypes = Object.keys(TRAINEE_EVENT_TYPES);
    const blankTotals = () => Object.fromEntries(eventTypes.map((type) => [type, 0]));
    const relevant = eventSnap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .filter((item) => item.status === 'active')
      .filter((item) => Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, item.eventType))
      .filter((item) => periods.some((period) => item.endDate >= period.startDate && item.startDate <= period.endDate));

    const byDirectory = new Map();
    const summaryTypeTotals = blankTotals();
    for (const item of relevant) {
      const directoryId = clean(item.directoryId, 300);
      if (!directoryId) continue;
      if (!byDirectory.has(directoryId)) byDirectory.set(directoryId, { eventCount: 0, typeTotals: blankTotals() });
      const bucket = byDirectory.get(directoryId);
      bucket.eventCount += 1;
      bucket.typeTotals[item.eventType] = Number(bucket.typeTotals[item.eventType] || 0) + 1;
      summaryTypeTotals[item.eventType] = Number(summaryTypeTotals[item.eventType] || 0) + 1;
    }

    const rows = trainees.map((trainee) => {
      const bucket = byDirectory.get(trainee.directoryId) || { eventCount: 0, typeTotals: blankTotals() };
      return {
        trainee,
        trainingMonths: elapsedTrainingMonths(trainee.startDate, actor.todayDateKey),
        eventCount: bucket.eventCount,
        typeTotals: bucket.typeTotals,
      };
    });

    return {
      periods,
      rows,
      summary: {
        traineeCount: rows.length,
        eventCount: relevant.length,
        typeTotals: summaryTypeTotals,
      },
      asOfDate: actor.todayDateKey,
      generatedAtMs: Date.now(),
    };
  }

  async function handleTraineeEventHome(actor) {
    const dateKey = actor.todayDateKey || todayIsoRiyadh();
    const activeEvents = await loadActiveTraineeEventsForDate(dateKey);
    const effective = normalizeRole(actor?.data?.effectivePersonType);
    if (actor.role === 'orientee' || effective === 'orientee') {
      const { trainee } = await resolveOwnTrainee(actor);
      const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId));
      return { dateKey, selfEvent: primaryTraineeEvent(matching), traineeEvents: [] };
    }
    const coverageDocs = await loadTodayCoverageDocs(dateKey);
    const dutySnapshot = applyTraineeEventsToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), activeEvents, canonicalEmployeeId);
    const manualSnap = await db.collection('orienteeManualAssignments').where('date', '==', dateKey).limit(200).get();
    const manualAssignments = manualSnap.docs.map((document) => ({ id: document.id, ...(document.data() || {}) })).filter((item) => clean(item.status, 40).toLowerCase() !== 'inactive');
    const assigned = [];
    for (const row of dutySnapshot.trainees || []) {
      const rowId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
      const manual = manualAssignments.find((item) => normalizeEmployeeId(item?.orienteeEmployeeIdNormalized || item?.orienteeEmployeeId, canonicalEmployeeId) === rowId);
      const manualTrainer = normalizeEmployeeId(manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId, canonicalEmployeeId);
      const dutyContext = manual ? null : buildDutyContextForTrainee(dutySnapshot, [row?.employeeId, ...(row?.identities || []), row?.email], dateKey);
      if ((manualTrainer && manualTrainer === actor.employeeId) || (!manualTrainer && dutyContext?.preceptorEmployeeId === actor.employeeId)) {
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [row?.employeeId, ...(row?.identities || []), row?.email], canonicalEmployeeId));
        assigned.push({ orienteeId: rowId || clean(row?.employeeId, 120), displayName: clean(row?.displayName, 250), event: primaryTraineeEvent(matching) });
      }
    }
    return { dateKey, selfEvent: null, traineeEvents: assigned.filter((item) => item.event) };
  }

  async function loadHistory(directoryId, cursorKey) {
    const ref = traineeRef(directoryId).collection('spotChecks');
    let query = ref.orderBy('historySortKey', 'desc').limit(HISTORY_LIMIT);
    const cursor = clean(cursorKey, 180);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    const items = snapshot.docs.map((document) => spotCheckSummary(document.id, document.data() || {}));
    const lastRaw = snapshot.size === HISTORY_LIMIT && snapshot.docs.length
      ? (snapshot.docs[snapshot.docs.length - 1].data() || {})
      : null;
    return {
      items,
      nextCursorKey: lastRaw ? clean(lastRaw.historySortKey, 180) || null : null,
    };
  }

  async function handleRecent(actor) {
    const [snapshot, activeEvents] = await Promise.all([
      trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    return { items: snapshot.docs.map((document) => {
      const summary = summaryDto(document);
      const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [summary.directoryId, summary.orienteeId, summary.kfmcEmail], canonicalEmployeeId));
      return { ...summary, activeEvent: primaryTraineeEvent(matching) };
    }) };
  }

  async function handleSpotProgress(actor) {
    const [snapshot, activeEvents] = await Promise.all([
      trainees().orderBy('latestSpotCheckUpdatedAtMs', 'desc').limit(SPOT_PROGRESS_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    return {
      trainees: snapshot.docs
        .map(summaryDto)
        .filter((item) => item.workflowV2SpotCheckCount > 0)
        .map((item) => ({
          ...item,
          activeEvent: primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [item.directoryId, item.orienteeId, item.kfmcEmail], canonicalEmployeeId))),
        })),
    };
  }

  async function handleHome(actor) {
    const [dutySnapshot, recentSnapshot, activeEvents] = await Promise.all([
      operationalDutySnapshot(actor),
      trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const effectiveDutySnapshot = applyTraineeEventsToDutySnapshot(dutySnapshot, activeEvents, canonicalEmployeeId);
    return {
      todayDateKey: actor.todayDateKey,
      onDutyTrainees: buildOnDutyTraineeOptions(effectiveDutySnapshot, actor.todayDateKey).map((option) => {
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [option.rosterIdentity, option.email], canonicalEmployeeId));
        return { ...option, activeEvent: primaryTraineeEvent(matching) };
      }),
      recent: recentSnapshot.docs.map((document) => {
        const summary = summaryDto(document);
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [summary.directoryId, summary.orienteeId, summary.kfmcEmail], canonicalEmployeeId));
        return { ...summary, activeEvent: primaryTraineeEvent(matching) };
      }),
    };
  }

  async function handleDutyContext(payload, actor) {
    const [{ trainee }, dutySnapshot, activeEvents] = await Promise.all([
      getOrientee(payload?.directoryId),
      operationalDutySnapshot(actor),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const identities = [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail];
    const effective = applyTraineeEventsToDutySnapshot(dutySnapshot, activeEvents, canonicalEmployeeId);
    const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, identities, canonicalEmployeeId));
    return { context: { ...buildDutyContextForTrainee(effective, identities, actor.todayDateKey), activeEvent: primaryTraineeEvent(matching) } };
  }

  async function handleSearch(payload, actor) {
    const searchText = clean(payload?.query, 150);
    const token = searchText.toLowerCase().replace(/\s+/g, ' ').trim().split(' ')[0];
    if (token.length < 2) return { items: [] };
    const rows = new Map();
    const exact = await db.collection('orienteeDirectory').doc(searchText).get();
    if (exact.exists) {
      const value = toOrienteeDto(exact);
      if (value.orienteeActive) rows.set(value.directoryId, value);
    }
    if (!rows.size) {
      const snapshot = await db.collection('orienteeDirectory').where('searchTokens', 'array-contains', token).limit(SEARCH_LIMIT).get();
      snapshot.docs.forEach((document) => {
        const value = toOrienteeDto(document);
        if (value.orienteeActive) rows.set(value.directoryId, value);
      });
    }
    const activeEvents = await loadActiveTraineeEventsForDate(actor.todayDateKey);
    return { items: Array.from(rows.values()).slice(0, SEARCH_LIMIT).map((value) => ({
      ...value,
      activeEvent: primaryTraineeEvent(activeEvents.filter((item) => traineeEventMatchesIdentity(item, [value.directoryId, value.orienteeId, value.kfmcEmail], canonicalEmployeeId))),
    })) };
  }

  async function handleTrainee(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const [summaryDocument, activeEvents] = await Promise.all([
      traineeRef(trainee.directoryId).get(),
      loadActiveTraineeEventsForDate(todayIsoRiyadh()),
    ]);
    const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId));
    return {
      trainee: { ...trainee, activeEvent: primaryTraineeEvent(matching) },
      summary: summaryDocument.exists ? { ...summaryDto(summaryDocument), activeEvent: primaryTraineeEvent(matching) } : null,
      history: [],
      nextCursorKey: null,
    };
  }

  async function handleHistory(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    return loadHistory(trainee.directoryId, payload?.cursorKey);
  }

  async function handleDetails(payload, actor) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    if (!spotCheckId) throw new HttpsError('invalid-argument', 'Spot Check ID is required.');
    const document = await traineeRef(trainee.directoryId).collection('spotChecks').doc(spotCheckId).get();
    if (!document.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
    const raw = document.data() || {};
    return { item: detailsDto(document.id, raw), canFinalize: !actor?.viewAsPreview && canFinalizeSpot(actor, raw), canDelete: !actor?.viewAsPreview && isSpotHubAdmin(actor) };
  }

  function validateSubmit(payload) {
    const directoryId = clean(payload?.directoryId, 300);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const dateKey = clean(payload?.dateKey, 20);
    if (!directoryId || !clientRequestId || !isValidIsoDate(dateKey)) {
      throw new HttpsError('invalid-argument', 'Trainee, request ID, and date are required.');
    }
    if (Number(payload?.templateVersion) !== TEMPLATE_VERSION) throw new HttpsError('failed-precondition', 'Spot Check template version is not supported.');
    const workflowVersion = Number(payload?.workflowVersion || 1) >= SPOT_WORKFLOW_VERSION ? SPOT_WORKFLOW_VERSION : 1;
    const responses = sanitizeResponses(payload?.responses);
    const rawDecision = clean(payload?.decision, 20).toLowerCase();
    if (workflowVersion < SPOT_WORKFLOW_VERSION && !Object.keys(responses).length) throw new HttpsError('invalid-argument', 'Assess at least one checklist item.');
    if (workflowVersion < SPOT_WORKFLOW_VERSION && rawDecision !== 'approved' && rawDecision !== 'rejected') throw new HttpsError('invalid-argument', 'Approve or Reject is required.');
    const decision = rawDecision === 'rejected' ? 'rejected' : 'approved';
    const workloadHandled = clampInteger(payload?.workloadHandled, 0, 1000, 0);
    const workloadTotal = clampInteger(payload?.workloadTotal, 0, 1000, 0);
    if (workloadHandled > workloadTotal) throw new HttpsError('invalid-argument', 'Patients handled cannot exceed total assignment.');
    const totalMonths = clampInteger(payload?.totalMonths, 0, 240, 0);
    const level = clean(payload?.level, 40).toLowerCase();
    const educatorComments = clean(payload?.educatorComments, MAX_TEXT);
    const preceptorRecommendations = clean(payload?.preceptorRecommendations, MAX_TEXT);
    const precepteeRecommendations = clean(payload?.precepteeReflectionStatus, MAX_TEXT);
    if (workflowVersion >= SPOT_WORKFLOW_VERSION) {
      if (!SPOT_LEVELS.has(level)) throw new HttpsError('invalid-argument', 'Select the trainee level.');
      if (![educatorComments, preceptorRecommendations, precepteeRecommendations].some((value) => value.length >= 10)) throw new HttpsError('invalid-argument', 'Add at least one comment or recommendation before submitting this Spot Check.');
    }
    return { directoryId, clientRequestId, dateKey, workflowVersion, responses, decision, workloadHandled, workloadTotal, totalMonths, level, educatorComments, preceptorRecommendations, precepteeRecommendations };
  }

  async function handleSubmit(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to submit a Spot Check.');
    const validated = validateSubmit(payload);
    if (validated.dateKey !== actor.todayDateKey) throw new HttpsError('invalid-argument', 'Spot Check date must be today in Riyadh.');
    const [{ trainee }, dutySnapshot, activeEvents] = await Promise.all([
      getOrientee(validated.directoryId),
      operationalDutySnapshot(actor),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const identities = [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail];
    const matchingTraineeEvents = activeEvents.filter((item) => traineeEventMatchesIdentity(item, identities, canonicalEmployeeId));
    const blockingTraineeEvent = primaryTraineeEvent(matchingTraineeEvents.filter((item) => item.impactKind === 'unavailable'));
    if (blockingTraineeEvent) throw new HttpsError('failed-precondition', `Spot Check is unavailable while ${blockingTraineeEvent.eventTypeLabel || 'a Trainee Event'} is active.`);
    const dutyContext = buildDutyContextForTrainee(applyTraineeEventsToDutySnapshot(dutySnapshot, matchingTraineeEvents, canonicalEmployeeId), identities, actor.todayDateKey);
    const strictDutyContext = Number(payload?.dutyContextVersion) === DUTY_CONTEXT_VERSION;
    const controlled = {
      shift: resolveControlledDutyChoice({ value: payload?.shift, options: dutyContext.shiftOptions, preferred: dutyContext.shift, strict: strictDutyContext, fieldLabel: 'Shift', HttpsError }),
      section: resolveControlledDutyChoice({ value: payload?.section, options: dutyContext.sectionOptions, preferred: dutyContext.section, strict: strictDutyContext, fieldLabel: 'Section', HttpsError }),
      category: resolveControlledDutyChoice({ value: payload?.category, options: dutyContext.categoryOptions, preferred: dutyContext.category, strict: strictDutyContext, fieldLabel: 'Category', HttpsError }),
      unit: resolveControlledDutyChoice({ value: payload?.unit, options: dutyContext.unitOptions, preferred: dutyContext.unit, strict: strictDutyContext, fieldLabel: 'Unit', HttpsError }),
    };
    const requestedPreceptorId = clean(payload?.preceptorEmployeeId, 120);
    const requestedPreceptorEmail = cleanEmail(payload?.preceptorEmail);
    const preceptor = requestedPreceptorId
      ? dutyContext.preceptorCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === requestedPreceptorId.toLowerCase())
      : requestedPreceptorEmail
        ? dutyContext.preceptorCandidates.find((row) => cleanEmail(row.email) === requestedPreceptorEmail)
        : null;
    if (strictDutyContext && requestedPreceptorId && !preceptor) throw new HttpsError('invalid-argument', "Preceptor must be selected from today's on-duty staff.");
    const canonicalPayload = {
      ...payload,
      dutyContextVersion: strictDutyContext ? DUTY_CONTEXT_VERSION : 0,
      ...controlled,
      preceptorEmployeeId: preceptor?.employeeId || (strictDutyContext ? '' : requestedPreceptorId),
      preceptorName: preceptor?.displayName || (strictDutyContext ? '' : clean(payload?.preceptorName, 250)),
      preceptorEmail: preceptor?.email || (strictDutyContext ? '' : requestedPreceptorEmail),
    };
    const stableKey = stableTraineeKey(trainee.directoryId);
    const parentRef = trainees().doc(stableKey);
    const spotCheckId = deterministicSpotCheckId(actor.uid, validated.clientRequestId);
    const checkRef = parentRef.collection('spotChecks').doc(spotCheckId);
    const requestFingerprint = submitFingerprint(validated, canonicalPayload);
    const workflowV2 = validated.workflowVersion >= SPOT_WORKFLOW_VERSION;
    const observedAtMs = Date.now();
    const checkHistorySortKey = historySortKey(observedAtMs, spotCheckId);
    const workloadPercent = validated.workloadTotal > 0
      ? Math.min(100, Math.round((validated.workloadHandled / validated.workloadTotal) * 100))
      : 0;
    const doneCount = Object.values(validated.responses).filter((item) => item.state === 'done').length;
    const reviewCount = Object.values(validated.responses).filter((item) => item.state === 'review').length;

    let duplicate = false;
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(checkRef);
      if (existing.exists) {
        const existingData = existing.data() || {};
        if (clean(existingData.requestFingerprint, 100) !== requestFingerprint) {
          throw new HttpsError('already-exists', 'This Spot Check request ID was already used with different content.');
        }
        duplicate = true;
        return;
      }
      const summarySnapshot = await transaction.get(parentRef);
      const current = summarySnapshot.exists ? (summarySnapshot.data() || {}) : {};
      const next = workflowV2 ? {} : buildNextSummaryState({
        current,
        responses: validated.responses,
        dateKey: validated.dateKey,
        spotCheckId,
        observedAtMs,
        workloadPercent,
      });
      const workflowProgress = workflowV2 ? nextSpotWorkflowCounterState(current, '', SPOT_STATUS.PENDING_TRAINEE) : null;
      const check = {
        schemaVersion: workflowV2 ? 2 : 1,
        ...(workflowV2 ? { workflowVersion: SPOT_WORKFLOW_VERSION, status: SPOT_STATUS.PENDING_TRAINEE } : {}),
        templateVersion: TEMPLATE_VERSION,
        dutyContextVersion: canonicalPayload.dutyContextVersion || 0,
        directoryId: trainee.directoryId,
        stableKey,
        precepteeId: trainee.orienteeId,
        precepteeName: trainee.displayName,
        precepteeEmail: trainee.kfmcEmail,
        educatorEmployeeId: actor.employeeId,
        educatorName: actor.name,
        educatorEmail: actor.email,
        accessReason: actor.accessReason,
        preceptorEmployeeId: preceptor?.employeeId || '',
        preceptorName: preceptor?.displayName || '',
        preceptorEmail: preceptor?.email || '',
        dateKey: validated.dateKey,
        shift: controlled.shift,
        section: controlled.section,
        category: controlled.category,
        unit: controlled.unit,
        workloadHandled: validated.workloadHandled,
        workloadTotal: validated.workloadTotal,
        workloadPercent,
        ...(workflowV2 ? { totalMonths: validated.totalMonths, level: validated.level } : {}),
        responses: validated.responses,
        doneCount,
        reviewCount,
        additionalObservedActivity: clean(payload?.additionalObservedActivity, MAX_TEXT),
        educatorComments: validated.educatorComments,
        assignments: clean(payload?.assignments, MAX_TEXT),
        preceptorRecommendations: workflowV2 ? validated.preceptorRecommendations : clean(payload?.preceptorRecommendations, MAX_TEXT),
        precepteeReflectionStatus: workflowV2 ? validated.precepteeRecommendations : clean(payload?.precepteeReflectionStatus, MAX_TEXT),
        decision: validated.decision,
        ...(workflowV2 ? { traineeComment: '', traineeAcknowledgedAtMs: 0, finalizedAtMs: 0, finalizedByEmployeeId: '', finalizedByName: '', updatedAtMs: observedAtMs } : {}),
        clientRequestId: validated.clientRequestId,
        requestFingerprint,
        historySortKey: checkHistorySortKey,
        submittedAtMs: observedAtMs,
        submittedAt: admin.firestore.Timestamp.fromMillis(observedAtMs),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.create(checkRef, check);
      transaction.set(parentRef, {
        schemaVersion: workflowV2 ? Math.max(2, Number(current.schemaVersion || 1)) : Number(current.schemaVersion || 1),
        directoryId: trainee.directoryId,
        displayName: trainee.displayName,
        orienteeId: trainee.orienteeId,
        kfmcEmail: trainee.kfmcEmail,
        level: trainee.level,
        startDate: trainee.startDate,
        finishDate: trainee.finishDate,
        spotCheckCount: Number(current.spotCheckCount || 0) + 1,
        lastSpotCheckAtMs: observedAtMs,
        lastSpotCheckAt: admin.firestore.Timestamp.fromMillis(observedAtMs),
        ...(workflowV2 ? {
          ...workflowProgress,
          ...latestSpotWorkflowPatch(current, spotCheckId, validated.dateKey, SPOT_STATUS.PENDING_TRAINEE, observedAtMs, true),
        } : {}),
        ...next,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(summarySnapshot.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
      }, { merge: true });
      if (workflowV2) writeTrainerReviewProjection({
        transaction, db, trainerEmployeeId: normalizeEmployeeId(preceptor?.employeeId, canonicalEmployeeId), reviewType: 'spot_check', sourceId: spotCheckId,
        directoryId: trainee.directoryId, traineeName: trainee.displayName, orienteeId: trainee.orienteeId,
        finishDate: trainee.finishDate, dateKey: validated.dateKey, evaluatorName: actor.name, createdAtMs: observedAtMs,
      });
    });
    if (workflowV2 && !duplicate) {
      await notifySpot({ eventKey: `spot:${spotCheckId}:submitted`, recipientEmployeeId: trainee.orienteeId, title: 'New Spot Check', body: 'A Clinical Spot Check is ready for your review and acknowledgement.', spotCheckId, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_TRAINEE });
    }
    return { ok: true, spotCheckId, duplicate };
  }

  async function handleFinalizeSpot(payload, actor) {
    const directoryId = clean(payload?.directoryId, 300);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    if (!directoryId || !spotCheckId) throw new HttpsError('invalid-argument', 'Trainee and Spot Check are required.');
    const parentRef = traineeRef(directoryId);
    const ref = parentRef.collection('spotChecks').doc(spotCheckId);
    const nowMs = Date.now();
    let orienteeId = '';
    let educatorEmployeeId = '';
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const parentSnap = await transaction.get(parentRef);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      const current = snap.data() || {};
      orienteeId = normalizeEmployeeId(current.precepteeId, canonicalEmployeeId);
      educatorEmployeeId = normalizeEmployeeId(current.educatorEmployeeId, canonicalEmployeeId);
      if (!canFinalizeSpot(actor, current)) throw new HttpsError('permission-denied', 'Only the original educator or Educator Hub administrator can give final approval when the trainee response is ready.');
      const parent = parentSnap.exists ? (parentSnap.data() || {}) : {};
      transaction.set(ref, { status: SPOT_STATUS.FINALIZED, finalizedAtMs: nowMs, finalizedByEmployeeId: actor.employeeId, finalizedByName: actor.name, updatedAtMs: nowMs }, { merge: true });
      transaction.set(parentRef, {
        ...nextSpotWorkflowCounterState(parent, SPOT_STATUS.PENDING_FINAL, SPOT_STATUS.FINALIZED),
        ...latestSpotWorkflowPatch(parent, spotCheckId, current.dateKey, SPOT_STATUS.FINALIZED, nowMs),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    const notifications = [
      notifySpot({ eventKey: `spot:${spotCheckId}:finalized:trainee`, recipientEmployeeId: orienteeId, title: 'Spot Check finalized', body: 'Your Clinical Spot Check has received final approval.', spotCheckId, directoryId, status: SPOT_STATUS.FINALIZED }),
    ];
    if (educatorEmployeeId && educatorEmployeeId !== actor.employeeId) notifications.push(
      notifySpot({ eventKey: `spot:${spotCheckId}:finalized:educator`, recipientEmployeeId: educatorEmployeeId, title: 'Spot Check finalized', body: 'An Educator Hub administrator finalized a Spot Check you submitted.', spotCheckId, directoryId, status: SPOT_STATUS.FINALIZED }),
    );
    await Promise.all(notifications);
    return { ok: true, status: SPOT_STATUS.FINALIZED };
  }

  async function handleDeleteSpot(payload, actor) {
    if (!isSpotHubAdmin(actor)) throw new HttpsError('permission-denied', 'Only Owner or employee 8994 can delete Spot Checks.');
    const directoryId = clean(payload?.directoryId, 300);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    const reason = String(payload?.reason ?? '').trim();
    if (!directoryId || !spotCheckId) throw new HttpsError('invalid-argument', 'Trainee and Spot Check are required.');
    if (reason.length < 10) throw new HttpsError('invalid-argument', 'Delete reason must be at least 10 characters.');
    if (reason.length > MAX_TEXT) throw new HttpsError('invalid-argument', `Delete reason cannot exceed ${MAX_TEXT} characters.`);

    const parentRef = traineeRef(directoryId);
    const spotChecksRef = parentRef.collection('spotChecks');
    const ref = spotChecksRef.doc(spotCheckId);
    const auditRef = parentRef.collection('deletedSpotChecks').doc(spotCheckId);
    const rebuildQuery = spotChecksRef.orderBy('historySortKey', 'asc').limit(SPOT_DELETE_REBUILD_LIMIT + 1);
    const nowMs = Date.now();

    await db.runTransaction(async (transaction) => {
      const [snap, parentSnap, allSnap] = await Promise.all([
        transaction.get(ref),
        transaction.get(parentRef),
        transaction.get(rebuildQuery),
      ]);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      if (!parentSnap.exists) throw new HttpsError('failed-precondition', 'Spot Check summary is missing. Delete was not applied.');
      if (allSnap.size > SPOT_DELETE_REBUILD_LIMIT) {
        throw new HttpsError('resource-exhausted', `Safe Spot Check delete supports up to ${SPOT_DELETE_REBUILD_LIMIT} records for one trainee.`);
      }
      const parentCount = Math.max(0, Number(parentSnap.data()?.spotCheckCount || 0));
      if (parentCount !== allSnap.size || !allSnap.docs.some((document) => document.id === spotCheckId)) {
        throw new HttpsError('failed-precondition', 'Spot Check summary and source records are inconsistent. Delete was not applied.');
      }

      const current = snap.data() || {};
      const remaining = allSnap.docs
        .filter((document) => document.id !== spotCheckId)
        .map((document) => ({ id: document.id, raw: document.data() || {} }));
      let rebuilt;
      try {
        rebuilt = rebuildSpotDerivedStateAfterDelete(parentSnap.data() || {}, remaining);
      } catch (error) {
        throw new HttpsError('failed-precondition', clean(error?.message || 'Spot Check summary could not be rebuilt safely.', 300));
      }

      const trainerId = normalizeEmployeeId(current.preceptorEmployeeId, canonicalEmployeeId);
      const projectionId = Number(current.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION
        ? trainerReviewProjectionId('spot_check', spotCheckId)
        : '';
      const trainerProjectionRef = trainerId && projectionId ? trainerReviewItemRef(db, trainerId, projectionId) : null;

      transaction.create(auditRef, {
        schemaVersion: 1,
        recordType: 'spot_check_delete_tombstone',
        spotCheckId,
        directoryId,
        stableKey: clean(current.stableKey || parentSnap.id, 120),
        previousWorkflowVersion: Number(current.workflowVersion || 0),
        previousStatus: clean(current.status, 60),
        previousDateKey: clean(current.dateKey, 20),
        precepteeId: clean(current.precepteeId, 120),
        educatorEmployeeId: clean(current.educatorEmployeeId, 120),
        preceptorEmployeeId: clean(current.preceptorEmployeeId, 120),
        submittedAtMs: Number(current.submittedAtMs || toMs(current.submittedAt)) || 0,
        finalizedAtMs: Number(current.finalizedAtMs || 0),
        requestFingerprint: clean(current.requestFingerprint, 100),
        deletedAt: admin.firestore.Timestamp.fromMillis(nowMs),
        deletedAtMs: nowMs,
        deletedByUid: actor.uid,
        deletedByEmployeeId: actor.employeeId,
        deletedByName: actor.name,
        reason,
      });
      transaction.delete(ref);
      if (trainerProjectionRef) transaction.delete(trainerProjectionRef);

      if (!remaining.length) {
        transaction.delete(parentRef);
      } else {
        transaction.set(parentRef, {
          ...rebuilt,
          lastSpotCheckAt: admin.firestore.Timestamp.fromMillis(rebuilt.lastSpotCheckAtMs),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
    });
    return { ok: true, deleted: true };
  }

  return async function educatorHubHandler(payload = {}, context = {}) {
    const action = clean(payload?.action, 40).toLowerCase();
    if (['trainer_reviews_home', 'trainer_reviews_list', 'trainer_review_details', 'trainer_review_view'].includes(action)) {
      const realActor = await resolveActor(context || {});
      const trainerActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      if (action === 'trainer_reviews_home') return handleTrainerReviewsHome(trainerActor);
      if (action === 'trainer_reviews_list') return handleTrainerReviewsList(trainerActor);
      if (action === 'trainer_review_details') return handleTrainerReviewDetails(payload, trainerActor);
      return handleTrainerReviewView(payload, trainerActor);
    }
    if (action === 'trainee_event_home') {
      const realActor = await resolveActor(context || {});
      const homeActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      return handleTraineeEventHome(homeActor);
    }
    if (['my_spot_list', 'my_spot_details', 'respond_spot'].includes(action)) {
      const realActor = await resolveActor(context || {});
      const traineeActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      if (action === 'my_spot_list') return handleMySpotList(traineeActor);
      if (action === 'my_spot_details') return handleMySpotDetails(payload, traineeActor);
      if (traineeActor.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
      return handleRespondSpot(payload, traineeActor);
    }
    const actor = await assertAccess(context || {}, payload, action);
    if (action === 'access') return { allowed: true, reason: actor.accessReason, todayDateKey: actor.todayDateKey, ...(actor.viewAsPreview ? { readOnly: true } : {}) };
    if (action === 'home') return handleHome(actor);
    if (action === 'recent') return handleRecent(actor);
    if (action === 'spot_progress') return handleSpotProgress(actor);
    if (action === 'search_orientee') return handleSearch(payload, actor);
    if (action === 'duty_context') return handleDutyContext(payload, actor);
    if (action === 'trainee') return handleTrainee(payload);
    if (action === 'history') return handleHistory(payload);
    if (action === 'details') return handleDetails(payload, actor);
    if (action === 'submit') return handleSubmit(payload, actor);
    if (action === 'finalize_spot') return handleFinalizeSpot(payload, actor);
    if (action === 'delete_spot') return handleDeleteSpot(payload, actor);
    if (action === 'trainee_event_list') return handleTraineeEventList(payload);
    if (action === 'trainee_event_day_status') return handleTraineeEventDayStatus(payload);
    if (action === 'trainee_event_form_context') return handleTraineeEventFormContext(payload);
    if (action === 'trainee_event_save') return handleSaveTraineeEvent(payload, actor);
    if (action === 'trainee_event_cancel') return handleCancelTraineeEvent(payload, actor);
    if (action === 'trainee_event_report') return handleTraineeEventReport(payload);
    if (action === 'trainee_event_overview_report') return handleTraineeEventOverviewReport(payload, actor);
    throw new HttpsError('invalid-argument', 'Unsupported Educator Hub action.');
  };
}

module.exports = {
  HUB_ROOT_COLLECTION,
  HUB_ROOT_DOCUMENT,
  PRIVILEGED_EMPLOYEE_ID,
  DUTY_CONTEXT_VERSION,
  SPOT_STATUS,
  SPOT_DELETE_REBUILD_LIMIT,
  stableTraineeKey,
  deterministicSpotCheckId,
  deterministicTraineeEventId,
  traineeEventImpactKind,
  elapsedTrainingMonths,
  enumerateIsoDates,
  traineeEventCodeSuggestions,
  traineeEventDto,
  primaryTraineeEvent,
  applyTraineeEventsToDutySnapshot,
  historySortKey,
  submitFingerprint,
  collectEducation9DIds,
  collectEducation9DIdsFromDutySnapshot,
  collectWeekendDutyIdsFromDutySnapshot,
  isRiyadhWeekendDate,
  buildDutyRosterSnapshot,
  applyOperationalEventsToDutySnapshot,
  applyOperationalLocksToDutySnapshot,
  buildDutyContextForTrainee,
  buildOnDutyTraineeOptions,
  resolveControlledDutyChoice,
  resolveAccessDecision,
  sanitizeResponses,
  isValidIsoDate,
  buildDomainCoverage,
  buildNextSummaryState,
  spotWorkflowCounterState,
  nextSpotWorkflowCounterState,
  latestSpotWorkflowPatch,
  rebuildSpotDerivedStateAfterDelete,
  isSpotHubAdmin,
  createEducatorHubCallable,
  createEducatorHubHandler,
};
