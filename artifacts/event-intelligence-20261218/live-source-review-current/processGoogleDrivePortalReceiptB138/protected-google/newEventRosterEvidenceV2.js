'use strict';
// P02-V4 - isolated candidate, not registered or deployed.
// This is a NEW, separate attestation contract. Existing Manpower v1 proofs
// remain unchanged; they do not attest onDutyStaffNight.
const authority = require('./shared/domain/manpowerRosterAuthority');
const ROSTER_TYPES = new Set(['cc','gc','admin','ambulatory']);
const HEX64 = /^[0-9a-f]{64}$/i;
const VALID_SHIFTS = new Set(['day','night']);
function text(value) { return String(value ?? '').trim(); }
function canonicalEmployeeId(value) {
  const v=text(value).normalize('NFKC').toUpperCase();
  if (!/^[A-Z0-9]{1,40}$/.test(v)) return '';
  return /^\d+$/.test(v) ? v.replace(/^0+(?=\d)/,'') : v;
}
function sortedJson(value) {
  if (Array.isArray(value)) return '['+value.map(sortedJson).join(',')+']';
  if (value && typeof value === 'object') {
    if (value instanceof Date) return JSON.stringify(value.toISOString());
    const keys=Object.keys(value).filter(k=>value[k]!==undefined).sort();
    return '{'+keys.map(k=>JSON.stringify(k)+':'+sortedJson(value[k])).join(',')+'}';
  }
  return JSON.stringify(value ?? null);
}
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed=new Date(value+'T12:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10)===value;
}
function safeRosterShape(roster, date, area) {
  if (!roster || text(roster.date)!==date || text(roster.rosterType)!==area
     || !ROSTER_TYPES.has(area) || !validDate(date)
     || !Number.isSafeInteger(roster.totalRows) || roster.totalRows<=0
     || !Array.isArray(roster.onDutyStaffDay)
     || !Array.isArray(roster.onDutyStaffNight)
     || !Array.isArray(roster.coverageStaff)
     || !Array.isArray(roster.orienteeStaff)
     || !text(roster.importId) || !text(roster.sourceFile)) return false;
  for (const list of [roster.onDutyStaffDay,roster.onDutyStaffNight,roster.coverageStaff,roster.orienteeStaff]) {
    if (list.length>roster.totalRows * 4) return false;
    if (list.some(m=>!m || typeof m!=='object' || !canonicalEmployeeId(m.employeeIdNormalized || m.employeeId)))return false;
  }
  if (Object.hasOwn(roster,'sourceUnslottedRows')) {
    const list=roster.sourceUnslottedRows;
    if (!Array.isArray(list)||list.length>roster.totalRows)return false;
    const ids=new Set();
    const timed=new Set([roster.onDutyStaffDay,roster.onDutyStaffNight,roster.coverageStaff,roster.orienteeStaff].flat().map(m=>canonicalEmployeeId(m.employeeIdNormalized||m.employeeId)));
    for(const row of list){
      const id=canonicalEmployeeId(row?.employeeIdNormalized);
      if (!id || ids.has(id) || timed.has(id)) return false;
      const knownUnslottedCode = ['MS', 'GOODLUCK', 'P5', 'P17'].includes(row.shiftCode);
      // Older signed MS records included a nominal duration. Neither shape verifies a slot.
      const validDuration = row.durationHours === null || (row.shiftCode === 'MS' && row.durationHours === 12);
      if (!knownUnslottedCode || !validDuration) return false;
      ids.add(id);
    }
  }
  return true;
}
function rosterDigestV2(roster) {
  return authority.digestNewEventFullRoster(roster);
}
function makeV2Attestation(roster, {trustedServerImport, importId}={}) {
  if (trustedServerImport!==true || text(importId)!==text(roster?.importId)) throw Error('server_import_proof_required');
  return authority.attestationForRoster(roster, `${roster.date}_${roster.rosterType}`, importId);
}
function verifyV2Attestation(roster,proof,{date,area}={}) {
  const id=`${date}_${area}`;
  return Boolean(safeRosterShape(roster,date,area)
    && authority.verifiedNewEventFullRoster(roster,proof,id));
}
function verifiedBaseDuty(roster,proof,{identityKey,employeeId,date,area,shift}) {
  if (!VALID_SHIFTS.has(shift) || !verifyV2Attestation(roster,proof,{date,area})) {
    return {status:'UNKNOWN',verified:false,reason:'uncertified_roster'};
  }
  const id=canonicalEmployeeId(employeeId);
  if (!id)return {status:'UNKNOWN',verified:false,reason:'invalid_employee_identity'};
  if (roster.sourceUnslottedRows?.some(row=>canonicalEmployeeId(row.employeeIdNormalized)===id))return {status:'UNKNOWN',verified:false,reason:'owner_code_timing_unverified'};
  const memberList=shift==='night'?roster.onDutyStaffNight:roster.onDutyStaffDay;
  const matches=memberList.filter(m=>canonicalEmployeeId(m.employeeIdNormalized||m.employeeId)===id);
  if (matches.length>1)return {status:'UNKNOWN',verified:false,reason:'duplicate_roster_identity'};
  if (!matches.length) return {status:'UNKNOWN',verified:false,reason:'absence_does_not_prove_off_duty'};
  const member=matches[0];
  if (identityKey && member.identityKey && member.identityKey!==identityKey) {
    return {status:'UNKNOWN',verified:false,reason:'identity_mismatch'};
  }
  return {status:'ON_DUTY',verified:true,reason:'verified_base_roster_only',
    shiftCode:text(member.shiftCode||member.code)};
}
// Base evidence ALONE is never an effective operational assignment: Event and
// Booking overrides must be reconciled and certified by a separate resolver.
async function readCertifiedEffectiveDuty({roster,proof,selection,form,reconcileEffective}) {
  const base=verifiedBaseDuty(roster,proof,{...selection,...form});
  if (base.reason === 'owner_code_timing_unverified') {
    return {status:'UNKNOWN',complete:false,fresh:false,reason:base.reason};
  }
  if (typeof reconcileEffective!=='function')return {status:'UNKNOWN',complete:false,fresh:false,reason:'effective_reconciliation_not_wired'};
  let result;
  try { result=await reconcileEffective({base,selection,form,rosterImportId:text(roster?.importId)}); }
  catch { return {status:'UNKNOWN',complete:false,fresh:false,reason:'reconciliation_failed'}; }
  if (!result || result.certified!==true || result.reconciledEvents!==true
      || result.reconciledBookings!==true || result.rosterImportId!==text(roster?.importId)
      || result.identityKey!==selection.identityKey || result.date!==form.date
      || result.shift!==form.shift || result.area!==form.area
      || !['ON_DUTY','OFF_DUTY'].includes(result.status)
      || !verifyV2Attestation(roster,proof,{date:form.date,area:form.area})) {
    return {status:'UNKNOWN',complete:false,fresh:false,reason:'effective_proof_missing'};
  }
  return {status:result.status,complete:true,fresh:true,
    code:result.status==='ON_DUTY'?text(result.code):'',sourceVersion:text(roster.importId)};
}
module.exports={canonicalEmployeeId,sortedJson,rosterDigestV2,makeV2Attestation,verifyV2Attestation,
  verifiedBaseDuty,readCertifiedEffectiveDuty};
