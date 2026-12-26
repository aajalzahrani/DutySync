'use strict';

/*
 * Pure read-only classifier. Nothing returned here is a mutation payload.
 * Policy boundary: 2026-10-15 00:00 Asia/Riyadh.
 * TERMINAL always wins. Previously completed/rejected/cancelled Events are never reopened.
 */
const CUTOFF_LOCAL = '2026-10-15T00:00:00+03:00';
const CUTOFF_MS = Date.parse(CUTOFF_LOCAL);
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const TERMINAL = new Set([
  'operation_closed', 'line_manager_closed', 'line_manager_followup_completed',
  'completed', 'closed', 'cancelled', 'canceled', 'voided', 'deleted',
  'rejected_schedule_pending_update', 'rejected_by_operation',
  'line_manager_rejected', 'rejected',
]);
const OPEN = new Set([
  'pending_operation_review', 'pending_line_manager_approval',
  'approved_schedule_pending_update', 'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
]);
const LEAVE = new Set([
  'sick_leave', 'emergency_leave', 'annual_leave', 'death_leave',
  'accompany_leave', 'absence',
]);
const SHIFT = new Set(['code_change', 'early_leave', 'late_coming', 'overtime', 'time_owing']);
const TYPES = new Set([...LEAVE, ...SHIFT]);
const CATEGORIES = Object.freeze([
  'terminal_untouched', 'open_before_cutoff_A', 'open_on_or_after_cutoff_B',
  'open_unresolved_hold', 'status_unverified_hold',
]);
function clean(v) { return typeof v === 'string' ? v.trim().toLowerCase() : ''; }
function validDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y,m,d] = v.split('-').map(Number);
  const z = new Date(Date.UTC(y,m-1,d));
  return z.getUTCFullYear()===y && z.getUTCMonth()===m-1 && z.getUTCDate()===d;
}
function plusDays(v,n) {
  if (!validDate(v) || !Number.isInteger(n)) return null;
  const [y,m,d] = v.split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10);
}
function inclusiveDays(a,b) {
  return Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/DAY_MS)+1;
}
function calendarEnd(e) {
  const a=e.startDate, b=e.endDate;
  if(!validDate(a)) return {hold:'missing_or_invalid_start_date'};
  if(b!==null && b!==undefined && b!=='' && !validDate(b)) return {hold:'invalid_end_date'};
  const duration = e.durationDays;
  const hasDuration = duration!==null && duration!==undefined && duration!=='';
  if(hasDuration && (!Number.isInteger(Number(duration)) || Number(duration)<1 || Number(duration)>366)) {
    return {hold:'invalid_duration'};
  }
  const end = validDate(b) ? b : hasDuration ? plusDays(a,Number(duration)-1) : null;
  if(!end || end<a) return {hold:'end_date_unverified'};
  if(hasDuration && validDate(b) && Number(duration)!==inclusiveDays(a,b)) {
    return {hold:'duration_end_date_conflict'};
  }
  const list = e.affectedDates;
  if(list!==null && list!==undefined) {
    if(!Array.isArray(list) || list.length>366 || list.some(x=>!validDate(x) || x<a || x>end)) {
      return {hold:'affected_dates_inconsistent'};
    }
  }
  return {date:end, source:validDate(b)?'document_end_date':'start_plus_duration'};
}
function validTimeZoneTimestamp(value) {
  return typeof value==='string'
    && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value));
}
function localDate(ms) {
  return new Date(ms+3*HOUR_MS).toISOString().slice(0,10);
}
function effectEnd(e,type) {
  const linkedSource = clean(e.source)==='time_balance_coverage';
  const linkedMode = clean(e.coverageLinkMode)==='atomic_event';
  if((type==='overtime'||type==='time_owing') && (linkedSource||linkedMode)) {
    if(!linkedSource || !linkedMode) return {hold:'coverage_link_inconsistent'};
    if(!validTimeZoneTimestamp(e.coverageEndAt)) return {hold:'coverage_end_unverified'};
    const ms = Date.parse(e.coverageEndAt);
    return {ms, date:localDate(ms), source:'approved_coverage_end_at'};
  }
  const dateResult=calendarEnd(e);
  if(dateResult.hold) return dateResult;
  const date=dateResult.date;
  if(LEAVE.has(type)) {
    const ms=Date.parse(date+'T23:59:59.999+03:00');
    return {ms,date,source:dateResult.source+'_full_day'};
  }
  if(SHIFT.has(type)) {
    const shift=clean(e.shift);
    if(shift==='night') {
      const next=plusDays(date,1);
      const ms=Date.parse(next+'T07:00:00+03:00');
      return {ms,date:next,source:dateResult.source+'_night_end_0700'};
    }
    if(shift==='day') {
      // Clinic code changes end at 16:00 rather than 19:00. Both remain on
      // the same Riyadh calendar date, so the cutoff classification is exact.
      const ms=Date.parse(date+'T19:00:00+03:00');
      return {ms,date,source:dateResult.source+'_day_end_same_date'};
    }
    return {hold:'shift_unverified'};
  }
  return {hold:'type_unverified'};
}
function revisionEvidence(e) {
  return typeof e.operationalRevision==='number' && Number.isInteger(e.operationalRevision)
    && e.operationalRevision>=1 ? 'present' : 'not_proven';
}
function classify(e) {
  const type=clean(e.eventType),status=clean(e.status);
  const typeLabel=TYPES.has(type)?type:'other_or_unrecognized';
  const statusLabel=TERMINAL.has(status)||OPEN.has(status)?status:'unknown_status';
  if(TERMINAL.has(status)) {
    return {bucket:'terminal_untouched',type:typeLabel,status:statusLabel,
      phase:'already_terminal',revisionEvidence:revisionEvidence(e),effectEndDate:null,
      effectEndSource:null,reason:'already_final_no_reopen'};
  }
  if(!OPEN.has(status)) {
    return {bucket:'status_unverified_hold',type:typeLabel,status:'unknown_status',
      phase:'unverified',revisionEvidence:revisionEvidence(e),effectEndDate:null,
      effectEndSource:null,reason:'status_not_reviewed'};
  }
  const phase = status==='pending_operation_review'||status==='pending_line_manager_approval'
    ? 'awaiting_approval' : status==='schedule_updated_pending_line_manager_followup'
    ? 'awaiting_followup' : status==='schedule_updated_pending_line_manager_closure'
    ? 'awaiting_line_manager_close' : status==='schedule_updated_pending_operation_closure'
    ? 'awaiting_operation_close' : 'approved_active';
  if(!TYPES.has(type)) return {bucket:'open_unresolved_hold',type:typeLabel,status:statusLabel,
    phase,revisionEvidence:revisionEvidence(e),effectEndDate:null,
    effectEndSource:null,reason:'type_not_reviewed'};
  const end=effectEnd(e,type);
  if(end.hold) return {bucket:'open_unresolved_hold',type:typeLabel,status:statusLabel,
    phase,revisionEvidence:revisionEvidence(e),effectEndDate:null,
    effectEndSource:null,reason:end.hold};
  if(!Number.isFinite(end.ms)) return {bucket:'open_unresolved_hold',type:typeLabel,status:statusLabel,
    phase,revisionEvidence:revisionEvidence(e),effectEndDate:null,
    effectEndSource:null,reason:'invalid_effect_end_timestamp'};
  const before=end.ms<CUTOFF_MS;
  return {bucket:before?'open_before_cutoff_A':'open_on_or_after_cutoff_B',
    type:typeLabel,status:statusLabel,phase,revisionEvidence:revisionEvidence(e),
    effectEndDate:end.date,effectEndSource:end.source,reason:before?'open_effect_ended_before_cutoff':'open_effect_ended_on_or_after_cutoff',
    boundaryCrossingNight:clean(e.shift)==='night'&&e.endDate==='2026-10-14'&&end.date==='2026-10-15',
    startedBeforeAndContinued:validDate(e.startDate)&&e.startDate<'2026-10-15'&&!before};
}
module.exports={CUTOFF_MS,CUTOFF_LOCAL,TERMINAL,OPEN,TYPES,CATEGORIES,classify,effectEnd,calendarEnd,validDate,plusDays};
