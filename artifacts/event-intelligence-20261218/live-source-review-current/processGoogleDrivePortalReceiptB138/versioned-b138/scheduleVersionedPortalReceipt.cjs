'use strict';

const HASH = /^[a-f0-9]{64}$/;
const TYPES = new Set(['cc', 'gc', 'ambulatory', 'admin', 'staff_data', 'personnel_file']);

// Keep the installed Gen1 trigger and retry policy. The coordinator owns
// freshness and publication; this delivery only requests the current scope.
function bindVersionedPortalReceipt({ db, legacy, syncVerified, recovery, qualifyRelease, scopeKey }) {
  function accepted(row, id) {
    return row?.id === id && row.channel === 'web' && row.source === 'google_drive' && TYPES.has(row.type);
  }

  return async function handle(event) {
    const id = event?.params?.receiptId;
    const after = event?.data?.after?.data();
    const before = event?.data?.before?.data();
    const mode = await db.doc('scheduleImportCutover/current').get();
    const state = mode.data();
    if (!mode.exists || state?.mode === 'legacy') return legacy(event);
    if (!['draining', 'versioned'].includes(state?.mode)) throw Error('GOOGLE_RECEIPT_MODE_UNVERIFIED');
    if (!HASH.test(id || '') || !accepted(after, id)) return { status: 'ignored' };
    const changed = before?.status !== after.status;
    const retry = after.status === 'ACCEPTED_PRIVATE' && Number.isSafeInteger(after.recoveryAttempt) &&
      after.recoveryAttempt > (before?.recoveryAttempt ?? 0);
    if (!['ACCEPTED_PRIVATE', 'DRIVE_VERIFIED'].includes(after.status) || (!changed && !retry)) {
      return { status: 'ignored' };
    }
    if (state.mode !== 'versioned') throw Error('GOOGLE_RECEIPT_RETRY');
    if (after.status === 'DRIVE_VERIFIED') {
      const result = await syncVerified(event);
      if (['execution_gate_closed', 'receipt_not_committed'].includes(result?.status)) {
        throw Error('GOOGLE_RECEIPT_RETRY');
      }
      return result;
    }
    const recoveryRuntime = recovery();
    const live = await recoveryRuntime.readControl();
    if (live.cutover?.mode !== 'versioned' || live.cutover.releaseId !== state.releaseId ||
        live.cutover.revision !== state.revision) throw Error('GOOGLE_RECEIPT_RETRY');
    const qualified = qualifyRelease(live);
    const current = (await db.doc('scheduleWorkbookChannelReceipts/' + id).get()).data();
    if (!accepted(current, id) || current.status !== after.status ||
        current.type !== after.type || current.year !== after.year || current.period !== after.period ||
        current.sha256 !== after.sha256) return { status: 'superseded_delivery' };
    if (qualified.officialScopes[current.type] !== scopeKey(current)) return { status: 'outside_active_scope' };
    const channel = await recoveryRuntime.runtimeFor(live);
    const result = await channel.resumePrivateReceipt(id);
    if (!['DRIVE_VERIFIED', 'SUPERSEDED'].includes(result?.status)) throw Error('GOOGLE_RECEIPT_RETRY');
    return { status: 'private_receipt_recovered' };
  };
}

module.exports = { bindVersionedPortalReceipt };
