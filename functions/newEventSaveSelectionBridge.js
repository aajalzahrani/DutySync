"use strict";
// P02-V6 staged. Must be wired to a certified readEffectiveDuty adapter before installation.
// No database writes and no fallback acceptance of a submitted selection proof.
function selectionError(errorType, code = 'selection_not_verified') {
  return new errorType(code, 'The employee selection cannot be verified. Search again before saving.');
}
function clean(v) { return String(v ?? '').trim(); }
async function verifyCreateSelectionInTransaction({transaction, selection, requireSelection=false,
  verifyNewEventSelection, event, actor, context, dates, canonicalEmployeeId,
  errorType=Error}) {
  if (!requireSelection && (selection === undefined || selection === null)) return {legacy:true};
  if (!selection || typeof selection!=='object' || Array.isArray(selection)) throw selectionError(errorType);
  if (typeof verifyNewEventSelection!=='function') throw selectionError(errorType,'not_ready');
  if (!event || !actor || !transaction || typeof transaction.get!=='function'
      || !Array.isArray(dates) || dates.length===0 || !context?.auth?.uid
      || !['day','night'].includes(clean(event.shift)) || !clean(event.startDate)
      || !clean(event.area) || !clean(event.eventType)) throw selectionError(errorType);
  const form={ date:clean(event.startDate), shift:clean(event.shift), area:clean(event.area),
    eventType:clean(event.eventType), durationDays:dates.length };
  let result;
  try {
    result=await verifyNewEventSelection({transaction,context,actor,selection,event,form,dates});
  } catch(error) {
    // Prevent exposing Firestore/internal identity details to the mobile client.
    if (error?.code==='principal_revoked' || error?.code==='actor_not_eligible') {
      throw selectionError(errorType,'not_allowed');
    }
    throw selectionError(errorType,'stale_selection');
  }
  const canonical=(v)=>clean(canonicalEmployeeId ? canonicalEmployeeId(v) : v);
  if (result?.verified!==true || !canonical(result.employeeId)
      || canonical(result.employeeId)!==canonical(event.employeeId)
      || canonical(result.employeeId)!==canonical(selection.employeeId)
      || result.identityKey!==selection.identityKey
      || result.scopeKey!==selection.scopeKey || result.epoch!==selection.epoch) {
    throw selectionError(errorType);
  }
  return result;
}
module.exports={verifyCreateSelectionInTransaction};
