"use strict";
const crypto = require('crypto');
const { normalizeArea, normalizeShift } = require('./orienteeMatching');
const { classifyScheduleCode } = require('./shared/domain/scheduleCodes');
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const idOf = (value, canonical) => { try { return canonical(String(value || '').trim()); } catch { return ''; } };
const memberId = (row, canonical) => idOf(row?.employeeIdNormalized || row?.employeeId, canonical);
const areaOf = row => normalizeArea(row?.rosterType || row?.category || row?.area);
const dutyOf = row => classifyScheduleCode(row?.shiftCode || row?.code, { rosterType: areaOf(row), sourceRosterType: row?.sourceRosterType || areaOf(row) });
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
function currentSlot(nowMs) {
  const local = new Date(nowMs + 10800000);
  const hour = local.getUTCHours();
  if (hour < 7) local.setUTCDate(local.getUTCDate() - 1);
  return { date: local.toISOString().slice(0, 10), shift: hour >= 7 && hour < 19 ? 'day' : 'night' };
}
function uniqueBy(rows, key) { return [...new Map(rows.map(row => [key(row), row])).values()]; }
function resolveChangeRoute({ relationship, authority, nowMs, canonicalEmployeeId, rosterPool }) {
  const r = relationship;
  const date = r?.context?.date;
  const shift = normalizeShift(r?.context?.targetShift);
  if (!r || !isDate(date) || !r.sessionId || !r.traineeEmployeeId || r.selfAttendanceAllowed || r.attendanceExpected === false) return null;
  const weekday = new Date(date+'T12:00:00Z').getUTCDay();
  const slot = currentSlot(nowMs);
  if (![5, 6].includes(weekday) || slot.date !== date || slot.shift !== shift) return null;
  // Use the effective Preceptor when verified. If unavailable, use only the
  // server-verified base or complete Event lineage, never the Orientee area.
  let preceptorId = idOf(r.trainerEmployeeId, canonicalEmployeeId);
  if (!preceptorId) {
    if (r.eventCoverageActive) {
      if (!r.eventCoverageLineageComplete) return null;
      const chain = r.eventCoverageChain || [];
      preceptorId = idOf(chain[chain.length-1]?.replacementTrainerEmployeeId, canonicalEmployeeId);
    } else preceptorId = idOf(r.baseTrainerEmployeeId || r.manual?.trainerEmployeeIdNormalized || r.manual?.trainerEmployeeId, canonicalEmployeeId);
  }
  if (!preceptorId || preceptorId === r.traineeEmployeeId) return null;
  const actual = (authority.trainerPool || []).filter(row => memberId(row, canonicalEmployeeId) === preceptorId && dutyOf(row).shift === shift);
  const previous = (rosterPool || []).filter(row => memberId(row, canonicalEmployeeId) === preceptorId && dutyOf(row).shift === shift);
  const slots = uniqueBy(actual.length ? actual : previous, row => [areaOf(row), dutyOf(row).shift, dutyOf(row).normalizedCode].join('|'));
  if (slots.length !== 1 || uniqueBy(previous, row => [areaOf(row), dutyOf(row).shift, dutyOf(row).normalizedCode].join('|')).length > 1) return null;
  const preceptor = slots[0];
  const area = normalizeArea(dutyOf(preceptor).area || areaOf(preceptor));
  // The present production Supervisor policy has CC and GC slots only. No
  // fabricated OPD, admin, or cross-roster fallback is allowed.
  if (!['cc','gc'].includes(area) || !dutyOf(preceptor).isWorking || dutyOf(preceptor).shift !== shift) return null;
  const candidates = uniqueBy((authority.trainerPool || []).filter(row => {
    const d = dutyOf(row);
    return ['DS','NS','GDS','GNS'].includes(d.normalizedCode) && d.classification === 'supervisor' && d.area === area && d.shift === shift && memberId(row, canonicalEmployeeId) && memberId(row, canonicalEmployeeId) !== r.traineeEmployeeId;
  }), row => memberId(row, canonicalEmployeeId));
  if (candidates.length !== 1) return null;
  const supervisor = candidates[0];
  const supervisorEmployeeId = memberId(supervisor, canonicalEmployeeId);
  const identity = { sessionId: r.sessionId, date, traineeEmployeeId: r.traineeEmployeeId, preceptorEmployeeId: preceptorId, supervisorEmployeeId, area, shift,
    assignmentRevision: Number(r.authorityRevision || 0), coverageFingerprint: String(r.eventCoverageFingerprint || '') };
  if (!/^[a-f0-9]{64}$/.test(identity.coverageFingerprint) || !Number.isSafeInteger(identity.assignmentRevision) || identity.assignmentRevision < 0) return null;
  return { ...identity, requestId: 'pcr_' + hash(identity).slice(0,40), preceptorName: String(preceptor.employeeName || preceptor.name || preceptorId), supervisorName: String(supervisor.employeeName || supervisor.name || supervisorEmployeeId) };
}
module.exports = { currentSlot, resolveChangeRoute };
