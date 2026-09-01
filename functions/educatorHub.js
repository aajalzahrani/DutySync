'use strict';

const crypto = require('crypto');
const { orienteeMatchesTrainer, resolveTargetContext } = require('./orienteeMatching');
const viewAsConfig = require('./shared/viewAsConfig.json');
const {
  TEMPLATE_VERSION,
  DOMAIN_ITEMS,
  ITEM_TO_DOMAIN,
  ALL_ITEM_ID_SET,
} = require('./educatorHubTemplateV1');

const HUB_ROOT_DOCUMENT = '__educatorHub';
const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 25;
const ON_DUTY_TRAINEE_LIMIT = 30;
const HISTORY_LIMIT = 10;
const MAX_TEXT = 4000;
const PRIVILEGED_EMPLOYEE_ID = '8994';
const DUTY_CONTEXT_VERSION = 1;

function clean(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanEmail(value) {
  return clean(value, 320).toLowerCase();
}

const VIEW_AS_OWNER_EMAIL = cleanEmail(viewAsConfig.ownerEmail);
const VIEW_AS_READ_ACTIONS = new Set(['access','home','recent','search_orientee','duty_context','trainee','history','details']);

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
    workloadHandled: validated.workloadHandled,
    workloadTotal: validated.workloadTotal,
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
  const canonicalPreceptorIds = canonicalContext
    ? Array.from(new Set(preceptorCandidates
        .filter((row) => row?.sourceMember && orienteeMatchesTrainer(row.sourceMember, preferred.sourceMember, canonicalContext.targetArea, canonicalContext.targetShift))
        .map((row) => clean(row.employeeId, 120).toLowerCase())
        .filter(Boolean)))
    : [];
  const selectedPreceptor = explicitPreceptorId
    ? dedupedCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === explicitPreceptorId.toLowerCase())
    : canonicalPreceptorIds.length === 1
      ? dedupedCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === canonicalPreceptorIds[0])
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

function resolveAccessDecision({ actorRole, actorEmployeeId, education9DIds }) {
  if (actorRole === 'owner') return { allowed: true, reason: 'owner' };
  if (actorEmployeeId === PRIVILEGED_EMPLOYEE_ID) return { allowed: true, reason: 'employee_8994' };
  if (education9DIds?.has(actorEmployeeId)) return { allowed: true, reason: 'education_9d' };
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

function spotCheckSummary(id, raw) {
  return {
    id,
    dateKey: clean(raw?.dateKey, 20),
    shift: clean(raw?.shift, 100),
    section: clean(raw?.section, 150),
    category: clean(raw?.category, 150),
    unit: clean(raw?.unit, 200),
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
    submittedAtMs: Number(raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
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
    templateVersion: Number(raw?.templateVersion || 0),
    precepteeEmail: cleanEmail(raw?.precepteeEmail),
    educatorEmail: cleanEmail(raw?.educatorEmail),
    responses: sanitizeResponses(raw?.responses),
    additionalObservedActivity: clean(raw?.additionalObservedActivity, MAX_TEXT),
    educatorComments: clean(raw?.educatorComments, MAX_TEXT),
    assignments: clean(raw?.assignments, MAX_TEXT),
    preceptorRecommendations: clean(raw?.preceptorRecommendations, MAX_TEXT),
    precepteeReflectionStatus: clean(raw?.precepteeReflectionStatus, MAX_TEXT),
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
}) {
  if (typeof HttpsError !== 'function') throw new Error('Educator Hub requires the production HttpsError constructor.');
  const hubRoot = () => db.collection('educationalActivities').doc(HUB_ROOT_DOCUMENT);
  const trainees = () => hubRoot().collection('trainees');
  const traineeRef = (directoryId) => trainees().doc(stableTraineeKey(directoryId));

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
    const needsCoverage = actor.employeeId !== PRIVILEGED_EMPLOYEE_ID
      && (actor.viewAsPreview || actor.role !== 'owner');
    if (needsCoverage) {
      coverageDocs = await loadTodayCoverageDocs(actor.todayDateKey);
      education9DIds = collectEducation9DIds(coverageDocs, canonicalEmployeeId, isEducation9DCode);
    }
    const decision = resolveAccessDecision({
      actorRole: actor.viewAsPreview ? '' : actor.role,
      actorEmployeeId: actor.employeeId,
      education9DIds,
    });
    if (!decision.allowed) throw new HttpsError('permission-denied', 'Educator Hub is available to today\'s 9D Education staff, Owner, and employee 8994.');
    return { ...actor, accessReason: decision.reason, coverageDocs };
  }

  async function coverageForActor(actor) {
    if (Array.isArray(actor.coverageDocs)) return actor.coverageDocs;
    return loadTodayCoverageDocs(actor.todayDateKey);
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

  async function handleRecent() {
    const snapshot = await trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get();
    return { items: snapshot.docs.map(summaryDto) };
  }

  async function handleHome(actor) {
    const [coverageDocs, recentSnapshot] = await Promise.all([
      coverageForActor(actor),
      trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get(),
    ]);
    const dutySnapshot = buildDutyRosterSnapshot(coverageDocs);
    return {
      todayDateKey: actor.todayDateKey,
      onDutyTrainees: buildOnDutyTraineeOptions(dutySnapshot, actor.todayDateKey),
      recent: recentSnapshot.docs.map(summaryDto),
    };
  }

  async function handleDutyContext(payload, actor) {
    const [{ trainee }, coverageDocs] = await Promise.all([
      getOrientee(payload?.directoryId),
      coverageForActor(actor),
    ]);
    const dutySnapshot = buildDutyRosterSnapshot(coverageDocs);
    const identities = [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail];
    return { context: buildDutyContextForTrainee(dutySnapshot, identities, actor.todayDateKey) };
  }

  async function handleSearch(payload) {
    const searchText = clean(payload?.query, 150);
    const token = searchText.toLowerCase().replace(/\s+/g, ' ').trim().split(' ')[0];
    if (token.length < 2) return { items: [] };
    const rows = new Map();
    const exact = await db.collection('orienteeDirectory').doc(searchText).get();
    if (exact.exists) {
      const value = toOrienteeDto(exact);
      if (value.orienteeActive) return { items: [value] };
    }
    const snapshot = await db.collection('orienteeDirectory').where('searchTokens', 'array-contains', token).limit(SEARCH_LIMIT).get();
    snapshot.docs.forEach((document) => {
      const value = toOrienteeDto(document);
      if (value.orienteeActive) rows.set(value.directoryId, value);
    });
    return { items: Array.from(rows.values()).slice(0, SEARCH_LIMIT) };
  }

  async function handleTrainee(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const summaryDocument = await traineeRef(trainee.directoryId).get();
    return {
      trainee,
      summary: summaryDocument.exists ? summaryDto(summaryDocument) : null,
      history: [],
      nextCursorKey: null,
    };
  }

  async function handleHistory(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    return loadHistory(trainee.directoryId, payload?.cursorKey);
  }

  async function handleDetails(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    if (!spotCheckId) throw new HttpsError('invalid-argument', 'Spot Check ID is required.');
    const document = await traineeRef(trainee.directoryId).collection('spotChecks').doc(spotCheckId).get();
    if (!document.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
    return { item: detailsDto(document.id, document.data() || {}) };
  }

  function validateSubmit(payload) {
    const directoryId = clean(payload?.directoryId, 300);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const dateKey = clean(payload?.dateKey, 20);
    if (!directoryId || !clientRequestId || !isValidIsoDate(dateKey)) {
      throw new HttpsError('invalid-argument', 'Trainee, request ID, and date are required.');
    }
    if (Number(payload?.templateVersion) !== TEMPLATE_VERSION) throw new HttpsError('failed-precondition', 'Spot Check template version is not supported.');
    const responses = sanitizeResponses(payload?.responses);
    if (!Object.keys(responses).length) throw new HttpsError('invalid-argument', 'Assess at least one checklist item.');
    const decision = clean(payload?.decision, 20).toLowerCase();
    if (decision !== 'approved' && decision !== 'rejected') throw new HttpsError('invalid-argument', 'Approve or Reject is required.');
    const workloadHandled = clampInteger(payload?.workloadHandled, 0, 1000, 0);
    const workloadTotal = clampInteger(payload?.workloadTotal, 0, 1000, 0);
    if (workloadHandled > workloadTotal) throw new HttpsError('invalid-argument', 'Patients handled cannot exceed total assignment.');
    return { directoryId, clientRequestId, dateKey, responses, decision, workloadHandled, workloadTotal };
  }

  async function handleSubmit(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to submit a Spot Check.');
    const validated = validateSubmit(payload);
    if (validated.dateKey !== actor.todayDateKey) throw new HttpsError('invalid-argument', 'Spot Check date must be today in Riyadh.');
    const [{ trainee }, coverageDocs] = await Promise.all([
      getOrientee(validated.directoryId),
      coverageForActor(actor),
    ]);
    const dutySnapshot = buildDutyRosterSnapshot(coverageDocs);
    const dutyContext = buildDutyContextForTrainee(dutySnapshot, [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail], actor.todayDateKey);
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
      const next = buildNextSummaryState({
        current,
        responses: validated.responses,
        dateKey: validated.dateKey,
        spotCheckId,
        observedAtMs,
        workloadPercent,
      });
      const check = {
        schemaVersion: 1,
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
        responses: validated.responses,
        doneCount,
        reviewCount,
        additionalObservedActivity: clean(payload?.additionalObservedActivity, MAX_TEXT),
        educatorComments: clean(payload?.educatorComments, MAX_TEXT),
        assignments: clean(payload?.assignments, MAX_TEXT),
        preceptorRecommendations: clean(payload?.preceptorRecommendations, MAX_TEXT),
        precepteeReflectionStatus: clean(payload?.precepteeReflectionStatus, MAX_TEXT),
        decision: validated.decision,
        clientRequestId: validated.clientRequestId,
        requestFingerprint,
        historySortKey: checkHistorySortKey,
        submittedAtMs: observedAtMs,
        submittedAt: admin.firestore.Timestamp.fromMillis(observedAtMs),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.create(checkRef, check);
      transaction.set(parentRef, {
        schemaVersion: 1,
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
        ...next,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(summarySnapshot.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
      }, { merge: true });
    });
    return { ok: true, spotCheckId, duplicate };
  }

  return async function educatorHubHandler(payload = {}, context = {}) {
    const action = clean(payload?.action, 40).toLowerCase();
    const actor = await assertAccess(context || {}, payload, action);
    if (action === 'access') return { allowed: true, reason: actor.accessReason, todayDateKey: actor.todayDateKey, ...(actor.viewAsPreview ? { readOnly: true } : {}) };
    if (action === 'home') return handleHome(actor);
    if (action === 'recent') return handleRecent();
    if (action === 'search_orientee') return handleSearch(payload);
    if (action === 'duty_context') return handleDutyContext(payload, actor);
    if (action === 'trainee') return handleTrainee(payload);
    if (action === 'history') return handleHistory(payload);
    if (action === 'details') return handleDetails(payload);
    if (action === 'submit') return handleSubmit(payload, actor);
    throw new HttpsError('invalid-argument', 'Unsupported Educator Hub action.');
  };
}

module.exports = {
  HUB_ROOT_DOCUMENT,
  PRIVILEGED_EMPLOYEE_ID,
  DUTY_CONTEXT_VERSION,
  stableTraineeKey,
  deterministicSpotCheckId,
  historySortKey,
  submitFingerprint,
  collectEducation9DIds,
  buildDutyRosterSnapshot,
  buildDutyContextForTrainee,
  buildOnDutyTraineeOptions,
  resolveControlledDutyChoice,
  resolveAccessDecision,
  sanitizeResponses,
  isValidIsoDate,
  buildDomainCoverage,
  buildNextSummaryState,
  createEducatorHubCallable,
  createEducatorHubHandler,
};
